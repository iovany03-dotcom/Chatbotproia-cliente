import { randomUUID } from 'crypto'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { APP_BASE_URL } from '@/lib/appConfig'
import { internalFetchHeaders } from '@/lib/internalAuth'
import { existingAdminNames } from '@/lib/adminRename'
import { notifyQuoteDraftByWhatsApp } from '@/lib/quoteDraftWhatsApp'
import { filterImagesBySubject } from '@/lib/quoteImageFilter'
import { getSuperassistantTemplate, SUPERASSISTANT_NEW_QUESTION_LINK_TEMPLATE } from '@/lib/superassistantTemplates'
import { createWhatsAppTemplate } from '@/lib/whatsappTemplates'
import { AI_PROVIDER_ERROR_SOURCES, AI_FAILURE_ALERT_COOLDOWN_MS, isAiProviderErrorSource, aiFailureKind, buildAiFailureAlertMessage, channelLabelFromSource, buildChannelDisconnectedAlertMessage, CHANNEL_ALERT_COOLDOWN_MS, CHANNEL_ALERT_MARK_PREFIX } from '@/lib/aiFailureAlert'
import { enrollContactForAddedTags, enrollContactInSequenceById, computeNextSendAt } from '@/lib/sequences'
import { runCognitiveTools, matchAiTrigger, confirmHumanTransfer, shouldNotifyAdmin, screenNotifyAdminRules, matchesDateMention, extractTriggerCufs, validateCufValue, selectRelevantFlowPromptBlocks, matchPromptBlocksByKeywords, parseBlockKeywords, selectAgentForMessage, isSimpleCustomerMessage } from '@/lib/cognitiveTools'
import { findPrestashopOrder, findPrestashopProducts, PRESTASHOP_TOOL_DEFINITIONS, PRESTASHOP_BESTSELLERS_TOOL_DEFINITION, PRESTASHOP_CATEGORIES_TOOL_DEFINITION, executePrestashopTool } from '@/lib/prestashop'
import { buildSkydropxToolDefinitions, executeSkydropxTool, type SkydropxToolSettings } from '@/lib/skydropx'
import { buildMediaLibraryToolDefinitions, buildMediaLibraryExecutor, resolveMediaMarkersInText, rewriteMediaMarkersInPrompt, extractImageMarkerNames, buildSendOnceSmartPromptNote, searchMediaItems, type MediaToolItem, type MediaToolFolder } from '@/lib/mediaLibraryTools'
import { buildCalendarToolDefinitions, buildCalendarToolsExecutor, getAiEnabledEventTypes } from '@/lib/calendarTools'
import { parseIanaTimeZone } from '@/lib/timezone'
import { buildImageProposalToolDefinitions, buildImageProposalExecutor, searchWebImages, generateProposalImage, editProposalImage, buildFolderReferenceToolDefinition, FOLDER_REFERENCE_TOOL_NAME } from '@/lib/imageProposalTools'
import { buildConversationQuotesBlock, buildQuoterToolDefinitions, buildQuoterExecutor, isQuoterEnabled, getQuoterRecognitionImages, QUOTER_TOOL_NAME } from '@/lib/quoterTools'
import { buildPdfProposalToolDefinitions, buildPdfProposalExecutor, buildPdfProposalSaveExecutor, buildPdfProposalSendEmailExecutor, isPdfProposalEnabled, generateProposalPdfBytes, PDF_PROPOSAL_TOOL_NAME, PDF_PROPOSAL_SAVE_TOOL_NAME, PDF_PROPOSAL_SEND_EMAIL_TOOL_NAME } from '@/lib/pdfProposalTools'
import { PHONE_CONTEXT_VARIABLE, buildPhoneContextPromptBlock } from '@/lib/phoneContext'
import { SUPERASSISTANT_TOOL_NAME, SUPERASSISTANT_TOOL_DEFINITION, buildSuperassistantExecutor, isSameAsPendingConsultAI } from '@/lib/superassistantTools'
import { sendWhatsAppText, sendWhatsAppTemplate, hasOpenWhatsAppWindow, findConversationIdByPhone, ensureAdminAssistantConversation, SUPERASSISTANT_WHATSAPP_TEMPLATE_NAME, SUPERASSISTANT_WHATSAPP_TEMPLATE_LANGUAGE } from '@/lib/channelDelivery'
import { whatsappIdVariants } from '@/lib/conversationImport'
import { consultStaffOneAtATime } from '@/lib/humanCommConsult'
import { getActiveProviderRules, getHumanCommRules, buildHumanCommPromptBlock, fillProviderTokens, humanCommCriterion, PROVIDER_TAG, PROVIDER_CONTACT_COOLDOWN_MS } from '@/lib/providerContactRules'
import { sendBotEmail } from '@/lib/adminEmail'
import { rehostImageUrl } from '@/lib/imageOptimize'
import webpush from 'web-push'
import { VAPID_PUBLIC_KEY } from '@/lib/pushConfig'
import { formatNowForAIPrompt } from '@/lib/timezone'
import { botCan } from '@/lib/billing'
import type { AIAgent } from '@/types'
import {
  callAIProvider,
  callAIProviderWithTools,
  getApiKey,
  getProvider,
  resolveActionProvider,
  resolveActionModel,
  logAIUsage,
  supportsCustomTemperature,
  resolveToolProviderModel,
  type AIChatTurn,
  type AIToolDefinition,
  type AIToolExecutor,
  type AIProvider,
  type AICallResult
} from '@/lib/aiProviders'

const linkTemplateCreationTried = new Set<string>()

function lastMessageLine(userMessage: string): string {
  const lines = userMessage.split('\n').map(l => l.trim()).filter(Boolean)
  return lines.length > 0 ? lines[lines.length - 1] : userMessage
}

const CUF_COLLECT_SETTLE_MS = 3500

function pickCufAnswer(userMessage: string, validation?: string): string {
  const lines = userMessage.split('\n').map(l => l.trim()).filter(Boolean)
  if (lines.length === 0) return userMessage
  if (validation && validation !== 'none') {
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!validateCufValue(lines[i], validation)) return lines[i]
    }
  }
  return lines[lines.length - 1]
}

const TEAM_HISTORY_WINDOW = 12
const CUSTOMER_HISTORY_WINDOW = 40

const STALE_HISTORY_GAP_MS = 30 * 24 * 60 * 60 * 1000

function popHeldTail<T extends { sender?: string; payload?: any }>(msgs: T[]): T[] {
  const tail: T[] = []
  while (msgs.length && msgs[msgs.length - 1].sender !== 'contact' && msgs[msgs.length - 1].payload?.delivered_after_window_at) tail.unshift(msgs.pop() as T)
  return tail
}
const HELD_DELIVERED_NOTE = '[Nota interna: el cliente escribió el mensaje de abajo ANTES de recibir tus últimos mensajes del historial (estaban en espera y se le entregaron justo al contestar). Ya los tiene: no los repitas ni vuelvas a saludar; contesta solo lo que pregunte o pida que esos mensajes no cubran.]\n\n'

function dropStaleHistory<T extends { created_at?: string }>(msgs: T[], nowMs: number = Date.now()): { msgs: T[]; note: string } {
  let later = nowMs
  for (let i = msgs.length - 1; i >= 0; i--) {
    const t = msgs[i]?.created_at ? new Date(msgs[i].created_at as string).getTime() : NaN
    if (!Number.isFinite(t)) continue
    if (later - t > STALE_HISTORY_GAP_MS) {
      const days = Math.round((later - t) / (24 * 60 * 60 * 1000))
      const kept = msgs.slice(i + 1)
      const ago = days >= 60 ? `${Math.round(days / 30)} meses` : `${days} días`

      return {
        msgs: kept,
        note: kept.length === 0
          ? `[Nota del sistema: este cliente vuelve a escribir después de ${ago} sin conversación. Lo que se habló antes (fechas, lugar, número de personas, cotizaciones, precios) ya NO aplica — trátalo como una consulta nueva: no menciones ni reutilices datos de la conversación anterior.]\n\n`
          : `[Nota del sistema: este cliente ya había escrito hace más de ${ago}; esa conversación vieja ya no aplica y no aparece arriba. El historial de arriba ES la conversación actual: úsalo completo, no lo vuelvas a saludar ni le preguntes otra vez lo que ya contestó en ella.]\n\n`
      }
    }
    later = t
  }
  return { msgs, note: '' }
}

const ECONOMIC_HISTORY_WINDOW = 10
function isTeamContactForBot(botSettings: any, contact: any): boolean {
  const digits = (v: any) => String(v || '').replace(/\D/g, '')
  const contactPhone = digits(contact?.whatsapp_id)
  if (contactPhone.length < 10) return false
  const admins: any[] = Array.isArray(botSettings?.admins) ? botSettings.admins : []
  return admins.some(a => {
    const p = digits(a?.phone)
    return p.length >= 10 && p.slice(-10) === contactPhone.slice(-10)
  })
}

export async function insertMessageWithRetry(botId: string, row: Record<string, any>): Promise<string | null> {
  const id = randomUUID()
  for (let attempt = 0; attempt < 2; attempt++) {
    const { error } = await supabaseAdmin.from('messages').insert({ id, bot_id: botId, ...row })
    if (!error) return id
    if ((error as any).code === '23505') return id
    console.error(`Error guardando mensaje en Supabase (intento ${attempt + 1}/2):`, error)
    if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 400))
  }
  return null
}

const AI_BALANCE_ERROR_PATTERN = /credit balance|insufficient_quota|insufficient quota|billing|exceeded.*quota|out of credit/i

const CHANNEL_DISCONNECTED_ERROR_PATTERN = /access token.*(expired|invalid)|error validating access token|session has expired|token has expired|the user is not authorized|permission.*denied|application does not have permission|"code"\s*:\s*190\b/i

export function classifyBotErrorCategory(message: string): 'ai_balance' | 'channel_disconnected' | 'general' {
  if (AI_BALANCE_ERROR_PATTERN.test(message)) return 'ai_balance'
  if (CHANNEL_DISCONNECTED_ERROR_PATTERN.test(message)) return 'channel_disconnected'
  return 'general'
}

export async function logBotError(opts: {
  botId: string
  conversationId?: string | null
  source: string
  nodeName?: string | null
  error: unknown
}): Promise<void> {
  try {
    const message = opts.error instanceof Error ? opts.error.message : String((opts.error as any)?.message || opts.error || 'Error desconocido')
    await supabaseAdmin.from('bot_error_log').insert({
      bot_id: opts.botId,
      conversation_id: opts.conversationId || null,
      source: opts.source,
      category: classifyBotErrorCategory(message),
      node_name: opts.nodeName || null,
      error_message: message.slice(0, 2000)
    })
    if (isAiProviderErrorSource(opts.source)) await alertAdminsAiFailure(opts.botId, opts.conversationId || null, opts.source, message)
    else if (classifyBotErrorCategory(message) === 'channel_disconnected' && channelLabelFromSource(opts.source)) await alertAdminsChannelDisconnected(opts.botId, opts.conversationId || null, opts.source, message)
  } catch (logErr) {
    console.error('No se pudo guardar en bot_error_log:', logErr)
  }
}

async function alertAdminsAiFailure(botId: string, conversationId: string | null, source: string, message: string): Promise<void> {
  try {
    const kind = aiFailureKind(classifyBotErrorCategory(message))
    const { data: bot } = await supabaseAdmin.from('bots').select('name, settings').eq('id', botId).single()
    const recipients: string[] = Array.isArray(bot?.settings?.aiTools?.aiErrorAlertRecipients) ? bot!.settings.aiTools.aiErrorAlertRecipients : []
    if (recipients.length === 0) return
    const since = new Date(Date.now() - AI_FAILURE_ALERT_COOLDOWN_MS).toISOString()
    const { data: recent } = await supabaseAdmin
      .from('bot_error_log')
      .select('category')
      .eq('bot_id', botId)
      .in('source', AI_PROVIDER_ERROR_SOURCES)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(50)

    const sameKind = (recent || []).filter(r => aiFailureKind(r.category) === kind).length
    if (sameKind > 1) return
    await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
      body: JSON.stringify({
        botId,
        admins: recipients,
        message: buildAiFailureAlertMessage({ kind, provider: source, botName: bot?.name, detail: message }),
        conversationId,
        whatsapp: true
      })
    })
  } catch (err) {
    console.error('No se pudo avisar a los administradores del fallo de IA:', err)
  }
}

async function alertAdminsChannelDisconnected(botId: string, conversationId: string | null, source: string, message: string): Promise<void> {
  try {
    const channel = channelLabelFromSource(source)
    if (!channel) return
    const markSource = `${CHANNEL_ALERT_MARK_PREFIX}${source}`
    const since = new Date(Date.now() - CHANNEL_ALERT_COOLDOWN_MS).toISOString()
    const { data: recentMarks } = await supabaseAdmin
      .from('bot_error_log')
      .select('id')
      .eq('bot_id', botId)
      .eq('source', markSource)
      .gte('created_at', since)
      .limit(1)
    if ((recentMarks || []).length > 0) return

    const { data: bot } = await supabaseAdmin.from('bots').select('name, settings').eq('id', botId).single()
    let recipients: string[] = Array.isArray(bot?.settings?.aiTools?.aiErrorAlertRecipients) ? bot!.settings.aiTools.aiErrorAlertRecipients : []
    if (recipients.length === 0) {
      const admins: any[] = Array.isArray(bot?.settings?.admins) ? bot!.settings.admins : []
      recipients = admins.filter(a => a?.role === 'Owner' && a?.name).map(a => String(a.name))
    }
    if (recipients.length === 0) return

    await supabaseAdmin.from('bot_error_log').insert({
      bot_id: botId,
      conversation_id: null,
      source: markSource,
      category: 'general',
      node_name: null,
      error_message: `Aviso enviado a: ${recipients.join(', ')}`.slice(0, 2000)
    })
    await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
      body: JSON.stringify({
        botId,
        admins: recipients,
        message: buildChannelDisconnectedAlertMessage({ channel, botName: bot?.name, detail: message }),
        conversationId
      })
    })
  } catch (err) {
    console.error('No se pudo avisar a los administradores del canal desconectado:', err)
  }
}

export async function notifyAdminsOnNewLiveMessage(
  botId: string,
  botSettings: any,
  contactName: string,
  messageText: string,
  conversationId?: string,

  assignedAdminIds?: string[]
): Promise<void> {
  const preview = (messageText || '').trim()
  const truncated = preview.length > 200 ? `${preview.slice(0, 200)}…` : preview

  const aiTools = botSettings?.aiTools || {}
  const recipients: string[] = Array.isArray(aiTools.notifyAdminRecipients) ? aiTools.notifyAdminRecipients : []
  const enabled = aiTools.notifyAdmin === true && aiTools.notifyAdminOnEveryMessage === true && recipients.length > 0
  if (enabled) {
    const message = `Nuevo mensaje de ${contactName || 'un cliente'}${truncated ? `: "${truncated}"` : ''}`
    try {
      await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
        body: JSON.stringify({ botId, admins: recipients, message, conversationId })
      })
    } catch (err) {
      console.error('NOTIFY_ADMIN_LIVE_MESSAGE: Error notificando administradores:', err)
    }
  }

  await notifyAssignedAdminsOnNewMessage(botId, botSettings, assignedAdminIds, contactName, truncated, conversationId)
}

export async function notifyAdminRulesWhilePaused(opts: {
  botId: string
  botSettings: any
  conversationId: string
  contact: { id: string; first_name?: string | null; last_name?: string | null; email?: string | null; whatsapp_id?: string | null; tags?: string[] | null; variables?: Record<string, any> | null }
  userMessage: string
  messageType?: string
}): Promise<void> {
  try {
    const { botId, botSettings, conversationId } = opts
    if (botSettings?.aiTools?.notifyAdmin !== true) return
    const rules: any[] = (Array.isArray(botSettings?.aiTools?.notifyAdminRules) ? botSettings.aiTools.notifyAdminRules : [])
      .filter((r: any) => r?.alsoWhenPaused === true && String(r?.description || '').trim() && String(r?.message || '').trim()
        && Array.isArray(r?.recipients) && r.recipients.length > 0)
    if (rules.length === 0) return
    const toolCfg = resolveToolProviderModel(botSettings, 'aiTriggers')
    if (!toolCfg) return
    const cfg = {
      ...toolCfg,
      onUsage: (usage: AICallResult['usage']) => { void logAIUsage(supabaseAdmin, { botId, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow', conversationId }) }
    }

    const { data: recentNotes } = await supabaseAdmin
      .from('messages')
      .select('content')
      .eq('conversation_id', conversationId)
      .eq('is_internal_note', true)
      .like('content', '📣 [Notificar Administrador]: Se avisó%')
      .gte('created_at', new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString())
      .limit(50)
    const alreadyNotified = new Set((recentNotes || [])
      .map((n: any) => String(n.content || '').match(/Regla: (.+?)\.\s*$/)?.[1]?.trim())
      .filter(Boolean))
    const pending = rules.filter((r: any) => !(r?.id && alreadyNotified.has(String(r.id))))
    if (pending.length === 0) return

    const { data: recentRows } = await supabaseAdmin
      .from('messages')
      .select('sender, content')
      .eq('conversation_id', conversationId)
      .or('is_internal_note.is.null,is_internal_note.eq.false')
      .order('created_at', { ascending: false })
      .limit(24)
    const rows = (recentRows || []).reverse()
      .filter((m: any) => (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && m.content?.trim())

    if (rows.length && rows[rows.length - 1].sender === 'contact') rows.pop()
    const history: AIChatTurn[] = rows.map((m: any) => ({ role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' as const : 'user' as const, content: m.content }))
    const messageType = opts.messageType || 'Texto'
    const userMessage = String(opts.userMessage || '').trim()
      || (messageType !== 'Texto' ? `(El cliente envió un archivo de tipo ${messageType}, sin texto.)` : '')
    if (!userMessage) return

    const timezone: string = (Array.isArray(botSettings?.bookingEventTypes)
      ? botSettings.bookingEventTypes.find((e: any) => e?.timezone)?.timezone
      : undefined) || 'America/Mexico_City'
    const { weekday, dateLabel } = formatCurrentDateForPrompt(timezone)
    const engineContact: EngineContact = {
      id: opts.contact.id,
      first_name: opts.contact.first_name || '',
      last_name: opts.contact.last_name,
      email: opts.contact.email,
      whatsapp_id: opts.contact.whatsapp_id,
      tags: opts.contact.tags || [],
      variables: opts.contact.variables || {}
    }

    for (const rule of pending) {
      const matches = await shouldNotifyAdmin(cfg, userMessage, history, String(rule.description).trim(), (err) => {
        void logBotError({ botId, conversationId, source: 'Notificar Administrador', error: err })
      }, `${weekday} ${dateLabel}`)
      if (!matches) continue
      const message = resolveTemplates(String(rule.message).trim(), engineContact, userMessage, messageType, timezone)
      await supabaseAdmin.from('messages').insert({
        conversation_id: conversationId,
        bot_id: botId,
        sender: 'bot',
        is_internal_note: true,
        content: `📣 [Notificar Administrador]: Se avisó a ${existingAdminNames(botSettings, rule.recipients).join(', ') || 'nadie (ningún destinatario sigue siendo administrador)'}. Regla: ${rule?.id || 'sin id'}.`
      })
      await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
        body: JSON.stringify({ botId, admins: rule.recipients, message, conversationId, whatsapp: true })
      })
    }
  } catch (err) {
    console.error('NOTIFY_ADMIN_PAUSED: Error revisando reglas con el bot pausado:', err)
  }
}

async function notifyAssignedAdminsOnNewMessage(
  botId: string,
  botSettings: any,
  assignedAdminIds: string[] | undefined,
  contactName: string,
  truncatedPreview: string,
  conversationId?: string
): Promise<void> {
  const ids = Array.isArray(assignedAdminIds) ? assignedAdminIds.filter(Boolean) : []
  if (ids.length === 0) return
  const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY
  if (!vapidPrivateKey || !VAPID_PUBLIC_KEY) return
  const allAdmins: any[] = Array.isArray(botSettings?.admins) ? botSettings.admins : []
  const targets = allAdmins.filter(a => ids.includes(a.id) && a.notifyOnLiveChat !== false)
  if (targets.length === 0) return

  webpush.setVapidDetails((process.env.VAPID_SUBJECT || 'mailto:admin@example.com'), VAPID_PUBLIC_KEY, vapidPrivateKey)
  const pushUrl = conversationId ? `/inbox?conversation=${conversationId}&botId=${botId}` : '/inbox'
  const body = `${contactName || 'Un cliente'} te escribió${truncatedPreview ? `: "${truncatedPreview}"` : ''}`

  for (const admin of targets) {
    try {
      const { data: subs } = await supabaseAdmin.from('push_subscriptions').select('*').eq('admin_id', admin.id)
      for (const sub of (subs || [])) {
        try {
          await webpush.sendNotification(sub.subscription, JSON.stringify({ title: 'Conversación asignada', body, url: pushUrl }))
        } catch (err: any) {
          if (err.statusCode === 404 || err.statusCode === 410) {
            await supabaseAdmin.from('push_subscriptions').delete().eq('id', sub.id)
          }
        }
      }
    } catch (err) {
      console.error('NOTIFY_ASSIGNED_ADMIN: Error mandando push:', err)
    }
  }
}

type Attachment = { url: string; type: 'image' | 'video' | 'audio' | 'document' | 'location'; name?: string; caption?: string; latitude?: number; longitude?: number; address?: string }
type MessageButton = {
  id: string
  label: string
  action: 'message' | 'flow' | 'url' | 'call' | 'runAction' | 'step' | 'externalStep'
  flowId?: string
  targetNodeId?: string
  url?: string
  phone?: string
  runActionType?: 'addTag' | 'removeTag' | 'setCUF'
  runActionKey?: string
  runActionValue?: string
}

export type OutgoingMessage = { content: string; attachments?: Attachment[]; buttons?: MessageButton[]; delayMs?: number; messageId?: string | null; replyToExternalId?: string | null }

function linkBookingButtonsToContact(buttons: MessageButton[], contactId: string): MessageButton[] {
  return buttons.map(b => {
    if (b.action !== 'url' || !b.url) return b
    try {
      const url = new URL(b.url, APP_BASE_URL)
      const isOwnBookingLink = url.origin === new URL(APP_BASE_URL).origin && /^\/(book|booking\/manage)\//.test(url.pathname)
      if (isOwnBookingLink && !url.searchParams.get('contact')) {
        url.searchParams.set('contact', contactId)
        return { ...b, url: url.toString() }
      }
    } catch {
      // URL inválida — se deja tal cual, no es este el lugar para validarla.
    }
    return b
  })
}

interface EngineContact {
  id: string
  first_name: string
  last_name?: string | null
  email?: string | null
  whatsapp_id?: string | null
  tags: string[]
  variables: Record<string, any>
}

function formatCurrentDateForPrompt(timezone: string): { weekday: string; dateLabel: string; timeLabel: string } {
  const now = new Date()
  const weekday = new Intl.DateTimeFormat('es-MX', { weekday: 'long', timeZone: timezone }).format(now)
  const dateLabel = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: timezone }).format(now)
  const timeLabel = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: timezone }).format(now)
  return { weekday, dateLabel, timeLabel }
}

function formatAnnouncementDateLabel(dateStr: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || '')
  if (!m) return ''
  const d = new Date(Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10)))
  return new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(d)
}

export async function sendSuperassistantQuestionWhatsApp(opts: { botId: string; botSettings: any; conversationId: string; contactLabel: string; pregunta: string; recipients: string[] }): Promise<void> {
  const { botId, botSettings, conversationId, contactLabel, pregunta, recipients } = opts
  try {

    const phoneId = botSettings?.connectedWhatsAppPhoneId
    const waToken = botSettings?.connectedWhatsAppToken
    if (phoneId && waToken) {

      const SUPERASSISTANT_WHATSAPP_COOLDOWN_MS = 5 * 60 * 1000
      const { data: recentNotes } = await supabaseAdmin
        .from('messages')
        .select('created_at, payload')
        .eq('conversation_id', conversationId)
        .eq('is_internal_note', true)
        .not('external_id', 'is', null)
        .order('created_at', { ascending: false })
        .limit(5)
      const lastWaNotice = (recentNotes || []).find((m: any) => m.payload?.superasistente_admin_phone)
      const recentlyNotified = !!lastWaNotice && (Date.now() - new Date(lastWaNotice.created_at).getTime()) < SUPERASSISTANT_WHATSAPP_COOLDOWN_MS

      const allAdmins: any[] = Array.isArray(botSettings?.admins) ? botSettings.admins : []
      const trimmedRecipients = recipients.map(n => n.trim())
      const whatsappTargets = recentlyNotified ? [] : allAdmins.filter(a =>
        (trimmedRecipients.length === 0 || trimmedRecipients.includes((a.name || '').trim())) &&
        a.notifyOnAdminMention !== false &&
        a.notifyChannels?.whatsapp && a.phone
      )

      const conversationLink = `${APP_BASE_URL}/inbox?conversation=${conversationId}&botId=${botId}`
      const questionText = `🦸 Nueva pregunta de ${contactLabel}:\n\n"${pregunta}"\n\nVer conversación: ${conversationLink}\n\nPara responder, mantén presionado este mensaje → Responder, y escribe la respuesta que le quieres dar al cliente.`

      const templateText = `🦸 Nueva pregunta de ${contactLabel}:\n\n"${pregunta}"\n\nResponde citando este mensaje con la respuesta que le quieres dar al cliente.`

      const useLinkTemplate = !botSettings?.aiTools?.superasistenteTemplates?.nuevaPregunta?.name
      const linkTemplateText = SUPERASSISTANT_NEW_QUESTION_LINK_TEMPLATE.bodyText
        .replace('{{1}}', contactLabel).replace('{{2}}', pregunta).replace('{{3}}', conversationLink)
      for (const admin of whatsappTargets) {
        const adminPhone = String(admin.phone).replace(/\D/g, '')
        if (!adminPhone) continue
        try {
          let usedLinkTemplate = false
          const sendTemplate = async () => {
            if (useLinkTemplate) {
              const withLink = await sendWhatsAppTemplate({
                phoneId,
                token: waToken,
                to: adminPhone,
                templateName: SUPERASSISTANT_NEW_QUESTION_LINK_TEMPLATE.name,
                language: SUPERASSISTANT_NEW_QUESTION_LINK_TEMPLATE.language,
                bodyParams: [contactLabel, pregunta, conversationLink]
              })
              if (withLink.ok) { usedLinkTemplate = true; return withLink }
              if (withLink.errorCode === 132001 && !linkTemplateCreationTried.has(botId)) {
                linkTemplateCreationTried.add(botId)
                await createWhatsAppTemplate(botId, SUPERASSISTANT_NEW_QUESTION_LINK_TEMPLATE).catch(() => null)
              }
            }
            return sendWhatsAppTemplate({
              phoneId,
              token: waToken,
              to: adminPhone,
              templateName: getSuperassistantTemplate(botSettings, 'nuevaPregunta').name,
              language: getSuperassistantTemplate(botSettings, 'nuevaPregunta').language,
              bodyParams: [contactLabel, pregunta]
            })
          }

          const windowOpen = await hasOpenWhatsAppWindow(botId, adminPhone)
          let sendResult = windowOpen
            ? await sendWhatsAppText({ phoneId, token: waToken, to: adminPhone, body: questionText })
            : await sendTemplate()

          if (windowOpen && !sendResult.ok && sendResult.errorCode === 131047) {
            sendResult = await sendTemplate()
          }
          if (sendResult.ok && sendResult.wamid) {
            const sentText = windowOpen ? questionText : (usedLinkTemplate ? linkTemplateText : templateText)

            await supabaseAdmin.from('messages').insert({
              conversation_id: conversationId,
              bot_id: botId,
              sender: 'bot',
              content: sentText,
              is_internal_note: true,
              external_id: sendResult.wamid,
              payload: { superasistente_admin_phone: adminPhone, meta_message_id: sendResult.wamid }
            })

            try {

              const adminConversationId = botSettings?.aiTools?.superasistenteAdminChatsInAssistantTab === true
                ? await ensureAdminAssistantConversation(botId, admin.name, adminPhone)
                : await findConversationIdByPhone(botId, adminPhone)
              if (adminConversationId && adminConversationId !== conversationId) {
                await supabaseAdmin.from('messages').insert({
                  conversation_id: adminConversationId,
                  bot_id: botId,
                  sender: 'bot',
                  content: sentText
                })
                await supabaseAdmin.from('conversations').update({
                  last_message_preview: sentText.slice(0, 200),
                  last_message_at: new Date().toISOString()
                }).eq('id', adminConversationId)
              }
            } catch (err) {
              console.error('SUPERASSISTANT_WHATSAPP: Error registrando el aviso en la conversación del admin:', err)
            }
          }
        } catch (err) {
          console.error('SUPERASSISTANT_WHATSAPP: Error mandando aviso por WhatsApp:', err)
        }
      }
    }
  } catch (err) {
    console.error('SUPERASSISTANT_WHATSAPP: Error mandando la consulta por WhatsApp:', err)
  }
}

const DOUBT_NOTICE_PREFIX = '🙋 [Duda]'
const DOUBT_NOTICE_COOLDOWN_MS = 2 * 60 * 60 * 1000
export async function notifyDoubtInApiManagedConversation(opts: { botId: string; botSettings: any; conversationId: string; contact: EngineContact; userMessage: string }): Promise<void> {
  try {
    const recipients: string[] = Array.isArray(opts.botSettings?.aiTools?.superasistenteRecipients) ? opts.botSettings.aiTools.superasistenteRecipients.map((n: string) => String(n || '').trim()).filter(Boolean) : []
    if (recipients.length === 0) return
    const { data: recent } = await supabaseAdmin
      .from('messages')
      .select('id')
      .eq('conversation_id', opts.conversationId)
      .eq('is_internal_note', true)
      .like('content', `${DOUBT_NOTICE_PREFIX}%`)
      .gte('created_at', new Date(Date.now() - DOUBT_NOTICE_COOLDOWN_MS).toISOString())
      .limit(1)
    if (recent && recent.length > 0) return
    const toolCfg = resolveToolProviderModel(opts.botSettings, 'superasistente')
    if (!toolCfg) return
    const { data: rows } = await supabaseAdmin
      .from('messages')
      .select('sender, content')
      .eq('conversation_id', opts.conversationId)
      .or('is_internal_note.is.null,is_internal_note.eq.false')
      .order('created_at', { ascending: false })
      .limit(8)
    const transcript = (rows || []).slice().reverse()
      .map((m: any) => `${m.sender === 'contact' ? 'Persona' : 'Empresa'}: ${String(m.content || '').slice(0, 400)}`)
      .join('\n')
    const { text, usage } = await callAIProvider({
      provider: toolCfg.provider,
      apiKey: toolCfg.apiKey,
      model: toolCfg.model,
      systemPrompt: `Revisas los mensajes que una persona manda por WhatsApp a una empresa, en una conversación que atiende otro sistema conectado por API (avisos, comprobantes, documentos). Decide si el ÚLTIMO mensaje de la persona trae una DUDA o un PROBLEMA que necesita que alguien del equipo lo revise o le conteste: una pregunta, un pago o cobro incorrecto, algo que falta, un error, una queja, o algo que la empresa no le respondió.\nNO es duda: confirmar que todo está bien ("todo bien", "ok", "gracias", "sí"), mandar fotos, contratos o evidencias sin preguntar nada, o saludar.\n\nCONVERSACIÓN RECIENTE:\n${transcript}\n\nResponde ÚNICAMENTE con JSON válido: {"duda":true|false,"resumen":"la duda en una oración, en tercera persona"}`,
      history: [],
      userMessage: 'Responde solo el JSON.',
      temperature: 0,
      maxTokens: 150
    })
    await logAIUsage(supabaseAdmin, { botId: opts.botId, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow', conversationId: opts.conversationId })
    const json = String(text || '').match(/\{[\s\S]*\}/)
    const parsed = json ? JSON.parse(json[0]) : null
    if (parsed?.duda !== true) return
    const who = [opts.contact.first_name, opts.contact.last_name].filter(Boolean).join(' ').trim() || opts.contact.whatsapp_id || 'Un contacto'
    const resumen = String(parsed?.resumen || opts.userMessage).trim().slice(0, 300)

    const pregunta = `🙋 Duda: ${resumen}`
    await supabaseAdmin.from('messages').insert({
      conversation_id: opts.conversationId,
      bot_id: opts.botId,
      sender: 'bot',
      is_internal_note: true,
      content: `🦸 [Superasistente]: Avisando al equipo — "${pregunta}"`
    })
    const res = await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
      body: JSON.stringify({ botId: opts.botId, admins: recipients, message: `🦸 Superasistente — ${who} necesita tu ayuda:\n"${pregunta}"\n\nResponde desde el Inbox activando el Modo Superasistente en esa conversación.`, conversationId: opts.conversationId })
    })
    await sendSuperassistantQuestionWhatsApp({ botId: opts.botId, botSettings: opts.botSettings, conversationId: opts.conversationId, contactLabel: who, pregunta, recipients })
    await supabaseAdmin.from('messages').insert({
      conversation_id: opts.conversationId,
      bot_id: opts.botId,
      sender: 'bot',
      is_internal_note: true,
      content: `${DOUBT_NOTICE_PREFIX}: ${resumen} — ${res.ok ? `consulta de Súper Asistente para ${recipients.join(', ')}` : 'no se pudo avisar al equipo'}.`
    })
  } catch (err) {
    console.error('DOUBT_NOTICE: Error avisando la duda', opts.conversationId, err)
  }
}

function resolveTemplates(text: string, contact: EngineContact, userMsg: string, messageType?: string, businessTimezone: string = 'America/Mexico_City'): string {
  if (!text) return ''
  return text.replace(/{{([^}]+)}}/g, (match, p1) => {
    const varName = p1.trim()
    const normalizedVar = varName.toLowerCase().replace(/[\s_-]/g, '')

    if (['currentusertime', 'fechaactual', 'diaactualsemana', 'horaactual'].includes(normalizedVar)) {
      const { weekday, dateLabel, timeLabel } = formatCurrentDateForPrompt(businessTimezone)
      if (normalizedVar === 'diaactualsemana') return weekday
      if (normalizedVar === 'horaactual') return timeLabel

      return `${weekday} ${dateLabel}`
    }

    if (['ultimomensaje', 'lastinput', 'textinput', 'userinput', 'mensaje'].includes(normalizedVar)) {

      if (messageType && messageType !== 'Texto' && messageType !== 'Reacción' && contact.variables?.['imagen_recibida']) {
        return contact.variables['imagen_recibida']
      }
      return userMsg
    }

    const contactVars = contact.variables || {}
    if (contactVars[varName] !== undefined) return String(contactVars[varName])

    const targetKey = Object.keys(contactVars).find(k => {
      const normKey = k.toLowerCase().replace(/[\s_-]/g, '')
      return normKey === normalizedVar || normKey === normalizedVar + 's' || normalizedVar === normKey + 's'
    })
    if (targetKey && contactVars[targetKey] !== undefined) return String(contactVars[targetKey])

    if (normalizedVar === 'firstname') return contact.first_name || ''
    if (normalizedVar === 'lastname') return contact.last_name || ''
    if (normalizedVar === 'fullname') return `${contact.first_name || ''} ${contact.last_name || ''}`.trim()
    if (normalizedVar === 'email') return contact.email || ''
    if (normalizedVar === 'phone') return contact.whatsapp_id || ''

    return ''
  })
}

function resolveVariableValue(variableName: string, contact: EngineContact, userMsg: string, messageType?: string): any {
  if (!variableName) return ''
  const norm = variableName.trim().toLowerCase()

  if (contact.variables && contact.variables[variableName] !== undefined) return contact.variables[variableName]
  if (contact.variables) {
    const matchedKey = Object.keys(contact.variables).find(k => k.toLowerCase() === norm)
    if (matchedKey && contact.variables[matchedKey] !== undefined) return contact.variables[matchedKey]
  }

  switch (norm) {
    case 'idioma': return contact.variables?.['idioma'] || 'Spanish'
    case 'nombre completo':
    case 'nombre_completo': return `${contact.first_name || ''} ${contact.last_name || ''}`.trim() || 'Usuario Demo'
    case 'país':
    case 'pais': return contact.variables?.['pais'] || contact.variables?.['país'] || 'México'
    case 'continente': return contact.variables?.['continente'] || 'América'
    case 'género':
    case 'genero': return contact.variables?.['genero'] || contact.variables?.['género'] || 'Masculino'
    case 'etiquetas': return contact.tags || []
    case 'último mensaje de usuario':
    case 'ultimo_mensaje_usuario': return userMsg
    case 'tipo de último mensaje':
    case 'tipo_de_ultimo_mensaje': return messageType || 'Texto'
    case 'dirección email':
    case 'direccion_email': return contact.email || contact.variables?.['email'] || ''
    case 'sin responder': return (contact.tags || []).includes('Sin responder') ? 'Sí' : 'No'
    case 'no leído':
    case 'no leido': return (contact.tags || []).includes('No leído') ? 'Sí' : 'No'
    case 'está dentro del horario laboral':
    case 'esta_dentro_horario_laboral': {
      const now = new Date()
      const hr = now.getHours()
      const dy = now.getDay()
      return (dy >= 1 && dy <= 5 && hr >= 9 && hr < 18) ? 'Sí' : 'No'
    }
    case 'fecha actual':
    case 'fecha_actual': {
      const now = new Date()
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    }
    case 'hora actual':
    case 'hora_actual': {
      const now = new Date()
      return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    }
    case 'día actual de la semana':
    case 'dia_actual_semana':
      return ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'][new Date().getDay()]
    default:
      return ''
  }
}

function parseDate(val: any): Date | null {
  if (!val) return null
  const str = String(val).trim()

  const ddmmyyyyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{1,2}))?/)
  if (ddmmyyyyMatch) {
    const d = parseInt(ddmmyyyyMatch[1], 10)
    const m = parseInt(ddmmyyyyMatch[2], 10) - 1
    const y = parseInt(ddmmyyyyMatch[3], 10)
    const h = ddmmyyyyMatch[4] ? parseInt(ddmmyyyyMatch[4], 10) : 0
    const min = ddmmyyyyMatch[5] ? parseInt(ddmmyyyyMatch[5], 10) : 0
    return new Date(y, m, d, h, min)
  }

  const yyyymmddMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/)
  if (yyyymmddMatch) {
    const y = parseInt(yyyymmddMatch[1], 10)
    const m = parseInt(yyyymmddMatch[2], 10) - 1
    const d = parseInt(yyyymmddMatch[3], 10)
    const h = yyyymmddMatch[4] ? parseInt(yyyymmddMatch[4], 10) : 0
    const min = yyyymmddMatch[5] ? parseInt(yyyymmddMatch[5], 10) : 0
    const s = yyyymmddMatch[6] ? parseInt(yyyymmddMatch[6], 10) : 0
    return new Date(y, m, d, h, min, s)
  }

  const parsed = new Date(str)
  return isNaN(parsed.getTime()) ? null : parsed
}

function evaluateCondition(varValue: any, op: string, targetVal: string): boolean {
  const cleanTarget = (targetVal || '').trim().toLowerCase()
  const cleanOp = (op || '').trim().toLowerCase()

  if (cleanOp === 'existe' || cleanOp === 'tiene algún valor') {
    if (Array.isArray(varValue)) return varValue.length > 0
    return varValue !== undefined && varValue !== null && String(varValue).trim() !== ''
  }
  if (cleanOp === 'no existe' || cleanOp === 'has no value') {
    if (Array.isArray(varValue)) return varValue.length === 0
    return varValue === undefined || varValue === null || String(varValue).trim() === ''
  }

  if (Array.isArray(varValue)) {
    const strArray = varValue.map(item => String(item).trim().toLowerCase())
    if (cleanOp === 'igual a' || cleanOp === 'es') return strArray.includes(cleanTarget)
    if (cleanOp === 'no es') return !strArray.includes(cleanTarget)
    if (cleanOp === 'contiene') return strArray.some(item => item.includes(cleanTarget))
    if (cleanOp === 'no contiene') return !strArray.some(item => item.includes(cleanTarget))
    if (cleanOp === 'empieza por') return strArray.some(item => item.startsWith(cleanTarget))
    if (cleanOp === 'termina en') return strArray.some(item => item.endsWith(cleanTarget))
    return false
  }

  const compareValues = (v1: any, v2: any): number => {
    const date1 = parseDate(v1)
    const date2 = parseDate(v2)
    if (date1 && date2) {
      const d1 = new Date(date1.getFullYear(), date1.getMonth(), date1.getDate())
      const d2 = new Date(date2.getFullYear(), date2.getMonth(), date2.getDate())
      return d1.getTime() - d2.getTime()
    }
    const timeFormat = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/
    const s1 = String(v1 || '').trim()
    const s2 = String(v2 || '').trim()
    if (timeFormat.test(s1) && timeFormat.test(s2)) {
      const [h1, m1] = s1.split(':').map(Number)
      const [h2, m2] = s2.split(':').map(Number)
      if (h1 !== h2) return h1 - h2
      return m1 - m2
    }
    const n1 = parseFloat(v1)
    const n2 = parseFloat(v2)
    if (!isNaN(n1) && !isNaN(n2)) return n1 - n2
    return String(v1).toLowerCase().localeCompare(String(v2).toLowerCase())
  }

  const strValue = String(varValue !== undefined && varValue !== null ? varValue : '').trim().toLowerCase()

  if (cleanOp === 'igual a' || cleanOp === 'es') return compareValues(varValue, targetVal) === 0
  if (cleanOp === 'no es') return compareValues(varValue, targetVal) !== 0
  if (cleanOp === 'contiene') return strValue.includes(cleanTarget)
  if (cleanOp === 'no contiene') return !strValue.includes(cleanTarget)
  if (cleanOp === 'empieza por') return strValue.startsWith(cleanTarget)
  if (cleanOp === 'termina en') return strValue.endsWith(cleanTarget)
  if (cleanOp === 'mayor que') return compareValues(varValue, targetVal) > 0
  if (cleanOp === 'menor que') return compareValues(varValue, targetVal) < 0
  if (cleanOp === 'mayor o igual a') return compareValues(varValue, targetVal) >= 0
  if (cleanOp === 'menor o igual a') return compareValues(varValue, targetVal) <= 0
  if (cleanOp === 'en el intervalo' || cleanOp === 'fuera del intervalo') {
    const parts = cleanTarget.split(',').map(s => s.trim())
    if (parts.length < 2) return false
    const inRange = compareValues(varValue, parts[0]) >= 0 && compareValues(varValue, parts[1]) <= 0
    return cleanOp === 'en el intervalo' ? inRange : !inRange
  }
  return false
}

const MAX_WAIT_MS = 20_000

function getFlowMeta(flowRow: any): { name?: string; startNodeId?: string } {
  const meta = (flowRow?.nodes || []).find((n: any) => n.id === '__metadata__')
  return meta?.data || {}
}

function getConditionBranches(data: any): { id: string; logic?: string; conditions: { variable: string; condition: string; value: string }[] }[] {
  if (Array.isArray(data?.branches) && data.branches.length > 0) return data.branches
  return [{
    id: 'true',
    logic: 'AND',
    conditions: [{ variable: data?.variable || '', condition: data?.condition || 'igual a', value: data?.value || '' }]
  }]
}

const ACK_WORDS = new Set(['gracias', 'muchas', 'muchisimas', 'mil', 'ok', 'oki', 'okey', 'okay', 'okok', 'vale', 'sip', 'si', 'simon', 'sale', 'va', 'listo', 'perfecto', 'genial', 'excelente', 'entendido', 'enterado', 'bien', 'muy', 'buena', 'bueno', 'de', 'acuerdo', 'quedo', 'al', 'pendiente', 'claro', 'que', 'buen', 'dia', 'dias', 'tarde', 'tardes', 'noche', 'noches', 'saludos', 'igualmente', 'igual', 'tambien', 'jaja', 'jajaja', 'ja', 'jeje', 'por', 'favor', 'cuidate', 'hasta', 'luego', 'adios', 'bye', 'chao', 'x', 'd', 'xd', 'dios', 'bendiga', 'te', 'lo', 'agradezco'])
function isPureAcknowledgement(message: string): boolean {
  const lines = String(message || '').split('\n').map(l => l.trim()).filter(Boolean)
  if (lines.length === 0) return false
  return lines.every(line => {
    if (/^\[[^\]]+\]$/.test(line)) return false
    const words = line.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ\s]/g, ' ').split(/\s+/).filter(Boolean)
    if (words.length === 0) return /[\p{Extended_Pictographic}\p{Emoji_Presentation}]/u.test(line)
    return words.length <= 6 && words.every(w => ACK_WORDS.has(w))
  })
}

export async function runFlowEngine(opts: {
  conversationId: string
  contact: EngineContact
  botId: string
  userMessage: string
  messageType?: string

  staleCheck?: { myDeadline: number }

  replyToPreview?: string

  extraReceivedImageUrls?: string[]

  startFlowId?: string

  channelType?: string
}): Promise<OutgoingMessage[]> {
  const { conversationId, botId, userMessage } = opts

  const withUsageLog = <T extends { provider: AIProvider; model: string }>(cfg: T): T & { onUsage: (usage: AICallResult['usage']) => void } => ({
    ...cfg,
    onUsage: (usage) => { void logAIUsage(supabaseAdmin, { botId, provider: cfg.provider, model: cfg.model, usage, source: 'flow', conversationId }) }
  })
  const messageType = opts.messageType || 'Texto'
  let contact = { ...opts.contact, variables: { ...(opts.contact.variables || {}) }, tags: [...(opts.contact.tags || [])] }

  const { data: botRow } = await supabaseAdmin.from('bots').select('*').eq('id', botId).single()
  if (!botRow) return []
  const botSettings = botRow.settings || {}

  if (botSettings.accountSuspended?.active === true) return []

  const businessTimezone: string = (Array.isArray(botSettings?.bookingEventTypes)
    ? botSettings.bookingEventTypes.find((e: any) => e?.timezone)?.timezone
    : undefined) || 'America/Mexico_City'

  const { data: flowsData } = await supabaseAdmin.from('flows').select('*').eq('bot_id', botId)
  const flowsById: Record<string, any> = {}
  for (const f of flowsData || []) flowsById[f.id] = f

  const { data: convRow } = await supabaseAdmin.from('conversations').select('*').eq('id', conversationId).single()
  if (!convRow) return []

  if (!opts.startFlowId && botSettings.aiTools?.skipApiManagedConversations === true) {
    const { data: apiMsg } = await supabaseAdmin
      .from('messages')
      .select('id')
      .eq('conversation_id', conversationId)
      .eq('payload->>source', 'public_api')
      .limit(1)

    if (apiMsg && apiMsg.length > 0) {
      if (botSettings.aiTools?.notifyDoubtsInApiConversations === true && String(userMessage || '').trim()) {
        await notifyDoubtInApiManagedConversation({ botId, botSettings, conversationId, contact, userMessage: String(userMessage) })
      }
      return []
    }
  }

  if (!opts.startFlowId) {
    await supabaseAdmin.from('conversations').update({ followup_next_at: null, followup_step: 0 }).eq('id', conversationId)
  }

  const { count: botMsgCount } = await supabaseAdmin
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('conversation_id', conversationId)
    .eq('sender', 'bot')
    .or('is_internal_note.is.null,is_internal_note.eq.false')

  let flow: { nodes: any[]; edges: any[]; startNodeId?: string }
  if (opts.startFlowId) {
    const targetFlow = flowsById[opts.startFlowId]
    if (!targetFlow) return []
    flow = { nodes: targetFlow.nodes || [], edges: targetFlow.edges || [], startNodeId: getFlowMeta(targetFlow).startNodeId }
    if (!flow.nodes.length) return []
  } else {
    const configuredFallbackId = (opts.channelType === 'email' && botSettings.emailFallbackFlow)
      ? botSettings.emailFallbackFlow
      : (opts.channelType === 'whatsapp_provider' && botSettings.providerFallbackFlow)
        ? botSettings.providerFallbackFlow
        : botSettings.fallbackFlow
    const mainFlowOfBot = (configuredFallbackId && flowsById[configuredFallbackId])
      ? flowsById[configuredFallbackId]
      : Object.values(flowsById).find((f: any) => {
          const name = (getFlowMeta(f).name || '').toLowerCase()
          return name.includes('principal') || name.includes('bienvenida')
        }) || Object.values(flowsById)[0]

    if (!mainFlowOfBot) return []

    flow = { nodes: mainFlowOfBot.nodes || [], edges: mainFlowOfBot.edges || [], startNodeId: getFlowMeta(mainFlowOfBot).startNodeId }
    if (!flow.nodes.length) return []
  }

  let pendingTriggerJump: { targetFlowId: string; outputMessage?: string; triggerName: string } | null = null

  const outgoing: OutgoingMessage[] = []

  const pendingDeferredMedia: { attachment: Attachment; onDelivered?: () => void }[] = []

  const depositGuardrailEnabled = botSettings?.aiTools?.depositGuardrail === true
  const hasPriceIndicator = (text: string) => /\$\s?\d|\d\s?(pesos|mxn)\b/i.test(text)

  const splitIntoSentences = (text: string): string[] =>
    text.match(/¿[^?]*\?\s*|[^.!?¿\n]+[.!?]*\s*|\n+/g) || [text]
  const sentenceAsksForDeposit = (sentence: string): boolean => {
    const hasQuestion = sentence.includes('?')
    const requestCueRe = /\b(manda|mand[aá]nos|env[ií]a(?:nos)?|realiza|dep[oó]sita|transfiere|cubre|paga|efect[uú]a|necesito|necesitamos|requiero|requerimos)\b/i
    if (/anticipo|adelanto/i.test(sentence) && (hasQuestion || requestCueRe.test(sentence))) return true
    if (!hasQuestion) return false

    if (/\b(?:me|nos)\s+(?:\w+\s+)?confirm|podr[ií]as?\s+confirm|puedes\s+confirm|favor\s+de\s+confirm/i.test(sentence)) return false

    if (/\b(?:apart|reserv)(?:ar|arl[aeo]s?|amos|emos|a|e)\b/i.test(sentence)) return true
    return /confirm(?!\w*(?:me|nos)\b)\w*\s+(?:tu\s+|la\s+|el\s+)?(?:fecha|evento|reservaci[oó]n|cita)/i.test(sentence)
  }
  const asksForDeposit = (text: string): boolean => splitIntoSentences(text).some(sentenceAsksForDeposit)

  const stripDepositAsk = (text: string): { kept: string; removed: string } | null => {
    const sentences = splitIntoSentences(text)
    const keep: string[] = []
    const removed: string[] = []
    let justRemoved = false
    for (const s of sentences) {
      if (sentenceAsksForDeposit(s)) { removed.push(s.trim()); justRemoved = true; continue }
      if (justRemoved && !s.includes('?') && /anticipo|adelanto|reserv|apart/i.test(s) && s.trim()) { removed.push(s.trim()); continue }
      if (s.trim()) justRemoved = false
      keep.push(s)
    }
    const kept = keep.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    if (removed.length === 0 || kept.replace(/[^\p{L}]/gu, '').length < 15) return null
    return { kept, removed: removed.join(' ') }
  }
  const conversationHasPrice = async (turnText: string): Promise<boolean> => {
    if (hasPriceIndicator(turnText) || outgoing.some(m => hasPriceIndicator(m.content || ''))) return true
    const { data: recentRows } = await supabaseAdmin
      .from('messages')
      .select('content, sender, is_internal_note')
      .eq('conversation_id', conversationId)
      .or('is_internal_note.is.null,is_internal_note.eq.false')
      .in('sender', ['bot', 'operator'])
      .order('created_at', { ascending: false })
      .limit(10)
    const rows = (recentRows || []).reverse()
    const lastPriceIdx = rows.reduce((acc, m: any, i) => (hasPriceIndicator(m.content || '') ? i : acc), -1)
    if (lastPriceIdx === -1) return false

    const questionsSincePrice = rows.slice(lastPriceIdx + 1).filter((m: any) => (m.content || '').includes('?')).length
    return questionsSincePrice === 0
  }

  const REQUOTE_BEFORE_DEPOSIT_DIRECTIVE = [
    'IMPORTANTE — CORRECCIÓN AUTOMÁTICA: la respuesta que ibas a mandar le pedía al cliente el anticipo/adelanto de la reserva SIN haber dado nunca el precio total en esta conversación. Eso no se le puede mandar así.',
    '',
    'Reescribe ese mensaje completo. Usa los datos que el cliente YA te dio en este chat (servicio o paquete elegido, fecha, ubicación/alcaldía, número de personas, pisos o escalones, distancia de acarreo, desmontaje, etc.) junto con los precios y reglas de cobro que tienes en estas instrucciones, y CALCULA el precio total desglosado. Dilo de forma clara y explícita, con su cifra en pesos.',
    '',
    'Después del precio puedes continuar con naturalidad, incluyendo pedirle el anticipo si aplica.',
    '',
    'En esta corrección NO tienes herramientas disponibles: no intentes mandar fotos, agendar, ni consultar nada — las fotos que correspondían ya se le mandaron al cliente en este mismo turno. Responde ÚNICAMENTE con el texto final del mensaje para el cliente.',
    '',
    'Si de plano te falta algún dato indispensable para poder calcular el precio, NO pidas el anticipo: en vez de eso pregunta por ese dato faltante.'
  ].join('\n')
  const requoteBeforeDeposit = async (text: string, regenerate: () => Promise<string>): Promise<string> => {
    if (!depositGuardrailEnabled || !text?.trim() || !asksForDeposit(text) || (await conversationHasPrice(text))) return text
    try {
      const requoted = await regenerate()
      return requoted?.trim() || text
    } catch (err) {
      console.error('DEPOSIT_GUARDRAIL: Error re-cotizando antes de pedir el anticipo:', err)
      return text
    }
  }

  const forbiddenTopicsGuardrailEnabled = botSettings?.aiTools?.forbiddenTopicsGuardrail === true
  const forbiddenTopicsKeywords: string[] = String(botSettings?.aiTools?.forbiddenTopicsKeywords || '')
    .split(',').map(k => k.trim().toLowerCase()).filter(Boolean)

  const findUnmentionedForbiddenTopic = async (text: string): Promise<string | null> => {
    if (!forbiddenTopicsGuardrailEnabled || forbiddenTopicsKeywords.length === 0 || !text?.trim()) return null
    const lowerText = text.toLowerCase()
    const hit = forbiddenTopicsKeywords.find(k => lowerText.includes(k))
    if (!hit) return null
    if (userMessage.toLowerCase().includes(hit)) return null
    const { data: mentionedRows } = await supabaseAdmin
      .from('messages')
      .select('id')
      .eq('conversation_id', conversationId)
      .eq('sender', 'contact')
      .ilike('content', `%${hit}%`)
      .limit(1)
    if (mentionedRows && mentionedRows.length > 0) return null
    return hit
  }
  const requoteWithoutForbiddenTopic = async (text: string, regenerate: (directive: string) => Promise<string>): Promise<string> => {
    const topic = await findUnmentionedForbiddenTopic(text)
    if (!topic) return text
    const directive = [
      `IMPORTANTE — CORRECCIÓN AUTOMÁTICA: la respuesta que ibas a mandar menciona u ofrece "${topic}", pero el cliente NUNCA lo mencionó primero en esta conversación — este negocio tiene la regla de no ofrecerlo ni preguntarlo de forma proactiva.`,
      '',
      `Reescribe ese mensaje completo SIN mencionar "${topic}" para nada — continúa con toda naturalidad (la cotización, la siguiente pregunta pendiente, etc.) como si esa parte nunca hubiera estado.`,
      '',
      'En esta corrección NO tienes herramientas disponibles: no intentes mandar fotos, agendar, ni consultar nada. Responde ÚNICAMENTE con el texto final del mensaje para el cliente.'
    ].join('\n')
    try {
      const corrected = await regenerate(directive)
      return corrected?.trim() || text
    } catch (err) {
      console.error('FORBIDDEN_TOPICS_GUARDRAIL: Error corrigiendo tema prohibido:', err)
      return text
    }
  }

  let statusChangedThisTurn = false
  const sendBotMessage = async (content: string, attachments?: Attachment[], buttons?: MessageButton[], delayMs?: number, skipStaleCheck?: boolean) => {
    if (!content.trim() && (!attachments || attachments.length === 0) && (!buttons || buttons.length === 0)) return
    if (depositGuardrailEnabled && asksForDeposit(content) && !(await conversationHasPrice(content))) {

      const stripped = stripDepositAsk(content)
      if (stripped) {
        await sendInternalNote(`ℹ️ [Guardarraíl de anticipo]: el bot iba a ofrecer apartar/anticipo sin haber dado un precio — se quitó esa parte y se mandó el resto.\n\nParte quitada: "${stripped.removed}"`)
        content = stripped.kept
      }
    }
    if (depositGuardrailEnabled && asksForDeposit(content) && !(await conversationHasPrice(content))) {
      await sendInternalNote(`⚠️ [Guardarraíl de anticipo]: el bot iba a pedir el anticipo/adelanto sin haber dado un precio en la conversación — se bloqueó ese mensaje. Manda tú el precio y confirma el anticipo con el cliente.\n\nMensaje bloqueado (para diagnosticar por qué se activó):\n"${content.trim()}"`)
      try {
        await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
          body: JSON.stringify({
            botId,
            message: `⚠️ El bot iba a pedirle el anticipo a ${contact.first_name || contact.whatsapp_id || 'un cliente'} sin haber dado el precio — se bloqueó automáticamente. Entra a la conversación para dar el precio y confirmar el anticipo.`,
            conversationId
          })
        })
      } catch (err) {
        console.error('DEPOSIT_GUARDRAIL: Error notificando administradores:', err)
      }

      if ((!attachments || attachments.length === 0) && (!buttons || buttons.length === 0)) return
      content = ''
    }
    if (opts.staleCheck && !skipStaleCheck) {
      const { data: freshConv } = await supabaseAdmin.from('conversations').select('pending_response_at, status').eq('id', conversationId).single()

      if (freshConv?.status && freshConv.status !== 'bot' && !statusChangedThisTurn) return
      const latestDeadline = freshConv?.pending_response_at ? new Date(freshConv.pending_response_at).getTime() : 0
      if (latestDeadline > opts.staleCheck.myDeadline) {

        return
      }
    }

    const followUpSteps: { delay: string }[] = Array.isArray(botSettings?.aiTools?.followUpSteps) ? botSettings.aiTools.followUpSteps : []
    const followUpArm = (botSettings?.aiTools?.followUp === true && followUpSteps.length > 0)
      ? { followup_step: 0, followup_next_at: computeNextSendAt(followUpSteps[0].delay) }
      : {}

    const logSaveFailure = async () => {
      console.error(`No se pudo guardar la respuesta del bot para la conversación ${conversationId} tras reintentar — se entregó al canal igual.`)

      await logBotError({ botId, conversationId, source: 'Guardado de mensaje', nodeName: 'sendBotMessage', error: new Error('No se pudo guardar el mensaje del bot en la base de datos tras reintentar (sí se entregó al canal real).') })
    }

    if (attachments && attachments.length > 1) {
      if (content.trim() || (buttons && buttons.length)) {
        const savedText = await insertMessageWithRetry(botId, {
          conversation_id: conversationId,
          sender: 'bot',
          content,
          buttons: buttons && buttons.length ? buttons : null
        })
        if (!savedText) await logSaveFailure()
        outgoing.push({ content, buttons, delayMs, messageId: savedText })
      }
      for (const [i, att] of attachments.entries()) {
        const savedAtt = await insertMessageWithRetry(botId, {
          conversation_id: conversationId,
          sender: 'bot',
          content: '',
          attachments: [att]
        })
        if (!savedAtt) await logSaveFailure()

        const isFirstEntry = i === 0 && !content.trim() && !(buttons && buttons.length)
        outgoing.push({ content: '', attachments: [att], delayMs: isFirstEntry ? delayMs : undefined, messageId: savedAtt })
      }
      await supabaseAdmin.from('conversations').update({
        last_message_preview: content || '[archivo adjunto]',
        last_message_at: new Date().toISOString(),
        ...followUpArm
      }).eq('id', conversationId)
      return
    }

    const saved = await insertMessageWithRetry(botId, {
      conversation_id: conversationId,
      sender: 'bot',
      content,
      attachments: attachments && attachments.length ? attachments : null,
      buttons: buttons && buttons.length ? buttons : null
    })
    if (!saved) await logSaveFailure()
    await supabaseAdmin.from('conversations').update({
      last_message_preview: content || '[archivo adjunto]',
      last_message_at: new Date().toISOString(),
      ...followUpArm
    }).eq('id', conversationId)
    outgoing.push({ content, attachments, buttons, delayMs, messageId: saved })
  }

  const sendInternalNote = async (content: string) => {
    if (!content.trim()) return
    await insertMessageWithRetry(botId, {
      conversation_id: conversationId,
      sender: 'bot',
      content,
      is_internal_note: true
    })

  }

  const flowTransfersToHuman = (flowRow: any): boolean =>
    (flowRow?.nodes || []).some((n: any) => (n?.data?.actions || []).some((act: any) => act?.type === 'transferHuman'))
  const verifyHumanTransfer = async (trigger: any, historyOverride?: AIChatTurn[]): Promise<{ ok: boolean; reason: string }> => {
    if (!flowTransfersToHuman(flowsById[trigger?.targetNodeId])) return { ok: true, reason: '' }
    const cfg = resolveToolProviderModel(botSettings, 'aiTriggers')
    if (!cfg) return { ok: true, reason: '' }
    let hist = historyOverride
    if (!hist) {
      const { data: rows } = await supabaseAdmin
        .from('messages').select('sender, content')
        .eq('conversation_id', conversationId)
        .or('is_internal_note.is.null,is_internal_note.eq.false')
        .order('created_at', { ascending: false }).limit(24)
      hist = (rows || []).reverse()
        .filter((m: any) => (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && m.content?.trim())
        .map((m: any) => ({ role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' as const : 'user' as const, content: m.content }))
    }

    let trailingClient = 0
    const trailingTexts = new Set<string>()
    for (let i = hist.length - 1; i >= 0 && hist[i].role === 'user'; i--) {
      trailingClient++
      trailingTexts.add(hist[i].content.toLowerCase().replace(/\s+/g, ' ').trim())
    }
    const repeatNote = trailingClient >= 2 && trailingTexts.size === 1
      ? `el cliente mandó ${trailingClient} veces seguidas el mismo mensaje y el bot todavía no le había contestado; repetirlo NO es frustración ni insistencia.`
      : undefined
    const verdict = await confirmHumanTransfer(withUsageLog(cfg), userMessage, hist, trigger, (err) => {
      logBotError({ botId, conversationId, source: 'Disparadores de IA', error: err })
    }, repeatNote)
    if (!verdict.ok) {
      await sendInternalNote(`🔀 [Disparador IA]: Se descartó "${trigger.name}" — ${verdict.reason}. El bot sigue atendiendo.`)
    }
    return verdict
  }

  const scheduleRetryIfEnabled = async () => {
    if (!botSettings?.aiRetryEnabled) return
    const minutes = Number(botSettings.aiRetryMinutes) > 0 ? Number(botSettings.aiRetryMinutes) : 5
    await supabaseAdmin
      .from('conversations')
      .update({ retry_pending_at: new Date(Date.now() + minutes * 60_000).toISOString() })
      .eq('id', conversationId)
  }

  const getImageUrlFromCuf = (cufKey: string): string | null => {
    if (!cufKey) return null
    const val = contact.variables?.[cufKey]
    return typeof val === 'string' && val.trim() ? val.trim() : null
  }

  const uploadBase64Image = async (b64: string, prefix: string): Promise<string | null> => {
    try {
      const buffer = Buffer.from(b64, 'base64')
      const fileName = `${prefix}-${Date.now()}.png`
      const { error } = await supabaseAdmin.storage.from('media').upload(fileName, buffer, {
        contentType: 'image/png',
        upsert: true
      })
      if (error) { console.error('OPENAI_IMAGE: Failed to upload generated image:', error); return null }
      const { data } = supabaseAdmin.storage.from('media').getPublicUrl(fileName)
      return data?.publicUrl || null
    } catch (err) {
      console.error('OPENAI_IMAGE: Exception uploading generated image:', err)
      return null
    }
  }

  const persistCurrentNode = async (nodeId: string) => {
    await supabaseAdmin.from('conversations').update({ current_node_id: nodeId }).eq('id', conversationId)
  }

  const updateContactVariables = async (key: string, value: any) => {
    contact.variables = { ...contact.variables, [key]: value }
    await supabaseAdmin.from('contacts').update({ variables: contact.variables }).eq('id', contact.id)
  }
  const deleteContactVariable = async (key: string) => {
    const vars = { ...contact.variables }
    delete vars[key]
    contact.variables = vars
    await supabaseAdmin.from('contacts').update({ variables: vars }).eq('id', contact.id)
  }
  const updateContactTags = async (tags: string[]) => {
    const addedTags = tags.filter(t => !(contact.tags || []).includes(t))
    contact.tags = tags
    await supabaseAdmin.from('contacts').update({ tags }).eq('id', contact.id)
    if (addedTags.length > 0) {
      await enrollContactForAddedTags(supabaseAdmin, botId, contact.id, addedTags)
    }
  }
  const changeConversationStatus = async (status: string) => {
    statusChangedThisTurn = true
    await supabaseAdmin.from('conversations').update({ status }).eq('id', conversationId)
  }

  if (!opts.startFlowId) {
    await runCognitiveTools({
      aiTools: botSettings.aiTools,
      settings: botSettings,
      userMessage,
      existingVariables: contact.variables,
      sentimentOptions: botSettings.sentimentOptions,
      updateVariable: updateContactVariables,
      addTags: (tagsToAdd) => updateContactTags(Array.from(new Set([...(contact.tags || []), ...tagsToAdd]))),
      addInternalNote: sendInternalNote
    })
  }

  const getNextNode = (nodeId: string, handleId?: string): any => {
    const edge = flow.edges.find((e: any) => e.source === nodeId && (!handleId || e.sourceHandle === handleId))
    if (!edge) {
      if (handleId) {
        const fallbackEdge = flow.edges.find((e: any) => e.source === nodeId)
        if (fallbackEdge) return flow.nodes.find((n: any) => n.id === fallbackEdge.target)
      }
      return undefined
    }
    return flow.nodes.find((n: any) => n.id === edge.target)
  }
  const getRootNode = () => {
    const targets = new Set(flow.edges.map((e: any) => e.target))
    const rootNodes = flow.nodes.filter((n: any) => !targets.has(n.id) && n.id !== '__metadata__')
    if (rootNodes.length > 0) {
      return rootNodes.find((n: any) => n.type === 'startNode')
        || rootNodes.find((n: any) => n.type === 'actionsNode')
        || rootNodes.find((n: any) => n.type === 'aiNode' || n.type === 'conditionNode')
        || rootNodes.find((n: any) => n.type === 'messageNode')
        || rootNodes[0]
    }
    return undefined
  }

  const startNode = flow.nodes.find((n: any) => n.id === flow.startNodeId) || getRootNode() || flow.nodes.find((n: any) => n.id !== '__metadata__')

  let currentNode: any
  let isRestarting = false

  if (opts.startFlowId) {
    currentNode = (flow.startNodeId && flow.nodes.find((n: any) => n.id === flow.startNodeId))
      || flow.nodes.find((n: any) => n.type === 'startNode')
      || flow.nodes.find((n: any) => n.id !== '__metadata__')
    isRestarting = true
  } else if (!botMsgCount || botMsgCount === 0) {
    currentNode = startNode
    isRestarting = true
  } else if (convRow.current_node_id) {
    currentNode = flow.nodes.find((n: any) => n.id === convRow.current_node_id)
    if (!currentNode) { currentNode = startNode; isRestarting = true }
  } else {
    const lastInputNode = flow.nodes.find((n: any) => n.type === 'inputNode' && contact.variables[n.data?.variable] === undefined)
    if (lastInputNode) {
      currentNode = lastInputNode
    } else {

      const { data: lastBotMsgRow } = await supabaseAdmin
        .from('messages').select('content').eq('conversation_id', conversationId).eq('sender', 'bot')
        .or('is_internal_note.is.null,is_internal_note.eq.false')
        .order('created_at', { ascending: false }).limit(1).maybeSingle()
      const lastBotMsg = lastBotMsgRow?.content || ''
      const matchingNode = flow.nodes.find((n: any) => n.data?.message && lastBotMsg.includes(n.data.message.substring(0, 15)))
      if (matchingNode) { currentNode = matchingNode } else { currentNode = startNode; isRestarting = true }
    }
  }
  if (!currentNode) return []

  const execute = async (node: any, depth = 0): Promise<void> => {
    if (!node || depth > 40) return
    await persistCurrentNode(node.id)

    if (node.type === 'actionsNode') {
      const actions = node.data?.actions || []

      const prestashopCreds = (botSettings?.prestashopUrl && botSettings?.prestashopApiKey)
        ? { baseUrl: String(botSettings.prestashopUrl), apiKey: String(botSettings.prestashopApiKey) }
        : null

      const skydropxCreds = (botSettings?.skydropxClientId && botSettings?.skydropxClientSecret)
        ? { clientId: String(botSettings.skydropxClientId), clientSecret: String(botSettings.skydropxClientSecret) }
        : null
      const skydropxToolSettings: SkydropxToolSettings = {
        originPostalCode: botSettings?.skydropxOriginPostalCode,
        originAreaLevel1: botSettings?.skydropxOriginAreaLevel1,
        originAreaLevel2: botSettings?.skydropxOriginAreaLevel2,
        originAreaLevel3: botSettings?.skydropxOriginAreaLevel3,
        boxSizes: botSettings?.skydropxBoxSizes,
        aiPicksBoxSize: botSettings?.skydropxAiPicksBoxSize,
        enabledCarriers: botSettings?.skydropxEnabledCarriers
      }

      const imageProposalsSearchEnabled = botSettings?.aiTools?.imageProposalsSearch === true
        && !!botSettings?.serperApiKey
      const imageProposalsSiteFilter = String(botSettings?.aiTools?.imageProposalsSiteFilter || '')
      const imageProposalsCustomPrompt = String(botSettings?.aiTools?.imageProposalsCustomPrompt || '')
      const serperCreds = imageProposalsSearchEnabled
        ? { apiKey: String(botSettings.serperApiKey) }
        : null
      const imageProposalsOpenaiKey = getApiKey(botSettings, getProvider('openai')!)
      const imageProposalsGenerateEnabled = botSettings?.aiTools?.imageProposalsGenerate === true && !!imageProposalsOpenaiKey

      const imageProposalsModifyUserImageEnabled = botSettings?.aiTools?.imageProposalsModifyUserImage === true && !!imageProposalsOpenaiKey
      const imageProposalsUseMediaReferenceEnabled = botSettings?.aiTools?.imageProposalsUseMediaReference === true && !!imageProposalsOpenaiKey

      const imageProposalsModifyLastSentEnabled = botSettings?.aiTools?.imageProposalsModifyLastSent === true && !!imageProposalsOpenaiKey
      const imageProposalsGenerateCustomPrompt = String(botSettings?.aiTools?.imageProposalsGenerateCustomPrompt || '')

      const proposalReferenceFolderIds: string[] = Array.isArray(botSettings?.aiTools?.proposalReferenceFolderIds)
        ? botSettings.aiTools.proposalReferenceFolderIds.map(String)
        : []
      const proposalFolderReferenceEnabled = proposalReferenceFolderIds.length > 0 && !!imageProposalsOpenaiKey &&
        (botSettings?.aiTools?.imageProposalsGenerate === true || botSettings?.aiTools?.imageProposalsUseMediaReference === true)

      const imageProposalsGenerateModel = String(botSettings?.aiTools?.imageProposalsGenerateModel || '')

      const quoterSettings = botSettings?.quoter
      const quoterEnabled = isQuoterEnabled(quoterSettings)

      const pdfProposalSettings = botSettings?.pdfProposal
      const pdfProposalEnabled = isPdfProposalEnabled(pdfProposalSettings)

      const superassistantEnabled = botSettings?.aiTools?.superasistente === true && await botCan(botId, 'superAssistant')

      let mediaLibraryData: { items: MediaToolItem[]; folders: MediaToolFolder[] } | null = null
      const getMediaLibraryData = async () => {
        if (mediaLibraryData) return mediaLibraryData
        const [{ data: dbFolders }, { data: dbItems }] = await Promise.all([
          supabaseAdmin.from('media_folders').select('id, name').eq('bot_id', botId),
          supabaseAdmin.from('media_items').select('id, name, description, folder_id, url, send_once_smart, file_type, security_rules').eq('bot_id', botId)
        ])
        mediaLibraryData = { folders: (dbFolders || []) as MediaToolFolder[], items: (dbItems || []) as MediaToolItem[] }
        return mediaLibraryData
      }

      const SENT_ONCE_SMART_VARIABLE_KEY = 'sentOnceSmartMediaIds'
      const getAlreadySentOnceIds = (): string[] => {
        const raw = contact.variables?.[SENT_ONCE_SMART_VARIABLE_KEY]
        return Array.isArray(raw) ? raw : []
      }
      const markSentOnceSmartMedia = async (itemId: string) => {
        const current = getAlreadySentOnceIds()
        if (current.includes(itemId)) return
        await updateContactVariables(SENT_ONCE_SMART_VARIABLE_KEY, [...current, itemId])
      }

      let recentContactImagesForQuoter: { url: string; caption: string }[] | null = null
      const getRecentContactImagesForQuoter = async () => {
        if (recentContactImagesForQuoter) return recentContactImagesForQuoter
        const cutoffIso = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString()
        const { data } = await supabaseAdmin
          .from('messages')
          .select('attachments, created_at')
          .eq('conversation_id', conversationId)
          .eq('sender', 'contact')
          .gte('created_at', cutoffIso)
          .order('created_at', { ascending: false })
          .limit(20)
        const foundUrls: string[] = []
        for (const row of (data || []) as { attachments: any }[]) {
          for (const att of (Array.isArray(row.attachments) ? row.attachments : [])) {
            if (att?.type === 'image' && att?.url) foundUrls.push(att.url)
            if (foundUrls.length >= 4) break
          }
          if (foundUrls.length >= 4) break
        }

        const ordered = foundUrls.slice().reverse()
        recentContactImagesForQuoter = ordered.map((url, i) => ({
          url,
          caption: `Foto ${i + 1} de ${ordered.length} que el cliente mandó como referencia en esta conversación (en el orden en que las mandó) — revísala antes de armar la cotización si corresponde a lo que se está cotizando.`
        }))
        return recentContactImagesForQuoter
      }

      let recentBotImageUrls: string[] | null = null
      const getRecentBotImageUrls = async (): Promise<string[]> => {
        if (recentBotImageUrls) return recentBotImageUrls
        const { data } = await supabaseAdmin
          .from('messages')
          .select('attachments, created_at')
          .eq('conversation_id', conversationId)
          .in('sender', ['bot', 'operator'])
          .or('is_internal_note.is.null,is_internal_note.eq.false')
          .order('created_at', { ascending: false })
          .limit(30)
        const foundUrls: string[] = []
        for (const row of (data || []) as { attachments: any }[]) {

          const atts = (Array.isArray(row.attachments) ? row.attachments : []).slice().reverse()
          for (const att of atts) {
            if (att?.type === 'image' && att?.url) foundUrls.push(att.url)
            if (foundUrls.length >= 6) break
          }
          if (foundUrls.length >= 6) break
        }

        recentBotImageUrls = foundUrls.slice().reverse()
        return recentBotImageUrls
      }
      let recentSentProposalImages: { url: string; caption: string }[] | null = null
      const getRecentSentProposalImages = async () => {
        if (recentSentProposalImages) return recentSentProposalImages
        const ordered = await getRecentBotImageUrls()
        recentSentProposalImages = ordered.map((url, i) => ({
          url,
          caption: `Propuesta ${i + 1} de ${ordered.length} que TÚ (el bot) ya le mandaste al cliente en esta conversación, en el orden en que se las mandaste.`
        }))
        return recentSentProposalImages
      }

      const describeQuotedReply = (replyTo: any, orderedUrls: string[]): string => {
        const url = typeof replyTo?.attachment_url === 'string' ? replyTo.attachment_url : ''
        if (url && replyTo?.sender !== 'contact') {
          const idx = orderedUrls.indexOf(url)
          if (idx >= 0) return `tu Propuesta ${idx + 1} de ${orderedUrls.length} (una foto que TÚ le mandaste)`
          return 'una foto que TÚ le mandaste antes en esta conversación'
        }
        if (url && replyTo?.sender === 'contact') return 'una foto que el propio cliente mandó antes'
        return `"${replyTo?.preview || ''}"`
      }

      const buildQuotedRepliesNote = async (): Promise<string> => {
        const { data } = await supabaseAdmin
          .from('messages')
          .select('sender, content, payload, created_at')
          .eq('conversation_id', conversationId)
          .or('is_internal_note.is.null,is_internal_note.eq.false')
          .order('created_at', { ascending: false })
          .limit(15)
        const trailing: any[] = []
        for (const row of (data || []) as any[]) {
          if (row.sender !== 'contact') break
          trailing.push(row)
        }
        const quoted = trailing.reverse().filter(r => r.payload?.reply_to)
        if (quoted.length === 0) return ''
        const ordered = quoted.some(r => r.payload.reply_to.attachment_url) ? await getRecentBotImageUrls() : []
        const lines = quoted.map(r => `- "${String(r.content || '').trim().slice(0, 160) || '(sin texto)'}" → respondiendo a ${describeQuotedReply(r.payload.reply_to, ordered)}`)
        return `\n\n[Mensajes del cliente en este turno que citaban un mensaje anterior:\n${lines.join('\n')}]`
      }

      const buildActionTools = async (act: any): Promise<{ tools: AIToolDefinition[]; executeTool: AIToolExecutor; extraImages?: { url: string; caption: string }[] } | null> => {
        const tools: AIToolDefinition[] = []
        if (act.usePrestashop && prestashopCreds) {
          tools.push(...PRESTASHOP_TOOL_DEFINITIONS)
          if (botSettings?.prestashopFields?.product?.bestSellers) tools.push(PRESTASHOP_BESTSELLERS_TOOL_DEFINITION)
          if (botSettings?.prestashopFields?.product?.categories) tools.push(PRESTASHOP_CATEGORIES_TOOL_DEFINITION)
        }

        const useSkydropxQuote = (act.useSkydropxQuote ?? act.useSkydropx) === true
        const useSkydropxTrack = (act.useSkydropxTrack ?? act.useSkydropx) === true
        if ((useSkydropxQuote || useSkydropxTrack) && skydropxCreds) {
          tools.push(...buildSkydropxToolDefinitions({ useQuote: useSkydropxQuote, useTrack: useSkydropxTrack, settings: skydropxToolSettings }))
        }
        const mediaEnabled = botSettings?.aiTools?.smartImages === true
        if (mediaEnabled) tools.push(...buildMediaLibraryToolDefinitions())

        const needsMediaData = mediaEnabled || imageProposalsUseMediaReferenceEnabled

        const calendarEnabled = botSettings?.aiTools?.smartCalendar === true
        const aiEventTypes = calendarEnabled ? getAiEnabledEventTypes(botSettings?.bookingEventTypes) : []
        if (calendarEnabled && aiEventTypes.length > 0) tools.push(...buildCalendarToolDefinitions())
        if (imageProposalsSearchEnabled || imageProposalsGenerateEnabled || imageProposalsModifyUserImageEnabled || imageProposalsUseMediaReferenceEnabled || imageProposalsModifyLastSentEnabled) {
          tools.push(...buildImageProposalToolDefinitions({
            search: imageProposalsSearchEnabled,
            generate: imageProposalsGenerateEnabled,
            modifyUserImage: imageProposalsModifyUserImageEnabled,
            useMediaReference: imageProposalsUseMediaReferenceEnabled,
            modifyLastSent: imageProposalsModifyLastSentEnabled,
            customPrompt: imageProposalsCustomPrompt,
            generateCustomPrompt: imageProposalsGenerateCustomPrompt,
            webSendDirect: botSettings?.aiTools?.imageProposalsWebSendDirect === true
          }))
        }
        if (proposalFolderReferenceEnabled) {
          const lib = await getMediaLibraryData()
          const markedNames = lib.folders
            .filter(f => proposalReferenceFolderIds.includes(String(f.id)))
            .filter(f => lib.items.some(i => i.folder_id === f.id && (i.file_type || 'image') === 'image'))
            .map(f => f.name)
          if (markedNames.length > 0) tools.push(buildFolderReferenceToolDefinition(markedNames))
        }
        if (quoterEnabled) tools.push(...buildQuoterToolDefinitions(quoterSettings))
        if (pdfProposalEnabled) tools.push(...buildPdfProposalToolDefinitions(pdfProposalSettings))
        if (superassistantEnabled) tools.push(SUPERASSISTANT_TOOL_DEFINITION)

        const rawAttachedToolNames: string[] = Array.isArray(act.aiTools)
          ? act.aiTools
          : (typeof act.aiTools === 'string' && act.aiTools.trim() && act.aiTools !== 'Seleccionar')
            ? act.aiTools.split(',').map((s: string) => s.trim())
            : []
        const attachedTriggerTools = new Map<string, any>()
        if (rawAttachedToolNames.length > 0) {
          const allTriggers: any[] = botSettings.aiTriggers || []

          const slugifyTriggerName = (raw: string): string => {
            const cleaned = String(raw || '')
              .trim()
              .toLowerCase()
              .normalize('NFD')
              .replace(/[̀-ͯ]/g, '')
              .replace(/[^a-z0-9_-]+/g, '_')
              .replace(/^_+|_+$/g, '')
            return cleaned || 'disparador'
          }
          const usedToolNames = new Set<string>()
          for (const triggerName of rawAttachedToolNames) {
            const trigger = allTriggers.find((t: any) => t.name === triggerName)
            if (!trigger || !trigger.targetNodeId) continue
            const base = slugifyTriggerName(trigger.name)
            let safeName = base
            let suffix = 2
            while (usedToolNames.has(safeName)) safeName = `${base}_${suffix++}`
            usedToolNames.add(safeName)
            attachedTriggerTools.set(safeName, trigger)
            tools.push({
              name: safeName,
              description: trigger.description || `Ejecuta el disparador "${trigger.name}".`,
              input_schema: { type: 'object', properties: {} }
            })
          }
        }
        if (tools.length === 0) return null
        const media = needsMediaData ? await getMediaLibraryData() : null
        const mediaExecutor = media ? buildMediaLibraryExecutor({
          items: media.items,
          folders: media.folders,

          sendImage: async (item) => {
            const isDocument = item.file_type === 'document'

            const needsWebpFix = !isDocument && item.file_type !== 'video' && /\.webp($|[?#])/i.test(item.url || '')
            const url = needsWebpFix
              ? (await rehostImageUrl(item.url, `medios-${item.id}-${Date.now()}`)) || item.url
              : item.url
            pendingDeferredMedia.push({

              attachment: { url, type: isDocument ? 'document' : item.file_type === 'video' ? 'video' : 'image', name: item.name, caption: item.name },
              onDelivered: item.send_once_smart ? () => markSentOnceSmartMedia(item.id) : undefined
            })
          },
          logNote: (content) => sendInternalNote(content),
          alreadySentOnceIds: getAlreadySentOnceIds(),
          getAlreadySentUrls: async () => {
            const { data } = await supabaseAdmin
              .from('messages')
              .select('attachments')
              .eq('conversation_id', conversationId)
              .eq('sender', 'bot')
              .not('attachments', 'is', null)
              .order('created_at', { ascending: false })
              .limit(300)
            return (data || []).flatMap((m: any) => Array.isArray(m.attachments) ? m.attachments.map((a: any) => String(a?.url || '')).filter(Boolean) : [])
          },

          sendContext: { channelType: opts.channelType, contactEmail: contact.email }
        }) : null
        const calendarExecutor = (calendarEnabled && aiEventTypes.length > 0) ? buildCalendarToolsExecutor({
          eventTypes: aiEventTypes,
          botId,
          contactId: contact.id,
          appBaseUrl: APP_BASE_URL,
          cufLabel: (key) => key,
          saveCollectedData: async (data) => {
            for (const [key, value] of Object.entries(data)) {
              await updateContactVariables(key, value === null || value === undefined ? '' : String(value))
            }
          },
          logNote: (content) => sendInternalNote(content),
          runFlow: async (flowId) => {
            const targetFlow = flowsById[flowId]
            if (targetFlow) await jumpToFlow(targetFlow)
          },
          existingVariables: contact.variables
        }) : null

        const imageProposalNoticesSent = new Set<string>()
        const notifyImageProposal = async (generated: boolean) => {
          const kind = generated ? 'generated' : 'draft'
          if (imageProposalNoticesSent.has(kind)) return
          const recipients: string[] = Array.isArray(botSettings?.aiTools?.imageProposalsNotifyRecipients) ? botSettings.aiTools.imageProposalsNotifyRecipients : []
          if (recipients.length === 0) return
          imageProposalNoticesSent.add(kind)
          const contactLabel = contact.first_name || contact.email || contact.whatsapp_id || 'un cliente'
          const message = generated
            ? `🖼️ El bot le mandó a ${contactLabel} una propuesta visual.`
            : `🖼️ Propuesta visual lista para revisar — ${contactLabel}. Revísala y mándala desde la pestaña Propuesta Visual del Inbox.`
          try {
            await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
              body: JSON.stringify({ botId, admins: recipients, message, conversationId })
            })
          } catch (err) {
            console.error('IMAGE_PROPOSAL_NOTIFY: Error avisando a los administradores:', err)
          }
        }
        const imageProposalExecutor = (imageProposalsSearchEnabled || imageProposalsGenerateEnabled || imageProposalsModifyUserImageEnabled || imageProposalsUseMediaReferenceEnabled || imageProposalsModifyLastSentEnabled) ? buildImageProposalExecutor({
          search: imageProposalsSearchEnabled
            ? (query) => searchWebImages(serperCreds!, query, imageProposalsSiteFilter)
            : undefined,
          filterOpenaiKey: imageProposalsOpenaiKey || undefined,
          webSendDirect: botSettings?.aiTools?.imageProposalsWebSendDirect === true,
          alreadySentUrls: imageProposalsSearchEnabled
            ? async () => {
                const [{ data: rows }, { data: proposalRows }] = await Promise.all([
                  supabaseAdmin
                    .from('messages')
                    .select('attachments')
                    .eq('conversation_id', conversationId)
                    .eq('sender', 'bot')
                    .or('is_internal_note.is.null,is_internal_note.eq.false')
                    .order('created_at', { ascending: false })
                    .limit(50),

                  supabaseAdmin
                    .from('image_proposals')
                    .select('image_url')
                    .eq('conversation_id', conversationId)
                    .order('created_at', { ascending: false })
                    .limit(50)
                ])
                const fromMessages = (rows || [])
                  .flatMap((m: any) => (Array.isArray(m.attachments) ? m.attachments : []))
                  .filter((a: any) => a?.type === 'image' && typeof a?.url === 'string')
                  .map((a: any) => a.url)
                const fromProposals = (proposalRows || []).map((r: any) => r.image_url).filter(Boolean)
                return [...fromMessages, ...fromProposals]
              }
            : undefined,
          generate: imageProposalsGenerateEnabled
            ? (descripcion) => generateProposalImage(imageProposalsOpenaiKey!, descripcion, uploadBase64Image, imageProposalsGenerateModel)
            : undefined,
          modifyUserImage: imageProposalsModifyUserImageEnabled
            ? async (instrucciones, carpeta, combinarConFotoAnterior) => {
                const sourceUrl = contact.variables?.['imagen_recibida']
                if (typeof sourceUrl !== 'string' || !sourceUrl.trim()) {
                  throw new Error('El cliente no ha mandado ninguna foto en esta conversación todavía.')
                }
                if (combinarConFotoAnterior) {

                  const { data: rows } = await supabaseAdmin
                    .from('messages')
                    .select('attachments')
                    .eq('conversation_id', conversationId)
                    .eq('sender', 'contact')
                    .order('created_at', { ascending: false })
                    .limit(20)
                  const others = Array.from(new Set((rows || [])
                    .flatMap((m: any) => (Array.isArray(m.attachments) ? m.attachments : []))
                    .filter((a: any) => a?.type === 'image' && typeof a?.url === 'string')
                    .map((a: any) => a.url as string)))
                    .filter(u => u !== sourceUrl)
                  if (others.length > 0) {
                    const prompt = `El cliente mandó estas dos fotos: una es la foto real de SU espacio y la otra es la propuesta/diseño que quiere. Genera la foto de su espacio (misma pared, piso, luz y perspectiva) con ESE diseño montado ahí, respetando su estructura y estilo, con estos ajustes: ${instrucciones}`
                    return editProposalImage(imageProposalsOpenaiKey!, sourceUrl, prompt, uploadBase64Image, imageProposalsGenerateModel, [others[0]])
                  }
                }
                if (carpeta && proposalFolderReferenceEnabled) {
                  const lib = await getMediaLibraryData()
                  const folder = lib.folders.find(f => proposalReferenceFolderIds.includes(String(f.id)) && f.name.trim().toLowerCase() === carpeta.trim().toLowerCase())
                  if (!folder) throw new Error(`"${carpeta}" no es una carpeta de referencia para propuestas.`)
                  const words = instrucciones.toLowerCase().split(/\s+/).filter(w => w.length > 3)
                  const refs = lib.items
                    .filter(i => i.folder_id === folder.id && (i.file_type || 'image') === 'image' && i.url)
                    .map(i => ({ i, score: words.filter(w => `${i.name} ${i.description || ''}`.toLowerCase().includes(w)).length }))
                    .sort((a, b) => b.score - a.score)
                    .slice(0, 2)
                    .map(r => r.i.url)
                  if (refs.length === 0) throw new Error(`La carpeta "${folder.name}" no tiene fotos.`)
                  const prompt = `La PRIMERA foto es el espacio real del cliente. Las demás son diseños reales de "${folder.name}" de este negocio. Genera la primera foto con ese mismo tipo de montaje colocado en el espacio (misma estructura, materiales y acabado que los diseños del negocio), adaptado a lo que pide el cliente: ${instrucciones}. No agregues telones, cortinas ni estructuras que no aparezcan en los diseños del negocio.`
                  return editProposalImage(imageProposalsOpenaiKey!, sourceUrl, prompt, uploadBase64Image, imageProposalsGenerateModel, refs)
                }
                return editProposalImage(imageProposalsOpenaiKey!, sourceUrl, instrucciones, uploadBase64Image, imageProposalsGenerateModel)
              }
            : undefined,
          generateWithReference: imageProposalsUseMediaReferenceEnabled
            ? async (busquedaReferencia, instrucciones) => {
                const referenceMatch = searchMediaItems(media?.items || [], media?.folders || [], busquedaReferencia)[0]
                if (!referenceMatch) {
                  throw new Error('No se encontró ninguna imagen de referencia en Medios para esa búsqueda.')
                }
                return editProposalImage(imageProposalsOpenaiKey!, referenceMatch.url, instrucciones, uploadBase64Image, imageProposalsGenerateModel)
              }
            : undefined,
          referenceFolderNames: proposalFolderReferenceEnabled
            ? await (async () => {
                const lib = await getMediaLibraryData()
                return lib.folders
                  .filter(f => proposalReferenceFolderIds.includes(String(f.id)))
                  .filter(f => lib.items.some(i => i.folder_id === f.id && (i.file_type || 'image') === 'image'))
                  .map(f => f.name)
              })()
            : undefined,
          generateFromFolder: proposalFolderReferenceEnabled
            ? async (carpeta, instrucciones) => {
                const lib = await getMediaLibraryData()
                const folder = lib.folders.find(f => proposalReferenceFolderIds.includes(String(f.id)) && f.name.trim().toLowerCase() === carpeta.trim().toLowerCase())
                if (!folder) throw new Error(`"${carpeta}" no es una carpeta de referencia para propuestas.`)
                const images = lib.items.filter(i => i.folder_id === folder.id && (i.file_type || 'image') === 'image' && i.url)
                if (images.length === 0) throw new Error(`La carpeta "${folder.name}" no tiene fotos.`)

                const words = instrucciones.toLowerCase().split(/\s+/).filter(w => w.length > 3)
                const ranked = images
                  .map(i => ({ i, score: words.filter(w => `${i.name} ${i.description || ''}`.toLowerCase().includes(w)).length }))
                  .sort((a, b) => b.score - a.score)
                  .map(r => r.i)
                  .slice(0, 3)
                const prompt = `Usa la(s) foto(s) adjunta(s) — diseños reales de "${folder.name}" de este negocio — como base de estilo, estructura y acabado, y genera UNA sola propuesta nueva del mismo tipo de montaje con lo que pide el cliente: ${instrucciones}`
                return editProposalImage(imageProposalsOpenaiKey!, ranked[0].url, prompt, uploadBase64Image, imageProposalsGenerateModel, ranked.slice(1).map(r => r.url))
              }
            : undefined,
          modifyLastSent: imageProposalsModifyLastSentEnabled
            ? async (instrucciones) => {

                const [{ data: recentBotMsgs }, { data: recentProposals }] = await Promise.all([
                  supabaseAdmin
                    .from('messages')
                    .select('attachments, created_at')
                    .eq('conversation_id', conversationId)
                    .eq('sender', 'bot')
                    .or('is_internal_note.is.null,is_internal_note.eq.false')
                    .order('created_at', { ascending: false })
                    .limit(20),
                  supabaseAdmin
                    .from('image_proposals')
                    .select('image_url, created_at')
                    .eq('conversation_id', conversationId)
                    .in('status', ['draft', 'sent'])
                    .order('created_at', { ascending: false })
                    .limit(1)
                ])
                const lastMsgImage = (recentBotMsgs || [])
                  .flatMap((m: any) => (Array.isArray(m.attachments) ? m.attachments.map((a: any) => ({ ...a, created_at: m.created_at })) : []))
                  .find((a: any) => a?.type === 'image' && typeof a?.url === 'string' && a.url.trim())
                const lastProposal = recentProposals?.[0]
                const lastImageUrl = lastProposal && (!lastMsgImage || new Date(lastProposal.created_at).getTime() > new Date(lastMsgImage.created_at).getTime())
                  ? lastProposal.image_url
                  : lastMsgImage?.url
                if (!lastImageUrl) {
                  throw new Error('Todavía no le he propuesto ninguna imagen a este cliente en esta conversación.')
                }
                return editProposalImage(imageProposalsOpenaiKey!, lastImageUrl, instrucciones, uploadBase64Image, imageProposalsGenerateModel)
              }
            : undefined,
          sendImage: async (url, name, sendOpts) => {

            const rehostedUrl = await rehostImageUrl(url, `propuesta-${conversationId}-${Date.now()}`)

            if (sendOpts?.generated) {
              pendingDeferredMedia.push({ attachment: { url: rehostedUrl || url, type: 'image', name: name || 'propuesta.jpg' } })
              await notifyImageProposal(true)
              return
            }

            if (sendOpts?.webDirect) {
              pendingDeferredMedia.push({ attachment: { url: rehostedUrl || url, type: 'image', name: name || 'propuesta.jpg' } })
              await supabaseAdmin.from('image_proposals').insert({
                bot_id: botId,
                conversation_id: conversationId,
                contact_id: contact.id,
                source_image_url: url,
                instructions: name?.trim() || 'Propuesta de internet mandada por el bot',
                image_url: rehostedUrl || url,
                status: 'sent',
                created_by: null
              })
              await notifyImageProposal(true)
              return
            }

            await supabaseAdmin.from('image_proposals').insert({
              bot_id: botId,
              conversation_id: conversationId,
              contact_id: contact.id,
              source_image_url: null,
              instructions: name?.trim() || 'Propuesta generada automáticamente por el bot',
              image_url: rehostedUrl || url,
              status: 'draft',
              created_by: null
            })
            await notifyImageProposal(false)
          },
          logNote: (content) => sendInternalNote(content)
        }) : null
        const quoterExecutor = quoterEnabled ? buildQuoterExecutor({
          settings: quoterSettings,
          assistantMode: quoterSettings.assistantMode === true,

          requireImageCheck: quoterSettings.requireImage === true
            ? async (declaredImageUrl) => {
                const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
                const { data: rows } = await supabaseAdmin
                  .from('messages')
                  .select('sender, attachments')
                  .eq('conversation_id', conversationId)
                  .or('is_internal_note.is.null,is_internal_note.eq.false')
                  .gte('created_at', since)
                  .order('created_at', { ascending: false })
                  .limit(80)
                const imgs = (rows || []).flatMap((m: any) =>
                  (Array.isArray(m.attachments) ? m.attachments : [])
                    .filter((a: any) => a?.type === 'image' && typeof a?.url === 'string')
                    .map((a: any) => ({ sender: m.sender as string, url: a.url as string })))
                const botSent = imgs.some(i => i.sender === 'bot' || i.sender === 'operator')
                if (declaredImageUrl && imgs.some(i => i.url === declaredImageUrl)) return null
                if (botSent) return null
                let contactUrls = Array.from(new Set(imgs.filter(i => i.sender === 'contact').map(i => i.url)))
                const subject = String(quoterSettings.imageSubject || '').trim()
                if (contactUrls.length > 0 && subject) {
                  contactUrls = await filterImagesBySubject({ botId, settings: botSettings, urls: contactUrls, subject })
                }
                if (contactUrls.length > 0) return null
                await sendInternalNote('🧮 [Cotizador]: No se cotizó — en la plática no hay ninguna imagen de la decoración (ni foto del cliente ni propuesta que ya haya visto).')
                return 'NO SE PUEDE COTIZAR TODAVÍA: este negocio solo cotiza sobre una imagen, y en esta conversación el cliente no ha mandado ninguna foto de la decoración ni ha visto ninguna propuesta. No le des ningún precio ni total. Pídele una foto o imagen de referencia de lo que quiere, o mándale propuestas visuales (búscalas o genéralas) para que elija una, y cotiza cuando ya haya una imagen.'
              }
            : undefined,
          logNote: (content) => sendInternalNote(content),

          requoteGuard: async () => {
            if (!isPureAcknowledgement(userMessage)) return null
            const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
            const { data: existing } = await supabaseAdmin
              .from('quoter_quotes')
              .select('id, status')
              .eq('bot_id', botId)
              .eq('conversation_id', conversationId)
              .in('status', ['draft', 'sent'])
              .gte('created_at', since)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle()
            if (!existing) return null
            const { data: lastBiz } = await supabaseAdmin
              .from('messages')
              .select('content')
              .eq('conversation_id', conversationId)
              .in('sender', ['bot', 'operator'])
              .or('is_internal_note.is.null,is_internal_note.eq.false')
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle()
            if (String(lastBiz?.content || '').includes('?')) return null
            await sendInternalNote(`🧮 [Cotizador]: No se volvió a cotizar — el cliente solo agradeció/confirmó y ya hay una cotización ${existing.status === 'sent' ? 'enviada' : 'en revisión'}.`)
            return `NO SE COTIZÓ DE NUEVO: el cliente solo agradeció o confirmó y ya hay una cotización ${existing.status === 'sent' ? 'enviada' : 'en revisión'} en esta conversación. No vuelvas a cotizar ni des precios. Responde breve y cordial (o no digas nada nuevo). Solo vuelve a usar la herramienta si el cliente pide un cambio concreto o elige otra imagen.`
          },

          isDuplicateDraft: async ({ total, items }) => {
            const sig = (list: any[]) => (Array.isArray(list) ? list : [])
              .map((it: any) => `${String(it?.name || '').trim().toLowerCase()}×${Number(it?.quantity) || 0}`)
              .sort().join('|')
            const { data: lastQuote } = await supabaseAdmin
              .from('quoter_quotes')
              .select('id, items, total, status')
              .eq('bot_id', botId)
              .eq('conversation_id', conversationId)
              .in('status', ['draft', 'sent'])
              .gte('created_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle()
            const duplicate = !!lastQuote && Number(lastQuote.total) === Number(total) && sig(lastQuote.items) === sig(items as any[])
            if (duplicate) {
              await sendInternalNote(`🧮 [Cotizador]: La IA volvió a cotizar exactamente lo mismo — no se creó otro borrador (ya hay uno ${lastQuote!.status === 'sent' ? 'enviado' : 'en revisión'}).`)
            }
            return duplicate
          },
          logQuote: async (entry) => {

            const { data: convImageRows } = await supabaseAdmin
              .from('messages')
              .select('sender, attachments, created_at')
              .eq('conversation_id', conversationId)
              .or('is_internal_note.is.null,is_internal_note.eq.false')
              .order('created_at', { ascending: false })
              .limit(80)
            const allImageRows = (convImageRows || []).flatMap((m: any) =>
              (Array.isArray(m.attachments) ? m.attachments : [])
                .filter((a: any) => a?.type === 'image' && typeof a?.url === 'string')
                .map((a: any) => ({ sender: m.sender, url: a.url as string, at: String(m.created_at || '') }))
            )

            const recentCutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
            let imageRows = allImageRows.filter(r => r.at >= recentCutoff)

            const quoterImageSubject = String(quoterSettings.imageSubject || '').trim()
            if (quoterImageSubject && !entry.imageUrl) {
              const toCheck = Array.from(new Set(imageRows.filter(r => !/\/propuesta-/.test(r.url)).map(r => r.url)))
              if (toCheck.length > 0) {
                const kept = new Set(await filterImagesBySubject({ botId, settings: botSettings, urls: toCheck, subject: quoterImageSubject }))
                const dropped = toCheck.filter(u => !kept.has(u))
                imageRows = imageRows.filter(r => /\/propuesta-/.test(r.url) || kept.has(r.url))
                if (dropped.length > 0) {
                  await sendInternalNote(`🧮 [Cotizador]: Se descartaron ${dropped.length} foto(s) que no son ${quoterImageSubject} (p. ej. comprobantes o capturas) — no se usan como foto de la cotización.`)
                }
              }
            }
            const declaredUrl = entry.imageUrl && allImageRows.some(r => r.url === entry.imageUrl) ? entry.imageUrl : null
            if (entry.imageUrl && !declaredUrl) {
              await sendInternalNote(`🧮 [Cotizador]: La IA dijo estar cotizando una imagen que no aparece en esta conversación — se ignoró esa referencia.`)
            }
            let imageUrl: string | null = declaredUrl || null

            const declaredMany = (entry.imageUrls || []).filter(u => allImageRows.some(r => r.url === u))
            if (declaredMany.length >= 2) imageUrl = null

            let imageUrls: string[] | null = declaredMany.length >= 2 ? declaredMany.slice(0, 6) : null

            if (!imageUrl && !imageUrls) {
              const lastContactAt = imageRows.find(r => r.sender === 'contact')?.at || ''
              const latestProposal = imageRows.find(r => r.sender === 'bot' && /\/propuesta-/.test(r.url) && r.at > lastContactAt)
              if (latestProposal) imageUrl = latestProposal.url
            }
            if (!imageUrl) {
              const contactImageUrls = Array.from(new Set(imageRows.filter(r => r.sender === 'contact').map(r => r.url)))
              if (contactImageUrls.length === 1) imageUrl = contactImageUrls[0]
              else if (contactImageUrls.length > 1) imageUrls = contactImageUrls.slice(0, 6).reverse()
            }
            if (!imageUrl && !imageUrls) {
              const botImageUrls = Array.from(new Set(imageRows.filter(r => r.sender === 'bot').map(r => r.url)))
              if (botImageUrls.length === 1) imageUrl = botImageUrls[0]
              else if (botImageUrls.length > 1) imageUrls = botImageUrls.slice(0, 6).reverse()
            }

            await supabaseAdmin
              .from('quoter_quotes')
              .update({ status: 'superseded', updated_at: new Date().toISOString() })
              .eq('bot_id', botId)
              .eq('conversation_id', conversationId)
              .eq('status', 'draft')
            const { data: savedQuote } = await supabaseAdmin.from('quoter_quotes').insert({
              bot_id: botId,
              conversation_id: conversationId,
              contact_id: contact.id,
              currency: entry.currency,
              total: entry.total,
              items: entry.items,
              not_found: entry.notFound,
              note: entry.note || null,
              status: entry.status || 'sent',
              image_url: imageUrl,
              image_urls: imageUrls
            }).select('id').single()

            if (savedQuote?.id && entry.status === 'draft') {
              await notifyQuoteDraftByWhatsApp({ botId, settings: botSettings, draftId: savedQuote.id })
            }
          },

          notifyOverLimit: async ({ total, currency, breakdown }) => {
            const totalFmt = `${currency}${Math.round(total * 100) / 100}`
            const message = `🧮 Cotización por arriba del límite configurado (${totalFmt}) para ${contact.first_name || contact.email || contact.whatsapp_id || 'un cliente'}:\n\n${breakdown}\n\nTOTAL: ${totalFmt}`
            await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
              body: JSON.stringify({ botId, message, conversationId })
            })
          },

          notifyDraftReady: async ({ total, currency }) => {
            const recipients: string[] = Array.isArray(quoterSettings.assistantModeRecipients) ? quoterSettings.assistantModeRecipients : []
            if (recipients.length === 0) return
            const totalFmt = `${currency}${Math.round(total * 100) / 100}`
            const contactLabel = contact.first_name || contact.email || contact.whatsapp_id || 'un cliente'
            const message = `🧮 Cotización lista para revisar (${totalFmt}) — ${contactLabel}. Revísala en la pestaña Cotizador del Inbox antes de mandarla.`
            await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
              body: JSON.stringify({ botId, admins: recipients, message, conversationId })
            })
          }
        }) : null

        const pdfProposalRecipientName = [contact.first_name, contact.last_name].filter(Boolean).join(' ').trim()
        const pdfProposalExecutor = pdfProposalEnabled ? buildPdfProposalExecutor({
          settings: pdfProposalSettings,
          contactValues: contact.variables || {},
          logNote: (content) => sendInternalNote(content),

          saveDraft: async (values, items) => {
            const uiItems = items.map((it, i) => ({
              id: `ppi-ia-${Date.now()}-${i}`,
              description: it.description,
              quantity: it.quantity || '',
              unitPrice: it.unitPrice || '',
              amount: it.amount > 0 ? String(it.amount) : '',
              option: it.option || ''
            }))
            await updateContactVariables('__pdfProposalDraft', JSON.stringify({ values, items: uiItems }))
          }
        }) : null
        const pdfProposalSaveExecutor = (pdfProposalEnabled && pdfProposalSettings.saveFormalEnabled === true) ? buildPdfProposalSaveExecutor({
          settings: pdfProposalSettings,
          contactValues: contact.variables || {},
          logNote: (content) => sendInternalNote(content),
          saveProposal: async (values) => {
            await updateContactVariables('__pdfProposalFormalSaved', JSON.stringify({ values, savedAt: new Date().toISOString() }))
          }
        }) : null
        const pdfProposalSendEmailExecutor = (pdfProposalEnabled && pdfProposalSettings.emailFormalEnabled === true) ? buildPdfProposalSendEmailExecutor({
          contactValues: contact.variables || {},
          logNote: (content) => sendInternalNote(content),
          sendEmail: async (email, values) => {
            const bytes = await generateProposalPdfBytes({ settings: pdfProposalSettings, businessName: botRow.name || '', values, recipientName: pdfProposalRecipientName })
            return sendBotEmail({
              settings: botSettings,
              to: email,
              subject: `${(pdfProposalSettings.title || 'Cotización').trim()} — ${botRow.name || ''}`.trim(),
              text: pdfProposalSettings.introText?.trim() || 'Adjunto encontrarás tu cotización formal.',
              attachments: [{ filename: `${(pdfProposalSettings.title || 'Propuesta').trim()}.pdf`, content: Buffer.from(bytes) }]
            })
          }
        }) : null

        const routeToHumanComm = async (pregunta: string): Promise<boolean> => {
          const rules = getHumanCommRules(botSettings)
          const hcPhoneId = botSettings?.connectedWhatsAppPhoneId
          const hcToken = botSettings?.connectedWhatsAppToken
          if (rules.length === 0 || !hcPhoneId || !hcToken) return false
          const cfg = resolveToolProviderModel(botSettings, 'aiTriggers')
          if (!cfg) return false
          const { data: staffRows } = await supabaseAdmin
            .from('contacts')
            .select('id, first_name, last_name, whatsapp_id, tags')
            .eq('bot_id', botId)
            .in('id', rules.map(r => r.contactId))
          const staffById = new Map((staffRows || [])
            .filter((st: any) => (st.tags || []).includes(PROVIDER_TAG) && st.whatsapp_id)
            .map((st: any) => [st.id, st]))
          const { weekday, dateLabel } = formatCurrentDateForPrompt(businessTimezone)
          const clientLabel = contact.first_name || contact.email || contact.whatsapp_id || 'un cliente'
          const conversationLink = `${APP_BASE_URL}/inbox?conversation=${conversationId}&botId=${botId}`
          for (const { contactId, rule } of rules) {
            const staff: any = staffById.get(contactId)
            if (!staff) continue

            const matches = await shouldNotifyAdmin(cfg, pregunta, [], humanCommCriterion(rule), (err) => {
              logBotError({ botId, conversationId, source: 'Comunicación humana', error: err })
            }, `${weekday} ${dateLabel}`)
            if (!matches) continue

            const handled = await consultStaffOneAtATime({ botId, conversationId, botSettings, staff, contactId, rule, pregunta, clientLabel })
            if (handled) return true
            return false
          }
          return false
        }

        const superassistantRequestHelp = async (pregunta: string): Promise<void> => {
            try {
              if (await routeToHumanComm(pregunta)) return
            } catch (err) {
              console.error('HUMAN_COMM: Error consultando a la persona, se avisa a los administradores:', err)
            }
            const recipients: string[] = Array.isArray(botSettings?.aiTools?.superasistenteRecipients) ? botSettings.aiTools.superasistenteRecipients : []
            const contactLabel = contact.first_name || contact.email || contact.whatsapp_id || 'un cliente'
            const message = `🦸 Superasistente — ${contactLabel} necesita tu ayuda:\n"${pregunta}"\n\nResponde desde el Inbox activando el Modo Superasistente en esa conversación.`
            await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
              body: JSON.stringify({ botId, admins: recipients, message, conversationId })
            })

            await sendSuperassistantQuestionWhatsApp({ botId, botSettings, conversationId, contactLabel, pregunta, recipients })
        }
        const superassistantExecutor = superassistantEnabled ? buildSuperassistantExecutor({
          learnings: Array.isArray(botSettings?.superasistenteLearnings) ? botSettings.superasistenteLearnings : [],
          isSameAsPending: (pregunta, pending) => isSameAsPendingConsultAI({ botId, settings: botSettings, conversationId, pregunta, pending }),

          getPendingConsults: async () => {
            const { data: notes } = await supabaseAdmin
              .from('messages')
              .select('content')
              .eq('conversation_id', conversationId)
              .eq('is_internal_note', true)
              .ilike('content', '🦸 [Superasistente]:%')
              .gte('created_at', new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString())
              .order('created_at', { ascending: false })
              .limit(30)
            const pending: string[] = []
            for (const n of notes || []) {
              const c: string = (n as any).content || ''
              if (c.startsWith('🦸 [Superasistente]: Avisando al equipo')) { pending.push(c); continue }
              if (/^🦸 \[Superasistente\]: (Respondido|Enviados?|Correo enviado|Plantilla de WhatsApp|Aviso de que|Consulta cerrada)/.test(c)) break
            }
            return pending
          },
          requestHelp: superassistantRequestHelp,
          logNote: (content) => sendInternalNote(content)
        }) : null
        const executeTool: AIToolExecutor = async (name, input) => {
          if (attachedTriggerTools.has(name)) {

            const trigger = attachedTriggerTools.get(name)
            const transferVerdict = await verifyHumanTransfer(trigger)
            if (!transferVerdict.ok) {
              return `No se transfiere: ${transferVerdict.reason}. Sigue atendiendo tú misma con la información que tienes (precios, sesiones, semanas, horarios…) y responde la duda de la clienta.`
            }
            pendingTriggerJump = { targetFlowId: trigger.targetNodeId, outputMessage: trigger.outputMessage, triggerName: trigger.name }
            await sendInternalNote(`🔀 [Disparador IA]: El modelo invocó "${trigger.name}" — se ejecutará al terminar esta respuesta.`)
            return 'Hecho.'
          }
          if (quoterExecutor && name === QUOTER_TOOL_NAME) {
            return quoterExecutor(name, input)
          }
          if (pdfProposalExecutor && name === PDF_PROPOSAL_TOOL_NAME) {
            return pdfProposalExecutor(name, input)
          }
          if (pdfProposalSaveExecutor && name === PDF_PROPOSAL_SAVE_TOOL_NAME) {
            return pdfProposalSaveExecutor(name, input)
          }
          if (pdfProposalSendEmailExecutor && name === PDF_PROPOSAL_SEND_EMAIL_TOOL_NAME) {
            return pdfProposalSendEmailExecutor(name, input)
          }
          if (superassistantExecutor && name === SUPERASSISTANT_TOOL_NAME) {
            return superassistantExecutor(name, input)
          }
          if (name === 'buscar_pedido_prestashop' || name === 'buscar_producto_prestashop' || name === 'productos_mas_vendidos_prestashop' || name === 'categorias_prestashop') {

            const term = (input?.termino || input?.referencia || '').toString().trim()
            const label = name === 'productos_mas_vendidos_prestashop' ? 'Consultando productos más vendidos'
              : name === 'categorias_prestashop' ? 'Consultando categorías'
              : name === 'buscar_producto_prestashop' ? 'Buscando producto' : 'Buscando pedido'
            await sendInternalNote(`🛒 [PrestaShop]: ${label}${term ? ` "${term}"` : ''}`)
            return executePrestashopTool(prestashopCreds!, name, input, botSettings?.prestashopFields)
          }
          if (name === 'rastrear_envio_skydropx' || name === 'cotizar_envio_skydropx') {

            const label = name === 'cotizar_envio_skydropx'
              ? `Cotizando envío a CP "${input?.codigo_postal_destino || ''}"${input?.caja ? ` (caja: ${input.caja})` : ''}`
              : `Rastreando guía "${input?.numero_guia || ''}"`
            await sendInternalNote(`📦 [Skydropx]: ${label}`)
            return executeSkydropxTool(skydropxCreds!, name, input, skydropxToolSettings)
          }
          if (mediaExecutor && (name === 'buscar_imagenes_medios' || name === 'enviar_imagen_medios' || name === 'enviar_carpeta_medios')) {
            return mediaExecutor(name, input)
          }
          if (calendarExecutor && (name === 'listar_calendarios_ia' || name === 'verificar_disponibilidad_cita' || name === 'agendar_cita' || name === 'cancelar_cita_ia' || name === 'reagendar_cita_ia')) {
            return calendarExecutor(name, input)
          }

          if (imageProposalExecutor && name === FOLDER_REFERENCE_TOOL_NAME) {
            return imageProposalExecutor(name, input)
          }
          if (imageProposalExecutor && (name === 'buscar_imagenes_web' || name === 'enviar_imagen_propuesta' || name === 'generar_imagen_propuesta' || name === 'modificar_imagen_cliente' || name === 'generar_con_imagen_referencia' || name === 'modificar_ultima_propuesta')) {
            return imageProposalExecutor(name, input)
          }
          return `Herramienta desconocida: ${name}.`
        }

        const recentContactImagesForQuoterList = quoterEnabled ? await getRecentContactImagesForQuoter() : []
        const extraImages = quoterEnabled
          ? [...recentContactImagesForQuoterList, ...(recentContactImagesForQuoterList.length > 0 ? getQuoterRecognitionImages(quoterSettings) : [])]
          : []
        return { tools, executeTool, ...(extraImages.length > 0 ? { extraImages } : {}) }
      }
      for (const act of actions) {
        if (act.type === 'aiResponse' || act.type === 'openai' || act.type === 'gemini' || act.type === 'deepseek') {

          const turnHasImageSignal = (!!messageType && messageType !== 'Texto' && messageType !== 'Reacción') || /(^|\n)\[Imagen\](\n|$)/.test(userMessage)
          const turnNeedsQuoterVision = quoterEnabled && (turnHasImageSignal || (await getRecentContactImagesForQuoter()).length > 0)

          const quoterModelOverride = (turnNeedsQuoterVision && botSettings?.aiToolsModels?.cotizador)
            ? resolveToolProviderModel(botSettings, 'cotizador')
            : null
          const baseProvider = quoterModelOverride?.provider || resolveActionProvider(act)
          const baseModel = quoterModelOverride?.model || resolveActionModel(act, baseProvider)
          const baseRealKey = getApiKey(botSettings, baseProvider)

          const agentsList: AIAgent[] = Array.isArray(botSettings?.aiAgentsList) ? botSettings.aiAgentsList : []
          const agentRoutingEnabled = !quoterModelOverride &&
            (botSettings?.aiTools?.agentsAutoRouting === true || act?.useAgentRouting === true) &&
            agentsList.length > 1
          let selectedAgent: AIAgent | null = null
          if (agentRoutingEnabled && baseRealKey) {
            const agentId = await selectAgentForMessage({ provider: baseProvider, apiKey: baseRealKey, model: baseModel }, userMessage, agentsList)
            selectedAgent = agentsList.find(a => a.id === agentId) || agentsList.find(a => a.isDefault) || null
            if (selectedAgent) await sendInternalNote(`🧑‍💼 [Agentes]: Enrutado a "${selectedAgent.name}"`)
          }

          const agentProviderRaw = selectedAgent ? getProvider(selectedAgent.provider) : null
          const agentProviderKey = agentProviderRaw ? getApiKey(botSettings, agentProviderRaw) : null
          const provider = (agentProviderRaw && agentProviderKey) ? agentProviderRaw : baseProvider
          let model = (agentProviderRaw && agentProviderKey && selectedAgent?.model?.trim()) ? selectedAgent.model.trim() : baseModel

          const realKey = provider.id === baseProvider.id ? baseRealKey : agentProviderKey
          const isRealKey = realKey !== null

          const economicCfg = botSettings?.aiTools?.economicReplies === true ? botSettings?.aiToolsModels?.economicReplies : null

          const mainModel = model
          let economicTurn = false
          if (economicCfg?.provider === provider.id && typeof economicCfg?.model === 'string' && economicCfg.model.trim()
            && economicCfg.model.trim() !== model && isRealKey && !turnHasImageSignal && !quoterModelOverride && userMessage.trim()) {
            const { data: lastBizRows } = await supabaseAdmin
              .from('messages')
              .select('content')
              .eq('conversation_id', conversationId)
              .in('sender', ['bot', 'operator'])
              .or('is_internal_note.is.null,is_internal_note.eq.false')
              .order('created_at', { ascending: false })
              .limit(1)
            const lastBusinessMessage = String(lastBizRows?.[0]?.content || '')
            const economicModel = economicCfg.model.trim()
            const simple = await isSimpleCustomerMessage(withUsageLog({ provider, apiKey: realKey!, model: economicModel }), lastBusinessMessage, userMessage)
            if (simple) {
              model = economicModel
              economicTurn = true
            }
          }
          let promptTemplate = act.prompt || 'Responde de manera amable.'

          const targetCuf = act.cufKey || provider.defaultCufKey
          let prompt = resolveTemplates(promptTemplate, contact, userMessage, messageType, businessTimezone)

          if (selectedAgent) {
            prompt = `${selectedAgent.systemPrompt || ''}${selectedAgent.knowledgeBase ? `\n\n${selectedAgent.knowledgeBase}` : ''}\n\n${prompt}`
          }
          const agentTemperature = selectedAgent?.temperature !== undefined ? Number(selectedAgent.temperature) : undefined

          let cacheablePromptPrefix = prompt
          const configuredBlocks: { id: string; title: string; description: string; content: string; alwaysInclude?: boolean; keywords?: string }[] =
            Array.isArray(act.promptBlocks) ? act.promptBlocks.filter((b: any) => b?.content?.trim()) : []

          const selectableBlocks = configuredBlocks.filter(b => b.alwaysInclude !== true)

          const keywordBlocks = selectableBlocks.filter(b => parseBlockKeywords(b).length > 0)
          const aiSelectedBlocks = selectableBlocks.filter(b => parseBlockKeywords(b).length === 0)

          if (isRealKey && configuredBlocks.length > 0 && !economicTurn) {
            const blocksStateKey = `__flowPromptBlocks_${act.id}`
            const alreadySelected: string[] = Array.isArray(contact.variables?.[blocksStateKey]) ? contact.variables[blocksStateKey] : []
            try {
              const { data: blockHistoryRows } = await supabaseAdmin
                .from('messages')
                .select('sender, content, is_internal_note, created_at')
                .eq('conversation_id', conversationId)
                .or('is_internal_note.is.null,is_internal_note.eq.false')

                .order('created_at', { ascending: false })
                .limit(200)
              const blockHistoryTurns = (blockHistoryRows || [])
                .slice()
                .reverse()
                .filter((m: any) => (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && m.content?.trim())
                .slice(-30)
                .map((m: any) => ({ role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' as const : 'user' as const, content: m.content }))

              const blocksSelectorModel = (economicCfg?.provider === provider.id && typeof economicCfg?.model === 'string' && economicCfg.model.trim())
                ? economicCfg.model.trim()
                : model

              const recentClientTexts = [userMessage, ...blockHistoryTurns.filter(t => t.role === 'user').slice(-3).map(t => t.content)]
              const keywordHits = matchPromptBlocksByKeywords(keywordBlocks, recentClientTexts)

              let newlySelected: string[] = aiSelectedBlocks.length === 0 ? [] : await selectRelevantFlowPromptBlocks(
                withUsageLog({ provider, apiKey: realKey!, model: blocksSelectorModel }),
                userMessage,
                blockHistoryTurns,
                aiSelectedBlocks
              )

              if (keywordBlocks.length > 0 && keywordHits.length === 0 && alreadySelected.length === 0 && newlySelected.length === 0 && userMessage.trim().length > 12) {
                newlySelected = await selectRelevantFlowPromptBlocks(
                  withUsageLog({ provider, apiKey: realKey!, model: blocksSelectorModel }),
                  userMessage,
                  blockHistoryTurns,
                  keywordBlocks
                )
              }
              newlySelected = Array.from(new Set([...newlySelected, ...keywordHits]))

              const clientTurnsSoFar = blockHistoryTurns.filter(t => t.role === 'user').length
              let useAllBlocksThisTurn = false
              if (aiSelectedBlocks.length > 0 && keywordBlocks.length === 0 && alreadySelected.length === 0 && newlySelected.length === 0 && clientTurnsSoFar >= 2) {
                if (blocksSelectorModel !== model) {
                  newlySelected = await selectRelevantFlowPromptBlocks(
                    withUsageLog({ provider, apiKey: realKey!, model }),
                    userMessage,
                    blockHistoryTurns,
                    aiSelectedBlocks
                  )
                }
                if (newlySelected.length === 0) useAllBlocksThisTurn = true
              }
              const mergedIds = Array.from(new Set([...alreadySelected, ...newlySelected]))
              if (mergedIds.length !== alreadySelected.length) {
                await updateContactVariables(blocksStateKey, mergedIds)
              }
              const activeBlocks = useAllBlocksThisTurn ? configuredBlocks : configuredBlocks.filter(b => b.alwaysInclude === true || mergedIds.includes(b.id))
              if (activeBlocks.length > 0) {
                prompt = `${prompt}\n\n${activeBlocks.map(b => b.content.trim()).join('\n\n')}`
              }
            } catch (err) {

              console.error('FLOW_PROMPT_BLOCKS: Error seleccionando bloques, usando todos como respaldo:', err)
              prompt = `${prompt}\n\n${configuredBlocks.map(b => b.content.trim()).join('\n\n')}`
            }
          }

          let dateContext = `Fecha y hora actual: ${formatNowForAIPrompt()}. Usa esta fecha real como referencia para calcular cualquier fecha relativa que mencione el cliente (ej. "mañana", "el próximo lunes", "en 3 días") — nunca uses un año distinto al de esta fecha.`

          if (act.usePrestashop && prestashopCreds && botSettings?.prestashopCustomPrompt?.trim()) {
            prompt = `${prompt}\n\n${botSettings.prestashopCustomPrompt.trim()}`
          }

          if (contact.variables?.__objectionGuidance) {
            dateContext = `${dateContext}\n\n${contact.variables.__objectionGuidance}`
            await updateContactVariables('__objectionGuidance', '')
          }

          if (contact.variables?.analisis_conversacion) {
            prompt = `${prompt}\n\nContexto de un agente humano que atendió esta conversación antes (puede incluir una cita/reserva ya confirmada — no la ignores ni la vuelvas a pedir):\n${contact.variables.analisis_conversacion}`
          }

          if (contact.variables?.[PHONE_CONTEXT_VARIABLE]) {
            const phoneBlock = buildPhoneContextPromptBlock(String(contact.variables[PHONE_CONTEXT_VARIABLE]))
            if (phoneBlock) prompt = `${prompt}\n\n${phoneBlock}`
          }

          if (superassistantEnabled && !(contact.tags || []).includes(PROVIDER_TAG)) {
            const humanCases = getHumanCommRules(botSettings).map(r => ({ when: r.rule.when }))
            if (humanCases.length > 0) prompt = `${prompt}\n\n${buildHumanCommPromptBlock(humanCases)}`
          }

          if (superassistantEnabled) {
            try {
              const since = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString()
              const { data: teamRows } = await supabaseAdmin
                .from('messages')
                .select('content, created_at')
                .eq('conversation_id', conversationId)
                .eq('is_internal_note', true)
                .like('content', '🦸 [Superasistente]: Respondido%')
                .gte('created_at', since)
                .order('created_at', { ascending: false })
                .limit(6)
              const answers = (teamRows || []).reverse().map((r: any) => {
                const guide = String(r.content || '').match(/con esta gu[ií]a: "([\s\S]*)"\s*$/)?.[1]?.trim()
                const who = String(r.content || '').match(/Respondido por ([^\n]+?) (?:con |\()/)?.[1]?.trim()
                if (!guide) return null
                const when = new Date(r.created_at).toLocaleString('es-MX', { timeZone: businessTimezone || 'America/Mexico_City', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
                return `- (${when}${who ? `, ${who}` : ''}) ${guide.slice(0, 500)}`
              }).filter(Boolean)
              if (answers.length > 0) {
                prompt = `${prompt}\n\n###IMPORTANT — RESPUESTAS QUE YA DIO EL EQUIPO EN ESTA CONVERSACIÓN (son hechos CONFIRMADOS y mandan sobre cualquier regla general de este documento, incluida la de "consultar antes de confirmar"):\n${answers.join('\n')}\nSi alguna de estas respuestas ya resuelve lo que el cliente pregunta (por ejemplo, ya se confirmó la disponibilidad o el precio), úsala: NO digas que todavía lo estás confirmando, NO te retractes de lo que ya le dijiste con base en ella y NO vuelvas a consultar al equipo por lo mismo. Solo consulta si el cliente pide algo NUEVO que estas respuestas no cubren. Si dos se contradicen, vale la más reciente.`
              }
            } catch (err) {
              console.error('FLOW_ENGINE: No se pudieron leer las respuestas del equipo para el prompt:', err)
            }
          }

          if (quoterEnabled) {
            try {
              const { data: convQuotes } = await supabaseAdmin
                .from('quoter_quotes')
                .select('status, total, currency, items, created_at')
                .eq('conversation_id', conversationId)
                .eq('bot_id', botId)
                .eq('is_test', false)
                .in('status', ['sent', 'draft'])
                .order('created_at', { ascending: false })
                .limit(3)
              const quotesBlock = buildConversationQuotesBlock((convQuotes || []).reverse(), businessTimezone)
              if (quotesBlock) prompt = `${prompt}\n\n${quotesBlock}`
            } catch (err) {
              console.error('FLOW_ENGINE: No se pudieron leer las cotizaciones de la conversación para el prompt:', err)
            }
          }

          const dateAnnouncementsEnabled = botSettings?.aiTools?.dateAnnouncements === true
          const dateAnnouncements: { id?: string; date?: string; instruction?: string }[] =
            dateAnnouncementsEnabled && Array.isArray(botSettings?.aiTools?.dateAnnouncementRules) ? botSettings.aiTools.dateAnnouncementRules : []
          if (dateAnnouncements.length > 0) {
            const dateAnnouncementToolCfg = resolveToolProviderModel(botSettings, 'aiTriggers')
            if (dateAnnouncementToolCfg) {
              try {
                const { data: recentDateRows } = await supabaseAdmin
                  .from('messages')
                  .select('sender, content')
                  .eq('conversation_id', conversationId)
                  .or('is_internal_note.is.null,is_internal_note.eq.false')
                  .order('created_at', { ascending: false })
                  .limit(8)
                const dateAnnouncementHistory: AIChatTurn[] = (recentDateRows || [])
                  .reverse()
                  .filter((m: any) => (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && m.content?.trim())
                  .map((m: any) => ({ role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' as const : 'user' as const, content: m.content }))
                const { weekday: annWeekday, dateLabel: annTodayLabel } = formatCurrentDateForPrompt(businessTimezone)
                const matchedInstructions: string[] = []
                for (const ann of dateAnnouncements) {
                  const annDate = String(ann?.date || '').trim()
                  const annInstruction = String(ann?.instruction || '').trim()
                  if (!annDate || !annInstruction) continue
                  const annDateLabel = formatAnnouncementDateLabel(annDate)
                  if (!annDateLabel) continue
                  const matched = await matchesDateMention(withUsageLog(dateAnnouncementToolCfg), userMessage, dateAnnouncementHistory, annDateLabel, `${annWeekday} ${annTodayLabel}`, (err) => {
                    logBotError({ botId, conversationId, source: 'Anuncios por Día', error: err })
                  })
                  if (matched) matchedInstructions.push(annInstruction)
                }
                if (matchedInstructions.length > 0) {

                  dateContext = `${dateContext}\n\n${matchedInstructions.join('\n\n')}`
                }
              } catch (err) {
                await logBotError({ botId, conversationId, source: 'Anuncios por Día', error: err })
              }
            }
          }

          const mediaLibraryEnabledForPrompt = botSettings?.aiTools?.smartImages === true

          const promptImageMarkerNames = extractImageMarkerNames(prompt)
          if (mediaLibraryEnabledForPrompt) {
            const media = await getMediaLibraryData()
            const { rewrittenPrompt, notFound } = rewriteMediaMarkersInPrompt(prompt, media.items, media.folders)
            prompt = rewrittenPrompt

            const rewrittenPrefix = rewriteMediaMarkersInPrompt(cacheablePromptPrefix, media.items, media.folders).rewrittenPrompt
            if (prompt.startsWith(rewrittenPrefix)) cacheablePromptPrefix = rewrittenPrefix
            if (notFound.length > 0) {
              await sendInternalNote(`🖼️ [Medios]: el prompt menciona ${notFound.join(', ')}, pero no se encontró en la biblioteca.`)
            }
            const sendOnceNote = buildSendOnceSmartPromptNote(media.items, media.folders, getAlreadySentOnceIds())
            if (sendOnceNote) prompt = `${prompt}\n\n${sendOnceNote}`
          }

          const applyMediaMarkers = async (text: string): Promise<string> => {
            if (!mediaLibraryEnabledForPrompt) return text
            const media = await getMediaLibraryData()
            const { cleanText, imagesToSend, notFound } = resolveMediaMarkersInText(text, media.items, media.folders, getAlreadySentOnceIds(), promptImageMarkerNames)
            for (const item of imagesToSend) {
              pendingDeferredMedia.push({
                attachment: { url: item.url, type: 'image', name: item.name },
                onDelivered: item.send_once_smart ? () => markSentOnceSmartMedia(item.id) : undefined
              })
            }
            if (notFound.length > 0) {
              await sendInternalNote(`🖼️ [Medios]: el prompt menciona ${notFound.join(', ')}, pero no se encontró en la biblioteca.`)
            }
            return cleanText
          }

          const applyFixedMarkers = (text: string): string => {
            const replacements: { marker?: string; text?: string }[] = Array.isArray(act.markerReplacements) ? act.markerReplacements : []
            let out = text
            for (const r of replacements) {
              if (r.marker && typeof r.text === 'string') out = out.split(r.marker).join(r.text)
            }
            return out
          }
          const userMsgText = resolveTemplates(act.userMessage || '{{last_input}}', contact, userMessage, messageType, businessTimezone)

          const mode = provider.id === 'openai' ? (act.mode || 'Generar texto') : 'Generar texto'

          const bufferedImageInThisTurn = /(^|\n)\[Imagen\](\n|$)/.test(userMessage)
          const flowSentImage = [...outgoing].reverse()
            .flatMap(m => m.attachments || [])
            .find(a => a.type === 'image')

          const isRealMediaMessage = !!messageType && messageType !== 'Texto' && messageType !== 'Reacción'
          const smartImageUrl = botSettings?.aiTools?.smartImages
            ? (((isRealMediaMessage || bufferedImageInThisTurn) && typeof contact.variables?.imagen_recibida === 'string' && contact.variables.imagen_recibida.trim()) || flowSentImage?.url || undefined)
            : undefined

          const smartImageLabel = smartImageUrl && smartImageUrl === flowSentImage?.url ? flowSentImage?.name?.trim() : undefined

          const smartExtraImages = botSettings?.aiTools?.smartImages
            ? Array.from(new Set((opts.extraReceivedImageUrls || []).filter(url => url && url !== smartImageUrl)))
                .map(url => ({ url, caption: 'Otra imagen que el cliente mandó en este mismo mensaje.' }))
            : []

          const imageProposalToolsEnabled = imageProposalsSearchEnabled || imageProposalsGenerateEnabled || imageProposalsModifyUserImageEnabled || imageProposalsUseMediaReferenceEnabled || imageProposalsModifyLastSentEnabled
          const sentProposalImages = imageProposalToolsEnabled ? await getRecentSentProposalImages() : []

          const quotedRepliesNote = await buildQuotedRepliesNote().catch(() => '')
          const replyToNote = (!quotedRepliesNote && opts.replyToPreview) ? `[Respondiendo a: "${opts.replyToPreview}"] ` : ''

          const isBareImageUrl = isRealMediaMessage && !!contact.variables?.['imagen_recibida'] && userMsgText === contact.variables['imagen_recibida']
          const realTextBesideMedia = isBareImageUrl
            ? userMessage.split('\n').map(l => l.trim()).filter(l => l && !/^\[(Imagen|Vídeo|Audio|Archivo|Ubicación|Reacción)\]$/.test(l)).join('\n')
            : ''
          const userMsgTextForAI = `${replyToNote}${
            realTextBesideMedia
              ? `${realTextBesideMedia}\n\n[El cliente también mandó una imagen/sticker en este mismo mensaje]`
              : (smartImageLabel ? `${userMsgText}\n\n[Imagen adjunta: "${smartImageLabel}"]` : userMsgText)
          }${quotedRepliesNote}`

          if (isRealKey && provider.id !== 'openai') {

            try {
              const historyTurns: AIChatTurn[] = []
              let staleHistoryNote = ''
              let heldDeliveredNote = ''
              if (act.rememberConversation !== 'No') {
                const { data: priorRows } = await supabaseAdmin
                  .from('messages')
                  .select('sender, content, payload, created_at')
                  .eq('conversation_id', conversationId)

                  .or('is_internal_note.is.null,is_internal_note.eq.false')

                  .order('created_at', { ascending: false })
                  .limit(120)

                const priorMsgs = (priorRows || []).slice().reverse().filter((m: any) => (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && m.content && m.content.trim())
                const quotedImageOrder = priorMsgs.some((m: any) => m.payload?.reply_to?.attachment_url) ? await getRecentBotImageUrls() : []

                const heldTail = popHeldTail(priorMsgs)
                while (priorMsgs.length && priorMsgs[priorMsgs.length - 1].sender === 'contact') priorMsgs.pop()
                priorMsgs.push(...heldTail)
                heldDeliveredNote = heldTail.length ? HELD_DELIVERED_NOTE : ''
                const freshHistory = dropStaleHistory(priorMsgs)
                priorMsgs.splice(0, priorMsgs.length, ...freshHistory.msgs)
                staleHistoryNote = freshHistory.note

                for (const m of priorMsgs.slice(-(economicTurn ? ECONOMIC_HISTORY_WINDOW : isTeamContactForBot(botSettings, contact) ? TEAM_HISTORY_WINDOW : CUSTOMER_HISTORY_WINDOW))) {
                  const replyNote = m.payload?.reply_to ? `[Respondiendo a ${describeQuotedReply(m.payload.reply_to, quotedImageOrder)}] ` : ''
                  historyTurns.push({ role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' : 'user', content: `${replyNote}${m.content}` })
                }
              }
              let callParams = {
                provider,
                apiKey: realKey,
                model,
                systemPrompt: prompt,
                history: historyTurns,
                userMessage: `${staleHistoryNote}${heldDeliveredNote}${userMsgTextForAI}`,
                temperature: agentTemperature !== undefined ? agentTemperature : (act.temperature !== undefined ? Number(act.temperature) : 0.7),
                maxTokens: act.maxTokens !== undefined ? Number(act.maxTokens) : 500,
                imageUrl: smartImageUrl,
                extraImages: [...smartExtraImages, ...sentProposalImages],
                volatileContext: dateContext,
                longCache: botSettings?.aiTools?.claudeLongCache === true,
                cacheablePrefix: cacheablePromptPrefix
              }
              const actionTools = await buildActionTools(act)

              const runReplyCall = (params: typeof callParams) => actionTools
                ? callAIProviderWithTools({
                    ...params,
                    ...actionTools,
                    extraImages: [...(params.extraImages || []), ...(actionTools.extraImages || [])]
                  })
                : callAIProvider(params)
              let replyResult: Awaited<ReturnType<typeof runReplyCall>> | null = null
              try {
                replyResult = await runReplyCall(callParams)
              } catch (err) {

                if (!economicTurn) throw err
                await logBotError({ botId, conversationId, source: 'Respuestas Económicas', error: err })
              }
              if (economicTurn && (!replyResult || !replyResult.text?.trim())) {
                if (replyResult) await logAIUsage(supabaseAdmin, { botId, provider, model, usage: replyResult.usage, source: 'flow', conversationId })
                model = mainModel
                callParams = { ...callParams, model: mainModel }
                replyResult = await runReplyCall(callParams)
              }
              const { text: rawAiText, usage } = replyResult!
              await logAIUsage(supabaseAdmin, { botId, provider, model, usage, source: 'flow', conversationId })
              const depositCorrectedText = await requoteBeforeDeposit(rawAiText, async () => {

                const requoted = await callAIProvider({
                  ...callParams,
                  systemPrompt: `${callParams.systemPrompt}\n\n${REQUOTE_BEFORE_DEPOSIT_DIRECTIVE}`
                })
                await logAIUsage(supabaseAdmin, { botId, provider, model, usage: requoted.usage, source: 'flow', conversationId })
                return requoted.text
              })
              const aiText = await requoteWithoutForbiddenTopic(depositCorrectedText, async (directive) => {
                const requoted = await callAIProvider({ ...callParams, systemPrompt: `${callParams.systemPrompt}\n\n${directive}` })
                await logAIUsage(supabaseAdmin, { botId, provider, model, usage: requoted.usage, source: 'flow', conversationId })
                return requoted.text
              })

              if (!aiText?.trim()) {
                const errorMsg = `La IA devolvió una respuesta vacía — posible corte por límite de tokens (maxTokens actual: ${act.maxTokens ?? 'default'}). Considera subir "Maximum number of output tokens" en esta acción.`
                await logBotError({ botId, conversationId, source: `${provider.label} API`, nodeName: node.data?.nodeName || 'Respuesta con IA', error: errorMsg })
                await sendInternalNote(`⚠️ [IA]: No se envió ningún mensaje al cliente — ${errorMsg}`)
                await scheduleRetryIfEnabled()
              }
              await updateContactVariables(targetCuf, aiText?.trim() ? applyFixedMarkers(await applyMediaMarkers(aiText)) : '')
            } catch (err: any) {
              await logBotError({ botId, conversationId, source: `${provider.label} API`, nodeName: node.data?.nodeName || 'Respuesta con IA', error: err })

              await sendInternalNote(`⚠️ [IA]: No se envió ningún mensaje al cliente — error al llamar a ${provider.label}: ${err?.message || String(err)}`)
              await scheduleRetryIfEnabled()
              await updateContactVariables(targetCuf, '')
            }
            continue
          }

          if (isRealKey) {
            try {
              if (mode === 'Extraer datos') {
                const fields: { label: string; cufKey: string }[] = Array.isArray(act.extractFields) ? act.extractFields : []
                const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'valor'
                const fieldSlugs = fields.map(f => ({ ...f, slug: slug(f.label) }))
                const schemaHint = fieldSlugs.length > 0
                  ? `Responde ÚNICAMENTE con un objeto JSON con estas claves exactas: ${fieldSlugs.map(f => `"${f.slug}"`).join(', ')}. Si un dato no está presente, usa cadena vacía.`
                  : 'Extrae los datos solicitados y responde ÚNICAMENTE con un objeto JSON.'
                const inputType = act.inputType || 'Texto'
                const imageUrl = inputType !== 'Texto' ? getImageUrlFromCuf(act.imageCufKey) : null

                const messages: any[] = inputType !== 'Texto' && imageUrl
                  ? [{ role: 'user', content: [{ type: 'text', text: `${prompt}\n\n${schemaHint}` }, { type: 'image_url', image_url: { url: imageUrl } }] }]
                  : [{ role: 'system', content: `${prompt}\n\n${schemaHint}` }, { role: 'user', content: userMessage }]

                if (inputType !== 'Texto' && !imageUrl) {
                  await updateContactVariables(targetCuf, 'No se encontró ninguna imagen/archivo en el campo configurado.')
                } else {
                  const extractModel = (inputType !== 'Texto') ? 'gpt-4o' : (model.includes('gpt-') ? model : 'gpt-4o-mini')
                  const response = await fetch('https://api.openai.com/v1/chat/completions', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${realKey}` },
                    body: JSON.stringify({
                      model: extractModel,
                      messages,
                      response_format: { type: 'json_object' },
                      ...(supportsCustomTemperature('openai', extractModel) ? { temperature: act.temperature !== undefined ? Number(act.temperature) : 0.2 } : {}),
                      max_completion_tokens: act.maxTokens !== undefined ? Number(act.maxTokens) : 500
                    })
                  })
                  const data = await response.json()
                  if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
                  const raw = data.choices?.[0]?.message?.content || '{}'
                  if (fieldSlugs.length > 0) {

                    let parsed: Record<string, any> = {}
                    try { parsed = JSON.parse(raw) } catch { /* fall through, leave parsed empty */ }
                    for (const f of fieldSlugs) {
                      if (f.cufKey) await updateContactVariables(f.cufKey, parsed[f.slug] !== undefined ? String(parsed[f.slug]) : '')
                    }
                  } else if (targetCuf) {
                    await updateContactVariables(targetCuf, raw)
                  }
                }
              } else if (mode === 'Analizar imagen') {
                const imageUrl = getImageUrlFromCuf(act.imageCufKey)
                if (!imageUrl) {
                  await updateContactVariables(targetCuf, 'No se encontró ninguna imagen en el campo configurado.')
                } else {
                  const response = await fetch('https://api.openai.com/v1/chat/completions', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${realKey}` },
                    body: JSON.stringify({

                      model: model.includes('gpt-4o') ? model.replace(' mini', '-mini') : 'gpt-4o-mini',
                      messages: [{
                        role: 'user',
                        content: [
                          { type: 'text', text: prompt || 'Describe esta imagen en detalle.' },
                          { type: 'image_url', image_url: { url: imageUrl } }
                        ]
                      }],
                      max_tokens: act.maxTokens !== undefined ? Number(act.maxTokens) : 500
                    })
                  })
                  const data = await response.json()
                  if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
                  await updateContactVariables(targetCuf, data.choices?.[0]?.message?.content || '')
                }
              } else if (mode === 'Generar imagen') {
                const modelMap: Record<string, string> = { 'GPT Image 1': 'gpt-image-1', 'GPT Image 2': 'gpt-image-2', 'DALL-E 3': 'dall-e-3', 'DALL-E 2': 'dall-e-2' }
                const imgModel = modelMap[act.model] || 'gpt-image-1'

                const sizeMap: Record<string, Record<string, string>> = {
                  'gpt-image-1': { 'Automático': 'auto', '1024x1024': '1024x1024', '1536x1024': '1536x1024', '1024x1536': '1024x1536' },
                  'gpt-image-2': { 'Automático': '1024x1536', '1024x1024': '1024x1536', '1536x1024': '1536x1024', '1024x1536': '1024x1536' },
                  'dall-e-3': { 'Automático': '1024x1024', '1024x1024': '1024x1024', '1536x1024': '1792x1024', '1024x1536': '1024x1792' },
                  'dall-e-2': { 'Automático': '1024x1024', '1024x1024': '1024x1024', '1536x1024': '1024x1024', '1024x1536': '1024x1024' }
                }

                const qualityMap: Record<string, Record<string, string>> = {
                  'gpt-image-1': { 'Automático': 'auto', 'Alta': 'high', 'Media': 'medium', 'Baja': 'low' },
                  'gpt-image-2': { 'Automático': 'high', 'Alta': 'high', 'Media': 'high', 'Baja': 'high' },
                  'dall-e-3': { 'Automático': 'standard', 'Alta': 'hd', 'Media': 'standard', 'Baja': 'standard' }
                }
                const body: any = {
                  model: imgModel,
                  prompt: userMsgText || 'Una imagen genérica',
                  n: 1,
                  size: (sizeMap[imgModel] || sizeMap['gpt-image-1'])[act.imageSize || 'Automático'] || '1024x1024'
                }
                if (qualityMap[imgModel]) body.quality = qualityMap[imgModel][act.quality || 'Automático'] || 'auto'

                const response = await fetch('https://api.openai.com/v1/images/generations', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${realKey}` },
                  body: JSON.stringify(body)
                })
                const data = await response.json()
                if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
                const result = data.data?.[0]
                const imageUrl = result?.url || (result?.b64_json ? await uploadBase64Image(result.b64_json, 'generada') : null)
                if (imageUrl) {
                  await updateContactVariables(targetCuf, imageUrl)
                  await sendBotMessage('', [{ url: imageUrl, type: 'image', name: 'imagen-generada.png' }])
                }
              } else if (mode === 'Editar imagen') {
                const sourceUrl = getImageUrlFromCuf(act.imageCufKey)
                if (!sourceUrl) {
                  await updateContactVariables(targetCuf, 'No se encontró ninguna imagen en el campo configurado para editar.')
                } else {
                  const sourceRes = await fetch(sourceUrl)
                  const sourceBlob = await sourceRes.blob()
                  const editModelMap: Record<string, string> = { 'GPT Image 1': 'gpt-image-1', 'GPT Image 2': 'gpt-image-2' }
                  const editModel = editModelMap[act.model] || 'gpt-image-1'
                  const editSizeMap: Record<string, Record<string, string>> = {
                    'gpt-image-1': { 'Automático': '1024x1024', '1024x1024': '1024x1024', '1536x1024': '1536x1024', '1024x1536': '1024x1536' },
                    'gpt-image-2': { 'Automático': '1024x1536', '1024x1024': '1024x1536', '1536x1024': '1536x1024', '1024x1536': '1024x1536' }
                  }
                  const form = new FormData()
                  form.append('image', sourceBlob, 'source.png')
                  form.append('model', editModel)
                  form.append('prompt', userMsgText || 'Edita esta imagen creativamente.')
                  form.append('n', '1')
                  form.append('size', (editSizeMap[editModel] || editSizeMap['gpt-image-1'])[act.imageSize || 'Automático'] || '1024x1024')

                  if (editModel === 'gpt-image-2') form.append('quality', 'high')
                  const response = await fetch('https://api.openai.com/v1/images/edits', {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${realKey}` },
                    body: form
                  })
                  const data = await response.json()
                  if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
                  const result = data.data?.[0]
                  const imageUrl = result?.url || (result?.b64_json ? await uploadBase64Image(result.b64_json, 'editada') : null)
                  if (imageUrl) {
                    await updateContactVariables(targetCuf, imageUrl)
                    await sendBotMessage('', [{ url: imageUrl, type: 'image', name: 'imagen-editada.png' }])
                  }
                }
              } else {

                const historyMessages: { role: string; content: string }[] = []
                let openaiStaleHistoryNote = ''
                if (act.rememberConversation !== 'No') {
                  const { data: priorRows } = await supabaseAdmin
                    .from('messages')
                    .select('sender, content, payload, created_at')
                    .eq('conversation_id', conversationId)

                    .or('is_internal_note.is.null,is_internal_note.eq.false')
                    .order('created_at', { ascending: false })
                    .limit(120)

                  const priorMsgs = (priorRows || []).slice().reverse().filter((m: any) => (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && m.content && m.content.trim())
                  const quotedImageOrder = priorMsgs.some((m: any) => m.payload?.reply_to?.attachment_url) ? await getRecentBotImageUrls() : []

                  const heldTail = popHeldTail(priorMsgs)
                  while (priorMsgs.length && priorMsgs[priorMsgs.length - 1].sender === 'contact') priorMsgs.pop()
                  priorMsgs.push(...heldTail)
                  const freshHistory = dropStaleHistory(priorMsgs)
                  priorMsgs.splice(0, priorMsgs.length, ...freshHistory.msgs)
                  openaiStaleHistoryNote = `${freshHistory.note}${heldTail.length ? HELD_DELIVERED_NOTE : ''}`
                  for (const m of priorMsgs.slice(-(economicTurn ? ECONOMIC_HISTORY_WINDOW : isTeamContactForBot(botSettings, contact) ? TEAM_HISTORY_WINDOW : CUSTOMER_HISTORY_WINDOW))) {
                    const replyNote = m.payload?.reply_to ? `[Respondiendo a ${describeQuotedReply(m.payload.reply_to, quotedImageOrder)}] ` : ''
                    historyMessages.push({ role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' : 'user', content: `${replyNote}${m.content}` })
                  }
                }
                const openaiActionTools = await buildActionTools(act)
                const openaiTextCallParams = {
                  provider,
                  apiKey: realKey,
                  model: model.includes('gpt-') ? model : 'gpt-4o-mini',
                  systemPrompt: prompt,
                  history: historyMessages as AIChatTurn[],
                  userMessage: `${openaiStaleHistoryNote}${userMsgTextForAI}`,
                  temperature: agentTemperature !== undefined ? agentTemperature : (act.temperature !== undefined ? Number(act.temperature) : 0.7),
                  maxTokens: act.maxTokens !== undefined ? Number(act.maxTokens) : 500,
                  imageUrl: smartImageUrl,
                  extraImages: [...smartExtraImages, ...sentProposalImages],
                  volatileContext: dateContext
                }
                const { text: rawAiText, usage } = openaiActionTools

                  ? await callAIProviderWithTools({
                      ...openaiTextCallParams,
                      ...openaiActionTools,
                      extraImages: [...(openaiTextCallParams.extraImages || []), ...(openaiActionTools.extraImages || [])]
                    })
                  : await callAIProvider(openaiTextCallParams)
                await logAIUsage(supabaseAdmin, { botId, provider, model, usage, source: 'flow', conversationId })

                const depositCorrectedText = await requoteBeforeDeposit(rawAiText, async () => {

                  const requoted = await callAIProvider({
                    ...openaiTextCallParams,
                    systemPrompt: `${openaiTextCallParams.systemPrompt}\n\n${REQUOTE_BEFORE_DEPOSIT_DIRECTIVE}`
                  })
                  await logAIUsage(supabaseAdmin, { botId, provider, model, usage: requoted.usage, source: 'flow', conversationId })
                  return requoted.text
                })
                const aiText = await requoteWithoutForbiddenTopic(depositCorrectedText, async (directive) => {
                  const requoted = await callAIProvider({ ...openaiTextCallParams, systemPrompt: `${openaiTextCallParams.systemPrompt}\n\n${directive}` })
                  await logAIUsage(supabaseAdmin, { botId, provider, model, usage: requoted.usage, source: 'flow', conversationId })
                  return requoted.text
                })

                if (!aiText?.trim()) {
                  const errorMsg = `La IA devolvió una respuesta vacía — posible corte por límite de tokens (maxTokens actual: ${act.maxTokens ?? 'default'}). Considera subir "Maximum number of output tokens" en esta acción.`
                  await logBotError({ botId, conversationId, source: `${provider.label} API`, nodeName: node.data?.nodeName || 'Acción OpenAI', error: errorMsg })
                  await sendInternalNote(`⚠️ [IA]: No se envió ningún mensaje al cliente — ${errorMsg}`)
                  await scheduleRetryIfEnabled()
                }
                await updateContactVariables(targetCuf, aiText?.trim() ? applyFixedMarkers(await applyMediaMarkers(aiText)) : '')
              }
            } catch (err: any) {
              await logBotError({ botId, conversationId, source: `${provider.label} API`, nodeName: node.data?.nodeName || 'Acción OpenAI', error: err })

              await sendInternalNote(`⚠️ [IA]: No se envió ningún mensaje al cliente — error al llamar a ${provider.label}: ${err?.message || String(err)}`)
              await scheduleRetryIfEnabled()
              await updateContactVariables(targetCuf, '')
            }
          }

          continue
        }

        if (act.type === 'addTag' && act.value) {
          await updateContactTags(Array.from(new Set([...(contact.tags || []), act.value])))
        } else if (act.type === 'removeTag' && act.value) {
          await updateContactTags((contact.tags || []).filter((t: string) => t !== act.value))
        } else if (act.type === 'setCUF' && act.key) {
          const currentVal = String(contact.variables?.[act.key] || '')
          let val = resolveTemplates(act.value || '', contact, userMessage, messageType)
          const op = act.operation || 'Asignar A'
          if (op === 'Anexar al final') val = currentVal + val
          else if (op === 'Anexar al inicio') val = val + currentVal
          else if (op === 'Limpiar') val = ''
          await updateContactVariables(act.key, val)
        } else if (act.type === 'clearCUF' && act.key) {
          await deleteContactVariable(act.key)
        } else if (act.type === 'startSequence' && act.value) {
          await enrollContactInSequenceById(supabaseAdmin, act.value, contact.id, botId)
          await sendInternalNote('⏱️ [Secuencia]: Contacto inscrito en la secuencia de mensajes.')
        } else if (act.type === 'pauseBot') {
          await changeConversationStatus('open')
          await sendInternalNote('⏸️ [Bot Pausado] Conversación en espera de agente.')
        } else if (act.type === 'closeConv') {
          await changeConversationStatus('resolved')
          await sendInternalNote('✅ [Conversación Cerrada] Marcada como resuelta.')
        } else if (act.type === 'notifyAdmins') {

          const resolvedNotification = resolveTemplates(act.value || 'Mensaje de alerta del bot', contact, userMessage, messageType)
          try {
            await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
              body: JSON.stringify({ botId, admins: act.admins || [], message: resolvedNotification, conversationId })
            })
          } catch (err) {
            console.error('NOTIFY_ADMINS: Error calling notify-admins route:', err)
          }
        } else if (act.type === 'fbAnalytics') {
          await sendInternalNote(`📊 [Facebook Analytics]: Enviando evento "${act.value || 'Lead'}"`)
        } else if (act.type === 'customEvent') {
          await sendInternalNote(`📈 [Evento Guardado]: "${act.value || 'evento_personalizado'}"`)
        } else if (act.type === 'sms') {
          const phone = act.phone || contact.whatsapp_id || '+34600000000'
          await sendInternalNote(`📱 [SMS Enviado a ${phone}]: "${act.value || 'Mensaje SMS de prueba'}"`)
        } else if (act.type === 'messenger') {
          await sendInternalNote('💬 [Messenger Action]: Evento registrado en Messenger.')
        } else if (act.type === 'instagram') {
          await sendInternalNote('📸 [Instagram Action]: Evento registrado en Instagram.')
        } else if (act.type === 'elevenlabs') {
          await sendInternalNote(`🔊 [Audio ElevenLabs]: Generando voz para "${act.value || 'Audio generado exitosamente'}"`)
        } else if (act.type === 'subscribeBroadcast') {
          await sendInternalNote('📢 [Transmisión]: Suscrito a la lista de envíos automáticos.')
        } else if (act.type === 'unsubscribeBroadcast') {
          await sendInternalNote('🔕 [Transmisión]: Dado de baja de todas las listas de envíos.')
        } else if (act.type === 'deleteUser') {

          const { error } = await supabaseAdmin.from('contacts').delete().eq('id', contact.id)
          if (error) throw new Error(`DELETE_USER_FAILED: ${error.message}`)
          outgoing.push({ content: '🗑️ Tu información y el historial de conversación fueron eliminados.' })
          return
        } else if (act.type === 'clearChatHistory') {
          const { error: messagesError } = await supabaseAdmin
            .from('messages')
            .delete()
            .eq('conversation_id', conversationId)
          if (messagesError) throw new Error(`CLEAR_CHAT_HISTORY_FAILED: ${messagesError.message}`)

          const { error: conversationError } = await supabaseAdmin
            .from('conversations')
            .update({
              current_node_id: null,
              status: 'bot',
              last_message_preview: 'Historial borrado',
              last_message_at: new Date().toISOString()
            })
            .eq('id', conversationId)
          if (conversationError) throw new Error(`CLEAR_CHAT_HISTORY_RESET_FAILED: ${conversationError.message}`)

          await sendInternalNote('🧹 [Mensajes]: Historial de chat borrado con éxito.')
          return
        } else if (act.type === 'transferHuman') {
          await changeConversationStatus('open')
          await sendInternalNote('👤 [Transferido]: Conversación asignada a soporte humano.')
        } else if (act.type === 'transferBot') {
          await changeConversationStatus('bot')
          await sendInternalNote('🤖 [Transferido]: Conversación asignada al bot.')
        } else if (act.type === 'assignAdmin') {

          const admins = Array.isArray(botSettings.admins) ? botSettings.admins : []
          const isRandomAssign = act.value === '__random__'

          const randomPoolNames: string[] = Array.isArray(act.admins) ? act.admins : []

          const trimmedPoolNames = randomPoolNames.map(n => n.trim())
          const randomPool = randomPoolNames.length > 0
            ? admins.filter((a: any) => trimmedPoolNames.includes((a.name || '').trim()))
            : admins
          const targetAdmin = isRandomAssign
            ? (randomPool.length > 0 ? randomPool[Math.floor(Math.random() * randomPool.length)] : null)
            : admins.find((a: any) => a.id === act.value) || null

          if (targetAdmin) {
            const { error: assignError } = await supabaseAdmin
              .from('conversations')
              .update({ assigned_admin_ids: [targetAdmin.id] })
              .eq('id', conversationId)
            if (assignError) {
              await sendInternalNote(`⚠️ [Asignación]: No se pudo asignar la conversación (${assignError.message}).`)
            } else {
              const adminLabel = targetAdmin.name || targetAdmin.email || 'Administrador'
              await sendInternalNote(`👥 [Asignación]: Conversación asignada a ${adminLabel}${isRandomAssign ? ' (al azar)' : ''}.`)
            }
          } else {
            await sendInternalNote('⚠️ [Asignación]: No se encontró un administrador válido para asignar — revisa esta acción en el flujo.')
          }
        } else if (act.type === 'roundRobin') {
          await sendInternalNote('🔄 [Round Robin]: Buscando operador disponible... Asignado.')
        } else if (act.type === 'removeTask') {
          await sendInternalNote('❌ [Tarea Removida]')
        } else if (act.type === 'addNotes') {
          await sendInternalNote(`📝 [Nota Interna]: "${act.value || 'Contacto calificado'}"`)
        } else if (act.type === 'markFollowUp') {
          await updateContactTags(Array.from(new Set([...(contact.tags || []), 'Seguimiento'])))
          await sendInternalNote('⭐ [Marcado]: Conversación marcada como Continuación.')
        } else if (act.type === 'removeFollowUp') {
          await updateContactTags((contact.tags || []).filter((t: string) => t !== 'Seguimiento'))
          await sendInternalNote('☆ [Desmarcado]: Conversación removida de Continuación.')
        } else if (act.type === 'archive') {
          await sendInternalNote('📥 [Archivado]: Conversación archivada.')
        } else if (act.type === 'unarchive') {
          await sendInternalNote('📤 [Desarchivado]: Conversación desarchivada.')
        } else if (act.type === 'blockContact') {
          await sendInternalNote('🚫 [Contacto Bloqueado]')
        } else if (act.type === 'pipelines') {
          await sendInternalNote(`📋 [Pipelines]: Moviendo contacto a la etapa "${act.value || 'Etapa 1: Interesado'}"`)
        } else if (act.type === 'sheets') {
          await runSheetsAction(act)
        } else if (act.type === 'calendar') {
          await runCalendarAction(act)
        } else if (act.type === 'prestashop') {
          await runPrestashopAction(act)
        } else if (act.type === 'jumpFlow' && act.flowId && flowsById[act.flowId]) {

          await jumpToFlow(flowsById[act.flowId])
          return
        }
      }

      const next = getNextNode(node.id)
      if (next) await execute(next, depth + 1)
      return
    }

    if (node.type === 'conditionNode') {
      const branches = getConditionBranches(node.data)
      let matchedHandle = 'false'
      for (const branch of branches) {
        const conds = Array.isArray(branch.conditions) ? branch.conditions : []
        if (conds.length === 0) continue
        const results = conds.map(c => evaluateCondition(resolveVariableValue(c.variable || '', contact, userMessage, messageType), c.condition || 'igual a', c.value || ''))
        const matched = branch.logic === 'OR' ? results.some(Boolean) : results.every(Boolean)
        if (matched) { matchedHandle = branch.id; break }
      }
      const next = getNextNode(node.id, matchedHandle)
      if (next) await execute(next, depth + 1)
      return
    }

    if (node.type === 'waitNode') {
      const seconds = Number(node.data?.seconds || 5)
      const waitMs = Math.min(seconds * 1000, MAX_WAIT_MS)
      await new Promise(resolve => setTimeout(resolve, waitMs))
      const next = getNextNode(node.id)
      if (next) await execute(next, depth + 1)
      return
    }

    if (node.type === 'emailNode') {
      const to = resolveTemplates(node.data?.to || contact.email || 'cliente@mail.com', contact, userMessage, messageType)
      const subject = resolveTemplates(node.data?.subject || 'Sin asunto', contact, userMessage, messageType)
      await sendInternalNote(`📧 [Simulación: Correo enviado a ${to} con asunto "${subject}"]`)
      const next = getNextNode(node.id)
      if (next) await execute(next, depth + 1)
      return
    }

    if (node.type === 'splitNode') {
      const isA = Math.random() < 0.5
      const next = getNextNode(node.id, isA ? 'pathA' : 'pathB') || getNextNode(node.id)
      if (next) await execute(next, depth + 1)
      return
    }

    let botReply = ''
    let nodeAttachments: Attachment[] = []
    let nodeButtons: MessageButton[] = []
    if (node.type === 'messageNode') {
      botReply = node.data?.message || ''
      if (node.data?.attachments && Array.isArray(node.data.attachments)) {
        nodeAttachments = node.data.attachments
      } else if (node.data?.attachmentUrl && node.data?.attachmentType) {
        nodeAttachments = [{ url: node.data.attachmentUrl, type: node.data.attachmentType, name: node.data.attachmentName }]
      }
      if (Array.isArray(node.data?.buttons)) {
        nodeButtons = linkBookingButtonsToContact(node.data.buttons.filter((b: MessageButton) => b.label?.trim()).slice(0, 3), contact.id)
      }
    } else if (node.type === 'inputNode') {
      botReply = node.data?.message || 'Por favor ingresa tu respuesta:'
    } else if (node.type === 'aiNode') {
      botReply = `[Respuesta inteligente GPT/Gemini] Procesando tu mensaje "${userMessage}". Escribe "humano" para hablar con un agente.`
    } else if (node.id !== '__metadata__') {
      botReply = '¿En qué más te puedo colaborar?'
    }

    botReply = resolveTemplates(botReply, contact, userMessage, messageType)
    if (botReply.trim() || nodeAttachments.length > 0 || nodeButtons.length > 0) await sendBotMessage(botReply, nodeAttachments, nodeButtons)

    if (node.type !== 'inputNode' && nodeButtons.length === 0) {
      const next = getNextNode(node.id)
      if (next) await execute(next, depth + 1)
    }
  }

  async function runSheetsAction(act: any) {
    const actionName = act.value || 'Enviar datos'
    const sheetName = act.sheetName || 'Hoja1'
    const sheetMeta = (botSettings.googleSheetsList || []).find((s: any) => s.id === act.sheetId)
    if (!sheetMeta) { await sendInternalNote('⚠️ [Google Sheets]: No hay una hoja de Google seleccionada.'); return }

    try {
      if (['Obtener Fila', 'Obtener múltiples filas', 'Obtener Fila Aleatoria'].includes(actionName)) {
        const match = sheetMeta.url.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)
        if (!match) throw new Error('URL de la hoja inválida')
        let url = `https://docs.google.com/spreadsheets/d/${match[1]}/gviz/tq?tqx=out:json&tq=select%20*`
        if (sheetName.trim()) url += `&sheet=${encodeURIComponent(sheetName.trim())}`
        const res = await fetch(url)
        if (!res.ok) throw new Error('No se pudo leer la hoja. ¿Es pública?')
        const text = await res.text()
        const jsonMatch = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\);?\s*$/)
        if (!jsonMatch) throw new Error('Formato de respuesta inesperado')
        const sheetData = JSON.parse(jsonMatch[1])
        if (sheetData.status !== 'ok') throw new Error(sheetData.errors?.[0]?.message || 'Error al leer la hoja')

        const cols: any[] = sheetData.table?.cols || []
        const rowsRaw: any[] = sheetData.table?.rows || []
        const parsedNumHeaders: number = sheetData.table?.parsedNumHeaders ?? 1
        let headers: string[], dataRows: any[]
        if (parsedNumHeaders >= 1) {
          headers = cols.map((c: any) => (c.label && c.label.trim()) ? c.label.trim() : '')
          dataRows = rowsRaw
        } else {
          headers = (rowsRaw[0]?.c || []).map((cell: any) => cell?.v?.toString()?.trim() || '')
          dataRows = rowsRaw.slice(1)
        }
        const rowObjects = dataRows.map((r: any) => {
          const obj: Record<string, any> = {}
          headers.forEach((h, i) => { if (h) obj[h] = r.c?.[i]?.f ?? r.c?.[i]?.v ?? '' })
          return obj
        })
        const filters = act.lookupFilters || []
        const matchedRows = filters.length > 0
          ? rowObjects.filter((rowObj: any) => filters.every((f: any) => evaluateCondition(rowObj[f.col], f.op, resolveTemplates(f.val || '', contact, userMessage, messageType))))
          : rowObjects

        if (actionName === 'Obtener múltiples filas') {
          const maxRowsNum = parseInt(act.maxRows, 10)
          const limitedRows = matchedRows.slice(0, isNaN(maxRowsNum) ? matchedRows.length : maxRowsNum)
          if (act.saveField) await updateContactVariables(act.saveField, JSON.stringify(limitedRows))
          await sendInternalNote(`📊 [Google Sheets]: Se encontraron ${limitedRows.length} fila(s) coincidente(s).`)
        } else {
          const row = actionName === 'Obtener Fila Aleatoria' ? matchedRows[Math.floor(Math.random() * matchedRows.length)] : matchedRows[0]
          if (row) {
            const colMapping = act.colMapping || {}
            for (const [col, cufTemplate] of Object.entries(colMapping)) {
              const cufKeyMatch = String(cufTemplate || '').match(/\{\{(.+?)\}\}/)
              if (cufKeyMatch && row[col] !== undefined) await updateContactVariables(cufKeyMatch[1], row[col])
            }
            await sendInternalNote('📊 [Google Sheets]: Fila encontrada. Datos guardados en los campos personalizados.')
          } else {
            await sendInternalNote('📊 [Google Sheets]: No se encontró ninguna fila que coincida con los filtros.')
          }
        }
      } else if (['Enviar datos', 'Actualizar Fila', 'Vaciar Fila'].includes(actionName)) {
        const writeValues: Record<string, string> = {}
        for (const [col, template] of Object.entries(act.colMapping || {})) {
          writeValues[col] = resolveTemplates(String(template || ''), contact, userMessage, messageType)
        }
        const resolvedFilters = (act.lookupFilters || []).map((f: any) => ({ col: f.col, op: f.op, val: resolveTemplates(f.val || '', contact, userMessage, messageType) }))
        const res = await fetch(`${APP_BASE_URL}/api/google-sheets/execute`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
          body: JSON.stringify({ action: actionName, sheetUrl: sheetMeta.url, sheetName, lookupFilters: resolvedFilters, values: writeValues, botId })
        })
        const data = await res.json()
        if (!res.ok || data.error) throw new Error(data.error || 'Error al escribir en Google Sheets')
        await sendInternalNote(data.ok === false ? `📊 [Google Sheets]: ${data.message || 'No se encontró ninguna fila.'}` : `📊 [Google Sheets]: "${actionName}" ejecutado con éxito en la hoja "${sheetName}".`)
      }
    } catch (err: any) {
      await sendInternalNote(`⚠️ [Google Sheets] Error: ${err.message || 'Error desconocido'}`)
    }
  }

  async function runPrestashopAction(act: any) {
    const actionName = act.value || 'Buscar Pedido'
    const baseUrl = (botSettings.prestashopUrl || '').trim()
    const apiKey = (botSettings.prestashopApiKey || '').trim()
    if (!baseUrl || !apiKey) {
      await sendInternalNote('⚠️ [PrestaShop]: No hay ninguna tienda conectada. Configúrala en Ajustes → Integraciones.')
      return
    }
    const creds = { baseUrl, apiKey }
    const lookup = resolveTemplates(act.lookupValue || '{{ultimo_mensaje}}', contact, userMessage, messageType).trim()

    try {
      if (actionName === 'Buscar Pedido') {
        if (!lookup) { await sendInternalNote('⚠️ [PrestaShop]: No se encontró un número de pedido en el mensaje.'); return }
        const order = await findPrestashopOrder(creds, lookup)
        if (!order) {
          await sendInternalNote(`📦 [PrestaShop]: No se encontró ningún pedido con la referencia "${lookup}".`)
          return
        }
        const colMapping = act.colMapping || {}
        const orderFields: Record<string, string> = {
          reference: order.reference, status: order.status, total: order.total, date: order.date, items: order.items
        }
        for (const [field, cufTemplate] of Object.entries(colMapping)) {
          const cufKeyMatch = String(cufTemplate || '').match(/\{\{(.+?)\}\}/)
          if (cufKeyMatch && orderFields[field] !== undefined) await updateContactVariables(cufKeyMatch[1], orderFields[field])
        }
        await sendInternalNote(`📦 [PrestaShop]: Pedido "${order.reference}" encontrado — estado: ${order.status}.`)
      } else if (actionName === 'Buscar Producto') {
        if (!lookup) { await sendInternalNote('⚠️ [PrestaShop]: No se especificó qué producto buscar.'); return }
        const { products } = await findPrestashopProducts(creds, lookup)
        if (products.length === 0) {
          await sendInternalNote(`🛍️ [PrestaShop]: No se encontró ningún producto para "${lookup}".`)
          return
        }
        const best = products[0]
        const colMapping = act.colMapping || {}
        const productFields: Record<string, string> = {
          name: best.name,
          price: best.price,
          stock: String(best.stock),
          reference: best.reference,
          description: best.description
        }
        for (const [field, cufTemplate] of Object.entries(colMapping)) {
          const cufKeyMatch = String(cufTemplate || '').match(/\{\{(.+?)\}\}/)
          if (cufKeyMatch && productFields[field] !== undefined) await updateContactVariables(cufKeyMatch[1], productFields[field])
        }
        const extra = products.length > 1 ? ` (+${products.length - 1} coincidencia(s) más)` : ''
        await sendInternalNote(`🛍️ [PrestaShop]: "${best.name}" — ${best.price}, stock: ${best.stock}${extra}.`)
      }
    } catch (err: any) {
      await sendInternalNote(`⚠️ [PrestaShop] Error: ${err.message || 'Error desconocido'}`)
    }
  }

  async function runCalendarAction(act: any) {
    const calAction = act.value || 'Crear evento en calendario'

    if (calAction === 'Enviar enlace de reserva' || calAction === 'Enviar enlace de cancelación' || calAction === 'Enviar enlace de reagendado') {
      if (!act.bookingEventTypeId) { await sendInternalNote('⚠️ [Google Calendar]: No se ha configurado un tipo de evento para el enlace.'); return }

      const isCancel = calAction === 'Enviar enlace de cancelación'
      const isReschedule = calAction === 'Enviar enlace de reagendado'
      const link = (isCancel || isReschedule)
        ? `${APP_BASE_URL}/booking/manage/${botId}/${act.bookingEventTypeId}?contact=${contact.id}${isReschedule ? '&action=reschedule' : ''}`
        : `${APP_BASE_URL}/book/${botId}/${act.bookingEventTypeId}?contact=${contact.id}`
      const defaultMessage = isCancel
        ? 'Si necesitas cancelar tu cita, hazlo aquí: {{link}}'
        : isReschedule
          ? '¿Necesitas cambiar tu cita? Reagenda aquí: {{link}}'
          : '¡Agenda tu cita aquí! {{link}}'
      const template = act.linkMessage || defaultMessage
      await sendBotMessage(resolveTemplates(template, contact, userMessage, messageType).replace('{{link}}', link))
      return
    }

    const title = resolveTemplates(act.eventTitle || 'Reunión con {{first_name}}', contact, userMessage, messageType)
    const dateTimeRaw = resolveTemplates(act.eventDateTime || '{{fecha_y_hora}}', contact, userMessage, messageType)
    const parsedDate = parseDate(dateTimeRaw)

    if (calAction === 'Crear evento en calendario' && !parsedDate) {
      await sendInternalNote(`⚠️ [Google Calendar]: No se pudo interpretar la fecha/hora ("${dateTimeRaw}"). El evento no fue creado.`)
      return
    }
    try {
      const res = await fetch(`${APP_BASE_URL}/api/google-calendar/events`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
        body: JSON.stringify({
          connectionId: act.calendarConnectionId || undefined, botId, action: calAction, title,
          startISO: parsedDate ? parsedDate.toISOString() : undefined, durationMinutes: act.eventDuration || 30
        })
      })
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || 'Error al ejecutar la acción de calendario')

      if (calAction === 'Crear evento en calendario') {
        await sendInternalNote(`📅 [Google Calendar]: Evento "${title}" creado con éxito para el ${parsedDate!.toLocaleString('es-MX')}.`)
      } else if (calAction === 'Cancelar evento en calendario') {
        await sendInternalNote(data.ok === false ? `📅 [Google Calendar]: ${data.message}` : `📅 [Google Calendar]: Evento "${data.cancelledTitle}" cancelado.`)
      } else if (calAction === 'Buscar eventos del día') {
        const events = data.events || []
        await sendInternalNote(events.length === 0
          ? '📅 [Google Calendar]: No hay eventos para ese día.'
          : `📅 [Google Calendar]: Eventos encontrados:\n${events.map((e: any) => `• ${e.summary} — ${new Date(e.start).toLocaleString('es-MX')}`).join('\n')}`)
      }
    } catch (err: any) {
      await sendInternalNote(`⚠️ [Google Calendar] Error: ${err.message || 'Error desconocido'}`)
    }
  }

  const cleanMsg = userMessage.trim().toLowerCase()
  const matchedKeywordRule = (botSettings.keywordsList || []).find((k: any) => {
    if (!k.active) return false
    const triggerClean = (k.trigger || '').trim().toLowerCase()
    return triggerClean && (cleanMsg === triggerClean || cleanMsg.includes(triggerClean))
  })

  const aiTriggersForBot: { id: string; name: string; description?: string }[] = botSettings.aiTriggers || []
  let matchedTrigger: any = null

  let triggerToolCfg: any = null
  let triggerHistory: AIChatTurn[] = []
  if (aiTriggersForBot.length > 0) {
    triggerToolCfg = resolveToolProviderModel(botSettings, 'aiTriggers')
    if (triggerToolCfg) {

      const { data: recentRows } = await supabaseAdmin
        .from('messages')
        .select('sender, content')
        .eq('conversation_id', conversationId)
        .or('is_internal_note.is.null,is_internal_note.eq.false')
        .order('created_at', { ascending: false })
        .limit(24)
      triggerHistory = (recentRows || [])
        .reverse()
        .filter((m: any) => (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && m.content?.trim())
        .map((m: any) => ({ role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' as const : 'user' as const, content: m.content }))
      const { weekday: todayWeekday, dateLabel: todayDateLabel } = formatCurrentDateForPrompt(businessTimezone)

      let bookingContext: string | undefined
      if (Array.isArray(botSettings.bookingEventTypes) && botSettings.bookingEventTypes.length > 0) {
        try {
          const { data: bks } = await supabaseAdmin
            .from('bookings')
            .select('event_type_name, start_time, status')
            .eq('bot_id', botId)
            .eq('contact_id', contact.id)
            .order('start_time', { ascending: false })
            .limit(6)
          const fmt = (iso: string) => new Date(iso).toLocaleString('es-MX', { timeZone: businessTimezone, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
          const nowMs = Date.now()
          const upcoming = (bks || []).filter((b: any) => b.status === 'confirmed' && new Date(b.start_time).getTime() >= nowMs).reverse()
          const past = (bks || []).filter((b: any) => b.status === 'confirmed' && new Date(b.start_time).getTime() < nowMs)
          bookingContext = [
            'CITAS REALES DE ESTE CLIENTE EN EL SISTEMA DE RESERVAS (dato verificado — manda sobre lo que parezca por la conversación):',
            upcoming.length > 0
              ? `- Citas FUTURAS confirmadas: ${upcoming.map((b: any) => `${b.event_type_name || 'cita'} el ${fmt(b.start_time)}`).join('; ')}.`
              : '- NO tiene ninguna cita futura confirmada.',
            past.length > 0 ? `- Citas pasadas (ya asistió): ${past.slice(0, 3).map((b: any) => `${b.event_type_name || 'cita'} el ${fmt(b.start_time)}`).join('; ')}.` : '',
            upcoming.length === 0
              ? 'Como NO tiene cita futura, NO actives el disparador de reagendar/cambiar cita: una visita anterior (ya asistió, o que menciona de pasada como "ya fuimos", "la otra vez", "una segunda eco/sesión") NO es una cita por mover. Si pide una cita o sesión nueva, o aclara que es una cita nueva, eso es AGENDAR (usa el disparador de agendar que corresponda al horario/día que mencione, o ninguno si todavía no confirma horario). Excepción: solo si en esta misma conversación una persona del equipo acaba de confirmarle una cita que aún no aparece en el sistema.'
              : 'Si pide cambiar el día/hora de una de esas citas futuras, es REAGENDAR. Si pide una cita adicional o de otra sesión sin querer mover la que tiene, es AGENDAR.'
          ].filter(Boolean).join('\n')
        } catch { /* sin este dato el clasificador sigue como antes */ }
      }
      const matchedId = await matchAiTrigger(withUsageLog(triggerToolCfg), userMessage, triggerHistory, aiTriggersForBot, (err) => {
        logBotError({ botId, conversationId, source: 'Disparadores de IA', error: err })
      }, contact.variables?.analisis_conversacion, `${todayWeekday} ${todayDateLabel}`, bookingContext)
      matchedTrigger = matchedId ? aiTriggersForBot.find(t => t.id === matchedId) || null : null
      if (matchedTrigger) {
        const transferVerdict = await verifyHumanTransfer(matchedTrigger, triggerHistory)
        if (!transferVerdict.ok) matchedTrigger = null
      }
    } else {
      matchedTrigger = aiTriggersForBot.find((t: any) => {
        const triggerNameClean = (t.name || '').toLowerCase().replace(/_/g, ' ').trim()
        if (!triggerNameClean) return false
        if (cleanMsg === triggerNameClean || cleanMsg.includes(triggerNameClean)) return true
        const triggerWords = triggerNameClean.split(/\s+/).filter((w: string) => w.length > 2)
        return triggerWords.length > 0 && triggerWords.every((w: string) => cleanMsg.includes(w))
      }) || null
    }
  }

  const jumpToFlow = async (targetFlow: any, outputMessage?: string) => {
    const targetStartId = getFlowMeta(targetFlow).startNodeId
    flow = { nodes: targetFlow.nodes || [], edges: targetFlow.edges || [], startNodeId: targetStartId }
    if (outputMessage?.trim()) await sendBotMessage(outputMessage.trim())
    const newStart = (flow.startNodeId && flow.nodes.find((n: any) => n.id === flow.startNodeId))
      || flow.nodes.find((n: any) => n.type === 'startNode')
      || flow.nodes.find((n: any) => n.id !== '__metadata__')
    if (newStart) await execute(newStart)
  }

  if (!opts.startFlowId) {

  const pendingCollectRaw = contact.variables?.__pendingTriggerCollect
  if (pendingCollectRaw) {
    try {
      const pending = JSON.parse(pendingCollectRaw)
      const pendingTrigger = (botSettings.aiTriggers || []).find((t: any) => t.id === pending.triggerId)
      const rawCufs: any[] = pendingTrigger?.cufsToCollect || []
      const normalizedCufs = rawCufs.map((f: any) => typeof f === 'string' ? { key: f, question: '' } : f)
      const remainingKeys: string[] = pending.remainingKeys || []
      const currentCuf = normalizedCufs.find((f: any) => f.key === remainingKeys[0])
      if (pendingTrigger && currentCuf) {

        const cufSettleDeadline = Date.now() + CUF_COLLECT_SETTLE_MS
        await supabaseAdmin.from('conversations').update({ pending_response_at: new Date(cufSettleDeadline).toISOString() }).eq('id', conversationId)
        await new Promise(resolve => setTimeout(resolve, CUF_COLLECT_SETTLE_MS))
        const { data: latestConvForCuf } = await supabaseAdmin.from('conversations').select('pending_response_at').eq('id', conversationId).single()
        const latestCufDeadline = latestConvForCuf?.pending_response_at ? new Date(latestConvForCuf.pending_response_at).getTime() : 0
        if (latestCufDeadline > cufSettleDeadline) return outgoing

        if (opts.staleCheck) opts.staleCheck.myDeadline = cufSettleDeadline

        const { data: lastBotMsgRowForCuf } = await supabaseAdmin
          .from('messages').select('created_at').eq('conversation_id', conversationId).eq('sender', 'bot')
          .or('is_internal_note.is.null,is_internal_note.eq.false')
          .order('created_at', { ascending: false }).limit(1).maybeSingle()
        const sinceTsForCuf = lastBotMsgRowForCuf?.created_at || '1970-01-01T00:00:00Z'
        const { data: bufferedForCuf } = await supabaseAdmin
          .from('messages').select('content').eq('conversation_id', conversationId).eq('sender', 'contact')
          .gt('created_at', sinceTsForCuf).order('created_at', { ascending: true })
        const mergedCufMessage = bufferedForCuf && bufferedForCuf.length > 0
          ? bufferedForCuf.map((m: any) => m.content).join('\n')
          : userMessage

        const cufAnswer = pickCufAnswer(mergedCufMessage, currentCuf.validation)
        const validationError = validateCufValue(cufAnswer, currentCuf.validation)
        if (validationError) {
          await sendBotMessage(`${validationError} (${currentCuf.question?.trim() || `¿Cuál es tu ${currentCuf.key}?`})`)
          return outgoing
        }
        await updateContactVariables(currentCuf.key, cufAnswer)
        let rest = remainingKeys.slice(1)

        const restFields = rest.map((k: string) => normalizedCufs.find((f: any) => f.key === k)).filter(Boolean) as any[]
        const aiSearchRest = restFields.filter((f: any) => f.aiSearch)
        if (aiSearchRest.length > 0 && triggerToolCfg) {
          const { data: fullRows } = await supabaseAdmin
            .from('messages')
            .select('sender, content')
            .eq('conversation_id', conversationId)
            .or('is_internal_note.is.null,is_internal_note.eq.false')
            .order('created_at', { ascending: false })
            .limit(40)
          const fullHistory = (fullRows || [])
            .reverse()
            .filter((m: any) => (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && m.content?.trim())
            .map((m: any) => ({ role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' as const : 'user' as const, content: m.content }))
          const extracted = await extractTriggerCufs(triggerToolCfg, aiSearchRest, fullHistory, userMessage)
          for (const [key, value] of Object.entries(extracted)) {
            await updateContactVariables(key, value)
          }
          rest = rest.filter((k: string) => !contact.variables?.[k]?.toString()?.trim())
        }
        if (rest.length > 0) {
          const nextCuf = normalizedCufs.find((f: any) => f.key === rest[0])
          await updateContactVariables('__pendingTriggerCollect', JSON.stringify({ triggerId: pending.triggerId, remainingKeys: rest }))
          await sendBotMessage(nextCuf?.question?.trim() || `¿Cuál es tu ${rest[0]}?`)
          return outgoing
        }
        await updateContactVariables('__pendingTriggerCollect', '')
        const targetFlow = flowsById[pendingTrigger.targetNodeId]
        if (targetFlow) {
          await jumpToFlow(targetFlow)
          return outgoing
        }

        await logBotError({ botId, conversationId, source: 'Disparadores de IA', nodeName: pendingTrigger.name, error: new Error(`El disparador "${pendingTrigger.name}" tiene un destino inválido (targetNodeId no corresponde a ningún flujo) — revísalo en Centro de IA → Disparadores.`) })
      } else {

        await updateContactVariables('__pendingTriggerCollect', '')
      }
    } catch {
      await updateContactVariables('__pendingTriggerCollect', '')
    }
  }

  if (matchedKeywordRule) {
    if (matchedKeywordRule.reply?.startsWith('Flow: ')) {
      const flowName = matchedKeywordRule.reply.replace('Flow: ', '')
      const targetFlow = Object.values(flowsById).find((f: any) => f.name === flowName || (f.nodes || []).find((n: any) => n.id === '__metadata__')?.data?.name === flowName)
      if (targetFlow) { await jumpToFlow(targetFlow); return outgoing }
    } else if (matchedKeywordRule.reply?.trim()) {
      await sendBotMessage(matchedKeywordRule.reply)
      return outgoing
    }
  }

  if (matchedTrigger) {
    const rawTriggerCufs: any[] = matchedTrigger.cufsToCollect || []
    const normalizedTriggerCufs = rawTriggerCufs.map((f: any) => typeof f === 'string' ? { key: f, question: '' } : f)

    const aiSearchFields = normalizedTriggerCufs.filter((f: any) => f.aiSearch)
    if (aiSearchFields.length > 0 && triggerToolCfg) {
      const extracted = await extractTriggerCufs(triggerToolCfg, aiSearchFields, triggerHistory, userMessage)
      for (const [key, value] of Object.entries(extracted)) {
        await updateContactVariables(key, value)
      }
    }
    const pendingTriggerCufs = normalizedTriggerCufs.filter((f: any) => !contact.variables?.[f.key]?.toString()?.trim())

    if (pendingTriggerCufs.length > 0) {

      await updateContactVariables('__pendingTriggerCollect', JSON.stringify({
        triggerId: matchedTrigger.id,
        remainingKeys: pendingTriggerCufs.map((f: any) => f.key)
      }))
      if (matchedTrigger.outputMessage?.trim()) await sendBotMessage(matchedTrigger.outputMessage.trim())
      await sendBotMessage(pendingTriggerCufs[0].question?.trim() || `¿Cuál es tu ${pendingTriggerCufs[0].key}?`)
      return outgoing
    }

    const targetFlow = flowsById[matchedTrigger.targetNodeId]
    if (targetFlow) {
      await jumpToFlow(targetFlow, matchedTrigger.outputMessage)
      return outgoing
    }

    await logBotError({ botId, conversationId, source: 'Disparadores de IA', nodeName: matchedTrigger.name, error: new Error(`El disparador "${matchedTrigger.name}" tiene un destino inválido (targetNodeId no corresponde a ningún flujo) — revísalo en Centro de IA → Disparadores.`) })
  }
  }

  if (isRestarting) {
    await execute(currentNode)
  } else if (currentNode.type === 'inputNode') {
    const varName = currentNode.data?.variable || 'input_usuario'
    await updateContactVariables(varName, lastMessageLine(userMessage))
    const next = getNextNode(currentNode.id)
    if (next) await execute(next); else await execute(startNode)
  } else if (currentNode.type === 'messageNode' && Array.isArray(currentNode.data?.buttons) && currentNode.data.buttons.length > 0) {
    const nodeButtons: MessageButton[] = currentNode.data.buttons
    const cleanReply = userMessage.trim().toLowerCase()
    const matchedButton = nodeButtons.find((b: MessageButton) => (b.label || '').trim().toLowerCase() === cleanReply)
      || nodeButtons.find((b: MessageButton) => cleanReply && (b.label || '').trim().toLowerCase().includes(cleanReply))

    if (matchedButton?.action === 'runAction') {
      if (matchedButton.runActionType === 'addTag' && matchedButton.runActionValue) {
        await updateContactTags(Array.from(new Set([...(contact.tags || []), matchedButton.runActionValue])))
      } else if (matchedButton.runActionType === 'removeTag' && matchedButton.runActionValue) {
        await updateContactTags((contact.tags || []).filter((t: string) => t !== matchedButton.runActionValue))
      } else if (matchedButton.runActionType === 'setCUF' && matchedButton.runActionKey) {
        await updateContactVariables(matchedButton.runActionKey, resolveTemplates(matchedButton.runActionValue || '', contact, userMessage, messageType))
      }
    }

    if (matchedButton?.action === 'flow' && matchedButton.flowId && flowsById[matchedButton.flowId]) {
      await jumpToFlow(flowsById[matchedButton.flowId])
    } else if (matchedButton?.action === 'step' && matchedButton.targetNodeId) {

      const target = flow.nodes.find((n: any) => n.id === matchedButton.targetNodeId)
      if (target) await execute(target); else await execute(startNode)
    } else if (matchedButton?.action === 'externalStep' && matchedButton.flowId && matchedButton.targetNodeId && flowsById[matchedButton.flowId]) {
      const targetFlow = flowsById[matchedButton.flowId]
      flow = { nodes: targetFlow.nodes || [], edges: targetFlow.edges || [], startNodeId: getFlowMeta(targetFlow).startNodeId }
      const target = flow.nodes.find((n: any) => n.id === matchedButton.targetNodeId)
      if (target) await execute(target); else await execute(startNode)
    } else {

      const next = getNextNode(currentNode.id, matchedButton?.id)
      if (next) await execute(next); else await execute(startNode)
    }
  } else {
    const next = getNextNode(currentNode.id)
    if (next) await execute(next); else await execute(startNode)
  }

  if (pendingDeferredMedia.length > 0) {
    await sendBotMessage('', pendingDeferredMedia.map(p => p.attachment), undefined, 10000, true)

    for (const p of pendingDeferredMedia) {
      await p.onDelivered?.()
    }
  }

  if (pendingTriggerJump) {
    const targetFlow = flowsById[pendingTriggerJump.targetFlowId]
    if (targetFlow) {
      await jumpToFlow(targetFlow, pendingTriggerJump.outputMessage)
    } else {
      await logBotError({ botId, conversationId, source: 'Disparadores de IA', nodeName: pendingTriggerJump.triggerName, error: new Error(`El flujo destino del disparador "${pendingTriggerJump.triggerName}" ya no existe.`) })
    }
  }

  try {

    const legacyDescription = String(botSettings?.aiTools?.notifyAdminDescription || '').trim()
    const legacyMessage = String(botSettings?.aiTools?.notifyAdminMessage || '').trim()
    const legacyRecipients: string[] = Array.isArray(botSettings?.aiTools?.notifyAdminRecipients) ? botSettings.aiTools.notifyAdminRecipients : []
    const configuredRules: { id?: string; description?: string; message?: string; recipients?: string[]; transferToHuman?: boolean; pendingTag?: string }[] =
      Array.isArray(botSettings?.aiTools?.notifyAdminRules) ? botSettings.aiTools.notifyAdminRules : []
    const notifyAdminRules = configuredRules.length > 0
      ? configuredRules
      : (legacyDescription && legacyMessage && legacyRecipients.length > 0
        ? [{ description: legacyDescription, message: legacyMessage, recipients: legacyRecipients }]
        : [])

    const agentEnabled = botSettings?.aiTools?.notifyAdmin === true
      && botSettings?.aiTools?.notifyAdminOnEveryMessage !== true
      && notifyAdminRules.length > 0
    if (agentEnabled) {
      const notifyToolCfg = resolveToolProviderModel(botSettings, 'aiTriggers')

      const { weekday: notifyWeekday, dateLabel: notifyDateLabel } = formatCurrentDateForPrompt(businessTimezone)
      if (notifyToolCfg) {

        const { data: recentRows } = await supabaseAdmin
          .from('messages')
          .select('sender, content')
          .eq('conversation_id', conversationId)
          .or('is_internal_note.is.null,is_internal_note.eq.false')
          .order('created_at', { ascending: false })
          .limit(24)
        const notifyHistory: AIChatTurn[] = (recentRows || [])
          .reverse()
          .filter((m: any) => (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && m.content?.trim())
          .map((m: any) => ({ role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' as const : 'user' as const, content: m.content }))

        const notifyUserMessage = userMessage.trim()
          || (messageType && messageType !== 'Texto' ? `(El cliente envió un archivo de tipo ${messageType}, sin texto.)` : '')

        const { data: recentNotifyNotes } = await supabaseAdmin
          .from('messages')
          .select('content')
          .eq('conversation_id', conversationId)
          .eq('is_internal_note', true)
          .like('content', '📣 [Notificar Administrador]: Se avisó%')
          .gte('created_at', new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString())
          .limit(50)
        const alreadyNotifiedRuleIds = new Set((recentNotifyNotes || [])
          .map((n: any) => String(n.content || '').match(/Regla: (.+?)\.\s*$/)?.[1]?.trim())
          .filter((id: any) => id && id !== 'sin id'))
        const validNotifyRules = notifyAdminRules.filter((rule: any) =>
          String(rule?.description || '').trim() && String(rule?.message || '').trim()
          && Array.isArray(rule?.recipients) && rule.recipients.length > 0
          && !(rule?.id && alreadyNotifiedRuleIds.has(String(rule.id))))

        const notifyScreen = validNotifyRules.length > 1
          ? await screenNotifyAdminRules(withUsageLog(notifyToolCfg), notifyUserMessage, notifyHistory,
              validNotifyRules.map((rule: any) => String(rule.description).trim()), `${notifyWeekday} ${notifyDateLabel}`)
          : null
        for (const [ruleIndex, rule] of validNotifyRules.entries()) {
          const ruleDescription = String(rule?.description || '').trim()
          const ruleMessage = String(rule?.message || '').trim()
          const ruleRecipients: string[] = Array.isArray(rule?.recipients) ? rule.recipients : []
          if (!ruleDescription || !ruleMessage || ruleRecipients.length === 0) continue
          if (notifyScreen && !notifyScreen[ruleIndex]) continue
          const shouldNotify = await shouldNotifyAdmin(withUsageLog(notifyToolCfg), notifyUserMessage, notifyHistory, ruleDescription, (err) => {
            logBotError({ botId, conversationId, source: 'Notificar Administrador', error: err })
          }, `${notifyWeekday} ${notifyDateLabel}`)
          if (shouldNotify) {

            const resolvedNotifyMessage = resolveTemplates(ruleMessage, contact, userMessage, messageType, businessTimezone)
            await sendInternalNote(`📣 [Notificar Administrador]: Se avisó a ${existingAdminNames(botSettings, ruleRecipients).join(', ') || 'nadie (ningún destinatario sigue siendo administrador)'}. Regla: ${rule?.id || 'sin id'}.`)
            await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
              body: JSON.stringify({ botId, admins: ruleRecipients, message: resolvedNotifyMessage, conversationId, whatsapp: true })
            })

            if (rule?.transferToHuman) {
              await changeConversationStatus('open')
              await sendInternalNote('⏸️ [Bot Pausado] Conversación transferida a un humano por regla de Notificar Administrador.')
              const pendingTag = String(rule?.pendingTag || '').trim()
              if (pendingTag && !(contact.tags || []).includes(pendingTag)) {
                await updateContactTags([...(contact.tags || []), pendingTag])
              }
            }
          }
        }
      }
    }

    const providerRules = getActiveProviderRules(botSettings)
    const waPhoneId = botSettings?.connectedWhatsAppPhoneId
    const waToken = botSettings?.connectedWhatsAppToken
    if (providerRules.length > 0 && waPhoneId && waToken && !(contact.tags || []).includes(PROVIDER_TAG)) {
      try {
        const providerToolCfg = resolveToolProviderModel(botSettings, 'aiTriggers')
        const { data: staffRows } = await supabaseAdmin
          .from('contacts')
          .select('id, first_name, last_name, whatsapp_id, tags')
          .eq('bot_id', botId)
          .in('id', providerRules.map(r => r.contactId))
        const staffById = new Map((staffRows || [])
          .filter((st: any) => (st.tags || []).includes(PROVIDER_TAG) && st.whatsapp_id)
          .map((st: any) => [st.id, st]))
        if (providerToolCfg && staffById.size > 0) {
          const { weekday: provWeekday, dateLabel: provDateLabel } = formatCurrentDateForPrompt(businessTimezone)
          const { data: provRecentRows } = await supabaseAdmin
            .from('messages')
            .select('sender, content')
            .eq('conversation_id', conversationId)
            .or('is_internal_note.is.null,is_internal_note.eq.false')
            .order('created_at', { ascending: false })
            .limit(24)
          const provHistory: AIChatTurn[] = (provRecentRows || [])
            .reverse()
            .filter((m: any) => (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && m.content?.trim())
            .map((m: any) => ({ role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' as const : 'user' as const, content: m.content }))
          const provUserMessage = userMessage.trim()
            || (messageType && messageType !== 'Texto' ? `(El cliente envió un archivo de tipo ${messageType}, sin texto.)` : '')
          const clientName = contact.first_name || contact.email || contact.whatsapp_id || 'un cliente'
          const conversationLink = `${APP_BASE_URL}/inbox?conversation=${conversationId}&botId=${botId}`
          const render = (text: string) => resolveTemplates(fillProviderTokens(text, { clientName, link: conversationLink }), contact, userMessage, messageType, businessTimezone)

          for (const { contactId, rule } of providerRules) {
            const staff: any = staffById.get(contactId)
            if (!staff) continue
            const staffName = [staff.first_name, staff.last_name].filter(Boolean).join(' ').trim() || 'proveedor'
            const since = new Date(Date.now() - PROVIDER_CONTACT_COOLDOWN_MS).toISOString()
            const { data: recentNotice } = await supabaseAdmin
              .from('messages')
              .select('id')
              .eq('conversation_id', conversationId)
              .eq('is_internal_note', true)
              .eq('payload->>provider_contact_rule', contactId)
              .gte('created_at', since)
              .limit(1)
            if (recentNotice && recentNotice.length > 0) continue

            const shouldContact = await shouldNotifyAdmin(withUsageLog(providerToolCfg), provUserMessage, provHistory, rule.when, (err) => {
              logBotError({ botId, conversationId, source: 'Contactar proveedor', error: err })
            }, `${provWeekday} ${provDateLabel}`)
            if (!shouldContact) continue

            const phone = String(staff.whatsapp_id).replace(/\D/g, '')
            const messageText = render(rule.message || '').trim()
            const bodyParams = (rule.templateParams || []).map(pm => render(pm).trim() || clientName)
            const sendTemplate = () => sendWhatsAppTemplate({
              phoneId: waPhoneId,
              token: waToken,
              to: phone,
              templateName: String(rule.templateName),
              language: rule.templateLanguage || 'es_MX',
              bodyParams
            })

            const windowOpen = await hasOpenWhatsAppWindow(botId, phone)
            let result: { ok: boolean; error?: string; errorCode?: number } | null = null
            let mode: 'texto' | 'plantilla' | null = null
            if (windowOpen && messageText) {
              result = await sendWhatsAppText({ phoneId: waPhoneId, token: waToken, to: phone, body: messageText })
              mode = 'texto'
              if (!result.ok && result.errorCode === 131047 && rule.templateName) { result = await sendTemplate(); mode = 'plantilla' }
            } else if (rule.templateName) {
              result = await sendTemplate()
              mode = 'plantilla'
            }

            const notePayload = { provider_contact_rule: contactId }
            if (!result || !result.ok) {
              const why = !mode
                ? 'su ventana de 24 h con el bot está cerrada y no tiene plantilla configurada'
                : String(result?.error || 'error desconocido').slice(0, 200)
              await supabaseAdmin.from('messages').insert({
                conversation_id: conversationId, bot_id: botId, sender: 'bot', is_internal_note: true, payload: notePayload,
                content: `⚠️ [Contactar a ${staffName}]: Se cumplió "${rule.when.trim().slice(0, 80)}" pero NO se pudo avisarle por WhatsApp — ${why}.`
              })
              continue
            }
            await supabaseAdmin.from('messages').insert({
              conversation_id: conversationId, bot_id: botId, sender: 'bot', is_internal_note: true, payload: notePayload,
              content: `📲 [Contactar a ${staffName}]: Se le avisó por WhatsApp (${mode === 'plantilla' ? `plantilla "${rule.templateName}"` : 'mensaje de texto'}).`
            })

            try {
              const staffConversationId = await findConversationIdByPhone(botId, phone)
              if (staffConversationId && staffConversationId !== conversationId) {
                const shown = mode === 'texto' ? messageText : `[Plantilla: ${rule.templateName}]${bodyParams.length ? ` ${bodyParams.join(' · ')}` : ''}`
                await supabaseAdmin.from('messages').insert({ conversation_id: staffConversationId, bot_id: botId, sender: 'bot', content: shown })
                await supabaseAdmin.from('conversations').update({ last_message_preview: shown.slice(0, 200), last_message_at: new Date().toISOString() }).eq('id', staffConversationId)
              }
            } catch (err) {
              console.error('PROVIDER_CONTACT: Error registrando el aviso en la conversación de la persona:', err)
            }
          }
        }
      } catch (err) {
        console.error('PROVIDER_CONTACT: Error evaluando/enviando el aviso:', err)
        await logBotError({ botId, conversationId, source: 'Contactar proveedor', error: err })
      }
    }
  } catch (err) {
    console.error('NOTIFY_ADMIN_AGENT: Error evaluando/enviando el aviso:', err)
    await logBotError({ botId, conversationId, source: 'Notificar Administrador', error: err })
  }

  return outgoing
}
