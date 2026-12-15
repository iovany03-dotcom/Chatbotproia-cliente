import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { isSuperAdminEmail } from '@/lib/authConfig'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

export const dynamic = 'force-dynamic'

async function getSignedInUser(): Promise<{ id: string; email: string | null } | null> {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return cookieStore.get(name)?.value
        },
        set(name: string, value: string, options: any) {
          cookieStore.set({ name, value, ...options })
        },
        remove(name: string, options: any) {
          cookieStore.set({ name, value: '', ...options })
        }
      }
    }
  )
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user?.id) return null
  return { id: user.id, email: (user.email || '').trim().toLowerCase() || null }
}

export async function GET() {
  const user = await getSignedInUser()
  if (!user || !isSuperAdminEmail(user.email)) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
  }

  try {
    const [{ data: bots }, { data: contacts }, { data: conversations }, { data: flows }] = await Promise.all([
      supabaseAdmin.from('bots').select('id, name, settings'),
      supabaseAdmin.from('contacts').select('bot_id'),
      supabaseAdmin.from('conversations').select('id, bot_id'),
      supabaseAdmin.from('flows').select('id, bot_id, nodes')
    ])

    const conversationBotId = new Map((conversations || []).map(c => [c.id, c.bot_id as string | null]))
    const conversationIds = (conversations || []).map(c => c.id)

    const windowStart = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString()
    const { data: recentMessages } = conversationIds.length
      ? await supabaseAdmin
          .from('messages')
          .select('conversation_id, attachments, created_at')
          .gte('created_at', windowStart)
      : { data: [] as any[] }

    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString()
    const { data: aiUsage } = await supabaseAdmin
      .from('ai_usage_log')
      .select('bot_id, provider, model, source, input_tokens, output_tokens, created_at')
      .gte('created_at', windowStart)

    type ModelUsage = { provider: string; model: string; calls: number; inputTokens: number; outputTokens: number }
    type BotUsage = {
      botId: string
      botName: string
      contacts: number
      conversations: number
      messages90d: number
      images90d: number
      aiTokensMonth: number
      aiTokensAllWindow: number
      aiByProviderMonth: Record<string, number>
      aiByModelMonth: Record<string, ModelUsage>
      recommendations: string[]
    }

    const usageByBot = new Map<string, BotUsage>()
    const getOrInit = (botId: string, botName: string): BotUsage => {
      let entry = usageByBot.get(botId)
      if (!entry) {
        entry = { botId, botName, contacts: 0, conversations: 0, messages90d: 0, images90d: 0, aiTokensMonth: 0, aiTokensAllWindow: 0, aiByProviderMonth: {}, aiByModelMonth: {}, recommendations: [] }
        usageByBot.set(botId, entry)
      }
      return entry
    }

    const botNameById = new Map((bots || []).map(b => [b.id, b.name]))
    for (const b of bots || []) getOrInit(b.id, b.name)

    for (const c of contacts || []) {
      if (!c.bot_id) continue
      getOrInit(c.bot_id, botNameById.get(c.bot_id) || 'Cuenta eliminada').contacts++
    }
    for (const c of conversations || []) {
      if (!c.bot_id) continue
      getOrInit(c.bot_id, botNameById.get(c.bot_id) || 'Cuenta eliminada').conversations++
    }
    for (const m of recentMessages || []) {
      const botId = conversationBotId.get(m.conversation_id)
      if (!botId) continue
      const entry = getOrInit(botId, botNameById.get(botId) || 'Cuenta eliminada')
      entry.messages90d++
      if (Array.isArray(m.attachments) && m.attachments.length > 0) entry.images90d++
    }

    for (const u of aiUsage || []) {
      if (!u.bot_id) continue
      const entry = getOrInit(u.bot_id, botNameById.get(u.bot_id) || 'Cuenta eliminada')
      const inTok = u.input_tokens || 0
      const outTok = u.output_tokens || 0
      const tokens = inTok + outTok
      entry.aiTokensAllWindow += tokens
      if (u.created_at >= monthStart) {
        entry.aiTokensMonth += tokens
        entry.aiByProviderMonth[u.provider] = (entry.aiByProviderMonth[u.provider] || 0) + tokens
        const modelKey = `${u.provider}:${u.model || 'desconocido'}`
        const modelEntry = entry.aiByModelMonth[modelKey] || { provider: u.provider, model: u.model || 'desconocido', calls: 0, inputTokens: 0, outputTokens: 0 }
        modelEntry.calls++
        modelEntry.inputTokens += inTok
        modelEntry.outputTokens += outTok
        entry.aiByModelMonth[modelKey] = modelEntry
      }
    }

    const PREMIUM_CLAUDE_MODELS = new Set(['claude-opus-4-8', 'claude-opus-4-7', 'claude-opus-4-6', 'claude-opus-4-5'])
    const PREMIUM_OPENAI_MODELS = new Set(['gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.5', 'o3-pro', 'o3', 'o1'])
    const flowsByBot = new Map<string, any[]>()
    for (const f of flows || []) {
      if (!f.bot_id) continue
      const arr = flowsByBot.get(f.bot_id) || []
      arr.push(f)
      flowsByBot.set(f.bot_id, arr)
    }
    for (const b of bots || []) {
      const entry = getOrInit(b.id, b.name)
      const settings = (b as any).settings || {}
      const fallbackFlowId = settings.fallbackFlow
      const botFlows = flowsByBot.get(b.id) || []
      const mainFlow = fallbackFlowId ? botFlows.find(f => f.id === fallbackFlowId) : null
      let mainAction: any = null
      for (const node of mainFlow?.nodes || []) {
        if (node.type !== 'actionsNode') continue
        const found = (node.data?.actions || []).find((a: any) => a.type === 'aiResponse' || a.type === 'openai' || a.type === 'gemini' || a.type === 'deepseek')
        if (found) { mainAction = found; break }
      }
      if (mainAction) {
        const model = mainAction.model || ''
        if (PREMIUM_CLAUDE_MODELS.has(model) || PREMIUM_OPENAI_MODELS.has(model)) {
          entry.recommendations.push(`El nodo "Respuesta con IA" del Flujo Principal usa ${model} — el nivel más caro de su proveedor. Revisa si Sonnet/GPT-4.1 (mucho más barato) da resultados igual de buenos para este flujo.`)
        }
        const maxTok = Number(mainAction.maxTokens)
        const modelKey = `${mainAction.provider || ''}:${model}`
        const modelUsage = entry.aiByModelMonth[modelKey]
        const avgOutput = modelUsage && modelUsage.calls > 0 ? modelUsage.outputTokens / modelUsage.calls : null
        if (Number.isFinite(maxTok) && maxTok >= 3000 && avgOutput !== null && avgOutput > 0 && maxTok > avgOutput * 4) {
          entry.recommendations.push(`"Maximum tokens de salida" está en ${maxTok} pero el promedio real de respuesta es ~${Math.round(avgOutput)} tokens — es solo un techo de seguridad sobredimensionado, bajarlo no afecta respuestas normales.`)
        }
        const promptLen = typeof mainAction.prompt === 'string' ? mainAction.prompt.length : 0
        const hasMarkerReplacements = Array.isArray(mainAction.markerReplacements) && mainAction.markerReplacements.length > 0
        if (promptLen > 15000 && !hasMarkerReplacements) {
          entry.recommendations.push(`El prompt del Flujo Principal tiene ${promptLen.toLocaleString('es-MX')} caracteres. Si hay bloques de texto fijo que la IA deba reproducir siempre igual (legales, condiciones, beneficios), considera moverlos a un marcador fijo (act.markerReplacements) en vez de pedirle a la IA que los regenere cada vez.`)
        }
      }
      const aiTools = settings.aiTools || {}
      if (aiTools.sentimentAnalyzer || aiTools.objectionHandling || aiTools.leadClassifier || aiTools.dataExtractor || aiTools.languageTranslator) {
        entry.recommendations.push('Tiene Herramientas Cognitivas activas (Sentiment/Objection/Lead Classifier/Data Extractor/Translator) — hacen su propia llamada de IA que hoy NO se registra en esta tabla, así que el gasto real es más alto de lo que se ve aquí.')
      }
    }

    const result = Array.from(usageByBot.values())
      .map(b => ({ ...b, aiByModelMonth: Object.values(b.aiByModelMonth) }))
      .sort((a, b) => b.aiTokensMonth - a.aiTokensMonth)
    return NextResponse.json({ bots: result, windowDays: 90 })
  } catch (err: any) {
    console.error('Error building resource usage dashboard:', err)
    return NextResponse.json({ error: err.message || 'Error interno.' }, { status: 500 })
  }
}
