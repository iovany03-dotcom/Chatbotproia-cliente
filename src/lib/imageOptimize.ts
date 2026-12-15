import sharp from 'sharp'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

const MAX_DIMENSION_PX = 1600
const AVATAR_MAX_DIMENSION_PX = 320
const JPEG_QUALITY = 78
const PNG_QUALITY = 85

export interface OptimizedImage {
  buffer: Buffer
  contentType: string
}

export async function optimizeImageIfPossible(
  buffer: ArrayBuffer | Buffer,
  contentType: string,
  maxDimension: number = MAX_DIMENSION_PX
): Promise<OptimizedImage> {
  const input = Buffer.isBuffer(buffer) ? Buffer.from(buffer) : Buffer.from(buffer)
  const original: OptimizedImage = { buffer: input, contentType }

  if (!contentType.startsWith('image/') || contentType === 'image/svg+xml' || contentType === 'image/gif') {
    return original
  }

  try {
    const img = sharp(input).rotate()
    const metadata = await img.metadata()
    const hasAlpha = metadata.hasAlpha === true

    const resized = img.resize({
      width: maxDimension,
      height: maxDimension,
      fit: 'inside',
      withoutEnlargement: true
    })

    const optimizedBuffer = hasAlpha
      ? await resized.png({ compressionLevel: 9, quality: PNG_QUALITY }).toBuffer()
      : await resized.jpeg({ quality: JPEG_QUALITY, mozjpeg: true }).toBuffer()
    const optimizedContentType = hasAlpha ? 'image/png' : 'image/jpeg'

    const inputIsWebp = contentType === 'image/webp'
    if (inputIsWebp || optimizedBuffer.length < input.length) {
      return { buffer: optimizedBuffer, contentType: optimizedContentType }
    }
    return original
  } catch (err) {
    console.error('IMAGE_OPTIMIZE: Falling back to the original image (sharp failed):', err)
    return original
  }
}

export function optimizeAvatar(buffer: ArrayBuffer | Buffer, contentType: string): Promise<OptimizedImage> {
  return optimizeImageIfPossible(buffer, contentType, AVATAR_MAX_DIMENSION_PX)
}

export function extensionForContentType(contentType: string): string {
  return contentType.split('/')[1]?.split(';')[0] || 'jpg'
}

export async function rehostImageUrl(url: string, baseName: string): Promise<string | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const buffer = await res.arrayBuffer()
    const rawContentType = res.headers.get('content-type') || 'image/jpeg'
    const { buffer: optimizedBuffer, contentType } = await optimizeImageIfPossible(buffer, rawContentType)
    const ext = extensionForContentType(contentType)

    const { error } = await supabaseAdmin.storage.from('media').upload(`${baseName}.${ext}`, optimizedBuffer, {
      contentType,
      upsert: true
    })
    if (error) {
      console.error('IMAGE_OPTIMIZE: Failed to rehost external image:', error)
      return null
    }
    const { data } = supabaseAdmin.storage.from('media').getPublicUrl(`${baseName}.${ext}`)
    return data?.publicUrl || null
  } catch (err) {
    console.error('IMAGE_OPTIMIZE: Exception rehosting external image:', err)
    return null
  }
}
