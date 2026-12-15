import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { executePrestashopTool } from '@/lib/prestashop'

export async function POST(request: Request) {
  try {
    const { botId, baseUrl, apiKey, name, input, fieldsConfig } = await request.json() as {
      botId: string
      baseUrl: string
      apiKey: string
      name: string
      input: Record<string, any>
      fieldsConfig?: Record<string, boolean>
    }
    if (!botId || !baseUrl || !apiKey || !name) {
      return NextResponse.json({ error: 'Faltan datos para ejecutar la herramienta de PrestaShop.' }, { status: 400 })
    }

    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const result = await executePrestashopTool({ baseUrl, apiKey }, name, input || {}, fieldsConfig)
    return NextResponse.json({ result })
  } catch (err: any) {
    console.error('PRESTASHOP_TOOL_CALL: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado al ejecutar la herramienta de PrestaShop.' }, { status: 500 })
  }
}
