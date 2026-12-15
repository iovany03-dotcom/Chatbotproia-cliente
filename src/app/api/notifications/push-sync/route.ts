import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getSignedInUser } from '@/lib/serverAuth'
import { findAdminForUser } from '@/lib/adminPermissions'

async function adminsForUser() {
  const user = await getSignedInUser()
  if (!user) return null
  const { data: bots } = await supabaseAdmin.from('bots').select('id, admins:settings->admins')
  const targets = new Map<string, string>()
  let anyAdmin = false
  for (const bot of bots || []) {
    const admin = findAdminForUser({ admins: (bot as any).admins }, user)
    if (!admin?.id) continue
    anyAdmin = true
    if ((admin as any).notifyChannels?.browser === true && !targets.has(admin.id)) targets.set(admin.id, bot.id)
  }
  return { targets, anyAdmin }
}

export async function GET() {
  const info = await adminsForUser()
  if (!info) return NextResponse.json({ signedIn: false, browserEnabled: false })
  return NextResponse.json({ signedIn: true, browserEnabled: info.targets.size > 0 })
}

export async function POST(request: Request) {
  try {
    const { subscription } = await request.json()
    if (!subscription?.endpoint) return NextResponse.json({ error: 'Falta subscription.' }, { status: 400 })
    const info = await adminsForUser()
    if (!info) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })
    const rows = Array.from(info.targets.entries()).map(([adminId, botId]) => ({
      bot_id: botId,
      admin_id: adminId,
      endpoint: subscription.endpoint,
      subscription
    }))
    if (rows.length > 0) {
      const { error } = await supabaseAdmin.from('push_subscriptions').upsert(rows, { onConflict: 'admin_id,endpoint' })
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ ok: true, registered: rows.length })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error inesperado.' }, { status: 500 })
  }
}
