import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getConnection, createCalendarEvent, getFreeBusy } from '@/lib/googleCalendarClient'
import { APP_BASE_URL } from '@/lib/appConfig'
import { triggerFlowForBookingContact } from '@/lib/channelDelivery'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const body = await request.json()

    const { botId, eventTypeId, contactId, startISO, sessionName, sessionDurationMinutes, eventTypeNameOverride, collectedFields, skipConfirmationFlowTrigger } = body
    if (!botId || !eventTypeId || !startISO) {
      return NextResponse.json({ error: 'Faltan parámetros.' }, { status: 400 })
    }

    const { data: bot, error: botErr } = await supabaseAdmin.from('bots').select('*').eq('id', botId).single()
    if (botErr || !bot) throw new Error('Bot no encontrado.')
    const eventType = (bot.settings?.bookingEventTypes || []).find((e: any) => e.id === eventTypeId)
    if (!eventType) throw new Error('Tipo de evento no encontrado.')
    if (eventType.active === false) throw new Error('Este calendario ya no está disponible para reservar.')

    const duration = (typeof sessionDurationMinutes === 'number' && sessionDurationMinutes > 0)
      ? sessionDurationMinutes
      : (parseInt(eventType.restrictions?.duration, 10) || 30)
    const baseName = (typeof eventTypeNameOverride === 'string' && eventTypeNameOverride.trim()) ? eventTypeNameOverride.trim() : eventType.name
    const displayName = sessionName ? `${baseName} (${sessionName})` : baseName

    let contactName = 'Invitado'
    let contactPhone = ''
    let contactVariables: Record<string, any> = {}
    if (contactId) {
      const { data: c } = await supabaseAdmin.from('contacts').select('first_name, last_name, whatsapp_id, variables').eq('id', contactId).single()
      if (c) {
        contactName = [c.first_name, c.last_name].filter(Boolean).join(' ') || 'Invitado'
        contactPhone = c.whatsapp_id || ''
        contactVariables = c.variables || {}
        if (collectedFields && typeof collectedFields === 'object') {
          const cleanFields = Object.fromEntries(
            Object.entries(collectedFields).filter(([, v]) => typeof v === 'string' && v.trim())
          )
          if (Object.keys(cleanFields).length > 0) {
            contactVariables = { ...contactVariables, ...cleanFields }
            await supabaseAdmin.from('contacts').update({ variables: contactVariables }).eq('id', contactId)
          }
        }
      }
    }

    const { data: clashing } = await supabaseAdmin
      .from('bookings')
      .select('id')
      .eq('bot_id', botId)
      .eq('event_type_id', eventTypeId)
      .eq('status', 'confirmed')
      .eq('start_time', new Date(startISO).toISOString())
    if (clashing && clashing.length > 0) {
      return NextResponse.json({ error: 'Ese horario ya no está disponible, elige otro.' }, { status: 409 })
    }

    const maxPerUserRaw = String(eventType.restrictions?.maxBookingsPerUser || 'Ilimitado')
    const maxPerUser = maxPerUserRaw === 'Ilimitado' ? 0 : parseInt(maxPerUserRaw, 10) || 0
    if (maxPerUser > 0 && contactId) {
      const { count } = await supabaseAdmin
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .eq('bot_id', botId)
        .eq('event_type_id', eventTypeId)
        .eq('contact_id', contactId)
        .eq('status', 'confirmed')
        .gt('start_time', new Date().toISOString())
      if ((count || 0) >= maxPerUser) {
        return NextResponse.json({ error: `Ya tienes el máximo de citas permitidas (${maxPerUser}) para este calendario. Cancela una para poder agendar otra.` }, { status: 409 })
      }
    }

    if (bot.settings?.bookingSingleAppointmentAcrossCalendars && contactId) {
      const { count: crossCount } = await supabaseAdmin
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .eq('bot_id', botId)
        .eq('contact_id', contactId)
        .eq('status', 'confirmed')
        .gt('start_time', new Date().toISOString())
      if ((crossCount || 0) > 0) {
        return NextResponse.json({ error: 'Ya tienes una cita próxima agendada. Cancélala para poder agendar otra.' }, { status: 409 })
      }
    }

    const connection = await getConnection(eventType.calendarConnectionId, botId)

    try {
      const start = new Date(startISO)
      const end = new Date(start.getTime() + duration * 60_000)
      const bufferAfterMinutes = parseInt(String(eventType.restrictions?.bufferAfter || '').match(/\d+/)?.[0] || '0', 10)
      const busy = await getFreeBusy(connection, start.toISOString(), end.toISOString())
      const overlaps = busy.some(b => {
        const bStart = new Date(b.start).getTime()
        const bEnd = new Date(b.end).getTime() + bufferAfterMinutes * 60_000
        return start.getTime() < bEnd && end.getTime() > bStart
      })
      if (overlaps) {
        return NextResponse.json({ error: 'Ese horario ya no está disponible, elige otro.' }, { status: 409 })
      }
    } catch {
      // Si falla la consulta a Google (token vencido, red, etc.) seguimos con la reserva en
      // vez de bloquear al cliente por completo — mismo criterio que /api/booking/availability
      // ya usaba para no depender 100% de que Google responda siempre.
    }

    const summary = `${displayName} — ${contactName}`
    const description = `Reservado vía ChatbotProIA.\nNombre: ${contactName}${contactPhone ? `\nTeléfono: ${contactPhone}` : ''}`
    const calendarEvent = await createCalendarEvent(connection, summary, description, startISO, duration)

    const { data: booking, error: insertErr } = await supabaseAdmin
      .from('bookings')
      .insert({
        bot_id: botId,
        event_type_id: eventTypeId,
        event_type_name: displayName,
        contact_id: contactId || null,
        contact_name: contactName,
        contact_phone: contactPhone,
        start_time: new Date(startISO).toISOString(),
        duration_minutes: duration,
        calendar_connection_id: connection.id,
        calendar_event_id: calendarEvent.id,
        status: 'confirmed'
      })
      .select('id')
      .single()
    if (insertErr) throw new Error(insertErr.message)

    if (contactId) {
      const formattedDate = new Date(startISO).toLocaleString('es-MX', {
        dateStyle: 'full',
        timeStyle: 'short',
        timeZone: eventType.timezone || 'America/Mexico_City'
      })
      contactVariables = {
        ...contactVariables,
        booking_date: formattedDate,
        booking_id: booking.id,
        booking_calendar: displayName,
        booking_link: `${APP_BASE_URL}/booking/manage/${botId}?contact=${contactId}`
      }
      await supabaseAdmin.from('contacts').update({ variables: contactVariables }).eq('id', contactId)
    }

    if (contactId && !skipConfirmationFlowTrigger && eventType.notifications?.confirmationFlowId) {
      await triggerFlowForBookingContact({ botId, contactId, flowId: eventType.notifications.confirmationFlowId })
    }

    return NextResponse.json({
      bookingId: booking.id,
      confirmationMessage: eventType.notifications?.confirmationMessage || ''
    })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error desconocido' }, { status: 500 })
  }
}
