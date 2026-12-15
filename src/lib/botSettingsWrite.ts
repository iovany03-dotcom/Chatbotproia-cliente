import { supabaseAdmin } from '@/lib/supabaseAdmin'

const MAX_ATTEMPTS = 4

export async function patchBotSettings(
  botId: string,
  build: (freshSettings: Record<string, any>) => Record<string, any> | null | undefined,
  client: any = supabaseAdmin
): Promise<{ ok: boolean; settings?: Record<string, any>; error?: string }> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const { data: fresh, error: readErr } = await client.from('bots').select('settings, updated_at').eq('id', botId).maybeSingle()
    if (readErr) return { ok: false, error: readErr.message }
    if (!fresh) return { ok: false, error: 'No se encontró el bot.' }
    const freshSettings: Record<string, any> = fresh.settings || {}
    const patch = build(freshSettings)
    if (!patch) return { ok: true, settings: freshSettings }
    const next = { ...freshSettings, ...patch }
    let query = client.from('bots').update({ settings: next }).eq('id', botId)
    query = fresh.updated_at ? query.eq('updated_at', fresh.updated_at) : query
    const { data: rows, error: updErr } = await query.select('id')
    if (updErr) return { ok: false, error: updErr.message }
    if (rows && rows.length > 0) return { ok: true, settings: next }
  }
  return { ok: false, error: 'La configuración del bot cambió varias veces seguidas mientras se guardaba; intenta de nuevo.' }
}
