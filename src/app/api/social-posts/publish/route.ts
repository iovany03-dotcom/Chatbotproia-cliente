import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { publishSocialPost } from '@/lib/socialPublish'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const botId = body?.botId
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  const { data: existing } = await supabaseAdmin.from('social_posts').select('id, platforms, media, caption').eq('id', body?.id).eq('bot_id', botId).maybeSingle()
  if (!existing) return NextResponse.json({ error: 'Publicación no encontrada.' }, { status: 404 })
  const platforms: string[] = Array.isArray(existing.platforms) ? existing.platforms : []
  if (platforms.length === 0) return NextResponse.json({ error: 'Elige al menos una red (Facebook o Instagram).' }, { status: 400 })
  if (platforms.includes('instagram') && !(Array.isArray(existing.media) && existing.media.length > 0)) {
    return NextResponse.json({ error: 'Instagram no permite publicaciones solo de texto: agrega al menos una foto o un video.' }, { status: 400 })
  }
  const result = await publishSocialPost(existing.id)
  const { data: post } = await supabaseAdmin.from('social_posts').select('*').eq('id', existing.id).maybeSingle()
  return NextResponse.json({ post, ...result }, { status: result.error && result.status !== 'failed' && result.status !== 'partial' ? 409 : 200 })
}
