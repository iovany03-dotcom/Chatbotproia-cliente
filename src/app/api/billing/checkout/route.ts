import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { getSignedInUser } from '@/lib/serverAuth'
import { ensureSubscription, getBillingConfig, isValidPlanId, stripeConfigured, stripeRequest } from '@/lib/billing'
import { APP_BASE_URL } from '@/lib/appConfig'
import { trialDaysLeft } from '@/lib/plans'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const { botId, planId } = await request.json().catch(() => ({}))
  const authError = await requireBotAccess(request, botId, { allowSuspended: true })
  if (authError) return authError
  if (!isValidPlanId(planId) || planId === 'free') return NextResponse.json({ error: 'Paquete no válido.' }, { status: 400 })
  if (!stripeConfigured().secretKey) {
    return NextResponse.json({ error: 'El cobro en línea todavía no está disponible. Pide tu paquete a ChatbotProIA y te lo activamos.' }, { status: 503 })
  }
  const sub = await ensureSubscription(botId)
  if (!sub) return NextResponse.json({ error: 'Cuenta no encontrada.' }, { status: 404 })
  if (sub.grandfathered) {
    return NextResponse.json({ error: 'Tu cuenta es una cuenta anterior con acceso completo — no necesitas contratar un paquete.' }, { status: 400 })
  }
  const config = await getBillingConfig()
  const priceId = config.prices[planId]
  if (!priceId) return NextResponse.json({ error: 'Este paquete todavía no tiene su precio configurado en Stripe.' }, { status: 503 })

  try {
    const user = await getSignedInUser()
    const params: Record<string, string> = {
      mode: 'subscription',
      'line_items[0][price]': priceId,
      'line_items[0][quantity]': '1',
      client_reference_id: botId,
      'metadata[bot_id]': botId,
      'metadata[plan_id]': planId,
      'subscription_data[metadata][bot_id]': botId,
      'subscription_data[metadata][plan_id]': planId,
      success_url: `${APP_BASE_URL}/planes?acc=${botId}&pago=ok`,
      cancel_url: `${APP_BASE_URL}/planes?acc=${botId}&pago=cancelado`
    }

    const trialLeft = trialDaysLeft(sub)
    if (trialLeft && trialLeft > 0) params['subscription_data[trial_period_days]'] = String(trialLeft)
    if (sub.stripe_customer_id) params.customer = sub.stripe_customer_id
    else if (user?.email) params.customer_email = user.email
    const session = await stripeRequest('/checkout/sessions', params)
    return NextResponse.json({ url: session.url })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'No se pudo iniciar el pago.' }, { status: 502 })
  }
}
