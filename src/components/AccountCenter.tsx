'use client'

import { useEffect, useMemo, useState } from 'react'
import type { User, UserIdentity } from '@supabase/supabase-js'
import {
  AlertCircle,
  Bot,
  Check,
  ChevronRight,
  Loader2,
  LogOut,
  Mail,
  CreditCard,
  Plus,
  ShieldCheck,
  X
} from 'lucide-react'
import type { Bot as BotRecord } from '@/types'
import { findAdminForUser } from '@/lib/adminPermissions'
import { isSuperAdminEmail } from '@/lib/authConfig'
import Link from 'next/link'
import { usePlanAccess } from '@/lib/usePlanAccess'
import { FREE_PLAN, PLANS, STATUS_LABELS, TRIAL_DAYS, formatPriceMxn, getPlan, trialDaysLeft } from '@/lib/plans'

type AccountTab = 'bots' | 'plans' | 'access'
type OAuthProvider = 'google' | 'facebook'

interface AccountCenterProps {
  open: boolean
  bots: BotRecord[]
  activeBotId: string | null
  currentUserEmail: string | null
  currentUserId: string | null
  onClose: () => void
  onSelectBot: (botId: string) => void
  onCreateBot: () => void
}

function GoogleMark() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.51h6.45a5.52 5.52 0 0 1-2.39 3.52v2.93h3.88c2.27-2.09 3.55-5.17 3.55-8.69z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3.06c-1.08.72-2.46 1.15-4.06 1.15-3.13 0-5.78-2.11-6.73-4.96H1.29v3.15A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.22A7.2 7.2 0 0 1 4.9 12c0-.77.13-1.53.37-2.22V6.63H1.29A12 12 0 0 0 0 12c0 1.93.46 3.75 1.29 5.37l3.98-3.15z" />
      <path fill="#EA4335" d="M12 4.82c1.76 0 3.34.6 4.59 1.79l3.43-3.43A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.29 6.63l3.98 3.15C6.22 6.93 8.87 4.82 12 4.82z" />
    </svg>
  )
}

function FacebookMark() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#1877F2" d="M24 12.07C24 5.68 18.63.5 12 .5S0 5.68 0 12.07c0 5.77 4.39 10.56 10.13 11.43v-8.09H7.08v-3.34h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.95.93-1.95 1.89v2.25h3.32l-.53 3.34h-2.79v8.09C19.61 22.63 24 17.84 24 12.07z" />
    </svg>
  )
}

function identityLabel(identity: UserIdentity | undefined, fallback: string) {
  if (!identity) return fallback
  const data = identity.identity_data || {}
  return String(data.full_name || data.name || data.email || fallback)
}

function botPlan(bot: BotRecord) {
  const rawPlan = bot.settings?.subscription?.planName
    || bot.settings?.subscription?.plan
    || bot.settings?.planName
    || bot.settings?.plan
  if (typeof rawPlan === 'string' && rawPlan.trim()) return rawPlan.trim()
  if (typeof rawPlan === 'number') return `Plan ${rawPlan}`
  return 'Sin plan registrado'
}

export default function AccountCenter({
  open,
  bots,
  activeBotId,
  currentUserEmail,
  currentUserId,
  onClose,
  onSelectBot,
  onCreateBot
}: AccountCenterProps) {
  const [tab, setTab] = useState<AccountTab>('bots')
  const planAccess = usePlanAccess()
  const [user, setUser] = useState<User | null>(null)
  const [identities, setIdentities] = useState<UserIdentity[]>([])
  const [loading, setLoading] = useState(false)
  const [busyProvider, setBusyProvider] = useState<OAuthProvider | null>(null)
  const [signingOut, setSigningOut] = useState(false)
  const [editingEmail, setEditingEmail] = useState(false)
  const [emailDraft, setEmailDraft] = useState('')
  const [savingEmail, setSavingEmail] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  async function loadAccount() {
    setLoading(true)
    setError('')
    try {
      const { supabase } = await import('@/lib/supabase')
      const [{ data: userData, error: userError }, identitiesResult] = await Promise.all([
        supabase.auth.getUser(),
        supabase.auth.getUserIdentities()
      ])
      if (userError) throw userError
      if (identitiesResult.error) throw identitiesResult.error
      setUser(userData.user)
      setIdentities(identitiesResult.data.identities || [])
      setEmailDraft(userData.user?.email || '')
    } catch (accountError: any) {
      setError(accountError?.message || 'No pudimos cargar los datos de acceso.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!open) return
    void loadAccount()
  }, [open])

  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, onClose])

  const googleIdentity = identities.find(identity => identity.provider === 'google')
  const facebookIdentity = identities.find(identity => identity.provider === 'facebook')
  const displayName = String(
    user?.user_metadata?.full_name
    || user?.user_metadata?.name
    || currentUserEmail?.split('@')[0]
    || 'Mi cuenta'
  )
  const avatarUrl = String(user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '')
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0])
    .join('')
    .toUpperCase() || 'US'

  const botRows = useMemo(() => bots.map(bot => {
    const admin = findAdminForUser(bot.settings, { id: currentUserId, email: currentUserEmail })
    const role = isSuperAdminEmail(currentUserEmail) ? 'Super administrador' : (admin?.role || 'Administrador')
    const active = bot.status === 'active' && bot.is_active !== false
    return { bot, role, active, plan: botPlan(bot) }
  }), [bots, currentUserEmail, currentUserId])

  async function connectProvider(provider: OAuthProvider) {
    setBusyProvider(provider)
    setError('')
    setNotice('')
    try {
      const { supabase } = await import('@/lib/supabase')
      const redirectUrl = new URL('/auth/callback', window.location.origin)
      redirectUrl.searchParams.set('next', `${window.location.pathname}${window.location.search}`)
      const { error: linkError } = await supabase.auth.linkIdentity({
        provider,
        options: {
          redirectTo: redirectUrl.toString(),
          queryParams: provider === 'google'
            ? { prompt: 'select_account' }
            : { auth_type: 'rerequest' }
        }
      })
      if (linkError) throw linkError
    } catch (providerError: any) {
      setBusyProvider(null)
      setError(providerError?.message || `No se pudo conectar ${provider === 'google' ? 'Google' : 'Facebook'}.`)
    }
  }

  async function disconnectProvider(identity: UserIdentity) {
    const provider = identity.provider as OAuthProvider
    if (identities.length <= 1) {
      setError('No puedes desconectar tu único método de acceso. Conecta otra cuenta primero.')
      return
    }
    setBusyProvider(provider)
    setError('')
    setNotice('')
    try {
      const { supabase } = await import('@/lib/supabase')
      const { error: unlinkError } = await supabase.auth.unlinkIdentity(identity)
      if (unlinkError) throw unlinkError
      setNotice(`${provider === 'google' ? 'Google' : 'Facebook'} se desconectó de tu cuenta.`)
      await loadAccount()
    } catch (providerError: any) {
      setError(providerError?.message || 'No se pudo desconectar esta cuenta.')
    } finally {
      setBusyProvider(null)
    }
  }

  async function updateEmail() {
    const nextEmail = emailDraft.trim().toLowerCase()
    if (!nextEmail || !nextEmail.includes('@')) {
      setError('Escribe un correo electrónico válido.')
      return
    }
    if (nextEmail === user?.email?.toLowerCase()) {
      setEditingEmail(false)
      return
    }
    setSavingEmail(true)
    setError('')
    setNotice('')
    try {
      const { supabase } = await import('@/lib/supabase')
      const { error: updateError } = await supabase.auth.updateUser({ email: nextEmail })
      if (updateError) throw updateError
      setNotice('Te enviamos un enlace para confirmar el nuevo correo.')
      setEditingEmail(false)
    } catch (emailError: any) {
      setError(emailError?.message || 'No se pudo actualizar el correo.')
    } finally {
      setSavingEmail(false)
    }
  }

  async function signOut() {
    setSigningOut(true)
    setError('')
    try {
      const { supabase } = await import('@/lib/supabase')
      await supabase.auth.signOut({ scope: 'local' })
      window.location.assign('/auth')
    } catch (signOutError: any) {
      setSigningOut(false)
      setError(signOutError?.message || 'No se pudo cerrar la sesión.')
    }
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[90] select-text" role="presentation">
      <button
        type="button"
        className="absolute inset-0 cursor-default bg-[#11110f]/45 backdrop-blur-[2px]"
        onClick={onClose}
        aria-label="Cerrar centro de cuenta"
      />

      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-center-title"
        className="account-center-light absolute inset-x-2 bottom-2 top-[60px] mx-auto flex max-w-[760px] flex-col overflow-hidden rounded-[26px] border border-black/[0.08] bg-[#fbfbf8] text-[#191916] shadow-[0_28px_90px_rgba(20,20,15,0.28)] sm:inset-x-6 sm:bottom-auto sm:top-[72px] sm:max-h-[calc(100dvh-92px)]"
      >
        <div className="relative border-b border-black/[0.07] bg-white px-4 pb-0 pt-4 sm:px-6 sm:pt-5">
          <div className="flex items-center gap-3 pr-11">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-[#FFD400] text-sm font-black text-[#171713] shadow-[0_8px_20px_rgba(255,212,0,0.2)]">
              {avatarUrl ? <img src={avatarUrl} alt="" className="h-full w-full object-cover" /> : initials}
              <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-[#2db56d]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="account-center-title" className="truncate text-[17px] font-extrabold tracking-[-0.02em]">{displayName}</h2>
              <p className="truncate text-xs text-[#77766f]">{user?.email || currentUserEmail || 'Cuenta sin correo'}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-xl border border-black/[0.07] bg-[#f7f7f3] text-[#696861] transition-colors hover:bg-[#eeeeea] hover:text-[#191916] focus:outline-none focus:ring-2 focus:ring-[#FFD400] sm:right-6 sm:top-5"
            aria-label="Cerrar"
          >
            <X size={18} />
          </button>

          <div className="mt-5 grid grid-cols-3" role="tablist" aria-label="Opciones de cuenta">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'bots'}
              onClick={() => setTab('bots')}
              className={`relative min-h-11 px-2 pb-3 text-sm font-bold transition-colors ${tab === 'bots' ? 'text-[#181815]' : 'text-[#8a8982] hover:text-[#4d4c47]'}`}
            >
              Mis chatbots
              {tab === 'bots' && <span className="absolute inset-x-4 bottom-0 h-[3px] rounded-t-full bg-[#FFD400]" />}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'plans'}
              onClick={() => setTab('plans')}
              className={`relative min-h-11 px-2 pb-3 text-sm font-bold transition-colors ${tab === 'plans' ? 'text-[#181815]' : 'text-[#8a8982] hover:text-[#4d4c47]'}`}
            >
              Planes
              {tab === 'plans' && <span className="absolute inset-x-4 bottom-0 h-[3px] rounded-t-full bg-[#FFD400]" />}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'access'}
              onClick={() => setTab('access')}
              className={`relative min-h-11 px-2 pb-3 text-sm font-bold transition-colors ${tab === 'access' ? 'text-[#181815]' : 'text-[#8a8982] hover:text-[#4d4c47]'}`}
            >
              Cuentas de acceso
              {tab === 'access' && <span className="absolute inset-x-4 bottom-0 h-[3px] rounded-t-full bg-[#FFD400]" />}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
          {(error || notice) && (
            <div className={`mb-4 flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-xs leading-5 ${error ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
              {error ? <AlertCircle size={16} className="mt-0.5 shrink-0" /> : <Check size={16} className="mt-0.5 shrink-0" />}
              <span>{error || notice}</span>
            </div>
          )}

          {tab === 'bots' ? (
            <div>
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-extrabold tracking-[-0.01em]">Cuentas que administras</p>
                  <p className="mt-1 text-xs leading-5 text-[#85847d]">Solo aparecen los bots para los que tienes autorización.</p>
                </div>
                <button
                  type="button"
                  onClick={onCreateBot}
                  className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#181815] px-3 text-xs font-extrabold text-white transition-colors hover:bg-[#30302b] focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                >
                  <Plus size={15} />
                  <span className="hidden sm:inline">Crear bot</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {botRows.map(({ bot, role, active, plan }) => {
                  const isCurrent = bot.id === activeBotId
                  return (
                    <button
                      type="button"
                      key={bot.id}
                      onClick={() => onSelectBot(bot.id)}
                      className={`group w-full rounded-[18px] border p-3 text-left transition-[border-color,background-color,box-shadow,transform] active:scale-[0.995] sm:p-4 ${isCurrent ? 'border-[#e6c100] bg-[#fff9d8] shadow-[0_8px_22px_rgba(133,111,0,0.08)]' : 'border-black/[0.07] bg-white hover:border-black/[0.15] hover:shadow-[0_8px_22px_rgba(20,20,15,0.06)]'}`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border ${isCurrent ? 'border-[#ead055] bg-[#FFD400]' : 'border-black/[0.07] bg-[#f4f4ef]'}`}>
                          <Bot size={20} strokeWidth={2.2} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <p className="truncate text-sm font-extrabold">{bot.name}</p>
                            {isCurrent && <span className="shrink-0 rounded-full bg-[#1a1a17] px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-[0.08em] text-white">Actual</span>}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#7d7c75]">
                            <span>{role}</span>
                            <span className="text-black/20">•</span>
                            <span>{plan}</span>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold sm:flex ${active ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-emerald-500' : 'bg-gray-400'}`} />
                            {active ? 'Activo' : 'Inactivo'}
                          </span>
                          {isCurrent ? <Check size={17} className="text-[#9a8100]" /> : <ChevronRight size={17} className="text-[#aaa9a2] transition-transform group-hover:translate-x-0.5" />}
                        </div>
                      </div>
                    </button>
                  )
                })}
                {botRows.length === 0 && (
                  <div className="rounded-[18px] border border-dashed border-black/10 bg-white px-5 py-10 text-center">
                    <Bot className="mx-auto text-[#b8b7af]" size={26} />
                    <p className="mt-3 text-sm font-bold">Aún no tienes chatbots disponibles</p>
                    <p className="mt-1 text-xs text-[#85847d]">Crea uno nuevo para comenzar.</p>
                  </div>
                )}
              </div>
            </div>
          ) : tab === 'plans' ? (
            <div>
              <p className="text-sm font-extrabold tracking-[-0.01em]">Plan de esta cuenta</p>
              {(() => {
                const sub = planAccess.subscription
                const plan = getPlan(sub?.plan_id)
                const left = trialDaysLeft(sub)
                if (!planAccess.loaded) return <p className="mt-3 text-xs text-[#85847d]">Cargando…</p>
                if (!sub) return <p className="mt-3 text-xs text-[#85847d]">No se pudo leer el plan de esta cuenta.</p>
                return (
                  <div className="mt-3 rounded-2xl border border-black/[0.08] bg-[#fbfbf8] p-4">
                    {sub.grandfathered ? (
                      <>
                        <p className="text-lg font-extrabold">Pro <span className="text-xs font-bold text-emerald-600">· cuenta anterior</span></p>
                        <p className="mt-1 text-xs leading-5 text-[#85847d]">Conserva todas sus funciones, sin límites de contactos ni de usuarios.</p>
                      </>
                    ) : (
                      <>
                        <p className="text-lg font-extrabold">{plan?.name || sub.plan_id} <span className="text-xs font-bold text-[#9a9991]">{plan && plan.id !== 'free' ? `${formatPriceMxn(plan.priceMxn)}/mes` : ''}</span></p>
                        <p className="mt-1 text-xs text-[#5e5d57]">Estado: <b>{STATUS_LABELS[sub.status]}</b>{left !== null ? (left === 0 ? ' · la prueba terminó' : ` · te ${left === 1 ? 'queda' : 'quedan'} ${left} ${left === 1 ? 'día' : 'días'} de prueba`) : ''}</p>
                        {sub.current_period_end && <p className="mt-0.5 text-xs text-[#5e5d57]">{left !== null ? 'Fin de la prueba' : 'Próximo pago'}: <b>{new Date(sub.current_period_end).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })}</b></p>}
                      </>
                    )}
                  </div>
                )
              })()}

              <p className="mb-2 mt-5 text-sm font-extrabold tracking-[-0.01em]">Paquetes</p>
              <div className="space-y-2">
                {[FREE_PLAN, ...PLANS].map(p => {
                  const isCurrent = !planAccess.subscription?.grandfathered && planAccess.subscription?.plan_id === p.id
                  return (
                    <div key={p.id} className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 ${isCurrent ? 'border-[#FFD400] bg-[#fffbe6]' : 'border-black/[0.08] bg-white'}`}>
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold">{p.name}{isCurrent && <span className="ml-2 text-[10px] font-bold uppercase text-[#8a6d00]">Tu plan</span>}</p>
                        <p className="truncate text-[11px] text-[#85847d]">
                          {p.id === 'free' ? `${TRIAL_DAYS} días con acceso a todo` : `${p.contactLimit ? `${p.contactLimit.toLocaleString('es-MX')} contactos` : 'Contactos ilimitados'} · ${p.userLimit ? `${p.userLimit} usuario${p.userLimit === 1 ? '' : 's'}` : 'Usuarios ilimitados'}`}
                        </p>
                      </div>
                      <p className="shrink-0 text-sm font-extrabold">{p.id === 'free' ? 'Gratis' : `${formatPriceMxn(p.priceMxn)}/mes`}</p>
                    </div>
                  )
                })}
              </div>
              <Link
                href="/planes"
                onClick={onClose}
                className="mt-4 flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#FFD400] px-4 text-xs font-extrabold text-black transition-colors hover:bg-[#E2B20F]"
              >
                <CreditCard size={15} />
                Ver planes y contratar
              </Link>
            </div>
          ) : (
            <div>
              <div className="mb-4">
                <p className="text-sm font-extrabold tracking-[-0.01em]">Métodos para iniciar sesión</p>
                <p className="mt-1 text-xs leading-5 text-[#85847d]">Conecta más de una opción para no perder el acceso a tu cuenta.</p>
              </div>

              {loading ? (
                <div className="flex min-h-48 items-center justify-center text-[#85847d]">
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  <span className="text-xs font-semibold">Cargando accesos…</span>
                </div>
              ) : (
                <div className="overflow-hidden rounded-[20px] border border-black/[0.07] bg-white">
                  {[
                    { provider: 'facebook' as const, label: 'Facebook', identity: facebookIdentity, mark: <FacebookMark /> },
                    { provider: 'google' as const, label: 'Google', identity: googleIdentity, mark: <GoogleMark /> }
                  ].map(({ provider, label, identity, mark }) => {
                    const connected = Boolean(identity)
                    const isBusy = busyProvider === provider
                    const canDisconnect = connected && identities.length > 1
                    return (
                      <div key={provider} className="flex min-h-[76px] items-center gap-3 border-b border-black/[0.06] px-3.5 py-3 sm:px-4">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px] border border-black/[0.07] bg-[#fafaf7]">{mark}</div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-bold">{label}</p>
                            <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-500' : 'bg-gray-300'}`} aria-hidden="true" />
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-[#85847d]">{connected ? identityLabel(identity, 'Cuenta conectada') : 'No conectado'}</p>
                        </div>
                        {connected ? (
                          <button
                            type="button"
                            onClick={() => identity && void disconnectProvider(identity)}
                            disabled={!canDisconnect || isBusy}
                            title={!canDisconnect ? 'Conecta otro método antes de desconectar este acceso' : `Desconectar ${label}`}
                            className="min-h-10 shrink-0 rounded-xl border border-red-200 bg-red-50 px-3 text-[11px] font-extrabold text-red-650 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:border-black/[0.06] disabled:bg-[#f3f3ef] disabled:text-[#999890]"
                          >
                            {isBusy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : (canDisconnect ? 'Desconectar' : 'Principal')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void connectProvider(provider)}
                            disabled={isBusy}
                            className="min-h-10 shrink-0 rounded-xl bg-[#FFD400] px-3 text-[11px] font-extrabold text-[#191915] transition-colors hover:bg-[#efc700] disabled:opacity-60"
                          >
                            {isBusy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : 'Conectar'}
                          </button>
                        )}
                      </div>
                    )
                  })}

                  <div className="px-3.5 py-3 sm:px-4">
                    <div className="flex min-h-[52px] items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px] border border-black/[0.07] bg-[#fafaf7] text-[#34332f]"><Mail size={20} /></div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-bold">Correo electrónico</p>
                          {user?.email_confirmed_at && <ShieldCheck size={14} className="text-emerald-600" aria-label="Correo verificado" />}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-[#85847d]">{user?.email || currentUserEmail || 'Sin correo registrado'}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingEmail(value => !value)
                          setError('')
                        }}
                        className="min-h-10 shrink-0 rounded-xl border border-black/[0.09] bg-white px-3 text-[11px] font-extrabold text-[#45443f] transition-colors hover:bg-[#f4f4ef]"
                      >
                        {editingEmail ? 'Cancelar' : 'Editar'}
                      </button>
                    </div>

                    {editingEmail && (
                      <div className="mt-3 rounded-2xl bg-[#f5f5f0] p-3">
                        <label htmlFor="account-email" className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#77766f]">Nuevo correo</label>
                        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                          <input
                            id="account-email"
                            type="email"
                            value={emailDraft}
                            onChange={event => setEmailDraft(event.target.value)}
                            className="h-11 min-w-0 flex-1 rounded-xl border border-black/[0.1] bg-white px-3 text-sm outline-none transition-colors focus:border-[#d7b500] focus:ring-2 focus:ring-[#FFD400]/30"
                            autoComplete="email"
                          />
                          <button
                            type="button"
                            onClick={() => void updateEmail()}
                            disabled={savingEmail}
                            className="h-11 rounded-xl bg-[#181815] px-4 text-xs font-extrabold text-white transition-colors hover:bg-[#30302b] disabled:opacity-60"
                          >
                            {savingEmail ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : 'Guardar correo'}
                          </button>
                        </div>
                        <p className="mt-2 text-[10px] leading-4 text-[#88877f]">El cambio se aplicará cuando confirmes el enlace enviado al nuevo correo.</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="mt-4 flex items-start gap-2.5 rounded-2xl bg-[#fff8d6] px-3.5 py-3 text-[11px] leading-5 text-[#725f09]">
                <ShieldCheck size={16} className="mt-0.5 shrink-0" />
                <p>No se puede desconectar el único método de acceso. Primero conecta Google o Facebook como respaldo.</p>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-black/[0.07] bg-white px-4 py-3 sm:px-6">
          <p className="hidden truncate text-[10px] text-[#9a9991] sm:block">ID de usuario: {user?.id || currentUserId || 'No disponible'}</p>
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={signingOut}
            className="ml-auto flex min-h-10 items-center gap-2 rounded-xl px-3 text-xs font-bold text-[#5e5d57] transition-colors hover:bg-red-50 hover:text-red-650 disabled:opacity-60"
          >
            {signingOut ? <Loader2 size={15} className="animate-spin" /> : <LogOut size={15} />}
            Cerrar sesión
          </button>
        </div>
      </section>
    </div>
  )
}
