import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getSignedInUser } from '@/lib/serverAuth'
import { findAdminForUser, canAdminDismissPending } from '@/lib/adminPermissions'
import { authenticatePublicApi } from '@/lib/publicApiAuth'
import { dismissPendingItem, type DismissKind } from '@/lib/pendingDismissServer'

const APP_KINDS: DismissKind[] = ['cliente', 'superasistente', 'promesa']
const API_KINDS: Record<string, DismissKind> = { piloto_automatico: 'cliente', promesa: 'promesa', super_asistente: 'superasistente', todos: 'todos' }

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))

  if (request.headers.get('x-access-token') && !body?.botId) {
    const auth = await authenticatePublicApi(request)
    if ('error' in auth) return auth.error
    const conversationId = String(body?.conversation_id || '').trim()
    if (!/^[0-9a-f-]{36}$/i.test(conversationId)) return NextResponse.json({ error: 'Falta conversation_id (el id de GET /copilot/pending o GET /conversations).' }, { status: 400 })
    const tipo = String(body?.tipo || 'todos').trim().toLowerCase()
    const kind = API_KINDS[tipo]
    if (!kind) return NextResponse.json({ error: 'tipo debe ser piloto_automatico, promesa, super_asistente o todos.' }, { status: 400 })
    const result = await dismissPendingItem({ botId: auth.bot.id, conversationId, kind, who: String(body?.quitado_por || '').slice(0, 80), via: 'api' })
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json({ ok: true, conversation_id: conversationId, tipo, cerro_consulta_super_asistente: result.closedSuperassistant })
  }

  const botId = String(body?.botId || '')
  const conversationId = String(body?.conversationId || '')
  const kind: DismissKind = APP_KINDS.includes(body?.kind) ? body.kind : 'cliente'
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  if (!conversationId) return NextResponse.json({ error: 'Falta conversationId.' }, { status: 400 })

  const user = await getSignedInUser()
  const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
  const admin = user ? findAdminForUser(bot?.settings, { id: user.id, email: user.email }) : null
  if (!canAdminDismissPending(admin, user?.email)) {
    return NextResponse.json({ error: 'No tienes permiso para quitar pendientes (Ajustes → Administradores → "Puede quitar pendientes del Copiloto").' }, { status: 403 })
  }
  const who = String(admin?.name || user?.email || 'el súper administrador').trim()
  const result = await dismissPendingItem({ botId, conversationId, kind, who, via: 'app' })
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json({ ok: true })
}
