import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'

export const dynamic = 'force-dynamic'

const GRAPH = 'https://graph.facebook.com/v25.0'

async function loadNumber(botId: string) {
  const [{ data: bot }, { data: channel }] = await Promise.all([
    supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle(),
    supabaseAdmin.from('channels').select('credentials').eq('bot_id', botId).eq('type', 'whatsapp').limit(1).maybeSingle()
  ])
  const merged = { ...(bot?.settings || {}), ...(channel?.credentials || {}) }
  const phoneId = String(merged.connectedWhatsAppPhoneId || '').trim()
  const wabaId = String(merged.connectedWhatsAppWabaId || '').trim()
  const token = String(merged.connectedWhatsAppToken || '').trim()
  return { phoneId, wabaId, token }
}

async function graph(path: string, token: string, init?: { method?: string; body?: Record<string, unknown> }) {
  const res = await fetch(`${GRAPH}/${path}`, {
    method: init?.method || 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
    ...(init?.body ? { body: JSON.stringify(init.body) } : {}),
    cache: 'no-store'
  })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok && !data?.error, data }
}

export async function GET(request: Request) {
  const botId = new URL(request.url).searchParams.get('botId')
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  const { phoneId, token } = await loadNumber(botId!)
  if (!phoneId || !token) return NextResponse.json({ error: 'No hay un número de WhatsApp conectado.' }, { status: 400 })
  const { ok, data } = await graph(
    `${encodeURIComponent(phoneId)}?fields=display_phone_number,verified_name,code_verification_status,platform_type,status,name_status`,
    token
  )
  if (!ok) return NextResponse.json({ error: data?.error?.message || 'Meta no respondió el estado del número.' }, { status: 502 })
  return NextResponse.json({
    phoneId,
    displayPhoneNumber: data.display_phone_number || null,
    verifiedName: data.verified_name || null,
    codeVerificationStatus: data.code_verification_status || null,
    platformType: data.platform_type || null,
    status: data.status || null,
    nameStatus: data.name_status || null,
    registered: data.platform_type === 'CLOUD_API'
  })
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const botId = body?.botId
  const action = String(body?.action || '')
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  const { phoneId, wabaId, token } = await loadNumber(botId)
  if (!phoneId || !token) return NextResponse.json({ error: 'No hay un número de WhatsApp conectado.' }, { status: 400 })

  if (action === 'request_code') {
    const method = body?.method === 'VOICE' ? 'VOICE' : 'SMS'
    const { ok, data } = await graph(`${encodeURIComponent(phoneId)}/request_code`, token, {
      method: 'POST',
      body: { code_method: method, language: 'es_MX' }
    })
    if (!ok) return NextResponse.json({ error: data?.error?.error_user_msg || data?.error?.message || 'Meta no mandó el código.' }, { status: 502 })
    return NextResponse.json({ ok: true })
  }

  if (action === 'verify_code') {
    const code = String(body?.code || '').replace(/\D/g, '')
    if (code.length < 6) return NextResponse.json({ error: 'Escribe el código de 6 dígitos que te llegó.' }, { status: 400 })
    const { ok, data } = await graph(`${encodeURIComponent(phoneId)}/verify_code`, token, { method: 'POST', body: { code } })
    if (!ok) return NextResponse.json({ error: data?.error?.error_user_msg || data?.error?.message || 'Meta no aceptó el código.' }, { status: 502 })
    return NextResponse.json({ ok: true })
  }

  if (action === 'register') {
    const pin = String(body?.pin || '').replace(/\D/g, '')
    if (pin.length !== 6) return NextResponse.json({ error: 'El PIN debe tener exactamente 6 dígitos.' }, { status: 400 })
    const { ok, data } = await graph(`${encodeURIComponent(phoneId)}/register`, token, {
      method: 'POST',
      body: { messaging_product: 'whatsapp', pin }
    })
    if (!ok) return NextResponse.json({ error: data?.error?.error_user_msg || data?.error?.message || 'Meta no registró el número.' }, { status: 502 })

    if (wabaId) await graph(`${encodeURIComponent(wabaId)}/subscribed_apps`, token, { method: 'POST' }).catch(() => null)
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Acción no válida.' }, { status: 400 })
}
