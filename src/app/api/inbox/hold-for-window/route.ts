import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { holdMessageUntilClientReplies } from '@/lib/windowHold'

export async function POST(request: Request) {
  try {
    const { messageId } = await request.json()
    if (!messageId) return NextResponse.json({ error: 'Falta messageId.' }, { status: 400 })
    const { data: msg } = await supabaseAdmin.from('messages').select('id, conversation_id, bot_id, sender, payload, is_internal_note').eq('id', messageId).maybeSingle()
    if (!msg || msg.is_internal_note || (msg.sender !== 'bot' && msg.sender !== 'operator')) {
      return NextResponse.json({ error: 'Mensaje no encontrado.' }, { status: 404 })
    }
    const { data: conv } = await supabaseAdmin.from('conversations').select('id, bot_id, contact_id, channel_id').eq('id', msg.conversation_id).maybeSingle()
    if (!conv) return NextResponse.json({ error: 'Conversación no encontrada.' }, { status: 404 })
    const authError = await requireBotAccess(request, conv.bot_id)
    if (authError) return authError
    if (msg.payload?.awaiting_window === true) return NextResponse.json({ ok: true, alreadyHeld: true })

    const { data: channel } = conv.channel_id ? await supabaseAdmin.from('channels').select('*').eq('id', conv.channel_id).maybeSingle() : { data: null }
    if (!channel || channel.type !== 'whatsapp') return NextResponse.json({ error: 'Solo aplica a conversaciones de WhatsApp.' }, { status: 400 })
    const { data: contact } = await supabaseAdmin.from('contacts').select('first_name, whatsapp_id').eq('id', conv.contact_id).maybeSingle()
    const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', conv.bot_id).maybeSingle()
    const result = await holdMessageUntilClientReplies({
      botId: conv.bot_id,
      settings: bot?.settings || {},
      conversationId: conv.id,
      messageId: msg.id,
      channel,
      contact: contact || {}
    })
    if (result.ok === false) return NextResponse.json({ error: result.error }, { status: 400 })
    return NextResponse.json({ ok: true, templateName: result.templateName })
  } catch (err: any) {
    console.error('Error in /api/inbox/hold-for-window:', err)
    return NextResponse.json({ error: err.message || 'Error interno.' }, { status: 500 })
  }
}
