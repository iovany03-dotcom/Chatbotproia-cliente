'use client'

import { useEffect } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('PANEL_RENDER_ERROR:', error)
  }, [error])

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f6f1] px-5 font-sans text-[#151515]">
      <section className="w-full max-w-md rounded-[28px] border border-black/[0.07] bg-white p-7 text-center shadow-[0_24px_70px_rgba(24,24,18,0.10)] sm:p-9">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fff5c2] text-[#9a7800]">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-5 text-2xl font-black tracking-[-0.035em]">No pudimos cargar el panel</h1>
        <p className="mt-3 text-sm leading-6 text-[#6e6e67]">
          Tu información está segura. Vuelve a intentar la carga para recuperar la sesión.
        </p>
        <button
          type="button"
          onClick={() => reset()}
          className="mt-6 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#151515] px-5 text-sm font-extrabold text-white transition-colors hover:bg-[#2a2a26]"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Volver a cargar
        </button>
      </section>
    </main>
  )
}
