import { del, get, list, put } from '@vercel/blob'

const PREFIX = 'webhook-inbox/'

export function webhookInboxEnabled(): boolean {
  return !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)
}

export async function saveWebhookToInbox(rawBody: string, source: string): Promise<boolean> {
  if (!webhookInboxEnabled() || !rawBody) return false
  try {
    const name = `${PREFIX}${source}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.json`
    await put(name, rawBody, { access: 'private', contentType: 'application/json', addRandomSuffix: false })
    return true
  } catch (err) {
    console.error('WEBHOOK_INBOX: no se pudo guardar el evento:', err)
    return false
  }
}

export type InboxItem = { pathname: string; url: string; uploadedAt: Date }

export async function listWebhookInbox(limit = 50): Promise<InboxItem[]> {
  if (!webhookInboxEnabled()) return []
  try {
    const { blobs } = await list({ prefix: PREFIX, limit })
    return blobs
      .map(b => ({ pathname: b.pathname, url: b.url, uploadedAt: new Date(b.uploadedAt) }))
      .sort((a, b) => a.uploadedAt.getTime() - b.uploadedAt.getTime())
  } catch (err) {
    console.error('WEBHOOK_INBOX: no se pudo listar:', err)
    return []
  }
}

export async function readWebhookInboxItem(pathname: string): Promise<string | null> {
  try {
    const r = await get(pathname, { access: 'private', useCache: false } as any)
    if (!r || !(r as any).stream) return null
    return await new Response((r as any).stream).text()
  } catch (err) {
    console.error('WEBHOOK_INBOX: no se pudo leer', pathname, err)
    return null
  }
}

export async function deleteWebhookInboxItem(url: string): Promise<void> {
  try { await del(url) } catch (err) { console.error('WEBHOOK_INBOX: no se pudo borrar', url, err) }
}

const STATE_PATH = 'monitor/db-health.json'
export async function readMonitorState(): Promise<any | null> {
  if (!webhookInboxEnabled()) return null
  const text = await readWebhookInboxItem(STATE_PATH)
  if (!text) return null
  try { return JSON.parse(text) } catch { return null }
}
export async function writeMonitorState(state: any): Promise<void> {
  if (!webhookInboxEnabled()) return
  try {
    await put(STATE_PATH, JSON.stringify(state), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true } as any)
  } catch (err) {
    console.error('WEBHOOK_INBOX: no se pudo guardar el estado del monitor:', err)
  }
}
