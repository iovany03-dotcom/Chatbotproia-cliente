import { createHmac, timingSafeEqual } from 'crypto'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { patchBotSettings } from '@/lib/botSettingsWrite'
import { ALL_PLANS, TRIAL_DAYS, getPlan, hasPlanFeature, isTrialExpired, SUBSCRIPTION_STATUSES, type AccountSubscription, type PlanFeature, type PlanId, type SubscriptionStatus } from '@/lib/plans'

const COLUMNS = 'bot_id, plan_id, grandfathered, status, current_period_start, current_period_end, cancel_at_period_end, stripe_customer_id, stripe_subscription_id, stripe_price_id, notes, updated_by, updated_at'

export async function ensureSubscription(botId: string): Promise<AccountSubscription | null> {
  const { data } = await supabaseAdmin.from('account_subscriptions').select(COLUMNS).eq('bot_id', botId).maybeSingle()
  if (data) return data as AccountSubscription
  const { data: bot } = await supabaseAdmin.from('bots').select('id').eq('id', botId).maybeSingle()
  if (!bot) return null
  await supabaseAdmin.from('account_subscriptions').upsert(
    {
      bot_id: botId, plan_id: 'free', grandfathered: false, status: 'trialing',
      current_period_start: new Date().toISOString(),
      current_period_end: new Date(Date.now() + TRIAL_DAYS * 86_400_000).toISOString(),
      updated_by: 'prueba gratis'
    },
    { onConflict: 'bot_id', ignoreDuplicates: true }
  )
  const { data: created } = await supabaseAdmin.from('account_subscriptions').select(COLUMNS).eq('bot_id', botId).maybeSingle()
  return (created as AccountSubscription) || null
}

export async function getBillingConfig(): Promise<{ enforced: boolean; prices: Record<string, string> }> {
  const { data } = await supabaseAdmin.from('billing_config').select('key, value')
  const rows = Object.fromEntries((data || []).map((r: any) => [r.key, r.value]))
  return { enforced: rows.enforcement?.enabled === true, prices: rows.prices || {} }
}

export async function setBillingConfig(key: 'enforcement' | 'prices', value: any): Promise<void> {
  await supabaseAdmin.from('billing_config').upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' })
}

export function stripeConfigured(): { secretKey: boolean; webhookSecret: boolean } {
  return { secretKey: !!process.env.STRIPE_SECRET_KEY, webhookSecret: !!process.env.STRIPE_WEBHOOK_SECRET }
}

export async function stripeRequest(path: string, params: Record<string, string> = {}, method: 'POST' | 'GET' = 'POST'): Promise<any> {
  const key = process.env.STRIPE_SECRET_KEY
  if (!key) throw new Error('Stripe no está configurado todavía (falta STRIPE_SECRET_KEY).')
  const body = new URLSearchParams(params).toString()
  const res = await fetch(`https://api.stripe.com/v1${path}${method === 'GET' && body ? `?${body}` : ''}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(process.env.STRIPE_API_VERSION ? { 'Stripe-Version': process.env.STRIPE_API_VERSION } : {})
    },
    body: method === 'POST' ? body : undefined
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.error?.message || `Stripe respondió ${res.status}.`)
  return json
}

export function verifyStripeSignature(payload: string, header: string | null, secret: string, toleranceSeconds = 300): boolean {
  if (!header) return false
  const parts = Object.fromEntries(header.split(',').map(p => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)] }))
  const t = Number(parts.t)
  const signatures = header.split(',').filter(p => p.startsWith('v1=')).map(p => p.slice(3))
  if (!t || signatures.length === 0) return false
  if (Math.abs(Date.now() / 1000 - t) > toleranceSeconds) return false
  const expected = createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex')
  const exp = Buffer.from(expected, 'hex')
  return signatures.some(sig => {
    try {
      const got = Buffer.from(sig, 'hex')
      return got.length === exp.length && timingSafeEqual(got, exp)
    } catch { return false }
  })
}

export function mapStripeStatus(status: string): SubscriptionStatus {
  switch (status) {
    case 'active': return 'active'
    case 'trialing': return 'trialing'
    case 'past_due': case 'unpaid': return 'past_due'
    case 'paused': return 'paused'
    case 'canceled': case 'incomplete_expired': return 'canceled'
    default: return 'pending'
  }
}

export function planForPrice(priceId: string | null | undefined, prices: Record<string, string>): PlanId | null {
  if (!priceId) return null
  const hit = Object.entries(prices).find(([, v]) => v === priceId)
  return hit && getPlan(hit[0]) ? (hit[0] as PlanId) : null
}

const isoFromUnix = (n: any) => (typeof n === 'number' && n > 0 ? new Date(n * 1000).toISOString() : null)

export async function applyStripeSubscription(opts: {
  botId?: string | null
  subscription: any
  prices: Record<string, string>
  planIdHint?: string | null
}): Promise<{ ok: boolean; botId?: string }> {
  const sub = opts.subscription
  let botId = opts.botId || sub?.metadata?.bot_id || null
  if (!botId && sub?.id) {
    const { data } = await supabaseAdmin.from('account_subscriptions').select('bot_id').eq('stripe_subscription_id', sub.id).maybeSingle()
    botId = data?.bot_id || null
  }
  if (!botId && sub?.customer) {
    const { data } = await supabaseAdmin.from('account_subscriptions').select('bot_id').eq('stripe_customer_id', String(sub.customer)).maybeSingle()
    botId = data?.bot_id || null
  }
  if (!botId) return { ok: false }
  await ensureSubscription(botId)

  const item = sub?.items?.data?.[0]
  const priceId: string | null = item?.price?.id || null
  const planId = planForPrice(priceId, opts.prices) || (getPlan(opts.planIdHint || sub?.metadata?.plan_id) ? (opts.planIdHint || sub.metadata.plan_id) : null)

  const periodStart = isoFromUnix(sub?.current_period_start ?? item?.current_period_start)
  const periodEnd = isoFromUnix(sub?.current_period_end ?? item?.current_period_end)

  const update: Record<string, any> = {
    status: mapStripeStatus(String(sub?.status || 'incomplete')),
    stripe_customer_id: sub?.customer ? String(sub.customer) : undefined,
    stripe_subscription_id: sub?.id || undefined,
    stripe_price_id: priceId || undefined,
    current_period_start: periodStart || undefined,
    current_period_end: periodEnd || undefined,
    cancel_at_period_end: sub?.cancel_at_period_end === true,
    updated_by: 'Stripe',
    updated_at: new Date().toISOString()
  }
  if (planId) { update.plan_id = planId; update.grandfathered = false }
  for (const k of Object.keys(update)) if (update[k] === undefined) delete update[k]
  await supabaseAdmin.from('account_subscriptions').update(update).eq('bot_id', botId)
  return { ok: true, botId }
}

export function isValidPlanId(id: any): id is PlanId {
  return ALL_PLANS.some(p => p.id === id)
}
export function isValidStatus(s: any): s is SubscriptionStatus {
  return (SUBSCRIPTION_STATUSES as readonly string[]).includes(s)
}

export const TRIAL_EXPIRED_REASON = 'trial_expired'

export async function syncTrialSuspension(botId: string, known?: { sub: AccountSubscription | null; enforced: boolean }): Promise<void> {
  try {
    const sub = known ? known.sub : await ensureSubscription(botId)
    const enforced = known ? known.enforced : (await getBillingConfig()).enforced
    const shouldSuspend = enforced && isTrialExpired(sub)
    await patchBotSettings(botId, fresh => {
      const current = fresh.accountSuspended
      if (shouldSuspend && current?.active !== true) {
        return { accountSuspended: { active: true, reason: TRIAL_EXPIRED_REASON, at: new Date().toISOString() } }
      }
      if (!shouldSuspend && current?.active === true && current?.reason === TRIAL_EXPIRED_REASON) {
        return { accountSuspended: { active: false, reason: TRIAL_EXPIRED_REASON, liftedAt: new Date().toISOString() } }
      }
      return null
    })
  } catch (err) {
    console.error('BILLING: no se pudo revisar la prueba gratis de', botId, err)
  }
}

const ACCESS_TTL_MS = 30_000
const accessCache = new Map<string, { at: number; sub: AccountSubscription | null; enforced: boolean }>()

export async function getAccountAccess(botId: string): Promise<{ sub: AccountSubscription | null; enforced: boolean }> {
  const hit = accessCache.get(botId)
  if (hit && Date.now() - hit.at < ACCESS_TTL_MS) return hit
  try {
    const [sub, config] = await Promise.all([ensureSubscription(botId), getBillingConfig()])
    const entry = { at: Date.now(), sub, enforced: config.enforced }
    accessCache.set(botId, entry)

    if (sub && !sub.grandfathered) void syncTrialSuspension(botId, { sub, enforced: config.enforced })
    return entry
  } catch (err) {
    console.error('BILLING: no se pudo leer el plan de', botId, err)
    return { sub: null, enforced: false }
  }
}

export async function botCan(botId: string, feature: PlanFeature): Promise<boolean> {
  const { sub, enforced } = await getAccountAccess(botId)
  return hasPlanFeature(sub, feature, enforced)
}
