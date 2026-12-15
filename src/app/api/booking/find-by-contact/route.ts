import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const botId = searchParams.get('botId')
  const eventTypeId = searchParams.get('eventTypeId')
  const contactId = searchParams.get('contactId')
  if (!botId || !eventTypeId || !contactId) return NextResponse.json({ error: 'Faltan parámetros.' }, { status: 400 })

  const { data: bookings, error } = await supabaseAdmin
    .from('bookings')
    .select('id, start_time, duration_minutes, event_type_name')
    .eq('bot_id', botId)
    .eq('event_type_id', eventTypeId)
    .eq('contact_id', contactId)
    .eq('status', 'confirmed')
    .gt('start_time', new Date().toISOString())
    .order('start_time', { ascending: true })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ bookings: bookings || [] })
}
