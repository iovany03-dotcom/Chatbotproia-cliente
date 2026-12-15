import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { computeCopilotPending } from '@/lib/copilotPending'

const notInternal = 'is_internal_note.is.null,is_internal_note.eq.false'
const DAY_MS = 24 * 60 * 60000

type ApiAttachment = { type: string; url: string; name: string | null }

function contactName(c: any): string {
  return [c?.first_name, c?.last_name].filter(Boolean).join(' ').trim() || c?.email || c?.whatsapp_id || 'Contacto'
}
function contactOut(c: any) {
  return c ? { id: c.id, name: contactName(c), phone: c.whatsapp_id || null, email: c.email || null } : null
}
function parseIso(value: string | null): number | null {
  if (!value) return null
  const n = /^\d+$/.test(value) ? Number(value) : Date.parse(value)
  return Number.isFinite(n) ? n : null
}
const clampLimit = (value: string | null, def: number, max: number) => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), max) : def
}

function messageBody(m: any): { text: string; attachments: ApiAttachment[] } {
  let text = String(m?.content || '')
  let raw: any[] = Array.isArray(m?.attachments) ? m.attachments : []
  if (text.startsWith('{') && text.includes('_isMedia')) {
    try {
      const parsed = JSON.parse(text)
      if (parsed?._isMedia) {
        text = String(parsed.text || parsed.caption || '')
        if (Array.isArray(parsed.attachments)) raw = [...raw, ...parsed.attachments]
      }
    } catch { /* texto normal */ }
  }
  const attachments = raw
    .filter(a => a && typeof a.url === 'string' && a.url)
    .map(a => ({ type: String(a.type || 'document'), url: String(a.url), name: a.name ? String(a.name) : null }))
  return { text: text.trim(), attachments }
}

function senderOut(m: any): { from: 'cliente' | 'bot' | 'asesor' | 'sistema'; agent_name: string | null } {
  if (m?.sender === 'contact' || m?.sender === 'user') return { from: 'cliente', agent_name: null }
  if (m?.sender === 'operator') {
    const name = String(m?.payload?.operator_name || '').trim() || null
    return m?.payload?.source === 'public_api' ? { from: 'sistema', agent_name: name } : { from: 'asesor', agent_name: name }
  }
  return { from: 'bot', agent_name: null }
}

async function channelTypes(botId: string): Promise<Map<string, string>> {
  const { data } = await supabaseAdmin.from('channels').select('id, type').eq('bot_id', botId)
  return new Map((data || []).map((c: any) => [String(c.id), String(c.type)]))
}

function adminNames(settings: any): Map<string, string> {
  const admins: any[] = Array.isArray(settings?.admins) ? settings.admins : []
  return new Map(admins.filter(a => a?.id).map(a => [String(a.id), String(a.name || a.email || a.id)]))
}

async function lastRealMessages(convIds: string[]): Promise<Map<string, any>> {
  const out = new Map<string, any>()
  for (let i = 0; i < convIds.length; i += 20) {
    const chunk = convIds.slice(i, i + 20)
    const rows = await Promise.all(chunk.map(id => supabaseAdmin.from('messages')
      .select('conversation_id, sender, content, attachments, payload, created_at')
      .eq('conversation_id', id).or(notInternal)
      .order('created_at', { ascending: false }).limit(1).maybeSingle()))
    rows.forEach((r, idx) => { if (r.data) out.set(chunk[idx], r.data) })
  }
  return out
}

export async function listConversationsForApi(bot: { id: string; settings: any }, params: URLSearchParams) {
  const filter = (params.get('filter') || 'all').toLowerCase()
  if (!['all', 'unanswered', 'human', 'bot'].includes(filter)) {
    return { status: 400, body: { error: 'filter debe ser all, unanswered, human o bot.' } }
  }
  const limit = clampLimit(params.get('limit'), 50, 100)
  const since = parseIso(params.get('updated_since'))
  const before = parseIso(params.get('before'))
  if (params.get('updated_since') && since === null) return { status: 400, body: { error: 'updated_since no es una fecha válida (ISO 8601 o epoch en ms).' } }
  if (params.get('before') && before === null) return { status: 400, body: { error: 'before no es una fecha válida (ISO 8601 o epoch en ms).' } }
  const channelFilter = (params.get('channel') || '').toLowerCase()
  const types = await channelTypes(bot.id)
  const channelIds = channelFilter ? Array.from(types.entries()).filter(([, t]) => t === channelFilter).map(([id]) => id) : null
  if (channelIds && channelIds.length === 0) return { status: 200, body: { data: [], next_before: null } }

  let convs: any[] = []
  if (filter === 'unanswered') {

    const days = Math.min(30, Math.max(1, Math.ceil((Date.now() - (since ?? Date.now() - 7 * DAY_MS)) / DAY_MS)))
    const { data, error } = await supabaseAdmin.rpc('copilot_pending_state', { p_bot_id: bot.id, p_days: days })
    if (error) return { status: 500, body: { error: error.message } }
    const ids = ((data || []) as any[])
      .filter(r => r.last_real_sender === 'contact' && r.last_real_at)
      .filter(r => !(Array.isArray(r.contact_tags) && r.contact_tags.includes('Spam')))
      .filter(r => since === null || new Date(r.last_real_at).getTime() >= since)
      .filter(r => before === null || new Date(r.last_real_at).getTime() < before)
      .sort((a, b) => new Date(b.last_real_at).getTime() - new Date(a.last_real_at).getTime())
      .map(r => String(r.conversation_id))
    if (ids.length > 0) {
      let q = supabaseAdmin.from('conversations').select('*').eq('bot_id', bot.id).in('id', ids.slice(0, 400))
      if (channelIds) q = q.in('channel_id', channelIds)
      const { data: rows, error: convError } = await q
      if (convError) return { status: 500, body: { error: convError.message } }
      const order = new Map(ids.map((id, i) => [id, i]))
      convs = (rows || []).sort((a: any, b: any) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)).slice(0, limit)
    }
  } else {
    let q = supabaseAdmin.from('conversations').select('*').eq('bot_id', bot.id)
    if (filter === 'bot') q = q.eq('status', 'bot')
    if (filter === 'human') q = q.neq('status', 'bot')
    if (since !== null) q = q.gte('last_message_at', new Date(since).toISOString())
    if (before !== null) q = q.lt('last_message_at', new Date(before).toISOString())
    if (channelIds) q = q.in('channel_id', channelIds)
    const { data: rows, error } = await q.order('last_message_at', { ascending: false }).limit(limit)
    if (error) return { status: 500, body: { error: error.message } }
    convs = rows || []
  }
  if (convs.length === 0) return { status: 200, body: { data: [], next_before: null } }

  const contactIds = Array.from(new Set(convs.map(c => c.contact_id).filter(Boolean)))
  const { data: contacts } = await supabaseAdmin.from('contacts').select('id, first_name, last_name, whatsapp_id, email, tags').in('id', contactIds)
  const contactById = new Map((contacts || []).map((c: any) => [c.id, c]))
  const lastByConv = await lastRealMessages(convs.map(c => String(c.id)))
  const names = adminNames(bot.settings)
  const now = Date.now()

  const data = convs.map(c => {
    const contact = contactById.get(c.contact_id)
    const last = lastByConv.get(String(c.id))
    const body = last ? messageBody(last) : null
    const who = last ? senderOut(last) : null
    const unanswered = last?.sender === 'contact'
    const assignedIds: string[] = Array.isArray(c.assigned_admin_ids) && c.assigned_admin_ids.length ? c.assigned_admin_ids.map(String) : (c.assigned_admin_id ? [String(c.assigned_admin_id)] : [])
    const tags: string[] = Array.isArray(contact?.tags) ? contact.tags : []
    return {
      id: c.id,
      channel: types.get(String(c.channel_id)) || null,
      handled_by: c.status === 'bot' ? 'bot' : 'humano',
      status: c.status,
      contact: contactOut(contact),
      last_message: last ? {
        from: who!.from,
        agent_name: who!.agent_name,
        text: body!.text,
        attachments: body!.attachments,
        at: last.created_at
      } : null,
      unanswered,
      waiting_minutes: unanswered ? Math.floor((now - new Date(last.created_at).getTime()) / 60000) : null,
      unread: tags.includes('No leído') || Number(c.unread_count) > 0,
      assigned_to: assignedIds.map(id => names.get(id) || id),
      tags,
      updated_at: c.last_message_at
    }
  })
  const lastAt = filter === 'unanswered' ? data[data.length - 1]?.last_message?.at : convs[convs.length - 1]?.last_message_at
  return { status: 200, body: { data, next_before: data.length === limit && lastAt ? lastAt : null } }
}

export async function conversationMessagesForApi(bot: { id: string; settings: any }, conversationId: string, params: URLSearchParams) {
  if (!/^[0-9a-f-]{36}$/i.test(conversationId)) return { status: 400, body: { error: 'El id de la conversación no es válido.' } }
  const { data: conv, error: convError } = await supabaseAdmin.from('conversations').select('*').eq('id', conversationId).eq('bot_id', bot.id).maybeSingle()
  if (convError) return { status: 500, body: { error: convError.message } }
  if (!conv) return { status: 404, body: { error: 'Conversación no encontrada.' } }
  const limit = clampLimit(params.get('limit'), 200, 1000)
  const before = parseIso(params.get('before'))
  if (params.get('before') && before === null) return { status: 400, body: { error: 'before no es una fecha válida (ISO 8601 o epoch en ms).' } }
  const includeNotes = params.get('include_notes') === 'true'

  let q = supabaseAdmin.from('messages').select('id, sender, content, attachments, payload, subject, is_internal_note, created_at').eq('conversation_id', conversationId)
  if (!includeNotes) q = q.or(notInternal)
  if (before !== null) q = q.lt('created_at', new Date(before).toISOString())
  const { data: rows, error } = await q.order('created_at', { ascending: false }).limit(limit)
  if (error) return { status: 500, body: { error: error.message } }

  const [{ data: contact }, types] = await Promise.all([
    supabaseAdmin.from('contacts').select('id, first_name, last_name, whatsapp_id, email, tags').eq('id', conv.contact_id).maybeSingle(),
    channelTypes(bot.id)
  ])
  const list = (rows || []).slice().reverse()
  const messages = list.map((m: any) => {
    const body = messageBody(m)
    const who = senderOut(m)
    return {
      id: m.id,
      at: m.created_at,
      from: m.is_internal_note ? 'nota_interna' : who.from,
      agent_name: who.agent_name,
      text: body.text,
      ...(m.subject ? { subject: m.subject } : {}),
      attachments: body.attachments,
      ...(m.payload?.whatsapp_template?.name ? { template: String(m.payload.whatsapp_template.name) } : {}),
      ...(m.payload?.delivery_status ? { delivery_status: String(m.payload.delivery_status) } : {}),
      ...(m.is_internal_note ? { internal_note: true } : {})
    }
  })
  return {
    status: 200,
    body: {
      conversation: {
        id: conv.id,
        channel: types.get(String(conv.channel_id)) || null,
        handled_by: conv.status === 'bot' ? 'bot' : 'humano',
        status: conv.status,
        contact: contactOut(contact),
        tags: Array.isArray(contact?.tags) ? contact.tags : []
      },
      messages,
      next_before: (rows || []).length === limit ? list[0]?.created_at || null : null
    }
  }
}

const PENDING_LABEL: Record<string, { tipo: string; motivo: string }> = {
  cliente: { tipo: 'piloto_automatico', motivo: 'El cliente escribió y nadie le ha contestado.' },
  promesa: { tipo: 'promesa', motivo: 'Un asesor le prometió algo al cliente y no ha salido nada después.' },
  superasistente: { tipo: 'super_asistente', motivo: 'El bot le pasó una duda al equipo por Súper Asistente y nadie ha respondido.' }
}

export async function copilotPendingForApi(bot: { id: string; settings: any }, params: URLSearchParams) {
  const fromParams = Number(params.get('threshold_minutes'))
  const thresholdMinutes = Math.min(Math.max(fromParams || Number(bot.settings?.copilotIA?.floatingThresholdMinutes) || 10, 1), 1440)
  let items
  try {
    items = await computeCopilotPending(bot.id, { thresholdMinutes, withReasons: true })
  } catch (err: any) {
    return { status: 500, body: { error: err?.message || 'No se pudo calcular.' } }
  }
  const contactIds = Array.from(new Set(items.map(i => i.contactId).filter(Boolean))) as string[]
  const { data: contacts } = contactIds.length > 0
    ? await supabaseAdmin.from('contacts').select('id, first_name, last_name, whatsapp_id, email').in('id', contactIds)
    : { data: [] as any[] }
  const contactById = new Map((contacts || []).map((c: any) => [c.id, c]))
  const data = items.map(i => ({
    tipo: PENDING_LABEL[i.kind].tipo,
    motivo: PENDING_LABEL[i.kind].motivo,
    detalle: i.reason || null,
    conversation_id: i.conversationId,
    contact: contactOut(contactById.get(i.contactId || '')) || { id: i.contactId, name: i.contactName, phone: null, email: null },
    since: i.since,
    waiting_minutes: i.waitingMinutes
  }))
  return {
    status: 200,
    body: {
      threshold_minutes: thresholdMinutes,
      counts: {
        piloto_automatico: data.filter(d => d.tipo === 'piloto_automatico').length,
        promesa: data.filter(d => d.tipo === 'promesa').length,
        super_asistente: data.filter(d => d.tipo === 'super_asistente').length
      },
      data
    }
  }
}
