import { supabase } from './supabase'

const WHATSAPP_LIMIT_BYTES: Record<'video' | 'audio' | 'document', number> = {
  video: 16 * 1024 * 1024,
  audio: 16 * 1024 * 1024,
  document: 100 * 1024 * 1024
}

const WHATSAPP_VIDEO_MIME_TYPES = new Set(['video/mp4', 'video/3gpp'])

const QUICKTIME_LIKE_MIME_TYPES = new Set(['video/quicktime', 'video/x-m4v', 'video/mov', ''])

async function sniffMovCodecs(file: File): Promise<{ h264: boolean; hevc: boolean; aac: boolean; found: boolean }> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const fourcc = (i: number) => String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3])
  const result = { h264: false, hevc: false, aac: false, found: false }
  for (let i = 0; i + 20 < bytes.length; i++) {

    if (bytes[i] !== 0x73 || bytes[i + 1] !== 0x74 || bytes[i + 2] !== 0x73 || bytes[i + 3] !== 0x64) continue
    const format = fourcc(i + 16)
    if (format === 'avc1' || format === 'avc3') { result.h264 = true; result.found = true }
    else if (format === 'hvc1' || format === 'hev1') { result.hevc = true; result.found = true }
    else if (format === 'mp4a') { result.aac = true; result.found = true }
    else if (/^[a-z0-9 ]{4}$/i.test(format)) result.found = true
  }
  return result
}

export async function uploadFileDirect(
  file: File,
  type: 'video' | 'audio' | 'document'
): Promise<{ url?: string; error?: string }> {
  let uploadName = file.name
  let uploadMime = file.type || undefined
  if (type === 'video' && file.type && !WHATSAPP_VIDEO_MIME_TYPES.has(file.type)) {
    const formatError = `"${file.name}" está en un formato de video que WhatsApp no acepta (${file.type}). Conviértelo a MP4 antes de mandarlo — en iPhone: al exportar/compartir el video, elige "Más compatible" en vez de "Alta eficiencia" para que se guarde como MP4.`
    const oversize = file.size > WHATSAPP_LIMIT_BYTES.video
    if (!QUICKTIME_LIKE_MIME_TYPES.has(file.type)) return { error: formatError }

    if (!oversize) {
      let codecs: Awaited<ReturnType<typeof sniffMovCodecs>> | null = null
      try { codecs = await sniffMovCodecs(file) } catch { /* si no se pudo leer, cae al mensaje genérico */ }
      if (codecs?.hevc) {
        return { error: `"${file.name}" está grabado en HEVC (H.265, "Alta eficiencia" del iPhone) y WhatsApp no lo acepta. En iPhone: Ajustes → Cámara → Formatos → "Más compatible" (o al compartir el video elige "Más compatible") y vuelve a mandarlo.` }
      }
      if (!codecs?.h264) return { error: formatError }

      uploadName = file.name.replace(/\.(mov|m4v)$/i, '') + '.mp4'
      uploadMime = 'video/mp4'
    }
  }

  const limit = WHATSAPP_LIMIT_BYTES[type]
  if (file.size > limit) {
    const limitMb = (limit / (1024 * 1024)).toFixed(0)
    const fileMb = (file.size / (1024 * 1024)).toFixed(1)
    return { error: `"${file.name}" pesa ${fileMb} MB — el máximo de WhatsApp para ${type === 'video' ? 'video' : type === 'audio' ? 'audio' : 'documentos'} es ${limitMb} MB.` }
  }

  const cleanName = `${Date.now()}-${uploadName.replace(/[^a-zA-Z0-9.-]/g, '_')}`
  const path = `chat-attachments/${cleanName}`

  const { error } = await supabase.storage.from('media').upload(path, file, {
    contentType: uploadMime,
    upsert: false
  })
  if (error) return { error: error.message || 'No se pudo subir el archivo.' }

  const { data } = supabase.storage.from('media').getPublicUrl(path)
  if (!data?.publicUrl) return { error: 'Se subió el archivo pero no se pudo generar su enlace.' }
  return { url: data.publicUrl }
}
