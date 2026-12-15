import { NextResponse } from 'next/server'
import twilio from 'twilio'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { getTwilioClient, sanitizeAdminIdentity, type VoiceChannelCredentials } from '@/lib/twilioClient'

export async function POST(request: Request) {
  try {
    const { botId, callSid, toAdminId } = await request.json()
    if (!botId || !callSid || !toAdminId) {
      return NextResponse.json({ error: 'Faltan datos: botId, callSid, toAdminId.' }, { status: 400 })
    }

    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { data: channel } = await supabaseAdmin.from('channels').select('*').eq('type', 'voice').eq('bot_id', botId).maybeSingle()
    if (!channel?.credentials) {
      return NextResponse.json({ error: 'Este bot no tiene un canal de Llamadas conectado.' }, { status: 409 })
    }

    const client = getTwilioClient(channel.credentials as VoiceChannelCredentials)
    const twiml = new twilio.twiml.VoiceResponse()
    twiml.dial().client(sanitizeAdminIdentity(toAdminId))

    await client.calls(callSid).update({ twiml: twiml.toString() })

    return NextResponse.json({ ok: true })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'No se pudo transferir la llamada.' }, { status: 500 })
  }
}
