import { NextResponse } from 'next/server'
import { runFlowEngine, logBotError, notifyAdminsOnNewLiveMessage } from '@/lib/flowEngine'
import { supabaseAdmin as supabase } from '@/lib/supabaseAdmin'
import { patchBotSettings } from '@/lib/botSettingsWrite'

export const maxDuration = 300

const RESPONSE_DELAY_MS: Record<string, number> = {
  '1 segundo': 1000,
  '2 segundos': 2000,
  '3 segundos': 3000,
  '5 segundos': 5000,
  '10 segundos': 10000,
  '15 segundos': 15000,
  '20 segundos': 20000,
  '25 segundos': 25000,
  '30 segundos': 30000
}
function parseResponseDelayMs(setting: string | undefined): number {
  return RESPONSE_DELAY_MS[setting || ''] || 0
}

export async function GET() {
  return new Response('OK', { status: 200 })
}

export async function POST(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const botId = searchParams.get('botId')
    const body = await request.json()

    const message = body.message
    const messageText: string | undefined = message?.text
    if (!botId || !message || !messageText) {
      return NextResponse.json({ status: 'ignored' }, { status: 200 })
    }

    const chatId = String(message.chat.id)

    const senderId = `tg_${chatId}`

    const { data: botRow } = await supabase.from('bots').select('id, status, settings').eq('id', botId).single()
    if (!botRow) return NextResponse.json({ status: 'ignored' }, { status: 200 })
    const botSettings = botRow.settings || {}
    const token = botSettings.connectedTelegramToken
    if (!token) {
      console.warn('TELEGRAM_WEBHOOK: Received update for a bot with no connected Telegram token.')
      return NextResponse.json({ status: 'ignored' }, { status: 200 })
    }

    const expectedSecret = botSettings.connectedTelegramSecretToken
    if (expectedSecret) {
      const gotSecret = request.headers.get('x-telegram-bot-api-secret-token')
      if (gotSecret !== expectedSecret) {
        console.warn('TELEGRAM_WEBHOOK: Token secreto inválido o ausente — payload rechazado.')
        return NextResponse.json({ status: 'ignored' }, { status: 200 })
      }
    }

    const startMatch = /^\/start\s+notify_(.+)$/i.exec(messageText.trim())
    if (startMatch) {
      const adminId = startMatch[1]
      const admins: any[] = Array.isArray(botSettings.admins) ? botSettings.admins : []
      const adminIndex = admins.findIndex(a => a.id === adminId)
      if (adminIndex === -1) {
        await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: '⚠️ No se encontró este administrador. Pide que te generen un nuevo enlace/QR de vinculación desde Ajustes → Administradores.' })
        })
        return NextResponse.json({ status: 'ignored' }, { status: 200 })
      }
      const linkedAdminId = admins[adminIndex]?.id
      await patchBotSettings(botId, fresh => {
        const freshAdmins: any[] = Array.isArray(fresh.admins) ? fresh.admins : []
        if (!freshAdmins.some(a => a?.id === linkedAdminId)) return null
        return {
          admins: freshAdmins.map(a => a?.id === linkedAdminId
            ? { ...a, telegramChatId: chatId, notifyChannels: { ...(a.notifyChannels || {}), telegram: true } }
            : a)
        }
      })
      await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: `✅ ¡Listo, ${admins[adminIndex].name}! A partir de ahora recibirás aquí las notificaciones de ChatbotProIA.` })
      })
      return NextResponse.json({ status: 'linked' }, { status: 200 })
    }

    const { data: channelRow } = await supabase.from('channels').select('id').eq('type', 'telegram').eq('bot_id', botId).maybeSingle()
    const channelId = channelRow?.id || null

    const tgFrom = message.from || {}
    const firstName = tgFrom.first_name || 'Usuario'
    const lastName = tgFrom.last_name || 'Telegram'

    let contact: any = null
    try {
      const { data: contacts } = await supabase.from('contacts').select('*').eq('whatsapp_id', senderId)
      if (contacts && contacts.length > 0) {
        contact = contacts[0]
      } else {
        const { data: newContact, error: createContactError } = await supabase
          .from('contacts')
          .insert({ first_name: firstName, last_name: lastName, whatsapp_id: senderId, source_channel: 'telegram', bot_id: botId })
          .select('*').single()
        if (createContactError) console.error('TELEGRAM_WEBHOOK: Error creating contact:', createContactError)
        else contact = newContact
      }
    } catch (err) {
      console.error('TELEGRAM_WEBHOOK: Exception querying/creating contact:', err)
    }
    if (!contact) return NextResponse.json({ status: 'error' }, { status: 200 })

    let conversation: any = null
    try {
      const { data: convs } = await supabase.from('conversations').select('*').eq('contact_id', contact.id)
      if (convs && convs.length > 0) {
        conversation = convs[0]
      } else {
        const { data: newConv, error: createConvError } = await supabase
          .from('conversations')
          .insert({
            contact_id: contact.id,
            channel_id: channelId,
            bot_id: botId,
            status: 'bot',
            last_message_preview: messageText,
            last_message_at: new Date().toISOString()
          })
          .select('*').single()
        if (createConvError) console.error('TELEGRAM_WEBHOOK: Error creating conversation:', createConvError)
        else conversation = newConv
      }
    } catch (err) {
      console.error('TELEGRAM_WEBHOOK: Exception handling conversation:', err)
    }
    if (!conversation) return NextResponse.json({ status: 'error' }, { status: 200 })

    try {
      const { error: insertError } = await supabase
        .from('messages').insert({ conversation_id: conversation.id, bot_id: botId, sender: 'contact', content: messageText })
      if (insertError) console.error('TELEGRAM_WEBHOOK: Error saving user message:', insertError)
    } catch (err) {
      console.error('TELEGRAM_WEBHOOK: Exception saving user message:', err)
    }

    if (conversation.status !== 'bot') {

      try {
        const displayName = [firstName, lastName].filter(Boolean).join(' ').trim() || 'Usuario'
        await notifyAdminsOnNewLiveMessage(botId, botSettings, displayName, messageText, conversation.id, conversation.assigned_admin_ids)
      } catch (err) {
        console.error('TELEGRAM_WEBHOOK: Error checking live-message admin notification:', err)
      }
      return NextResponse.json({ status: 'success' }, { status: 200 })
    }

    try {
      const delayMs = parseResponseDelayMs(botSettings.responseDelay)
      let userMessageForEngine = messageText

      let myDeadline: number | undefined
      let bufferedImageUrls: string[] = []

      if (delayMs > 0) {
        myDeadline = Date.now() + delayMs
        await supabase.from('conversations').update({ pending_response_at: new Date(myDeadline).toISOString() }).eq('id', conversation.id)
        await new Promise(resolve => setTimeout(resolve, delayMs))

        const { data: latestConv } = await supabase.from('conversations').select('pending_response_at').eq('id', conversation.id).single()
        const latestDeadline = latestConv?.pending_response_at ? new Date(latestConv.pending_response_at).getTime() : 0
        if (latestDeadline > myDeadline) {
          return NextResponse.json({ status: 'superseded' }, { status: 200 })
        }
      }

      const { data: lastBotMsgRow } = await supabase
        .from('messages').select('created_at').eq('conversation_id', conversation.id).eq('sender', 'bot')
        .order('created_at', { ascending: false }).limit(1).single()
      const sinceTs = lastBotMsgRow?.created_at || '1970-01-01T00:00:00Z'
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
        botId,
        userMessage: userMessageForEngine,
        staleCheck: myDeadline !== undefined ? { myDeadline } : undefined,
        extraReceivedImageUrls: bufferedImageUrls
      })

      for (const reply of replies) {

        if (reply.delayMs) await new Promise(resolve => setTimeout(resolve, reply.delayMs))
        if (reply.content?.trim()) {
          const sendRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, text: reply.content })
          })
          if (!sendRes.ok) {
            const errText = await sendRes.text()
            console.error('TELEGRAM_WEBHOOK: Failed to send text:', errText)
            await logBotError({ botId: botId as string, conversationId: conversation.id, source: 'Telegram API', error: errText })
          }
        }
        for (const att of (reply.attachments || [])) {
          if (att.type === 'location') {
            const sendLocRes = await fetch(`https://api.telegram.org/bot${token}/sendLocation`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ chat_id: chatId, latitude: att.latitude, longitude: att.longitude })
            })
            if (!sendLocRes.ok) {
              const errText = await sendLocRes.text()
              console.error('TELEGRAM_WEBHOOK: Failed to send location:', errText)
              await logBotError({ botId: botId as string, conversationId: conversation.id, source: 'Telegram API', error: errText })
            }
            continue
          }
          const method = att.type === 'image' ? 'sendPhoto' : att.type === 'video' ? 'sendVideo' : att.type === 'audio' ? 'sendAudio' : 'sendDocument'
          const field = att.type === 'image' ? 'photo' : att.type
          const sendMediaRes = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, [field]: att.url, ...(att.name ? { caption: att.name } : {}) })
          })
          if (!sendMediaRes.ok) {
            const errText = await sendMediaRes.text()
            console.error('TELEGRAM_WEBHOOK: Failed to send media:', errText)
            await logBotError({ botId: botId as string, conversationId: conversation.id, source: 'Telegram API', error: errText })
          }
        }
      }
    } catch (engineErr: any) {

      console.error('TELEGRAM_WEBHOOK: Flow engine error:', engineErr)
      await logBotError({ botId: botId as string, conversationId: conversation.id, source: 'Flow Engine', error: engineErr?.message || String(engineErr) })
    }

    return NextResponse.json({ status: 'success' }, { status: 200 })
  } catch (error) {
    console.error('TELEGRAM_WEBHOOK: Error parsing payload:', error)
    return NextResponse.json({ status: 'error' }, { status: 200 })
  }
}
