import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { patchBotSettings } from '@/lib/botSettingsWrite'
import { requireBotAccess } from '@/lib/internalAuth'
import { resolveToolProviderModel, callAIProvider, logAIUsage } from '@/lib/aiProviders'
import { MAX_STORED_LEARNINGS, type SuperassistantLearning } from '@/lib/superassistantTools'

export const dynamic = 'force-dynamic'

const BATCH_SIZE = 15

function extractJsonArray(raw: string): any[] {
  const trimmed = raw.trim()
  try {
    const parsed = JSON.parse(trimmed)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    const match = trimmed.match(/\[[\s\S]*\]/)
    if (!match) return []
    try {
      const parsed = JSON.parse(match[0])
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
}

export async function POST(request: Request) {
  try {
    const { botId } = await request.json()
    if (!botId) return NextResponse.json({ error: 'Falta botId.' }, { status: 400 })
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
    if (!bot) return NextResponse.json({ error: 'El negocio no existe.' }, { status: 404 })
    const settings = bot.settings || {}

    const existing: any[] = Array.isArray(settings.superasistenteLearnings) ? settings.superasistenteLearnings : []
    const legacy = existing.filter(l => !l.guideline && (l.question || l.reply))
    if (legacy.length === 0) {
      return NextResponse.json({ migrated: 0, dropped: 0, total: existing.length, alreadyDone: true })
    }

    const toolCfg = resolveToolProviderModel(settings, 'superasistente')
    if (!toolCfg) {
      return NextResponse.json({ error: 'No hay ninguna cuenta de IA conectada — conéctala en Ajustes.', status: 409 }, { status: 409 })
    }

    const guidelineById = new Map<string, string | null>()
    for (let i = 0; i < legacy.length; i += BATCH_SIZE) {
      const batch = legacy.slice(i, i + BATCH_SIZE)
      const systemPrompt = `Vas a convertir varias consultas ya resueltas de un equipo de atención al cliente en líneas guía generales, para que otros asesores las reutilicen en el futuro con CUALQUIER cliente.

###IMPORTANT — REGLAS ESTRICTAS (aplican a CADA una de las consultas):
- Por cada consulta, genera UNA línea guía general y reutilizable, o null si la instrucción del administrador fue una decisión puntual de esa conversación sin ninguna regla de negocio reutilizable detrás (ej. una cortesía única, una excepción de una sola vez).
- NUNCA incluyas: nombres de personas, fechas de evento, direcciones, números de teléfono, cantidades o montos que solo apliquen a ESE pedido en particular, ni ningún otro dato que amarre la línea a esa conversación específica.
- Debe quedar como una regla o dato de negocio GENERAL (ej. "El envío a la zona norte cuesta $500 por viaje." en vez de "Se cotizaron 10 mesas para un evento el 29 de septiembre en la zona norte y se cobraron $500 de envío.").

Responde ÚNICAMENTE con un array JSON, un objeto por cada consulta, EN EL MISMO ORDEN y con el MISMO "id" que te dieron, con esta forma exacta: [{"id": "...", "guideline": "..." o null}]. Sin texto antes ni después, sin bloque de código.`
      const userMessage = JSON.stringify(batch.map(l => ({
        id: l.id,
        question: l.question || '',
        guidance: l.guidance || '',
        reply: l.reply || ''
      })))
      try {
        const { text, usage } = await callAIProvider({
          provider: toolCfg.provider,
          apiKey: toolCfg.apiKey,
          model: toolCfg.model,
          systemPrompt,
          history: [],
          userMessage,
          temperature: 0.2,
          maxTokens: 2000
        })
        await logAIUsage(supabaseAdmin, { botId, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow' })
        const parsed = extractJsonArray(text || '')
        for (const item of parsed) {
          if (!item?.id) continue
          const guideline = typeof item.guideline === 'string' ? item.guideline.trim() : null
          guidelineById.set(String(item.id), guideline && !guideline.toUpperCase().includes('SIN_REGLA_GENERAL') ? guideline : null)
        }
      } catch (err) {
        console.error('SUPERASSISTANT_MIGRATE: Error procesando un lote:', err)
      }
    }

    let migrated = 0
    let dropped = 0
    const rewritten: SuperassistantLearning[] = []
    for (const l of existing) {
      if (l.guideline) {
        rewritten.push(l)
        continue
      }
      const guideline = guidelineById.get(String(l.id))
      if (guideline) {
        rewritten.push({ id: l.id, guideline, createdAt: l.createdAt || new Date().toISOString() })
        migrated++
      } else {
        dropped++
      }
    }
    const nextLearnings = rewritten.slice(-MAX_STORED_LEARNINGS)

    await patchBotSettings(botId, () => ({ superasistenteLearnings: nextLearnings }))

    return NextResponse.json({ migrated, dropped, total: existing.length })
  } catch (err: any) {
    console.error('Error in /api/superasistente/migrate-learnings:', err)
    return NextResponse.json({ error: err.message || 'Error interno al migrar los aprendizajes.' }, { status: 500 })
  }
}
