import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { getSignedInUser } from '@/lib/serverAuth'
import { findAdminForUser } from '@/lib/adminPermissions'
import { isDeliverableChannelType } from '@/lib/channelDelivery'
import { rehostImageUrl } from '@/lib/imageOptimize'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const { botId, conversationId, imageUrl, imageUrls, query } = await request.json()

    const urls: string[] = (Array.isArray(imageUrls) ? imageUrls : imageUrl ? [imageUrl] : [])
      .map((u: unknown) => String(u || '').trim())
      .filter(Boolean)
    if (!botId || !conversationId || urls.length === 0) {
      return NextResponse.json({ error: 'Falta botId, conversationId o al menos una imageUrl.' }, { status: 400 })
    }
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { data: conv } = await supabaseAdmin
      .from('conversations')
      .select('id, contact_id, channel_id')
      .eq('id', conversationId)
      .eq('bot_id', botId)
      .maybeSingle()
    if (!conv) return NextResponse.json({ error: 'Conversación no encontrada.' }, { status: 404 })

    let channel: any = null
    if (conv.channel_id) {
      const { data } = await supabaseAdmin.from('channels').select('type').eq('id', conv.channel_id).maybeSingle()
      channel = data
    }
    if (!channel || !isDeliverableChannelType(channel.type)) {
      return NextResponse.json({ error: 'Este canal no puede recibir mensajes salientes.' }, { status: 400 })
    }

    const queryTrimmed = String(query || '').trim()
    const user = await getSignedInUser()
    const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
    const adminName = user ? (findAdminForUser(bot?.settings || {}, user)?.name?.trim() || user.email || null) : null

    const drafts: any[] = []
    for (const url of urls) {
      const finalUrl = (await rehostImageUrl(url, `propuesta-busqueda-${conversationId}-${Date.now()}-${drafts.length}`)) || url
      const { data: draft, error: insertError } = await supabaseAdmin
        .from('image_proposals')
        .insert({
          bot_id: botId,
          conversation_id: conversationId,
          contact_id: conv.contact_id,
          source_image_url: null,
          instructions: queryTrimmed ? `Búsqueda: "${queryTrimmed}"` : null,
          image_url: finalUrl,
          status: 'draft',
          created_by: adminName
        })
        .select('*')
        .single()
      if (insertError || !draft) {
        console.error('IMAGE_PROPOSAL_FROM_SEARCH: Error guardando un borrador:', insertError)
        continue
      }
      drafts.push(draft)
    }
    if (drafts.length === 0) {
      return NextResponse.json({ error: 'No se pudo guardar ningún borrador — intenta de nuevo.' }, { status: 500 })
    }

    await supabaseAdmin.from('messages').insert({
      conversation_id: conversationId,
      bot_id: botId,
      sender: 'bot',
      content: `🖼️ [Propuesta Visual]: ${drafts.length === 1 ? 'Borrador generado' : `${drafts.length} borradores generados`}${adminName ? ` por ${adminName}` : ''} a partir de una búsqueda de imágenes${queryTrimmed ? ` ("${queryTrimmed}")` : ''} — revísa${drafts.length === 1 ? 'la' : 'los'} en la pestaña "Propuesta Visual" antes de mandar${drafts.length === 1 ? 'la' : 'los'}.`,
      is_internal_note: true
    })

    return NextResponse.json({ ok: true, draft: drafts[0], drafts })
  } catch (err: any) {
    console.error('Error in /api/image-proposal/from-search:', err)
    return NextResponse.json({ error: err.message || 'Error interno al guardar el borrador.' }, { status: 500 })
  }
}
