import type { SequenceStep } from '@/types'

const DELAY_MS: Record<string, number> = {
  'inmediatamente': 0,
  'después de 1 hora': 60 * 60 * 1000,

  'después de 23 horas': 23 * 60 * 60 * 1000,
  'después de 24 horas': 24 * 60 * 60 * 1000,

  'después de 2 días': 2 * 24 * 60 * 60 * 1000,
  'después de 3 días': 3 * 24 * 60 * 60 * 1000,
  'después de 4 días': 4 * 24 * 60 * 60 * 1000,
  'después de 7 días': 7 * 24 * 60 * 60 * 1000,
}

export function delayToMs(delay: string): number {
  return DELAY_MS[delay] ?? 0
}

export function computeNextSendAt(delay: string, from: Date = new Date()): string {
  return new Date(from.getTime() + delayToMs(delay)).toISOString()
}

async function enrollContact(supabase: any, seq: any, contactId: string, botId: string) {
  const steps: SequenceStep[] = seq.steps || []
  if (steps.length === 0) return

  const { data: existing } = await supabase
    .from('sequence_enrollments')
    .select('id')
    .eq('sequence_id', seq.id)
    .eq('contact_id', contactId)
    .maybeSingle()
  if (existing) return

  const { error } = await supabase.from('sequence_enrollments').insert({
    sequence_id: seq.id,
    bot_id: botId,
    contact_id: contactId,
    current_step: 0,
    next_send_at: computeNextSendAt(steps[0].delay),
    status: 'active'
  })
  if (error) console.error('SEQUENCES: Error creating enrollment:', error)
}

export async function enrollContactForAddedTags(
  supabase: any,
  botId: string | null | undefined,
  contactId: string,
  addedTags: string[]
): Promise<void> {
  if (!botId || addedTags.length === 0) return
  try {
    const { data: matches } = await supabase
      .from('message_sequences')
      .select('*')
      .eq('bot_id', botId)
      .eq('active', true)
      .eq('trigger_type', 'tag')
      .in('trigger_tag', addedTags)
    if (!matches || matches.length === 0) return
    for (const seq of matches) {
      await enrollContact(supabase, seq, contactId, botId)
    }
  } catch (e) {
    console.error('SEQUENCES: Error enrolling contact for added tags:', e)
  }
}

export async function enrollContactInSequenceById(
  supabase: any,
  sequenceId: string,
  contactId: string,
  botId: string
): Promise<void> {
  if (!sequenceId) return
  try {
    const { data: seq } = await supabase.from('message_sequences').select('*').eq('id', sequenceId).single()
    if (!seq || seq.active === false) return
    await enrollContact(supabase, seq, contactId, botId)
  } catch (e) {
    console.error('SEQUENCES: Error enrolling contact by sequence id:', e)
  }
}
