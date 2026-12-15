export const PENDING_DISMISS_PREFIX = '🗂️ [Pendiente quitado]'

export function latestDismissByConversation(rows: { conversation_id: string; created_at: string; content?: string | null; is_internal_note?: boolean | null }[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const r of rows) {
    if (!r.is_internal_note && r.is_internal_note !== undefined) continue
    if (!String(r.content || '').startsWith(PENDING_DISMISS_PREFIX)) continue
    const t = new Date(r.created_at).getTime()
    if (!Number.isFinite(t)) continue
    if (t > (out.get(r.conversation_id) || 0)) out.set(r.conversation_id, t)
  }
  return out
}
