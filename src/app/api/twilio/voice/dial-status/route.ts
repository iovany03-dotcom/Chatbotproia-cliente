import { NextResponse } from 'next/server'
import twilio from 'twilio'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { validateTwilioSignature, getTwilioClient, adminIdFromIdentity, type VoiceChannelCredentials } from '@/lib/twilioClient'
import { decrypt } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

async function parseTwilioForm(request: Request): Promise<Record<string, string>> {
  const form = await request.formData()
  const params: Record<string, string> = {}
  for (const [key, value] of form.entries()) params[key] = String(value)
  return params
}

function xmlResponse(twiml: any) {
  return new NextResponse(twiml.toString(), { headers: { 'Content-Type': 'text/xml' } })
}

export async function POST(request: Request) {
  const url = new URL(request.url)
  const botId = url.searchParams.get('botId')
  const params = await parseTwilioForm(request)
  const signature = request.headers.get('x-twilio-signature')
  const twiml = new twilio.twiml.VoiceResponse()

  if (!botId) return xmlResponse(twiml)

  const { data: channel } = await supabaseAdmin.from('channels').select('credentials').eq('type', 'voice').eq('bot_id', botId).maybeSingle()
  if (!channel?.credentials) return xmlResponse(twiml)
  const creds = channel.credentials as VoiceChannelCredentials
  const authToken = decrypt(creds.authTokenEncrypted)

  if (!validateTwilioSignature(authToken, request.url, params, signature)) {
    return NextResponse.json({ error: 'Firma inválida.' }, { status: 403 })
  }

  const callSid = params.CallSid
  const dialCallStatus = params.DialCallStatus || ''
  const dialCallSid = params.DialCallSid
  const dialCallDuration = params.DialCallDuration ? Number(params.DialCallDuration) : null

  let answeredByAdminId: string | null = null
  if (dialCallStatus === 'completed' && dialCallSid) {
    try {
      const client = getTwilioClient(creds)
      const leg = await client.calls(dialCallSid).fetch()
      const identity = (leg.to || '').replace(/^client:/, '')
      answeredByAdminId = adminIdFromIdentity(identity)
    } catch (err) {
      console.error('TWILIO_DIAL_STATUS: No se pudo resolver quién contestó:', err)
    }
  }

  const { data: callRow } = await supabaseAdmin.from('calls').select('direction').eq('twilio_call_sid', callSid).maybeSingle()
  const isOutbound = callRow?.direction === 'outbound'

  try {
    await supabaseAdmin.from('calls').update({
      status: dialCallStatus || 'completed',

      ...(answeredByAdminId ? { answered_by_admin_id: answeredByAdminId } : {}),
      duration_seconds: dialCallDuration,
      answered_at: dialCallStatus === 'completed' ? new Date().toISOString() : null,
      ended_at: new Date().toISOString()
    }).eq('twilio_call_sid', callSid)
  } catch (err) {
    console.error('TWILIO_DIAL_STATUS: Error actualizando la llamada:', err)
  }

  if (dialCallStatus !== 'completed') {
    if (isOutbound) {
      const reason = dialCallStatus === 'busy' ? 'El número está ocupado.'
        : dialCallStatus === 'no-answer' ? 'No contestaron.'
        : 'No se pudo completar la llamada a ese número.'
      twiml.say({ language: 'es-MX' }, reason)
    } else {
      twiml.say({ language: 'es-MX' }, 'Lo sentimos, nadie pudo contestar tu llamada en este momento. Por favor intenta más tarde.')
    }
  }

  return xmlResponse(twiml)
}
