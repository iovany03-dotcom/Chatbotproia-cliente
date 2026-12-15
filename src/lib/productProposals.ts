import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { APP_BASE_URL } from '@/lib/appConfig'
import { fetchGraphApiWithRetry, hasOpenWhatsAppWindow, sendWhatsAppText, sendWhatsAppTemplate, ensureAdminAssistantConversation, findConversationIdByPhone } from '@/lib/channelDelivery'
import { getSuperassistantTemplate } from '@/lib/superassistantTemplates'
import { formatMoney, recalcPercentLines } from '@/lib/quoterTools'
import { addQuoterCatalogItem } from '@/lib/mcpMediaTools'
import { contactLabelForConversation, sendQuoteDraftToAdmin } from '@/lib/quoteDraftWhatsApp'
import { sendQuoterDraftToClient, correctQuoterDraft } from '@/lib/quoterDraftActions'
import { qtyWithUnit, getUsableQuoterItems } from '@/lib/quoterTools'
import { draftSendBlockers, finishReviewRequest, linkToAudit, startReviewRequest, type DraftBlockers } from '@/lib/quoteAudit'
import { normalizeText, normalizeUsageType, parseVersionPart, sendButtonDecision, type UsageType } from '@/lib/quoteAuditLogic'

export const PRODUCT_APPROVE_PREFIX = 'pp_ok:'
export const PRODUCT_FIX_PREFIX = 'pp_fix:'

export const PRODUCT_SEND_PREFIX = 'pp_send:'

export const TYPED_SEND_RE = /^\s*(enviar|env[ií]a(la)?|m[aá]ndala|mandar|listo,? env[ií]a(la)?)\s*[.!]*\s*$/i
const BODY_MAX = 1024

export type ProductProposal = {
  id: string
  bot_id: string
  conversation_id: string | null
  draft_id: string | null
  name: string
  unit: string | null
  category: string | null
  description: string | null
  hints: string | null
  image_url: string | null
  supplier_url: string | null
  cost_price: number | null
  sale_price: number
  quantity: number
  replaces_not_found: string | null
  admin_name: string | null
  admin_phone: string | null
  status: 'pending' | 'correcting' | 'approving' | 'approved' | 'rejected'
  correction_note: string | null
  created_by: string | null
  usage_type?: UsageType | null
  approved_draft_version?: number | null
}

const OPEN_STATUSES = ['pending', 'correcting', 'approving']

export async function getPendingProposalsForDraft(botId: string, draftId: string): Promise<ProductProposal[]> {
  const { data } = await supabaseAdmin
    .from('quoter_product_proposals')
    .select('*')
    .eq('bot_id', botId)
    .eq('draft_id', draftId)
    .in('status', OPEN_STATUSES)
  return (data || []) as ProductProposal[]
}

export async function isDraftComplete(botId: string, draft: any, ignoreProposalId?: string): Promise<{ complete: boolean; missing: string[]; pendingProposals: string[]; pendingInfo: string[] }> {
  const b = await draftSendBlockers(botId, draft, ignoreProposalId)
  return { complete: b.complete, missing: b.missing, pendingProposals: b.pendingProposals.map(p => p.name), pendingInfo: b.pendingInfo }
}

function buildProposalText(p: ProductProposal, draft: any, contactLabel: string, header?: string, state?: DraftBlockers): string {
  const currency = draft?.currency || '$'
  const qty = Number(p.quantity) || 1
  const price = Number(p.sale_price)
  const approved = p.status === 'approved'
  const items: any[] = Array.isArray(draft?.items) ? draft.items : []
  const itemLines = items.map(it => `• ${it.name}: ${qtyWithUnit(it.quantity, it.unit, false)} × ${formatMoney(Number(it.unitPrice) || 0, currency)} = ${formatMoney(Number(it.subtotal) || 0, currency)}`)

  const proposedLine = `• 🆕 ${p.name}: ${qtyWithUnit(qty, p.unit || undefined, false)} × ${formatMoney(price, currency)} = ${formatMoney(price * qty, currency)}`
  const others = (state?.pendingProposals || []).filter(o => o.id !== p.id)
  const otherLines = others.map(o => `• ⏳ ${o.name}: ${qtyWithUnit(o.quantity, o.unit || undefined, false)} × ${formatMoney(o.sale_price, currency)} = ${formatMoney(o.sale_price * o.quantity, currency)}`)
  const current = Number(draft?.total) || 0
  const tentative = current + (approved ? 0 : price * qty) + others.reduce((s, o) => s + o.sale_price * o.quantity, 0)
  const missing = state?.missing || []
  const pendingInfo = state?.pendingInfo || []
  const lines = [
    ...(header ? [header, ''] : []),
    `👤 Cliente: ${contactLabel}`,
    ...(state?.arrangements ? [`🎈 Arreglos: ${state.arrangements}`] : []),
    '',
    `${approved ? '✅ Producto aprobado' : '🆕 Producto nuevo (por aprobar)'}: ${p.name}`,
    `Cantidad: ${qtyWithUnit(qty, p.unit || undefined, false)} — Precio de venta: ${formatMoney(price, currency)}${p.unit ? ` por ${p.unit}` : ''}`,
    ...(p.usage_type ? [`Tipo: ${p.usage_type === 'reutilizable' ? '♻️ Reutilizable (se renta, regresa)' : '🗑️ Desechable (se queda / se consume)'}`] : []),
    '',
    ...(draft
      ? [
          '🧮 Cotización completa:',
          ...itemLines,
          ...(approved ? [] : [proposedLine]),
          ...(otherLines.length ? ['Otros productos por aprobar:', ...otherLines] : []),
          '',
          `TOTAL ACTUAL: ${formatMoney(current, currency)}`,
          ...(approved && !others.length ? [] : [`TOTAL TENTATIVO: ${formatMoney(tentative, currency)}`]),
          ...(missing.length ? [`Sin cotizar: ${missing.join(', ')}`] : []),
          ...(pendingInfo.length ? [`📋 Información pendiente: ${pendingInfo.join('; ')}`] : [])
        ]
      : ['La cotización ya no está pendiente: si lo apruebas, solo se agrega al catálogo.']),
    '',
    'Aprobar: autoriza SOLO este producto y lo agrega al catálogo y a la cotización (no se manda al cliente).',
    'Enviar: le manda ESTA cotización al cliente (solo si ya no falta nada).',
    'Para corregir, responde a este mensaje con el cambio.'
  ]
  const text = lines.join('\n')
  return text.length > BODY_MAX ? `${text.slice(0, BODY_MAX - 1)}…` : text
}

function clientPhoto(draft: any, p: ProductProposal): string | null {
  const gallery: string[] = Array.isArray(draft?.image_urls) ? draft.image_urls.filter(Boolean) : []
  return (draft?.image_url ? String(draft.image_url) : null) || (gallery.length ? String(gallery[gallery.length - 1]) : null) || p.image_url || null
}

async function missingForDraft(botId: string, draft: any): Promise<string[]> {
  if (!draft) return []
  return (await draftSendBlockers(botId, draft)).blockers
}

async function uploadPhotoToWhatsApp(phoneId: string, token: string, imageUrl: string): Promise<{ id: string } | { error: string }> {
  try {
    const fileRes = await fetch(imageUrl)
    if (!fileRes.ok) return { error: `no se pudo descargar la foto (HTTP ${fileRes.status})` }
    const contentType = (fileRes.headers.get('content-type') || 'image/jpeg').split(';')[0].trim()
    if (!/^image\/(jpe?g|png)$/i.test(contentType)) return { error: `formato de foto no admitido por WhatsApp (${contentType}); solo JPG o PNG` }
    const bytes = Buffer.from(await fileRes.arrayBuffer())
    if (bytes.length === 0) return { error: 'la foto llegó vacía' }
    if (bytes.length > 5 * 1024 * 1024) return { error: 'la foto pesa más de 5 MB' }
    const form = new FormData()
    form.append('messaging_product', 'whatsapp')
    form.append('type', contentType)
    form.append('file', new Blob([bytes], { type: contentType }), contentType.endsWith('png') ? 'foto.png' : 'foto.jpg')
    const res = await fetch(`https://graph.facebook.com/v18.0/${phoneId}/media`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form })
    const data: any = await res.json().catch(() => ({}))
    if (!res.ok || !data?.id) return { error: `WhatsApp no aceptó la foto: ${String(data?.error?.message || res.status).slice(0, 200)}` }
    return { id: String(data.id) }
  } catch (err: any) {
    return { error: `no se pudo subir la foto: ${err?.message || err}` }
  }
}

async function sendProposalButtons(opts: { phoneId: string; token: string; to: string; body: string; imageUrl?: string | null; proposalId: string; draftId?: string | null; draftVersion?: number | null }): Promise<{ ok: true; wamid?: string } | { ok: false; error: string }> {
  let mediaId: string | null = null
  if (opts.imageUrl) {
    const up = await uploadPhotoToWhatsApp(opts.phoneId, opts.token, opts.imageUrl)
    if ('error' in up) return { ok: false, error: `No se mandó la notificación: falló la foto del cliente — ${up.error}.` }
    mediaId = up.id
  }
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
        ...(mediaId ? { header: { type: 'image', image: { id: mediaId } } } : {}),
        body: { text: opts.body },
        action: {
          buttons: [
            { type: 'reply', reply: { id: `${PRODUCT_APPROVE_PREFIX}${opts.proposalId}`, title: 'Aprobar' } },

            ...(opts.draftId ? [{ type: 'reply', reply: { id: `${PRODUCT_SEND_PREFIX}${opts.draftId}:${opts.proposalId}${Number(opts.draftVersion) > 0 ? `:v${Number(opts.draftVersion)}` : ''}`, title: 'Enviar' } }] : [])
          ]
        }
      }
    })
  })
  if (!res.ok) return { ok: false, error: `WhatsApp rechazó la notificación: ${(await res.text()).slice(0, 300)}` }
  const data = await res.json()
  return { ok: true, wamid: data?.messages?.[0]?.id as string | undefined }
}

async function recordProposalMessage(opts: { botId: string; settings: any; proposal: ProductProposal; adminName: string; adminPhone: string; content: string; wamid: string; draftId?: string | null }) {
  const payload = { product_proposal_id: opts.proposal.id, product_proposal_admin_phone: opts.adminPhone, meta_message_id: opts.wamid, ...(opts.draftId ? { product_proposal_draft_id: opts.draftId } : {}) }
  const adminConversationId = opts.settings?.aiTools?.superasistenteAdminChatsInAssistantTab === true
    ? await ensureAdminAssistantConversation(opts.botId, opts.adminName, opts.adminPhone)
    : await findConversationIdByPhone(opts.botId, opts.adminPhone)
  if (adminConversationId && adminConversationId !== opts.proposal.conversation_id) {
    await supabaseAdmin.from('messages').insert({ conversation_id: adminConversationId, bot_id: opts.botId, sender: 'bot', content: opts.content, external_id: opts.wamid, payload })
  } else if (opts.proposal.conversation_id) {
    await supabaseAdmin.from('messages').insert({ conversation_id: opts.proposal.conversation_id, bot_id: opts.botId, sender: 'bot', content: opts.content, is_internal_note: true, external_id: opts.wamid, payload })
  }
}

async function loadDraft(proposal: ProductProposal): Promise<any | null> {
  if (proposal.draft_id) {
    const { data } = await supabaseAdmin.from('quoter_quotes').select('*').eq('id', proposal.draft_id).maybeSingle()
    if (data?.status === 'draft') return data
  }

  if (!proposal.conversation_id) return null
  const { data } = await supabaseAdmin
    .from('quoter_quotes')
    .select('*')
    .eq('bot_id', proposal.bot_id)
    .eq('conversation_id', proposal.conversation_id)
    .eq('status', 'draft')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return data || null
}

export async function sendProposalToAdmin(opts: { botId: string; settings: any; proposal: ProductProposal; header?: string; requestedBy?: string; idempotencyKey?: string }): Promise<{ ok: boolean; error?: string; withPhoto?: boolean; viaTemplate?: boolean; requestId?: string; duplicate?: any }> {
  const { botId, settings, proposal } = opts
  const phoneId = settings?.connectedWhatsAppPhoneId
  const token = settings?.connectedWhatsAppToken
  if (!phoneId || !token) return { ok: false, error: 'El bot no tiene WhatsApp conectado.' }
  const adminPhone = String(proposal.admin_phone || '').replace(/\D/g, '')
  const adminName = String(proposal.admin_name || 'Asesor')
  if (!adminPhone) return { ok: false, error: 'La propuesta no tiene a qué teléfono mandarse.' }
  const draft = await loadDraft(proposal)
  const contactLabel = proposal.conversation_id ? await contactLabelForConversation(proposal.conversation_id) : 'un cliente'
  const state = draft ? await draftSendBlockers(botId, draft) : undefined
  const body = buildProposalText(proposal, draft, contactLabel, opts.header, state)
  const windowOpen = await hasOpenWhatsAppWindow(botId, adminPhone)
  const current = Number(draft?.total) || 0

  const request = await startReviewRequest({
    botId, quoteId: draft?.id || proposal.draft_id, conversationId: proposal.conversation_id, kind: 'producto', proposalId: proposal.id,
    recipientName: adminName, recipientPhone: adminPhone, quoteVersion: Number(draft?.version) || null, total: current,
    tentativeTotal: current + (proposal.status === 'approved' ? 0 : Number(proposal.sale_price) * (Number(proposal.quantity) || 1)) + (state?.pendingProposals || []).filter(o => o.id !== proposal.id).reduce((s, o) => s + o.sale_price * o.quantity, 0),
    withSendButton: windowOpen && !!draft, requestedBy: opts.requestedBy || null, idempotencyKey: opts.idempotencyKey || null
  })
  if ('duplicate' in request) return { ok: true, duplicate: request.duplicate, requestId: request.duplicate.id }
  const requestId = request.id
  let wamid: string | undefined
  let recorded = body
  if (windowOpen) {
    const photo = clientPhoto(draft, proposal)
    const res = await sendProposalButtons({ phoneId, token, to: adminPhone, body, imageUrl: photo, proposalId: proposal.id, draftId: draft?.id || null, draftVersion: Number(draft?.version) || null })
    if (res.ok === false) { await finishReviewRequest(requestId, { status: 'failed', error: res.error }); return { ok: false, error: res.error, requestId } }
    wamid = res.wamid
    if (wamid) await recordProposalMessage({ botId, settings, proposal, adminName, adminPhone, content: body, wamid, draftId: draft?.id || null })
    await finishReviewRequest(requestId, { status: 'sent', wamid: wamid || null })
    if (requestId && draft?.id) await linkToAudit(botId, { id: draft.id, conversation_id: draft.conversation_id }, 'review_request_ids', requestId, `aprobación de "${proposal.name}" a ${adminName}`)
    return { ok: true, withPhoto: !!photo, requestId }
  }
  const question = `Producto nuevo para aprobar: ${proposal.name} a ${formatMoney(Number(proposal.sale_price), draft?.currency || '$')}. Responde a este mensaje con "ver" para recibirlo con la foto, la cotización completa y los botones Aprobar / Enviar.`
  const tpl = getSuperassistantTemplate(settings, 'cotizacionBorrador')
  const res = await sendWhatsAppTemplate({ phoneId, token, to: adminPhone, templateName: tpl.name, language: tpl.language, bodyParams: [contactLabel, question] })
  if (!res.ok) { await finishReviewRequest(requestId, { status: 'failed', error: res.error }); return { ok: false, error: res.error, requestId } }
  wamid = res.wamid
  recorded = `🦸 Nueva pregunta de ${contactLabel}:\n\n"${question}"`
  if (wamid) await recordProposalMessage({ botId, settings, proposal, adminName, adminPhone, content: recorded, wamid, draftId: draft?.id || null })
  await finishReviewRequest(requestId, { status: 'template', wamid: wamid || null })
  if (requestId && draft?.id) await linkToAudit(botId, { id: draft.id, conversation_id: draft.conversation_id }, 'review_request_ids', requestId, `aprobación de "${proposal.name}" a ${adminName} (plantilla, ventana cerrada)`)
  return { ok: true, viaTemplate: true, requestId }
}

export async function createAndSendProductProposal(opts: {
  botId: string
  settings: any
  conversationId: string
  admin: { name: string; phone: string }
  fields: {
    name: string
    salePrice: number
    quantity: number
    costPrice?: number | null
    supplierUrl?: string
    unit?: string
    category?: string
    description?: string
    hints?: string
    imageUrl?: string | null
    replacesNotFound?: string
    createdBy?: string
    usageType?: UsageType | null
  }
}): Promise<{ ok: true; proposal: ProductProposal; draft: any | null } | { ok: false; error: string; duplicateOf?: string }> {
  const { botId, settings, conversationId, admin, fields } = opts
  const { data: draft } = await supabaseAdmin
    .from('quoter_quotes')
    .select('*')
    .eq('bot_id', botId)
    .eq('conversation_id', conversationId)
    .eq('status', 'draft')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!draft) return { ok: false, error: 'Esa conversación no tiene una cotización pendiente (en borrador); no se mandó nada.' }

  const { data: sameRows } = await supabaseAdmin.from('quoter_product_proposals').select('id, name, status').eq('bot_id', botId).eq('draft_id', draft.id).in('status', [...OPEN_STATUSES, 'approved'])
  const same = ((sameRows || []) as any[]).find(p => normalizeText(p.name) === normalizeText(fields.name))
  if (same) {
    return { ok: false, duplicateOf: same.id, error: same.status === 'approved'
      ? `"${same.name}" ya se aprobó para esta cotización (propuesta ${same.id}); no se volvió a mandar.`
      : `Ya hay una propuesta abierta de "${same.name}" para esta cotización (id ${same.id}, ${same.status}). Espera a que la aprueben o corrijan.` }
  }

  const { data: botRow } = await supabaseAdmin.from('bots').select('quoter:settings->quoter').eq('id', botId).maybeSingle()
  const inCatalog = getUsableQuoterItems((botRow as any)?.quoter || {}).find((it: any) => normalizeText(it.name) === normalizeText(fields.name))
  if (inCatalog) return { ok: false, error: `"${inCatalog.name}" ya existe en el catálogo (producto_id ${inCatalog.id}, ${formatMoney(Number(inCatalog.price), draft.currency || '$')}${inCatalog.unit ? ` por ${inCatalog.unit}` : ''}). No necesita aprobación: agrégalo con modificar_borrador_directo.` }
  const { data: row, error } = await supabaseAdmin.from('quoter_product_proposals').insert({
    bot_id: botId,
    conversation_id: conversationId,
    draft_id: draft.id,
    name: fields.name.trim(),
    unit: fields.unit?.trim() || null,
    category: fields.category?.trim() || null,
    description: fields.description?.trim() || null,
    hints: fields.hints?.trim() || null,
    image_url: fields.imageUrl || null,
    supplier_url: fields.supplierUrl?.trim() || null,
    cost_price: fields.costPrice ?? null,
    sale_price: fields.salePrice,
    quantity: fields.quantity,
    replaces_not_found: fields.replacesNotFound?.trim() || null,
    admin_name: admin.name,
    admin_phone: admin.phone,
    created_by: fields.createdBy || 'ChatGPT (MCP)',
    usage_type: fields.usageType || null
  }).select('*').single()
  if (error || !row) return { ok: false, error: `No se pudo guardar la propuesta: ${error?.message || 'sin respuesta'}` }
  const proposal = row as ProductProposal
  await linkToAudit(botId, { id: draft.id, conversation_id: draft.conversation_id }, 'proposal_ids', proposal.id, `propuesta "${proposal.name}" (${formatMoney(Number(proposal.sale_price), draft.currency || '$')} × ${proposal.quantity}) por ${proposal.created_by}`, { create: true })
  const sent = await sendProposalToAdmin({ botId, settings, proposal, requestedBy: fields.createdBy })
  if (!sent.ok) {
    await supabaseAdmin.from('quoter_product_proposals').update({ status: 'rejected', result_note: `No se pudo mandar por WhatsApp: ${sent.error}`, updated_at: new Date().toISOString() }).eq('id', proposal.id)
    return { ok: false, error: `No se pudo mandar por WhatsApp a ${admin.name}: ${sent.error}` }
  }
  await supabaseAdmin.from('messages').insert({
    conversation_id: conversationId, bot_id: botId, sender: 'bot', is_internal_note: true,
    content: `🛒 [Cotizador]: ${proposal.created_by} mandó a aprobación de ${admin.name} el producto "${proposal.name}" (${formatMoney(Number(proposal.sale_price), draft.currency || '$')} × ${proposal.quantity}).`
  })
  return { ok: true, proposal, draft }
}

export type ProposalPatch = Partial<{
  name: string; sale_price: number; cost_price: number | null; quantity: number; supplier_url: string | null
  image_url: string | null; unit: string | null; category: string | null; description: string | null; hints: string | null
  replaces_not_found: string | null; usage_type: UsageType | null; admin_name: string; admin_phone: string
}>

export async function updateProductProposal(opts: { botId: string; settings: any; proposalId: string; patch: ProposalPatch; editor: string; reason?: string; resend?: boolean }): Promise<{ ok: true; proposal: ProductProposal; changed: string[]; resent: boolean; resendError?: string } | { ok: false; error: string }> {
  const { data: current } = await supabaseAdmin.from('quoter_product_proposals').select('*').eq('id', opts.proposalId).eq('bot_id', opts.botId).maybeSingle()
  if (!current) return { ok: false, error: 'No encontré esa propuesta en este negocio.' }
  if (!['pending', 'correcting'].includes(current.status)) return { ok: false, error: `Esa propuesta ya no está pendiente (${current.status}); no se puede corregir. Si hace falta, manda una nueva.` }
  const changed: string[] = []
  const update: Record<string, any> = {}
  for (const [k, v] of Object.entries(opts.patch)) {
    if (v === undefined) continue
    const before = (current as any)[k]
    const same = typeof v === 'number' || typeof before === 'number' ? Number(before) === Number(v) && before !== null : String(before ?? '') === String(v ?? '')
    if (!same) { update[k] = v; changed.push(k) }
  }
  if (update.name) {
    const { data: others } = await supabaseAdmin.from('quoter_product_proposals').select('id, name').eq('bot_id', opts.botId).eq('draft_id', current.draft_id).in('status', [...OPEN_STATUSES, 'approved']).neq('id', current.id)
    const dup = ((others || []) as any[]).find(o => normalizeText(o.name) === normalizeText(update.name))
    if (dup) return { ok: false, error: `Ya hay otra propuesta de "${dup.name}" en esta cotización (${dup.id}).` }
  }
  if (!changed.length) return { ok: true, proposal: current as ProductProposal, changed, resent: false }
  const note = `${opts.editor}: corrigió ${changed.join(', ')}${opts.reason ? ` — ${opts.reason.slice(0, 200)}` : ''}`
  const { data: saved, error } = await supabaseAdmin.from('quoter_product_proposals')
    .update({ ...update, status: 'pending', correction_note: note.slice(0, 500), updated_at: new Date().toISOString() })
    .eq('id', current.id).in('status', ['pending', 'correcting']).select('*')
  if (error) return { ok: false, error: `No se pudo guardar: ${error.message}` }
  const proposal = ((saved || [])[0] || null) as ProductProposal | null
  if (!proposal) return { ok: false, error: 'La propuesta cambió de estado mientras se corregía (quizá ya la aprobaron); no se cambió nada.' }
  if (proposal.conversation_id) {
    await supabaseAdmin.from('messages').insert({
      conversation_id: proposal.conversation_id, bot_id: opts.botId, sender: 'bot', is_internal_note: true,
      content: `🛒 [Cotizador]: ${opts.editor} corrigió la propuesta "${proposal.name}" (${changed.join(', ')}) — venta ${formatMoney(Number(proposal.sale_price), '$')} × ${proposal.quantity}.`
    })
  }
  if (opts.resend === false) return { ok: true, proposal, changed, resent: false }
  const res = await sendProposalToAdmin({ botId: opts.botId, settings: opts.settings, proposal, header: `✏️ Propuesta corregida (${changed.join(', ')})`, requestedBy: opts.editor })
  return { ok: true, proposal, changed, resent: res.ok, ...(res.ok ? {} : { resendError: res.error }) }
}

export async function approveProductProposal(opts: { botId: string; settings: any; proposalId: string; approvedBy: string }): Promise<{ ok: boolean; message: string; draft?: any }> {
  const { botId, settings, proposalId, approvedBy } = opts
  const nowIso = new Date().toISOString()

  const { data: claimed } = await supabaseAdmin
    .from('quoter_product_proposals')
    .update({ status: 'approving', updated_at: nowIso })
    .eq('id', proposalId)
    .eq('bot_id', botId)
    .in('status', ['pending', 'correcting'])
    .select('*')
  const proposal = (claimed || [])[0] as ProductProposal | undefined
  if (!proposal) {
    const { data: current } = await supabaseAdmin.from('quoter_product_proposals').select('name, status, approved_by').eq('id', proposalId).eq('bot_id', botId).maybeSingle()
    if (!current) return { ok: false, message: '⚠️ No encontré esa propuesta de producto.' }
    if (current.status === 'approved') return { ok: false, message: `Esa propuesta ("${current.name}") ya la aprobó ${current.approved_by || 'alguien'}; no se volvió a agregar.` }
    if (current.status === 'approving') return { ok: false, message: `La propuesta "${current.name}" ya se está aprobando.` }
    return { ok: false, message: `La propuesta "${current.name}" ya no está pendiente (${current.status}).` }
  }
  const fail = async (msg: string) => {
    await supabaseAdmin.from('quoter_product_proposals').update({ status: 'pending', updated_at: new Date().toISOString() }).eq('id', proposal.id)
    return { ok: false, message: `⚠️ ${msg}` }
  }

  let catalogNote = ''
  let unitPrice = Number(proposal.sale_price)
  let itemName = proposal.name
  let itemUnit = proposal.unit || undefined
  const added = await addQuoterCatalogItem(botId, {
    nombre: proposal.name,
    precio: Number(proposal.sale_price),
    precioCompra: proposal.cost_price !== null ? Number(proposal.cost_price) : null,
    linkCompra: proposal.supplier_url || '',
    unidad: proposal.unit || '',
    categoria: proposal.category || 'Agregado por ChatGPT',
    descripcion: proposal.description || '',
    comoReconocerlo: proposal.hints || '',
    imageUrls: proposal.image_url ? [proposal.image_url] : [],
    tipoUso: proposal.usage_type || null
  })
  if (added.ok === false) {
    if (!added.existing) return fail(added.error)
    unitPrice = Number(added.existing.price)
    itemName = String(added.existing.name)
    itemUnit = added.existing.unit || itemUnit
    catalogNote = `"${itemName}" ya estaba en el catálogo a ${formatMoney(unitPrice, '$')}; se usó ese precio.`
  } else {
    catalogNote = `"${itemName}" se agregó al catálogo a ${formatMoney(unitPrice, '$')}.`
  }

  const draft = await loadDraft(proposal)
  let draftNote = 'La cotización ya no está pendiente, así que solo se agregó al catálogo.'
  let updatedDraft: any = null
  if (draft) {
    const qty = Number(proposal.quantity) || 1
    const items: any[] = Array.isArray(draft.items) ? [...draft.items] : []
    const idx = items.findIndex(it => String(it.name || '').trim().toLowerCase() === itemName.trim().toLowerCase())
    if (idx >= 0) {
      const q = (Number(items[idx].quantity) || 0) + qty
      items[idx] = { ...items[idx], quantity: q, unitPrice, subtotal: unitPrice * q }
    } else {
      items.push({ name: itemName, quantity: qty, ...(itemUnit ? { unit: itemUnit } : {}), unitPrice, subtotal: unitPrice * qty })
    }

    const recalculated = recalcPercentLines(items, Array.isArray(settings?.quoter?.items) ? settings.quoter.items : [])
    items.splice(0, items.length, ...recalculated.items)
    const total = recalculated.total
    const target = String(proposal.replaces_not_found || proposal.name).trim().toLowerCase()
    const notFound = (Array.isArray(draft.not_found) ? draft.not_found : []).filter((n: string) => {
      const v = String(n || '').trim().toLowerCase()
      return v && v !== target && !(target && (v.includes(target) || target.includes(v)))
    })
    const { data: saved, error } = await supabaseAdmin
      .from('quoter_quotes')
      .update({ items, total, not_found: notFound, updated_at: new Date().toISOString() })
      .eq('id', draft.id)
      .eq('status', 'draft')
      .select('*')
    if (error) return fail(`No se pudo actualizar la cotización: ${error.message}`)
    updatedDraft = (saved || [])[0] || null
    if (updatedDraft) {
      draftNote = `Cotización actualizada: nuevo total ${formatMoney(total, updatedDraft.currency || '$')}.`
      await supabaseAdmin.from('messages').insert({
        conversation_id: updatedDraft.conversation_id, bot_id: botId, sender: 'bot', is_internal_note: true,
        content: `🛒 [Cotizador]: ${approvedBy} aprobó "${itemName}" (${formatMoney(unitPrice, updatedDraft.currency || '$')} × ${qty}) — se agregó a la cotización. Nuevo total ${formatMoney(total, updatedDraft.currency || '$')}.`
      })
    } else {
      draftNote = 'La cotización cambió mientras se aprobaba (ya se envió o se reemplazó); solo se agregó al catálogo.'
    }
  }

  await supabaseAdmin.from('quoter_product_proposals').update({
    status: 'approved', approved_by: approvedBy, approved_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    draft_id: updatedDraft?.id || proposal.draft_id, result_note: `${catalogNote} ${draftNote}`.trim(),
    approved_draft_version: Number(updatedDraft?.version) || null
  }).eq('id', proposal.id)

  let tail = ''
  if (updatedDraft) {
    const missing = await missingForDraft(botId, updatedDraft)
    tail = missing.length
      ? `\n\nTodavía falta antes de enviar: ${missing.join(', ')}.`
      : '\n\nYa no falta nada: cuando quieras, toca "Enviar" en el mensaje de la cotización para mandársela al cliente.'
  }
  void settings
  return { ok: true, message: `✅ Aprobado. ${catalogNote} ${draftNote}${tail}`, draft: updatedDraft }
}

export async function startProposalCorrection(botId: string, proposalId: string): Promise<string> {
  const { data } = await supabaseAdmin
    .from('quoter_product_proposals')
    .update({ status: 'correcting', updated_at: new Date().toISOString() })
    .eq('id', proposalId)
    .eq('bot_id', botId)
    .in('status', ['pending', 'correcting'])
    .select('name')
  const p = (data || [])[0]
  if (!p) return 'Esa propuesta ya no está pendiente.'
  return `✏️ Responde a ESTE mensaje de la propuesta ("${p.name}") con lo que hay que cambiar, por ejemplo:\n• precio 450\n• compra 300\n• cantidad 3\n• nombre Arco de flores blancas\n\nTe la regreso corregida con los botones.`
}

const REMOVE_RE = /\b(quita(r|le|lo|la)?|qu[ií]ta(lo|la|le)|elimina(r|lo|la)?|borra(r|lo|la)?|descarta(r|lo|la)?|rechaza(r|lo|la|do)?|sin|no\s+(lleva|tiene|va|incluye|necesita|aplica|apruebo|se\s+ocupa|lo\s+quiere|la\s+quiere))\b/i
const NAME_STOPWORDS = new Set(['para', 'con', 'del', 'los', 'las', 'globo', 'globos', 'por', 'una', 'uno', 'prueba', 'pieza', 'piezas'])
const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
function wantsToRemoveProposal(text: string, proposalName: string): boolean {
  const t = norm(text)
  if (/^\s*(rechazar|rechazado|rechazada|no\s+aprobar|no\s+aprobado|descartar|descartado)\s*[.!]*\s*$/.test(t)) return true
  if (!REMOVE_RE.test(t)) return false
  const tokens = norm(proposalName).split(/[^a-z0-9]+/).filter(w => w.length > 3 && !NAME_STOPWORDS.has(w))
  return tokens.some(w => t.includes(w)) || /\b(producto nuevo|ese producto|este producto|lo nuevo|la propuesta|esa propuesta)\b/.test(t)
}

async function rejectProposalAndResend(opts: { botId: string; settings: any; proposal: ProductProposal; text: string; adminName: string; adminPhone: string }): Promise<string | null> {
  const { botId, settings, proposal } = opts
  const { data: claimed } = await supabaseAdmin
    .from('quoter_product_proposals')
    .update({ status: 'rejected', correction_note: `${opts.adminName}: "${opts.text.slice(0, 300)}"`, result_note: `Descartado por ${opts.adminName}.`, updated_at: new Date().toISOString() })
    .eq('id', proposal.id)
    .in('status', ['pending', 'correcting'])
    .select('id')
  if (!claimed || claimed.length === 0) return 'Esa propuesta ya no está pendiente; no cambié nada.'
  const draft = await loadDraft(proposal)
  if (!draft) return `❌ Descarté "${proposal.name}". La cotización ya no está pendiente, así que no hay nada más que actualizar.`

  let current = draft
  if (proposal.replaces_not_found) {
    const target = norm(String(proposal.replaces_not_found)).trim()
    const notFound = (Array.isArray(draft.not_found) ? draft.not_found : []).filter((n: string) => norm(String(n || '')).trim() !== target)
    const { data: saved } = await supabaseAdmin.from('quoter_quotes').update({ not_found: notFound, updated_at: new Date().toISOString() }).eq('id', draft.id).eq('status', 'draft').select('*')
    current = (saved || [])[0] || draft
  }
  await supabaseAdmin.from('messages').insert({
    conversation_id: current.conversation_id, bot_id: botId, sender: 'bot', is_internal_note: true,
    content: `🛒 [Cotizador]: ${opts.adminName} descartó el producto propuesto "${proposal.name}": "${opts.text.slice(0, 200)}"`
  })
  const state = await isDraftComplete(botId, current)
  const label = current.conversation_id ? await contactLabelForConversation(current.conversation_id) : 'un cliente'
  const sent = await sendQuoteDraftToAdmin({
    botId,
    settings,
    draft: current,
    admin: { name: opts.adminName, phone: opts.adminPhone.replace(/\D/g, '') },
    contactLabel: label,
    comment: `❌ Descarté "${proposal.name}". Así queda la cotización${state.complete ? '' : ` (todavía falta: ${[...state.missing, ...state.pendingProposals.map(n => `aprobar "${n}"`)].join(', ')})`}.`,
    withSendButton: state.complete
  })
  return sent.ok ? null : `❌ Descarté "${proposal.name}", pero no pude mandarte la cotización actualizada: ${sent.error}`
}

export async function applyProposalCorrection(opts: { botId: string; settings: any; proposalId: string; text: string; adminName: string; adminPhone?: string }): Promise<string | null> {
  const text = String(opts.text || '').trim()
  const { data: p } = await supabaseAdmin.from('quoter_product_proposals').select('*').eq('id', opts.proposalId).eq('bot_id', opts.botId).maybeSingle()
  if (!p) return '⚠️ No encontré esa propuesta.'
  if (/^\s*(ver|verla|s[ií]|ok)\s*[.!]*\s*$/i.test(text)) {
    const res = await sendProposalToAdmin({ botId: opts.botId, settings: opts.settings, proposal: p as ProductProposal })
    return res.ok ? null : `⚠️ No se pudo mostrar: ${res.error}`
  }
  const proposalOpen = ['pending', 'correcting'].includes(p.status)
  if (proposalOpen && wantsToRemoveProposal(text, p.name)) {
    return rejectProposalAndResend({ botId: opts.botId, settings: opts.settings, proposal: p as ProductProposal, text, adminName: opts.adminName, adminPhone: opts.adminPhone || String(p.admin_phone || '') })
  }
  const num = (re: RegExp) => { const m = text.match(re); return m ? Number(m[1].replace(/,/g, '')) : null }
  const patch: Record<string, any> = {}
  if (proposalOpen) {
    const venta = num(/^\s*(?:precio(?:\s+de)?(?:\s+venta)?|venta)\s*[:=]?\s*\$?\s*([\d,]+(?:\.\d+)?)\s*$/i)
    const compra = num(/^\s*compra\s*[:=]?\s*\$?\s*([\d,]+(?:\.\d+)?)\s*$/i)
    const cantidad = num(/^\s*cantidad\s*[:=]?\s*([\d,]+(?:\.\d+)?)\s*$/i)
    const nombre = text.match(/^\s*nombre\s*[:=]?\s*(.+)$/i)?.[1]?.trim()
    if (venta !== null && Number.isFinite(venta)) patch.sale_price = venta
    if (compra !== null && Number.isFinite(compra)) patch.cost_price = compra
    if (cantidad !== null && Number.isFinite(cantidad) && cantidad > 0) patch.quantity = cantidad
    if (nombre) patch.name = nombre.slice(0, 120)
  }
  if (Object.keys(patch).length > 0) {
    await supabaseAdmin.from('quoter_product_proposals').update({
      ...patch,
      status: 'pending',
      correction_note: `${opts.adminName}: "${text.slice(0, 300)}"`,
      updated_at: new Date().toISOString()
    }).eq('id', opts.proposalId)
  } else {
    const draft = await loadDraft(p as ProductProposal)
    if (!draft) return 'Esa cotización ya no está pendiente (ya se mandó o se reemplazó); no cambié nada.'
    const before = JSON.stringify({ items: draft.items, total: Number(draft.total), notFound: draft.not_found })
    const corrected = await correctQuoterDraft({ botId: opts.botId, draftId: draft.id, correctionText: text, adminName: opts.adminName })
    if (corrected.ok === false) return `⚠️ ${corrected.error}`
    const after = JSON.stringify({ items: corrected.draft?.items, total: Number(corrected.draft?.total), notFound: corrected.draft?.not_found })

    if (before === after) {
      return `No cambié nada con "${text.slice(0, 120)}": no encontré eso en la cotización.${corrected.assistantReply ? `\n${String(corrected.assistantReply).slice(0, 400)}` : ''}\nPara quitar el producto nuevo escribe por ejemplo "quita ${p.name}".`
    }
    await supabaseAdmin.from('messages').insert({
      conversation_id: draft.conversation_id, bot_id: opts.botId, sender: 'bot', is_internal_note: true,
      content: `🧮 [Cotizador]: ${opts.adminName} corrigió la cotización por WhatsApp: "${text.slice(0, 300)}"`
    })
    if (corrected.draft?.id && corrected.draft.id !== p.draft_id) {
      await supabaseAdmin.from('quoter_product_proposals').update({ draft_id: corrected.draft.id, updated_at: new Date().toISOString() }).eq('id', opts.proposalId)
    }
  }
  const { data: fresh } = await supabaseAdmin.from('quoter_product_proposals').select('*').eq('id', opts.proposalId).maybeSingle()
  const res = await sendProposalToAdmin({ botId: opts.botId, settings: opts.settings, proposal: fresh as ProductProposal, header: '✏️ Cotización actualizada' })
  return res.ok ? null : `⚠️ Guardé la corrección pero no pude mostrártela: ${res.error}`
}

async function sendDraftFromProposalButton(opts: { botId: string; settings: any; draftId: string; adminName: string; proposalId?: string; buttonVersion?: number | null }): Promise<string> {
  const { data: draft } = await supabaseAdmin.from('quoter_quotes').select('*').eq('id', opts.draftId).eq('bot_id', opts.botId).maybeSingle()
  if (!draft) return '⚠️ No encontré esa cotización.'
  if (draft.status !== 'draft') {
    return draft.status === 'sent'
      ? `Esa cotización ya se le mandó al cliente${draft.sent_by ? ` (la mandó ${draft.sent_by})` : ''}; no se volvió a mandar.`
      : 'Esa cotización fue reemplazada por una más nueva; no se mandó. Usa el mensaje más reciente.'
  }

  const { data: prop } = opts.proposalId ? await supabaseAdmin.from('quoter_product_proposals').select('*').eq('id', opts.proposalId).eq('bot_id', opts.botId).maybeSingle() : { data: null }
  const decision = sendButtonDecision({
    currentVersion: Number(draft.version) || null,
    buttonVersion: opts.buttonVersion ?? null,
    allowedVersions: [prop?.approved_draft_version],
    blockers: await missingForDraft(opts.botId, draft)
  })
  if (decision.ok === false && decision.reason === 'incompleta') return `⛔ No se mandó: todavía falta ${decision.detail}. Cuando esté completa vuelve a tocar "Enviar".`
  if (decision.ok === false) {
    if (prop) {
      const res = await sendProposalToAdmin({ botId: opts.botId, settings: opts.settings, proposal: prop as ProductProposal, header: '⚠️ La cotización cambió desde el mensaje que tocaste. Esta es la versión actual: revísala y toca "Enviar" aquí.' })
      return res.ok ? '⛔ No se mandó: la cotización cambió después de ese mensaje. Te acabo de mandar la versión actual.' : `⛔ No se mandó: la cotización cambió después de ese mensaje y no pude mandarte la actual (${res.error}).`
    }
    return '⛔ No se mandó: la cotización cambió después de ese mensaje. Usa el mensaje más reciente.'
  }
  const res = await sendQuoterDraftToClient({ botId: opts.botId, draftId: draft.id, adminName: opts.adminName, via: 'whatsapp' })
  if (res.ok === false) return `⚠️ No se pudo mandar: ${res.error}`
  const label = draft.conversation_id ? await contactLabelForConversation(draft.conversation_id) : 'el cliente'
  return `✅ Listo, ya le mandé a ${label} la cotización de ${formatMoney(Number(draft.total) || 0, draft.currency || '$')}.`
}

export async function findCorrectingProposalForAdmin(botId: string, senderPhone: string): Promise<string | null> {
  const tail = String(senderPhone || '').replace(/\D/g, '').slice(-10)
  if (!tail) return null
  const since = new Date(Date.now() - 30 * 60 * 1000).toISOString()
  const { data } = await supabaseAdmin
    .from('quoter_product_proposals')
    .select('id, admin_phone')
    .eq('bot_id', botId)
    .eq('status', 'correcting')
    .gte('updated_at', since)
    .order('updated_at', { ascending: false })
    .limit(10)
  const row = (data || []).find((r: any) => String(r.admin_phone || '').replace(/\D/g, '').slice(-10) === tail)
  return row ? String(row.id) : null
}

export async function handleProductProposalReply(opts: { botId: string; settings: any; proposalId: string; adminPhone: string; text: string; buttonId?: string | null }): Promise<string | null> {
  const admins: any[] = Array.isArray(opts.settings?.admins) ? opts.settings.admins : []
  const tail = opts.adminPhone.replace(/\D/g, '').slice(-10)
  const adminName = String(admins.find(a => String(a?.phone || '').replace(/\D/g, '').slice(-10) === tail)?.name || 'Asesor').trim()
  const buttonId = String(opts.buttonId || '')
  const text = String(opts.text || '').trim()

  if (buttonId.startsWith(PRODUCT_SEND_PREFIX)) {
    const [draftId, proposalFromButton, versionPart] = buttonId.slice(PRODUCT_SEND_PREFIX.length).split(':')

    if (proposalFromButton && proposalFromButton !== opts.proposalId) return '⛔ No se mandó: el botón no corresponde a esta propuesta. Usa el mensaje más reciente.'
    if (proposalFromButton) {
      const { data: prop } = await supabaseAdmin.from('quoter_product_proposals').select('draft_id').eq('id', proposalFromButton).eq('bot_id', opts.botId).maybeSingle()
      if (prop?.draft_id && prop.draft_id !== draftId) return '⛔ No se mandó: esta cotización ya cambió (hay una más nueva). Usa el mensaje más reciente.'
    }
    return sendDraftFromProposalButton({ botId: opts.botId, settings: opts.settings, draftId, adminName, proposalId: proposalFromButton || opts.proposalId, buttonVersion: parseVersionPart(versionPart) })
  }
  if (buttonId.startsWith(PRODUCT_APPROVE_PREFIX) || /^\s*(aprobar|aprobado|apruebo)\s*[.!]*\s*$/i.test(text)) {
    const proposalId = buttonId.startsWith(PRODUCT_APPROVE_PREFIX) ? buttonId.slice(PRODUCT_APPROVE_PREFIX.length) : opts.proposalId
    const res = await approveProductProposal({ botId: opts.botId, settings: opts.settings, proposalId, approvedBy: adminName })
    return res.message
  }

  if (buttonId.startsWith(PRODUCT_FIX_PREFIX)) return 'Para corregir, responde a este mensaje con el cambio (por ejemplo "precio 450", "cantidad 3" o "quita el letrero").'
  if (TYPED_SEND_RE.test(text)) return 'Para mandarle la cotización al cliente toca el botón "Enviar" del mensaje (escribir "enviar" no la manda).'
  if (!text) return 'Para corregir, responde a este mensaje con el cambio en texto.'
  return applyProposalCorrection({ botId: opts.botId, settings: opts.settings, proposalId: opts.proposalId, text, adminName, adminPhone: opts.adminPhone })
}
