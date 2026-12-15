import { NextResponse } from 'next/server'
import twilio from 'twilio'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { validateTwilioSignature, adminIdFromIdentity, toDialableNumber, type VoiceChannelCredentials } from '@/lib/twilioClient'
import { decrypt } from '@/lib/crypto'
import { APP_BASE_URL } from '@/lib/appConfig'
import { whatsappIdVariants } from '@/lib/conversationImport'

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
  const params = await parseTwilioForm(request)
  const botId = params.botId || url.searchParams.get('botId')
  const signature = request.headers.get('x-twilio-signature')
  const twiml = new twilio.twiml.VoiceResponse()

  if (!botId) {
    twiml.say({ language: 'es-MX' }, 'Error de configuración.')
    return xmlResponse(twiml)
  }

  const { data: channel } = await supabaseAdmin.from('channels').select('*').eq('type', 'voice').eq('bot_id', botId).maybeSingle()
  if (!channel?.credentials) {
    twiml.say({ language: 'es-MX' }, 'Este bot no tiene un canal de Llamadas conectado.')
    return xmlResponse(twiml)
  }
  const creds = channel.credentials as VoiceChannelCredentials
  const authToken = decrypt(creds.authTokenEncrypted)

  if (!validateTwilioSignature(authToken, request.url, params, signature)) {
    return NextResponse.json({ error: 'Firma inválida.' }, { status: 403 })
  }

  const toNumber = toDialableNumber(params.To || '')
  if (!toNumber) {
    twiml.say({ language: 'es-MX' }, 'No se especificó ningún número para marcar.')
    return xmlResponse(twiml)
  }

  const callerIdentity = (params.From || '').replace(/^client:/, '')
  const answeredByAdminId = adminIdFromIdentity(callerIdentity)
  const callSid = params.CallSid

  let contactId: string | null = null
  try {
    const digits = toNumber.replace(/\D/g, '')
    const variants = digits ? whatsappIdVariants(digits) : []
    if (variants.length > 0) {
      const orFilter = variants.map(v => `whatsapp_id.eq.${v}`).join(',')
      const { data: contacts } = await supabaseAdmin
        .from('contacts').select('id').eq('bot_id', botId).or(orFilter).limit(1)
      contactId = contacts?.[0]?.id || null
    }
  } catch (err) {
    console.error('TWILIO_OUTBOUND: Error buscando contacto:', err)
  }

  try {
    await supabaseAdmin.from('calls').upsert({
      bot_id: botId,
      channel_id: channel.id,
      contact_id: contactId,
      direction: 'outbound',
      from_number: creds.phoneNumber,
      to_number: toNumber,
      status: 'in-progress',
      twilio_call_sid: callSid,
      answered_by_admin_id: answeredByAdminId,
      started_at: new Date().toISOString()
    }, { onConflict: 'twilio_call_sid' })
  } catch (err) {
    console.error('TWILIO_OUTBOUND: Error guardando la llamada:', err)
  }

  const dial = twiml.dial({
    callerId: creds.phoneNumber,
    record: 'record-from-answer-dual',
    recordingStatusCallback: `${APP_BASE_URL}/api/twilio/voice/recording?botId=${botId}`,
    recordingStatusCallbackMethod: 'POST',

    action: `${APP_BASE_URL}/api/twilio/voice/dial-status?botId=${botId}`,
    method: 'POST'
  })
  dial.number(toNumber)

  return xmlResponse(twiml)
}
