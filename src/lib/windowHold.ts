import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { sendWhatsAppTemplate, deliverFlowReplies, hasOpenWhatsAppWindow, isDeliverableChannelType } from '@/lib/channelDelivery'

export type WindowOpenerTemplate = { name: string; language: string; bodyText?: string }

export function getWindowOpenerTemplate(settings: any): WindowOpenerTemplate | null {
  for (const t of [settings?.aiTools?.windowOpenerTemplate, settings?.aiTools?.followUpTemplate]) {
    if (t?.name && t?.language) return { name: String(t.name), language: String(t.language), bodyText: t.bodyText ? String(t.bodyText) : undefined }
  }
  return null
}

export async function whatsappWindowClosed(botId: string, channel: any, contact: { whatsapp_id?: string | null }): Promise<boolean> {
  if (channel?.type !== 'whatsapp' || !contact?.whatsapp_id) return false
  return !(await hasOpenWhatsAppWindow(botId, String(contact.whatsapp_id)))
}

export async function holdMessageUntilClientReplies(opts: {
  botId: string
  settings: any
  conversationId: string
  messageId: string
  channel: any
  contact: { first_name?: string | null; whatsapp_id?: string | null }
  replyToExternalId?: string | null
}): Promise<{ ok: true; templateName: string } | { ok: false; error: string }> {
  const template = getWindowOpenerTemplate(opts.settings)
  if (!template) {
    return { ok: false, error: 'Pasaron más de 24 h desde el último mensaje del cliente y este bot no tiene plantilla para retomar la conversación (Centro de IA → Seguimiento → plantilla).' }
  }
  const phoneId = opts.channel?.credentials?.connectedWhatsAppPhoneId
  const token = opts.channel?.credentials?.connectedWhatsAppToken
  if (!phoneId || !token || !opts.contact.whatsapp_id) return { ok: false, error: 'El canal de WhatsApp no está conectado.' }
  const firstName = String(opts.contact.first_name || '').trim().split(/\s+/)[0] || 'hola'
  const needsName = /\{\{1\}\}/.test(template.bodyText || '') || template.name === opts.settings?.aiTools?.followUpTemplate?.name
  const result = await sendWhatsAppTemplate({
    phoneId,
    token,
    to: String(opts.contact.whatsapp_id),
    templateName: template.name,
    language: template.language,
    bodyParams: needsName ? [firstName] : []
  })
  if (!result.ok) return { ok: false, error: `WhatsApp rechazó la plantilla "${template.name}": ${String(result.error || '').slice(0, 200)}` }

  const nowIso = new Date().toISOString()
  const rendered = String(template.bodyText || `[Plantilla: ${template.name}]`).replace('{{1}}', firstName)
  await supabaseAdmin.from('messages').insert({
    conversation_id: opts.conversationId,
    bot_id: opts.botId,
    sender: 'bot',
    content: rendered,
    payload: { whatsapp_template: { name: template.name, language: template.language }, ...(result.wamid ? { meta_message_id: result.wamid } : {}) }
  })
  const { data: row } = await supabaseAdmin.from('messages').select('payload').eq('id', opts.messageId).maybeSingle()
  const { delivery_error: _e, meta_message_id: _m, ...rest } = (row?.payload || {}) as any
  await supabaseAdmin.from('messages').update({
    payload: { ...rest, delivery_status: 'awaiting_window', awaiting_window: true, ...(opts.replyToExternalId ? { held_reply_to_external_id: opts.replyToExternalId } : {}) },
    status: 'sent',
    error_message: null
  }).eq('id', opts.messageId)
  await supabaseAdmin.from('messages').insert({
    conversation_id: opts.conversationId,
    bot_id: opts.botId,
    sender: 'bot',
    is_internal_note: true,
    content: `📨 Pasaron más de 24 h desde el último mensaje del cliente: se le mandó la plantilla "${template.name}" y el mensaje se le entrega en cuanto responda.`
  })
  await supabaseAdmin.from('conversations').update({ last_message_preview: rendered, last_message_at: nowIso }).eq('id', opts.conversationId)
  return { ok: true, templateName: template.name }
}

export async function shouldHoldUntilClientReplies(opts: { botId: string; conversationId: string; whatsappId: string }): Promise<boolean> {
  try {
    if (await hasOpenWhatsAppWindow(opts.botId, opts.whatsappId)) return false
    const { data: lastContact } = await supabaseAdmin
      .from('messages')
      .select('created_at')
      .eq('conversation_id', opts.conversationId)
      .eq('sender', 'contact')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    const since = lastContact?.created_at || '1970-01-01T00:00:00Z'
    const { data: after } = await supabaseAdmin
      .from('messages')
      .select('payload')
      .eq('conversation_id', opts.conversationId)
      .in('sender', ['bot', 'operator'])
      .gt('created_at', since)
      .order('created_at', { ascending: false })
      .limit(50)
    return (after || []).some((m: any) => !!m?.payload?.whatsapp_template || m?.payload?.awaiting_window === true)
  } catch {
    return false
  }
}

const GREETING_WORDS = new Set(['hola', 'holi', 'buen', 'buenos', 'buena', 'buenas', 'dia', 'dias', 'tarde', 'tardes', 'noche', 'noches', 'que', 'tal', 'saludos', 'gracias', 'muchas', 'mil', 'ok', 'okay', 'oki', 'okey', 'vale', 'si', 'claro', 'perfecto', 'listo', 'de', 'acuerdo', 'excelente', 'genial', 'aqui', 'estoy', 'presente', 'a', 'sus', 'tus', 'ordenes', 'y', 'muy', 'bien'])
export function isGreetingOrAck(text: string | null | undefined): boolean {
  const raw = String(text || '').trim()
  if (!raw || /[?¿]/.test(raw)) return false
  const norm = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  if (!/[a-z0-9]/.test(norm)) return true
  const words = norm.replace(/[^a-z0-9ñ\s]/g, ' ').split(/\s+/).filter(Boolean)
  return words.length > 0 && words.length <= 8 && words.every(w => GREETING_WORDS.has(w))
}

export async function deliverHeldMessages(opts: { botId: string; conversationId: string }): Promise<number> {
  try {
    const { data: held } = await supabaseAdmin
      .from('messages')
      .select('id, content, payload, attachments')
      .eq('conversation_id', opts.conversationId)
      .eq('payload->>awaiting_window', 'true')
      .order('created_at', { ascending: true })
      .limit(10)
    if (!held || held.length === 0) return 0
    const { data: conv } = await supabaseAdmin.from('conversations').select('contact_id, channel_id').eq('id', opts.conversationId).maybeSingle()
    if (!conv?.channel_id) return 0
    const { data: channel } = await supabaseAdmin.from('channels').select('*').eq('id', conv.channel_id).maybeSingle()
    const { data: contact } = await supabaseAdmin.from('contacts').select('whatsapp_id').eq('id', conv.contact_id).maybeSingle()
    if (!channel || !isDeliverableChannelType(channel.type) || !contact?.whatsapp_id) return 0
    let delivered = 0
    for (const msg of held) {
      const nowIso = new Date().toISOString()

      const { held_reply_to_external_id: replyTo, awaiting_window: _a, ...rest } = (msg.payload || {}) as any

      const { data: claimed } = await supabaseAdmin
        .from('messages')
        .update({ payload: { ...rest, delivery_status: 'sending', delivered_after_window_at: nowIso }, created_at: nowIso })
        .eq('id', msg.id)
        .eq('payload->>awaiting_window', 'true')
        .select('id')
      if (!claimed || claimed.length === 0) continue
      await deliverFlowReplies({
        channel,
        recipientId: String(contact.whatsapp_id),
        replies: [{ content: msg.content, messageId: msg.id, replyToExternalId: replyTo || null, ...(Array.isArray((msg as any).attachments) && (msg as any).attachments.length ? { attachments: (msg as any).attachments } : {}) }],
        botId: opts.botId,
        conversationId: opts.conversationId
      })
      await supabaseAdmin.from('conversations').update({ last_message_preview: String(msg.content || '').slice(0, 200), last_message_at: nowIso }).eq('id', opts.conversationId)
      delivered++
    }
    return delivered
  } catch (err) {
    console.error('WINDOW_HOLD: Error entregando mensajes en espera:', err)
    return 0
  }
}
