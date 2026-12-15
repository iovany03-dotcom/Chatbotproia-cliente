import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { computeCopilotPending } from '@/lib/copilotPending'
import { authenticatePublicApi } from '@/lib/publicApiAuth'
import { copilotPendingForApi } from '@/lib/publicReviewApi'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)

  if (request.headers.get('x-access-token') && !searchParams.get('botId')) {
    const auth = await authenticatePublicApi(request)
    if ('error' in auth) return auth.error
    const result = await copilotPendingForApi(auth.bot, searchParams)
    return NextResponse.json(result.body, { status: result.status })
  }
  const botId = searchParams.get('botId')
  if (!botId) return NextResponse.json({ error: 'Falta botId.' }, { status: 400 })
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError

  const thresholdMinutes = Math.min(Math.max(Number(searchParams.get('thresholdMinutes')) || 10, 1), 1440)
  try {
    const items = await computeCopilotPending(botId, { thresholdMinutes })
    return NextResponse.json({ items, fetchedAt: Date.now() })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'No se pudo calcular.' }, { status: 500 })
  }
}
