import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { matchSessionByCufValueDetailed } from '@/lib/calendarTools'
import { matchSessionWithAI } from '@/lib/cognitiveTools'
import { resolveToolProviderModel } from '@/lib/aiProviders'

export const dynamic = 'force-dynamic'

function resolveEventTemplates(text: string, variables: Record<string, any>): string {
  if (!text) return text
  return text.replace(/{{([^}]+)}}/g, (_match, p1) => {
    const varName = p1.trim()
    if (variables[varName] !== undefined) return String(variables[varName])
    const normalizedVar = varName.toLowerCase().replace(/[\s_-]/g, '')
    const targetKey = Object.keys(variables).find(k => k.toLowerCase().replace(/[\s_-]/g, '') === normalizedVar)
    return targetKey && variables[targetKey] !== undefined ? String(variables[targetKey]) : ''
  })
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const botId = searchParams.get('botId')
  const eventTypeId = searchParams.get('eventTypeId')
  const contactId = searchParams.get('contactId')
  if (!botId || !eventTypeId) return NextResponse.json({ error: 'Faltan parámetros.' }, { status: 400 })

  try {
    const { data: bot, error: botErr } = await supabaseAdmin.from('bots').select('*').eq('id', botId).single()
    if (botErr || !bot) throw new Error('Bot no encontrado.')

    const eventTypes = bot.settings?.bookingEventTypes || []
    const eventType = eventTypes.find((e: any) => e.id === eventTypeId)
    if (!eventType) throw new Error('Tipo de evento no encontrado.')
    if (eventType.active === false) throw new Error('Este calendario ya no está disponible para reservar.')

    let firstName: string | null = null
    let variables: Record<string, any> = {}
    if (contactId) {
      const { data: c } = await supabaseAdmin.from('contacts').select('first_name, variables').eq('id', contactId).single()
      firstName = c?.first_name || null
      variables = c?.variables || {}
      if (firstName && variables.first_name === undefined) variables = { ...variables, first_name: firstName }
    }

    const sessions = (eventType.ai?.sessions || []).map((s: any) => ({
      id: s.id,
      name: resolveEventTemplates(s.name, variables),
      durationMinutes: s.durationMinutes
    }))
    const sessionCufKey = eventType.ai?.sessionCufKey || null
    let resolvedSession: { id: string; name: string; durationMinutes: number } | null = null
    if (sessions.length > 0 && sessionCufKey && variables[sessionCufKey]) {
      const rawSessionValue = String(variables[sessionCufKey])
      const { match, candidates } = matchSessionByCufValueDetailed<{ id: string; name: string; durationMinutes: number }>(sessions, rawSessionValue)
      resolvedSession = match || null

      if (!resolvedSession && candidates.length > 1) {
        const toolCfg = resolveToolProviderModel(bot.settings, 'aiTriggers')
        if (toolCfg) {
          const matchedId = await matchSessionWithAI(toolCfg, candidates, rawSessionValue)
          resolvedSession = (matchedId && candidates.find(c => c.id === matchedId)) || null

          if (resolvedSession && contactId) {
            await supabaseAdmin.from('contacts').update({ variables: { ...variables, [sessionCufKey]: resolvedSession.name } }).eq('id', contactId)
          }
        }
      }

      if (resolvedSession) variables = { ...variables, [sessionCufKey]: resolvedSession.name }
    }

    const missingFields = (eventType.ai?.collectFields || [])
      .filter((f: any) => f?.key && !variables[f.key]?.toString()?.trim())
      .map((f: any) => ({ key: f.key, question: f.question || '' }))

    return NextResponse.json({
      botName: bot.name,
      eventType: {
        id: eventType.id,
        name: resolveEventTemplates(eventType.name, variables),
        description: resolveEventTemplates(eventType.description, variables),
        timezone: eventType.timezone,
        location: eventType.location,
        restrictions: eventType.restrictions
      },
      firstName,
      sessions,
      resolvedSession,

      sessionCufKey,
      missingFields
    })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error desconocido' }, { status: 400 })
  }
}
