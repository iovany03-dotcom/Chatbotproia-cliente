const configuredSuperAdmins = String(process.env.NEXT_PUBLIC_SUPER_ADMIN_EMAILS || '')

export const SUPER_ADMIN_EMAILS = configuredSuperAdmins
  .split(',')
  .map(email => email.trim().toLowerCase())
  .filter(Boolean)

export const SUPER_ADMIN_EMAIL = SUPER_ADMIN_EMAILS[0] || ''

export function normalizeAuthEmail(email: string | null | undefined) {
  return (email || '').trim().toLowerCase()
}

export function isSuperAdminEmail(email: string | null | undefined) {
  const normalized = normalizeAuthEmail(email)
  return !!normalized && SUPER_ADMIN_EMAILS.includes(normalized)
}
