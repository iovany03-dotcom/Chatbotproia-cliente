import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { fetchGraphApiWithRetry } from '@/lib/channelDelivery'

const REACTION_EMOJI = '✅'

async function sendReaction(phoneId: string, token: string, to: string, messageId: string): Promise<boolean> {
  try {
    const res = await fetchGraphApiWithRetry(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: to.replace(/\D/g, ''),
        type: 'reaction',
        reaction: { message_id: messageId, emoji: REACTION_EMOJI }
      })
    })
    return res.ok
  } catch {
    return false
  }
}

async function reactToRows(rows: any[], phoneKey: string): Promise<number> {
  const settingsByBot = new Map<string, any>()
  let reacted = 0
  for (const row of rows) {
    const to = String(row?.payload?.[phoneKey] || '')
    if (!row?.external_id || !to || row?.payload?.handled_reaction_at) continue
    if (!settingsByBot.has(row.bot_id)) {
      const { data } = await supabaseAdmin.from('bots').select('settings').eq('id', row.bot_id).maybeSingle()
      settingsByBot.set(row.bot_id, data?.settings || {})
    }
    const settings = settingsByBot.get(row.bot_id)
    const phoneId = settings?.connectedWhatsAppPhoneId
    const token = settings?.connectedWhatsAppToken
    if (!phoneId || !token) continue

    await supabaseAdmin.from('messages').update({ payload: { ...(row.payload || {}), handled_reaction_at: new Date().toISOString() } }).eq('id', row.id)
    if (await sendReaction(phoneId, token, to, String(row.external_id))) reacted++
  }
  return reacted
}

export async function reactQuoteDraftHandled(draftId: string): Promise<number> {
  try {
    const { data: rows } = await supabaseAdmin
      .from('messages')
      .select('id, bot_id, external_id, payload')
      .eq('payload->>quote_draft_id', draftId)
      .not('external_id', 'is', null)
      .limit(50)
    return await reactToRows(rows || [], 'quote_draft_admin_phone')
  } catch (err) {
    console.error('ADMIN_REACTIONS: Error reaccionando a la cotización atendida:', err)
    return 0
  }
}

export async function reactSuperassistantConsultHandled(conversationId: string): Promise<number> {
  try {
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
    const { data: rows } = await supabaseAdmin
      .from('messages')
      .select('id, bot_id, external_id, payload')
      .eq('conversation_id', conversationId)
      .not('payload->>superasistente_admin_phone', 'is', null)
      .not('external_id', 'is', null)
      .gte('created_at', since)
      .limit(50)
    return await reactToRows(rows || [], 'superasistente_admin_phone')
  } catch (err) {
    console.error('ADMIN_REACTIONS: Error reaccionando a la consulta atendida:', err)
    return 0
  }
}
