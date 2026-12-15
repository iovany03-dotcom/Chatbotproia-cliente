'use client'

import { FormEvent, useState } from 'react'
import { ArrowRight, Bot, Check, Loader2, ShieldCheck } from 'lucide-react'

type OnboardingFormProps = {
  displayName: string
  email: string
}

export default function OnboardingForm({ displayName, email }: OnboardingFormProps) {
  const [botName, setBotName] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function createFirstBot(event: FormEvent) {
    event.preventDefault()
    const name = botName.trim()
    if (name.length < 2 || isSubmitting) return

    setError('')
    setIsSubmitting(true)

    try {
      const response = await fetch('/api/onboarding/create-bot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
      })
      const result = await response.json().catch(() => ({}))

      if (response.status === 409 && result.botId) {
        window.localStorage.removeItem('chatbot-builder-storage')
        window.location.assign(`/dashboard?acc=${encodeURIComponent(result.botId)}`)
        return
      }

      if (!response.ok) throw new Error(result.error || 'No pudimos crear tu bot.')

      window.localStorage.removeItem('chatbot-builder-storage')
      window.location.assign(`/dashboard?acc=${encodeURIComponent(result.botId)}`)
    } catch (err: any) {
      setError(err.message || 'No pudimos crear tu bot. Inténtalo de nuevo.')
      setIsSubmitting(false)
    }
  }

  return (
    <main className="min-h-screen bg-[#f5f4ef] px-4 py-8 text-[#171713] antialiased sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-[560px]">
        <div className="mb-8 flex items-center justify-center gap-3">
          <img src="/icon.svg" alt="" className="h-11 w-11 rounded-[13px] shadow-sm" />
          <div>
            <p className="text-[17px] font-extrabold tracking-[-0.02em]">ChatbotProIA</p>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-black/38">Crear una cuenta</p>
          </div>
        </div>

        <section className="overflow-hidden rounded-[30px] border border-black/[0.07] bg-white shadow-[0_28px_80px_rgba(24,24,18,0.10)]">
          <div className="border-b border-black/[0.06] bg-[#171713] px-6 py-7 text-white sm:px-9 sm:py-8">
            <span className="mb-5 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FFD400] text-[#171713] shadow-[0_8px_22px_rgba(255,212,0,0.2)]">
              <Bot className="h-5 w-5" aria-hidden="true" />
            </span>
            <p className="text-sm font-semibold text-white/52">Hola, {displayName}</p>
            <h1 className="mt-1.5 text-[30px] font-black leading-tight tracking-[-0.04em] sm:text-4xl">Crea tu primer bot</h1>
            <p className="mt-3 max-w-md text-sm leading-6 text-white/58">Dale un nombre a tu espacio. Después podrás configurar sus flujos, canales e inteligencia artificial.</p>
          </div>

          <form onSubmit={createFirstBot} className="p-6 sm:p-9">
            {error && <div role="alert" className="mb-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-5 text-red-700">{error}</div>}

            <label htmlFor="bot-name" className="text-xs font-extrabold uppercase tracking-[0.12em] text-black/55">Nombre del bot o negocio</label>
            <input
              id="bot-name"
              value={botName}
              onChange={event => setBotName(event.target.value)}
              minLength={2}
              maxLength={80}
              autoFocus
              autoComplete="organization"
              placeholder="Ej. Mi negocio"
              className="mt-2.5 h-14 w-full rounded-2xl border border-black/10 bg-[#fafaf7] px-4 text-base font-semibold outline-none transition-[border-color,box-shadow] focus:border-[#d4b000] focus:ring-4 focus:ring-[#FFD400]/15"
            />

            <div className="mt-5 grid gap-2.5 text-xs text-black/52 sm:grid-cols-2">
              <div className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />Flujo de bienvenida incluido</div>
              <div className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />Tú serás el propietario</div>
            </div>

            <button type="submit" disabled={botName.trim().length < 2 || isSubmitting} className="group mt-7 flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-[#FFD400] px-5 text-sm font-extrabold text-[#171713] shadow-[0_9px_22px_rgba(255,212,0,0.24)] transition-[background-color,transform,box-shadow] duration-150 hover:bg-[#f3ca00] hover:shadow-[0_12px_26px_rgba(255,212,0,0.28)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45">
              {isSubmitting ? <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" /> : <Bot className="h-[18px] w-[18px]" aria-hidden="true" />}
              <span>{isSubmitting ? 'Creando tu bot…' : 'Crear mi bot'}</span>
              {!isSubmitting && <ArrowRight className="h-4 w-4 text-black/45 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />}
            </button>

            <div className="mt-6 flex items-start gap-2.5 rounded-2xl bg-[#f5f4ef] px-4 py-3.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#9b8100]" aria-hidden="true" />
              <p className="text-xs leading-5 text-black/48">La cuenta quedará vinculada a <span className="font-bold text-black/68">{email}</span>.</p>
            </div>
          </form>
        </section>

        <p className="mt-6 text-center text-xs leading-5 text-black/38">Tu sesión está protegida por tu proveedor de acceso.</p>
      </div>
    </main>
  )
}
