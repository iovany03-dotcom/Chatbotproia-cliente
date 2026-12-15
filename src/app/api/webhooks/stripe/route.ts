import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { applyStripeSubscription, ensureSubscription, syncTrialSuspension, getBillingConfig, stripeRequest, verifyStripeSignature } from '@/lib/billing'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  if (!secret) return NextResponse.json({ error: 'STRIPE_WEBHOOK_SECRET no configurado.' }, { status: 503 })
  const payload = await request.text()
  if (!verifyStripeSignature(payload, request.headers.get('stripe-signature'), secret)) {
    return NextResponse.json({ error: 'Firma no válida.' }, { status: 400 })
  }

  let event: any
  try { event = JSON.parse(payload) } catch { return NextResponse.json({ error: 'JSON no válido.' }, { status: 400 }) }
  const obj = event?.data?.object

  try {
    const config = await getBillingConfig()
    switch (event.type) {
      case 'checkout.session.completed': {
        if (obj?.mode !== 'subscription' || !obj?.subscription) break
        const botId = obj.client_reference_id || obj.metadata?.bot_id || null
        if (botId) {
          await ensureSubscription(botId)
          await supabaseAdmin.from('account_subscriptions').update({
            stripe_customer_id: obj.customer ? String(obj.customer) : null,
            stripe_subscription_id: String(obj.subscription),
            updated_by: 'Stripe', updated_at: new Date().toISOString()
          }).eq('bot_id', botId)
        }

        const subscription = await stripeRequest(`/subscriptions/${obj.subscription}`, {}, 'GET')
        const applied = await applyStripeSubscription({ botId, subscription, prices: config.prices, planIdHint: obj.metadata?.plan_id })

        if (applied.botId) await syncTrialSuspension(applied.botId)
        break
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        {
          const applied = await applyStripeSubscription({ subscription: obj, prices: config.prices })
          if (applied.botId) await syncTrialSuspension(applied.botId)
        }
        break
      case 'invoice.paid':
      case 'invoice.payment_failed': {
        const subId = obj?.subscription || obj?.parent?.subscription_details?.subscription
        if (subId) {
          const subscription = await stripeRequest(`/subscriptions/${subId}`, {}, 'GET')
          const applied = await applyStripeSubscription({ subscription, prices: config.prices })
          if (applied.botId) await syncTrialSuspension(applied.botId)
        }
        break
      }
      default:
        break
    }
  } catch (err: any) {
    console.error('STRIPE_WEBHOOK: error procesando', event?.type, err)

    return NextResponse.json({ error: 'Error procesando el evento.' }, { status: 500 })
  }
  return NextResponse.json({ received: true })
}
