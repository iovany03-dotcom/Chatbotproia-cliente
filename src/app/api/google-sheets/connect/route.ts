import { NextResponse } from 'next/server'
import { APP_BASE_URL } from '@/lib/appConfig'
import { getSignedInUser, isUserBotAdmin } from '@/lib/serverAuth'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const botId = searchParams.get('botId') || ''

  const user = await getSignedInUser()
  const allowed = user && botId && await isUserBotAdmin(botId, user)
  if (!allowed) {
    return NextResponse.redirect(`${APP_BASE_URL}/settings?sheets_error=${encodeURIComponent('No tienes permiso para conectar Google Sheets en este bot.')}`)
  }

  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID

  if (!clientId) {
    return NextResponse.redirect(`${APP_BASE_URL}/settings?sheets_error=${encodeURIComponent('GOOGLE_OAUTH_CLIENT_ID no está configurado.')}`)
  }

  const redirectUri = `${APP_BASE_URL}/api/google-sheets/callback`
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    scope: 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/userinfo.email',
    state: botId
  })

  return NextResponse.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`)
}
