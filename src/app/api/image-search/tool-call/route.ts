import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { searchWebImages } from '@/lib/imageProposalTools'

export async function POST(request: Request) {
  try {
    const { botId, apiKey, consulta, siteFilter } = await request.json() as {
      botId: string
      apiKey: string
      consulta: string
      siteFilter?: string
    }
    if (!botId || !apiKey || !consulta) {
      return NextResponse.json({ error: 'Faltan datos para buscar imágenes.' }, { status: 400 })
    }

    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const results = await searchWebImages({ apiKey }, consulta, siteFilter)
    return NextResponse.json({ results })
  } catch (err: any) {
    console.error('IMAGE_SEARCH_TOOL_CALL: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado al buscar imágenes.' }, { status: 500 })
  }
}
