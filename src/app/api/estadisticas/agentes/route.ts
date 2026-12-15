import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'

const ACTIVE_THRESHOLD_MINUTES = 20
const TIMEZONE = 'America/Mexico_City'

function normalizeName(name: string): string {
  return name.trim().toLowerCase()
}

function superassistantResponder(content: string): string | null {
  const m = content.match(/^🦸 \[Superasistente\]: (?:Respondido|Enviados?|Correo enviado|Plantilla de WhatsApp "[^"]*" enviada) por (.+?)(?: con | a | el archivo | \d+ archivos|,|\.|:|$)/)
  return m ? m[1].trim() : null
}

function buildDayKeys(days: number): string[] {
  const keys: string[] = []
  const now = new Date()
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000)
    const key = d.toLocaleDateString('en-CA', { timeZone: TIMEZONE })
    keys.push(key)
  }
  return keys
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const botId = searchParams.get('botId')
    const days = Math.min(Math.max(parseInt(searchParams.get('days') || '30', 10) || 30, 7), 90)

    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { data: botRow } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
    if (!botRow) return NextResponse.json({ error: 'Bot no encontrado.' }, { status: 404 })
    const admins: any[] = Array.isArray(botRow.settings?.admins) ? botRow.settings.admins : []

    const dayKeys = buildDayKeys(days)
    const windowStart = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

    const [{ data: windowMessages }, { data: allOperatorMessages }, { data: superassistantNotes }] = await Promise.all([
      supabaseAdmin
        .from('messages')
        .select('created_at, payload')
        .eq('bot_id', botId)
        .eq('sender', 'operator')
        .gte('created_at', windowStart),

      supabaseAdmin
        .from('messages')
        .select('created_at, payload')
        .eq('bot_id', botId)
        .eq('sender', 'operator')
        .order('created_at', { ascending: false })
        .limit(2000),
      supabaseAdmin
        .from('messages')
        .select('created_at, content')
        .eq('bot_id', botId)
        .eq('is_internal_note', true)
        .like('content', '🦸 [Superasistente]:%')
        .not('content', 'like', '%Avisando al equipo%')
        .gte('created_at', windowStart)
        .limit(5000)
    ])

    const displayNameByNormalized = new Map<string, string>()
    for (const a of admins) {
      const rawName = String(a?.name || '').trim()
      if (rawName) displayNameByNormalized.set(normalizeName(rawName), rawName)
    }

    type AgentAgg = {
      normalized: string
      name: string
      dailyCounts: Map<string, number>
      messagesToday: number
      lastMessageAt: string | null
      windowTimestamps: string[]
      superassistantDaily: Map<string, number>
    }
    const agentsByKey = new Map<string, AgentAgg>()
    const getOrInit = (rawName: string): AgentAgg => {
      const normalized = normalizeName(rawName)
      let entry = agentsByKey.get(normalized)
      if (!entry) {
        entry = {
          normalized,
          name: displayNameByNormalized.get(normalized) || rawName.trim(),
          dailyCounts: new Map(dayKeys.map(k => [k, 0])),
          messagesToday: 0,
          lastMessageAt: null,
          windowTimestamps: [],
          superassistantDaily: new Map(dayKeys.map(k => [k, 0]))
        }
        agentsByKey.set(normalized, entry)
      }
      return entry
    }

    const todayKey = dayKeys[dayKeys.length - 1]
    for (const m of windowMessages || []) {
      const rawName = String((m as any).payload?.operator_name || '').trim()
      if (!rawName) continue
      const entry = getOrInit(rawName)
      entry.windowTimestamps.push(m.created_at)
      const dayKey = new Date(m.created_at).toLocaleDateString('en-CA', { timeZone: TIMEZONE })
      if (entry.dailyCounts.has(dayKey)) {
        entry.dailyCounts.set(dayKey, (entry.dailyCounts.get(dayKey) || 0) + 1)
        if (dayKey === todayKey) entry.messagesToday++
      }
    }

    for (const n of superassistantNotes || []) {
      const rawName = superassistantResponder(String((n as any).content || ''))
      if (!rawName) continue
      const entry = getOrInit(rawName)
      const dayKey = new Date(n.created_at).toLocaleDateString('en-CA', { timeZone: TIMEZONE })
      if (entry.superassistantDaily.has(dayKey)) entry.superassistantDaily.set(dayKey, (entry.superassistantDaily.get(dayKey) || 0) + 1)
    }

    const lastSeenByNormalized = new Map<string, string>()
    for (const m of allOperatorMessages || []) {
      const rawName = String((m as any).payload?.operator_name || '').trim()
      if (!rawName) continue
      const normalized = normalizeName(rawName)
      if (!lastSeenByNormalized.has(normalized)) lastSeenByNormalized.set(normalized, m.created_at)
    }

    for (const a of admins) {
      const rawName = String(a?.name || '').trim()
      if (rawName) getOrInit(rawName)
    }
    for (const [normalized, lastAt] of lastSeenByNormalized.entries()) {
      const entry = agentsByKey.get(normalized) || getOrInit(displayNameByNormalized.get(normalized) || normalized)
      entry.lastMessageAt = lastAt
    }

    const now = Date.now()
    const agents = Array.from(agentsByKey.values())

      .filter(entry => displayNameByNormalized.has(entry.normalized))
      .map(entry => {
        const minutesSinceLastMessage = entry.lastMessageAt
          ? Math.round((now - new Date(entry.lastMessageAt).getTime()) / 60000)
          : null

        const sortedTimestamps = [...entry.windowTimestamps].sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
        const maxGapByDay = new Map<string, number>(dayKeys.map(k => [k, 0]))
        for (let i = 1; i < sortedTimestamps.length; i++) {
          const gapMin = (new Date(sortedTimestamps[i]).getTime() - new Date(sortedTimestamps[i - 1]).getTime()) / 60000
          const dayKey = new Date(sortedTimestamps[i]).toLocaleDateString('en-CA', { timeZone: TIMEZONE })
          if (maxGapByDay.has(dayKey)) maxGapByDay.set(dayKey, Math.max(maxGapByDay.get(dayKey) || 0, gapMin))
        }
        if (minutesSinceLastMessage !== null) {
          maxGapByDay.set(todayKey, Math.max(maxGapByDay.get(todayKey) || 0, minutesSinceLastMessage))
        }

        return {
          name: entry.name,
          messagesToday: entry.messagesToday,
          messagesRange: Array.from(entry.dailyCounts.values()).reduce((s, v) => s + v, 0),
          lastMessageAt: entry.lastMessageAt,
          minutesSinceLastMessage,
          isActive: minutesSinceLastMessage !== null && minutesSinceLastMessage <= ACTIVE_THRESHOLD_MINUTES,
          superassistantToday: entry.superassistantDaily.get(todayKey) || 0,
          superassistantRange: Array.from(entry.superassistantDaily.values()).reduce((s, v) => s + v, 0),
          daily: dayKeys.map(date => ({ date, count: entry.dailyCounts.get(date) || 0 })),
          dailyMaxGapMinutes: dayKeys.map(date => ({ date, minutes: Math.round(maxGapByDay.get(date) || 0) }))
        }
      })
      .sort((a, b) => b.messagesRange - a.messagesRange)

    const totalDaily = dayKeys.map(date => ({
      date,
      count: agents.reduce((sum, a) => sum + (a.daily.find(d => d.date === date)?.count || 0), 0)
    }))

    return NextResponse.json({ days, activeThresholdMinutes: ACTIVE_THRESHOLD_MINUTES, agents, totalDaily })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error interno.' }, { status: 500 })
  }
}
