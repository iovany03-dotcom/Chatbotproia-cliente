import { notifyQuoteDraftTeam } from '@/lib/quoteDraftWhatsApp'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { sendQuoterDraftToClient } from '@/lib/quoterDraftActions'
import { resolveActingAdmin } from '@/lib/quoteSendLog'

export async function POST(request: Request) {
  try {
    const { botId, draftId, adminName: adminNameFromClient } = await request.json()
    if (!botId || !draftId) {
      return NextResponse.json({ error: 'Falta botId o draftId.' }, { status: 400 })
    }
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const actor = await resolveActingAdmin(botId)
    const adminName = actor.name || (typeof adminNameFromClient === 'string' ? adminNameFromClient : undefined)
    const result = await sendQuoterDraftToClient({ botId, draftId, adminName, adminEmail: actor.email, via: 'panel' })
    if (result.ok === false) return NextResponse.json({ error: result.error }, { status: result.status })

    const { data: botRow } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
    await notifyQuoteDraftTeam({ botId, settings: botRow?.settings || {}, draftId, actorName: adminName, action: 'sent', via: 'panel' })
    return NextResponse.json({ ok: true })
  } catch (err: any) {
    console.error('Error in /api/cotizador/draft-send:', err)
    return NextResponse.json({ error: err.message || 'Error interno al mandar la cotización.' }, { status: 500 })
  }
}
