import { NextResponse } from 'next/server'
import twilio from 'twilio'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { validateTwilioSignature, type VoiceChannelCredentials } from '@/lib/twilioClient'
import { decrypt } from '@/lib/crypto'
import { APP_BASE_URL } from '@/lib/appConfig'
import { notifyCallAnswered } from '@/lib/callAnswered'

export const dynamic = 'force-dynamic'

function xmlResponse(twiml: any) {
  return new NextResponse(twiml.toString(), { headers: { 'Content-Type': 'text/xml' } })
}

export async function POST(request: Request) {
  const url = new URL(request.url)
  const botId = url.searchParams.get('botId')
  const adminId = url.searchParams.get('adminId')
  const form = await request.formData()
  const params: Record<string, string> = {}
  for (const [key, value] of form.entries()) params[key] = String(value)
  const signature = request.headers.get('x-twilio-signature')
  const twiml = new twilio.twiml.VoiceResponse()

  if (!botId) { twiml.hangup(); return xmlResponse(twiml) }

  const { data: channel } = await supabaseAdmin.from('channels').select('credentials').eq('type', 'voice').eq('bot_id', botId).maybeSingle()
  if (!channel?.credentials) { twiml.hangup(); return xmlResponse(twiml) }
  const creds = channel.credentials as VoiceChannelCredentials
  if (!validateTwilioSignature(decrypt(creds.authTokenEncrypted), request.url, params, signature)) {
    return NextResponse.json({ error: 'Firma inválida.' }, { status: 403 })
  }

  if (params.Digits === '1') {

    if (adminId && params.ParentCallSid) {
      try {
        await notifyCallAnswered({ botId, parentCallSid: params.ParentCallSid, answeredAdminId: adminId })
      } catch (err) {
        console.error('TWILIO_SCREEN: Error notificando quién contestó:', err)
      }
    }

    return xmlResponse(twiml)
  }
  if (params.Digits) { twiml.hangup(); return xmlResponse(twiml) }

  const { data: bot } = await supabaseAdmin.from('bots').select('name').eq('id', botId).maybeSingle()
  const gather = twiml.gather({
    numDigits: 1,
    timeout: 8,
    action: `${APP_BASE_URL}/api/twilio/voice/screen?botId=${botId}${adminId ? `&adminId=${encodeURIComponent(adminId)}` : ''}`,
    method: 'POST'
  })
  gather.say({ language: 'es-MX' }, `Llamada entrante de ${bot?.name || 'tu negocio'}. Presiona uno para contestar.`)
  twiml.hangup()
  return xmlResponse(twiml)
}
