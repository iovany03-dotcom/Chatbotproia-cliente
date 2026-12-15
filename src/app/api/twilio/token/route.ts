import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getSignedInUser } from '@/lib/serverAuth'
import { findAdminForUser } from '@/lib/adminPermissions'
import { buildVoiceAccessToken, sanitizeAdminIdentity, type VoiceChannelCredentials } from '@/lib/twilioClient'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const botId = searchParams.get('botId')
    if (!botId) return NextResponse.json({ error: 'Falta botId.' }, { status: 400 })

    const user = await getSignedInUser()
    if (!user) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })

    const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
    if (!bot) return NextResponse.json({ error: 'Bot no encontrado.' }, { status: 404 })

    const admin = findAdminForUser(bot.settings, user)
    if (!admin) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    if (!admin.id) return NextResponse.json({ error: 'Este administrador no tiene un id asignado — vuelve a guardarlo en Ajustes → Administradores.' }, { status: 409 })

    const { data: channel } = await supabaseAdmin.from('channels').select('credentials').eq('type', 'voice').eq('bot_id', botId).maybeSingle()
    if (!channel?.credentials) return NextResponse.json({ error: 'Este bot no tiene un canal de Llamadas conectado.' }, { status: 409 })

    const identity = sanitizeAdminIdentity(admin.id)
    const token = buildVoiceAccessToken(channel.credentials as VoiceChannelCredentials, identity)
    return NextResponse.json({ token, identity })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'No se pudo generar el token de voz.' }, { status: 500 })
  }
}
