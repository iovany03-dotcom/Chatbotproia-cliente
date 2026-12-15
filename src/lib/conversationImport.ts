import type { Attachment } from '@/types'

export type NormalizedSender = 'contact' | 'bot' | 'operator'
export type SenderMapping = NormalizedSender | 'skip'

export interface RawMessage {
  sender: string | null
  timestamp: string | null
  text: string
}

export interface RawConversation {
  contact_name?: string
  phone?: string
  ms_id?: string
  messages: RawMessage[]
  message_count?: number
  error?: string | null

  starred?: boolean

  mode?: 'Bot' | 'Humano'
}

export interface NormalizedMessage {
  sender: NormalizedSender
  content: string
  createdAt: string
  attachments?: Attachment[]
}

const ATTACHMENT_PREFIX_RE = /^\[(imagen adjunta|documento adjunto|archivo adjunto|video adjunto|audio adjunto)\]\s*<?(\S+?)>?(?:\s+([\s\S]*))?$/i
const ATTACHMENT_TYPE_BY_LABEL: Record<string, Attachment['type']> = {
  'imagen adjunta': 'image',
  'documento adjunto': 'document',
  'video adjunto': 'video',
  'audio adjunto': 'audio'
}
const ATTACHMENT_TYPE_BY_EXTENSION: Record<string, Attachment['type']> = {
  jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image', bmp: 'image',
  mp4: 'video', mov: 'video', avi: 'video', webm: 'video', '3gp': 'video',
  mp3: 'audio', ogg: 'audio', oga: 'audio', wav: 'audio', m4a: 'audio', opus: 'audio', aac: 'audio',
  pdf: 'document', doc: 'document', docx: 'document', xls: 'document', xlsx: 'document', ppt: 'document', pptx: 'document', csv: 'document', txt: 'document'
}

function inferAttachmentTypeFromUrl(url: string): Attachment['type'] {
  const ext = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase()
  return (ext && ATTACHMENT_TYPE_BY_EXTENSION[ext]) || 'document'
}

function extractAttachment(text: string): { attachment: Attachment | null; remainingText: string } {
  const match = ATTACHMENT_PREFIX_RE.exec(text)
  if (!match) return { attachment: null, remainingText: text }
  const [, label, url, rest] = match
  if (!url) return { attachment: null, remainingText: text }
  const type = ATTACHMENT_TYPE_BY_LABEL[label.toLowerCase()] || inferAttachmentTypeFromUrl(url)
  return { attachment: { url, type }, remainingText: (rest || '').trim() }
}

export interface NormalizedConversation {
  contactName: string
  whatsappId: string
  messages: NormalizedMessage[]
  skippedCount: number
  sourceError: string | null
  starred: boolean
  mode: 'bot' | 'humano' | null
}

const KNOWN_SENDERS = new Set(['usuario', 'bot'])

export function whatsappIdVariants(id: string): string[] {
  const variants = [id]
  if (/^521\d{10}$/.test(id)) variants.push('52' + id.slice(3))
  else if (/^52\d{10}$/.test(id)) variants.push('521' + id.slice(2))

  else if (/^34[67]\d{8}$/.test(id)) variants.push(id.slice(2))
  else if (/^[67]\d{8}$/.test(id)) variants.push('34' + id)
  return variants
}

export function safeSlice(str: string, maxLen: number): string {
  let sliced = str.slice(0, maxLen)
  if (sliced.length > 0) {
    const lastCode = sliced.charCodeAt(sliced.length - 1)
    if (lastCode >= 0xD800 && lastCode <= 0xDBFF) sliced = sliced.slice(0, -1)
  }
  return sliced
}

export function parseSourceTimestamp(ts: string | null | undefined): string | null {
  if (!ts) return null

  const m = /^(\d{4})-(\d{2})-(\d{1,2})\s+(\d{1,2}):(\d{2})\s*(am|pm)$/i.exec(ts.trim())
  if (!m) return null
  const [, y, mo, d, h, mi, ap] = m
  let hour = parseInt(h, 10)
  const lowerAp = ap.toLowerCase()
  if (lowerAp === 'pm' && hour !== 12) hour += 12
  if (lowerAp === 'am' && hour === 12) hour = 0
  const date = new Date(Date.UTC(parseInt(y, 10), parseInt(mo, 10) - 1, parseInt(d, 10), hour, parseInt(mi, 10)))
  if (isNaN(date.getTime())) return null
  return date.toISOString()
}

const EMBEDDED_TRANSCRIPT_SPLIT = /\n\n(?=[^\n]{1,40} \(\d{4}-\d{2}-\d{1,2} \d{1,2}:\d{2}(?:am|pm)\): )/i
const EMBEDDED_TRANSCRIPT_PREFIX = /^([^\n]{1,40}) \((\d{4}-\d{2}-\d{1,2} \d{1,2}:\d{2}(?:am|pm))\): ([\s\S]*)$/i

function splitEmbeddedTranscript(msg: RawMessage): RawMessage[] {
  if (!msg.text) return [msg]
  const parts = msg.text.split(EMBEDDED_TRANSCRIPT_SPLIT)
  if (parts.length <= 1) return [msg]
  const result: RawMessage[] = [{ sender: msg.sender, timestamp: msg.timestamp, text: parts[0] }]
  for (let i = 1; i < parts.length; i++) {
    const match = EMBEDDED_TRANSCRIPT_PREFIX.exec(parts[i])

    result.push(match
      ? { sender: match[1].trim(), timestamp: match[2], text: match[3] }
      : { sender: null, timestamp: null, text: parts[i] })
  }
  return result
}

export function detectDistinctSenders(conversations: RawConversation[]): { value: string; count: number }[] {
  const counts: Record<string, number> = {}
  for (const conv of conversations) {
    for (const rawMsg of conv.messages || []) {
      for (const msg of splitEmbeddedTranscript(rawMsg)) {
        if (msg.text?.trim() === '') continue
        if (msg.sender === null) continue
        const normalized = msg.sender.trim().toLowerCase()
        if (KNOWN_SENDERS.has(normalized)) continue
        counts[msg.sender] = (counts[msg.sender] || 0) + 1
      }
    }
  }
  return Object.entries(counts)
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count)
}

export function normalizeImportedConversation(raw: RawConversation, senderMap: Record<string, SenderMapping>): NormalizedConversation {
  const messages: NormalizedMessage[] = []
  let lastSender: NormalizedSender = 'bot'
  let lastTimestampMs: number | null = null
  let skippedCount = 0

  const expandedMessages = (raw.messages || []).flatMap(splitEmbeddedTranscript)
  for (const msg of expandedMessages) {
    const text = (msg.text || '').trim()
    if (!text) { skippedCount++; continue }

    let sender: NormalizedSender
    if (msg.sender === null) {
      sender = lastSender
    } else {
      const normalized = msg.sender.trim().toLowerCase()
      if (normalized === 'usuario') sender = 'contact'
      else if (normalized === 'bot') sender = 'bot'
      else {
        const mapped = senderMap[msg.sender] || 'bot'
        if (mapped === 'skip') { skippedCount++; continue }
        sender = mapped
      }
    }

    const parsed = parseSourceTimestamp(msg.timestamp)
    let timestampMs: number
    if (parsed) {
      timestampMs = new Date(parsed).getTime()
    } else if (lastTimestampMs !== null) {

      timestampMs = lastTimestampMs + 1000
    } else {
      timestampMs = Date.now()
    }

    lastSender = sender
    lastTimestampMs = timestampMs
    const { attachment, remainingText } = extractAttachment(text)
    messages.push({
      sender,
      content: attachment ? remainingText : text,
      createdAt: new Date(timestampMs).toISOString(),
      attachments: attachment ? [attachment] : undefined
    })
  }

  const rawId = (raw.ms_id || raw.phone || '').replace(/\D/g, '')
  return {
    contactName: raw.contact_name || 'Contacto importado',
    whatsappId: rawId,
    messages,
    skippedCount,
    sourceError: raw.error || null,
    starred: !!raw.starred,
    mode: raw.mode === 'Bot' ? 'bot' : raw.mode === 'Humano' ? 'humano' : null
  }
}
