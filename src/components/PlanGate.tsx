'use client'

import Link from 'next/link'
import { Lock } from 'lucide-react'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { usePlanAccess } from '@/lib/usePlanAccess'
import { PLAN_FEATURE_LABELS, getPlan, minPlanFor, type PlanFeature } from '@/lib/plans'

export function PlanLocked({ feature, compact = false }: { feature: PlanFeature; compact?: boolean }) {
  const { subscription } = usePlanAccess()
  const needed = minPlanFor(feature)
  const current = getPlan(subscription?.plan_id)
  const body = (
    <div className="mx-auto max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-sm">
      <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 text-amber-600"><Lock size={20} /></span>
      <h2 className="text-base font-extrabold text-gray-900">{PLAN_FEATURE_LABELS[feature]}</h2>
      <p className="mt-1.5 text-xs leading-relaxed text-gray-500">
        Esta función no está incluida en tu paquete{current ? ` (${current.name})` : ''}.
        {needed ? <> Está disponible desde <b>{needed.name}</b>.</> : null}
      </p>
      <Link href="/planes" className="mt-4 inline-block rounded-xl bg-[#FFD400] px-5 py-2.5 text-xs font-bold text-black hover:bg-[#E2B20F]">Ver planes</Link>
    </div>
  )
  if (compact) return body
  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Header />
      <Sidebar />
      <main className="ml-0 flex-1 px-4 pb-8 pt-28 md:ml-[220px] md:px-8">{body}</main>
    </div>
  )
}

export default function PlanGate({ feature, children }: { feature: PlanFeature; children: React.ReactNode }) {
  const { loaded, can } = usePlanAccess()
  if (!loaded) return null
  if (!can(feature)) return <PlanLocked feature={feature} />
  return <>{children}</>
}
