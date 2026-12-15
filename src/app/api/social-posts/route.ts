import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { getSignedInUser } from '@/lib/serverAuth'
import { findAdminForUser } from '@/lib/adminPermissions'
import { getSocialTargets, publishSocialPost, type SocialMedia } from '@/lib/socialPublish'

export const dynamic = 'force-dynamic'

export const maxDuration = 300

const EDITABLE_STATUSES = ['draft', 'scheduled', 'failed']

function cleanPlatforms(raw: any): string[] {
  return Array.from(new Set((Array.isArray(raw) ? raw : []).filter((p: any) => p === 'facebook' || p === 'instagram')))
}

function cleanMedia(raw: any): SocialMedia[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((m: any) => m && typeof m.url === 'string' && /^https:\/\//.test(m.url) && (m.type === 'image' || m.type === 'video'))
    .slice(0, 10)
    .map((m: any) => ({ url: m.url, type: m.type, ...(m.name ? { name: String(m.name).slice(0, 200) } : {}) }))
}

async function currentAdminName(botId: string): Promise<string | null> {
  const user = await getSignedInUser()
  if (!user) return null
  const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
  return findAdminForUser(bot?.settings, user)?.name?.trim() || user.email || null
}

function validateForSending(platforms: string[], caption: string, media: SocialMedia[]): string | null {
  if (platforms.length === 0) return 'Elige al menos una red (Facebook o Instagram).'
  if (platforms.includes('instagram') && media.length === 0) return 'Instagram no permite publicaciones solo de texto: agrega al menos una foto o un video.'
  if (!caption.trim() && media.length === 0) return 'Escribe un texto o agrega una foto.'
  return null
}

export async function GET(request: Request) {
  const botId = new URL(request.url).searchParams.get('botId')
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  const [{ data: posts, error }, targets] = await Promise.all([
    supabaseAdmin.from('social_posts').select('*').eq('bot_id', botId).order('created_at', { ascending: false }).limit(100),
    getSocialTargets(botId!)
  ])
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({
    posts: posts || [],
    connected: {
      facebook: targets.facebook ? { name: targets.facebook.name || 'Página de Facebook' } : null,
      instagram: targets.instagram ? { username: targets.instagram.username || 'Instagram' } : null
    }
  })
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const botId = body?.botId
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError

  const action = body?.action === 'publish' ? 'publish' : body?.action === 'schedule' ? 'schedule' : 'draft'
  const platforms = cleanPlatforms(body?.platforms)
  const caption = String(body?.caption || '').slice(0, 5000)
  const media = cleanMedia(body?.media)
  if (action !== 'draft') {
    const invalid = validateForSending(platforms, caption, media)
    if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  }
  let scheduledAt: string | null = null
  if (action === 'schedule') {
    const when = new Date(String(body?.scheduledAt || ''))
    if (Number.isNaN(when.getTime())) return NextResponse.json({ error: 'Elige la fecha y hora para programarla.' }, { status: 400 })
    if (when.getTime() < Date.now() - 60_000) return NextResponse.json({ error: 'La fecha y hora ya pasaron.' }, { status: 400 })
    scheduledAt = when.toISOString()
  }

  const { data: post, error } = await supabaseAdmin.from('social_posts').insert({
    bot_id: botId,
    platforms,
    caption,
    media,
    status: action === 'schedule' ? 'scheduled' : 'draft',
    scheduled_at: scheduledAt,
    created_by: await currentAdminName(botId)
  }).select('*').single()
  if (error || !post) return NextResponse.json({ error: error?.message || 'No se pudo guardar.' }, { status: 500 })

  if (action === 'publish') {
    const result = await publishSocialPost(post.id)
    const { data: fresh } = await supabaseAdmin.from('social_posts').select('*').eq('id', post.id).maybeSingle()
    return NextResponse.json({ post: fresh || post, ...result })
  }
  return NextResponse.json({ post })
}

export async function PATCH(request: Request) {
  const body = await request.json().catch(() => null)
  const botId = body?.botId
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  const { data: existing } = await supabaseAdmin.from('social_posts').select('*').eq('id', body?.id).eq('bot_id', botId).maybeSingle()
  if (!existing) return NextResponse.json({ error: 'Publicación no encontrada.' }, { status: 404 })
  if (!EDITABLE_STATUSES.includes(existing.status)) return NextResponse.json({ error: 'Esta publicación ya no se puede editar.' }, { status: 409 })

  const platforms = body?.platforms !== undefined ? cleanPlatforms(body.platforms) : existing.platforms
  const caption = body?.caption !== undefined ? String(body.caption).slice(0, 5000) : existing.caption
  const media = body?.media !== undefined ? cleanMedia(body.media) : existing.media
  const patch: Record<string, any> = { platforms, caption, media, updated_at: new Date().toISOString() }
  if (body?.action === 'schedule') {
    const invalid = validateForSending(platforms, caption, media)
    if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
    const when = new Date(String(body?.scheduledAt || ''))
    if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() - 60_000) {
      return NextResponse.json({ error: 'Elige una fecha y hora futura.' }, { status: 400 })
    }
    patch.status = 'scheduled'
    patch.scheduled_at = when.toISOString()
  } else if (body?.action === 'draft') {
    patch.status = 'draft'
    patch.scheduled_at = null
  }
  const { data: post, error } = await supabaseAdmin.from('social_posts').update(patch).eq('id', existing.id).eq('status', existing.status).select('*').single()
  if (error || !post) return NextResponse.json({ error: error?.message || 'No se pudo guardar (cambió mientras tanto).' }, { status: 409 })
  return NextResponse.json({ post })
}

export async function DELETE(request: Request) {
  const params = new URL(request.url).searchParams
  const botId = params.get('botId')
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  const { data: existing } = await supabaseAdmin.from('social_posts').select('status').eq('id', params.get('id')).eq('bot_id', botId).maybeSingle()
  if (!existing) return NextResponse.json({ error: 'Publicación no encontrada.' }, { status: 404 })
  if (existing.status === 'publishing') return NextResponse.json({ error: 'Se está publicando en este momento — espera a que termine.' }, { status: 409 })
  await supabaseAdmin.from('social_posts').delete().eq('id', params.get('id')).eq('bot_id', botId)
  return NextResponse.json({ ok: true })
}
