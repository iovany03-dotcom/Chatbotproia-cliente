import twilio from 'twilio'
import { decrypt } from '@/lib/crypto'

export interface VoiceChannelCredentials {
  accountSid: string
  authTokenEncrypted: string
  phoneNumber: string
  phoneNumberSid: string
  apiKeySid: string
  apiKeySecretEncrypted: string
  twimlAppSid: string
}

export function getTwilioClient(creds: Pick<VoiceChannelCredentials, 'accountSid' | 'authTokenEncrypted'>) {
  return twilio(creds.accountSid, decrypt(creds.authTokenEncrypted))
}

export function sanitizeAdminIdentity(adminId: string): string {
  return `admin_${adminId.replace(/[^a-zA-Z0-9_-]/g, '_')}`
}

export function adminIdFromIdentity(identity: string): string | null {
  const match = /^admin_(.+)$/.exec(identity || '')
  return match ? match[1] : null
}

export function toDialableNumber(raw: string): string {
  const trimmed = (raw || '').trim()
  if (/^(client|sip):/i.test(trimmed)) return trimmed
  const digits = trimmed.replace(/\D/g, '')
  if (!digits) return trimmed
  if (digits.length === 10) return `+52${digits}`
  if (digits.length === 13 && digits.startsWith('521')) return `+52${digits.slice(3)}`
  return `+${digits}`
}

export function buildVoiceAccessToken(creds: VoiceChannelCredentials, identity: string): string {
  const AccessToken = twilio.jwt.AccessToken
  const VoiceGrant = AccessToken.VoiceGrant
  const token = new AccessToken(creds.accountSid, creds.apiKeySid, decrypt(creds.apiKeySecretEncrypted), {
    identity,
    ttl: 3600
  })
  token.addGrant(new VoiceGrant({
    outgoingApplicationSid: creds.twimlAppSid,

    incomingAllow: true
  }))
  return token.toJwt()
}

export function validateTwilioSignature(authToken: string, url: string, params: Record<string, any>, signatureHeader: string | null): boolean {
  if (!signatureHeader) return false
  try {
    return twilio.validateRequest(authToken, signatureHeader, url, params)
  } catch {
    return false
  }
}

export { twilio }
