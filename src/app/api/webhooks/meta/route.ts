import { handleAdminQuoteDraftReply, handleAdminPendingQuotesRequest } from '@/lib/quoteDraftWhatsApp'
import { recordGroupInboundMessage } from '@/lib/whatsappGroups'
import { lastOutboundWatermark } from '@/lib/channelDelivery'
import { saveWebhookToInbox } from '@/lib/webhookInbox'
import { isSuperAdminEmail } from '@/lib/authConfig'
import { reactSuperassistantConsultHandled } from '@/lib/adminNoticeReactions'
import { handleProductProposalReply, applyProposalCorrection, findCorrectingProposalForAdmin } from '@/lib/productProposals'
import { NextResponse, after } from 'next/server'
import { createHmac, timingSafeEqual } from 'crypto'
import { runFlowEngine, insertMessageWithRetry, logBotError, notifyAdminsOnNewLiveMessage, notifyAdminRulesWhilePaused, notifyDoubtInApiManagedConversation } from '@/lib/flowEngine'
import { deliverHeldMessages, isGreetingOrAck } from '@/lib/windowHold'
import { handleInboundForGoal } from '@/lib/assistantGoal'
import { forwardToIncomingWebhook } from '@/lib/incomingWebhook'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { HUB_SIGNATURE_HEADER, getLicencia, invalidateLicencia, registrarCanalesEnHub, verifyHubSignature } from '@/lib/licencia'
import { optimizeImageIfPossible, optimizeAvatar, extensionForContentType } from '@/lib/imageOptimize'
import { requireBotAccess } from '@/lib/internalAuth'
import { getApiKey, getProvider } from '@/lib/aiProviders'
import { whatsappIdVariants } from '@/lib/conversationImport'
import { buildQuotePreview, extractQuoteImageUrl } from '@/lib/quotePreview'
import { fetchGraphApiWithRetry, sendWhatsAppText, recordAdminInboundWhatsApp, splitWhatsAppText } from '@/lib/channelDelivery'
import { respondAsSuperassistant } from '@/lib/superassistantTools'
import { answerAdminAboutNotice } from '@/lib/adminNoticeQA'
import { HUMAN_COMM_DELAY_MS, isHumanCommReviewOn } from '@/lib/providerContactRules'
import { sendNextQueuedConsult } from '@/lib/humanCommConsult'
import { requestHumanCommReview, handleHumanCommReviewReply } from '@/lib/humanCommReview'

export const maxDuration = 300

const supabase = supabaseAdmin

const CHANNELS_CACHE_MS = 30_000
let channelsCache: { at: number; rows: any[] } | null = null
async function loadAllChannelsCached(): Promise<any[]> {
  if (channelsCache && Date.now() - channelsCache.at < CHANNELS_CACHE_MS) return channelsCache.rows
  const { data, error } = await supabase.from('channels').select('*').order('created_at', { ascending: false })

  if (error) throw new DbUnavailableError(error.message)
  const rows = data || []
  channelsCache = { at: Date.now(), rows }
  return rows
}
class DbUnavailableError extends Error {}

function isDbOutageError(err: any): boolean {
  const m = String(err?.message || err?.details || err || '')
  return /<!DOCTYPE html|\b52[0-9]\b|connection (timed out|terminated|refused|reset)|fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|timeout|socket hang up|upstream/i.test(m)
}
function invalidateChannelsCache() { channelsCache = null }

const BOT_SETTINGS_CACHE_MS = 10_000
const botSettingsCache = new Map<string, { at: number; settings: any }>()
async function botSettingsRow(botId: string | null | undefined): Promise<{ data: { settings: any } | null }> {
  if (!botId) return { data: null }
  const hit = botSettingsCache.get(botId)
  if (hit && Date.now() - hit.at < BOT_SETTINGS_CACHE_MS) return { data: { settings: hit.settings } }
  const { data } = await supabase.from('bots').select('settings').eq('id', botId).maybeSingle()
  if (!data) return { data: null }
  botSettingsCache.set(botId, { at: Date.now(), settings: data.settings })
  return { data: { settings: data.settings } }
}

async function claimAdminWamid(wamid: string | undefined | null): Promise<boolean> {
  if (!wamid) return true
  try {
    const { data, error } = await supabase.rpc('claim_admin_action', { p_key: `wa:${wamid}`, p_seconds: 86400 })
    if (error) return true
    return data === true
  } catch {
    return true
  }
}

function verifyMetaSignature(rawBody: string, signatureHeader: string | null): boolean {
  const appSecret = process.env.FACEBOOK_APP_SECRET
  if (!appSecret) {
    console.error('META_WEBHOOK: FACEBOOK_APP_SECRET no configurado — no se puede verificar la firma del webhook.')
    return false
  }
  if (!signatureHeader) return false
  const expected = 'sha256=' + createHmac('sha256', appSecret).update(rawBody).digest('hex')
  const a = Buffer.from(signatureHeader)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

type RehostedWhatsAppMedia = { ok: true; url: string; contentType: string; buffer: Buffer }
type RehostFailure = { ok: false; tooLarge: boolean; sizeBytes: number | null }
async function fetchAndRehostWhatsAppMedia(mediaId: string, pageAccessToken: string): Promise<RehostedWhatsAppMedia | RehostFailure> {
  let sizeBytes: number | null = null
  try {
    const metaRes = await fetch(`https://graph.facebook.com/v18.0/${mediaId}`, {
      headers: { Authorization: `Bearer ${pageAccessToken}` }
    })
    const meta = await metaRes.json()
    sizeBytes = Number(meta?.file_size) || null
    if (!meta.url) return { ok: false, tooLarge: false, sizeBytes }

    const fileRes = await fetch(meta.url, { headers: { Authorization: `Bearer ${pageAccessToken}` } })
    if (!fileRes.ok) return { ok: false, tooLarge: false, sizeBytes }
    const fileBuffer = await fileRes.arrayBuffer()
    const rawContentType = meta.mime_type || 'image/jpeg'
    const { buffer: optimizedBuffer, contentType } = await optimizeImageIfPossible(fileBuffer, rawContentType)
    const ext = extensionForContentType(contentType)
    const fileName = `wa-inbound-${Date.now()}-${mediaId}.${ext}`

    const { error } = await supabaseAdmin.storage.from('media').upload(fileName, optimizedBuffer, {
      contentType,
      upsert: true
    })
    if (error) {
      console.error('META_WEBHOOK: Failed to rehost inbound WhatsApp media:', error)
      const tooLarge = String((error as any)?.statusCode) === '413' || /maximum allowed size/i.test(error.message || '')
      return { ok: false, tooLarge, sizeBytes: sizeBytes || optimizedBuffer.length }
    }
    const { data: publicUrlData } = supabaseAdmin.storage.from('media').getPublicUrl(fileName)
    return publicUrlData?.publicUrl
      ? { ok: true, url: publicUrlData.publicUrl, contentType, buffer: optimizedBuffer }
      : { ok: false, tooLarge: false, sizeBytes }
  } catch (err) {
    console.error('META_WEBHOOK: Exception rehosting inbound WhatsApp media:', err)
    return { ok: false, tooLarge: false, sizeBytes }
  }
}

async function transcribeAudioWithOpenAI(buffer: Buffer, contentType: string, apiKey: string): Promise<string | null> {
  try {
    const ext = extensionForContentType(contentType)
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(buffer)], { type: contentType }), `audio.${ext}`)
    form.append('model', 'whisper-1')
    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form
    })
    if (!res.ok) {
      console.error('META_WEBHOOK: Whisper transcription failed:', res.status, await res.text())
      return null
    }
    const data = await res.json()
    const text = typeof data?.text === 'string' ? data.text.trim() : ''
    return text || null
  } catch (err) {
    console.error('META_WEBHOOK: Exception transcribing inbound audio:', err)
    return null
  }
}

const MAX_PDF_TEXT_CHARS = 6000
async function extractPdfText(buffer: Buffer): Promise<string | null> {
  try {
    const { extractText, getDocumentProxy } = await import('unpdf')
    const pdf = await getDocumentProxy(new Uint8Array(buffer))
    const { text } = await extractText(pdf, { mergePages: true })
    const trimmed = (text || '').trim()
    if (!trimmed) return null
    return trimmed.length > MAX_PDF_TEXT_CHARS
      ? trimmed.slice(0, MAX_PDF_TEXT_CHARS) + '\n[...documento truncado...]'
      : trimmed
  } catch (err) {
    console.error('META_WEBHOOK: Exception extracting PDF text:', err)
    return null
  }
}

async function reverseGeocode(latitude: number, longitude: number): Promise<string | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&accept-language=es`,
      { headers: { 'User-Agent': 'ChatbotProIA-WhatsAppBot/1.0' } }
    )
    if (!res.ok) return null
    const data = await res.json()
    const address = typeof data?.display_name === 'string' ? data.display_name.trim() : ''
    return address || null
  } catch (err) {
    console.error('META_WEBHOOK: Exception reverse-geocoding shared location:', err)
    return null
  }
}

async function rehostProfilePicture(picUrl: string, senderId: string): Promise<string | null> {
  try {
    const res = await fetch(picUrl)
    if (!res.ok) return null
    const buffer = await res.arrayBuffer()
    const rawContentType = res.headers.get('content-type') || 'image/jpeg'

    const { buffer: optimizedBuffer, contentType } = await optimizeAvatar(buffer, rawContentType)
    const ext = extensionForContentType(contentType)
    const fileName = `avatar-${senderId}.${ext}`

    const { error } = await supabaseAdmin.storage.from('media').upload(fileName, optimizedBuffer, {
      contentType,
      upsert: true
    })
    if (error) {
      console.error('META_WEBHOOK: Failed to rehost profile picture:', error)
      return null
    }
    const { data } = supabaseAdmin.storage.from('media').getPublicUrl(fileName)
    return data?.publicUrl || null
  } catch (err) {
    console.error('META_WEBHOOK: Exception rehosting profile picture:', err)
    return null
  }
}

async function rehostPublicMedia(url: string, baseName: string): Promise<string | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const buffer = await res.arrayBuffer()
    const rawContentType = res.headers.get('content-type') || 'image/jpeg'
    const { buffer: optimizedBuffer, contentType } = await optimizeImageIfPossible(buffer, rawContentType)
    const ext = extensionForContentType(contentType)

    const { error } = await supabaseAdmin.storage.from('media').upload(`${baseName}.${ext}`, optimizedBuffer, {
      contentType,
      upsert: true
    })
    if (error) {
      console.error('META_WEBHOOK: Failed to rehost media:', error)
      return null
    }
    const { data } = supabaseAdmin.storage.from('media').getPublicUrl(`${baseName}.${ext}`)
    return data?.publicUrl || null
  } catch (err) {
    console.error('META_WEBHOOK: Exception rehosting media:', err)
    return null
  }
}

const META_TYPE_LABEL: Record<string, string> = {
  image: 'Imagen',
  video: 'Vídeo',
  ig_reel: 'Vídeo',
  audio: 'Audio',
  file: 'Archivo',
  share: 'Archivo',
  story_mention: 'Imagen',
  fallback: 'Archivo'
}

const VERIFY_TOKEN = (process.env.META_WEBHOOK_VERIFY_TOKEN || '').trim()

const RESPONSE_DELAY_MS: Record<string, number> = {
  '1 segundo': 1000,
  '2 segundos': 2000,
  '3 segundos': 3000,
  '5 segundos': 5000,
  '10 segundos': 10000,
  '15 segundos': 15000,
  '20 segundos': 20000,
  '25 segundos': 25000,
  '30 segundos': 30000,
  '1 minuto': 60000,
  '2 minutos': 120000,
  '3 minutos': 180000,
  '5 minutos': 300000
}
function parseResponseDelayMs(setting: string | undefined): number {
  return RESPONSE_DELAY_MS[setting || ''] || 0
}

function usesInstagramLogin(settings: any): boolean {
  return settings?.instagramAuthMode === 'instagram_login'
}

function instagramGraphOrigin(settings: any): string {
  return usesInstagramLogin(settings) ? 'https://graph.instagram.com' : 'https://graph.facebook.com'
}

async function resolveInstagramMessageInfo(messageId: unknown, accessToken: unknown, settings?: any): Promise<any | null> {
  if (!messageId || !accessToken) return null

  const retryDelays = [0, 250, 750]
  for (const delay of retryDelays) {
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay))
    try {
      const response = await fetch(
        `${instagramGraphOrigin(settings)}/v25.0/${encodeURIComponent(String(messageId))}?fields=id,from,to,message`,
        { headers: { Authorization: `Bearer ${String(accessToken)}` } }
      )
      if (!response.ok) continue
      const messageInfo = await response.json()
      if (messageInfo?.from?.id) return messageInfo
    } catch {
      // Continue with the next short retry.
    }
  }
  return null
}

function instagramMessageParticipantIds(messageInfo: any): string[] {
  return [
    messageInfo?.from?.id,
    ...(Array.isArray(messageInfo?.to?.data) ? messageInfo.to.data.map((participant: any) => participant?.id) : [])
  ].filter(Boolean).map(String)
}

async function ensureWhatsappWebhookSubscription(wabaId: unknown, accessToken: unknown, phoneNumberId?: unknown): Promise<void> {
  const normalizedWabaId = String(wabaId || '').trim()
  const normalizedToken = String(accessToken || '').trim()
  if (!normalizedWabaId || !normalizedToken) {
    throw new Error('WhatsApp no tiene WABA ID o token para suscribir el webhook.')
  }

  const response = await fetch(
    `https://graph.facebook.com/v25.0/${encodeURIComponent(normalizedWabaId)}/subscribed_apps`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${normalizedToken}` },
      cache: 'no-store'
    }
  )
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload?.success !== true) {
    throw new Error(payload?.error?.message || 'Meta no aceptó la suscripción del webhook de WhatsApp.')
  }

  try {
    const subsCheck = await fetch(
      `https://graph.facebook.com/v25.0/${encodeURIComponent(normalizedWabaId)}/subscribed_apps`,
      { headers: { Authorization: `Bearer ${normalizedToken}` }, cache: 'no-store' }
    )
    const subsData = await subsCheck.json().catch(() => ({}))
    console.log('META_WEBHOOK: [diag] subscribed_apps tras suscribir:', JSON.stringify(subsData))
  } catch (diagErr) {
    console.error('META_WEBHOOK: [diag] Error consultando subscribed_apps:', diagErr)
  }

  const normalizedPhoneId = String(phoneNumberId || '').trim()
  if (normalizedPhoneId) {
    try {
      const phoneCheck = await fetch(
        `https://graph.facebook.com/v25.0/${encodeURIComponent(normalizedPhoneId)}?fields=display_phone_number,verified_name,code_verification_status,quality_rating,platform_type,status,throughput`,
        { headers: { Authorization: `Bearer ${normalizedToken}` }, cache: 'no-store' }
      )
      const phoneData = await phoneCheck.json().catch(() => ({}))
      console.log('META_WEBHOOK: [diag] Estado del número en Meta:', JSON.stringify(phoneData))
    } catch (diagErr) {
      console.error('META_WEBHOOK: [diag] Error consultando el número:', diagErr)
    }
  }
}

async function findOutboundMessageForWhatsappStatus(status: any, channel: any): Promise<any | null> {
  const metaMessageId = String(status?.id || '')
  const retryDelays = [0, 350, 900]

  for (const delay of retryDelays) {
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay))
    if (metaMessageId) {
      const { data } = await supabaseAdmin
        .from('messages')
        .select('id, conversation_id, payload, content, created_at, status, external_id, error_message')
        .eq('payload->>meta_message_id', metaMessageId)
        .limit(1)
        .maybeSingle()
      if (data) return data

      const { data: byExternal } = await supabaseAdmin
        .from('messages')
        .select('id, conversation_id, payload, content, created_at, status, external_id, error_message')
        .eq('external_id', metaMessageId)
        .limit(1)
        .maybeSingle()
      if (byExternal) return byExternal
    }
  }

  const recipientId = String(status?.recipient_id || '').replace(/\D/g, '')
  if (!recipientId || !channel?.bot_id) return null
  const { data: contact } = await supabaseAdmin
    .from('contacts')
    .select('id')
    .eq('bot_id', channel.bot_id)
    .eq('whatsapp_id', recipientId)
    .limit(1)
    .maybeSingle()
  if (!contact) return null

  const { data: conversation } = await supabaseAdmin
    .from('conversations')
    .select('id')
    .eq('contact_id', contact.id)
    .eq('channel_id', channel.id)
    .order('last_message_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!conversation) return null

  const statusTimestamp = Number(status?.timestamp || 0) * 1000
  const earliest = new Date((statusTimestamp || Date.now()) - 10 * 60 * 1000).toISOString()
  const { data: recentMessages } = await supabaseAdmin
    .from('messages')
    .select('id, conversation_id, payload, content, created_at, status, external_id, error_message')
    .eq('conversation_id', conversation.id)
    .eq('sender', 'operator')
    .gte('created_at', earliest)
    .order('created_at', { ascending: false })
    .limit(10)

  return (recentMessages || []).find(message => message.payload?.whatsapp_template) || recentMessages?.[0] || null
}

async function processWhatsappDeliveryStatuses(statuses: any[], channel: any): Promise<void> {
  for (const status of statuses) {
    const deliveryStatus = String(status?.status || 'unknown')
    const firstError = Array.isArray(status?.errors) ? status.errors[0] : null
    const errorDetails = firstError?.error_data?.details || firstError?.message || firstError?.title || ''
    const message = await findOutboundMessageForWhatsappStatus(status, channel)

    console.log('META_WEBHOOK: WhatsApp delivery status.', {
      channelId: channel?.id || null,
      botId: channel?.bot_id || null,
      status: deliveryStatus,
      errorCode: firstError?.code || null,
      errorTitle: firstError?.title || null,
      matchedMessage: Boolean(message)
    })

    if (!message) continue
    const deliveryPayload = {
      ...(message.payload || {}),
      meta_message_id: String(status?.id || message.payload?.meta_message_id || ''),
      delivery_status: deliveryStatus,
      delivery_updated_at: status?.timestamp
        ? new Date(Number(status.timestamp) * 1000).toISOString()
        : new Date().toISOString(),
      ...(firstError
        ? {
            delivery_error: {
              code: firstError.code || null,
              title: firstError.title || 'WhatsApp no pudo entregar el mensaje',
              message: firstError.message || '',
              details: errorDetails
            }
          }
        : {})
    }
    await supabaseAdmin
      .from('messages')
      .update({
        payload: deliveryPayload,
        status: deliveryStatus,
        external_id: String(status?.id || message.external_id || ''),
        error_message: firstError ? (errorDetails || firstError?.title || 'Meta rechazó la entrega.') : null
      })
      .eq('id', message.id)

    if (deliveryStatus === 'failed') {
      const readableReason = errorDetails || firstError?.title || 'Meta rechazó la entrega al destinatario.'

      const adminNoticePhone = message.payload?.superasistente_admin_phone || message.payload?.quote_draft_admin_phone || null
      const marketingHint = String(firstError?.code) === '131049'
        ? ' Meta limita cuántas plantillas de categoría MARKETING recibe cada persona — elige una plantilla de categoría UTILITY en Súper Asistente → Plantillas de WhatsApp.'
        : ''
      const noteContent = adminNoticePhone
        ? `⚠️ El aviso por WhatsApp al administrador (${adminNoticePhone}) no se entregó. ${readableReason}${firstError?.code ? ` (código ${firstError.code})` : ''}.${marketingHint}`
        : `⚠️ WhatsApp no entregó ${message.payload?.whatsapp_template ? 'la plantilla' : 'el mensaje'}. ${readableReason}${firstError?.code ? ` (código ${firstError.code})` : ''}`
      const { data: duplicateNote } = await supabaseAdmin
        .from('messages')
        .select('id')
        .eq('conversation_id', message.conversation_id)
        .eq('is_internal_note', true)
        .eq('payload->>delivery_event_id', String(status?.id || ''))
        .limit(1)
        .maybeSingle()

      if (!duplicateNote) {
        await supabaseAdmin.from('messages').insert({
          conversation_id: message.conversation_id,
          bot_id: channel?.bot_id || null,
          sender: 'bot',
          content: noteContent,
          is_internal_note: true,
          payload: {
            delivery_event_id: String(status?.id || ''),
            delivery_status: 'failed',
            delivery_error: deliveryPayload.delivery_error
          }
        })
      }
      if (!adminNoticePhone) await supabaseAdmin
        .from('conversations')
        .update({
          last_message_preview: '⚠️ Plantilla no entregada por WhatsApp',
          last_message_at: new Date().toISOString()
        })
        .eq('id', message.conversation_id)
    }
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)

  const mode = searchParams.get('hub.mode')
  const token = searchParams.get('hub.verify_token')
  const challenge = searchParams.get('hub.challenge')

  if (mode && token) {
    if (mode === 'subscribe' && VERIFY_TOKEN && token === VERIFY_TOKEN) {
      console.log('META_WEBHOOK: Verification successful.')
      return new Response(challenge, {
        status: 200,
        headers: { 'Content-Type': 'text/plain' }
      })
    } else {
      console.warn('META_WEBHOOK: Verification failed. Token mismatch.')
      return new Response('Verification failed', { status: 403 })
    }
  }

  return new Response('Missing mode or token', { status: 400 })
}

export async function POST(request: Request) {

  let dbUnavailable = false
  try {
    const rawBody = await request.text()
    let body: any = {}
    try { body = JSON.parse(rawBody) } catch { body = {} }
    const { searchParams } = new URL(request.url)
    const action = searchParams.get('action') || (body && body.action)

    if (action !== 'configure') {
      // Mensajes reenviados por ChatbotProIA (licencia): llegan firmados con la firma de esta instalación.
      // Ver src/lib/licencia.ts.
      const hubSignature = request.headers.get(HUB_SIGNATURE_HEADER)
      if (hubSignature) {
        let licencia = await getLicencia()
        if (!licencia || !verifyHubSignature(rawBody, hubSignature, licencia.install_secret)) {
          // La licencia pudo activarse o cambiar hace segundos en otra instancia: se relee sin caché una vez.
          invalidateLicencia()
          licencia = await getLicencia()
        }
        if (!licencia || !verifyHubSignature(rawBody, hubSignature, licencia.install_secret)) {
          console.warn('META_WEBHOOK: reenvío de ChatbotProIA con firma no válida; se descarta.')
          return NextResponse.json({ error: 'Firma no válida.' }, { status: 401 })
        }
      } else {
        const signatureHeader = request.headers.get('x-hub-signature-256')
        if (!verifyMetaSignature(rawBody, signatureHeader)) {
          console.warn('META_WEBHOOK: Firma ausente o no coincide (normal para numeros conectados manualmente con su propia App de Meta) - procesando de todas formas.')
        }
      }
    }

    if (action === 'configure') {
      console.log('META_WEBHOOK: Received configuration sync.', {
        botId: String(body?.botId || ''),
        hasInstagram: Boolean(body?.settings?.connectedInstagramId),
        hasMessenger: Boolean(body?.settings?.connectedFacebookPageId),
        hasWhatsApp: Boolean(body?.settings?.connectedWhatsAppPhoneId)
      })
    } else {
      console.log('META_WEBHOOK: Received event payload.', {
        object: body?.object,
        entries: Array.isArray(body?.entry) ? body.entry.length : 0
      })
    }

    if (action === 'configure') {
      const botId = body.botId
      const authError = await requireBotAccess(request, botId)
      if (authError) return authError
      const credentials = body.settings || {}

      const pageId = credentials.connectedFacebookPageId
      const pageName = credentials.connectedFacebookPageName

      const waPhoneId = credentials.connectedWhatsAppPhoneId
      const waPhoneNum = credentials.connectedWhatsAppPhoneNumber

      const igId = credentials.connectedInstagramId
      const igName = credentials.connectedInstagramProfileName
      const igPageId = credentials.connectedInstagramPageId || credentials.connectedFacebookPageId

      try {
        let savedAny = false

        if (credentials.connectedFacebookPageName === null) {
          const { error } = await supabase
            .from('channels')
            .delete()
            .eq('type', 'facebook')
            .eq('bot_id', botId)
          if (error) throw error
          savedAny = true
        } else if (pageId && pageName) {
          const fbCredentials = {
            connectedFacebookPageName: credentials.connectedFacebookPageName,
            connectedFacebookPageId: credentials.connectedFacebookPageId,
            connectedFacebookPageToken: credentials.connectedFacebookPageToken,
            page_id: pageId
          }
          const { data: existing } = await supabase
            .from('channels')
            .select('*')
            .eq('type', 'facebook')
            .eq('bot_id', botId)

          const matching = existing?.find(ch =>
            String(ch.credentials?.page_id) === String(pageId) ||
            String(ch.credentials?.connectedFacebookPageId) === String(pageId)
          )

          if (matching) {
            const { error } = await supabase
              .from('channels')
              .update({
                credentials: {
                  ...matching.credentials,
                  ...fbCredentials
                }
              })
              .eq('id', matching.id)
            if (error) throw error
          } else {
            const { error } = await supabase
              .from('channels')
              .insert({
                type: 'facebook',
                name: pageName,
                credentials: fbCredentials,
                bot_id: botId
              })
            if (error) throw error
          }
          savedAny = true
        }

        if (credentials.connectedWhatsAppPhoneNumber === null) {

          const { data: waRows, error: waRowsError } = await supabase
            .from('channels')
            .select('id, credentials')
            .eq('type', 'whatsapp')
            .eq('bot_id', botId)
          if (waRowsError) throw waRowsError
          for (const row of waRows || []) {
            const { error } = await supabase
              .from('channels')
              .update({
                status: 'inactive',
                credentials: {
                  ...(row.credentials || {}),
                  connectedWhatsAppToken: '',
                  connectedWhatsAppPhoneId: '',
                  connectedWhatsAppWabaId: ''
                }
              })
              .eq('id', row.id)
            if (error) throw error
          }
          savedAny = true
        } else if (waPhoneId && waPhoneNum) {
          const waCredentials = {
            connectedWhatsAppPhoneNumber: credentials.connectedWhatsAppPhoneNumber,
            connectedWhatsAppPhoneId: credentials.connectedWhatsAppPhoneId,
            connectedWhatsAppWabaId: credentials.connectedWhatsAppWabaId,
            connectedWhatsAppToken: credentials.connectedWhatsAppToken
          }
          const { data: existing } = await supabase
            .from('channels')
            .select('*')
            .eq('type', 'whatsapp')
            .eq('bot_id', botId)

          const matching = existing?.find(ch =>
            String(ch.credentials?.connectedWhatsAppPhoneId) === String(waPhoneId)
          ) || existing?.[0]

          let whatsappChannelId: string | null = null
          if (matching) {
            const { error } = await supabase
              .from('channels')
              .update({
                status: 'active',
                credentials: {
                  ...matching.credentials,
                  ...waCredentials
                }
              })
              .eq('id', matching.id)
            if (error) throw error
            whatsappChannelId = matching.id
          } else {
            const { data: inserted, error } = await supabase
              .from('channels')
              .insert({
                type: 'whatsapp',
                name: waPhoneNum,
                credentials: waCredentials,
                bot_id: botId
              })
              .select('id')
              .single()
            if (error) throw error
            whatsappChannelId = inserted?.id || null
          }

          if (whatsappChannelId) {
            const { data: orphaned } = await supabase
              .from('conversations')
              .select('id, contact_id')
              .eq('bot_id', botId)
              .is('channel_id', null)
            if (orphaned && orphaned.length > 0) {
              const { data: waContacts } = await supabase
                .from('contacts')
                .select('id')
                .in('id', orphaned.map(o => o.contact_id))
                .not('whatsapp_id', 'is', null)
              const waContactIds = new Set((waContacts || []).map(c => c.id))
              const toFix = orphaned.filter(o => waContactIds.has(o.contact_id)).map(o => o.id)
              if (toFix.length > 0) {
                await supabase.from('conversations').update({ channel_id: whatsappChannelId }).in('id', toFix)
              }
            }
          }

          await ensureWhatsappWebhookSubscription(
            credentials.connectedWhatsAppWabaId,
            credentials.connectedWhatsAppToken,
            credentials.connectedWhatsAppPhoneId
          )
          savedAny = true
        }

        if (credentials.connectedInstagramProfileName === null) {
          const { error } = await supabase
            .from('channels')
            .delete()
            .eq('type', 'instagram')
            .eq('bot_id', botId)
          if (error) throw error
          savedAny = true
        } else if (igId && igName) {
          const igCredentials = {
            connectedInstagramProfileName: credentials.connectedInstagramProfileName,
            connectedInstagramUsername: credentials.connectedInstagramUsername,
            connectedInstagramProfilePicture: credentials.connectedInstagramProfilePicture,
            connectedInstagramId: credentials.connectedInstagramId,
            connectedInstagramPageId: igPageId,
            connectedInstagramToken: credentials.connectedInstagramToken,
            instagramAuthMode: credentials.instagramAuthMode,
            instagramTokenExpiresAt: credentials.instagramTokenExpiresAt
          }
          const { data: existing } = await supabase
            .from('channels')
            .select('*')
            .eq('type', 'instagram')
            .eq('bot_id', botId)

          const matching = existing?.find(ch =>
            String(ch.credentials?.connectedInstagramId) === String(igId)
          ) || existing?.[0]

          if (matching) {
            const { error } = await supabase
              .from('channels')
              .update({
                name: igName,
                credentials: {
                  ...matching.credentials,
                  ...igCredentials
                }
              })
              .eq('id', matching.id)
            if (error) throw error
            const duplicateIds = (existing || [])
              .filter(ch => ch.id !== matching.id)
              .map(ch => ch.id)
            if (duplicateIds.length > 0) {
              const { error: duplicateDeleteError } = await supabase
                .from('channels')
                .delete()
                .in('id', duplicateIds)
              if (duplicateDeleteError) throw duplicateDeleteError
            }
          } else {
            const { error } = await supabase
              .from('channels')
              .insert({
                type: 'instagram',
                name: igName,
                credentials: igCredentials,
                bot_id: botId
              })
            if (error) throw error
          }
          savedAny = true
        }

        invalidateChannelsCache()
        botSettingsCache.delete(String(botId))
        console.log('META_WEBHOOK: Successfully processed config sync for bot:', botId)
        // Con licencia: registra en ChatbotProIA los canales guardados para que le reenvíe sus mensajes.
        after(() => registrarCanalesEnHub(credentials))
        return NextResponse.json({ status: 'success', configured: savedAny }, { status: 200 })
      } catch (err) {
        console.error('META_WEBHOOK: Error saving config to Supabase:', err)
        return NextResponse.json({ error: 'Database save error' }, { status: 500 })
      }
    }

    if (body.object === 'page' || body.object === 'instagram' || body.object === 'whatsapp_business_account') {
      const isInstagram = body.object === 'instagram'
      const isWhatsApp = body.object === 'whatsapp_business_account'
      for (const entry of (body.entry || [])) {
        const entryId = entry.id
        const whatsappChanges = isWhatsApp ? (entry.changes || []) : []
        const whatsappPhoneNumberId = whatsappChanges
          .map((change: any) => change?.value?.metadata?.phone_number_id)
          .find(Boolean)
        const whatsappStatuses = whatsappChanges.flatMap((change: any) =>
          Array.isArray(change?.value?.statuses) ? change.value.statuses : []
        )

        if (isWhatsApp) {
          entry.messaging = []
          for (const change of (entry.changes || [])) {
            if (change.field === 'messages' && change.value) {
              const val = change.value
              const contacts = val.contacts || []
              const messages = val.messages || []

              for (const msg of messages) {

                if (msg?.group_id) continue

                const reactionEmoji = msg.type === 'reaction' ? (msg.reaction?.emoji || '👍') : ''

                const sharedContactsText = msg.type === 'contacts' && Array.isArray(msg.contacts)
                  ? msg.contacts.map((c: any) => {
                      const name = String(c?.name?.formatted_name || [c?.name?.first_name, c?.name?.last_name].filter(Boolean).join(' ') || '').trim()
                      const phones = (Array.isArray(c?.phones) ? c.phones : []).map((ph: any) => String(ph?.phone || ph?.wa_id || '').trim()).filter(Boolean).join(', ')
                      return [name, phones].filter(Boolean).join(' — ')
                    }).filter(Boolean).join('\n')
                  : ''
                const bodyText = msg.text?.body || msg.interactive?.button_reply?.title || msg.button?.text || reactionEmoji || (sharedContactsText ? `📇 Contacto compartido:\n${sharedContactsText}` : '')

                const WA_TYPE_TO_LABEL: Record<string, string> = {
                  text: 'Texto', image: 'Imagen', video: 'Vídeo', audio: 'Audio',
                  voice: 'Audio', document: 'Archivo', location: 'Ubicación', sticker: 'Imagen',
                  reaction: 'Reacción'
                }
                const waMessageType = WA_TYPE_TO_LABEL[msg.type as string] || 'Texto'
                const caption = msg.image?.caption || msg.video?.caption || msg.document?.caption || ''

                if (bodyText || caption || (msg.type && msg.type !== 'text')) {
                  const contactProfile = contacts.find((c: any) => c.wa_id === msg.from)
                  const senderName = contactProfile?.profile?.name || 'Usuario WhatsApp'
                  entry.messaging.push({
                    sender: { id: msg.from },
                    recipient: { id: val.metadata?.phone_number_id },
                    message: { text: bodyText || caption },
                    _wa_profile_name: senderName,
                    _wa_phone_number_id: val.metadata?.phone_number_id,
                    _wa_message_type: waMessageType,

                    _wa_template_button: msg.type === 'button',

                    _wa_media_id: msg.image?.id || msg.video?.id || msg.audio?.id || msg.document?.id || msg.sticker?.id || null,
                    _wa_document_filename: msg.document?.filename || null,

                    _wa_location: msg.location ? {
                      latitude: msg.location.latitude,
                      longitude: msg.location.longitude,
                      name: msg.location.name || null,
                      address: msg.location.address || null
                    } : null,

                    _wa_message_id: msg.id || null,

                    _wa_context_id: msg.context?.id || null,

                    _wa_button_id: msg.interactive?.button_reply?.id || msg.button?.payload || null
                  })
                }
              }
            }
          }
        }

        let settings: any = null
        let channelId: string | null = null
        let channelBotId: string | null = null
        let resolvedChannel: any = null
        try {
          const allChannels = await loadAllChannelsCached()

          const allChannelsList = allChannels || []
          const instagramChannels = allChannelsList.filter(ch => ch.type === 'instagram')

          const recipientOrSenderIds = Array.from(new Set(
            (entry.messaging || [])
              .flatMap((event: any) => [event?.recipient?.id, event?.sender?.id])
              .filter(Boolean)
              .map(String)
          ))

          const matchingInstagramChannel = instagramChannels.some(ch => {
            const c = ch.credentials || {}
            return [c.connectedInstagramId, c.webhookInstagramId, c.connectedInstagramPageId]
              .filter(Boolean)
              .map(String)
              .some(id => id === String(entryId) || recipientOrSenderIds.includes(id))
          })
          const hasCompetingFacebookChannel = body.object === 'page' && allChannelsList.some(ch =>
            ch.type === 'facebook' &&
            [ch.credentials?.page_id, ch.credentials?.connectedFacebookPageId]
              .filter(Boolean)
              .map(String)
              .includes(String(entryId))
          )
          let isInstagram = body.object === 'instagram' || (matchingInstagramChannel && !hasCompetingFacebookChannel)

          const channels = allChannelsList.filter(ch => ch.type === (isInstagram ? 'instagram' : (isWhatsApp ? 'whatsapp' : 'facebook')))

          let matchingChannel: any = null

          if (isInstagram) {
            const matchingById = (identifier: unknown) => instagramChannels.filter(ch =>
              String(ch.credentials?.connectedInstagramId || '') === String(identifier || '') ||
              String(ch.credentials?.webhookInstagramId || '') === String(identifier || '') ||
              String(ch.credentials?.connectedInstagramPageId || '') === String(identifier || '')
            )

            const entryMatches = matchingById(entryId)
            const recipientIds = Array.from(new Set(
              (entry.messaging || [])
                .map((event: any) => event?.recipient?.id)
                .filter(Boolean)
                .map(String)
            ))
            const recipientMatches = entryMatches.length === 0
              ? instagramChannels.filter(ch => recipientIds.some(identifier =>
                  String(ch.credentials?.connectedInstagramId || '') === identifier ||
                  String(ch.credentials?.webhookInstagramId || '') === identifier ||
                  String(ch.credentials?.connectedInstagramPageId || '') === identifier
                ))
              : []

            const exactMatches = entryMatches.length > 0 ? entryMatches : recipientMatches
            if (exactMatches.length === 1) {
              matchingChannel = exactMatches[0]
            } else if (exactMatches.length > 1) {
              console.error('META_WEBHOOK: INSTAGRAM_CHANNEL_AMBIGUOUS', {
                entryId: String(entryId),
                channelIds: exactMatches.map(ch => ch.id)
              })
            } else {
              const sampleEvent = (entry.messaging || []).find((event: any) => event?.message?.mid)
              const verifiedMatches = sampleEvent
                ? (await Promise.all(instagramChannels.map(async ch => {
                    const messageInfo = await resolveInstagramMessageInfo(
                      sampleEvent.message.mid,
                      ch.credentials?.connectedInstagramToken || ch.credentials?.connectedFacebookPageToken,
                      ch.credentials
                    )
                    const participantIds = instagramMessageParticipantIds(messageInfo)
                    return participantIds.includes(String(ch.credentials?.connectedInstagramId || ''))
                      ? { channel: ch, messageInfo }
                      : null
                  }))).filter(Boolean) as Array<{ channel: any; messageInfo: any }>
                : []

              if (verifiedMatches.length === 1) {
                const verified = verifiedMatches[0]
                const learnedCredentials = {
                  ...(verified.channel.credentials || {}),
                  webhookInstagramId: String(entryId)
                }
                const { error: learnError } = await supabase
                  .from('channels')
                  .update({ credentials: learnedCredentials })
                  .eq('id', verified.channel.id)

                if (learnError) {
                  console.error('META_WEBHOOK: Could not persist verified Instagram webhook ID.', {
                    channelId: verified.channel.id,
                    error: learnError.message
                  })
                } else {
                  matchingChannel = { ...verified.channel, credentials: learnedCredentials }
                  sampleEvent._instagram_message_info = verified.messageInfo
                  console.log('META_WEBHOOK: Learned Instagram webhook ID from verified message participants.', {
                    entryId: String(entryId),
                    channelId: verified.channel.id
                  })
                }
              } else {
                console.error(
                  verifiedMatches.length > 1
                    ? 'META_WEBHOOK: INSTAGRAM_CHANNEL_AMBIGUOUS'
                    : 'META_WEBHOOK: INSTAGRAM_CHANNEL_UNRESOLVED',
                  {
                    entryId: String(entryId),
                    verifiedChannelIds: verifiedMatches.map(match => match.channel.id)
                  }
                )
              }
            }
          } else {
            matchingChannel = channels?.find(ch =>
              isWhatsApp
                ? (Boolean(whatsappPhoneNumberId || entry.messaging?.[0]?._wa_phone_number_id) &&
                    String(ch.credentials?.connectedWhatsAppPhoneId || '') === String(whatsappPhoneNumberId || entry.messaging?.[0]?._wa_phone_number_id)) ||
                  (Boolean(entryId) && String(ch.credentials?.connectedWhatsAppWabaId || ch.credentials?.whatsapp_waba_id || '') === String(entryId))
                : String(ch.credentials?.page_id) === String(entryId) || String(ch.credentials?.connectedFacebookPageId) === String(entryId)
            )
          }
          if (matchingChannel) {
            resolvedChannel = matchingChannel
            settings = matchingChannel.credentials
            channelId = matchingChannel.id
            channelBotId = matchingChannel.bot_id || null
          }
        } catch (e) {
          console.error('Error fetching settings from Supabase:', e)
          if (e instanceof DbUnavailableError) dbUnavailable = true
        }

        if (isWhatsApp && resolvedChannel && channelBotId) {
          for (const change of whatsappChanges) {
            if (change?.field !== 'messages') continue
            const groupMsgs: any[] = (Array.isArray(change?.value?.messages) ? change.value.messages : []).filter((m: any) => m?.group_id)
            for (const gm of groupMsgs) {
              try {
                const creds = resolvedChannel.credentials?.connectedWhatsAppPhoneId && resolvedChannel.credentials?.connectedWhatsAppToken
                  ? { phoneId: String(resolvedChannel.credentials.connectedWhatsAppPhoneId), token: String(resolvedChannel.credentials.connectedWhatsAppToken) }
                  : null
                await recordGroupInboundMessage({ botId: channelBotId, channelId, creds, msg: gm, contacts: change.value.contacts || [] })
              } catch (err) {
                console.error('META_WEBHOOK: Error guardando mensaje de grupo de WhatsApp:', err)
              }
            }
          }
        }

        if (isWhatsApp && resolvedChannel && channelBotId) {
          const echoChanges = whatsappChanges.filter((change: any) => change.field === 'smb_message_echoes')
          for (const change of echoChanges) {
            const echoes: any[] = Array.isArray(change?.value?.message_echoes) ? change.value.message_echoes : []
            for (const echo of echoes) {
              try {
                const toDigits = String(echo?.to || '').replace(/\D/g, '')
                const wamid = echo?.id ? String(echo.id) : null
                if (!toDigits || !wamid) continue

                const { data: existingMsg } = await supabase
                  .from('messages')
                  .select('id')
                  .eq('external_id', wamid)
                  .maybeSingle()
                if (existingMsg) continue

                const { data: contactMatches } = await supabase
                  .from('contacts')
                  .select('id')
                  .eq('bot_id', channelBotId)
                  .in('whatsapp_id', whatsappIdVariants(toDigits))
                  .limit(1)
                const echoContact = contactMatches?.[0]
                if (!echoContact) {
                  console.warn('META_WEBHOOK: smb_message_echoes sin contacto existente, se ignora.', { to: toDigits, channelId })
                  continue
                }

                const { data: echoConv } = await supabase
                  .from('conversations')
                  .select('id, status')
                  .eq('contact_id', echoContact.id)
                  .eq('bot_id', channelBotId)
                  .eq('channel_id', channelId)
                  .order('updated_at', { ascending: false })
                  .limit(1)
                  .maybeSingle()
                if (!echoConv) {
                  console.warn('META_WEBHOOK: smb_message_echoes sin conversación existente, se ignora.', { to: toDigits, channelId })
                  continue
                }

                const echoType = String(echo?.type || 'text')
                const ECHO_TYPE_TO_LABEL: Record<string, string> = {
                  text: 'Texto', image: 'Imagen', video: 'Vídeo', audio: 'Audio', document: 'Archivo', sticker: 'Imagen'
                }
                const echoText = echo?.text?.body || echo?.[echoType]?.caption || ''
                const echoContent = echoText || `[${ECHO_TYPE_TO_LABEL[echoType] || 'Mensaje'} enviado desde el teléfono]`
                const echoCreatedAt = echo?.timestamp ? new Date(Number(echo.timestamp) * 1000).toISOString() : new Date().toISOString()

                await supabase.from('messages').insert({
                  conversation_id: echoConv.id,
                  bot_id: channelBotId,
                  sender: 'operator',
                  content: echoContent,
                  external_id: wamid,
                  payload: { source: 'whatsapp_app_echo' },
                  created_at: echoCreatedAt
                })
                await supabase.from('conversations').update({
                  last_message_preview: echoContent,
                  last_message_at: echoCreatedAt
                }).eq('id', echoConv.id)

                if (echoConv.status === 'bot' && echoType !== 'reaction') {
                  const { data: echoBot } = await botSettingsRow(channelBotId)
                  if (echoBot?.settings?.aiTools?.pauseBotOnPhoneReply === true) {
                    await supabase.from('conversations').update({ status: 'open', followup_next_at: null }).eq('id', echoConv.id).eq('status', 'bot')
                    await supabase.from('messages').insert({
                      conversation_id: echoConv.id,
                      bot_id: channelBotId,
                      sender: 'bot',
                      is_internal_note: true,
                      content: '⏸️ [Bot Pausado] Conversación en espera de agente. (Un asesor respondió desde el teléfono)'
                    })
                  }
                }
              } catch (echoErr) {
                console.error('META_WEBHOOK: Error procesando smb_message_echoes:', echoErr)
              }
            }
          }
        }

        if (isWhatsApp && whatsappStatuses.length > 0 && resolvedChannel) {
          await processWhatsappDeliveryStatuses(whatsappStatuses, resolvedChannel)

          if ((entry.messaging || []).length === 0) continue
        }

        const pageAccessToken = isInstagram
          ? (settings?.connectedInstagramToken || settings?.connectedFacebookPageToken)
          : isWhatsApp
            ? settings?.connectedWhatsAppToken
            : settings?.connectedFacebookPageToken

        if (!settings || !pageAccessToken) {
          console.warn(`META_WEBHOOK: No access token found for entry ID: ${entryId}`)
          continue
        }

        if (!channelBotId) {
          console.error('META_WEBHOOK: No owning bot found for this channel; refusing unsafe fallback.', {
            entryId: String(entryId),
            channelId,
            isInstagram,
            isWhatsApp
          })
          continue
        }

        const activeBotId: string = channelBotId

        const entryMessagingList = entry.messaging || []
        for (let messagingEventIndex = 0; messagingEventIndex < entryMessagingList.length; messagingEventIndex++) {
          const messagingEvent = entryMessagingList[messagingEventIndex]

          if (!isInstagram && messagingEvent.message?.is_echo) continue

          if (!messagingEvent.message) continue

          if (isWhatsApp && messagingEvent._wa_message_id) {
            const { data: alreadyProcessed } = await supabase
              .from('messages')
              .select('id')
              .eq('external_id', messagingEvent._wa_message_id)
              .eq('sender', 'contact')
              .maybeSingle()
            if (alreadyProcessed) {
              console.log('META_WEBHOOK: Ignoring redelivered WhatsApp message', messagingEvent._wa_message_id)
              continue
            }
          }

          let rawSenderId = messagingEvent.sender?.id
          let senderId = rawSenderId
          let instagramMessageProfile: any = null
          const messageText = messagingEvent.message?.text
          const metaAttachments: any[] = (!isWhatsApp && Array.isArray(messagingEvent.message?.attachments))
            ? messagingEvent.message.attachments
            : []

          if (isWhatsApp && !messagingEvent._wa_context_id && senderId && messageText) {
            try {
              const correctingId = await findCorrectingProposalForAdmin(activeBotId, String(senderId))
              if (correctingId) {
                if (!(await claimAdminWamid(messagingEvent._wa_message_id))) continue
                const { data: ppBot } = await botSettingsRow(activeBotId)
                const ppSettings = ppBot?.settings || {}
                const ppAdmins: any[] = Array.isArray(ppSettings.admins) ? ppSettings.admins : []
                const ppAdminName = ppAdmins.find((a: any) => whatsappIdVariants(String(a.phone || '').replace(/\D/g, '')).some(v => whatsappIdVariants(String(senderId)).includes(v)))?.name
                await recordAdminInboundWhatsApp({ botId: activeBotId, settings: ppSettings, adminName: ppAdminName, phone: String(senderId), text: String(messageText) })
                const ppReply = await applyProposalCorrection({ botId: activeBotId, settings: ppSettings, proposalId: correctingId, text: String(messageText), adminName: String(ppAdminName || 'Asesor') })
                if (ppReply) {
                  const phoneId = settings?.connectedWhatsAppPhoneId || messagingEvent._wa_phone_number_id
                  if (phoneId && pageAccessToken) await sendWhatsAppText({ phoneId, token: pageAccessToken, to: String(senderId), body: ppReply })
                }
                continue
              }
            } catch (err) {
              console.error('META_WEBHOOK: Error aplicando la corrección de una propuesta de producto:', err)
              await logBotError({ botId: activeBotId, source: 'Propuestas de producto', error: err })
            }
          }

          if (isWhatsApp && !messagingEvent._wa_context_id && senderId && messageText) {
            try {
              const { data: pqBot } = await botSettingsRow(activeBotId)
              const pqSettings = pqBot?.settings || {}
              const pqReply = await handleAdminPendingQuotesRequest({ botId: activeBotId, settings: pqSettings, senderPhone: String(senderId), text: String(messageText) })
              if (pqReply !== false) {
                const pqAdmins: any[] = Array.isArray(pqSettings.admins) ? pqSettings.admins : []
                await recordAdminInboundWhatsApp({
                  botId: activeBotId,
                  settings: pqSettings,
                  adminName: pqAdmins.find((a: any) => whatsappIdVariants(String(a.phone || '').replace(/\D/g, '')).some(v => whatsappIdVariants(String(senderId)).includes(v)))?.name,
                  phone: String(senderId),
                  text: String(messageText)
                })
                if (pqReply) {
                  const phoneId = settings?.connectedWhatsAppPhoneId || messagingEvent._wa_phone_number_id
                  if (phoneId && pageAccessToken) await sendWhatsAppText({ phoneId, token: pageAccessToken, to: String(senderId), body: pqReply })
                }
                continue
              }
            } catch (err) {
              console.error('META_WEBHOOK: Error mandando las cotizaciones pendientes al asesor:', err)
              await logBotError({ botId: activeBotId, source: 'Cotizador por WhatsApp', error: err })
            }
          }

          if (isWhatsApp && messagingEvent._wa_context_id) {
            const { data: pendingRow } = await supabase
              .from('messages')
              .select('id, conversation_id, payload')
              .eq('external_id', messagingEvent._wa_context_id)
              .maybeSingle()

            const quoteDraftId = pendingRow?.payload?.quote_draft_id ? String(pendingRow.payload.quote_draft_id) : null
            const quoteDraftAdminPhone = pendingRow?.payload?.quote_draft_admin_phone ? String(pendingRow.payload.quote_draft_admin_phone) : null
            if (quoteDraftId && quoteDraftAdminPhone && senderId &&
              whatsappIdVariants(String(senderId)).some(v => whatsappIdVariants(quoteDraftAdminPhone).includes(v))) {
              try {
                const { data: quoteBot } = await botSettingsRow(activeBotId)
                const quoteBotSettings = quoteBot?.settings || {}
                const quoteAdmins: any[] = Array.isArray(quoteBotSettings.admins) ? quoteBotSettings.admins : []
                await recordAdminInboundWhatsApp({
                  botId: activeBotId,
                  settings: quoteBotSettings,
                  adminName: quoteAdmins.find((a: any) => whatsappIdVariants(String(a.phone || '').replace(/\D/g, '')).includes(quoteDraftAdminPhone))?.name,
                  phone: String(senderId),
                  text: String(messageText || '')
                })
                const reply = await handleAdminQuoteDraftReply({
                  botId: activeBotId,
                  settings: quoteBotSettings,
                  draftId: quoteDraftId,
                  adminPhone: String(senderId),
                  text: String(messageText || ''),
                  buttonId: messagingEvent._wa_button_id || null
                })
                if (reply) {
                  const phoneId = settings?.connectedWhatsAppPhoneId || messagingEvent._wa_phone_number_id
                  if (phoneId && pageAccessToken) await sendWhatsAppText({ phoneId, token: pageAccessToken, to: String(senderId), body: reply })
                }
              } catch (err) {
                console.error('META_WEBHOOK: Error procesando la respuesta del admin a una cotización en borrador:', err)
                await logBotError({ botId: activeBotId, source: 'Cotizador por WhatsApp', error: err })
              }
              continue
            }

            const productProposalId = pendingRow?.payload?.product_proposal_id ? String(pendingRow.payload.product_proposal_id) : null
            const productProposalPhone = pendingRow?.payload?.product_proposal_admin_phone ? String(pendingRow.payload.product_proposal_admin_phone) : null
            if (productProposalId && productProposalPhone && senderId &&
              whatsappIdVariants(String(senderId)).some(v => whatsappIdVariants(productProposalPhone).includes(v))) {
              try {
                if (!(await claimAdminWamid(messagingEvent._wa_message_id))) continue
                const { data: ppBot } = await botSettingsRow(activeBotId)
                const ppSettings = ppBot?.settings || {}
                const ppAdmins: any[] = Array.isArray(ppSettings.admins) ? ppSettings.admins : []
                await recordAdminInboundWhatsApp({
                  botId: activeBotId,
                  settings: ppSettings,
                  adminName: ppAdmins.find((a: any) => whatsappIdVariants(String(a.phone || '').replace(/\D/g, '')).includes(productProposalPhone))?.name,
                  phone: String(senderId),
                  text: String(messageText || '')
                })
                const reply = await handleProductProposalReply({
                  botId: activeBotId,
                  settings: ppSettings,
                  proposalId: productProposalId,
                  adminPhone: String(senderId),
                  text: String(messageText || ''),
                  buttonId: messagingEvent._wa_button_id || null
                })
                if (reply) {
                  const phoneId = settings?.connectedWhatsAppPhoneId || messagingEvent._wa_phone_number_id
                  if (phoneId && pageAccessToken) await sendWhatsAppText({ phoneId, token: pageAccessToken, to: String(senderId), body: reply })
                }
              } catch (err) {
                console.error('META_WEBHOOK: Error procesando la respuesta a una propuesta de producto:', err)
                await logBotError({ botId: activeBotId, source: 'Propuestas de producto', error: err })
              }
              continue
            }

            const reviewId = pendingRow?.payload?.human_comm_review_id ? String(pendingRow.payload.human_comm_review_id) : null
            const reviewAdminPhone = pendingRow?.payload?.human_comm_review_admin_phone ? String(pendingRow.payload.human_comm_review_admin_phone) : null
            if (reviewId && reviewAdminPhone && senderId &&
              whatsappIdVariants(String(senderId)).some(v => whatsappIdVariants(reviewAdminPhone).includes(v))) {
              try {
                const { data: reviewBot } = await botSettingsRow(activeBotId)
                const reviewBotSettings = reviewBot?.settings || {}
                const reviewAdmins: any[] = Array.isArray(reviewBotSettings.admins) ? reviewBotSettings.admins : []
                await recordAdminInboundWhatsApp({
                  botId: activeBotId,
                  settings: reviewBotSettings,
                  adminName: reviewAdmins.find((a: any) => whatsappIdVariants(String(a.phone || '').replace(/\D/g, '')).includes(reviewAdminPhone))?.name,
                  phone: String(senderId),
                  text: String(messageText || '')
                })
                const reply = await handleHumanCommReviewReply({
                  botId: activeBotId,
                  settings: reviewBotSettings,
                  reviewId,
                  adminPhone: String(senderId),
                  text: String(messageText || ''),
                  buttonId: messagingEvent._wa_button_id || null
                })
                if (reply) {
                  const phoneId = settings?.connectedWhatsAppPhoneId || messagingEvent._wa_phone_number_id
                  if (phoneId && pageAccessToken) await sendWhatsAppText({ phoneId, token: pageAccessToken, to: String(senderId), body: reply })
                }
              } catch (err) {
                console.error('META_WEBHOOK: Error procesando la revisión de una respuesta de Comunicación humana:', err)
                await logBotError({ botId: activeBotId, source: 'Comunicación humana', error: err })
              }
              continue
            }

            const noticePhone = pendingRow?.payload?.admin_notice === true && pendingRow?.payload?.admin_notice_phone
              ? String(pendingRow.payload.admin_notice_phone)
              : null
            if (pendingRow && noticePhone && senderId &&
              whatsappIdVariants(String(senderId)).some(v => whatsappIdVariants(noticePhone).includes(v))) {
              const noticePhoneId = settings?.connectedWhatsAppPhoneId || messagingEvent._wa_phone_number_id
              const replyToNoticeAdmin = async (body: string) => {
                if (noticePhoneId && pageAccessToken) await sendWhatsAppText({ phoneId: noticePhoneId, token: pageAccessToken, to: String(senderId), body })
              }
              try {
                const question = String(messageText || '').trim()
                if (!question) {
                  await replyToNoticeAdmin('Escríbeme tu pregunta en texto citando el aviso (no puedo procesar audio ni imágenes aquí).')
                  continue
                }
                const { data: noticeBot } = await botSettingsRow(activeBotId)
                const noticeAdmins: any[] = Array.isArray(noticeBot?.settings?.admins) ? noticeBot!.settings.admins : []
                await recordAdminInboundWhatsApp({
                  botId: activeBotId,
                  settings: noticeBot?.settings || {},
                  adminName: noticeAdmins.find((a: any) => whatsappIdVariants(String(a.phone || '').replace(/\D/g, '')).includes(noticePhone))?.name,
                  phone: String(senderId),
                  text: question
                })

                const noticeAdminName = noticeAdmins.find((a: any) => whatsappIdVariants(String(a.phone || '').replace(/\D/g, '')).includes(noticePhone))?.name
                const looksLikeQuestion = /\?\s*$|^\s*¿/.test(question)
                  || /^\s*(?:qu[eé]|cu[aá]l(?:es)?|cu[aá]ndo|d[oó]nde|c[oó]mo|qui[eé]n(?:es)?|por\s*qu[eé]|cu[aá]nt[oa]s?|dime|d[ií]game|revisa|checa|busca|ver|mu[eé]strame|ens[eé][nñ]ame|tiene|hay|ya\s+(?:pag[oó]|contest[oó]|mand[oó]|respondi[oó]))\b/i.test(question)
                const isAck = /^\s*(?:ok(?:ay|a)?|va|vale|sale|gracias|grx|enterad[oa]|listo|ya|perfecto|de\s+acuerdo|👍|👌|🙏|✅)[\s.!👍👌🙏✅]*$/i.test(question)
                if (isAck) {
                  await replyToNoticeAdmin('👍 Anotado. No le mandé nada a la persona. Si quieres contestarle, responde citando el aviso con lo que le diga.')
                  continue
                }
                if (!looksLikeQuestion) {
                  const relay = await respondAsSuperassistant({
                    botId: activeBotId,
                    conversationId: pendingRow.conversation_id,
                    guidance: question,
                    adminName: noticeAdminName || 'Administrador'
                  })
                  if (relay.ok !== false) {
                    await replyToNoticeAdmin('✅ Listo, ya se lo mandé a la persona.')
                  } else {
                    await replyToNoticeAdmin(`⚠️ No se lo pude mandar: ${(relay as any).error || 'error desconocido'}. Contéstale desde el enlace del aviso.`)
                  }
                  continue
                }
                const answer = await answerAdminAboutNotice({
                  botId: activeBotId,
                  conversationId: pendingRow.conversation_id,
                  noticeText: String(pendingRow.payload?.admin_notice_text || ''),
                  question
                })
                await replyToNoticeAdmin(answer ? `🔎 ${answer}\n\nSi lo que querías era contestarle a la persona, responde citando el aviso con la respuesta (sin signo de interrogación).` : 'No pude revisar esa conversación ahora. Ábrela desde el enlace del aviso.')
              } catch (err) {
                console.error('META_WEBHOOK: Error contestando la pregunta del admin sobre un aviso:', err)
                await logBotError({ botId: activeBotId, source: 'Preguntas sobre avisos', error: err })
              }
              continue
            }
            const pendingAdminPhone = pendingRow?.payload?.superasistente_admin_phone
              ? String(pendingRow.payload.superasistente_admin_phone)
              : null
            const senderIsThatAdmin = pendingAdminPhone && senderId &&
              whatsappIdVariants(String(senderId)).some(v => whatsappIdVariants(pendingAdminPhone).includes(v))
            if (pendingRow && senderIsThatAdmin) {
              const phoneId = settings?.connectedWhatsAppPhoneId || messagingEvent._wa_phone_number_id
              const replyToAdmin = async (body: string) => {
                if (phoneId && pageAccessToken) {
                  await sendWhatsAppText({ phoneId, token: pageAccessToken, to: String(senderId), body })
                }
              }
              if (pendingRow.payload?.superasistente_consumed) {
                await replyToAdmin('Ya había procesado esta respuesta antes — si quieres agregar algo más, respóndele al cliente desde el Inbox.')
                continue
              }
              const guidance = String(messageText || '').trim()
              if (!guidance) {
                await replyToAdmin('Para responder, escribe tu respuesta en texto citando este mismo mensaje (no puedo procesar audio/imagen aquí).')
                continue
              }

              if (guidance.length <= 60 && /^\s*(?:ya\s+)?(?:qu[ií]t|elimin|borr|s[aá]c|ci[eé]rr|cerr|descart)[a-záéíóú]*\b[^\n]{0,25}?\bpendientes?\s*[.!]*\s*$/i.test(guidance) && !/\bno\s+(?:lo\s+|la\s+)?(?:qu[ií]t|elimin|borr|s[aá]c|ci[eé]rr|cerr|descart)/i.test(guidance)) {
                const { data: qpBot } = await botSettingsRow(activeBotId)
                const qpAdmins: any[] = Array.isArray(qpBot?.settings?.admins) ? qpBot!.settings.admins : []
                const qpAdmin = qpAdmins.find((a: any) => whatsappIdVariants(String(a.phone || '').replace(/\D/g, '')).includes(pendingAdminPhone!))
                const isSuper = qpAdmin?.isSuperAdmin === true || isSuperAdminEmail(qpAdmin?.email)
                if (!isSuper) {
                  await replyToAdmin('Solo el súper administrador puede quitar pendientes. No se le mandó nada al cliente.')
                  continue
                }
                const qpName = String(qpAdmin?.name || 'el súper administrador').trim()
                await supabase.from('messages').insert({
                  conversation_id: pendingRow.conversation_id,
                  bot_id: activeBotId,
                  sender: 'bot',
                  is_internal_note: true,
                  content: `🦸 [Superasistente]: Consulta cerrada — pendiente quitado por ${qpName} (no se le mandó nada al cliente).`
                })
                await supabase.from('messages').update({
                  payload: { ...(pendingRow.payload || {}), superasistente_consumed: true }
                }).eq('id', pendingRow.id)
                await reactSuperassistantConsultHandled(pendingRow.conversation_id)
                await replyToAdmin('✅ Quité ese pendiente. Ya no aparece en pendientes ni le llegan recordatorios; al cliente no se le mandó nada.')
                continue
              }
              let adminName: string | undefined
              try {
                const { data: botForAdminName } = await botSettingsRow(activeBotId)
                const adminsList: any[] = Array.isArray(botForAdminName?.settings?.admins) ? botForAdminName!.settings.admins : []
                adminName = adminsList.find((a: any) => whatsappIdVariants(String(a.phone || '').replace(/\D/g, '')).includes(pendingAdminPhone))?.name

                await recordAdminInboundWhatsApp({ botId: activeBotId, settings: botForAdminName?.settings || {}, adminName, phone: String(senderId), text: guidance })
              } catch (err) {
                console.error('META_WEBHOOK: Error resolviendo nombre de admin para Superasistente:', err)
              }

              if (pendingRow.payload?.human_comm === true) {
                const staffName = String(pendingRow.payload?.human_comm_name || adminName || '').trim() || undefined
                await supabase.from('messages').update({
                  payload: { ...(pendingRow.payload || {}), superasistente_consumed: true }
                }).eq('id', pendingRow.id)
                await replyToAdmin('✅ Gracias, ya se lo paso al cliente en un momento.')

                const hcContactIdForQueue = String(pendingRow.payload?.human_comm_contact_id || '')
                if (hcContactIdForQueue) {
                  after(async () => {
                    try {
                      await sendNextQueuedConsult({ botId: activeBotId, conversationId: pendingRow.conversation_id, contactId: hcContactIdForQueue })
                    } catch (err) {
                      console.error('META_WEBHOOK: Error mandando la siguiente consulta en cola de Comunicación humana:', err)
                    }
                  })
                }
                const reopen = () => supabase.from('messages').update({ payload: { ...(pendingRow.payload || {}), superasistente_consumed: false } }).eq('id', pendingRow.id)

                let priceMarkupPercent = 0

                let reviewFirst = false
                try {
                  const { data: botForMarkup } = await botSettingsRow(activeBotId)
                  const staffRule = botForMarkup?.settings?.providerContactRules?.[String(pendingRow.payload?.human_comm_contact_id || '')]
                  priceMarkupPercent = Number(staffRule?.priceMarkupPercent) || 0
                  reviewFirst = isHumanCommReviewOn(staffRule)
                } catch (err) {
                  console.error('META_WEBHOOK: Error leyendo la regla del proveedor:', err)
                }
                after(async () => {
                  try {
                    const hcResult = await respondAsSuperassistant({ botId: activeBotId, conversationId: pendingRow.conversation_id, guidance, adminName: staffName, priceMarkupPercent, ...(reviewFirst ? { draftOnly: true } : { delayBeforeSendMs: HUMAN_COMM_DELAY_MS }) })
                    if (hcResult.ok === true && 'draft' in hcResult) {
                      const review = await requestHumanCommReview({ botId: activeBotId, conversationId: pendingRow.conversation_id, staffName: staffName || 'El proveedor', guidance, draft: hcResult.draft })
                      if (!review.ok) console.error('META_WEBHOOK: La respuesta de Comunicación humana no le llegó a ningún administrador para revisarla.')
                    } else if (hcResult.ok === false) {
                      await reopen()
                      await replyToAdmin(`⚠️ No se pudo mandar tu respuesta: ${hcResult.error}`)
                    } else if ('adminAnswer' in hcResult && hcResult.adminAnswer) {
                      await reopen()
                      await replyToAdmin(`🔎 ${hcResult.adminAnswer}\n\nPara contestarle al cliente, vuelve a responder citando el mensaje original.`)
                    }
                  } catch (err) {
                    console.error('META_WEBHOOK: Error en la respuesta diferida de Comunicación humana:', err)
                    await reopen()
                  }
                })
                continue
              }

              let recoveryTemplate: { name: string; language: string; parameters?: string[]; renderedText?: string } | undefined
              if (/^\s*(?:m[aá]nd(?:a|ale|ales)|env[ií]a(?:le|les)?|manda(?:le)?)\s+(?:la\s+|una\s+|el\s+)?plantilla\b/i.test(guidance)) {
                const { data: tplBot } = await botSettingsRow(activeBotId)
                const tpl = tplBot?.settings?.aiTools?.followUpTemplate?.name ? tplBot.settings.aiTools.followUpTemplate : tplBot?.settings?.aiTools?.windowOpenerTemplate
                if (!tpl?.name || !tpl?.language) {
                  await replyToAdmin('⚠️ Este negocio no tiene plantilla de seguimiento configurada (Centro de IA → Seguimiento). No se mandó nada.')
                  continue
                }
                const { data: tplConv } = await supabase.from('conversations').select('contact_id').eq('id', pendingRow.conversation_id).maybeSingle()
                const { data: tplContact } = tplConv?.contact_id ? await supabase.from('contacts').select('first_name').eq('id', tplConv.contact_id).maybeSingle() : { data: null }
                const firstName = String(tplContact?.first_name || '').trim().split(/\s+/)[0] || 'hola'
                const bodyText = String(tpl.bodyText || '')
                const needsName = /\{\{1\}\}/.test(bodyText)
                recoveryTemplate = {
                  name: String(tpl.name),
                  language: String(tpl.language),
                  parameters: needsName ? [firstName] : [],
                  renderedText: bodyText ? bodyText.replace('{{1}}', firstName) : `[Plantilla: ${tpl.name}]`
                }
              }
              const result = await respondAsSuperassistant({ botId: activeBotId, conversationId: pendingRow.conversation_id, guidance, adminName, ...(recoveryTemplate ? { template: recoveryTemplate } : {}), ...(pendingRow.payload?.pickup_human_mode === true ? { allowHumanMode: true } : {}) })
              if (recoveryTemplate && result.ok !== false) {
                await supabase.from('messages').update({
                  payload: { ...(pendingRow.payload || {}), superasistente_consumed: true }
                }).eq('id', pendingRow.id)
                await replyToAdmin(`✅ Listo, le mandé la plantilla "${recoveryTemplate.name}" al cliente. Cuando conteste, el bot lo retoma.`)
                continue
              }
              if (result.ok === false) {
                await replyToAdmin(`⚠️ No se pudo mandar tu respuesta: ${result.error}`)
              } else if ('adminAnswer' in result && result.adminAnswer) {

                await replyToAdmin(`🔎 ${result.adminAnswer}\n\nPara contestarle al cliente, vuelve a responder citando el aviso original.`)
              } else {
                await supabase.from('messages').update({
                  payload: { ...(pendingRow.payload || {}), superasistente_consumed: true }
                }).eq('id', pendingRow.id)
                await replyToAdmin('✅ Listo, ya le respondí al cliente.')
              }
              continue
            }
          }

          const hasContent = Boolean(messageText) || metaAttachments.length > 0 || (isWhatsApp && messagingEvent._wa_message_type)

          if (senderId && hasContent) {

            if (
              isInstagram &&
              messagingEvent.message?.is_echo &&
              String(messagingEvent.sender?.id || '') === String(entryId) &&
              messagingEvent.recipient?.id
            ) {
              rawSenderId = messagingEvent.recipient.id
              senderId = rawSenderId
            }

            if (isInstagram && messagingEvent.message?.mid) {
              const messageInfo = messagingEvent._instagram_message_info || await resolveInstagramMessageInfo(
                messagingEvent.message.mid,
                pageAccessToken,
                settings
              )
              const canonicalFromId = messageInfo?.from?.id ? String(messageInfo.from.id) : ''
              const canonicalRecipientIds = instagramMessageParticipantIds(messageInfo)
                .filter(id => id !== canonicalFromId)

              if (canonicalFromId === String(settings.connectedInstagramId || '')) {
                console.log('META_WEBHOOK: Ignoring Instagram business message resolved from message ID.', {
                  messageId: String(messagingEvent.message.mid)
                })
                continue
              }

              if (canonicalFromId && canonicalRecipientIds.includes(String(settings.connectedInstagramId || ''))) {
                senderId = canonicalFromId
                instagramMessageProfile = messageInfo.from
                console.log('META_WEBHOOK: Resolved canonical Instagram customer.', {
                  rawSenderId: String(rawSenderId),
                  senderId
                })
              } else if (messagingEvent.message?.is_echo) {
                const isKnownInvertedWebhook =
                  String(messagingEvent.sender?.id || '') === String(entryId) &&
                  Boolean(messagingEvent.recipient?.id) &&
                  [settings.webhookInstagramId, settings.connectedInstagramId]
                    .filter(Boolean)
                    .map(String)
                    .includes(String(entryId))

                if (!isKnownInvertedWebhook) {
                  console.warn('META_WEBHOOK: Could not verify Instagram echo direction.', {
                    messageId: String(messagingEvent.message.mid)
                  })
                  continue
                }

                console.log('META_WEBHOOK: Using verified inverted Instagram alias fallback.', {
                  rawSenderId: String(rawSenderId)
                })
              } else if (
                !canonicalFromId &&
                String(messagingEvent.recipient?.id || '') === String(entryId) &&
                [settings.webhookInstagramId, settings.connectedInstagramId]
                  .filter(Boolean)
                  .map(String)
                  .includes(String(entryId))
              ) {

                const { data: mappedBusinessAlias } = await supabase
                  .from('contacts')
                  .select('id,variables')
                  .eq('bot_id', activeBotId)
                  .eq('facebook_psid', rawSenderId)
                  .limit(1)
                  .maybeSingle()

                if (mappedBusinessAlias?.variables?.instagramSendId) {
                  console.log('META_WEBHOOK: Ignoring Instagram business message in inverted namespace.', {
                    messageId: String(messagingEvent.message.mid)
                  })
                  continue
                }
              }
            }

            if (isInstagram && String(senderId) === String(rawSenderId)) {
              try {
                const { data: knownAliasContact } = await supabase
                  .from('contacts')
                  .select('id,variables')
                  .eq('bot_id', activeBotId)
                  .eq('facebook_psid', rawSenderId)
                  .limit(1)
                  .maybeSingle()
                const knownSendId = knownAliasContact?.variables?.instagramSendId
                if (knownSendId) {
                  senderId = String(knownSendId)
                  console.log('META_WEBHOOK: Reused verified Instagram sender mapping.', {
                    rawSenderId: String(rawSenderId),
                    senderId
                  })
                } else {
                  console.log('META_WEBHOOK: Using raw Instagram sender IGSID for contact:', {
                    rawSenderId: String(rawSenderId),
                    messageId: String(messagingEvent.message?.mid || '')
                  })
                }
              } catch (aliasError) {
                console.warn('META_WEBHOOK: Instagram sender fallback lookup error, continuing with raw ID:', {
                  rawSenderId: String(rawSenderId),
                  error: aliasError instanceof Error ? aliasError.message : 'Unknown error'
                })
              }
            }

            console.log(`META_WEBHOOK: Received message from user ${senderId} on ${body.object}: "${messageText || '[' + (metaAttachments[0]?.type || 'sin texto') + ']'}"`)

            let fbFirstName = 'Usuario'
            let fbLastName = isInstagram ? 'Instagram' : (isWhatsApp ? 'WhatsApp' : 'Facebook')
            let fbProfilePic: string | null = null
            let instagramUsername: string | null = null

            if (isWhatsApp) {

              const nameParts = (messagingEvent._wa_profile_name || 'Usuario WhatsApp').trim().split(/\s+/)
              fbFirstName = nameParts[0]
              fbLastName = nameParts.slice(1).join(' ')
            } else {
              try {
                const fields = isInstagram ? 'name,username,profile_pic' : 'first_name,last_name,profile_pic'
                const profileOrigin = isInstagram ? instagramGraphOrigin(settings) : 'https://graph.facebook.com'
                const profileRes = await fetch(
                  `${profileOrigin}/v25.0/${senderId}?fields=${fields}&access_token=${pageAccessToken}`
                )
                if (profileRes.ok) {
                  const profileData = await profileRes.json()
                  if (isInstagram) {
                    instagramUsername = String(profileData.username || '').replace(/^@/, '').trim() || null
                    if (profileData.name) {
                      const parts = profileData.name.trim().split(/\s+/)
                      fbFirstName = parts[0]
                      fbLastName = parts.slice(1).join(' ') || '@' + (instagramUsername || 'instagram')
                    } else if (instagramUsername) {
                      fbFirstName = '@' + instagramUsername
                      fbLastName = 'Instagram'
                    }
                  } else {
                    if (profileData.first_name) fbFirstName = profileData.first_name
                    if (profileData.last_name) fbLastName = profileData.last_name
                  }
                  if (profileData.profile_pic || profileData.profile_picture_url) {
                    fbProfilePic = profileData.profile_pic || profileData.profile_picture_url
                  }
                  console.log(`META_WEBHOOK: Fetched profile for ${senderId}: ${fbFirstName} ${fbLastName}`)
                } else {
                  const profileError = await profileRes.json().catch(() => null)
                  console.warn('META_WEBHOOK: Could not fetch user profile, using default name.', {
                    channel: isInstagram ? 'instagram' : 'facebook',
                    status: profileRes.status,
                    code: profileError?.error?.code || null,
                    subcode: profileError?.error?.error_subcode || null,
                    type: profileError?.error?.type || null
                  })
                }
              } catch (profileErr) {
                console.warn('META_WEBHOOK: Profile fetch error:', profileErr)
              }
            }

            let contact = null
            try {

              let contactQuery = supabase
                .from('contacts')
                .select('*')
                .eq('bot_id', activeBotId)
              if (
                isInstagram &&
                String(rawSenderId || '') !== String(senderId || '') &&
                /^\d+$/.test(String(rawSenderId)) &&
                /^\d+$/.test(String(senderId))
              ) {
                contactQuery = contactQuery.or(`whatsapp_id.eq.${senderId},facebook_psid.eq.${rawSenderId}`)
              } else if (isWhatsApp && /^\d+$/.test(String(senderId))) {
                contactQuery = contactQuery.in('whatsapp_id', whatsappIdVariants(String(senderId)))
              } else {
                contactQuery = contactQuery.eq('whatsapp_id', senderId)
              }

              const { data: contacts, error: contactsErr } = await contactQuery.order('created_at', { ascending: true })
              if (contactsErr && isDbOutageError(contactsErr)) { dbUnavailable = true; continue }

              const gotRealName = fbFirstName !== 'Usuario'

              if (contacts && contacts.length > 0) {
                contact = contacts.find((candidate: any) => String(candidate.whatsapp_id) === String(senderId)) ||
                  contacts.find((candidate: any) => String(candidate.facebook_psid) === String(rawSenderId)) ||
                  contacts[0]
                const patch: Record<string, any> = {}
                const nextVariables = { ...(contact.variables || {}) }
                let variablesChanged = false

                if (isWhatsApp && String(contact.whatsapp_id || '') !== String(senderId)) {
                  patch.whatsapp_id = senderId
                }

                if (isInstagram) {
                  if (String(contact.whatsapp_id || '') !== String(senderId)) patch.whatsapp_id = senderId
                  if (String(contact.facebook_psid || '') !== String(rawSenderId)) patch.facebook_psid = rawSenderId
                  if (nextVariables.instagramWebhookSenderId !== String(rawSenderId)) {
                    nextVariables.instagramWebhookSenderId = String(rawSenderId)
                    variablesChanged = true
                  }
                  if (nextVariables.instagramSendId !== String(senderId)) {
                    nextVariables.instagramSendId = String(senderId)
                    variablesChanged = true
                  }
                  if (instagramUsername && nextVariables.username !== instagramUsername) {
                    nextVariables.username = instagramUsername
                    variablesChanged = true
                  }
                }

                const hasPlaceholderName =
                  contact.first_name === 'Usuario Facebook' ||
                  contact.first_name === 'Usuario Instagram' ||
                  contact.first_name === 'Usuario WhatsApp' ||
                  contact.first_name === 'Usuario'
                if (hasPlaceholderName && gotRealName) {
                  patch.first_name = fbFirstName
                  patch.last_name = fbLastName
                }

                if (fbProfilePic && !contact.variables?.profile_pic) {
                  const hostedPic = (await rehostProfilePicture(fbProfilePic, senderId)) || fbProfilePic
                  nextVariables.profile_pic = hostedPic
                  variablesChanged = true
                }
                if (variablesChanged) patch.variables = nextVariables

                if (Object.keys(patch).length > 0) {
                  await supabase.from('contacts').update(patch).eq('id', contact.id)
                  contact = { ...contact, ...patch }
                }
              } else {
                const hostedPic = fbProfilePic
                  ? (await rehostProfilePicture(fbProfilePic, senderId)) || fbProfilePic
                  : null

                const newContactRow = {
                    first_name: fbFirstName,
                    last_name: fbLastName,
                    whatsapp_id: senderId,
                    facebook_psid: isWhatsApp ? null : rawSenderId,
                    source_channel: isInstagram ? 'instagram' : (isWhatsApp ? 'whatsapp' : 'facebook'),
                    bot_id: activeBotId,
                    variables: {
                      ...(hostedPic ? { profile_pic: hostedPic } : {}),
                      ...(isInstagram ? {
                        instagramWebhookSenderId: String(rawSenderId),
                        instagramSendId: String(senderId),
                        ...(instagramUsername ? { username: instagramUsername } : {})
                      } : {})
                    }
                  }

                let newContact: any = null
                let createContactError: any = null
                if (isWhatsApp) {
                  const { data: rpcRows, error: rpcError } = await supabase.rpc('find_or_create_contact_by_whatsapp', {
                    p_bot_id: activeBotId,
                    p_variants: /^\d+$/.test(String(senderId)) ? whatsappIdVariants(String(senderId)) : [String(senderId)],
                    p_row: newContactRow
                  })
                  if (!rpcError && Array.isArray(rpcRows) && rpcRows[0]) newContact = rpcRows[0]
                  else if (rpcError) console.error('META_WEBHOOK: find_or_create_contact_by_whatsapp falló, se crea directo:', rpcError.message)
                }
                if (!newContact) {
                  const inserted = await supabase.from('contacts').insert(newContactRow).select('*').single()
                  newContact = inserted.data
                  createContactError = inserted.error
                }

                if (createContactError) {
                  console.error('Error creating contact:', createContactError)
                  if (isDbOutageError(createContactError)) { dbUnavailable = true; continue }
                } else {
                  contact = newContact
                  console.log(`META_WEBHOOK: Created new contact: ${fbFirstName} ${fbLastName}`)
                }
              }
            } catch (err) {
              console.error('Error querying/creating contact in Supabase:', err)
              if (isDbOutageError(err)) { dbUnavailable = true; continue }
            }

            let conversation = null
            if (contact) {
              try {
                const { data: convs, error: findConvError } = await supabase
                  .from('conversations')
                  .select('*')
                  .eq('contact_id', contact.id)
                  .order('created_at', { ascending: true })

                if (findConvError && isDbOutageError(findConvError)) { dbUnavailable = true; continue }
                if (findConvError) {

                  console.error('Error finding conversation:', findConvError)
                } else if (convs && convs.length > 0) {
                  conversation = convs[0]
                } else {
                  const newConvRow = {
                    contact_id: contact.id,
                    channel_id: channelId,
                    bot_id: activeBotId,
                    status: 'bot',
                    last_message_preview: messageText,
                    last_message_at: new Date().toISOString()
                  }

                  let newConv: any = null
                  let createConvError: any = null
                  const { data: convRows, error: convRpcError } = await supabase.rpc('find_or_create_conversation_for_contact', {
                    p_contact_id: contact.id,
                    p_row: newConvRow
                  })
                  if (!convRpcError && Array.isArray(convRows) && convRows[0]) newConv = convRows[0]
                  else {
                    if (convRpcError) console.error('META_WEBHOOK: find_or_create_conversation_for_contact falló, se crea directo:', convRpcError.message)
                    const insertedConv = await supabase.from('conversations').insert(newConvRow).select('*').single()
                    newConv = insertedConv.data
                    createConvError = insertedConv.error
                  }

                  if (createConvError) {
                    console.error('Error creating conversation:', createConvError)
                    if (isDbOutageError(createConvError)) { dbUnavailable = true; continue }
                  } else {
                    conversation = newConv
                  }
                }
              } catch (err) {
                console.error('Error handling conversation in Supabase:', err)
              }
            }

            let inboundImageUrl: string | null = null
            let inboundWaMedia: { url: string; type: 'image' | 'video' | 'audio' | 'document' | 'location'; name: string; latitude?: number; longitude?: number; address?: string } | null = null
            let transcribedAudioText: string | null = null
            let extractedDocumentText: string | null = null
            let locationText: string | null = null

            let mediaFailureText: string | null = null
            if (isWhatsApp && messagingEvent._wa_media_id && contact) {
              const rehosted = await fetchAndRehostWhatsAppMedia(messagingEvent._wa_media_id, pageAccessToken)
              if ('tooLarge' in rehosted) {
                const label = messagingEvent._wa_message_type || 'Archivo'
                const fileName = messagingEvent._wa_document_filename ? ` "${messagingEvent._wa_document_filename}"` : ''
                const size = rehosted.sizeBytes ? ` (${(rehosted.sizeBytes / 1048576).toFixed(1)} MB)` : ''
                mediaFailureText = rehosted.tooLarge
                  ? `[${label}${fileName}${size} — no se pudo guardar porque pesa más de lo permitido. Pídele al cliente que lo mande por Google Drive o WeTransfer.]`
                  : `[${label}${fileName}${size} — no se pudo descargar de WhatsApp. Pídele al cliente que lo vuelva a mandar.]`
              }
              if ('url' in rehosted) {
                const attachmentType: 'image' | 'video' | 'audio' | 'document' =
                  messagingEvent._wa_message_type === 'Imagen' ? 'image'
                  : messagingEvent._wa_message_type === 'Vídeo' ? 'video'
                  : messagingEvent._wa_message_type === 'Audio' ? 'audio'
                  : 'document'
                const ext = extensionForContentType(rehosted.contentType)
                const defaultName = attachmentType === 'image' ? 'imagen.jpg'
                  : attachmentType === 'video' ? `video.${ext}`
                  : attachmentType === 'audio' ? `audio.${ext}`
                  : (messagingEvent._wa_document_filename || `archivo.${ext}`)
                inboundWaMedia = { url: rehosted.url, type: attachmentType, name: defaultName }
                if (attachmentType === 'image') {
                  inboundImageUrl = rehosted.url
                  contact.variables = { ...(contact.variables || {}), imagen_recibida: rehosted.url }
                  await supabase.from('contacts').update({ variables: contact.variables }).eq('id', contact.id)
                }
                if (attachmentType === 'audio') {
                  try {
                    const { data: botRowForAI } = await botSettingsRow(activeBotId)
                    const openaiKey = getApiKey(botRowForAI?.settings, getProvider('openai')!)
                    if (openaiKey) {
                      transcribedAudioText = await transcribeAudioWithOpenAI(rehosted.buffer, rehosted.contentType, openaiKey)
                    }
                  } catch (err) {
                    console.error('META_WEBHOOK: Exception preparing audio transcription:', err)
                  }
                }
                if (attachmentType === 'document' && rehosted.contentType === 'application/pdf') {
                  extractedDocumentText = await extractPdfText(rehosted.buffer)
                }
              }
            } else if (isWhatsApp && messagingEvent._wa_location && contact) {

              const loc = messagingEvent._wa_location

              const resolvedAddress = loc.address || await reverseGeocode(loc.latitude, loc.longitude)
              inboundWaMedia = {
                url: `https://www.google.com/maps?q=${loc.latitude},${loc.longitude}`,
                type: 'location',
                name: loc.name || 'Ubicación compartida',
                latitude: loc.latitude,
                longitude: loc.longitude,
                address: resolvedAddress || undefined
              }

              locationText = `Ubicación compartida: ${loc.name ? loc.name + ' — ' : ''}${resolvedAddress ? resolvedAddress + ' ' : ''}(lat: ${loc.latitude}, lng: ${loc.longitude})`
            }

            const inboundAttachments: any[] = []
            let metaMessageType = 'Texto'
            if (metaAttachments.length > 0 && contact) {
              metaMessageType = META_TYPE_LABEL[metaAttachments[0]?.type] || 'Archivo'
              for (const att of metaAttachments) {
                const rawUrl = att?.payload?.url
                if (!rawUrl) continue
                let finalUrl: string = rawUrl
                if (att.type === 'image') {
                  const hosted = await rehostPublicMedia(rawUrl, `meta-inbound-${senderId}-${Date.now()}`)
                  if (hosted) finalUrl = hosted
                  if (!inboundImageUrl) inboundImageUrl = finalUrl
                }
                inboundAttachments.push({
                  url: finalUrl,
                  type: att.type === 'image' ? 'image' : att.type,
                  name: att?.payload?.title || att.type
                })
              }
              if (inboundImageUrl) {
                contact.variables = { ...(contact.variables || {}), imagen_recibida: inboundImageUrl }
                await supabase.from('contacts').update({ variables: contact.variables }).eq('id', contact.id)
              }
            }

            if (isWhatsApp && inboundWaMedia) {
              inboundAttachments.push(inboundWaMedia)
            }

            const waMediaLabel = isWhatsApp && messagingEvent._wa_message_type && messagingEvent._wa_message_type !== 'Texto'
              ? `[${messagingEvent._wa_message_type}]`
              : ''

            const inboundText = messageText
              || transcribedAudioText
              || extractedDocumentText
              || locationText
              || mediaFailureText
              || (metaAttachments.length > 0 ? `[${metaMessageType}]` : '')
              || waMediaLabel

            let replyToPayload: { message_id: string; sender: string; preview: string; attachment_url?: string } | null = null
            if (isWhatsApp && messagingEvent._wa_context_id) {
              const { data: originalMsg } = await supabase
                .from('messages')
                .select('id, sender, content, attachments')
                .eq('external_id', messagingEvent._wa_context_id)
                .maybeSingle()
              if (originalMsg) {

                const quotedImageUrl = extractQuoteImageUrl(originalMsg.content, originalMsg.attachments)
                replyToPayload = {
                  message_id: originalMsg.id,
                  sender: originalMsg.sender,
                  preview: buildQuotePreview(originalMsg.content, originalMsg.attachments),
                  ...(quotedImageUrl ? { attachment_url: quotedImageUrl } : {})
                }
              }
            }
            const replyToPreview = replyToPayload?.preview

            if (conversation) {
              const externalId = isWhatsApp ? (messagingEvent._wa_message_id || null) : null
              if (externalId) {

                try {
                  const { data: insertedRows, error: upsertErr } = await supabase
                    .from('messages')
                    .upsert({
                      conversation_id: conversation.id,
                      bot_id: activeBotId,
                      sender: 'contact',
                      content: toWellFormedText(inboundText),
                      attachments: inboundAttachments.length > 0 ? inboundAttachments : null,
                      external_id: externalId,

                      payload: replyToPayload ? { reply_to: replyToPayload } : undefined
                    }, { onConflict: 'external_id', ignoreDuplicates: true })
                    .select('id')
                  if (upsertErr) {
                    console.error('Exception saving user message to Supabase:', upsertErr)

                    const { data: retryRows, error: retryErr } = await supabase
                      .from('messages')
                      .upsert({
                        conversation_id: conversation.id,
                        bot_id: activeBotId,
                        sender: 'contact',
                        content: toWellFormedText(inboundText),
                        external_id: externalId
                      }, { onConflict: 'external_id', ignoreDuplicates: true })
                      .select('id')
                    if (retryErr) {
                      console.error('META_WEBHOOK: tampoco se pudo guardar el mensaje sin cita; no se contesta para no repetir', externalId, retryErr)
                      if (isDbOutageError(retryErr) || isDbOutageError(upsertErr)) dbUnavailable = true
                      continue
                    }
                    if (!retryRows || retryRows.length === 0) {
                      console.log('META_WEBHOOK: Ignoring redelivered WhatsApp message (DB-level dedup)', externalId)
                      continue
                    }
                  } else if (!insertedRows || insertedRows.length === 0) {
                    console.log('META_WEBHOOK: Ignoring redelivered WhatsApp message (DB-level dedup)', externalId)
                    continue
                  }
                } catch (err) {
                  console.error('Exception saving user message to Supabase:', err)
                  if (isDbOutageError(err)) { dbUnavailable = true; continue }
                }
              } else {
                try {
                  const saved = await insertMessageWithRetry(activeBotId, {
                    conversation_id: conversation.id,
                    sender: 'contact',
                    content: inboundText,
                    attachments: inboundAttachments.length > 0 ? inboundAttachments : null,
                    external_id: null,

                    payload: replyToPayload ? { reply_to: replyToPayload } : undefined
                  })
                  if (!saved) {
                    console.error(`No se pudo guardar el mensaje entrante del contacto para la conversación ${conversation.id} tras reintentar.`)

                    dbUnavailable = true
                    continue
                  }
                } catch (err) {
                  console.error('Exception saving user message to Supabase:', err)
                }
              }
              try {
                await supabase
                  .from('conversations')
                  .update({ last_message_preview: inboundText, last_message_at: new Date().toISOString() })
                  .eq('id', conversation.id)
              } catch (err) {
                console.error('Exception updating conversation preview:', err)
              }
            }

            let heldDelivered = 0
            if (isWhatsApp && conversation?.id && activeBotId) {
              heldDelivered = await deliverHeldMessages({ botId: activeBotId as string, conversationId: conversation.id })
            }

            const heldAnswersThisMessage = heldDelivered > 0 && isGreetingOrAck(inboundText)
            if (heldAnswersThisMessage && conversation?.status === 'bot') {
              await supabase.from('messages').insert({
                conversation_id: conversation.id,
                bot_id: activeBotId,
                sender: 'bot',
                is_internal_note: true,
                content: `📨 Al contestar se le entregaron ${heldDelivered === 1 ? 'el mensaje que estaba' : `los ${heldDelivered} mensajes que estaban`} en espera; como solo saludó, el bot no le mandó otra respuesta.`
              })
            }

            if (contact && !(contact.tags || []).includes('No leído')) {
              try {
                await supabase
                  .from('contacts')
                  .update({ tags: [...(contact.tags || []), 'No leído'] })
                  .eq('id', contact.id)
              } catch (err) {
                console.error('Error tagging contact as No leído:', err)
              }
            }

            const hasLaterMessageFromSameSenderInBatch = entryMessagingList
              .slice(messagingEventIndex + 1)
              .some((m: any) => m?.message && !m.message.is_echo && m.sender?.id === messagingEvent.sender?.id)

            const isTemplateButton = messagingEvent._wa_template_button === true
            if (isWhatsApp && contact && conversation && (conversation.status === 'bot' || isTemplateButton)) {
              const { data: hookBotRow } = await botSettingsRow(activeBotId)
              const hookCfg = hookBotRow?.settings?.incomingWebhook

              const normHook = (t: string) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()
              const hookOnly: string[] | null = Array.isArray(hookCfg?.onlyMessages) ? hookCfg.onlyMessages.map(normHook).filter(Boolean) : null
              const hookListed = !!hookOnly && hookOnly.includes(normHook(inboundText || ''))
              const skipHook = !!hookOnly && !hookListed
              if (hookCfg?.enabled && !skipHook) {
                const handledExternally = await forwardToIncomingWebhook(hookCfg, {
                  bot_id: activeBotId,
                  contact_id: String(contact.id),
                  conversation_id: conversation.id ? String(conversation.id) : null,
                  phone: String(contact.whatsapp_id || messagingEvent.sender?.id || ''),
                  name: messagingEvent._wa_profile_name || null,
                  message: inboundText || '',
                  message_type: messagingEvent._wa_message_type || 'Texto',
                  media_url: inboundWaMedia?.url || null,
                  media_type: inboundWaMedia?.type || null,
                })
                if (handledExternally) {

                  const isRecruitment = (contact.tags || []).some((t: string) => String(t).trim().toLowerCase() === 'reclutamiento')
                  if (hookBotRow?.settings?.aiTools?.notifyDoubtsInApiConversations === true && inboundText && !isRecruitment) {
                    const doubtArgs = {
                      botId: activeBotId as string,
                      botSettings: hookBotRow.settings,
                      conversationId: String(conversation.id),
                      contact: { id: contact.id, first_name: contact.first_name, last_name: contact.last_name, email: contact.email, whatsapp_id: contact.whatsapp_id, tags: contact.tags || [], variables: contact.variables || {} },
                      userMessage: String(inboundText)
                    }
                    after(() => notifyDoubtInApiManagedConversation(doubtArgs))
                  }
                  continue
                }
              }
            }

            const goalHandledMessage = !!(conversation && activeBotId && !hasLaterMessageFromSameSenderInBatch)
              && await handleInboundForGoal({ botId: activeBotId as string, conversationId: conversation!.id })

            if (!goalHandledMessage && !heldAnswersThisMessage && conversation && conversation.status === 'bot' && activeBotId && !hasLaterMessageFromSameSenderInBatch) {
              const { data: delayProbeRow } = await botSettingsRow(activeBotId)
              const replyDelayMs = parseResponseDelayMs(delayProbeRow?.settings?.responseDelay)
              const runBotReply = async (): Promise<void> => {
              try {
                const { data: activeBotRow } = await botSettingsRow(activeBotId)
                const delayMs = parseResponseDelayMs(activeBotRow?.settings?.responseDelay)

                let userMessageForEngine = inboundText

                let myDeadline: number | undefined
                let bufferedImageUrls: string[] = []

                if (delayMs > 0) {

                  myDeadline = Date.now() + delayMs
                  await supabase.from('conversations').update({ pending_response_at: new Date(myDeadline).toISOString() }).eq('id', conversation.id)
                  await new Promise(resolve => setTimeout(resolve, delayMs))

                  const { data: latestConv } = await supabase.from('conversations').select('pending_response_at').eq('id', conversation.id).single()
                  const latestDeadline = latestConv?.pending_response_at ? new Date(latestConv.pending_response_at).getTime() : 0
                  if (latestDeadline > myDeadline) {
                    return
                  }
                }

                const sinceTs = await lastOutboundWatermark(conversation.id)
                const { data: bufferedMsgs } = await supabase
                  .from('messages').select('content, attachments').eq('conversation_id', conversation.id).eq('sender', 'contact')
                  .gt('created_at', sinceTs).order('created_at', { ascending: true })
                if (bufferedMsgs && bufferedMsgs.length > 0) {
                  userMessageForEngine = bufferedMsgs.map((m: any) => m.content).join('\n')
                  bufferedImageUrls = Array.from(new Set(
                    bufferedMsgs.flatMap((m: any) => (Array.isArray(m.attachments) ? m.attachments : [])
                      .filter((a: any) => a?.type === 'image' && typeof a?.url === 'string' && a.url.trim())
                      .map((a: any) => a.url as string))
                  ))
                }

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
                  botId: activeBotId,
                  userMessage: userMessageForEngine,
                  messageType: messagingEvent._wa_message_type || metaMessageType,
                  staleCheck: myDeadline !== undefined ? { myDeadline } : undefined,
                  replyToPreview,
                  extraReceivedImageUrls: bufferedImageUrls,

                  channelType: (contact.tags || []).includes('Proveedor/Empleado') ? 'whatsapp_provider' : undefined
                })

                for (const reply of replies) {

                  if (reply.delayMs) await new Promise(resolve => setTimeout(resolve, reply.delayMs))

                  const linkBotMessageDelivery = async (res: Response) => {
                    if (!reply.messageId) return
                    try {
                      const data = await res.json()
                      const metaMessageId = data?.messages?.[0]?.id
                      if (!metaMessageId) return

                      const { data: existingRow } = await supabaseAdmin.from('messages').select('payload').eq('id', reply.messageId).maybeSingle()
                      const { error: linkErr } = await supabaseAdmin.from('messages').update({
                        payload: { ...(existingRow?.payload || {}), meta_message_id: metaMessageId, delivery_status: 'accepted' },
                        status: 'sent',
                        external_id: metaMessageId
                      }).eq('id', reply.messageId)
                      if (linkErr) console.error('META_WEBHOOK: linkBotMessageDelivery update failed:', linkErr)
                    } catch (err) {

                      console.error('META_WEBHOOK: linkBotMessageDelivery threw:', err)
                    }
                  }

                  const markBotMessageFailed = async (details: string) => {
                    if (!reply.messageId) return
                    await supabaseAdmin.from('messages').update({
                      status: 'failed',
                      payload: { delivery_status: 'failed', delivery_error: { details: details.slice(0, 300) } }
                    }).eq('id', reply.messageId)
                  }
                  if (isWhatsApp) {
                    const phoneId = settings.connectedWhatsAppPhoneId || messagingEvent._wa_phone_number_id

                    if (reply.buttons && reply.buttons.length > 0) {
                      const hasLinkOrCallButton = reply.buttons.some((b: any) => b.action === 'url' || b.action === 'call')
                      if (hasLinkOrCallButton) {

                        if (reply.buttons.length === 1 && reply.buttons[0].action === 'url' && reply.buttons[0].url) {
                          const btn = reply.buttons[0]
                          const sendCtaRes = await fetchGraphApiWithRetry(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
                            method: 'POST',
                            headers: { 'Authorization': `Bearer ${pageAccessToken}`, 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              messaging_product: 'whatsapp',
                              recipient_type: 'individual',
                              to: senderId.replace('+', ''),
                              type: 'interactive',
                              interactive: {
                                type: 'cta_url',
                                body: { text: reply.content.trim() || ' ' },
                                action: {
                                  name: 'cta_url',
                                  parameters: { display_text: (btn.label || 'Abrir enlace').slice(0, 20), url: btn.url }
                                }
                              }
                            })
                          })
                          if (!sendCtaRes.ok) {
                            const errText = await sendCtaRes.text()
                            console.error('META_WEBHOOK: Failed to send WhatsApp CTA URL button:', errText)
                            await logBotError({ botId: activeBotId, conversationId: conversation.id, source: 'WhatsApp API', error: errText })
                            await markBotMessageFailed(errText)
                          } else {
                            await linkBotMessageDelivery(sendCtaRes)
                          }
                          continue
                        }

                        const lines = reply.buttons.map((b: any) => {
                          if (b.action === 'url' && b.url) return `🔗 ${b.label}: ${b.url}`
                          if (b.action === 'call' && b.phone) return `📞 ${b.label}: ${b.phone}`
                          return `▪️ ${b.label}`
                        })
                        const textBody = [reply.content.trim(), ...lines].filter(Boolean).join('\n')
                        const sendTextRes = await fetchGraphApiWithRetry(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
                          method: 'POST',
                          headers: { 'Authorization': `Bearer ${pageAccessToken}`, 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            messaging_product: 'whatsapp',
                            recipient_type: 'individual',
                            to: senderId.replace('+', ''),
                            type: 'text',
                            text: { body: textBody }
                          })
                        })
                        if (!sendTextRes.ok) {
                          const errText = await sendTextRes.text()
                          console.error('META_WEBHOOK: Failed to send WhatsApp button fallback text:', errText)
                          await logBotError({ botId: activeBotId, conversationId: conversation.id, source: 'WhatsApp API', error: errText })
                          await markBotMessageFailed(errText)
                        } else {
                          await linkBotMessageDelivery(sendTextRes)
                        }
                        continue
                      }

                      const sendBtnRes = await fetchGraphApiWithRetry(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
                        method: 'POST',
                        headers: { 'Authorization': `Bearer ${pageAccessToken}`, 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          messaging_product: 'whatsapp',
                          recipient_type: 'individual',
                          to: senderId.replace('+', ''),
                          type: 'interactive',
                          interactive: {
                            type: 'button',
                            body: { text: reply.content.trim() || ' ' },
                            action: {
                              buttons: reply.buttons.map((b: any) => ({ type: 'reply', reply: { id: b.id, title: (b.label || '').slice(0, 20) } }))
                            }
                          }
                        })
                      })
                      if (!sendBtnRes.ok) {
                        const errText = await sendBtnRes.text()
                        console.error('META_WEBHOOK: Failed to send WhatsApp buttons:', errText)
                        await logBotError({ botId: activeBotId, conversationId: conversation.id, source: 'WhatsApp API', error: errText })
                        await markBotMessageFailed(errText)
                      } else {
                        await linkBotMessageDelivery(sendBtnRes)
                      }
                      continue
                    }

                    if (reply.content.trim()) {

                      let linked = false
                      for (const chunk of splitWhatsAppText(reply.content)) {
                        const sendRes = await fetchGraphApiWithRetry(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
                          method: 'POST',
                          headers: { 'Authorization': `Bearer ${pageAccessToken}`, 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            messaging_product: 'whatsapp',
                            recipient_type: 'individual',
                            to: senderId.replace('+', ''),
                            type: 'text',
                            text: { body: chunk }
                          })
                        })
                        if (!sendRes.ok) {
                          const errText = await sendRes.text()
                          console.error('META_WEBHOOK: Failed to send WhatsApp text:', errText)
                          await logBotError({ botId: activeBotId, conversationId: conversation.id, source: 'WhatsApp API', error: errText })
                          await markBotMessageFailed(errText)
                          break
                        }
                        if (!linked) { await linkBotMessageDelivery(sendRes); linked = true }
                      }
                    }
                    for (const att of (reply.attachments || [])) {
                      const waType = att.type === 'image' ? 'image' : att.type === 'video' ? 'video' : att.type === 'audio' ? 'audio' : att.type === 'location' ? 'location' : 'document'

                      const mediaPayload = waType === 'location'
                        ? { latitude: att.latitude, longitude: att.longitude, name: att.name, address: att.address }
                        : { link: att.url, ...(waType === 'document' && att.name ? { filename: att.name } : {}) }
                      const sendMediaRes = await fetchGraphApiWithRetry(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
                        method: 'POST',
                        headers: { 'Authorization': `Bearer ${pageAccessToken}`, 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          messaging_product: 'whatsapp',
                          recipient_type: 'individual',
                          to: senderId.replace('+', ''),
                          type: waType,
                          [waType]: mediaPayload
                        })
                      })
                      if (!sendMediaRes.ok) {
                        const errText = await sendMediaRes.text()
                        console.error('META_WEBHOOK: Failed to send WhatsApp media:', errText)
                        await logBotError({ botId: activeBotId, conversationId: conversation.id, source: 'WhatsApp API', error: errText })
                        await markBotMessageFailed(errText)
                      } else {

                        await linkBotMessageDelivery(sendMediaRes)
                      }
                    }
                  } else {
                    const instagramLogin = isInstagram && usesInstagramLogin(settings)
                    const metaSendUrl = isInstagram
                      ? (instagramLogin
                          ? `https://graph.instagram.com/v25.0/${settings.connectedInstagramId || 'me'}/messages`
                          : `https://graph.facebook.com/v25.0/${settings.connectedInstagramPageId || settings.connectedFacebookPageId || 'me'}/messages`)
                      : `https://graph.facebook.com/v18.0/me/messages`
                    if (reply.content.trim()) {
                      const sendRes = await fetch(metaSendUrl, {
                        method: 'POST',
                        headers: {
                          Authorization: `Bearer ${pageAccessToken}`,
                          'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                          recipient: { id: senderId },
                          message: { text: reply.content },
                          ...(!instagramLogin ? { messaging_type: 'RESPONSE' } : {})
                        })
                      })
                      const sendData = await sendRes.json().catch(() => null)
                      if (!sendRes.ok) {
                        console.error(`META_WEBHOOK: Failed to send ${isInstagram ? 'Instagram' : 'Messenger'} text:`, sendData)
                        const sendErrDetails = sendData ? JSON.stringify(sendData) : `HTTP ${sendRes.status}`
                        await logBotError({ botId: activeBotId, conversationId: conversation.id, source: `${isInstagram ? 'Instagram' : 'Messenger'} API`, error: sendErrDetails })
                        await markBotMessageFailed(sendData?.error?.message || sendErrDetails)
                      } else {
                        console.log(`META_WEBHOOK: Sent ${isInstagram ? 'Instagram' : 'Messenger'} text.`, {
                          recipientId: String(senderId),
                          messageId: String(sendData?.message_id || '')
                        })
                      }
                    }
                    for (const att of (reply.attachments || [])) {

                      const body = att.type === 'location'
                        ? { recipient: { id: senderId }, message: { text: `📍 ${att.name || 'Ubicación'}${att.address ? ` — ${att.address}` : ''}\n${att.url}` }, ...(!instagramLogin ? { messaging_type: 'RESPONSE' } : {}) }
                        : { recipient: { id: senderId }, message: { attachment: { type: att.type, payload: { url: att.url, is_reusable: true } } }, ...(!instagramLogin ? { messaging_type: 'RESPONSE' } : {}) }
                      const sendMediaRes = await fetch(metaSendUrl, {
                        method: 'POST',
                        headers: {
                          Authorization: `Bearer ${pageAccessToken}`,
                          'Content-Type': 'application/json'
                        },
                        body: JSON.stringify(body)
                      })
                      if (!sendMediaRes.ok) {
                        const errText = await sendMediaRes.text()
                        console.error(`META_WEBHOOK: Failed to send ${isInstagram ? 'Instagram' : 'Messenger'} media:`, errText)
                        await logBotError({ botId: activeBotId, conversationId: conversation.id, source: `${isInstagram ? 'Instagram' : 'Messenger'} API`, error: errText })
                        await markBotMessageFailed(errText)
                      }
                    }
                  }
                }
              } catch (engineErr: any) {

                console.error('META_WEBHOOK: Flow engine error:', engineErr)
                await logBotError({ botId: activeBotId, conversationId: conversation?.id, source: 'Flow Engine', error: engineErr?.message || String(engineErr) })
              }
              }

              if (replyDelayMs >= 60_000) after(runBotReply)
              else await runBotReply()
            } else {
              console.log(`META_WEBHOOK: Conversation status is ${conversation?.status || 'unknown'}. Skipping bot response.`)

              if (conversation && conversation.status !== 'bot' && activeBotId && !hasLaterMessageFromSameSenderInBatch) {
                try {
                  const { data: liveBotRow } = await botSettingsRow(activeBotId)
                  const displayName = [contact?.first_name, contact?.last_name].filter(Boolean).join(' ').trim() || 'Usuario'
                  await notifyAdminsOnNewLiveMessage(activeBotId, liveBotRow?.settings, displayName, inboundText, conversation.id, conversation.assigned_admin_ids)

                  if (contact?.id) {
                    const pausedNotify = () => notifyAdminRulesWhilePaused({
                      botId: activeBotId,
                      botSettings: liveBotRow?.settings,
                      conversationId: conversation.id,
                      contact,
                      userMessage: inboundText,
                      messageType: messagingEvent._wa_message_type || metaMessageType
                    })
                    try { after(pausedNotify) } catch { await pausedNotify() }
                  }
                } catch (err) {
                  console.error('META_WEBHOOK: Error checking live-message admin notification:', err)
                }
              }
            }
          }
        }
      }

      if (dbUnavailable) {

        await saveWebhookToInbox(rawBody, 'meta')
        console.error('META_WEBHOOK: base de datos no disponible — se responde 503 para que Meta reintente.')
        return NextResponse.json({ error: 'Base de datos no disponible, reintentar.' }, { status: 503 })
      }
      return NextResponse.json({ status: 'success', processed: true }, { status: 200 })
    }

    return NextResponse.json({ status: 'success', received: true }, { status: 200 })
  } catch (error) {
    console.error('META_WEBHOOK: Error parsing payload:', error)
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 })
  }
}

function toWellFormedText(value: unknown): string {
  const str = String(value ?? '')
  return typeof (str as any).toWellFormed === 'function' ? (str as any).toWellFormed() : str.replace(/[\uD800-\uDFFF]/g, (c, i, all) => {
    const code = c.charCodeAt(0)
    if (code <= 0xDBFF) { const next = all.charCodeAt(i + 1); return next >= 0xDC00 && next <= 0xDFFF ? c : '\uFFFD' }
    const prev = all.charCodeAt(i - 1); return prev >= 0xD800 && prev <= 0xDBFF ? c : '\uFFFD'
  })
}
