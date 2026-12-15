'use client'

import { useEffect, useState } from 'react'
import { useChatbotStore } from '@/lib/store'
import { isDemoMode } from '@/lib/demoMode'
import type { AccountSuspension } from '@/lib/accountSuspension'
import { getContactLimit, getUserLimit, hasPlanFeature, type AccountSubscription, type PlanFeature } from '@/lib/plans'

type Entry = { at: number; subscription: AccountSubscription | null; enforced: boolean; suspension: AccountSuspension | null }
const cache = new Map<string, Entry>()
const inflight = new Map<string, Promise<Entry>>()
const TTL_MS = 60_000

function fetchEntry(botId: string): Promise<Entry> {
  let p = inflight.get(botId)
  if (!p) {
    p = fetch(`/api/billing/me?botId=${botId}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => ({ at: Date.now(), subscription: (d?.subscription as AccountSubscription) || null, enforced: d?.enforced === true, suspension: (d?.suspension as AccountSuspension) || null }))
      .catch(() => ({ at: Date.now(), subscription: null, enforced: false, suspension: null }))
      .then(e => { cache.set(botId, e); inflight.delete(botId); return e })
    inflight.set(botId, p)
  }
  return p
}

export function usePlanAccess() {
  const activeBotId = useChatbotStore(s => s.activeBotId)
  const [entry, setEntry] = useState<Entry | null>(() => (activeBotId ? cache.get(activeBotId) || null : null))

  useEffect(() => {
    if (!activeBotId || isDemoMode()) { setEntry({ at: Date.now(), subscription: null, enforced: false, suspension: null }); return }
    const cached = cache.get(activeBotId)
    if (cached) setEntry(cached)
    else setEntry(null)
    if (!cached || Date.now() - cached.at > TTL_MS) fetchEntry(activeBotId).then(e => setEntry(e))
  }, [activeBotId])

  const loaded = entry !== null
  const subscription = entry?.subscription || null
  const enforced = entry?.enforced === true
  return {
    loaded,
    subscription,
    enforced,
    suspension: entry?.suspension || null,
    can: (feature: PlanFeature) => hasPlanFeature(subscription, feature, enforced),
    contactLimit: getContactLimit(subscription, enforced),
    userLimit: getUserLimit(subscription, enforced)
  }
}
