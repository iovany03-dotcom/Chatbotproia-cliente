import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { normalizeImportedConversation, safeSlice, whatsappIdVariants, RawConversation, SenderMapping, NormalizedMessage } from '@/lib/conversationImport'

const ATTACHMENT_PREVIEW_LABEL: Record<string, string> = {
  image: '📷 Foto', video: '🎥 Video', audio: '🎵 Audio', document: '📄 Archivo'
}
function messagePreview(m: NormalizedMessage): string {
  if (m.content.trim()) return m.content
  const label = m.attachments?.[0] ? ATTACHMENT_PREVIEW_LABEL[m.attachments[0].type] : undefined
  return label || m.content
}
import { getSignedInUser } from '@/lib/serverAuth'
import { isSuperAdminEmail } from '@/lib/authConfig'

export const maxDuration = 60

const IN_QUERY_BATCH_SIZE = 150

async function selectInBatches<T>(
  ids: string[],
  runQuery: (batch: string[]) => PromiseLike<{ data: T[] | null; error: any }>
): Promise<T[]> {
  const results: T[] = []
  for (let i = 0; i < ids.length; i += IN_QUERY_BATCH_SIZE) {
    const batch = ids.slice(i, i + IN_QUERY_BATCH_SIZE)
    const { data, error } = await runQuery(batch)
    if (error) throw new Error(error.message || 'Bad Request')
    results.push(...(data || []))
  }
  return results
}

export async function POST(request: Request) {
  try {

    const user = await getSignedInUser()
    if (!user || !isSuperAdminEmail(user.email)) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    }

    const { botId, tag, defaultStatus, senderMap, conversations } = await request.json() as {
      botId: string
      tag?: string
      defaultStatus?: 'open' | 'resolved' | 'bot'
      senderMap: Record<string, SenderMapping>
      conversations: RawConversation[]
    }

    if (!botId || !Array.isArray(conversations) || conversations.length === 0) {
      return NextResponse.json({ error: 'Falta botId o el arreglo de conversaciones está vacío.' }, { status: 400 })
    }

    const { data: waChannel } = await supabaseAdmin.from('channels').select('id').eq('type', 'whatsapp').eq('bot_id', botId).maybeSingle()

    const status = defaultStatus === 'open' ? 'open' : defaultStatus === 'bot' ? 'bot' : 'resolved'

    const normalizedList = conversations
      .map(raw => normalizeImportedConversation(raw, senderMap || {}))
      .filter(n => n.whatsappId && n.messages.length > 0)
    const conversationsSkipped = conversations.length - normalizedList.length

    if (normalizedList.length === 0) {
      return NextResponse.json({
        ok: true,
        summary: { contactsCreated: 0, contactsFound: 0, conversationsCreated: 0, conversationsReused: 0, messagesInserted: 0, conversationsSkipped, errors: [] }
      })
    }

    const allWhatsappIds = Array.from(new Set(normalizedList.flatMap(n => whatsappIdVariants(n.whatsappId))))
    let existingContacts: { id: string; whatsapp_id: string }[]
    try {
      existingContacts = await selectInBatches(allWhatsappIds, (batch) =>
        supabaseAdmin.from('contacts').select('id, whatsapp_id').eq('bot_id', botId).in('whatsapp_id', batch)
      )
    } catch (err: any) {
      throw new Error(`Buscando contactos existentes: ${err.message}`)
    }
    const contactIdByWhatsappId = new Map<string, string>()
    for (const c of existingContacts) {
      for (const variant of whatsappIdVariants(c.whatsapp_id)) contactIdByWhatsappId.set(variant, c.id)
    }

    const toCreate = Array.from(
      new Map(
        normalizedList
          .filter(n => !contactIdByWhatsappId.has(n.whatsappId))
          .map(n => [n.whatsappId, n])
      ).values()
    )
    if (toCreate.length > 0) {
      const { data: createdContacts, error: createErr } = await supabaseAdmin
        .from('contacts')
        .insert(toCreate.map(n => {
          const nameParts = n.contactName.trim().split(/\s+/)
          const tags = tag ? [tag] : []

          if (n.starred) tags.push('Seguimiento')
          return {
            first_name: nameParts[0] || 'Contacto',
            last_name: nameParts.slice(1).join(' ') || '',
            whatsapp_id: n.whatsappId,
            source_channel: 'whatsapp',
            tags,
            variables: n.starred ? { seguimiento_tipo: 'yellow' } : {},
            bot_id: botId
          }
        }))
        .select('id, whatsapp_id')
      if (createErr) throw new Error(`Creando contactos nuevos: ${createErr.message}`)
      for (const c of (createdContacts || [])) contactIdByWhatsappId.set(c.whatsapp_id, c.id)
    }
    const contactsCreated = toCreate.length
    const preExistingWhatsappIds = new Set(existingContacts.flatMap(c => whatsappIdVariants(c.whatsapp_id)))
    const contactsFound = normalizedList.filter(n => preExistingWhatsappIds.has(n.whatsappId)).length

    const allContactIds = Array.from(new Set(Array.from(contactIdByWhatsappId.values())))
    let existingConvs: { id: string; contact_id: string; last_message_at: string }[]
    try {
      existingConvs = await selectInBatches(allContactIds, (batch) =>
        supabaseAdmin.from('conversations').select('id, contact_id, last_message_at').eq('bot_id', botId).in('contact_id', batch)
      )
    } catch (err: any) {
      throw new Error(`Buscando conversaciones existentes: ${err.message}`)
    }

    existingConvs.sort((a, b) => new Date(a.last_message_at).getTime() - new Date(b.last_message_at).getTime())

    const existingConvIdByContactId = new Map<string, string>(existingConvs.map(c => [c.contact_id, c.id]))

    const toCreateConvs = normalizedList.filter(n => !existingConvIdByContactId.has(contactIdByWhatsappId.get(n.whatsappId) || ''))
    let newlyCreatedConvs: { id: string }[] = []
    if (toCreateConvs.length > 0) {
      const { data, error: convErr } = await supabaseAdmin
        .from('conversations')
        .insert(toCreateConvs.map(n => {
          const lastMessage = n.messages[n.messages.length - 1]

          const convStatus = n.mode === 'bot' ? 'bot'
            : n.mode === 'humano' ? (defaultStatus === 'open' ? 'open' : 'resolved')
            : status
          return {
            contact_id: contactIdByWhatsappId.get(n.whatsappId),
            channel_id: waChannel?.id || null,
            bot_id: botId,
            status: convStatus,
            last_message_preview: safeSlice(messagePreview(lastMessage), 200),
            last_message_at: lastMessage.createdAt
          }
        }))
        .select('id')
      if (convErr) throw new Error(`Creando conversaciones: ${convErr.message}`)
      newlyCreatedConvs = data || []
    }
    const conversationsCreated = newlyCreatedConvs.length
    const conversationsReused = normalizedList.length - conversationsCreated

    let newConvCursor = 0
    const convIdByEntry = normalizedList.map(n => {
      const contactId = contactIdByWhatsappId.get(n.whatsappId) || ''
      const existingId = existingConvIdByContactId.get(contactId)
      if (existingId) return existingId
      return newlyCreatedConvs[newConvCursor++]?.id
    })

    const reusedConvIds = Array.from(new Set(Array.from(existingConvIdByContactId.values())))

    const dedupKey = (conversationId: string, createdAt: string, sender: string, content: string, attachmentUrl?: string) =>
      `${conversationId}|${createdAt}|${sender}|${content.slice(0, 120)}|${attachmentUrl || ''}`
    const alreadyImportedKeys = new Set<string>()
    if (reusedConvIds.length > 0) {
      let existingMessages: { conversation_id: string; sender: string; content: string; created_at: string; attachments: any[] | null }[]
      try {
        existingMessages = await selectInBatches(reusedConvIds, (batch) =>
          supabaseAdmin.from('messages').select('conversation_id, sender, content, created_at, attachments').in('conversation_id', batch)
        )
      } catch (err: any) {
        throw new Error(`Revisando mensajes ya importados: ${err.message}`)
      }
      for (const m of existingMessages) {

        alreadyImportedKeys.add(dedupKey(m.conversation_id, new Date(m.created_at).toISOString(), m.sender, m.content || '', m.attachments?.[0]?.url))
      }
    }

    const messagesPayload: {
      conversation_id: string; bot_id: string; sender: string; content: string; created_at: string
      attachments?: any[]
    }[] = []
    let messagesDeduped = 0
    normalizedList.forEach((n, i) => {
      const convId = convIdByEntry[i]
      if (!convId) return
      n.messages.forEach(m => {
        const attachmentUrl = m.attachments?.[0]?.url
        if (alreadyImportedKeys.has(dedupKey(convId, m.createdAt, m.sender, m.content, attachmentUrl))) {
          messagesDeduped++
          return
        }
        messagesPayload.push({
          conversation_id: convId,
          bot_id: botId,
          sender: m.sender,
          content: m.content,
          created_at: m.createdAt,
          attachments: m.attachments?.length ? m.attachments : undefined
        })
      })
    })

    const CHUNK_SIZE = 500
    const messageErrors: string[] = []
    for (let i = 0; i < messagesPayload.length; i += CHUNK_SIZE) {
      const chunk = messagesPayload.slice(i, i + CHUNK_SIZE)
      const { error: msgErr } = await supabaseAdmin.from('messages').insert(chunk)
      if (msgErr) {
        for (const row of chunk) {
          const { error: rowErr } = await supabaseAdmin.from('messages').insert(row)
          if (rowErr) {
            console.error('IMPORT_CONVERSATIONS: Fila de mensaje rechazada:', rowErr.message, JSON.stringify(row).slice(0, 300))
            messageErrors.push(rowErr.message)
          }
        }
      }
    }

    return NextResponse.json({
      ok: true,
      summary: {
        contactsCreated,
        contactsFound,
        conversationsCreated,
        conversationsReused,
        messagesInserted: messagesPayload.length - messageErrors.length,
        messagesDeduped,
        conversationsSkipped,
        errors: messageErrors
      }
    })
  } catch (err: any) {
    console.error('IMPORT_CONVERSATIONS: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado al importar conversaciones.' }, { status: 500 })
  }
}
