export const DEMO_EMAIL = 'invitado@demo.local'
export const DEMO_STORAGE_KEY = 'chatbotproia-demo-session'
export const DEMO_COOKIE = 'chatbotproia_demo'

export function isDemoMode(): boolean {
  if (typeof window === 'undefined') return false
  return window.location.pathname === '/demo' || window.location.pathname.startsWith('/demo/')
}

export function withDemoPrefix(href: string): string {
  if (!isDemoMode() || !href.startsWith('/') || href.startsWith('/demo')) return href
  return `/demo${href}`
}

export function startFreshDemoSession(): void {
  if (typeof window === 'undefined') return

  try { window.sessionStorage.removeItem(DEMO_STORAGE_KEY) } catch {}
  document.cookie = `${DEMO_COOKIE}=1; Path=/; SameSite=Lax; Max-Age=14400`
}

export function endDemoSession(): void {
  if (typeof window === 'undefined') return
  try { window.sessionStorage.removeItem(DEMO_STORAGE_KEY) } catch {}
  document.cookie = `${DEMO_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0`
}
