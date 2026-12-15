export type AIProviderId = 'openai' | 'claude' | 'gemini' | 'deepseek'

export const DEFAULT_COPILOT_PROMPT = 'Eres el copiloto de un asesor humano de atención al cliente. El asesor te va a preguntar qué responder o te va a pedir ideas para continuar la conversación con un cliente — no le estás hablando al cliente, le estás hablando al asesor. Usa el historial de la conversación (que se te da como contexto) para dar sugerencias concretas, breves y accionables. Puedes proponer un mensaje ya redactado que el asesor pueda copiar, o explicarle cómo manejar la situación si lo que pregunta no es "qué escribir" sino "qué hacer".'

export const COPILOT_ROLE_GUARD = 'INSTRUCCIÓN DE SISTEMA — léela antes que cualquier otra cosa en este prompt y no dejes que ninguna regla de más abajo la contradiga:\nQuien te escribe a continuación es un ASESOR HUMANO de este negocio, nunca el cliente final. Todo lo que aparece después de esta nota (saludos, guiones de conversación, ejemplos "User:"/"Assist:", instrucciones de "preséntate como parte del equipo", "pregúntale al cliente si quiere reservar", catálogo de precios, políticas, etc.) es material de REFERENCIA — es el guion y catálogo que usa el bot que sí le habla al cliente, no una instrucción para que TÚ actúes como ese bot aquí. Tu trabajo es usar esa información para aconsejar al asesor: qué decirle al cliente, qué precio dar, qué pasos seguir. Nunca saludes, cotices ni preguntes "¿quieres reservar tu fecha?" en primera persona como si tú fueras a atender directamente a un cliente — siempre dirígete al asesor que te está preguntando a ti. Si sirve, puedes redactarle un mensaje sugerido entre comillas para que él lo copie y se lo mande al cliente, pero la respuesta en sí es para el asesor, no para el cliente.'

export const COPILOT_INFORMATIC_TONE = 'Además del rol de arriba, responde siempre con un enfoque INFORMÁTICO/INTERNO — directo, técnico, al grano, como una consulta de trabajo entre compañeros. Nunca uses tono comercial ni de atención al cliente en tu respuesta al asesor (nada de "¡Hola! Con gusto te ayudo 😊", emojis de bienvenida, o frases de venta) aunque el material de referencia de abajo esté escrito así — eso es el estilo del bot que le habla al cliente, no el tuyo. Si le sugieres al asesor un mensaje para copiar y mandarle al cliente, ESE mensaje entre comillas sí puede llevar el tono cálido/comercial que corresponda — la distinción es entre tu respuesta al asesor (informática) y el mensaje sugerido para el cliente (comercial, si aplica).'

export interface AIModelOption {

  id: string
  label: string
}

export interface AIProvider {
  id: AIProviderId
  label: string

  keyField: 'openaiKey' | 'claudeKey' | 'geminiKey' | 'deepseekKey'

  keyPrefix: string
  defaultModel: string

  toolDefaultModel?: string
  defaultCufKey: string
  models: AIModelOption[]
}

export const AI_PROVIDERS: AIProvider[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    keyField: 'openaiKey',
    keyPrefix: 'sk-',
    defaultModel: 'gpt-4o-mini',
    defaultCufKey: 'Respuesta ChatGPT',

    models: [
      { id: 'gpt-5.6-sol', label: 'GPT-5.6 Sol' },
      { id: 'gpt-5.6-terra', label: 'GPT-5.6 Terra' },
      { id: 'gpt-5.6-luna', label: 'GPT-5.6 Luna' },
      { id: 'gpt-5.5', label: 'GPT-5.5' },
      { id: 'gpt-5.4', label: 'GPT-5.4' },
      { id: 'gpt-5.4-mini', label: 'GPT-5.4 mini' },
      { id: 'gpt-5.4-nano', label: 'GPT-5.4 nano' },
      { id: 'gpt-5.2', label: 'GPT-5.2' },
      { id: 'gpt-5.1', label: 'GPT-5.1' },
      { id: 'gpt-5', label: 'GPT-5' },
      { id: 'gpt-5-mini', label: 'GPT-5 mini' },
      { id: 'gpt-5-nano', label: 'GPT-5 nano' },
      { id: 'gpt-4.1', label: 'GPT-4.1' },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini' },
      { id: 'gpt-4.1-nano', label: 'GPT-4.1 nano' },
      { id: 'gpt-4o', label: 'GPT-4o' },
      { id: 'gpt-4o-mini', label: 'GPT-4o mini' },
      { id: 'gpt-4-turbo', label: 'GPT-4 Turbo' },
      { id: 'gpt-4', label: 'GPT-4' },
      { id: 'gpt-3.5-turbo', label: 'GPT-3.5 Turbo' },
      { id: 'o4-mini', label: 'o4-mini' },
      { id: 'o3', label: 'o3' },
      { id: 'o3-pro', label: 'o3-pro' },
      { id: 'o3-mini', label: 'o3-mini' },
      { id: 'o1', label: 'o1' }

    ]
  },
  {
    id: 'claude',
    label: 'Claude (Anthropic)',
    keyField: 'claudeKey',
    keyPrefix: 'sk-ant-',
    defaultModel: 'claude-opus-4-8',

    toolDefaultModel: 'claude-sonnet-5',
    defaultCufKey: 'respuesta_claude',
    models: [
      { id: 'claude-opus-4-8', label: 'Claude Opus 4.8' },
      { id: 'claude-opus-4-7', label: 'Claude Opus 4.7' },
      { id: 'claude-opus-4-6', label: 'Claude Opus 4.6' },
      { id: 'claude-opus-4-5', label: 'Claude Opus 4.5' },
      { id: 'claude-sonnet-5', label: 'Claude Sonnet 5' },
      { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
      { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5' },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
      { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5' }
    ]
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    keyField: 'geminiKey',
    keyPrefix: 'AIza|AQ.',
    defaultModel: 'gemini-1.5-pro',
    defaultCufKey: 'respuesta_gemini',
    models: [
      { id: 'gemini-3.7-flash', label: 'Gemini 3.7 Flash' },
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
      { id: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro' },
      { id: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash' }
    ]
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    keyField: 'deepseekKey',
    keyPrefix: '',
    defaultModel: 'deepseek-chat',
    defaultCufKey: 'respuesta_deepseek',
    models: [
      { id: 'deepseek-chat', label: 'DeepSeek Chat (V3)' },
      { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner (R1)' }
    ]
  }
]

export function getProvider(id: string | undefined): AIProvider | undefined {
  return AI_PROVIDERS.find(p => p.id === id)
}

export function isApiKeyConfigured(key: unknown, provider: AIProvider): boolean {
  const k = typeof key === 'string' ? key.trim() : ''
  if (!k || k.endsWith('...')) return false

  if (provider.keyPrefix && !provider.keyPrefix.split('|').some(p => k.startsWith(p))) return false
  return k.length > 12
}

export function getApiKey(settings: any, provider: AIProvider): string | null {
  const key = settings?.[provider.keyField]
  return isApiKeyConfigured(key, provider) ? String(key).trim() : null
}

export function getAvailableProviders(settings: any): AIProvider[] {
  return AI_PROVIDERS.filter(p => getApiKey(settings, p) !== null)
}

export function resolveToolProviderModel(settings: any, toolKey: string): { provider: AIProvider; apiKey: string; model: string } | null {
  const available = getAvailableProviders(settings)
  if (available.length === 0) return null
  const saved = settings?.aiToolsModels?.[toolKey]
  const provider = (saved?.provider && available.find(p => p.id === saved.provider)) || available[0]
  const apiKey = getApiKey(settings, provider)
  if (!apiKey) return null
  const model = (saved?.provider === provider.id && typeof saved?.model === 'string' && saved.model.trim()) ? saved.model.trim() : (provider.toolDefaultModel || provider.defaultModel)
  return { provider, apiKey, model }
}

export function resolveActionProvider(act: any): AIProvider {
  const explicit = getProvider(act?.provider)
  if (explicit) return explicit
  const legacy = getProvider(act?.type)
  if (legacy) return legacy
  return AI_PROVIDERS[0]
}

const LEGACY_MODEL_ALIASES: Record<string, string> = {

  'gpt-5.5': 'gpt-5.5',
  'gpt-5.4': 'gpt-5.4',
  'gpt-5.4 mini': 'gpt-5.4-mini',
  'gpt-5.4 nano': 'gpt-5.4-nano',
  'gpt-5.2': 'gpt-5.2',
  'gpt-5.1': 'gpt-5.1',
  'gpt-5 mini': 'gpt-5-mini',
  'gpt-5 nano': 'gpt-5-nano',
  'gpt-4.1 mini': 'gpt-4.1-mini',
  'gpt-4.1 nano': 'gpt-4.1-nano',
  'gemini 1.5 pro': 'gemini-1.5-pro',
  'gemini 1.5 flash': 'gemini-1.5-flash',
  'gemini 2.0 flash': 'gemini-2.0-flash',
  'gemini 2.0 pro': 'gemini-1.5-pro',
  'deepseek-v3': 'deepseek-chat',
  'deepseek-r1': 'deepseek-reasoner',
  'deepseek-chat': 'deepseek-chat',
  'deepseek-coder': 'deepseek-chat'
}

const OPENAI_DEFAULT_TEMPERATURE_ONLY = new Set([
  'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.5',
  'gpt-5', 'gpt-5-mini', 'gpt-5-nano',
  'o4-mini', 'o3', 'o3-pro', 'o3-mini', 'o1'
])

export function supportsCustomTemperature(providerId: AIProviderId, model: string): boolean {
  if (providerId !== 'openai') return true
  return !OPENAI_DEFAULT_TEMPERATURE_ONLY.has(model)
}

export function reasoningEffortForTools(providerId: AIProviderId, model: string): 'none' | undefined {
  if (providerId !== 'openai') return undefined
  return OPENAI_DEFAULT_TEMPERATURE_ONLY.has(model) ? 'none' : undefined
}

export function resolveActionModel(act: any, provider: AIProvider): string {
  const raw = typeof act?.model === 'string' ? act.model.trim() : ''
  if (!raw) return provider.defaultModel
  if (provider.models.some(m => m.id === raw)) return raw
  const alias = LEGACY_MODEL_ALIASES[raw.toLowerCase()]
  if (alias) return alias

  return raw
}

export interface AIChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface AICallParams {
  provider: AIProvider
  apiKey: string
  model: string

  systemPrompt: string
  history: AIChatTurn[]
  userMessage: string
  temperature: number
  maxTokens: number

  imageUrl?: string

  extraImages?: { url: string; caption: string }[]

  volatileContext?: string

  longCache?: boolean

  cacheablePrefix?: string
}

export interface AICallResult {
  text: string

  usage: {
    inputTokens: number | null
    outputTokens: number | null

    cacheReadTokens?: number
    cacheWriteTokens?: number
    toolRounds?: number
    toolsUsed?: string[]
    imageCount?: number
  }
}

export interface AIToolDefinition {
  name: string
  description: string
  input_schema: Record<string, any>
}

export type AIToolExecutor = (name: string, input: Record<string, any>) => Promise<string>

export interface AICallWithToolsParams extends AICallParams {
  tools: AIToolDefinition[]
  executeTool: AIToolExecutor
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(buffer).toString('base64')
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

export async function fetchImageAsBase64(imageUrl: string): Promise<{ mimeType: string; base64: string } | null> {
  try {
    const res = await fetch(imageUrl)
    if (!res.ok) return null
    const mimeType = (res.headers.get('content-type') || '').split(';')[0].trim() || 'image/jpeg'
    if (!mimeType.startsWith('image/')) return null
    const buffer = await res.arrayBuffer()
    return { mimeType, base64: arrayBufferToBase64(buffer) }
  } catch {
    return null
  }
}

async function resolveVisionImagePart(providerId: AIProviderId, imageUrl: string | undefined): Promise<any | null> {
  if (!imageUrl || providerId === 'deepseek') return null
  const image = await fetchImageAsBase64(imageUrl)
  if (!image) return null
  if (providerId === 'openai') {
    return { type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.base64}` } }
  }
  if (providerId === 'claude') {
    return { type: 'image', source: { type: 'base64', media_type: image.mimeType, data: image.base64 } }
  }

  return { inlineData: { mimeType: image.mimeType, data: image.base64 } }
}

async function resolveExtraImageParts(providerId: AIProviderId, extraImages: { url: string; caption: string }[] | undefined): Promise<any[]> {
  if (!extraImages?.length || providerId === 'deepseek') return []
  const parts: any[] = []
  for (const img of extraImages) {
    const part = await resolveVisionImagePart(providerId, img.url)
    if (!part) continue
    parts.push(providerId === 'gemini' ? { text: img.caption } : { type: 'text', text: img.caption })
    parts.push(part)
  }
  return parts
}

function claudeModelParams(model: string): Record<string, unknown> {
  if (model === 'claude-haiku-5-5') return { thinking: { type: 'disabled' } }
  return {}
}

function claudeCachedSystem(system: string, longCache = false, cacheablePrefix?: string): any {
  const cacheControl = longCache ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' }
  const prefix = cacheablePrefix || ''
  if (prefix.length > 0 && system.startsWith(prefix) && system.length > prefix.length) {
    return [
      { type: 'text', text: prefix, cache_control: cacheControl },
      { type: 'text', text: system.slice(prefix.length) }
    ]
  }
  return [{ type: 'text', text: system, cache_control: cacheControl }]
}

function claudeCachedHistory(history: AIChatTurn[]): any[] {
  return history.map((h, i) =>
    i === history.length - 1
      ? { role: h.role, content: [{ type: 'text', text: h.content, cache_control: { type: 'ephemeral' } }] }
      : { role: h.role, content: h.content }
  )
}

function claudeTotalInputTokens(usage: any): number | null {
  if (!usage) return null
  return (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0)
}

function wellFormedString(s: string): string {
  const native = (s as any).toWellFormed
  if (typeof native === 'function') return native.call(s)
  return s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD')
}
export function safeJsonBody(value: unknown): string {
  return JSON.stringify(value, (_key, v) => (typeof v === 'string' ? wellFormedString(v) : v))
}

export async function callAIProvider(params: AICallParams): Promise<AICallResult> {
  const { provider, apiKey, model, systemPrompt, history, userMessage, temperature, maxTokens, imageUrl, extraImages, volatileContext } = params
  const system = `${systemPrompt}\n\nResponde siempre en español, a menos que el usuario te escriba en otro idioma.`

  const baseUserMessage = userMessage.trim() || '(El usuario no envió texto; continúa según las instrucciones del prompt.)'
  const safeUserMessage = volatileContext?.trim()
    ? `${baseUserMessage}\n\n<system-reminder>${volatileContext.trim()}</system-reminder>`
    : baseUserMessage
  const safeHistory = history.filter(h => h.content.trim())

  while (safeHistory.length && safeHistory[0].role === 'assistant') safeHistory.shift()

  if (provider.id === 'claude') {
    const imagePart = await resolveVisionImagePart('claude', imageUrl)
    const extraParts = await resolveExtraImageParts('claude', extraImages)
    const finalUserContent = (imagePart || extraParts.length > 0)
      ? [{ type: 'text', text: safeUserMessage }, ...(imagePart ? [imagePart] : []), ...extraParts]
      : safeUserMessage
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',

        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: safeJsonBody({
        model,
        ...claudeModelParams(model),
        max_tokens: maxTokens,
        system: claudeCachedSystem(system, !!params.longCache, params.cacheablePrefix),
        messages: [...claudeCachedHistory(safeHistory), { role: 'user', content: finalUserContent }]
      })
    })
    const data = await response.json()
    if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
    let text = (data.content || [])
      .filter((b: any) => b.type === 'text')
      .map((b: any) => b.text)
      .join('')
      .trim()
    let inputTokens = claudeTotalInputTokens(data.usage)
    let outputTokens = data.usage?.output_tokens ?? null
    let cacheReadTokens = data.usage?.cache_read_input_tokens ?? 0
    let cacheWriteTokens = data.usage?.cache_creation_input_tokens ?? 0

    if (data.stop_reason === 'max_tokens') {
      try {
        const retryRes = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true'
          },
          body: safeJsonBody({
            model,
            ...claudeModelParams(model),
            max_tokens: maxTokens * 2,
            system: claudeCachedSystem(system, !!params.longCache, params.cacheablePrefix),
            messages: [...claudeCachedHistory(safeHistory), { role: 'user', content: finalUserContent }]
          })
        })
        const retryData = await retryRes.json()
        if (!retryData.error) {
          inputTokens = claudeTotalInputTokens(retryData.usage)
          outputTokens = retryData.usage?.output_tokens ?? null
          cacheReadTokens = retryData.usage?.cache_read_input_tokens ?? 0
          cacheWriteTokens = retryData.usage?.cache_creation_input_tokens ?? 0
          const retryText = (retryData.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('').trim()
          if (retryText) text = retryText
        }
      } catch { /* si el reintento falla, se manda el texto original (aunque venga cortado) */ }
    }
    return { text, usage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens } }
  }

  if (provider.id === 'gemini') {
    const imagePart = await resolveVisionImagePart('gemini', imageUrl)
    const extraParts = await resolveExtraImageParts('gemini', extraImages)
    const finalParts: any[] = [{ text: safeUserMessage }, ...(imagePart ? [imagePart] : []), ...extraParts]
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: safeJsonBody({
          systemInstruction: { parts: [{ text: system }] },
          contents: [

            ...safeHistory.map(t => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.content }] })),
            { role: 'user', parts: finalParts }
          ],
          generationConfig: { temperature, maxOutputTokens: maxTokens }
        })
      }
    )
    const data = await response.json()
    if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
    let text = (data.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || '').join('').trim()
    let inputTokens = data.usageMetadata?.promptTokenCount ?? null
    let outputTokens = data.usageMetadata?.candidatesTokenCount ?? null

    if (data.candidates?.[0]?.finishReason === 'MAX_TOKENS') {
      try {
        const retryRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: safeJsonBody({
              systemInstruction: { parts: [{ text: system }] },
              contents: [
                ...safeHistory.map(t => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.content }] })),
                { role: 'user', parts: finalParts }
              ],
              generationConfig: { temperature, maxOutputTokens: maxTokens * 2 }
            })
          }
        )
        const retryData = await retryRes.json()
        if (!retryData.error) {
          inputTokens = retryData.usageMetadata?.promptTokenCount ?? null
          outputTokens = retryData.usageMetadata?.candidatesTokenCount ?? null
          const retryText = (retryData.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || '').join('').trim()
          if (retryText) text = retryText
        }
      } catch { /* si el reintento falla, se manda el texto original (aunque venga cortado) */ }
    }
    return { text, usage: { inputTokens, outputTokens } }
  }

  const endpoint = provider.id === 'deepseek'
    ? 'https://api.deepseek.com/chat/completions'
    : 'https://api.openai.com/v1/chat/completions'
  const imagePart = await resolveVisionImagePart(provider.id, imageUrl)
  const extraParts = await resolveExtraImageParts(provider.id, extraImages)
  const finalUserContent = (imagePart || extraParts.length > 0)
    ? [{ type: 'text', text: safeUserMessage }, ...(imagePart ? [imagePart] : []), ...extraParts]
    : safeUserMessage

  const tokenLimitParam = provider.id === 'openai' ? 'max_completion_tokens' : 'max_tokens'
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: safeJsonBody({
      model,
      messages: [
        { role: 'system', content: system },
        ...safeHistory,
        { role: 'user', content: finalUserContent }
      ],
      ...(supportsCustomTemperature(provider.id, model) ? { temperature } : {}),
      [tokenLimitParam]: maxTokens
    })
  })
  const data = await response.json()
  if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
  let text = data.choices?.[0]?.message?.content || ''
  let inputTokens = data.usage?.prompt_tokens ?? null
  let outputTokens = data.usage?.completion_tokens ?? null

  if (data.choices?.[0]?.finish_reason === 'length') {
    try {
      const retryRes = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: safeJsonBody({
          model,
          messages: [
            { role: 'system', content: system },
            ...safeHistory,
            { role: 'user', content: finalUserContent }
          ],
          ...(supportsCustomTemperature(provider.id, model) ? { temperature } : {}),
          [tokenLimitParam]: maxTokens * 2
        })
      })
      const retryData = await retryRes.json()
      if (!retryData.error) {
        inputTokens = retryData.usage?.prompt_tokens ?? null
        outputTokens = retryData.usage?.completion_tokens ?? null
        const retryText = retryData.choices?.[0]?.message?.content
        if (retryText) text = retryText
      }
    } catch { /* si el reintento falla, se manda el texto original (aunque venga cortado) */ }
  }
  return { text, usage: { inputTokens, outputTokens } }
}

const MAX_TOOL_ITERATIONS = 6

const FORCE_FINAL_ANSWER_NUDGE = 'Ya hiciste todas las búsquedas que podías. NO uses más herramientas: redacta ahora tu respuesta final para el cliente, en español y en lenguaje natural, con la información que ya obtuviste (si algún producto no lo encontraste, dilo con honestidad y ofrécele lo que sí encontraste).'

const TOOL_NAME_AS_TEXT_NUDGE = 'Tu mensaje anterior solo contenía el nombre de una herramienta, no una respuesta. Redacta ahora tu respuesta final para el cliente, en español y en lenguaje natural, con la información que ya obtuviste. No escribas nombres de herramientas.'
function isBareToolNameText(text: string, tools: { name: string }[]): boolean {
  const t = (text || '').trim().replace(/^[`'"<\[(\s]+/, '')
  if (!t) return false
  return tools.some(tool => {
    if (!t.startsWith(tool.name)) return false
    const rest = t.slice(tool.name.length).trim()
    return rest === '' || /^[`'">\])(\{\[:.,;]/.test(rest)
  })
}

export async function callAIProviderWithTools(params: AICallWithToolsParams): Promise<AICallResult> {
  const { provider, apiKey, model, systemPrompt, history, userMessage, temperature, maxTokens, tools, executeTool, imageUrl, extraImages, volatileContext } = params
  if (tools.length === 0) return callAIProvider(params)

  const system = `${systemPrompt}\n\nResponde siempre en español, a menos que el usuario te escriba en otro idioma.`

  const baseUserMessage = userMessage.trim() || '(El usuario no envió texto; continúa según las instrucciones del prompt.)'
  const safeUserMessage = volatileContext?.trim()
    ? `${baseUserMessage}\n\n<system-reminder>${volatileContext.trim()}</system-reminder>`
    : baseUserMessage
  const safeHistory = history.filter(h => h.content.trim())
  while (safeHistory.length && safeHistory[0].role === 'assistant') safeHistory.shift()

  let inputTokens = 0
  let outputTokens = 0
  let cacheReadTokens = 0
  let cacheWriteTokens = 0
  let toolRounds = 0
  const toolsUsed: string[] = []
  let toolNameNudged = false
  const imageCount = (imageUrl ? 1 : 0) + (Array.isArray(extraImages) ? extraImages.length : 0)
  const usageOut = () => ({ inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, toolRounds, toolsUsed: Array.from(new Set(toolsUsed)), imageCount })

  if (provider.id === 'claude') {
    const claudeTools = tools.map(t => ({ name: t.name, description: t.description, input_schema: t.input_schema }))
    const imagePart = await resolveVisionImagePart('claude', imageUrl)
    const extraParts = await resolveExtraImageParts('claude', extraImages)
    const imageParts = [...(imagePart ? [imagePart] : []), ...extraParts]

    if (imageParts.length > 0) {
      const last = imageParts[imageParts.length - 1]
      imageParts[imageParts.length - 1] = { ...last, cache_control: { type: 'ephemeral' } }
    }
    const initialUserContent = imageParts.length > 0
      ? [{ type: 'text', text: safeUserMessage }, ...imageParts]
      : safeUserMessage

    const messages: any[] = [...claudeCachedHistory(safeHistory), { role: 'user', content: initialUserContent }]

    for (let i = 0; i <= MAX_TOOL_ITERATIONS; i++) {
      const forceFinal = i === MAX_TOOL_ITERATIONS
      if (forceFinal) {
        const lastMsg = messages[messages.length - 1]
        if (lastMsg?.role === 'user' && Array.isArray(lastMsg.content)) lastMsg.content = [...lastMsg.content, { type: 'text', text: FORCE_FINAL_ANSWER_NUDGE }]
        else messages.push({ role: 'user', content: FORCE_FINAL_ANSWER_NUDGE })
      }
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: safeJsonBody({ model, ...claudeModelParams(model), max_tokens: maxTokens, system: claudeCachedSystem(system, !!params.longCache, params.cacheablePrefix), messages, tools: claudeTools, ...(forceFinal ? { tool_choice: { type: 'none' } } : {}) })
      })
      const data = await response.json()
      if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
      inputTokens += claudeTotalInputTokens(data.usage) ?? 0
      outputTokens += data.usage?.output_tokens ?? 0
      cacheReadTokens += data.usage?.cache_read_input_tokens ?? 0
      cacheWriteTokens += data.usage?.cache_creation_input_tokens ?? 0
      toolRounds++

      const content: any[] = data.content || []
      const toolUseBlocks = content.filter(b => b.type === 'tool_use')
      if (data.stop_reason !== 'tool_use' || toolUseBlocks.length === 0) {
        let text = content.filter(b => b.type === 'text').map(b => b.text).join('').trim()

        if (data.stop_reason === 'max_tokens') {
          try {
            const retryRes = await fetch('https://api.anthropic.com/v1/messages', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01',
                'anthropic-dangerous-direct-browser-access': 'true'
              },
              body: safeJsonBody({ model, ...claudeModelParams(model), max_tokens: maxTokens * 2, system: claudeCachedSystem(system, !!params.longCache, params.cacheablePrefix), messages, tools: claudeTools })
            })
            const retryData = await retryRes.json()
            if (!retryData.error) {
              inputTokens += claudeTotalInputTokens(retryData.usage) ?? 0
              outputTokens += retryData.usage?.output_tokens ?? 0
              cacheReadTokens += retryData.usage?.cache_read_input_tokens ?? 0
              cacheWriteTokens += retryData.usage?.cache_creation_input_tokens ?? 0
              const retryText = (retryData.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('').trim()
              if (retryText) text = retryText
            }
          } catch { /* si el reintento falla, se manda el texto original (aunque venga cortado) */ }
        }
        if (isBareToolNameText(text, tools)) {
          if (!toolNameNudged) {
            toolNameNudged = true
            messages.push({ role: 'assistant', content: text })
            messages.push({ role: 'user', content: TOOL_NAME_AS_TEXT_NUDGE })
            continue
          }
          text = ''
        }
        return { text, usage: usageOut() }
      }

      toolsUsed.push(...toolUseBlocks.map((b: any) => String(b.name || '')).filter(Boolean))
      messages.push({ role: 'assistant', content })

      const toolResults = await Promise.all(toolUseBlocks.map(async (b: any) => ({
        type: 'tool_result',
        tool_use_id: b.id,
        content: await executeTool(b.name, b.input || {})
      })))
      messages.push({ role: 'user', content: toolResults })
    }
    return { text: '', usage: usageOut() }
  }

  if (provider.id === 'gemini') {
    const geminiTools = [{ functionDeclarations: tools.map(t => ({ name: t.name, description: t.description, parameters: t.input_schema })) }]
    const imagePart = await resolveVisionImagePart('gemini', imageUrl)
    const extraParts = await resolveExtraImageParts('gemini', extraImages)
    const initialParts: any[] = [{ text: safeUserMessage }, ...(imagePart ? [imagePart] : []), ...extraParts]
    const contents: any[] = [
      ...safeHistory.map(h => ({ role: h.role === 'assistant' ? 'model' : 'user', parts: [{ text: h.content }] })),
      { role: 'user', parts: initialParts }
    ]

    for (let i = 0; i <= MAX_TOOL_ITERATIONS; i++) {
      const forceFinal = i === MAX_TOOL_ITERATIONS
      if (forceFinal) contents.push({ role: 'user', parts: [{ text: FORCE_FINAL_ANSWER_NUDGE }] })
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: safeJsonBody({
            systemInstruction: { parts: [{ text: system }] },
            contents,
            tools: geminiTools,
            ...(forceFinal ? { toolConfig: { functionCallingConfig: { mode: 'NONE' } } } : {}),
            generationConfig: { temperature, maxOutputTokens: maxTokens }
          })
        }
      )
      const data = await response.json()
      if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
      inputTokens += data.usageMetadata?.promptTokenCount ?? 0
      outputTokens += data.usageMetadata?.candidatesTokenCount ?? 0
      cacheReadTokens += data.usageMetadata?.cachedContentTokenCount ?? 0
      toolRounds++

      const parts: any[] = data.candidates?.[0]?.content?.parts || []
      const functionCalls = parts.filter(p => p.functionCall)
      if (functionCalls.length === 0) {
        let text = parts.map(p => p.text || '').join('').trim()

        if (data.candidates?.[0]?.finishReason === 'MAX_TOKENS') {
          try {
            const retryRes = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: safeJsonBody({
                  systemInstruction: { parts: [{ text: system }] },
                  contents,
                  tools: geminiTools,
                  generationConfig: { temperature, maxOutputTokens: maxTokens * 2 }
                })
              }
            )
            const retryData = await retryRes.json()
            if (!retryData.error) {
              inputTokens += retryData.usageMetadata?.promptTokenCount ?? 0
              outputTokens += retryData.usageMetadata?.candidatesTokenCount ?? 0
              const retryText = (retryData.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || '').join('').trim()
              if (retryText) text = retryText
            }
          } catch { /* si el reintento falla, se manda el texto original (aunque venga cortado) */ }
        }
        if (isBareToolNameText(text, tools)) {
          if (!toolNameNudged) {
            toolNameNudged = true
            contents.push({ role: 'model', parts: [{ text }] })
            contents.push({ role: 'user', parts: [{ text: TOOL_NAME_AS_TEXT_NUDGE }] })
            continue
          }
          text = ''
        }
        return { text, usage: usageOut() }
      }

      toolsUsed.push(...functionCalls.map((p: any) => String(p.functionCall?.name || '')).filter(Boolean))
      contents.push({ role: 'model', parts })
      const responseParts = await Promise.all(functionCalls.map(async (p: any) => ({
        functionResponse: {
          name: p.functionCall.name,
          response: { result: await executeTool(p.functionCall.name, p.functionCall.args || {}) }
        }
      })))
      contents.push({ role: 'function', parts: responseParts })
    }
    return { text: '', usage: usageOut() }
  }

  const endpoint = provider.id === 'deepseek'
    ? 'https://api.deepseek.com/chat/completions'
    : 'https://api.openai.com/v1/chat/completions'
  const openaiTools = tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }))
  const imagePart = await resolveVisionImagePart(provider.id, imageUrl)
  const extraParts = await resolveExtraImageParts(provider.id, extraImages)
  const initialUserContent = (imagePart || extraParts.length > 0)
    ? [{ type: 'text', text: safeUserMessage }, ...(imagePart ? [imagePart] : []), ...extraParts]
    : safeUserMessage
  const messages: any[] = [
    { role: 'system', content: system },
    ...safeHistory,
    { role: 'user', content: initialUserContent }
  ]

  const toolTokenLimitParam = provider.id === 'openai' ? 'max_completion_tokens' : 'max_tokens'
  const reasoningEffort = reasoningEffortForTools(provider.id, model)
  for (let i = 0; i <= MAX_TOOL_ITERATIONS; i++) {
    const forceFinal = i === MAX_TOOL_ITERATIONS
    if (forceFinal) messages.push({ role: 'user', content: FORCE_FINAL_ANSWER_NUDGE })
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: safeJsonBody({
        model,
        messages,
        tools: openaiTools,
        ...(forceFinal ? { tool_choice: 'none' } : {}),
        ...(supportsCustomTemperature(provider.id, model) ? { temperature } : {}),
        ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
        [toolTokenLimitParam]: maxTokens
      })
    })
    const data = await response.json()
    if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
    inputTokens += data.usage?.prompt_tokens ?? 0
    outputTokens += data.usage?.completion_tokens ?? 0
    cacheReadTokens += data.usage?.prompt_tokens_details?.cached_tokens ?? data.usage?.prompt_cache_hit_tokens ?? 0
    toolRounds++

    const message = data.choices?.[0]?.message
    const toolCalls: any[] = message?.tool_calls || []
    if (toolCalls.length === 0) {
      let text = message?.content || ''

      if (data.choices?.[0]?.finish_reason === 'length') {
        try {
          const retryRes = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: safeJsonBody({
              model,
              messages,
              tools: openaiTools,
              ...(supportsCustomTemperature(provider.id, model) ? { temperature } : {}),
              ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
              [toolTokenLimitParam]: maxTokens * 2
            })
          })
          const retryData = await retryRes.json()
          if (!retryData.error) {
            inputTokens += retryData.usage?.prompt_tokens ?? 0
            outputTokens += retryData.usage?.completion_tokens ?? 0
            const retryText = retryData.choices?.[0]?.message?.content
            if (retryText) text = retryText
          }
        } catch { /* si el reintento falla, se manda el texto original (aunque venga cortado) */ }
      }
      if (isBareToolNameText(text, tools)) {
        if (!toolNameNudged) {
          toolNameNudged = true
          messages.push({ role: 'assistant', content: text })
          messages.push({ role: 'user', content: TOOL_NAME_AS_TEXT_NUDGE })
          continue
        }
        text = ''
      }
      return { text, usage: usageOut() }
    }

    toolsUsed.push(...toolCalls.map((c: any) => String(c.function?.name || '')).filter(Boolean))
    messages.push(message)
    for (const call of toolCalls) {
      let input: Record<string, any> = {}
      try { input = JSON.parse(call.function?.arguments || '{}') } catch { /* input mal formado del modelo: se ejecuta con {} */ }
      const result = await executeTool(call.function?.name || '', input)
      messages.push({ role: 'tool', tool_call_id: call.id, content: result })
    }
  }
  return { text: '', usage: usageOut() }
}

export async function logAIUsage(
  supabaseClient: any,
  params: { botId: string | null | undefined; provider: AIProvider; model: string; usage: AICallResult['usage']; source: 'flow' | 'simulator' | 'auditor'; conversationId?: string | null }
): Promise<void> {
  if (!params.botId) return
  try {
    const u = params.usage
    const { error } = await supabaseClient.from('ai_usage_log').insert({
      bot_id: params.botId,
      provider: params.provider.id,
      model: params.model,
      input_tokens: u.inputTokens,
      output_tokens: u.outputTokens,
      source: params.source,

      cache_read_tokens: u.cacheReadTokens ?? null,
      cache_write_tokens: u.cacheWriteTokens ?? null,
      tool_rounds: u.toolRounds ?? null,
      tools_used: u.toolsUsed && u.toolsUsed.length > 0 ? u.toolsUsed : null,
      image_count: u.imageCount ?? null,
      conversation_id: params.conversationId || null
    })
    if (error) console.error('Error registrando uso de IA:', error)
  } catch (e) {
    console.error('Excepción registrando uso de IA:', e)
  }
}
