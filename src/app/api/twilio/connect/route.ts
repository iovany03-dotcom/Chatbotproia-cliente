import { NextResponse } from 'next/server'
import twilio from 'twilio'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { encrypt } from '@/lib/crypto'
import { APP_BASE_URL } from '@/lib/appConfig'
import type { VoiceChannelCredentials } from '@/lib/twilioClient'

export async function POST(request: Request) {
  try {
    const { botId, accountSid, authToken, phoneNumber } = await request.json()
    if (!botId || !accountSid?.trim() || !authToken?.trim() || !phoneNumber?.trim()) {
      return NextResponse.json({ error: 'Faltan datos: Account SID, Auth Token y número de Twilio.' }, { status: 400 })
    }

    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const cleanAccountSid = accountSid.trim()
    const cleanAuthToken = authToken.trim()
    const cleanPhoneNumber = phoneNumber.trim()

    if (!/^AC[a-f0-9]{32}$/i.test(cleanAccountSid)) {
      return NextResponse.json({ error: 'El Account SID no tiene un formato válido (debe empezar con "AC").' }, { status: 400 })
    }

    const client = twilio(cleanAccountSid, cleanAuthToken)

    try {
      await client.api.v2010.accounts(cleanAccountSid).fetch()
    } catch (err: any) {
      return NextResponse.json({ error: `No se pudo validar la cuenta de Twilio: ${err?.message || 'Account SID o Auth Token inválidos.'}` }, { status: 400 })
    }

    let phoneNumberSid: string
    try {
      const numbers = await client.incomingPhoneNumbers.list({ phoneNumber: cleanPhoneNumber, limit: 1 })
      if (!numbers[0]) {
        return NextResponse.json({ error: `El número ${cleanPhoneNumber} no pertenece a esta cuenta de Twilio (o el formato no coincide — usa formato internacional, ej. +525512345678).` }, { status: 400 })
      }
      phoneNumberSid = numbers[0].sid
    } catch (err: any) {
      return NextResponse.json({ error: `No se pudo verificar el número: ${err?.message}` }, { status: 400 })
    }

    const { data: existingChannels } = await supabaseAdmin.from('channels').select('id, credentials').eq('type', 'voice').eq('bot_id', botId)
    const existing = existingChannels?.[0]
    const existingCreds: Partial<VoiceChannelCredentials> = existing?.credentials || {}
    const sameAccount = existingCreds.accountSid === cleanAccountSid

    let apiKeySid = sameAccount ? existingCreds.apiKeySid : undefined
    let apiKeySecretEncrypted = sameAccount ? existingCreds.apiKeySecretEncrypted : undefined
    let twimlAppSid = sameAccount ? existingCreds.twimlAppSid : undefined

    if (!apiKeySid || !apiKeySecretEncrypted) {
      try {
        const newKey = await client.newKeys.create({ friendlyName: `ChatbotProIA Voice — bot ${botId}` })
        apiKeySid = newKey.sid
        apiKeySecretEncrypted = encrypt(newKey.secret)
      } catch (err: any) {
        return NextResponse.json({ error: `No se pudo crear la API Key en Twilio: ${err?.message}` }, { status: 502 })
      }
    }

    const outboundVoiceUrl = `${APP_BASE_URL}/api/twilio/voice/outbound?botId=${botId}`
    if (!twimlAppSid) {
      try {
        const app = await client.applications.create({
          friendlyName: `ChatbotProIA Voice — bot ${botId}`,
          voiceUrl: outboundVoiceUrl,
          voiceMethod: 'POST'
        })
        twimlAppSid = app.sid
      } catch (err: any) {
        return NextResponse.json({ error: `No se pudo crear la TwiML Application en Twilio: ${err?.message}` }, { status: 502 })
      }
    } else {

      try {
        await client.applications(twimlAppSid).update({ voiceUrl: outboundVoiceUrl, voiceMethod: 'POST' })
      } catch {
        // No crítico — si falla, la app ya existente probablemente sigue apuntando bien.
      }
    }

    try {
      await client.incomingPhoneNumbers(phoneNumberSid).update({
        voiceUrl: `${APP_BASE_URL}/api/twilio/voice/incoming?botId=${botId}`,
        voiceMethod: 'POST',
        statusCallback: `${APP_BASE_URL}/api/twilio/voice/status?botId=${botId}`,
        statusCallbackMethod: 'POST'
      })
    } catch (err: any) {
      return NextResponse.json({ error: `No se pudo configurar el webhook del número: ${err?.message}` }, { status: 502 })
    }

    const credentials: VoiceChannelCredentials = {
      accountSid: cleanAccountSid,
      authTokenEncrypted: encrypt(cleanAuthToken),
      phoneNumber: cleanPhoneNumber,
      phoneNumberSid,
      apiKeySid: apiKeySid!,
      apiKeySecretEncrypted: apiKeySecretEncrypted!,
      twimlAppSid: twimlAppSid!
    }

    if (existing) {
      await supabaseAdmin.from('channels').update({ credentials, name: cleanPhoneNumber }).eq('id', existing.id)
    } else {
      await supabaseAdmin.from('channels').insert({ type: 'voice', name: cleanPhoneNumber, credentials, bot_id: botId })
    }

    return NextResponse.json({ ok: true, phoneNumber: cleanPhoneNumber })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Error inesperado al conectar Twilio.' }, { status: 500 })
  }
}
