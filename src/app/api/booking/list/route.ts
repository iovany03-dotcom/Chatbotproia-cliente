import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const botId = searchParams.get('botId')

  const contactId = searchParams.get('contactId')
  if (!botId) return NextResponse.json({ error: 'Falta botId.' }, { status: 400 })

  let query = supabaseAdmin
    .from('bookings')
    .select('id, event_type_id, event_type_name, contact_id, contact_name, contact_phone, start_time, duration_minutes, status, created_at')
    .eq('bot_id', botId)
  if (contactId) query = query.eq('contact_id', contactId)

  const { data: bookings, error } = await query
    .order('start_time', { ascending: false })
    .limit(200)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ bookings: bookings || [] })
}
