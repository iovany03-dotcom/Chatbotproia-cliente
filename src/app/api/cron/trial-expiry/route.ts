import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getBillingConfig, syncTrialSuspension } from '@/lib/billing'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization')
  const expected = process.env.CRON_SECRET
  if (expected && authHeader !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const config = await getBillingConfig()
  const { data: subs, error } = await supabaseAdmin
    .from('account_subscriptions')
    .select('bot_id, plan_id, grandfathered, status, current_period_end, stripe_subscription_id')
    .eq('grandfathered', false)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  for (const sub of subs || []) {
    await syncTrialSuspension(sub.bot_id, { sub: sub as any, enforced: config.enforced })
  }
  return NextResponse.json({ ok: true, checked: (subs || []).length })
}
