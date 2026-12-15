import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'

const MAX_BODY = 50_000
const MAX_ATTACHMENTS = 10

async function conversationBelongsToBot(conversationId: string, botId: string): Promise<boolean> {
  const { data } = await supabaseAdmin.from('conversations').select('id').eq('id', conversationId).eq('bot_id', botId).maybeSingle()
  return !!data
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const botId = url.searchParams.get('botId') || ''
  const conversationId = url.searchParams.get('conversationId') || ''
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  if (conversationId) {
    const { data, error } = await supabaseAdmin.from('conversation_drafts')
      .select('conversation_id, channel, subject, body, attachments, updated_by, updated_at')
      .eq('bot_id', botId).eq('conversation_id', conversationId).maybeSingle()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ draft: data || null })
  }
  const { data, error } = await supabaseAdmin.from('conversation_drafts')
    .select('conversation_id, channel, updated_by, updated_at')
    .eq('bot_id', botId).order('updated_at', { ascending: false }).limit(2000)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ drafts: data || [] })
}

export async function PUT(request: Request) {
  const body = await request.json().catch(() => ({}))
  const botId = String(body?.botId || '')
  const conversationId = String(body?.conversationId || '')
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  if (!conversationId) return NextResponse.json({ error: 'Falta conversationId.' }, { status: 400 })
  if (!(await conversationBelongsToBot(conversationId, botId))) return NextResponse.json({ error: 'Conversación no encontrada.' }, { status: 404 })

  const channel = body?.channel === 'email' ? 'email' : 'chat'
  const text = String(body?.body ?? '').slice(0, MAX_BODY)
  const subject = channel === 'email' ? String(body?.subject ?? '').slice(0, 300) : null
  const attachments = (Array.isArray(body?.attachments) ? body.attachments : [])
    .filter((a: any) => a && /^https?:\/\//i.test(String(a.url || '')))
    .slice(0, MAX_ATTACHMENTS)
    .map((a: any) => ({ url: String(a.url), type: String(a.type || 'document'), name: String(a.name || 'archivo').slice(0, 200) }))

  if (!text.trim() && attachments.length === 0) {
    await supabaseAdmin.from('conversation_drafts').delete().eq('conversation_id', conversationId).eq('bot_id', botId)
    return NextResponse.json({ ok: true, deleted: true })
  }
  const { error } = await supabaseAdmin.from('conversation_drafts').upsert({
    conversation_id: conversationId,
    bot_id: botId,
    channel,
    subject,
    body: text,
    attachments,
    updated_by: String(body?.updatedBy || '').slice(0, 120) || null,
    updated_at: new Date().toISOString()
  }, { onConflict: 'conversation_id' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export async function DELETE(request: Request) {
  const url = new URL(request.url)
  const botId = url.searchParams.get('botId') || ''
  const conversationId = url.searchParams.get('conversationId') || ''
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  if (!conversationId) return NextResponse.json({ error: 'Falta conversationId.' }, { status: 400 })
  const { error } = await supabaseAdmin.from('conversation_drafts').delete().eq('conversation_id', conversationId).eq('bot_id', botId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const POST = PUT
