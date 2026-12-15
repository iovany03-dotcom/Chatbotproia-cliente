import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getConnection, getFreeBusy } from '@/lib/googleCalendarClient'
import { zonedTimeToUtc, zonedWeekdayKey, zonedToday } from '@/lib/timezone'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const botId = searchParams.get('botId')
  const eventTypeId = searchParams.get('eventTypeId')
  const dateStr = searchParams.get('date')

  const sessionDurationParam = searchParams.get('sessionDurationMinutes')
  if (!botId || !eventTypeId || !dateStr) return NextResponse.json({ error: 'Faltan parámetros.' }, { status: 400 })

  try {
    const { data: bot, error: botErr } = await supabaseAdmin.from('bots').select('*').eq('id', botId).single()
    if (botErr || !bot) throw new Error('Bot no encontrado.')
    const eventType = (bot.settings?.bookingEventTypes || []).find((e: any) => e.id === eventTypeId)
    if (!eventType) throw new Error('Tipo de evento no encontrado.')

    const timezone = eventType.timezone || 'America/Mexico_City'
    const sessionDuration = parseInt(sessionDurationParam || '', 10)
    const duration = (sessionDurationParam && sessionDuration > 0) ? sessionDuration : (parseInt(eventType.restrictions?.duration, 10) || 30)

    const intervalParsed = parseInt(eventType.restrictions?.slotIntervalMinutes, 10)
    const stepMinutes = (intervalParsed && intervalParsed > 0) ? intervalParsed : duration
    const [y, m, d] = dateStr.split('-').map((n: string) => parseInt(n, 10))
    const requestedDate = new Date(Date.UTC(y, m - 1, d))

    const dayKey = zonedWeekdayKey(requestedDate, timezone)
    const daySchedule = eventType.schedule?.[dayKey]
    if (!daySchedule || daySchedule.enabled === false || !daySchedule.ranges?.length) {
      return NextResponse.json({ slots: [] })
    }

    const today = zonedToday(timezone)
    const todayUtc = Date.UTC(today.year, today.month - 1, today.day)
    const requestedUtc = Date.UTC(y, m - 1, d)
    const diffDays = Math.round((requestedUtc - todayUtc) / (24 * 60 * 60_000))
    const minNoticeDays = parseInt(eventType.restrictions?.minNoticeDays, 10) || 0
    if (diffDays < minNoticeDays) return NextResponse.json({ slots: [] })
    if (eventType.restrictions?.schedulingHorizon === 'Dentro de unos días en el futuro') {
      const rollingDays = parseInt(eventType.restrictions?.rollingDays, 10) || 60
      if (diffDays > rollingDays) return NextResponse.json({ slots: [] })
    }

    if (eventType.restrictions?.dailyLimitEnabled === 'Sí') {
      const maxPerDay = parseInt(eventType.restrictions?.maxBookingsPerDay, 10) || 0
      if (maxPerDay > 0) {
        const dayStartUtc = zonedTimeToUtc(y, m - 1 + 1, d, 0, 0, timezone)
        const dayEndUtc = zonedTimeToUtc(y, m - 1 + 1, d, 23, 59, timezone)
        const { count } = await supabaseAdmin
          .from('bookings')
          .select('id', { count: 'exact', head: true })
          .eq('bot_id', botId)
          .eq('event_type_id', eventTypeId)
          .eq('status', 'confirmed')
          .gte('start_time', dayStartUtc.toISOString())
          .lte('start_time', dayEndUtc.toISOString())
        if ((count || 0) >= maxPerDay) return NextResponse.json({ slots: [] })
      }
    }

    const candidates: Date[] = []
    for (const range of daySchedule.ranges) {
      const [startH, startM] = (range.start || '00:00').split(':').map((n: string) => parseInt(n, 10))
      const [endH, endM] = (range.end || '00:00').split(':').map((n: string) => parseInt(n, 10))
      let cursor = zonedTimeToUtc(y, m, d, startH, startM, timezone)
      const rangeEnd = zonedTimeToUtc(y, m, d, endH, endM, timezone)
      while (cursor.getTime() + duration * 60_000 <= rangeEnd.getTime()) {
        candidates.push(new Date(cursor))
        cursor = new Date(cursor.getTime() + stepMinutes * 60_000)
      }
    }
    if (candidates.length === 0) return NextResponse.json({ slots: [] })

    const now = new Date()
    const futureCandidates = candidates.filter(c => c.getTime() > now.getTime())
    if (futureCandidates.length === 0) return NextResponse.json({ slots: [] })

    const bufferAfterMinutes = parseInt(String(eventType.restrictions?.bufferAfter || '').match(/\d+/)?.[0] || '0', 10)

    let busy: { start: string, end: string }[] = []
    try {
      const connection = await getConnection(eventType.calendarConnectionId, botId)
      const dayStart = futureCandidates[0]
      const dayEnd = new Date(futureCandidates[futureCandidates.length - 1].getTime() + duration * 60_000)
      busy = await getFreeBusy(connection, dayStart.toISOString(), dayEnd.toISOString())
    } catch {
      // No connection or freebusy failure — fall back to schedule-only availability
    }

    const isFree = (slotStart: Date) => {
      const slotEnd = new Date(slotStart.getTime() + duration * 60_000)
      return !busy.some(b => {
        const bStart = new Date(b.start).getTime()
        const bEnd = new Date(b.end).getTime() + bufferAfterMinutes * 60_000
        return slotStart.getTime() < bEnd && slotEnd.getTime() > bStart
      })
    }

    const freeSlots = futureCandidates.filter(isFree).map(s => s.toISOString())
    return NextResponse.json({ slots: freeSlots, timezone })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error desconocido' }, { status: 400 })
  }
}
