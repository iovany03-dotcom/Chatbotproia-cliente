import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { executeSkydropxTool, type SkydropxToolSettings } from '@/lib/skydropx'

export async function POST(request: Request) {
  try {
    const { botId, clientId, clientSecret, name, input, toolSettings } = await request.json() as {
      botId: string
      clientId: string
      clientSecret: string
      name: string
      input: Record<string, any>
      toolSettings?: SkydropxToolSettings
    }
    if (!botId || !clientId || !clientSecret || !name) {
      return NextResponse.json({ error: 'Faltan datos para ejecutar la herramienta de Skydropx.' }, { status: 400 })
    }

    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const result = await executeSkydropxTool({ clientId, clientSecret }, name, input || {}, toolSettings)
    return NextResponse.json({ result })
  } catch (err: any) {
    console.error('SKYDROPX_TOOL_CALL: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado al ejecutar la herramienta de Skydropx.' }, { status: 500 })
  }
}
