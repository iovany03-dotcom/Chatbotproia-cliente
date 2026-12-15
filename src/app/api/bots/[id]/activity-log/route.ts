import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { getSignedInUser } from '@/lib/serverAuth'
import { findAdminForUser } from '@/lib/adminPermissions'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: botId } = await params
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const body = await request.json().catch(() => null)
    const changes: { path?: string; oldValue?: unknown; newValue?: unknown }[] = Array.isArray(body?.changes) ? body.changes : []
    if (changes.length === 0) return NextResponse.json({ ok: true })

    const user = await getSignedInUser()
    let adminName: string | null = null
    if (user) {
      const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).single()
      const admin = findAdminForUser(bot?.settings, user)
      adminName = admin?.name?.trim() || null
    }

    const rows = changes
      .filter(c => typeof c.path === 'string' && c.path.trim() && typeof c.newValue === 'boolean')
      .map(c => ({
        bot_id: botId,
        admin_name: adminName,
        admin_email: user?.email || null,
        field_path: c.path!.trim(),
        old_value: typeof c.oldValue === 'boolean' ? c.oldValue : null,
        new_value: c.newValue as boolean
      }))
    if (rows.length === 0) return NextResponse.json({ ok: true })

    const { error } = await supabaseAdmin.from('settings_activity_log').insert(rows)
    if (error) {
      console.error('ACTIVITY_LOG: Error inserting:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  } catch (err: any) {
    console.error('ACTIVITY_LOG: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado.' }, { status: 500 })
  }
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: botId } = await params
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { data, error } = await supabaseAdmin
      .from('settings_activity_log')
      .select('id, admin_name, admin_email, field_path, old_value, new_value, created_at')
      .eq('bot_id', botId)
      .order('created_at', { ascending: false })
      .limit(200)

    if (error) {
      console.error('ACTIVITY_LOG: Error fetching:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ entries: data || [] })
  } catch (err: any) {
    console.error('ACTIVITY_LOG: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado.' }, { status: 500 })
  }
}
