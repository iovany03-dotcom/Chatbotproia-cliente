import { supabaseAdmin } from '@/lib/supabaseAdmin'

export const WHATSAPP_WINDOW_MS = 24 * 60 * 60 * 1000
const INBOUND_SENDERS = ['contact']

export async function lastInboundAt(botId: string, contactId: string): Promise<number | null> {
  const { data: convs } = await supabaseAdmin
    .from('conversations')
    .select('id')
    .eq('bot_id', botId)
    .eq('contact_id', contactId)
  const ids = (convs || []).map((c: any) => c.id)
  if (ids.length === 0) return null
  const { data: msg } = await supabaseAdmin
    .from('messages')
    .select('created_at')
    .in('conversation_id', ids)
    .in('sender', INBOUND_SENDERS)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return msg?.created_at ? new Date(msg.created_at).getTime() : null
}

export async function contactsWithinWindow(botId: string): Promise<Set<string>> {
  const since = new Date(Date.now() - WHATSAPP_WINDOW_MS).toISOString()
  const { data: convs } = await supabaseAdmin
    .from('conversations')
    .select('id, contact_id')
    .eq('bot_id', botId)
    .gte('last_message_at', since)
  const byConv = new Map((convs || []).map((c: any) => [String(c.id), String(c.contact_id)]))
  const result = new Set<string>()
  const ids = Array.from(byConv.keys())
  for (let i = 0; i < ids.length; i += 200) {
    const { data: msgs } = await supabaseAdmin
      .from('messages')
      .select('conversation_id')
      .in('conversation_id', ids.slice(i, i + 200))
      .in('sender', INBOUND_SENDERS)
      .gte('created_at', since)
    for (const m of msgs || []) {
      const contactId = byConv.get(String((m as any).conversation_id))
      if (contactId) result.add(contactId)
    }
  }
  return result
}
