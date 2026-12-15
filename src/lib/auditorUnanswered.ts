import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { PENDING_DISMISS_PREFIX, latestDismissByConversation } from '@/lib/pendingDismiss'

export const AUDITOR_MAX_LOOKBACK_DAYS = 3
const MAX_STREAK_MESSAGES = 4

export type AuditorPriority = 'urgente' | 'alta' | 'media' | 'baja' | 'ninguna'
export const AUDITOR_PRIORITIES: AuditorPriority[] = ['urgente', 'alta', 'media', 'baja', 'ninguna']
export interface AuditorSummaryItem {
  conversationId: string
  contactName: string
  lastContactAt: string
  prioridad: AuditorPriority
  motivo: string
  accion: string
}

export interface UnansweredItem {
  conversationId: string
  contactId: string | null
  contactName: string
  lastContactAt: string
  waitingMinutes: number

  messages: string[]
}

const CLOSER_ANCHORS = ['gracias', 'grax', 'thanks', 'thank', 'ok', 'okay', 'oki', 'okis', 'okey', 'vale', 'perfecto', 'perfecta', 'excelente', 'genial', 'enterado', 'enterada', 'entendido', 'recibido', 'recibida', 'igualmente', 'bendiciones', 'saludos', 'amable', 'llegaron', 'llego', 'recibi']
const CLOSER_WORDS = new Set([...CLOSER_ANCHORS, 'muchas', 'muchisimas', 'mil', 'muy', 'super', 'sale', 'de', 'acuerdo', 'listo', 'lista', 'claro', 'si', 'ya', 'me', 'lo', 'la', 'los', 'las', 'les', 'te', 'se', 'y', 'que', 'you', 'tengas', 'tenga', 'tengan', 'buen', 'buena', 'buenas', 'buenos', 'bonito', 'bonita', 'lindo', 'linda', 'dia', 'dias', 'tarde', 'tardes', 'noche', 'noches', 'todo', 'bien', 'a', 'usted', 'ustedes', 'por'])
const CLOSER_ANCHOR_SET = new Set(CLOSER_ANCHORS)

export function isCourtesyCloser(content: string | null | undefined, hasAttachments = false): boolean {
  if (hasAttachments) return false
  const raw = String(content || '').trim()
  if (!raw || /[?¿]/.test(raw)) return false
  if (/^\[[^\]]+\]$/.test(raw)) return false
  const text = raw.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

  if (!/[a-z0-9]/.test(text)) return true
  const words = text.replace(/[^a-z0-9ñ\s]/g, ' ').split(/\s+/).filter(Boolean)
  if (words.length === 0 || words.length > 10) return false
  if (words.includes('por') && words.includes('favor')) return false
  return words.every(w => CLOSER_WORDS.has(w)) && words.some(w => CLOSER_ANCHOR_SET.has(w))
}

const notInternal = 'is_internal_note.is.null,is_internal_note.eq.false'
const hasAtt = (m: any) => Array.isArray(m?.attachments) && m.attachments.length > 0

export async function listUnansweredForAuditor(botId: string, opts: { thresholdMinutes: number; now?: number }): Promise<UnansweredItem[]> {
  const now = opts.now ?? Date.now()
  const thresholdMs = Math.max(1, opts.thresholdMinutes) * 60000
  const lookbackMs = AUDITOR_MAX_LOOKBACK_DAYS * 24 * 60 * 60000
  const { data: rows, error } = await supabaseAdmin.rpc('copilot_pending_state', { p_bot_id: botId, p_days: AUDITOR_MAX_LOOKBACK_DAYS })
  if (error) throw new Error(`copilot_pending_state: ${error.message}`)

  const candidates = ((rows || []) as any[]).filter(r => {
    if (r.conv_status === 'bot' || r.last_real_sender !== 'contact' || !r.last_real_at) return false
    if (Array.isArray(r.contact_tags) && r.contact_tags.includes('Spam')) return false
    const waited = now - new Date(r.last_real_at).getTime()
    return waited >= thresholdMs && waited <= lookbackMs
  })
  if (candidates.length === 0) return []
  const convIds = candidates.map(r => String(r.conversation_id))
  const contactIds = Array.from(new Set(candidates.map(r => r.contact_id).filter(Boolean).map(String)))
  const sinceIso = new Date(now - lookbackMs - 24 * 60 * 60000).toISOString()

  const { data: dismissRows } = await supabaseAdmin.from('messages').select('conversation_id, created_at, content')
    .in('conversation_id', convIds).eq('is_internal_note', true).like('content', `${PENDING_DISMISS_PREFIX}%`)
    .gte('created_at', sinceIso).limit(1000)
  const dismissedAt = latestDismissByConversation((dismissRows || []) as any[])

  const crossReplyAt = new Map<string, number>()
  if (contactIds.length > 0) {
    const { data: siblings } = await supabaseAdmin.from('conversations').select('id, contact_id')
      .in('contact_id', contactIds).eq('bot_id', botId).limit(1000)
    const otherIds = ((siblings || []) as any[]).filter(c => !convIds.includes(String(c.id)))
    if (otherIds.length > 0) {
      const contactByConv = new Map(otherIds.map(c => [String(c.id), String(c.contact_id)]))
      const { data: replies } = await supabaseAdmin.from('messages').select('conversation_id, created_at, payload')
        .in('conversation_id', Array.from(contactByConv.keys())).eq('sender', 'operator').or(notInternal)
        .gte('created_at', sinceIso).order('created_at', { ascending: false }).limit(2000)
      for (const m of (replies || []) as any[]) {
        if (String(m.payload?.source || '') === 'public_api') continue
        const contactId = contactByConv.get(String(m.conversation_id))
        const t = new Date(m.created_at).getTime()
        if (contactId && t > (crossReplyAt.get(contactId) || 0)) crossReplyAt.set(contactId, t)
      }
    }
  }

  const answeredAt = new Map<string, number>()
  for (const r of candidates) {
    const id = String(r.conversation_id)
    answeredAt.set(id, Math.max(
      r.last_out_at ? new Date(r.last_out_at).getTime() : 0,
      dismissedAt.get(id) || 0,
      r.contact_id ? (crossReplyAt.get(String(r.contact_id)) || 0) : 0
    ))
  }
  const oldest = Math.min(...candidates.map(r => Math.max(answeredAt.get(String(r.conversation_id)) || 0, now - lookbackMs - 24 * 60 * 60000)))
  const { data: inbound } = await supabaseAdmin.from('messages').select('conversation_id, content, attachments, created_at')
    .in('conversation_id', convIds).eq('sender', 'contact').or(notInternal)
    .gt('created_at', new Date(oldest).toISOString()).order('created_at', { ascending: false }).limit(3000)
  const streakByConv = new Map<string, any[]>()
  for (const m of (inbound || []) as any[]) {
    const id = String(m.conversation_id)
    if (new Date(m.created_at).getTime() <= (answeredAt.get(id) || 0)) continue
    const list = streakByConv.get(id) || []
    list.push(m)
    streakByConv.set(id, list)
  }

  const items: UnansweredItem[] = []
  for (const r of candidates) {
    const id = String(r.conversation_id)
    const streak = (streakByConv.get(id) || []).slice().reverse()
    if (streak.length === 0) continue
    if (streak.every(m => isCourtesyCloser(m.content, hasAtt(m)))) continue
    const last = streak[streak.length - 1]
    items.push({
      conversationId: id,
      contactId: r.contact_id ? String(r.contact_id) : null,
      contactName: String(r.contact_name || '').trim() || 'Contacto',
      lastContactAt: new Date(last.created_at).toISOString(),
      waitingMinutes: Math.floor((now - new Date(last.created_at).getTime()) / 60000),
      messages: streak.slice(-MAX_STREAK_MESSAGES).map(m => {
        const text = String(m.content || '').trim()
        if (text) return text.slice(0, 300)
        return hasAtt(m) ? '[Archivo adjunto]' : '[Mensaje sin texto]'
      })
    })
  }
  return items.sort((a, b) => b.waitingMinutes - a.waitingMinutes)
}
