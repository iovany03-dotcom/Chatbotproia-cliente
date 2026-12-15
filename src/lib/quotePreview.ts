function safeSlice(text: string, max: number): string {
  return Array.from(text).slice(0, max).join('')
}

export function buildQuotePreview(content: string | null | undefined, attachments?: any[] | null): string {
  const raw = content || ''
  try {
    const parsed = JSON.parse(raw)
    if (parsed && parsed._isMedia) {
      const mediaAttachments = Array.isArray(parsed.attachments) ? parsed.attachments : []
      const counts = mediaAttachments.reduce((acc: Record<string, number>, att: any) => {
        acc[att.type] = (acc[att.type] || 0) + 1
        return acc
      }, {} as Record<string, number>)
      const parts: string[] = []
      if (counts.image) parts.push(`📷 ${counts.image} Foto${counts.image > 1 ? 's' : ''}`)
      if (counts.video) parts.push(`🎥 ${counts.video} Video${counts.video > 1 ? 's' : ''}`)
      if (counts.audio) parts.push(`🎵 ${counts.audio} Audio${counts.audio > 1 ? 's' : ''}`)
      if (counts.document) parts.push(`📄 ${counts.document} Archivo${counts.document > 1 ? 's' : ''}`)
      if (counts.location) parts.push(`📍 ${counts.location} Ubicación${counts.location > 1 ? 'es' : ''}`)
      let preview = parts.length > 0 ? parts.join(', ') : 'Archivo adjunto'
      const caption = String(parsed.text || '').trim()
      if (caption) preview += `: ${caption}`
      return safeSlice(preview, 120)
    }
  } catch {}

  if (Array.isArray(attachments) && attachments.length > 0) {
    const counts = attachments.reduce((acc: Record<string, number>, att: any) => {
      acc[att.type] = (acc[att.type] || 0) + 1
      return acc
    }, {} as Record<string, number>)
    const parts: string[] = []
    if (counts.image) parts.push(`📷 ${counts.image} Foto${counts.image > 1 ? 's' : ''}`)
    if (counts.video) parts.push(`🎥 ${counts.video} Video${counts.video > 1 ? 's' : ''}`)
    if (counts.audio) parts.push(`🎵 ${counts.audio} Audio${counts.audio > 1 ? 's' : ''}`)
    if (counts.document) parts.push(`📄 ${counts.document} Archivo${counts.document > 1 ? 's' : ''}`)
    if (counts.location) parts.push(`📍 ${counts.location} Ubicación${counts.location > 1 ? 'es' : ''}`)
    let preview = parts.length > 0 ? parts.join(', ') : 'Archivo adjunto'
    const caption = raw.trim()
    if (caption && !/^\[[^\]]+\]$/.test(caption)) preview += `: ${caption}`
    return safeSlice(preview, 120)
  }
  return safeSlice(raw, 120)
}

export function extractQuoteImageUrl(content: string | null | undefined, attachments?: any[] | null): string | undefined {
  if (Array.isArray(attachments) && attachments[0]?.type === 'image') return attachments[0].url
  try {
    const parsed = JSON.parse(content || '')
    if (parsed?._isMedia && parsed.attachments?.[0]?.type === 'image') return parsed.attachments[0].url
  } catch {}
  return undefined
}
