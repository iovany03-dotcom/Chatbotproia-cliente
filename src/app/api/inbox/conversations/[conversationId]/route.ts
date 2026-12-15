import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { findAdminForUser, hasInboxPermission, type InboxPermission } from '@/lib/adminPermissions'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

export const dynamic = 'force-dynamic'

type RouteContext = {
  params: Promise<{ conversationId: string }>
}

function formatContactDate(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Mexico_City',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date)
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value || ''
  return `${value('day')}/${value('month')}/${value('year')} ${value('hour')}:${value('minute')}`
}

async function getSignedInUser(): Promise<{ id: string; email: string | null } | null> {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return cookieStore.get(name)?.value
        },
        set(name: string, value: string, options: any) {
          cookieStore.set({ name, value, ...options })
        },
        remove(name: string, options: any) {
          cookieStore.set({ name, value: '', ...options })
        }
      }
    }
  )

  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user?.id) return null
  return { id: user.id, email: (user.email || '').trim().toLowerCase() || null }
}

async function authorizeConversation(conversationId: string, permission: InboxPermission, clientBotId?: string | null) {
  const user = await getSignedInUser()
  if (!user) {
    return { response: NextResponse.json({ error: 'Tu sesión no es válida.' }, { status: 401 }) }
  }
  const email = user.email

  const { data: conversation, error: conversationError } = await supabaseAdmin
    .from('conversations')
    .select('id, contact_id, bot_id')
    .eq('id', conversationId)
    .maybeSingle()

  if (conversationError) throw conversationError
  if (!conversation) {
    return { response: NextResponse.json({ error: 'La conversación no existe.' }, { status: 404 }) }
  }

  let botId = conversation.bot_id as string | null
  if (!botId && conversation.contact_id) {
    const { data: contact, error: contactError } = await supabaseAdmin
      .from('contacts')
      .select('bot_id')
      .eq('id', conversation.contact_id)
      .maybeSingle()
    if (contactError) throw contactError
    botId = contact?.bot_id || null
  }

  if (!botId && clientBotId) {
    const { data: claimedBot, error: claimedBotError } = await supabaseAdmin
      .from('bots')
      .select('id, settings')
      .eq('id', clientBotId)
      .maybeSingle()
    if (claimedBotError) throw claimedBotError
    if (claimedBot) {
      const claimedAdmin = findAdminForUser(claimedBot.settings, user)
      if (hasInboxPermission(claimedAdmin, permission, email)) {
        botId = clientBotId
        await supabaseAdmin.from('conversations').update({ bot_id: botId }).eq('id', conversationId).is('bot_id', null)
        if (conversation.contact_id) {
          await supabaseAdmin.from('contacts').update({ bot_id: botId }).eq('id', conversation.contact_id).is('bot_id', null)
        }
        return { conversation, botId, email }
      }
    }
  }

  if (!botId) {
    return { response: NextResponse.json({ error: 'La conversación no está asociada a una cuenta.' }, { status: 409 }) }
  }

  const { data: bot, error: botError } = await supabaseAdmin
    .from('bots')
    .select('id, settings')
    .eq('id', botId)
    .maybeSingle()

  if (botError) throw botError
  if (!bot) {
    return { response: NextResponse.json({ error: 'La cuenta de esta conversación no existe.' }, { status: 404 }) }
  }

  const admin = findAdminForUser(bot.settings, user)
  if (!hasInboxPermission(admin, permission, email)) {
    return { response: NextResponse.json({ error: 'No tienes permiso para realizar esta acción.' }, { status: 403 }) }
  }

  return { conversation, botId, email }
}

export async function POST(request: Request, { params }: RouteContext) {
  let body: any
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'La solicitud no es válida.' }, { status: 400 })
  }

  if (body?.action !== 'reset' && body?.action !== 'clear-history') {
    return NextResponse.json({ error: 'La acción solicitada no es válida.' }, { status: 400 })
  }

  try {
    const { conversationId } = await params
    const authorization = await authorizeConversation(conversationId, 'inboxCanResetConversations', body?.botId)
    if ('response' in authorization) return authorization.response

    const { conversation } = authorization
    const now = new Date()
    const contactDate = formatContactDate(now)
    const lastMessageAt = now.toISOString()

    const { error: messagesError } = await supabaseAdmin
      .from('messages')
      .delete()
      .eq('conversation_id', conversation.id)
    if (messagesError) throw messagesError

    if (body.action === 'reset') {
      const { error: contactError } = await supabaseAdmin
        .from('contacts')
        .update({ variables: { contact_date: contactDate }, tags: [] })
        .eq('id', conversation.contact_id)
      if (contactError) throw contactError
    }

    const { error: conversationError } = await supabaseAdmin
      .from('conversations')
      .update({
        current_node_id: null,
        status: 'bot',
        last_message_preview: body.action === 'reset' ? 'Conversación reiniciada' : 'Historial borrado',
        last_message_at: lastMessageAt
      })
      .eq('id', conversation.id)
    if (conversationError) throw conversationError

    return NextResponse.json({ ok: true, action: body.action, contactDate, lastMessageAt })
  } catch (error: any) {
    console.error('INBOX_RESET_FAILED:', error?.message || error)
    return NextResponse.json({ error: 'No se pudo reiniciar la conversación.' }, { status: 500 })
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    const { conversationId } = await params
    const clientBotId = new URL(request.url).searchParams.get('botId')
    const authorization = await authorizeConversation(conversationId, 'inboxCanDeleteConversations', clientBotId)
    if ('response' in authorization) return authorization.response

    const { conversation } = authorization
    const { error } = await supabaseAdmin
      .from('contacts')
      .delete()
      .eq('id', conversation.contact_id)
    if (error) throw error

    return NextResponse.json({ ok: true })
  } catch (error: any) {
    console.error('INBOX_DELETE_FAILED:', error?.message || error)
    return NextResponse.json({ error: 'No se pudo eliminar la conversación.' }, { status: 500 })
  }
}
