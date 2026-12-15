import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { APP_BASE_URL } from '@/lib/appConfig'
import { getSignedInUser, isUserBotAdmin } from '@/lib/serverAuth'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const code = searchParams.get('code')
  const botId = searchParams.get('state') || ''
  const oauthError = searchParams.get('error')

  if (oauthError) {
    return NextResponse.redirect(`${APP_BASE_URL}/tools?calendar_error=${encodeURIComponent(oauthError)}`)
  }
  if (!code) {
    return NextResponse.redirect(`${APP_BASE_URL}/tools?calendar_error=${encodeURIComponent('No se recibió el código de autorización.')}`)
  }

  const user = await getSignedInUser()
  const allowed = user && botId && await isUserBotAdmin(botId, user)
  if (!allowed) {
    return NextResponse.redirect(`${APP_BASE_URL}/tools?calendar_error=${encodeURIComponent('No tienes permiso para conectar Google Calendar en este bot.')}`)
  }

  try {
    const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID
    const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET
    if (!clientId || !clientSecret) {
      throw new Error('GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET no están configurados.')
    }
    const redirectUri = `${APP_BASE_URL}/api/google-calendar/callback`

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      })
    })
    const tokenData = await tokenRes.json()
    if (!tokenRes.ok) throw new Error(tokenData.error_description || tokenData.error || 'No se pudo intercambiar el código por un token.')

    const { access_token, refresh_token, expires_in } = tokenData
    if (!refresh_token) {
      throw new Error('Google no devolvió un refresh_token. Revoca el acceso de la app en https://myaccount.google.com/permissions e inténtalo de nuevo.')
    }

    const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${access_token}` }
    })
    const userInfo = await userInfoRes.json()
    const email = userInfo.email || 'cuenta desconocida'

    const expiresAt = new Date(Date.now() + (expires_in || 3600) * 1000).toISOString()

    const { error: dbError } = await supabaseAdmin
      .from('google_calendar_connections')
      .upsert(
        {
          bot_id: botId || null,
          email,
          calendar_id: 'primary',
          access_token,
          refresh_token,
          expires_at: expiresAt
        },
        { onConflict: 'bot_id,email' }
      )
    if (dbError) throw new Error(dbError.message)

    return NextResponse.redirect(`${APP_BASE_URL}/tools?calendar_connected=1`)
  } catch (err: any) {
    return NextResponse.redirect(`${APP_BASE_URL}/tools?calendar_error=${encodeURIComponent(err.message || 'Error desconocido')}`)
  }
}
