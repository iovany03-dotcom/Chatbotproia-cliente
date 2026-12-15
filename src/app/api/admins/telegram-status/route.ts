import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const botId = searchParams.get('botId')
  const adminId = searchParams.get('adminId')
  if (!botId || !adminId) return NextResponse.json({ error: 'Falta botId o adminId.' }, { status: 400 })
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError

  const { data: botRow } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).single()
  if (!botRow) return NextResponse.json({ error: 'Bot no encontrado.' }, { status: 404 })

  const admins: any[] = Array.isArray(botRow.settings?.admins) ? botRow.settings.admins : []
  const admin = admins.find(a => a.id === adminId)
  return NextResponse.json({
    telegramChatId: admin?.telegramChatId || null,
    linked: !!admin?.telegramChatId
  })
}
