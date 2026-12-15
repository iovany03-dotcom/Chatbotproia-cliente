import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { MEDIA_VIDEO_SOURCE_MAX_BYTES, MEDIA_VIDEO_SOURCE_PREFIX } from '@/lib/mediaItemType'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const botId = String(body?.botId || '').trim()
  const fileName = String(body?.fileName || 'video').trim()
  const size = Number(body?.size || 0)
  const contentType = String(body?.contentType || '').toLowerCase()
  if (!botId) return NextResponse.json({ error: 'Falta botId' }, { status: 400 })
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError

  if (!(contentType.startsWith('video/') || /\.(mp4|mov|m4v|3gp)$/i.test(fileName))) {
    return NextResponse.json({ error: 'El archivo no parece un video.' }, { status: 400 })
  }

  if (size > MEDIA_VIDEO_SOURCE_MAX_BYTES) {
    return NextResponse.json({
      error: `El video pesa ${(size / 1024 / 1024).toFixed(0)} MB y el máximo para subirlo es 100 MB. Recórtalo (iPhone: Fotos → Editar → recortar) y vuelve a subirlo.`
    }, { status: 400 })
  }

  const base = fileName.replace(/\.[^./]+$/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 60) || 'video'
  const ext = (fileName.match(/\.([A-Za-z0-9]{2,4})$/)?.[1] || 'mov').toLowerCase()
  const path = `${MEDIA_VIDEO_SOURCE_PREFIX}${botId}-${Date.now()}-${base}.${ext}`

  const { data, error } = await supabaseAdmin.storage.from('media').createSignedUploadUrl(path)
  if (error || !data) return NextResponse.json({ error: error?.message || 'No se pudo preparar la subida del video.' }, { status: 500 })
  return NextResponse.json({ path, token: data.token, contentType: contentType || 'video/quicktime' })
}
