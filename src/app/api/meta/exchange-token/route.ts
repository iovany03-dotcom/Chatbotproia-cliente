import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const { userToken, channel, botId } = await request.json()
    if (!userToken) {
      return NextResponse.json({ error: 'Falta userToken.' }, { status: 400 })
    }

    let appId = process.env.NEXT_PUBLIC_FACEBOOK_APP_ID || ''
    let appSecret = process.env.FACEBOOK_APP_SECRET

    if (channel === 'whatsapp' && botId) {
      const authError = await requireBotAccess(request, botId)
      if (authError) return authError
      const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
      const whatsappAppId = String(bot?.settings?.whatsappMetaAppId || '').trim()
      const whatsappAppSecret = String(bot?.settings?.whatsappMetaAppSecret || '').trim()
      if (whatsappAppId && whatsappAppSecret) {
        appId = whatsappAppId
        appSecret = whatsappAppSecret
      }
    }

    if (!appSecret) {
      console.warn('META_EXCHANGE: FACEBOOK_APP_SECRET no configurado — se devuelve el token de corta duración sin intercambiar.')
      return NextResponse.json({ accessToken: userToken, exchanged: false })
    }

    const url = `https://graph.facebook.com/v18.0/oauth/access_token?${new URLSearchParams({
      grant_type: 'fb_exchange_token',
      client_id: appId,
      client_secret: appSecret,
      fb_exchange_token: userToken
    })}`

    const res = await fetch(url)
    const data = await res.json()
    if (!res.ok || !data.access_token) {
      console.error('META_EXCHANGE: Falló el intercambio de token:', data.error?.message || data)

      return NextResponse.json({ accessToken: userToken, exchanged: false, error: data.error?.message })
    }

    return NextResponse.json({ accessToken: data.access_token, exchanged: true, expiresIn: data.expires_in })
  } catch (err: any) {
    console.error('META_EXCHANGE: Error:', err.message || err)
    return NextResponse.json({ error: err.message || 'Error desconocido' }, { status: 500 })
  }
}
