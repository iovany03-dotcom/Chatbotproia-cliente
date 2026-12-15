import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { emailAttachmentFilename } from '@/lib/emailAttachments'

export interface InboundEmailFile {
  filename: string
  contentType: string
  content: Buffer
}

export interface StoredEmailAttachment {
  url: string
  name: string
  type: 'image' | 'video' | 'audio' | 'document'
}

const MAX_FILES_PER_EMAIL = 10
const MAX_FILE_BYTES = 10 * 1024 * 1024
const MIN_IMAGE_BYTES = 4 * 1024

const MIN_INLINE_IMAGE_BYTES = 15 * 1024

const TNEF_SIGNATURE = 0x223e9f78
const ATT_ATTACH_RENDDATA = 0x00069002
const ATT_ATTACH_TITLE = 0x00018010
const ATT_ATTACH_DATA = 0x0006800f

const EXT_BY_CONTENT_TYPE: Record<string, string> = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
  'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/zip': 'zip', 'text/plain': 'txt', 'text/csv': 'csv'
}

export function parseTnefAttachments(buf: Buffer): { filename: string; content: Buffer }[] {
  try {
    if (buf.length < 6 || buf.readUInt32LE(0) !== TNEF_SIGNATURE) return []
    const files: { filename: string; content: Buffer }[] = []
    let current: { filename: string; content: Buffer | null } | null = null
    const flush = () => {
      if (current?.content && current.content.length > 0) files.push({ filename: current.filename || 'archivo', content: current.content })
      current = null
    }
    let pos = 6
    while (pos + 9 <= buf.length) {
      pos += 1
      const id = buf.readUInt32LE(pos); pos += 4
      const len = buf.readUInt32LE(pos); pos += 4
      if (len > buf.length - pos) break
      const data = buf.subarray(pos, pos + len)
      pos += len + 2
      if (id === ATT_ATTACH_RENDDATA) {
        flush()
        current = { filename: '', content: null }
      } else if (current && id === ATT_ATTACH_TITLE) {
        current.filename = data.toString('latin1').replace(/\0+$/, '').trim()
      } else if (current && id === ATT_ATTACH_DATA) {
        current.content = Buffer.from(data)
      }
    }
    flush()
    return files
  } catch {
    return []
  }
}

function isTnef(a: { filename?: string; contentType?: string }): boolean {
  return /ms-tnef/i.test(a.contentType || '') || /^winmail\.dat$/i.test(a.filename || '')
}

function guessContentType(filename: string): string {
  const ext = (filename.match(/\.([A-Za-z0-9]{1,5})$/)?.[1] || '').toLowerCase()
  const found = Object.entries(EXT_BY_CONTENT_TYPE).find(([, e]) => e === ext)
  return found ? found[0] : 'application/octet-stream'
}

export function collectInboundEmailFiles(parsedAttachments: any[] | undefined | null): InboundEmailFile[] {
  const out: InboundEmailFile[] = []
  for (const a of parsedAttachments || []) {
    const content: Buffer | undefined = a?.content
    if (!content || !Buffer.isBuffer(content) || content.length === 0) continue
    const contentType = String(a.contentType || 'application/octet-stream').toLowerCase()
    const filename = String(a.filename || '').trim()
    if (isTnef({ filename, contentType })) {
      for (const f of parseTnefAttachments(content)) {
        out.push({ filename: emailAttachmentFilename(f.filename, null, 'document'), contentType: guessContentType(f.filename), content: f.content })
      }
      continue
    }

    const isImage = contentType.startsWith('image/')
    const isInline = a.related === true || (a.contentDisposition === 'inline' && !filename)
    if (isImage && (content.length < MIN_IMAGE_BYTES || (isInline && content.length < MIN_INLINE_IMAGE_BYTES))) continue
    const ext = EXT_BY_CONTENT_TYPE[contentType]
    const named = filename || `${isImage ? 'imagen' : 'archivo'}${ext ? `.${ext}` : ''}`
    out.push({ filename: emailAttachmentFilename(named, null, contentType.startsWith('image/') ? 'image' : 'document'), contentType, content })
  }
  return out.slice(0, MAX_FILES_PER_EMAIL)
}

function attachmentKind(contentType: string): StoredEmailAttachment['type'] {
  if (contentType.startsWith('image/')) return 'image'
  if (contentType.startsWith('video/')) return 'video'
  if (contentType.startsWith('audio/')) return 'audio'
  return 'document'
}

export async function storeInboundEmailFiles(files: InboundEmailFile[], baseName: string): Promise<{ stored: StoredEmailAttachment[]; skipped: string[] }> {
  const stored: StoredEmailAttachment[] = []
  const skipped: string[] = []
  for (let i = 0; i < files.length; i++) {
    const f = files[i]
    if (f.content.length > MAX_FILE_BYTES) { skipped.push(f.filename); continue }
    const safe = f.filename.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80)
    const path = `email-inbound-${baseName}-${i}-${safe}`
    const { error } = await supabaseAdmin.storage.from('media').upload(path, f.content, { contentType: f.contentType, upsert: true })
    if (error) { console.error('EMAIL_POLL: No se pudo subir un adjunto:', error.message); skipped.push(f.filename); continue }
    const { data } = supabaseAdmin.storage.from('media').getPublicUrl(path)
    if (!data?.publicUrl) { skipped.push(f.filename); continue }
    stored.push({ url: data.publicUrl, name: f.filename, type: attachmentKind(f.contentType) })
  }
  return { stored, skipped }
}
