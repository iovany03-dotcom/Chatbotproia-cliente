import sharp from 'sharp'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { fetchGraphApiWithRetry } from '@/lib/channelDelivery'

export type SocialPlatform = 'facebook' | 'instagram'
export type SocialMedia = { url: string; type: 'image' | 'video'; name?: string }
export type PlatformResult = { ok: boolean; id?: string; permalink?: string; error?: string; at?: string }

const FB_GRAPH = 'https://graph.facebook.com/v25.0'
const IG_GRAPH = 'https://graph.instagram.com/v25.0'
const IG_CAROUSEL_MAX = 10
const IG_CAPTION_MAX = 2200

type FacebookTarget = { pageId: string; token: string; name?: string }
type InstagramTarget = { igId: string; token: string; base: string; username?: string }

export async function getSocialTargets(botId: string): Promise<{ facebook: FacebookTarget | null; instagram: InstagramTarget | null }> {
  const { data: channels } = await supabaseAdmin
    .from('channels')
    .select('type, credentials')
    .eq('bot_id', botId)
    .in('type', ['facebook', 'instagram'])
  const fbCreds: any = channels?.find((c: any) => c.type === 'facebook')?.credentials || null
  const igCreds: any = channels?.find((c: any) => c.type === 'instagram')?.credentials || null

  const facebook = fbCreds?.connectedFacebookPageId && fbCreds?.connectedFacebookPageToken
    ? { pageId: String(fbCreds.connectedFacebookPageId), token: String(fbCreds.connectedFacebookPageToken), name: fbCreds.connectedFacebookPageName }
    : null

  let instagram: InstagramTarget | null = null
  if (igCreds?.connectedInstagramId) {
    const instagramLogin = igCreds.instagramAuthMode === 'instagram_login'
    const token = igCreds.connectedInstagramToken || igCreds.connectedFacebookPageToken || fbCreds?.connectedFacebookPageToken
    if (token) {
      instagram = {
        igId: String(igCreds.connectedInstagramId),
        token: String(token),
        base: instagramLogin ? IG_GRAPH : FB_GRAPH,
        username: igCreds.connectedInstagramUsername
      }
    }
  }
  return { facebook, instagram }
}

async function graphPost(url: string, params: Record<string, string>): Promise<any> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString()
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data?.error) throw new Error(data?.error?.error_user_msg || data?.error?.message || `Error ${res.status} de Meta`)
  return data
}

async function graphGet(url: string): Promise<any> {
  const res = await fetchGraphApiWithRetry(url, { method: 'GET' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data?.error) throw new Error(data?.error?.message || `Error ${res.status} de Meta`)
  return data
}

async function ensureJpegUrl(url: string): Promise<string> {
  if (/\.jpe?g($|[?#])/i.test(url)) return url
  const res = await fetch(url)
  if (!res.ok) throw new Error(`No se pudo descargar la imagen (${res.status}).`)
  const contentType = res.headers.get('content-type') || ''
  const buffer = Buffer.from(await res.arrayBuffer())
  if (contentType.includes('jpeg') || contentType.includes('jpg')) return url
  const jpeg = await sharp(buffer).rotate().flatten({ background: '#ffffff' }).jpeg({ quality: 88 }).toBuffer()
  const fileName = `social-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`
  const { error } = await supabaseAdmin.storage.from('media').upload(fileName, jpeg, { contentType: 'image/jpeg', upsert: true })
  if (error) throw new Error(`No se pudo convertir la imagen a JPG: ${error.message}`)
  return supabaseAdmin.storage.from('media').getPublicUrl(fileName).data.publicUrl
}

async function publishToFacebook(target: FacebookTarget, caption: string, media: SocialMedia[]): Promise<PlatformResult> {
  const base = `${FB_GRAPH}/${target.pageId}`
  const token = target.token
  let postId: string
  const images = media.filter(m => m.type === 'image')
  const video = media.find(m => m.type === 'video')
  if (video) {

    const data = await graphPost(`${base}/videos`, { file_url: video.url, description: caption, access_token: token })
    postId = data.id
  } else if (images.length === 1) {
    const data = await graphPost(`${base}/photos`, { url: images[0].url, message: caption, access_token: token })
    postId = data.post_id || data.id
  } else if (images.length > 1) {
    const ids: string[] = []
    for (const img of images) {
      const data = await graphPost(`${base}/photos`, { url: img.url, published: 'false', access_token: token })
      ids.push(data.id)
    }
    const params: Record<string, string> = { message: caption, access_token: token }
    ids.forEach((id, i) => { params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }) })
    const data = await graphPost(`${base}/feed`, params)
    postId = data.id
  } else {
    if (!caption.trim()) throw new Error('La publicación no tiene texto ni fotos.')
    const data = await graphPost(`${base}/feed`, { message: caption, access_token: token })
    postId = data.id
  }
  let permalink: string | undefined
  try {
    const info = await graphGet(`${FB_GRAPH}/${postId}?fields=permalink_url&access_token=${encodeURIComponent(token)}`)
    permalink = info.permalink_url
  } catch {}
  return { ok: true, id: postId, permalink }
}

async function waitForIgContainer(target: InstagramTarget, containerId: string): Promise<void> {
  for (let i = 0; i < 30; i++) {
    const info = await graphGet(`${target.base}/${containerId}?fields=status_code,status&access_token=${encodeURIComponent(target.token)}`)
    if (info.status_code === 'FINISHED') return
    if (info.status_code === 'ERROR' || info.status_code === 'EXPIRED') {
      throw new Error(`Instagram no pudo procesar el archivo${info.status ? `: ${info.status}` : ''}.`)
    }
    await new Promise(resolve => setTimeout(resolve, 5000))
  }
  throw new Error('Instagram tardó demasiado en procesar el video — vuelve a intentarlo en unos minutos.')
}

async function createIgContainer(target: InstagramTarget, item: SocialMedia, extra: Record<string, string>): Promise<string> {
  const params: Record<string, string> = { ...extra, access_token: target.token }
  if (item.type === 'video') {
    params.media_type = extra.is_carousel_item ? 'VIDEO' : 'REELS'
    params.video_url = item.url
  } else {
    params.image_url = await ensureJpegUrl(item.url)
  }
  const data = await graphPost(`${target.base}/${target.igId}/media`, params)
  return data.id
}

async function publishToInstagram(target: InstagramTarget, caption: string, media: SocialMedia[]): Promise<PlatformResult> {
  if (media.length === 0) throw new Error('Instagram no permite publicaciones solo de texto: agrega al menos una foto o un video.')
  const igCaption = caption.slice(0, IG_CAPTION_MAX)
  let containerId: string
  if (media.length === 1) {
    containerId = await createIgContainer(target, media[0], { caption: igCaption })
    if (media[0].type === 'video') await waitForIgContainer(target, containerId)
  } else {
    const children: string[] = []
    for (const item of media.slice(0, IG_CAROUSEL_MAX)) {
      const childId = await createIgContainer(target, item, { is_carousel_item: 'true' })
      if (item.type === 'video') await waitForIgContainer(target, childId)
      children.push(childId)
    }
    containerId = (await graphPost(`${target.base}/${target.igId}/media`, {
      media_type: 'CAROUSEL',
      children: children.join(','),
      caption: igCaption,
      access_token: target.token
    })).id
  }
  const published = await graphPost(`${target.base}/${target.igId}/media_publish`, { creation_id: containerId, access_token: target.token })
  let permalink: string | undefined
  try {
    const info = await graphGet(`${target.base}/${published.id}?fields=permalink&access_token=${encodeURIComponent(target.token)}`)
    permalink = info.permalink
  } catch {}
  return { ok: true, id: published.id, permalink }
}

export async function publishSocialPost(postId: string): Promise<{ ok: boolean; status: string; results: Record<string, PlatformResult>; error?: string }> {
  const { data: post } = await supabaseAdmin.from('social_posts').select('*').eq('id', postId).maybeSingle()
  if (!post) return { ok: false, status: 'missing', results: {}, error: 'Publicación no encontrada.' }
  if (!['draft', 'scheduled', 'failed', 'partial'].includes(post.status)) {
    return { ok: false, status: post.status, results: post.results || {}, error: post.status === 'publishing' ? 'Ya se está publicando.' : 'Esta publicación ya se publicó.' }
  }
  const { data: claimed } = await supabaseAdmin
    .from('social_posts')
    .update({ status: 'publishing', updated_at: new Date().toISOString() })
    .eq('id', postId)
    .eq('status', post.status)
    .select('id')
  if (!claimed || claimed.length === 0) return { ok: false, status: 'publishing', results: post.results || {}, error: 'Ya se está publicando.' }

  const previous: Record<string, PlatformResult> = post.results || {}
  const results: Record<string, PlatformResult> = { ...previous }
  const platforms: SocialPlatform[] = (Array.isArray(post.platforms) ? post.platforms : []).filter((p: string) => p === 'facebook' || p === 'instagram')
  const media: SocialMedia[] = (Array.isArray(post.media) ? post.media : []).filter((m: any) => m?.url && (m.type === 'image' || m.type === 'video'))
  const caption = String(post.caption || '')
  const targets = await getSocialTargets(post.bot_id)

  for (const platform of platforms) {
    if (previous[platform]?.ok) continue
    try {
      if (platform === 'facebook') {
        if (!targets.facebook) throw new Error('Este negocio no tiene una página de Facebook conectada (Canales).')
        results.facebook = { ...(await publishToFacebook(targets.facebook, caption, media)), at: new Date().toISOString() }
      } else {
        if (!targets.instagram) throw new Error('Este negocio no tiene una cuenta de Instagram conectada (Canales).')
        results.instagram = { ...(await publishToInstagram(targets.instagram, caption, media)), at: new Date().toISOString() }
      }
    } catch (err: any) {
      results[platform] = { ok: false, error: String(err?.message || err), at: new Date().toISOString() }
    }
  }

  const okCount = platforms.filter(p => results[p]?.ok).length
  const status = okCount === platforms.length ? 'published' : okCount > 0 ? 'partial' : 'failed'
  await supabaseAdmin.from('social_posts').update({
    status,
    results,
    ...(okCount > 0 ? { published_at: new Date().toISOString() } : {}),
    updated_at: new Date().toISOString()
  }).eq('id', postId)
  return { ok: status === 'published', status, results }
}
