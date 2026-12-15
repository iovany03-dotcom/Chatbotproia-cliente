import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const { code, botId } = await request.json()
    if (!code || !botId) {
      return NextResponse.json({ error: 'Faltan datos: code y botId.' }, { status: 400 })
    }

    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
    const appId = String(bot?.settings?.whatsappMetaAppId || '').trim() || process.env.NEXT_PUBLIC_FACEBOOK_APP_ID || ''
    const appSecret = String(bot?.settings?.whatsappMetaAppSecret || '').trim() || process.env.FACEBOOK_APP_SECRET

    if (!appSecret) {
      return NextResponse.json({ error: 'Este bot no tiene configurado el App Secret de Meta para WhatsApp.' }, { status: 409 })
    }

    const url = `https://graph.facebook.com/v23.0/oauth/access_token?${new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      code
    })}`

    const res = await fetch(url)
    const data = await res.json()
    if (!res.ok || !data.access_token) {
      console.error('META_EXCHANGE_CODE: Falló el canje del code:', data.error?.message || data)
      return NextResponse.json({ error: data.error?.message || 'Meta rechazó el código de autorización.' }, { status: 400 })
    }

    return NextResponse.json({ accessToken: data.access_token })
  } catch (err: any) {
    console.error('META_EXCHANGE_CODE: Error:', err.message || err)
    return NextResponse.json({ error: err.message || 'Error desconocido' }, { status: 500 })
  }
}
