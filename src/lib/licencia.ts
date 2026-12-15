import { createHmac, timingSafeEqual } from 'crypto'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

// Licencia de ChatbotProIA: permite conectar WhatsApp, Messenger e Instagram con la app de Meta de ChatbotProIA,
// sin crear una app de Meta propia.
//   1. Se activa en Ajustes → Integraciones (POST /api/licencia → <hub>/api/hub/activar). La licencia queda
//      amarrada al dominio de este sistema (NEXT_PUBLIC_APP_URL).
//   2. "Conectar" en Ajustes → Canales abre una ventana de ChatbotProIA (<hub>/hub/conectar) donde se inicia
//      sesión con Meta. El permiso llega a este servidor con un ticket de un solo uso (/api/licencia/ticket).
//   3. Al guardar el canal, este servidor lo registra en ChatbotProIA (registrarCanalesEnHub) y desde entonces
//      ChatbotProIA le reenvía a /api/webhooks/meta los mensajes de ese canal, firmados (verifyHubSignature).
// Si FACEBOOK_APP_SECRET está configurado, el sistema usa su propia app de Meta y la licencia no se usa para Meta.

export const HUB_SIGNATURE_HEADER = 'x-chatbotproia-hub-signature'
const HUB_URL_DEFAULT = 'https://panel.chatbotproia.com'

export function hubUrl(): string {
  return String(process.env.CHATBOTPROIA_HUB_URL || HUB_URL_DEFAULT).trim().replace(/\/+$/, '')
}

export type Licencia = {
  license_key: string
  license_id: string
  install_secret: string
  install_url: string
  hub_url: string
  buyer_name: string | null
  meta_app_id: string | null
  whatsapp_signup: boolean
  activos_registrados: string
  activated_at: string
  updated_at: string
}

export type MetaMode = 'app_propia' | 'licencia' | 'ninguno'

export function metaMode(licencia: Licencia | null): MetaMode {
  if (String(process.env.FACEBOOK_APP_SECRET || '').trim()) return 'app_propia'
  return licencia ? 'licencia' : 'ninguno'
}

const CACHE_MS = 30_000
let cache: { at: number; row: Licencia | null } | null = null

export function invalidateLicencia() {
  cache = null
}

export async function getLicencia(): Promise<Licencia | null> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.row
  const { data, error } = await supabaseAdmin.from('instalacion_licencia').select('*').eq('id', 1).maybeSingle()
  if (error) {
    // Sin la tabla (falta correr la migración de la licencia) se comporta como "sin licencia".
    cache = { at: Date.now(), row: null }
    return null
  }
  cache = { at: Date.now(), row: (data as Licencia) || null }
  return cache.row
}

export async function hubRequest(path: string, opts: { method?: 'GET' | 'POST'; body?: any; key?: string; baseUrl?: string } = {}): Promise<{ ok: boolean; status: number; data: any }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  try {
    const res = await fetch(`${(opts.baseUrl || hubUrl()).replace(/\/+$/, '')}${path}`, {
      method: opts.method || 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(opts.key ? { Authorization: `Bearer ${opts.key}` } : {})
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
      cache: 'no-store'
    })
    const data = await res.json().catch(() => ({}))
    return { ok: res.ok, status: res.status, data }
  } catch (err: any) {
    return { ok: false, status: 0, data: { error: err?.name === 'AbortError' ? 'ChatbotProIA no respondió a tiempo. Intenta de nuevo.' : 'No se pudo comunicar con ChatbotProIA. Revisa tu conexión e intenta de nuevo.' } }
  } finally {
    clearTimeout(timer)
  }
}

// Firma "t=<segundos>,v1=<hmac-sha256('t.cuerpo')>" con la firma de esta instalación. Se rechaza si tiene más de
// 5 minutos para que no se pueda repetir un reenvío viejo.
export function verifyHubSignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!header || !secret) return false
  const parts = Object.fromEntries(header.split(',').map(part => {
    const i = part.indexOf('=')
    return i > 0 ? [part.slice(0, i).trim(), part.slice(i + 1).trim()] : ['', '']
  }))
  const timestamp = Number(parts.t)
  const signature = String(parts.v1 || '')
  if (!Number.isFinite(timestamp) || !signature) return false
  if (Math.abs(Math.floor(Date.now() / 1000) - timestamp) > 300) return false
  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')
  const a = Buffer.from(signature)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

// Canales rechazados recientemente: no se vuelven a mandar en cada sincronización del panel (cada pocos minutos).
const rejectedRecently = new Map<string, number>()
const REJECTED_RETRY_MS = 60 * 60 * 1000

// Registra en ChatbotProIA los canales que el panel acaba de guardar, para que le reenvíe sus mensajes. Solo manda
// los que no estaban registrados. Nunca lanza error: si falla, se reintenta en la siguiente sincronización.
export async function registrarCanalesEnHub(settings: any): Promise<void> {
  try {
    const licencia = await getLicencia()
    if (!licencia || metaMode(licencia) !== 'licencia') return
    const assets: { type: string; externalId: string; wabaId?: string; accessToken: string }[] = []
    if (settings?.connectedWhatsAppPhoneId && settings?.connectedWhatsAppToken) {
      assets.push({ type: 'whatsapp', externalId: String(settings.connectedWhatsAppPhoneId), wabaId: String(settings.connectedWhatsAppWabaId || ''), accessToken: String(settings.connectedWhatsAppToken) })
    }
    if (settings?.connectedFacebookPageId && settings?.connectedFacebookPageToken) {
      assets.push({ type: 'messenger', externalId: String(settings.connectedFacebookPageId), accessToken: String(settings.connectedFacebookPageToken) })
    }
    if (settings?.connectedInstagramId && settings?.connectedInstagramToken) {
      assets.push({ type: 'instagram', externalId: String(settings.connectedInstagramId), accessToken: String(settings.connectedInstagramToken) })
    }
    const known = new Set(String(licencia.activos_registrados || '').split('|').filter(Boolean))
    const keyOf = (a: { type: string; externalId: string; wabaId?: string }) => `${a.type}:${a.externalId}:${a.wabaId || ''}`
    const pending = assets.filter(a => {
      const key = keyOf(a)
      if (known.has(key)) return false
      const rejectedAt = rejectedRecently.get(key)
      return !rejectedAt || Date.now() - rejectedAt > REJECTED_RETRY_MS
    })
    if (!pending.length) return

    const res = await hubRequest('/api/hub/activos', { key: licencia.license_key, baseUrl: licencia.hub_url, body: { assets: pending } })
    if (!res.ok) {
      console.error('LICENCIA: ChatbotProIA no registró los canales.', { status: res.status, error: res.data?.error })
      return
    }
    for (const r of (res.data?.registered || []) as any[]) {
      const match = pending.find(a => a.type === r.type && a.externalId === String(r.externalId))
      if (match) known.add(keyOf(match))
    }
    for (const r of (res.data?.rejected || []) as any[]) {
      const match = pending.find(a => a.type === r.type && a.externalId === String(r.externalId))
      if (match) rejectedRecently.set(keyOf(match), Date.now())
      console.warn('LICENCIA: ChatbotProIA rechazó un canal; sus mensajes no llegarán.', { type: r.type, externalId: r.externalId, error: r.error })
    }
    await supabaseAdmin
      .from('instalacion_licencia')
      .update({ activos_registrados: Array.from(known).join('|'), updated_at: new Date().toISOString() })
      .eq('id', 1)
    invalidateLicencia()
  } catch (err: any) {
    console.error('LICENCIA: error registrando canales en ChatbotProIA.', err?.message || err)
  }
}
