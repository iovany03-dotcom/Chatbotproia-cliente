import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getConnection, cancelCalendarEvent } from '@/lib/googleCalendarClient'
import { triggerFlowForBookingContact } from '@/lib/channelDelivery'
import { APP_BASE_URL } from '@/lib/appConfig'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const bookingId = searchParams.get('bookingId')
  if (!bookingId) return NextResponse.json({ error: 'Falta bookingId.' }, { status: 400 })

  const { data: booking, error } = await supabaseAdmin
    .from('bookings')
    .select('id, event_type_name, contact_name, start_time, duration_minutes, status')
    .eq('id', bookingId)
    .single()
  if (error || !booking) return NextResponse.json({ error: 'Reserva no encontrada.' }, { status: 404 })

  return NextResponse.json({ booking })
}

export async function POST(request: Request) {
  try {
    const { bookingId } = await request.json()
    if (!bookingId) return NextResponse.json({ error: 'Falta bookingId.' }, { status: 400 })

    const { data: booking, error } = await supabaseAdmin.from('bookings').select('*').eq('id', bookingId).single()
    if (error || !booking) throw new Error('Reserva no encontrada.')
    if (booking.status === 'cancelled') return NextResponse.json({ ok: true, alreadyCancelled: true })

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
      const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', booking.bot_id).maybeSingle()
      const eventType = (bot?.settings?.bookingEventTypes || []).find((e: any) => e.id === booking.event_type_id)
      const cancellationFlowId = eventType?.notifications?.cancellationFlowId || null

      const { data: contactRow } = await supabaseAdmin.from('contacts').select('variables').eq('id', booking.contact_id).maybeSingle()
      const rebookLink = `${APP_BASE_URL}/book/${booking.bot_id}/${booking.event_type_id}?contact=${booking.contact_id}`
      await supabaseAdmin.from('contacts').update({
        variables: { ...(contactRow?.variables || {}), rebook_link: rebookLink }
      }).eq('id', booking.contact_id)

      if (cancellationFlowId) {
        await triggerFlowForBookingContact({ botId: booking.bot_id, contactId: booking.contact_id, flowId: cancellationFlowId })
      }
    }

    return NextResponse.json({ ok: true })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error desconocido' }, { status: 500 })
  }
}
