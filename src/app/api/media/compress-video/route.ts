import { NextResponse } from 'next/server'
import { promises as fs } from 'fs'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { compressVideoForWhatsApp } from '@/lib/videoCompress'
import { MEDIA_VIDEO_SOURCE_PREFIX } from '@/lib/mediaItemType'

export const dynamic = 'force-dynamic'

export const maxDuration = 300

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const botId = String(body?.botId || '').trim()
  const sourcePath = String(body?.path || '').trim()
  if (!botId || !sourcePath) return NextResponse.json({ error: 'Faltan botId o path.' }, { status: 400 })
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError

  if (!sourcePath.startsWith(`${MEDIA_VIDEO_SOURCE_PREFIX}${botId}-`) || sourcePath.includes('/') || sourcePath.includes('..')) {
    return NextResponse.json({ error: 'Archivo no válido.' }, { status: 400 })
  }

  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const inPath = `/tmp/vid-in-${id}`
  const outPath = `/tmp/vid-out-${id}.mp4`
  try {
    const { data: blob, error: dlErr } = await supabaseAdmin.storage.from('media').download(sourcePath)
    if (dlErr || !blob) return NextResponse.json({ error: 'No se encontró el video subido. Vuelve a intentarlo.' }, { status: 404 })
    await fs.writeFile(inPath, Buffer.from(await blob.arrayBuffer()))

    const { bytes, durationSeconds } = await compressVideoForWhatsApp(inPath, outPath)

    const finalPath = sourcePath.replace(MEDIA_VIDEO_SOURCE_PREFIX, 'video-').replace(/\.[A-Za-z0-9]{2,4}$/, '') + '.mp4'
    const { error: upErr } = await supabaseAdmin.storage.from('media').upload(finalPath, await fs.readFile(outPath), { contentType: 'video/mp4', upsert: true })
    if (upErr) return NextResponse.json({ error: `No se pudo guardar el video comprimido: ${upErr.message}` }, { status: 500 })
    const { data: pub } = supabaseAdmin.storage.from('media').getPublicUrl(finalPath)

    await supabaseAdmin.storage.from('media').remove([sourcePath]).catch(() => {})
    return NextResponse.json({ publicUrl: pub?.publicUrl, bytes, durationSeconds })
  } catch (err: any) {
    console.error('MEDIA_COMPRESS_VIDEO: Error comprimiendo el video:', err)
    const unavailable = err?.code === 'ENOENT' || err?.code === 'EACCES' || /Cannot find module/i.test(String(err?.message || ''))
    return NextResponse.json({
      error: unavailable
        ? 'La compresión de video no está disponible en el servidor en este momento. Avísale al equipo técnico.'
        : (err?.message || 'No se pudo comprimir el video.')
    }, { status: unavailable ? 500 : 422 })
  } finally {
    await fs.rm(inPath, { force: true }).catch(() => {})
    await fs.rm(outPath, { force: true }).catch(() => {})
  }
}
