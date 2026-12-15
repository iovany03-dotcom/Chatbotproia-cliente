import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { isPromiseMessage } from '@/lib/promisePending'
import { PENDING_DISMISS_PREFIX, latestDismissByConversation } from '@/lib/pendingDismiss'

const CLIENT_MAX_AGE_MS = 48 * 60 * 60000
const PROMISE_MAX_AGE_MS = 72 * 60 * 60000

export type CopilotPendingKind = 'cliente' | 'superasistente' | 'promesa'
export interface CopilotPendingItem {
  conversationId: string
  contactId: string | null
  contactName: string
  waitingMinutes: number
  kind: CopilotPendingKind

  since: string

  reason?: string
}

export async function computeCopilotPending(botId: string, opts: { thresholdMinutes: number; withReasons?: boolean; now?: number }): Promise<CopilotPendingItem[]> {
  const now = opts.now ?? Date.now()
  const thresholdMs = Math.max(1, opts.thresholdMinutes) * 60000
  const { data, error } = await supabaseAdmin.rpc('copilot_pending_state', { p_bot_id: botId, p_days: 4 })
  if (error) throw new Error(error.message)

  const { data: dismissRows } = await supabaseAdmin.from('messages').select('conversation_id, created_at, content')
    .eq('bot_id', botId).eq('is_internal_note', true).like('content', `${PENDING_DISMISS_PREFIX}%`)
    .gte('created_at', new Date(now - 5 * 24 * 60 * 60000).toISOString()).limit(2000)
  const dismissedAt = latestDismissByConversation((dismissRows || []) as any[])
  const items: CopilotPendingItem[] = []
  const promiseText = new Map<string, string>()
  for (const row of (data || []) as any[]) {
    if (Array.isArray(row.contact_tags) && row.contact_tags.includes('Spam')) continue
    const base = { conversationId: String(row.conversation_id), contactId: row.contact_id ? String(row.contact_id) : null, contactName: row.contact_name || 'Usuario' }
    const lastRealAt = row.last_real_at ? new Date(row.last_real_at).getTime() : 0
    const dismissed = dismissedAt.get(row.conversation_id) || 0

    if (row.last_real_sender === 'contact' && lastRealAt && lastRealAt > dismissed) {
      const elapsed = now - lastRealAt
      if (elapsed >= thresholdMs && elapsed <= CLIENT_MAX_AGE_MS) {
        items.push({ ...base, waitingMinutes: Math.floor(elapsed / 60000), kind: 'cliente', since: new Date(lastRealAt).toISOString() })
        continue
      }
    }

    if (typeof row.sa_last_content === 'string' && row.sa_last_content.startsWith('🦸 [Superasistente]: Avisando al equipo') && row.conv_status === 'bot' && row.sa_last_at && new Date(row.sa_last_at).getTime() > dismissed) {
      const elapsed = now - new Date(row.sa_last_at).getTime()
      if (elapsed <= CLIENT_MAX_AGE_MS) {
        items.push({ ...base, waitingMinutes: Math.floor(elapsed / 60000), kind: 'superasistente', since: new Date(row.sa_last_at).toISOString() })
        continue
      }
    }

    if (row.last_out_sender === 'operator' && row.last_out_at && new Date(row.last_out_at).getTime() > dismissed && isPromiseMessage(row.last_out_content || '', row.last_out_has_attachments === true)) {
      const elapsed = now - new Date(row.last_out_at).getTime()
      if (elapsed >= thresholdMs && elapsed <= PROMISE_MAX_AGE_MS && !(row.conv_status === 'resolved' && row.last_real_sender !== 'contact')) {
        items.push({ ...base, waitingMinutes: Math.floor(elapsed / 60000), kind: 'promesa', since: new Date(row.last_out_at).toISOString() })
        promiseText.set(base.conversationId, String(row.last_out_content || ''))
      }
    }
  }
  items.sort((a, b) => b.waitingMinutes - a.waitingMinutes)
  if (!opts.withReasons || items.length === 0) return items

  const clientIds = items.filter(i => i.kind === 'cliente').map(i => i.conversationId)
  const saIds = items.filter(i => i.kind === 'superasistente').map(i => i.conversationId)
  const lastClientText = new Map<string, string>()
  if (clientIds.length > 0) {
    const oldest = Math.min(...items.filter(i => i.kind === 'cliente').map(i => new Date(i.since).getTime()))
    const { data: rows } = await supabaseAdmin.from('messages').select('conversation_id, content, attachments, created_at')
      .in('conversation_id', clientIds).eq('sender', 'contact').or('is_internal_note.is.null,is_internal_note.eq.false')
      .gte('created_at', new Date(oldest - 1000).toISOString()).order('created_at', { ascending: false }).limit(2000)
    for (const m of (rows || []) as any[]) {
      if (lastClientText.has(m.conversation_id)) continue
      const text = String(m.content || '').trim()
      const hasAtt = Array.isArray(m.attachments) && m.attachments.length > 0
      lastClientText.set(m.conversation_id, text || (hasAtt ? '[Archivo adjunto]' : '[Mensaje sin texto]'))
    }
  }
  const saQuestion = new Map<string, string>()
  if (saIds.length > 0) {
    const { data: notes } = await supabaseAdmin.from('messages').select('conversation_id, content, created_at')
      .in('conversation_id', saIds).eq('is_internal_note', true).like('content', '🦸 [Superasistente]: Avisando al equipo%')
      .order('created_at', { ascending: false }).limit(1000)
    for (const n of (notes || []) as any[]) {
      if (saQuestion.has(n.conversation_id)) continue
      const q = String(n.content || '').match(/Avisando al equipo — "([\s\S]*)"\s*$/)?.[1]?.trim()
      saQuestion.set(n.conversation_id, q || String(n.content || '').replace(/^🦸 \[Superasistente\]: Avisando al equipo — ?/, ''))
    }
  }
  return items.map(i => ({
    ...i,
    reason: i.kind === 'cliente' ? lastClientText.get(i.conversationId)
      : i.kind === 'superasistente' ? saQuestion.get(i.conversationId)
      : promiseText.get(i.conversationId)
  }))
}
