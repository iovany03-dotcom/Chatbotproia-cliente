import { randomBytes } from 'crypto'
import { NextResponse } from 'next/server'
import { APP_BASE_URL } from '@/lib/appConfig'
import { requireBotAccess } from '@/lib/internalAuth'
import { createInstagramOAuthState, resolveInstagramAppId, resolveInstagramAppSecret } from '@/lib/instagramOAuth'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const botId = String(searchParams.get('botId') || '').trim()
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError

  const { data: bot, error } = await supabaseAdmin
    .from('bots')
    .select('id, settings')
    .eq('id', botId)
    .maybeSingle()
  if (error || !bot) {
    return NextResponse.json({ error: 'No se encontró el bot que se va a conectar.' }, { status: 404 })
  }

  const appId = resolveInstagramAppId(bot.settings)
  if (!appId || !resolveInstagramAppSecret(bot.settings)) {
    return NextResponse.json({
      error: 'Configura el Instagram App ID y el Instagram App Secret en Super Administrador. No uses el App ID general de Facebook.'
    }, { status: 500 })
  }

  const redirectUri = `${APP_BASE_URL}/api/meta/instagram/callback`
  const state = createInstagramOAuthState(botId, randomBytes(18).toString('hex'))
  const authorizeUrl = new URL('https://www.instagram.com/oauth/authorize')
  authorizeUrl.searchParams.set('client_id', appId)
  authorizeUrl.searchParams.set('redirect_uri', redirectUri)
  authorizeUrl.searchParams.set('response_type', 'code')
  authorizeUrl.searchParams.set('scope', 'instagram_business_basic,instagram_business_manage_messages')
  authorizeUrl.searchParams.set('enable_fb_login', '0')
  authorizeUrl.searchParams.set('force_authentication', '1')
  authorizeUrl.searchParams.set('state', state)

  return NextResponse.json({ url: authorizeUrl.toString() })
}
