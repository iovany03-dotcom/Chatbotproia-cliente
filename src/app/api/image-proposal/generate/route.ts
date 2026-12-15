import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { getSignedInUser } from '@/lib/serverAuth'
import { findAdminForUser } from '@/lib/adminPermissions'
import { getApiKey, getProvider } from '@/lib/aiProviders'
import { editProposalImage, generateProposalImage } from '@/lib/imageProposalTools'
import { isDeliverableChannelType } from '@/lib/channelDelivery'
import { rehostImageUrl } from '@/lib/imageOptimize'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const { botId, conversationId, imageUrl, instructions, referenceImageUrl } = await request.json()
    const instructionsTrimmed = String(instructions || '').trim()
    const imageUrlTrimmed = String(imageUrl || '').trim()
    if (!botId || !conversationId || !instructionsTrimmed) {
      return NextResponse.json({ error: 'Falta botId, conversationId o la indicación/descripción para la IA.' }, { status: 400 })
    }
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { data: bot } = await supabaseAdmin.from('bots').select('name, settings').eq('id', botId).maybeSingle()
    if (!bot) return NextResponse.json({ error: 'El negocio no existe.' }, { status: 404 })
    const settings = bot.settings || {}

    const openaiKey = getApiKey(settings, getProvider('openai')!)
    if (!openaiKey) {
      return NextResponse.json({ error: 'Necesitas conectar una cuenta de OpenAI en Ajustes → Integraciones para generar propuestas visuales.' }, { status: 409 })
    }

    const { data: conv } = await supabaseAdmin
      .from('conversations')
      .select('id, contact_id, channel_id')
      .eq('id', conversationId)
      .eq('bot_id', botId)
      .maybeSingle()
    if (!conv) return NextResponse.json({ error: 'Conversación no encontrada.' }, { status: 404 })

    const { data: msgRows } = imageUrlTrimmed
      ? await supabaseAdmin
        .from('messages')
        .select('attachments')
        .eq('conversation_id', conversationId)
        .or('is_internal_note.is.null,is_internal_note.eq.false')
        .order('created_at', { ascending: false })
        .limit(60)
      : { data: null }
    const ownStorageOrigin = `${(process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim()}/storage/v1/object/public/`
    const isOwnUrl = (url: string) => ownStorageOrigin.length > '/storage/v1/object/public/'.length && url.startsWith(ownStorageOrigin)
    if (imageUrlTrimmed) {
      const imageBelongsToConversation = (msgRows || []).some((m: any) =>
        (Array.isArray(m.attachments) ? m.attachments : []).some((a: any) => a?.url === imageUrlTrimmed)
      )
      if (!imageBelongsToConversation && !isOwnUrl(imageUrlTrimmed)) {
        return NextResponse.json({ error: 'Esa imagen no pertenece a esta conversación.' }, { status: 400 })
      }
    }

    const referenceImageUrlTrimmed = imageUrlTrimmed ? String(referenceImageUrl || '').trim() : ''
    if (referenceImageUrlTrimmed) {
      const referenceBelongsToConversation = (msgRows || []).some((m: any) =>
        (Array.isArray(m.attachments) ? m.attachments : []).some((a: any) => a?.url === referenceImageUrlTrimmed)
      )
      if (!referenceBelongsToConversation && !isOwnUrl(referenceImageUrlTrimmed)) {
        return NextResponse.json({ error: 'La imagen de referencia no es válida.' }, { status: 400 })
      }
    }

    let channel: any = null
    if (conv.channel_id) {
      const { data } = await supabaseAdmin.from('channels').select('type').eq('id', conv.channel_id).maybeSingle()
      channel = data
    }
    if (!channel || !isDeliverableChannelType(channel.type)) {
      return NextResponse.json({ error: 'Este canal no puede recibir mensajes salientes.' }, { status: 400 })
    }

    const uploadBase64Image = async (b64: string, prefix: string): Promise<string | null> => {
      const buffer = Buffer.from(b64, 'base64')
      const fileName = `${prefix}-${Date.now()}.png`
      const { error } = await supabaseAdmin.storage.from('media').upload(fileName, buffer, { contentType: 'image/png', upsert: true })
      if (error) { console.error('IMAGE_PROPOSAL: Failed to upload generated image:', error); return null }
      const { data } = supabaseAdmin.storage.from('media').getPublicUrl(fileName)
      return data?.publicUrl || null
    }

    const imageModel = String(settings?.aiTools?.imageProposalsGenerateModel || '') || undefined
    let generatedUrl: string | null
    try {
      generatedUrl = imageUrlTrimmed
        ? await editProposalImage(
          openaiKey,
          imageUrlTrimmed,
          instructionsTrimmed,
          uploadBase64Image,
          imageModel,
          referenceImageUrlTrimmed ? [referenceImageUrlTrimmed] : undefined
        )
        : await generateProposalImage(openaiKey, instructionsTrimmed, uploadBase64Image, imageModel)
    } catch (err: any) {
      return NextResponse.json({ error: `La IA no pudo generar la propuesta (${err.message || 'error desconocido'}).` }, { status: 502 })
    }
    if (!generatedUrl) {
      return NextResponse.json({ error: 'La IA no pudo generar la propuesta — intenta con otra indicación.' }, { status: 502 })
    }

    const finalUrl = (await rehostImageUrl(generatedUrl, `propuesta-manual-${conversationId}-${Date.now()}`)) || generatedUrl

    const user = await getSignedInUser()
    const adminName = user ? (findAdminForUser(settings, user)?.name?.trim() || user.email || null) : null

    const { data: draft, error: insertError } = await supabaseAdmin
      .from('image_proposals')
      .insert({
        bot_id: botId,
        conversation_id: conversationId,
        contact_id: conv.contact_id,
        source_image_url: imageUrlTrimmed || null,
        instructions: instructionsTrimmed,
        image_url: finalUrl,
        status: 'draft',
        created_by: adminName
      })
      .select('*')
      .single()
    if (insertError || !draft) {
      console.error('IMAGE_PROPOSAL: Error guardando el borrador:', insertError)
      return NextResponse.json({ error: 'La imagen se generó pero no se pudo guardar el borrador — intenta de nuevo.' }, { status: 500 })
    }

    await supabaseAdmin.from('messages').insert({
      conversation_id: conversationId,
      bot_id: botId,
      sender: 'bot',
      content: `🖼️ [Propuesta Visual]: Borrador generado${adminName ? ` por ${adminName}` : ''}${imageUrlTrimmed ? ` a partir de una foto de la conversación${referenceImageUrlTrimmed ? ', fusionada con una imagen de referencia' : ''}` : ' desde cero con IA'} — revísala en la pestaña "Propuesta Visual" antes de mandarla. ${imageUrlTrimmed ? 'Indicación' : 'Descripción'}: "${instructionsTrimmed}"`,
      is_internal_note: true
    })

    return NextResponse.json({ ok: true, draft })
  } catch (err: any) {
    console.error('Error in /api/image-proposal/generate:', err)
    return NextResponse.json({ error: err.message || 'Error interno al generar la propuesta visual.' }, { status: 500 })
  }
}
