import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { optimizeImageIfPossible, extensionForContentType } from '@/lib/imageOptimize'
import { requireSignedIn } from '@/lib/internalAuth'

const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim()
const supabaseAnonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim()

export async function POST(request: Request) {
  try {
    const authError = await requireSignedIn()
    if (authError) return authError

    const formData = await request.formData()
    const file = formData.get('file') as File | null
    const type = formData.get('type') as string | null

    if (!file) {
      return NextResponse.json({ error: 'No se envió ningún archivo.' }, { status: 400 })
    }

    const sizeInMB = file.size / (1024 * 1024)

    if (type === 'image' && sizeInMB > 5) {
      return NextResponse.json({ error: `La imagen excede el límite de WhatsApp de 5 MB (Tamaño: ${sizeInMB.toFixed(2)} MB)` }, { status: 400 })
    }
    if (type === 'video' && sizeInMB > 16) {
      return NextResponse.json({ error: `El video excede el límite de WhatsApp de 16 MB (Tamaño: ${sizeInMB.toFixed(2)} MB)` }, { status: 400 })
    }
    if (type === 'audio' && sizeInMB > 16) {
      return NextResponse.json({ error: `El audio excede el límite de WhatsApp de 16 MB (Tamaño: ${sizeInMB.toFixed(2)} MB)` }, { status: 400 })
    }
    if (type === 'document' && sizeInMB > 100) {
      return NextResponse.json({ error: `El archivo excede el límite de WhatsApp de 100 MB (Tamaño: ${sizeInMB.toFixed(2)} MB)` }, { status: 400 })
    }

    let fileUrl = ''

    const rawBuffer = await file.arrayBuffer()
    const { buffer: optimizedBuffer, contentType: optimizedContentType } = type === 'image'
      ? await optimizeImageIfPossible(rawBuffer, file.type || 'image/jpeg')
      : { buffer: Buffer.from(rawBuffer), contentType: file.type }
    const originalBaseName = file.name.replace(/\.[^./]+$/, '') || 'archivo'
    const optimizedFileName = type === 'image'
      ? `${originalBaseName}.${extensionForContentType(optimizedContentType)}`
      : file.name

    const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || supabaseAnonKey || '').trim()
    if (!supabaseUrl || !supabaseKey) {
      throw new Error('Supabase no está configurado (NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY).')
    }
    const supabase = createClient(supabaseUrl, supabaseKey)
    const cleanName = `${Date.now()}-${optimizedFileName.replace(/[^a-zA-Z0-9.-]/g, '_')}`
    const { error: uploadError } = await supabase.storage
      .from('media')
      .upload(cleanName, optimizedBuffer, {
        contentType: optimizedContentType,
        upsert: true
      })
    if (uploadError) {
      console.error('Supabase Storage upload failed:', uploadError)
      throw new Error(`No se pudo guardar el archivo en Supabase Storage: ${uploadError.message}`)
    }
    fileUrl = supabase.storage.from('media').getPublicUrl(cleanName).data?.publicUrl || ''
    if (!fileUrl) {
      throw new Error('No se pudo obtener el enlace público del archivo.')
    }

    return NextResponse.json({ url: fileUrl.trim() })
  } catch (err: any) {
    console.error('Error in upload-media API:', err)
    return NextResponse.json({ error: err.message || 'Error interno al subir el archivo.' }, { status: 500 })
  }
}
