import { NextResponse } from 'next/server'
import { isSuperAdminEmail } from '@/lib/authConfig'
import { getSignedInUser } from '@/lib/serverAuth'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { ensureSubscription, getBillingConfig, isValidPlanId, isValidStatus, setBillingConfig, stripeConfigured, syncTrialSuspension } from '@/lib/billing'
import { APP_BASE_URL } from '@/lib/appConfig'

export const dynamic = 'force-dynamic'

async function requireSuperAdmin() {
  const user = await getSignedInUser()
  if (!user || !isSuperAdminEmail(user.email)) return null
  return user
}

export async function GET() {
  const user = await requireSuperAdmin()
  if (!user) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
  try {
    const [{ data: bots }, { data: subs }, config] = await Promise.all([
      supabaseAdmin.from('bots').select('id, name, created_at, admins:settings->admins').order('created_at', { ascending: true }),
      supabaseAdmin.from('account_subscriptions').select('*'),
      getBillingConfig()
    ])
    const byId = new Map((subs || []).map((s: any) => [s.bot_id, s]))
    const accounts: any[] = []
    for (const b of (bots || []) as any[]) {
      let sub: any = byId.get(b.id)
      if (!sub) sub = await ensureSubscription(b.id)
      const admins: any[] = Array.isArray(b.admins) ? b.admins : []
      const owner = admins.find(a => a?.role === 'Owner') || admins[0]
      accounts.push({ bot_id: b.id, name: b.name || 'Sin nombre', created_at: b.created_at, owner_email: owner?.email || null, subscription: sub })
    }
    const stripe = stripeConfigured()
    return NextResponse.json({
      accounts,
      config: { enforced: config.enforced, prices: config.prices },
      stripe: { ...stripe, webhookUrl: `${APP_BASE_URL}/api/webhooks/stripe` }
    })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error interno.' }, { status: 500 })
  }
}

export async function PATCH(request: Request) {
  const user = await requireSuperAdmin()
  if (!user) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
  const body = await request.json().catch(() => ({}))

  if (body.config) {
    if (typeof body.config.enforced === 'boolean') await setBillingConfig('enforcement', { enabled: body.config.enforced })
    if (body.config.prices && typeof body.config.prices === 'object') {
      const prices: Record<string, string> = {}
      for (const [k, v] of Object.entries(body.config.prices)) {
        if (isValidPlanId(k) && typeof v === 'string' && v.trim()) prices[k] = v.trim()
      }
      await setBillingConfig('prices', prices)
    }
    return NextResponse.json({ ok: true })
  }

  const botId = String(body.botId || '')
  const patch = body.patch || {}
  if (!botId) return NextResponse.json({ error: 'Falta botId.' }, { status: 400 })
  const sub = await ensureSubscription(botId)
  if (!sub) return NextResponse.json({ error: 'Cuenta no encontrada.' }, { status: 404 })

  const update: Record<string, any> = { updated_by: user.email || 'super administrador', updated_at: new Date().toISOString() }
  if ('plan_id' in patch) {
    if (!isValidPlanId(patch.plan_id)) return NextResponse.json({ error: 'Paquete no válido.' }, { status: 400 })
    update.plan_id = patch.plan_id
  }
  if ('status' in patch) {
    if (!isValidStatus(patch.status)) return NextResponse.json({ error: 'Estado no válido.' }, { status: 400 })
    update.status = patch.status
  }
  if ('grandfathered' in patch) update.grandfathered = patch.grandfathered === true
  if ('cancel_at_period_end' in patch) update.cancel_at_period_end = patch.cancel_at_period_end === true
  for (const k of ['current_period_start', 'current_period_end'] as const) {
    if (k in patch) {
      if (patch[k] === null || patch[k] === '') update[k] = null
      else {
        const d = new Date(patch[k])
        if (isNaN(d.getTime())) return NextResponse.json({ error: 'Fecha no válida.' }, { status: 400 })
        update[k] = d.toISOString()
      }
    }
  }
  for (const k of ['notes', 'stripe_customer_id', 'stripe_subscription_id', 'stripe_price_id'] as const) {
    if (k in patch) update[k] = patch[k] ? String(patch[k]).trim().slice(0, 500) : null
  }
  const { data, error } = await supabaseAdmin.from('account_subscriptions').update(update).eq('bot_id', botId).select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await syncTrialSuspension(botId)
  return NextResponse.json({ ok: true, subscription: data })
}
