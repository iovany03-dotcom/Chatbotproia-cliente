import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { callAIProvider, resolveToolProviderModel, logAIUsage } from '@/lib/aiProviders'

const MAX_IMAGES = 6

export function parseMatchingIndexes(text: string, count: number): number[] | null {
  const m = String(text || '').match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const parsed = JSON.parse(m[0])
    const arr = Array.isArray(parsed?.coinciden) ? parsed.coinciden : null
    if (!arr) return null
    return Array.from(new Set(arr.map((n: any) => Number(n) - 1).filter((i: number) => Number.isInteger(i) && i >= 0 && i < count))) as number[]
  } catch {
    return null
  }
}

export async function filterImagesBySubject(opts: { botId: string; settings: any; urls: string[]; subject: string }): Promise<string[]> {
  const urls = opts.urls.slice(0, MAX_IMAGES)
  const subject = String(opts.subject || '').trim()
  if (urls.length === 0 || !subject) return urls
  const cfg = resolveToolProviderModel(opts.settings, 'cotizador')
  if (!cfg || cfg.provider.id === 'deepseek') return urls
  try {
    const { text, usage } = await callAIProvider({
      provider: cfg.provider,
      apiKey: cfg.apiKey,
      model: cfg.model,
      systemPrompt: `Clasificas fotos para un cotizador. Solo cuentan las fotos que muestran: ${subject}. NO cuentan comprobantes o recibos de pago, capturas de pantalla, documentos, conversaciones, ni fotos de otra cosa. Responde SOLO con JSON: {"coinciden":[números de las fotos que sí cuentan]} (lista vacía si ninguna).`,
      history: [],
      userMessage: `Hay ${urls.length} foto(s), numeradas en orden. ¿Cuáles muestran ${subject}?`,
      temperature: 0,
      maxTokens: 100,
      extraImages: urls.map((url, i) => ({ url, caption: `Foto ${i + 1}` }))
    })
    await logAIUsage(supabaseAdmin, { botId: opts.botId, provider: cfg.provider, model: cfg.model, usage, source: 'flow' })
    const idx = parseMatchingIndexes(text, urls.length)
    if (!idx) return urls
    return urls.filter((_, i) => idx.includes(i))
  } catch (err) {
    console.error('QUOTE_IMAGE_FILTER: no se pudieron clasificar las fotos:', err)
    return urls
  }
}
