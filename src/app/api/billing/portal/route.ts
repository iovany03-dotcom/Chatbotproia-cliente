import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { ensureSubscription, stripeConfigured, stripeRequest } from '@/lib/billing'
import { APP_BASE_URL } from '@/lib/appConfig'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const { botId } = await request.json().catch(() => ({}))
  const authError = await requireBotAccess(request, botId, { allowSuspended: true })
  if (authError) return authError
  if (!stripeConfigured().secretKey) return NextResponse.json({ error: 'El cobro en línea todavía no está disponible.' }, { status: 503 })
  const sub = await ensureSubscription(botId)
  if (!sub?.stripe_customer_id) return NextResponse.json({ error: 'Esta cuenta todavía no tiene una suscripción en Stripe.' }, { status: 400 })
  try {
    const session = await stripeRequest('/billing_portal/sessions', {
      customer: sub.stripe_customer_id,
      return_url: `${APP_BASE_URL}/planes?acc=${botId}`
    })
    return NextResponse.json({ url: session.url })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'No se pudo abrir el portal de pagos.' }, { status: 502 })
  }
}
