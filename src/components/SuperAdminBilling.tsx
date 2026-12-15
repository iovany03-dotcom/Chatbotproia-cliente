'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ALL_PLANS, PLANS, STATUS_LABELS, SUBSCRIPTION_STATUSES, formatPriceMxn, getPlan, type AccountSubscription, type PlanId, type SubscriptionStatus } from '@/lib/plans'

type Account = { bot_id: string; name: string; created_at: string; owner_email: string | null; subscription: AccountSubscription }
type Data = {
  accounts: Account[]
  config: { enforced: boolean; prices: Record<string, string> }
  stripe: { secretKey: boolean; webhookSecret: boolean; webhookUrl: string }
}

const fmtDate = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'
const toDateInput = (iso: string | null) => iso ? iso.slice(0, 10) : ''
const addOneMonth = (from: Date) => { const d = new Date(from); d.setMonth(d.getMonth() + 1); return d }

const STATUS_STYLE: Record<SubscriptionStatus, string> = {
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  trialing: 'bg-sky-50 text-sky-700 border-sky-200',
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  past_due: 'bg-red-50 text-red-700 border-red-200',
  paused: 'bg-gray-100 text-gray-600 border-gray-200',
  canceled: 'bg-gray-100 text-gray-500 border-gray-200'
}

export default function SuperAdminBilling() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [editing, setEditing] = useState<Account | null>(null)
  const [draft, setDraft] = useState<any>({})
  const [saving, setSaving] = useState(false)
  const [prices, setPrices] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/super-admin/billing')
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'No se pudieron cargar los planes.')
      setData(json)
      setPrices(json.config?.prices || {})
    } catch (err: any) {
      setError(err.message || 'No se pudieron cargar los planes.')
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { load() }, [load])

  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 3500) }

  async function patch(body: any): Promise<any> {
    const res = await fetch('/api/super-admin/billing', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const json = await res.json()
    if (!res.ok) throw new Error(json.error || 'No se pudo guardar.')
    return json
  }

  function openEdit(a: Account) {
    setEditing(a)
    setDraft({
      plan_id: a.subscription.plan_id,
      status: a.subscription.status,
      grandfathered: a.subscription.grandfathered,
      current_period_end: toDateInput(a.subscription.current_period_end),
      cancel_at_period_end: a.subscription.cancel_at_period_end,
      notes: a.subscription.notes || '',
      stripe_customer_id: a.subscription.stripe_customer_id || '',
      stripe_subscription_id: a.subscription.stripe_subscription_id || ''
    })
  }

  async function saveDraft() {
    if (!editing) return
    setSaving(true)
    try {
      await patch({
        botId: editing.bot_id,
        patch: {
          plan_id: draft.plan_id,
          status: draft.status,
          grandfathered: draft.grandfathered,
          current_period_end: draft.current_period_end ? `${draft.current_period_end}T12:00:00Z` : null,
          cancel_at_period_end: draft.cancel_at_period_end,
          notes: draft.notes,
          stripe_customer_id: draft.stripe_customer_id,
          stripe_subscription_id: draft.stripe_subscription_id
        }
      })
      setEditing(null)
      flash('Cuenta actualizada.')
      load()
    } catch (err: any) {
      setError(err.message || 'No se pudo guardar.')
    } finally {
      setSaving(false)
    }
  }

  function markPaid() {
    const base = draft.current_period_end ? new Date(`${draft.current_period_end}T12:00:00Z`) : new Date()
    const from = base.getTime() > Date.now() ? base : new Date()
    setDraft((d: any) => ({ ...d, status: 'active', grandfathered: false, current_period_end: addOneMonth(from).toISOString().slice(0, 10) }))
  }

  const summary = useMemo(() => {
    const accounts = data?.accounts || []
    const now = Date.now()
    const counts: Record<string, number> = {}
    let overdue = 0
    for (const a of accounts) {
      const s = a.subscription
      const key = s.grandfathered ? 'Pro (anteriores)' : (getPlan(s.plan_id)?.name || s.plan_id)
      counts[key] = (counts[key] || 0) + 1
      if (!s.grandfathered && s.current_period_end && new Date(s.current_period_end).getTime() < now && s.status !== 'canceled') overdue++
    }
    return { counts, overdue }
  }, [data])

  const inputCls = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 focus:border-indigo-500 focus:outline-none'

  return (
    <div className="space-y-6">
      {msg && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-700">{msg}</p>}
      {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">{error}</p>}
      {loading && !data && <p className="py-12 text-center text-xs italic text-gray-400">Cargando planes…</p>}

      {data && (
        <>

          <div className="flex flex-wrap gap-3">
            {Object.entries(summary.counts).map(([k, n]) => (
              <div key={k} className="rounded-2xl border border-gray-150 bg-white px-4 py-3 shadow-sm">
                <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{k}</p>
                <p className="text-xl font-extrabold text-gray-900">{n}</p>
              </div>
            ))}
            <div className={`rounded-2xl border px-4 py-3 shadow-sm ${summary.overdue ? 'border-red-200 bg-red-50' : 'border-gray-150 bg-white'}`}>
              <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Pago vencido</p>
              <p className={`text-xl font-extrabold ${summary.overdue ? 'text-red-600' : 'text-gray-900'}`}>{summary.overdue}</p>
            </div>
          </div>

          <div className="overflow-hidden rounded-3xl border border-gray-150 bg-white shadow-lg">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-150 bg-gray-50/50">
                    {['Cuenta', 'Plan', 'Estado', 'Próximo pago', 'Stripe', ''].map(h => (
                      <th key={h} className="px-5 py-3 text-left text-[10px] font-bold uppercase tracking-wide text-gray-500">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.accounts.map(a => {
                    const s = a.subscription
                    const plan = getPlan(s.plan_id)
                    const overdue = !s.grandfathered && s.current_period_end && new Date(s.current_period_end).getTime() < Date.now() && s.status !== 'canceled'
                    return (
                      <tr key={a.bot_id} className="border-b border-gray-100 last:border-0 hover:bg-gray-50/50">
                        <td className="px-5 py-3">
                          <p className="font-semibold text-gray-800">{a.name}</p>
                          <p className="text-[10px] text-gray-400">{a.owner_email || '—'}</p>
                        </td>
                        <td className="px-5 py-3">
                          <p className="font-semibold text-gray-800">{plan?.name || s.plan_id}{plan ? <span className="font-normal text-gray-400"> · {formatPriceMxn(plan.priceMxn)}/mes</span> : null}</p>
                          {s.grandfathered && <p className="text-[10px] font-bold text-emerald-600">Cuenta anterior · sin límites</p>}
                        </td>
                        <td className="px-5 py-3">
                          <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_STYLE[s.status]}`}>{STATUS_LABELS[s.status]}</span>
                        </td>
                        <td className={`px-5 py-3 ${overdue ? 'font-bold text-red-600' : 'text-gray-600'}`}>
                          {s.grandfathered && !s.current_period_end ? <span className="text-gray-400">No aplica</span> : fmtDate(s.current_period_end)}
                          {overdue && <span className="ml-1 text-[10px]">vencido</span>}
                          {s.cancel_at_period_end && <p className="text-[10px] font-semibold text-amber-600">se cancela al terminar</p>}
                        </td>
                        <td className="px-5 py-3 font-mono text-[10px] text-gray-400">{s.stripe_customer_id ? s.stripe_customer_id.slice(0, 14) : '—'}</td>
                        <td className="px-5 py-3 text-right">
                          <button type="button" onClick={() => openEdit(a)} className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[11px] font-bold text-gray-700 hover:border-gray-300">Editar</button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="space-y-3 rounded-3xl border border-gray-150 bg-white p-6 shadow-lg">
              <h3 className="text-xs font-bold uppercase tracking-wide text-gray-900">Aplicar límites de los paquetes</h3>
              <p className="text-[11px] leading-relaxed text-gray-500">
                Apagado: los paquetes solo se registran y se muestran — ninguna cuenta pierde nada. Prendido: las cuentas nuevas se limitan a lo que incluye su paquete (contactos, usuarios y funciones). Las cuentas anteriores (marcadas "sin límites") nunca se limitan.
              </p>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-gray-800">
                <input
                  type="checkbox"
                  checked={data.config.enforced}
                  onChange={async (e) => {
                    try { await patch({ config: { enforced: e.target.checked } }); flash(e.target.checked ? 'Límites aplicados.' : 'Límites apagados.'); load() } catch (err: any) { setError(err.message) }
                  }}
                  className="rounded border-gray-300"
                />
                Aplicar límites a las cuentas nuevas
              </label>
              <p className="text-[10px] text-amber-700">Déjalo apagado hasta que el cobro por Stripe esté funcionando.</p>
            </div>

            <div className="space-y-3 rounded-3xl border border-gray-150 bg-white p-6 shadow-lg">
              <h3 className="text-xs font-bold uppercase tracking-wide text-gray-900">Stripe</h3>
              <ul className="space-y-1 text-[11px] text-gray-600">
                <li>Llave secreta (STRIPE_SECRET_KEY): <b className={data.stripe.secretKey ? 'text-emerald-600' : 'text-amber-600'}>{data.stripe.secretKey ? 'configurada' : 'falta'}</b></li>
                <li>Secreto del webhook (STRIPE_WEBHOOK_SECRET): <b className={data.stripe.webhookSecret ? 'text-emerald-600' : 'text-amber-600'}>{data.stripe.webhookSecret ? 'configurado' : 'falta'}</b></li>
              </ul>
              <p className="text-[10px] text-gray-500">URL del webhook en Stripe (eventos: checkout.session.completed, customer.subscription.created/updated/deleted, invoice.paid, invoice.payment_failed):</p>
              <p className="select-all break-all rounded-lg bg-gray-50 px-3 py-2 font-mono text-[10px] text-gray-700">{data.stripe.webhookUrl}</p>
              <p className="pt-1 text-[10px] font-bold uppercase tracking-wide text-gray-500">Id de precio (price_…) de cada paquete</p>
              {PLANS.map(p => (
                <div key={p.id} className="flex items-center gap-2">
                  <span className="w-24 shrink-0 text-[11px] font-semibold text-gray-700">{p.name}</span>
                  <input
                    value={prices[p.id] || ''}
                    onChange={(e) => setPrices(pr => ({ ...pr, [p.id]: e.target.value }))}
                    placeholder="price_…"
                    className={`${inputCls} font-mono`}
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={async () => { try { await patch({ config: { prices } }); flash('Precios guardados.'); load() } catch (err: any) { setError(err.message) } }}
                className="rounded-xl bg-[#FFD400] px-4 py-2 text-xs font-bold text-black hover:bg-[#E2B20F]"
              >
                Guardar ids de precio
              </button>
            </div>
          </div>
        </>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl">
            <div>
              <h3 className="text-sm font-bold text-gray-900">{editing.name}</h3>
              <p className="text-[10px] text-gray-400">{editing.owner_email || '—'} · última edición: {editing.subscription.updated_by || '—'}</p>
            </div>

            <label className="block text-[10px] font-bold uppercase tracking-wide text-gray-500">Plan
              <select value={draft.plan_id} onChange={(e) => setDraft((d: any) => ({ ...d, plan_id: e.target.value as PlanId }))} className={`${inputCls} mt-1`}>
                {ALL_PLANS.map(p => <option key={p.id} value={p.id}>{p.name} — {formatPriceMxn(p.priceMxn)}/mes</option>)}
              </select>
            </label>

            <label className="flex items-start gap-2 text-xs text-gray-700">
              <input type="checkbox" checked={draft.grandfathered} onChange={(e) => setDraft((d: any) => ({ ...d, grandfathered: e.target.checked }))} className="mt-0.5 rounded border-gray-300" />
              <span><b>Cuenta anterior (sin límites de paquete).</b> Conserva todas las funciones sin importar el plan. Quítalo para que el paquete elegido sí la limite.</span>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-[10px] font-bold uppercase tracking-wide text-gray-500">Estado
                <select value={draft.status} onChange={(e) => setDraft((d: any) => ({ ...d, status: e.target.value }))} className={`${inputCls} mt-1`}>
                  {SUBSCRIPTION_STATUSES.map(s => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                </select>
              </label>
              <label className="block text-[10px] font-bold uppercase tracking-wide text-gray-500">Próximo pago
                <input type="date" value={draft.current_period_end} onChange={(e) => setDraft((d: any) => ({ ...d, current_period_end: e.target.value }))} className={`${inputCls} mt-1`} />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={markPaid} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100">
                Marcar como pagado (+1 mes)
              </button>
              <label className="flex items-center gap-2 text-[11px] text-gray-600">
                <input type="checkbox" checked={draft.cancel_at_period_end} onChange={(e) => setDraft((d: any) => ({ ...d, cancel_at_period_end: e.target.checked }))} className="rounded border-gray-300" />
                Se cancela al terminar el periodo
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-[10px] font-bold uppercase tracking-wide text-gray-500">Cliente Stripe
                <input value={draft.stripe_customer_id} onChange={(e) => setDraft((d: any) => ({ ...d, stripe_customer_id: e.target.value }))} placeholder="cus_…" className={`${inputCls} mt-1 font-mono`} />
              </label>
              <label className="block text-[10px] font-bold uppercase tracking-wide text-gray-500">Suscripción Stripe
                <input value={draft.stripe_subscription_id} onChange={(e) => setDraft((d: any) => ({ ...d, stripe_subscription_id: e.target.value }))} placeholder="sub_…" className={`${inputCls} mt-1 font-mono`} />
              </label>
            </div>

            <label className="block text-[10px] font-bold uppercase tracking-wide text-gray-500">Notas internas
              <textarea value={draft.notes} onChange={(e) => setDraft((d: any) => ({ ...d, notes: e.target.value }))} rows={2} className={`${inputCls} mt-1`} />
            </label>

            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => setEditing(null)} className="flex-1 rounded-xl bg-gray-100 py-2.5 text-xs font-bold text-gray-700 hover:bg-gray-200">Cancelar</button>
              <button type="button" disabled={saving} onClick={saveDraft} className="flex-1 rounded-xl bg-[#FFD400] py-2.5 text-xs font-bold text-black hover:bg-[#E2B20F] disabled:opacity-50">{saving ? 'Guardando…' : 'Guardar'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
