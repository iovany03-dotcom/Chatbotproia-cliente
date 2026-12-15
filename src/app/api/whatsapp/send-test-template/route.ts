import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { sendWhatsAppTemplate } from '@/lib/channelDelivery'
import { getSuperassistantTemplate, type SuperassistantTemplateCase } from '@/lib/superassistantTemplates'
import { whatsappIdVariants } from '@/lib/conversationImport'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const botId = body?.botId
  const to = String(body?.to || '').replace(/\D/g, '')
  if (!botId) return NextResponse.json({ error: 'Falta botId' }, { status: 400 })
  if (!to) return NextResponse.json({ error: 'Falta el número de WhatsApp al que mandar la prueba.' }, { status: 400 })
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
  const phoneId = settings.connectedWhatsAppPhoneId
  const token = settings.connectedWhatsAppToken
  if (!phoneId || !token || token.endsWith('...')) {
    return NextResponse.json({ error: 'No hay un WhatsApp Business Account conectado.' }, { status: 400 })
  }

  const caseId: SuperassistantTemplateCase = ['nuevaPregunta', 'yaRespondida', 'cotizacionBorrador'].includes(body?.caseId) ? body.caseId : 'nuevaPregunta'
  const chosen = getSuperassistantTemplate(settings, caseId)
  const bodyText = 'Este es un mensaje de prueba de la plantilla de Superasistente — si te llegó, ya está funcionando.'
  const result = await sendWhatsAppTemplate({
    phoneId,
    token,
    to,
    templateName: chosen.name,
    language: chosen.language,
    bodyParams: caseId === 'yaRespondida' ? ['Prueba', 'un cliente de prueba'] : ['Prueba', bodyText]
  })
  if (!result.ok) {
    return NextResponse.json({ error: result.error || 'No se pudo mandar el mensaje de prueba.' }, { status: 502 })
  }

  try {
    const variants = whatsappIdVariants(to)
    const { data: contact } = await supabaseAdmin
      .from('contacts')
      .select('id')
      .eq('bot_id', botId)
      .in('whatsapp_id', variants)
      .maybeSingle()
    if (contact) {
      const { data: conversation } = await supabaseAdmin
        .from('conversations')
        .select('id')
        .eq('bot_id', botId)
        .eq('contact_id', contact.id)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (conversation) {
        await supabaseAdmin.from('messages').insert({
          conversation_id: conversation.id,
          bot_id: botId,
          sender: 'bot',
          content: `🦸 Nueva pregunta de Prueba:\n\n"${bodyText}"\n\nResponde citando este mensaje con la respuesta que le quieres dar al cliente.`,
          external_id: result.wamid
        })
      }
    }
  } catch (err) {
    console.error('SEND_TEST_TEMPLATE: Error guardando el mensaje en el Inbox:', err)
  }

  return NextResponse.json({ ok: true, wamid: result.wamid })
}
