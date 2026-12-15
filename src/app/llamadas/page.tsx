'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { whatsappIdVariants } from '@/lib/conversationImport'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore } from '@/lib/store'
import {
  Phone,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  Search,
  RefreshCw,
  Clock,
  Voicemail,
  MessageCircle
} from 'lucide-react'

type CallRow = {
  id: string
  bot_id: string
  contact_id: string | null
  direction: 'inbound' | 'outbound'
  from_number: string | null
  to_number: string | null
  status: string
  answered_by_admin_id: string | null
  recording_url: string | null
  recording_duration_seconds: number | null
  duration_seconds: number | null
  started_at: string
  answered_at: string | null
  ended_at: string | null
}

const MISSED_STATUSES = new Set(['no-answer', 'busy', 'failed', 'canceled'])

const STATUS_LABEL: Record<string, string> = {
  completed: 'Contestada',
  'no-answer': 'Sin contestar',
  busy: 'Ocupado',
  failed: 'Falló',
  canceled: 'Cancelada',

  blocked: 'Bloqueada',
  ringing: 'Sonando',
  'in-progress': 'En curso',
  initiated: 'Iniciando'
}

function formatDuration(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.floor(seconds || 0))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })
}

export default function LlamadasPage() {
  const { bots, activeBotId, contacts, setActiveBot } = useChatbotStore()
  const activeBot = bots.find(b => b.id === activeBotId) || bots[0]
  const admins: { id?: string; name?: string }[] = Array.isArray(activeBot?.settings?.admins) ? activeBot!.settings!.admins : []

  const router = useRouter()

  useEffect(() => {
    const urlBotId = new URLSearchParams(window.location.search).get('botId')
    if (urlBotId && urlBotId !== activeBotId && bots.some(b => b.id === urlBotId)) setActiveBot(urlBotId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bots.length])
  const [calls, setCalls] = useState<CallRow[]>([])

  const [chatByContactId, setChatByContactId] = useState<Record<string, { conversationId: string; name: string | null }>>({})
  const [chatByNumber, setChatByNumber] = useState<Record<string, { conversationId: string; name: string | null }>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [directionFilter, setDirectionFilter] = useState<'all' | 'inbound' | 'outbound'>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'answered' | 'missed'>('all')

  async function loadCalls() {
    if (!activeBot?.id) return
    setLoading(true)
    setError('')
    try {
      const { supabase } = await import('@/lib/supabase')
      const { data, error: queryError } = await supabase
        .from('calls')
        .select('*')
        .eq('bot_id', activeBot.id)
        .order('started_at', { ascending: false })
        .limit(300)
      if (queryError) throw queryError
      const rows = (data || []) as CallRow[]
      setCalls(rows)
      void resolveChats(rows, activeBot.id)
    } catch (err: any) {
      setError(err?.message || 'No se pudo cargar el historial de llamadas.')
    } finally {
      setLoading(false)
    }
  }

  async function resolveChats(rows: CallRow[], botId: string) {
    try {
      const { supabase } = await import('@/lib/supabase')
      const digitsOf = (call: CallRow) => ((call.direction === 'inbound' ? call.from_number : call.to_number) || '').replace(/\D/g, '')
      const numbers = Array.from(new Set(rows.map(digitsOf).filter(d => d.length >= 8)))
      const variantToNumber = new Map<string, string>()
      for (const n of numbers) for (const v of whatsappIdVariants(n)) variantToNumber.set(v, n)

      const contactByNumber: Record<string, { id: string; name: string | null }> = {}
      const variants = Array.from(variantToNumber.keys())
      for (let i = 0; i < variants.length; i += 150) {
        const { data: found } = await supabase.from('contacts').select('id, first_name, last_name, whatsapp_id').eq('bot_id', botId).in('whatsapp_id', variants.slice(i, i + 150))
        for (const c of (found || []) as any[]) {
          const n = variantToNumber.get(String(c.whatsapp_id))
          if (n && !contactByNumber[n]) contactByNumber[n] = { id: c.id, name: [c.first_name, c.last_name].filter(Boolean).join(' ').trim() || null }
        }
      }

      const contactIds = Array.from(new Set([
        ...Object.values(contactByNumber).map(c => c.id),
        ...rows.map(r => r.contact_id).filter(Boolean) as string[]
      ]))
      const convByContact: Record<string, string> = {}
      for (let i = 0; i < contactIds.length; i += 150) {
        const { data: convs } = await supabase.from('conversations').select('id, contact_id, last_message_at').eq('bot_id', botId).in('contact_id', contactIds.slice(i, i + 150)).order('last_message_at', { ascending: false })
        for (const cv of (convs || []) as any[]) if (!convByContact[cv.contact_id]) convByContact[cv.contact_id] = cv.id
      }
      const byNumber: Record<string, { conversationId: string; name: string | null }> = {}
      for (const [n, c] of Object.entries(contactByNumber)) {
        if (convByContact[c.id]) byNumber[n] = { conversationId: convByContact[c.id], name: c.name }
      }
      const byContact: Record<string, { conversationId: string; name: string | null }> = {}
      for (const id of contactIds) if (convByContact[id]) byContact[id] = { conversationId: convByContact[id], name: null }
      setChatByNumber(byNumber)
      setChatByContactId(byContact)
    } catch (err) {
      console.error('Llamadas: no se pudieron buscar las conversaciones de los números:', err)
    }
  }

  useEffect(() => {
    loadCalls()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBot?.id])

  const adminName = (adminId: string | null) => {
    if (!adminId) return null
    return admins.find(a => a.id === adminId)?.name || adminId
  }

  const contactName = (contactId: string | null) => {
    if (!contactId) return null
    const c = contacts.find(c => c.id === contactId)
    return c ? `${c.first_name} ${c.last_name || ''}`.trim() : null
  }

  const filteredCalls = useMemo(() => {
    return calls.filter(call => {
      const missed = MISSED_STATUSES.has(call.status)
      const matchesDirection = directionFilter === 'all' || call.direction === directionFilter
      const matchesStatus = statusFilter === 'all' || (statusFilter === 'missed' ? missed : !missed && call.status === 'completed')
      const number = (call.direction === 'inbound' ? call.from_number : call.to_number) || ''
      const name = contactName(call.contact_id) || ''
      const term = searchTerm.trim().toLowerCase()
      const matchesSearch = !term || number.toLowerCase().includes(term) || name.toLowerCase().includes(term)
      return matchesDirection && matchesStatus && matchesSearch
    })
  }, [calls, directionFilter, statusFilter, searchTerm, contacts, admins])

  const stats = useMemo(() => {
    const total = calls.length
    const missed = calls.filter(c => MISSED_STATUSES.has(c.status)).length
    const answered = calls.filter(c => c.status === 'completed').length
    const answeredDurations = calls.filter(c => c.status === 'completed' && c.duration_seconds).map(c => c.duration_seconds as number)
    const avgDuration = answeredDurations.length > 0 ? Math.round(answeredDurations.reduce((a, b) => a + b, 0) / answeredDurations.length) : 0
    return { total, missed, answered, avgDuration }
  }, [calls])

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Sidebar />
      <Header />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-4 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)] relative z-10">
        <div className="absolute top-0 right-1/4 w-[500px] h-[300px] bg-indigo-50/20 rounded-full blur-[120px] pointer-events-none" />

        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 flex items-center gap-3">
              <Phone className="text-red-600" size={28} />
              Llamadas
            </h1>
            <p className="text-gray-400 text-xs mt-1.5 font-medium">
              Historial de llamadas entrantes y salientes, quién contestó cada una y sus grabaciones.
            </p>
          </div>
          <button
            onClick={loadCalls}
            disabled={loading}
            className="flex items-center gap-2 bg-white border border-gray-200 hover:bg-gray-50 disabled:opacity-50 text-gray-700 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Actualizar
          </button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          <div className="bg-white rounded-xl border border-gray-100 p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">Total</p>
            <p className="text-2xl font-extrabold text-gray-900">{stats.total}</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-100 p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">Contestadas</p>
            <p className="text-2xl font-extrabold text-emerald-600">{stats.answered}</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-100 p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">Perdidas</p>
            <p className="text-2xl font-extrabold text-red-500">{stats.missed}</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-100 p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">Duración promedio</p>
            <p className="text-2xl font-extrabold text-gray-900">{formatDuration(stats.avgDuration)}</p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 mb-5">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por número o nombre de contacto..."
              className="w-full bg-white border border-gray-150 rounded-xl pl-11 pr-4 py-2.5 text-xs text-gray-800 placeholder:text-gray-400 focus:outline-none focus:border-indigo-500/80 transition-all"
            />
          </div>
          <select
            value={directionFilter}
            onChange={(e) => setDirectionFilter(e.target.value as any)}
            className="bg-white border border-gray-150 rounded-xl px-3 py-2.5 text-xs font-semibold text-gray-700 focus:outline-none"
          >
            <option value="all">Todas las direcciones</option>
            <option value="inbound">Entrantes</option>
            <option value="outbound">Salientes</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="bg-white border border-gray-150 rounded-xl px-3 py-2.5 text-xs font-semibold text-gray-700 focus:outline-none"
          >
            <option value="all">Todos los estados</option>
            <option value="answered">Contestadas</option>
            <option value="missed">Perdidas</option>
          </select>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-100 text-red-600 text-xs font-semibold rounded-xl p-3 mb-4">{error}</div>
        )}

        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          {loading && calls.length === 0 ? (
            <div className="p-10 text-center text-xs text-gray-400">Cargando llamadas...</div>
          ) : filteredCalls.length === 0 ? (
            <div className="p-10 text-center text-xs text-gray-400">
              {calls.length === 0 ? 'Todavía no hay llamadas registradas para este bot.' : 'Ninguna llamada coincide con los filtros.'}
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {filteredCalls.map(call => {
                const missed = MISSED_STATUSES.has(call.status)
                const number = (call.direction === 'inbound' ? call.from_number : call.to_number) || 'Desconocido'
                const numberDigits = number.replace(/\D/g, '')
                const chat = (call.contact_id && chatByContactId[call.contact_id]) || chatByNumber[numberDigits] || null
                const name = contactName(call.contact_id) || chat?.name || null
                const admin = adminName(call.answered_by_admin_id)
                const DirectionIcon = missed ? PhoneMissed : (call.direction === 'inbound' ? PhoneIncoming : PhoneOutgoing)
                return (
                  <div key={call.id} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 px-5 py-3.5 hover:bg-gray-50/50 transition-colors">
                    <div className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 ${missed ? 'bg-red-50 text-red-500' : 'bg-emerald-50 text-emerald-600'}`}>
                      <DirectionIcon size={16} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-gray-900 truncate">{name || number}</p>
                      <p className="text-[11px] text-gray-400 truncate">
                        {name ? `${number} · ` : ''}{call.direction === 'inbound' ? 'Entrante' : 'Saliente'}
                        {admin ? ` · Contestó ${admin}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-4 flex-shrink-0">
                      <span className={`text-[10px] font-bold uppercase tracking-wide px-2 py-1 rounded-full ${missed ? 'bg-red-50 text-red-500' : 'bg-gray-50 text-gray-500'}`}>
                        {STATUS_LABEL[call.status] || call.status}
                      </span>
                      <span className="flex items-center gap-1 text-[11px] text-gray-400 w-24">
                        <Clock size={11} /> {formatDuration(call.duration_seconds)}
                      </span>
                      <span className="text-[11px] text-gray-400 w-36 text-right">{formatDate(call.started_at)}</span>
                    </div>
                    {chat && (
                      <button
                        type="button"
                        onClick={() => router.push(`/inbox?conversationId=${chat.conversationId}`)}
                        className="flex items-center gap-1.5 self-start rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 transition-colors hover:bg-emerald-100 sm:self-auto"
                        title="Abrir el chat que ya tenemos con este número"
                      >
                        <MessageCircle size={13} /> Ir al chat
                      </button>
                    )}
                    {call.recording_url && (
                      <div className="flex items-center gap-1.5 sm:ml-2">
                        <Voicemail size={13} className="text-gray-300 flex-shrink-0" />
                        <audio controls preload="none" className="h-8 max-w-[220px]" src={`/api/twilio/recording/${call.id}`} />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
