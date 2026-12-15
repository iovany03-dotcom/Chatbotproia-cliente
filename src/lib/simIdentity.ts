import { v5 as uuidv5 } from 'uuid'

const SIM_NAMESPACE = '2f6a5e0e-6f0d-4f7e-9c3a-9b8b8a2c9a11'

const LEGACY_CONTACT_ID = '00000000-0000-0000-0000-000000000003'
const LEGACY_CONVERSATION_ID = '00000000-0000-0000-0000-000000000004'

export function getSimIdentity(botId: string | null | undefined, userId: string | null | undefined): { contactId: string; conversationId: string } {
  if (!botId) {
    return { contactId: LEGACY_CONTACT_ID, conversationId: LEGACY_CONVERSATION_ID }
  }
  const userKey = userId || 'anon'
  return {
    contactId: uuidv5(`sim-contact:${botId}:${userKey}`, SIM_NAMESPACE),
    conversationId: uuidv5(`sim-conversation:${botId}:${userKey}`, SIM_NAMESPACE)
  }
}

export function isSimulatorContact(c: { email?: string | null; whatsapp_id?: string | null; first_name?: string | null; last_name?: string | null } | null | undefined): boolean {
  if (!c) return false
  if (c.email === 'simulador@example.com') return true
  return c.whatsapp_id === '1234567890' && c.first_name === 'user' && c.last_name === 'simulador'
}
