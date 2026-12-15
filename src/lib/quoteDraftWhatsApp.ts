import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { APP_BASE_URL } from '@/lib/appConfig'
import { internalFetchHeaders } from '@/lib/internalAuth'
import {
  sendWhatsAppText,
  sendWhatsAppTemplate,
  sendAdminNoticeTemplate,
  hasOpenWhatsAppWindow,
  fetchGraphApiWithRetry,
  findConversationIdByPhone,
  ensureAdminAssistantConversation
} from '@/lib/channelDelivery'
import { getSuperassistantTemplate } from '@/lib/superassistantTemplates'
import { formatMoney, qtyWithUnit } from '@/lib/quoterTools'
import { sendQuoterDraftToClient, correctQuoterDraft } from '@/lib/quoterDraftActions'
import { draftSendBlockers, finishReviewRequest, linkToAudit, startReviewRequest, type DraftBlockers } from '@/lib/quoteAudit'
import { sendButtonDecision } from '@/lib/quoteAuditLogic'

export const QUOTE_DRAFT_SEND_BUTTON_PREFIX = 'qd_send:'

const INTERACTIVE_BODY_MAX = 1024

export function quoteDraftWhatsAppEnabled(settings: any): boolean {
  return settings?.aiTools?.superasistenteQuoteDrafts === true
}

export function quoteDraftWhatsAppTargets(settings: any): { name: string; phone: string }[] {
  const names: string[] = Array.isArray(settings?.aiTools?.superasistenteQuoteDraftRecipients)
    ? settings.aiTools.superasistenteQuoteDraftRecipients.map((n: string) => String(n || '').trim())
    : []
  const admins: any[] = Array.isArray(settings?.admins) ? settings.admins : []
  return admins
    .filter(a => names.includes(String(a?.name || '').trim()) && a?.notifyChannels?.whatsapp && a?.phone)
    .map(a => ({ name: String(a.name).trim(), phone: String(a.phone).replace(/\D/g, '') }))
    .filter(a => a.phone)
}

function draftImageUrls(draft: any): string[] {
  const urls = [
    ...(draft?.image_url ? [String(draft.image_url)] : []),
    ...(Array.isArray(draft?.image_urls) ? [...draft.image_urls].reverse().map(String) : [])
  ].filter(Boolean)
  return Array.from(new Set(urls))
}

export function draftImageUrlsInOrder(draft: any): string[] {
  return Array.from(new Set([
    ...(draft?.image_url ? [String(draft.image_url)] : []),
    ...(Array.isArray(draft?.image_urls) ? draft.image_urls.map(String) : [])
  ].filter(Boolean)))
}

async function sendExtraDraftPhotos(opts: { botId: string; settings: any; draft: any; admin: { name: string; phone: string }; contactLabel: string; phoneId: string; token: string }): Promise<{ ok: boolean; error?: string }> {
  const photos = draftImageUrlsInOrder(opts.draft)
  if (photos.length < 2) return { ok: true }
  for (let i = 0; i < photos.length - 1; i++) {
    const caption = `📸 Foto ${i + 1} de ${photos.length} — cotización de ${opts.contactLabel}`
    const res = await fetchGraphApiWithRetry(`https://graph.facebook.com/v18.0/${opts.phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${opts.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: opts.admin.phone, type: 'image', image: { link: photos[i], caption } })
    })
    if (!res.ok) return { ok: false, error: `No se pudo mandar la foto ${i + 1} de ${photos.length}: ${(await res.text()).slice(0, 200)}` }
    const data = await res.json().catch(() => ({}))
    const wamid = data?.messages?.[0]?.id
    if (wamid) {
      await recordAdminQuoteMessage({ botId: opts.botId, settings: opts.settings, admin: opts.admin, clientConversationId: opts.draft.conversation_id, draftId: opts.draft.id, content: caption, wamid })
    }
  }
  return { ok: true }
}

export async function countOpenProductProposals(botId: string, draftId?: string | null): Promise<number> {
  if (!draftId) return 0
  try {
    const { count } = await supabaseAdmin
      .from('quoter_product_proposals')
      .select('id', { count: 'exact', head: true })
      .eq('bot_id', botId)
      .eq('draft_id', draftId)
      .in('status', ['pending', 'correcting', 'approving'])
    return count || 0
  } catch {
    return 0
  }
}

export function buildAdminQuoteDraftText(draft: any, contactLabel: string, comment?: string, incomplete?: number, extra?: Pick<DraftBlockers, 'pendingProposals' | 'pendingInfo' | 'arrangements'>): string {
  const currency = draft?.currency || '$'
  const items: any[] = Array.isArray(draft?.items) ? draft.items : []
  const notFound: string[] = Array.isArray(draft?.not_found) ? draft.not_found : []
  const lines = items.map(it => {
    return `• ${it.name}: ${qtyWithUnit(it.quantity, it.unit, false)} × ${formatMoney(Number(it.unitPrice) || 0, currency)} = ${formatMoney(Number(it.subtotal) || 0, currency)}`
  })
  const photoCount = draftImageUrlsInOrder(draft).length
  const pending = extra?.pendingProposals || []
  const pendingInfo = extra?.pendingInfo || []
  const total = Number(draft?.total) || 0
  const tentative = total + pending.reduce((s, p) => s + p.sale_price * p.quantity, 0)
  const parts = [
    ...(comment ? [`✏️ ${comment.trim()}`, ''] : []),
    `🧮 Cotización en borrador — ${contactLabel}`,
    ...(extra?.arrangements ? [`🎈 Arreglos: ${extra.arrangements}`] : []),
    '',
    ...(lines.length > 0 ? lines : ['(sin elementos cotizados todavía)']),
    ...(pending.length ? ['', '⏳ Por aprobar (todavía no están en el total):', ...pending.map(p => `• 🆕 ${p.name}: ${qtyWithUnit(p.quantity, p.unit, false)} × ${formatMoney(p.sale_price, currency)} = ${formatMoney(p.sale_price * p.quantity, currency)}`)] : []),
    '',
    pending.length ? `TOTAL ACTUAL: ${formatMoney(total, currency)}` : `TOTAL: ${formatMoney(total, currency)}`,
    ...(pending.length ? [`TOTAL TENTATIVO (si se aprueba): ${formatMoney(tentative, currency)}`] : []),
    ...(notFound.length > 0 ? [`No cotizado: ${notFound.join(', ')}`] : []),
    ...(pendingInfo.length ? [`📋 Información pendiente: ${pendingInfo.join('; ')}`] : []),
    ...(draft?.note ? [`Nota: ${String(draft.note).trim()}`] : []),
    ...(photoCount > 1 ? [`📸 Esta cotización tiene ${photoCount} fotos: van en mensajes aparte (esta es la ${photoCount} de ${photoCount}).`] : []),
    '',
    `Ver conversación: ${APP_BASE_URL}/inbox?conversation=${draft?.conversation_id}`,
    '',
    incomplete === undefined
      ? 'Para cambiarla, responde a este mensaje con lo que hay que corregir. Cuando esté lista, toca "Enviar".'
      : `⏳ Todavía no está completa${incomplete > 0 ? ` (${incomplete} producto${incomplete === 1 ? '' : 's'} esperando aprobación)` : pendingInfo.length ? ' (falta información)' : ''}: el botón "Enviar" llega cuando esté lista. Para cambiarla, responde a este mensaje.`
  ]
  const text = parts.join('\n')
  return text.length > INTERACTIVE_BODY_MAX ? `${text.slice(0, INTERACTIVE_BODY_MAX - 1)}…` : text
}

export function quoteSendButtonId(draft: any): string {
  return `${QUOTE_DRAFT_SEND_BUTTON_PREFIX}${draft.id}${Number(draft?.version) > 0 ? `:v${Number(draft.version)}` : ''}`
}

export function parseQuoteSendButtonId(buttonId: string): { draftId: string; version: number | null } {
  const [draftId, v] = buttonId.slice(QUOTE_DRAFT_SEND_BUTTON_PREFIX.length).split(':')
  const version = v && /^v\d+$/.test(v) ? Number(v.slice(1)) : null
  return { draftId, version }
}

async function sendInteractiveQuote(opts: { phoneId: string; token: string; to: string; body: string; imageUrl?: string; buttonId: string }) {
  const send = async (withImage: boolean) => {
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
          ...(withImage && opts.imageUrl ? { header: { type: 'image', image: { link: opts.imageUrl } } } : {}),
          body: { text: opts.body },
          action: { buttons: [{ type: 'reply', reply: { id: opts.buttonId, title: 'Enviar' } }] }
        }
      })
    })
    if (!res.ok) return { ok: false as const, error: await res.text() }
    const data = await res.json()
    return { ok: true as const, wamid: data?.messages?.[0]?.id as string | undefined }
  }

  const first = await send(!!opts.imageUrl)
  if (first.ok || !opts.imageUrl) return first
  return send(false)
}

async function recordAdminQuoteMessage(opts: { botId: string; settings: any; admin: { name: string; phone: string }; clientConversationId: string; draftId: string; content: string; wamid: string }) {
  const adminConversationId = opts.settings?.aiTools?.superasistenteAdminChatsInAssistantTab === true
    ? await ensureAdminAssistantConversation(opts.botId, opts.admin.name, opts.admin.phone)
    : await findConversationIdByPhone(opts.botId, opts.admin.phone)

  const payload = { quote_draft_id: opts.draftId, quote_draft_admin_phone: opts.admin.phone, meta_message_id: opts.wamid }
  if (adminConversationId && adminConversationId !== opts.clientConversationId) {
    await supabaseAdmin.from('messages').insert({
      conversation_id: adminConversationId,
      bot_id: opts.botId,
      sender: 'bot',
      content: opts.content,
      external_id: opts.wamid,
      payload
    })
    await supabaseAdmin.from('conversations').update({
      last_message_preview: opts.content.slice(0, 200),
      last_message_at: new Date().toISOString()
    }).eq('id', adminConversationId)
  } else {
    await supabaseAdmin.from('messages').insert({
      conversation_id: opts.clientConversationId,
      bot_id: opts.botId,
      sender: 'bot',
      content: opts.content,
      is_internal_note: true,
      external_id: opts.wamid,
      payload
    })
  }
}

export async function sendQuoteDraftToAdmin(opts: {
  botId: string
  settings: any
  draft: any
  admin: { name: string; phone: string }
  contactLabel: string
  comment?: string

  withSendButton?: boolean

  windowOpen?: boolean

  requestedBy?: string
  idempotencyKey?: string
}): Promise<{ ok: boolean; error?: string; requestId?: string; duplicate?: any; withSendButton?: boolean; viaTemplate?: boolean }> {
  const phoneId = opts.settings?.connectedWhatsAppPhoneId
  const token = opts.settings?.connectedWhatsAppToken
  if (!phoneId || !token) return { ok: false, error: 'El bot no tiene WhatsApp conectado.' }
  const blockers = await draftSendBlockers(opts.botId, opts.draft)
  const openProposals = blockers.pendingProposals.length
  const withSendButton = opts.withSendButton !== false && openProposals === 0 && blockers.pendingInfo.length === 0
  const body = buildAdminQuoteDraftText(opts.draft, opts.contactLabel, opts.comment, withSendButton ? undefined : openProposals, blockers)
  const windowOpen = opts.windowOpen === true || await hasOpenWhatsAppWindow(opts.botId, opts.admin.phone)
  const total = Number(opts.draft?.total) || 0
  const request = await startReviewRequest({
    botId: opts.botId, quoteId: opts.draft?.id, conversationId: opts.draft?.conversation_id, kind: 'revision',
    recipientName: opts.admin.name, recipientPhone: opts.admin.phone, quoteVersion: Number(opts.draft?.version) || null,
    total, tentativeTotal: total + blockers.pendingProposals.reduce((s, p) => s + p.sale_price * p.quantity, 0),
    withSendButton: windowOpen ? withSendButton : false, requestedBy: opts.requestedBy || null, idempotencyKey: opts.idempotencyKey || null
  })
  if ('duplicate' in request) return { ok: true, duplicate: request.duplicate, requestId: request.duplicate.id, withSendButton: !!request.duplicate.with_send_button }
  const requestId = request.id
  const fail = async (error: string) => { await finishReviewRequest(requestId, { status: 'failed', error }); return { ok: false, error, requestId } }
  let wamid: string | undefined
  let recorded = body
  if (windowOpen) {
    const extra = await sendExtraDraftPhotos({ botId: opts.botId, settings: opts.settings, draft: opts.draft, admin: opts.admin, contactLabel: opts.contactLabel, phoneId, token })
    if (!extra.ok) return fail(extra.error || 'No se pudieron mandar las fotos.')
  }
  const lastPhoto = draftImageUrlsInOrder(opts.draft).slice(-1)[0]
  if (windowOpen && !withSendButton) {
    const res = await sendWhatsAppText({ phoneId, token, to: opts.admin.phone, body })
    if (!res.ok) return fail(res.error || 'WhatsApp rechazó el mensaje.')
    wamid = res.wamid
  } else if (windowOpen) {
    const res = await sendInteractiveQuote({ phoneId, token, to: opts.admin.phone, body, imageUrl: lastPhoto, buttonId: quoteSendButtonId(opts.draft) })
    if (!res.ok) return fail(res.error || 'WhatsApp rechazó el mensaje.')
    wamid = res.wamid
  } else {
    const totalLabel = formatMoney(total, opts.draft?.currency || '$')
    const question = `Cotización en borrador lista para revisar (TOTAL ${totalLabel}). Responde a este mensaje con "ver" para recibirla con la foto y el botón Enviar, o escribe directamente los cambios.`
    const res = await sendWhatsAppTemplate({
      phoneId,
      token,
      to: opts.admin.phone,
      templateName: getSuperassistantTemplate(opts.settings, 'cotizacionBorrador').name,
      language: getSuperassistantTemplate(opts.settings, 'cotizacionBorrador').language,
      bodyParams: [opts.contactLabel, question]
    })
    if (!res.ok) return fail(res.error || 'WhatsApp rechazó la plantilla.')
    wamid = res.wamid
    recorded = `🦸 Nueva pregunta de ${opts.contactLabel}:\n\n"${question}"`
  }
  if (wamid) {
    await recordAdminQuoteMessage({
      botId: opts.botId,
      settings: opts.settings,
      admin: opts.admin,
      clientConversationId: opts.draft.conversation_id,
      draftId: opts.draft.id,
      content: recorded,
      wamid
    })
  }
  await finishReviewRequest(requestId, { status: windowOpen ? 'sent' : 'template', wamid: wamid || null })
  if (requestId && opts.draft?.id) await linkToAudit(opts.botId, { id: opts.draft.id, conversation_id: opts.draft.conversation_id }, 'review_request_ids', requestId, `revisión a ${opts.admin.name}${windowOpen ? '' : ' (plantilla, ventana cerrada)'}`)
  return { ok: true, requestId, withSendButton: windowOpen && withSendButton, viaTemplate: !windowOpen }
}

export async function contactLabelForConversation(conversationId: string): Promise<string> {
  const { data: conv } = await supabaseAdmin.from('conversations').select('contact_id').eq('id', conversationId).maybeSingle()
  if (!conv?.contact_id) return 'un cliente'
  const { data: c } = await supabaseAdmin.from('contacts').select('first_name, last_name, email, whatsapp_id').eq('id', conv.contact_id).maybeSingle()
  return [c?.first_name, c?.last_name].filter(Boolean).join(' ').trim() || c?.email || c?.whatsapp_id || 'un cliente'
}

export async function notifyQuoteDraftByWhatsApp(opts: { botId: string; settings: any; draftId: string }): Promise<void> {
  try {
    if (!quoteDraftWhatsAppEnabled(opts.settings)) return
    const targets = quoteDraftWhatsAppTargets(opts.settings)
    if (targets.length === 0) return
    const { data: draft } = await supabaseAdmin.from('quoter_quotes').select('*').eq('id', opts.draftId).maybeSingle()
    if (!draft || draft.status !== 'draft' || !draft.conversation_id) return
    const contactLabel = await contactLabelForConversation(draft.conversation_id)
    const sentTo: string[] = []
    for (const admin of targets) {
      const res = await sendQuoteDraftToAdmin({ botId: opts.botId, settings: opts.settings, draft, admin, contactLabel })
      if (res.ok) sentTo.push(admin.name)
      else console.error('QUOTE_DRAFT_WHATSAPP: no se pudo mandar a', admin.name, res.error)
    }
    if (sentTo.length > 0) {
      await supabaseAdmin.from('messages').insert({
        conversation_id: draft.conversation_id,
        bot_id: opts.botId,
        sender: 'bot',
        content: `🧮 [Cotizador]: Borrador mandado por WhatsApp a ${sentTo.join(', ')} para revisarlo.`,
        is_internal_note: true
      })
    }
  } catch (err) {
    console.error('QUOTE_DRAFT_WHATSAPP: Error mandando el borrador por WhatsApp:', err)
  }
}

const WANTS_SEND = /^\s*(enviar|env[ií]a(la)?|m[aá]ndala|mandar|listo,? env[ií]a(la)?)\s*[.!]*\s*$/i
const WANTS_PREVIEW = /^\s*(ver|verla|mu[eé]strame(la)?|s[ií]|ok|va)\s*[.!]*\s*$/i

export async function handleAdminQuoteDraftReply(opts: {
  botId: string
  settings: any
  draftId: string
  adminPhone: string
  text: string
  buttonId?: string | null
}): Promise<string | null> {
  const admins: any[] = Array.isArray(opts.settings?.admins) ? opts.settings.admins : []
  const tail = opts.adminPhone.replace(/\D/g, '').slice(-10)
  const adminRow = admins.find(a => String(a?.phone || '').replace(/\D/g, '').slice(-10) === tail)
  const admin = { name: String(adminRow?.name || 'Asesor').trim(), phone: opts.adminPhone.replace(/\D/g, '') }
  const text = String(opts.text || '').trim()

  const pressedSend = (opts.buttonId || '').startsWith(QUOTE_DRAFT_SEND_BUTTON_PREFIX)
  if (!pressedSend && WANTS_SEND.test(text)) return 'Para mandarle la cotización al cliente toca el botón "Enviar" del mensaje (escribir "enviar" no la manda).'

  const fromButton = pressedSend ? parseQuoteSendButtonId(opts.buttonId!) : null
  const draftId = fromButton?.draftId || opts.draftId

  if (pressedSend) {

    const { data: pressed } = await supabaseAdmin.from('quoter_quotes').select('*').eq('id', draftId).eq('bot_id', opts.botId).maybeSingle()
    if (pressed && pressed.status === 'draft') {
      const blockers = await draftSendBlockers(opts.botId, pressed)
      if (blockers.pendingProposals.length > 0) return `⛔ No se mandó: todavía hay ${blockers.pendingProposals.length} producto${blockers.pendingProposals.length === 1 ? '' : 's'} esperando aprobación en esta cotización (${blockers.pendingProposals.map(p => p.name).join(', ')}).`
      if (blockers.pendingInfo.length > 0) return `⛔ No se mandó: falta información obligatoria (${blockers.pendingInfo.join('; ')}). Cuando se complete te llega otra vez con el botón "Enviar".`
      if (sendButtonDecision({ currentVersion: Number(pressed.version) || null, buttonVersion: fromButton?.version ?? null, blockers: [] }).ok === false) {
        const label = pressed.conversation_id ? await contactLabelForConversation(pressed.conversation_id) : 'un cliente'
        const res = await sendQuoteDraftToAdmin({ botId: opts.botId, settings: opts.settings, draft: pressed, admin, contactLabel: label, comment: 'La cotización cambió desde el mensaje que tocaste: esta es la versión actual. Revísala y toca "Enviar" aquí.', windowOpen: true })
        return res.ok ? '⛔ No se mandó: la cotización cambió después de ese mensaje. Te acabo de mandar la versión actual.' : `⛔ No se mandó: la cotización cambió después de ese mensaje y no pude mandarte la actual (${res.error}).`
      }
    }
    const result = await sendQuoterDraftToClient({ botId: opts.botId, draftId, adminName: admin.name, via: 'whatsapp' })
    if (result.ok === false) return `⚠️ No se pudo mandar: ${result.error}`
    const { data: draft } = await supabaseAdmin.from('quoter_quotes').select('conversation_id').eq('id', draftId).maybeSingle()
    const label = draft?.conversation_id ? await contactLabelForConversation(draft.conversation_id) : 'el cliente'
    await notifyQuoteDraftTeam({ botId: opts.botId, settings: opts.settings, draftId, actorName: admin.name, action: 'sent', via: 'whatsapp' })
    return `✅ Listo, ya le mandé la cotización a ${label}.`
  }

  if (!text) return 'Para cambiar la cotización, responde a este mensaje con el cambio escrito en texto (no puedo procesar audio ni imagen aquí).'

  const { data: current } = await supabaseAdmin.from('quoter_quotes').select('*').eq('id', draftId).maybeSingle()
  if (!current) return '⚠️ No encontré esa cotización.'
  const contactLabel = current.conversation_id ? await contactLabelForConversation(current.conversation_id) : 'un cliente'

  if (WANTS_PREVIEW.test(text)) {
    if (current.status !== 'draft') return current.status === 'sent' ? 'Esa cotización ya se le mandó al cliente.' : 'Esa cotización fue reemplazada por una más nueva.'

    if (!(await claimAdminAction(`qd_preview:${draftId}:${admin.phone.slice(-10)}`, 120))) return null
    const res = await sendQuoteDraftToAdmin({ botId: opts.botId, settings: opts.settings, draft: current, admin, contactLabel })
    return res.ok ? null : `⚠️ No se pudo mostrar la cotización: ${res.error}`
  }

  const corrected = await correctQuoterDraft({ botId: opts.botId, draftId, correctionText: text, adminName: admin.name })
  if (corrected.ok === false) return `⚠️ ${corrected.error}`
  await supabaseAdmin.from('messages').insert({
    conversation_id: corrected.draft.conversation_id,
    bot_id: opts.botId,
    sender: 'bot',
    content: `🧮 [Cotizador]: ${admin.name} corrigió el borrador por WhatsApp: "${text}"`,
    is_internal_note: true
  })
  await notifyQuoteDraftTeam({ botId: opts.botId, settings: opts.settings, draftId, actorName: admin.name, action: 'correcting', via: 'whatsapp', detail: text })
  const res = await sendQuoteDraftToAdmin({ botId: opts.botId, settings: opts.settings, draft: corrected.draft, admin, contactLabel, comment: corrected.assistantReply })
  return res.ok ? null : `⚠️ Corregí la cotización pero no pude mostrártela: ${res.error}`
}

async function claimAdminAction(key: string, seconds: number): Promise<boolean> {
  try {
    const { data, error } = await supabaseAdmin.rpc('claim_admin_action', { p_key: key, p_seconds: seconds })
    if (error) return true
    return data === true
  } catch {
    return true
  }
}

const WANTS_PENDING_QUOTES = /\b(cotizaci[oó]n(es)?|borrador(es)?)\b[\s\S]{0,30}\bpendientes?\b|\bpendientes?\b[\s\S]{0,30}\b(cotizaci[oó]n(es)?|borrador(es)?)\b/i
const PENDING_QUOTES_MAX = 10
const PENDING_QUOTES_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000

const WANTS_PENDING_ANY = /^\s*(?:(?:dame|d[ií]me|mand[aá]me|p[aá]same|ver|qu[eé]|cu[aá]les|hay|tengo)\s+)?(?:(?:los|las|mis|algo|algunos?|algunas?)\s+)?(?:pendientes?|consultas?\s+pendientes?|dudas?\s+pendientes?)\s*(?:hay|tengo|por\s+favor|porfa|xfa)?\s*[?¿.!]*\s*$/i
const PENDING_CONSULTS_MAX = 10

function adminByPhone(settings: any, senderPhone: string): { name: string; phone: string } | null {
  const tail = String(senderPhone || '').replace(/\D/g, '').slice(-10)
  if (!tail) return null
  const admins: any[] = Array.isArray(settings?.admins) ? settings.admins : []
  const a = admins.find(x => String(x?.phone || '').replace(/\D/g, '').slice(-10) === tail)
  return a ? { name: String(a.name || 'Asesor').trim(), phone: String(a.phone).replace(/\D/g, '') } : null
}

function agoLabel(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  return min < 60 ? `${min} min` : min < 1440 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} días`
}

async function sendPendingConsults(opts: { botId: string; settings: any; admin: { name: string; phone: string } }): Promise<{ total: number; sent: number }> {
  const phoneId = opts.settings?.connectedWhatsAppPhoneId
  const token = opts.settings?.connectedWhatsAppToken
  if (!phoneId || !token) return { total: 0, sent: 0 }
  const { data: rows } = await supabaseAdmin.rpc('copilot_pending_state', { p_bot_id: opts.botId, p_days: 2 })
  const pending = ((rows || []) as any[])
    .filter(r => r.conv_status === 'bot' && typeof r.sa_last_content === 'string' && r.sa_last_content.startsWith('🦸 [Superasistente]: Avisando al equipo'))
    .filter(r => !(Array.isArray(r.contact_tags) && r.contact_tags.includes('Spam')))
    .sort((a, b) => new Date(a.sa_last_at).getTime() - new Date(b.sa_last_at).getTime())
  const toSend = pending.slice(-PENDING_CONSULTS_MAX)
  let sent = 0
  for (const r of toSend) {

    const { data: fullNote } = await supabaseAdmin
      .from('messages')
      .select('content')
      .eq('conversation_id', r.conversation_id)
      .eq('is_internal_note', true)
      .like('content', '🦸 [Superasistente]: Avisando al equipo%')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    const noteText = String(fullNote?.content || r.sa_last_content)
    const question = noteText.match(/Avisando al equipo — "([\s\S]*)"\s*$/)?.[1]?.trim()
      || noteText.replace(/^🦸 \[Superasistente\]: Avisando al equipo —\s*/, '').replace(/^"|"$/g, '').trim()
    const body = `🦸 Pendiente de ${r.contact_name || 'un cliente'} (hace ${agoLabel(r.sa_last_at)}):\n\n"${question.slice(0, 900)}"\n\nVer conversación: ${APP_BASE_URL}/inbox?conversation=${r.conversation_id}\n\nResponde citando este mensaje con la respuesta para el cliente, o con "mándale plantilla" para mandarle la plantilla de seguimiento.`
    const res = await sendWhatsAppText({ phoneId, token, to: opts.admin.phone, body })
    if (!res.ok || !res.wamid) { console.error('PENDING_CONSULTS: no se pudo mandar', r.conversation_id, res.error); continue }

    await supabaseAdmin.from('messages').insert({
      conversation_id: r.conversation_id,
      bot_id: opts.botId,
      sender: 'bot',
      is_internal_note: true,
      content: body,
      external_id: res.wamid,
      payload: { superasistente_admin_phone: opts.admin.phone, superasistente_reminder: true, meta_message_id: res.wamid }
    })
    sent++
  }
  return { total: pending.length, sent }
}

export async function handleAdminPendingQuotesRequest(opts: { botId: string; settings: any; senderPhone: string; text: string }): Promise<string | null | false> {
  const text = String(opts.text || '').trim()
  if (!text || text.length > 120) return false
  const wantsQuotes = WANTS_PENDING_QUOTES.test(text)
  const wantsAll = !wantsQuotes && WANTS_PENDING_ANY.test(text)
  if (!wantsQuotes && !wantsAll) return false
  const admin = adminByPhone(opts.settings, opts.senderPhone)
  if (!admin) return false
  const tail = admin.phone.slice(-10)
  const quoteTargets = quoteDraftWhatsAppEnabled(opts.settings) ? quoteDraftWhatsAppTargets(opts.settings) : []
  const getsQuotes = quoteTargets.some(a => a.phone.replace(/\D/g, '').slice(-10) === tail)
  const getsConsults = opts.settings?.aiTools?.superasistente === true
  if (wantsQuotes && !getsQuotes) return false
  if (wantsAll && !getsQuotes && !getsConsults) return false
  if (!(await claimAdminAction(`qd_pending:${opts.botId}:${tail}`, 60))) return null

  let drafts: any[] = []
  if (getsQuotes) {
    const { data } = await supabaseAdmin
      .from('quoter_quotes')
      .select('*')
      .eq('bot_id', opts.botId)
      .eq('status', 'draft')
      .or('is_test.is.null,is_test.eq.false')
      .not('conversation_id', 'is', null)
      .gte('created_at', new Date(Date.now() - PENDING_QUOTES_MAX_AGE_MS).toISOString())
      .order('created_at', { ascending: true })
      .limit(50)
    drafts = data || []
  }
  const draftsToSend = drafts.slice(-PENDING_QUOTES_MAX)

  let consultCount = 0
  if (wantsAll && getsConsults) {
    const { data: rows } = await supabaseAdmin.rpc('copilot_pending_state', { p_bot_id: opts.botId, p_days: 2 })
    consultCount = ((rows || []) as any[]).filter(r => r.conv_status === 'bot' && typeof r.sa_last_content === 'string' && r.sa_last_content.startsWith('🦸 [Superasistente]: Avisando al equipo') && !(Array.isArray(r.contact_tags) && r.contact_tags.includes('Spam'))).length
  }

  if (drafts.length === 0 && consultCount === 0) {
    return wantsQuotes ? '✅ No hay cotizaciones pendientes de enviar.' : '✅ No hay pendientes: ninguna consulta sin contestar ni cotización por enviar.'
  }
  const parts = [
    ...(consultCount > 0 ? [`🦸 ${consultCount} consulta(s) sin contestar${consultCount > PENDING_CONSULTS_MAX ? ` (te mando las ${PENDING_CONSULTS_MAX} más recientes)` : ''} — respóndelas citando cada mensaje.`] : []),
    ...(drafts.length > 0 ? [`🧮 ${drafts.length} cotización(es) pendiente(s) de enviar${drafts.length > draftsToSend.length ? ` (te mando las ${draftsToSend.length} más recientes)` : ''} — toca "Enviar" en cada una o respóndela citándola con el cambio.`] : [])
  ]
  await replyToAdminText(opts.settings, admin.phone, `📋 Pendientes:\n${parts.join('\n')}`)

  let failed = 0
  if (consultCount > 0) {
    const r = await sendPendingConsults({ botId: opts.botId, settings: opts.settings, admin })
    failed += Math.min(r.total, PENDING_CONSULTS_MAX) - r.sent
  }
  for (const draft of draftsToSend) {
    const contactLabel = await contactLabelForConversation(draft.conversation_id)

    const res = await sendQuoteDraftToAdmin({ botId: opts.botId, settings: opts.settings, draft, admin, contactLabel, windowOpen: true })
    if (!res.ok) { failed++; console.error('QUOTE_DRAFT_PENDING: no se pudo mandar', draft.id, res.error) }
  }
  return failed === 0 ? null : `⚠️ No pude mandarte ${failed} de los pendientes; revísalos en el panel.`
}

export async function notifyQuoteDraftTeam(opts: {
  botId: string
  settings: any
  draftId: string
  actorName?: string
  action: 'sent' | 'correcting'
  via: 'whatsapp' | 'panel'

  detail?: string

  announce?: boolean
  total?: string
}): Promise<void> {
  try {
    if (!quoteDraftWhatsAppEnabled(opts.settings)) return

    if ((opts.action as string) === 'sent' && !opts.announce) return
    const phoneId = opts.settings?.connectedWhatsAppPhoneId
    const token = opts.settings?.connectedWhatsAppToken
    if (!phoneId || !token) return
    const actor = String(opts.actorName || '').trim() || 'Un asesor'
    const others = quoteDraftWhatsAppTargets(opts.settings).filter(a => a.name.toLowerCase() !== actor.toLowerCase())
    if (others.length === 0) return
    const { data: draft } = await supabaseAdmin.from('quoter_quotes').select('conversation_id').eq('id', opts.draftId).maybeSingle()
    if (!draft?.conversation_id) return
    const label = await contactLabelForConversation(draft.conversation_id)
    const desde = opts.via === 'panel' ? ' desde el panel' : ''
    const message = opts.action === 'sent'
      ? `✅ ${actor} ya le mandó la cotización a ${label}${opts.total ? ` (${opts.total})` : ''}${desde}. Ya no hace falta revisarla.`
      : `✏️ ${actor} modificó la cotización de ${label}${desde}${opts.detail ? `: "${String(opts.detail).trim().slice(0, 300)}"` : ''}. Mientras tanto solo ${actor} la puede cambiar o mandar.`
    const answeredTemplate = getSuperassistantTemplate(opts.settings, 'yaRespondida')
    const { data: botRow } = await supabaseAdmin.from('bots').select('name').eq('id', opts.botId).maybeSingle()
    const sent: string[] = []
    const skipped: string[] = []
    for (const admin of others) {
      const windowOpen = await hasOpenWhatsAppWindow(opts.botId, admin.phone)
      const res = windowOpen
        ? await sendWhatsAppText({ phoneId, token, to: admin.phone, body: message })
        : opts.action === 'sent'
          ? await sendWhatsAppTemplate({ phoneId, token, to: admin.phone, templateName: answeredTemplate.name, language: answeredTemplate.language, bodyParams: [actor, label] })
          : await sendAdminNoticeTemplate({ settings: opts.settings, phoneId, token, to: admin.phone, businessName: String(botRow?.name || 'tu negocio'), clientLabel: label, message, link: `${APP_BASE_URL}/inbox?conversation=${draft.conversation_id}` })
      if (res.ok) sent.push(admin.name)
      else skipped.push(admin.name)
    }
    await supabaseAdmin.from('messages').insert({
      conversation_id: draft.conversation_id,
      bot_id: opts.botId,
      sender: 'bot',
      content: `🧮 [Cotizador]: Aviso de que ${actor} ${opts.action === 'sent' ? 'mandó' : 'modificó'} la cotización — ${[
        ...(sent.length ? [`se avisó por WhatsApp a ${sent.join(', ')}`] : []),
        ...(skipped.length ? [`no se pudo a ${skipped.join(', ')} (no le han escrito al bot en 24 h y la plantilla no se entregó)`] : [])
      ].join('; ')}.`,
      is_internal_note: true
    })
  } catch (err) {
    console.error('QUOTE_DRAFT_WHATSAPP: Error avisando al equipo:', err)
  }
}

export async function replyToAdminText(settings: any, to: string, body: string) {
  const phoneId = settings?.connectedWhatsAppPhoneId
  const token = settings?.connectedWhatsAppToken
  if (phoneId && token) await sendWhatsAppText({ phoneId, token, to, body })
}

export const QUOTE_DRAFT_REMINDER_PREFIX = '⏰ [Recordatorio Cotización]'
const QUOTE_DRAFT_REMINDER_AFTER_MS = 30 * 60 * 1000
const QUOTE_DRAFT_REPEAT_MS = 90 * 60 * 1000
const QUOTE_DRAFT_MAX_REMINDERS = 2
const QUOTE_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000

export function quoteDraftAutoSendMinutes(settings: any): number {
  const n = Number(settings?.aiTools?.quoteDraftAutoSendMinutes)
  return Number.isFinite(n) && n > 0 ? n : 0
}

export function quoteDraftRemindersEnabled(settings: any): boolean {
  return quoteDraftWhatsAppEnabled(settings) && settings?.aiTools?.superasistenteQuoteDraftReminders === true
}

function formatWaitShort(ms: number): string {
  const minutes = Math.floor(ms / 60000)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  return hours === 1 ? '1 hora' : `${hours} horas`
}

export async function remindPendingQuoteDrafts(opts: { botId: string; settings: any; maxReminders?: number }): Promise<number> {
  let reminded = 0
  try {
    if (!quoteDraftRemindersEnabled(opts.settings)) return 0
    const targets = quoteDraftWhatsAppTargets(opts.settings)
    if (targets.length === 0) return 0
    const now = Date.now()
    const { data: drafts } = await supabaseAdmin
      .from('quoter_quotes')
      .select('*')
      .eq('bot_id', opts.botId)
      .eq('status', 'draft')
      .or('is_test.is.null,is_test.eq.false')

      .or(`created_at.gte.${new Date(now - QUOTE_DRAFT_MAX_AGE_MS).toISOString()},updated_at.gte.${new Date(now - QUOTE_DRAFT_MAX_AGE_MS).toISOString()}`)
      .order('created_at', { ascending: true })
      .limit(50)
    for (const draft of drafts || []) {
      if (reminded >= (opts.maxReminders ?? 10)) break
      if (!draft.conversation_id) continue

      const lastActivity = Math.max(
        new Date(draft.created_at).getTime(),
        draft.updated_at ? new Date(draft.updated_at).getTime() : 0,
        draft.locked_at ? new Date(draft.locked_at).getTime() : 0
      )
      if (now - lastActivity < QUOTE_DRAFT_REMINDER_AFTER_MS) continue
      if (now - lastActivity > QUOTE_DRAFT_MAX_AGE_MS) continue

      const { data: operatorMsg } = await supabaseAdmin
        .from('messages')
        .select('id')
        .eq('conversation_id', draft.conversation_id)
        .eq('sender', 'operator')
        .or('is_internal_note.is.null,is_internal_note.eq.false')
        .gt('created_at', new Date(lastActivity).toISOString())
        .limit(1)
      if (operatorMsg && operatorMsg.length > 0) continue

      const autoSendMin = quoteDraftAutoSendMinutes(opts.settings)
      const missing = [
        ...(Array.isArray(draft.not_found) ? draft.not_found.filter(Boolean) : []),
        ...((await countOpenProductProposals(opts.botId, draft.id)) > 0 ? ['productos esperando aprobación'] : []),

        ...(await draftSendBlockers(opts.botId, draft)).pendingInfo.map(i => `dato pendiente: ${i}`)
      ]

      const autoSendSince = Date.parse(String(opts.settings?.aiTools?.quoteDraftAutoSendSince || '')) || Number.POSITIVE_INFINITY
      if (autoSendMin > 0 && new Date(draft.created_at).getTime() >= autoSendSince && now - lastActivity >= autoSendMin * 60 * 1000 && missing.length === 0) {
        const res = await sendQuoterDraftToClient({ botId: opts.botId, draftId: draft.id, adminName: 'Envío automático', via: 'panel' })
        if (res.ok) {
          await supabaseAdmin.from('messages').insert({
            conversation_id: draft.conversation_id,
            bot_id: opts.botId,
            sender: 'bot',
            is_internal_note: true,
            content: `${QUOTE_DRAFT_REMINDER_PREFIX}: La cotización llevaba ${formatWaitShort(now - lastActivity)} sin corrección de ningún asesor — se le mandó al cliente automáticamente.`
          })
          reminded++
          continue
        }

        console.error('QUOTE_DRAFT_AUTOSEND: no se mandó', draft.id, (res as any).error)
      }

      const { data: previous } = await supabaseAdmin
        .from('messages')
        .select('created_at')
        .eq('conversation_id', draft.conversation_id)
        .eq('is_internal_note', true)
        .like('content', `${QUOTE_DRAFT_REMINDER_PREFIX}%`)

        .gt('created_at', new Date(lastActivity).toISOString())
        .order('created_at', { ascending: false })
      const count = previous?.length || 0
      if (count >= QUOTE_DRAFT_MAX_REMINDERS) continue
      if (count > 0 && now - new Date(previous![0].created_at).getTime() < QUOTE_DRAFT_REPEAT_MS) continue

      const waited = now - lastActivity
      const contactLabel = await contactLabelForConversation(draft.conversation_id)
      const comment = `⏰ Recordatorio: esta cotización lleva ${formatWaitShort(waited)} sin enviarse y el cliente está esperando.${autoSendMin > 0 && missing.length === 0 ? ` Si nadie la corrige, se le manda sola al cliente al cumplir ${formatWaitShort(autoSendMin * 60000)} sin cambios.` : ''}`
      const sentTo: string[] = []

      const viaWhatsApp = opts.settings?.aiTools?.quoteDraftRemindersWhatsApp === true
      if (viaWhatsApp) {
        for (const admin of targets) {
          const res = await sendQuoteDraftToAdmin({ botId: opts.botId, settings: opts.settings, draft, admin, contactLabel, comment })
          if (res.ok) sentTo.push(admin.name)
          else console.error('QUOTE_DRAFT_REMINDER: no se pudo mandar a', admin.name, res.error)
        }
      } else {
        const total = formatMoney(Number(draft.total) || 0, draft.currency || '$')
        const message = `⏰ La cotización de ${contactLabel} (${total}) lleva ${formatWaitShort(waited)} sin enviarse y el cliente está esperando.${missing.length ? ` Le falta: ${missing.join(', ')}.` : ''} Revísala y mándala desde la conversación.`
        try {
          const res = await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
            body: JSON.stringify({ botId: opts.botId, admins: targets.map(t => t.name), message, conversationId: draft.conversation_id, whatsapp: false })
          })
          if (res.ok) sentTo.push(...targets.map(t => t.name))
        } catch (err) {
          console.error('QUOTE_DRAFT_REMINDER: no se pudo avisar en la aplicación:', err)
        }
      }

      await supabaseAdmin.from('messages').insert({
        conversation_id: draft.conversation_id,
        bot_id: opts.botId,
        sender: 'bot',
        is_internal_note: true,
        content: `${QUOTE_DRAFT_REMINDER_PREFIX}: El borrador lleva ${formatWaitShort(waited)} sin enviarse — ${sentTo.length ? `se le recordó a ${sentTo.join(', ')}${viaWhatsApp ? '' : ' (en la aplicación)'}` : `no se pudo avisar a nadie${viaWhatsApp ? ' por WhatsApp' : ''}`}${count + 1 < QUOTE_DRAFT_MAX_REMINDERS ? '' : ' (último recordatorio)'}. ${autoSendMin > 0 ? (missing.length ? 'Le falta cotizar algún elemento, así que no se manda solo.' : `Si nadie la corrige, se le manda sola al cliente a ${autoSendMin >= 60 && autoSendMin % 60 === 0 ? `la${autoSendMin === 60 ? '' : 's'} ${autoSendMin / 60} hora${autoSendMin === 60 ? '' : 's'}` : `los ${autoSendMin} min`}.`) : 'No se le manda al cliente hasta que alguien toque "Enviar".'}`
      })
      if (sentTo.length) reminded++
    }
  } catch (err) {
    console.error('QUOTE_DRAFT_REMINDER: Error revisando borradores pendientes:', err)
  }
  return reminded
}
