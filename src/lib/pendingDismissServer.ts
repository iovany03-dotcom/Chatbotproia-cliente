import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { PENDING_DISMISS_PREFIX } from '@/lib/pendingDismiss'

export type DismissKind = 'cliente' | 'superasistente' | 'promesa' | 'todos'
const KIND_LABEL: Record<DismissKind, string> = {
  cliente: 'cliente sin respuesta',
  superasistente: 'consulta de Súper Asistente',
  promesa: 'prometieron algo y no lo mandaron',
  todos: 'todos sus pendientes'
}

export async function dismissPendingItem(opts: { botId: string; conversationId: string; kind: DismissKind; who: string; via: 'app' | 'api' }): Promise<{ ok: true; closedSuperassistant: boolean } | { ok: false; status: number; error: string }> {
  const { botId, conversationId, kind, via } = opts
  const who = String(opts.who || '').trim() || (via === 'api' ? 'La API' : 'El súper administrador')
  const where = via === 'api' ? 'por API' : 'desde la app'
  const { data: conv } = await supabaseAdmin.from('conversations').select('id').eq('id', conversationId).eq('bot_id', botId).maybeSingle()
  if (!conv) return { ok: false, status: 404, error: 'Conversación no encontrada.' }

  const notes: any[] = [{
    conversation_id: conversationId, bot_id: botId, sender: 'bot', is_internal_note: true,
    content: `${PENDING_DISMISS_PREFIX}: ${who} lo quitó de pendientes (${KIND_LABEL[kind]}) ${where}. No se le mandó nada al cliente.`
  }]

  let closeSuperassistant = kind === 'superasistente'
  if (kind === 'todos') {
    const { data: lastSa } = await supabaseAdmin.from('messages').select('content')
      .eq('conversation_id', conversationId).eq('is_internal_note', true).like('content', '🦸 [Superasistente]:%')
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    closeSuperassistant = String(lastSa?.content || '').startsWith('🦸 [Superasistente]: Avisando al equipo')
  }
  if (closeSuperassistant) {
    notes.push({
      conversation_id: conversationId, bot_id: botId, sender: 'bot', is_internal_note: true,
      content: `🦸 [Superasistente]: Consulta cerrada — pendiente quitado por ${who} ${where} (no se le mandó nada al cliente).`
    })

    const { data: openNotices } = await supabaseAdmin.from('messages').select('id, payload')
      .eq('conversation_id', conversationId).eq('is_internal_note', true)
      .not('payload->>superasistente_admin_phone', 'is', null)
      .order('created_at', { ascending: false }).limit(5)
    for (const n of openNotices || []) {
      if ((n as any).payload?.superasistente_consumed) continue
      await supabaseAdmin.from('messages').update({ payload: { ...((n as any).payload || {}), superasistente_consumed: true } }).eq('id', (n as any).id)
    }
  }
  const { error } = await supabaseAdmin.from('messages').insert(notes)
  if (error) return { ok: false, status: 500, error: error.message }
  return { ok: true, closedSuperassistant: closeSuperassistant }
}
