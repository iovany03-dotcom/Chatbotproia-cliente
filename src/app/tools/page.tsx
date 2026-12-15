'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import {
  Facebook,
  Instagram,
  MessageSquare,
  Clock,
  Link2,
  Copy,
  Calendar,
  Webhook,
  Send,
  Megaphone,
  Zap,
  Award,
  FileText,
  X,
  ChevronRight,
  Plus,
  Trash,
  Play,
  Check,
  Info,
  Sparkles,
  Calculator
} from 'lucide-react'
import { useChatbotStore } from '@/lib/store'
import { BOOKING_REMINDER_PARAM_FIELD_LABELS, type BookingReminderParamField } from '@/lib/bookingReminderTypes'

const ALL_TIMEZONES: string[] = (() => {
  try {
    const list = (Intl as any).supportedValuesOf?.('timeZone')
    if (Array.isArray(list) && list.length > 0) return list
  } catch {}
  return [
    'America/Mexico_City', 'America/Bogota', 'America/Lima', 'America/Santiago', 'America/Buenos_Aires',
    'America/Caracas', 'America/La_Paz', 'America/Montevideo', 'America/Asuncion', 'America/Guayaquil',
    'America/Panama', 'America/San_Jose', 'America/Tegucigalpa', 'America/Managua', 'America/Guatemala',
    'America/El_Salvador', 'America/Santo_Domingo', 'America/Havana', 'America/New_York', 'America/Chicago',
    'America/Denver', 'America/Los_Angeles', 'Europe/Madrid', 'Europe/London', 'Europe/Paris', 'Europe/Berlin',
    'Europe/Rome', 'Europe/Lisbon', 'UTC'
  ]
})()

interface ToolItem {
  id: string
  title: string
  description: string
  icon: any
  category: 'social' | 'growth' | 'automation' | 'utility'
}

function CufAutocompleteInput({ value, onChange, cufs, placeholder, className, onKeyDown }: {
  value: string
  onChange: (next: string) => void
  cufs: { key: string; description?: string }[]
  placeholder?: string
  className?: string
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [filterText, setFilterText] = useState('')
  const [triggerIndex, setTriggerIndex] = useState(-1)

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value
    const cursor = e.target.selectionStart ?? val.length
    onChange(val)
    const lastBraceIndex = val.lastIndexOf('{', cursor - 1)
    if (lastBraceIndex !== -1 && !val.substring(lastBraceIndex, cursor).includes('}')) {
      setShowSuggestions(true)
      setFilterText(val.substring(lastBraceIndex + 1, cursor).replace('{', ''))
      setTriggerIndex(lastBraceIndex)
    } else {
      setShowSuggestions(false)
    }
  }

  const insertCuf = (cufKey: string) => {
    if (!inputRef.current) return
    const cursor = inputRef.current.selectionStart ?? value.length
    const beforeTrigger = value.substring(0, triggerIndex)
    const afterCursor = value.substring(cursor)
    const newVal = `${beforeTrigger}{{${cufKey}}}${afterCursor}`
    onChange(newVal)
    setShowSuggestions(false)
    setTimeout(() => {
      if (inputRef.current) {
        inputRef.current.focus()
        const newCursorPos = beforeTrigger.length + cufKey.length + 4
        inputRef.current.setSelectionRange(newCursorPos, newCursorPos)
      }
    }, 50)
  }

  const filteredSuggestions = cufs.filter(c => c.key.toLowerCase().includes(filterText.toLowerCase()))

  return (
    <div className="relative flex-1 min-w-0">
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={handleChange}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        className={className}
      />
      {showSuggestions && (
        <div className="absolute left-0 right-0 bg-white border border-gray-200 rounded-xl shadow-2xl p-2 z-[999] max-h-40 overflow-y-auto mt-1 select-none">
          <p className="text-[9px] uppercase font-bold text-gray-400 px-2 py-1 mb-1 border-b border-gray-150">Insertar Variable (CUF)</p>
          {filteredSuggestions.length === 0 ? (
            <p className="text-[10px] text-gray-300 italic px-2 py-1">No se encontraron variables.</p>
          ) : (
            filteredSuggestions.map(c => (
              <button
                key={c.key}
                type="button"
                onClick={() => insertCuf(c.key)}
                className="w-full text-left px-2 py-1.5 hover:bg-gray-100 rounded-lg text-[10px] font-semibold text-indigo-600 font-mono flex items-center justify-between transition-colors"
              >
                <span>{`{{${c.key}}}`}</span>
                {c.description && <span className="text-[8px] text-gray-400 font-sans font-normal max-w-[120px] truncate">{c.description}</span>}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}

export default function ToolsPage() {
  const router = useRouter()
  const { cufs, addCuf, bots, activeBotId, flows, updateBotSettings, sequences, loadSequences, saveSequence, deleteSequence, contacts } = useChatbotStore()
  const activeBot = bots.find(b => b.id === activeBotId) || bots.find(b => b.status === 'active') || bots[0]
  const myFlows = Object.values(flows || {}).filter((f: any) => f.bot_id === activeBot?.id)
  const eventTypes = activeBot?.settings?.bookingEventTypes || []
  const mySequences = (sequences || []).filter(s => s.bot_id === activeBot?.id)
  const availableTags = Array.from(new Set((contacts || []).filter(c => !c.bot_id || c.bot_id === activeBot?.id).flatMap(c => c.tags || [])))
  const [selectedToolId, setSelectedToolId] = useState<string | null>(null)

  const [webhookUrl, setWebhookUrl] = useState('https://api.tu-sistema.com/webhook')
  const [webhookEvents, setWebhookEvents] = useState<string[]>(['message_sent'])
  const [webhookStatus, setWebhookStatus] = useState<'idle' | 'sending' | 'success' | 'error'>('idle')

  const [bookingMinutes, setBookingMinutes] = useState('30')
  const [bookingDays, setBookingDays] = useState<string[]>(['mon', 'tue', 'wed', 'thu', 'fri'])

  const [bookingSubTab, setBookingSubTab] = useState<'calendarios' | 'reservas'>('calendarios')
  const [calendarConnections, setCalendarConnections] = useState<any[]>([])
  const [calendarConnectionsLoading, setCalendarConnectionsLoading] = useState(false)
  const [calendarBanner, setCalendarBanner] = useState<{ type: 'success' | 'error', text: string } | null>(null)
  const [bookingsList, setBookingsList] = useState<any[]>([])
  const [bookingsLoading, setBookingsLoading] = useState(false)
  const [cancelingBookingId, setCancelingBookingId] = useState<string | null>(null)
  const [editingEventTypeId, setEditingEventTypeId] = useState<string | null>(null)
  const [openAccordion, setOpenAccordion] = useState<string>('evento')
  const [openEventTypeMenuId, setOpenEventTypeMenuId] = useState<string | null>(null)
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null)
  const [copiedManageLinkId, setCopiedManageLinkId] = useState<string | null>(null)
  const [copiedGeneralLinkId, setCopiedGeneralLinkId] = useState<'cancel' | 'reschedule' | null>(null)

  const DAYS_OF_WEEK = [
    { id: 'sun', label: 'Domingo' },
    { id: 'mon', label: 'Lunes' },
    { id: 'tue', label: 'Martes' },
    { id: 'wed', label: 'Miércoles' },
    { id: 'thu', label: 'Jueves' },
    { id: 'fri', label: 'Viernes' },
    { id: 'sat', label: 'Sábado' }
  ]

  const [etName, setEtName] = useState('')
  const [etDescription, setEtDescription] = useState('')
  const [etTimezone, setEtTimezone] = useState('America/Mexico_City')
  const [etSchedule, setEtSchedule] = useState<Record<string, { enabled: boolean, ranges: { start: string, end: string }[] }>>(() => {
    const initial: Record<string, { enabled: boolean, ranges: { start: string, end: string }[] }> = {}
    DAYS_OF_WEEK.forEach(d => {
      initial[d.id] = { enabled: !['sun', 'sat'].includes(d.id), ranges: [{ start: '10:00', end: '18:00' }] }
    })
    return initial
  })
  const [scheduleDuplicateMenu, setScheduleDuplicateMenu] = useState<string | null>(null)
  const duplicateScheduleTo = (fromDay: string, toDay: string) => {
    setEtSchedule(prev => ({
      ...prev,
      [toDay]: { enabled: prev[fromDay]?.enabled ?? true, ranges: (prev[fromDay]?.ranges || []).map(r => ({ ...r })) }
    }))
    setScheduleDuplicateMenu(null)
  }
  const [etLocationType, setEtLocationType] = useState('Reunión en línea')
  const [etLocationDetail, setEtLocationDetail] = useState('')
  const [etConfirmationMessage, setEtConfirmationMessage] = useState('')
  const [etConfirmationFlowId, setEtConfirmationFlowId] = useState('')
  const [etCancellationFlowId, setEtCancellationFlowId] = useState('')

  const [etConfirmationPrompt, setEtConfirmationPrompt] = useState('')
  const [etCancellationPrompt, setEtCancellationPrompt] = useState('')
  const [etRescheduleFlowId, setEtRescheduleFlowId] = useState('')
  const [etReschedulePrompt, setEtReschedulePrompt] = useState('')
  const [etReminders, setEtReminders] = useState<{ id: string, kind?: 'flow' | 'template', flowId?: string, template?: { name: string; language: string; paramFields?: BookingReminderParamField[] }, amount: number, unit: string }[]>([])
  const [etNewReminderKind, setEtNewReminderKind] = useState<'flow' | 'template'>('flow')
  const [etNewReminderFlow, setEtNewReminderFlow] = useState('')
  const [etNewReminderAmount, setEtNewReminderAmount] = useState(1)
  const [etNewReminderUnit, setEtNewReminderUnit] = useState('horas antes')

  const [etNewReminderTemplateKey, setEtNewReminderTemplateKey] = useState('')
  const [etNewReminderTemplateParamFields, setEtNewReminderTemplateParamFields] = useState<BookingReminderParamField[]>([])
  const [reminderWaTemplates, setReminderWaTemplates] = useState<{ name: string; status: string; language: string; components: any[] }[]>([])
  const [reminderWaTemplatesLoading, setReminderWaTemplatesLoading] = useState(false)
  const [reminderWaTemplatesError, setReminderWaTemplatesError] = useState('')
  const selectedReminderTemplate = reminderWaTemplates.find(t => `${t.name}__${t.language}` === etNewReminderTemplateKey)
  const selectedReminderTemplateBody = selectedReminderTemplate?.components?.find((c: any) => c.type === 'BODY')?.text || ''
  const selectedReminderTemplateVarCount = new Set((selectedReminderTemplateBody.match(/\{\{\d+\}\}/g) || []) as string[]).size
  const [etDuration, setEtDuration] = useState('30')

  const [etSlotInterval, setEtSlotInterval] = useState('')
  const [etBufferAfter, setEtBufferAfter] = useState('Ninguno')
  const [etSchedulingHorizon, setEtSchedulingHorizon] = useState('Dentro de unos días en el futuro')
  const [etMaxBookingsPerUser, setEtMaxBookingsPerUser] = useState('Ilimitado')
  const [etRollingDays, setEtRollingDays] = useState(60)
  const [etMinNoticeDays, setEtMinNoticeDays] = useState(1)
  const [etDailyLimitEnabled, setEtDailyLimitEnabled] = useState('No')
  const [etMaxBookingsPerDay, setEtMaxBookingsPerDay] = useState(0)
  const [etAllowGroupMeeting, setEtAllowGroupMeeting] = useState('No')
  const [etCalendarConnectionId, setEtCalendarConnectionId] = useState('')

  const [etAiEnabled, setEtAiEnabled] = useState(false)
  const [etAiTriggerDescription, setEtAiTriggerDescription] = useState('')

  const [etAiCustomPrompt, setEtAiCustomPrompt] = useState('')

  const [etAiCollectFields, setEtAiCollectFields] = useState<{ key: string; question: string }[]>([])
  const [etAiCufSearch, setEtAiCufSearch] = useState('')

  const [etAiSessions, setEtAiSessions] = useState<{ id: string; name: string; durationMinutes: number }[]>([])
  const [etAiNewSessionName, setEtAiNewSessionName] = useState('')
  const [etAiNewSessionDuration, setEtAiNewSessionDuration] = useState(30)

  const [etAiSessionCufKey, setEtAiSessionCufKey] = useState('')

  const fetchCalendarConnections = async () => {
    if (!activeBot) return
    setCalendarConnectionsLoading(true)
    try {
      const res = await fetch(`/api/google-calendar/connections?botId=${activeBot.id}`)
      const data = await res.json()
      setCalendarConnections(data.connections || [])
    } catch {
      // ignore — table shows empty state
    }
    setCalendarConnectionsLoading(false)
  }

  const fetchBookings = async () => {
    if (!activeBot) return
    setBookingsLoading(true)
    try {
      const res = await fetch(`/api/booking/list?botId=${activeBot.id}`)
      const data = await res.json()
      setBookingsList(data.bookings || [])
    } catch {
      // ignore — table shows empty state
    }
    setBookingsLoading(false)
  }

  const handleCancelBooking = async (bookingId: string) => {
    if (!confirm('¿Cancelar esta reserva? Se cancelará también el evento en Google Calendar.')) return
    setCancelingBookingId(bookingId)
    try {
      await fetch('/api/booking/detail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId })
      })
      await fetchBookings()
    } catch {
      setCalendarBanner({ type: 'error', text: 'No se pudo cancelar la reserva.' })
    }
    setCancelingBookingId(null)
  }

  useEffect(() => {
    if (selectedToolId === 'booking' && activeBot) {
      fetchCalendarConnections()
    }
    if (selectedToolId === 'sequences' && activeBot) {
      loadSequences(activeBot.id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedToolId, activeBot?.id])

  useEffect(() => {
    if (etNewReminderKind !== 'template' || !activeBot) return
    setReminderWaTemplatesLoading(true)
    setReminderWaTemplatesError('')
    fetch(`/api/whatsapp/templates?botId=${activeBot.id}`)
      .then(res => res.json())
      .then(data => {
        if (data.error) throw new Error(data.error)
        setReminderWaTemplates(data.templates || [])
      })
      .catch(err => setReminderWaTemplatesError(err.message || 'No se pudieron cargar las plantillas de Meta.'))
      .finally(() => setReminderWaTemplatesLoading(false))
  }, [etNewReminderKind, activeBot?.id])

  useEffect(() => {
    if (selectedToolId === 'booking' && bookingSubTab === 'reservas' && activeBot) {
      fetchBookings()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedToolId, bookingSubTab, activeBot?.id])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const connected = params.get('calendar_connected')
    const error = params.get('calendar_error')
    if (connected) {
      setSelectedToolId('booking')
      setCalendarBanner({ type: 'success', text: 'Cuenta de Google Calendar conectada con éxito.' })
      window.history.replaceState({}, '', '/tools')
    } else if (error) {
      setSelectedToolId('booking')
      setCalendarBanner({ type: 'error', text: decodeURIComponent(error) })
      window.history.replaceState({}, '', '/tools')
    }
  }, [])

  const handleDisconnectCalendar = async (id: string) => {
    if (!confirm('¿Desconectar esta cuenta de Google Calendar?')) return
    await fetch(`/api/google-calendar/connections?id=${id}`, { method: 'DELETE' })
    fetchCalendarConnections()
  }

  const saveEventTypes = (list: any[]) => {
    if (!activeBot) return
    updateBotSettings(activeBot.id, { ...activeBot.settings, bookingEventTypes: list })
  }

  const resetEventTypeForm = () => {
    setEtName('')
    setEtDescription('')
    setEtTimezone('America/Mexico_City')
    const initial: Record<string, { enabled: boolean, ranges: { start: string, end: string }[] }> = {}
    DAYS_OF_WEEK.forEach(d => {
      initial[d.id] = { enabled: !['sun', 'sat'].includes(d.id), ranges: [{ start: '10:00', end: '18:00' }] }
    })
    setEtSchedule(initial)
    setEtLocationType('Reunión en línea')
    setEtLocationDetail('')
    setEtConfirmationMessage('')
    setEtConfirmationFlowId('')
    setEtCancellationFlowId('')
    setEtConfirmationPrompt('')
    setEtCancellationPrompt('')
    setEtRescheduleFlowId('')
    setEtReschedulePrompt('')
    setEtReminders([])
    setEtNewReminderKind('flow')
    setEtNewReminderFlow('')
    setEtNewReminderAmount(1)
    setEtNewReminderUnit('horas antes')
    setEtNewReminderTemplateKey('')
    setEtNewReminderTemplateParamFields([])
    setEtDuration('30')
    setEtSlotInterval('')
    setEtBufferAfter('Ninguno')
    setEtSchedulingHorizon('Dentro de unos días en el futuro')
    setEtMaxBookingsPerUser('Ilimitado')
    setEtRollingDays(60)
    setEtMinNoticeDays(1)
    setEtDailyLimitEnabled('No')
    setEtMaxBookingsPerDay(0)
    setEtAllowGroupMeeting('No')
    setEtCalendarConnectionId('')
    setEtAiEnabled(false)
    setEtAiTriggerDescription('')
    setEtAiCustomPrompt('')
    setEtAiCollectFields([])
    setEtAiCufSearch('')
    setEtAiSessions([])
    setEtAiNewSessionName('')
    setEtAiNewSessionDuration(30)
    setEtAiSessionCufKey('')
    setOpenAccordion('evento')
  }

  const openNewEventType = () => {
    resetEventTypeForm()
    setEditingEventTypeId('new')
  }

  const openEditEventType = (et: any) => {
    setEtName(et.name || '')
    setEtDescription(et.description || '')
    setEtTimezone(et.timezone || 'America/Mexico_City')
    setEtSchedule(et.schedule || {})
    setEtLocationType(et.location?.type || 'Reunión en línea')
    setEtLocationDetail(et.location?.detail || '')
    setEtConfirmationMessage(et.notifications?.confirmationMessage || '')
    setEtConfirmationFlowId(et.notifications?.confirmationFlowId || '')
    setEtCancellationFlowId(et.notifications?.cancellationFlowId || '')
    setEtConfirmationPrompt(et.notifications?.confirmationPrompt || '')
    setEtCancellationPrompt(et.notifications?.cancellationPrompt || '')
    setEtRescheduleFlowId(et.notifications?.rescheduleFlowId || '')
    setEtReschedulePrompt(et.notifications?.reschedulePrompt || '')
    setEtReminders(et.notifications?.reminders || [])
    setEtNewReminderKind('flow')
    setEtNewReminderFlow('')
    setEtNewReminderAmount(1)
    setEtNewReminderUnit('horas antes')
    setEtNewReminderTemplateKey('')
    setEtNewReminderTemplateParamFields([])
    setEtDuration(et.restrictions?.duration ?? '30')
    setEtSlotInterval(et.restrictions?.slotIntervalMinutes ?? '')
    setEtBufferAfter(et.restrictions?.bufferAfter ?? 'Ninguno')
    setEtSchedulingHorizon(et.restrictions?.schedulingHorizon ?? 'Dentro de unos días en el futuro')
    setEtMaxBookingsPerUser(et.restrictions?.maxBookingsPerUser ?? 'Ilimitado')
    setEtRollingDays(et.restrictions?.rollingDays ?? 60)
    setEtMinNoticeDays(et.restrictions?.minNoticeDays ?? 1)
    setEtDailyLimitEnabled(et.restrictions?.dailyLimitEnabled ?? 'No')
    setEtMaxBookingsPerDay(et.restrictions?.maxBookingsPerDay ?? 0)
    setEtAllowGroupMeeting(et.restrictions?.allowGroupMeeting ?? 'No')
    setEtCalendarConnectionId(et.calendarConnectionId || '')
    setEtAiEnabled(et.ai?.enabled === true)
    setEtAiTriggerDescription(et.ai?.triggerDescription || '')
    setEtAiCustomPrompt(et.ai?.customPrompt || '')

    const rawFields = Array.isArray(et.ai?.collectFields) ? et.ai.collectFields : []
    setEtAiCollectFields(rawFields.map((f: any) => typeof f === 'string' ? { key: f, question: '' } : { key: f.key, question: f.question || '' }))
    setEtAiCufSearch('')
    setEtAiSessions(Array.isArray(et.ai?.sessions) ? et.ai.sessions : [])
    setEtAiNewSessionName('')
    setEtAiNewSessionDuration(30)
    setEtAiSessionCufKey(et.ai?.sessionCufKey || '')
    setOpenAccordion('evento')
    setEditingEventTypeId(et.id)
  }

  const saveEventType = () => {
    if (!etName.trim()) return
    const existingEt = eventTypes.find((e: any) => e.id === editingEventTypeId)
    const payload = {
      id: editingEventTypeId === 'new' ? 'evt-' + Date.now() : editingEventTypeId,
      active: existingEt?.active !== false,
      name: etName.trim(),
      description: etDescription,
      timezone: etTimezone,
      schedule: etSchedule,
      location: { type: etLocationType, detail: etLocationDetail },
      notifications: {
        confirmationMessage: etConfirmationMessage,
        confirmationFlowId: etConfirmationFlowId,
        cancellationFlowId: etCancellationFlowId,
        confirmationPrompt: etConfirmationPrompt,
        cancellationPrompt: etCancellationPrompt,
        rescheduleFlowId: etRescheduleFlowId,
        reschedulePrompt: etReschedulePrompt,
        reminders: etReminders
      },
      restrictions: {
        duration: etDuration,
        slotIntervalMinutes: etSlotInterval,
        bufferAfter: etBufferAfter,
        schedulingHorizon: etSchedulingHorizon,
        maxBookingsPerUser: etMaxBookingsPerUser,
        rollingDays: etRollingDays,
        minNoticeDays: etMinNoticeDays,
        dailyLimitEnabled: etDailyLimitEnabled,
        maxBookingsPerDay: etMaxBookingsPerDay,
        allowGroupMeeting: etAllowGroupMeeting
      },
      calendarConnectionId: etCalendarConnectionId,
      ai: {
        enabled: etAiEnabled,
        triggerDescription: etAiTriggerDescription,
        customPrompt: etAiCustomPrompt,
        collectFields: etAiCollectFields,
        sessions: etAiSessions,
        sessionCufKey: etAiSessionCufKey
      }
    }
    const exists = eventTypes.some((e: any) => e.id === payload.id)
    const newList = exists
      ? eventTypes.map((e: any) => (e.id === payload.id ? payload : e))
      : [...eventTypes, payload]
    saveEventTypes(newList)
    setEditingEventTypeId(null)
  }

  const toggleAiCollectField = (key: string, checked: boolean) => {
    setEtAiCollectFields(prev => checked
      ? [...prev, { key, question: '' }]
      : prev.filter(f => f.key !== key))
  }

  const updateAiCollectFieldQuestion = (key: string, question: string) => {
    setEtAiCollectFields(prev => prev.map(f => f.key === key ? { ...f, question } : f))
  }

  const addAiSession = () => {
    const name = etAiNewSessionName.trim()
    if (!name || etAiNewSessionDuration <= 0) return
    setEtAiSessions(prev => [...prev, { id: 'ses-' + Date.now(), name, durationMinutes: etAiNewSessionDuration }])
    setEtAiNewSessionName('')
    setEtAiNewSessionDuration(30)
  }

  const removeAiSession = (id: string) => {
    setEtAiSessions(prev => prev.filter(s => s.id !== id))
  }

  const updateAiSession = (id: string, patch: Partial<{ name: string; durationMinutes: number }>) => {
    setEtAiSessions(prev => prev.map(s => s.id === id ? { ...s, ...patch } : s))
  }

  const deleteEventType = (id: string) => {
    if (!confirm('¿Eliminar este tipo de evento?')) return
    saveEventTypes(eventTypes.filter((e: any) => e.id !== id))
    setOpenEventTypeMenuId(null)
  }

  const toggleEventTypeActive = (id: string) => {
    saveEventTypes(eventTypes.map((e: any) => (e.id === id ? { ...e, active: e.active === false ? true : false } : e)))
  }

  const duplicateEventType = (et: any) => {
    const copy = { ...et, id: 'evt-' + Date.now(), name: `${et.name} (copia)` }
    saveEventTypes([...eventTypes, copy])
    setOpenEventTypeMenuId(null)
  }

  const copyEventTypeLink = (et: any) => {
    if (!activeBot) return
    const link = `${window.location.origin}/book/${activeBot.id}/${et.id}`
    navigator.clipboard.writeText(link).catch(() => {})
    setCopiedLinkId(et.id)
    setTimeout(() => setCopiedLinkId(null), 2000)
    setOpenEventTypeMenuId(null)
  }

  const copyEventTypeManageLink = (et: any, action: 'cancel' | 'reschedule') => {
    if (!activeBot) return
    const link = `${window.location.origin}/booking/manage/${activeBot.id}/${et.id}${action === 'reschedule' ? '?action=reschedule' : ''}`
    navigator.clipboard.writeText(link).catch(() => {})
    setCopiedManageLinkId(`${et.id}-${action}`)
    setTimeout(() => setCopiedManageLinkId(null), 2000)
    setOpenEventTypeMenuId(null)
  }

  const copyGeneralManageLink = (action: 'cancel' | 'reschedule') => {
    if (!activeBot) return
    const link = `${window.location.origin}/booking/manage/${activeBot.id}${action === 'reschedule' ? '?action=reschedule' : ''}`
    navigator.clipboard.writeText(link).catch(() => {})
    setCopiedGeneralLinkId(action)
    setTimeout(() => setCopiedGeneralLinkId(null), 2000)
  }

  const addReminder = () => {
    if (etNewReminderKind === 'template') {
      if (!etNewReminderTemplateKey) return
      const [name, language] = etNewReminderTemplateKey.split('__')
      setEtReminders([...etReminders, {
        id: 'rem-' + Date.now(),
        kind: 'template',
        template: { name, language, paramFields: etNewReminderTemplateParamFields },
        amount: etNewReminderAmount,
        unit: etNewReminderUnit
      }])
    } else {
      if (!etNewReminderFlow) return
      setEtReminders([...etReminders, {
        id: 'rem-' + Date.now(),
        kind: 'flow',
        flowId: etNewReminderFlow,
        amount: etNewReminderAmount,
        unit: etNewReminderUnit
      }])
    }
    setEtNewReminderFlow('')
    setEtNewReminderTemplateKey('')
    setEtNewReminderTemplateParamFields([])
    setEtNewReminderAmount(1)
    setEtNewReminderUnit('horas antes')
  }

  const removeReminder = (id: string) => {
    setEtReminders(etReminders.filter(r => r.id !== id))
  }

  const formatReminderLabel = (r: { kind?: 'flow' | 'template', flowId?: string, template?: { name: string }, amount: number, unit: string }) => {
    const { amount, unit } = r
    const when = amount === 1
      ? (unit === 'horas antes' ? 'una hora antes' : unit === 'días antes' ? 'un día antes' : '1 minuto antes')
      : `${amount} ${unit}`
    const via = r.kind === 'template'
      ? `plantilla "${r.template?.name || '?'}"`
      : 'flujo'
    return `Enviar ${via} - ${when}.`
  }

  const [entryPointRef, setEntryPointRef] = useState('campana_verano_2026')

  const [commentPost, setCommentPost] = useState('Publicación de Lanzamiento')
  const [commentKeyword, setCommentKeyword] = useState('info')
  const [commentReply, setCommentReply] = useState('¡Hola! Te hemos enviado toda la información detallada por mensaje privado. 📩✨')

  const [editingSequenceId, setEditingSequenceId] = useState<string | null>(null)
  const [seqName, setSeqName] = useState('')
  const [seqActive, setSeqActive] = useState(true)
  const [seqTriggerType, setSeqTriggerType] = useState<'tag' | 'action'>('tag')
  const [seqTriggerTag, setSeqTriggerTag] = useState('')
  const [seqSteps, setSeqSteps] = useState<{ id: string; delay: string; message: string }[]>([])
  const [newStepDelay, setNewStepDelay] = useState('después de 1 hora')
  const [newStepMsg, setNewStepMsg] = useState('')
  const [seqSaving, setSeqSaving] = useState(false)

  const [triggers, setTriggers] = useState([
    { id: 't1', event: 'Usuario inicia conversación', action: 'Añadir Etiqueta: Nuevo Lead' }
  ])
  const [newEvent, setNewEvent] = useState('Usuario inicia conversación')
  const [newActionType, setNewActionType] = useState('Añadir Etiqueta: Nuevo Lead')

  const tools: ToolItem[] = [
    { id: 'lead_ads', title: 'Automatización de Anuncios de Leads', description: 'Vende más y consigue mejores clientes calificando automáticamente tus leads de Facebook o Instagram en WhatsApp.', icon: Megaphone, category: 'growth' },
    { id: 'triggers', title: 'Desencadenadores y acciones', description: 'Utiliza disparadores para automatizar tareas cuando ocurran algunos eventos dentro de tu bot.', icon: Zap, category: 'automation' },
    { id: 'sequences', title: 'Secuencias de Mensajes', description: 'Envíe una serie de mensajes a sus contactos a lo largo del tiempo para generar compromiso y guiarlos a través del embudo de ventas.', icon: Clock, category: 'automation' },
    { id: 'entry_points', title: 'Enlaces de punto de entrada', description: 'Comparta su bot en sitios web, plataformas de redes sociales u otras aplicaciones de mensajería como un punto de entrada para que los usuarios inicien una conversación.', icon: Link2, category: 'growth' },
    { id: 'templates', title: 'Plantillas', description: 'Las plantillas le permiten copiar rápidamente flujos y otro contenido a otras cuentas.', icon: Copy, category: 'utility' },
    { id: 'booking', title: 'Gestor de reservas', description: 'Deja que tus contactos reserven fácilmente una cita contigo.', icon: Calendar, category: 'utility' },
    { id: 'cotizador', title: 'Cotizador', description: 'Captura los elementos que cotizas y su precio. La IA los detecta en la foto que manda el cliente (o en lo que describa) y arma la cotización con el total real.', icon: Calculator, category: 'utility' },
    { id: 'propuesta_pdf', title: 'Propuesta PDF', description: 'Diseña una plantilla de propuesta con los datos de cliente/evento que quieras incluir. Un asesor o la propia IA la llenan y la mandan como PDF real.', icon: FileText, category: 'utility' },
    { id: 'webhooks', title: 'Webhooks', description: 'Notificar a su sistema cuando algunos eventos ocurren dentro de su bot. Puedes usar webhooks para transferir datos a tu sistema.', icon: Webhook, category: 'automation' }
  ]

  const handleTestWebhook = () => {
    setWebhookStatus('sending')
    setTimeout(() => {
      setWebhookStatus('success')
      setTimeout(() => setWebhookStatus('idle'), 3000)
    }, 1200)
  }

  const resetSequenceForm = () => {
    setSeqName('')
    setSeqActive(true)
    setSeqTriggerType('tag')
    setSeqTriggerTag('')
    setSeqSteps([])
    setNewStepDelay('después de 1 hora')
    setNewStepMsg('')
  }

  const openNewSequence = () => {
    resetSequenceForm()
    setEditingSequenceId('new')
  }

  const openEditSequence = (seq: any) => {
    setSeqName(seq.name || '')
    setSeqActive(seq.active !== false)
    setSeqTriggerType(seq.trigger_type || 'tag')
    setSeqTriggerTag(seq.trigger_tag || '')
    setSeqSteps(seq.steps || [])
    setEditingSequenceId(seq.id)
  }

  const handleAddSequenceStep = () => {
    if (!newStepMsg.trim()) return
    setSeqSteps([...seqSteps, {
      id: 'step-' + Math.random().toString(36).substring(2, 7),
      delay: newStepDelay,
      message: newStepMsg.trim()
    }])
    setNewStepMsg('')
  }

  const handleDeleteSequenceStep = (stepId: string) => {
    setSeqSteps(seqSteps.filter(s => s.id !== stepId))
  }

  const handleSaveSequence = async () => {
    if (!activeBot || !seqName.trim() || seqSteps.length === 0) return
    setSeqSaving(true)
    await saveSequence({
      ...(editingSequenceId && editingSequenceId !== 'new' ? { id: editingSequenceId } : {}),
      bot_id: activeBot.id,
      name: seqName.trim(),
      active: seqActive,
      trigger_type: seqTriggerType,
      trigger_tag: seqTriggerType === 'tag' ? seqTriggerTag : null,
      steps: seqSteps
    })
    setSeqSaving(false)
    setEditingSequenceId(null)
  }

  const handleDeleteSequence = (id: string) => {
    if (!confirm('¿Eliminar esta secuencia? Los contactos ya inscritos dejarán de recibir los mensajes pendientes.')) return
    deleteSequence(id)
  }

  const handleToggleSequenceActive = (seq: any) => {
    saveSequence({ ...seq, active: !seq.active })
  }

  const handleAddTrigger = () => {
    setTriggers([...triggers, {
      id: 'trig-' + Math.random().toString(36).substring(2, 7),
      event: newEvent,
      action: newActionType
    }])
  }

  const handleDeleteTrigger = (triggerId: string) => {
    setTriggers(triggers.filter(t => t.id !== triggerId))
  }

  const currentTool = tools.find(t => t.id === selectedToolId)

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Sidebar />
      <Header />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-4 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)] relative z-10">

        <div className="absolute top-0 right-1/4 w-[500px] h-[300px] bg-indigo-50/20 rounded-full blur-[120px] pointer-events-none" />

        <div className="space-y-6 select-none">

          <div>
            <h1 className="text-2xl font-extrabold tracking-tight bg-gradient-to-r text-gray-900">
              Herramientas de Crecimiento
            </h1>
            <p className="text-gray-400 text-[10px] mt-1 font-medium">
              Configura puntos de entrada, integraciones con redes sociales, códigos QR, reservas, automatizaciones de comentarios y más.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {tools.map((tool) => {
              const IconComp = tool.icon
              return (
                <div
                  key={tool.id}

                  onClick={() => tool.id === 'cotizador' ? router.push('/cotizador') : tool.id === 'propuesta_pdf' ? router.push('/propuesta-pdf') : setSelectedToolId(tool.id)}
                  className="bg-white border border-gray-150 hover:border-indigo-500/30 hover:bg-[#fcfcfd] rounded-2xl p-6 flex flex-col items-center text-center cursor-pointer transition-all duration-200 hover:-translate-y-1 shadow-lg group relative overflow-hidden"
                >

                  <div className="w-14 h-14 rounded-full bg-[#FFD400] flex items-center justify-center mb-4 shadow-md group-hover:scale-105 transition-transform duration-200">
                    <IconComp size={22} className="text-[#0c0c14]" strokeWidth={2.5} />
                  </div>

                  <h3 className="text-sm font-bold text-gray-900 group-hover:text-indigo-650 transition-colors line-clamp-1 mb-2">
                    {tool.title}
                  </h3>

                  <p className="text-gray-400 text-[11px] leading-relaxed line-clamp-3">
                    {tool.description}
                  </p>

                  <div className="absolute bottom-3 right-4 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                    <ChevronRight size={14} className="text-indigo-650" />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </main>

      {selectedToolId && currentTool && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-[2px] z-[9999] flex justify-end transition-opacity duration-300">
          <div className="fixed inset-0" onClick={() => setSelectedToolId(null)} />

          <div className="bg-white w-[460px] h-full flex flex-col shadow-2xl border-l border-gray-150 relative z-50 text-gray-850 animate-slide-left font-sans">

            <div className="flex justify-between items-center px-6 py-5 border-b border-gray-150 bg-white select-none">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-[#FFD400] flex items-center justify-center shadow-inner">
                  {(() => {
                    const IconC = currentTool.icon
                    return <IconC size={14} className="text-[#0c0c14]" strokeWidth={2.5} />
                  })()}
                </div>
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-650">Herramienta</h3>
                  <p className="text-sm font-bold text-gray-900 max-w-[280px] truncate">{currentTool.title}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedToolId(null)}
                className="text-gray-400 hover:text-gray-800 transition-colors p-1.5 rounded-lg hover:bg-gray-100"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs text-gray-800">

              <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-3.5 flex items-start gap-2.5">
                <Info size={14} className="text-indigo-650 shrink-0 mt-0.5" />
                <p className="text-gray-650 text-[10px] leading-normal">
                  Esta es una interfaz interactiva de configuración para <strong>{currentTool.title}</strong>. Ajusta los parámetros de abajo para simular y validar su funcionamiento.
                </p>
              </div>

              {selectedToolId === 'webhooks' && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] uppercase font-bold text-gray-500">Dirección URL del Webhook</label>
                    <input
                      type="url"
                      value={webhookUrl}
                      onChange={(e) => setWebhookUrl(e.target.value)}
                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500 font-mono"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] uppercase font-bold text-gray-500">Eventos de Disparo</label>
                    <div className="space-y-2 bg-[#f8f9fa] border border-gray-150 rounded-xl p-3">
                      {[
                        { id: 'message_sent', label: 'Mensaje enviado por el contacto' },
                        { id: 'tag_added', label: 'Etiqueta añadida al contacto' },
                        { id: 'order_completed', label: 'Compra/Orden de e-commerce completada' }
                      ].map(ev => (
                        <label key={ev.id} className="flex items-center gap-2 cursor-pointer text-gray-750 hover:text-gray-900 font-medium">
                          <input
                            type="checkbox"
                            checked={webhookEvents.includes(ev.id)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setWebhookEvents([...webhookEvents, ev.id])
                              } else {
                                setWebhookEvents(webhookEvents.filter(x => x !== ev.id))
                              }
                            }}
                            className="rounded bg-white border-gray-300 text-indigo-600 focus:ring-0 cursor-pointer"
                          />
                          <span>{ev.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <button
                    onClick={handleTestWebhook}
                    disabled={webhookStatus === 'sending'}
                    className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-600/50 text-white font-bold rounded-xl flex items-center justify-center gap-2 transition-all shadow-lg"
                  >
                    {webhookStatus === 'sending' ? (
                      <>
                        <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        Enviando Test...
                      </>
                    ) : (
                      <>
                        <Send size={13} />
                        Enviar Test Payload
                      </>
                    )}
                  </button>

                  {webhookStatus === 'success' && (
                    <div className="p-3 bg-emerald-50 border border-emerald-100 text-emerald-600 text-[10px] rounded-xl flex items-center gap-2 animate-pulse">
                      <Check size={14} />
                      <span>¡Payload enviado con éxito! Recibido con código 200 (OK).</span>
                    </div>
                  )}
                </div>
              )}

              {selectedToolId === 'booking' && (
                <div className="space-y-4 -mt-1">

                  <div className="flex items-center gap-1 bg-[#f8f9fa] border border-gray-150 rounded-xl p-1">
                    {(['calendarios', 'reservas'] as const).map(t => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => { setBookingSubTab(t); setEditingEventTypeId(null) }}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-bold capitalize transition-all ${
                          bookingSubTab === t ? 'bg-white text-indigo-650 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>

                  {calendarBanner && (
                    <div className={`rounded-xl p-3 text-[10px] font-semibold flex items-start justify-between gap-2 ${
                      calendarBanner.type === 'success' ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' : 'bg-red-50 text-red-600 border border-red-100'
                    }`}>
                      <span>{calendarBanner.text}</span>
                      <button onClick={() => setCalendarBanner(null)} className="shrink-0"><X size={12} /></button>
                    </div>
                  )}

                  {bookingSubTab === 'reservas' && (
                    <div className="space-y-2">
                      {bookingsLoading ? (
                        <div className="text-center py-16 text-gray-400 text-xs italic">Cargando reservas...</div>
                      ) : bookingsList.length === 0 ? (
                        <div className="text-center py-16 text-gray-400 text-xs italic">Aún no hay reservas registradas.</div>
                      ) : (
                        bookingsList.map((b: any) => {
                          const start = new Date(b.start_time)
                          const fecha = start.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })
                          const hora = start.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: true })
                          const cancelled = b.status === 'cancelled'
                          return (
                            <div key={b.id} className={`flex items-center justify-between gap-3 border rounded-xl px-3 py-2.5 ${cancelled ? 'border-gray-150 bg-gray-50' : 'border-gray-150 bg-white'}`}>
                              <div className="min-w-0">
                                <p className={`text-xs font-bold truncate ${cancelled ? 'text-gray-400 line-through' : 'text-gray-800'}`}>{b.event_type_name || 'Cita'}</p>
                                <p className="text-[10.5px] text-gray-500 truncate">{b.contact_name || 'Invitado'}{b.contact_phone ? ` · ${b.contact_phone}` : ''}</p>
                                <p className="text-[10.5px] text-gray-400">{fecha} · {hora} ({b.duration_minutes} min)</p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className={`text-[9px] font-bold uppercase px-2 py-1 rounded-full ${cancelled ? 'bg-gray-150 text-gray-500' : 'bg-emerald-50 text-emerald-700'}`}>
                                  {cancelled ? 'Cancelada' : 'Confirmada'}
                                </span>
                                {!cancelled && (
                                  <button
                                    onClick={() => handleCancelBooking(b.id)}
                                    disabled={cancelingBookingId === b.id}
                                    className="text-[10px] font-semibold text-red-500 hover:text-red-700 disabled:opacity-50"
                                  >
                                    {cancelingBookingId === b.id ? 'Cancelando...' : 'Cancelar'}
                                  </button>
                                )}
                              </div>
                            </div>
                          )
                        })
                      )}
                    </div>
                  )}

                  {bookingSubTab === 'calendarios' && !editingEventTypeId && (
                    <div className="space-y-5">

                      <div className="space-y-2">
                        <p className="text-xs font-bold text-gray-800">Calendarios externos</p>
                        <div className="border border-gray-150 rounded-xl overflow-hidden">
                          <table className="w-full text-[10px]">
                            <thead>
                              <tr className="bg-[#f8f9fa] text-gray-500 uppercase">
                                <th className="text-left font-bold px-2.5 py-2">Email</th>
                                <th className="text-left font-bold px-2.5 py-2">ID</th>
                                <th className="text-right font-bold px-2.5 py-2">Conectado</th>
                              </tr>
                            </thead>
                            <tbody>
                              {calendarConnectionsLoading && (
                                <tr><td colSpan={3} className="text-center py-3 text-gray-400">Cargando…</td></tr>
                              )}
                              {!calendarConnectionsLoading && calendarConnections.length === 0 && (
                                <tr><td colSpan={3} className="text-center py-3 text-gray-400 italic">Sin cuentas conectadas.</td></tr>
                              )}
                              {calendarConnections.map((c) => (
                                <tr key={c.id} className="border-t border-gray-100 group">
                                  <td className="px-2.5 py-2 text-gray-700 font-medium">{c.email}</td>
                                  <td className="px-2.5 py-2 text-gray-500">{c.calendar_id}</td>
                                  <td className="px-2.5 py-2 text-right">
                                    <button
                                      onClick={() => handleDisconnectCalendar(c.id)}
                                      className="text-red-400 hover:text-red-600 font-bold opacity-0 group-hover:opacity-100 transition-opacity"
                                    >
                                      Desconectar
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <a
                          href={`/api/google-calendar/connect?botId=${activeBot?.id || ''}`}
                          className="w-full block text-center py-2 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
                        >
                          Conectar Google Calendar
                        </a>
                      </div>

                      <div className="bg-white border border-gray-150 rounded-xl p-3 space-y-3">
                        <div>
                          <p className="text-xs font-bold text-gray-800 mb-1">Enlace general (cualquier calendario)</p>
                          <p className="text-[10px] text-gray-450 leading-relaxed mb-2">
                            Los enlaces de "cancelar"/"reagendar" de cada calendario solo buscan reservas de ESE
                            calendario — si el negocio tiene varios (mañana/tarde/sábado, etc.) y no sabes en cuál
                            agendó cada cliente, usa este en su lugar: busca la próxima reserva del contacto en
                            cualquiera de tus calendarios.
                          </p>
                          <div className="flex gap-2">
                            <button
                              onClick={() => copyGeneralManageLink('reschedule')}
                              className="flex-1 py-2 border border-gray-200 rounded-xl text-[10px] font-bold text-gray-700 hover:bg-gray-50 transition-colors"
                            >
                              {copiedGeneralLinkId === 'reschedule' ? '¡Enlace copiado!' : 'Enlace para reagendar'}
                            </button>
                            <button
                              onClick={() => copyGeneralManageLink('cancel')}
                              className="flex-1 py-2 border border-gray-200 rounded-xl text-[10px] font-bold text-gray-700 hover:bg-gray-50 transition-colors"
                            >
                              {copiedGeneralLinkId === 'cancel' ? '¡Enlace copiado!' : 'Enlace para cancelar'}
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                          <div className="pr-3">
                            <p className="text-xs font-bold text-gray-800">Agendar una cita en todos los calendarios</p>
                            <p className="text-[10px] text-gray-450 leading-relaxed mt-0.5">
                              Si está activo, un cliente que ya tenga una cita próxima confirmada en CUALQUIERA de
                              tus calendarios no podrá agendar otra en ninguno hasta cancelarla o que pase la fecha
                              — en vez del límite de "Citas máximas por usuario" de cada calendario, que solo cuenta
                              las de ese calendario por separado.
                            </p>
                          </div>
                          <label className="relative inline-flex items-center cursor-pointer shrink-0">
                            <input
                              type="checkbox"
                              checked={!!activeBot?.settings?.bookingSingleAppointmentAcrossCalendars}
                              onChange={(e) => activeBot && updateBotSettings(activeBot.id, { ...activeBot.settings, bookingSingleAppointmentAcrossCalendars: e.target.checked })}
                              className="sr-only peer"
                            />
                            <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                          </label>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <p className="text-sm font-bold text-gray-800">Calendarios</p>
                          <button
                            onClick={openNewEventType}
                            className="bg-[#FFD400] hover:bg-[#E2B20F] text-black font-bold text-[10px] px-3 py-1.5 rounded-lg transition-colors"
                          >
                            Añadir
                          </button>
                        </div>
                        {eventTypes.length === 0 ? (
                          <p className="text-[10px] text-gray-400 italic text-center py-4">Sin tipos de evento aún.</p>
                        ) : (
                          <div className="border border-gray-150 rounded-xl overflow-visible">
                            <table className="w-full text-[10px]">
                              <thead>
                                <tr className="bg-[#f8f9fa] text-gray-500 uppercase">
                                  <th className="text-left font-bold px-2.5 py-2">Nombre</th>
                                  <th className="text-center font-bold px-2.5 py-2">Activo</th>
                                  <th className="text-right font-bold px-2.5 py-2 w-8"></th>
                                </tr>
                              </thead>
                              <tbody>
                                {eventTypes.map((et: any) => (
                                  <tr key={et.id} className="border-t border-gray-100">
                                    <td
                                      onClick={() => openEditEventType(et)}
                                      className="px-2.5 py-2 text-gray-700 font-medium cursor-pointer hover:text-indigo-650"
                                    >
                                      {et.name}
                                    </td>
                                    <td className="px-2.5 py-2 text-center">
                                      <button
                                        type="button"
                                        onClick={() => toggleEventTypeActive(et.id)}
                                        className={`w-8 h-4.5 rounded-full relative transition-colors ${et.active === false ? 'bg-gray-250' : 'bg-[#FFD400]'}`}
                                        style={{ height: '18px' }}
                                      >
                                        <span
                                          className="absolute top-0.5 w-3.5 h-3.5 rounded-full bg-white shadow transition-transform"
                                          style={{ transform: et.active === false ? 'translateX(2px)' : 'translateX(16px)' }}
                                        />
                                      </button>
                                    </td>
                                    <td className="px-2.5 py-2 text-right relative">
                                      <button
                                        type="button"
                                        onClick={() => setOpenEventTypeMenuId(openEventTypeMenuId === et.id ? null : et.id)}
                                        className="text-gray-400 hover:text-gray-700 px-1"
                                      >
                                        ⋮
                                      </button>
                                      {openEventTypeMenuId === et.id && (
                                        <>
                                          <div className="fixed inset-0 z-10" onClick={() => setOpenEventTypeMenuId(null)} />
                                          <div className="absolute right-2 top-7 z-20 bg-white border border-gray-150 rounded-xl shadow-lg w-36 py-1 text-left">
                                            <button
                                              onClick={() => duplicateEventType(et)}
                                              className="w-full text-left px-3 py-2 text-[10px] text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                                            >
                                              Duplicar
                                            </button>
                                            <button
                                              onClick={() => copyEventTypeLink(et)}
                                              className="w-full text-left px-3 py-2 text-[10px] text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                                            >
                                              {copiedLinkId === et.id ? '¡Enlace copiado!' : 'Enlace para reservar'}
                                            </button>
                                            <button
                                              onClick={() => copyEventTypeManageLink(et, 'reschedule')}
                                              className="w-full text-left px-3 py-2 text-[10px] text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                                            >
                                              {copiedManageLinkId === `${et.id}-reschedule` ? '¡Enlace copiado!' : 'Enlace para reagendar'}
                                            </button>
                                            <button
                                              onClick={() => copyEventTypeManageLink(et, 'cancel')}
                                              className="w-full text-left px-3 py-2 text-[10px] text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                                            >
                                              {copiedManageLinkId === `${et.id}-cancel` ? '¡Enlace copiado!' : 'Enlace para cancelar'}
                                            </button>
                                            <button
                                              onClick={() => deleteEventType(et.id)}
                                              className="w-full text-left px-3 py-2 text-[10px] text-red-500 hover:bg-red-50 flex items-center gap-2"
                                            >
                                              Eliminar
                                            </button>
                                          </div>
                                        </>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {bookingSubTab === 'calendarios' && editingEventTypeId && (
                    <div className="space-y-3">
                      <button
                        onClick={() => setEditingEventTypeId(null)}
                        className="text-[10px] font-bold text-gray-500 hover:text-gray-700"
                      >
                        ← Volver a tipos de evento
                      </button>

                      <div className="border border-gray-150 rounded-xl overflow-hidden">
                        <button
                          onClick={() => setOpenAccordion(openAccordion === 'evento' ? '' : 'evento')}
                          className="w-full flex items-center justify-between px-3 py-2.5 bg-[#f8f9fa] text-xs font-bold text-gray-800"
                        >
                          ¿Cuál es tu evento?
                          <ChevronRight size={13} className={`transition-transform ${openAccordion === 'evento' ? 'rotate-90' : ''}`} />
                        </button>
                        {openAccordion === 'evento' && (
                          <div className="p-3 space-y-3">
                            <div className="space-y-1">
                              <label className="text-[10px] uppercase font-bold text-gray-500">Nombre</label>
                              <CufAutocompleteInput
                                value={etName}
                                onChange={setEtName}
                                cufs={cufs.filter(c => !c.bot_id || c.bot_id === activeBot?.id)}
                                placeholder="Agendar cita"
                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none"
                              />
                              {etAiEnabled && (
                                <p className="text-[9px] text-gray-400">Escribe "{'{{'}" para insertar un CUF — este nombre también se usa como título del evento en el calendario.</p>
                              )}
                            </div>
                            <div className="space-y-1">
                              <label className="text-[10px] uppercase font-bold text-gray-500">Descripción</label>
                              <textarea
                                value={etDescription}
                                onChange={(e) => setEtDescription(e.target.value)}
                                rows={3}
                                placeholder="Los clientes agendan una cita en la oficina"
                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none resize-y"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="border border-gray-150 rounded-xl overflow-hidden">
                        <button
                          onClick={() => setOpenAccordion(openAccordion === 'disponibilidad' ? '' : 'disponibilidad')}
                          className="w-full flex items-center justify-between px-3 py-2.5 bg-[#f8f9fa] text-xs font-bold text-gray-800"
                        >
                          ¿Cuándo puede la gente reservar?
                          <ChevronRight size={13} className={`transition-transform ${openAccordion === 'disponibilidad' ? 'rotate-90' : ''}`} />
                        </button>
                        {openAccordion === 'disponibilidad' && (
                          <div className="p-3 space-y-2.5">
                            {DAYS_OF_WEEK.map(d => (
                              <div key={d.id} className="flex items-start gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEtSchedule({
                                    ...etSchedule,
                                    [d.id]: { ...etSchedule[d.id], enabled: !etSchedule[d.id]?.enabled }
                                  })}
                                  className={`w-14 shrink-0 py-1 rounded-lg text-[10px] font-bold ${
                                    etSchedule[d.id]?.enabled ? 'bg-indigo-600 text-white' : 'bg-[#f8f9fa] text-gray-400 border border-gray-200'
                                  }`}
                                >
                                  {d.label.slice(0, 3)}
                                </button>
                                <div className="flex-1 space-y-1">
                                  {etSchedule[d.id]?.enabled ? (
                                    (etSchedule[d.id]?.ranges || []).map((r, i) => (
                                      <div key={i} className="flex items-center gap-1">
                                        <input
                                          type="time"
                                          value={r.start}
                                          onChange={(e) => {
                                            const ranges = [...etSchedule[d.id].ranges]
                                            ranges[i] = { ...ranges[i], start: e.target.value }
                                            setEtSchedule({ ...etSchedule, [d.id]: { ...etSchedule[d.id], ranges } })
                                          }}
                                          className="flex-1 bg-white border border-gray-200 rounded px-1.5 py-1 text-[10px] focus:outline-none"
                                        />
                                        <span className="text-gray-400">-</span>
                                        <input
                                          type="time"
                                          value={r.end}
                                          onChange={(e) => {
                                            const ranges = [...etSchedule[d.id].ranges]
                                            ranges[i] = { ...ranges[i], end: e.target.value }
                                            setEtSchedule({ ...etSchedule, [d.id]: { ...etSchedule[d.id], ranges } })
                                          }}
                                          className="flex-1 bg-white border border-gray-200 rounded px-1.5 py-1 text-[10px] focus:outline-none"
                                        />
                                        <button
                                          onClick={() => {
                                            const ranges = etSchedule[d.id].ranges.filter((_, j) => j !== i)
                                            setEtSchedule({ ...etSchedule, [d.id]: { ...etSchedule[d.id], ranges } })
                                          }}
                                          className="text-red-300 hover:text-red-500 px-1"
                                        >✕</button>
                                      </div>
                                    ))
                                  ) : (
                                    <p className="text-[10px] text-gray-350 italic py-1">No disponible</p>
                                  )}
                                  {etSchedule[d.id]?.enabled && (
                                    <button
                                      onClick={() => {
                                        const ranges = [...(etSchedule[d.id].ranges || []), { start: '10:00', end: '18:00' }]
                                        setEtSchedule({ ...etSchedule, [d.id]: { ...etSchedule[d.id], ranges } })
                                      }}
                                      className="text-indigo-500 hover:text-indigo-650 text-[10px] font-semibold"
                                    >
                                      + horario
                                    </button>
                                  )}
                                </div>
                                <div className="relative shrink-0">
                                  <button
                                    type="button"
                                    title="Duplicar este horario a otro día"
                                    onClick={() => setScheduleDuplicateMenu(scheduleDuplicateMenu === d.id ? null : d.id)}
                                    className="text-gray-350 hover:text-indigo-600 p-1"
                                  >
                                    <Copy size={12} />
                                  </button>
                                  {scheduleDuplicateMenu === d.id && (
                                    <>
                                      <div className="fixed inset-0 z-10" onClick={() => setScheduleDuplicateMenu(null)} />
                                      <div className="absolute right-0 top-6 z-20 bg-white border border-gray-200 rounded-lg shadow-lg py-1 w-32">
                                        <p className="px-2 py-1 text-[9px] uppercase font-bold text-gray-400">Copiar a...</p>
                                        {DAYS_OF_WEEK.filter(dd => dd.id !== d.id).map(dd => (
                                          <button
                                            key={dd.id}
                                            type="button"
                                            onClick={() => duplicateScheduleTo(d.id, dd.id)}
                                            className="w-full text-left px-2 py-1 text-[10px] text-gray-700 hover:bg-gray-50"
                                          >
                                            {dd.label}
                                          </button>
                                        ))}
                                      </div>
                                    </>
                                  )}
                                </div>
                              </div>
                            ))}
                            <div className="space-y-1 pt-1">
                              <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                Zona Horaria <Info size={10} className="text-gray-350" />
                              </label>
                              <select
                                value={etTimezone}
                                onChange={(e) => setEtTimezone(e.target.value)}
                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none cursor-pointer"
                              >
                                {ALL_TIMEZONES.map((tz) => (
                                  <option key={tz} value={tz}>{tz}</option>
                                ))}
                              </select>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="border border-gray-150 rounded-xl overflow-hidden">
                        <button
                          onClick={() => setOpenAccordion(openAccordion === 'ubicacion' ? '' : 'ubicacion')}
                          className="w-full flex items-center justify-between px-3 py-2.5 bg-[#f8f9fa] text-xs font-bold text-gray-800"
                        >
                          ¿Dónde ocurrirá el evento?
                          <ChevronRight size={13} className={`transition-transform ${openAccordion === 'ubicacion' ? 'rotate-90' : ''}`} />
                        </button>
                        {openAccordion === 'ubicacion' && (
                          <div className="p-3 flex gap-2">
                            <div className="flex-1 space-y-1">
                              <label className="text-[10px] uppercase font-bold text-gray-500">Ubicación</label>
                              <select
                                value={etLocationType}
                                onChange={(e) => setEtLocationType(e.target.value)}
                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none cursor-pointer"
                              >
                                <option value="Reunión en persona">Reunión en persona</option>
                                <option value="Llamada Telefónica">Llamada Telefónica</option>
                                <option value="Reunión en línea">Reunión en línea</option>
                              </select>
                            </div>
                            <div className="flex-1 space-y-1">
                              <label className="text-[10px] uppercase font-bold text-gray-500">Detalle</label>
                              <input
                                type="text"
                                value={etLocationDetail}
                                onChange={(e) => setEtLocationDetail(e.target.value)}
                                placeholder="Enlace de reunión"
                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="border border-gray-150 rounded-xl overflow-hidden">
                        <button
                          onClick={() => setOpenAccordion(openAccordion === 'notificaciones' ? '' : 'notificaciones')}
                          className="w-full flex items-center justify-between px-3 py-2.5 bg-[#f8f9fa] text-xs font-bold text-gray-800"
                        >
                          Notificaciones
                          <ChevronRight size={13} className={`transition-transform ${openAccordion === 'notificaciones' ? 'rotate-90' : ''}`} />
                        </button>
                        {openAccordion === 'notificaciones' && (
                          <div className="p-3 space-y-3">
                            <div className="space-y-1">
                              <label className="text-[10px] uppercase font-bold text-gray-500">Mensaje en la página de confirmación</label>
                              <textarea
                                value={etConfirmationMessage}
                                onChange={(e) => setEtConfirmationMessage(e.target.value)}
                                rows={3}
                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none resize-y"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                Flujo de Confirmación <Info size={10} className="text-gray-350" />
                              </label>
                              <select
                                value={etConfirmationFlowId}
                                onChange={(e) => setEtConfirmationFlowId(e.target.value)}
                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none cursor-pointer"
                              >
                                <option value="">Ninguno</option>
                                {myFlows.map((f: any) => (
                                  <option key={f.id} value={f.id}>{f.name}</option>
                                ))}
                              </select>
                              {etAiEnabled && (
                                <>
                                  <p className="text-[9px] text-gray-400">Con Calendario Inteligente (IA), en vez de un Flujo puedes escribir un Prompt — si eliges un Flujo, este se ignora.</p>
                                  <textarea
                                    value={etConfirmationPrompt}
                                    onChange={(e) => setEtConfirmationPrompt(e.target.value)}
                                    rows={2}
                                    disabled={!!etConfirmationFlowId}
                                    placeholder='Prompt de confirmación (ej. "Confirma la cita con emoji de calendario y recuérdale llegar 10 min antes")'
                                    className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none resize-y disabled:bg-gray-100 disabled:text-gray-400"
                                  />
                                </>
                              )}
                            </div>
                            <div className="space-y-1">
                              <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                Flujo de cancelación <Info size={10} className="text-gray-350" />
                              </label>
                              <select
                                value={etCancellationFlowId}
                                onChange={(e) => setEtCancellationFlowId(e.target.value)}
                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none cursor-pointer"
                              >
                                <option value="">Ninguno</option>
                                {myFlows.map((f: any) => (
                                  <option key={f.id} value={f.id}>{f.name}</option>
                                ))}
                              </select>
                              {etAiEnabled && (
                                <>
                                  <p className="text-[9px] text-gray-400">Con Calendario Inteligente (IA), esto se activa en cuanto la IA detecta que el cliente quiere cancelar su cita. En vez de un Flujo puedes escribir un Prompt — si eliges un Flujo, este se ignora.</p>
                                  <textarea
                                    value={etCancellationPrompt}
                                    onChange={(e) => setEtCancellationPrompt(e.target.value)}
                                    rows={2}
                                    disabled={!!etCancellationFlowId}
                                    placeholder='Prompt de cancelación (ej. "Confirma la cancelación con empatía y pregunta si quiere agendar otro día")'
                                    className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none resize-y disabled:bg-gray-100 disabled:text-gray-400"
                                  />
                                </>
                              )}
                            </div>
                            {etAiEnabled && (
                              <div className="space-y-1">
                                <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                  Flujo de reagendado <Info size={10} className="text-gray-350" />
                                </label>
                                <select
                                  value={etRescheduleFlowId}
                                  onChange={(e) => setEtRescheduleFlowId(e.target.value)}
                                  className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none cursor-pointer"
                                >
                                  <option value="">Ninguno</option>
                                  {myFlows.map((f: any) => (
                                    <option key={f.id} value={f.id}>{f.name}</option>
                                  ))}
                                </select>
                                <p className="text-[9px] text-gray-400">Se activa en cuanto la IA detecta que el cliente quiere mover su cita a otro horario. En vez de un Flujo puedes escribir un Prompt — si eliges un Flujo, este se ignora.</p>
                                <textarea
                                  value={etReschedulePrompt}
                                  onChange={(e) => setEtReschedulePrompt(e.target.value)}
                                  rows={2}
                                  disabled={!!etRescheduleFlowId}
                                  placeholder='Prompt de reagendado (ej. "Confirma el nuevo horario y agradece la flexibilidad")'
                                  className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none resize-y disabled:bg-gray-100 disabled:text-gray-400"
                                />
                              </div>
                            )}

                            <div className="space-y-1.5">
                              <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                Recordatorios <Info size={10} className="text-gray-350" />
                              </label>
                              <p className="text-[9px] text-gray-400">
                                Un Flujo solo llega si el cliente escribió en las últimas 24h (regla de WhatsApp) — para
                                un recordatorio programado horas o días antes, usa una Plantilla de WhatsApp aprobada.
                              </p>
                              {etReminders.length === 0 && (
                                <p className="text-[10px] text-gray-400 italic">Sin recordatorios configurados.</p>
                              )}
                              {etReminders.map(r => (
                                <div key={r.id} className="flex items-center justify-between bg-[#f8f9fa] border border-gray-150 rounded-lg px-2.5 py-1.5">
                                  <span className="text-[10px] text-indigo-650 font-medium">{formatReminderLabel(r)}</span>
                                  <button onClick={() => removeReminder(r.id)} className="text-red-400 hover:text-red-600">
                                    <Trash size={12} />
                                  </button>
                                </div>
                              ))}

                              <div className="space-y-1.5 pt-1.5 border-t border-gray-100">
                                <div className="flex items-center gap-1 text-[10px]">
                                  <button
                                    type="button"
                                    onClick={() => setEtNewReminderKind('flow')}
                                    className={`px-2 py-1 rounded-full font-semibold ${etNewReminderKind === 'flow' ? 'bg-[#1b1b18] text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-150'}`}
                                  >
                                    Flujo
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEtNewReminderKind('template')}
                                    className={`px-2 py-1 rounded-full font-semibold ${etNewReminderKind === 'template' ? 'bg-[#1b1b18] text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-150'}`}
                                  >
                                    Plantilla de WhatsApp
                                  </button>
                                </div>

                                {etNewReminderKind === 'flow' ? (
                                  <select
                                    value={etNewReminderFlow}
                                    onChange={(e) => setEtNewReminderFlow(e.target.value)}
                                    className="w-full bg-white border border-gray-200 rounded px-1.5 py-1 text-[10px] focus:outline-none cursor-pointer"
                                  >
                                    <option value="">Seleccionar Flujo</option>
                                    {myFlows.map((f: any) => (
                                      <option key={f.id} value={f.id}>{f.name}</option>
                                    ))}
                                  </select>
                                ) : (
                                  <div className="space-y-1.5">
                                    {reminderWaTemplatesLoading && <p className="text-[9px] text-gray-400 italic">Cargando plantillas de Meta...</p>}
                                    {reminderWaTemplatesError && <p className="text-[9px] text-red-500 font-semibold">{reminderWaTemplatesError}</p>}
                                    {!reminderWaTemplatesLoading && !reminderWaTemplatesError && reminderWaTemplates.filter((t: any) => t.status === 'APPROVED').length === 0 && (
                                      <p className="text-[9px] text-gray-400 italic">No hay plantillas aprobadas en Meta Business Manager.</p>
                                    )}
                                    <select
                                      value={etNewReminderTemplateKey}
                                      onChange={(e) => { setEtNewReminderTemplateKey(e.target.value); setEtNewReminderTemplateParamFields([]) }}
                                      className="w-full bg-white border border-gray-200 rounded px-1.5 py-1 text-[10px] focus:outline-none cursor-pointer"
                                    >
                                      <option value="">Seleccionar Plantilla</option>
                                      {reminderWaTemplates.filter((t: any) => t.status === 'APPROVED').map((t: any) => (
                                        <option key={`${t.name}__${t.language}`} value={`${t.name}__${t.language}`}>{t.name} ({t.language})</option>
                                      ))}
                                    </select>
                                    {selectedReminderTemplate && (
                                      <div className="bg-white border border-gray-150 rounded-lg p-2 space-y-1.5">
                                        <p className="text-[9px] text-gray-450">{selectedReminderTemplateBody}</p>
                                        {Array.from({ length: selectedReminderTemplateVarCount }).map((_, i) => (
                                          <div key={i} className="flex items-center gap-1.5">
                                            <span className="text-[9px] text-gray-500 font-semibold shrink-0">{`{{${i + 1}}}`} =</span>
                                            <select
                                              value={etNewReminderTemplateParamFields[i] || ''}
                                              onChange={(e) => setEtNewReminderTemplateParamFields(prev => {
                                                const next = [...prev]
                                                next[i] = e.target.value as BookingReminderParamField
                                                return next
                                              })}
                                              className="flex-1 bg-gray-50 border border-gray-200 rounded px-1.5 py-1 text-[9px] focus:outline-none cursor-pointer"
                                            >
                                              <option value="">-- elegir dato --</option>
                                              {(Object.keys(BOOKING_REMINDER_PARAM_FIELD_LABELS) as BookingReminderParamField[]).map(key => (
                                                <option key={key} value={key}>{BOOKING_REMINDER_PARAM_FIELD_LABELS[key]}</option>
                                              ))}
                                            </select>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )}

                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10px] text-gray-500 font-semibold shrink-0">Enviar</span>
                                  <input
                                    type="number"
                                    min={1}
                                    value={etNewReminderAmount}
                                    onChange={(e) => setEtNewReminderAmount(parseInt(e.target.value, 10) || 1)}
                                    className="w-12 bg-white border border-gray-200 rounded px-1.5 py-1 text-[10px] focus:outline-none"
                                  />
                                  <select
                                    value={etNewReminderUnit}
                                    onChange={(e) => setEtNewReminderUnit(e.target.value)}
                                    className="flex-1 bg-white border border-gray-200 rounded px-1.5 py-1 text-[10px] focus:outline-none cursor-pointer"
                                  >
                                    <option value="minutos antes">minutos antes</option>
                                    <option value="horas antes">horas antes</option>
                                    <option value="días antes">días antes</option>
                                  </select>
                                  <button
                                    onClick={addReminder}
                                    disabled={etNewReminderKind === 'flow' ? !etNewReminderFlow : !etNewReminderTemplateKey}
                                    className="w-6 h-6 shrink-0 flex items-center justify-center bg-[#FFD400] hover:bg-[#E2B20F] rounded text-black disabled:opacity-40"
                                  >
                                    <Plus size={12} strokeWidth={3} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="border border-gray-150 rounded-xl overflow-hidden">
                        <button
                          onClick={() => setOpenAccordion(openAccordion === 'restricciones' ? '' : 'restricciones')}
                          className="w-full flex items-center justify-between px-3 py-2.5 bg-[#f8f9fa] text-xs font-bold text-gray-800"
                        >
                          Restricciones
                          <ChevronRight size={13} className={`transition-transform ${openAccordion === 'restricciones' ? 'rotate-90' : ''}`} />
                        </button>
                        {openAccordion === 'restricciones' && (
                          <div className="p-3 space-y-3">
                            {etAiEnabled && (
                              <p className="text-[10px] text-gray-400 bg-[#f8f9fa] border border-gray-150 rounded-lg px-2.5 py-1.5">
                                La duración se define en "Sesiones", más abajo.
                              </p>
                            )}
                            <div className={`grid gap-2 ${etAiEnabled ? 'grid-cols-1' : 'grid-cols-2'}`}>
                              {!etAiEnabled && (
                                <div className="space-y-1">
                                  <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                    Duración del evento <Info size={10} className="text-gray-350" />
                                  </label>
                                  <select
                                    value={etDuration}
                                    onChange={(e) => setEtDuration(e.target.value)}
                                    className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none cursor-pointer"
                                  >
                                    <option value="15">15 Minutos</option>
                                    <option value="30">30 Minutos</option>
                                    <option value="45">45 Minutos</option>
                                    <option value="60">1 Hora</option>
                                  </select>
                                </div>
                              )}
                              <div className="space-y-1">
                                <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                  Agrega tiempo después de tus eventos <Info size={10} className="text-gray-350" />
                                </label>
                                <select
                                  value={etBufferAfter}
                                  onChange={(e) => setEtBufferAfter(e.target.value)}
                                  className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none cursor-pointer"
                                >
                                  <option value="Ninguno">Ninguno</option>
                                  <option value="5 minutos">5 minutos</option>
                                  <option value="10 minutos">10 minutos</option>
                                  <option value="15 minutos">15 minutos</option>
                                  <option value="30 minutos">30 minutos</option>
                                </select>
                              </div>
                            </div>

                            <div className="space-y-1">
                              <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                Intervalo entre eventos <Info size={10} className="text-gray-350" />
                              </label>
                              <select
                                value={etSlotInterval}
                                onChange={(e) => setEtSlotInterval(e.target.value)}
                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none cursor-pointer"
                              >
                                <option value="">Igual a la duración del evento</option>
                                <option value="5">Cada 5 minutos</option>
                                <option value="10">Cada 10 minutos</option>
                                <option value="15">Cada 15 minutos</option>
                                <option value="20">Cada 20 minutos</option>
                                <option value="30">Cada 30 minutos</option>
                                <option value="45">Cada 45 minutos</option>
                                <option value="60">Cada 60 minutos</option>
                              </select>
                              <p className="text-[9px] text-gray-400">Cada cuánto se ofrece un horario nuevo (ej. cada 15 min: 11:00, 11:15, 11:30...), sin importar cuánto dure el evento.</p>
                            </div>

                            <div className="space-y-1">
                              <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                La gente puede programar <Info size={10} className="text-gray-350" />
                              </label>
                              <select
                                value={etSchedulingHorizon}
                                onChange={(e) => setEtSchedulingHorizon(e.target.value)}
                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none cursor-pointer"
                              >
                                <option value="Indefinidamente en el futuro">Indefinidamente en el futuro</option>
                                <option value="Dentro de unos días en el futuro">Dentro de unos días en el futuro</option>
                                <option value="Dentro de un rango de fechas">Dentro de un rango de fechas</option>
                              </select>
                            </div>

                            <div className="space-y-1">
                              <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                Citas máximas por usuario <Info size={10} className="text-gray-350" />
                              </label>
                              <select
                                value={etMaxBookingsPerUser}
                                onChange={(e) => setEtMaxBookingsPerUser(e.target.value)}
                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none cursor-pointer"
                              >
                                <option value="Ilimitado">Ilimitado</option>
                                <option value="1">1</option>
                                <option value="2">2</option>
                                <option value="3">3</option>
                                <option value="5">5</option>
                              </select>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div className="space-y-1">
                                <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                  Días de Rodaje <Info size={10} className="text-gray-350" />
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={etRollingDays}
                                  onChange={(e) => setEtRollingDays(parseInt(e.target.value, 10) || 0)}
                                  className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none"
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                  Mínimo de días de antelación <Info size={10} className="text-gray-350" />
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={etMinNoticeDays}
                                  onChange={(e) => setEtMinNoticeDays(parseInt(e.target.value, 10) || 0)}
                                  className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none"
                                />
                              </div>
                            </div>

                            <div className="space-y-1">
                              <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                Límite Diario <Info size={10} className="text-gray-350" />
                              </label>
                              <select
                                value={etDailyLimitEnabled}
                                onChange={(e) => setEtDailyLimitEnabled(e.target.value)}
                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none cursor-pointer"
                              >
                                <option value="No">No</option>
                                <option value="Sí">Sí</option>
                              </select>
                            </div>

                            {etDailyLimitEnabled === 'Sí' && (
                              <div className="space-y-1">
                                <label className="text-[10px] uppercase font-bold text-gray-500">Máximo de reservas por día</label>
                                <input
                                  type="number"
                                  min={0}
                                  value={etMaxBookingsPerDay}
                                  onChange={(e) => setEtMaxBookingsPerDay(parseInt(e.target.value, 10) || 0)}
                                  className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none"
                                />
                              </div>
                            )}

                            <div className="space-y-1">
                              <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                Permitir reunión de grupo <Info size={10} className="text-gray-350" />
                              </label>
                              <select
                                value={etAllowGroupMeeting}
                                onChange={(e) => setEtAllowGroupMeeting(e.target.value)}
                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none cursor-pointer"
                              >
                                <option value="No">No</option>
                                <option value="Sí">Sí</option>
                              </select>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="border border-gray-150 rounded-xl overflow-hidden">
                        <button
                          onClick={() => setOpenAccordion(openAccordion === 'sesiones' ? '' : 'sesiones')}
                          className="w-full flex items-center justify-between px-3 py-2.5 bg-[#f8f9fa] text-xs font-bold text-gray-800"
                        >
                          Sesiones
                          <ChevronRight size={13} className={`transition-transform ${openAccordion === 'sesiones' ? 'rotate-90' : ''}`} />
                        </button>
                        {openAccordion === 'sesiones' && (
                          <div className="p-3 space-y-1.5">
                            <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                              Sesiones que puede agendar <Info size={10} className="text-gray-350" />
                            </label>
                            <p className="text-[9px] text-gray-400">Variantes de este mismo calendario/horario/cuenta de Google con distinta duración (ej. "Sesión Baby" 15 min, "Sesión Pro" 30 min). Se preguntan tanto si agenda la IA (Calendario Inteligente, más abajo) como en el enlace directo de reserva. Escribe "{'{{'}" en el nombre para insertar un CUF (ej. "Sesión de {'{{'}nombre_bebe{'}}'}") y que ese dato quede en el título con el que se guarda el evento en el calendario. Si no agregas ninguna, se agenda con la duración del Tipo de Evento ({etDuration} min).</p>
                            {etAiSessions.length > 0 && (
                              <div className="space-y-1">
                                {etAiSessions.map(s => (
                                  <div key={s.id} className="flex items-center gap-1.5 bg-[#f8f9fa] border border-gray-150 rounded-lg px-2.5 py-1.5">
                                    <CufAutocompleteInput
                                      value={s.name}
                                      onChange={(val) => updateAiSession(s.id, { name: val })}
                                      cufs={cufs.filter(c => !c.bot_id || c.bot_id === activeBot?.id)}
                                      className="w-full bg-white border border-gray-200 rounded-lg px-2 py-1 text-[11px] font-semibold text-gray-700 focus:outline-none"
                                    />
                                    <input
                                      type="number"
                                      min={1}
                                      value={s.durationMinutes}
                                      onChange={(e) => updateAiSession(s.id, { durationMinutes: parseInt(e.target.value, 10) || 0 })}
                                      className="w-14 shrink-0 bg-white border border-gray-200 rounded-lg px-2 py-1 text-[11px] focus:outline-none"
                                    />
                                    <span className="text-[9px] text-gray-400 shrink-0">min</span>
                                    <button onClick={() => removeAiSession(s.id)} className="shrink-0 text-red-400 hover:text-red-600">
                                      <Trash size={12} />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                            <div className="flex items-center gap-1.5">
                              <CufAutocompleteInput
                                value={etAiNewSessionName}
                                onChange={setEtAiNewSessionName}
                                cufs={cufs.filter(c => !c.bot_id || c.bot_id === activeBot?.id)}
                                onKeyDown={(e) => { if (e.key === 'Enter') addAiSession() }}
                                placeholder="Nombre de la sesión (ej. Sesión Baby)"
                                className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] focus:outline-none"
                              />
                              <input
                                type="number"
                                min={1}
                                value={etAiNewSessionDuration}
                                onChange={(e) => setEtAiNewSessionDuration(parseInt(e.target.value, 10) || 0)}
                                className="w-16 shrink-0 bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none"
                              />
                              <span className="text-[9px] text-gray-400 shrink-0">min</span>
                              <button
                                onClick={addAiSession}
                                className="w-7 h-7 shrink-0 flex items-center justify-center bg-[#FFD400] hover:bg-[#E2B20F] rounded-lg text-black"
                              >
                                <Plus size={12} strokeWidth={3} />
                              </button>
                            </div>
                            {etAiSessions.length > 0 && (
                              <div className="pt-1 space-y-1">
                                <label className="flex items-center gap-2 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={!!etAiSessionCufKey}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        const firstCuf = cufs.filter(c => !c.bot_id || c.bot_id === activeBot?.id)[0]
                                        setEtAiSessionCufKey(firstCuf?.key || '')
                                      } else {
                                        setEtAiSessionCufKey('')
                                      }
                                    }}
                                    className="shrink-0"
                                  />
                                  <span className="text-[10px] font-semibold text-gray-600">Guardar la sesión elegida en un CUF</span>
                                </label>
                                {etAiSessionCufKey && (
                                  <div className="flex items-center gap-1.5 pl-6">
                                    <select
                                      value={etAiSessionCufKey}
                                      onChange={(e) => setEtAiSessionCufKey(e.target.value)}
                                      className="flex-1 min-w-0 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] focus:outline-none cursor-pointer"
                                    >
                                      {cufs.filter(c => !c.bot_id || c.bot_id === activeBot?.id).map(c => (
                                        <option key={c.key} value={c.key}>{c.key}</option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const name = prompt('Nombre del nuevo campo (CUF):')
                                        const key = name?.trim()
                                        if (!key) return
                                        addCuf(key, 'text')
                                        setEtAiSessionCufKey(key)
                                      }}
                                      className="shrink-0 text-[10px] font-semibold text-indigo-600 hover:text-indigo-800 px-2 py-1.5 whitespace-nowrap"
                                    >
                                      + Nuevo
                                    </button>
                                  </div>
                                )}
                                <p className="text-[9px] text-gray-400 pl-6">Esta información se guarda en el CUF "{etAiSessionCufKey || '...'}" — se pregunta junto con los de "Datos a recopilar" (dentro de Calendario Inteligente, más abajo). Si ese CUF ya tiene un valor cuando se llega a agendar (por ejemplo, recopilado por un Disparador de IA antes de saltar aquí), lo detecta automáticamente y usa esa sesión sin volver a preguntar — tanto en la conversación con IA como en el enlace directo a la página de reserva. Si no lo detecta, sí vuelve a preguntar cuál sesión quiere.</p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="border border-gray-150 rounded-xl overflow-hidden">
                        <button
                          onClick={() => setOpenAccordion(openAccordion === 'conectar' ? '' : 'conectar')}
                          className="w-full flex items-center justify-between px-3 py-2.5 bg-[#f8f9fa] text-xs font-bold text-gray-800"
                        >
                          Conectar Google o Outlook Calendar
                          <ChevronRight size={13} className={`transition-transform ${openAccordion === 'conectar' ? 'rotate-90' : ''}`} />
                        </button>
                        {openAccordion === 'conectar' && (
                          <div className="p-3 space-y-2">
                            <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                              Calendario externo <Info size={10} className="text-gray-350" />
                            </label>
                            <select
                              value={etCalendarConnectionId}
                              onChange={(e) => setEtCalendarConnectionId(e.target.value)}
                              className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none cursor-pointer"
                            >
                              <option value="">Ninguno</option>
                              {calendarConnections.map((c) => (
                                <option key={c.id} value={c.id}>{c.email}</option>
                              ))}
                            </select>
                            {calendarConnections.length === 0 && (
                              <p className="text-[10px] text-gray-400">Aún no tienes cuentas conectadas — ve a la lista de "Calendarios externos" para conectar una.</p>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="border border-gray-150 rounded-xl overflow-hidden">
                        <button
                          onClick={() => setOpenAccordion(openAccordion === 'ia' ? '' : 'ia')}
                          className="w-full flex items-center justify-between px-3 py-2.5 bg-[#f8f9fa] text-xs font-bold text-gray-800"
                        >
                          Calendario Inteligente (IA)
                          <ChevronRight size={13} className={`transition-transform ${openAccordion === 'ia' ? 'rotate-90' : ''}`} />
                        </button>
                        {openAccordion === 'ia' && (
                          <div className="p-3 space-y-3">
                            <div className="flex items-center justify-between bg-white border border-gray-150 rounded-xl px-3 py-2.5">
                              <div>
                                <p className="text-xs font-bold text-gray-800">Activar agendado automático por IA</p>
                                <p className="text-[10px] text-gray-450 mt-0.5 max-w-sm">La IA podrá ofrecer, verificar disponibilidad y agendar este tipo de evento dentro de la conversación, sin botones ni enlaces — requiere "Calendario Inteligente" activo en Centro de IA → Herramientas.</p>
                              </div>
                              <label className="relative inline-flex items-center cursor-pointer shrink-0 ml-3">
                                <input
                                  type="checkbox"
                                  checked={etAiEnabled}
                                  onChange={(e) => setEtAiEnabled(e.target.checked)}
                                  className="sr-only peer"
                                />
                                <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                              </label>
                            </div>

                            {etAiEnabled && (
                              <>
                                <div className="space-y-1">
                                  <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                    ¿Cuándo debe ofrecerlo la IA? <Info size={10} className="text-gray-350" />
                                  </label>
                                  <textarea
                                    value={etAiTriggerDescription}
                                    onChange={(e) => setEtAiTriggerDescription(e.target.value)}
                                    rows={2}
                                    placeholder='Ej. "Cuando el cliente quiera agendar una asesoría de belleza a domicilio"'
                                    className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none resize-y"
                                  />
                                  <p className="text-[9px] text-gray-400">La IA decide cuándo aplica según esta descripción — no es una palabra clave exacta.</p>
                                </div>

                                <div className="space-y-1">
                                  <label className="text-[10px] uppercase font-bold text-gray-500 flex items-center gap-1">
                                    Prompt personalizado <Info size={10} className="text-gray-350" />
                                  </label>
                                  <textarea
                                    value={etAiCustomPrompt}
                                    onChange={(e) => setEtAiCustomPrompt(e.target.value)}
                                    rows={3}
                                    placeholder='Instrucciones propias de este calendario (ej. "Valida que las semanas de embarazo estén entre 13 y 20 antes de ofrecer esta sesión"). Tienen prioridad sobre el prompt general en cuanto la IA use este calendario.'
                                    className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none resize-y"
                                  />
                                  <p className="text-[9px] text-gray-400">Se le entrega a la IA junto con los datos de este calendario, con prioridad sobre el prompt general de la acción — útil para reglas de negocio que solo aplican a esta cita en particular.</p>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="border border-gray-150 rounded-xl overflow-hidden">
                        <button
                          onClick={() => setOpenAccordion(openAccordion === 'datos' ? '' : 'datos')}
                          className="w-full flex items-center justify-between px-3 py-2.5 bg-[#f8f9fa] text-xs font-bold text-gray-800"
                        >
                          Datos a recopilar antes de agendar
                          <ChevronRight size={13} className={`transition-transform ${openAccordion === 'datos' ? 'rotate-90' : ''}`} />
                        </button>
                        {openAccordion === 'datos' && (
                          <div className="p-3 space-y-1.5">
                            <p className="text-[9px] text-gray-400">Se piden antes de ofrecer horarios — conversacionalmente si es la IA quien agenda, o como un formulario corto si el cliente llega por el enlace directo de reserva. Escribe la pregunta exacta si quieres controlar cómo se pide cada uno — si la dejas vacía, la IA decide cómo preguntarlo (el enlace directo usa el nombre del campo como pregunta genérica).</p>
                            <input
                              type="text"
                              value={etAiCufSearch}
                              onChange={(e) => setEtAiCufSearch(e.target.value)}
                              placeholder="Buscar CUF por nombre..."
                              className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] focus:outline-none"
                            />
                            <div className="max-h-48 overflow-y-auto space-y-1 border border-gray-150 rounded-xl p-2">
                              {cufs
                                .filter(c => !c.bot_id || c.bot_id === activeBot?.id)
                                .filter(c => !etAiCufSearch.trim() || c.key.toLowerCase().includes(etAiCufSearch.trim().toLowerCase()) || (c.description || '').toLowerCase().includes(etAiCufSearch.trim().toLowerCase()))
                                .map((c) => {
                                  const selected = etAiCollectFields.find(f => f.key === c.key)
                                  return (
                                    <div key={c.key} className="rounded-lg hover:bg-gray-50">
                                      <label className="flex items-center gap-2 px-1.5 py-1 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={!!selected}
                                          onChange={(e) => toggleAiCollectField(c.key, e.target.checked)}
                                          className="shrink-0"
                                        />
                                        <span className="text-[10.5px] font-mono text-gray-700">{c.key}</span>
                                        {c.description && <span className="text-[9px] text-gray-400 truncate">— {c.description}</span>}
                                      </label>
                                      {selected && (
                                        <input
                                          type="text"
                                          value={selected.question}
                                          onChange={(e) => updateAiCollectFieldQuestion(c.key, e.target.value)}
                                          placeholder={`¿Cómo lo va a preguntar? (opcional — ej. "¿Cuál es tu correo?")`}
                                          className="w-full bg-white border border-indigo-150 rounded-lg px-2.5 py-1.5 mb-1 ml-6 text-[10.5px] focus:outline-none focus:border-indigo-400"
                                          style={{ width: 'calc(100% - 1.5rem)' }}
                                        />
                                      )}
                                    </div>
                                  )
                                })}
                            </div>
                            {etAiCollectFields.length > 0 && (
                              <p className="text-[9px] text-indigo-650 font-semibold">{etAiCollectFields.length} campo(s) seleccionado(s): {etAiCollectFields.map(f => f.key).join(', ')}</p>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex gap-2 pt-1">
                        <button
                          onClick={() => setEditingEventTypeId(null)}
                          className="flex-1 py-2.5 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
                        >
                          Cancelar
                        </button>
                        <button
                          onClick={saveEventType}
                          className="flex-1 py-2.5 bg-[#FFD400] hover:bg-[#E2B20F] text-black font-bold text-xs rounded-xl shadow transition-colors"
                        >
                          Guardar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {selectedToolId === 'entry_points' && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] uppercase font-bold text-gray-500">Parámetro de Referencia (Ref)</label>
                    <input
                      type="text"
                      value={entryPointRef}
                      onChange={(e) => setEntryPointRef(e.target.value)}
                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none font-mono"
                    />
                  </div>

                  <div className="bg-[#f8f9fa] border border-gray-150 rounded-2xl p-4 space-y-2 text-center">
                    <p className="text-[10px] text-gray-455">Enlace generado listo para compartir:</p>
                    <div className="bg-indigo-50 border border-indigo-100 rounded-xl px-3 py-2 text-[10px] font-mono text-indigo-600 truncate select-all">
                      {`https://m.me/chatbotproia?ref=${entryPointRef}`}
                    </div>
                    <span className="text-[8px] text-gray-400 block mt-1">Copia y comparte este enlace para capturar leads automáticamente.</span>
                  </div>
                </div>
              )}

              {(selectedToolId === 'fb_comments' || selectedToolId === 'ig_comments' || selectedToolId === 'ig_stories') && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] uppercase font-bold text-gray-500">
                      {selectedToolId === 'ig_stories' ? 'Detonador de Historia' : 'Seleccionar Publicación'}
                    </label>
                    <select
                      value={commentPost}
                      onChange={(e) => setCommentPost(e.target.value)}
                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none cursor-pointer"
                    >
                      {selectedToolId === 'ig_stories' ? (
                        <>
                          <option value="Cualquier mención">Cualquier respuesta a historia</option>
                          <option value="Mención de palabra clave">Contiene una palabra clave específica</option>
                        </>
                      ) : (
                        <>
                          <option value="Publicación de Lanzamiento">Lanzamiento Oficial (Último post)</option>
                          <option value="Anuncio de Verano">Campaña de Anuncios de Verano</option>
                          <option value="Todo">Todas las publicaciones</option>
                        </>
                      )}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] uppercase font-bold text-gray-500">Palabra Clave que Detona la Respuesta</label>
                    <input
                      type="text"
                      value={commentKeyword}
                      placeholder="Ej. precio, info, quiero..."
                      onChange={(e) => setCommentKeyword(e.target.value)}
                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] uppercase font-bold text-gray-500">Respuesta automática al comentario</label>
                    <textarea
                      rows={3}
                      value={commentReply}
                      onChange={(e) => setCommentReply(e.target.value)}
                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl p-2.5 text-xs text-gray-800 focus:outline-none resize-none font-sans"
                    />
                  </div>
                </div>
              )}

              {selectedToolId === 'lead_ads' && (
                <div className="space-y-4">
                  <div className="space-y-1.5 bg-[#f8f9fa] border border-gray-150 rounded-2xl p-3.5 space-y-2.5">
                    <p className="text-[10px] font-bold uppercase text-gray-500 mb-1">Mapeo de Campos de Formulario</p>
                    <div className="flex justify-between items-center bg-indigo-50/20 px-3 py-1.5 rounded-xl border border-indigo-100/30">
                      <span className="text-[10px] text-gray-700 font-semibold">Formulario Lead Ads</span>
                      <span className="text-[10px] text-indigo-650 font-bold font-mono">CUF Mapeado</span>
                    </div>
                    <div className="space-y-2">
                      <div className="flex justify-between items-center text-[10px] px-1 font-medium text-gray-700">
                        <span>Full Name (Nombre Completo)</span>
                        <span className="font-mono text-gray-500">full_name</span>
                      </div>
                      <div className="flex justify-between items-center text-[10px] px-1 font-medium text-gray-700">
                        <span>Email (Correo)</span>
                        <span className="font-mono text-gray-500">email</span>
                      </div>
                      <div className="flex justify-between items-center text-[10px] px-1 font-medium text-gray-700">
                        <span>Phone Number (Teléfono)</span>
                        <span className="font-mono text-gray-500">phone</span>
                      </div>
                    </div>
                  </div>

                  <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-3.5 flex gap-2.5">
                    <Sparkles size={14} className="text-indigo-650 shrink-0 mt-0.5" />
                    <p className="text-[9.5px] leading-relaxed text-gray-650 font-medium">
                      Cuando un prospecto complete tu formulario de Facebook/Instagram Lead Ads, el bot lo registrará en el CRM e iniciará de forma automática tu flujo de bienvenida en WhatsApp.
                    </p>
                  </div>
                </div>
              )}

              {selectedToolId === 'sequences' && (
                <div className="space-y-4">
                  {editingSequenceId ? (
                    <>
                      <button
                        onClick={() => setEditingSequenceId(null)}
                        className="text-[10px] font-bold text-gray-500 hover:text-gray-700 flex items-center gap-1"
                      >
                        ← Volver a Secuencias
                      </button>

                      <div className="space-y-2.5 bg-[#f8f9fa] border border-gray-150 p-3.5 rounded-xl">
                        <p className="text-[10px] font-bold uppercase text-gray-500">Nombre de la Secuencia</p>
                        <input
                          type="text"
                          placeholder="Ej. Bienvenida a nuevos leads"
                          value={seqName}
                          onChange={(e) => setSeqName(e.target.value)}
                          className="w-full bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs text-gray-850 focus:outline-none"
                        />
                        <label className="flex items-center gap-2 text-[10px] font-semibold text-gray-600 pt-1 cursor-pointer">
                          <input type="checkbox" checked={seqActive} onChange={(e) => setSeqActive(e.target.checked)} />
                          Secuencia activa
                        </label>
                      </div>

                      <div className="space-y-2.5 bg-[#f8f9fa] border border-gray-150 p-3.5 rounded-xl">
                        <p className="text-[10px] font-bold uppercase text-gray-500">Disparador — ¿Qué inicia esta secuencia?</p>
                        <select
                          value={seqTriggerType}
                          onChange={(e) => setSeqTriggerType(e.target.value as 'tag' | 'action')}
                          className="w-full bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none cursor-pointer"
                        >
                          <option value="tag">Cuando se añade una etiqueta al contacto</option>
                          <option value="action">Cuando un flujo ejecuta la acción "Iniciar Secuencia"</option>
                        </select>
                        {seqTriggerType === 'tag' ? (
                          <div className="space-y-1">
                            <select
                              value={availableTags.includes(seqTriggerTag) ? seqTriggerTag : (seqTriggerTag ? 'custom_value' : '')}
                              onChange={(e) => {
                                const val = e.target.value
                                setSeqTriggerTag(val === 'custom_value' ? '' : val)
                              }}
                              className="w-full bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs text-indigo-600 focus:outline-none cursor-pointer"
                            >
                              <option value="">-- Seleccionar Etiqueta --</option>
                              {availableTags.map(tag => (
                                <option key={tag} value={tag}>{tag}</option>
                              ))}
                              <option value="custom_value">-- Escribir etiqueta manual... --</option>
                            </select>
                            {(!availableTags.includes(seqTriggerTag)) && (
                              <input
                                type="text"
                                value={seqTriggerTag}
                                onChange={(e) => setSeqTriggerTag(e.target.value)}
                                placeholder="Escribe el nombre de la etiqueta..."
                                className="w-full bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none"
                              />
                            )}
                            <p className="text-[9px] text-gray-450">Cualquier contacto al que se le añada esta etiqueta (desde un flujo, Contactos o la Bandeja) entrará automáticamente a la secuencia.</p>
                          </div>
                        ) : (
                          <p className="text-[9px] text-gray-450">En el nodo "Acciones" de cualquier flujo, añade la acción "⏱️ Iniciar Secuencia" y elige esta secuencia una vez guardada.</p>
                        )}
                      </div>

                      <div className="space-y-2.5 bg-[#f8f9fa] border border-gray-150 p-3.5 rounded-xl">
                        <p className="text-[10px] font-bold uppercase text-gray-500">Agregar Paso a la Secuencia</p>
                        <div className="space-y-2">
                          <select
                            value={newStepDelay}
                            onChange={(e) => setNewStepDelay(e.target.value)}
                            className="w-full bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none cursor-pointer"
                          >
                            <option value="inmediatamente">Inmediatamente</option>
                            <option value="después de 1 hora">1 hora después</option>
                            <option value="después de 24 horas">24 horas después</option>
                            <option value="después de 3 días">3 días después</option>
                          </select>
                          <input
                            type="text"
                            placeholder="Escribe el mensaje..."
                            value={newStepMsg}
                            onChange={(e) => setNewStepMsg(e.target.value)}
                            className="w-full bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs text-gray-850 focus:outline-none"
                          />
                        </div>
                        <button
                          onClick={handleAddSequenceStep}
                          className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl text-[10px] transition-colors flex items-center justify-center gap-1"
                        >
                          <Plus size={12} /> Añadir Paso
                        </button>
                      </div>

                      <div className="space-y-2">
                        <p className="text-[10px] font-bold uppercase text-gray-500">Pasos de Mensajes ({seqSteps.length})</p>
                        {seqSteps.length === 0 && (
                          <p className="text-[10px] text-gray-400 italic text-center py-2">Sin pasos aún — añade al menos uno para poder guardar.</p>
                        )}
                        {seqSteps.map(step => (
                          <div key={step.id} className="bg-[#f8f9fa] border border-gray-150 rounded-2xl p-3 flex justify-between items-center gap-3">
                            <div>
                              <span className="text-[8px] bg-indigo-500/20 text-indigo-650 border border-indigo-500/30 px-1.5 py-0.5 rounded font-bold uppercase tracking-wider mb-1.5 inline-block">
                                {step.delay}
                              </span>
                              <p className="text-gray-700 font-medium">{step.message}</p>
                            </div>
                            <button
                              onClick={() => handleDeleteSequenceStep(step.id)}
                              className="text-gray-400 hover:text-red-500 p-1.5 hover:bg-red-500/10 rounded-lg transition-colors shrink-0"
                            >
                              <Trash size={12} />
                            </button>
                          </div>
                        ))}
                      </div>

                      <button
                        onClick={handleSaveSequence}
                        disabled={!seqName.trim() || seqSteps.length === 0 || seqSaving}
                        className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-bold rounded-xl text-[11px] transition-colors flex items-center justify-center gap-1.5"
                      >
                        <Check size={13} /> {seqSaving ? 'Guardando...' : 'Guardar Secuencia'}
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-3.5 flex gap-2.5">
                        <Sparkles size={14} className="text-indigo-650 shrink-0 mt-0.5" />
                        <p className="text-[9.5px] leading-relaxed text-gray-650 font-medium">
                          Los mensajes se envían desde el servidor según su retraso configurado. Los contactos entran a la secuencia cuando se les añade la etiqueta disparadora, o cuando un flujo ejecuta la acción "Iniciar Secuencia".
                        </p>
                      </div>

                      <button
                        onClick={openNewSequence}
                        className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl text-[11px] transition-colors flex items-center justify-center gap-1.5"
                      >
                        <Plus size={13} /> Nueva Secuencia
                      </button>

                      <div className="space-y-2">
                        {mySequences.length === 0 && (
                          <p className="text-[10px] text-gray-400 italic text-center py-4">Aún no hay secuencias creadas para este bot.</p>
                        )}
                        {mySequences.map(seq => (
                          <div key={seq.id} className="bg-[#f8f9fa] border border-gray-150 rounded-2xl p-3 space-y-1.5">
                            <div className="flex justify-between items-start gap-2">
                              <div>
                                <p className="text-gray-800 font-bold text-xs">{seq.name}</p>
                                <p className="text-[9px] text-gray-500 mt-0.5">
                                  {seq.trigger_type === 'tag'
                                    ? `Disparador: etiqueta "${seq.trigger_tag || 'sin definir'}"`
                                    : 'Disparador: acción de flujo "Iniciar Secuencia"'}
                                  {' · '}{(seq.steps || []).length} paso{(seq.steps || []).length === 1 ? '' : 's'}
                                </p>
                              </div>
                              <button
                                onClick={() => handleToggleSequenceActive(seq)}
                                className={`text-[8px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0 ${seq.active !== false ? 'bg-emerald-500/20 text-emerald-650 border border-emerald-500/30' : 'bg-gray-200 text-gray-500 border border-gray-300'}`}
                              >
                                {seq.active !== false ? 'Activa' : 'Inactiva'}
                              </button>
                            </div>
                            <div className="flex gap-2 pt-1">
                              <button
                                onClick={() => openEditSequence(seq)}
                                className="flex-1 py-1.5 bg-white hover:bg-indigo-50 border border-gray-200 text-indigo-600 font-bold rounded-lg text-[9px] transition-colors"
                              >
                                Editar
                              </button>
                              <button
                                onClick={() => handleDeleteSequence(seq.id)}
                                className="py-1.5 px-3 bg-white hover:bg-red-50 border border-gray-200 text-red-500 font-bold rounded-lg text-[9px] transition-colors"
                              >
                                <Trash size={11} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {selectedToolId === 'triggers' && (
                <div className="space-y-4">
                  <div className="space-y-2.5 bg-[#f8f9fa] border border-gray-150 p-3.5 rounded-xl">
                    <p className="text-[10px] font-bold uppercase text-gray-500">Configurar Disparador Automático</p>
                    <div className="space-y-2">
                      <div className="space-y-1">
                        <label className="text-[9px] uppercase text-gray-500 font-semibold">Cuando ocurra el Evento:</label>
                        <select
                          value={newEvent}
                          onChange={(e) => setNewEvent(e.target.value)}
                          className="w-full bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none cursor-pointer"
                        >
                          <option value="Usuario inicia conversación">Usuario inicia conversación</option>
                          <option value="Etiqueta añadida">Etiqueta añadida</option>
                          <option value="Cita agendada">Cita agendada</option>
                          <option value="Compra realizada">Compra realizada</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[9px] uppercase text-gray-500 font-semibold">Ejecutar Acción:</label>
                        <select
                          value={newActionType}
                          onChange={(e) => setNewActionType(e.target.value)}
                          className="w-full bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none cursor-pointer"
                        >
                          <option value="Añadir Etiqueta: Nuevo Lead">Añadir Etiqueta: Nuevo Lead</option>
                          <option value="Enviar secuencia de bienvenida">Enviar secuencia de bienvenida</option>
                          <option value="Suscribir a transmisiones">Suscribir a transmisiones</option>
                        </select>
                      </div>
                    </div>
                    <button
                      onClick={handleAddTrigger}
                      className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl text-[10px] transition-colors flex items-center justify-center gap-1"
                    >
                      <Plus size={12} /> Añadir Regla
                    </button>
                  </div>

                  <div className="space-y-2">
                    <p className="text-[10px] font-bold uppercase text-gray-500">Reglas Activas ({triggers.length})</p>
                    {triggers.map(trig => (
                      <div key={trig.id} className="bg-[#f8f9fa] border border-gray-150 rounded-2xl p-3 space-y-1.5 font-medium relative">
                        <div className="flex justify-between items-start gap-4">
                          <div className="flex gap-2 items-center text-[10px]">
                            <span className="text-yellow-600 font-bold">EVENTO:</span>
                            <span className="text-gray-700">{trig.event}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteTrigger(trig.id)}
                            className="text-gray-400 hover:text-red-500 p-1 hover:bg-red-500/10 rounded-lg transition-colors shrink-0"
                            title="Eliminar regla"
                          >
                            <Trash size={12} />
                          </button>
                        </div>
                        <div className="flex gap-2 items-center text-[10px] border-t border-gray-150 pt-1.5">
                          <span className="text-indigo-650 font-bold">ACCIÓN:</span>
                          <span className="text-gray-750">{trig.action}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedToolId === 'templates' && (
                <div className="space-y-4">
                  <p className="text-[10px] font-bold uppercase text-gray-500">Plantillas Disponibles para Clonar</p>
                  <div className="space-y-2.5">
                    {[
                      { name: 'Flujo de Ventas Automáticas', type: 'E-commerce', desc: 'Plantilla optimizada para capturar información y mostrar catálogo de productos.' },
                      { name: 'Soporte y Preguntas Frecuentes (FAQ)', type: 'Customer Service', desc: 'Menú principal con respuestas interactivas automatizadas.' },
                      { name: 'Agendamiento y Recordatorio de Citas', type: 'Reservas', desc: 'Flujo con Wait Nodes para confirmaciones y re-engagement.' }
                    ].map(tpl => (
                      <div key={tpl.name} className="bg-[#f8f9fa] border border-gray-150 rounded-2xl p-3.5 space-y-2 font-medium">
                        <div className="flex justify-between items-center">
                          <p className="font-bold text-gray-900">{tpl.name}</p>
                          <span className="text-[8px] bg-indigo-500/20 text-indigo-650 px-1.5 py-0.5 rounded font-bold">{tpl.type}</span>
                        </div>
                        <p className="text-gray-500 text-[10px] leading-relaxed">{tpl.desc}</p>
                        <button
                          type="button"
                          onClick={() => alert('¡Plantilla importada con éxito en tu biblioteca de flujos!')}
                          className="w-full py-1.5 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 font-bold rounded-xl text-[10px] transition-colors"
                        >
                          Clonar en mi cuenta
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            </div>

            <div className="flex justify-end items-center px-6 py-4 border-t border-gray-150 bg-white shrink-0 select-none">
              <button
                type="button"
                onClick={() => setSelectedToolId(null)}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-xl shadow transition-colors"
              >
                Cerrar Configuración
              </button>
            </div>

          </div>
        </div>
      )}
    </div>
  )
}
