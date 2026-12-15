import { getActiveGoal } from '@/lib/assistantGoal'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { runFlowEngine } from '@/lib/flowEngine'
import { deliverFlowReplies, isDeliverableChannelType, getBufferedContactMessage } from '@/lib/channelDelivery'

export const dynamic = 'force-dynamic'

const MAX_RETRY_AGE_MS = 24 * 60 * 60 * 1000

async function handle(req: Request) {
  const authHeader = req.headers.get('authorization')
  const accepted = [process.env.CRON_SECRET, process.env.EMAIL_POLL_SECRET].filter(Boolean)
  if (accepted.length && !accepted.some(s => authHeader === `Bearer ${s}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const nowIso = new Date().toISOString()
  const { data: due, error } = await supabaseAdmin
    .from('conversations')
    .select('id, bot_id, contact_id, channel_id, status')
    .not('retry_pending_at', 'is', null)
    .lte('retry_pending_at', nowIso)
    .limit(100)
  if (error) {
    console.error('CRON_RETRY: Error fetching due conversations:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  let retried = 0
  let skipped = 0
  let failed = 0

  for (const conv of due || []) {
    try {

      await supabaseAdmin.from('conversations').update({ retry_pending_at: null }).eq('id', conv.id)

      const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', conv.bot_id).maybeSingle()
      if (!bot?.settings?.aiRetryEnabled) {
        skipped++
        continue
      }

      const { data: contact } = await supabaseAdmin
        .from('contacts')
        .select('id, first_name, last_name, email, whatsapp_id, tags, variables')
        .eq('id', conv.contact_id)
        .maybeSingle()
      if (!contact) {
        skipped++
        continue
      }

      let channel: any = null
      if (conv.channel_id) {
        const { data } = await supabaseAdmin.from('channels').select('*').eq('id', conv.channel_id).maybeSingle()
        channel = data
      }
      if (!channel || !isDeliverableChannelType(channel.type)) {
        skipped++
        continue
      }

      if (conv.status && conv.status !== 'bot') {
        skipped++
        continue
      }
      const { data: lastContact } = await supabaseAdmin.from('messages').select('created_at').eq('conversation_id', conv.id)
        .eq('sender', 'contact').order('created_at', { ascending: false }).limit(1).maybeSingle()

      if (!lastContact?.created_at || Date.now() - new Date(lastContact.created_at).getTime() > MAX_RETRY_AGE_MS) {
        skipped++
        continue
      }

      const { data: operatorAfter } = await supabaseAdmin.from('messages').select('id').eq('conversation_id', conv.id)
        .eq('sender', 'operator').or('is_internal_note.is.null,is_internal_note.eq.false').gt('created_at', lastContact.created_at).limit(1)
      if (operatorAfter && operatorAfter.length > 0) {
        skipped++
        continue
      }

      if (await getActiveGoal(conv.id)) {
        skipped++
        continue
      }

      const { content: bufferedContent } = await getBufferedContactMessage(conv.id)
      if (!bufferedContent.trim()) {
        skipped++
        continue
      }

      const replies = await runFlowEngine({
        conversationId: conv.id,
        contact: {
          id: contact.id,
          first_name: contact.first_name,
          last_name: contact.last_name,
          email: contact.email,
          whatsapp_id: contact.whatsapp_id,
          tags: contact.tags || [],
          variables: contact.variables || {}
        },
        botId: conv.bot_id,
        userMessage: bufferedContent
      })

      const recipientId = channel.type === 'email'
        ? contact.email
        : channel.type === 'instagram' && contact.variables?.instagramSendId
          ? contact.variables.instagramSendId
          : contact.whatsapp_id

      await deliverFlowReplies({ channel, recipientId, replies, botId: conv.bot_id, conversationId: conv.id })
      retried++
    } catch (err) {
      console.error('CRON_RETRY: Exception retrying conversation', conv.id, err)
      failed++
    }
  }

  return NextResponse.json({ ok: true, retried, skipped, failed })
}

export const GET = handle
export const POST = handle
