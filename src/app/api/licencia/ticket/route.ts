import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { getLicencia, hubRequest, metaMode } from '@/lib/licencia'

export const dynamic = 'force-dynamic'

// La ventana de conexión de ChatbotProIA devolvió un ticket: este servidor lo canjea (con la clave de licencia, que
// nunca llega al navegador) por el permiso de Meta del canal, y el panel termina de configurarlo como siempre.
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const authError = await requireBotAccess(request, body?.botId)
  if (authError) return authError
  const licencia = await getLicencia()
  if (!licencia || metaMode(licencia) !== 'licencia') {
    return NextResponse.json({ error: 'Este sistema no tiene una licencia activa para conectar con Meta.' }, { status: 409 })
  }
  const res = await hubRequest('/api/hub/ticket', { key: licencia.license_key, baseUrl: licencia.hub_url, body: { ticket: body?.ticket } })
  if (!res.ok || !res.data?.payload) {
    return NextResponse.json({ error: res.data?.error || 'No se pudo recibir el permiso de Meta. Vuelve a conectar el canal.' }, { status: res.status === 0 ? 502 : res.status || 502 })
  }
  return NextResponse.json({ payload: res.data.payload })
}
