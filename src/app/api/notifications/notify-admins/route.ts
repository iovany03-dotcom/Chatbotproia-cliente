import { NextResponse } from 'next/server'
import webpush from 'web-push'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { VAPID_PUBLIC_KEY } from '@/lib/pushConfig'
import { requireBotAccess } from '@/lib/internalAuth'
import { sendBotEmail } from '@/lib/adminEmail'
import { sendWhatsAppText, sendAdminNoticeTemplate, hasOpenWhatsAppWindow } from '@/lib/channelDelivery'
import { APP_BASE_URL } from '@/lib/appConfig'

export async function POST(request: Request) {
  try {

    const { botId, admins: selectedNames, message, conversationId, whatsapp: alsoWhatsApp, superasistenteReply, pickupHumanMode } = await request.json()
    if (!botId || !message) {
      return NextResponse.json({ error: 'Falta botId o message.' }, { status: 400 })
    }

    const pushUrl = conversationId ? `/inbox?conversation=${conversationId}&botId=${botId}` : '/inbox'
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const { data: botRow } = await supabaseAdmin.from('bots').select('name, settings').eq('id', botId).single()
    if (!botRow) return NextResponse.json({ error: 'Bot no encontrado.' }, { status: 404 })
    const settings = botRow.settings || {}
    const allAdmins: any[] = Array.isArray(settings.admins) ? settings.admins : []

    const trimmedSelectedNames = Array.isArray(selectedNames) ? selectedNames.map((n: string) => n.trim()) : []
    const targets = trimmedSelectedNames.length > 0
      ? allAdmins.filter(a => trimmedSelectedNames.includes((a.name || '').trim()))
      : allAdmins
    const eligible = targets.filter(a => a.notifyOnAdminMention !== false)

    const results: any[] = []

    let clientLabel: string | null = null

    for (const admin of eligible) {
      const channels = admin.notifyChannels || {}

      if (channels.email && admin.notificationEmail) {
        const emailResult = await sendBotEmail({ settings, to: admin.notificationEmail, subject: 'Notificación de ChatbotProIA', text: message })
        results.push({ admin: admin.name, channel: 'email', ok: emailResult.ok, error: emailResult.error })
      }

      if (channels.telegram && admin.telegramChatId) {
        const botToken = settings.connectedTelegramToken
        if (!botToken) {
          results.push({ admin: admin.name, channel: 'telegram', ok: false, error: 'No hay un bot de Telegram conectado.' })
        } else {
          try {
            const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ chat_id: admin.telegramChatId, text: message })
            })
            const data = await res.json()
            results.push({ admin: admin.name, channel: 'telegram', ok: !!data.ok, error: data.ok ? undefined : data.description })
          } catch (err: any) {
            results.push({ admin: admin.name, channel: 'telegram', ok: false, error: err.message })
          }
        }
      }

      if (alsoWhatsApp === true && channels.whatsapp && admin.phone) {
        const phoneId = settings.connectedWhatsAppPhoneId
        const token = settings.connectedWhatsAppToken
        const to = String(admin.phone).replace(/\D/g, '')
        if (!phoneId || !token || !to) {
          results.push({ admin: admin.name, channel: 'whatsapp', ok: false, error: 'WhatsApp no conectado o sin teléfono.' })
        } else {
          const link = conversationId ? `${APP_BASE_URL}/inbox?conversation=${conversationId}&botId=${botId}` : `${APP_BASE_URL}/inbox`

          const windowOpen = await hasOpenWhatsAppWindow(botId, to)
          let res = windowOpen
            ? await sendWhatsAppText({ phoneId, token, to, body: `🔔 ${message}\n\nVer conversación: ${link}` })
            : null
          if (!res || (!res.ok && res.errorCode === 131047)) {
            if (clientLabel === null) clientLabel = await clientLabelForConversation(conversationId)
            res = await sendAdminNoticeTemplate({ settings, phoneId, token, to, businessName: String(botRow.name || 'tu negocio'), clientLabel, message: String(message), link })
          }
          results.push({ admin: admin.name, channel: 'whatsapp', ok: res.ok, error: res.ok ? undefined : res.error })

          if (res.ok && res.wamid && conversationId) {
            try {
              await supabaseAdmin.from('messages').insert({
                conversation_id: conversationId, bot_id: botId, sender: 'bot', is_internal_note: true,
                content: `🔔 Aviso enviado a ${admin.name || 'un administrador'} por WhatsApp: ${String(message).slice(0, 500)}`,
                external_id: res.wamid,
                payload: superasistenteReply === true
                  ? { superasistente_admin_phone: to, superasistente_reminder: true, meta_message_id: res.wamid, ...(pickupHumanMode === true ? { pickup_human_mode: true } : {}) }
                  : { admin_notice: true, admin_notice_phone: to, admin_notice_text: String(message).slice(0, 1000), meta_message_id: res.wamid }
              })
            } catch (err) {
              console.error('NOTIFY_ADMINS: No se pudo guardar el aviso para preguntas del administrador:', err)
            }
          }
        }
      }

      if (channels.browser) {
        const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY
        if (!vapidPrivateKey || !VAPID_PUBLIC_KEY) {
          results.push({ admin: admin.name, channel: 'browser', ok: false, error: 'VAPID_PRIVATE_KEY no configurada.' })
        } else {
          webpush.setVapidDetails((process.env.VAPID_SUBJECT || 'mailto:admin@example.com'), VAPID_PUBLIC_KEY, vapidPrivateKey)
          const { data: subs } = await supabaseAdmin.from('push_subscriptions').select('*').eq('admin_id', admin.id)
          for (const sub of (subs || [])) {
            try {
              await webpush.sendNotification(sub.subscription, JSON.stringify({ title: 'ChatbotProIA', body: message, url: pushUrl }))
              results.push({ admin: admin.name, channel: 'browser', ok: true })
            } catch (err: any) {

              if (err.statusCode === 404 || err.statusCode === 410) {
                await supabaseAdmin.from('push_subscriptions').delete().eq('id', sub.id)
              }
              results.push({ admin: admin.name, channel: 'browser', ok: false, error: err.message })
            }
          }
        }
      }
    }

    const failedAdmins = eligible
      .map(a => String(a.name || '').trim())
      .filter(n => results.some(r => r.admin === n) && !results.some(r => r.admin === n && r.ok))
    if (failedAdmins.length > 0) {
      const detail = failedAdmins.map(n => `${n}: ${results.filter(r => r.admin === n).map(r => `${r.channel} (${String(r.error || 'falló').slice(0, 120)})`).join(', ')}`).join(' | ')
      await supabaseAdmin.from('bot_error_log').insert({
        bot_id: botId,
        conversation_id: conversationId || null,
        source: 'Notificaciones',
        category: 'general',
        node_name: null,
        error_message: `No le llegó el aviso "${String(message).slice(0, 120)}" a ${detail}`.slice(0, 2000)
      })
    }

    return NextResponse.json({ ok: true, results })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error inesperado al notificar administradores.' }, { status: 500 })
  }
}

async function clientLabelForConversation(conversationId: string | undefined): Promise<string> {
  if (!conversationId) return 'un cliente'
  const { data: conv } = await supabaseAdmin.from('conversations').select('contact_id').eq('id', conversationId).maybeSingle()
  if (!conv?.contact_id) return 'un cliente'
  const { data: c } = await supabaseAdmin.from('contacts').select('first_name, last_name, whatsapp_id').eq('id', conv.contact_id).maybeSingle()
  return [c?.first_name, c?.last_name].filter(Boolean).join(' ').trim() || c?.whatsapp_id || 'un cliente'
}
