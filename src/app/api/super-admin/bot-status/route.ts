import { NextResponse } from 'next/server'
import { getSignedInUser } from '@/lib/serverAuth'
import { isSuperAdminEmail } from '@/lib/authConfig'
import { patchBotSettings } from '@/lib/botSettingsWrite'

export async function POST(request: Request) {
  try {
    const user = await getSignedInUser()
    if (!user || !isSuperAdminEmail(user.email)) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    }
    const { botId, active } = await request.json() as { botId?: string; active?: boolean }
    if (!botId || typeof active !== 'boolean') {
      return NextResponse.json({ error: 'Faltan datos.' }, { status: 400 })
    }
    const result = await patchBotSettings(botId, () => ({
      accountSuspended: active
        ? { active: false, reactivatedAt: new Date().toISOString(), by: user.email }
        : { active: true, reason: 'Desactivada desde Super Administrador', at: new Date().toISOString(), by: user.email }
    }))
    if (!result.ok) return NextResponse.json({ error: result.error || 'No se pudo guardar.' }, { status: 500 })
    return NextResponse.json({ ok: true, accountSuspended: result.settings?.accountSuspended })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error interno.' }, { status: 500 })
  }
}
