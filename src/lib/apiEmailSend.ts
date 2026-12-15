import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { sendEmail, type EmailChannelCredentials } from '@/lib/emailSend'
import { emailAttachmentFilename } from '@/lib/emailAttachments'

const MAX_ATTACHMENTS = 10
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/

export type ApiEmailAttachment = { filename: string; url?: string; content_base64?: string; content_type?: string }
export type ApiEmailInput = {
  to: string
  name?: string
  subject: string
  text?: string
  html?: string
  attachments?: ApiEmailAttachment[]
  sender_label?: string
}
export type ApiEmailResult =
  | { ok: true; contact_id: string; conversation_id: string; message_id: string | null; email_message_id: string | null }
  | { ok: false; status: number; error: string }

const attachmentKind = (contentType: string): 'image' | 'video' | 'audio' | 'document' =>
  contentType.startsWith('image/') ? 'image' : contentType.startsWith('video/') ? 'video' : contentType.startsWith('audio/') ? 'audio' : 'document'

function guessContentType(filename: string): string {
  const ext = filename.toLowerCase().split('.').pop() || ''
  return ({ pdf: 'application/pdf', xml: 'application/xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', zip: 'application/zip' } as Record<string, string>)[ext] || 'application/octet-stream'
}

export function validateApiEmailInput(input: any): string | null {
  const to = String(input?.to || '').trim()
  if (!EMAIL_RE.test(to)) return 'Falta "to" o no es un correo válido.'
  if (!String(input?.subject || '').trim()) return 'Falta "subject".'
  if (!String(input?.text || '').trim() && !String(input?.html || '').trim()) return 'Falta "text" o "html".'
  const atts = Array.isArray(input?.attachments) ? input.attachments : []
  if (atts.length > MAX_ATTACHMENTS) return `Máximo ${MAX_ATTACHMENTS} adjuntos.`
  for (const a of atts) {
    if (!String(a?.filename || '').trim()) return 'Cada adjunto necesita "filename".'
    const hasUrl = /^https:\/\//i.test(String(a?.url || ''))
    const hasB64 = typeof a?.content_base64 === 'string' && a.content_base64.length > 0
    if (!hasUrl && !hasB64) return `El adjunto "${a.filename}" necesita "url" (https) o "content_base64".`
  }
  return null
}

export async function sendApiEmail(bot: { id: string; name?: string }, input: ApiEmailInput): Promise<ApiEmailResult> {
  const invalid = validateApiEmailInput(input)
  if (invalid) return { ok: false, status: 400, error: invalid }
  const to = String(input.to).trim().toLowerCase()

  const { data: channel } = await supabaseAdmin.from('channels').select('id, credentials')
    .eq('bot_id', bot.id).eq('type', 'email').order('created_at', { ascending: true }).limit(1).maybeSingle()
  if (!channel?.credentials) return { ok: false, status: 409, error: 'La cuenta no tiene un correo conectado (Canales → Email).' }

  const stored: { url: string; name: string; type: 'image' | 'video' | 'audio' | 'document' }[] = []
  const atts = Array.isArray(input.attachments) ? input.attachments : []
  for (let i = 0; i < atts.length; i++) {
    const a = atts[i]
    const filename = emailAttachmentFilename(String(a.filename).trim(), a.url || null, 'document')
    const contentType = String(a.content_type || '').trim() || guessContentType(filename)
    if (a.content_base64) {
      const content = Buffer.from(String(a.content_base64).replace(/^data:[^;]+;base64,/, ''), 'base64')
      if (content.length === 0) return { ok: false, status: 400, error: `El adjunto "${filename}" está vacío.` }
      if (content.length > MAX_ATTACHMENT_BYTES) return { ok: false, status: 413, error: `El adjunto "${filename}" pesa más de 10 MB.` }
      const safe = filename.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80)
      const path = `email-api-${Date.now()}-${i}-${safe}`
      const { error } = await supabaseAdmin.storage.from('media').upload(path, content, { contentType, upsert: true })
      if (error) return { ok: false, status: 500, error: `No se pudo guardar el adjunto "${filename}": ${error.message}` }
      const { data } = supabaseAdmin.storage.from('media').getPublicUrl(path)
      stored.push({ url: data.publicUrl, name: filename, type: attachmentKind(contentType) })
    } else {
      stored.push({ url: String(a.url), name: filename, type: attachmentKind(contentType) })
    }
  }

  const result = await sendEmail({
    credentials: channel.credentials as EmailChannelCredentials,
    to,
    subject: String(input.subject).trim(),
    text: String(input.text || '').trim() || undefined,
    html: String(input.html || '').trim() || undefined,
    attachments: stored.map(s => ({ filename: s.name, path: s.url }))
  })
  if (!result.ok) return { ok: false, status: 502, error: result.error || 'No se pudo mandar el correo.' }
  const emailMessageId = (result as any).messageId || null

  let { data: contact } = await supabaseAdmin.from('contacts').select('id').eq('bot_id', bot.id).eq('email', to)
    .order('created_at', { ascending: true }).limit(1).maybeSingle()
  if (!contact) {
    const [first, ...rest] = String(input.name || '').trim().split(/\s+/).filter(Boolean)
    const { data: created, error } = await supabaseAdmin.from('contacts')
      .insert({ first_name: first || to, last_name: rest.join(' ') || null, email: to, source_channel: 'email', bot_id: bot.id, variables: {} })
      .select('id').single()
    if (error || !created) return { ok: false, status: 500, error: `El correo se mandó, pero no se pudo registrar el contacto: ${error?.message || 'error'}` }
    contact = created
  }
  const nowIso = new Date().toISOString()
  const preview = String(input.subject).trim().slice(0, 200)
  let { data: conversation } = await supabaseAdmin.from('conversations').select('id')
    .eq('contact_id', contact.id).eq('channel_id', channel.id).order('created_at', { ascending: true }).limit(1).maybeSingle()
  if (!conversation) {
    const { data: created, error } = await supabaseAdmin.from('conversations')
      .insert({ contact_id: contact.id, channel_id: channel.id, bot_id: bot.id, status: 'open', last_message_preview: preview, last_message_at: nowIso })
      .select('id').single()
    if (error || !created) return { ok: false, status: 500, error: `El correo se mandó, pero no se pudo registrar la conversación: ${error?.message || 'error'}` }
    conversation = created
  }
  const { data: msg, error: msgError } = await supabaseAdmin.from('messages').insert({
    conversation_id: conversation.id,
    bot_id: bot.id,
    sender: 'operator',
    content: String(input.text || '').trim() || preview,
    subject: String(input.subject).trim(),
    html_body: String(input.html || '').trim() || null,
    attachments: stored.length > 0 ? stored : null,
    status: 'sent',
    external_id: emailMessageId,
    payload: { source: 'public_api', operator_name: String(input.sender_label || '').trim() || 'Sistema (API)', delivery_status: 'sent', via: 'api_email' }
  }).select('id').single()
  if (msgError) console.error('API_EMAIL: correo enviado pero no se guardó en la conversación:', msgError.message)
  await supabaseAdmin.from('conversations').update({ last_message_preview: preview, last_message_at: nowIso }).eq('id', conversation.id)
  return { ok: true, contact_id: contact.id, conversation_id: conversation.id, message_id: msg?.id || null, email_message_id: emailMessageId }
}
