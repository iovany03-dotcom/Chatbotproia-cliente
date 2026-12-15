import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { createWhatsAppTemplate } from '@/lib/whatsappTemplates'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const botId = searchParams.get('botId')
  if (!botId) return NextResponse.json({ error: 'Falta botId' }, { status: 400 })
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError

  const [{ data: bot, error }, { data: whatsappChannel }] = await Promise.all([
    supabaseAdmin.from('bots').select('settings').eq('id', botId).single(),
    supabaseAdmin
      .from('channels')
      .select('credentials')
      .eq('bot_id', botId)
      .eq('type', 'whatsapp')
      .limit(1)
      .maybeSingle()
  ])
  if (error || !bot) return NextResponse.json({ error: 'Bot no encontrado' }, { status: 404 })

  const settings = { ...(bot.settings || {}), ...(whatsappChannel?.credentials || {}) }
  const wabaId = settings.connectedWhatsAppWabaId
  const token = settings.connectedWhatsAppToken
  if (!wabaId || !token || token.endsWith('...')) {
    return NextResponse.json({ error: 'No hay un WhatsApp Business Account conectado.' }, { status: 400 })
  }

  const metaRes = await fetch(
    `https://graph.facebook.com/v18.0/${wabaId}/message_templates?fields=name,status,category,language,components&limit=100&access_token=${token}`
  )
  const metaData = await metaRes.json()
  if (!metaRes.ok || metaData.error) {
    return NextResponse.json({ error: metaData.error?.message || 'No se pudieron obtener las plantillas de Meta.' }, { status: 502 })
  }

  return NextResponse.json({ templates: metaData.data || [] })
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const botId = body?.botId
  const name = String(body?.name || '').trim()
  const language = String(body?.language || '').trim()
  const category = String(body?.category || 'UTILITY').trim()
  const bodyText = String(body?.bodyText || '').trim()
  const bodyExample: string[] = Array.isArray(body?.bodyExample) ? body.bodyExample.map((v: unknown) => String(v)) : []
  if (!botId) return NextResponse.json({ error: 'Falta botId' }, { status: 400 })
  if (!name || !language || !bodyText) {
    return NextResponse.json({ error: 'Falta el nombre, idioma o texto de la plantilla.' }, { status: 400 })
  }
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError

  const result = await createWhatsAppTemplate(botId, { name, language, category, bodyText, bodyExample })
  if (result.ok === false) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json({ id: result.id, status: result.status, category: result.category })
}
