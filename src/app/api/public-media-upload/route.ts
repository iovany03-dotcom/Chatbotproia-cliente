import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { optimizeImageIfPossible, extensionForContentType } from '@/lib/imageOptimize'

export const dynamic = 'force-dynamic'

async function checkPin(botId: string, pin: string): Promise<{ ok: boolean; botName?: string }> {
  if (!botId.trim() || !pin.trim()) return { ok: false }
  const { data } = await supabaseAdmin.from('bots').select('name, settings').eq('id', botId).maybeSingle()
  const configuredPin = String(data?.settings?.mediaUploadPin || '').trim()
  if (!configuredPin || configuredPin !== pin.trim()) return { ok: false }
  return { ok: true, botName: data?.name || '' }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const botId = searchParams.get('botId') || ''
  const pin = searchParams.get('pin') || ''
  const check = await checkPin(botId, pin)
  if (!check.ok) return NextResponse.json({ error: 'PIN incorrecto o portal no habilitado para este negocio.' }, { status: 401 })

  const { data: folders } = await supabaseAdmin.from('media_folders').select('id, name').eq('bot_id', botId).order('name')
  return NextResponse.json({ botName: check.botName, folders: folders || [] })
}

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData()
    const botId = String(formData.get('botId') || '')
    const pin = String(formData.get('pin') || '')
    const check = await checkPin(botId, pin)
    if (!check.ok) return NextResponse.json({ error: 'PIN incorrecto o portal no habilitado para este negocio.' }, { status: 401 })

    const file = formData.get('file') as File | null
    if (!file) return NextResponse.json({ error: 'No se envió ningún archivo.' }, { status: 400 })
    const sizeInMB = file.size / (1024 * 1024)
    if (sizeInMB > 5) return NextResponse.json({ error: `La imagen excede el límite de 5 MB (${sizeInMB.toFixed(2)} MB).` }, { status: 400 })

    let folderId = String(formData.get('folderId') || '').trim() || null
    const newFolderName = String(formData.get('newFolderName') || '').trim()
    if (newFolderName) {
      const { data: newFolder, error: folderErr } = await supabaseAdmin
        .from('media_folders')
        .insert({ bot_id: botId, name: newFolderName })
        .select('id')
        .single()
      if (folderErr) return NextResponse.json({ error: `No se pudo crear la carpeta: ${folderErr.message}` }, { status: 500 })
      folderId = newFolder.id
    }

    const rawBuffer = await file.arrayBuffer()
    const { buffer: optimizedBuffer, contentType: optimizedContentType } = await optimizeImageIfPossible(rawBuffer, file.type || 'image/jpeg')
    const cleanName = `${Date.now()}-${(file.name || 'imagen').replace(/[^a-zA-Z0-9.-]/g, '_')}.${extensionForContentType(optimizedContentType)}`

    const { error: uploadErr } = await supabaseAdmin.storage.from('media').upload(cleanName, optimizedBuffer, {
      contentType: optimizedContentType,
      upsert: true
    })
    if (uploadErr) return NextResponse.json({ error: `No se pudo subir la imagen: ${uploadErr.message}` }, { status: 500 })
    const { data: publicUrlData } = supabaseAdmin.storage.from('media').getPublicUrl(cleanName)
    if (!publicUrlData?.publicUrl) return NextResponse.json({ error: 'No se pudo generar la URL pública de la imagen.' }, { status: 500 })

    const name = String(formData.get('name') || '').trim() || file.name.replace(/\.[^./]+$/, '') || 'Imagen'
    const description = String(formData.get('description') || '').trim()
    const { data: item, error: insertErr } = await supabaseAdmin
      .from('media_items')
      .insert({ bot_id: botId, folder_id: folderId, name, description, url: publicUrlData.publicUrl, file_type: 'image' })
      .select('id, name, url, folder_id')
      .single()
    if (insertErr) return NextResponse.json({ error: `Imagen subida pero no se pudo guardar en Medios: ${insertErr.message}` }, { status: 500 })

    return NextResponse.json({ ok: true, item })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error interno al subir el archivo.' }, { status: 500 })
  }
}
