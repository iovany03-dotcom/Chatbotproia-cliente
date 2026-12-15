import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { APP_BASE_URL } from '@/lib/appConfig'
import { internalFetchHeaders } from '@/lib/internalAuth'
import {
  sendAdminNoticeTemplate,
  hasOpenWhatsAppWindow,
  fetchGraphApiWithRetry,
  findConversationIdByPhone,
  ensureAdminAssistantConversation
} from '@/lib/channelDelivery'
import { respondAsSuperassistant } from '@/lib/superassistantTools'

export const HUMAN_COMM_REVIEW_SEND_BUTTON_PREFIX = 'hcr_send:'

const INTERACTIVE_BODY_MAX = 1024

export function humanCommReviewTargets(settings: any): { name: string; phone: string }[] {
  const recipients: string[] = Array.isArray(settings?.aiTools?.superasistenteRecipients)
    ? settings.aiTools.superasistenteRecipients.map((n: string) => String(n || '').trim())
    : []
  const admins: any[] = Array.isArray(settings?.admins) ? settings.admins : []
  return admins
    .filter(a => (recipients.length === 0 || recipients.includes(String(a?.name || '').trim())) &&
      a?.notifyOnAdminMention !== false && a?.notifyChannels?.whatsapp && a?.phone && String(a?.name || '').trim())
    .map(a => ({ name: String(a.name).trim(), phone: String(a.phone).replace(/\D/g, '') }))
    .filter(a => a.phone)
}

async function contactLabelForConversation(conversationId: string): Promise<string> {
  const { data: conv } = await supabaseAdmin.from('conversations').select('contact_id').eq('id', conversationId).maybeSingle()
  if (!conv?.contact_id) return 'un cliente'
  const { data: c } = await supabaseAdmin.from('contacts').select('first_name, last_name, email, whatsapp_id').eq('id', conv.contact_id).maybeSingle()
  return [c?.first_name, c?.last_name].filter(Boolean).join(' ').trim() || c?.email || c?.whatsapp_id || 'un cliente'
}

function buildReviewText(opts: { staffName: string; contactLabel: string; draft: string; conversationId: string }): string {
  const head = `👀 ${opts.staffName} contestó la consulta de ${opts.contactLabel}. Esto es lo que se le mandaría al cliente:\n\n`
  const tail = `\n\nToca "Enviar" para mandárselo tal cual, o responde a este mensaje con lo que quieres que se le diga.\nVer conversación: ${APP_BASE_URL}/inbox?conversation=${opts.conversationId}`
  const room = INTERACTIVE_BODY_MAX - head.length - tail.length - 2
  const draft = opts.draft.length > room ? `${opts.draft.slice(0, room - 1)}…` : opts.draft
  return `${head}"${draft}"${tail}`
}

async function sendInteractiveReview(opts: { phoneId: string; token: string; to: string; body: string; reviewId: string }) {
  const res = await fetchGraphApiWithRetry(`https://graph.facebook.com/v18.0/${opts.phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${opts.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: opts.to,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: opts.body },
        action: { buttons: [{ type: 'reply', reply: { id: `${HUMAN_COMM_REVIEW_SEND_BUTTON_PREFIX}${opts.reviewId}`, title: 'Enviar' } }] }
      }
    })
  })
  if (!res.ok) return { ok: false as const, error: await res.text() }
  const data = await res.json()
  return { ok: true as const, wamid: data?.messages?.[0]?.id as string | undefined }
}

async function recordAdminReviewMessage(opts: { botId: string; settings: any; admin: { name: string; phone: string }; clientConversationId: string; reviewId: string; content: string; wamid: string }) {
  const adminConversationId = opts.settings?.aiTools?.superasistenteAdminChatsInAssistantTab === true
    ? await ensureAdminAssistantConversation(opts.botId, opts.admin.name, opts.admin.phone)
    : await findConversationIdByPhone(opts.botId, opts.admin.phone)
  const payload = { human_comm_review_id: opts.reviewId, human_comm_review_admin_phone: opts.admin.phone, meta_message_id: opts.wamid }
  if (adminConversationId && adminConversationId !== opts.clientConversationId) {
    await supabaseAdmin.from('messages').insert({ conversation_id: adminConversationId, bot_id: opts.botId, sender: 'bot', content: opts.content, external_id: opts.wamid, payload })
    await supabaseAdmin.from('conversations').update({ last_message_preview: opts.content.slice(0, 200), last_message_at: new Date().toISOString() }).eq('id', adminConversationId)
  } else {
    await supabaseAdmin.from('messages').insert({ conversation_id: opts.clientConversationId, bot_id: opts.botId, sender: 'bot', content: opts.content, is_internal_note: true, external_id: opts.wamid, payload })
  }
}

async function sendReviewToAdmin(opts: { botId: string; settings: any; reviewId: string; conversationId: string; staffName: string; draft: string; contactLabel: string; admin: { name: string; phone: string } }): Promise<{ ok: boolean; error?: string }> {
  const phoneId = opts.settings?.connectedWhatsAppPhoneId
  const token = opts.settings?.connectedWhatsAppToken
  if (!phoneId || !token) return { ok: false, error: 'El bot no tiene WhatsApp conectado.' }
  const body = buildReviewText({ staffName: opts.staffName, contactLabel: opts.contactLabel, draft: opts.draft, conversationId: opts.conversationId })
  let wamid: string | undefined
  let recorded = body
  if (await hasOpenWhatsAppWindow(opts.botId, opts.admin.phone)) {
    const res = await sendInteractiveReview({ phoneId, token, to: opts.admin.phone, body, reviewId: opts.reviewId })
    if (!res.ok) return { ok: false, error: res.error }
    wamid = res.wamid
  } else {
    const { data: botRow } = await supabaseAdmin.from('bots').select('name').eq('id', opts.botId).maybeSingle()
    const message = `${opts.staffName} contestó la consulta y la respuesta para el cliente está lista para revisar. Responde "ver" a este mensaje para verla con el botón Enviar.`
    const res = await sendAdminNoticeTemplate({
      settings: opts.settings,
      phoneId,
      token,
      to: opts.admin.phone,
      businessName: String(botRow?.name || 'tu negocio'),
      clientLabel: opts.contactLabel,
      message,
      link: `${APP_BASE_URL}/inbox?conversation=${opts.conversationId}`
    })
    if (!res.ok) return { ok: false, error: res.error }
    wamid = res.wamid
    recorded = message
  }
  if (wamid) {
    await recordAdminReviewMessage({ botId: opts.botId, settings: opts.settings, admin: opts.admin, clientConversationId: opts.conversationId, reviewId: opts.reviewId, content: recorded, wamid })
  }
  return { ok: true }
}

export async function requestHumanCommReview(opts: { botId: string; conversationId: string; staffName: string; guidance: string; draft: string }): Promise<{ ok: boolean; sentTo: string[] }> {
  const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', opts.botId).maybeSingle()
  const settings = bot?.settings || {}
  const contactLabel = await contactLabelForConversation(opts.conversationId)
  const { data: note } = await supabaseAdmin.from('messages').insert({
    conversation_id: opts.conversationId,
    bot_id: opts.botId,
    sender: 'bot',
    content: `🤝 [Comunicación humana]: ${opts.staffName} contestó: "${opts.guidance}"\n\nRespuesta para el cliente, esperando revisión (todavía NO se le manda): "${opts.draft}"`,
    is_internal_note: true,
    payload: { human_comm_review: { status: 'pending', draft: opts.draft, staff_name: opts.staffName } }
  }).select('id').single()
  if (!note?.id) return { ok: false, sentTo: [] }

  const targets = humanCommReviewTargets(settings)
  const sentTo: string[] = []
  const failed: string[] = []
  for (const admin of targets) {
    try {
      const res = await sendReviewToAdmin({ botId: opts.botId, settings, reviewId: note.id, conversationId: opts.conversationId, staffName: opts.staffName, draft: opts.draft, contactLabel, admin })
      if (res.ok) sentTo.push(admin.name)
      else {
        failed.push(admin.name)
        console.error('HUMAN_COMM_REVIEW: no se pudo mandar a', admin.name, res.error)
      }
    } catch (err) {
      failed.push(admin.name)
      console.error('HUMAN_COMM_REVIEW: Error mandando la revisión a', admin.name, err)
    }
  }

  try {
    const names = targets.map(t => t.name)
    if (names.length > 0) {
      await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
        body: JSON.stringify({ botId: opts.botId, admins: names, message: `👀 ${opts.staffName} contestó la consulta de ${contactLabel} — revisa la respuesta antes de que se le mande al cliente.`, conversationId: opts.conversationId })
      })
    }
  } catch (err) {
    console.error('HUMAN_COMM_REVIEW: Error avisando (correo/Telegram/push):', err)
  }

  await supabaseAdmin.from('messages').insert({
    conversation_id: opts.conversationId,
    bot_id: opts.botId,
    sender: 'bot',
    content: sentTo.length > 0
      ? `🤝 [Comunicación humana]: Respuesta mandada a revisión por WhatsApp a ${sentTo.join(', ')}${failed.length ? ` (no se pudo a ${failed.join(', ')})` : ''}.`
      : `🤝 [Comunicación humana]: No se pudo mandar la respuesta a revisión por WhatsApp a ningún administrador — contéstale al cliente desde aquí con Superasistente.`,
    is_internal_note: true
  })
  return { ok: sentTo.length > 0, sentTo }
}

const WANTS_SEND = /^\s*(enviar|env[ií]a(la|lo)?|m[aá]nda(la|lo)|mandar|listo,? env[ií]a(la|lo)?)\s*[.!]*\s*$/i
const WANTS_PREVIEW = /^\s*(ver|verla|mu[eé]strame(la)?|s[ií]|ok|va)\s*[.!]*\s*$/i

async function claimReview(reviewId: string, adminName: string): Promise<any | null> {
  const { data: row } = await supabaseAdmin.from('messages').select('id, conversation_id, payload').eq('id', reviewId).maybeSingle()
  const review = row?.payload?.human_comm_review
  if (!row || review?.status !== 'pending') return null
  const { data: claimed } = await supabaseAdmin.from('messages')
    .update({ payload: { ...row.payload, human_comm_review: { ...review, status: 'sent', handled_by: adminName } } })
    .eq('id', reviewId)
    .eq('payload->human_comm_review->>status', 'pending')
    .select('id')
  return claimed && claimed.length > 0 ? row : null
}

async function releaseReview(row: any) {
  await supabaseAdmin.from('messages').update({ payload: row.payload }).eq('id', row.id)
}

export async function handleHumanCommReviewReply(opts: { botId: string; settings: any; reviewId: string; adminPhone: string; text: string; buttonId?: string | null }): Promise<string | null> {
  const admins: any[] = Array.isArray(opts.settings?.admins) ? opts.settings.admins : []
  const tail = opts.adminPhone.replace(/\D/g, '').slice(-10)
  const adminName = String(admins.find(a => String(a?.phone || '').replace(/\D/g, '').slice(-10) === tail)?.name || 'Administrador').trim()
  const text = String(opts.text || '').trim()
  const reviewId = (opts.buttonId || '').startsWith(HUMAN_COMM_REVIEW_SEND_BUTTON_PREFIX)
    ? opts.buttonId!.slice(HUMAN_COMM_REVIEW_SEND_BUTTON_PREFIX.length)
    : opts.reviewId

  const { data: current } = await supabaseAdmin.from('messages').select('id, conversation_id, payload').eq('id', reviewId).maybeSingle()
  const review = current?.payload?.human_comm_review
  if (!current || !review) return '⚠️ No encontré esa respuesta.'
  if (review.status !== 'pending') {
    return review.status === 'sent'
      ? `Esa respuesta ya se le mandó al cliente${review.handled_by ? ` (${review.handled_by})` : ''}.`
      : 'Esa respuesta ya no aplica: el cliente ya recibió otra.'
  }

  const pressedSend = (opts.buttonId || '').startsWith(HUMAN_COMM_REVIEW_SEND_BUTTON_PREFIX) || WANTS_SEND.test(text)
  if (!pressedSend && WANTS_PREVIEW.test(text)) {
    const contactLabel = await contactLabelForConversation(current.conversation_id)
    const res = await sendReviewToAdmin({ botId: opts.botId, settings: opts.settings, reviewId, conversationId: current.conversation_id, staffName: String(review.staff_name || 'El proveedor'), draft: String(review.draft || ''), contactLabel, admin: { name: adminName, phone: opts.adminPhone.replace(/\D/g, '') } })
    return res.ok ? null : `⚠️ No se pudo mostrar la respuesta: ${res.error}`
  }
  if (!pressedSend && !text) return 'Para cambiar la respuesta, responde a este mensaje con el texto (no puedo procesar audio ni imagen aquí). Para mandarla tal cual, toca "Enviar".'

  const claimed = await claimReview(reviewId, adminName)
  if (!claimed) return 'Esa respuesta ya la atendió otro administrador.'
  const result = await respondAsSuperassistant(pressedSend
    ? { botId: opts.botId, conversationId: current.conversation_id, guidance: String(review.draft || ''), adminName, literalMode: 'always', skipLearning: true }
    : { botId: opts.botId, conversationId: current.conversation_id, guidance: text, adminName })
  if (result.ok === false) {
    await releaseReview(claimed)
    return `⚠️ No se pudo mandar: ${result.error}`
  }
  if ('adminAnswer' in result && result.adminAnswer) {

    await releaseReview(claimed)
    return `🔎 ${result.adminAnswer}\n\nPara contestarle al cliente, vuelve a responder citando el mensaje de la revisión o toca "Enviar".`
  }
  return pressedSend ? '✅ Listo, ya se lo mandé al cliente.' : '✅ Listo, ya le respondí al cliente con tu respuesta.'
}

