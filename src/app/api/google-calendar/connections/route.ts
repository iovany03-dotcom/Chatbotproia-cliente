import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const botId = searchParams.get('botId')
  if (!botId) return NextResponse.json({ error: 'Falta botId' }, { status: 400 })
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError

  const { data, error } = await supabaseAdmin
    .from('google_calendar_connections')
    .select('id, email, calendar_id, connected_at')
    .eq('bot_id', botId)
    .order('connected_at', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ connections: data || [] })
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'Falta id' }, { status: 400 })

  const { data: existing } = await supabaseAdmin.from('google_calendar_connections').select('bot_id').eq('id', id).maybeSingle()
  if (!existing) return NextResponse.json({ ok: true })
  const authError = await requireBotAccess(request, existing.bot_id)
  if (authError) return authError

  const { error } = await supabaseAdmin.from('google_calendar_connections').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
