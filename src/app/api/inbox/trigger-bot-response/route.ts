import { getActiveGoal } from '@/lib/assistantGoal'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { runFlowEngine } from '@/lib/flowEngine'
import { requireBotAccess } from '@/lib/internalAuth'
import { deliverFlowReplies, isDeliverableChannelType, getBufferedContactMessage } from '@/lib/channelDelivery'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const { conversationId } = await request.json()
    if (!conversationId) {
      return NextResponse.json({ error: 'Falta conversationId.' }, { status: 400 })
    }

    const { data: conversation } = await supabaseAdmin
      .from('conversations')
      .select('id, contact_id, channel_id, bot_id, status')
      .eq('id', conversationId)
      .maybeSingle()
    if (!conversation) {
      return NextResponse.json({ error: 'La conversación no existe.' }, { status: 404 })
    }

    const authError = await requireBotAccess(request, conversation.bot_id)
    if (authError) return authError

    const { data: contact } = await supabaseAdmin
      .from('contacts')
      .select('id, first_name, last_name, email, whatsapp_id, tags, variables')
      .eq('id', conversation.contact_id)
      .maybeSingle()
    if (!contact) {
      return NextResponse.json({ error: 'El contacto no existe.' }, { status: 404 })
    }

    const { content: bufferedContent, lastPayload } = await getBufferedContactMessage(conversationId)
    if (!bufferedContent.trim()) {
      return NextResponse.json({ error: 'No hay ningún mensaje del cliente para contestar.' }, { status: 409 })
    }

    let channel: any = null
    if (conversation.channel_id) {
      const { data } = await supabaseAdmin.from('channels').select('*').eq('id', conversation.channel_id).maybeSingle()
      channel = data
    }
    if (!channel) {
      return NextResponse.json({ error: 'La conversación no tiene un canal asociado.' }, { status: 409 })
    }
    if (!isDeliverableChannelType(channel.type)) {
      return NextResponse.json({ error: `Este canal (${channel.type}) todavía no soporta esta acción.` }, { status: 400 })
    }

    if (channel.type === 'whatsapp') {
      const { data: lastContact } = await supabaseAdmin.from('messages').select('created_at').eq('conversation_id', conversationId)
        .eq('sender', 'contact').order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (lastContact?.created_at && Date.now() - new Date(lastContact.created_at).getTime() > 24 * 60 * 60 * 1000) {
        return NextResponse.json({ error: 'Ya pasaron más de 24 horas desde el último mensaje del cliente: WhatsApp no deja mandarle texto libre. Mándale una plantilla (botón "Plantilla") para retomar la conversación.' }, { status: 409 })
      }
    }

    if (await getActiveGoal(conversation.id)) {
      return NextResponse.json({ error: 'Esta conversación tiene un Objetivo de asistente activo — cancélalo para que el bot normal conteste.' }, { status: 409 })
    }

    const replies = await runFlowEngine({
      conversationId,
      contact: {
        id: contact.id,
        first_name: contact.first_name,
        last_name: contact.last_name,
        email: contact.email,
        whatsapp_id: contact.whatsapp_id,
        tags: contact.tags || [],
        variables: contact.variables || {}
      },
      botId: conversation.bot_id,
      userMessage: bufferedContent,
      replyToPreview: lastPayload?.reply_to?.preview
    })

    const recipientId = channel.type === 'email'
      ? contact.email
      : channel.type === 'instagram' && contact.variables?.instagramSendId
        ? contact.variables.instagramSendId
        : contact.whatsapp_id

    await deliverFlowReplies({ channel, recipientId, replies, botId: conversation.bot_id, conversationId })

    await supabaseAdmin.from('conversations').update({ retry_pending_at: null }).eq('id', conversationId)

    if (conversation.status !== 'bot') {
      await supabaseAdmin.from('conversations').update({ status: 'bot' }).eq('id', conversationId)
      await supabaseAdmin.from('messages').insert({
        conversation_id: conversationId,
        bot_id: conversation.bot_id,
        sender: 'bot',
        content: '🤖 [Transferido]: Conversación asignada al bot.',
        is_internal_note: true
      })
    }

    return NextResponse.json({ ok: true, repliesSent: replies.length })
  } catch (err: any) {
    console.error('TRIGGER_BOT_RESPONSE: Error:', err?.message || err)
    return NextResponse.json({ error: err?.message || 'Error inesperado.' }, { status: 500 })
  }
}
