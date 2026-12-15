import { NextResponse } from 'next/server'
import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { runFlowEngine, logBotError } from '@/lib/flowEngine'
import { deliverFlowReplies } from '@/lib/channelDelivery'
import { detectSpamEmail } from '@/lib/cognitiveTools'
import { resolveToolProviderModel } from '@/lib/aiProviders'
import { collectInboundEmailFiles, storeInboundEmailFiles, type InboundEmailFile } from '@/lib/emailInboundAttachments'

export const dynamic = 'force-dynamic'

export const maxDuration = 300

const MAX_MESSAGES_PER_CHANNEL = 20

const BACKFILL_DAYS = 30

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

async function pollEmailChannel(channel: any): Promise<{ processed: number; errors: number }> {
  const creds = channel.credentials || {}
  if (!creds.imapHost || !creds.email || !creds.emailPasswordEncrypted) {
    return { processed: 0, errors: 0 }
  }

  const { decrypt } = await import('@/lib/crypto')
  let password: string
  try {
    password = decrypt(creds.emailPasswordEncrypted)
  } catch (err: any) {
    console.error('EMAIL_POLL: No se pudo descifrar la contraseña del canal', channel.id, err?.message)
    return { processed: 0, errors: 1 }
  }

  const client = new ImapFlow({
    host: creds.imapHost,
    port: Number(creds.imapPort) || 993,
    secure: Number(creds.imapPort) !== 143,
    auth: { user: creds.email, pass: password },
    logger: false
  })

  let processed = 0
  let errors = 0
  const credsPatch: Record<string, any> = {}

  const pollSince = creds.pollSince ? new Date(creds.pollSince) : new Date(channel.created_at)
  const backfillSince = new Date(Math.max(pollSince.getTime(), Date.now() - BACKFILL_DAYS * 24 * 60 * 60 * 1000))
  const ownAddress = String(creds.email || '').trim().toLowerCase()

  const readFolder = async (path: string, key: 'inbox' | 'sent', handle: (parsed: any, seen: boolean, backfill: boolean) => Promise<void>) => {
    const lock = await client.getMailboxLock(path)
    try {
      const mailbox: any = client.mailbox
      const uidValidity = String(mailbox?.uidValidity ?? '')
      const lastUidKey = `${key}LastUid`
      const validityKey = `${key}UidValidity`
      const backfillKey = `${key}BackfillUntil`
      const lastUid = Number(creds[lastUidKey]) || 0
      const initializing = !lastUid || String(creds[validityKey] || '') !== uidValidity

      const backfillUntil = initializing ? Math.max(0, Number(mailbox?.uidNext || 1) - 1) : (Number(creds[backfillKey]) || 0)
      let uids: number[] = initializing
        ? ((await client.search({ since: backfillSince }, { uid: true })) || [])
        : ((await client.search({ uid: `${lastUid + 1}:*` }, { uid: true })) || []).filter((u: number) => u > lastUid)
      uids = uids.sort((a, b) => a - b).slice(0, MAX_MESSAGES_PER_CHANNEL)
      let maxUid = initializing ? 0 : lastUid
      for (const uid of uids) {
        try {
          const meta: any = await client.fetchOne(String(uid), { flags: true }, { uid: true })
          const seen = !!meta?.flags?.has?.('\\Seen')
          const { content } = await client.download(String(uid), undefined, { uid: true })
          const chunks: Buffer[] = []
          for await (const chunk of content) chunks.push(chunk as Buffer)
          const parsed = await simpleParser(Buffer.concat(chunks))
          const isBackfill = uid <= backfillUntil
          await handle(parsed, seen, isBackfill)

          if (key === 'inbox' && !seen && !isBackfill) await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true })
          processed++
        } catch (err: any) {
          console.error('EMAIL_POLL: Error procesando uid', uid, 'de', path, 'del canal', channel.id, err?.message || err)
          errors++
        }
        maxUid = Math.max(maxUid, uid)
      }

      if (uids.length < MAX_MESSAGES_PER_CHANNEL && mailbox?.uidNext) maxUid = Math.max(maxUid, Number(mailbox.uidNext) - 1)
      credsPatch[lastUidKey] = maxUid
      credsPatch[validityKey] = uidValidity
      credsPatch[backfillKey] = backfillUntil
    } finally {
      lock.release()
    }
  }

  try {
    await client.connect()

    await readFolder('INBOX', 'inbox', async (parsed, seen, backfill) => {
      const fromAddress = parsed.from?.value?.[0]?.address?.trim().toLowerCase()
      if (!fromAddress || fromAddress === ownAddress) return
      await processInboundEmail({
        channel,
        fromAddress,
        fromName: parsed.from?.value?.[0]?.name?.trim() || fromAddress.split('@')[0],
        subject: parsed.subject || '(sin asunto)',
        textBody: parsed.text?.trim() || (parsed.html ? stripHtml(String(parsed.html)) : '') || '(sin contenido)',
        htmlBody: parsed.html ? String(parsed.html) : null,
        messageIdHeader: parsed.messageId || null,
        files: collectInboundEmailFiles(parsed.attachments),

        recordOnly: seen || backfill,
        sentAt: parsed.date instanceof Date ? parsed.date : null
      })
    })

    try {
      const folders: any[] = await client.list()
      const sent = folders.find(f => f?.specialUse === '\\Sent') || folders.find(f => /^(inbox[./])?(sent|enviados|sent items|sent messages)$/i.test(String(f?.path || '')))
      if (sent?.path) {
        await readFolder(String(sent.path), 'sent', async (parsed) => {
          const to = parsed.to?.value?.[0] || (Array.isArray(parsed.to) ? parsed.to[0]?.value?.[0] : null)
          const toAddress = String(to?.address || '').trim().toLowerCase()
          if (!toAddress || toAddress === ownAddress) return
          await recordOutboundEmail({
            channel,
            toAddress,
            toName: String(to?.name || '').trim() || toAddress.split('@')[0],
            subject: parsed.subject || '(sin asunto)',
            textBody: parsed.text?.trim() || (parsed.html ? stripHtml(String(parsed.html)) : '') || '(sin contenido)',
            htmlBody: parsed.html ? String(parsed.html) : null,
            messageIdHeader: parsed.messageId || null,
            sentAt: parsed.date instanceof Date ? parsed.date : null,

            files: collectInboundEmailFiles(parsed.attachments)
          })
        })
      }
    } catch (err: any) {
      console.error('EMAIL_POLL: Error leyendo la carpeta de Enviados del canal', channel.id, err?.message || err)
      errors++
    }

    await client.logout()
  } catch (err: any) {
    console.error('EMAIL_POLL: Error conectando al canal', channel.id, err?.message || err)
    try { client.close() } catch {}
    errors++
  }

  if (Object.keys(credsPatch).length > 0) {
    const { data: fresh } = await supabaseAdmin.from('channels').select('credentials').eq('id', channel.id).maybeSingle()
    await supabaseAdmin.from('channels').update({ credentials: { ...(fresh?.credentials || {}), ...credsPatch } }).eq('id', channel.id)
  }

  return { processed, errors }
}

async function processInboundEmail(opts: {
  channel: any
  fromAddress: string
  fromName: string
  subject: string
  textBody: string
  htmlBody: string | null
  messageIdHeader: string | null
  files?: InboundEmailFile[]

  recordOnly?: boolean
  sentAt?: Date | null
}): Promise<void> {
  const { channel, fromAddress, fromName, subject, textBody, htmlBody, messageIdHeader } = opts
  const atIso = (opts.sentAt && !Number.isNaN(opts.sentAt.getTime()) ? opts.sentAt : new Date()).toISOString()
  const files = opts.files || []
  const botId = channel.bot_id
  if (!botId) return

  const { data: botRow } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
  const botSettings = botRow?.settings || {}

  const aiRepliesEnabled = botSettings.emailAiRepliesEnabled !== false
  let isSpam = false
  try {
    const spamCfg = resolveToolProviderModel(botSettings, 'emailSpamFilter')
    if (spamCfg) isSpam = await detectSpamEmail(spamCfg, { fromAddress, fromName, subject, textBody })
  } catch (err: any) {
    console.error('EMAIL_POLL: Error clasificando spam:', err?.message || err)
  }

  let { data: contact } = await supabaseAdmin
    .from('contacts')
    .select('*')
    .eq('bot_id', botId)
    .eq('email', fromAddress)
    .maybeSingle()

  if (!contact) {
    const [first, ...rest] = fromName.split(' ')
    const { data: newContact, error: createErr } = await supabaseAdmin
      .from('contacts')
      .insert({
        first_name: first || fromAddress,
        last_name: rest.join(' ') || null,
        email: fromAddress,
        source_channel: 'email',
        bot_id: botId,
        variables: {}
      })
      .select('*')
      .single()
    if (createErr) {
      console.error('EMAIL_POLL: Error creando contacto:', createErr)
      return
    }
    contact = newContact
  }

  let { data: conversation } = await supabaseAdmin
    .from('conversations')
    .select('*')
    .eq('contact_id', contact.id)
    .eq('channel_id', channel.id)
    .maybeSingle()

  if (!conversation) {
    const { data: newConv, error: createConvErr } = await supabaseAdmin
      .from('conversations')
      .insert({
        contact_id: contact.id,
        channel_id: channel.id,
        bot_id: botId,
        status: 'bot',
        last_message_preview: textBody,
        last_message_at: new Date().toISOString()
      })
      .select('*')
      .single()
    if (createConvErr) {
      console.error('EMAIL_POLL: Error creando conversación:', createConvErr)
      return
    }
    conversation = newConv
  }

  const { data: insertedRows, error: upsertErr } = await supabaseAdmin
    .from('messages')
    .upsert({
      conversation_id: conversation.id,
      bot_id: botId,
      sender: 'contact',
      content: textBody,
      subject,
      html_body: htmlBody,
      created_at: atIso,
      external_id: messageIdHeader || undefined
    }, { onConflict: 'external_id', ignoreDuplicates: true })
    .select('id')

  if (upsertErr) {
    console.error('EMAIL_POLL: Error guardando mensaje:', upsertErr)
    return
  }
  if (messageIdHeader && (!insertedRows || insertedRows.length === 0)) {

    return
  }

  let attachmentsNote = ''
  if (files.length > 0) {
    try {
      const { stored, skipped } = await storeInboundEmailFiles(files, `${Date.now()}`)
      const messageId = insertedRows?.[0]?.id
      if (stored.length > 0 && messageId) {
        await supabaseAdmin.from('messages').update({ attachments: stored }).eq('id', messageId)
      }
      const names = [...stored.map(a => a.name), ...skipped.map(n => `${n} (no se pudo guardar)`)]
      if (names.length > 0) attachmentsNote = `\n\n[Archivos adjuntos del cliente: ${names.join(', ')}]`
    } catch (err: any) {
      console.error('EMAIL_POLL: Error guardando adjuntos del correo:', err?.message || err)
    }
  }

  if (!conversation.last_message_at || new Date(conversation.last_message_at).getTime() <= new Date(atIso).getTime()) {
    await supabaseAdmin
      .from('conversations')
      .update({ last_message_preview: textBody, last_message_at: atIso })
      .eq('id', conversation.id)
  }

  const newTags = [...(contact.tags || [])]
  if (!opts.recordOnly && !newTags.includes('No leído')) newTags.push('No leído')
  if (isSpam && !newTags.includes('Spam')) newTags.push('Spam')
  if (newTags.length !== (contact.tags || []).length) {
    await supabaseAdmin.from('contacts').update({ tags: newTags }).eq('id', contact.id)
  }

  if (isSpam || !aiRepliesEnabled || opts.recordOnly) return

  if (conversation.status !== 'bot') return

  try {
    const replies = await runFlowEngine({
      conversationId: conversation.id,
      contact: {
        id: contact.id,
        first_name: contact.first_name,
        last_name: contact.last_name,
        email: contact.email,
        whatsapp_id: contact.whatsapp_id,
        tags: contact.tags || [],
        variables: contact.variables || {}
      },
      botId,
      userMessage: `${textBody}${attachmentsNote}`,
      messageType: 'Texto',
      channelType: 'email'
    })
    await deliverFlowReplies({ channel, recipientId: contact.email, replies, botId, conversationId: conversation.id })
  } catch (err: any) {
    console.error('EMAIL_POLL: Error corriendo el motor de flujos:', err?.message || err)
    await logBotError({ botId, conversationId: conversation.id, source: 'Email (poller)', error: err })
  }
}

async function recordOutboundEmail(opts: {
  channel: any
  toAddress: string
  toName: string
  subject: string
  textBody: string
  htmlBody: string | null
  messageIdHeader: string | null
  sentAt?: Date | null
  files?: InboundEmailFile[]
}): Promise<void> {
  const { channel, toAddress, toName, subject, textBody, htmlBody, messageIdHeader } = opts
  const botId = channel.bot_id
  if (!botId) return
  const atIso = (opts.sentAt && !Number.isNaN(opts.sentAt.getTime()) ? opts.sentAt : new Date()).toISOString()
  let { data: contact } = await supabaseAdmin.from('contacts').select('*').eq('bot_id', botId).eq('email', toAddress).maybeSingle()
  if (!contact) {
    const [first, ...rest] = toName.split(' ')
    const { data: created, error } = await supabaseAdmin
      .from('contacts')
      .insert({ first_name: first || toAddress, last_name: rest.join(' ') || null, email: toAddress, source_channel: 'email', bot_id: botId, variables: {} })
      .select('*').single()
    if (error) { console.error('EMAIL_POLL: Error creando contacto (enviado):', error); return }
    contact = created
  }
  let { data: conversation } = await supabaseAdmin.from('conversations').select('*').eq('contact_id', contact.id).eq('channel_id', channel.id).maybeSingle()
  if (!conversation) {

    const { data: created, error } = await supabaseAdmin
      .from('conversations')
      .insert({ contact_id: contact.id, channel_id: channel.id, bot_id: botId, status: 'open', last_message_preview: textBody, last_message_at: atIso })
      .select('*').single()
    if (error) { console.error('EMAIL_POLL: Error creando conversación (enviado):', error); return }
    conversation = created
  }
  const { data: inserted, error: upsertErr } = await supabaseAdmin
    .from('messages')
    .upsert({
      conversation_id: conversation.id,
      bot_id: botId,
      sender: 'operator',
      content: textBody,
      subject,
      html_body: htmlBody,
      created_at: atIso,
      payload: { via: 'email_sent_folder' },
      external_id: messageIdHeader || undefined
    }, { onConflict: 'external_id', ignoreDuplicates: true })
    .select('id')
  if (upsertErr) { console.error('EMAIL_POLL: Error guardando correo enviado:', upsertErr); return }
  if (messageIdHeader && (!inserted || inserted.length === 0)) return
  const files = opts.files || []
  if (files.length > 0 && inserted?.[0]?.id) {
    const { stored } = await storeInboundEmailFiles(files, `sent-${Date.now()}`)
    if (stored.length > 0) await supabaseAdmin.from('messages').update({ attachments: stored }).eq('id', inserted[0].id)
  }
  if (!conversation.last_message_at || new Date(conversation.last_message_at).getTime() <= new Date(atIso).getTime()) {
    await supabaseAdmin.from('conversations').update({ last_message_preview: textBody, last_message_at: atIso }).eq('id', conversation.id)
  }
}

export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization')

  const expected = process.env.EMAIL_POLL_SECRET || process.env.CRON_SECRET
  if (expected && authHeader !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data: channels, error } = await supabaseAdmin.from('channels').select('*').eq('type', 'email')
  if (error) {
    console.error('EMAIL_POLL: Error obteniendo canales de email:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  let totalProcessed = 0
  let totalErrors = 0
  for (const channel of channels || []) {
    const { processed, errors } = await pollEmailChannel(channel)
    totalProcessed += processed
    totalErrors += errors
  }

  return NextResponse.json({ ok: true, channels: (channels || []).length, processed: totalProcessed, errors: totalErrors })
}

export const POST = GET
