import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { getSignedInUser } from '@/lib/serverAuth'
import { findAdminForUser } from '@/lib/adminPermissions'
import { resolveToolProviderModel, callAIProviderWithTools, type AIChatTurn } from '@/lib/aiProviders'
import {
  buildQuoterToolDefinitions,
  buildQuoterExecutor,
  getQuoterRecognitionImages,
  isQuoterEnabled,
  IMAGE_QUOTE_SYSTEM_PROMPT
} from '@/lib/quoterTools'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const { botId, conversationId, imageUrl, addToExisting } = await request.json()
    if (!botId || !conversationId || !imageUrl) {
      return NextResponse.json({ error: 'Falta botId, conversationId o imageUrl.' }, { status: 400 })
    }
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
    if (!bot) return NextResponse.json({ error: 'El negocio no existe.' }, { status: 404 })
    const settings = bot.settings || {}
    const quoter = settings.quoter || {}
    if (!isQuoterEnabled(quoter)) {
      return NextResponse.json({ error: 'El Cotizador no está activo o no tiene elementos con precio.' }, { status: 409 })
    }

    const { data: conv } = await supabaseAdmin
      .from('conversations')
      .select('id, contact_id')
      .eq('id', conversationId)
      .eq('bot_id', botId)
      .maybeSingle()
    if (!conv) return NextResponse.json({ error: 'Conversación no encontrada.' }, { status: 404 })

    const { data: msgRows } = await supabaseAdmin
      .from('messages')
      .select('sender, content, attachments, created_at')
      .eq('conversation_id', conversationId)
      .or('is_internal_note.is.null,is_internal_note.eq.false')
      .order('created_at', { ascending: false })
      .limit(40)
    const recent = (msgRows || []).slice().reverse()
    const imageBelongsToConversation = recent.some((m: any) =>
      (Array.isArray(m.attachments) ? m.attachments : []).some((a: any) => a?.url === imageUrl)
    )

    const ownStorageOrigin = `${(process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim()}/storage/v1/object/public/`
    const isOwnUrl = (url: string) => ownStorageOrigin.length > '/storage/v1/object/public/'.length && url.startsWith(ownStorageOrigin)
    if (!imageBelongsToConversation && !isOwnUrl(imageUrl)) {
      return NextResponse.json({ error: 'Esa imagen no pertenece a esta conversación.' }, { status: 400 })
    }

    const toolConfig = resolveToolProviderModel(settings, 'cotizador')
    if (!toolConfig) {
      return NextResponse.json({ error: 'No hay ninguna cuenta de IA conectada. Ve a Ajustes → Integraciones y conecta OpenAI, Claude, Gemini o DeepSeek.' }, { status: 409 })
    }

    const user = await getSignedInUser()
    const adminName = user ? (findAdminForUser(settings, user)?.name?.trim() || user.email || null) : null

    const history: AIChatTurn[] = recent
      .filter((m: any) => typeof m.content === 'string' && m.content.trim())
      .map((m: any) => ({
        role: m.sender === 'contact' ? 'user' as const : 'assistant' as const,
        content: String(m.content).slice(0, 300)
      }))

    let previousDraft: any = null
    if (addToExisting === true) {
      const { data } = await supabaseAdmin
        .from('quoter_quotes')
        .select('*')
        .eq('bot_id', botId)
        .eq('conversation_id', conversationId)
        .eq('status', 'draft')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      previousDraft = data || null
    }
    const previousPhotos: string[] = previousDraft
      ? Array.from(new Set([previousDraft.image_url, ...(Array.isArray(previousDraft.image_urls) ? previousDraft.image_urls : [])].filter(Boolean).map(String))).filter(u => u !== imageUrl)
      : []
    const allPhotos = [...previousPhotos, imageUrl].slice(-6)

    let quoted = false
    const tools = buildQuoterToolDefinitions(quoter)
    const executor = buildQuoterExecutor({
      settings: quoter,

      assistantMode: true,
      logQuote: async (entry) => {
        await supabaseAdmin
          .from('quoter_quotes')
          .update({ status: 'superseded', updated_at: new Date().toISOString() })
          .eq('bot_id', botId)
          .eq('conversation_id', conversationId)
          .eq('status', 'draft')
        await supabaseAdmin.from('quoter_quotes').insert({
          bot_id: botId,
          conversation_id: conversationId,
          contact_id: conv.contact_id,
          currency: entry.currency,
          total: entry.total,
          items: entry.items,
          not_found: entry.notFound,
          note: entry.note || null,
          status: 'draft',
          ...(allPhotos.length > 1 ? { image_url: null, image_urls: allPhotos } : { image_url: imageUrl })
        })
        quoted = true
      }
    })

    await callAIProviderWithTools({
      provider: toolConfig.provider,
      apiKey: toolConfig.apiKey,
      model: toolConfig.model,
      systemPrompt: IMAGE_QUOTE_SYSTEM_PROMPT,
      history,
      userMessage: allPhotos.length > 1
        ? `Cotiza en UNA SOLA cotización la decoración de TODAS estas ${allPhotos.length} fotos: son partes del mismo evento (por ejemplo arco de recepción + centros de mesa). No dupliques cargos que van una sola vez por evento (transportación, cargo de decoradora, maniobras).${previousDraft?.note ? ` Lo que ya se sabía de la cotización anterior: ${String(previousDraft.note).slice(0, 600)}` : ''}`
        : 'Cotiza la decoración que se ve en esta foto.',
      temperature: 0.4,

      maxTokens: 8000,
      imageUrl: allPhotos.length > 1 ? allPhotos[0] : imageUrl,
      extraImages: [...allPhotos.slice(1).map((url, i) => ({ url, caption: `Foto ${i + 2} de ${allPhotos.length} de esta misma cotización (también se cotiza).` })), ...getQuoterRecognitionImages(quoter)],
      tools,
      executeTool: executor
    })

    if (!quoted) {
      return NextResponse.json({
        error: 'La IA no pudo cotizar esa foto — puede que no reconozca ningún elemento del catálogo en ella. Revísala en el panel o cotízala a mano.'
      }, { status: 422 })
    }

    await supabaseAdmin.from('messages').insert({
      conversation_id: conversationId,
      bot_id: botId,
      sender: 'bot',
      content: allPhotos.length > 1
        ? `🧮 [Cotizador]: Se agregó una foto a la cotización pendiente${adminName ? ` a petición de ${adminName}` : ''} — ahora cubre ${allPhotos.length} fotos. Ver pestaña Cotizador.`
        : `🧮 [Cotizador]: Borrador armado desde una foto${adminName ? ` a petición de ${adminName}` : ''} — ver pestaña Cotizador.`,
      is_internal_note: true
    })

    return NextResponse.json({ ok: true })
  } catch (err: any) {
    console.error('Error in /api/cotizador/quote-image:', err)
    return NextResponse.json({ error: err.message || 'Error interno al cotizar la foto.' }, { status: 500 })
  }
}
