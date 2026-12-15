import { NextResponse } from 'next/server'
import twilio from 'twilio'
import webpush from 'web-push'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { validateTwilioSignature, sanitizeAdminIdentity, toDialableNumber, type VoiceChannelCredentials } from '@/lib/twilioClient'
import { decrypt } from '@/lib/crypto'
import { APP_BASE_URL } from '@/lib/appConfig'
import { whatsappIdVariants } from '@/lib/conversationImport'
import { isAdminOnShift, parseIanaTimeZone } from '@/lib/timezone'
import { VAPID_PUBLIC_KEY } from '@/lib/pushConfig'

async function notifyIncomingCallPush(adminIds: string[], from: string, botId: string) {
  const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY
  if (!vapidPrivateKey || !VAPID_PUBLIC_KEY || adminIds.length === 0) return
  webpush.setVapidDetails((process.env.VAPID_SUBJECT || 'mailto:admin@example.com'), VAPID_PUBLIC_KEY, vapidPrivateKey)
  for (const adminId of adminIds) {
    try {
      const { data: subs } = await supabaseAdmin.from('push_subscriptions').select('*').eq('admin_id', adminId)
      for (const sub of (subs || [])) {
        try {
          await webpush.sendNotification(sub.subscription, JSON.stringify({
            title: '📞 Llamada entrante',
            body: `Te está llamando ${from || 'un número desconocido'}`,
            url: `/llamadas?botId=${botId}`
          }))
        } catch (err: any) {
          if (err.statusCode === 404 || err.statusCode === 410) {
            await supabaseAdmin.from('push_subscriptions').delete().eq('id', sub.id)
          } else {
            console.error('TWILIO_INCOMING: Push de llamada entrante rechazado para', adminId, err.statusCode, err.body || err.message)
          }
        }
      }
    } catch (err) {
      console.error('TWILIO_INCOMING: Error mandando push de llamada entrante:', err)
    }
  }
}

export const dynamic = 'force-dynamic'

function isBlockedCaller(contacts: Array<{ is_blocked?: boolean | null; variables?: any }>): boolean {
  return contacts.some(c => c?.is_blocked === true || c?.variables?.blocked === 'Sí')
}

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

  if (!botId) {
    twiml.say({ language: 'es-MX' }, 'Error de configuración. Por favor intenta más tarde.')
    return xmlResponse(twiml)
  }

  const { data: channel } = await supabaseAdmin.from('channels').select('*').eq('type', 'voice').eq('bot_id', botId).maybeSingle()
  if (!channel?.credentials) {
    twiml.say({ language: 'es-MX' }, 'Este número no está configurado correctamente.')
    return xmlResponse(twiml)
  }
  const creds = channel.credentials as VoiceChannelCredentials
  const authToken = decrypt(creds.authTokenEncrypted)

  if (!validateTwilioSignature(authToken, request.url, params, signature)) {
    return NextResponse.json({ error: 'Firma inválida.' }, { status: 403 })
  }

  const callSid = params.CallSid
  const from = params.From || ''
  const to = params.To || ''

  let contactId: string | null = null
  let callerBlocked = false
  try {
    const digits = from.replace(/\D/g, '')
    const variants = digits ? whatsappIdVariants(digits) : []
    if (variants.length > 0) {
      const orFilter = variants.map(v => `whatsapp_id.eq.${v}`).join(',')
      const { data: contacts } = await supabaseAdmin
        .from('contacts')
        .select('id, is_blocked, variables')
        .eq('bot_id', botId)
        .or(orFilter)
        .limit(5)
      contactId = contacts?.[0]?.id || null
      callerBlocked = isBlockedCaller(contacts || [])
    }
  } catch (err) {
    console.error('TWILIO_INCOMING: Error buscando contacto:', err)
  }

  try {
    await supabaseAdmin.from('calls').upsert({
      bot_id: botId,
      channel_id: channel.id,
      contact_id: contactId,
      direction: 'inbound',
      from_number: from,
      to_number: to,
      status: callerBlocked ? 'blocked' : 'ringing',
      twilio_call_sid: callSid,
      started_at: new Date().toISOString(),
      ...(callerBlocked ? { ended_at: new Date().toISOString() } : {})
    }, { onConflict: 'twilio_call_sid' })
  } catch (err) {
    console.error('TWILIO_INCOMING: Error guardando la llamada:', err)
  }

  if (callerBlocked) {
    twiml.reject({ reason: 'busy' })
    return xmlResponse(twiml)
  }

  const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
  const admins: any[] = Array.isArray(bot?.settings?.admins) ? bot.settings.admins.filter((a: any) => a?.id) : []

  if (admins.length === 0) {
    twiml.say({ language: 'es-MX' }, 'En este momento no hay nadie disponible para contestar. Por favor intenta más tarde.')
    return xmlResponse(twiml)
  }

  const timeZone = parseIanaTimeZone(bot?.settings?.timeZone)
  const ringAdmins = admins.filter(a => isAdminOnShift(a.callSchedule, timeZone))

  if (ringAdmins.length === 0) {
    twiml.say({ language: 'es-MX' }, 'En este momento estamos fuera de nuestro horario de atención telefónica. Por favor intenta más tarde.')
    try {
      await supabaseAdmin.from('calls').update({ status: 'no-answer', ended_at: new Date().toISOString() }).eq('twilio_call_sid', callSid)
    } catch (err) {
      console.error('TWILIO_INCOMING: Error marcando la llamada fuera de horario:', err)
    }
    return xmlResponse(twiml)
  }

  await notifyIncomingCallPush(ringAdmins.map(a => a.id), from, botId)

  const dial = twiml.dial({
    timeout: 25,
    record: 'record-from-answer-dual',
    recordingStatusCallback: `${APP_BASE_URL}/api/twilio/voice/recording?botId=${botId}`,
    recordingStatusCallbackMethod: 'POST',
    action: `${APP_BASE_URL}/api/twilio/voice/dial-status?botId=${botId}`,
    method: 'POST'
  })
  const forwardedPhones = new Set<string>()
  for (const admin of ringAdmins) {

    dial.client({
      statusCallbackEvent: ['answered'],
      statusCallback: `${APP_BASE_URL}/api/twilio/voice/answered?botId=${botId}`,
      statusCallbackMethod: 'POST'
    }, sanitizeAdminIdentity(admin.id))

    if (admin.callForwardToPhone === true && admin.phone) {
      const phone = toDialableNumber(String(admin.phone))
      if (/^\+\d{10,15}$/.test(phone) && !forwardedPhones.has(phone)) {
        forwardedPhones.add(phone)
        dial.number({ url: `${APP_BASE_URL}/api/twilio/voice/screen?botId=${botId}&adminId=${encodeURIComponent(admin.id)}`, method: 'POST' }, phone)
      }
    }
  }

  return xmlResponse(twiml)
}
