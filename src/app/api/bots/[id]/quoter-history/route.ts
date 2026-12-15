import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { getSignedInUser } from '@/lib/serverAuth'
import { findAdminForUser } from '@/lib/adminPermissions'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: botId } = await params
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { data, error } = await supabaseAdmin
      .from('quoter_quotes')
      .select('id, conversation_id, contact_id, currency, total, items, not_found, note, is_test, tested_by, created_at, contacts(first_name, last_name)')
      .eq('bot_id', botId)
      .order('created_at', { ascending: false })
      .limit(100)

    if (error) {
      console.error('QUOTER_HISTORY: Error fetching:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ quotes: data || [] })
  } catch (err: any) {
    console.error('QUOTER_HISTORY: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado.' }, { status: 500 })
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: botId } = await params
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const body = await request.json().catch(() => null)
    const currency = typeof body?.currency === 'string' ? body.currency : '$'
    const total = Number(body?.total)
    const items = Array.isArray(body?.items) ? body.items : []
    const notFound = Array.isArray(body?.notFound) ? body.notFound : []
    const note = typeof body?.note === 'string' ? body.note : null
    if (!Number.isFinite(total)) {
      return NextResponse.json({ error: 'Cotización inválida.' }, { status: 400 })
    }

    const user = await getSignedInUser()
    let testedBy: string | null = null
    if (user) {
      const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).single()
      const admin = findAdminForUser(bot?.settings, user)
      testedBy = admin?.name?.trim() || user.email || null
    }

    const { error } = await supabaseAdmin.from('quoter_quotes').insert({
      bot_id: botId,
      conversation_id: null,
      contact_id: null,
      currency,
      total,
      items,
      not_found: notFound,
      note,
      is_test: true,
      tested_by: testedBy
    })
    if (error) {
      console.error('QUOTER_HISTORY: Error inserting test quote:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  } catch (err: any) {
    console.error('QUOTER_HISTORY: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado.' }, { status: 500 })
  }
}
