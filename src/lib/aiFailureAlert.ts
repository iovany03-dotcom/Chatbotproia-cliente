export type AiFailureKind = 'balance' | 'error'

export const AI_PROVIDER_ERROR_SOURCES = [
  'OpenAI API',
  'Claude (Anthropic) API',
  'Google Gemini API',
  'DeepSeek API'
]

export const AI_FAILURE_ALERT_COOLDOWN_MS = 30 * 60 * 1000

export function isAiProviderErrorSource(source: string): boolean {
  return AI_PROVIDER_ERROR_SOURCES.includes(String(source || '').trim())
}

export function aiFailureKind(category: string): AiFailureKind {
  return category === 'ai_balance' ? 'balance' : 'error'
}

export function buildAiFailureAlertMessage(opts: { kind: AiFailureKind; provider: string; botName?: string | null; detail: string }): string {
  const provider = opts.provider.replace(/ API$/, '')
  const negocio = opts.botName ? ` en ${opts.botName}` : ''
  const detail = String(opts.detail || '').replace(/\s+/g, ' ').trim().slice(0, 220)
  if (opts.kind === 'balance') {
    return `🚨 Se acabó el saldo de la IA (${provider})${negocio}. El bot NO está contestando a los clientes hasta que recargues el saldo o la cuota. Detalle: ${detail}`
  }
  return `⚠️ La IA (${provider})${negocio} no pudo responder por un error. Revisa Bots → Registro de errores. Detalle: ${detail}`
}

const CHANNEL_API_SOURCES: Record<string, string> = {
  'whatsapp api': 'WhatsApp',
  'instagram api': 'Instagram',
  'facebook api': 'Facebook Messenger',
  'messenger api': 'Facebook Messenger',
  'telegram api': 'Telegram'
}

export const CHANNEL_ALERT_COOLDOWN_MS = 6 * 60 * 60 * 1000
export const CHANNEL_ALERT_MARK_PREFIX = 'Aviso: '

export function channelLabelFromSource(source: string): string | null {
  return CHANNEL_API_SOURCES[String(source || '').trim().toLowerCase()] || null
}

export function buildChannelDisconnectedAlertMessage(opts: { channel: string; botName?: string | null; detail: string }): string {
  const negocio = opts.botName ? ` de ${opts.botName}` : ''
  const detail = String(opts.detail || '').replace(/\s+/g, ' ').trim().slice(0, 200)
  return `🚨 El canal de ${opts.channel}${negocio} perdió la conexión: Meta rechazó el token de acceso (venció o se invalidó) y los mensajes del bot y de los asesores NO se están entregando. Entra a Ajustes → Canales y reconecta ${opts.channel} (o pega un token nuevo). Detalle: ${detail}`
}
