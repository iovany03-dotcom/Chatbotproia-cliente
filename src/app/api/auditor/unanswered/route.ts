import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { listUnansweredForAuditor } from '@/lib/auditorUnanswered'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const botId = new URL(request.url).searchParams.get('botId')
  if (!botId) return NextResponse.json({ error: 'Falta botId.' }, { status: 400 })
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  const { data: bot } = await supabaseAdmin.from('bots').select('auditor:settings->auditorIA').eq('id', botId).maybeSingle()
  const auditor = (bot as any)?.auditor || {}
  if (!auditor.enabled) return NextResponse.json({ items: [], fetchedAt: Date.now() })
  const thresholdMinutes = Number(auditor.thresholdMinutes) > 0 ? Number(auditor.thresholdMinutes) : 30
  try {
    const items = await listUnansweredForAuditor(botId, { thresholdMinutes })
    return NextResponse.json({ items: items.map(({ messages, ...rest }) => ({ ...rest, lastMessage: messages[messages.length - 1] || '' })), fetchedAt: Date.now() })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'No se pudo calcular.' }, { status: 500 })
  }
}
