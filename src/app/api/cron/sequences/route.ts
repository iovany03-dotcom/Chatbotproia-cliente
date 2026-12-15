import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { computeNextSendAt } from '@/lib/sequences'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization')
  const expected = process.env.CRON_SECRET
  if (expected && authHeader !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const nowIso = new Date().toISOString()
  const { data: due, error } = await supabaseAdmin
    .from('sequence_enrollments')
    .select('*, message_sequences(*), contacts(*)')
    .eq('status', 'active')
    .lte('next_send_at', nowIso)
    .limit(200)

  if (error) {
    console.error('CRON_SEQUENCES: Error fetching due enrollments:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  let sent = 0
  let failed = 0
  let completed = 0

  for (const enrollment of due || []) {
    const seq = (enrollment as any).message_sequences
    const contact = (enrollment as any).contacts
    if (!seq || !contact) {
      await supabaseAdmin.from('sequence_enrollments').update({ status: 'cancelled', next_send_at: null }).eq('id', enrollment.id)
      continue
    }

    const steps = seq.steps || []
    const step = steps[enrollment.current_step]
    if (!step) {
      await supabaseAdmin.from('sequence_enrollments').update({ status: 'completed', next_send_at: null }).eq('id', enrollment.id)
      completed++
      continue
    }

    const ok = await sendSequenceMessage(enrollment.bot_id, contact, step.message)
    if (!ok) {
      failed++

      await supabaseAdmin.from('sequence_enrollments').update({
        next_send_at: new Date(Date.now() + 15 * 60 * 1000).toISOString()
      }).eq('id', enrollment.id)
      continue
    }

    sent++
    const nextStepIndex = enrollment.current_step + 1
    const nextStep = steps[nextStepIndex]
    if (nextStep) {
      await supabaseAdmin.from('sequence_enrollments').update({
        current_step: nextStepIndex,
        next_send_at: computeNextSendAt(nextStep.delay),
        updated_at: new Date().toISOString()
      }).eq('id', enrollment.id)
    } else {
      await supabaseAdmin.from('sequence_enrollments').update({
        current_step: nextStepIndex,
        status: 'completed',
        next_send_at: null,
        updated_at: new Date().toISOString()
      }).eq('id', enrollment.id)
      completed++
    }
  }

  return NextResponse.json({ ok: true, processed: (due || []).length, sent, failed, completed })
}

async function sendSequenceMessage(botId: string, contact: any, message: string): Promise<boolean> {
  try {
    const { data: channels } = await supabaseAdmin
      .from('channels')
      .select('*')
      .eq('bot_id', botId)
      .eq('type', 'whatsapp')
      .limit(1)
    const channel = channels?.[0]

    const phoneId = channel?.credentials?.connectedWhatsAppPhoneId
    const token = channel?.credentials?.connectedWhatsAppToken
    const to = contact.whatsapp_id

    if (!phoneId || !token || !to) {
      console.warn('CRON_SEQUENCES: Missing WhatsApp channel/phone for contact', contact.id)
      return false
    }

    const resolvedMessage = String(message || '')
      .replace(/\{\{first_name\}\}/g, contact.first_name || '')
      .replace(/\{\{last_name\}\}/g, contact.last_name || '')

    const sendRes = await fetch(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: to.replace('+', ''),
        type: 'text',
        text: { body: resolvedMessage }
      })
    })
    if (!sendRes.ok) {
      console.error('CRON_SEQUENCES: Failed to send WhatsApp message:', await sendRes.text())
      return false
    }

    const { data: convRows } = await supabaseAdmin
      .from('conversations')
      .select('id')
      .eq('contact_id', contact.id)
      .order('last_message_at', { ascending: false })
      .limit(1)
    const conv = convRows?.[0]

    if (conv) {
      await supabaseAdmin.from('messages').insert({
        conversation_id: conv.id,
        bot_id: botId,
        sender: 'bot',
        content: resolvedMessage
      })
      await supabaseAdmin.from('conversations').update({
        last_message_preview: resolvedMessage,
        last_message_at: new Date().toISOString()
      }).eq('id', conv.id)
    }

    return true
  } catch (e) {
    console.error('CRON_SEQUENCES: Exception sending sequence message:', e)
    return false
  }
}
