import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { botCan } from '@/lib/billing'

export type PublicApiBot = { id: string; name: string; status: string; created_at: string; settings: any }

export async function resolveBotByToken(token: string | null): Promise<PublicApiBot | null> {
  if (!token?.trim()) return null
  const { data } = await supabaseAdmin
    .from('bots')
    .select('id, name, status, created_at, settings')
    .eq('settings->>chatbotToken', token.trim())
    .maybeSingle()
  return (data as PublicApiBot) || null
}

export async function authenticatePublicApi(request: Request): Promise<{ bot: PublicApiBot } | { error: NextResponse }> {
  const bot = await resolveBotByToken(request.headers.get('x-access-token'))
  if (!bot) {
    return { error: NextResponse.json({ error: 'Token de acceso inválido o ausente. Generar uno en Ajustes → Integraciones.' }, { status: 401 }) }
  }
  if (bot.settings?.accountSuspended?.active === true) {
    return { error: NextResponse.json({ error: 'Cuenta suspendida por falta de pago. Contacta a soporte para reactivarla.' }, { status: 403 }) }
  }

  if (!(await botCan(bot.id, 'api'))) {
    return { error: NextResponse.json({ error: 'Tu paquete no incluye la API. Disponible desde Unlimited — ver /planes.' }, { status: 403 }) }
  }
  return { bot }
}
