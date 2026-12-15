import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { rehostImageUrl } from '@/lib/imageOptimize'

export const dynamic = 'force-dynamic'

export const maxDuration = 300

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const botId = body?.botId
  if (!botId) return NextResponse.json({ error: 'Falta botId' }, { status: 400 })
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError

  const folderId = body?.folderId ? String(body.folderId) : null

  let query = supabaseAdmin
    .from('media_items')
    .select('id, name, url')
    .eq('bot_id', botId)
    .ilike('url', '%.webp%')
  if (folderId) query = query.eq('folder_id', folderId)

  const { data: rows, error } = await query
  if (error) {
    return NextResponse.json({ error: 'No se pudo leer la biblioteca de Medios.' }, { status: 500 })
  }

  const items = (rows || []).filter(r => /\.webp($|[?#])/i.test(r.url || ''))
  if (items.length === 0) {
    return NextResponse.json({ total: 0, converted: 0, failed: 0 })
  }

  let converted = 0
  const failed: string[] = []
  for (const item of items) {
    const newUrl = await rehostImageUrl(item.url, `medios-${item.id}`)
    if (!newUrl) {
      failed.push(item.name || item.id)
      continue
    }
    const { error: updateError } = await supabaseAdmin
      .from('media_items')
      .update({ url: newUrl, updated_at: new Date().toISOString() })
      .eq('id', item.id)
    if (updateError) {
      failed.push(item.name || item.id)
      continue
    }
    converted++
  }

  return NextResponse.json({ total: items.length, converted, failed: failed.length, failedNames: failed })
}
