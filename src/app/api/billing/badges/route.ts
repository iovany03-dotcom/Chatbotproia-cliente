import { NextResponse } from 'next/server'
import { getSignedInUser } from '@/lib/serverAuth'
import { listBotsForUser } from '@/lib/mcpOAuth'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { ensureSubscription } from '@/lib/billing'
import { planBadge } from '@/lib/plans'

export const dynamic = 'force-dynamic'

export async function GET() {
  const user = await getSignedInUser()
  if (!user) return NextResponse.json({ badges: {} })
  const bots = await listBotsForUser(user.email)
  const ids = bots.map(b => b.id)
  if (ids.length === 0) return NextResponse.json({ badges: {} })
  const { data } = await supabaseAdmin.from('account_subscriptions').select('bot_id, plan_id, grandfathered, status, current_period_end, stripe_subscription_id').in('bot_id', ids)
  const byId = new Map((data || []).map((r: any) => [r.bot_id, r]))
  const badges: Record<string, string> = {}
  for (const id of ids) {
    let row: any = byId.get(id)
    if (!row) row = await ensureSubscription(id)
    badges[id] = planBadge(row)
  }
  return NextResponse.json({ badges })
}
