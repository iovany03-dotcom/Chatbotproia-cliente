import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { patchBotSettings } from '@/lib/botSettingsWrite'
import { requireBotAccess } from '@/lib/internalAuth'
import { resolveToolProviderModel, callAIProvider, logAIUsage } from '@/lib/aiProviders'
import { MAX_STORED_LEARNINGS, isDuplicateLearning, type SuperassistantLearning } from '@/lib/superassistantTools'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const NOTES_PER_CALL = 30
const BATCH_SIZE = 15

function extractJsonArray(raw: string): any[] {
  const m = String(raw || '').match(/\[[\s\S]*\]/)
  if (!m) return []
  try { const p = JSON.parse(m[0]); return Array.isArray(p) ? p : [] } catch { return [] }
}

export async function POST(request: Request) {
  try {
    const { botId, cursor } = await request.json()
    if (!botId) return NextResponse.json({ error: 'Falta botId.' }, { status: 400 })

    const bearer = request.headers.get('authorization') || ''
    const cronSecrets = [process.env.EMAIL_POLL_SECRET, process.env.CRON_SECRET].filter(Boolean)
    const fromCron = cronSecrets.some(sec => bearer === `Bearer ${sec}`)
    if (!fromCron) {
      const authError = await requireBotAccess(request, botId)
      if (authError) return authError
    }

    const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
    if (!bot) return NextResponse.json({ error: 'El negocio no existe.' }, { status: 404 })
    const settings = bot.settings || {}
    const toolCfg = resolveToolProviderModel(settings, 'superasistente')
    if (!toolCfg) return NextResponse.json({ error: 'No hay ninguna cuenta de IA conectada — conéctala en Ajustes.' }, { status: 409 })

    const existing: SuperassistantLearning[] = Array.isArray(settings.superasistenteLearnings) ? settings.superasistenteLearnings : []

    const nonRecovered = existing.filter(l => !String(l.id || '').startsWith('sa-rec-'))
    const cutoffMs = nonRecovered.reduce((min, l) => {
      const t = l.createdAt ? new Date(l.createdAt).getTime() : NaN
      return Number.isFinite(t) && t < min ? t : min
    }, Date.now())
    const cutoffIso = new Date(cutoffMs).toISOString()

    const fromIso = typeof cursor === 'string' && cursor ? cursor : String(settings.superasistenteRecoverCursor || '1970-01-01T00:00:00Z')

    const { data: notes } = await supabaseAdmin
      .from('messages')
      .select('id, conversation_id, content, created_at')
      .eq('bot_id', botId)
      .eq('is_internal_note', true)
      .like('content', '🦸 [Superasistente]: Respondido%')
      .gt('created_at', fromIso)
      .lt('created_at', cutoffIso)
      .order('created_at', { ascending: true })
      .limit(NOTES_PER_CALL)
    const { count: remainingAfter } = await supabaseAdmin
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('bot_id', botId)
      .eq('is_internal_note', true)
      .like('content', '🦸 [Superasistente]: Respondido%')
      .gt('created_at', notes && notes.length ? notes[notes.length - 1].created_at : fromIso)
      .lt('created_at', cutoffIso)

    const items: { id: string; at: string; question: string; guidance: string; reply: string }[] = []
    for (const n of notes || []) {
      const guidance = String(n.content || '').match(/con esta gu[ií]a: "([\s\S]*)"\s*$/)?.[1]?.trim() || ''
      if (!guidance) continue
      const { data: ask } = await supabaseAdmin
        .from('messages')
        .select('content')
        .eq('conversation_id', n.conversation_id)
        .eq('is_internal_note', true)
        .like('content', '🦸 [Superasistente]: Avisando al equipo%')
        .lt('created_at', n.created_at)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      const question = String(ask?.content || '').match(/Avisando al equipo — "([\s\S]*)"\s*$/)?.[1]?.trim() || ''
      const { data: replyRow } = await supabaseAdmin
        .from('messages')
        .select('content')
        .eq('conversation_id', n.conversation_id)
        .in('sender', ['bot', 'operator'])
        .or('is_internal_note.is.null,is_internal_note.eq.false')
        .lte('created_at', n.created_at)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      items.push({ id: n.id, at: n.created_at, question, guidance, reply: String(replyRow?.content || '').slice(0, 800) })
    }

    const guidelineById = new Map<string, string>()
    for (let i = 0; i < items.length; i += BATCH_SIZE) {
      const batch = items.slice(i, i + BATCH_SIZE)
      try {
        const { text, usage } = await callAIProvider({
          provider: toolCfg.provider,
          apiKey: toolCfg.apiKey,
          model: toolCfg.model,
          systemPrompt: `Vas a convertir varias consultas ya resueltas de un equipo de atención al cliente en líneas guía generales, para que el asistente las reutilice en el futuro con CUALQUIER cliente.

###IMPORTANT — REGLAS ESTRICTAS (aplican a CADA consulta):
- Por cada consulta, genera UNA línea guía general y reutilizable, o null si la instrucción del administrador fue una decisión puntual de esa conversación sin ninguna regla de negocio reutilizable detrás (una cortesía única, una excepción de una sola vez, un dato que solo aplica a ese cliente).
- NUNCA incluyas nombres de personas, fechas de evento, direcciones, teléfonos, ni cantidades o montos que solo apliquen a ESE pedido.
- Debe quedar como una regla o dato de negocio GENERAL (ej. "El envío a la zona norte cuesta $500 por viaje.").

Responde ÚNICAMENTE con un array JSON, un objeto por consulta, en el mismo orden y con el mismo "id": [{"id": "...", "guideline": "..." o null}].`,
          history: [],
          userMessage: JSON.stringify(batch.map(b => ({ id: b.id, question: b.question, guidance: b.guidance, reply: b.reply }))),
          temperature: 0.2,
          maxTokens: 2500
        })
        await logAIUsage(supabaseAdmin, { botId, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow' })
        for (const it of extractJsonArray(text || '')) {
          const g = typeof it?.guideline === 'string' ? it.guideline.trim() : ''
          if (it?.id && g && !g.toUpperCase().includes('SIN_REGLA_GENERAL')) guidelineById.set(String(it.id), g)
        }
      } catch (err) {
        console.error('SUPERASSISTANT_RECOVER: error en un lote', err)
      }
    }

    const accepted: SuperassistantLearning[] = []
    let duplicates = 0
    for (const it of items) {
      const g = guidelineById.get(it.id)
      if (!g) continue
      if (await isDuplicateLearning(botId, toolCfg, g, [...existing, ...accepted])) { duplicates++; continue }
      accepted.push({ id: `sa-rec-${new Date(it.at).getTime()}-${it.id.slice(0, 8)}`, guideline: g, createdAt: it.at })
    }

    const lastNoteAt = (notes || []).length ? notes![notes!.length - 1].created_at : null
    if (accepted.length > 0 || lastNoteAt) {
      await patchBotSettings(botId, fresh => {
        const cur: SuperassistantLearning[] = Array.isArray(fresh.superasistenteLearnings) ? fresh.superasistenteLearnings : []
        const ids = new Set(cur.map(l => l.id))
        const merged = [...cur, ...accepted.filter(a => !ids.has(a.id))]
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
        return {
          superasistenteLearnings: merged.slice(-MAX_STORED_LEARNINGS),
          ...(lastNoteAt ? { superasistenteRecoverCursor: lastNoteAt } : {})
        }
      })
    }

    const processed = (notes || []).length
    return NextResponse.json({
      processed,
      recovered: accepted.length,
      duplicates,
      discarded: items.length - guidelineById.size + (processed - items.length),
      nextCursor: processed ? notes![processed - 1].created_at : null,
      remaining: remainingAfter || 0
    })
  } catch (err: any) {
    console.error('Error in /api/superasistente/recover-learnings:', err)
    return NextResponse.json({ error: err.message || 'Error interno al recuperar aprendizajes.' }, { status: 500 })
  }
}
