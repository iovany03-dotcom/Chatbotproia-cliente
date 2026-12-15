import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getSignedInUser } from '@/lib/serverAuth'
import { findAdminForUser } from '@/lib/adminPermissions'

export type QuoteSendKind = 'pdf_correo' | 'cotizador'

export async function resolveActingAdmin(botId: string, settings?: any): Promise<{ name: string | null; email: string | null }> {
  try {
    const user = await getSignedInUser()
    if (!user) return { name: null, email: null }
    let botSettings = settings
    if (!botSettings) {
      const { data } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
      botSettings = data?.settings || {}
    }
    const admin = findAdminForUser(botSettings, { id: user.id, email: user.email })
    const name = String(admin?.name || '').trim() || null
    return { name: name || user.email, email: user.email }
  } catch {
    return { name: null, email: null }
  }
}

export async function logQuoteSend(entry: {
  botId: string
  conversationId?: string | null
  kind: QuoteSendKind
  sentBy?: string | null
  sentByEmail?: string | null
  via?: string | null
  recipient?: string | null
  total?: number | null
  currency?: string | null
  quoteId?: string | null
  fileName?: string | null
  fileUrl?: string | null
}): Promise<void> {
  try {
    await supabaseAdmin.from('quote_send_log').insert({
      bot_id: entry.botId,
      conversation_id: entry.conversationId || null,
      kind: entry.kind,
      sent_by: entry.sentBy || null,
      sent_by_email: entry.sentByEmail || null,
      via: entry.via || null,
      recipient: entry.recipient || null,
      total: entry.total ?? null,
      currency: entry.currency || null,
      quote_id: entry.quoteId || null,
      file_name: entry.fileName || null,
      file_url: entry.fileUrl || null
    })
  } catch (err) {
    console.error('QUOTE_SEND_LOG: no se pudo guardar el registro:', err)
  }
}
