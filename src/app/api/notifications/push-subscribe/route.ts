import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'

export async function POST(request: Request) {
  try {
    const { botId, adminId, subscription } = await request.json()
    if (!botId || !adminId || !subscription?.endpoint) {
      return NextResponse.json({ error: 'Falta botId, adminId o subscription.' }, { status: 400 })
    }
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { error } = await supabaseAdmin.from('push_subscriptions').upsert({
      bot_id: botId,
      admin_id: adminId,
      endpoint: subscription.endpoint,
      subscription
    }, { onConflict: 'admin_id,endpoint' })

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error inesperado.' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  try {
    const { adminId, endpoint } = await request.json()
    if (!adminId || !endpoint) {
      return NextResponse.json({ error: 'Falta adminId o endpoint.' }, { status: 400 })
    }
    const { data: existing } = await supabaseAdmin.from('push_subscriptions').select('bot_id').eq('admin_id', adminId).eq('endpoint', endpoint).maybeSingle()
    if (existing) {
      const authError = await requireBotAccess(request, existing.bot_id)
      if (authError) return authError
    }
    const { error } = await supabaseAdmin.from('push_subscriptions').delete().eq('admin_id', adminId).eq('endpoint', endpoint)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error inesperado.' }, { status: 500 })
  }
}
