import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { storeInboundEmailFiles } from '@/lib/emailInboundAttachments'
import { extractInlineEmailImages } from '@/lib/emailInlineImages'

const MAX_EMAILS_PER_CALL = 15

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const botId = String(body?.botId || '')
  const conversationId = String(body?.conversationId || '')
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  if (!conversationId) return NextResponse.json({ error: 'Falta conversationId.' }, { status: 400 })

  const { data: rows, error } = await supabaseAdmin.from('messages')
    .select('id, html_body, attachments, payload')
    .eq('bot_id', botId).eq('conversation_id', conversationId)
    .like('html_body', '%data:image/%')
    .or('payload->>inline_images_done.is.null,payload->>inline_images_done.neq.true')
    .order('created_at', { ascending: false })
    .limit(MAX_EMAILS_PER_CALL)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  let updated = 0
  for (const row of rows || []) {
    const files = extractInlineEmailImages(String(row.html_body || ''))
    const current: any[] = Array.isArray(row.attachments) ? row.attachments : []
    let attachments = current
    if (files.length > 0) {
      const { stored } = await storeInboundEmailFiles(files, `inline-${String(row.id).slice(0, 8)}`)
      if (stored.length > 0) { attachments = [...current, ...stored]; updated++ }
    }
    await supabaseAdmin.from('messages')
      .update({ attachments, payload: { ...(row.payload && typeof row.payload === 'object' ? row.payload : {}), inline_images_done: true } })
      .eq('id', row.id)
  }
  return NextResponse.json({ ok: true, processed: (rows || []).length, updated })
}
