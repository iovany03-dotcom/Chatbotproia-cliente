import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { APP_BASE_URL } from '@/lib/appConfig'
import { whatsappIdVariants } from '@/lib/conversationImport'
import { fillProviderTokens, type ProviderContactRule, getHumanCommRules } from '@/lib/providerContactRules'
import { SUPERASSISTANT_NEW_QUESTION_LINK_TEMPLATE, SUPERASSISTANT_NEW_QUESTION_UTILITY_TEMPLATE, SUPERASSISTANT_NEW_QUESTION_TEMPLATE, getSuperassistantTemplate } from '@/lib/superassistantTemplates'
import { sendWhatsAppText, sendWhatsAppTemplate, hasOpenWhatsAppWindow, findConversationIdByPhone } from '@/lib/channelDelivery'
import { isRepeatedConsult } from '@/lib/superassistantTools'

export interface HumanCommStaff { id: string; first_name?: string | null; last_name?: string | null; whatsapp_id: string }

const OPEN_WINDOW_MS = 48 * 60 * 60 * 1000

const locks = new Map<string, Promise<unknown>>()
async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) || Promise.resolve()
  const run = prev.catch(() => {}).then(fn)
  locks.set(key, run)
  try { return await run } finally { if (locks.get(key) === run) locks.delete(key) }
}

async function addInternalNote(botId: string, conversationId: string, content: string, payload?: Record<string, any>) {
  await supabaseAdmin.from('messages').insert({
    conversation_id: conversationId, bot_id: botId, sender: 'bot', content, is_internal_note: true,
    ...(payload ? { payload } : {})
  })
}

async function loadConsultRows(conversationId: string, contactId: string) {
  const { data } = await supabaseAdmin
    .from('messages')
    .select('id, content, payload, created_at')
    .eq('conversation_id', conversationId)
    .eq('is_internal_note', true)
    .eq('payload->>human_comm_contact_id', contactId)
    .gte('created_at', new Date(Date.now() - OPEN_WINDOW_MS).toISOString())
    .order('created_at', { ascending: true })
  return (data || []) as { id: string; content: string; payload: any; created_at: string }[]
}

function questionOf(row: { content: string; payload: any }): string {
  if (row.payload?.human_comm_question) return String(row.payload.human_comm_question)
  const m = String(row.content || '').match(/"([\s\S]+?)"/)
  return m ? m[1] : String(row.content || '')
}

async function deliverConsult(opts: {
  botId: string; conversationId: string; botSettings: any; staff: HumanCommStaff; contactId: string
  rule: ProviderContactRule; pregunta: string; clientLabel: string
}): Promise<boolean> {
  const { botId, conversationId, botSettings, staff, contactId, rule, pregunta, clientLabel } = opts
  const hcPhoneId = botSettings?.connectedWhatsAppPhoneId
  const hcToken = botSettings?.connectedWhatsAppToken
  if (!hcPhoneId || !hcToken) return false
  const staffName = [staff.first_name, staff.last_name].filter(Boolean).join(' ').trim() || 'la persona'
  const phone = String(staff.whatsapp_id).replace(/\D/g, '')
  const conversationLink = `${APP_BASE_URL}/inbox?conversation=${conversationId}&botId=${botId}`

  const adminPhoneVariants = (Array.isArray(botSettings?.admins) ? botSettings.admins : [])
    .flatMap((a: any) => whatsappIdVariants(String(a?.phone || '').replace(/\D/g, '')))
    .filter(Boolean)
  const staffIsAdmin = whatsappIdVariants(phone).some(v => adminPhoneVariants.includes(v))
  const linkForStaff = staffIsAdmin ? conversationLink : '—'
  const questionText = staffIsAdmin
    ? `🦸 Nueva consulta de ${clientLabel}:\n\n"${pregunta}"\n\nVer conversación: ${conversationLink}\n\nPara responder, mantén presionado este mensaje → Responder, y escribe la respuesta que le quieres dar al cliente.`
    : `🦸 Nueva consulta de ${clientLabel}:\n\n"${pregunta}"\n\nPara responder, mantén presionado este mensaje → Responder, y escribe tu respuesta.`
  const linkTemplateText = SUPERASSISTANT_NEW_QUESTION_LINK_TEMPLATE.bodyText
    .replace('{{1}}', clientLabel).replace('{{2}}', pregunta).replace('{{3}}', linkForStaff)
  let usedTemplateText = linkTemplateText

  const sendGenericTemplate = async () => {
    if (!staffIsAdmin) {
      const chosen = getSuperassistantTemplate(botSettings, 'nuevaPregunta')
      const candidates = [
        { name: SUPERASSISTANT_NEW_QUESTION_UTILITY_TEMPLATE.name, language: SUPERASSISTANT_NEW_QUESTION_UTILITY_TEMPLATE.language, body: SUPERASSISTANT_NEW_QUESTION_UTILITY_TEMPLATE.bodyText },
        { name: chosen.name, language: chosen.language, body: chosen.name === SUPERASSISTANT_NEW_QUESTION_TEMPLATE.name ? SUPERASSISTANT_NEW_QUESTION_TEMPLATE.bodyText : `[Plantilla: ${chosen.name}] {{1}}: {{2}}` }
      ]
      for (const tpl of candidates) {
        const res = await sendWhatsAppTemplate({ phoneId: hcPhoneId, token: hcToken, to: phone, templateName: tpl.name, language: tpl.language, bodyParams: [clientLabel, pregunta] })
        if (res.ok && res.wamid) {
          usedTemplateText = tpl.body.replace('{{1}}', clientLabel).replace('{{2}}', pregunta)
          return res
        }
      }
    }
    usedTemplateText = linkTemplateText
    return sendWhatsAppTemplate({
      phoneId: hcPhoneId, token: hcToken, to: phone,
      templateName: SUPERASSISTANT_NEW_QUESTION_LINK_TEMPLATE.name,
      language: SUPERASSISTANT_NEW_QUESTION_LINK_TEMPLATE.language,
      bodyParams: [clientLabel, pregunta, linkForStaff]
    })
  }
  const ownTemplateName = String(rule.templateName || '').trim()
  const ownParams = (Array.isArray(rule.templateParams) && rule.templateParams.length > 0 ? rule.templateParams : ['{{consulta_cliente}}'])
    .map(pr => fillProviderTokens(String(pr || ''), { clientName: clientLabel, link: staffIsAdmin ? conversationLink : '', question: pregunta }).replace(/\{\{\s*ultimo_mensaje\s*\}\}/gi, pregunta).replace(/[\n\t]+/g, ' ').trim() || pregunta)
  const sendTemplate = async () => {
    if (ownTemplateName) {
      const own = await sendWhatsAppTemplate({
        phoneId: hcPhoneId, token: hcToken, to: phone,
        templateName: ownTemplateName,
        language: rule.templateLanguage || 'es_MX',
        bodyParams: ownParams
      })
      if (own.ok && own.wamid) {
        usedTemplateText = `[Plantilla: ${ownTemplateName}] ${ownParams.join(' · ')}`
        return own
      }
    }
    return sendGenericTemplate()
  }
  const windowOpen = await hasOpenWhatsAppWindow(botId, phone)
  let viaTemplate = !windowOpen
  let sendResult = windowOpen
    ? await sendWhatsAppText({ phoneId: hcPhoneId, token: hcToken, to: phone, body: questionText })
    : await sendTemplate()
  if (windowOpen && !sendResult.ok && sendResult.errorCode === 131047) {
    sendResult = await sendTemplate()
    viaTemplate = true
  }
  if (!sendResult.ok || !sendResult.wamid) {
    await addInternalNote(botId, conversationId, `⚠️ [Comunicación humana]: No se pudo consultar a ${staffName} por WhatsApp (${String(sendResult.error || 'error desconocido').slice(0, 120)}${windowOpen ? '' : ' — su ventana de 24 h está cerrada y la plantilla no se entregó'}). Se avisa a los administradores.`)
    return false
  }
  const sentText = viaTemplate ? usedTemplateText : questionText
  await supabaseAdmin.from('messages').insert({
    conversation_id: conversationId, bot_id: botId, sender: 'bot', content: sentText, is_internal_note: true,
    external_id: sendResult.wamid,
    payload: { superasistente_admin_phone: phone, meta_message_id: sendResult.wamid, human_comm: true, human_comm_name: staffName, human_comm_contact_id: contactId, human_comm_question: pregunta }
  })
  await addInternalNote(botId, conversationId, `🤝 [Comunicación humana]: Se le consultó a ${staffName} por WhatsApp — cuando conteste, el bot le responde al cliente 2 minutos después.`)
  try {
    const staffConversationId = await findConversationIdByPhone(botId, phone)
    if (staffConversationId && staffConversationId !== conversationId) {
      await supabaseAdmin.from('messages').insert({ conversation_id: staffConversationId, bot_id: botId, sender: 'bot', content: sentText })
      await supabaseAdmin.from('conversations').update({ last_message_preview: sentText.slice(0, 200), last_message_at: new Date().toISOString() }).eq('id', staffConversationId)
    }
  } catch (err) {
    console.error('HUMAN_COMM: Error registrando la consulta en la conversación de la persona:', err)
  }
  return true
}

export async function consultStaffOneAtATime(opts: {
  botId: string; conversationId: string; botSettings: any; staff: HumanCommStaff; contactId: string
  rule: ProviderContactRule; pregunta: string; clientLabel: string
}): Promise<boolean> {
  const { botId, conversationId, staff, contactId, pregunta } = opts
  return withLock(`${botId}:${conversationId}:${contactId}`, async () => {
    const rows = await loadConsultRows(conversationId, contactId)
    const openRows = rows.filter(r => r.payload?.human_comm === true && r.payload?.superasistente_consumed !== true)
    const queuedRows = rows.filter(r => r.payload?.human_comm_queued === true && r.payload?.human_comm_sent !== true)
    const staffName = [staff.first_name, staff.last_name].filter(Boolean).join(' ').trim() || 'la persona'

    if (isRepeatedConsult(pregunta, [...openRows, ...queuedRows].map(questionOf), { overlapThreshold: 0.6 })) {
      await addInternalNote(botId, conversationId, `🤝 [Comunicación humana]: Consulta repetida omitida — ${staffName} ya tiene esa duda (abierta o en cola).`)
      return true
    }
    if (openRows.length > 0) {
      await addInternalNote(
        botId, conversationId,
        `🤝 [Comunicación humana]: ${staffName} todavía no contesta la consulta anterior — esta queda en cola y se le manda cuando conteste: "${pregunta}"`,
        { human_comm_queued: true, human_comm_contact_id: contactId, human_comm_question: pregunta, human_comm_client_label: opts.clientLabel }
      )
      return true
    }
    return deliverConsult(opts)
  })
}

export async function sendNextQueuedConsult(opts: { botId: string; conversationId: string; contactId: string }): Promise<void> {
  const { botId, conversationId, contactId } = opts
  await withLock(`${botId}:${conversationId}:${contactId}`, async () => {
    const rows = await loadConsultRows(conversationId, contactId)

    if (rows.some(r => r.payload?.human_comm === true && r.payload?.superasistente_consumed !== true)) return
    const next = rows.find(r => r.payload?.human_comm_queued === true && r.payload?.human_comm_sent !== true)
    if (!next) return

    const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
    const botSettings = bot?.settings || {}
    const rule = getHumanCommRules(botSettings).find(r => r.contactId === contactId)?.rule
    const { data: staff } = await supabaseAdmin.from('contacts').select('id, first_name, last_name, whatsapp_id').eq('id', contactId).maybeSingle()
    if (!rule || !staff?.whatsapp_id) return
    const pregunta = questionOf(next)
    let clientLabel = String(next.payload?.human_comm_client_label || '')
    if (!clientLabel) {
      const { data: conv } = await supabaseAdmin.from('conversations').select('contact_id').eq('id', conversationId).maybeSingle()
      const { data: client } = conv?.contact_id ? await supabaseAdmin.from('contacts').select('first_name, email, whatsapp_id').eq('id', conv.contact_id).maybeSingle() : { data: null }
      clientLabel = client?.first_name || client?.email || client?.whatsapp_id || 'un cliente'
    }

    await supabaseAdmin.from('messages').update({ payload: { ...(next.payload || {}), human_comm_sent: true } }).eq('id', next.id)
    const ok = await deliverConsult({ botId, conversationId, botSettings, staff: staff as HumanCommStaff, contactId, rule, pregunta, clientLabel })
    if (!ok) await supabaseAdmin.from('messages').update({ payload: { ...(next.payload || {}), human_comm_sent: false } }).eq('id', next.id)
  })
}
