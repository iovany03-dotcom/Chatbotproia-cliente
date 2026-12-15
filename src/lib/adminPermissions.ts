import { isSuperAdminEmail } from './authConfig'

export type InboxPermission =
  | 'inboxCanDeleteConversations'
  | 'inboxCanResetConversations'
  | 'canAccessSimulator'

export type BotAdmin = {
  id?: string
  name?: string
  email?: string

  phone?: string

  userId?: string
  role?: string
  inboxCanDeleteConversations?: boolean
  inboxCanResetConversations?: boolean

  canAccessSimulator?: boolean

  inboxCanReply?: boolean

  inboxCanHandoffAnalyze?: boolean
  inboxCanHandoffOnly?: boolean
  inboxCanHandoffRespond?: boolean

  callForwardToPhone?: boolean

  canDismissPending?: boolean
  callSchedule?: Partial<Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', { start: string; end: string }>>
  [key: string]: unknown
}

export type AuthedUser = {
  id?: string | null
  email?: string | null
}

export function normalizeAdminEmail(email: string | null | undefined): string {
  return (email || '').trim().toLowerCase()
}

export function adminMatchesUser(admin: BotAdmin | null | undefined, user: AuthedUser | null | undefined): boolean {
  if (!admin || !user) return false

  const userId = (user.id || '').trim()
  if (userId && String(admin.userId || '').trim() === userId) return true

  const email = normalizeAdminEmail(user.email)
  if (email && normalizeAdminEmail(admin.email) === email) return true

  return false
}

export function findAdminForUser(
  settings: Record<string, any> | null | undefined,
  user: AuthedUser | null | undefined
): BotAdmin | null {
  const admins = Array.isArray(settings?.admins) ? settings.admins : []
  return admins.find((admin: BotAdmin) => adminMatchesUser(admin, user)) || null
}

export function findAdminByEmail(settings: Record<string, any> | null | undefined, email: string | null | undefined): BotAdmin | null {
  return findAdminForUser(settings, { email })
}

export function hasInboxPermission(
  admin: BotAdmin | null | undefined,
  permission: InboxPermission,
  signedInEmail?: string | null
): boolean {
  if (isSuperAdminEmail(signedInEmail)) return true
  if (!admin) return false

  const configuredValue = admin[permission]
  if (typeof configuredValue === 'boolean') return configuredValue

  return admin.role === 'Owner' || admin.role === 'Admin'
}

export function canAdminReplyInInbox(admin: BotAdmin | null | undefined, signedInEmail?: string | null): boolean {
  if (isSuperAdminEmail(signedInEmail)) return true
  if (!admin) return true
  if (typeof admin.inboxCanReply === 'boolean') return admin.inboxCanReply
  return true
}

export function canAdminDismissPending(admin: BotAdmin | null | undefined, signedInEmail?: string | null): boolean {
  if (isSuperAdminEmail(signedInEmail)) return true
  if (!admin) return false
  return admin.isSuperAdmin === true || admin.canDismissPending === true
}

export type InboxRestrictionField = 'inboxCanHandoffAnalyze' | 'inboxCanHandoffOnly' | 'inboxCanHandoffRespond'

export function isInboxActionAllowed(admin: BotAdmin | null | undefined, field: InboxRestrictionField, signedInEmail?: string | null): boolean {
  if (isSuperAdminEmail(signedInEmail)) return true
  if (!admin) return true
  return admin[field] !== false
}
