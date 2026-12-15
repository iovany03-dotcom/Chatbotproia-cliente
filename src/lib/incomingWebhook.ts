export type IncomingWebhookConfig = { url?: string; enabled?: boolean; updatedAt?: string; onlyMessages?: string[] }

export type IncomingWebhookPayload = {
  bot_id: string
  contact_id: string
  conversation_id: string | null
  phone: string
  name: string | null
  message: string
  message_type: string
  media_url: string | null
  media_type: string | null
}

const TIMEOUT_MS = 25_000

export function validateIncomingWebhookUrl(value: unknown): string | null {
  const raw = String(value ?? '').trim()
  if (!raw) return 'Falta la URL del webhook.'
  if (raw.length > 2000) return 'La URL es demasiado larga.'
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:') return 'La URL debe ser https.'
    if (['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(url.hostname)) return 'La URL no puede apuntar a este servidor.'
  } catch {
    return 'La URL no es válida.'
  }
  return null
}

export async function forwardToIncomingWebhook(cfg: IncomingWebhookConfig | undefined, payload: IncomingWebhookPayload): Promise<boolean> {
  if (!cfg?.enabled || !cfg.url || validateIncomingWebhookUrl(cfg.url)) return false
  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const data = await res.json().catch(() => null)
    return res.ok && data?.handled === true
  } catch (err) {
    console.error('INCOMING_WEBHOOK: no se pudo reenviar el mensaje:', err instanceof Error ? err.message : err)
    return false
  }
}
