import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { decrypt } from '@/lib/crypto'
import type { VoiceChannelCredentials } from '@/lib/twilioClient'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: Promise<{ callId: string }> }) {
  const { callId } = await params

  const { data: call } = await supabaseAdmin.from('calls').select('bot_id, recording_url').eq('id', callId).maybeSingle()
  if (!call?.recording_url) {
    return NextResponse.json({ error: 'Esta llamada no tiene grabación.' }, { status: 404 })
  }

  const authError = await requireBotAccess(request, call.bot_id)
  if (authError) return authError

  const { data: channel } = await supabaseAdmin.from('channels').select('credentials').eq('type', 'voice').eq('bot_id', call.bot_id).maybeSingle()
  if (!channel?.credentials) {
    return NextResponse.json({ error: 'Este bot ya no tiene un canal de Llamadas conectado.' }, { status: 409 })
  }
  const creds = channel.credentials as VoiceChannelCredentials
  const authToken = decrypt(creds.authTokenEncrypted)

  const audioUrl = call.recording_url.endsWith('.mp3') ? call.recording_url : `${call.recording_url}.mp3`

  try {
    const twilioRes = await fetch(audioUrl, {
      headers: { Authorization: `Basic ${Buffer.from(`${creds.accountSid}:${authToken}`).toString('base64')}` }
    })
    if (!twilioRes.ok || !twilioRes.body) {
      return NextResponse.json({ error: 'No se pudo descargar la grabación desde Twilio.' }, { status: 502 })
    }
    return new NextResponse(twilioRes.body, {
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'private, max-age=3600'
      }
    })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'No se pudo descargar la grabación.' }, { status: 502 })
  }
}
