import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { cancelActiveGoal, getLatestGoal, startGoal } from '@/lib/assistantGoal'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const botId = searchParams.get('botId')
  const conversationId = searchParams.get('conversationId')
  if (!botId || !conversationId) return NextResponse.json({ error: 'Falta botId o conversationId.' }, { status: 400 })
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  const goal = await getLatestGoal(conversationId)

  return NextResponse.json({ goal: goal && goal.bot_id === botId ? goal : null })
}

export async function POST(request: Request) {
  try {
    const { botId, conversationId, goal, context, maxTurns, startNow, adminName } = await request.json()
    if (!botId || !conversationId || !String(goal || '').trim()) {
      return NextResponse.json({ error: 'Falta botId, conversationId o el objetivo.' }, { status: 400 })
    }
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError
    const result = await startGoal({
      botId, conversationId, goal, context, maxTurns: Number(maxTurns) || undefined,
      createdBy: typeof adminName === 'string' ? adminName : undefined,
      startNow: startNow !== false
    })
    if (result.ok === false) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json({ goal: result.goal })
  } catch (err: any) {
    console.error('Error in POST /api/superasistente/goal:', err)
    return NextResponse.json({ error: err.message || 'Error interno al crear el objetivo.' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  try {
    const { botId, conversationId, adminName } = await request.json()
    if (!botId || !conversationId) return NextResponse.json({ error: 'Falta botId o conversationId.' }, { status: 400 })
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError
    const cancelled = await cancelActiveGoal(conversationId, `cancelado${adminName ? ` por ${adminName}` : ''}`)
    return NextResponse.json({ cancelled })
  } catch (err: any) {
    console.error('Error in DELETE /api/superasistente/goal:', err)
    return NextResponse.json({ error: err.message || 'Error interno al cancelar el objetivo.' }, { status: 500 })
  }
}
