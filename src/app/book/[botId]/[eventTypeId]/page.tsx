'use client'

import { useState, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { computeBookingDayCount } from '@/lib/calendarTools'

interface EventTypeInfo {
  id: string
  name: string
  description: string
  timezone: string
  location: { type: string, detail: string }
  restrictions: any
}

interface SessionInfo {
  id: string
  name: string
  durationMinutes: number
}

interface MissingField {
  key: string
  question: string
}

export default function PublicBookingPage() {
  const params = useParams()
  const router = useRouter()
  const botId = params.botId as string
  const eventTypeId = params.eventTypeId as string
  const [contactId, setContactId] = useState('')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [botName, setBotName] = useState('')
  const [eventType, setEventType] = useState<EventTypeInfo | null>(null)
  const [firstName, setFirstName] = useState<string | null>(null)

  const [sessions, setSessions] = useState<SessionInfo[]>([])
  const [selectedSession, setSelectedSession] = useState<SessionInfo | null>(null)

  const [sessionCufKey, setSessionCufKey] = useState<string | null>(null)

  const [showSessionPicker, setShowSessionPicker] = useState(false)

  const [missingFields, setMissingFields] = useState<MissingField[]>([])
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({})
  const [fieldsSubmitted, setFieldsSubmitted] = useState(false)

  const [selectedDate, setSelectedDate] = useState<string>('')
  const [slots, setSlots] = useState<string[]>([])
  const [slotsLoading, setSlotsLoading] = useState(false)
  const [selectedSlot, setSelectedSlot] = useState<string>('')
  const [confirming, setConfirming] = useState(false)
  const [bookError, setBookError] = useState('')

  useEffect(() => {
    const cid = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('contact') || '' : ''
    setContactId(cid)
    fetch(`/api/booking/event-type?botId=${botId}&eventTypeId=${eventTypeId}${cid ? `&contactId=${cid}` : ''}`)
      .then(res => res.json())
      .then(data => {
        if (data.error) { setError(data.error); return }
        setBotName(data.botName)
        setEventType(data.eventType)
        setFirstName(data.firstName)
        setSessions(data.sessions || [])
        if (data.resolvedSession) setSelectedSession(data.resolvedSession)
        setSessionCufKey(data.sessionCufKey || null)
        setMissingFields(data.missingFields || [])
      })
      .catch(() => setError('No se pudo cargar la información del evento.'))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botId, eventTypeId])

  const needsFieldsForm = missingFields.length > 0 && !fieldsSubmitted

  const needsSessionChoice = !needsFieldsForm && sessions.length > 0 && (!selectedSession || showSessionPicker)

  const changeSession = (s: SessionInfo) => {
    setSelectedSession(s)
    setShowSessionPicker(false)

    setSelectedDate('')
    setSlots([])
    setSelectedSlot('')
  }

  const upcomingDays = (() => {
    const dayCount = computeBookingDayCount(eventType?.restrictions)
    const days: { key: string, label: string }[] = []
    const today = new Date()
    for (let i = 0; i < dayCount; i++) {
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
    const durationParam = selectedSession ? `&sessionDurationMinutes=${selectedSession.durationMinutes}` : ''
    fetch(`/api/booking/availability?botId=${botId}&eventTypeId=${eventTypeId}&date=${dayKey}${durationParam}`)
      .then(res => res.json())
      .then(data => setSlots(data.slots || []))
      .catch(() => setSlots([]))
      .finally(() => setSlotsLoading(false))
  }

  const confirmBooking = () => {
    if (!selectedSlot) return
    setConfirming(true)
    setBookError('')
    fetch('/api/booking/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botId,
        eventTypeId,
        contactId: contactId || undefined,
        startISO: selectedSlot,
        sessionName: selectedSession?.name,
        sessionDurationMinutes: selectedSession?.durationMinutes,
        eventTypeNameOverride: eventType?.name,

        collectedFields: {
          ...fieldValues,
          ...(sessionCufKey && selectedSession ? { [sessionCufKey]: selectedSession.name } : {})
        }
      })
    })
      .then(async res => {
        const data = await res.json()
        if (!res.ok || data.error) throw new Error(data.error || 'No se pudo confirmar la reserva.')
        router.push(`/booking/${data.bookingId}`)
      })
      .catch(err => setBookError(err.message))
      .finally(() => setConfirming(false))
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-gray-400">Cargando…</div>
  }
  if (error || !eventType) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="bg-white border border-gray-150 rounded-2xl shadow p-6 max-w-sm text-center">
          <p className="text-sm font-bold text-gray-800 mb-1">No se pudo cargar la reserva</p>
          <p className="text-xs text-gray-500">{error || 'Evento no encontrado.'}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#f8f9fa] flex items-start justify-center p-4 py-10">
      <div className="bg-white border border-gray-150 rounded-2xl shadow-xl w-full max-w-md overflow-hidden">
        <div className="px-6 py-5 border-b border-gray-100">
          <p className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">{botName}</p>
          <h1 className="text-lg font-bold text-gray-900 mt-1">{eventType.name}</h1>
          {eventType.description && <p className="text-xs text-gray-500 mt-1">{eventType.description}</p>}
          {firstName && <p className="text-xs text-indigo-650 font-semibold mt-2">Hola {firstName}, elige un horario 👇</p>}
          {eventType.location?.type && (
            <p className="text-[10px] text-gray-400 mt-2">📍 {eventType.location.type}</p>
          )}
        </div>

        <div className="p-5 space-y-4">
          {needsFieldsForm && (
            <div className="space-y-2.5">
              {missingFields.map(f => (
                <div key={f.key} className="space-y-1">
                  <label className="text-[10px] uppercase font-bold text-gray-500">{f.question || `¿Cuál es tu ${f.key}?`}</label>
                  <input
                    type="text"
                    value={fieldValues[f.key] || ''}
                    onChange={(e) => setFieldValues(v => ({ ...v, [f.key]: e.target.value }))}
                    className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-gray-800 focus:outline-none focus:border-[#FFD400]"
                  />
                </div>
              ))}
              <button
                disabled={missingFields.some(f => !fieldValues[f.key]?.trim())}
                onClick={() => setFieldsSubmitted(true)}
                className="w-full py-3 bg-[#FFD400] hover:bg-[#E2B20F] disabled:opacity-40 disabled:cursor-not-allowed text-black font-bold text-sm rounded-xl shadow transition-colors"
              >
                Continuar
              </button>
            </div>
          )}

          {!needsFieldsForm && needsSessionChoice && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-[10px] uppercase font-bold text-gray-500">¿Qué sesión te interesa?</p>
                {showSessionPicker && (
                  <button
                    type="button"
                    onClick={() => setShowSessionPicker(false)}
                    disabled={!selectedSession}
                    className="text-[10px] font-bold text-gray-400 hover:text-gray-600 disabled:opacity-0"
                  >
                    Cancelar
                  </button>
                )}
              </div>
              <div className="space-y-1.5">
                {sessions.map(s => (
                  <button
                    key={s.id}
                    onClick={() => changeSession(s)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold border transition-colors text-left ${
                      selectedSession?.id === s.id ? 'border-[#FFD400] bg-[#FFF8DE] text-gray-900' : 'border-gray-200 bg-white text-gray-700 hover:border-[#FFD400]'
                    }`}
                  >
                    <span>{s.name}</span>
                    <span className="text-[10px] font-medium text-gray-400">{s.durationMinutes} min</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {!needsFieldsForm && !needsSessionChoice && selectedSession && sessions.length > 0 && (
            <div className="flex items-center justify-between bg-gray-50 border border-gray-150 rounded-xl px-3 py-2">
              <p className="text-xs font-bold text-gray-700">
                Sesión: {selectedSession.name} <span className="text-[10px] font-medium text-gray-400">· {selectedSession.durationMinutes} min</span>
              </p>
              <button
                type="button"
                onClick={() => setShowSessionPicker(true)}
                className="text-[10px] font-bold text-indigo-650 hover:text-indigo-800 shrink-0 ml-2"
              >
                Cambiar
              </button>
            </div>
          )}

          {!needsFieldsForm && !needsSessionChoice && (
            <div className="space-y-1.5">
              <p className="text-[10px] uppercase font-bold text-gray-500">Elige un día</p>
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
            </div>
          )}

          {!needsFieldsForm && !needsSessionChoice && selectedDate && (
            <div className="space-y-1.5">
              <p className="text-[10px] uppercase font-bold text-gray-500">Horarios disponibles</p>
              {slotsLoading && <p className="text-xs text-gray-400">Buscando horarios…</p>}
              {!slotsLoading && slots.length === 0 && (
                <p className="text-xs text-gray-400 italic">No hay horarios disponibles este día.</p>
              )}
              {!slotsLoading && slots.length > 0 && (
                <div className="grid grid-cols-3 gap-1.5">
                  {slots.map(s => (
                    <button
                      key={s}
                      onClick={() => setSelectedSlot(s)}
                      className={`py-2 rounded-lg text-xs font-bold border transition-colors ${
                        selectedSlot === s ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-gray-200 text-gray-700 hover:border-indigo-300'
                      }`}
                    >
                      {new Date(s).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', timeZone: eventType.timezone })}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {!needsFieldsForm && !needsSessionChoice && (
            <>
              {bookError && <p className="text-[10px] text-red-500 font-medium">{bookError}</p>}

              <button
                disabled={!selectedSlot || confirming}
                onClick={confirmBooking}
                className="w-full py-3 bg-[#FFD400] hover:bg-[#E2B20F] disabled:opacity-40 disabled:cursor-not-allowed text-black font-bold text-sm rounded-xl shadow transition-colors"
              >
                {confirming ? 'Reservando…' : 'Confirmar reserva'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
