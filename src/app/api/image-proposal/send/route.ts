import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { deliverFlowReplies, isDeliverableChannelType } from '@/lib/channelDelivery'

export async function POST(request: Request) {
  try {
    const { botId, draftId, adminName } = await request.json()
    if (!botId || !draftId) {
      return NextResponse.json({ error: 'Falta botId o draftId.' }, { status: 400 })
    }
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { data: draft } = await supabaseAdmin.from('image_proposals').select('*').eq('id', draftId).eq('bot_id', botId).maybeSingle()
    if (!draft) return NextResponse.json({ error: 'Borrador no encontrado.' }, { status: 404 })
    if (draft.status !== 'draft') {
      return NextResponse.json({ error: 'Esta propuesta ya se mandó al cliente.' }, { status: 400 })
    }
    if (!draft.conversation_id || !draft.image_url) {
      return NextResponse.json({ error: 'Este borrador no tiene una imagen o conversación asociada.' }, { status: 400 })
    }

    const { data: conv } = await supabaseAdmin
      .from('conversations')
      .select('id, contact_id, channel_id')
      .eq('id', draft.conversation_id)
      .eq('bot_id', botId)
      .maybeSingle()
    if (!conv) return NextResponse.json({ error: 'Conversación no encontrada.' }, { status: 404 })

    const { data: contact } = await supabaseAdmin.from('contacts').select('id, email, whatsapp_id, variables').eq('id', conv.contact_id).maybeSingle()
    if (!contact) return NextResponse.json({ error: 'Contacto no encontrado.' }, { status: 404 })

    let channel: any = null
    if (conv.channel_id) {
      const { data } = await supabaseAdmin.from('channels').select('*').eq('id', conv.channel_id).maybeSingle()
      channel = data
    }
    if (!channel || !isDeliverableChannelType(channel.type)) {
      return NextResponse.json({ error: 'Este canal no puede recibir mensajes salientes.' }, { status: 400 })
    }
    const recipientId = channel.type === 'email'
      ? contact.email
      : channel.type === 'instagram' && contact.variables?.instagramSendId
        ? contact.variables.instagramSendId
        : contact.whatsapp_id
    if (!recipientId) {
      return NextResponse.json({ error: 'El contacto no tiene un identificador válido para este canal.' }, { status: 400 })
    }

    const attachment = { url: draft.image_url, type: 'image', name: 'Propuesta visual' }
    const { data: savedMsg } = await supabaseAdmin.from('messages').insert({
      conversation_id: draft.conversation_id,
      bot_id: botId,
      sender: 'bot',
      content: '',
      attachments: [attachment]
    }).select('id').single()

    await deliverFlowReplies({
      channel,
      recipientId,
      replies: [{ content: '', messageId: savedMsg?.id || null, attachments: [attachment] as any }],
      botId,
      conversationId: draft.conversation_id
    })

    await supabaseAdmin.from('messages').insert({
      conversation_id: draft.conversation_id,
      bot_id: botId,
      sender: 'bot',
      content: `🖼️ [Propuesta Visual]: Enviada al cliente${adminName ? ` por ${adminName}` : ''} desde el panel.`,
      is_internal_note: true
    })

    await supabaseAdmin.from('conversations').update({
      last_message_preview: '📎 Propuesta visual',
      last_message_at: new Date().toISOString()
    }).eq('id', draft.conversation_id)

    await supabaseAdmin.from('image_proposals').update({ status: 'sent', updated_at: new Date().toISOString() }).eq('id', draftId)

    return NextResponse.json({ ok: true })
  } catch (err: any) {
    console.error('Error in /api/image-proposal/send:', err)
    return NextResponse.json({ error: err.message || 'Error interno al mandar la propuesta visual.' }, { status: 500 })
  }
}
