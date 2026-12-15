import { logBotError, runFlowEngine, type OutgoingMessage } from '@/lib/flowEngine'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { sendEmail } from '@/lib/emailSend'
import { whatsappIdVariants } from '@/lib/conversationImport'
import { emailAttachmentFilename } from '@/lib/emailAttachments'
import { getSuperassistantTemplate, SUPERASSISTANT_NEW_QUESTION_LINK_TEMPLATE } from '@/lib/superassistantTemplates'

export const SUPERASSISTANT_WHATSAPP_TEMPLATE_NAME = 'superasistente_nueva_pregunta'
export const SUPERASSISTANT_WHATSAPP_TEMPLATE_LANGUAGE = 'es_MX'

export type DeliverableChannelType = 'whatsapp' | 'facebook' | 'instagram' | 'email'

export function isDeliverableChannelType(type: string): type is DeliverableChannelType {
  return type === 'whatsapp' || type === 'facebook' || type === 'instagram' || type === 'email'
}

export async function fetchGraphApiWithRetry(url: string, options: RequestInit): Promise<Response> {
  const res = await fetch(url, options)
  if (res.ok) return res
  await new Promise(resolve => setTimeout(resolve, 2000))
  return fetch(url, options)
}

export interface SendWhatsAppResult {
  ok: boolean
  wamid?: string
  error?: string

  errorCode?: number
}

export const WHATSAPP_TEXT_MAX_CHARS = 4000
export function splitWhatsAppText(text: string, max = WHATSAPP_TEXT_MAX_CHARS): string[] {
  const parts: string[] = []
  let rest = String(text || '').trim()
  while (rest.length > max) {
    const window = rest.slice(0, max)
    let cut = window.lastIndexOf('\n\n')
    if (cut < max * 0.5) cut = window.lastIndexOf('\n')
    if (cut < max * 0.5) cut = window.lastIndexOf(' ')
    if (cut <= 0) cut = max
    parts.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) parts.push(rest)
  return parts
}

export async function sendWhatsAppText(opts: { phoneId: string; token: string; to: string; body: string }): Promise<SendWhatsAppResult> {
  const chunks = splitWhatsAppText(opts.body)
  if (chunks.length > 1) {
    let first: SendWhatsAppResult | null = null
    for (const chunk of chunks) {
      const res = await sendWhatsAppText({ ...opts, body: chunk })
      if (!res.ok) return res
      if (!first) first = res
    }
    return first || { ok: false, error: 'Mensaje vacío.' }
  }
  try {
    const res = await fetchGraphApiWithRetry(`https://graph.facebook.com/v18.0/${opts.phoneId}/messages`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${opts.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: opts.to.replace(/\D/g, ''),
        type: 'text',
        text: { body: opts.body }
      })
    })
    if (!res.ok) {
      const errText = await res.text()
      let errorCode: number | undefined
      try { errorCode = JSON.parse(errText)?.error?.code } catch {}
      return { ok: false, error: errText, errorCode }
    }
    const data = await res.json()
    const wamid = data?.messages?.[0]?.id
    return { ok: true, wamid }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Error de red al mandar el WhatsApp.' }
  }
}

const TEMPLATE_PARAM_MAX_CHARS = 900
function sanitizeTemplateParam(text: string): string {
  const flattened = String(text ?? '').replace(/\s+/g, ' ').trim()
  return flattened.length > TEMPLATE_PARAM_MAX_CHARS
    ? `${flattened.slice(0, TEMPLATE_PARAM_MAX_CHARS - 1)}…`
    : flattened
}

export async function sendWhatsAppTemplate(opts: { phoneId: string; token: string; to: string; templateName: string; language: string; bodyParams: string[] }): Promise<SendWhatsAppResult> {
  try {
    const res = await fetchGraphApiWithRetry(`https://graph.facebook.com/v18.0/${opts.phoneId}/messages`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${opts.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: opts.to.replace(/\D/g, ''),
        type: 'template',
        template: {
          name: opts.templateName,
          language: { code: opts.language },
          components: opts.bodyParams.length > 0
            ? [{ type: 'body', parameters: opts.bodyParams.map(text => ({ type: 'text', text: sanitizeTemplateParam(text) })) }]
            : undefined
        }
      })
    })
    if (!res.ok) {
      const errText = await res.text()
      let errorCode: number | undefined
      try { errorCode = JSON.parse(errText)?.error?.code } catch {}
      return { ok: false, error: errText, errorCode }
    }
    const data = await res.json()
    const wamid = data?.messages?.[0]?.id
    return { ok: true, wamid }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Error de red al mandar la plantilla de WhatsApp.' }
  }
}

export async function sendAdminNoticeTemplate(opts: {
  settings: any
  phoneId: string
  token: string
  to: string
  businessName: string
  clientLabel: string
  message: string
  link: string
}): Promise<SendWhatsAppResult> {
  const chosen = getSuperassistantTemplate(opts.settings, 'avisoGeneral')
  const newQuestion = getSuperassistantTemplate(opts.settings, 'nuevaPregunta')
  const attempts: { name: string; language: string; params: string[] }[] = [
    { name: chosen.name, language: chosen.language, params: [opts.businessName, opts.message] },
    { name: SUPERASSISTANT_NEW_QUESTION_LINK_TEMPLATE.name, language: SUPERASSISTANT_NEW_QUESTION_LINK_TEMPLATE.language, params: [opts.clientLabel, opts.message, opts.link] },
    { name: newQuestion.name, language: newQuestion.language, params: [opts.clientLabel, opts.message] }
  ]
  const tried = new Set<string>()
  let last: SendWhatsAppResult = { ok: false, error: 'Sin plantilla disponible.' }
  for (const attempt of attempts) {
    const key = `${attempt.name}|${attempt.language}`
    if (tried.has(key)) continue
    tried.add(key)
    last = await sendWhatsAppTemplate({ phoneId: opts.phoneId, token: opts.token, to: opts.to, templateName: attempt.name, language: attempt.language, bodyParams: attempt.params })

    if (last.ok || last.errorCode !== 132001) return last
  }
  return last
}

export async function hasOpenWhatsAppWindow(botId: string, phone: string): Promise<boolean> {
  try {
    const digits = String(phone || '').replace(/\D/g, '')
    if (!digits) return false
    const { data: contactRows } = await supabaseAdmin
      .from('contacts')
      .select('id')
      .eq('bot_id', botId)
      .in('whatsapp_id', whatsappIdVariants(digits))
    const contactIds = (contactRows || []).map((c: any) => c.id)
    if (contactIds.length === 0) return false

    const { data: convRows } = await supabaseAdmin
      .from('conversations')
      .select('id')
      .in('contact_id', contactIds)
    const conversationIds = (convRows || []).map((c: any) => c.id)
    if (conversationIds.length === 0) return false

    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { data: recentInbound } = await supabaseAdmin
      .from('messages')
      .select('id')
      .in('conversation_id', conversationIds)
      .eq('sender', 'contact')
      .gte('created_at', cutoff)
      .limit(1)
    return (recentInbound || []).length > 0
  } catch (err) {

    console.error('WHATSAPP_WINDOW: Error revisando la ventana de 24h:', err)
    return false
  }
}

export async function findConversationIdByPhone(botId: string, phone: string): Promise<string | null> {
  try {
    const digits = String(phone || '').replace(/\D/g, '')
    if (!digits) return null
    const { data: contactRows } = await supabaseAdmin
      .from('contacts')
      .select('id')
      .eq('bot_id', botId)
      .in('whatsapp_id', whatsappIdVariants(digits))
    const contactIds = (contactRows || []).map((c: any) => c.id)
    if (contactIds.length === 0) return null

    const { data: convRow } = await supabaseAdmin
      .from('conversations')
      .select('id')
      .in('contact_id', contactIds)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    return convRow?.id || null
  } catch (err) {
    console.error('WHATSAPP_ADMIN_CONV: Error resolviendo la conversación del admin por teléfono:', err)
    return null
  }
}

export async function ensureAdminAssistantConversation(botId: string, adminName: string, phone: string): Promise<string | null> {
  try {
    const digits = String(phone || '').replace(/\D/g, '')
    if (!digits) return null
    let conversationId = await findConversationIdByPhone(botId, digits)
    let contactId: string | null = null
    if (conversationId) {
      const { data: conv } = await supabaseAdmin.from('conversations').select('contact_id').eq('id', conversationId).maybeSingle()
      contactId = conv?.contact_id || null
    } else {
      const { data: existing } = await supabaseAdmin
        .from('contacts').select('id').eq('bot_id', botId).in('whatsapp_id', whatsappIdVariants(digits)).limit(1).maybeSingle()
      contactId = existing?.id || null
      if (!contactId) {
        const whatsappId = digits.length === 10 ? `52${digits}` : digits
        const { data: created } = await supabaseAdmin
          .from('contacts')
          .insert({ bot_id: botId, first_name: adminName || 'Administrador', last_name: '', whatsapp_id: whatsappId, tags: [], variables: {} })
          .select('id').single()
        contactId = created?.id || null
      }
      if (!contactId) return null
      const { data: createdConv } = await supabaseAdmin
        .from('conversations').insert({ bot_id: botId, contact_id: contactId, status: 'bot' }).select('id').single()
      conversationId = createdConv?.id || null
    }
    if (contactId) {
      const { data: contact } = await supabaseAdmin.from('contacts').select('tags').eq('id', contactId).maybeSingle()
      const tags: string[] = Array.isArray(contact?.tags) ? contact!.tags : []
      if (!tags.includes('Proveedor/Empleado')) {
        await supabaseAdmin.from('contacts').update({ tags: [...tags, 'Proveedor/Empleado'] }).eq('id', contactId)
      }
    }
    return conversationId
  } catch (err) {
    console.error('WHATSAPP_ADMIN_CONV: Error preparando la conversación del admin en Asistente:', err)
    return null
  }
}

export async function recordAdminInboundWhatsApp(opts: { botId: string; settings: any; adminName?: string; phone: string; text: string }): Promise<void> {
  try {
    const digits = String(opts.phone || '').replace(/\D/g, '')
    if (!digits) return
    const conversationId = opts.settings?.aiTools?.superasistenteAdminChatsInAssistantTab === true
      ? await ensureAdminAssistantConversation(opts.botId, opts.adminName || 'Administrador', digits)
      : await findConversationIdByPhone(opts.botId, digits)
    if (!conversationId) return
    const content = String(opts.text || '').trim() || '[Mensaje sin texto]'
    await supabaseAdmin.from('messages').insert({ conversation_id: conversationId, bot_id: opts.botId, sender: 'contact', content })
    await supabaseAdmin.from('conversations').update({
      last_message_preview: content.slice(0, 200),
      last_message_at: new Date().toISOString()
    }).eq('id', conversationId)
  } catch (err) {
    console.error('WHATSAPP_ADMIN_CONV: Error guardando el mensaje del admin:', err)
  }
}

const BUFFER_MAX_AGE_MS = 24 * 60 * 60 * 1000
export async function lastOutboundWatermark(conversationId: string): Promise<string> {
  const { data: lastOut } = await supabaseAdmin
    .from('messages')
    .select('created_at')
    .eq('conversation_id', conversationId)
    .in('sender', ['bot', 'operator'])
    .or('is_internal_note.is.null,is_internal_note.eq.false')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const floorMs = Date.now() - BUFFER_MAX_AGE_MS
  const last = lastOut?.created_at ? String(lastOut.created_at) : ''
  return last && Date.parse(last) > floorMs ? last : new Date(floorMs).toISOString()
}

export async function getBufferedContactMessage(conversationId: string): Promise<{ content: string; lastPayload: any }> {
  const sinceTs = await lastOutboundWatermark(conversationId)
  const { data: bufferedMsgs } = await supabaseAdmin
    .from('messages')
    .select('content, payload')
    .eq('conversation_id', conversationId)
    .eq('sender', 'contact')
    .gt('created_at', sinceTs)
    .order('created_at', { ascending: true })
  const msgs = bufferedMsgs || []
  return {
    content: msgs.map(m => m.content).join('\n'),
    lastPayload: msgs.length > 0 ? msgs[msgs.length - 1].payload : null
  }
}

export async function triggerFlowForBookingContact(opts: {
  botId: string
  contactId: string
  flowId: string
}): Promise<void> {
  const { botId, contactId, flowId } = opts
  try {
    const { data: conv } = await supabaseAdmin
      .from('conversations')
      .select('id, channel_id')
      .eq('bot_id', botId)
      .eq('contact_id', contactId)
      .order('last_message_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (!conv) return

    const { data: c } = await supabaseAdmin
      .from('contacts')
      .select('id, first_name, last_name, email, whatsapp_id, facebook_psid, tags, variables')
      .eq('id', contactId)
      .single()
    if (!c) return

    const replies = await runFlowEngine({
      conversationId: conv.id,
      contact: {
        id: c.id,
        first_name: c.first_name,
        last_name: c.last_name,
        email: c.email,
        whatsapp_id: c.whatsapp_id,
        tags: c.tags || [],
        variables: c.variables || {}
      },
      botId,
      userMessage: '',
      startFlowId: flowId
    })

    if (conv.channel_id) {
      const { data: channel } = await supabaseAdmin.from('channels').select('*').eq('id', conv.channel_id).maybeSingle()
      if (channel && isDeliverableChannelType(channel.type)) {

        const recipientId = channel.type === 'whatsapp'
          ? c.whatsapp_id
          : channel.type === 'email'
            ? c.email
            : (channel.type === 'instagram' && c.variables?.instagramSendId) ? c.variables.instagramSendId : c.facebook_psid
        if (!recipientId) return
        await deliverFlowReplies({ channel, recipientId, replies, botId, conversationId: conv.id })
      }
    }
  } catch (err: any) {
    console.error('TRIGGER_FLOW_FOR_BOOKING_CONTACT: Error al activar el flujo:', err?.message || err)
  }
}

export async function deliverFlowReplies(opts: {
  channel: { type: DeliverableChannelType; credentials?: any }
  recipientId: string
  replies: OutgoingMessage[]
  botId: string
  conversationId: string
}): Promise<void> {
  const { channel, recipientId, replies, botId, conversationId } = opts
  const creds = channel.credentials || {}

  let emailReplyContext: { subject: string; inReplyTo?: string } | null = null
  if (channel.type === 'email') {
    const { data: lastInbound } = await supabaseAdmin
      .from('messages')
      .select('subject, external_id')
      .eq('conversation_id', conversationId)
      .eq('sender', 'contact')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    const rawSubject = lastInbound?.subject || ''
    emailReplyContext = {
      subject: rawSubject ? (/^re:/i.test(rawSubject) ? rawSubject : `Re: ${rawSubject}`) : 'Re: tu mensaje',
      inReplyTo: lastInbound?.external_id || undefined
    }
  }

  if (channel.type === 'email') {
    const combinedText = replies.map(r => r.content).filter(t => t?.trim()).join('\n\n')
    const combinedAttachments = replies
      .flatMap(r => r.attachments || [])
      .filter(att => att.type !== 'location')
      .map(att => ({ filename: emailAttachmentFilename(att.name, att.url, att.type), path: att.url }))
    if (combinedText.trim() || combinedAttachments.length > 0) {
      const result = await sendEmail({
        credentials: creds as any,
        to: recipientId,
        subject: emailReplyContext?.subject || 'Re: tu mensaje',
        text: combinedText,
        inReplyTo: emailReplyContext?.inReplyTo,
        attachments: combinedAttachments
      })
      if (!result.ok) {
        await logBotError({ botId, conversationId, source: 'Email SMTP', error: result.error })
      } else if (result.messageId) {

        const firstRowId = replies.find(r => r.messageId)?.messageId
        if (firstRowId) {
          await supabaseAdmin.from('messages').update({ external_id: result.messageId }).eq('id', firstRowId).is('external_id', null)
        }
      }
    }
    return
  }

  for (const reply of replies) {
    if (reply.delayMs) await new Promise(resolve => setTimeout(resolve, reply.delayMs))

    if (channel.type === 'whatsapp') {
      const phoneId = creds.connectedWhatsAppPhoneId
      const token = creds.connectedWhatsAppToken
      if (!phoneId || !token) {
        await logBotError({ botId, conversationId, source: 'WhatsApp API', error: 'El canal de WhatsApp no está configurado.' })
        continue
      }

      const linkBotMessageDelivery = async (res: Response) => {
        if (!reply.messageId) return
        try {
          const data = await res.json()
          const metaMessageId = data?.messages?.[0]?.id
          if (!metaMessageId) return

          const { data: existingRow } = await supabaseAdmin.from('messages').select('payload').eq('id', reply.messageId).maybeSingle()
          const { error: linkErr } = await supabaseAdmin.from('messages').update({
            payload: { ...(existingRow?.payload || {}), meta_message_id: metaMessageId, delivery_status: 'accepted' },
            status: 'sent',
            external_id: metaMessageId
          }).eq('id', reply.messageId)
          if (linkErr) console.error('CHANNEL_DELIVERY: linkBotMessageDelivery update failed:', linkErr)
        } catch (err) {
          console.error('CHANNEL_DELIVERY: linkBotMessageDelivery threw:', err)
        }
      }

      if (reply.buttons && reply.buttons.length > 0) {
        const hasLinkOrCallButton = reply.buttons.some((b: any) => b.action === 'url' || b.action === 'call')
        if (hasLinkOrCallButton) {

          if (reply.buttons.length === 1 && reply.buttons[0].action === 'url' && reply.buttons[0].url) {
            const btn = reply.buttons[0]
            const sendCtaRes = await fetchGraphApiWithRetry(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: String(recipientId).replace(/\D/g, ''),
                type: 'interactive',
                interactive: {
                  type: 'cta_url',
                  body: { text: reply.content.trim() || ' ' },
                  action: { name: 'cta_url', parameters: { display_text: (btn.label || 'Abrir enlace').slice(0, 20), url: btn.url } }
                }
              })
            })
            if (!sendCtaRes.ok) {
              const errText = await sendCtaRes.text()
              await logBotError({ botId, conversationId, source: 'WhatsApp API', error: errText })
            } else {
              await linkBotMessageDelivery(sendCtaRes)
            }
            continue
          }
          const lines = reply.buttons.map((b: any) => {
            if (b.action === 'url' && b.url) return `🔗 ${b.label}: ${b.url}`
            if (b.action === 'call' && b.phone) return `📞 ${b.label}: ${b.phone}`
            return `▪️ ${b.label}`
          })
          const textBody = [reply.content.trim(), ...lines].filter(Boolean).join('\n')
          const sendRes = await fetchGraphApiWithRetry(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: String(recipientId).replace(/\D/g, ''), type: 'text', text: { body: textBody } })
          })
          if (!sendRes.ok) {
            const errText = await sendRes.text()
            await logBotError({ botId, conversationId, source: 'WhatsApp API', error: errText })
          } else {
            await linkBotMessageDelivery(sendRes)
          }
          continue
        }
        const sendBtnRes = await fetchGraphApiWithRetry(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: String(recipientId).replace(/\D/g, ''),
            type: 'interactive',
            interactive: { type: 'button', body: { text: reply.content.trim() || ' ' }, action: { buttons: reply.buttons.map((b: any) => ({ type: 'reply', reply: { id: b.id, title: (b.label || '').slice(0, 20) } })) } }
          })
        })
        if (!sendBtnRes.ok) {
          const errText = await sendBtnRes.text()
          await logBotError({ botId, conversationId, source: 'WhatsApp API', error: errText })
        } else {
          await linkBotMessageDelivery(sendBtnRes)
        }
        continue
      }

      const replyContext = reply.replyToExternalId ? { message_id: reply.replyToExternalId } : undefined
      let replyContextUsed = false
      if (reply.content?.trim()) {

        let linked = false
        for (const chunk of splitWhatsAppText(reply.content)) {
          const sendRes = await fetchGraphApiWithRetry(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: String(recipientId).replace(/\D/g, ''), type: 'text', text: { body: chunk }, ...(replyContext && !replyContextUsed ? { context: replyContext } : {}) })
          })
          replyContextUsed = true
          if (!sendRes.ok) {
            const errText = await sendRes.text()
            await logBotError({ botId, conversationId, source: 'WhatsApp API', error: errText })
            break
          }
          if (!linked) { await linkBotMessageDelivery(sendRes); linked = true }
        }
      }
      for (const att of (reply.attachments || [])) {
        const waType = att.type === 'image' ? 'image' : att.type === 'video' ? 'video' : att.type === 'audio' ? 'audio' : att.type === 'location' ? 'location' : 'document'

        const mediaPayload = waType === 'location'
          ? { latitude: att.latitude, longitude: att.longitude, name: att.name, address: att.address }
          : { link: att.url, ...(att.caption && waType !== 'audio' ? { caption: att.caption } : {}), ...(waType === 'document' && att.name ? { filename: att.name } : {}) }
        const useReplyContext = replyContext && !replyContextUsed
        const sendMediaRes = await fetchGraphApiWithRetry(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: String(recipientId).replace(/\D/g, ''), type: waType, [waType]: mediaPayload, ...(useReplyContext ? { context: replyContext } : {}) })
        })
        if (useReplyContext) replyContextUsed = true
        if (!sendMediaRes.ok) {
          const errText = await sendMediaRes.text()
          await logBotError({ botId, conversationId, source: 'WhatsApp API', error: errText })
        } else {

          await linkBotMessageDelivery(sendMediaRes)
        }
      }
    } else {

      const instagramLogin = channel.type === 'instagram' && creds.instagramAuthMode === 'instagram_login'
      const token = channel.type === 'instagram' ? (creds.connectedInstagramToken || creds.connectedFacebookPageToken) : creds.connectedFacebookPageToken
      if (!token) {
        await logBotError({ botId, conversationId, source: `${channel.type} API`, error: `El canal de ${channel.type} no tiene un token válido.` })
        continue
      }
      const sendUrl = channel.type === 'instagram'
        ? (instagramLogin ? `https://graph.instagram.com/v25.0/${creds.connectedInstagramId || 'me'}/messages` : `https://graph.facebook.com/v25.0/${creds.connectedInstagramPageId || creds.connectedFacebookPageId || 'me'}/messages`)
        : 'https://graph.facebook.com/v18.0/me/messages'

      if (reply.content?.trim()) {
        const sendRes = await fetch(sendUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ recipient: { id: recipientId }, message: { text: reply.content }, ...(!instagramLogin ? { messaging_type: 'RESPONSE' } : {}) })
        })
        if (!sendRes.ok) {
          const errText = await sendRes.text()
          await logBotError({ botId, conversationId, source: `${channel.type} API`, error: errText })
        }
      }
      for (const att of (reply.attachments || [])) {
        const body = att.type === 'location'
          ? { recipient: { id: recipientId }, message: { text: `📍 ${att.name || 'Ubicación'}${att.address ? ` — ${att.address}` : ''}\n${att.url}` }, ...(!instagramLogin ? { messaging_type: 'RESPONSE' } : {}) }
          : { recipient: { id: recipientId }, message: { attachment: { type: att.type, payload: { url: att.url, is_reusable: true } } }, ...(!instagramLogin ? { messaging_type: 'RESPONSE' } : {}) }
        const sendMediaRes = await fetch(sendUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        })
        if (!sendMediaRes.ok) {
          const errText = await sendMediaRes.text()
          await logBotError({ botId, conversationId, source: `${channel.type} API`, error: errText })
        }
      }
    }
  }
}
