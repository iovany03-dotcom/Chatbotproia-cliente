'use client'

import { useEffect, useState } from 'react'
import { ArrowRight, Loader2, LogIn, ShieldX, UserPlus } from 'lucide-react'

export default function UnauthorizedPage() {
  const [signingOut, setSigningOut] = useState(false)
  const [verificationFailed, setVerificationFailed] = useState(false)

  useEffect(() => {
    setVerificationFailed(new URLSearchParams(window.location.search).get('reason') === 'verification')
  }, [])

  async function signOutAndReturn() {
    if (signingOut) return
    setSigningOut(true)
    try {
      const { supabase } = await import('@/lib/supabase')
      await supabase.auth.signOut({ scope: 'local' })
    } catch (error) {
      console.error('Error clearing unauthorized session:', error)
    } finally {
      window.location.assign('/auth')
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f5f4ef] p-5 font-sans text-[#20201c] antialiased">
      <div className="w-full max-w-md rounded-[28px] border border-black/[0.07] bg-white p-7 text-center shadow-[0_24px_70px_rgba(24,24,18,0.10)] sm:p-9">
        <img src="/icon.svg" alt="ChatbotProIA" className="mx-auto mb-7 h-12 w-12 rounded-[14px] shadow-sm" />

        <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
          <ShieldX className="h-5 w-5" aria-hidden="true" />
        </div>

        <h1 className="text-2xl font-black tracking-[-0.035em]">
          {verificationFailed ? 'No pudimos verificar tu acceso' : 'Esta cuenta aún no tiene un bot'}
        </h1>
        <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-[#73726b]">
          {verificationFailed
            ? 'La validación de permisos no estuvo disponible. Por seguridad, el panel permanece bloqueado.'
            : 'Puedes crear una cuenta nueva y configurar tu primer bot con la sesión que acabas de iniciar.'}
        </p>

        {!verificationFailed && (
          <button
            type="button"
            onClick={() => window.location.assign('/onboarding')}
            className="group mt-7 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#FFD400] px-4 text-sm font-extrabold text-[#20201c] shadow-[0_8px_22px_rgba(255,212,0,0.24)] transition-[background-color,transform,box-shadow] duration-150 hover:bg-[#f2ca00] hover:shadow-[0_11px_26px_rgba(255,212,0,0.28)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#FFD400]/30"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Crear una cuenta y mi primer bot
            <ArrowRight className="h-4 w-4 text-black/45 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          disabled={signingOut}
          onClick={signOutAndReturn}
          className={`${verificationFailed ? 'mt-7' : 'mt-3'} flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#20201c] px-4 text-sm font-bold text-white transition-[background-color,transform] duration-150 ease-out hover:bg-[#35352f] active:scale-[0.98] disabled:cursor-wait disabled:opacity-60 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-black/15`}
        >
          {signingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
          {signingOut ? 'Cerrando sesión…' : 'Ingresar con otra cuenta'}
        </button>

        <p className="mt-5 text-xs leading-5 text-[#98978f]">
          Si alguien debe darte acceso a un bot existente, pide al propietario que agregue el correo de esta cuenta exactamente como aparece en tu perfil.
        </p>
      </div>
    </main>
  )
}
