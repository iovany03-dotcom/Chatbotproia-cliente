'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, RefreshCw, Calendar, ChevronDown, CheckCircle2, Circle, ArrowUpRight, ArrowDownRight, MessageSquare, Users, Activity, Bot, AlertOctagon } from 'lucide-react'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { PlanLocked } from '@/components/PlanGate'
import { usePlanAccess } from '@/lib/usePlanAccess'
import { useChatbotStore } from '@/lib/store'
import { findAdminForUser } from '@/lib/adminPermissions'
import { isSuperAdminEmail } from '@/lib/authConfig'
import type { AuditorPriority, AuditorSummaryItem } from '@/lib/auditorUnanswered'
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
  RadialBarChart,
  RadialBar
} from 'recharts'

interface AgentDailyCount { date: string; count: number }
interface AgentGapPoint { date: string; minutes: number }
interface AgentStat {
  name: string
  messagesToday: number
  messagesRange: number
  lastMessageAt: string | null
  minutesSinceLastMessage: number | null
  isActive: boolean
  superassistantToday: number
  superassistantRange: number
  daily: AgentDailyCount[]
  dailyMaxGapMinutes: AgentGapPoint[]
}
interface AgentStatsResponse {
  days: number
  activeThresholdMinutes: number
  agents: AgentStat[]
  totalDaily: AgentDailyCount[]
}

const AGENT_COLORS = ['#85cbf9', '#ff789d', '#ffb07c', '#fcd34d', '#2dd4bf', '#a78bfa', '#34d399']

function formatDayLabel(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`)
  if (isNaN(d.getTime())) return dateStr
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}

function formatLastSeen(minutesSinceLastMessage: number | null): string {
  if (minutesSinceLastMessage === null) return 'Sin mensajes registrados'
  if (minutesSinceLastMessage < 1) return 'Hace instantes'
  if (minutesSinceLastMessage < 60) return `Hace ${Math.round(minutesSinceLastMessage)} min`
  const hours = Math.floor(minutesSinceLastMessage / 60)
  if (hours < 24) return `Hace ${hours}h`
  return `Hace ${Math.floor(hours / 24)}d`
}

function toWeeklySeries(daily: AgentDailyCount[]): AgentDailyCount[] {
  const weeks = new Map<string, number>()
  daily.forEach(({ date, count }) => {
    const d = new Date(`${date}T00:00:00`)
    if (isNaN(d.getTime())) return
    const day = d.getDay()
    const diffToMonday = day === 0 ? -6 : 1 - day
    const monday = new Date(d)
    monday.setDate(d.getDate() + diffToMonday)
    const key = monday.toISOString().slice(0, 10)
    weeks.set(key, (weeks.get(key) || 0) + count)
  })
  return Array.from(weeks.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }))
}

function toWeeklyMaxSeries(daily: AgentGapPoint[]): AgentGapPoint[] {
  const weeks = new Map<string, number>()
  daily.forEach(({ date, minutes }) => {
    const d = new Date(`${date}T00:00:00`)
    if (isNaN(d.getTime())) return
    const day = d.getDay()
    const diffToMonday = day === 0 ? -6 : 1 - day
    const monday = new Date(d)
    monday.setDate(d.getDate() + diffToMonday)
    const key = monday.toISOString().slice(0, 10)
    weeks.set(key, Math.max(weeks.get(key) || 0, minutes))
  })
  return Array.from(weeks.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, minutes]) => ({ date, minutes }))
}

const MOCK_CONVS = [
  { id: '1', name: 'Ana Gómez', last_message: '¿Cuál es el precio de la suscripción anual?', time: 'Hace 5 min', channel: 'whatsapp', status: 'bot', initials: 'AG' },
  { id: '2', name: 'Carlos Ruíz', last_message: 'Quiero agendar una demo por favor', time: 'Hace 12 min', channel: 'telegram', status: 'open', initials: 'CR' },
  { id: '3', name: 'Laura Martínez', last_message: 'Gracias por la información', time: 'Hace 1 hora', channel: 'webchat', status: 'resolved', initials: 'LM' }
]

const CONTACTOS_TOTALES_DATA = [
  { date: 'jun. 3', contactos: 7320 },
  { date: 'jun. 4', contactos: 7340 },
  { date: 'jun. 5', contactos: 7352 },
  { date: 'jun. 6', contactos: 7365 },
  { date: 'jun. 7', contactos: 7370 },
  { date: 'jun. 8', contactos: 7377 },
  { date: 'jun. 9', contactos: 7381 }
]

const NUEVOS_CONTACTOS_DATA = [
  { date: 'jun. 3', contactos: 24 },
  { date: 'jun. 4', contactos: 28 },
  { date: 'jun. 5', contactos: 12 },
  { date: 'jun. 6', contactos: 9 },
  { date: 'jun. 7', contactos: 7 },
  { date: 'jun. 8', contactos: 14 },
  { date: 'jun. 9', contactos: 4 }
]

const RADIAL_FIRST_RESPONSE_DATA = [
  { name: 'Asesor 1', value: 533, fill: '#ffb07c' },
  { name: 'Asesor 2', value: 127, fill: '#ff789d' },
  { name: 'Asesor 3', value: 1740, fill: '#85cbf9' }
]

const RADIAL_RESPONSE_DATA = [
  { name: 'Asesor 1', value: 602, fill: '#ffb07c' },
  { name: 'Asesor 2', value: 126, fill: '#ff789d' },
  { name: 'Asesor 3', value: 8100, fill: '#85cbf9' }
]

const HUMANO_BOT_MESSAGES_DATA = [
  { name: 'Bot', value: 1040, fill: '#85cbf9' },
  { name: 'Humano', value: 1600, fill: '#ff789d' }
]

const CONVS_MOVIDAS_DATA = [
  { date: 'jun. 3', Humano: 1, Bot: 27 },
  { date: 'jun. 4', Humano: 0, Bot: 22 },
  { date: 'jun. 5', Humano: 0, Bot: 17 },
  { date: 'jun. 6', Humano: 0, Bot: 7 },
  { date: 'jun. 7', Humano: 0, Bot: 6 },
  { date: 'jun. 8', Humano: 0, Bot: 14 },
  { date: 'jun. 9', Humano: 0, Bot: 6 }
]

const CONVS_UNIQ_ADMINS_DATA = [
  { name: 'Asesor 3', value: 130, fill: '#85cbf9' },
  { name: 'Asesor 1', value: 40, fill: '#ff789d' },
  { name: 'Asesor 2', value: 22, fill: '#ffb07c' }
]

const MSG_ADMINS_RADIAL_DATA = [
  { name: 'Asesor 2', value: 41, fill: '#ff789d' },
  { name: 'Asesor 1', value: 251, fill: '#ffb07c' },
  { name: 'Asesor 3', value: 1040, fill: '#85cbf9' }
]

const CONTACTOS_CANALES_DATA = [
  { name: 'WhatsApp', value: 7010, fill: '#ff789d' },
  { name: 'Webchat', value: 200, fill: '#85cbf9' },
  { name: 'Telegram', value: 100, fill: '#ffb07c' },
  { name: 'Messenger', value: 50, fill: '#fcd34d' },
  { name: 'Instagram', value: 21, fill: '#2dd4bf' }
]

const NUEVOS_CONTACTOS_CANALES_DATA = [
  { name: 'WhatsApp', value: 98, fill: '#85cbf9' }
]

const NUEVOS_CONTACTOS_ORIGEN_DATA = [
  { name: 'WhatsApp Integration', value: 98, fill: '#85cbf9' }
]

const CONVS_ASIGNADAS_ADMINS_DATA = [
  { name: 'Asesor 1', value: 28, fill: '#85cbf9' }
]

export default function DashboardPage() {
  const { contacts, conversations: allConversations, messages, initMockData, activeBotId, bots, currentUserId, currentUserEmail } = useChatbotStore()
  const [mounted, setMounted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [dateRange, setDateRange] = useState('Hace 7 dias')
  const [isDateDropdownOpen, setIsDateDropdownOpen] = useState(false)
  const [agentStatsDays, setAgentStatsDays] = useState(7)
  const [agentStatsGroupBy, setAgentStatsGroupBy] = useState<'day' | 'week'>('day')
  const [agentStatsData, setAgentStatsData] = useState<AgentStatsResponse | null>(null)
  const [agentStatsLoading, setAgentStatsLoading] = useState(false)
  const [agentStatsError, setAgentStatsError] = useState<string | null>(null)
  const router = useRouter()
  const planAccess = usePlanAccess()

  useEffect(() => {
    initMockData()
  }, [initMockData])

  useEffect(() => {
    if (!activeBotId) return
    let cancelled = false
    setAgentStatsLoading(true)
    setAgentStatsError(null)
    fetch(`/api/estadisticas/agentes?botId=${activeBotId}&days=${agentStatsDays}`)
      .then(res => {
        if (!res.ok) throw new Error('No se pudieron cargar las estadísticas de asesores')
        return res.json()
      })
      .then(data => { if (!cancelled) setAgentStatsData(data) })
      .catch(err => { if (!cancelled) setAgentStatsError(err?.message || 'Error al cargar estadísticas') })
      .finally(() => { if (!cancelled) setAgentStatsLoading(false) })
    return () => { cancelled = true }
  }, [activeBotId, agentStatsDays])

  const agentChartData = useMemo(() => {
    if (!agentStatsData) return [] as Record<string, any>[]
    const dateSet = new Set<string>()
    const perAgentSeries = agentStatsData.agents.map(a => {
      const series = agentStatsGroupBy === 'week' ? toWeeklySeries(a.daily) : a.daily
      series.forEach(s => dateSet.add(s.date))
      return { name: a.name, series }
    })
    return Array.from(dateSet).sort().map(date => {
      const row: Record<string, any> = { date, label: formatDayLabel(date) }
      perAgentSeries.forEach(a => {
        const found = a.series.find(s => s.date === date)
        row[a.name] = found ? found.count : 0
      })
      return row
    })
  }, [agentStatsData, agentStatsGroupBy])

  const agentGapChartData = useMemo(() => {
    if (!agentStatsData) return [] as Record<string, any>[]
    const dateSet = new Set<string>()
    const perAgentSeries = agentStatsData.agents.map(a => {
      const series = agentStatsGroupBy === 'week' ? toWeeklyMaxSeries(a.dailyMaxGapMinutes) : a.dailyMaxGapMinutes
      series.forEach(s => dateSet.add(s.date))
      return { name: a.name, series }
    })
    return Array.from(dateSet).sort().map(date => {
      const row: Record<string, any> = { date, label: formatDayLabel(date) }
      perAgentSeries.forEach(a => {
        const found = a.series.find(s => s.date === date)
        row[a.name] = found ? found.minutes : 0
      })
      return row
    })
  }, [agentStatsData, agentStatsGroupBy])

  const conversations = allConversations.filter(c => !c.bot_id || c.bot_id === activeBotId)
  const myContacts = contacts.filter(c => !c.bot_id || c.bot_id === activeBotId)

  const totalContacts = myContacts.length
  const activeContactsCount = conversations.filter(c => c.status === 'open' || c.status === 'waiting').length

  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  let rangeStart: Date | null = null
  let rangeEnd: Date = now
  if (dateRange === 'Hoy') {
    rangeStart = startOfToday
  } else if (dateRange === 'Ayer') {
    rangeStart = new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000)
    rangeEnd = startOfToday
  } else if (dateRange === 'Hace 7 dias') {
    rangeStart = new Date(startOfToday.getTime() - 7 * 24 * 60 * 60 * 1000)
  } else if (dateRange === 'Hace 30 dias') {
    rangeStart = new Date(startOfToday.getTime() - 30 * 24 * 60 * 60 * 1000)
  }
  const inRange = (isoOrLabel: string | undefined | null): boolean => {

    if (!isoOrLabel || isoOrLabel === 'Recién añadido') return true
    const t = new Date(isoOrLabel).getTime()
    if (isNaN(t)) return true
    if (rangeStart && t < rangeStart.getTime()) return false
    return t <= rangeEnd.getTime()
  }

  const newContactsCount = myContacts.filter(c => inRange(c.created_at)).length

  const formatMinutes = (min: number): string => {
    if (!min || min <= 0) return '-'
    const totalMin = Math.round(min)
    const days = Math.floor(totalMin / 1440)
    const hours = Math.floor((totalMin % 1440) / 60)
    const mins = totalMin % 60
    if (days > 0) return `${days}d ${hours}h`
    if (hours > 0) return `${hours}h ${mins}m`
    return `${mins}m`
  }
  const average = (arr: number[]) => arr.length > 0 ? arr.reduce((sum, v) => sum + v, 0) / arr.length : 0
  const RADIAL_COLORS = ['#85cbf9', '#ff789d', '#ffb07c', '#fcd34d', '#2dd4bf', '#a78bfa', '#34d399']

  const conversationIds = new Set(conversations.map(c => c.id))
  const myMessages = messages.filter(m => conversationIds.has(m.conversation_id) && !m.is_internal_note)

  const rangeMessages = myMessages.filter(m => inRange(m.created_at))
  const rangeMessagesByConv = new Map<string, typeof rangeMessages>()
  rangeMessages.forEach(m => {
    if (!rangeMessagesByConv.has(m.conversation_id)) rangeMessagesByConv.set(m.conversation_id, [])
    rangeMessagesByConv.get(m.conversation_id)!.push(m)
  })
  rangeMessagesByConv.forEach(list => list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()))

  const responseDeltasMin: number[] = []
  const conversationDurationsMin: number[] = []
  const adminResponseDeltas = new Map<string, number[]>()
  const adminFirstResponseDeltas = new Map<string, number[]>()
  const adminSentCount = new Map<string, number>()
  const adminContactSets = new Map<string, Set<string>>()

  rangeMessagesByConv.forEach((list, convId) => {
    if (list.length >= 2) {
      const durationMin = (new Date(list[list.length - 1].created_at).getTime() - new Date(list[0].created_at).getTime()) / 60000
      if (durationMin > 0) conversationDurationsMin.push(durationMin)
    }

    const conv = conversations.find(c => c.id === convId)
    const firstContactMsg = list.find(m => m.sender === 'contact')
    let firstAdminReplySeen = false

    list.forEach((m, idx) => {
      if (m.sender === 'contact') {
        const next = list.slice(idx + 1).find(x => x.sender === 'bot' || x.sender === 'operator')
        if (next) {
          const delta = (new Date(next.created_at).getTime() - new Date(m.created_at).getTime()) / 60000
          if (delta >= 0) {
            responseDeltasMin.push(delta)
            if (next.sender === 'operator') {
              const adminName = next.payload?.operator_name || 'Sin nombre'
              if (!adminResponseDeltas.has(adminName)) adminResponseDeltas.set(adminName, [])
              adminResponseDeltas.get(adminName)!.push(delta)
            }
          }
        }
      }

      if (m.sender === 'operator') {
        const adminName = m.payload?.operator_name || 'Sin nombre'
        adminSentCount.set(adminName, (adminSentCount.get(adminName) || 0) + 1)
        if (conv) {
          if (!adminContactSets.has(adminName)) adminContactSets.set(adminName, new Set())
          adminContactSets.get(adminName)!.add(conv.contact_id)
        }
        if (!firstAdminReplySeen) {
          firstAdminReplySeen = true
          if (firstContactMsg) {
            const delta = (new Date(m.created_at).getTime() - new Date(firstContactMsg.created_at).getTime()) / 60000
            if (delta >= 0) {
              if (!adminFirstResponseDeltas.has(adminName)) adminFirstResponseDeltas.set(adminName, [])
              adminFirstResponseDeltas.get(adminName)!.push(delta)
            }
          }
        }
      }
    })
  })

  const overallResponseAvgMin = average(responseDeltasMin)
  const overallDurationAvgMin = average(conversationDurationsMin)

  const responseTime = formatMinutes(overallResponseAvgMin)
  const firstResponse = formatMinutes(average(adminFirstResponseDeltas.size > 0 ? Array.from(adminFirstResponseDeltas.values()).flat() : []))

  const last7DaysLabels = []
  const last7DaysDates: Date[] = []
  for (let i = 6; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    last7DaysLabels.push(d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }))
    last7DaysDates.push(d)
  }

  const CONTACTOS_TOTALES_DATA = last7DaysLabels.map((date, idx) => {
    const value = myContacts.length > 0 ? Math.round((myContacts.length / 7) * (idx + 1)) : 0
    return { date, contactos: value }
  })

  const NUEVOS_CONTACTOS_DATA = last7DaysLabels.map((date, idx) => {
    const count = idx === 6 ? newContactsCount : 0
    return { date, contactos: count }
  })

  const RADIAL_FIRST_RESPONSE_DATA = Array.from(adminFirstResponseDeltas.entries()).map(([name, arr], idx) => ({
    name, value: Math.round(average(arr)), fill: RADIAL_COLORS[idx % RADIAL_COLORS.length]
  }))
  const RADIAL_RESPONSE_DATA = Array.from(adminResponseDeltas.entries()).map(([name, arr], idx) => ({
    name, value: Math.round(average(arr)), fill: RADIAL_COLORS[idx % RADIAL_COLORS.length]
  }))

  const botMsgs = rangeMessages.filter(m => m.sender === 'bot').length
  const humanMsgs = rangeMessages.filter(m => m.sender === 'contact' || m.sender === 'operator').length
  const HUMANO_BOT_MESSAGES_DATA = [
    { name: 'Bot', value: botMsgs, fill: '#85cbf9' },
    { name: 'Humano', value: humanMsgs, fill: '#ff789d' }
  ]

  const handoffMessages = messages.filter(m => conversationIds.has(m.conversation_id) && m.is_internal_note)
  const CONVS_MOVIDAS_DATA = last7DaysDates.map((d, idx) => {
    let bot = 0
    let humano = 0
    handoffMessages.forEach(m => {
      const created = new Date(m.created_at)
      if (created.getFullYear() !== d.getFullYear() || created.getMonth() !== d.getMonth() || created.getDate() !== d.getDate()) return
      if (m.content?.includes('asignada al bot')) bot++
      else if (m.content?.includes('espera de agente') || m.content?.includes('asignada a soporte humano')) humano++
    })
    return { date: last7DaysLabels[idx], Bot: bot, Humano: humano }
  })

  const activeBot = bots.find(b => b.id === activeBotId)

  const MSG_ADMINS_RADIAL_DATA = Array.from(adminSentCount.entries()).map(([name, count], idx) => ({
    name, value: count, fill: RADIAL_COLORS[idx % RADIAL_COLORS.length]
  }))
  const CONVS_UNIQ_ADMINS_DATA = Array.from(adminContactSets.entries()).map(([name, set], idx) => ({
    name, value: set.size, fill: RADIAL_COLORS[idx % RADIAL_COLORS.length]
  }))

  const channelCounts: Record<string, number> = {}
  myContacts.forEach(c => {
    const ch = c.channel || 'webchat'
    channelCounts[ch] = (channelCounts[ch] || 0) + 1
  })
  const channelColors: Record<string, string> = {
    whatsapp: '#ff789d',
    webchat: '#85cbf9',
    telegram: '#ffb07c',
    facebook: '#fcd34d',
    instagram: '#2dd4bf'
  }
  const channelDisplayName = (chan: string): string => {
    if (chan === 'whatsapp') return 'WhatsApp'
    if (chan === 'webchat') return 'Webchat'
    if (chan === 'telegram') return 'Telegram'
    if (chan === 'facebook') return 'Messenger'
    if (chan === 'instagram') return 'Instagram'
    return chan
  }
  const CONTACTOS_CANALES_DATA = Object.entries(channelCounts).map(([chan, count]) => ({
    name: channelDisplayName(chan),
    value: count,
    fill: channelColors[chan] || '#cbd5e1'
  }))

  const newContacts = myContacts.filter(c => inRange(c.created_at))
  const newContactsChannelCounts: Record<string, number> = {}
  newContacts.forEach(c => {
    const ch = c.channel || 'webchat'
    newContactsChannelCounts[ch] = (newContactsChannelCounts[ch] || 0) + 1
  })
  const NUEVOS_CONTACTOS_CANALES_DATA = Object.entries(newContactsChannelCounts).map(([chan, count]) => ({
    name: channelDisplayName(chan),
    value: count,
    fill: channelColors[chan] || '#cbd5e1'
  }))

  const currentAdminForAuditor = findAdminForUser(activeBot?.settings, { id: currentUserId, email: currentUserEmail })
  const canSeeAuditorSummary = currentAdminForAuditor?.role === 'Owner' || isSuperAdminEmail(currentUserEmail)

  const auditorEnabled = !!activeBot?.settings?.auditorIA?.enabled
  const [nowTick, setNowTick] = useState(() => Date.now())
  useEffect(() => {
    const interval = setInterval(() => setNowTick(Date.now()), 30000)
    return () => clearInterval(interval)
  }, [])
  const [auditorLive, setAuditorLive] = useState<{ conversationId: string; contactName: string; lastContactAt: string; lastMessage: string }[] | null>(null)
  const [auditorRefreshKey, setAuditorRefreshKey] = useState(0)
  useEffect(() => {
    setAuditorLive(null)
    if (!auditorEnabled || !activeBotId) return
    let cancelled = false
    const load = () => fetch(`/api/auditor/unanswered?botId=${encodeURIComponent(activeBotId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!cancelled && Array.isArray(d?.items)) setAuditorLive(d.items) })
      .catch(() => {})
    load()
    const t = setInterval(load, 60_000)
    return () => { cancelled = true; clearInterval(t) }
  }, [auditorEnabled, activeBotId])
  useEffect(() => {
    if (!auditorEnabled || !activeBotId || auditorRefreshKey === 0) return
    fetch(`/api/auditor/unanswered?botId=${encodeURIComponent(activeBotId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (Array.isArray(d?.items)) setAuditorLive(d.items) })
      .catch(() => {})
  }, [auditorRefreshKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const auditorSummaryItems: AuditorSummaryItem[] | null = Array.isArray(activeBot?.settings?.auditorIA?.lastSummaryItems)
    ? activeBot?.settings?.auditorIA?.lastSummaryItems
    : null
  const auditorNoReplyNeeded = new Map((auditorSummaryItems || []).filter(i => i.prioridad === 'ninguna').map(i => [i.conversationId, i.lastContactAt]))
  const auditorLiveById = new Map((auditorLive || []).map(i => [i.conversationId, i]))
  const staleConversations = (auditorEnabled ? (auditorLive || []) : [])
    .filter(i => auditorNoReplyNeeded.get(i.conversationId) !== i.lastContactAt)
    .map(i => ({ conversationId: i.conversationId, contactName: i.contactName, minutesSince: Math.max(0, (nowTick - new Date(i.lastContactAt).getTime()) / 60000) }))
    .sort((a, b) => b.minutesSince - a.minutesSince)
  const formatAuditorWait = (minutes: number) => (minutes >= 60 ? `${Math.floor(minutes / 60)}h ${Math.round(minutes % 60)}m` : `${Math.round(minutes)} min`)
  const AUDITOR_PRIORITY_TITLE: Record<Exclude<AuditorPriority, 'ninguna'>, string> = { urgente: '🔴 Urgente', alta: '🟠 Alta', media: '🟡 Media', baja: '🟢 Baja' }
  useEffect(() => {
    setMounted(true)
  }, [])

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-white border border-gray-150 rounded-xl p-2.5 shadow-xl text-[10px] font-semibold text-gray-800">
          <p className="mb-1 text-gray-400 text-[8px] font-bold uppercase">{label}</p>
          {payload.map((p: any, idx: number) => (
            <p key={idx} className="flex items-center gap-1.5" style={{ color: p.color || p.fill }}>
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: p.color || p.fill }} />
              <span>{p.name}:</span>
              <span className="font-extrabold">{p.value}</span>
            </p>
          ))}
        </div>
      )
    }
    return null
  }

  const GapTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-white border border-gray-150 rounded-xl p-2.5 shadow-xl text-[10px] font-semibold text-gray-800">
          <p className="mb-1 text-gray-400 text-[8px] font-bold uppercase">{label}</p>
          {payload.map((p: any, idx: number) => (
            <p key={idx} className="flex items-center gap-1.5" style={{ color: p.color || p.stroke }}>
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: p.color || p.stroke }} />
              <span>{p.name}:</span>
              <span className="font-extrabold">{formatMinutes(p.value)}</span>
            </p>
          ))}
        </div>
      )
    }
    return null
  }

  const formatRadialTime = (value: number) => {
    if (value >= 1440) {
      const days = Math.floor(value / 1440)
      const hours = Math.round((value % 1440) / 60)
      return `${days}d ${hours}h`
    } else if (value >= 60) {
      const hours = Math.floor(value / 60)
      const mins = value % 60
      return `${hours}h ${mins}m`
    }
    return `${value}m`
  }

  const RadialTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const p = payload[0]
      return (
        <div className="bg-white border border-gray-150 rounded-xl p-2.5 shadow-xl text-[10px] font-semibold text-gray-800">
          <p className="flex items-center gap-1.5" style={{ color: p.payload.fill }}>
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: p.payload.fill }} />
            <span className="font-bold">{p.payload.name}:</span>
            <span className="font-extrabold">{formatRadialTime(p.payload.value)}</span>
          </p>
        </div>
      )
    }
    return null
  }

  const ExportButton = () => (
    <button className="text-gray-400 hover:text-indigo-600 p-1 hover:bg-gray-50 rounded-lg transition-all" title="Exportar reporte">
      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2zM15 9V3.414a1 1 0 00-.293-.707l-5.414 5.414a1 1 0 00.707.293H15z" />
      </svg>
    </button>
  )

  const InfoIcon = () => (
    <svg className="w-3.5 h-3.5 text-gray-400 cursor-help" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <title>Información adicional</title>
      <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  )

  if (!mounted) return null

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">

      <Header />

      <Sidebar />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-4 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)] relative z-10 select-none">

        <div className="absolute top-0 right-1/4 w-[500px] h-[300px] bg-indigo-50/20 rounded-full blur-[120px] pointer-events-none" />

        <div className="space-y-6">

          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-gray-900">
                Dashboard de Analíticas
              </h1>
              <p className="text-gray-400 text-[10px] mt-0.5 font-medium">
                Visualiza el rendimiento de tus bots, métricas de respuesta e interacciones de administradores.
              </p>
            </div>

            <div className="flex items-center gap-3 relative">
              <button
                onClick={() => {
                  setLoading(true)
                  setAuditorRefreshKey(k => k + 1)
                  setTimeout(() => setLoading(false), 500)
                }}
                className="p-2.5 bg-white border border-gray-200 rounded-xl hover:bg-gray-50 transition-colors shadow-sm text-gray-500"
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              </button>

              <div className="relative">
                <button
                  onClick={() => setIsDateDropdownOpen(!isDateDropdownOpen)}
                  className="bg-white border border-gray-200 text-xs font-bold text-gray-700 px-4 py-2.5 rounded-xl flex items-center gap-2 hover:bg-gray-50 transition-colors shadow-sm"
                >
                  <Calendar size={14} className="text-gray-400" />
                  {dateRange}
                  <ChevronDown size={12} className="text-gray-400" />
                </button>

                {isDateDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-40 bg-white border border-gray-100 rounded-xl shadow-xl py-1.5 z-50 text-xs font-semibold text-gray-600 animate-in fade-in slide-in-from-top-1 duration-150">
                    {['Hace 7 dias', 'Hace 30 dias', 'Hoy', 'Ayer'].map((r) => (
                      <button
                        key={r}
                        onClick={() => {
                          setDateRange(r)
                          setIsDateDropdownOpen(false)
                        }}
                        className={`w-full text-left px-4 py-2 hover:bg-gray-50 transition-colors ${dateRange === r ? 'text-indigo-600 font-bold bg-indigo-50/10' : ''}`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {auditorEnabled && canSeeAuditorSummary && (auditorSummaryItems || activeBot?.settings?.auditorIA?.lastSummary) && (() => {
            const generatedAt = activeBot?.settings?.auditorIA?.lastSummaryAt
            const header = (extra?: string) => (
              <div className="flex items-center justify-between gap-2 mb-2">
                <h2 className="text-xs font-extrabold text-gray-900">📋 Resumen del Auditor IA{extra ? <span className="ml-1.5 font-bold text-gray-500">{extra}</span> : null}</h2>
                {generatedAt && (
                  <span className="text-[9px] font-semibold text-gray-400">
                    {new Date(generatedAt).toLocaleString('es-MX')}
                  </span>
                )}
              </div>
            )
            if (!auditorSummaryItems) {
              return (
                <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
                  {header()}
                  <p className="mb-2 text-[10px] font-semibold text-amber-600">Resumen de la hora indicada: puede incluir conversaciones que ya se contestaron. La lista "sin respuesta" de abajo está al día.</p>
                  <p className="text-[11px] text-gray-700 leading-relaxed whitespace-pre-line">{activeBot?.settings?.auditorIA?.lastSummary}</p>
                </div>
              )
            }
            const needReply = auditorSummaryItems.filter(i => i.prioridad !== 'ninguna')
            const stillPending = needReply.filter(i => auditorLiveById.has(i.conversationId))
            const answeredSince = needReply.filter(i => !auditorLiveById.has(i.conversationId))
            const noReply = auditorSummaryItems.filter(i => i.prioridad === 'ninguna' && auditorLiveById.get(i.conversationId)?.lastContactAt === i.lastContactAt)
            return (
              <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
                {header(auditorLive ? `· ${stillPending.length} sin respuesta` : undefined)}
                {!auditorLive ? (
                  <p className="text-[11px] text-gray-400">Revisando cuáles siguen sin respuesta…</p>
                ) : (
                  <div className="space-y-3">
                    {stillPending.length === 0 && (
                      <p className="text-[11px] font-semibold text-emerald-600">✅ Todo lo de este resumen ya tiene respuesta.</p>
                    )}
                    {(Object.keys(AUDITOR_PRIORITY_TITLE) as (keyof typeof AUDITOR_PRIORITY_TITLE)[]).map(p => {
                      const group = stillPending.filter(i => i.prioridad === p)
                      if (group.length === 0) return null
                      return (
                        <div key={p}>
                          <p className="mb-1 text-[10.5px] font-extrabold text-gray-800">{AUDITOR_PRIORITY_TITLE[p]}</p>
                          <div className="space-y-1">
                            {group.map(i => {
                              const live = auditorLiveById.get(i.conversationId)!
                              const wroteAgain = live.lastContactAt !== i.lastContactAt
                              return (
                                <button
                                  key={i.conversationId}
                                  type="button"
                                  onClick={() => router.push(`/inbox?conversation=${encodeURIComponent(i.conversationId)}`)}
                                  className="w-full rounded-xl border border-gray-100 bg-[#f7f7f4] px-3 py-2 text-left transition-colors hover:border-gray-300"
                                >
                                  <p className="text-[11px] font-bold text-gray-800">
                                    {i.contactName}
                                    <span className="ml-1.5 font-semibold text-gray-400">— {formatAuditorWait(Math.max(0, (nowTick - new Date(live.lastContactAt).getTime()) / 60000))} sin respuesta{wroteAgain ? ' · volvió a escribir' : ''}</span>
                                  </p>
                                  <p className="text-[10.5px] text-gray-600">{i.motivo}</p>
                                  {i.accion && <p className="text-[10.5px] text-gray-500">→ {i.accion}</p>}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                    {answeredSince.length > 0 && (
                      <p className="text-[10px] text-gray-400">✅ Ya contestadas desde este resumen: {answeredSince.map(i => i.contactName).join(', ')}</p>
                    )}
                    {noReply.length > 0 && (
                      <p className="text-[10px] text-gray-400">⚪ No requieren respuesta (según la IA): {noReply.map(i => `${i.contactName} (${i.motivo})`).join('; ')}</p>
                    )}
                  </div>
                )}
              </div>
            )
          })()}

          {auditorEnabled && staleConversations.length > 0 && (
            <div className="bg-orange-50 border border-orange-150 rounded-2xl p-5 shadow-sm">
              <div className="flex items-center gap-2 mb-3">
                <AlertOctagon size={15} className="text-orange-600" />
                <h2 className="text-xs font-extrabold text-orange-800">
                  Auditor IA — {staleConversations.length} conversación{staleConversations.length === 1 ? '' : 'es'} sin respuesta
                </h2>
              </div>
              <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                {staleConversations.map(item => (
                  <button
                    key={item.conversationId}
                    type="button"
                    onClick={() => router.push(`/inbox?conversation=${encodeURIComponent(item.conversationId)}`)}
                    className="w-full flex items-center justify-between gap-3 bg-white border border-orange-100 rounded-xl px-4 py-2.5 text-left hover:bg-orange-50/60 transition-colors"
                  >
                    <span className="text-xs font-bold text-gray-800 truncate">{item.contactName}</span>
                    <span className="shrink-0 text-[10px] font-bold text-orange-600">
                      {item.minutesSince >= 60
                        ? `${Math.floor(item.minutesSince / 60)}h ${Math.round(item.minutesSince % 60)}m sin respuesta`
                        : `${Math.round(item.minutesSince)} min sin respuesta`}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">

            <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm flex flex-col justify-between items-center text-center min-h-[110px]">
              <span className="text-[11px] text-gray-500 font-bold">Contactos</span>
              <p className="text-2xl font-black text-gray-900 tracking-tight leading-none my-1.5">{totalContacts}</p>
              <span className="text-[10px] text-emerald-500 font-bold flex items-center justify-center gap-0.5">
                <svg className="w-2.5 h-2.5 fill-current" viewBox="0 0 24 24">
                  <path d="M4 14h16L12 6z" />
                </svg>
                1.5%
              </span>
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm flex flex-col justify-between items-center text-center min-h-[110px]">
              <span className="text-[11px] text-gray-500 font-bold">Nuevos Contactos</span>
              <p className="text-2xl font-black text-gray-900 tracking-tight leading-none my-1.5">{newContactsCount}</p>
              <span className="text-[10px] text-red-500 font-bold flex items-center justify-center gap-0.5">
                <svg className="w-2.5 h-2.5 fill-current rotate-180" viewBox="0 0 24 24">
                  <path d="M4 14h16L12 6z" />
                </svg>
                -22.8%
              </span>
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm flex flex-col justify-between items-center text-center min-h-[110px]">
              <span className="text-[11px] text-gray-500 font-bold">Contactos Activos</span>
              <p className="text-2xl font-black text-gray-900 tracking-tight leading-none my-1.5">{activeContactsCount}</p>
              <span className="text-[10px] text-red-500 font-bold flex items-center justify-center gap-0.5">
                <svg className="w-2.5 h-2.5 fill-current rotate-180" viewBox="0 0 24 24">
                  <path d="M4 14h16L12 6z" />
                </svg>
                -15.2%
              </span>
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm flex flex-col justify-between items-center text-center min-h-[110px]">
              <span className="text-[11px] text-gray-500 font-bold">Tiempo de respuesta</span>
              <p className="text-2xl font-black text-gray-900 tracking-tight leading-none my-1.5">{responseTime}</p>
              <span className="text-[10px] text-gray-400">Bot y humano</span>
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm flex flex-col justify-between items-center text-center min-h-[110px]">
              <span className="text-[11px] text-gray-500 font-bold">Primera Respuesta</span>
              <p className="text-2xl font-black text-gray-900 tracking-tight leading-none my-1.5">{firstResponse}</p>
              <span className="text-[10px] text-gray-400">Administradores</span>
            </div>

          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

            <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <h2 className="text-xs font-bold text-gray-900">Contactos Totales</h2>
                <ExportButton />
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={CONTACTOS_TOTALES_DATA} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fill: '#94a3b8', fontSize: 10 }} />
                    <YAxis tickLine={false} axisLine={false} tick={{ fill: '#94a3b8', fontSize: 10 }} domain={[0, 8000]} ticks={[0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000]} />
                    <Tooltip content={<CustomTooltip />} />
                    <Area type="monotone" dataKey="contactos" name="Contactos" stroke="#85cbf9" fill="#85cbf9" fillOpacity={0.8} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <h2 className="text-xs font-bold text-gray-900">Nuevos Contactos</h2>
                <ExportButton />
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={NUEVOS_CONTACTOS_DATA} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fill: '#94a3b8', fontSize: 10 }} />
                    <YAxis tickLine={false} axisLine={false} tick={{ fill: '#94a3b8', fontSize: 10 }} domain={[0, 30]} ticks={[0, 5, 10, 15, 20, 25, 30]} />
                    <Tooltip content={<CustomTooltip />} />
                    <Bar dataKey="contactos" name="Nuevos Contactos" fill="#85cbf9" radius={[4, 4, 0, 0]} maxBarSize={30} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

            <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col justify-between min-h-[280px]">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <h2 className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                  Tiempo medio de respuesta (Minutos)
                  <InfoIcon />
                </h2>
                <ExportButton />
              </div>
              {responseDeltasMin.length > 0 ? (
                <div className="flex-1 flex items-center justify-center flex-col text-center p-6 space-y-1.5">
                  <p className="text-4xl font-black text-gray-900 tracking-tight">{formatMinutes(overallResponseAvgMin)}</p>
                  <p className="text-[10px] text-gray-400">Promedio de {responseDeltasMin.length} respuesta{responseDeltasMin.length === 1 ? '' : 's'} (bot y humano)</p>
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center flex-col text-center p-6 space-y-2">
                  <svg className="w-10 h-10 text-gray-200" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                  <p className="text-xs text-gray-400 italic">No hay suficientes datos para este período.</p>
                </div>
              )}
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <h2 className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                  Tiempo medio de primera respuesta de los administradores (minutos)
                  <InfoIcon />
                </h2>
                <ExportButton />
              </div>
              <div className="h-64 w-full flex items-center justify-center relative">
                {RADIAL_FIRST_RESPONSE_DATA.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <RadialBarChart
                      cx="50%"
                      cy="45%"
                      innerRadius="20%"
                      outerRadius="90%"
                      barSize={12}
                      data={RADIAL_FIRST_RESPONSE_DATA}
                      startAngle={90}
                      endAngle={-270}
                    >
                      <RadialBar
                        background={{ fill: '#f8f9fa' }}
                        dataKey="value"
                        cornerRadius={10}
                      />
                      <Tooltip content={<RadialTooltip />} />
                      <Legend
                        iconSize={10}
                        layout="horizontal"
                        verticalAlign="bottom"
                        align="center"
                        wrapperStyle={{ fontSize: '10px', marginTop: '10px' }}
                      />
                    </RadialBarChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-xs text-gray-400 italic">Ningún administrador ha respondido todavía en este período.</p>
                )}
              </div>
            </div>

          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

            <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <h2 className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                  Tiempo medio de respuesta de los administradores (minutos)
                  <InfoIcon />
                </h2>
                <ExportButton />
              </div>
              <div className="h-64 w-full flex items-center justify-center relative">
                {RADIAL_RESPONSE_DATA.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <RadialBarChart
                      cx="50%"
                      cy="45%"
                      innerRadius="20%"
                      outerRadius="90%"
                      barSize={12}
                      data={RADIAL_RESPONSE_DATA}
                      startAngle={90}
                      endAngle={-270}
                    >
                      <RadialBar
                        background={{ fill: '#f8f9fa' }}
                        dataKey="value"
                        cornerRadius={10}
                      />
                      <Tooltip content={<RadialTooltip />} />
                      <Legend
                        iconSize={10}
                        layout="horizontal"
                        verticalAlign="bottom"
                        align="center"
                        wrapperStyle={{ fontSize: '10px', marginTop: '10px' }}
                      />
                    </RadialBarChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-xs text-gray-400 italic">Ningún administrador ha respondido todavía en este período.</p>
                )}
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col justify-between min-h-[280px]">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <h2 className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                  Duración media de una conversación (Minutos)
                  <InfoIcon />
                </h2>
                <ExportButton />
              </div>
              {conversationDurationsMin.length > 0 ? (
                <div className="flex-1 flex items-center justify-center flex-col text-center p-6 space-y-1.5">
                  <p className="text-4xl font-black text-gray-900 tracking-tight">{formatMinutes(overallDurationAvgMin)}</p>
                  <p className="text-[10px] text-gray-400">Promedio de {conversationDurationsMin.length} conversación{conversationDurationsMin.length === 1 ? '' : 'es'}</p>
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center flex-col text-center p-6 space-y-2">
                  <svg className="w-10 h-10 text-gray-200" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                  <p className="text-xs text-gray-400 italic">No hay suficientes datos para este período.</p>
                </div>
              )}
            </div>

          </div>

          {planAccess.can('advancedAnalytics') ? (
          <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4 flex-wrap gap-2">
              <h2 className="text-xs font-bold text-gray-900">Estadísticas de asesores</h2>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center bg-gray-50 border border-gray-200 rounded-lg p-0.5 text-[10px] font-semibold">
                  {[7, 14, 30].map(d => (
                    <button
                      key={d}
                      onClick={() => setAgentStatsDays(d)}
                      className={`px-2.5 py-1 rounded-md transition-colors ${agentStatsDays === d ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}
                    >
                      {d}d
                    </button>
                  ))}
                </div>
                <div className="flex items-center bg-gray-50 border border-gray-200 rounded-lg p-0.5 text-[10px] font-semibold">
                  <button
                    onClick={() => setAgentStatsGroupBy('day')}
                    className={`px-2.5 py-1 rounded-md transition-colors ${agentStatsGroupBy === 'day' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}
                  >
                    Día
                  </button>
                  <button
                    onClick={() => setAgentStatsGroupBy('week')}
                    className={`px-2.5 py-1 rounded-md transition-colors ${agentStatsGroupBy === 'week' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}
                  >
                    Semana
                  </button>
                </div>
                <ExportButton />
              </div>
            </div>

            {agentStatsLoading && !agentStatsData ? (
              <div className="flex-1 flex items-center justify-center p-10">
                <RefreshCw className="w-5 h-5 text-gray-300 animate-spin" />
              </div>
            ) : agentStatsError ? (
              <div className="flex-1 flex items-center justify-center p-6 text-xs text-gray-400 italic">{agentStatsError}</div>
            ) : !agentStatsData || agentStatsData.agents.length === 0 ? (
              <div className="flex-1 flex items-center justify-center p-6 text-xs text-gray-400 italic">Aún no hay mensajes de asesores registrados.</div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 mb-5">
                  {agentStatsData.agents.map((agent, idx) => (
                    <div key={agent.name} className="border border-gray-100 rounded-xl p-3.5 flex flex-col gap-1.5">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: AGENT_COLORS[idx % AGENT_COLORS.length] }} />
                        <span className="text-xs font-bold text-gray-900 truncate">{agent.name}</span>
                      </div>
                      <span className={`inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide w-fit px-1.5 py-0.5 rounded-full ${agent.isActive ? 'bg-green-50 text-green-600' : 'bg-gray-100 text-gray-400'}`}>
                        <Circle className={`w-1.5 h-1.5 ${agent.isActive ? 'fill-green-500 text-green-500' : 'fill-gray-300 text-gray-300'}`} />
                        {agent.isActive ? 'Activo ahora' : 'Sin actividad'}
                      </span>
                      <div className="flex items-baseline gap-1 mt-1">
                        <span className="text-lg font-extrabold text-gray-900">{agent.messagesToday}</span>
                        <span className="text-[10px] text-gray-400">hoy</span>
                      </div>
                      <p className="text-[10px] text-gray-400">{agent.messagesRange} en últimos {agentStatsData.days} días</p>
                      <p className="text-[10px] text-gray-400">Último mensaje: {formatLastSeen(agent.minutesSinceLastMessage)}</p>
                      <p className="text-[10px] text-gray-500 font-medium" title="Respuestas que dio este asesor a consultas de Súper Asistente">
                        🦸 Súper Asistente: {agent.superassistantToday} hoy · {agent.superassistantRange} en {agentStatsData.days} días
                      </p>
                    </div>
                  ))}
                </div>

                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={agentChartData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 9, fill: '#9ca3af' }} axisLine={false} tickLine={false} allowDecimals={false} />
                      <Tooltip content={<CustomTooltip />} />
                      <Legend wrapperStyle={{ fontSize: 9 }} />
                      {agentStatsData.agents.map((agent, idx) => (
                        <Bar key={agent.name} dataKey={agent.name} stackId="agents" fill={AGENT_COLORS[idx % AGENT_COLORS.length]} />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="mt-6 pt-5 border-t border-gray-100">
                  <h3 className="text-[11px] font-bold text-gray-700 mb-3">
                    Racha máxima sin responder por {agentStatsGroupBy === 'week' ? 'semana' : 'día'}
                  </h3>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={agentGapChartData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                        <YAxis
                          tick={{ fontSize: 9, fill: '#9ca3af' }}
                          axisLine={false}
                          tickLine={false}
                          allowDecimals={false}
                          tickFormatter={(v: number) => v >= 60 ? `${Math.round(v / 60)}h` : `${v}m`}
                        />
                        <Tooltip content={<GapTooltip />} />
                        <Legend wrapperStyle={{ fontSize: 9 }} />
                        {agentStatsData.agents.map((agent, idx) => (
                          <Line
                            key={agent.name}
                            type="monotone"
                            dataKey={agent.name}
                            stroke={AGENT_COLORS[idx % AGENT_COLORS.length]}
                            strokeWidth={2}
                            dot={false}
                            activeDot={{ r: 3 }}
                          />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </>
            )}
          </div>
          ) : (
            <PlanLocked feature="advancedAnalytics" compact />
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

            <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <h2 className="text-xs font-bold text-gray-900">Mensajes enviados por humano/bot</h2>
                <ExportButton />
              </div>
              <div className="h-56 w-full flex items-center justify-center relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={HUMANO_BOT_MESSAGES_DATA}
                      cx="50%"
                      cy="45%"
                      innerRadius={0}
                      outerRadius={70}
                      paddingAngle={0}
                      dataKey="value"
                    >
                      {HUMANO_BOT_MESSAGES_DATA.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.fill} />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomTooltip />} />
                    <Legend iconSize={10} layout="horizontal" verticalAlign="bottom" align="center" wrapperStyle={{ fontSize: '10px' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <h2 className="text-xs font-bold text-gray-900">Conversaciones movidas a humano/bot</h2>
                <ExportButton />
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={CONVS_MOVIDAS_DATA} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fill: '#94a3b8', fontSize: 10 }} />
                    <YAxis tickLine={false} axisLine={false} tick={{ fill: '#94a3b8', fontSize: 10 }} domain={[0, 30]} ticks={[0, 5, 10, 15, 20, 25, 30]} />
                    <Tooltip content={<CustomTooltip />} />
                    <Legend iconSize={10} layout="horizontal" verticalAlign="bottom" align="center" wrapperStyle={{ fontSize: '10px' }} />
                    <Bar dataKey="Humano" stackId="a" fill="#85cbf9" />
                    <Bar dataKey="Bot" stackId="a" fill="#ff789d" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

            <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <h2 className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                  Conversaciones únicas por administradores
                  <InfoIcon />
                </h2>
                <ExportButton />
              </div>
              <div className="h-56 w-full flex items-center justify-center relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={CONVS_UNIQ_ADMINS_DATA}
                      cx="50%"
                      cy="45%"
                      innerRadius={0}
                      outerRadius={70}
                      paddingAngle={0}
                      dataKey="value"
                    >
                      {CONVS_UNIQ_ADMINS_DATA.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.fill} />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomTooltip />} />
                    <Legend iconSize={10} layout="horizontal" verticalAlign="bottom" align="center" wrapperStyle={{ fontSize: '10px' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <h2 className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                  Mensajes enviados por administradores
                  <InfoIcon />
                </h2>
                <ExportButton />
              </div>
              <div className="h-64 w-full flex items-center justify-center relative">
                <ResponsiveContainer width="100%" height="100%">
                  <RadialBarChart
                    cx="50%"
                    cy="45%"
                    innerRadius="20%"
                    outerRadius="90%"
                    barSize={12}
                    data={MSG_ADMINS_RADIAL_DATA}
                    startAngle={90}
                    endAngle={-270}
                  >
                    <RadialBar
                      background={{ fill: '#f8f9fa' }}
                      dataKey="value"
                      cornerRadius={10}
                    />
                    <Tooltip content={<CustomTooltip />} />
                    <Legend
                      iconSize={10}
                      layout="horizontal"
                      verticalAlign="bottom"
                      align="center"
                      wrapperStyle={{ fontSize: '10px', marginTop: '10px' }}
                    />
                  </RadialBarChart>
                </ResponsiveContainer>
              </div>
            </div>

          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

            <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <h2 className="text-xs font-bold text-gray-900">Todos los contactos por canales</h2>
                <ExportButton />
              </div>
              <div className="h-60 w-full flex items-center justify-center relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={CONTACTOS_CANALES_DATA}
                      cx="50%"
                      cy="45%"
                      innerRadius={45}
                      outerRadius={70}
                      paddingAngle={2}
                      dataKey="value"
                    >
                      {CONTACTOS_CANALES_DATA.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.fill} />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomTooltip />} />
                    <Legend iconSize={10} layout="horizontal" verticalAlign="bottom" align="center" wrapperStyle={{ fontSize: '9px', marginTop: '10px' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <h2 className="text-xs font-bold text-gray-900">Nuevos contactos por canales</h2>
                <ExportButton />
              </div>
              <div className="h-60 w-full flex items-center justify-center relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={NUEVOS_CONTACTOS_CANALES_DATA}
                      cx="50%"
                      cy="45%"
                      innerRadius={45}
                      outerRadius={70}
                      paddingAngle={0}
                      dataKey="value"
                    >
                      {NUEVOS_CONTACTOS_CANALES_DATA.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.fill} />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomTooltip />} />
                    <Legend iconSize={10} layout="horizontal" verticalAlign="bottom" align="center" wrapperStyle={{ fontSize: '10px' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

          </div>

        </div>

      </main>
    </div>
  )
}
