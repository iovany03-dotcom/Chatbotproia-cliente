import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { patchBotSettings } from '@/lib/botSettingsWrite'
import { callAIProvider, resolveToolProviderModel, logAIUsage } from '@/lib/aiProviders'
import type { QuoterLearning } from '@/lib/quoterTools'

const MAX_STORED_QUOTER_LEARNINGS = 200

type QuoteItemRow = { name: string; quantity: number; unit?: string; unitPrice: number; subtotal: number }

function breakdown(items: QuoteItemRow[], currency: string): string {
  if (!items.length) return '(sin elementos)'
  return items.map(it => `- ${it.name}: ${it.quantity}${it.unit ? ` ${it.unit}` : ''} x ${currency}${it.unitPrice} = ${currency}${it.subtotal}`).join('\n')
}

export async function learnFromQuoterCorrection(opts: {
  botId: string
  draft: any
  itemsBefore: QuoteItemRow[]
  itemsAfter: QuoteItemRow[]
  correctionText: string
  adminName?: string
}): Promise<void> {
  try {
    const { botId, draft } = opts
    const correction = String(opts.correctionText || '').trim()
    if (!correction) return
    const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
    const settings = bot?.settings || {}
    if (settings?.quoter?.learningEnabled !== true) return
    const toolCfg = resolveToolProviderModel(settings, 'cotizador')
    if (!toolCfg) return

    const existing: QuoterLearning[] = Array.isArray(settings.quoter?.learnings) ? settings.quoter.learnings : []
    const currency = String(draft?.currency || '$')
    const imageUrl = draft?.image_url
      || (Array.isArray(draft?.image_urls) && draft.image_urls.length > 0 ? String(draft.image_urls[draft.image_urls.length - 1]) : '')

    const systemPrompt = `Eres el auditor del Cotizador de un negocio de decoración para eventos. Un asesor humano corrigió una cotización que armó la IA. Tu trabajo es decidir si esa corrección enseña algo que la IA deba aplicar SOLA en cotizaciones futuras de OTROS clientes.

COTIZACIÓN ANTES DE LA CORRECCIÓN:
${breakdown(opts.itemsBefore, currency)}

LO QUE PIDIÓ EL ASESOR:
"${correction}"

COTIZACIÓN DESPUÉS DE LA CORRECCIÓN:
${breakdown(opts.itemsAfter, currency)}
${imageUrl ? '\nTe adjunto la foto sobre la que se cotizó.' : '\n(Esta cotización no tiene foto.)'}

APRENDIZAJES QUE YA EXISTEN (no repitas ninguno, ni uno que diga lo mismo con otras palabras):
${existing.length > 0 ? existing.map(l => `- ${l.text}`).join('\n') : '(ninguno)'}

Reglas:
- Solo propón algo REUTILIZABLE. NO propongas nada si la corrección fue una decisión puntual de este cliente: un precio especial o descuento para él, un ajuste a su presupuesto, una cantidad que pidió el cliente, un cambio porque el cliente cambió de idea, o una pregunta.
- "regla": algo que no depende de la foto. Ej. "Siempre agrega la transportación según la zona del cliente", "El sillón trono se cobra a $1,500" (solo si el asesor dio ese precio como precio de lista, no como descuento).
- "visual": algo que depende de lo que se ve en la foto. Escríbelo como un criterio de lo que se VE, para que sirva en otras fotos. Ej. "No cobres maniobra de escalera cuando la decoración está a nivel de piso (mamparas, arcos o guirnaldas de pie) y no hay nada colgado ni pegado al techo". Solo propón "visual" si hay foto y si la mirarla explica la corrección.
- Nunca menciones al cliente, su nombre, su fecha ni su dirección.
- Máximo 2 aprendizajes, cada uno en una o dos oraciones claras.

Responde ÚNICAMENTE con JSON válido, sin texto extra:
{"aprendizajes":[{"tipo":"regla" o "visual","texto":"..."}]}
Si no hay nada reutilizable: {"aprendizajes":[]}`

    const { text, usage } = await callAIProvider({
      provider: toolCfg.provider,
      apiKey: toolCfg.apiKey,
      model: toolCfg.model,
      systemPrompt,
      history: [],
      userMessage: 'Analiza la corrección y responde solo el JSON.',
      temperature: 0,
      maxTokens: 500,
      ...(imageUrl ? { imageUrl } : {})
    })
    await logAIUsage(supabaseAdmin, { botId, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow' })

    const jsonMatch = (text || '').match(/\{[\s\S]*\}/)
    if (!jsonMatch) return
    const parsed = JSON.parse(jsonMatch[0])
    const proposals: { tipo?: string; texto?: string }[] = Array.isArray(parsed?.aprendizajes) ? parsed.aprendizajes.slice(0, 2) : []
    const existingTexts = new Set(existing.map(l => l.text.trim().toLowerCase()))
    const now = new Date().toISOString()
    const fresh: QuoterLearning[] = proposals
      .map((p, i) => ({ kind: p?.tipo === 'visual' && imageUrl ? 'visual' as const : 'rule' as const, text: String(p?.texto || '').trim(), i }))
      .filter(p => p.text && !existingTexts.has(p.text.toLowerCase()))
      .map(p => ({
        id: `ql-${Date.now()}-${p.i}`,
        kind: p.kind,
        text: p.text,
        ...(p.kind === 'visual' ? { imageUrl } : {}),
        status: 'pending' as const,
        createdAt: now,
        ...(opts.adminName ? { createdBy: opts.adminName } : {}),
        correction,
        ...(draft?.conversation_id ? { conversationId: draft.conversation_id } : {}),
        ...(draft?.id ? { quoteId: draft.id } : {})
      }))
    if (fresh.length === 0) return

    await patchBotSettings(botId, freshSettings => {
      const freshQuoter = freshSettings.quoter || {}
      const current: QuoterLearning[] = Array.isArray(freshQuoter.learnings) ? freshQuoter.learnings : []
      return { quoter: { ...freshQuoter, learnings: [...current, ...fresh].slice(-MAX_STORED_QUOTER_LEARNINGS) } }
    })

    if (draft?.conversation_id) {
      await supabaseAdmin.from('messages').insert({
        conversation_id: draft.conversation_id,
        bot_id: botId,
        sender: 'bot',
        content: `🧮 [Cotizador]: Aprendizaje propuesto a partir de la corrección${opts.adminName ? ` de ${opts.adminName}` : ''} — apruébalo en Herramientas → Cotizador → Aprendizajes: ${fresh.map(l => `"${l.text}"`).join(' · ')}`,
        is_internal_note: true
      })
    }
  } catch (err) {
    console.error('QUOTER_LEARNING: Error proponiendo un aprendizaje:', err)
  }
}
