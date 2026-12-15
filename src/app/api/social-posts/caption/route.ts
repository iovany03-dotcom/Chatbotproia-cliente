import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { callAIProvider, resolveToolProviderModel, logAIUsage } from '@/lib/aiProviders'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const botId = body?.botId
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  const brief = String(body?.brief || '').trim().slice(0, 1500)
  const currentCaption = String(body?.currentCaption || '').trim().slice(0, 3000)
  const imageUrl = typeof body?.imageUrl === 'string' && /^https:\/\//.test(body.imageUrl) ? body.imageUrl : undefined
  if (!brief && !currentCaption && !imageUrl) {
    return NextResponse.json({ error: 'Escribe de qué trata la publicación (o agrega una foto) para redactarla.' }, { status: 400 })
  }

  const { data: bot } = await supabaseAdmin.from('bots').select('name, settings').eq('id', botId).maybeSingle()
  if (!bot) return NextResponse.json({ error: 'Bot no encontrado.' }, { status: 404 })
  const toolCfg = resolveToolProviderModel(bot.settings, 'copiloto')
  if (!toolCfg) return NextResponse.json({ error: 'No hay ninguna cuenta de IA conectada — conéctala en Ajustes.' }, { status: 400 })

  const systemPrompt = `Eres el community manager de "${bot.name || 'este negocio'}". Escribe el texto de una publicación para Facebook e Instagram, en español de México, cálido y natural, que invite a escribir por WhatsApp o mensaje directo para cotizar o reservar.
- Máximo unas 120 palabras. Párrafos cortos, de 1 a 3 emojis bien puestos (no uno por línea).
- Termina con 5 a 10 hashtags relevantes en una sola línea.
- Nunca inventes precios, promociones, descuentos, fechas ni datos que no te hayan dado.
- Responde SOLO con el texto de la publicación, sin comillas ni explicaciones.`
  const userMessage = [
    brief ? `De qué trata la publicación: ${brief}` : '',
    currentCaption ? `Texto actual (mejóralo o reescríbelo según la indicación):\n${currentCaption}` : '',
    imageUrl ? 'Te adjunto la foto que se va a publicar; descríbela con naturalidad si ayuda.' : ''
  ].filter(Boolean).join('\n\n')

  try {
    const { text, usage } = await callAIProvider({
      provider: toolCfg.provider,
      apiKey: toolCfg.apiKey,
      model: toolCfg.model,
      systemPrompt,
      history: [],
      userMessage,
      temperature: 0.7,
      maxTokens: 700,
      ...(imageUrl ? { imageUrl } : {})
    })
    await logAIUsage(supabaseAdmin, { botId, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow' })
    const caption = String(text || '').trim().replace(/^["“]|["”]$/g, '')
    if (!caption) return NextResponse.json({ error: 'La IA no devolvió ningún texto — intenta de nuevo.' }, { status: 502 })
    return NextResponse.json({ caption })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'No se pudo redactar el texto.' }, { status: 500 })
  }
}
