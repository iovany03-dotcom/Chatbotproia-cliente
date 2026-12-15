import { createHmac, timingSafeEqual } from 'crypto'

type InstagramOAuthState = {
  botId: string
  exp: number
  nonce: string
}

function instagramOAuthSecret(settings?: Record<string, any> | null): string {
  return String(
    process.env.INSTAGRAM_APP_SECRET ||
    settings?.instagramAppSecret ||
    ''
  ).trim()
}

function sign(payload: string): string {

  const secret = String(
    process.env.INTERNAL_API_SECRET ||
    process.env.FACEBOOK_APP_SECRET ||
    process.env.INSTAGRAM_APP_SECRET ||
    ''
  ).trim()
  if (!secret) throw new Error('INTERNAL_API_SECRET o el App Secret de Meta no está configurado.')
  return createHmac('sha256', secret).update(payload).digest('base64url')
}

export function createInstagramOAuthState(botId: string, nonce: string): string {
  const payload = Buffer.from(JSON.stringify({
    botId,
    nonce,
    exp: Date.now() + 10 * 60 * 1000
  } satisfies InstagramOAuthState)).toString('base64url')
  return `${payload}.${sign(payload)}`
}

export function verifyInstagramOAuthState(state: string): InstagramOAuthState | null {
  try {
    const [payload, signature] = String(state || '').split('.')
    if (!payload || !signature) return null
    const expected = sign(payload)
    const receivedBuffer = Buffer.from(signature)
    const expectedBuffer = Buffer.from(expected)
    if (receivedBuffer.length !== expectedBuffer.length || !timingSafeEqual(receivedBuffer, expectedBuffer)) return null

    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as InstagramOAuthState
    if (!parsed.botId || !parsed.nonce || !parsed.exp || parsed.exp < Date.now()) return null
    return parsed
  } catch {
    return null
  }
}

export function resolveInstagramAppId(settings?: Record<string, any> | null): string {
  return String(
    settings?.instagramAppId ||
    process.env.INSTAGRAM_APP_ID ||
    process.env.NEXT_PUBLIC_INSTAGRAM_APP_ID ||
    ''
  ).trim()
}

export function resolveInstagramAppSecret(settings?: Record<string, any> | null): string {
  return instagramOAuthSecret(settings)
}
