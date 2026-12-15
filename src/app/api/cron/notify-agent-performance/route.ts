import { existingAdminNames } from '@/lib/adminRename'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { APP_BASE_URL } from '@/lib/appConfig'
import { internalFetchHeaders } from '@/lib/internalAuth'

export const dynamic = 'force-dynamic'

const THRESHOLD_MINUTES = 60
const MARKER_PREFIX = '⏰ [Aviso de desempeño]:'
const MAX_LOOKBACK_DAYS = 3
const MAX_CANDIDATE_CONVERSATIONS = 200

export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization')
  const expected = process.env.CRON_SECRET
  if (expected && authHeader !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data: bots, error: botsError } = await supabaseAdmin.from('bots').select('id, settings')
  if (botsError) {
    console.error('CRON_NOTIFY_AGENT_PERFORMANCE: Error fetching bots:', botsError)
    return NextResponse.json({ error: botsError.message }, { status: 500 })
  }

  let checked = 0
  let notified = 0

  for (const bot of bots || []) {
    const admins: any[] = Array.isArray(bot.settings?.admins) ? bot.settings.admins : []
    const monitoredAdmins = admins.filter(a => a?.performanceMonitoringEnabled === true && a?.id)
    if (monitoredAdmins.length === 0) continue

    const recipients: string[] = Array.isArray(bot.settings?.aiTools?.notifyUnansweredRecipients)
      ? bot.settings.aiTools.notifyUnansweredRecipients
      : []
    if (recipients.length === 0) continue

    try {
      const lookbackCutoff = new Date(Date.now() - MAX_LOOKBACK_DAYS * 24 * 60 * 60 * 1000).toISOString()
      const { data: convs } = await supabaseAdmin
        .from('conversations')
        .select('id, contact_id, last_message_at, assigned_admin_id, assigned_admin_ids')
        .eq('bot_id', bot.id)
        .neq('status', 'bot')
        .gte('last_message_at', lookbackCutoff)
        .order('last_message_at', { ascending: false })
        .limit(MAX_CANDIDATE_CONVERSATIONS)
      if (!convs || convs.length === 0) continue

      const monitoredIds = new Set(monitoredAdmins.map(a => a.id))
      const relevantConvs = convs.filter(c => {
        const ids: string[] = Array.isArray(c.assigned_admin_ids) ? c.assigned_admin_ids : (c.assigned_admin_id ? [c.assigned_admin_id] : [])
        return ids.some(id => monitoredIds.has(id))
      })
      if (relevantConvs.length === 0) continue

      const convIds = relevantConvs.map(c => c.id)
      const { data: msgs } = await supabaseAdmin
        .from('messages')
        .select('conversation_id, sender, content, is_internal_note, created_at')
        .in('conversation_id', convIds)
        .order('created_at', { ascending: false })
        .limit(1000)

      const lastRealMsgByConv = new Map<string, any>()
      const lastMarkerByConv = new Map<string, string>()
      for (const m of msgs || []) {
        if (m.is_internal_note) {
          if (m.content?.startsWith(MARKER_PREFIX) && !lastMarkerByConv.has(m.conversation_id)) {
            lastMarkerByConv.set(m.conversation_id, m.created_at)
          }
          continue
        }
        if (!lastRealMsgByConv.has(m.conversation_id)) lastRealMsgByConv.set(m.conversation_id, m)
      }

      const contactIds = Array.from(new Set(relevantConvs.map(c => c.contact_id).filter(Boolean)))
      const { data: contactsData } = contactIds.length > 0
        ? await supabaseAdmin.from('contacts').select('id, first_name, last_name').in('id', contactIds)
        : { data: [] as any[] }
      const contactById = new Map((contactsData || []).map((c: any) => [c.id, c]))
      const adminById = new Map(monitoredAdmins.map(a => [a.id, a]))

      for (const conv of relevantConvs) {
        checked++
        const lastMsg = lastRealMsgByConv.get(conv.id)
        if (!lastMsg || lastMsg.sender !== 'contact') continue
        const minutesSince = (Date.now() - new Date(lastMsg.created_at).getTime()) / 60000
        if (minutesSince < THRESHOLD_MINUTES) continue

        const lastMarkerAt = lastMarkerByConv.get(conv.id)
        if (lastMarkerAt && new Date(lastMarkerAt).getTime() > new Date(lastMsg.created_at).getTime()) continue

        const ids: string[] = Array.isArray(conv.assigned_admin_ids) ? conv.assigned_admin_ids : (conv.assigned_admin_id ? [conv.assigned_admin_id] : [])
        const responsibleNames = ids.filter(id => monitoredIds.has(id)).map(id => adminById.get(id)?.name?.trim()).filter(Boolean)
        if (responsibleNames.length === 0) continue

        const contact = contactById.get(conv.contact_id)
        const contactName = contact ? `${contact.first_name || ''} ${contact.last_name || ''}`.trim() : ''
        const contactLabel = contactName || 'un cliente'
        const minutesLabel = minutesSince >= 60 ? `${Math.floor(minutesSince / 60)}h ${Math.round(minutesSince % 60)}m` : `${Math.round(minutesSince)} min`

        try {
          await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
            body: JSON.stringify({
              botId: bot.id,
              admins: recipients,
              message: `${responsibleNames.join(', ')} lleva ${minutesLabel} sin responderle a ${contactLabel}.`,
              conversationId: conv.id
            })
          })
          await supabaseAdmin.from('messages').insert({
            bot_id: bot.id,
            conversation_id: conv.id,
            sender: 'bot',
            content: `${MARKER_PREFIX} ${responsibleNames.join(', ')} sin responder (${minutesLabel}). Se avisó a ${existingAdminNames(bot.settings, recipients).join(', ')}.`,
            is_internal_note: true
          })
          notified++
        } catch (err) {
          console.error('CRON_NOTIFY_AGENT_PERFORMANCE: Error notifying for conversation', conv.id, err)
        }
      }
    } catch (err) {
      console.error('CRON_NOTIFY_AGENT_PERFORMANCE: Error processing bot', bot.id, err)
    }
  }

  return NextResponse.json({ ok: true, checked, notified })
}
