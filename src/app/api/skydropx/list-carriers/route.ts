import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { listAvailableCarriers } from '@/lib/skydropx'

export async function POST(request: Request) {
  try {
    const { botId, clientId, clientSecret, origin } = await request.json() as {
      botId: string
      clientId: string
      clientSecret: string
      origin: { postalCode: string; areaLevel1: string; areaLevel2: string; areaLevel3: string }
    }
    if (!botId || !clientId || !clientSecret) {
      return NextResponse.json({ error: 'Faltan datos: Client ID y Client Secret.' }, { status: 400 })
    }
    if (!origin?.postalCode || !origin?.areaLevel1 || !origin?.areaLevel2 || !origin?.areaLevel3) {
      return NextResponse.json({ error: 'Completa primero el punto de partida (código postal, estado, municipio y colonia).' }, { status: 400 })
    }

    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const carriers = await listAvailableCarriers({ clientId, clientSecret }, origin)
    if (carriers.length === 0) {
      return NextResponse.json({ error: 'Skydropx no devolvió ninguna paquetería para esa dirección de origen. Verifica que el punto de partida sea correcto.' }, { status: 502 })
    }
    return NextResponse.json({ carriers })
  } catch (err: any) {
    console.error('SKYDROPX_LIST_CARRIERS: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado al consultar las paqueterías.' }, { status: 500 })
  }
}
