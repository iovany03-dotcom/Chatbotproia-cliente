import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { sendEmail, type EmailChannelCredentials } from '@/lib/emailSend'
import { emailAttachmentFilename } from '@/lib/emailAttachments'

export const dynamic = 'force-dynamic'

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const botId = body?.botId
  const messageId = String(body?.messageId || '').trim()
  const to = String(body?.to || '').trim()
  const comment = String(body?.comment || '').trim()
  const operatorName = String(body?.operatorName || '').trim()

  if (!botId) return NextResponse.json({ error: 'Falta botId' }, { status: 400 })
  if (!messageId) return NextResponse.json({ error: 'Falta el correo a reenviar.' }, { status: 400 })
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return NextResponse.json({ error: 'Escribe un correo válido al cual reenviarlo.' }, { status: 400 })
  }

  const authError = await requireBotAccess(request, botId)
  if (authError) return authError

  const { data: msg } = await supabaseAdmin
    .from('messages')
    .select('id, conversation_id, sender, content, subject, html_body, attachments, created_at')
    .eq('id', messageId)
    .maybeSingle()
  if (!msg) return NextResponse.json({ error: 'No se encontró ese correo.' }, { status: 404 })

  const { data: conv } = await supabaseAdmin
    .from('conversations')
    .select('id, channel_id, contact_id')
    .eq('id', msg.conversation_id)
    .eq('bot_id', botId)
    .maybeSingle()
  if (!conv) return NextResponse.json({ error: 'No se encontró ese correo.' }, { status: 404 })

  const { data: channel } = conv.channel_id
    ? await supabaseAdmin.from('channels').select('type, credentials').eq('id', conv.channel_id).maybeSingle()
    : { data: null }
  if (channel?.type !== 'email') {
    return NextResponse.json({ error: 'Solo se pueden reenviar correos de una conversación del canal Email.' }, { status: 400 })
  }

  const { data: contact } = conv.contact_id
    ? await supabaseAdmin.from('contacts').select('first_name, last_name, email').eq('id', conv.contact_id).maybeSingle()
    : { data: null }
  const contactName = [contact?.first_name, contact?.last_name].filter(Boolean).join(' ').trim()
  const fromLabel = msg.sender === 'contact'
    ? (contactName && contact?.email ? `${contactName} <${contact.email}>` : contact?.email || contactName || 'el cliente')
    : String((channel.credentials as any)?.email || 'nosotros')
  const sentAt = new Date(msg.created_at).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'medium', timeStyle: 'short' })
  const originalSubject = String(msg.subject || '').trim()
  const subject = /^(fwd?|rv):/i.test(originalSubject) ? originalSubject : `Fwd: ${originalSubject || '(sin asunto)'}`

  const headerLines = [
    '---------- Mensaje reenviado ----------',
    `De: ${fromLabel}`,
    `Fecha: ${sentAt}`,
    `Asunto: ${originalSubject || '(sin asunto)'}`
  ]
  const originalText = String(msg.content || '').trim()
  const text = [...(comment ? [comment, ''] : []), ...headerLines, '', originalText].join('\n')
  const html = msg.html_body
    ? `${comment ? `<p>${escapeHtml(comment).replace(/\n/g, '<br>')}</p>` : ''}<p style="color:#555">${headerLines.map(escapeHtml).join('<br>')}</p>${msg.html_body}`
    : undefined

  const attachments = (Array.isArray(msg.attachments) ? msg.attachments : [])
    .filter((a: any) => a?.url && a?.type !== 'location')
    .map((a: any) => ({ filename: emailAttachmentFilename(a.name, a.url, a.type), path: String(a.url) }))

  const result = await sendEmail({ credentials: channel.credentials as EmailChannelCredentials, to, subject, text, html, attachments })
  if (!result.ok) return NextResponse.json({ error: result.error || 'No se pudo reenviar el correo.' }, { status: 502 })

  try {
    await supabaseAdmin.from('messages').insert({
      conversation_id: conv.id,
      bot_id: botId,
      sender: 'bot',
      is_internal_note: true,
      content: `📧 [Correo reenviado]${operatorName ? ` por ${operatorName}` : ''} a ${to}: "${originalSubject || '(sin asunto)'}"${attachments.length ? ` con ${attachments.length} adjunto${attachments.length === 1 ? '' : 's'}` : ''}.`
    })
  } catch (err) {
    console.error('FORWARD_EMAIL: Error guardando la nota interna:', err)
  }

  return NextResponse.json({ ok: true })
}
