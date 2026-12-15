import { buildPriceMarkupInstruction } from '@/lib/providerContactRules'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { patchBotSettings } from '@/lib/botSettingsWrite'
import { APP_BASE_URL } from '@/lib/appConfig'
import { internalFetchHeaders } from '@/lib/internalAuth'
import { deliverFlowReplies, isDeliverableChannelType, sendWhatsAppTemplate, sendWhatsAppText, hasOpenWhatsAppWindow } from '@/lib/channelDelivery'
import { SUPERASSISTANT_ANSWERED_TEMPLATE, getSuperassistantTemplate } from '@/lib/superassistantTemplates'
import { createWhatsAppTemplate } from '@/lib/whatsappTemplates'
import { callAIProvider, resolveToolProviderModel, logAIUsage, type AIChatTurn, type AIToolDefinition, type AIToolExecutor, type AIProvider } from '@/lib/aiProviders'
import { sendBotEmail } from '@/lib/adminEmail'
import { reactSuperassistantConsultHandled } from '@/lib/adminNoticeReactions'
import { emailAttachmentFilename } from '@/lib/emailAttachments'
import { buildQuotePreview, extractQuoteImageUrl } from '@/lib/quotePreview'
import { rehostImageUrl } from '@/lib/imageOptimize'

export const SUPERASSISTANT_TOOL_NAME = 'consultar_superasistente'

export const SUPERASSISTANT_TOOL_DEFINITION: AIToolDefinition = {
  name: SUPERASSISTANT_TOOL_NAME,
  description: 'Úsala EN VEZ DE canalizar la conversación con un asesor humano, cuando el cliente pregunte o pida algo que no sabes responder con la información que tienes (no está en tus instrucciones, es una excepción a las reglas, un precio no definido, un caso fuera de lo normal, etc.). Avisa al equipo para que te dé la respuesta correcta. Después de llamarla, NO pauses ni transfieras la conversación — sigue tú mismo respondiéndole al cliente en este mismo turno: dile con naturalidad que estás revisando/consultando esa información para darle la mejor respuesta (nunca digas la palabra "asesor" ni prometas que alguien más lo va a contactar), y continúa ayudándolo con cualquier otra parte de su duda que sí sepas resolver mientras tanto.',
  input_schema: {
    type: 'object',
    properties: {
      pregunta: { type: 'string', description: 'Resumen breve y claro de lo que el cliente preguntó o pidió y que no supiste responder — esto es lo que va a leer el administrador para poder contestar.' },
      aprendizajes_no_resuelven: { type: 'boolean', description: 'Pon true SOLO si en una llamada anterior esta herramienta te devolvió datos ya confirmados por el equipo y ninguno responde la duda del cliente; entonces sí se avisa al equipo.' }
    },
    required: ['pregunta']
  }
}

const CONSULT_STOPWORDS = new Set(['para', 'esta', 'este', 'esto', 'como', 'pero', 'solo', 'cual', 'tengo', 'tiene', 'tienen', 'cliente', 'clienta', 'debo', 'instrucciones', 'catalogo', 'necesito', 'favor', 'precio', 'costo'])
const REPEATED_CONSULT_THRESHOLD = 0.4

function consultTokens(text: string): Set<string> {
  const out = new Set<string>()
  const norm = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ')
  for (const w of norm.split(' ')) {
    if (w.length < 4 || CONSULT_STOPWORDS.has(w)) continue
    out.add(w.slice(0, 6))
  }
  return out
}

export function isRepeatedConsult(pregunta: string, pending: string[], opts?: { overlapThreshold?: number }): boolean {
  const a = consultTokens(pregunta)
  if (a.size === 0) return false
  for (const prev of pending) {
    const b = consultTokens(prev)
    let inter = 0
    for (const x of a) if (b.has(x)) inter++
    const union = a.size + b.size - inter
    if (union > 0 && inter / union >= REPEATED_CONSULT_THRESHOLD) return true

    if (opts?.overlapThreshold && b.size > 0 && inter / Math.min(a.size, b.size) >= opts.overlapThreshold) return true
  }
  return false
}

export function findRelevantLearnings(pregunta: string, learnings: SuperassistantLearning[], max = 5): string[] {

  const fmt = (iso?: string) => {
    const t = iso ? new Date(iso) : null
    return t && Number.isFinite(t.getTime()) ? t.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Mexico_City' }) : ''
  }
  const docs = (learnings || []).filter(l => l?.guideline?.trim()).map(l => ({ text: `${l.guideline.trim()}${fmt(l.createdAt) ? ` (guardado el ${fmt(l.createdAt)})` : ''}`, tokens: consultTokens(l.guideline) }))
  const q = consultTokens(pregunta)
  if (docs.length === 0 || q.size === 0) return []
  const asksPrice = /\b(precio|costo|cuesta|cuanto|tarifa|valor)\b/.test(pregunta.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
  const df = new Map<string, number>()
  for (const d of docs) for (const t of d.tokens) df.set(t, (df.get(t) || 0) + 1)
  const scored = docs.map(d => {
    let score = 0, shared = 0, rare = 0
    for (const t of q) {
      if (!d.tokens.has(t)) continue
      const idf = Math.log(1 + docs.length / (df.get(t) || 1))
      score += idf
      shared++
      if ((df.get(t) || 0) <= 3) rare++
    }

    if (asksPrice && shared >= 2 && d.text.includes('$')) score += 2
    return { text: d.text, score, shared, rare }
  })

  return scored
    .filter(x => x.shared >= 2 && ((x.rare >= 1 && x.score >= 5) || (x.shared >= 3 && x.score >= 5)))
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map(x => x.text)
}

export const SUPERASSISTANT_INFO_PREFIX = '🦸 [Superasistente · nota]'

export async function isSameAsPendingConsultAI(opts: { botId: string; settings: any; conversationId?: string | null; pregunta: string; pending: string[] }): Promise<boolean> {
  const toolCfg = resolveToolProviderModel(opts.settings, 'superasistente')
  if (!toolCfg || opts.pending.length === 0) return false
  const pendingList = opts.pending
    .map(p => p.replace(/^🦸 \[Superasistente\]: Avisando al equipo — "/, '').replace(/"\s*$/, '').slice(0, 600))
    .map((p, i) => `${i + 1}. ${p}`)
    .join('\n')
  try {
    const { text, usage } = await callAIProvider({
      provider: toolCfg.provider,
      apiKey: toolCfg.apiKey,
      model: toolCfg.model,
      systemPrompt: `El asistente de un negocio ya le pasó al equipo humano estas dudas de un cliente, y nadie las ha contestado todavía:
${pendingList}

Ahora quiere avisar de esta otra:
"${opts.pregunta.slice(0, 800)}"

¿Es una duda NUEVA que el equipo todavía no conoce, o es la MISMA de arriba? Es la misma si pide lo mismo aunque esté redactada distinto, traiga más datos, diga que es urgente o que el cliente volvió a preguntar o se está desesperando. Es nueva solo si pide algo distinto que ninguna de las de arriba ya pide (otro producto, otro dato, otro problema).

Responde ÚNICAMENTE con JSON válido: {"misma":true|false}`,
      history: [],
      userMessage: 'Responde solo el JSON.',
      temperature: 0,
      maxTokens: 30
    })
    await logAIUsage(supabaseAdmin, { botId: opts.botId, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow', conversationId: opts.conversationId || null })
    const json = (text || '').match(/\{[\s\S]*\}/)
    return !!json && JSON.parse(json[0])?.misma === true
  } catch (err) {
    console.error('SUPERASISTENTE: no se pudo revisar si la consulta era repetida:', err)
    return false
  }
}

export function buildSuperassistantExecutor(opts: {

  requestHelp: (pregunta: string) => Promise<void>
  logNote: (content: string) => Promise<void> | void

  getPendingConsults?: () => Promise<string[]>

  learnings?: SuperassistantLearning[]

  isSameAsPending?: (pregunta: string, pending: string[]) => Promise<boolean>
}): AIToolExecutor {
  return async (name, input) => {
    if (name !== SUPERASSISTANT_TOOL_NAME) return `Herramienta desconocida: ${name}.`
    const pregunta = String(input?.pregunta || '').trim()
    if (!pregunta) return 'Falta describir, en "pregunta", qué es exactamente lo que no sabes responder.'

    const aboutContract = /\bcontrato/i.test(pregunta)
    if (!aboutContract && opts.learnings && opts.learnings.length > 0 && input?.aprendizajes_no_resuelven !== true) {
      const found = findRelevantLearnings(pregunta, opts.learnings)
      if (found.length > 0) {
        await opts.logNote(`${SUPERASSISTANT_INFO_PREFIX}: Antes de avisar al equipo se encontraron ${found.length} aprendizaje(s) guardado(s) relacionado(s) con la duda.`)
        return `Antes de molestar al equipo: ya hay datos CONFIRMADOS por el equipo en consultas anteriores que podrían responder esto:\n${found.map(f => `- ${f}`).join('\n')}\n\nSi alguno responde la duda del cliente, úsalo para contestarle directamente (son reglas generales del negocio: no les agregues datos que no traigan). Si dos se contradicen (por ejemplo, dos precios distintos para lo mismo), usa el MÁS RECIENTE según su fecha. Si NINGUNO responde lo que el cliente preguntó, vuelve a llamar consultar_superasistente con la misma pregunta y aprendizajes_no_resuelven=true para avisar al equipo.`
      }
    }
    if (opts.getPendingConsults) {
      try {
        const pending = await opts.getPendingConsults()
        const repeated = isRepeatedConsult(pregunta, pending)
          || (pending.length > 0 && !!opts.isSameAsPending && await opts.isSameAsPending(pregunta, pending).catch(() => false))
        if (repeated) {
          await opts.logNote(`${SUPERASSISTANT_INFO_PREFIX}: Consulta repetida omitida — el equipo ya tiene esa misma duda pendiente, no se volvió a avisar. Lo nuevo que dijo el cliente: "${pregunta}"`)
          return 'El equipo YA fue consultado sobre esta misma duda y todavía no responde — NO vuelvas a llamar consultar_superasistente para lo mismo. Con naturalidad dile al cliente que sigues confirmando ese dato y que apenas lo tengas se lo compartes (sin inventar el dato, sin prometer una hora ni mencionar a un "asesor"). Mientras tanto, ayúdalo con lo demás que sí sepas. Solo consulta de nuevo si el cliente hace una pregunta DISTINTA que tampoco sepas responder.'
        }
      } catch {
        // si falla la consulta de pendientes, se avisa como siempre
      }
    }
    await opts.logNote(`🦸 [Superasistente]: Avisando al equipo — "${pregunta}"`)
    try {
      await opts.requestHelp(pregunta)
    } catch (err: any) {
      await opts.logNote(`⚠️ [Superasistente]: No se pudo avisar al equipo (${err?.message || 'error desconocido'}).`)
    }
    return 'Avisado al equipo. Sigue la conversación tú mismo con el cliente con toda naturalidad: dile, con tus propias palabras, que estás revisando/consultando esa información para poder darle la mejor respuesta posible — nunca menciones a un "asesor" ni prometas que alguien más lo va a contactar. Continúa ayudándolo con cualquier otra parte de su duda que sí sepas resolver mientras tanto.'
  }
}

export interface SuperassistantLearning {
  id: string
  guideline: string
  createdAt: string
}

const MAX_LEARNINGS_IN_PROMPT = 15

export function buildSuperassistantLearningsBlock(learnings: SuperassistantLearning[]): string {
  const recent = learnings.slice(-MAX_LEARNINGS_IN_PROMPT).filter(l => l.guideline?.trim())
  if (recent.length === 0) return ''
  const lines = recent.map(l => `- ${l.guideline.trim()}`).join('\n')
  return `APRENDIZAJES DEL SUPERASISTENTE (datos y reglas de negocio que tu equipo ya confirmó en el pasado para preguntas que tú mismo no supiste responder antes — reutilízalos de forma natural si el cliente pregunta algo relacionado, en vez de volver a usar consultar_superasistente para lo mismo):\n${lines}\n\nIMPORTANTE: son reglas generales del negocio, no vienen de esta conversación — nunca les agregues un nombre, fecha o dato que no traigan ya escrito ahí. Al cliente de ESTA conversación diríjete solo por el nombre que él mismo te haya dado aquí.`
}

export async function distillLearningGuideline(
  botId: string,
  toolCfg: { provider: AIProvider; apiKey: string; model: string },
  pendingQuestion: string,
  guidance: string,
  reply: string
): Promise<string | null> {
  const systemPrompt = `Vas a convertir una consulta ya resuelta de un equipo de atención al cliente en UNA sola línea guía general, para que otros asesores la reutilicen en el futuro con CUALQUIER cliente.

Pregunta que el equipo no supo responder en su momento: "${pendingQuestion || '(no se identificó una pregunta puntual)'}"
Instrucción/dato que dio el administrador: "${guidance || '(sin guía escrita — solo se mandaron archivos)'}"
Respuesta real que se le mandó al cliente: "${reply || '(sin texto — solo se mandaron archivos)'}"

###IMPORTANT — REGLAS ESTRICTAS:
- Responde ÚNICAMENTE con la línea guía en texto plano — sin comillas, sin viñeta, sin explicar lo que hiciste.
- NUNCA incluyas: nombres de personas, fechas de evento, direcciones, números de teléfono, cantidades o montos que solo apliquen a ESE pedido en particular, ni ningún otro dato que amarre la línea a esa conversación específica.
- Debe quedar como una regla o dato de negocio GENERAL, útil para cualquier cliente futuro que pregunte algo parecido (ej. "El envío a la zona norte cuesta $500 por viaje." en vez de "Se cotizaron 10 mesas para un evento el 29 de septiembre en la zona norte y se cobraron $500 de envío.").
- Si la instrucción del administrador fue una decisión puntual de esa conversación sin ninguna regla de negocio reutilizable detrás (ej. una cortesía única, una excepción de una sola vez), responde ÚNICAMENTE con: SIN_REGLA_GENERAL`

  const { text, usage } = await callAIProvider({
    provider: toolCfg.provider,
    apiKey: toolCfg.apiKey,
    model: toolCfg.model,
    systemPrompt,
    history: [],
    userMessage: 'Escribe ahora la línea guía (o SIN_REGLA_GENERAL si no aplica).',
    temperature: 0.2,
    maxTokens: 150
  })
  await logAIUsage(supabaseAdmin, { botId, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow' })
  const cleaned = (text || '').trim().replace(/^["'\-•]+|["']+$/g, '').trim()
  if (!cleaned || cleaned.toUpperCase().includes('SIN_REGLA_GENERAL')) return null
  return cleaned
}

export const MAX_STORED_LEARNINGS = 3000

export async function isDuplicateLearning(
  botId: string,
  toolCfg: { provider: AIProvider; apiKey: string; model: string },
  guideline: string,
  existing: { guideline?: string }[]
): Promise<boolean> {
  try {
    const a = consultTokens(guideline)
    if (a.size === 0) return false
    const scored = (existing || [])
      .filter(l => l?.guideline?.trim())
      .map(l => {
        const b = consultTokens(String(l.guideline))
        let inter = 0
        for (const t of a) if (b.has(t)) inter++
        return { text: String(l.guideline).trim(), overlap: b.size ? inter / Math.min(a.size, b.size) : 0 }
      })
      .filter(x => x.overlap >= 0.5)
      .sort((x, y) => y.overlap - x.overlap)
      .slice(0, 8)
    if (scored.length === 0) return false
    if (scored[0].overlap >= 0.95 && scored[0].text.toLowerCase() === guideline.trim().toLowerCase()) return true
    const { text, usage } = await callAIProvider({
      provider: toolCfg.provider,
      apiKey: toolCfg.apiKey,
      model: toolCfg.model,
      systemPrompt: `Decide si una regla NUEVA de un negocio ya está dicha en alguna de las reglas EXISTENTES.\nEs REPETIDA (SI) si lo principal de la nueva ya está en una existente, aunque esté redactada con otras palabras, agregue detalles menores o junte en un solo texto varias reglas que ya existen por separado (ej. una regla larga de anticipo, comisión, IVA y cancelaciones cuando eso ya está en la base).\nNO es repetida (NO) solo si trae un dato de negocio nuevo e importante que no está en ninguna existente (otro precio, otra zona, otro producto, una condición o excepción nueva) o si contradice a una existente.\n\nREGLA NUEVA:\n"${guideline.trim()}"\n\nREGLAS EXISTENTES:\n${scored.map((x, i) => `${i + 1}. ${x.text}`).join('\n')}\n\nResponde ÚNICAMENTE con SI (ya está) o NO (es nueva).`,
      history: [],
      userMessage: 'Responde SI o NO.',
      temperature: 0,
      maxTokens: 5
    })
    await logAIUsage(supabaseAdmin, { botId, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow' })
    return /^\s*s[ií]\b/i.test(String(text || ''))
  } catch (err) {
    console.error('SUPERASSISTANT: no se pudo revisar si el aprendizaje está repetido', err)
    return false
  }
}

export type RespondAsSuperassistantResult =

  | { ok: true; reply: string; adminAnswer?: string }

  | { ok: true; draft: string }
  | { ok: true; emailSent: true }
  | { ok: false; error: string; status: number }

export async function respondAsSuperassistant(opts: {
  botId: string
  conversationId: string
  guidance: string

  allowHumanMode?: boolean
  adminName?: string
  emailTo?: string
  attachmentUrl?: string
  attachmentName?: string
  attachmentType?: string

  attachments?: { url: string; name?: string; type?: string }[]
  replyToMessageId?: string

  template?: { name: string; language: string; parameters?: string[]; renderedText?: string }

  delayBeforeSendMs?: number

  literalMode?: 'auto' | 'never' | 'always'

  draftOnly?: boolean

  skipLearning?: boolean

  priceMarkupPercent?: number
}): Promise<RespondAsSuperassistantResult> {
  const { botId, conversationId, guidance, adminName, replyToMessageId } = opts
  const { data: botRow } = await supabaseAdmin.from('bots').select('name, settings').eq('id', botId).maybeSingle()
  if (!botRow) return { ok: false, error: 'Bot no encontrado.', status: 404 }
  const botSettings = botRow.settings || {}

  const emailToTrimmed = String(opts.emailTo || '').trim()

  const attachmentList: { url: string; name: string; type: string }[] = (
    Array.isArray(opts.attachments) && opts.attachments.length > 0
      ? opts.attachments
      : opts.attachmentUrl
        ? [{ url: opts.attachmentUrl, name: opts.attachmentName, type: opts.attachmentType }]
        : []
  )
    .filter(a => a && String(a.url || '').trim())
    .map(a => ({
      url: String(a.url).trim(),
      name: String(a.name || 'archivo').trim() || 'archivo',
      type: String(a.type || 'image')
    }))

  const { data: conv } = await supabaseAdmin
    .from('conversations')
    .select('id, contact_id, channel_id, status')
    .eq('id', conversationId)
    .eq('bot_id', botId)
    .maybeSingle()
  if (!conv) return { ok: false, error: 'Conversación no encontrada.', status: 404 }

  if (conv.status !== 'bot' && opts.allowHumanMode !== true) {
    return { ok: false, error: 'Esta conversación ya está en manos de un humano (no está en Modo Bot) — el Superasistente no aplica aquí. Respóndele directo con el composer normal.', status: 400 }
  }

  const { data: contact } = await supabaseAdmin
    .from('contacts')
    .select('id, first_name, email, whatsapp_id, variables')
    .eq('id', conv.contact_id)
    .maybeSingle()
  if (!contact) return { ok: false, error: 'Contacto no encontrado.', status: 404 }
  const contactLabel = contact.first_name || contact.email || contact.whatsapp_id || 'un cliente'

  let channel: any = null
  if (conv.channel_id) {
    const { data } = await supabaseAdmin.from('channels').select('*').eq('id', conv.channel_id).maybeSingle()
    channel = data
  }
  if (!channel || !isDeliverableChannelType(channel.type)) {
    return { ok: false, error: 'Este canal no puede recibir mensajes salientes.', status: 400 }
  }

  if (opts.template?.name && opts.template?.language) {
    if (channel.type !== 'whatsapp') {
      return { ok: false, error: 'Las plantillas de WhatsApp solo aplican al canal de WhatsApp.', status: 400 }
    }
    const phoneId = channel.credentials?.connectedWhatsAppPhoneId
    const token = channel.credentials?.connectedWhatsAppToken
    if (!phoneId || !token) {
      return { ok: false, error: 'Este canal no tiene WhatsApp conectado correctamente.', status: 409 }
    }
    if (!contact.whatsapp_id) {
      return { ok: false, error: 'El contacto no tiene un número de WhatsApp asociado.', status: 400 }
    }
    const templateParameters = Array.isArray(opts.template.parameters) ? opts.template.parameters.map(String) : []
    const sendResult = await sendWhatsAppTemplate({
      phoneId,
      token,
      to: contact.whatsapp_id,
      templateName: opts.template.name,
      language: opts.template.language,
      bodyParams: templateParameters
    })
    if (!sendResult.ok) {
      return { ok: false, error: sendResult.error || 'No se pudo mandar la plantilla de WhatsApp.', status: 502 }
    }
    const savedContent = opts.template.renderedText?.trim() || `[Plantilla: ${opts.template.name}]`
    await supabaseAdmin.from('messages').insert({
      conversation_id: conversationId,
      bot_id: botId,
      sender: 'bot',
      content: savedContent,
      payload: { whatsapp_template: { name: opts.template.name, language: opts.template.language } },
      external_id: sendResult.wamid || null
    })
    await supabaseAdmin.from('messages').insert({
      conversation_id: conversationId,
      bot_id: botId,
      sender: 'bot',
      content: `🦸 [Superasistente]: Plantilla de WhatsApp "${opts.template.name}" enviada${adminName ? ` por ${adminName}` : ''}.`,
      is_internal_note: true
    })
    await supabaseAdmin.from('conversations').update({
      last_message_preview: savedContent,
      last_message_at: new Date().toISOString()
    }).eq('id', conversationId)
    await notifyAdminsSuperassistantAnswered({ botId, botSettings, contactLabel, adminName, conversationId })

    await reactSuperassistantConsultHandled(conversationId)
    return { ok: true, reply: savedContent }
  }

  let replyToPayload: { message_id: string; sender: string; preview: string; attachment_url?: string } | null = null
  let waContextId: string | null = null
  if (replyToMessageId) {
    const { data: originalMsg } = await supabaseAdmin
      .from('messages')
      .select('id, sender, content, attachments, external_id')
      .eq('id', replyToMessageId)
      .eq('conversation_id', conversationId)
      .maybeSingle()
    if (originalMsg) {
      replyToPayload = {
        message_id: originalMsg.id,
        sender: originalMsg.sender,
        preview: buildQuotePreview(originalMsg.content, originalMsg.attachments),
        ...(extractQuoteImageUrl(originalMsg.content, originalMsg.attachments)
          ? { attachment_url: extractQuoteImageUrl(originalMsg.content, originalMsg.attachments) }
          : {})
      }
      waContextId = originalMsg.external_id || null
    }
  }

  if (emailToTrimmed) {
    const guidanceTrimmed = String(guidance).trim()

    if (!guidanceTrimmed) {
      return { ok: false, error: 'Para mandar por correo hace falta escribir el texto del mensaje.', status: 400 }
    }
    let attachments: { filename: string; content: Buffer }[] | undefined
    if (attachmentList.length > 0) {
      attachments = []
      for (const item of attachmentList) {
        try {
          const fileRes = await fetch(item.url)
          if (!fileRes.ok) throw new Error(`HTTP ${fileRes.status}`)
          attachments.push({ filename: emailAttachmentFilename(item.name || 'documento', item.url, item.type), content: Buffer.from(await fileRes.arrayBuffer()) })
        } catch (err: any) {
          return { ok: false, error: `No se pudo descargar el documento adjunto "${item.name}" para mandarlo por correo (${err.message || 'error desconocido'}).`, status: 400 }
        }
      }
    }
    const subject = `${(botRow.name || 'Documentación').trim()} — información solicitada`
    const emailResult = await sendBotEmail({ settings: botSettings, to: emailToTrimmed, subject, text: guidanceTrimmed, attachments })
    if (!emailResult.ok) {
      return { ok: false, error: emailResult.error || 'No se pudo enviar el correo.', status: 502 }
    }

    const confirmationText = `¡Listo! Te acabamos de enviar la información a tu correo (${emailToTrimmed}).`
    const { data: savedEmailMsg } = await supabaseAdmin.from('messages').insert({
      conversation_id: conversationId,
      bot_id: botId,
      sender: 'bot',
      content: confirmationText
    }).select('id').single()

    const emailRecipientId = channel.type === 'email'
      ? contact.email
      : channel.type === 'instagram' && contact.variables?.instagramSendId
        ? contact.variables.instagramSendId
        : contact.whatsapp_id
    if (emailRecipientId) {
      await deliverFlowReplies({
        channel,
        recipientId: emailRecipientId,
        replies: [{ content: confirmationText, messageId: savedEmailMsg?.id || null }],
        botId,
        conversationId
      })
    }

    await supabaseAdmin.from('messages').insert({
      conversation_id: conversationId,
      bot_id: botId,
      sender: 'bot',
      content: `🦸 [Superasistente]: Correo enviado${adminName ? ` por ${adminName}` : ''} a ${emailToTrimmed}${attachmentList.length === 1 ? ` con el documento adjunto "${attachmentList[0].name}"` : attachmentList.length > 1 ? ` con ${attachmentList.length} documentos adjuntos` : ''}. Instrucción: "${guidanceTrimmed}"`,
      is_internal_note: true
    })

    await supabaseAdmin.from('conversations').update({
      last_message_preview: confirmationText,
      last_message_at: new Date().toISOString()
    }).eq('id', conversationId)

    await notifyAdminsSuperassistantAnswered({ botId, botSettings, contactLabel, adminName, conversationId })
    return { ok: true, emailSent: true }
  }

  const chatAttachments = attachmentList.length > 0
    ? await Promise.all(attachmentList.map(async a => {
      if (a.type === 'document' || !/\.webp($|[?#])/i.test(a.url)) return { url: a.url, type: a.type, name: a.name }
      const fixed = await rehostImageUrl(a.url, `superasistente-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
      return { url: fixed || a.url, type: a.type, name: a.name }
    }))
    : undefined

  const recipientId = channel.type === 'email'
    ? contact.email
    : channel.type === 'instagram' && contact.variables?.instagramSendId
      ? contact.variables.instagramSendId
      : contact.whatsapp_id

  if (!String(guidance).trim() && chatAttachments) {
    if (!recipientId) {
      return { ok: false, error: 'El contacto no tiene un identificador válido para este canal.', status: 400 }
    }
    const { data: savedMediaMsg } = await supabaseAdmin.from('messages').insert({
      conversation_id: conversationId,
      bot_id: botId,
      sender: 'bot',
      content: '',
      attachments: chatAttachments,
      ...(replyToPayload ? { payload: { reply_to: replyToPayload } } : {})
    }).select('id').single()

    await deliverFlowReplies({
      channel,
      recipientId,
      replies: [{ content: '', messageId: savedMediaMsg?.id || null, attachments: chatAttachments as any, ...(waContextId ? { replyToExternalId: waContextId } : {}) }],
      botId,
      conversationId
    })

    const mediaSummary = chatAttachments.length === 1
      ? `el archivo "${chatAttachments[0].name}"`
      : `${chatAttachments.length} archivos`
    await supabaseAdmin.from('messages').insert({
      conversation_id: conversationId,
      bot_id: botId,
      sender: 'bot',
      content: `🦸 [Superasistente]: ${chatAttachments.length === 1 ? 'Enviado' : 'Enviados'}${adminName ? ` por ${adminName}` : ''} ${mediaSummary}, sin texto.`,
      is_internal_note: true
    })

    await supabaseAdmin.from('conversations').update({
      last_message_preview: `📎 ${mediaSummary}`,
      last_message_at: new Date().toISOString()
    }).eq('id', conversationId)

    await notifyAdminsSuperassistantAnswered({ botId, botSettings, contactLabel, adminName, conversationId })
    return { ok: true, reply: '' }
  }

  const toolCfg = resolveToolProviderModel(botSettings, 'superasistente')
  if (!toolCfg) {
    return { ok: false, error: 'No hay ninguna cuenta de IA conectada — conéctala en Ajustes.', status: 400 }
  }

  const [{ data: historyRows }, { data: noteRows }] = await Promise.all([
    supabaseAdmin
      .from('messages')
      .select('sender, content, attachments, created_at')
      .eq('conversation_id', conversationId)
      .or('is_internal_note.is.null,is_internal_note.eq.false')
      .order('created_at', { ascending: false })
      .limit(40),
    supabaseAdmin
      .from('messages')
      .select('content, created_at')
      .eq('conversation_id', conversationId)
      .eq('is_internal_note', true)
      .ilike('content', '🦸 [Superasistente]: Avisando al equipo%')
      .order('created_at', { ascending: false })
      .limit(1)
  ])

  const historyMsgs = (historyRows || [])
    .reverse()
    .filter((m: any) => (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && (m.content?.trim() || (Array.isArray(m.attachments) && m.attachments.length > 0)))
  const history: AIChatTurn[] = historyMsgs.map((m: any) => {
    const attachmentNote = Array.isArray(m.attachments) && m.attachments.length > 0
      ? m.attachments.map((a: any) => `[${a.type === 'image' ? 'Imagen enviada' : 'Archivo enviado'}${a.name ? `: ${a.name}` : ''}]`).join(' ')
      : ''
    return {
      role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' : 'user',
      content: [m.content?.trim(), attachmentNote].filter(Boolean).join(' ')
    }
  })
  const lastClientMsg = [...historyMsgs].reverse().find((m: any) => m.sender === 'contact')?.content || ''

  const noteMatch = noteRows?.[0]?.content?.match(/Avisando al equipo — "([\s\S]*)"\s*$/)
  const pendingQuestion = noteMatch?.[1]?.trim() || lastClientMsg

  const mainFlowAction = await findMainFlowAiAction(botId, botSettings)
  const businessPrompt = mainFlowAction?.prompt ? String(mainFlowAction.prompt) : ''
  let guidanceTrimmed = String(guidance).trim()

  let askingClientForAdmin: { question: string } | null = null

  let sendLiteral = opts.literalMode === 'always' && !!guidanceTrimmed
  const quotedLiteral = opts.literalMode !== 'never' ? extractQuotedLiteral(guidanceTrimmed) : null
  if (quotedLiteral) {
    guidanceTrimmed = quotedLiteral
    sendLiteral = true
  }
  if (!chatAttachments && guidanceTrimmed && !sendLiteral) {
    const verdict = await classifyAdminMessage({ botId, toolCfg, pendingQuestion, adminMessage: guidanceTrimmed, historyMsgs })

    if (verdict?.tipo === 'mensaje_literal' && opts.literalMode !== 'never' && !looksLikeInstructionToAssistant(guidanceTrimmed)) sendLiteral = true

    if (verdict?.tipo === 'pregunta_admin' && looksLikeQuestion(guidanceTrimmed)) {
      const askedBy = adminName?.trim() || 'Admin'
      if (verdict.encontrado && verdict.respuestaAdmin) {
        await supabaseAdmin.from('messages').insert({
          conversation_id: conversationId,
          bot_id: botId,
          sender: 'bot',
          content: `🔎 [Superasistente → ${askedBy}]: "${guidanceTrimmed}"\n${verdict.respuestaAdmin}`,
          is_internal_note: true
        })
        return { ok: true, reply: '', adminAnswer: verdict.respuestaAdmin }
      }
      askingClientForAdmin = { question: verdict.preguntaCliente || guidanceTrimmed }
      guidanceTrimmed = `Pregúntale al cliente, de forma natural y breve, lo siguiente (tu administrador necesita saberlo para poder resolver su duda): ${askingClientForAdmin.question}`
    }
  }

  const { count: pendingQuoteDrafts } = await supabaseAdmin
    .from('quoter_quotes')
    .select('id', { count: 'exact', head: true })
    .eq('conversation_id', conversationId)
    .eq('status', 'draft')

  const attachmentInstruction = chatAttachments
    ? `\n\nIMPORTANTE: junto con tu respuesta se le ${chatAttachments.length > 1 ? `van a mandar al cliente ${chatAttachments.length} archivos adjuntos que eligió` : 'va a mandar al cliente un archivo adjunto que eligió'} tu administrador. Redacta el mensaje asumiendo que ${chatAttachments.length > 1 ? 'esas imágenes/documentos le llegan' : 'esa imagen/documento le llega'} en el mismo turno — puedes referirte a ${chatAttachments.length > 1 ? 'ellos' : 'él'} con naturalidad ("aquí te mando...", "mira cómo ${chatAttachments.length > 1 ? 'quedarían' : 'quedaría'}..."), y NUNCA le digas que no puedes mandarle imágenes o archivos.`
    : ''
  const markupPercent = Number(opts.priceMarkupPercent) > 0 ? Number(opts.priceMarkupPercent) : 0
  if (markupPercent > 0 && opts.literalMode !== 'always') sendLiteral = false
  const guidanceForAi = markupPercent > 0 ? `${guidanceTrimmed}${buildPriceMarkupInstruction(markupPercent)}` : guidanceTrimmed
  const systemPrompt = `${businessPrompt || 'Eres el asistente virtual de este negocio.'}\n\n${buildRespondInstruction(pendingQuestion, guidanceForAi, (pendingQuoteDrafts || 0) > 0)}${attachmentInstruction}`

  let reply: string
  if (sendLiteral) {
    reply = guidanceTrimmed
  } else {
  const { text, usage } = await callAIProvider({
    provider: toolCfg.provider,
    apiKey: toolCfg.apiKey,
    model: toolCfg.model,
    systemPrompt,
    history,

    userMessage: buildRespondTurn(guidanceForAi),
    temperature: 0.3,
    maxTokens: 600
  })
  await logAIUsage(supabaseAdmin, { botId, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow' })

  if (!text?.trim()) {
    return { ok: false, error: 'La IA no pudo redactar una respuesta — intenta de nuevo.', status: 502 }
  }
  reply = applyFixedMarkers(text.trim(), mainFlowAction?.markerReplacements)
  }

  if (opts.draftOnly) return { ok: true, draft: reply }

  if (opts.delayBeforeSendMs && opts.delayBeforeSendMs > 0) {
    await new Promise(resolve => setTimeout(resolve, opts.delayBeforeSendMs))
  }

  const { data: savedMsg } = await supabaseAdmin.from('messages').insert({
    conversation_id: conversationId,
    bot_id: botId,
    sender: 'bot',
    content: reply,
    ...(chatAttachments ? { attachments: chatAttachments } : {}),
    ...(replyToPayload ? { payload: { reply_to: replyToPayload } } : {})
  }).select('id').single()

  if (!recipientId) {
    return { ok: false, error: 'El contacto no tiene un identificador válido para este canal.', status: 400 }
  }

  await deliverFlowReplies({
    channel,
    recipientId,
    replies: [{ content: reply, messageId: savedMsg?.id || null, ...(chatAttachments ? { attachments: chatAttachments as any } : {}), ...(waContextId ? { replyToExternalId: waContextId } : {}) }],
    botId,
    conversationId
  })

  if (askingClientForAdmin) {

    await supabaseAdmin.from('messages').insert({
      conversation_id: conversationId,
      bot_id: botId,
      sender: 'bot',
      content: `🔎 [Superasistente → ${adminName?.trim() || 'Admin'}]: No encontré eso en la conversación, así que se lo pregunté al cliente: "${askingClientForAdmin.question}"`,
      is_internal_note: true
    })
    await supabaseAdmin.from('conversations').update({
      last_message_preview: reply,
      last_message_at: new Date().toISOString()
    }).eq('id', conversationId)
    return {
      ok: true,
      reply,
      adminAnswer: `No encontré eso en la conversación, así que ya se lo pregunté al cliente:\n"${reply}"\n\nCuando conteste te sigo ayudando.`
    }
  }

  await closePendingHumanCommReviews(conversationId)

  await supabaseAdmin.from('messages').insert({
    conversation_id: conversationId,
    bot_id: botId,
    sender: 'bot',
    content: `🦸 [Superasistente]: Respondido${adminName ? ` por ${adminName}` : ''}${chatAttachments ? ` con el archivo adjunto "${chatAttachments[0].name}"` : ''}${sendLiteral ? ' (mensaje enviado tal cual lo escribió)' : ''} con esta guía: "${guidanceTrimmed}"`,
    is_internal_note: true
  })

  await reactSuperassistantConsultHandled(conversationId)

  await supabaseAdmin.from('conversations').update({
    last_message_preview: reply,
    last_message_at: new Date().toISOString()
  }).eq('id', conversationId)

  try {
    const guideline = markupPercent > 0 || opts.skipLearning ? null : await distillLearningGuideline(botId, toolCfg, pendingQuestion, guidanceTrimmed, reply)
    if (guideline) {

      const newLearning: SuperassistantLearning = { id: `sa-${Date.now()}`, guideline, createdAt: new Date().toISOString() }
      const { data: latestBot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
      const current: SuperassistantLearning[] = Array.isArray(latestBot?.settings?.superasistenteLearnings) ? latestBot!.settings.superasistenteLearnings : []
      if (await isDuplicateLearning(botId, toolCfg, guideline, current)) {
        await supabaseAdmin.from('messages').insert({
          conversation_id: conversationId,
          bot_id: botId,
          sender: 'bot',
          is_internal_note: true,
          content: `${SUPERASSISTANT_INFO_PREFIX}: No se guardó un aprendizaje nuevo porque esa regla ya está en la base de conocimiento: "${guideline}"`
        })
        throw new Error('__DUPLICATE_LEARNING__')
      }
      await patchBotSettings(botId, freshSettings => {
        const existingLearnings: SuperassistantLearning[] = Array.isArray(freshSettings.superasistenteLearnings) ? freshSettings.superasistenteLearnings : []
        return { superasistenteLearnings: [...existingLearnings, newLearning].slice(-MAX_STORED_LEARNINGS) }
      })
    }
  } catch (err) {

    if ((err as any)?.message !== '__DUPLICATE_LEARNING__') console.error('SUPERASSISTANT: Error generando/guardando la línea guía:', err)
  }

  await notifyAdminsSuperassistantAnswered({ botId, botSettings, contactLabel, adminName, conversationId })
  return { ok: true, reply }
}

export async function closePendingHumanCommReviews(conversationId: string): Promise<void> {
  try {
    const { data: rows } = await supabaseAdmin
      .from('messages')
      .select('id, payload')
      .eq('conversation_id', conversationId)
      .eq('payload->human_comm_review->>status', 'pending')
    for (const row of rows || []) {
      await supabaseAdmin.from('messages').update({
        payload: { ...(row.payload || {}), human_comm_review: { ...(row.payload?.human_comm_review || {}), status: 'superseded' } }
      }).eq('id', row.id)
    }
  } catch (err) {
    console.error('SUPERASSISTANT: Error cerrando revisiones pendientes de Comunicación humana:', err)
  }
}

async function notifyAdminsSuperassistantAnswered(opts: {
  botId: string
  botSettings: any
  contactLabel: string
  adminName?: string
  conversationId?: string
}): Promise<void> {
  const { botId, botSettings, contactLabel, adminName, conversationId } = opts
  const recipients: string[] = Array.isArray(botSettings?.aiTools?.superasistenteRecipients) ? botSettings.aiTools.superasistenteRecipients : []
  const trimmedRecipients = recipients.map((n: string) => n.trim())
  const allAdmins: any[] = Array.isArray(botSettings?.admins) ? botSettings.admins : []
  const answeredByTrimmed = String(adminName || '').trim().toLowerCase()

  const others = allAdmins.filter(a =>
    (trimmedRecipients.length === 0 || trimmedRecipients.includes((a.name || '').trim())) &&
    a.notifyOnAdminMention !== false &&
    (a.name || '').trim() &&
    (a.name || '').trim().toLowerCase() !== answeredByTrimmed
  )
  if (others.length === 0) return

  const message = `✅ ${adminName?.trim() || 'Un administrador'} ya le dio respuesta a la consulta de Súper Asistente de ${contactLabel} — no hace falta que tú también contestes.`

  try {
    await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
      body: JSON.stringify({ botId, admins: others.map(a => String(a.name).trim()), message, conversationId })
    })
  } catch (err) {
    console.error('SUPERASSISTANT: Error avisando (correo/Telegram/push) que ya se respondió:', err)
  }

  if (botSettings?.aiTools?.superasistenteAnsweredWhatsAppText !== true) return
  const phoneId = botSettings?.connectedWhatsAppPhoneId
  const waToken = botSettings?.connectedWhatsAppToken
  if (!phoneId || !waToken) return

  const sent: string[] = []
  const closed: string[] = []
  let templateCreationTried = false
  const answeredTemplate = getSuperassistantTemplate(botSettings, 'yaRespondida')
  for (const admin of others) {
    if (!admin.notifyChannels?.whatsapp || !admin.phone) continue
    const adminPhone = String(admin.phone).replace(/\D/g, '')
    if (!adminPhone) continue
    try {

      const windowOpen = await hasOpenWhatsAppWindow(botId, adminPhone)
      let res = windowOpen
        ? await sendWhatsAppText({ phoneId, token: waToken, to: adminPhone, body: message })
        : { ok: false as boolean, errorCode: undefined as number | undefined, error: undefined as string | undefined }

      if (!windowOpen || (!res.ok && res.errorCode === 131047)) {
        res = await sendWhatsAppTemplate({
          phoneId,
          token: waToken,
          to: adminPhone,
          templateName: answeredTemplate.name,
          language: answeredTemplate.language,
          bodyParams: [adminName?.trim() || 'Un administrador', contactLabel]
        })

        if (!res.ok && res.errorCode === 132001 && !templateCreationTried && answeredTemplate.name === SUPERASSISTANT_ANSWERED_TEMPLATE.name) {
          templateCreationTried = true
          await createWhatsAppTemplate(botId, SUPERASSISTANT_ANSWERED_TEMPLATE).catch(() => null)
        }
      }
      if (res.ok) sent.push(String(admin.name).trim())
      else closed.push(String(admin.name).trim())
    } catch (err) {
      console.error('SUPERASSISTANT_WHATSAPP: Error avisando que ya se respondió:', err)
    }
  }
  if (conversationId && (sent.length > 0 || closed.length > 0)) {
    const parts = [
      ...(sent.length > 0 ? [`se avisó por WhatsApp a ${sent.join(', ')}`] : []),
      ...(closed.length > 0 ? [`no se pudo por WhatsApp a ${closed.join(', ')} (ventana de 24 h cerrada y la plantilla "${SUPERASSISTANT_ANSWERED_TEMPLATE.name}" todavía no está aprobada por Meta; le llegó por sus otros canales si tiene alguno)`] : [])
    ]
    try {
      await supabaseAdmin.from('messages').insert({
        conversation_id: conversationId,
        bot_id: botId,
        sender: 'bot',
        content: `🦸 [Superasistente]: Aviso de que ${adminName?.trim() || 'un administrador'} ya respondió — ${parts.join('; ')}.`,
        is_internal_note: true
      })
    } catch (err) {
      console.error('SUPERASSISTANT: Error guardando la nota del aviso de ya respondido:', err)
    }
  }
}

const QUESTION_START_RE = /^(qu[eé]|cu[aá]l(es)?|cu[aá]ndo|cu[aá]nt[oa]s?|d[oó]nde|c[oó]mo|qui[eé]n(es)?|por\s*qu[eé]|para\s+(qu[eé]|cu[aá]ndo)|a\s+qu[eé]|de\s+qu[eé]|en\s+qu[eé]|ya\s|tiene|pidi[oó]|quiere|mand[oó]|dijo|es\s+para|super\s*asistente|súper\s*asistente)/i
function looksLikeQuestion(text: string): boolean {
  const t = text.trim()
  if (!t) return false
  return t.includes('?') || t.includes('¿') || QUESTION_START_RE.test(t)
}

const INSTRUCTION_CLITIC_RE = /^\s*(env[ií]ale|m[aá]nd[aá]le|escr[ií]bele|d[ií]le|d[ií]gale|preg[uú]ntale|p[ií]dele|comp[aá]rtele|recu[eé]rdale|av[ií]sale|inf[oó]rmale|conf[ií]rmale|ofr[eé]cele|hazle|acl[aá]rale)\b/i
const INSTRUCTION_VERB_RE = /^\s*(env[ií]a|m[aá]nda|escr[ií]be|redacta|genera)\b.{0,60}\b(mensaje|seguimiento|recordatorio|correo|respuesta)\b/i
const INSTRUCTION_RULES_RE = /\b(no repitas|no prometas|no confirmes|debe (ser|decir|mencionar|incluir)|este (seguimiento|mensaje|texto) debe|que (sea|diga) (claro|cordial|breve)|el cliente s[ií] debe)\b/i

export function extractQuotedLiteral(text: string): string | null {
  const t = String(text || '').trim()
  if (!looksLikeInstructionToAssistant(t) || !/(tal\s+cual|textual|literal|sin\s+cambiar)/i.test(t)) return null
  const m = t.match(/["“«]([\s\S]{15,}?)["”»]\s*\.?\s*$/)
  return m ? m[1].trim() : null
}
export function looksLikeInstructionToAssistant(text: string): boolean {
  const t = String(text || '').trim()
  return INSTRUCTION_CLITIC_RE.test(t) || INSTRUCTION_VERB_RE.test(t) || INSTRUCTION_RULES_RE.test(t)
}

async function classifyAdminMessage(opts: {
  botId: string
  toolCfg: { provider: AIProvider; apiKey: string; model: string }
  pendingQuestion: string
  adminMessage: string
  historyMsgs: any[]
}): Promise<{ tipo: 'pregunta_admin' | 'respuesta_cliente' | 'mensaje_literal'; encontrado: boolean; respuestaAdmin: string; preguntaCliente: string } | null> {
  const { botId, toolCfg, pendingQuestion, adminMessage, historyMsgs } = opts
  const transcript = historyMsgs.map((m: any) => {
    const who = m.sender === 'contact' ? 'Cliente' : m.sender === 'operator' ? 'Asesor' : 'Bot'
    const when = m.created_at
      ? new Date(m.created_at).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
      : ''
    const attachmentNote = Array.isArray(m.attachments) && m.attachments.length > 0
      ? m.attachments.map((a: any) => `[${a.type === 'image' ? 'Imagen' : 'Archivo'}${a.name ? `: ${a.name}` : ''}]`).join(' ')
      : ''
    return `[${when}] ${who}: ${[m.content?.trim(), attachmentNote].filter(Boolean).join(' ')}`
  }).join('\n')

  const systemPrompt = `Eres Súper Asistente, el ayudante INTERNO del equipo de un negocio (nunca hablas aquí con el cliente). El bot le pidió ayuda al equipo con esta duda del cliente: "${pendingQuestion || '(sin pregunta puntual)'}".

Un administrador del equipo te acaba de escribir: "${adminMessage}"

Decide qué es ese mensaje:
- "mensaje_literal": el administrador escribió el mensaje YA REDACTADO para el cliente, hablándole directamente al cliente en segunda persona y listo para enviarse tal cual (ej. "Elvira buena noche, tu reserva se hizo hoy y solo contamos con estos colores… ¿me ayudas diciéndome cuáles eliges?", "Mónica buena tarde, ¿me ayudas con la ubicación por Google Maps?", "¿Alguna de estas propuestas se acomoda a lo que buscas?", "No te preocupes, lo puedes poner en observaciones."). Si saluda al cliente por su nombre o le habla de "tú"/"usted" como si ya fuera el mensaje final, es este tipo.
- "respuesta_cliente": es una instrucción o dato PARA TI sobre qué contestarle al cliente, que tú debes redactar (ej. "dile que...", "pregúntale...", "mándale...", "menciona que...", "pídele...", "dale el total...", "son $1610 más $250 de elevador", "igual $200", "aumentar 4 mesas a $300"). Si habla del cliente en tercera persona ("dile", "que te envíe", "pídele") o solo da datos sueltos, es este tipo.
- "pregunta_admin": el administrador TE está preguntando a TI algo sobre este cliente o esta conversación para poder decidir qué contestar (ej. "¿para qué fecha es el evento?", "¿cuántas personas?", "¿de qué color lo quiere?", "¿ya le mandamos la cotización?", "¿dónde es?"). Una pregunta dirigida AL CLIENTE ("¿te gustó?", "¿alguna se acomoda a lo que buscas?") NO es este tipo: es "mensaje_literal".

Si es "pregunta_admin", busca la respuesta ÚNICAMENTE en la conversación de abajo — nunca inventes ni supongas:
- Si está: "encontrado": true y en "respuesta_admin" contéstale al administrador breve y concreto, con los datos exactos que dijo el cliente (y cuándo lo dijo si ayuda).
- Si NO está: "encontrado": false y en "pregunta_cliente" escribe la pregunta que hay que hacerle al cliente para obtener ese dato.

CONVERSACIÓN (más antigua arriba):
${transcript || '(sin mensajes)'}

Responde ÚNICAMENTE con JSON válido, sin texto extra:
{"tipo":"mensaje_literal" o "respuesta_cliente" o "pregunta_admin","encontrado":true o false,"respuesta_admin":"...","pregunta_cliente":"..."}`

  try {
    const { text, usage } = await callAIProvider({
      provider: toolCfg.provider,
      apiKey: toolCfg.apiKey,
      model: toolCfg.model,
      systemPrompt,
      history: [],
      userMessage: 'Clasifica el mensaje del administrador y responde solo el JSON.',
      temperature: 0,
      maxTokens: 400
    })
    await logAIUsage(supabaseAdmin, { botId, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow' })
    const jsonMatch = (text || '').match(/\{[\s\S]*\}/)
    if (!jsonMatch) return null
    const parsed = JSON.parse(jsonMatch[0])
    const tipo = parsed?.tipo === 'pregunta_admin' ? 'pregunta_admin' : parsed?.tipo === 'mensaje_literal' ? 'mensaje_literal' : 'respuesta_cliente'
    return {
      tipo,
      encontrado: parsed?.encontrado === true,
      respuestaAdmin: String(parsed?.respuesta_admin || '').trim(),
      preguntaCliente: String(parsed?.pregunta_cliente || '').trim()
    }
  } catch (err) {
    console.error('SUPERASSISTANT: Error clasificando el mensaje del admin:', err)
    return null
  }
}

function buildRespondTurn(guidance: string): string {
  return `Tu administrador te acaba de dar esta instrucción para tu SIGUIENTE mensaje al cliente: «${guidance}»

Escribe AHORA SOLO el mensaje para el cliente que cumple EXACTAMENTE esa instrucción, con sus mismos datos y cifras (si dice un precio o una suma, usa esos números). Reglas para este mensaje:
- NO sigas el flujo normal de tu prompt de negocio: no pidas otros datos, no mandes formulario, contrato, cuentas bancarias, anticipo, beneficios ni la cotización completa, a menos que la instrucción lo pida.
- NO contestes otros temas del último mensaje del cliente que la instrucción no menciona.
- Si la instrucción te dice qué preguntar, pregunta exactamente eso; si te da un dato, dáselo al cliente.
- Breve y natural, sin saludar de nuevo y sin mencionar a tu administrador.`
}

function buildRespondInstruction(pendingQuestion: string, guidance: string, hasPendingQuoteDraft = false): string {
  return `###IMPORTANT — INSTRUCCIÓN DIRECTA DE TU ADMINISTRADOR (REGLA CRÍTICA, no es un mensaje del cliente): "${guidance}"

Cúmplela de forma LITERAL y COMPLETA. Esta instrucción puede traer VARIOS datos o instrucciones distintas a la vez, incluso sobre temas separados que no tienen relación entre sí (ej. una precisión sobre un producto Y la respuesta a una pregunta pendiente distinta) — tu respuesta debe reflejar TODOS y cada uno de ellos, nunca solo el que coincide con la pregunta original de abajo. Antes de responder, cuenta cuántos datos o instrucciones distintas trae la guía y revisa que tu mensaje final los mencione todos, uno por uno — no te quedes solo con el primero o el más obvio.

Si te pide que preguntes o pidas algo específico (ej. un dato, un tipo de correo, una confirmación), tu respuesta debe contener una pregunta explícita pidiendo exactamente eso — no asumas que ya lo tienes resuelto solo porque el cliente dio un dato parecido (pero no idéntico) antes en la conversación.

Contexto: hace un momento le avisaste a tu equipo que no sabías responder esto: "${pendingQuestion || '(no se identificó una pregunta puntual)'}" — esto es solo contexto de fondo, no limita de qué puede tratar la instrucción de arriba: puede incluir información adicional sobre otros temas pendientes de esta misma conversación que tu equipo también quiere resolver de una vez. Es posible que ya le hayas contestado algo al cliente sobre este mismo tema ANTES de recibir esta instrucción (revisa los últimos mensajes de la conversación) — si esta instrucción corrige, cambia o contradice lo que ya dijiste, acláraselo al cliente de forma natural y directa, en vez de repetir lo mismo que ya dijiste, ignorar la corrección, o abrir con frases tipo "una precisión importante sobre..." — eso suena como que estás corrigiendo un error tuyo frente al cliente, en vez de simplemente traerle la información que le faltaba. Ese contexto puede traer datos INTERNOS (cuántas piezas hay rentadas, libres u ocupadas en el sistema, la capacidad máxima, cuántos eventos hay ese día): nunca se los digas al cliente, salvo que la instrucción de tu administrador lo pida expresamente.

Escribe TÚ, en este momento, el mensaje real que le vas a mandar al cliente para seguir la conversación — con tu tono normal, sin mencionar que "un administrador" o "un superasistente" te dio la información, como si tú mismo ya la supieras. No cites la instrucción entre comillas, pero sí cumple exactamente lo que pide, en su totalidad, usando sus mismos datos y cifras.

###IMPORTANT — NUNCA ABRAS CON LA MISMA FRASE QUE YA USASTE ANTES (REGLA CRÍTICA): revisa tus últimos mensajes en esta conversación — si ya empezaste una respuesta anterior con algo como "¡Ya tengo la respuesta/lo que estaba pendiente!", "¡Listo, ya puedo confirmarte...!" o cualquier variante parecida, NO vuelvas a abrir con esa misma frase ni con una muy similar, aunque esta respuesta también venga de una consulta resuelta con tu equipo — sonaría repetitivo y mecánico si el cliente ve el mismo anuncio dos veces seguidas. Cada mensaje debe sonar como la continuación natural de la conversación (a veces lo más natural es ir directo al contenido, sin ningún anuncio previo), nunca como una plantilla que repites cada vez que respondes algo pendiente.

###IMPORTANT — NO REPITAS INFORMACIÓN QUE YA LE ACABAS DE MANDAR AL CLIENTE (REGLA CRÍTICA): revisa el ÚLTIMO mensaje que le mandaste al cliente en esta conversación — puede haberse enviado hace apenas unos segundos, incluso desde el panel del Cotizador o de Propuestas Visuales en vez de por ti. Si la instrucción de tu administrador es solo un dato ADICIONAL a ese último mensaje (ej. un descuento, una aclaración corta, una pregunta extra) y no lo corrige ni lo contradice, NO vuelvas a repetir el total, la lista de artículos, el precio ni ningún otro dato que ese último mensaje ya le dio al cliente — agrega solo lo nuevo, de forma natural y breve, como si continuaras la misma idea (ej. "Además, si apartas antes del..." en vez de volver a escribir todo el desglose y el total de nuevo). Repetir información ya mandada solo se justifica cuando la instrucción sí la corrige o la cambia (ver párrafo anterior).

###IMPORTANT — NUNCA vuelvas a saludar ("Hola", "Hola de nuevo", "¡Hola [nombre]!", etc.) ni te presentes de nuevo: esta es la CONTINUACIÓN de una conversación que ya está en curso (revisa los últimos mensajes), no un mensaje de apertura. Empieza directo con la respuesta/información, como seguirías hablando con alguien con quien ya venías platicando.

###IMPORTANT — LIMÍTATE A LO QUE DICE LA INSTRUCCIÓN (REGLA CRÍTICA): tu mensaje debe decir lo que pide la instrucción de tu administrador y nada más. Si la instrucción es corta (ej. "Podría ser algo así", "mándale esto", "dile que sí"), escribe un mensaje igual de corto y natural que la acompañe (si justo antes se mandó una imagen o archivo, preséntalo brevemente) — NO agregues por tu cuenta cotizaciones, precios, totales, descuentos, promociones, anticipo, ni preguntas de cierre como "¿apartamos tu fecha?", aunque tu prompt de negocio diga que normalmente los ofrezcas. Antes de enviar, compara tu mensaje con la instrucción: todo lo que digas debe estar en ella o ser necesario para que suene natural.${hasPendingQuoteDraft ? `

###IMPORTANT — HAY UNA COTIZACIÓN EN BORRADOR QUE TODAVÍA NO SE LE HA MANDADO AL CLIENTE (REGLA CRÍTICA): un asesor la está revisando. NUNCA digas que ya está lista, que ya se la mandaste, ni menciones su total o sus elementos, ni propongas apartar la fecha por ella, a menos que la instrucción de tu administrador lo pida expresamente. Si el cliente espera su cotización, basta con decirle que en breve se la comparten.` : ''}`
}

export async function findMainFlowAiAction(botId: string, botSettings: any): Promise<any | null> {
  const flowId = botSettings?.fallbackFlow
  if (!flowId) return null
  const { data: flow } = await supabaseAdmin.from('flows').select('nodes').eq('id', flowId).eq('bot_id', botId).maybeSingle()
  for (const node of flow?.nodes || []) {
    if (node.type !== 'actionsNode') continue
    const aiAction = (node.data?.actions || []).find((a: any) =>
      a.type === 'aiResponse' || a.type === 'openai' || a.type === 'gemini' || a.type === 'deepseek'
    )
    if (aiAction?.prompt) return aiAction
  }
  return null
}

export async function updateMainFlowAiPrompt(
  botId: string,
  botSettings: any,
  mode: 'agregar_regla' | 'reemplazar_completo',
  text: string
): Promise<{ ok: true; promptAnterior: string; promptNuevo: string } | { ok: false; error: string }> {
  const flowId = botSettings?.fallbackFlow
  if (!flowId) return { ok: false, error: 'Este bot no tiene un Flujo Principal configurado (Ajustes → General → Flujo de Respaldo).' }
  const { data: flow } = await supabaseAdmin.from('flows').select('nodes').eq('id', flowId).eq('bot_id', botId).maybeSingle()
  if (!flow) return { ok: false, error: 'No se encontró el Flujo Principal de este bot.' }

  const nodes: any[] = Array.isArray(flow.nodes) ? flow.nodes : []
  let promptAnterior: string | null = null
  let promptNuevo = ''
  const nextNodes = nodes.map((node: any) => {
    if (promptAnterior !== null || node.type !== 'actionsNode') return node
    const actions: any[] = Array.isArray(node.data?.actions) ? node.data.actions : []
    const aiIndex = actions.findIndex((a: any) => a.type === 'aiResponse' || a.type === 'openai' || a.type === 'gemini' || a.type === 'deepseek')
    if (aiIndex === -1) return node
    promptAnterior = String(actions[aiIndex].prompt || '')
    promptNuevo = mode === 'reemplazar_completo' ? text.trim() : `${promptAnterior}\n\n${text.trim()}`.trim()
    const nextActions = [...actions]
    nextActions[aiIndex] = { ...actions[aiIndex], prompt: promptNuevo }
    return { ...node, data: { ...node.data, actions: nextActions } }
  })

  if (promptAnterior === null) return { ok: false, error: 'El Flujo Principal de este bot no tiene ninguna acción de IA configurada.' }

  const { error: flowErr } = await supabaseAdmin.from('flows').update({ nodes: nextNodes }).eq('id', flowId)
  if (flowErr) return { ok: false, error: `No se pudo guardar el flujo: ${flowErr.message}` }

  await patchBotSettings(botId, () => ({ aiSystemPrompt: promptNuevo }))

  return { ok: true, promptAnterior, promptNuevo }
}

export function applyFixedMarkers(text: string, markerReplacements: any): string {
  const replacements: { marker?: string; text?: string }[] = Array.isArray(markerReplacements) ? markerReplacements : []
  let out = text
  for (const r of replacements) {
    if (r.marker && typeof r.text === 'string') out = out.split(r.marker).join(r.text)
  }
  return out
}
