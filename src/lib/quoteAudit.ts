import { randomUUID } from 'crypto'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { auditTransition, LOCK_MINUTES, sortByAuditPriority, WORK_STATUSES, type AuditStatus } from '@/lib/quoteAuditLogic'

const CLOSED_STATUSES = ['resuelta', 'descartada']
const OPEN_PROPOSAL_STATUSES = ['pending', 'correcting', 'approving']
const HISTORY_MAX = 100

export type AuditRow = Record<string, any> & { id: string; bot_id: string; quote_id: string; status: AuditStatus }

export function pushHistory(history: any, entry: Record<string, any>): any[] {
  const list = Array.isArray(history) ? history : []
  return [...list, { at: new Date().toISOString(), ...entry }].slice(-HISTORY_MAX)
}

const strList = (v: any): string[] => (Array.isArray(v) ? v : []).map(x => (typeof x === 'string' ? x : x?.texto || x?.nombre || JSON.stringify(x))).map(s => String(s || '').trim()).filter(Boolean)

export async function getAuditRow(botId: string, quoteId: string): Promise<AuditRow | null> {
  const { data } = await supabaseAdmin.from('quote_audits').select('*').eq('bot_id', botId).eq('quote_id', quoteId).maybeSingle()
  return (data as AuditRow) || null
}

export async function ensureAuditRow(botId: string, quote: { id: string; conversation_id?: string | null; updated_at?: string | null; created_at?: string | null }): Promise<AuditRow | null> {
  const existing = await getAuditRow(botId, quote.id)
  if (existing) return existing
  const carried = quote.conversation_id ? await previousAuditForConversation(botId, quote.conversation_id, quote.id) : null
  const { data } = await supabaseAdmin.from('quote_audits').upsert({
    bot_id: botId,
    conversation_id: quote.conversation_id || null,
    quote_id: quote.id,
    status: 'pendiente',
    quote_updated_at: quote.updated_at || quote.created_at || new Date().toISOString(),
    ...(carried ? carryOver(carried) : { history: pushHistory([], { evento: 'en_cola', nota: 'cotización nueva' }) })
  }, { onConflict: 'quote_id', ignoreDuplicates: true }).select('*')
  return ((data || [])[0] as AuditRow) || getAuditRow(botId, quote.id)
}

async function previousAuditForConversation(botId: string, conversationId: string, excludeQuoteId: string): Promise<AuditRow | null> {
  const { data } = await supabaseAdmin.from('quote_audits').select('*').eq('bot_id', botId).eq('conversation_id', conversationId).neq('quote_id', excludeQuoteId).order('updated_at', { ascending: false }).limit(1)
  return ((data || [])[0] as AuditRow) || null
}

function carryOver(prev: AuditRow) {
  return {
    event_date: prev.event_date || null,
    event_time: prev.event_time || null,
    event_address: prev.event_address || null,
    arrangements: prev.arrangements ?? null,
    pending_info: Array.isArray(prev.pending_info) ? prev.pending_info : [],
    history: pushHistory([], { evento: 'en_cola', nota: `reemplaza a la cotización ${prev.quote_id} (se heredaron los datos del evento y lo pendiente)` })
  }
}

export async function auditPendingInfo(botId: string, quoteId: string | null | undefined): Promise<{ pendingInfo: string[]; arrangements: number | null }> {
  if (!quoteId) return { pendingInfo: [], arrangements: null }
  try {
    const { data } = await supabaseAdmin.from('quote_audits').select('pending_info, arrangements, status').eq('bot_id', botId).eq('quote_id', quoteId).maybeSingle()
    if (!data || CLOSED_STATUSES.includes(data.status)) return { pendingInfo: [], arrangements: data?.arrangements ?? null }
    return { pendingInfo: strList(data.pending_info), arrangements: data.arrangements ?? null }
  } catch {
    return { pendingInfo: [], arrangements: null }
  }
}

export type DraftBlockers = {
  missing: string[]
  pendingProposals: { id: string; name: string; quantity: number; sale_price: number; unit: string | null }[]
  pendingInfo: string[]
  arrangements: number | null
  blockers: string[]
  complete: boolean
}

export async function draftSendBlockers(botId: string, draft: any, ignoreProposalId?: string): Promise<DraftBlockers> {
  const missing: string[] = Array.isArray(draft?.not_found) ? draft.not_found.map((n: any) => String(n || '').trim()).filter(Boolean) : []
  let pendingProposals: DraftBlockers['pendingProposals'] = []
  if (draft?.id) {
    const { data } = await supabaseAdmin.from('quoter_product_proposals').select('id, name, quantity, sale_price, unit').eq('bot_id', botId).eq('draft_id', draft.id).in('status', OPEN_PROPOSAL_STATUSES)
    pendingProposals = ((data || []) as any[]).filter(p => p.id !== ignoreProposalId).map(p => ({ id: p.id, name: p.name, quantity: Number(p.quantity) || 1, sale_price: Number(p.sale_price) || 0, unit: p.unit || null }))
  }
  const { pendingInfo, arrangements } = await auditPendingInfo(botId, draft?.id)
  const blockers = [
    ...missing.map(m => `cotizar "${m}"`),
    ...pendingProposals.map(p => `aprobar "${p.name}"`),
    ...pendingInfo.map(i => `dato pendiente: ${i}`)
  ]
  return { missing, pendingProposals, pendingInfo, arrangements, blockers, complete: blockers.length === 0 }
}

export async function linkToAudit(botId: string, quote: { id: string; conversation_id?: string | null }, field: 'proposal_ids' | 'review_request_ids', id: string, nota: string, opts: { create?: boolean } = {}): Promise<void> {
  try {
    const row = opts.create ? await ensureAuditRow(botId, quote) : await getAuditRow(botId, quote.id)
    if (!row) return
    const ids: string[] = Array.isArray(row[field]) ? row[field] : []
    if (ids.includes(id)) return
    await supabaseAdmin.from('quote_audits').update({
      [field]: [...ids, id].slice(-200),
      history: pushHistory(row.history, { evento: field === 'proposal_ids' ? 'propuesta_producto' : 'solicitud_revision', id, nota }),
      updated_at: new Date().toISOString()
    }).eq('id', row.id)
  } catch (err) {
    console.error('QUOTE_AUDIT: no se pudo ligar', field, err)
  }
}

export type ReviewRequestStart = { id: string } | { duplicate: any }

export async function startReviewRequest(row: {
  botId: string; quoteId?: string | null; conversationId?: string | null; kind: 'revision' | 'producto'; proposalId?: string | null
  recipientName?: string | null; recipientPhone?: string | null; quoteVersion?: number | null; total?: number | null; tentativeTotal?: number | null
  withSendButton?: boolean | null; requestedBy?: string | null; idempotencyKey?: string | null
}): Promise<ReviewRequestStart> {
  try {
    const { data, error } = await supabaseAdmin.from('quote_review_requests').insert({
      bot_id: row.botId,
      quote_id: row.quoteId || null,
      conversation_id: row.conversationId || null,
      kind: row.kind,
      proposal_id: row.proposalId || null,
      recipient_name: row.recipientName || null,
      recipient_phone: row.recipientPhone || null,
      quote_version: row.quoteVersion ?? null,
      total: row.total ?? null,
      tentative_total: row.tentativeTotal ?? null,
      with_send_button: row.withSendButton ?? null,
      requested_by: row.requestedBy || null,
      idempotency_key: row.idempotencyKey || null,
      status: 'sending'
    }).select('id').single()
    if (!error && data) return { id: data.id }
    if (row.idempotencyKey && (error as any)?.code === '23505') {
      const { data: dup } = await supabaseAdmin.from('quote_review_requests').select('*').eq('idempotency_key', row.idempotencyKey).maybeSingle()
      if (dup) return { duplicate: dup }
    }
    console.error('QUOTE_AUDIT: no se pudo registrar la solicitud:', error)
    return { id: '' }
  } catch (err) {
    console.error('QUOTE_AUDIT: no se pudo registrar la solicitud:', err)
    return { id: '' }
  }
}

export async function finishReviewRequest(id: string, res: { status: 'sent' | 'template' | 'failed'; wamid?: string | null; error?: string | null }): Promise<void> {
  if (!id) return
  try {
    await supabaseAdmin.from('quote_review_requests').update({
      status: res.status,
      wamid: res.wamid || null,
      error: res.error ? String(res.error).slice(0, 500) : null,
      ...(res.status === 'failed' ? { idempotency_key: null } : {})
    }).eq('id', id)
  } catch (err) {
    console.error('QUOTE_AUDIT: no se pudo cerrar la solicitud:', err)
  }
}

export async function claimIdempotencyKey(botId: string, tool: string, key: string): Promise<{ claimed: true } | { response: any } | { busy: true }> {
  const fullKey = `${botId}:${tool}:${key}`.slice(0, 500)
  const { error } = await supabaseAdmin.from('mcp_idempotency').insert({ key: fullKey, bot_id: botId, tool, response: null })
  if (!error) return { claimed: true }
  const { data } = await supabaseAdmin.from('mcp_idempotency').select('response, created_at').eq('key', fullKey).maybeSingle()
  if (data?.response) return { response: data.response }

  if (data && Date.now() - Date.parse(data.created_at) > 5 * 60 * 1000) {
    await supabaseAdmin.from('mcp_idempotency').delete().eq('key', fullKey).is('response', null)
    return claimIdempotencyKey(botId, tool, key)
  }
  return { busy: true }
}

export async function storeIdempotencyResult(botId: string, tool: string, key: string, response: any, ok: boolean): Promise<void> {
  const fullKey = `${botId}:${tool}:${key}`.slice(0, 500)

  if (!ok) { await supabaseAdmin.from('mcp_idempotency').delete().eq('key', fullKey); return }
  await supabaseAdmin.from('mcp_idempotency').update({ response }).eq('key', fullKey)
}

export function lockConflict(row: AuditRow | null, token: string | null | undefined): string | null {
  if (!row?.lock_token || !row.locked_until) return null
  if (Date.parse(row.locked_until) <= Date.now()) return null
  if (token && token === row.lock_token) return null
  return `Otra ejecución tiene reservada esta cotización hasta ${row.locked_until}. ${token ? 'Tu token_bloqueo no coincide.' : 'Manda el token_bloqueo que te dio obtener_cotizaciones_para_auditar.'}`
}

async function lastClientMessages(conversationIds: string[], sinceIso: string): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (let i = 0; i < conversationIds.length; i += 40) {
    const { data } = await supabaseAdmin.from('messages').select('conversation_id, created_at').in('conversation_id', conversationIds.slice(i, i + 40))
      .eq('sender', 'contact').gte('created_at', sinceIso).order('created_at', { ascending: false }).limit(2000)
    for (const m of (data || []) as any[]) if (!out.has(m.conversation_id)) out.set(m.conversation_id, m.created_at)
  }
  return out
}

export async function lastClientMessageAt(conversationId: string): Promise<string | null> {
  const { data } = await supabaseAdmin.from('messages').select('created_at').eq('conversation_id', conversationId).eq('sender', 'contact').order('created_at', { ascending: false }).limit(1)
  return (data || [])[0]?.created_at || null
}

export async function syncAuditQueue(botId: string, diasAtras: number): Promise<{ added: number; reopened: number; closed: number }> {
  const nowMs = Date.now()
  const since = new Date(nowMs - diasAtras * 24 * 60 * 60 * 1000).toISOString()
  const { data: drafts } = await supabaseAdmin.from('quoter_quotes').select('id, conversation_id, status, version, created_at, updated_at')
    .eq('bot_id', botId).eq('status', 'draft').or('is_test.is.null,is_test.eq.false')
    .or(`created_at.gte.${since},updated_at.gte.${since}`).order('created_at', { ascending: false }).limit(200)
  const draftList = (drafts || []) as any[]
  const { data: openRows } = await supabaseAdmin.from('quote_audits').select('*').eq('bot_id', botId).not('status', 'in', `(${CLOSED_STATUSES.join(',')})`).limit(500)
  const draftIds = draftList.map(d => d.id)
  const { data: draftRows } = draftIds.length ? await supabaseAdmin.from('quote_audits').select('*').eq('bot_id', botId).in('quote_id', draftIds) : { data: [] as any[] }
  const rowsByQuote = new Map<string, AuditRow>()
  for (const r of [...(openRows || []), ...(draftRows || [])] as AuditRow[]) rowsByQuote.set(r.quote_id, r)

  const quotes = new Map<string, any>(draftList.map(d => [d.id, d]))
  const missingQuoteIds = Array.from(rowsByQuote.keys()).filter(id => !quotes.has(id))
  for (let i = 0; i < missingQuoteIds.length; i += 100) {
    const { data } = await supabaseAdmin.from('quoter_quotes').select('id, conversation_id, status, version, created_at, updated_at').in('id', missingQuoteIds.slice(i, i + 100))
    for (const q of (data || []) as any[]) quotes.set(q.id, q)
  }

  let added = 0
  for (const d of draftList) {
    if (rowsByQuote.has(d.id)) continue
    const row = await ensureAuditRow(botId, d)
    if (row) { rowsByQuote.set(d.id, row); added++ }
  }

  const convIds = Array.from(new Set(Array.from(rowsByQuote.values()).map(r => r.conversation_id).filter(Boolean))) as string[]
  const clientAt = await lastClientMessages(convIds, since)
  const quoteIds = Array.from(rowsByQuote.keys())
  const proposalChange = new Map<string, { at: string; correcting: string | null }>()
  for (let i = 0; i < quoteIds.length; i += 100) {
    const { data } = await supabaseAdmin.from('quoter_product_proposals').select('draft_id, status, updated_at, correction_note').eq('bot_id', botId).in('draft_id', quoteIds.slice(i, i + 100))
    for (const p of (data || []) as any[]) {
      const cur = proposalChange.get(p.draft_id) || { at: '', correcting: null }
      if (!cur.at || p.updated_at > cur.at) cur.at = p.updated_at
      if ((p.status === 'correcting' || p.correction_note) && (!cur.correcting || p.updated_at > cur.correcting)) cur.correcting = p.updated_at
      proposalChange.set(p.draft_id, cur)
    }
  }

  const correctionNoteAt = new Map<string, string>()
  for (let i = 0; i < convIds.length; i += 40) {
    const { data } = await supabaseAdmin.from('messages').select('conversation_id, created_at').in('conversation_id', convIds.slice(i, i + 40))
      .eq('is_internal_note', true).ilike('content', '%[Cotizador]%corrigi%').gte('created_at', since).order('created_at', { ascending: false }).limit(1000)
    for (const m of (data || []) as any[]) if (!correctionNoteAt.has(m.conversation_id)) correctionNoteAt.set(m.conversation_id, m.created_at)
  }

  let reopened = 0
  let closed = 0
  for (const row of rowsByQuote.values()) {
    const q = quotes.get(row.quote_id)
    if (!q) continue
    const pc = proposalChange.get(row.quote_id)
    const corrAt = [pc?.correcting, row.conversation_id ? correctionNoteAt.get(row.conversation_id) : null].filter(Boolean).sort().pop() || null
    const t = auditTransition(row, {
      quoteStatus: q.status,
      quoteVersion: Number(q.version) || 1,
      lastClientMessageAt: row.conversation_id ? clientAt.get(row.conversation_id) || null : null,
      lastProposalChangeAt: pc?.at || null,
      correctionRequested: !!corrAt && (!row.last_audited_at || corrAt > row.last_audited_at),
      nowMs
    })
    if (!t) continue
    const { error } = await supabaseAdmin.from('quote_audits').update({
      status: t.status,
      quote_updated_at: q.updated_at || q.created_at,
      history: pushHistory(row.history, { evento: 'cambio_estado', de: row.status, a: t.status, nota: t.reason }),
      ...(t.resetAttempts ? { attempts: 0 } : {}),
      ...(t.releaseLock || t.status !== 'en_proceso' ? { lock_token: null, locked_until: null } : {}),
      ...(t.status === 'bloqueada' ? { block_reason: t.reason, last_error: t.reason } : {}),
      updated_at: new Date().toISOString()
    }).eq('id', row.id).eq('status', row.status)
    if (error) continue
    Object.assign(row, { status: t.status, lock_token: null, locked_until: null })
    if (CLOSED_STATUSES.includes(t.status)) closed++
    else reopened++
  }
  return { added, reopened, closed }
}

export async function auditCandidates(botId: string, opts: { estado?: string | null; todayIso: string; limit: number }): Promise<AuditRow[]> {
  let q = supabaseAdmin.from('quote_audits').select('*').eq('bot_id', botId)
  const nowIso = new Date().toISOString()
  if (opts.estado) q = q.eq('status', opts.estado)
  else q = q.in('status', [...WORK_STATUSES, 'en_proceso'])
  const { data } = await q.limit(500)
  const rows = ((data || []) as AuditRow[]).filter(r => r.status !== 'en_proceso' || !r.locked_until || r.locked_until <= nowIso)
  return sortByAuditPriority(rows, opts.todayIso)
}

export async function claimAuditRows(rows: AuditRow[], max: number): Promise<{ token: string; claimed: AuditRow[]; lockedUntil: string }> {
  const token = randomUUID()
  const lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60 * 1000).toISOString()
  const claimed: AuditRow[] = []
  for (const row of rows) {
    if (claimed.length >= max) break
    const nowIso = new Date().toISOString()
    const { data } = await supabaseAdmin.from('quote_audits').update({
      status: 'en_proceso',
      previous_status: row.status === 'en_proceso' ? row.previous_status : row.status,
      lock_token: token,
      locked_until: lockedUntil,
      attempts: (Number(row.attempts) || 0) + 1,
      history: pushHistory(row.history, { evento: 'reservada', intento: (Number(row.attempts) || 0) + 1, ...(row.status === 'en_proceso' ? { nota: 'la ejecución anterior se interrumpió' } : {}) }),
      updated_at: nowIso
    }).eq('id', row.id).eq('status', row.status).or(`locked_until.is.null,locked_until.lt.${nowIso}`).select('*')
    const got = (data || [])[0] as AuditRow | undefined
    if (got) claimed.push(got)
  }
  return { token, claimed, lockedUntil }
}
