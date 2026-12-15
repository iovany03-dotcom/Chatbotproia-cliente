'use client'

import { useState, useEffect } from 'react'
import { useParams } from 'next/navigation'

interface BookingInfo {
  id: string
  event_type_name: string
  contact_name: string
  start_time: string
  duration_minutes: number
  status: string
}

export default function ViewBookingPage() {
  const params = useParams()
  const bookingId = params.bookingId as string

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [booking, setBooking] = useState<BookingInfo | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [confirmingCancel, setConfirmingCancel] = useState(false)
  const [closeUnavailable, setCloseUnavailable] = useState(false)

  const load = () => {
    setLoading(true)
    fetch(`/api/booking/detail?bookingId=${bookingId}`)
      .then(res => res.json())
      .then(data => {
        if (data.error) { setError(data.error); return }
        setBooking(data.booking)
      })
      .catch(() => setError('No se pudo cargar la reserva.'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId])

  const handleCancel = () => setConfirmingCancel(true)

  const doCancel = () => {
    setConfirmingCancel(false)
    setCancelling(true)
    fetch('/api/booking/detail', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookingId })
    })
      .then(() => load())
      .finally(() => setCancelling(false))
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-gray-400">Cargando…</div>
  }
  if (error || !booking) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="bg-white border border-gray-150 rounded-2xl shadow p-6 max-w-sm text-center">
          <p className="text-sm font-bold text-gray-800 mb-1">Reserva no encontrada</p>
          <p className="text-xs text-gray-500">{error}</p>
        </div>
      </div>
    )
  }

  const startDate = new Date(booking.start_time)
  const isCancelled = booking.status === 'cancelled'

  return (
    <div className="min-h-screen bg-[#f8f9fa] flex items-center justify-center p-4">
      <div className="bg-white border border-gray-150 rounded-2xl shadow-xl w-full max-w-sm overflow-hidden">
        <div className={`px-6 py-4 ${isCancelled ? 'bg-red-50 border-b border-red-100' : 'bg-emerald-50 border-b border-emerald-100'}`}>
          <p className={`text-xs font-bold ${isCancelled ? 'text-red-600' : 'text-emerald-700'}`}>
            {isCancelled ? 'Reserva cancelada' : 'Reserva confirmada'}
          </p>
        </div>
        <div className="p-6 space-y-3">
          <div>
            <p className="text-[10px] uppercase font-bold text-gray-400">Evento</p>
            <p className="text-sm font-bold text-gray-900">{booking.event_type_name}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase font-bold text-gray-400">Fecha y hora</p>
            <p className="text-sm text-gray-800">{startDate.toLocaleString('es-MX', { dateStyle: 'full', timeStyle: 'short' })}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase font-bold text-gray-400">A nombre de</p>
            <p className="text-sm text-gray-800">{booking.contact_name}</p>
          </div>

          {!isCancelled && (
            <button
              onClick={handleCancel}
              disabled={cancelling}
              className="w-full mt-3 py-2.5 border border-red-200 text-red-500 hover:bg-red-50 font-bold text-xs rounded-xl transition-colors disabled:opacity-50"
            >
              {cancelling ? 'Cancelando…' : 'Cancelar reserva'}
            </button>
          )}

          {!closeUnavailable ? (
            <button
              onClick={() => { window.close(); window.setTimeout(() => setCloseUnavailable(true), 400) }}
              className="w-full mt-2 py-2.5 border border-gray-200 text-gray-500 hover:bg-gray-50 font-bold text-xs rounded-xl transition-colors"
            >
              Cerrar ventana
            </button>
          ) : (
            <p className="text-center text-[11px] text-gray-400 mt-2">Ya puedes volver a WhatsApp o cerrar esta pestaña.</p>
          )}
        </div>
      </div>

      {confirmingCancel && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-xs p-5 space-y-4">
            <p className="text-sm font-bold text-gray-900">¿Cancelar esta reserva?</p>
            <div className="flex gap-2">
              <button
                onClick={() => setConfirmingCancel(false)}
                className="flex-1 py-2.5 border border-gray-200 text-gray-600 hover:bg-gray-50 font-bold text-xs rounded-xl transition-colors"
              >
                No, volver
              </button>
              <button
                onClick={doCancel}
                className="flex-1 py-2.5 bg-red-500 hover:bg-red-600 text-white font-bold text-xs rounded-xl transition-colors"
              >
                Sí, cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
