import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getConnection, getFreeBusy, updateCalendarEventTime, cancelCalendarEvent, createCalendarEvent } from '@/lib/googleCalendarClient'
import { triggerFlowForBookingContact } from '@/lib/channelDelivery'
import { APP_BASE_URL } from '@/lib/appConfig'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const botId = searchParams.get('botId')
  const eventTypeId = searchParams.get('eventTypeId') || null
  const contactId = searchParams.get('contactId')
  if (!botId || !contactId) return NextResponse.json({ error: 'Faltan parámetros.' }, { status: 400 })

  try {
    const { data: bot, error: botErr } = await supabaseAdmin.from('bots').select('*').eq('id', botId).single()
    if (botErr || !bot) throw new Error('Bot no encontrado.')
    const eventTypes = bot.settings?.bookingEventTypes || []
    let eventType: any = null
    if (eventTypeId) {
      eventType = eventTypes.find((e: any) => e.id === eventTypeId)
      if (!eventType) throw new Error('Tipo de evento no encontrado.')
    }

    let query = supabaseAdmin
      .from('bookings')
      .select('id, event_type_id, event_type_name, contact_name, start_time, duration_minutes, status')
      .eq('bot_id', botId)
      .eq('contact_id', contactId)
      .eq('status', 'confirmed')
      .gt('start_time', new Date().toISOString())
      .order('start_time', { ascending: true })
      .limit(1)
    if (eventTypeId) query = query.eq('event_type_id', eventTypeId)
    const { data: booking, error } = await query.maybeSingle()
    if (error) throw new Error(error.message)
    if (!booking) {
      return NextResponse.json({
        error: eventTypeId ? 'No se encontró ninguna reserva próxima para este calendario.' : 'No se encontró ninguna reserva próxima.'
      }, { status: 404 })
    }

    const resolvedEventType = eventType || eventTypes.find((e: any) => e.id === booking.event_type_id)

    return NextResponse.json({
      booking,
      botName: bot.name,
      eventType: resolvedEventType
        ? { id: resolvedEventType.id, name: resolvedEventType.name, timezone: resolvedEventType.timezone, restrictions: resolvedEventType.restrictions }
        : null
    })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error desconocido' }, { status: 400 })
  }
}

function resolveEventTypeName(name: string, contact: { first_name?: string; last_name?: string; whatsapp_id?: string; email?: string; variables?: Record<string, any> } | null): string {
  if (!name) return name
  if (!contact) return name
  return name.replace(/{{([^}]+)}}/g, (_match, p1) => {
    const key = String(p1).trim()
    const vars = contact.variables || {}
    if (vars[key] !== undefined) return String(vars[key])
    const norm = key.toLowerCase().replace(/[\s_-]/g, '')
    if (norm === 'firstname') return contact.first_name || ''
    if (norm === 'lastname') return contact.last_name || ''
    if (norm === 'phone') return contact.whatsapp_id || ''
    if (norm === 'email') return contact.email || ''
    return ''
  })
}

export async function POST(request: Request) {
  try {
    const { bookingId, action, startISO, eventTypeId } = await request.json()
    if (!bookingId || !action) return NextResponse.json({ error: 'Faltan parámetros.' }, { status: 400 })

    const { data: booking, error } = await supabaseAdmin.from('bookings').select('*').eq('id', bookingId).single()
    if (error || !booking) throw new Error('Reserva no encontrada.')
    if (booking.status === 'cancelled') return NextResponse.json({ error: 'Esta reserva ya está cancelada.' }, { status: 409 })

    const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', booking.bot_id).maybeSingle()
    const allEventTypes = bot?.settings?.bookingEventTypes || []
    const eventType = allEventTypes.find((e: any) => e.id === booking.event_type_id)

    let targetEventType = eventType
    if (action === 'reschedule' && eventTypeId && eventTypeId !== booking.event_type_id) {
      targetEventType = allEventTypes.find((e: any) => e.id === eventTypeId)
      if (!targetEventType) return NextResponse.json({ error: 'El calendario elegido ya no existe.' }, { status: 400 })
      if (targetEventType.active === false) return NextResponse.json({ error: 'Ese calendario ya no está disponible.' }, { status: 400 })
    }
    const getNotificationFlowId = (key: 'cancellationFlowId' | 'rescheduleFlowId'): string | null => {
      if (!booking.contact_id) return null
      return targetEventType?.notifications?.[key] || null
    }

    if (action === 'cancel') {
      if (booking.calendar_connection_id && booking.calendar_event_id) {
        try {
          const connection = await getConnection(booking.calendar_connection_id)
          await cancelCalendarEvent(connection, booking.calendar_event_id)
        } catch {
          // Event may already be gone from the calendar — proceed to mark cancelled regardless.
        }
      }
      await supabaseAdmin.from('bookings').update({ status: 'cancelled' }).eq('id', bookingId)

      if (booking.contact_id && booking.event_type_id) {
        const { data: contactRow } = await supabaseAdmin.from('contacts').select('variables').eq('id', booking.contact_id).maybeSingle()
        const rebookLink = `${APP_BASE_URL}/book/${booking.bot_id}/${booking.event_type_id}?contact=${booking.contact_id}`
        await supabaseAdmin.from('contacts').update({
          variables: { ...(contactRow?.variables || {}), rebook_link: rebookLink }
        }).eq('id', booking.contact_id)
      }

      const cancellationFlowId = getNotificationFlowId('cancellationFlowId')
      if (cancellationFlowId) {
        await triggerFlowForBookingContact({ botId: booking.bot_id, contactId: booking.contact_id, flowId: cancellationFlowId })
      }
      return NextResponse.json({ ok: true })
    }

    if (action === 'reschedule') {
      if (!startISO || isNaN(new Date(startISO).getTime())) return NextResponse.json({ error: 'Falta una fecha/hora válida.' }, { status: 400 })

      const isSwitchingCalendar = targetEventType && targetEventType.id !== booking.event_type_id
      const connectionId = targetEventType?.calendarConnectionId || booking.calendar_connection_id

      if (connectionId) {
        try {
          const connection = await getConnection(connectionId)
          const start = new Date(startISO)
          const end = new Date(start.getTime() + booking.duration_minutes * 60_000)
          const busy = await getFreeBusy(connection, start.toISOString(), end.toISOString())
          const overlaps = busy.some((b: any) => {
            const bStart = new Date(b.start).getTime()
            const bEnd = new Date(b.end).getTime()

            if (!isSwitchingCalendar && new Date(booking.start_time).getTime() === bStart) return false
            return start.getTime() < bEnd && end.getTime() > bStart
          })
          if (overlaps) return NextResponse.json({ error: 'Ese horario ya no está disponible, elige otro.' }, { status: 409 })

          if (booking.calendar_event_id) {
            if (isSwitchingCalendar) {

              try { await cancelCalendarEvent(connection, booking.calendar_event_id) } catch {}
            } else {
              await updateCalendarEventTime(connection, booking.calendar_event_id, startISO, booking.duration_minutes)
            }
          }
        } catch (err: any) {
          if (err.message?.includes('ya no está disponible')) throw err

        }
      }

      const { data: contactRow } = booking.contact_id
        ? await supabaseAdmin.from('contacts').select('first_name, last_name, whatsapp_id, email, variables').eq('id', booking.contact_id).maybeSingle()
        : { data: null }

      const bookingUpdate: Record<string, any> = { start_time: new Date(startISO).toISOString() }
      if (isSwitchingCalendar) {
        bookingUpdate.event_type_id = targetEventType.id
        bookingUpdate.event_type_name = resolveEventTypeName(targetEventType.name, contactRow) || targetEventType.name
        bookingUpdate.calendar_connection_id = connectionId

        if (connectionId) {
          try {
            const connection = await getConnection(connectionId)
            const summary = `${bookingUpdate.event_type_name} — ${booking.contact_name || 'Cliente'}`
            const newEvent = await createCalendarEvent(connection, summary, 'Reagendado vía ChatbotProIA (panel de operador).', startISO, booking.duration_minutes)
            bookingUpdate.calendar_event_id = newEvent.id
          } catch {

            bookingUpdate.calendar_event_id = null
          }
        }
      }
      await supabaseAdmin.from('bookings').update(bookingUpdate).eq('id', bookingId)

      if (booking.contact_id) {
        const formattedDate = new Date(startISO).toLocaleString('es-MX', {
          dateStyle: 'full',
          timeStyle: 'short',
          timeZone: targetEventType?.timezone || 'America/Mexico_City'
        })
        await supabaseAdmin.from('contacts').update({
          variables: { ...(contactRow?.variables || {}), booking_date: formattedDate }
        }).eq('id', booking.contact_id)
      }

      const rescheduleFlowId = getNotificationFlowId('rescheduleFlowId')
      if (rescheduleFlowId) {
        await triggerFlowForBookingContact({ botId: booking.bot_id, contactId: booking.contact_id, flowId: rescheduleFlowId })
      }
      return NextResponse.json({ ok: true })
    }

    return NextResponse.json({ error: `Acción desconocida: "${action}".` }, { status: 400 })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error desconocido' }, { status: 500 })
  }
}
