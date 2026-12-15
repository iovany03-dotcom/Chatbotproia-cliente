import { createHash } from 'crypto'
import type { InboundEmailFile } from '@/lib/emailInboundAttachments'

const MIN_INLINE_IMAGE_BYTES = 15 * 1024
const MAX_IMAGES_PER_EMAIL = 10
const DATA_URI_RE = /data:(image\/(?:png|jpe?g|gif|webp));base64,([A-Za-z0-9+/=\s]+)/gi
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }

export function extractInlineEmailImages(html: string): InboundEmailFile[] {
  const out: InboundEmailFile[] = []
  const seen = new Set<string>()
  for (const m of String(html || '').matchAll(DATA_URI_RE)) {
    const contentType = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase()
    const content = Buffer.from(m[2].replace(/\s+/g, ''), 'base64')
    if (content.length < MIN_INLINE_IMAGE_BYTES) continue
    const hash = createHash('sha1').update(content).digest('hex')
    if (seen.has(hash)) continue
    seen.add(hash)
    out.push({ filename: `imagen-${out.length + 1}.${EXT[contentType] || 'png'}`, contentType, content })
    if (out.length >= MAX_IMAGES_PER_EMAIL) break
  }
  return out
}
