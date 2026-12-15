import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { getSignedInUser } from '@/lib/serverAuth'
import { findAdminForUser } from '@/lib/adminPermissions'
import { resolveToolProviderModel, callAIProvider, callAIProviderWithTools, type AIChatTurn } from '@/lib/aiProviders'
import { buildQuoterToolDefinitions, buildQuoterExecutor, getQuoterRecognitionImages, TEST_QUOTER_SYSTEM_PROMPT } from '@/lib/quoterTools'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: botId } = await params
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const body = await request.json().catch(() => null)
    const history: AIChatTurn[] = Array.isArray(body?.history)
      ? body.history
          .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && typeof m?.content === 'string')
          .map((m: any) => ({ role: m.role, content: m.content }))
      : []
    const userMessage = typeof body?.userMessage === 'string' ? body.userMessage : ''
    const imageUrl = typeof body?.imageUrl === 'string' ? body.imageUrl : undefined
    if (!userMessage.trim() && !imageUrl) {
      return NextResponse.json({ error: 'Falta el mensaje o la imagen a probar.' }, { status: 400 })
    }

    const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
    if (!bot) return NextResponse.json({ error: 'El negocio no existe.' }, { status: 404 })
    const settings = bot.settings || {}
    const quoter = settings.quoter || {}

    const toolConfig = resolveToolProviderModel(settings, 'cotizador')
    if (!toolConfig) {
      return NextResponse.json({ error: 'No hay ninguna cuenta de IA conectada. Ve a Ajustes → Integraciones y conecta OpenAI, Claude, Gemini o DeepSeek.' }, { status: 409 })
    }

    const user = await getSignedInUser()
    let testedBy: string | null = null
    if (user) {
      const admin = findAdminForUser(settings, user)
      testedBy = admin?.name?.trim() || user.email || null
    }

    const tools = buildQuoterToolDefinitions(quoter)
    const executor = buildQuoterExecutor({
      settings: quoter,
      logQuote: async (entry) => {
        await supabaseAdmin.from('quoter_quotes').insert({
          bot_id: botId,
          conversation_id: null,
          contact_id: null,
          currency: entry.currency,
          total: entry.total,
          items: entry.items,
          not_found: entry.notFound,
          note: entry.note || null,
          is_test: true,
          tested_by: testedBy
        })
      }
    })

    const callParams = {
      provider: toolConfig.provider,
      apiKey: toolConfig.apiKey,
      model: toolConfig.model,
      systemPrompt: TEST_QUOTER_SYSTEM_PROMPT,
      history,
      userMessage: userMessage || '(el cliente mandó una foto sin texto)',
      temperature: 0.4,

      maxTokens: 8000,
      imageUrl,
      extraImages: getQuoterRecognitionImages(quoter)
    }

    const { text: reply } = tools.length > 0
      ? await callAIProviderWithTools({ ...callParams, tools, executeTool: executor })
      : await callAIProvider(callParams)

    const fallbackReply = 'No pude generar una respuesta — probablemente el límite de tokens se agotó antes de terminar (con foto + catálogo grande puede pasar). Intenta de nuevo; si se repite, prueba con un catálogo más corto o una descripción por texto.'
    return NextResponse.json({ reply: reply || fallbackReply })
  } catch (err: any) {
    console.error('COTIZADOR_TEST: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado.' }, { status: 500 })
  }
}
