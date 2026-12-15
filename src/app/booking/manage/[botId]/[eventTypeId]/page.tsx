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

export default function ManageBookingPage() {
  const params = useParams()
  const botId = params.botId as string
  const eventTypeId = params.eventTypeId as string

  const [contactId, setContactId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [botName, setBotName] = useState('')
  const [booking, setBooking] = useState<BookingInfo | null>(null)
  const [timezone, setTimezone] = useState('America/Mexico_City')

  const [cancelling, setCancelling] = useState(false)
  const [rescheduling, setRescheduling] = useState(false)
  const [showReschedule, setShowReschedule] = useState(false)
  const [selectedDate, setSelectedDate] = useState('')
  const [slots, setSlots] = useState<string[]>([])
  const [slotsLoading, setSlotsLoading] = useState(false)
  const [selectedSlot, setSelectedSlot] = useState('')
  const [actionError, setActionError] = useState('')
  const [done, setDone] = useState<'cancelled' | 'rescheduled' | null>(null)
  const [confirmingCancel, setConfirmingCancel] = useState(false)
  const [closeUnavailable, setCloseUnavailable] = useState(false)

  const load = (cid: string) => {
    setLoading(true)
    setError('')
    fetch(`/api/booking/manage?botId=${botId}&eventTypeId=${eventTypeId}&contactId=${cid}`)
      .then(res => res.json())
      .then(data => {
        if (data.error) { setError(data.error); return }
        setBooking(data.booking)
        setBotName(data.botName)
        setTimezone(data.eventType?.timezone || 'America/Mexico_City')
      })
      .catch(() => setError('No se pudo cargar la reserva.'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    const search = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null
    const cid = search?.get('contact') || ''

    if (search?.get('action') === 'reschedule') setShowReschedule(true)
    setContactId(cid)
    if (!cid) { setError('Este enlace no está vinculado a ningún contacto.'); setLoading(false); return }
    load(cid)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botId, eventTypeId])

  const upcomingDays = (() => {
    const days: { key: string, label: string }[] = []
    const today = new Date()
    for (let i = 0; i < 21; i++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i)
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const label = d.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' })
      days.push({ key, label })
    }
    return days
  })()

  const [viewMonth, setViewMonth] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const validDayKeys = new Set(upcomingDays.map(d => d.key))
  const firstValidKey = upcomingDays[0]?.key
  const lastValidKey = upcomingDays[upcomingDays.length - 1]?.key
  const viewMonthKey = `${viewMonth.getFullYear()}-${String(viewMonth.getMonth() + 1).padStart(2, '0')}`
  const canGoPrevMonth = !!firstValidKey && viewMonthKey > firstValidKey.slice(0, 7)
  const canGoNextMonth = !!lastValidKey && viewMonthKey < lastValidKey.slice(0, 7)
  const todayKey = (() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })()
  const monthGrid = (() => {
    const year = viewMonth.getFullYear()
    const month = viewMonth.getMonth()
    const startOffset = (new Date(year, month, 1).getDay() + 6) % 7
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const cells: ({ key: string, day: number } | null)[] = []
    for (let i = 0; i < startOffset; i++) cells.push(null)
    for (let day = 1; day <= daysInMonth; day++) {
      cells.push({ key: `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`, day })
    }
    return cells
  })()

  const selectDay = (dayKey: string) => {
    setSelectedDate(dayKey)
    setSelectedSlot('')
    setSlots([])
    setSlotsLoading(true)
    fetch(`/api/booking/availability?botId=${botId}&eventTypeId=${eventTypeId}&date=${dayKey}${booking ? `&sessionDurationMinutes=${booking.duration_minutes}` : ''}`)
      .then(res => res.json())
      .then(data => setSlots(data.slots || []))
      .catch(() => setSlots([]))
      .finally(() => setSlotsLoading(false))
  }

  const handleCancel = () => {
    if (!booking) return
    setConfirmingCancel(true)
  }

  const doCancel = () => {
    if (!booking) return
    setConfirmingCancel(false)
    setCancelling(true)
    setActionError('')
    fetch('/api/booking/manage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookingId: booking.id, action: 'cancel' })
    })
      .then(async res => {
        const data = await res.json()
        if (!res.ok || data.error) throw new Error(data.error || 'No se pudo cancelar la reserva.')
        setDone('cancelled')
      })
      .catch(err => setActionError(err.message))
      .finally(() => setCancelling(false))
  }

  const handleReschedule = () => {
    if (!booking || !selectedSlot) return
    setRescheduling(true)
    setActionError('')
    fetch('/api/booking/manage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookingId: booking.id, action: 'reschedule', startISO: selectedSlot })
    })
      .then(async res => {
        const data = await res.json()
        if (!res.ok || data.error) throw new Error(data.error || 'No se pudo reagendar la reserva.')
        setDone('rescheduled')
        load(contactId)
        setShowReschedule(false)
      })
      .catch(err => setActionError(err.message))
      .finally(() => setRescheduling(false))
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-gray-400">Cargando…</div>
  }
  if (error || !booking) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="bg-white border border-gray-150 rounded-2xl shadow p-6 max-w-sm text-center">
          <p className="text-sm font-bold text-gray-800 mb-1">No se encontró tu reserva</p>
          <p className="text-xs text-gray-500">{error}</p>
        </div>
      </div>
    )
  }

  const startDate = new Date(booking.start_time)

  return (
    <div className="min-h-screen bg-[#f8f9fa] flex items-start justify-center p-4 py-10">
      <div className="bg-white border border-gray-150 rounded-2xl shadow-xl w-full max-w-sm overflow-hidden">
        <div className={`px-6 py-4 ${done === 'cancelled' ? 'bg-red-50 border-b border-red-100' : 'bg-emerald-50 border-b border-emerald-100'}`}>
          <p className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">{botName}</p>
          <p className={`text-xs font-bold mt-0.5 ${done === 'cancelled' ? 'text-red-600' : 'text-emerald-700'}`}>
            {done === 'cancelled' ? 'Reserva cancelada' : done === 'rescheduled' ? 'Reserva reagendada' : 'Tu próxima reserva'}
          </p>
        </div>
        <div className="p-6 space-y-3">
          <div>
            <p className="text-[10px] uppercase font-bold text-gray-400">Evento</p>
            <p className="text-sm font-bold text-gray-900">{booking.event_type_name}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase font-bold text-gray-400">Fecha y hora</p>
            <p className="text-sm text-gray-800">{startDate.toLocaleString('es-MX', { dateStyle: 'full', timeStyle: 'short', timeZone: timezone })}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase font-bold text-gray-400">A nombre de</p>
            <p className="text-sm text-gray-800">{booking.contact_name}</p>
          </div>

          {actionError && <p className="text-xs text-red-500">{actionError}</p>}

          {done !== 'cancelled' && !showReschedule && (
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setShowReschedule(true)}
                className="flex-1 py-2.5 border border-gray-200 text-gray-700 hover:bg-gray-50 font-bold text-xs rounded-xl transition-colors"
              >
                Reagendar
              </button>
              <button
                onClick={handleCancel}
                disabled={cancelling}
                className="flex-1 py-2.5 border border-red-200 text-red-500 hover:bg-red-50 font-bold text-xs rounded-xl transition-colors disabled:opacity-50"
              >
                {cancelling ? 'Cancelando…' : 'Cancelar'}
              </button>
            </div>
          )}

          {showReschedule && (
            <div className="pt-2 space-y-3 border-t border-gray-100 mt-3">
              <p className="text-[10px] uppercase font-bold text-gray-500">Elige un nuevo día</p>
              <div className="border border-gray-150 rounded-xl p-3">
                <div className="flex items-center justify-between mb-2">
                  <button
                    type="button"
                    disabled={!canGoPrevMonth}
                    onClick={() => setViewMonth(m => new Date(m.getFullYear(), m.getMonth() - 1, 1))}
                    className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-gray-50 transition-colors"
                  >
                    ‹
                  </button>
                  <p className="text-xs font-bold text-gray-800 capitalize">
                    {viewMonth.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' })}
                  </p>
                  <button
                    type="button"
                    disabled={!canGoNextMonth}
                    onClick={() => setViewMonth(m => new Date(m.getFullYear(), m.getMonth() + 1, 1))}
                    className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-gray-50 transition-colors"
                  >
                    ›
                  </button>
                </div>
                <div className="grid grid-cols-7 gap-y-1 text-center">
                  {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(w => (
                    <div key={w} className="text-[9px] font-bold text-gray-400 pb-1">{w}</div>
                  ))}
                  {monthGrid.map((cell, i) => {
                    if (!cell) return <div key={`blank-${i}`} />
                    const isValid = validDayKeys.has(cell.key)
                    const isToday = cell.key === todayKey
                    const isSelected = selectedDate === cell.key
                    return (
                      <button
                        key={cell.key}
                        type="button"
                        disabled={!isValid}
                        onClick={() => selectDay(cell.key)}
                        className={`w-8 h-8 mx-auto flex items-center justify-center rounded-full text-xs font-bold transition-colors ${
                          isSelected
                            ? 'bg-[#FFD400] text-black'
                            : isToday
                              ? 'border-2 border-[#FFD400] text-gray-800'
                              : isValid
                                ? 'text-gray-800 hover:bg-gray-100'
                                : 'text-gray-300 cursor-not-allowed'
                        }`}
                      >
                        {cell.day}
                      </button>
                    )
                  })}
                </div>
              </div>

              {selectedDate && (
                <div className="space-y-1.5">
                  <p className="text-[10px] uppercase font-bold text-gray-500">Horarios disponibles</p>
                  {slotsLoading && <p className="text-xs text-gray-400">Buscando horarios…</p>}
                  {!slotsLoading && slots.length === 0 && <p className="text-xs text-gray-400 italic">No hay horarios disponibles este día.</p>}
                  {!slotsLoading && slots.length > 0 && (
                    <div className="grid grid-cols-3 gap-1.5">
                      {slots.map(s => (
                        <button
                          key={s}
                          onClick={() => setSelectedSlot(s)}
                          className={`px-2 py-2 rounded-xl text-[11px] font-bold border transition-colors ${
                            selectedSlot === s ? 'bg-[#FFD400] border-[#FFD400] text-black' : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300'
                          }`}
                        >
                          {new Date(s).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', timeZone: timezone })}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => { setShowReschedule(false); setActionError('') }}
                  className="flex-1 py-2.5 border border-gray-200 text-gray-500 hover:bg-gray-50 font-bold text-xs rounded-xl transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleReschedule}
                  disabled={!selectedSlot || rescheduling}
                  className="flex-1 py-2.5 bg-[#FFD400] hover:bg-[#E2B20F] disabled:opacity-40 disabled:cursor-not-allowed text-black font-bold text-xs rounded-xl shadow transition-colors"
                >
                  {rescheduling ? 'Guardando…' : 'Confirmar nuevo horario'}
                </button>
              </div>
            </div>
          )}

          {done !== 'cancelled' && (
            !closeUnavailable ? (
              <button
                onClick={() => { window.close(); window.setTimeout(() => setCloseUnavailable(true), 400) }}
                className="w-full mt-2 py-2.5 border border-gray-200 text-gray-500 hover:bg-gray-50 font-bold text-xs rounded-xl transition-colors"
              >
                Cerrar ventana
              </button>
            ) : (
              <p className="text-center text-[11px] text-gray-400 mt-2">Ya puedes volver a WhatsApp o cerrar esta pestaña.</p>
            )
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
