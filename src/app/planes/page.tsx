'use client'

import { useCallback, useEffect, useState } from 'react'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore } from '@/lib/store'
import { isDemoMode } from '@/lib/demoMode'
import { Check, X, CreditCard, Loader2 } from 'lucide-react'
import {
  FREE_PLAN, PLANS, PLAN_NOTES, PLAN_FEATURE_LABELS, PLAN_FEATURE_ORDER, STATUS_LABELS, TRIAL_DAYS, formatPriceMxn, getPlan, trialDaysLeft,
  type AccountSubscription
} from '@/lib/plans'

type Me = { subscription: AccountSubscription; enforced: boolean; checkoutPlans: string[]; portalAvailable: boolean }

const fmtDate = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'

export default function PlanesPage() {
  const { bots, activeBotId } = useChatbotStore()
  const activeBot = bots.find(b => b.id === activeBotId) || bots[0]
  const [me, setMe] = useState<Me | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [flash, setFlash] = useState('')

  const load = useCallback(async () => {
    if (!activeBot?.id || isDemoMode()) return
    setError('')
    try {
      const res = await fetch(`/api/billing/me?botId=${activeBot.id}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo cargar tu plan.')
      setMe(data)
    } catch (err: any) {
      setError(err.message || 'No se pudo cargar tu plan.')
    }
  }, [activeBot?.id])

  useEffect(() => { setMe(null); load() }, [load])
  useEffect(() => {
    const pago = new URLSearchParams(window.location.search).get('pago')
    if (pago === 'ok') setFlash('¡Gracias! Estamos confirmando tu pago — tu paquete se actualiza en unos segundos.')
    if (pago === 'cancelado') setFlash('El pago se canceló. Puedes intentarlo de nuevo cuando quieras.')
  }, [])

  async function go(path: string, body: Record<string, any>, key: string) {
    setBusy(key)
    setError('')
    try {
      const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo continuar.')
      if (data.url) window.location.assign(data.url)
    } catch (err: any) {
      setError(err.message || 'No se pudo continuar.')
    } finally {
      setBusy(null)
    }
  }

  const sub = me?.subscription
  const currentPlan = getPlan(sub?.plan_id)
  const trialLeft = trialDaysLeft(sub)

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Header />
      <Sidebar />
      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-8 md:px-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)] relative z-10">
        <div className="space-y-6 max-w-6xl">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight text-gray-900">
              <CreditCard size={22} className="text-indigo-600" />
              Planes y paquetes
            </h1>
            <p className="mt-1 max-w-2xl text-xs text-gray-500">De atención con IA a automatización empresarial. Todos los planes incluyen canales ilimitados y {TRIAL_DAYS} días de prueba gratis en cuentas nuevas.</p>
          </div>

          {flash && <p className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-xs font-semibold text-teal-800">{flash}</p>}
          {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">{error}</p>}

          {sub && (
            <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Tu plan · {activeBot?.name}</p>
              {sub.grandfathered ? (
                <>
                  <p className="mt-1 text-xl font-extrabold text-gray-900">Pro <span className="text-xs font-bold text-emerald-600">· cuenta anterior</span></p>
                  <p className="mt-1 text-xs text-gray-500">Tu cuenta es anterior a estos paquetes: conserva todas sus funciones, sin límites de contactos ni de usuarios. No necesitas cambiar nada y los paquetes de abajo no te afectan.</p>
                </>
              ) : (
                <>
                  <p className="mt-1 text-xl font-extrabold text-gray-900">
                    {currentPlan?.name || sub.plan_id} <span className="text-sm font-bold text-gray-400">{currentPlan && currentPlan.id !== 'free' ? `${formatPriceMxn(currentPlan.priceMxn)}/mes` : ''}</span>
                  </p>
                  <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-gray-600">
                    <span>Estado: <b className={sub.status === 'active' ? 'text-emerald-600' : sub.status === 'past_due' ? 'text-red-600' : 'text-amber-600'}>{STATUS_LABELS[sub.status]}</b></span>
                    <span>{trialLeft !== null ? 'Fin de la prueba' : sub.status === 'active' || sub.status === 'trialing' ? 'Próximo pago' : 'Fecha de pago'}: <b>{fmtDate(sub.current_period_end)}</b></span>
                    {sub.cancel_at_period_end && <span className="font-semibold text-amber-700">Se cancela al terminar el periodo</span>}
                  </div>
                  {trialLeft !== null && (
                    <p className={`mt-3 rounded-xl border px-4 py-2.5 text-xs font-semibold ${trialLeft === 0 ? 'border-red-200 bg-red-50 text-red-700' : 'border-teal-200 bg-teal-50 text-teal-800'}`}>
                      {trialLeft === 0
                        ? 'Tu prueba gratis terminó. Elige un paquete para seguir usando las funciones de tu cuenta.'
                        : `Prueba gratis${sub?.plan_id === 'free' ? ' con acceso a todo' : ''}: te quedan ${trialLeft} ${trialLeft === 1 ? 'día' : 'días'}. Si contratas un paquete ahora, no se te cobra hasta que termine la prueba.`}
                    </p>
                  )}
                  {me?.portalAvailable && (
                    <button
                      type="button"
                      disabled={busy === 'portal'}
                      onClick={() => go('/api/billing/portal', { botId: activeBot!.id }, 'portal')}
                      className="mt-3 rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-bold text-gray-700 hover:border-gray-300 disabled:opacity-50"
                    >
                      {busy === 'portal' ? 'Abriendo…' : 'Administrar pago y facturas'}
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
            {[FREE_PLAN, ...PLANS].map(plan => {
              const isFree = plan.id === 'free'
              const isCurrent = !sub?.grandfathered && sub?.plan_id === plan.id
              const canBuy = !isFree && !!me && !sub?.grandfathered && me.checkoutPlans.includes(plan.id) && !isCurrent
              return (
                <div key={plan.id} className={`flex flex-col rounded-2xl border bg-white p-5 shadow-sm ${isCurrent ? 'border-[#FFD400] ring-2 ring-[#FFD400]/40' : 'border-gray-200'}`}>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{plan.name}</p>
                  <p className="mt-1 text-2xl font-extrabold text-gray-900">{isFree ? 'Gratis' : formatPriceMxn(plan.priceMxn)}<span className="text-xs font-bold text-gray-400">{isFree ? ` ${TRIAL_DAYS} días` : '/mes'}</span></p>
                  <p className="mt-1 text-[11px] font-semibold text-gray-600">
                    {plan.contactLimit ? `${plan.contactLimit.toLocaleString('es-MX')} contactos` : 'Contactos ilimitados'} · {plan.userLimit ? `${plan.userLimit} usuario${plan.userLimit === 1 ? '' : 's'}` : 'Usuarios ilimitados'}
                  </p>
                  <p className="mt-2 text-[11px] leading-relaxed text-gray-500">{plan.tagline}</p>
                  <ul className="mt-3 space-y-1.5 text-[11px] text-gray-700">
                    {plan.highlights.map(h => <li key={h} className="flex gap-1.5"><Check size={12} className="mt-0.5 shrink-0 text-emerald-600" />{h}</li>)}
                    {plan.excludes.map(h => <li key={h} className="flex gap-1.5 text-gray-400"><X size={12} className="mt-0.5 shrink-0" />No incluye {h}</li>)}
                  </ul>
                  <div className="mt-auto pt-4">
                    {isCurrent ? (
                      <p className="rounded-xl bg-[#FFD400]/20 px-3 py-2 text-center text-xs font-bold text-gray-800">Tu plan actual</p>
                    ) : (
                      <button
                        type="button"
                        disabled={!canBuy || busy === plan.id}
                        onClick={() => go('/api/billing/checkout', { botId: activeBot!.id, planId: plan.id }, plan.id)}
                        title={canBuy ? undefined : sub?.grandfathered ? 'Tu cuenta ya tiene acceso completo.' : 'El pago en línea estará disponible pronto.'}
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#FFD400] px-3 py-2 text-xs font-bold text-black hover:bg-[#E2B20F] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {busy === plan.id && <Loader2 size={12} className="animate-spin" />}
                        {isFree ? 'Solo para cuentas nuevas' : canBuy ? 'Elegir plan' : sub?.grandfathered ? 'Incluido en tu cuenta' : 'Próximamente'}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-sm">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50/60">
                  <th className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-wide text-gray-500">Función</th>
                  {PLANS.map(p => <th key={p.id} className="px-3 py-3 text-center text-[10px] font-bold uppercase tracking-wide text-gray-500">{p.name}</th>)}
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-gray-100">
                  <td className="px-4 py-2.5 font-semibold text-gray-700">Contactos activos al mes</td>
                  {PLANS.map(p => <td key={p.id} className="px-3 py-2.5 text-center text-gray-600">{p.contactLimit ? p.contactLimit.toLocaleString('es-MX') : 'Ilimitados'}</td>)}
                </tr>
                <tr className="border-b border-gray-100">
                  <td className="px-4 py-2.5 font-semibold text-gray-700">Usuarios</td>
                  {PLANS.map(p => <td key={p.id} className="px-3 py-2.5 text-center text-gray-600">{p.userLimit ?? 'Ilimitados'}</td>)}
                </tr>
                <tr className="border-b border-gray-100">
                  <td className="px-4 py-2.5 font-semibold text-gray-700">Canales conectados</td>
                  {PLANS.map(p => <td key={p.id} className="px-3 py-2.5 text-center text-gray-600">Ilimitados</td>)}
                </tr>
                {PLAN_FEATURE_ORDER.map(f => (
                  <tr key={f} className="border-b border-gray-100 last:border-0">
                    <td className="px-4 py-2.5 font-semibold text-gray-700">{PLAN_FEATURE_LABELS[f]}</td>
                    {PLANS.map(p => (
                      <td key={p.id} className="px-3 py-2.5 text-center">
                        {p.features.includes(f) ? <Check size={14} className="mx-auto text-emerald-600" /> : <span className="text-gray-300">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-1 text-[11px] text-gray-500">
            {PLAN_NOTES.map(n => <li key={n}>• {n}</li>)}
          </ul>
        </div>
      </main>
    </div>
  )
}
