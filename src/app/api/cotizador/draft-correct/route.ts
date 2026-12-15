import { notifyQuoteDraftTeam } from '@/lib/quoteDraftWhatsApp'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { correctQuoterDraft } from '@/lib/quoterDraftActions'

export async function POST(request: Request) {
  try {
    const { botId, draftId, correctionText, adminName } = await request.json()
    if (!botId || !draftId || !String(correctionText || '').trim()) {
      return NextResponse.json({ error: 'Falta botId, draftId o el texto de corrección.' }, { status: 400 })
    }
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError
    const result = await correctQuoterDraft({ botId, draftId, correctionText, adminName })
    if (result.ok === false) return NextResponse.json({ error: result.error }, { status: result.status })
    const { data: botRow } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
    await notifyQuoteDraftTeam({ botId, settings: botRow?.settings || {}, draftId, actorName: adminName, action: 'correcting', via: 'panel', detail: correctionText })
    return NextResponse.json({ ok: true, draft: result.draft, assistantReply: result.assistantReply })
  } catch (err: any) {
    console.error('Error in /api/cotizador/draft-correct:', err)
    return NextResponse.json({ error: err.message || 'Error interno al corregir la cotización.' }, { status: 500 })
  }
}
