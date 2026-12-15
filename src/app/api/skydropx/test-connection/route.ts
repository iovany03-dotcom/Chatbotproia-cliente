import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { testSkydropxConnection } from '@/lib/skydropx'

export async function POST(request: Request) {
  try {
    const { botId, clientId, clientSecret } = await request.json() as { botId: string; clientId: string; clientSecret: string }
    if (!botId || !clientId || !clientSecret) {
      return NextResponse.json({ error: 'Faltan datos: Client ID y Client Secret.' }, { status: 400 })
    }

    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const result = await testSkydropxConnection({ clientId, clientSecret })
    if (!result.ok) return NextResponse.json({ error: result.error || 'No se pudo conectar con Skydropx.' }, { status: 400 })
    return NextResponse.json({ ok: true })
  } catch (err: any) {
    console.error('SKYDROPX_TEST_CONNECTION: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado al probar la conexión.' }, { status: 500 })
  }
}
