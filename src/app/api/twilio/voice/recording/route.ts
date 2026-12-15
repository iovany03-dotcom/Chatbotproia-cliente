import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { validateTwilioSignature, type VoiceChannelCredentials } from '@/lib/twilioClient'
import { decrypt } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

async function parseTwilioForm(request: Request): Promise<Record<string, string>> {
  const form = await request.formData()
  const params: Record<string, string> = {}
  for (const [key, value] of form.entries()) params[key] = String(value)
  return params
}

export async function POST(request: Request) {
  const url = new URL(request.url)
  const botId = url.searchParams.get('botId')
  const params = await parseTwilioForm(request)
  const signature = request.headers.get('x-twilio-signature')

  if (!botId) return NextResponse.json({ ok: true })

  const { data: channel } = await supabaseAdmin.from('channels').select('credentials').eq('type', 'voice').eq('bot_id', botId).maybeSingle()
  if (!channel?.credentials) return NextResponse.json({ ok: true })
  const creds = channel.credentials as VoiceChannelCredentials
  const authToken = decrypt(creds.authTokenEncrypted)

  if (!validateTwilioSignature(authToken, request.url, params, signature)) {
    return NextResponse.json({ error: 'Firma inválida.' }, { status: 403 })
  }

  if (params.RecordingStatus !== 'completed') return NextResponse.json({ ok: true })

  const callSid = params.CallSid
  const recordingSid = params.RecordingSid
  const recordingUrl = params.RecordingUrl
  const recordingDuration = params.RecordingDuration ? Number(params.RecordingDuration) : null

  try {
    await supabaseAdmin.from('calls').update({
      recording_sid: recordingSid,
      recording_url: recordingUrl,
      recording_duration_seconds: recordingDuration
    }).eq('twilio_call_sid', callSid)
  } catch (err) {
    console.error('TWILIO_RECORDING: Error guardando la grabación:', err)
  }

  return NextResponse.json({ ok: true })
}
