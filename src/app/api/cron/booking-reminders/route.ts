import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { sendBookingReminder, reminderOffsetMs, type BookingReminder } from '@/lib/bookingReminders'

export const dynamic = 'force-dynamic'

const TOLERANCE_MS = 20 * 60_000

export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization')
  const expected = process.env.CRON_SECRET
  if (expected && authHeader !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const now = Date.now()
  const { data: bots, error: botsError } = await supabaseAdmin.from('bots').select('id, settings')
  if (botsError) {
    console.error('CRON_BOOKING_REMINDERS: Error fetching bots:', botsError)
    return NextResponse.json({ error: botsError.message }, { status: 500 })
  }

  let checked = 0
  let sent = 0

  for (const bot of bots || []) {
    const eventTypes: any[] = Array.isArray(bot.settings?.bookingEventTypes) ? bot.settings.bookingEventTypes : []
    const eventTypesWithReminders = eventTypes.filter(et => Array.isArray(et.notifications?.reminders) && et.notifications.reminders.length > 0)
    if (eventTypesWithReminders.length === 0) continue

    const { data: bookings, error: bookingsError } = await supabaseAdmin
      .from('bookings')
      .select('*')
      .eq('bot_id', bot.id)
      .eq('status', 'confirmed')
      .in('event_type_id', eventTypesWithReminders.map(et => et.id))
      .gt('start_time', new Date().toISOString())
      .limit(500)
    if (bookingsError) {
      console.error('CRON_BOOKING_REMINDERS: Error fetching bookings for bot', bot.id, bookingsError)
      continue
    }

    for (const booking of bookings || []) {
      checked++
      const eventType = eventTypesWithReminders.find(et => et.id === booking.event_type_id)
      if (!eventType) continue
      const alreadySent: string[] = Array.isArray(booking.reminders_sent) ? booking.reminders_sent : []
      const reminders: BookingReminder[] = eventType.notifications.reminders

      for (const reminder of reminders) {
        if (alreadySent.includes(reminder.id)) continue
        const reminderTime = new Date(booking.start_time).getTime() - reminderOffsetMs(reminder.amount, reminder.unit)
        if (now < reminderTime || now >= reminderTime + TOLERANCE_MS) continue

        try {
          await sendBookingReminder({ botId: bot.id, booking, eventType, reminder })
          sent++
        } catch (err: any) {
          console.error('CRON_BOOKING_REMINDERS: Error sending reminder', reminder.id, 'for booking', booking.id, err)
        }

        alreadySent.push(reminder.id)
        await supabaseAdmin.from('bookings').update({ reminders_sent: alreadySent }).eq('id', booking.id)
      }
    }
  }

  return NextResponse.json({ ok: true, checked, sent })
}
