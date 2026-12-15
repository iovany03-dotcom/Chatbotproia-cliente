'use client'

import { useEffect, useState } from 'react'
import { Check, Globe, Loader2, Mail, Sparkles } from 'lucide-react'

type EmailOtpStep = 'closed' | 'email' | 'code'
type Lang = 'es' | 'en'

const translations = {
  es: {
    badge: 'Todo tu negocio, en una conversación',
    title: 'Conversaciones que trabajan por ti.',
    description: 'Diseña automatizaciones, atiende a tus clientes y conecta tus canales desde un solo lugar.',
    features: ['Flujos visuales', 'Bandeja unificada', 'IA integrada', 'Múltiples canales'],
    footer: '© 2026 ChatbotProIA. Automatización con propósito.',
    welcomeTitle: 'Bienvenido de nuevo',
    welcomeSubtitle: 'Inicia sesión para administrar tus bots y continuar donde lo dejaste.',
    legalTextStart: 'Al continuar aceptas nuestros',
    terms: 'Términos',
    legalTextAnd: 'y el',
    privacy: 'Aviso de privacidad',
    defaultError: 'No pudimos iniciar sesión. Inténtalo de nuevo.',
    continueEmail: 'Continuar con correo',
    emailPlaceholder: 'tu@correo.com',
    sendCode: 'Enviar código',
    sendingCode: 'Enviando…',
    codeSentTo: 'Te mandamos un código de acceso a',
    codePlaceholder: 'Código de acceso',
    verifyCode: 'Ingresar',
    verifyingCode: 'Verificando…',
    resendCode: 'Reenviar código',
    backToOptions: 'Volver',
    invalidEmail: 'Escribe un correo válido.',
    invalidCode: 'Ese código no es válido o ya venció. Pide uno nuevo.'
  },
  en: {
    badge: 'Your entire business, in one conversation',
    title: 'Conversations that work for you.',
    description: 'Design automations, support your customers, and connect your channels all from one place.',
    features: ['Visual flows', 'Unified inbox', 'Integrated AI', 'Multi-channel'],
    footer: '© 2026 ChatbotProIA. Automation with purpose.',
    welcomeTitle: 'Welcome back',
    welcomeSubtitle: 'Sign in to manage your bots and pick up right where you left off.',
    legalTextStart: 'By continuing, you accept our',
    terms: 'Terms',
    legalTextAnd: 'and',
    privacy: 'Privacy Policy',
    defaultError: 'Could not sign in. Please try again.',
    continueEmail: 'Continue with email',
    emailPlaceholder: 'you@email.com',
    sendCode: 'Send code',
    sendingCode: 'Sending…',
    codeSentTo: 'We sent an access code to',
    codePlaceholder: 'Access code',
    verifyCode: 'Sign in',
    verifyingCode: 'Verifying…',
    resendCode: 'Resend code',
    backToOptions: 'Back',
    invalidEmail: 'Enter a valid email.',
    invalidCode: 'That code is invalid or expired. Request a new one.'
  }
}

export default function LoginPage() {
  const [error, setError] = useState('')
  const [lang, setLang] = useState<Lang>('es')

  const [emailOtpStep, setEmailOtpStep] = useState<EmailOtpStep>('email')
  const [otpEmail, setOtpEmail] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [otpLoading, setOtpLoading] = useState(false)

  useEffect(() => {

    let saved: Lang | null = null
    try {
      saved = localStorage.getItem('user_lang') as Lang | null
    } catch {}
    if (saved === 'es' || saved === 'en') {
      setLang(saved)
    } else {
      const navLang = (navigator.language || (navigator.languages && navigator.languages[0]) || '').toLowerCase()
      if (navLang.startsWith('es')) {
        setLang('es')
      } else {
        setLang('en')
      }
    }

    const params = new URLSearchParams(window.location.search)
    const authError = params.get('error')
    if (authError) setError(authError)
  }, [])

  function toggleLanguage(newLang: Lang) {
    setLang(newLang)
    try {
      localStorage.setItem('user_lang', newLang)
    } catch (e) {}
  }

  const t = translations[lang]

  function getSafeNextPath() {
    const next = new URLSearchParams(window.location.search).get('next')
    return next?.startsWith('/') && !next.startsWith('//') ? next : '/dashboard'
  }

  async function handleSendOtpCode() {
    const cleanEmail = otpEmail.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError(t.invalidEmail)
      return
    }
    setError('')
    setOtpLoading(true)
    try {
      const res = await fetch('/api/auth/email-otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t.defaultError)
      setOtpEmail(cleanEmail)
      setOtpCode('')
      setEmailOtpStep('code')
    } catch (err: any) {
      setError(err.message || t.defaultError)
    } finally {
      setOtpLoading(false)
    }
  }

  async function handleVerifyOtpCode() {
    const cleanCode = otpCode.trim()
    if (!cleanCode) return
    setError('')
    setOtpLoading(true)
    try {
      const { endDemoSession } = await import('@/lib/demoMode')
      endDemoSession()

      const { supabase } = await import('@/lib/supabase')
      const { error: verifyError } = await supabase.auth.verifyOtp({ email: otpEmail, token: cleanCode, type: 'email' })
      if (verifyError) throw new Error(t.invalidCode)
      window.location.assign(getSafeNextPath())
    } catch (err: any) {
      setError(err.message || t.defaultError)
      setOtpLoading(false)
    }
  }

  const isLoading = otpLoading

  return (
    <main className="min-h-screen overflow-hidden bg-[#f7f6f1] font-sans text-[#151515] antialiased">

      <div className="absolute top-5 right-5 z-30 sm:top-6 sm:right-8">
        <div className="flex items-center gap-1 rounded-full border border-black/10 bg-white/80 p-1 shadow-sm backdrop-blur-md">
          <div className="flex items-center gap-1.5 pl-2 pr-1 text-xs font-semibold text-[#6e6e67]">
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <button
            type="button"
            onClick={() => toggleLanguage('es')}
            className={`rounded-full px-3 py-1 text-xs font-extrabold transition-all duration-150 ${
              lang === 'es'
                ? 'bg-[#151515] text-white shadow-sm'
                : 'text-[#6e6e67] hover:bg-black/5 hover:text-[#151515]'
            }`}
          >
            ES
          </button>
          <button
            type="button"
            onClick={() => toggleLanguage('en')}
            className={`rounded-full px-3 py-1 text-xs font-extrabold transition-all duration-150 ${
              lang === 'en'
                ? 'bg-[#151515] text-white shadow-sm'
                : 'text-[#6e6e67] hover:bg-black/5 hover:text-[#151515]'
            }`}
          >
            EN
          </button>
        </div>
      </div>

      <div className="mx-auto grid min-h-screen max-w-[1600px] lg:grid-cols-[minmax(420px,0.92fr)_minmax(540px,1.08fr)]">
        <section className="relative hidden overflow-hidden bg-[#11110f] px-12 py-12 text-white lg:flex lg:flex-col lg:justify-between xl:px-16 xl:py-14">
          <div className="absolute -left-24 top-1/3 h-80 w-80 rounded-full bg-[#FFD400]/20 blur-[110px]" aria-hidden="true" />
          <div className="absolute -right-20 bottom-8 h-72 w-72 rounded-full bg-[#FFD400]/15 blur-[100px]" aria-hidden="true" />
          <div
            className="absolute inset-0 opacity-[0.045]"
            style={{
              backgroundImage: 'linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)',
              backgroundSize: '48px 48px'
            }}
            aria-hidden="true"
          />

          <div className="relative z-10 flex items-center gap-3">
            <img src="/icon.svg" alt="" className="h-11 w-11 rounded-[13px] shadow-[0_8px_24px_rgba(255,212,0,0.2)]" />
            <div>
              <p className="text-[17px] font-extrabold tracking-[-0.02em]">ChatbotProIA</p>
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-white/45">Panel inteligente</p>
            </div>
          </div>

          <div className="relative z-10 max-w-xl py-12">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-[#FFD400]/25 bg-[#FFD400]/10 px-3 py-1.5 text-xs font-semibold text-[#FFE45F]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {t.badge}
            </div>
            <h1 className="max-w-lg text-5xl font-black leading-[1.04] tracking-[-0.045em] xl:text-[58px]">
              {t.title}
            </h1>
            <p className="mt-6 max-w-md text-[17px] leading-7 text-white/58">
              {t.description}
            </p>

            <div className="mt-10 grid max-w-md gap-3 text-sm text-white/72 sm:grid-cols-2">
              {t.features.map(item => (
                <div key={item} className="flex items-center gap-2.5">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#FFD400] text-[#11110f]">
                    <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />
                  </span>
                  {item}
                </div>
              ))}
            </div>
          </div>

          <p className="relative z-10 text-xs text-white/35">{t.footer}</p>
        </section>

        <section className="relative flex min-h-screen items-center justify-center px-5 py-10 sm:px-10 lg:px-14">
          <div className="absolute -right-20 -top-20 h-72 w-72 rounded-full bg-[#FFD400]/18 blur-[90px]" aria-hidden="true" />
          <div className="absolute bottom-10 left-8 h-44 w-44 rounded-full bg-[#FFD400]/10 blur-[70px]" aria-hidden="true" />

          <div className="relative w-full max-w-[480px]">
            <div className="mb-10 flex items-center gap-3 lg:hidden">
              <img src="/icon.svg" alt="" className="h-11 w-11 rounded-[13px] shadow-sm" />
              <div>
                <p className="text-[17px] font-extrabold tracking-[-0.02em]">ChatbotProIA</p>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-black/40">Panel inteligente</p>
              </div>
            </div>

            <div className="rounded-[30px] border border-black/[0.07] bg-white p-6 shadow-[0_28px_80px_rgba(24,24,18,0.10)] sm:p-9">
              <div className="mb-8">
                <h2 className="text-[32px] font-black leading-tight tracking-[-0.04em] sm:text-4xl">{t.welcomeTitle}</h2>
                <p className="mt-3 text-[15px] leading-6 text-[#6e6e67]">
                  {t.welcomeSubtitle}
                </p>
              </div>

              {error && (
                <div role="alert" className="mb-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-5 text-red-700">
                  {error}
                </div>
              )}

              {emailOtpStep === 'closed' && (
                <button
                  type="button"
                  onClick={() => { setError(''); setEmailOtpStep('email') }}
                  disabled={isLoading}
                  className="flex h-[54px] w-full items-center justify-center gap-3 rounded-2xl border border-black/10 bg-white px-5 text-sm font-bold text-[#22221f] shadow-[0_3px_12px_rgba(20,20,15,0.06)] transition-[background-color,border-color,transform,box-shadow] duration-150 ease-out hover:border-black/20 hover:bg-[#fafaf7] hover:shadow-[0_6px_18px_rgba(20,20,15,0.08)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Mail className="h-[18px] w-[18px] shrink-0 text-[#6e6e67]" aria-hidden="true" />
                  <span>{t.continueEmail}</span>
                </button>
              )}

              {emailOtpStep === 'email' && (
                <div className="space-y-3">
                  <input
                    type="email"
                    value={otpEmail}
                    onChange={(e) => setOtpEmail(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleSendOtpCode() }}
                    placeholder={t.emailPlaceholder}
                    autoFocus
                    disabled={otpLoading}
                    className="h-[54px] w-full rounded-2xl border border-black/10 bg-white px-5 text-sm font-semibold text-[#22221f] shadow-[0_3px_12px_rgba(20,20,15,0.06)] outline-none focus:border-black/25 disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={handleSendOtpCode}
                    disabled={otpLoading || !otpEmail.trim()}
                    className="flex h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-[#FFD400] px-5 text-sm font-extrabold text-[#171713] shadow-[0_8px_20px_rgba(255,212,0,0.22)] transition-[background-color,transform,box-shadow] duration-150 ease-out hover:bg-[#f3ca00] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {otpLoading && <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" />}
                    <span>{otpLoading ? t.sendingCode : t.sendCode}</span>
                  </button>
                </div>
              )}

              {emailOtpStep === 'code' && (
                <div className="space-y-3">
                  <p className="text-[13px] leading-5 text-[#6e6e67]">
                    {t.codeSentTo} <strong className="font-bold text-[#151515]">{otpEmail}</strong>
                  </p>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleVerifyOtpCode() }}
                    placeholder={t.codePlaceholder}
                    autoFocus
                    disabled={otpLoading}
                    className="h-[54px] w-full rounded-2xl border border-black/10 bg-white px-5 text-center text-lg font-black tracking-[0.3em] text-[#22221f] shadow-[0_3px_12px_rgba(20,20,15,0.06)] outline-none focus:border-black/25 disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={handleVerifyOtpCode}
                    disabled={otpLoading || otpCode.trim().length < 4}
                    className="flex h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-[#FFD400] px-5 text-sm font-extrabold text-[#171713] shadow-[0_8px_20px_rgba(255,212,0,0.22)] transition-[background-color,transform,box-shadow] duration-150 ease-out hover:bg-[#f3ca00] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {otpLoading && <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" />}
                    <span>{otpLoading ? t.verifyingCode : t.verifyCode}</span>
                  </button>
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => { setError(''); setOtpCode(''); setEmailOtpStep('email') }}
                      disabled={otpLoading}
                      className="text-xs font-bold text-[#6e6e67] hover:text-[#151515] disabled:opacity-60"
                    >
                      {t.backToOptions}
                    </button>
                    <button
                      type="button"
                      onClick={handleSendOtpCode}
                      disabled={otpLoading}
                      className="text-xs font-bold text-[#6e6e67] hover:text-[#151515] disabled:opacity-60"
                    >
                      {t.resendCode}
                    </button>
                  </div>
                </div>
              )}

            </div>

            <p className="mt-7 text-center text-xs leading-5 text-[#85847c]">
              {t.legalTextStart} <a href="/terms" className="font-semibold text-[#4d4c47] underline decoration-black/20 underline-offset-4 hover:decoration-black/50">{t.terms}</a> {t.legalTextAnd} <a href="/privacy" className="font-semibold text-[#4d4c47] underline decoration-black/20 underline-offset-4 hover:decoration-black/50">{t.privacy}</a>.
            </p>
          </div>
        </section>
      </div>
    </main>
  )
}
