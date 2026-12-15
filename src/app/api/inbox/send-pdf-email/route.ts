import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { sendBotEmail } from '@/lib/adminEmail'
import { emailAttachmentFilename } from '@/lib/emailAttachments'
import { deliverFlowReplies, isDeliverableChannelType } from '@/lib/channelDelivery'
import { resolveActingAdmin, logQuoteSend } from '@/lib/quoteSendLog'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const botId = body?.botId
  const conversationId = body?.conversationId
  const to = String(body?.to || '').trim()
  const pdfUrl = String(body?.pdfUrl || '').trim()
  const fileName = String(body?.fileName || 'Propuesta.pdf').trim()

  if (!botId) return NextResponse.json({ error: 'Falta botId' }, { status: 400 })
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return NextResponse.json({ error: 'Falta un correo válido al cual mandar la propuesta.' }, { status: 400 })
  }
  if (!pdfUrl) return NextResponse.json({ error: 'Falta el PDF a mandar.' }, { status: 400 })

  const authError = await requireBotAccess(request, botId)
  if (authError) return authError

  const { data: bot, error } = await supabaseAdmin.from('bots').select('name, settings').eq('id', botId).single()
  if (error || !bot) return NextResponse.json({ error: 'Bot no encontrado' }, { status: 404 })

  let attachments: { filename: string; content: Buffer }[]
  try {
    const fileRes = await fetch(pdfUrl)
    if (!fileRes.ok) throw new Error(`HTTP ${fileRes.status}`)
    attachments = [{ filename: emailAttachmentFilename(fileName, pdfUrl, 'document'), content: Buffer.from(await fileRes.arrayBuffer()) }]
  } catch (err: any) {
    return NextResponse.json(
      { error: `No se pudo descargar el PDF para adjuntarlo (${err?.message || 'error desconocido'}).` },
      { status: 502 }
    )
  }

  const businessName = (bot.name || '').trim()
  const subject = businessName ? `${businessName} — tu cotización` : 'Tu cotización'
  const text = `¡Hola!\n\nTe compartimos tu cotización en el documento adjunto.\n\nCualquier duda, contéstanos por este medio o por WhatsApp y con gusto te ayudamos.${businessName ? `\n\n${businessName}` : ''}`

  const actor = await resolveActingAdmin(botId, bot.settings)
  const emailResult = await sendBotEmail({ settings: bot.settings, to, subject, text, attachments })
  if (!emailResult.ok) {
    return NextResponse.json({ error: emailResult.error || 'No se pudo enviar el correo.' }, { status: 502 })
  }
  await logQuoteSend({
    botId,
    conversationId: conversationId || null,
    kind: 'pdf_correo',
    sentBy: actor.name,
    sentByEmail: actor.email,
    via: 'correo',
    recipient: to,
    fileName,
    fileUrl: pdfUrl
  })

  if (conversationId) {
    try {
      await supabaseAdmin.from('messages').insert({
        conversation_id: conversationId,
        bot_id: botId,
        sender: 'bot',
        is_internal_note: true,
        content: `📧 [Propuesta PDF]: Enviada por correo${actor.name ? ` por ${actor.name}` : ''} a ${to} ("${fileName}").`
      })
    } catch (err) {
      console.error('SEND_PDF_EMAIL: Error guardando la nota interna:', err)
    }
  }

  let clientNotified = false
  if (conversationId) {
    try {
      clientNotified = await notifyClientProposalEmailed({ botId, conversationId, to })
    } catch (err) {
      console.error('SEND_PDF_EMAIL: Error avisando al cliente:', err)
    }
  }

  return NextResponse.json({ ok: true, clientNotified })
}

const META_WINDOW_SAFE_MS = (24 * 60 - 10) * 60 * 1000

async function notifyClientProposalEmailed(opts: { botId: string; conversationId: string; to: string }): Promise<boolean> {
  const { data: conv } = await supabaseAdmin
    .from('conversations')
    .select('id, contact_id, channel_id')
    .eq('id', opts.conversationId)
    .eq('bot_id', opts.botId)
    .maybeSingle()
  if (!conv?.channel_id || !conv.contact_id) return false
  const { data: channel } = await supabaseAdmin.from('channels').select('*').eq('id', conv.channel_id).maybeSingle()
  if (!channel || !isDeliverableChannelType(channel.type) || channel.type === 'email') return false
  const { data: contact } = await supabaseAdmin
    .from('contacts')
    .select('first_name, whatsapp_id, variables')
    .eq('id', conv.contact_id)
    .maybeSingle()
  const recipientId = channel.type === 'instagram' && contact?.variables?.instagramSendId
    ? contact.variables.instagramSendId
    : contact?.whatsapp_id
  if (!recipientId) return false

  const { data: lastInbound } = await supabaseAdmin
    .from('messages')
    .select('created_at')
    .eq('conversation_id', conv.id)
    .eq('sender', 'contact')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const lastInboundMs = lastInbound?.created_at ? new Date(lastInbound.created_at).getTime() : 0
  if (!lastInboundMs || Date.now() - lastInboundMs > META_WINDOW_SAFE_MS) {
    await supabaseAdmin.from('messages').insert({
      conversation_id: conv.id,
      bot_id: opts.botId,
      sender: 'bot',
      is_internal_note: true,
      content: '⚠️ [Propuesta PDF]: No se le avisó al cliente por WhatsApp que se mandó el correo — lleva más de 24 h sin escribir (solo se le puede escribir con plantilla).'
    })
    return false
  }

  const firstName = String(contact?.first_name || '').trim().split(/\s+/)[0]
  const text = `¡Listo${firstName ? `, ${firstName}` : ''}! 📧 Te acabamos de enviar tu propuesta a tu correo ${opts.to}. Si no la ves en tu bandeja de entrada, revisa también spam o promociones. Cualquier duda, aquí estoy 😊`
  const { data: saved } = await supabaseAdmin.from('messages').insert({
    conversation_id: conv.id,
    bot_id: opts.botId,
    sender: 'bot',
    content: text
  }).select('id').single()
  await deliverFlowReplies({
    channel,
    recipientId,
    replies: [{ content: text, messageId: saved?.id || null }],
    botId: opts.botId,
    conversationId: conv.id
  })
  await supabaseAdmin.from('conversations').update({ last_message_preview: text, last_message_at: new Date().toISOString() }).eq('id', conv.id)
  return true
}
