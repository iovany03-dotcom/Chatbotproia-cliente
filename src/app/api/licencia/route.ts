import { NextResponse } from 'next/server'
import { APP_BASE_URL } from '@/lib/appConfig'
import { isSuperAdminEmail } from '@/lib/authConfig'
import { getSignedInUser } from '@/lib/serverAuth'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getLicencia, hubRequest, hubUrl, invalidateLicencia, metaMode } from '@/lib/licencia'

export const dynamic = 'force-dynamic'

// Ajustes → Integraciones → Licencia de ChatbotProIA. Ver src/lib/licencia.ts.

async function status(verify: boolean) {
  const licencia = await getLicencia()
  const base = {
    mode: metaMode(licencia),
    active: Boolean(licencia),
    hubUrl: licencia?.hub_url || hubUrl(),
    licenseId: licencia?.license_id || null,
    buyerName: licencia?.buyer_name || null,
    installUrl: licencia?.install_url || null,
    whatsappSignup: Boolean(licencia?.whatsapp_signup),
    keyHint: licencia ? licencia.license_key.replace(/[^A-Z0-9]/gi, '').slice(-4) : null,
    activatedAt: licencia?.activated_at || null
  }
  if (!verify || !licencia) return base
  const res = await hubRequest('/api/hub/licencia', { method: 'GET', key: licencia.license_key, baseUrl: licencia.hub_url })
  if (res.ok && typeof res.data?.whatsappSignup === 'boolean' && res.data.whatsappSignup !== licencia.whatsapp_signup) {
    await supabaseAdmin.from('instalacion_licencia').update({ whatsapp_signup: res.data.whatsappSignup, updated_at: new Date().toISOString() }).eq('id', 1)
    invalidateLicencia()
    base.whatsappSignup = res.data.whatsappSignup
  }
  return {
    ...base,
    hub: res.ok
      ? { ok: true, status: res.data?.status || 'active', assets: Array.isArray(res.data?.assets) ? res.data.assets : [] }
      : { ok: false, error: res.data?.error || 'No se pudo verificar la licencia con ChatbotProIA.' }
  }
}

export async function GET(request: Request) {
  const user = await getSignedInUser()
  if (!user) return NextResponse.json({ error: 'Inicia sesión.' }, { status: 401 })
  const verify = new URL(request.url).searchParams.get('verificar') === '1'
  return NextResponse.json(await status(verify))
}

export async function POST(request: Request) {
  const user = await getSignedInUser()
  if (!user || !isSuperAdminEmail(user.email)) {
    return NextResponse.json({ error: 'Solo el super administrador puede activar la licencia.' }, { status: 403 })
  }
  const body = await request.json().catch(() => ({}))
  const key = String(body?.key || '').trim().toUpperCase()
  if (key.replace(/[^A-Z0-9]/g, '').length < 12) return NextResponse.json({ error: 'Escribe la clave completa (CPIA-XXXX-XXXX-XXXX-XXXX).' }, { status: 400 })
  if (!/^https:\/\//i.test(APP_BASE_URL)) {
    return NextResponse.json({ error: 'Configura NEXT_PUBLIC_APP_URL en Vercel con la dirección https:// de tu panel y vuelve a publicar.' }, { status: 409 })
  }

  const res = await hubRequest('/api/hub/activar', { body: { key, installUrl: APP_BASE_URL } })
  if (!res.ok) return NextResponse.json({ error: res.data?.error || 'ChatbotProIA no activó la licencia.' }, { status: res.status === 0 ? 502 : res.status })

  const previous = await getLicencia()
  const now = new Date().toISOString()
  const { error } = await supabaseAdmin.from('instalacion_licencia').upsert({
    id: 1,
    license_key: key,
    license_id: String(res.data.licenseId),
    install_secret: String(res.data.installSecret),
    install_url: String(res.data.installUrl),
    hub_url: String(res.data.hubUrl || hubUrl()).replace(/\/+$/, ''),
    buyer_name: res.data.buyerName || null,
    meta_app_id: res.data.metaAppId || null,
    whatsapp_signup: Boolean(res.data.whatsappSignup),
    activos_registrados: previous?.license_id === String(res.data.licenseId) ? previous.activos_registrados : '',
    activated_at: previous?.license_id === String(res.data.licenseId) ? previous.activated_at : now,
    updated_at: now
  }, { onConflict: 'id' })
  if (error) {
    return NextResponse.json({ error: `La licencia se activó, pero no se pudo guardar en tu base de datos. ¿Corriste supabase/migrations/20260102000000_licencia.sql? (${error.message})` }, { status: 500 })
  }
  invalidateLicencia()
  return NextResponse.json(await status(false))
}

export async function DELETE() {
  const user = await getSignedInUser()
  if (!user || !isSuperAdminEmail(user.email)) {
    return NextResponse.json({ error: 'Solo el super administrador puede quitar la licencia.' }, { status: 403 })
  }
  await supabaseAdmin.from('instalacion_licencia').delete().eq('id', 1)
  invalidateLicencia()
  return NextResponse.json(await status(false))
}
