import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { botCan } from '@/lib/billing'
import { PHONE_CONTEXT_VARIABLE, PHONE_CONTEXT_META_VARIABLE, PHONE_CONTEXT_MAX_CHARS } from '@/lib/phoneContext'

export const dynamic = 'force-dynamic'

async function loadConversation(botId: string, conversationId: string) {
  const { data: conv } = await supabaseAdmin.from('conversations').select('id, bot_id, contact_id').eq('id', conversationId).maybeSingle()
  if (!conv || conv.bot_id !== botId || !conv.contact_id) return null
  const { data: contact } = await supabaseAdmin.from('contacts').select('id, variables').eq('id', conv.contact_id).maybeSingle()
  return contact ? { conv, contact } : null
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const botId = searchParams.get('botId')
  const conversationId = searchParams.get('conversationId')
  if (!botId || !conversationId) return NextResponse.json({ error: 'Falta botId o conversationId.' }, { status: 400 })
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  const loaded = await loadConversation(botId, conversationId)
  if (!loaded) return NextResponse.json({ context: '', meta: null })
  const vars = (loaded.contact.variables || {}) as Record<string, any>
  return NextResponse.json({ context: String(vars[PHONE_CONTEXT_VARIABLE] || ''), meta: vars[PHONE_CONTEXT_META_VARIABLE] || null })
}

export async function POST(request: Request) {
  try {
    const { botId, conversationId, context, adminName } = await request.json()
    if (!botId || !conversationId) return NextResponse.json({ error: 'Falta botId o conversationId.' }, { status: 400 })
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
    if (!bot) return NextResponse.json({ error: 'Bot no encontrado.' }, { status: 404 })
    if (bot.settings?.aiTools?.phoneContext !== true) {
      return NextResponse.json({ error: 'La herramienta "Contexto telefónico" está apagada — enciéndela en Súper Asistente.' }, { status: 400 })
    }
    if (!(await botCan(botId, 'superAssistant'))) {
      return NextResponse.json({ error: 'Tu paquete no incluye Súper Asistente (disponible desde Business).' }, { status: 403 })
    }

    const text = String(context || '').trim()
    if (text.length > PHONE_CONTEXT_MAX_CHARS) {
      return NextResponse.json({ error: `El contexto es demasiado largo (máximo ${PHONE_CONTEXT_MAX_CHARS} caracteres).` }, { status: 400 })
    }
    const loaded = await loadConversation(botId, conversationId)
    if (!loaded) return NextResponse.json({ error: 'Conversación no encontrada.' }, { status: 404 })

    const { data: fresh } = await supabaseAdmin.from('contacts').select('variables').eq('id', loaded.contact.id).maybeSingle()
    const vars: Record<string, any> = { ...((fresh?.variables || loaded.contact.variables || {}) as Record<string, any>) }
    const by = typeof adminName === 'string' && adminName.trim() ? adminName.trim() : null
    if (text) {
      vars[PHONE_CONTEXT_VARIABLE] = text
      vars[PHONE_CONTEXT_META_VARIABLE] = { by, at: new Date().toISOString() }
    } else {
      delete vars[PHONE_CONTEXT_VARIABLE]
      delete vars[PHONE_CONTEXT_META_VARIABLE]
    }
    const { error } = await supabaseAdmin.from('contacts').update({ variables: vars }).eq('id', loaded.contact.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    await supabaseAdmin.from('messages').insert({
      conversation_id: conversationId,
      bot_id: botId,
      sender: 'bot',
      is_internal_note: true,
      content: text
        ? `📞 [Contexto telefónico]${by ? ` — ${by}` : ''}: ${text}`
        : `📞 [Contexto telefónico]: Borrado${by ? ` por ${by}` : ''}.`
    })
    return NextResponse.json({ context: text, meta: text ? vars[PHONE_CONTEXT_META_VARIABLE] : null })
  } catch (err: any) {
    console.error('Error in POST /api/superasistente/phone-context:', err)
    return NextResponse.json({ error: err.message || 'Error interno al guardar el contexto telefónico.' }, { status: 500 })
  }
}
