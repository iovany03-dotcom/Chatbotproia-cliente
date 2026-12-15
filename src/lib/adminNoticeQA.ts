import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { callAIProvider, resolveToolProviderModel, logAIUsage } from '@/lib/aiProviders'

export async function answerAdminAboutNotice(opts: {
  botId: string
  conversationId: string
  noticeText: string
  question: string
}): Promise<string | null> {
  const { botId, conversationId, noticeText, question } = opts
  try {
    const { data: botRow } = await supabaseAdmin.from('bots').select('name, settings').eq('id', botId).maybeSingle()
    const settings = botRow?.settings || {}
    const toolCfg = resolveToolProviderModel(settings, 'aiTriggers')
    if (!toolCfg) return null

    const { data: conv } = await supabaseAdmin
      .from('conversations')
      .select('id, contact_id, status, last_message_at')
      .eq('id', conversationId)
      .eq('bot_id', botId)
      .maybeSingle()
    if (!conv) return null

    const [{ data: msgs }, { data: contact }, { data: quotes }] = await Promise.all([
      supabaseAdmin
        .from('messages')
        .select('sender, content, created_at, is_internal_note, attachments')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: false })
        .limit(60),
      supabaseAdmin.from('contacts').select('first_name, last_name, whatsapp_id, tags, variables, custom_variables').eq('id', conv.contact_id).maybeSingle(),
      supabaseAdmin
        .from('quoter_quotes')
        .select('status, total, currency, items, note, created_at')
        .eq('conversation_id', conversationId)
        .eq('is_test', false)
        .order('created_at', { ascending: false })
        .limit(3)
    ])

    const transcript = (msgs || []).filter((m: any) => !m.is_internal_note).reverse().map((m: any) => {
      const who = m.sender === 'contact' ? 'Cliente' : m.sender === 'operator' ? 'Asesor' : 'Bot'
      const when = m.created_at
        ? new Date(m.created_at).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
        : ''
      const attachmentNote = Array.isArray(m.attachments) && m.attachments.length > 0
        ? m.attachments.map((a: any) => `[${a.type === 'image' ? 'Imagen' : 'Archivo'}${a.name ? `: ${a.name}` : ''}]`).join(' ')
        : ''
      return `[${when}] ${who}: ${[String(m.content || '').trim(), attachmentNote].filter(Boolean).join(' ')}`
    }).join('\n')

    const quotesText = (quotes || []).map((q: any) => {
      const items = Array.isArray(q.items) ? q.items.map((it: any) => `${it.name || it.nombre || 'artículo'}${it.quantity ? ` x${it.quantity}` : ''}${it.subtotal !== undefined ? ` = $${it.subtotal}` : ''}`).join('; ') : ''
      return `- (${q.status}) total ${q.total} ${q.currency || ''}${items ? ` — ${items}` : ''}${q.note ? ` — nota: ${q.note}` : ''}`
    }).join('\n')

    const vars = { ...(contact?.custom_variables || {}), ...(contact?.variables || {}) }
    const varsText = Object.entries(vars)
      .filter(([k, v]) => !k.startsWith('__') && v !== null && v !== undefined && String(v).trim() && String(v).length < 300)
      .slice(0, 40)
      .map(([k, v]) => `${k}: ${String(v)}`)
      .join('\n')

    const systemPrompt = `Eres Súper Asistente, el ayudante INTERNO del equipo de "${botRow?.name || 'un negocio'}" (nunca hablas aquí con el cliente). Hace un momento le mandaste a un administrador este aviso por WhatsApp:
"${noticeText}"

Ahora el administrador te hace una pregunta sobre ese aviso o sobre ese cliente. Contéstale breve, concreto y en español, SOLO con lo que aparece abajo (conversación, cotizaciones y datos del cliente). Si el dato no está, dilo claramente ("no aparece en la conversación") — nunca inventes ni supongas. Si te pide algo que implica escribirle al cliente, dile que lo haga desde el Inbox o citando un aviso de consulta de Súper Asistente.

CLIENTE: ${[contact?.first_name, contact?.last_name].filter(Boolean).join(' ') || 'sin nombre'}${contact?.whatsapp_id ? ` (${contact.whatsapp_id})` : ''}
ESTADO DE LA CONVERSACIÓN: ${conv.status || 'desconocido'}

DATOS GUARDADOS DEL CLIENTE:
${varsText || '(ninguno)'}

COTIZACIONES RECIENTES:
${quotesText || '(ninguna)'}

CONVERSACIÓN (más antigua arriba):
${transcript || '(sin mensajes)'}`

    const { text, usage } = await callAIProvider({
      provider: toolCfg.provider,
      apiKey: toolCfg.apiKey,
      model: toolCfg.model,
      systemPrompt,
      history: [],
      userMessage: question,
      temperature: 0.2,
      maxTokens: 500
    })
    await logAIUsage(supabaseAdmin, { botId, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow' })
    const answer = String(text || '').trim()
    return answer || null
  } catch (err) {
    console.error('ADMIN_NOTICE_QA: Error contestando la pregunta del administrador sobre un aviso:', err)
    return null
  }
}
