import { NextResponse } from 'next/server'
import { randomBytes } from 'crypto'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { APP_BASE_URL } from '@/lib/appConfig'
import { requireBotAccess } from '@/lib/internalAuth'

export async function POST(request: Request) {
  try {
    const { botId, token } = await request.json()
    if (!botId || !token || !token.trim()) {
      return NextResponse.json({ error: 'Falta botId o token.' }, { status: 400 })
    }
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError
    const cleanToken = token.trim()

    const meRes = await fetch(`https://api.telegram.org/bot${cleanToken}/getMe`)
    const meData = await meRes.json()
    if (!meRes.ok || !meData.ok) {
      return NextResponse.json({ error: 'Token inválido. Verifica que lo copiaste completo desde @BotFather.' }, { status: 400 })
    }
    const bot = meData.result

    const secretToken = randomBytes(24).toString('hex')
    const webhookUrl = `${APP_BASE_URL}/api/webhooks/telegram?botId=${botId}`
    const setWebhookRes = await fetch(`https://api.telegram.org/bot${cleanToken}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: webhookUrl, allowed_updates: ['message'], secret_token: secretToken })
    })
    const setWebhookData = await setWebhookRes.json()
    if (!setWebhookRes.ok || !setWebhookData.ok) {
      return NextResponse.json({ error: setWebhookData.description || 'No se pudo registrar el webhook con Telegram.' }, { status: 502 })
    }

    const { data: existing } = await supabaseAdmin.from('channels').select('id').eq('type', 'telegram').eq('bot_id', botId)
    const credentials = {
      connectedTelegramToken: cleanToken,
      connectedTelegramSecretToken: secretToken,
      connectedTelegramBotId: bot.id,
      connectedTelegramBotUsername: bot.username,
      connectedTelegramBotName: bot.first_name
    }
    if (existing && existing.length > 0) {
      await supabaseAdmin.from('channels').update({ credentials }).eq('id', existing[0].id)
    } else {

      await supabaseAdmin.from('channels').insert({ type: 'telegram', name: bot.first_name || 'Telegram Bot', credentials, bot_id: botId })
    }

    return NextResponse.json({ ok: true, username: bot.username, firstName: bot.first_name, id: bot.id })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error inesperado al conectar Telegram.' }, { status: 500 })
  }
}
