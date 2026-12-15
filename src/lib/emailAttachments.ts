const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', svg: 'image/svg+xml',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain', csv: 'text/csv', zip: 'application/zip', xml: 'application/xml',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4',
  mp4: 'video/mp4', mov: 'video/quicktime'
}

const DEFAULT_EXT_BY_TYPE: Record<string, string> = { image: 'jpg', video: 'mp4', audio: 'mp3', document: 'pdf' }

function extensionOf(value: string): string {
  const m = String(value || '').trim().match(/\.([A-Za-z0-9]{1,5})$/)
  return m ? m[1].toLowerCase() : ''
}

function extensionFromUrl(url: string): string {
  try {
    return extensionOf(decodeURIComponent(new URL(url).pathname))
  } catch {
    return extensionOf(String(url || '').split('?')[0])
  }
}

export function emailAttachmentFilename(name: string | undefined | null, url?: string | null, type?: string | null): string {
  const base = String(name || '').replace(/[\\/\r\n]+/g, ' ').trim() || 'archivo'
  if (MIME_BY_EXT[extensionOf(base)]) return base
  const ext = (url && MIME_BY_EXT[extensionFromUrl(url)] ? extensionFromUrl(url) : '') || DEFAULT_EXT_BY_TYPE[String(type || '')] || ''
  return ext ? `${base}.${ext}` : base
}

export function emailAttachmentContentType(filename: string): string | undefined {
  return MIME_BY_EXT[extensionOf(filename)]
}
