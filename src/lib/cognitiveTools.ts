import { callAIProvider, resolveToolProviderModel, type AIProvider, type AIChatTurn, type AICallResult } from './aiProviders'
import type { AIAgent } from '@/types'

export interface ToolModelConfig {
  provider: AIProvider
  apiKey: string
  model: string

  onUsage?: (usage: AICallResult['usage']) => void
}

async function callAiTool(cfg: ToolModelConfig, systemPrompt: string, userMessage: string, history: AIChatTurn[] = []): Promise<string> {
  const { text, usage } = await callAIProvider({
    provider: cfg.provider,
    apiKey: cfg.apiKey,
    model: cfg.model,
    systemPrompt,
    history,
    userMessage,
    temperature: 0,
    maxTokens: 200
  })
  cfg.onUsage?.(usage)
  return text || ''
}

function extractJson(raw: string): any {
  const trimmed = raw.trim()
  try {
    return JSON.parse(trimmed)
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/)
    if (match) return JSON.parse(match[0])
    throw new Error('No se encontró JSON en la respuesta.')
  }
}

export const LEAD_CLASSIFICATIONS = ['Caliente', 'Tibio', 'Frío'] as const

export interface SentimentOption {
  id: string
  label: string
  icon: string
  alertTag?: string
}

export const DEFAULT_SENTIMENT_OPTIONS: SentimentOption[] = [
  { id: 'feliz', label: 'Feliz', icon: '😊' },
  { id: 'neutral', label: 'Neutral', icon: '😐' },
  { id: 'enojado', label: 'Enojado', icon: '😠', alertTag: 'Prioridad Alta' }
]

export async function classifyLead(cfg: ToolModelConfig, userMessage: string): Promise<string | null> {
  try {
    const raw = await callAiTool(cfg, 'Clasifica la intención de compra de este mensaje de un cliente de WhatsApp. Responde ÚNICAMENTE con una palabra: "Caliente" (listo para comprar/contratar ahora), "Tibio" (interesado pero comparando o con dudas), o "Frío" (curiosidad, sin intención clara de compra).', userMessage)
    const clean = raw.trim().replace(/[."']/g, '')
    return (LEAD_CLASSIFICATIONS as readonly string[]).find(c => clean.toLowerCase().includes(c.toLowerCase())) || null
  } catch {
    return null
  }
}

export async function analyzeSentiment(cfg: ToolModelConfig, userMessage: string, options: SentimentOption[]): Promise<SentimentOption | null> {
  const opts = options.length > 0 ? options : DEFAULT_SENTIMENT_OPTIONS
  try {
    const labels = opts.map(o => `"${o.label}"`).join(', ')
    const raw = await callAiTool(cfg, `Detecta la emoción principal de este mensaje de un cliente de WhatsApp. Responde ÚNICAMENTE con una de estas palabras: ${labels}.`, userMessage)
    const clean = raw.trim().replace(/[."']/g, '').toLowerCase()
    return opts.find(o => clean.includes(o.label.toLowerCase())) || null
  } catch {
    return null
  }
}

export async function extractContactData(cfg: ToolModelConfig, userMessage: string): Promise<{ email?: string; phone?: string; name?: string } | null> {
  try {
    const raw = await callAiTool(cfg, 'Extrae de este mensaje de WhatsApp cualquier correo electrónico, número de teléfono, o nombre de persona que el cliente haya escrito explícitamente. Responde ÚNICAMENTE con un objeto JSON (sin markdown, sin explicación) de la forma {"email":"","phone":"","name":""} — deja cadena vacía en lo que no encuentres. No inventes datos que no estén en el texto.', userMessage)
    const parsed = extractJson(raw)
    const email = typeof parsed.email === 'string' ? parsed.email.trim() : ''
    const phone = typeof parsed.phone === 'string' ? parsed.phone.trim() : ''
    const name = typeof parsed.name === 'string' ? parsed.name.trim() : ''
    if (!email && !phone && !name) return null
    return { email: email || undefined, phone: phone || undefined, name: name || undefined }
  } catch {
    return null
  }
}

export async function translateIfNeeded(cfg: ToolModelConfig, userMessage: string): Promise<{ translated: string; language: string } | null> {
  try {
    const raw = await callAiTool(cfg, 'Detecta el idioma de este mensaje de WhatsApp. Si YA está en español, responde {"isSpanish":true}. Si está en otro idioma, responde {"isSpanish":false,"language":"<idioma en español, ej. Inglés>","translated":"<traducción al español>"}. Responde ÚNICAMENTE JSON, sin markdown, sin explicación.', userMessage)
    const parsed = extractJson(raw)
    if (parsed.isSpanish || !parsed.translated) return null
    return { translated: String(parsed.translated).trim(), language: String(parsed.language || 'Desconocido').trim() }
  } catch {
    return null
  }
}

export async function isSimpleCustomerMessage(cfg: ToolModelConfig, lastBusinessMessage: string, userMessage: string): Promise<boolean> {
  try {
    const raw = await callAiTool(
      cfg,
      'Eres un clasificador para un chatbot de ventas por WhatsApp. Te doy el último mensaje que mandó el negocio y el mensaje nuevo del cliente. Responde "SIMPLE" SOLO si el mensaje del cliente se contesta con algo breve que no requiere calcular, cotizar ni tomar una decisión de venta: un saludo, un agradecimiento, una despedida, un "ok"/"perfecto"/"va", un acuse de recibo, o una pregunta de un dato fijo del negocio (horario, dirección, ubicación, teléfono, redes sociales). Responde "COMPLEJO" si el cliente: pide o habla de precios, cotización, paquetes, servicios o disponibilidad; da o cambia datos de su evento (fecha, lugar, personas, horarios, pisos); acepta o rechaza una cotización, quiere apartar, reservar o pagar, pide datos bancarios o manda un comprobante; pide un cambio; se queja o está molesto; menciona o manda fotos, audios o documentos; o hace cualquier pregunta que no sea un dato fijo. Si dudas, responde "COMPLEJO". Responde ÚNICAMENTE "SIMPLE" o "COMPLEJO".',
      `Último mensaje del negocio:\n${lastBusinessMessage.slice(0, 800) || '(ninguno)'}\n\nMensaje nuevo del cliente:\n${userMessage.slice(0, 600)}`
    )
    return /^simple/i.test(raw.trim())
  } catch {
    return false
  }
}

export async function detectObjection(cfg: ToolModelConfig, userMessage: string): Promise<boolean> {
  try {
    const raw = await callAiTool(cfg, 'Eres un clasificador para un chatbot de ventas por WhatsApp. Determina si este mensaje de un cliente expresa una OBJECIÓN de compra real — duda o resistencia sobre precio, confianza/seguridad, tiempos, logística, o comparación con la competencia. Una simple pregunta informativa (ej. "¿cuánto cuesta?", "¿qué incluye?") NO es una objeción. Responde ÚNICAMENTE "SI" o "NO".', userMessage)
    return /^s[ií]/i.test(raw.trim())
  } catch {
    return false
  }
}

export async function detectSpamEmail(cfg: ToolModelConfig, opts: { fromAddress: string; fromName: string; subject: string; textBody: string }): Promise<boolean> {
  try {
    const snippet = opts.textBody.slice(0, 1500)
    const raw = await callAiTool(
      cfg,
      'Eres un clasificador para la bandeja de correo de un negocio. Determina si este correo es una consulta REAL de un cliente o prospecto dirigida al negocio (aunque sea una pregunta corta, un seguimiento, o una respuesta a algo previo) — en ese caso responde "NO". Un correo breve o incluso sin contenido claro (ej. "Hola", "Ok", "Gracias") que sea una respuesta directa dentro de un hilo con el negocio (contiene texto citado de un correo anterior, tipo "El ... escribió:" o líneas con ">") es una respuesta humana real, NO spam — responde "NO". Responde "SI" (es spam/ruido y NO debe recibir una respuesta automática de ventas) SOLO si es: un boletín o correo publicitario, una notificación automática o de "no-reply", un hilo reenviado o con copia (CC) entre terceros que no le está preguntando nada al negocio directamente, un correo puramente informativo/administrativo interno, o correo malicioso/phishing. Responde ÚNICAMENTE "SI" o "NO".',
      `De: ${opts.fromName} <${opts.fromAddress}>\nAsunto: ${opts.subject}\n\n${snippet}`
    )
    return /^s[ií]/i.test(raw.trim())
  } catch {
    return false
  }
}

export async function matchAiTrigger(
  cfg: ToolModelConfig,
  userMessage: string,
  history: AIChatTurn[],
  triggers: { id: string; name: string; description?: string }[],
  onError?: (err: unknown) => void,

  handoffSummary?: string,

  todayLabel?: string,

  bookingContext?: string
): Promise<string | null> {
  if (triggers.length === 0) return null
  try {
    const list = triggers.map(t => `- "${t.name}": ${(t.description || '').trim() || '(sin descripción — usa el nombre como guía de cuándo aplica)'}`).join('\n')
    const bookingsBlock = bookingContext?.trim() ? `\n\n${bookingContext.trim()}` : ''
    const handoffContext = handoffSummary?.trim()
      ? `\n\nContexto adicional: un agente humano atendió esta conversación antes y la devolvió al bot con este resumen (puede mencionar una cita/reserva ya confirmada — no actives un disparador de agendar/reservar solo porque el cliente confirma, agradece o se despide de algo que este resumen ya deja como hecho):\n${handoffSummary.trim()}`
      : ''
    const todayContext = todayLabel?.trim()
      ? `\n\nHoy es: ${todayLabel.trim()}. Usa esta fecha real (no lo que el cliente diga o parezca implicar) para calcular a qué día se refiere "hoy"/"mañana"/"este viernes"/etc., y para decidir si ese día cae en fin de semana o entre semana cuando la descripción de un disparador dependa de eso. Si un disparador depende de una fecha concreta y en el historial que tienes NO aparece ninguna fecha que el cliente haya dado, no lo actives asumiendo que es hoy solo por el tono de urgencia de la conversación.`
      : ''

    const confirmationGuardrail = '\n\nGUARDARRAÍL IMPORTANTE: si el ÚLTIMO mensaje del cliente es solo un agradecimiento, una confirmación de que asistirá/lo hará, o una despedida sobre algo que YA quedó resuelto/agendado/confirmado antes en esta conversación (ej. "perfecto, allí estaremos, gracias", "genial, gracias", "ok nos vemos") — SIN mencionar ni pedir nada nuevo (un día, una hora, un cambio, una cancelación) — normalmente NINGÚN disparador debe activarse, aunque el mensaje mencione de pasada el día/hora de esa cita ya confirmada. Actívalo solo si el propio mensaje del cliente contiene una solicitud o dato nuevo real.'
    const systemPrompt = `Eres un clasificador de intención para un chatbot de WhatsApp. Estos son los disparadores configurados — cada uno debe activarse solo cuando el ÚLTIMO mensaje del cliente (usando el resto de la conversación como contexto) corresponde de verdad a esa intención:\n${list}\n\nResponde ÚNICAMENTE con el nombre EXACTO de un disparador (tal cual aparece entre comillas arriba, sin comillas en tu respuesta) si alguno aplica al último mensaje, o la palabra NINGUNO si ninguno aplica. No expliques nada más.${handoffContext}${todayContext}${bookingsBlock}${confirmationGuardrail}`
    const raw = await callAiTool(cfg, systemPrompt, userMessage, history)
    const clean = raw.trim().replace(/^["']|["']$/g, '').replace(/\.$/, '')
    if (!clean || /^ninguno$/i.test(clean)) return null
    const matched = triggers.find(t => t.name.toLowerCase() === clean.toLowerCase())
    return matched?.id || null
  } catch (err) {
    onError?.(err)
    return null
  }
}

function normalizeForQuote(s: string): string {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim()
}

export async function confirmHumanTransfer(
  cfg: ToolModelConfig,
  userMessage: string,
  history: AIChatTurn[],
  trigger: { name: string; description?: string },
  onError?: (err: unknown) => void,

  repeatNote?: string
): Promise<{ ok: boolean; reason: string }> {
  try {
    const clientMessages = [
      ...history.filter(h => h.role === 'user').slice(-6).map(h => h.content),
      userMessage
    ].filter(m => m && m.trim())
    const systemPrompt = `Eres un verificador ESTRICTO. Un clasificador propuso pasar esta conversación de WhatsApp a una persona del equipo con el disparador "${trigger.name}". Su criterio, tal como lo escribió el negocio, es:

"""${(trigger.description || '').trim() || '(sin descripción)'}"""

Pasar a una persona es la EXCEPCIÓN: el bot responde solo casi todo (productos, paquetes, precios, sesiones, horarios, ubicación de sucursales, métodos de pago, envíos, cómo comprar o agendar, fotos, extras). Que el cliente pregunte por productos o precios, diga sus semanas, pregunte por una categoría, salude, agradezca o hable en plural NO es motivo. Que el cliente REPITA el mismo mensaje varias veces seguidas porque el bot todavía no le contestó NO es frustración ni insistencia: es que el bot tardó — tampoco es motivo.

Decide si el cliente, EN SUS PROPIOS MENSAJES (no en los del bot), cumple EXPLÍCITAMENTE alguno de los criterios de arriba. Debes citar la frase exacta del cliente que lo demuestra.
Responde ÚNICAMENTE con JSON válido: {"cumple": true o false, "evidencia": "<frase copiada textualmente de un mensaje del cliente, o vacío>", "criterio": "<cuál criterio cumple, o vacío>"}`
    const raw = await callAiTool(cfg, systemPrompt, `${repeatNote ? `AVISO DEL SISTEMA: ${repeatNote}\n\n` : ''}Mensajes recientes del cliente:\n${clientMessages.map(m => `- ${m}`).join('\n')}\n\nConversación completa:\n${history.slice(-10).map(h => `${h.role === 'user' ? 'Cliente' : 'Bot'}: ${h.content}`).join('\n')}\nCliente: ${userMessage}`)
    const parsed = extractJson(raw)
    const evidence = String(parsed?.evidencia || '').trim()
    if (parsed?.cumple !== true || !evidence) {
      return { ok: false, reason: 'el cliente no cumple ninguno de los criterios del disparador' }
    }
    const haystack = normalizeForQuote(clientMessages.join(' | '))
    const needle = normalizeForQuote(evidence)
    if (needle.length < 3 || !haystack.includes(needle)) {
      return { ok: false, reason: 'la frase que justificaba la transferencia no aparece en lo que escribió el cliente' }
    }
    return { ok: true, reason: String(parsed?.criterio || '').trim() }
  } catch (err) {
    onError?.(err)
    return { ok: true, reason: 'no se pudo verificar (error técnico)' }
  }
}

export function isPaymentCriteria(rule: string): boolean {
  return /comprobante|anticipo|transferencia|dep[oó]sito/i.test(rule.slice(0, 240))
}

export function buildNotifyAdminSystemPrompt(rule: string, todayLabel?: string): string {
  const todayContext = todayLabel?.trim()
    ? `\n\nHoy es: ${todayLabel.trim()}. Usa esta fecha real (nunca lo que el cliente parezca implicar ni el tono de urgencia de la conversación) para resolver cualquier fecha que se mencione. Si el criterio depende de que algo sea HOY, MAÑANA o dentro de cierto plazo, compara la fecha concreta del cliente contra esta fecha real y responde NO cuando no coincida — aunque el cliente tenga prisa, quiera apartar o el bot le haya hablado de urgencia o de descuentos por tiempo limitado. Si el criterio depende de una fecha y en el historial que tienes NO aparece ninguna fecha que el cliente haya dado (ni "hoy", ni un día/mes concreto), NO asumas que es hoy solo por el tono de urgencia o porque esté pagando/apartando — responde NO: sin una fecha real que contrastar, el criterio no se puede dar por cumplido. Las fechas y horas que aparecen DENTRO de un comprobante de pago, recibo o captura de transferencia son la fecha del pago, NO la fecha del evento del cliente: nunca las uses para decidir si el evento es hoy.`
    : ''
  const paymentNote = isPaymentCriteria(rule)
    ? `\n\nSi el criterio habla de que el cliente haga o mande un pago (comprobante, ficha, transferencia, depósito), responde SI únicamente en el turno en que el cliente manda la imagen/documento del comprobante, o dice explícitamente que YA lo pagó/mandó — nunca en los turnos posteriores en los que solo se sigue hablando del tema, y nunca cuando el cliente solo confirma que QUIERE pagar/apartar (ej. un "sí" respondiendo "¿quieres que apartemos tu fecha?" o "¿procedemos con el pago?") sin haber mandado o mencionado el pago en sí — querer pagar no es lo mismo que haber pagado.`
    : `\n\nIMPORTANTE: este criterio NO trata de pagos. Que el cliente haya mandado un comprobante de pago, una imagen, un documento o un "listo" / "favor de confirmar" junto con él NO cumple este criterio — evalúalo solo por lo que dice, ignorando el comprobante. Si lo único que pasó en el último mensaje es que el cliente mandó su comprobante o confirmó su pago, responde NO.`
  return `Eres un supervisor que observa una conversación de WhatsApp entre un cliente y el chatbot de un negocio. Tu única tarea es decidir si hay que avisarle al equipo humano del negocio, según este criterio:\n\n"${rule}"\n\nEvalúa el ÚLTIMO mensaje del cliente usando el resto de la conversación como contexto. Responde ÚNICAMENTE con la palabra SI si el criterio se cumple en este momento de la conversación, o NO si no se cumple. No expliques nada.\n\nSé estricto: responde SI solo cuando el criterio se cumple de verdad. Un cliente preguntando algo, pidiendo información, o siguiendo la conversación normal NO cumple el criterio a menos que el criterio lo diga explícitamente. Ante la duda, responde NO.${paymentNote}${todayContext}`
}

export async function shouldNotifyAdmin(
  cfg: ToolModelConfig,
  userMessage: string,
  history: AIChatTurn[],
  criteria: string,
  onError?: (err: unknown) => void,

  todayLabel?: string
): Promise<boolean> {
  const rule = (criteria || '').trim()
  if (!rule) return false
  try {

    const trimmedHistory = history.map(h => ({
      ...h,
      content: h.content.length > 300 ? `${h.content.slice(0, 300)}…` : h.content
    }))
    const systemPrompt = buildNotifyAdminSystemPrompt(rule, todayLabel)
    const raw = await callAiTool(cfg, systemPrompt, userMessage, trimmedHistory)
    return /^s[ií]\b/i.test(raw.trim().replace(/^["']/, ''))
  } catch (err) {
    onError?.(err)
    return false
  }
}

export function buildNotifyAdminScreenPrompt(rules: string[], todayLabel?: string): string {
  const list = rules.map((r, i) => `${i + 1}. "${r}"`).join('\n\n')
  const today = todayLabel?.trim() ? `\n\nHoy es: ${todayLabel.trim()}.` : ''
  return `Eres un primer filtro que observa una conversación de WhatsApp entre un cliente y el chatbot de un negocio. El negocio tiene estos criterios para avisarle a su equipo humano, numerados:\n\n${list}\n\nRevisa el ÚLTIMO mensaje del cliente (usando el resto de la conversación como contexto) e indica qué criterios PODRÍAN cumplirse en este momento. Después, cada criterio que marques se revisa con más cuidado por separado, así que si dudas de alguno, márcalo. Pero no marques un criterio solo porque el tema se parezca: un cliente que saluda, pregunta precios o información, o sigue la conversación normal no cumple ninguno, salvo que el criterio lo diga explícitamente.${today}\n\nResponde ÚNICAMENTE con los NÚMEROS de los criterios que podrían cumplirse, separados con "|" (ej. "2" o "1|3"), o NINGUNO. No expliques nada.`
}

export async function screenNotifyAdminRules(
  cfg: ToolModelConfig,
  userMessage: string,
  history: AIChatTurn[],
  rules: string[],
  todayLabel?: string
): Promise<boolean[] | null> {
  if (rules.length === 0) return []
  try {

    const trimmedHistory = history.map(h => ({
      ...h,
      content: h.content.length > 300 ? `${h.content.slice(0, 300)}…` : h.content
    }))
    const raw = await callAiTool(cfg, buildNotifyAdminScreenPrompt(rules, todayLabel), userMessage, trimmedHistory)
    const clean = raw.trim().replace(/^["']|["']$/g, '').replace(/\.$/, '')
    if (/^ninguno$/i.test(clean)) return rules.map(() => false)
    if (!/^[\d\s|,]+$/.test(clean)) return null
    const picked = new Set((clean.match(/\d+/g) || []).map(Number))
    if (Array.from(picked).some(n => n < 1 || n > rules.length)) return null
    return rules.map((_, i) => picked.has(i + 1))
  } catch {
    return null
  }
}

export async function matchesDateMention(
  cfg: ToolModelConfig,
  userMessage: string,
  history: AIChatTurn[],
  dateLabel: string,
  todayLabel: string,
  onError?: (err: unknown) => void
): Promise<boolean> {
  if (!dateLabel?.trim()) return false
  try {
    const trimmedHistory = history.map(h => ({
      ...h,
      content: h.content.length > 300 ? `${h.content.slice(0, 300)}…` : h.content
    }))
    const systemPrompt = `Eres un clasificador que observa una conversación de WhatsApp entre un cliente y el chatbot de un negocio. Tu única tarea es decidir si el ÚLTIMO mensaje del cliente menciona o se refiere a esta fecha concreta:\n\n"${dateLabel.trim()}"\n\nHoy es: ${todayLabel.trim() || '(no disponible)'}. Usa esta fecha real para resolver cualquier forma en que el cliente se refiera a un día — directamente (ej. "el 25 de septiembre", "el 25") o de forma relativa calculada desde hoy (ej. "el próximo jueves", "mañana", "en 3 días", "este fin de semana") — y compárala contra la fecha objetivo de arriba.\n\nResponde ÚNICAMENTE con la palabra SI si el cliente se está refiriendo A ESA FECHA EXACTA, o NO si se refiere a cualquier otra fecha, a una fecha genérica sin precisar, o si no menciona ninguna fecha en absoluto. Ante la duda, responde NO. No expliques nada.`
    const raw = await callAiTool(cfg, systemPrompt, userMessage, trimmedHistory)
    return /^s[ií]\b/i.test(raw.trim().replace(/^["']/, ''))
  } catch (err) {
    onError?.(err)
    return false
  }
}

export async function selectRelevantCopilotBlocks(
  cfg: ToolModelConfig,
  question: string,
  history: AIChatTurn[],
  blocks: { id: string; title: string; description: string }[]
): Promise<string[]> {
  if (blocks.length === 0) return []
  try {
    const list = blocks.map(b => `- "${b.title || b.id}": ${(b.description || '').trim() || '(sin descripción — usa el título como guía de cuándo aplica)'}`).join('\n')
    const systemPrompt = `Eres un clasificador que decide qué secciones de un catálogo hacen falta para responder la pregunta de un asesor de atención al cliente. Estas son las secciones disponibles:\n${list}\n\nResponde ÚNICAMENTE con los títulos EXACTOS (tal cual aparecen entre comillas arriba) de TODAS las secciones que podrían hacer falta para responder la pregunta — puede ser una, varias, o ninguna. Sepáralos con "|" si son varias (ej. "Servicios de Personal|Elementos Adicionales"). Ante la duda de si una sección aplica, inclúyela — es preferible mandar una de más que dejar al que responde sin la información que necesita. Si de plano ninguna aplica (ej. un saludo, una pregunta que no es sobre el catálogo), responde NINGUNO. No expliques nada más.`
    const raw = await callAiTool(cfg, systemPrompt, question, history)
    const clean = raw.trim().replace(/^["']|["']$/g, '')
    if (!clean || /^ninguno$/i.test(clean)) return []
    const requestedTitles = clean.split('|').map(t => t.trim().replace(/^["']|["']$/g, '').toLowerCase()).filter(Boolean)
    const matchedIds = blocks.filter(b => requestedTitles.includes((b.title || b.id).toLowerCase())).map(b => b.id)
    return matchedIds
  } catch {

    return blocks.map(b => b.id)
  }
}

export async function selectRelevantFlowPromptBlocks(
  cfg: ToolModelConfig,
  userMessage: string,
  history: AIChatTurn[],
  blocks: { id: string; title: string; description: string }[]
): Promise<string[]> {
  if (blocks.length === 0) return []
  try {

    const list = blocks.map((b, i) => `${i + 1}. "${b.title || b.id}": ${(b.description || '').trim() || '(sin descripción — usa el título como guía de cuándo aplica)'}`).join('\n')
    const systemPrompt = `Eres un clasificador que decide qué secciones de un catálogo de precios hacen falta para seguir esta conversación entre un cliente y un negocio de renta de servicios para eventos. Estas son las secciones disponibles, numeradas:\n${list}\n\nUsa TODA la conversación (no solo el último mensaje) para decidir — un cliente puede estar cotizando VARIOS servicios distintos a la vez, o preguntar por uno sin repetir su nombre porque ya se estableció antes. El ÚLTIMO mensaje del cliente manda: incluye la sección que corresponde a lo que pregunta AHORA aunque la conversación venga hablando de otro servicio (ej. venían cotizando un paquete con DJ y ahora pregunta por la renta del equipo solo). Si el servicio que menciona puede corresponder a más de una sección — por ejemplo "audio e iluminación" sin aclarar si lo quiere con DJ/operador o solo la renta del equipo —, incluye TODAS las secciones que lo contengan. Responde ÚNICAMENTE con los NÚMEROS de TODAS las secciones que podrían hacer falta, separados con "|" (ej. "1|4"). Ante la duda de si una sección aplica, inclúyela — es preferible mandar una de más que dejar al bot sin la información que necesita para cotizar bien. Si de plano ninguna aplica todavía (ej. un saludo inicial sin mencionar ningún servicio), responde NINGUNO. No expliques nada más.`
    const raw = await callAiTool(cfg, systemPrompt, userMessage, history)

    const clean = raw.trim().replace(/[*`_]+/g, '').replace(/^["']|["']$/g, '')
      .replace(/^(secci[oó]n(es)?|n[uú]meros?|respuesta)\s*:?\s*/i, '').replace(/\s+y\s+/gi, '|').trim()
    if (!clean || /^ninguno\.?$/i.test(clean)) return []
    const picked = new Set<string>()

    if (/^[\d\s|,.;/-]+$/.test(clean)) {
      for (const n of clean.match(/\d+/g) || []) {
        const block = blocks[Number(n) - 1]
        if (block) picked.add(block.id)
      }
    }

    const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
    for (const part of clean.split('|').map(t => norm(t)).filter(t => t.length >= 4 && !/^\d+$/.test(t))) {
      for (const b of blocks) {
        const title = norm(b.title || b.id)
        if (title === part || title.includes(part) || part.includes(title) || norm(b.id) === part) picked.add(b.id)
      }
    }
    if (picked.size === 0) console.warn('FLOW_PROMPT_BLOCKS: el selector no devolvió ninguna sección interpretable:', JSON.stringify(raw).slice(0, 200))
    return blocks.filter(b => picked.has(b.id)).map(b => b.id)
  } catch {

    return blocks.map(b => b.id)
  }
}

export async function selectAgentForMessage(
  cfg: ToolModelConfig,
  userMessage: string,
  agents: AIAgent[]
): Promise<string | null> {
  const candidates = agents.filter(a => a.specialty?.trim())
  if (candidates.length === 0) return null
  try {
    const list = candidates.map(a => `- "${a.name}": ${a.specialty.trim()}`).join('\n')
    const systemPrompt = `Eres un clasificador que decide a qué agente especializado canalizar el mensaje de un cliente. Estos son los agentes disponibles y de qué se especializa cada uno:\n${list}\n\nResponde ÚNICAMENTE con el nombre EXACTO de un agente (tal cual aparece entre comillas arriba, sin comillas en tu respuesta) que mejor corresponde al mensaje del cliente, o la palabra NINGUNO si el mensaje no corresponde claramente a ninguna especialidad (ej. un saludo genérico, una pregunta que no calza con ninguna). No expliques nada más.`
    const raw = await callAiTool(cfg, systemPrompt, userMessage, [])
    const clean = raw.trim().replace(/^["']|["']$/g, '').replace(/\.$/, '')
    if (!clean || /^ninguno$/i.test(clean)) return null
    const matched = candidates.find(a => a.name.toLowerCase() === clean.toLowerCase())
    return matched?.id || null
  } catch {
    return null
  }
}

export async function matchSessionWithAI(
  cfg: ToolModelConfig,
  candidates: { id: string; name: string }[],
  rawValue: string
): Promise<string | null> {
  if (candidates.length === 0) return null
  try {
    const list = candidates.map(c => `- "${c.name}"`).join('\n')
    const systemPrompt = `Eres un clasificador para un sistema de reservas. Un cliente mencionó una sesión de interés, guardada como este texto: "${rawValue}". Estas son las sesiones configuradas que podrían coincidir:\n${list}\n\nResponde ÚNICAMENTE con el nombre EXACTO de la sesión (tal cual aparece entre comillas arriba, sin comillas en tu respuesta) que mejor corresponde a ese texto, o la palabra NINGUNO si de verdad no se puede saber cuál de las dos quiso decir. No expliques nada más.`
    const raw = await callAiTool(cfg, systemPrompt, rawValue, [])
    const clean = raw.trim().replace(/^["']|["']$/g, '').replace(/\.$/, '')
    if (!clean || /^ninguno$/i.test(clean)) return null
    const matched = candidates.find(c => c.name.toLowerCase() === clean.toLowerCase())
    return matched?.id || null
  } catch {
    return null
  }
}

export async function extractTriggerCufs(
  cfg: ToolModelConfig,
  fields: { key: string; question?: string }[],
  history: AIChatTurn[],
  userMessage: string
): Promise<Record<string, string>> {
  if (fields.length === 0) return {}
  try {

    const list = fields.map(f => `- "${f.key}": ${(f.question || '').trim() || `(sin pregunta configurada — "${f.key}" es solo el nombre interno de este dato, el valor real debe salir de lo que el cliente escribió)`}`).join('\n')
    const systemPrompt = `Eres un extractor de datos para un chatbot de WhatsApp. Necesitas encontrar estos datos, SI YA fueron mencionados en la conversación (no los inventes, no asumas):\n${list}\n\nResponde ÚNICAMENTE con un objeto JSON plano donde cada clave es el nombre exacto del dato de arriba y el valor es lo que el cliente dijo (tal cual, sin reformatear) — nunca el nombre de la clave ni la descripción del dato. Si un dato no se mencionó en ningún momento de la conversación, omite esa clave por completo — no la incluyas con valor vacío ni null. Si ninguno se mencionó, responde {}.`
    const raw = await callAiTool(cfg, systemPrompt, userMessage, history)
    const parsed = extractJson(raw)
    if (!parsed || typeof parsed !== 'object') return {}
    const result: Record<string, string> = {}
    for (const f of fields) {
      const val = parsed[f.key]
      const clean = (val !== undefined && val !== null) ? String(val).trim() : ''

      if (clean && clean.toLowerCase() !== f.key.toLowerCase() && clean !== (f.question || '').trim()) {
        result[f.key] = clean
      }
    }
    return result
  } catch {
    return {}
  }
}

export function validateCufValue(value: string, validation?: string): string | null {
  const v = (value || '').trim()
  if (!validation || validation === 'none') return null
  if (validation === 'phone') {
    const digits = v.replace(/[\s()+-]/g, '')
    return /^\d{7,15}$/.test(digits) ? null : 'Ese teléfono no parece válido. ¿Puedes escribirlo de nuevo, solo con números?'
  }
  if (validation === 'email') {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : 'Ese correo no parece válido. ¿Puedes escribirlo de nuevo?'
  }
  if (validation === 'number') {
    return /^-?\d+(\.\d+)?$/.test(v.replace(/,/g, '')) ? null : 'Eso no parece un número. ¿Puedes escribirlo de nuevo?'
  }
  return null
}

export interface AiToolsSettings {
  leadClassifier?: boolean
  sentimentAnalyzer?: boolean
  dataExtractor?: boolean
  languageTranslator?: boolean

  smartImages?: boolean

  smartCalendar?: boolean

  objectionHandling?: boolean

  depositGuardrail?: boolean
}

export async function runCognitiveTools(opts: {
  aiTools: AiToolsSettings | undefined

  settings: any
  userMessage: string
  existingVariables: Record<string, any>

  sentimentOptions?: SentimentOption[]

  updateVariable: (key: string, value: string) => Promise<void> | void
  addTags: (tagsToAdd: string[]) => Promise<void> | void

  addInternalNote: (content: string) => Promise<void> | void
}): Promise<void> {
  const { aiTools, settings, userMessage, existingVariables, sentimentOptions, updateVariable, addTags, addInternalNote } = opts
  if (!userMessage.trim() || !aiTools) return

  const jobs: Promise<void>[] = []

  if (aiTools.leadClassifier) {
    const cfg = resolveToolProviderModel(settings, 'leadClassifier')
    if (cfg) jobs.push(classifyLead(cfg, userMessage).then(async result => {
      if (!result) return
      await updateVariable('clasificacion_lead', result)
      await addTags([`Lead: ${result}`])
    }))
  }

  if (aiTools.sentimentAnalyzer) {
    const cfg = resolveToolProviderModel(settings, 'sentimentAnalyzer')
    if (cfg) jobs.push(analyzeSentiment(cfg, userMessage, sentimentOptions || DEFAULT_SENTIMENT_OPTIONS).then(async result => {
      if (!result) return
      await updateVariable('sentimiento', result.label)
      if (result.alertTag) {
        await addTags([result.alertTag])
      }
    }))
  }

  if (aiTools.dataExtractor) {
    const cfg = resolveToolProviderModel(settings, 'dataExtractor')
    if (cfg) jobs.push(extractContactData(cfg, userMessage).then(async result => {
      if (!result) return

      if (result.email && !existingVariables.email) await updateVariable('email', result.email)
      if (result.phone && !existingVariables.phone) await updateVariable('phone', result.phone)
      if (result.name && !existingVariables.full_name) await updateVariable('full_name', result.name)
    }))
  }

  if (aiTools.languageTranslator) {
    const cfg = resolveToolProviderModel(settings, 'languageTranslator')
    if (cfg) jobs.push(translateIfNeeded(cfg, userMessage).then(async result => {
      if (!result) return
      await addInternalNote(`🌐 [Traducción — ${result.language}]: ${result.translated}`)
    }))
  }

  if (aiTools.objectionHandling && String(settings?.objectionHandlingGuide || '').trim()) {
    const cfg = resolveToolProviderModel(settings, 'objectionHandling')
    if (cfg) jobs.push(detectObjection(cfg, userMessage).then(async isObjection => {

      await updateVariable('__objectionGuidance', isObjection ? String(settings.objectionHandlingGuide).trim() : '')
    }))
  }

  await Promise.all(jobs)
}

function normalizeForKeywordMatch(text: string): string {
  return ` ${String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9*]+/g, ' ').trim()} `
}

export function parseBlockKeywords(block: { keywords?: string | string[] | null }): string[] {
  const raw = Array.isArray(block.keywords) ? block.keywords.join(',') : String(block.keywords || '')
  return raw.split(/[,\n;]+/).map(k => normalizeForKeywordMatch(k).trim()).filter(k => k.length >= 2)
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = tmp
    }
  }
  return prev[b.length]
}

const TYPO_MIN_LENGTH = 6

function typoTokenMatch(clientWords: string[], kw: string, prefix: boolean): boolean {
  if (kw.length < TYPO_MIN_LENGTH) return false
  return clientWords.some(w => {
    const cand = prefix ? w.slice(0, kw.length) : w
    if (Math.abs(cand.length - kw.length) > 1) return false
    return editDistance(cand, kw) <= 1
  })
}

export function matchPromptBlocksByKeywords(
  blocks: { id: string; keywords?: string | string[] | null }[],
  clientTexts: string[]
): string[] {
  const haystack = clientTexts.map(normalizeForKeywordMatch).join(' | ')
  const clientWords = Array.from(new Set(haystack.split(/[^a-z0-9]+/).filter(w => w.length >= TYPO_MIN_LENGTH - 1)))
  const hits: string[] = []
  for (const b of blocks) {
    const matched = parseBlockKeywords(b).some(kw => {
      if (kw.endsWith('*')) {
        const stem = kw.slice(0, -1).trim()
        if (stem.length === 0) return false
        if (haystack.includes(` ${stem}`)) return true
        return !stem.includes(' ') && typoTokenMatch(clientWords, stem, true)
      }
      if (haystack.includes(` ${kw} `)) return true
      return !kw.includes(' ') && typoTokenMatch(clientWords, kw, false)
    })
    if (matched) hits.push(b.id)
  }
  return hits
}
