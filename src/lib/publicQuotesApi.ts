import { supabaseAdmin } from '@/lib/supabaseAdmin'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function parseIso(value: string | null): number | null {
  if (!value) return null
  const n = /^\d+$/.test(value) ? Number(value) : Date.parse(value)
  return Number.isFinite(n) ? n : null
}
const clampLimit = (value: string | null, def: number, max: number) => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), max) : def
}

function contactOut(c: any) {
  if (!c) return null
  const name = [c.first_name, c.last_name].filter(Boolean).join(' ').trim() || c.email || c.whatsapp_id || 'Contacto'
  return { id: c.id, name, phone: c.whatsapp_id || null, email: c.email || null }
}

function itemsOut(items: unknown) {
  return (Array.isArray(items) ? items : []).map((it: any) => ({
    name: String(it?.name || ''),
    quantity: Number(it?.quantity) || 0,
    unit: it?.unit ? String(it.unit) : null,
    unit_price: Number(it?.unitPrice) || 0,
    subtotal: Number(it?.subtotal) || 0
  }))
}

function imagesOut(q: any): string[] {
  const all = [q?.image_url, ...(Array.isArray(q?.image_urls) ? q.image_urls : [])]
    .filter(u => typeof u === 'string' && u.trim())
    .map(u => String(u).trim())
  return Array.from(new Set(all))
}

function quoteOut(q: any, contact: any, files: any[]) {
  return {
    id: q.id,
    status: q.status,
    version: q.version ?? 1,
    is_test: q.is_test === true,
    conversation_id: q.conversation_id || null,
    contact: contactOut(contact),
    currency: q.currency || '$',
    total: Number(q.total) || 0,
    items: itemsOut(q.items),
    not_found: Array.isArray(q.not_found) ? q.not_found.map(String) : [],
    note: q.note || null,
    images: imagesOut(q),
    files: files.map(f => ({ kind: f.kind || null, via: f.via || null, name: f.file_name || null, url: f.file_url, total: f.total ?? null, sent_by: f.sent_by || null, at: f.created_at })),
    sent_by: q.sent_by || null,
    sent_at: q.sent_at || null,
    created_at: q.created_at,
    updated_at: q.updated_at || q.created_at
  }
}

async function contactsById(ids: string[]): Promise<Map<string, any>> {
  const unique = Array.from(new Set(ids.filter(Boolean)))
  if (unique.length === 0) return new Map()
  const { data } = await supabaseAdmin.from('contacts').select('id, first_name, last_name, whatsapp_id, email').in('id', unique)
  return new Map((data || []).map((c: any) => [String(c.id), c]))
}

async function filesByQuote(botId: string, quoteIds: string[]): Promise<Map<string, any[]>> {
  const out = new Map<string, any[]>()
  if (quoteIds.length === 0) return out
  const { data } = await supabaseAdmin
    .from('quote_send_log')
    .select('quote_id, kind, via, file_name, file_url, total, sent_by, created_at')
    .eq('bot_id', botId)
    .in('quote_id', quoteIds)
    .not('file_url', 'is', null)
    .order('created_at', { ascending: true })
  for (const row of data || []) {
    const key = String(row.quote_id)
    out.set(key, [...(out.get(key) || []), row])
  }
  return out
}

export async function listQuotesForApi(bot: { id: string }, params: URLSearchParams) {
  const status = (params.get('status') || 'active').toLowerCase()
  if (!['active', 'draft', 'sent', 'superseded', 'all'].includes(status)) {
    return { status: 400, body: { error: 'status debe ser active, draft, sent, superseded o all.' } }
  }
  const limit = clampLimit(params.get('limit'), 50, 100)
  const since = parseIso(params.get('updated_since'))
  const before = parseIso(params.get('before'))
  if (params.get('updated_since') && since === null) return { status: 400, body: { error: 'updated_since no es una fecha válida (ISO 8601 o epoch en ms).' } }
  if (params.get('before') && before === null) return { status: 400, body: { error: 'before no es una fecha válida (ISO 8601 o epoch en ms).' } }
  const conversationId = params.get('conversation_id')
  const contactId = params.get('contact_id')
  if (conversationId && !UUID_RE.test(conversationId)) return { status: 400, body: { error: 'conversation_id no es válido.' } }
  if (contactId && !UUID_RE.test(contactId)) return { status: 400, body: { error: 'contact_id no es válido.' } }

  let query = supabaseAdmin.from('quoter_quotes').select('*').eq('bot_id', bot.id)
  if (status === 'active') query = query.in('status', ['draft', 'sent'])
  else if (status !== 'all') query = query.eq('status', status)
  if (params.get('include_tests') !== 'true') query = query.or('is_test.is.null,is_test.eq.false')
  if (conversationId) query = query.eq('conversation_id', conversationId)
  if (contactId) query = query.eq('contact_id', contactId)
  if (since !== null) query = query.gte('updated_at', new Date(since).toISOString())
  if (before !== null) query = query.lt('updated_at', new Date(before).toISOString())
  const { data, error } = await query.order('updated_at', { ascending: false, nullsFirst: false }).limit(limit)
  if (error) return { status: 500, body: { error: error.message } }

  const rows = data || []
  const [contacts, files] = await Promise.all([
    contactsById(rows.map((q: any) => String(q.contact_id || ''))),
    filesByQuote(bot.id, rows.map((q: any) => String(q.id)))
  ])
  return {
    status: 200,
    body: {
      data: rows.map((q: any) => quoteOut(q, contacts.get(String(q.contact_id)), files.get(String(q.id)) || [])),
      next_before: rows.length === limit ? (rows[rows.length - 1].updated_at || rows[rows.length - 1].created_at) : null
    }
  }
}

export async function getQuoteForApi(bot: { id: string }, quoteId: string) {
  if (!UUID_RE.test(quoteId)) return { status: 400, body: { error: 'El id de la cotización no es válido.' } }
  const { data: q, error } = await supabaseAdmin.from('quoter_quotes').select('*').eq('id', quoteId).eq('bot_id', bot.id).maybeSingle()
  if (error) return { status: 500, body: { error: error.message } }
  if (!q) return { status: 404, body: { error: 'Cotización no encontrada.' } }
  const [contacts, files] = await Promise.all([
    contactsById([String(q.contact_id || '')]),
    filesByQuote(bot.id, [String(q.id)])
  ])
  return { status: 200, body: quoteOut(q, contacts.get(String(q.contact_id)), files.get(String(q.id)) || []) }
}
