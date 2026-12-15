import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { APP_BASE_URL } from '@/lib/appConfig'
import { sendAdminNoticeTemplate, sendWhatsAppText } from '@/lib/channelDelivery'
import {
  deleteWebhookInboxItem, listWebhookInbox, readMonitorState, readWebhookInboxItem,
  webhookInboxEnabled, writeMonitorState
} from '@/lib/webhookInbox'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

type AlertConfig = { phoneId: string; token: string; to: string[]; templates?: any }

async function dbHealthy(): Promise<{ ok: boolean; error?: string }> {
  try {
    const { error } = await supabaseAdmin.from('bots').select('id').limit(1).abortSignal(AbortSignal.timeout(8000))
    return error ? { ok: false, error: error.message.slice(0, 200) } : { ok: true }
  } catch (err: any) {
    return { ok: false, error: String(err?.message || err).slice(0, 200) }
  }
}

function envAlertConfig(): AlertConfig | null {
  const phoneId = process.env.ALERT_WHATSAPP_PHONE_ID
  const token = process.env.ALERT_WHATSAPP_TOKEN
  const to = String(process.env.ALERT_WHATSAPP_TO || '').split(',').map(s => s.replace(/\D/g, '')).filter(s => s.length >= 10)
  return phoneId && token && to.length ? { phoneId, token, to } : null
}

async function alertConfigFromDb(): Promise<AlertConfig | null> {
  const senderId = String(process.env.ALERT_SENDER_BOT_ID || '').trim()
  const { data: sender } = senderId
    ? await supabaseAdmin.from('bots').select('settings').eq('id', senderId).maybeSingle()
    : await supabaseAdmin.from('bots').select('settings').not('settings->>connectedWhatsAppPhoneId', 'is', null).neq('settings->>connectedWhatsAppPhoneId', '').order('created_at', { ascending: true }).limit(1).maybeSingle()
  const s = sender?.settings || {}
  if (!s.connectedWhatsAppPhoneId || !s.connectedWhatsAppToken) return null
  const { data: bots } = await supabaseAdmin.from('bots').select('admins:settings->admins')
  const to = new Set<string>()
  for (const b of bots || []) {
    for (const a of (Array.isArray((b as any).admins) ? (b as any).admins : [])) {
      const phone = String(a?.phone || '').replace(/\D/g, '')
      if (a?.isSuperAdmin === true && phone.length >= 10) to.add(phone)
    }
  }
  if (to.size === 0) return null
  return { phoneId: s.connectedWhatsAppPhoneId, token: s.connectedWhatsAppToken, to: [...to], templates: { aiTools: { superasistenteTemplates: s.aiTools?.superasistenteTemplates || {} } } }
}

async function sendAlert(cfg: AlertConfig, text: string): Promise<void> {
  for (const to of cfg.to) {

    const r = await sendWhatsAppText({ phoneId: cfg.phoneId, token: cfg.token, to, body: text })
    if (r.ok) continue
    await sendAdminNoticeTemplate({
      settings: cfg.templates || {}, phoneId: cfg.phoneId, token: cfg.token, to,
      businessName: 'ChatbotProIA', clientLabel: 'Monitor', message: text.slice(0, 900), link: `${APP_BASE_URL}/super-admin`
    })
  }
}

async function replayInbox(): Promise<{ replayed: number; pending: number }> {
  const items = await listWebhookInbox(40)
  let replayed = 0
  for (const item of items) {
    const body = await readWebhookInboxItem(item.pathname)
    if (body === null) continue
    const res = await fetch(`${APP_BASE_URL}/api/webhooks/meta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-webhook-replay': '1' },
      body,
      signal: AbortSignal.timeout(120000)
    }).catch(() => null)

    if (!res || res.status >= 500) break
    await deleteWebhookInboxItem(item.url)
    replayed++
  }
  return { replayed, pending: Math.max(0, items.length - replayed) }
}

export async function GET(req: Request) {
  const expected = process.env.CRON_SECRET
  if (expected && req.headers.get('authorization') !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const health = await dbHealthy()
  const state = (await readMonitorState()) || {}
  const now = new Date().toISOString()
  const cfg = envAlertConfig() || (state.alertConfig as AlertConfig | undefined) || null

  if (!health.ok) {

    const shouldAlert = webhookInboxEnabled() ? !state.downAlertedAt : new Date().getUTCMinutes() % 30 < 5
    if (shouldAlert && cfg) {
      await sendAlert(cfg, `🚨 ChatbotProIA: la base de datos (Supabase) no responde desde ${state.downSince || now} UTC. Los mensajes de WhatsApp se guardan en el buzón de respaldo y Meta los reintenta. Revisa supabase.com → proyecto CHATBOTPROIA (Restart project).\nError: ${health.error || 'sin respuesta'}`)
    }
    await writeMonitorState({ ...state, downSince: state.downSince || now, downAlertedAt: state.downAlertedAt || (shouldAlert && cfg ? now : null), lastCheck: now })
    return NextResponse.json({ ok: false, db: 'down', alerted: shouldAlert && !!cfg, error: health.error })
  }

  const freshCfg = envAlertConfig() ? null : await alertConfigFromDb().catch(() => null)
  const replay = await replayInbox()
  if (state.downSince && (cfg || freshCfg)) {
    await sendAlert((cfg || freshCfg)!, `✅ ChatbotProIA: la base de datos volvió a responder (caída desde ${state.downSince} UTC). Mensajes del buzón reprocesados: ${replay.replayed}${replay.pending ? `, pendientes: ${replay.pending}` : ''}.`)
  }
  await writeMonitorState({ alertConfig: freshCfg || state.alertConfig || null, downSince: null, downAlertedAt: null, lastCheck: now, lastOkAt: now })
  return NextResponse.json({ ok: true, db: 'up', ...replay })
}
