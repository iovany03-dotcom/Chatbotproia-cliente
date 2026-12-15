import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const botId = searchParams.get('botId')
    const conversationId = searchParams.get('conversationId')
    if (!botId || !conversationId) {
      return NextResponse.json({ error: 'Falta botId o conversationId.' }, { status: 400 })
    }
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { data, error } = await supabaseAdmin
      .from('image_proposals')
      .select('*')
      .eq('bot_id', botId)
      .eq('conversation_id', conversationId)
      .eq('status', 'draft')
      .order('created_at', { ascending: false })
    if (error) throw error
    if (data && data.length > 0) return NextResponse.json({ drafts: data, draft: data[0] })

    const { data: lastSent, error: sentError } = await supabaseAdmin
      .from('image_proposals')
      .select('*')
      .eq('bot_id', botId)
      .eq('conversation_id', conversationId)
      .eq('status', 'sent')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (sentError) throw sentError

    return NextResponse.json({ drafts: lastSent ? [lastSent] : [], draft: lastSent || null })
  } catch (err: any) {
    console.error('Error in GET /api/image-proposal/draft:', err)
    return NextResponse.json({ error: err.message || 'Error interno al buscar el borrador.' }, { status: 500 })
  }
}
