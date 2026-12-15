import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { testSerperConnection } from '@/lib/imageProposalTools'

export async function POST(request: Request) {
  try {
    const { botId, apiKey } = await request.json() as { botId: string; apiKey: string }
    if (!botId || !apiKey) {
      return NextResponse.json({ error: 'Falta la API key de Serper.' }, { status: 400 })
    }

    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const result = await testSerperConnection({ apiKey })
    if (!result.ok) return NextResponse.json({ error: result.error || 'No se pudo conectar con Serper.' }, { status: 400 })
    return NextResponse.json({ ok: true })
  } catch (err: any) {
    console.error('IMAGE_SEARCH_TEST_CONNECTION: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado al probar la conexión.' }, { status: 500 })
  }
}
