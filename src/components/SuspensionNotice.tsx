'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AlertTriangle } from 'lucide-react'
import { usePlanAccess } from '@/lib/usePlanAccess'

export default function SuspensionNotice() {
  const pathname = usePathname() || ''
  const { suspension } = usePlanAccess()
  if (!suspension) return null
  if (pathname.startsWith('/auth') || pathname.startsWith('/unauthorized')) return null
  const reason = String(suspension.reason || '')
  const trial = reason === 'trial_expired'
  const manual = /super administrador/i.test(reason)
  const label = trial ? 'DESACTIVADA (terminó su prueba gratis de 7 días)' : manual ? 'DESACTIVADA' : 'SUSPENDIDA por falta de pago'
  if (suspension.bypass) {
    return <div className="fixed inset-x-0 top-0 z-[9999] bg-red-600 px-4 py-1.5 text-center text-xs font-bold text-white">Esta cuenta está {label} (tú no estás bloqueado como Super Administrador).</div>
  }
  const onAccounts = pathname === '/bots'
  const onPlans = pathname === '/planes'
  if (onAccounts || onPlans) {
    return (
      <div className="fixed inset-x-0 top-0 z-[9999] bg-red-600 px-4 py-2 text-center text-xs font-bold text-white">
        {trial
          ? 'Tu prueba gratis de 7 días terminó: contrata un paquete para reactivar la cuenta. No se borró nada.'
          : manual
            ? 'La cuenta seleccionada está desactivada. Contacta a soporte para reactivarla.'
            : 'La cuenta seleccionada está suspendida por falta de pago. Contacta a soporte para reactivarla.'}
      </div>
    )
  }
  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm">
      <div className="mx-auto max-w-md rounded-2xl border border-red-200 bg-white p-8 text-center shadow-xl">
        <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600"><AlertTriangle size={24} /></span>
        <h2 className="text-lg font-extrabold text-gray-900">
          {trial ? 'Tu prueba gratis terminó' : manual ? 'Cuenta desactivada' : 'Cuenta suspendida por falta de pago'}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-gray-600">
          {trial
            ? 'Los 7 días de prueba gratis de esta cuenta terminaron. El asistente automático dejó de responder y no se pueden hacer cambios ni enviar mensajes hasta contratar un paquete. Tu información, contactos y conversaciones siguen guardados: al pagar, todo vuelve a funcionar como estaba.'
            : manual
              ? 'Esta cuenta está desactivada: el asistente automático dejó de responder y no se pueden hacer cambios ni enviar mensajes.'
              : 'El servicio de esta cuenta está suspendido: el asistente automático dejó de responder y no se pueden hacer cambios ni enviar mensajes hasta regularizar el pago.'}
        </p>
        {!trial && <p className="mt-2 text-sm text-gray-600">Para reactivarla, comunícate con soporte de ChatbotProIA.</p>}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {trial && <Link href="/planes" className="inline-block rounded-xl bg-[#FFD400] px-5 py-2.5 text-xs font-bold text-black hover:bg-[#E2B20F]">Ver paquetes y contratar</Link>}
          <Link href="/bots" className={`inline-block rounded-xl px-5 py-2.5 text-xs font-bold ${trial ? 'border border-gray-200 text-gray-700 hover:border-gray-300' : 'bg-[#FFD400] text-black hover:bg-[#E2B20F]'}`}>Cambiar de cuenta</Link>
        </div>
      </div>
    </div>
  )
}
