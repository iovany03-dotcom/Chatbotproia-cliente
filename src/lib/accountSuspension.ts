export type AccountSuspension = { active: boolean; reason?: string; at?: string; bypass?: boolean }

export const SUSPENDED_ERROR = 'Cuenta suspendida por falta de pago. Contacta a soporte para reactivarla.'

export function getSuspension(settings: any): AccountSuspension | null {
  const s = settings?.accountSuspended
  return s && s.active === true ? { active: true, reason: s.reason, at: s.at } : null
}
