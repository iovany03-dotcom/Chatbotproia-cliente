import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const botId = searchParams.get('botId')
    if (!botId) return NextResponse.json({ error: 'Falta botId.' }, { status: 400 })
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { data, error } = await supabaseAdmin
      .from('image_proposals')
      .select('conversation_id')
      .eq('bot_id', botId)
      .eq('status', 'draft')
      .not('conversation_id', 'is', null)
    if (error) throw error

    const conversationIds = Array.from(new Set((data || []).map((r: any) => r.conversation_id)))
    return NextResponse.json({ conversationIds })
  } catch (err: any) {
    console.error('Error in GET /api/image-proposal/pending-drafts:', err)
    return NextResponse.json({ error: err.message || 'Error interno.' }, { status: 500 })
  }
}
