import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { computeNextSendAt } from '@/lib/sequences'
import { deliverFlowReplies, isDeliverableChannelType, sendWhatsAppTemplate } from '@/lib/channelDelivery'
import { callAIProvider, resolveToolProviderModel, logAIUsage, type AIChatTurn } from '@/lib/aiProviders'
import { logBotError } from '@/lib/flowEngine'
import { formatNowForAIPrompt } from '@/lib/timezone'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  return GET(req)
}

export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization')
  const secrets = [process.env.EMAIL_POLL_SECRET, process.env.CRON_SECRET].filter(Boolean)
  if (secrets.length > 0 && !secrets.some(s => authHeader === `Bearer ${s}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const nowIso = new Date().toISOString()
  const { data: due, error } = await supabaseAdmin
    .from('conversations')
    .select('id, bot_id, contact_id, channel_id, followup_step, status')
    .not('followup_next_at', 'is', null)
    .lte('followup_next_at', nowIso)
    .limit(100)
  if (error) {
    console.error('CRON_FOLLOW_UP: Error fetching due conversations:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  let sent = 0
  let skipped = 0
  let failed = 0

  for (const conv of due || []) {
    try {

      await supabaseAdmin.from('conversations').update({ followup_next_at: null }).eq('id', conv.id)

      const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', conv.bot_id).maybeSingle()
      const botSettings = bot?.settings || {}
      if (botSettings.accountSuspended?.active === true) {
        skipped++
        continue
      }

      if (conv.status && conv.status !== 'bot') {
        skipped++
        continue
      }
      const steps: { delay: string; prompt?: string; template?: { name: string; language: string; bodyText?: string } }[] = Array.isArray(botSettings.aiTools?.followUpSteps) ? botSettings.aiTools.followUpSteps : []
      if (!botSettings.aiTools?.followUp || steps.length === 0) {
        skipped++
        continue
      }
      const currentStep = steps[conv.followup_step]

      const { data: contact } = await supabaseAdmin
        .from('contacts')
        .select('id, first_name, last_name, email, whatsapp_id, variables')
        .eq('id', conv.contact_id)
        .maybeSingle()
      if (!contact) {
        skipped++
        continue
      }

      let channel: any = null
      if (conv.channel_id) {
        const { data } = await supabaseAdmin.from('channels').select('*').eq('id', conv.channel_id).maybeSingle()
        channel = data
      }
      if (!channel || !isDeliverableChannelType(channel.type)) {
        skipped++
        continue
      }

      let windowClosed = false
      if (channel.type !== 'email') {
        const { data: lastInbound } = await supabaseAdmin
          .from('messages')
          .select('created_at')
          .eq('conversation_id', conv.id)
          .eq('sender', 'contact')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        const lastInboundMs = lastInbound?.created_at ? new Date(lastInbound.created_at).getTime() : 0
        windowClosed = !lastInboundMs || Date.now() - lastInboundMs > META_WINDOW_SAFE_MS
      }

      const stepTemplate = currentStep?.template?.name && currentStep?.template?.language ? currentStep.template : null
      const followUpTemplate = stepTemplate || botSettings.aiTools?.followUpTemplate
      const canUseTemplate = channel.type === 'whatsapp' && !!followUpTemplate?.name && !!followUpTemplate?.language
      if (windowClosed && !canUseTemplate) {
        skipped++
        continue
      }
      if (windowClosed) {

        const sinceIso = new Date(Date.now() - RECENT_TEMPLATE_MS).toISOString()
        const { data: recentTemplate } = await supabaseAdmin
          .from('messages')
          .select('id')
          .eq('conversation_id', conv.id)
          .not('payload->whatsapp_template', 'is', null)
          .gte('created_at', sinceIso)
          .limit(1)
        if (recentTemplate && recentTemplate.length > 0) {
          skipped++
          continue
        }
      }

      const { data: historyRows } = await supabaseAdmin
        .from('messages')
        .select('sender, content, created_at')
        .eq('conversation_id', conv.id)
        .or('is_internal_note.is.null,is_internal_note.eq.false')
        .order('created_at', { ascending: false })
        .limit(20)
      const historyMsgs = (historyRows || [])
        .reverse()
        .filter((m: any) => (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && m.content?.trim())
      if (historyMsgs.length === 0 || historyMsgs[historyMsgs.length - 1].sender === 'contact') {

        skipped++
        continue
      }

      const lastContactMsg = [...historyMsgs].reverse().find((m: any) => m.sender === 'contact')
      if (lastContactMsg && isClosingMessage(lastContactMsg.content)) {
        skipped++
        continue
      }

      if (alreadyBooked(contact, historyMsgs)) {
        skipped++
        continue
      }
      const history: AIChatTurn[] = historyMsgs.map((m: any) => ({
        role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' : 'user',
        content: m.content
      }))

      const toolCfg = resolveToolProviderModel(botSettings, 'followUp')
      if (!toolCfg) {

        skipped++
        continue
      }

      const businessPrompt = await findMainFlowAiPrompt(conv.bot_id, botSettings)
      const specialCondition = String(currentStep?.prompt || '').trim()
      const followUpInstruction = specialCondition
        ? buildConditionalFollowUpInstruction(specialCondition)
        : FOLLOW_UP_INSTRUCTION
      const systemPrompt = `${businessPrompt || 'Eres el asistente virtual de este negocio.'}\n\n${followUpInstruction}`

      const { text, usage } = await callAIProvider({
        provider: toolCfg.provider,
        apiKey: toolCfg.apiKey,
        model: toolCfg.model,
        systemPrompt,
        history,
        userMessage: 'El cliente no ha respondido desde el último mensaje. Escribe TÚ el mensaje de seguimiento ahora.',
        temperature: 0.7,
        maxTokens: 300,

        volatileContext: `Fecha y hora actual: ${formatNowForAIPrompt(botSettings?.timezone || 'America/Mexico_City')}. Úsala para saber si la fecha del evento del cliente ya pasó o es hoy.`,

        longCache: true,
        ...(businessPrompt ? { cacheablePrefix: businessPrompt } : {})
      })
      await logAIUsage(supabaseAdmin, { botId: conv.bot_id, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow', conversationId: conv.id })

      if (!text?.trim() || text.includes(NO_SEND_TOKEN)) {
        skipped++
        continue
      }

      if (windowClosed) {

        const sentTemplate = await sendFollowUpTemplate({ conv, channel, contact, template: followUpTemplate })
        if (!sentTemplate) {
          failed++
          continue
        }
        const nextIdx = conv.followup_step + 1
        const nextTemplateStep = steps[nextIdx]
        await supabaseAdmin.from('conversations').update({
          followup_step: nextIdx,
          followup_next_at: nextTemplateStep ? computeNextSendAt(nextTemplateStep.delay) : null
        }).eq('id', conv.id)
        sent++
        continue
      }

      const followUpText = text.trim()
      const { data: savedMsg } = await supabaseAdmin.from('messages').insert({
        conversation_id: conv.id,
        bot_id: conv.bot_id,
        sender: 'bot',
        content: followUpText
      }).select('id').single()

      const recipientId = channel.type === 'email'
        ? contact.email
        : channel.type === 'instagram' && contact.variables?.instagramSendId
          ? contact.variables.instagramSendId
          : contact.whatsapp_id
      if (!recipientId) {
        skipped++
        continue
      }

      await deliverFlowReplies({
        channel,
        recipientId,
        replies: [{ content: followUpText, messageId: savedMsg?.id || null }],
        botId: conv.bot_id,
        conversationId: conv.id
      })

      const nextStepIndex = conv.followup_step + 1
      const nextStep = steps[nextStepIndex]
      await supabaseAdmin.from('conversations').update({
        last_message_preview: text.trim(),
        last_message_at: new Date().toISOString(),
        followup_step: nextStepIndex,
        followup_next_at: nextStep ? computeNextSendAt(nextStep.delay) : null
      }).eq('id', conv.id)

      sent++
    } catch (err: any) {
      console.error('CRON_FOLLOW_UP: Exception processing conversation', conv.id, err)
      await logBotError({ botId: conv.bot_id, conversationId: conv.id, source: 'Seguimiento IA', error: err })
      failed++
    }
  }

  return NextResponse.json({ ok: true, processed: (due || []).length, sent, skipped, failed })
}

const FOLLOW_UP_INSTRUCTION = `INSTRUCCIÓN DE SEGUIMIENTO (no es un mensaje del cliente): el cliente dejó de responder después del último mensaje de arriba. Escribe un mensaje de seguimiento breve (1-3 líneas), natural y no insistente, que retome el tema real de la conversación — no un genérico "¿sigues ahí?". No repitas textualmente lo que ya dijiste antes. No firmes el mensaje ni menciones que es un "seguimiento automático". Responde en el mismo idioma que usó el cliente.`

const NO_SEND_TOKEN = '__NO_SEGUIMIENTO__'

const CLOSING_PATTERNS: RegExp[] = [
  /\bya (lo |la |los |las )?(resolvi|resolvimos|solucione|conseguimos|consegui|encontre|encontramos|contrate|contratamos|rente|rentamos)\b/,
  /\bya (quedo|esta) (resuelto|solucionado)\b/,
  /\bya (tengo|tenemos) (proveedor|quien)\b/,
  /\bya no (me |nos )?(interesa|lo necesito|la necesito|lo ocupo|lo ocupamos|es necesario)\b/,
  /\bno (me |nos )?interesa\b/,
  /\bno (me |nos )?(escriban|escribas|manden|mandes|contacten|contactes)\b/
]

const CONTRACT_VARIABLE_KEYS = ['numero_contrato', 'contrato', 'contract_number', 'numeroContrato']
const PAID_PATTERNS: RegExp[] = [
  /\bcomprobante\b/,
  /\b(liquide|liquidando|liquidacion|liquidado|liquida(r)? (el|la|mi)?)/,
  /\b(ya )?(pague|pagamos|deposite|depositamos|transferi|transferimos)\b/,
  /\b(mi|el|nuestro) anticipo\b/,
  /\bya (aparte|apartamos|reserve|reservamos)\b/
]
function alreadyBooked(contact: any, historyMsgs: { sender: string; content: string }[]): boolean {
  const vars = contact?.variables || {}
  if (CONTRACT_VARIABLE_KEYS.some(k => String(vars?.[k] ?? '').trim())) return true
  return historyMsgs.some(m => {
    if (m.sender !== 'contact') return false
    const t = String(m.content || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    return PAID_PATTERNS.some(re => re.test(t))
  })
}

function isClosingMessage(text: string): boolean {
  const normalized = String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  return CLOSING_PATTERNS.some(re => re.test(normalized))
}

const META_WINDOW_SAFE_MS = (24 * 60 - 10) * 60 * 1000

const RECENT_TEMPLATE_MS = 20 * 60 * 60 * 1000

async function sendFollowUpTemplate(opts: {
  conv: { id: string; bot_id: string }
  channel: any
  contact: { first_name?: string | null; whatsapp_id?: string | null }
  template: { name: string; language: string; bodyText?: string }
}): Promise<boolean> {
  const phoneId = opts.channel.credentials?.connectedWhatsAppPhoneId
  const token = opts.channel.credentials?.connectedWhatsAppToken
  if (!phoneId || !token || !opts.contact.whatsapp_id) return false
  const firstName = String(opts.contact.first_name || '').trim().split(/\s+/)[0] || 'hola'
  const result = await sendWhatsAppTemplate({
    phoneId,
    token,
    to: opts.contact.whatsapp_id,
    templateName: opts.template.name,
    language: opts.template.language,
    bodyParams: [firstName]
  })
  const rendered = String(opts.template.bodyText || `[Plantilla: ${opts.template.name}]`).replace('{{1}}', firstName)
  if (!result.ok) {
    await supabaseAdmin.from('messages').insert({
      conversation_id: opts.conv.id,
      bot_id: opts.conv.bot_id,
      sender: 'bot',
      is_internal_note: true,
      content: `⚠️ [Seguimiento]: No se pudo mandar la plantilla "${opts.template.name}" (ventana de 24 h cerrada): ${String(result.error || '').slice(0, 200)}`
    })
    return false
  }
  const nowIso = new Date().toISOString()
  await supabaseAdmin.from('messages').insert({
    conversation_id: opts.conv.id,
    bot_id: opts.conv.bot_id,
    sender: 'bot',
    content: rendered,
    payload: { whatsapp_template: { name: opts.template.name, language: opts.template.language }, ...(result.wamid ? { meta_message_id: result.wamid } : {}) }
  })
  await supabaseAdmin.from('conversations').update({ last_message_preview: rendered, last_message_at: nowIso }).eq('id', opts.conv.id)
  return true
}

function buildConditionalFollowUpInstruction(condition: string): string {
  return `INSTRUCCIÓN DE SEGUIMIENTO CONDICIONAL (no es un mensaje del cliente): el cliente dejó de responder después del último mensaje de arriba. Este seguimiento SOLO debe mandarse cuando se cumple esta condición específica, definida por el negocio: "${condition}". Evalúa la conversación real de arriba contra esa condición.\n- Si SÍ se cumple: escribe un mensaje de seguimiento breve (1-3 líneas), natural y no insistente, que retome el tema real de la conversación siguiendo esa condición. No repitas textualmente lo que ya dijiste antes. No firmes el mensaje ni menciones que es un "seguimiento automático". Responde en el mismo idioma que usó el cliente.\n- Si NO se cumple: responde ÚNICAMENTE con este texto exacto y nada más, sin comillas ni explicación: ${NO_SEND_TOKEN}`
}

async function findMainFlowAiPrompt(botId: string, botSettings: any): Promise<string> {
  const flowId = botSettings?.fallbackFlow
  if (!flowId) return ''
  const { data: flow } = await supabaseAdmin.from('flows').select('nodes').eq('id', flowId).eq('bot_id', botId).maybeSingle()
  for (const node of flow?.nodes || []) {
    if (node.type !== 'actionsNode') continue
    const aiAction = (node.data?.actions || []).find((a: any) =>
      a.type === 'aiResponse' || a.type === 'openai' || a.type === 'gemini' || a.type === 'deepseek'
    )
    if (aiAction?.prompt) return String(aiAction.prompt)
  }
  return ''
}
