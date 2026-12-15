import webpush from 'web-push'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { VAPID_PUBLIC_KEY } from '@/lib/pushConfig'

export async function notifyCallAnswered(opts: { botId: string; parentCallSid: string; answeredAdminId: string }): Promise<void> {
  const { botId, parentCallSid, answeredAdminId } = opts
  if (!botId || !parentCallSid || !answeredAdminId) return

  const { data: claimed } = await supabaseAdmin
    .from('calls')
    .update({ answered_by_admin_id: answeredAdminId })
    .eq('twilio_call_sid', parentCallSid)
    .eq('bot_id', botId)
    .eq('direction', 'inbound')
    .is('answered_by_admin_id', null)
    .select('from_number, contact_id')
  const call = claimed?.[0]
  if (!call) return

  const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY
  if (!vapidPrivateKey || !VAPID_PUBLIC_KEY) return

  const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
  const admins: any[] = Array.isArray(bot?.settings?.admins) ? bot.settings.admins.filter((a: any) => a?.id) : []
  const answerer = admins.find(a => a.id === answeredAdminId)
  const answererName = String(answerer?.name || '').trim() || 'un asesor'

  let callerLabel = call.from_number || 'un número desconocido'
  if (call.contact_id) {
    const { data: contact } = await supabaseAdmin.from('contacts').select('first_name, last_name').eq('id', call.contact_id).maybeSingle()
    const full = [contact?.first_name, contact?.last_name].filter(Boolean).join(' ').trim()
    if (full) callerLabel = `${full} (${call.from_number})`
  }

  webpush.setVapidDetails((process.env.VAPID_SUBJECT || 'mailto:admin@example.com'), VAPID_PUBLIC_KEY, vapidPrivateKey)
  const payload = JSON.stringify({
    title: `📞 Contestó ${answererName}`,
    body: `${answererName} tomó la llamada de ${callerLabel}`,
    url: `/llamadas?botId=${botId}`
  })
  for (const admin of admins) {
    if (admin.id === answeredAdminId) continue
    try {
      const { data: subs } = await supabaseAdmin.from('push_subscriptions').select('*').eq('admin_id', admin.id)
      for (const sub of (subs || [])) {
        try {
          await webpush.sendNotification(sub.subscription, payload)
        } catch (err: any) {
          if (err.statusCode === 404 || err.statusCode === 410) {
            await supabaseAdmin.from('push_subscriptions').delete().eq('id', sub.id)
          }
        }
      }
    } catch (err) {
      console.error('TWILIO_ANSWERED: Error mandando push de "contestó":', err)
    }
  }
}
