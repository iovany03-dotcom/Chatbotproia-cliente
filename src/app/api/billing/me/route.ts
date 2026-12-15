import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { ensureSubscription, getBillingConfig, stripeConfigured, syncTrialSuspension } from '@/lib/billing'
import { getSignedInUser } from '@/lib/serverAuth'
import { isSuperAdminEmail } from '@/lib/authConfig'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getSuspension } from '@/lib/accountSuspension'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const botId = new URL(request.url).searchParams.get('botId')
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  const sub = await ensureSubscription(botId as string)
  if (!sub) return NextResponse.json({ error: 'Cuenta no encontrada.' }, { status: 404 })
  const config = await getBillingConfig()
  const stripe = stripeConfigured()

  if (!sub.grandfathered) await syncTrialSuspension(botId as string, { sub, enforced: config.enforced })

  const user = await getSignedInUser()
  const { data: bot } = await supabaseAdmin.from('bots').select('accountSuspended:settings->accountSuspended').eq('id', botId as string).maybeSingle()
  const suspended = getSuspension({ accountSuspended: (bot as any)?.accountSuspended })
  const suspension = suspended && user && isSuperAdminEmail(user.email) ? { ...suspended, bypass: true } : suspended
  return NextResponse.json({
    subscription: sub,
    suspension,
    enforced: config.enforced,

    checkoutPlans: stripe.secretKey ? Object.keys(config.prices).filter(k => config.prices[k]) : [],
    portalAvailable: stripe.secretKey && !!sub.stripe_customer_id
  })
}
