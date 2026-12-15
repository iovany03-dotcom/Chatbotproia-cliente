import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { APP_BASE_URL } from '@/lib/appConfig'
import { logBotError } from '@/lib/flowEngine'
import { triggerFlowForBookingContact } from '@/lib/channelDelivery'
import type { BookingReminder, BookingReminderParamField } from '@/lib/bookingReminderTypes'

export type { BookingReminder, BookingReminderParamField } from '@/lib/bookingReminderTypes'
export { reminderOffsetMs, BOOKING_REMINDER_PARAM_FIELD_LABELS } from '@/lib/bookingReminderTypes'

function resolveParamValue(field: BookingReminderParamField, booking: any, eventType: any, botId: string): string {
  const tz = eventType?.timezone || 'America/Mexico_City'
  switch (field) {
    case 'contact_name': return booking.contact_name || 'cliente'
    case 'event_type_name': return booking.event_type_name || eventType?.name || 'tu cita'
    case 'date': return new Date(booking.start_time).toLocaleDateString('es-MX', { dateStyle: 'full', timeZone: tz })
    case 'time': return new Date(booking.start_time).toLocaleTimeString('es-MX', { timeStyle: 'short', timeZone: tz })
    case 'booking_link': return `${APP_BASE_URL}/booking/manage/${botId}${booking.contact_id ? `?contact=${booking.contact_id}` : ''}`
    default: return ''
  }
}

export async function sendBookingReminder(opts: {
  botId: string
  booking: any
  eventType: any
  reminder: BookingReminder
}): Promise<void> {
  const { botId, booking, eventType, reminder } = opts
  const kind = reminder.kind === 'template' ? 'template' : 'flow'

  if (kind === 'flow') {
    if (!reminder.flowId || !booking.contact_id) return
    await triggerFlowForBookingContact({ botId, contactId: booking.contact_id, flowId: reminder.flowId })
    return
  }

  if (!reminder.template?.name || !reminder.template?.language || !booking.contact_phone) return

  const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).single()
  const { data: waChannel } = await supabaseAdmin
    .from('channels')
    .select('credentials')
    .eq('bot_id', botId)
    .eq('type', 'whatsapp')
    .limit(1)
    .maybeSingle()

  const settings = { ...(bot?.settings || {}), ...(waChannel?.credentials || {}) }
  const phoneId = settings.connectedWhatsAppPhoneId
  const token = settings.connectedWhatsAppToken
  const wabaId = settings.connectedWhatsAppWabaId
  if (!phoneId || !token) return

  const paramFields = reminder.template.paramFields || []
  const parameterValues = paramFields.map(f => resolveParamValue(f, booking, eventType, botId))

  const res = await fetch(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: String(booking.contact_phone).replace(/\D/g, ''),
      type: 'template',
      template: {
        name: reminder.template.name,
        language: { code: reminder.template.language },
        ...(parameterValues.length > 0
          ? { components: [{ type: 'body', parameters: parameterValues.map(v => ({ type: 'text', text: v })) }] }
          : {})
      }
    })
  })
  const data = await res.json()

  if (!res.ok) {
    await logBotError({ botId, source: 'Recordatorio de cita (WhatsApp)', error: data?.error?.message || JSON.stringify(data) })
    return
  }

  let renderedText = `[Plantilla: ${reminder.template.name}]`
  if (wabaId) {
    try {
      const tplRes = await fetch(
        `https://graph.facebook.com/v18.0/${wabaId}/message_templates?name=${encodeURIComponent(reminder.template.name)}&fields=name,language,components&access_token=${token}`
      )
      const tplData = await tplRes.json()
      const match = (tplData.data || []).find((t: any) => t.language === reminder.template!.language)
      const bodyText = match?.components?.find((c: any) => c.type === 'BODY')?.text
      if (bodyText) {
        renderedText = parameterValues.reduce(
          (acc: string, val: string, idx: number) => acc.replace(new RegExp(`\\{\\{${idx + 1}\\}\\}`, 'g'), val),
          bodyText
        )
      }
    } catch {
      // Falls back to the "[Plantilla: name]" placeholder above.
    }
  }

  if (booking.contact_id) {
    const { data: conv } = await supabaseAdmin
      .from('conversations')
      .select('id')
      .eq('bot_id', botId)
      .eq('contact_id', booking.contact_id)
      .order('last_message_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (conv) {
      await supabaseAdmin.from('messages').insert({
        conversation_id: conv.id,
        bot_id: botId,
        sender: 'bot',
        content: renderedText,
        payload: {
          source: 'booking_reminder',
          delivery_status: 'accepted',
          whatsapp_template: { name: reminder.template.name, language: reminder.template.language }
        },
        status: 'pending',
        external_id: data?.messages?.[0]?.id || null
      })
      await supabaseAdmin.from('conversations').update({
        last_message_preview: renderedText,
        last_message_at: new Date().toISOString()
      }).eq('id', conv.id)
    }
  }
}
