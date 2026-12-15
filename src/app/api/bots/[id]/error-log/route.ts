import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: botId } = await params
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { data, error } = await supabaseAdmin
      .from('bot_error_log')
      .select('id, conversation_id, source, category, node_name, error_message, created_at')
      .eq('bot_id', botId)
      .order('created_at', { ascending: false })
      .limit(100)

    if (error) {
      console.error('BOT_ERROR_LOG: Error fetching:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ errors: data || [] })
  } catch (err: any) {
    console.error('BOT_ERROR_LOG: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado.' }, { status: 500 })
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: botId } = await params
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const errorId = new URL(request.url).searchParams.get('errorId')
    if (!errorId) return NextResponse.json({ error: 'Falta errorId.' }, { status: 400 })

    const { error } = await supabaseAdmin.from('bot_error_log').delete().eq('id', errorId).eq('bot_id', botId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err: any) {
    console.error('BOT_ERROR_LOG: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado.' }, { status: 500 })
  }
}
