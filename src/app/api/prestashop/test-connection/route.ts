import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { testPrestashopConnection } from '@/lib/prestashop'

export async function POST(request: Request) {
  try {
    const { botId, baseUrl, apiKey } = await request.json() as { botId: string; baseUrl: string; apiKey: string }
    if (!botId || !baseUrl || !apiKey) {
      return NextResponse.json({ error: 'Faltan datos: URL de la tienda y clave API.' }, { status: 400 })
    }

    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const result = await testPrestashopConnection({ baseUrl, apiKey })
    if (!result.ok) return NextResponse.json({ error: result.error || 'No se pudo conectar con la tienda.' }, { status: 400 })
    return NextResponse.json({ ok: true })
  } catch (err: any) {
    console.error('PRESTASHOP_TEST_CONNECTION: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado al probar la conexión.' }, { status: 500 })
  }
}
