import { NextResponse } from 'next/server'
import { shouldHoldUntilClientReplies } from '@/lib/windowHold'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { adminMatchesUser } from '@/lib/adminPermissions'
import { logBotError } from '@/lib/flowEngine'
import { buildQuotePreview, extractQuoteImageUrl } from '@/lib/quotePreview'
import { emailAttachmentFilename } from '@/lib/emailAttachments'
import { countTemplatePlaceholders, extractTemplateParams, fetchTemplateBody } from '@/lib/whatsappTemplateParams'

export const dynamic = 'force-dynamic'

const LEGACY_INSTAGRAM_CHECK_DELAYS_MS = [1800, 1800]

async function legacyInstagramAlreadyDelivered({
  pageId,
  businessId,
  recipientId,
  token,
  text,
  requestStartedAt
}: {
  pageId: string
  businessId: string
  recipientId: string
  token: string
  text: string
  requestStartedAt: number
}): Promise<boolean> {
  for (const delayMs of LEGACY_INSTAGRAM_CHECK_DELAYS_MS) {
    await new Promise(resolve => setTimeout(resolve, delayMs))

    try {
      const url = new URL(`https://graph.facebook.com/v25.0/${encodeURIComponent(pageId)}/conversations`)
      url.searchParams.set('platform', 'instagram')
      url.searchParams.set('user_id', recipientId)
      url.searchParams.set('fields', 'id,messages.limit(8){id,message,created_time,from,to}')

      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store'
      })
      if (!response.ok) continue

      const payload = await response.json()
      const conversations = Array.isArray(payload?.data) ? payload.data : []
      const recentMessages = conversations.flatMap((conversation: any) =>
        Array.isArray(conversation?.messages?.data) ? conversation.messages.data : []
      )

      const alreadyDelivered = recentMessages.some((message: any) => {
        const createdAt = Date.parse(String(message?.created_time || ''))
        const recipientIds = Array.isArray(message?.to?.data)
          ? message.to.data.map((participant: any) => String(participant?.id || ''))
          : []

        return message?.message === text &&
          Number.isFinite(createdAt) &&
          createdAt >= requestStartedAt - 1000 &&
          String(message?.from?.id || '') === businessId &&
          recipientIds.includes(recipientId)
      })

      if (alreadyDelivered) return true
    } catch {
      // If Meta cannot be queried, the normal server delivery below remains available.
    }
  }

  return false
}

export async function POST(request: Request) {
  const requestStartedAt = Date.now()
  try {
    const cookieStore = await cookies()
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get(name: string) { return cookieStore.get(name)?.value },
          set(name: string, value: string, options: any) { cookieStore.set({ name, value, ...options }) },
          remove(name: string, options: any) { cookieStore.set({ name, value: '', ...options }) }
        }
      }
    )

    const { conversationId, content, template, persistMessage, clientMessageId, subject: subjectFromClient, replyToMessageId } = await request.json()
    if (!conversationId || !String(content || '').trim()) {
      return NextResponse.json({ error: 'Faltan datos del mensaje.' }, { status: 400 })
    }

    const { data: conversation } = await supabaseAdmin
      .from('conversations')
      .select('id, contact_id, channel_id, bot_id')
      .eq('id', conversationId)
      .maybeSingle()

    if (!conversation) {
      return NextResponse.json({ error: 'La conversación no existe.' }, { status: 404 })
    }

    const logRouteError = (source: string, error: string) => {
      logBotError({ botId: conversation.bot_id, conversationId, source, error }).catch(() => {})
    }

    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (!user?.id) {
      logRouteError('Autenticación', authError ? `Supabase Auth no disponible: ${authError.message}` : 'Sesión sin usuario válido.')
      const message = authError
        ? 'Problema temporal para verificar tu sesión. Usa "Reintentar" en el mensaje en unos segundos.'
        : 'Tu sesión no es válida. Vuelve a iniciar sesión.'
      return NextResponse.json({ error: message }, { status: 401 })
    }

    const { data: bot } = await supabaseAdmin
      .from('bots')
      .select('id, settings')
      .eq('id', conversation.bot_id)
      .maybeSingle()

    const admins = Array.isArray(bot?.settings?.admins) ? bot!.settings.admins : []
    const matchedAdmin = admins.find((a: any) => user && adminMatchesUser(a, { id: user.id, email: user.email }))

    if (!matchedAdmin) {
      return NextResponse.json({ error: 'No tienes permiso para responder en esta conversación.' }, { status: 403 })
    }

    if (bot?.settings?.aiTools?.autoAssignOnReply === true && (matchedAdmin as any)?.id) {
      try {
        const adminId: string = (matchedAdmin as any).id
        const adminName = (matchedAdmin as any).name || 'el asesor'
        const note = (previousCount: number) => supabaseAdmin.from('messages').insert({
          conversation_id: conversationId,
          bot_id: conversation.bot_id,
          sender: 'bot',
          is_internal_note: true,
          content: previousCount === 0
            ? `👤 [Asignación automática]: Se asignó a ${adminName} al contestar.`
            : `👤 [Asignación automática]: ${adminName} se sumó a los asesores asignados al contestar.`
        })
        let done = false
        for (let attempt = 0; attempt < 3 && !done; attempt++) {
          const { data: convRow } = await supabaseAdmin.from('conversations').select('assigned_admin_ids').eq('id', conversationId).maybeSingle()
          const current: string[] = Array.isArray(convRow?.assigned_admin_ids) ? convRow!.assigned_admin_ids : []
          if (current.includes(adminId)) { done = true; break }
          const { data: assigned } = await supabaseAdmin
            .from('conversations')
            .update({ assigned_admin_ids: [...current, adminId] })
            .eq('id', conversationId)
            .eq('assigned_admin_ids', JSON.stringify(current))
            .select('id')
          if (assigned && assigned.length > 0) { await note(current.length); done = true }
        }
        if (!done) {

          const { data: convRow } = await supabaseAdmin.from('conversations').select('assigned_admin_ids').eq('id', conversationId).maybeSingle()
          const current: string[] = Array.isArray(convRow?.assigned_admin_ids) ? convRow!.assigned_admin_ids : []
          if (!current.includes(adminId)) {
            await supabaseAdmin.from('conversations').update({ assigned_admin_ids: [...current, adminId] }).eq('id', conversationId)
            await note(current.length)
          }
        }
      } catch (err) {
        console.error('INBOX_SEND: Error asignando la conversación al contestar:', err)
      }
    }

    const { data: contact } = await supabaseAdmin
      .from('contacts')
      .select('id, whatsapp_id, facebook_psid, email, variables')
      .eq('id', conversation.contact_id)
      .maybeSingle()

    let channel: any = null
    if (conversation.channel_id) {
      const { data } = await supabaseAdmin.from('channels').select('*').eq('id', conversation.channel_id).maybeSingle()
      channel = data
    }
    if (!channel) {
      logRouteError('Inbox', 'La conversación no tiene un canal asociado.')
      return NextResponse.json({ error: 'La conversación no tiene un canal asociado.' }, { status: 409 })
    }

    let recipientId = channel.type === 'whatsapp'
      ? contact?.whatsapp_id
      : channel.type === 'email' ? contact?.email : contact?.facebook_psid
    if (!recipientId) {
      logRouteError('Inbox', 'El contacto no tiene un identificador de canal.')
      return NextResponse.json({ error: 'El contacto no tiene un identificador de canal.' }, { status: 409 })
    }

    const creds = channel.credentials || {}

    const text = String(content).trim()

    type MediaAttachment = { url: string; type: 'image' | 'video' | 'audio' | 'document' | 'location'; name?: string; latitude?: number; longitude?: number; address?: string }
    let mediaAttachments: MediaAttachment[] = []
    let captionText = text
    let isMedia = false
    try {
      const parsed = JSON.parse(text)
      if (parsed && parsed._isMedia) {
        isMedia = true
        captionText = String(parsed.text || '').trim()
        if (Array.isArray(parsed.attachments)) mediaAttachments = parsed.attachments
      }
    } catch {}

    const preview = (() => {
      if (!isMedia) return text
      const counts = mediaAttachments.reduce((acc: Record<string, number>, att) => {
        acc[att.type] = (acc[att.type] || 0) + 1
        return acc
      }, {})
      const parts: string[] = []
      if (counts.image) parts.push(`📷 ${counts.image} Foto${counts.image > 1 ? 's' : ''}`)
      if (counts.video) parts.push(`🎥 ${counts.video} Video${counts.video > 1 ? 's' : ''}`)
      if (counts.audio) parts.push(`🎵 ${counts.audio} Audio${counts.audio > 1 ? 's' : ''}`)
      if (counts.document) parts.push(`📄 ${counts.document} Archivo${counts.document > 1 ? 's' : ''}`)
      if (counts.location) parts.push(`📍 ${counts.location} Ubicación${counts.location > 1 ? 'es' : ''}`)
      let p = parts.length > 0 ? parts.join(', ') : 'Archivo Adjunto'
      if (captionText) p += `: ${captionText}`
      return p
    })()

    let replyToPayload: { message_id: string; sender: string; preview: string; attachment_url?: string } | null = null
    let waContextId: string | null = null
    if (replyToMessageId) {
      const { data: originalMsg } = await supabaseAdmin
        .from('messages')
        .select('id, sender, content, attachments, external_id')
        .eq('id', replyToMessageId)
        .eq('conversation_id', conversationId)
        .maybeSingle()
      if (originalMsg) {
        replyToPayload = {
          message_id: originalMsg.id,
          sender: originalMsg.sender,
          preview: buildQuotePreview(originalMsg.content, originalMsg.attachments),
          ...(extractQuoteImageUrl(originalMsg.content, originalMsg.attachments)
            ? { attachment_url: extractQuoteImageUrl(originalMsg.content, originalMsg.attachments) }
            : {})
        }
        waContextId = originalMsg.external_id || null
      }
    }

    let sentTemplateParameters: string[] = []

    const persistDeliveredMessage = async (metaMessageId?: string | null, messageSubject?: string | null, emailMessageId?: string | null) => {
      if (persistMessage !== true) return null

      const normalizedClientMessageId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(clientMessageId || ''))
        ? String(clientMessageId)
        : null

      let existingSender: string | null = null
      if (normalizedClientMessageId) {
        const { data: existingRow } = await supabaseAdmin
          .from('messages')
          .select('sender')
          .eq('id', normalizedClientMessageId)
          .eq('conversation_id', conversationId)
          .maybeSingle()
        existingSender = existingRow?.sender || null
      }
      const finalSender = existingSender || 'operator'
      const payload = {

        ...(finalSender === 'operator' ? { operator_name: matchedAdmin?.name || user.email || 'Operador' } : {}),
        delivery_status: channel.type === 'email' ? 'sent' : 'accepted',
        ...(metaMessageId ? { meta_message_id: metaMessageId } : {}),
        ...(replyToPayload ? { reply_to: replyToPayload } : {}),
        ...(template?.name
          ? {
              whatsapp_template: {
                name: String(template.name),
                language: String(template.language || ''),
                ...(sentTemplateParameters.length > 0 ? { parameters: sentTemplateParameters } : {})
              }
            }
          : {})
      }
      const messageRow = {
          ...(normalizedClientMessageId ? { id: normalizedClientMessageId } : {}),
          conversation_id: conversationId,
          bot_id: conversation.bot_id,
          sender: finalSender,
          content: text,
          ...(messageSubject ? { subject: messageSubject } : {}),
          payload,

          status: channel.type === 'email' ? 'sent' : 'pending',

          external_id: metaMessageId || emailMessageId || null,
          error_message: null
        }
      const persistQuery = normalizedClientMessageId
        ? supabaseAdmin.from('messages').upsert(messageRow, { onConflict: 'id' })
        : supabaseAdmin.from('messages').insert(messageRow)
      const { data: persistedMessage, error: messageError } = await persistQuery
        .select('*')
        .single()

      if (messageError) {
        console.error('INBOX_SEND: Message delivered but could not be persisted:', messageError.message)
        return null
      }

      const { error: conversationError } = await supabaseAdmin
        .from('conversations')
        .update({
          last_message_preview: preview,
          last_message_at: persistedMessage.created_at || new Date().toISOString()
        })
        .eq('id', conversationId)
      if (conversationError) {
        console.error('INBOX_SEND: Conversation preview could not be updated:', conversationError.message)
      }

      return persistedMessage
    }

    if (channel.type === 'instagram' && contact?.variables?.instagramSendId) {
      recipientId = contact.variables.instagramSendId
    }

    if (channel.type === 'email') {
      if (!recipientId) {
        logRouteError('Email', 'El contacto no tiene una dirección de correo.')
        return NextResponse.json({ error: 'El contacto no tiene una dirección de correo.' }, { status: 409 })
      }
      const { data: lastInbound } = await supabaseAdmin
        .from('messages')
        .select('subject, external_id')
        .eq('conversation_id', conversationId)
        .eq('sender', 'contact')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      const rawSubject = lastInbound?.subject || ''
      const autoSubject = rawSubject ? (/^re:/i.test(rawSubject) ? rawSubject : `Re: ${rawSubject}`) : 'Re: tu mensaje'

      const subject = String(subjectFromClient || '').trim() || autoSubject
      const attachments = mediaAttachments
        .filter(att => att.type !== 'location')
        .map(att => ({ filename: emailAttachmentFilename(att.name, att.url, att.type), path: att.url }))

      const { sendEmail } = await import('@/lib/emailSend')
      const result = await sendEmail({
        credentials: creds as any,
        to: recipientId,
        subject,
        text: isMedia ? captionText : text,
        inReplyTo: lastInbound?.external_id || undefined,
        attachments
      })
      if (!result.ok) {
        logRouteError('Email SMTP', result.error)
        return NextResponse.json({ error: result.error }, { status: 502 })
      }
      const persistedMessage = await persistDeliveredMessage(null, subject, (result as any).messageId || null)
      return NextResponse.json({ ok: true, channel: 'email', persistedMessage })
    }

    if (channel.type === 'whatsapp') {
      const phoneId = creds.connectedWhatsAppPhoneId
      const token = creds.connectedWhatsAppToken
      if (!phoneId || !token) {
        logRouteError('WhatsApp API', 'El canal de WhatsApp no está configurado.')
        return NextResponse.json({ error: 'El canal de WhatsApp no está configurado.' }, { status: 409 })
      }

      const isWhatsAppGroup = contact?.variables?.whatsapp_group === true
      const waRecipientType = isWhatsAppGroup ? 'group' : 'individual'
      const waTo = isWhatsAppGroup ? String(recipientId) : String(recipientId).replace(/\D/g, '')
      const isTemplateSend = !!(String(template?.name || '').trim() && String(template?.language || '').trim())
      if (!isTemplateSend && !isWhatsAppGroup && await shouldHoldUntilClientReplies({ botId: conversation.bot_id, conversationId, whatsappId: String(recipientId) })) {
        const heldRow = await persistDeliveredMessage(null)
        const heldId = heldRow?.id || (/^[0-9a-f-]{36}$/i.test(String(clientMessageId || '')) ? String(clientMessageId) : null)
        if (heldId) {
          const { data: current } = await supabaseAdmin.from('messages').select('payload').eq('id', heldId).maybeSingle()
          await supabaseAdmin.from('messages').update({
            content: isMedia ? captionText : text,
            ...(isMedia ? { attachments: mediaAttachments.map(a => ({ ...a, type: a.type })) } : {}),
            payload: { ...(current?.payload || {}), delivery_status: 'awaiting_window', awaiting_window: true, ...(waContextId ? { held_reply_to_external_id: waContextId } : {}) },
            status: 'sent',
            error_message: null
          }).eq('id', heldId)
          await supabaseAdmin.from('messages').insert({
            conversation_id: conversationId,
            bot_id: conversation.bot_id,
            sender: 'bot',
            is_internal_note: true,
            content: '📨 El cliente todavía no contesta la plantilla: este mensaje quedó en espera y se le entrega en cuanto responda.'
          })
        }
        const { data: heldMessage } = heldId ? await supabaseAdmin.from('messages').select('*').eq('id', heldId).maybeSingle() : { data: null }
        return NextResponse.json({ ok: true, channel: 'whatsapp', messageType: 'held', held: true, persistedMessage: heldMessage || heldRow })
      }

      if (isMedia) {
        let lastMetaMessageId: string | null = null

        let waContextUsed = false
        if (captionText) {
          const res = await fetch(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              recipient_type: waRecipientType,
              to: waTo,
              type: 'text',
              text: { body: captionText },
              ...(waContextId ? { context: { message_id: waContextId } } : {})
            })
          })
          waContextUsed = true
          const data = await res.json()
          if (!res.ok) {
            console.error('INBOX_SEND: WhatsApp caption send failed:', data?.error?.message || data)
            logRouteError('WhatsApp API', data?.error?.message ? JSON.stringify(data.error) : `HTTP ${res.status}`)
            return NextResponse.json({ error: data?.error?.message || 'No se pudo enviar el texto.' }, { status: 502 })
          }
          lastMetaMessageId = data?.messages?.[0]?.id || null
        }
        for (const att of mediaAttachments) {
          const waType = att.type === 'image' ? 'image' : att.type === 'video' ? 'video' : att.type === 'audio' ? 'audio' : att.type === 'location' ? 'location' : 'document'
          const mediaPayload = waType === 'location'
            ? { latitude: att.latitude, longitude: att.longitude, name: att.name, address: att.address }
            : { link: att.url, ...(waType === 'document' && att.name ? { filename: att.name } : {}) }
          const res = await fetch(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              recipient_type: waRecipientType,
              to: waTo,
              type: waType,
              [waType]: mediaPayload,
              ...(!waContextUsed && waContextId ? { context: { message_id: waContextId } } : {})
            })
          })
          waContextUsed = true
          const data = await res.json()
          if (!res.ok) {
            console.error('INBOX_SEND: WhatsApp media send failed:', data?.error?.message || data)
            logRouteError('WhatsApp API', data?.error?.message ? JSON.stringify(data.error) : `HTTP ${res.status}`)
            return NextResponse.json({ error: data?.error?.message || 'No se pudo enviar el archivo.' }, { status: 502 })
          }
          lastMetaMessageId = data?.messages?.[0]?.id || lastMetaMessageId
        }
        const persistedMessage = await persistDeliveredMessage(lastMetaMessageId)
        return NextResponse.json({
          ok: true,
          channel: 'whatsapp',
          messageType: 'media',
          messageId: lastMetaMessageId,
          persistedMessage
        })
      }

      const templateName = String(template?.name || '').trim()
      const templateLanguage = String(template?.language || '').trim()
      let templateParameters: string[] = Array.isArray(template?.parameters)
        ? template.parameters.map((value: unknown) => String(value ?? ''))
        : []

      if (templateName && templateLanguage) {
        const wabaId = String(bot?.settings?.connectedWhatsAppWabaId || creds.connectedWhatsAppWabaId || '')
        const body = wabaId ? await fetchTemplateBody({ wabaId, token, name: templateName, language: templateLanguage }) : null
        const needed = body !== null ? countTemplatePlaceholders(body) : null
        if (needed !== null && templateParameters.length !== needed) {
          let recovered: string[] | null = null
          if (clientMessageId) {
            const { data: existing } = await supabaseAdmin
              .from('messages')
              .select('content, payload')
              .eq('id', String(clientMessageId))
              .eq('conversation_id', conversationId)
              .maybeSingle()
            const stored = existing?.payload?.whatsapp_template?.parameters
            if (Array.isArray(stored) && stored.length === needed) recovered = stored.map((v: unknown) => String(v ?? ''))
            if (!recovered && existing?.content) recovered = extractTemplateParams(body!, String(existing.content))
          }
          if (!recovered) recovered = extractTemplateParams(body!, text)
          if (!recovered) {
            logRouteError('WhatsApp API', `No se pudieron recuperar los ${needed} datos de la plantilla "${templateName}" para reenviarla.`)
            return NextResponse.json({
              error: `No se pudieron recuperar los datos de la plantilla "${templateName}". Vuelve a mandarla desde su origen.`
            }, { status: 422 })
          }
          templateParameters = recovered
        }
      }
      sentTemplateParameters = templateParameters
      const whatsappPayload = templateName && templateLanguage
        ? {
            messaging_product: 'whatsapp',
            recipient_type: waRecipientType,
            to: waTo,
            type: 'template',
            template: {
              name: templateName,
              language: { code: templateLanguage },
              ...(templateParameters.length > 0
                ? {
                    components: [{
                      type: 'body',
                      parameters: templateParameters.map((parameter: string) => ({
                        type: 'text',
                        text: parameter
                      }))
                    }]
                  }
                : {})
            }
          }
        : {
            messaging_product: 'whatsapp',
            recipient_type: waRecipientType,
            to: waTo,
            type: 'text',
            text: { body: text },
            ...(waContextId ? { context: { message_id: waContextId } } : {})
          }

      const res = await fetch(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(whatsappPayload)
      })
      const data = await res.json()
      if (!res.ok) {
        console.error('INBOX_SEND: WhatsApp send failed:', data?.error?.message || data)
        logRouteError('WhatsApp API', data?.error?.message ? JSON.stringify(data.error) : `HTTP ${res.status}`)
        return NextResponse.json({ error: data?.error?.message || 'No se pudo enviar por WhatsApp.' }, { status: 502 })
      }
      const metaMessageId = data?.messages?.[0]?.id || null
      const persistedMessage = await persistDeliveredMessage(metaMessageId)
      return NextResponse.json({
        ok: true,
        channel: 'whatsapp',
        messageType: templateName ? 'template' : 'text',
        messageId: metaMessageId,
        persistedMessage
      })
    }

    const token = channel.type === 'instagram'
      ? (creds.connectedInstagramToken || creds.connectedFacebookPageToken)
      : creds.connectedFacebookPageToken

    if (!token) {
      logRouteError(`${channel.type} API`, `El canal de ${channel.type} no tiene un token válido.`)
      return NextResponse.json({ error: `El canal de ${channel.type} no tiene un token válido. Reconéctalo en Ajustes.` }, { status: 409 })
    }

    const instagramLogin = channel.type === 'instagram' && creds.instagramAuthMode === 'instagram_login'
    const sendUrl = channel.type === 'instagram'
      ? (instagramLogin
          ? `https://graph.instagram.com/v25.0/${creds.connectedInstagramId || 'me'}/messages`
          : `https://graph.facebook.com/v25.0/${creds.connectedInstagramPageId || creds.connectedFacebookPageId || 'me'}/messages`)
      : 'https://graph.facebook.com/v18.0/me/messages'

    if (channel.type === 'instagram' && !instagramLogin && request.headers.get('x-inbox-delivery-version') !== '2') {
      const pageId = String(creds.connectedInstagramPageId || creds.connectedFacebookPageId || '')
      const businessId = String(creds.connectedInstagramId || '')
      if (pageId && businessId) {
        const alreadyDelivered = await legacyInstagramAlreadyDelivered({
          pageId,
          businessId,
          recipientId: String(recipientId),
          token: String(token),
          text,
          requestStartedAt
        })

        if (alreadyDelivered) {
          console.log('INBOX_SEND: Skipped duplicate Instagram delivery from a legacy browser tab.')
          return NextResponse.json({ ok: true, channel: 'instagram', skippedDuplicate: true })
        }
      }
    }

    const sendToMeta = async (payload: Record<string, any>): Promise<{ res: Response; data: any }> => {
      const post = (extra: Record<string, any>) => fetch(sendUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, ...extra })
      })
      let res = await post(!instagramLogin ? { messaging_type: 'RESPONSE' } : {})
      let data = await res.json()
      if (!res.ok && data?.error?.code === 10) {
        const { data: lastInbound } = await supabaseAdmin
          .from('messages').select('created_at')
          .eq('conversation_id', conversationId).eq('sender', 'contact')
          .order('created_at', { ascending: false }).limit(1).maybeSingle()
        const ageMs = lastInbound?.created_at ? Date.now() - new Date(lastInbound.created_at).getTime() : Infinity
        if (ageMs > 7 * 24 * 60 * 60 * 1000) {
          data = { error: { ...data.error, message: `Pasaron más de 7 días desde el último mensaje del cliente: ${channel.type === 'instagram' ? 'Instagram' : 'Messenger'} ya no permite escribirle. Tiene que escribir él primero.` } }
        } else {
          res = await post({ messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' })
          data = await res.json()
          if (!res.ok && data?.error) {
            data = { error: { ...data.error, message: `Pasaron más de 24 h desde el último mensaje del cliente. ${channel.type === 'instagram' ? 'Instagram' : 'Messenger'} solo deja responder fuera de ese plazo (hasta 7 días) si la app tiene habilitado el permiso "Human Agent" en Meta. Detalle: ${data.error.message || ''}` } }
          }
        }
      }
      return { res, data }
    }

    if (isMedia) {
      if (captionText) {
        const { res, data } = await sendToMeta({ recipient: { id: recipientId }, message: { text: captionText } })
        if (!res.ok) {
          console.error(`INBOX_SEND: ${channel.type} caption send failed:`, data?.error?.message || data)
          logRouteError(`${channel.type} API`, data?.error?.message ? JSON.stringify(data.error) : `HTTP ${res.status}`)
          return NextResponse.json({ error: data?.error?.message || 'No se pudo enviar el texto.' }, { status: 502 })
        }
      }
      for (const att of mediaAttachments) {

        const mediaPayload = att.type === 'location'
          ? { recipient: { id: recipientId }, message: { text: `📍 ${att.name || 'Ubicación'}${att.address ? ` — ${att.address}` : ''}\n${att.url}` } }
          : { recipient: { id: recipientId }, message: { attachment: { type: att.type, payload: { url: att.url, is_reusable: true } } } }
        const { res, data } = await sendToMeta(mediaPayload)
        if (!res.ok) {
          console.error(`INBOX_SEND: ${channel.type} media send failed:`, data?.error?.message || data)
          logRouteError(`${channel.type} API`, data?.error?.message ? JSON.stringify(data.error) : `HTTP ${res.status}`)
          return NextResponse.json({ error: data?.error?.message || 'No se pudo enviar el archivo.' }, { status: 502 })
        }
      }
      return NextResponse.json({ ok: true, channel: channel.type })
    }

    const { res, data } = await sendToMeta({ recipient: { id: recipientId }, message: { text } })
    if (!res.ok) {
      console.error(`INBOX_SEND: ${channel.type} send failed:`, data?.error?.message || data)
      logRouteError(`${channel.type} API`, data?.error?.message ? JSON.stringify(data.error) : `HTTP ${res.status}`)
      return NextResponse.json({ error: data?.error?.message || 'No se pudo enviar el mensaje.' }, { status: 502 })
    }

    return NextResponse.json({ ok: true, channel: channel.type })
  } catch (err: any) {
    console.error('INBOX_SEND: Error:', err?.message || err)
    return NextResponse.json({ error: err?.message || 'Error desconocido' }, { status: 500 })
  }
}
