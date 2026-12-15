import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { deliverFlowReplies, isDeliverableChannelType } from '@/lib/channelDelivery'
import { whatsappWindowClosed, holdMessageUntilClientReplies } from '@/lib/windowHold'
import { buildClientQuoteMessage, buildQuoterToolDefinitions, buildQuoterExecutor, getUsableQuoterItems } from '@/lib/quoterTools'
import { buildQuotePreview, extractQuoteImageUrl } from '@/lib/quotePreview'
import { callAIProviderWithTools, resolveToolProviderModel, logAIUsage, type AIChatTurn } from '@/lib/aiProviders'
import { after } from 'next/server'
import { learnFromQuoterCorrection } from '@/lib/quoterLearning'
import { reactQuoteDraftHandled } from '@/lib/adminNoticeReactions'
import { logQuoteSend } from '@/lib/quoteSendLog'

export type QuoterDraftActionError = { ok: false; error: string; status: number }

export const QUOTE_LOCK_MS = 30 * 60 * 1000
const hhmm = (iso?: string | null) => iso
  ? new Date(iso).toLocaleTimeString('es-MX', { timeZone: 'America/Mexico_City', hour: 'numeric', minute: '2-digit' })
  : ''
const sameName = (a?: string | null, b?: string | null) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()

export function quoteLockedByOther(draft: any, adminName?: string): string | null {
  const owner = String(draft?.locked_by || '').trim()
  if (!owner || sameName(owner, adminName)) return null
  const at = draft?.locked_at ? new Date(draft.locked_at).getTime() : 0
  if (!at || Date.now() - at > QUOTE_LOCK_MS) return null
  return `${owner} está modificando esta cotización (desde las ${hhmm(draft.locked_at)}) — mientras tanto solo ${owner} la puede cambiar o mandar.`
}

export function alreadySentMessage(draft: any): string {
  if (draft?.status === 'superseded') return 'Esta cotización fue reemplazada por una más nueva de la misma conversación.'
  if (!draft?.sent_by) return 'Esta cotización ya se mandó al cliente.'
  const text = `Esta cotización ya la mandó ${draft.sent_by}${draft.sent_at ? ` a las ${hhmm(draft.sent_at)}` : ''}`
  return text.endsWith('.') ? text : `${text}.`
}

export async function sendQuoterDraftToClient(opts: { botId: string; draftId: string; adminName?: string; adminEmail?: string | null; via?: 'panel' | 'whatsapp' }): Promise<{ ok: true } | QuoterDraftActionError> {
  const { botId, draftId, adminName } = opts
  const via = opts.via || 'panel'
    const { data: botRow } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
    if (!botRow) return { ok: false, error: 'Bot no encontrado.', status: 404 }

    const { data: draft } = await supabaseAdmin.from('quoter_quotes').select('*').eq('id', draftId).eq('bot_id', botId).maybeSingle()
    if (!draft) return { ok: false, error: 'Borrador no encontrado.', status: 404 }
    if (draft.status !== 'draft') {
      return { ok: false, error: alreadySentMessage(draft), status: 409 }
    }
    const lockedMsg = quoteLockedByOther(draft, adminName)
    if (lockedMsg) return { ok: false, error: lockedMsg, status: 409 }
    if (!draft.conversation_id) {
      return { ok: false, error: 'Este borrador no tiene una conversación asociada.', status: 400 }
    }
    const items = Array.isArray(draft.items) ? draft.items : []
    if (items.length === 0) {
      return { ok: false, error: 'Este borrador no tiene elementos cotizados todavía.', status: 400 }
    }

    const { data: conv } = await supabaseAdmin
      .from('conversations')
      .select('id, contact_id, channel_id')
      .eq('id', draft.conversation_id)
      .eq('bot_id', botId)
      .maybeSingle()
    if (!conv) return { ok: false, error: 'Conversación no encontrada.', status: 404 }

    const { data: contact } = await supabaseAdmin.from('contacts').select('id, email, whatsapp_id, variables').eq('id', conv.contact_id).maybeSingle()
    if (!contact) return { ok: false, error: 'Contacto no encontrado.', status: 404 }

    let channel: any = null
    if (conv.channel_id) {
      const { data } = await supabaseAdmin.from('channels').select('*').eq('id', conv.channel_id).maybeSingle()
      channel = data
    }
    if (!channel || !isDeliverableChannelType(channel.type)) {
      return { ok: false, error: 'Este canal no puede recibir mensajes salientes.', status: 400 }
    }

    const isUpdate = !!draft.sent_by
    const message = (isUpdate ? 'Te comparto la cotización actualizada 😊\n\n' : '') +

      buildClientQuoteMessage(items, Number(draft.total) || 0, draft.currency || '$', [])

    let replyToExternalId: string | null = null
    let replyToPayload: { message_id: string; sender: string; preview: string; attachment_url?: string } | null = null

    const imageUrlsList: string[] = Array.isArray(draft.image_urls) ? draft.image_urls.filter(Boolean) : []
    const quotedImageUrl: string | null = draft.image_url || imageUrlsList[imageUrlsList.length - 1] || null
    if (quotedImageUrl && channel.type === 'whatsapp') {
      const { data: convMsgs } = await supabaseAdmin
        .from('messages')
        .select('id, sender, content, external_id, attachments')
        .eq('conversation_id', draft.conversation_id)
        .order('created_at', { ascending: false })
        .limit(200)
      const match = (convMsgs || []).find((m: any) =>
        Array.isArray(m.attachments) && m.attachments.some((a: any) => a?.url === quotedImageUrl)
      )
      if (match) {
        replyToExternalId = match.external_id || null
        replyToPayload = {
          message_id: match.id,
          sender: match.sender,
          preview: buildQuotePreview(match.content, match.attachments),
          ...(extractQuoteImageUrl(match.content, match.attachments)
            ? { attachment_url: extractQuoteImageUrl(match.content, match.attachments) }
            : {})
        }
      }
    }

    const { data: savedMsg } = await supabaseAdmin.from('messages').insert({
      conversation_id: draft.conversation_id,
      bot_id: botId,
      sender: 'bot',
      content: message,
      ...(replyToPayload ? { payload: { reply_to: replyToPayload } } : {})
    }).select('id').single()

    const recipientId = channel.type === 'email'
      ? contact.email
      : channel.type === 'instagram' && contact.variables?.instagramSendId
        ? contact.variables.instagramSendId
        : contact.whatsapp_id
    if (!recipientId) {
      return { ok: false, error: 'El contacto no tiene un identificador válido para este canal.', status: 400 }
    }

    const sentAt = new Date().toISOString()
    const { data: claimed } = await supabaseAdmin
      .from('quoter_quotes')
      .update({ status: 'sent', sent_by: String(adminName || '').trim() || 'Un asesor', sent_at: sentAt, updated_at: sentAt })
      .eq('id', draftId)
      .eq('status', 'draft')
      .select('id')
    if (!claimed || claimed.length === 0) {
      if (savedMsg?.id) await supabaseAdmin.from('messages').delete().eq('id', savedMsg.id)
      const { data: fresh } = await supabaseAdmin.from('quoter_quotes').select('status, sent_by, sent_at').eq('id', draftId).maybeSingle()
      return { ok: false, error: alreadySentMessage(fresh), status: 409 }
    }

    let heldForWindow = false
    try {
      if (savedMsg?.id && await whatsappWindowClosed(botId, channel, contact)) {
        const { data: botRow } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
        const { data: fullContact } = await supabaseAdmin.from('contacts').select('first_name, whatsapp_id').eq('id', conv.contact_id).maybeSingle()
        const held = await holdMessageUntilClientReplies({
          botId,
          settings: botRow?.settings || {},
          conversationId: draft.conversation_id,
          messageId: savedMsg.id,
          channel,
          contact: fullContact || contact,
          replyToExternalId
        })
        if (held.ok === false) {
          await supabaseAdmin.from('quoter_quotes').update({ status: 'draft', sent_by: null, sent_at: null }).eq('id', draftId)
          await supabaseAdmin.from('messages').delete().eq('id', savedMsg.id)
          return { ok: false, error: held.error, status: 400 }
        }
        heldForWindow = true
      } else {
        await deliverFlowReplies({
          channel,
          recipientId,
          replies: [{ content: message, messageId: savedMsg?.id || null, replyToExternalId }],
          botId,
          conversationId: draft.conversation_id
        })
      }
    } catch (err) {

      await supabaseAdmin.from('quoter_quotes').update({ status: 'draft', sent_by: null, sent_at: null }).eq('id', draftId)
      throw err
    }

    await sendQuoterConditionsOnce({
      botId,
      conversationId: draft.conversation_id,
      quoterSettings: botRow.settings?.quoter || {},
      channel,
      recipientId,
      held: heldForWindow
    })

    await supabaseAdmin.from('messages').insert({
      conversation_id: draft.conversation_id,
      bot_id: botId,
      sender: 'bot',
      content: `🧮 [Cotizador]: Cotización ${isUpdate ? 'actualizada ' : ''}${heldForWindow ? 'lista para el cliente (se le entrega cuando conteste la plantilla)' : 'enviada al cliente'}${adminName ? ` por ${adminName}` : ''} ${via === 'whatsapp' ? ' desde WhatsApp' : ' desde el panel'}.`,
      is_internal_note: true
    })

    await supabaseAdmin.from('conversations').update({
      last_message_preview: message,
      last_message_at: new Date().toISOString()
    }).eq('id', draft.conversation_id)

    await supabaseAdmin.from('quoter_quotes').update({ status: 'sent', updated_at: new Date().toISOString() }).eq('id', draftId)

    await supabaseAdmin
      .from('quoter_quotes')
      .update({ status: 'superseded', updated_at: new Date().toISOString() })
      .eq('bot_id', botId)
      .eq('conversation_id', draft.conversation_id)
      .eq('status', 'draft')

    await reactQuoteDraftHandled(draftId)

    await logQuoteSend({
      botId,
      conversationId: draft.conversation_id,
      kind: 'cotizador',
      sentBy: String(adminName || '').trim() || 'Un asesor',
      sentByEmail: opts.adminEmail || null,
      via: heldForWindow ? `${via} (plantilla, se entrega al contestar)` : via,
      recipient: contact.whatsapp_id || contact.email || null,
      total: Number(draft.total) || 0,
      currency: draft.currency || null,
      quoteId: draftId
    })

    return { ok: true }
}

async function sendQuoterConditionsOnce(opts: {
  botId: string
  conversationId: string
  quoterSettings: any
  channel: any
  recipientId: string
  held: boolean
}): Promise<void> {
  try {
    const text = String(opts.quoterSettings?.conditionsMessage || '').trim()
    if (opts.quoterSettings?.conditionsEnabled !== true || !text) return
    const { data: already } = await supabaseAdmin
      .from('messages')
      .select('id')
      .eq('conversation_id', opts.conversationId)
      .eq('payload->>quoter_conditions', 'true')
      .limit(1)
    if (already && already.length > 0) return
    const { data: saved } = await supabaseAdmin.from('messages').insert({
      conversation_id: opts.conversationId,
      bot_id: opts.botId,
      sender: 'bot',
      content: text,
      payload: opts.held
        ? { quoter_conditions: true, awaiting_window: true, delivery_status: 'awaiting_window' }
        : { quoter_conditions: true }
    }).select('id').single()
    if (opts.held || !saved?.id) return
    await deliverFlowReplies({
      channel: opts.channel,
      recipientId: opts.recipientId,
      replies: [{ content: text, messageId: saved.id }],
      botId: opts.botId,
      conversationId: opts.conversationId
    })
  } catch (err) {
    console.error('QUOTER_CONDITIONS: no se pudo mandar el mensaje de condiciones:', err)
  }
}

export async function correctQuoterDraft(opts: { botId: string; draftId: string; correctionText: string; adminName?: string }): Promise<{ ok: true; draft: any; assistantReply: string } | QuoterDraftActionError> {
  const { botId, draftId, correctionText } = opts
    const { data: botRow } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
    if (!botRow) return { ok: false, error: 'Bot no encontrado.', status: 404 }
    const botSettings = botRow.settings || {}
    const quoterSettings = botSettings.quoter || {}
    if (getUsableQuoterItems(quoterSettings).length === 0) {
      return { ok: false, error: 'El Cotizador no tiene elementos configurados en este bot.', status: 400 }
    }

    const { data: draft } = await supabaseAdmin.from('quoter_quotes').select('*').eq('id', draftId).eq('bot_id', botId).maybeSingle()
    if (!draft) return { ok: false, error: 'Borrador no encontrado.', status: 404 }

    const reopening = draft.status === 'sent'
    if (draft.status !== 'draft' && !reopening) {
      return { ok: false, error: 'Esta cotización fue reemplazada por una más nueva — corrige la más reciente.', status: 409 }
    }
    if (reopening) {
      const { data: newer } = await supabaseAdmin
        .from('quoter_quotes').select('id')
        .eq('bot_id', botId).eq('conversation_id', draft.conversation_id)
        .in('status', ['draft', 'sent']).gt('created_at', draft.created_at).limit(1)
      if (newer && newer.length > 0) {
        return { ok: false, error: 'Hay una cotización más reciente en esta conversación — modifica esa.', status: 409 }
      }
    }
    const lockedMsg = quoteLockedByOther(draft, opts.adminName)
    if (lockedMsg) return { ok: false, error: lockedMsg, status: 409 }

    const toolCfg = resolveToolProviderModel(botSettings, 'cotizador')
    if (!toolCfg) {
      return { ok: false, error: 'No hay ninguna cuenta de IA conectada — conéctala en Ajustes.', status: 400 }
    }

    const tools = buildQuoterToolDefinitions(quoterSettings, { allowManualItems: true })

    let resultItems = Array.isArray(draft.items) ? draft.items : []
    let resultNotFound = Array.isArray(draft.not_found) ? draft.not_found : []
    let resultTotal = Number(draft.total) || 0
    let quoteRecalculated = false
    const executor = buildQuoterExecutor({
      settings: quoterSettings,
      allowManualItems: true,
      logQuote: async (entry) => {
        resultItems = entry.items
        resultNotFound = entry.notFound
        resultTotal = entry.total
        quoteRecalculated = true
      }
    })

    const currentBreakdown = resultItems.length > 0
      ? resultItems.map((it: any) => `- ${it.name}: ${it.quantity}${it.unit ? ` ${it.unit}` : ''} x ${it.unitPrice} = ${it.subtotal}`).join('\n')
      : '(sin elementos todavía)'
    const systemPrompt = `Eres el asistente de cotizaciones de este negocio. Ya existe una cotización ${reopening ? 'que YA se le mandó al cliente y que el asesor está modificando para volver a mandarla actualizada' : 'EN BORRADOR, pendiente de revisión por un asesor humano (nunca se le ha mandado al cliente)'}:

${currentBreakdown}
TOTAL actual: ${draft.currency}${draft.total}

El asesor te va a pedir correcciones sobre esta cotización en lenguaje natural (agregar, quitar o cambiar la cantidad de algún elemento). Cuando te pida un cambio que afecte los elementos cotizados, vuelve a llamar la herramienta de cotización con la lista COMPLETA y ya corregida (no solo los que cambiaron, todos los que deben quedar, tanto en \`elementos\` como en \`elementos_manuales\` si ya había alguno) para que el total se recalcule con los precios reales — nunca inventes ni digas tú un precio o total.

Si te pide agregar un cargo que no está en el catálogo (ej. "agrega $700 de logística") pero te dio él mismo el nombre y el precio, mándalo en \`elementos_manuales\` — no lo rechaces por no estar en el catálogo, para eso existe ese campo. Si te pide agregar algo así pero NO te dio el precio, no llames la herramienta todavía: pregúntale primero cuál es el precio.

Si el asesor solo te hace una pregunta sin pedir un cambio, contesta sin llamar la herramienta. Responde siempre confirmando en una frase corta qué quedó, como si le hablaras a un compañero de equipo (no al cliente).`

    const chatHistory: AIChatTurn[] = Array.isArray(draft.chat_history)
      ? draft.chat_history.filter((m: any) => m?.role && m?.content)
      : []

    const { text, usage } = await callAIProviderWithTools({
      provider: toolCfg.provider,
      apiKey: toolCfg.apiKey,
      model: toolCfg.model,
      systemPrompt,
      history: chatHistory,
      userMessage: String(correctionText).trim(),
      temperature: 0.3,
      maxTokens: 1200,
      tools,
      executeTool: executor
    })
    await logAIUsage(supabaseAdmin, { botId, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow' })

    const newChatHistory = [
      ...chatHistory,
      { role: 'user', content: String(correctionText).trim() },
      { role: 'assistant', content: text?.trim() || '(sin comentario del asistente)' }
    ]

    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('quoter_quotes')
      .update({
        items: resultItems,
        not_found: resultNotFound,
        total: resultTotal,
        chat_history: newChatHistory,

        status: reopening && !quoteRecalculated ? 'sent' : 'draft',
        updated_at: new Date().toISOString(),

        locked_by: String(opts.adminName || '').trim() || 'Un asesor',
        locked_at: new Date().toISOString()
      })
      .eq('id', draftId)
      .eq('status', draft.status)
      .select('*')
      .single()
    if (updateErr) throw updateErr

    if (quoteRecalculated && botSettings?.quoter?.learningEnabled === true) {
      const learn = () => learnFromQuoterCorrection({
        botId,
        draft,
        itemsBefore: Array.isArray(draft.items) ? draft.items : [],
        itemsAfter: resultItems,
        correctionText,
        adminName: opts.adminName
      })
      try { after(learn) } catch { void learn() }
    }

    if (reopening && quoteRecalculated) {
      await supabaseAdmin.from('messages').insert({
        conversation_id: draft.conversation_id,
        bot_id: botId,
        sender: 'bot',
        content: `🧮 [Cotizador]: ${String(opts.adminName || '').trim() || 'Un asesor'} reabrió la cotización ya enviada (total anterior ${draft.currency}${draft.total}) para modificarla — falta volver a mandarla al cliente.`,
        is_internal_note: true
      })
    }

    return { ok: true, draft: updated, assistantReply: text }
}
