import { NextResponse } from 'next/server'
import { APP_BASE_URL } from '@/lib/appConfig'
import { requireBotAccess } from '@/lib/internalAuth'
import { resolveInstagramAppId, resolveInstagramAppSecret, verifyInstagramOAuthState } from '@/lib/instagramOAuth'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { patchBotSettings } from '@/lib/botSettingsWrite'

export const dynamic = 'force-dynamic'

function settingsRedirect(params: Record<string, string>) {
  const url = new URL('/settings', APP_BASE_URL)
  url.searchParams.set('tab', 'canales')
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value))
  return NextResponse.redirect(url)
}

async function readJson(response: Response): Promise<any> {
  return response.json().catch(() => null)
}

type InstagramProfile = {
  id?: string | number
  user_id?: string | number
  username?: string
  name?: string
  profile_picture_url?: string
}

async function readOwnInstagramProfile(accessToken: string, tokenUserId: string): Promise<InstagramProfile> {

  const targets = ['me', tokenUserId].filter((value, index, values) => value && values.indexOf(value) === index)
  const fieldSets = [
    'id,user_id,username,name,profile_picture_url',
    'id,user_id,username,name',
    'id,username,name'
  ]
  let providerMessage = ''

  for (const target of targets) {
    for (const fields of fieldSets) {
      const profileUrl = new URL(`https://graph.instagram.com/v25.0/${encodeURIComponent(target)}`)
      profileUrl.searchParams.set('fields', fields)
      profileUrl.searchParams.set('access_token', accessToken)
      const response = await fetch(profileUrl, { cache: 'no-store' })
      const data = await readJson(response)
      if (response.ok && data?.id) return data as InstagramProfile
      providerMessage = String(data?.error?.message || providerMessage)
    }
  }

  if (/unsupported get request|does not exist|missing permissions/i.test(providerMessage)) {
    throw new Error('La cuenta autorizada no es una cuenta profesional de Instagram disponible para esta app. Cierra sesión de Instagram e ingresa con la cuenta Business o Creator del negocio.')
  }
  throw new Error(providerMessage || 'No se pudo leer el perfil profesional de Instagram.')
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const state = verifyInstagramOAuthState(String(searchParams.get('state') || ''))
  if (!state) return settingsRedirect({ instagram_error: 'La autorización expiró o no es válida.' })

  const authError = await requireBotAccess(request, state.botId)
  if (authError) return settingsRedirect({ instagram_error: 'Inicia sesión nuevamente y vuelve a conectar Instagram.' })

  const providerError = searchParams.get('error_description') || searchParams.get('error')
  if (providerError) return settingsRedirect({ instagram_error: providerError })

  const code = String(searchParams.get('code') || '').replace(/#_$/, '').trim()
  if (!code) return settingsRedirect({ instagram_error: 'Instagram no devolvió el código de autorización.' })

  try {
    const { data: bot, error: botError } = await supabaseAdmin
      .from('bots')
      .select('id, settings')
      .eq('id', state.botId)
      .maybeSingle()
    if (botError || !bot) throw new Error('No se encontró el bot que se va a conectar.')

    const appId = resolveInstagramAppId(bot.settings)
    const appSecret = resolveInstagramAppSecret(bot.settings)
    if (!appId || !appSecret) throw new Error('Falta configurar el Instagram App ID o el Instagram App Secret en Super Administrador.')

    const redirectUri = `${APP_BASE_URL}/api/meta/instagram/callback`
    const tokenBody = new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      code
    })
    const shortTokenResponse = await fetch('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenBody,
      cache: 'no-store'
    })
    const shortTokenData = await readJson(shortTokenResponse)
    if (!shortTokenResponse.ok || !shortTokenData?.access_token) {
      throw new Error(shortTokenData?.error_message || shortTokenData?.error?.message || 'Instagram rechazó el intercambio del código.')
    }

    const longTokenUrl = new URL('https://graph.instagram.com/access_token')
    longTokenUrl.searchParams.set('grant_type', 'ig_exchange_token')
    longTokenUrl.searchParams.set('client_secret', appSecret)
    longTokenUrl.searchParams.set('access_token', shortTokenData.access_token)
    const longTokenResponse = await fetch(longTokenUrl, { cache: 'no-store' })
    const longTokenData = await readJson(longTokenResponse)
    const accessToken = String(longTokenData?.access_token || shortTokenData.access_token)
    const expiresIn = Number(longTokenData?.expires_in || 0)
    if (!longTokenResponse.ok && !accessToken) {
      throw new Error(longTokenData?.error?.message || 'No se pudo crear el token de larga duración de Instagram.')
    }

    const tokenUserId = String(shortTokenData.user_id || longTokenData?.user_id || '')
    const profileData = await readOwnInstagramProfile(accessToken, tokenUserId)

    const instagramId = String(profileData?.user_id || profileData?.id || tokenUserId || '')
    if (!instagramId) throw new Error('Instagram no devolvió el identificador de la cuenta profesional.')
    const username = String(profileData?.username || '').replace(/^@/, '')
    const profileName = String(profileData?.name || (username ? `@${username}` : 'Instagram'))

    const subscribeUrl = new URL(`https://graph.instagram.com/v25.0/${encodeURIComponent(instagramId)}/subscribed_apps`)
    subscribeUrl.searchParams.set('subscribed_fields', 'messages,messaging_postbacks,messaging_seen,message_reactions')
    subscribeUrl.searchParams.set('access_token', accessToken)
    const subscriptionResponse = await fetch(subscribeUrl, { method: 'POST', cache: 'no-store' })
    const subscriptionData = await readJson(subscriptionResponse)
    if (!subscriptionResponse.ok || subscriptionData?.success !== true) {
      throw new Error(subscriptionData?.error?.message || 'Meta no permitió suscribir la cuenta de Instagram al webhook.')
    }

    const credentials = {
      connectedInstagramProfileName: profileName,
      connectedInstagramUsername: username,
      connectedInstagramProfilePicture: profileData?.profile_picture_url || '',
      connectedInstagramId: instagramId,
      connectedInstagramPageId: instagramId,
      connectedInstagramToken: accessToken,
      instagramAuthMode: 'instagram_login',
      instagramTokenExpiresAt: expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000).toISOString() : null
    }

    const { data: existingChannels, error: channelReadError } = await supabaseAdmin
      .from('channels')
      .select('id, credentials')
      .eq('type', 'instagram')
      .eq('bot_id', state.botId)
      .order('created_at', { ascending: true })
    if (channelReadError) throw channelReadError

    const existing = existingChannels?.find((channel: any) =>
      String(channel.credentials?.connectedInstagramId || '') === instagramId
    ) || existingChannels?.[0]
    if (existing) {
      const { error } = await supabaseAdmin
        .from('channels')
        .update({
          name: profileName,
          credentials: { ...(existing.credentials || {}), ...credentials, webhookInstagramId: instagramId }
        })
        .eq('id', existing.id)
      if (error) throw error
    } else {
      const { error } = await supabaseAdmin.from('channels').insert({
        type: 'instagram',
        name: profileName,
        bot_id: state.botId,
        credentials: { ...credentials, webhookInstagramId: instagramId }
      })
      if (error) throw error
    }

    const saved = await patchBotSettings(state.botId, fresh => ({
      ...credentials,
      activeChannels: { ...(fresh.activeChannels || {}), instagram: true }
    }))
    if (!saved.ok) throw new Error(saved.error)

    return settingsRedirect({ instagram_connected: '1', acc: state.botId })
  } catch (error) {
    console.error('INSTAGRAM_OAUTH_CALLBACK:', error)
    return settingsRedirect({
      instagram_error: error instanceof Error ? error.message : 'No se pudo conectar Instagram.'
    })
  }
}
