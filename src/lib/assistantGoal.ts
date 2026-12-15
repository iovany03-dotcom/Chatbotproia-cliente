import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { APP_BASE_URL } from '@/lib/appConfig'
import { internalFetchHeaders } from '@/lib/internalAuth'
import { deliverFlowReplies, isDeliverableChannelType } from '@/lib/channelDelivery'
import { callAIProvider, resolveToolProviderModel, logAIUsage, type AIChatTurn } from '@/lib/aiProviders'
import { findMainFlowAiAction, applyFixedMarkers } from '@/lib/superassistantTools'
import { botCan } from '@/lib/billing'
import { formatNowForAIPrompt } from '@/lib/timezone'
import { logBotError } from '@/lib/flowEngine'

export type GoalStatus = 'active' | 'achieved' | 'needs_help' | 'cancelled' | 'stopped'

export interface AssistantGoal {
  id: string
  bot_id: string
  conversation_id: string
  goal: string
  context: string | null
  status: GoalStatus
  max_turns: number
  turns_used: number
  created_by: string | null
  result: string | null
  created_at: string
  updated_at: string
  finished_at: string | null
}

export const GOAL_DEFAULT_MAX_TURNS = 8
export const GOAL_MAX_TURNS_LIMIT = 20

const GOAL_DEBOUNCE_MS = 4000

const GOAL_COLUMNS = 'id, bot_id, conversation_id, goal, context, status, max_turns, turns_used, created_by, result, created_at, updated_at, finished_at'

export async function getActiveGoal(conversationId: string): Promise<AssistantGoal | null> {
  const { data } = await supabaseAdmin.from('assistant_goals').select(GOAL_COLUMNS).eq('conversation_id', conversationId).eq('status', 'active').maybeSingle()
  return (data as AssistantGoal) || null
}

export async function getLatestGoal(conversationId: string): Promise<AssistantGoal | null> {
  const { data } = await supabaseAdmin
    .from('assistant_goals').select(GOAL_COLUMNS)
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  return (data as AssistantGoal) || null
}

async function finishGoal(goalId: string, status: Exclude<GoalStatus, 'active'>, result: string): Promise<void> {
  await supabaseAdmin.from('assistant_goals').update({
    status,
    result: result.slice(0, 1000),
    finished_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  }).eq('id', goalId).eq('status', 'active')
}

async function internalNote(botId: string, conversationId: string, content: string): Promise<void> {
  await supabaseAdmin.from('messages').insert({
    conversation_id: conversationId, bot_id: botId, sender: 'bot', is_internal_note: true, content
  })
}

export async function cancelActiveGoal(conversationId: string, reason: string, status: 'cancelled' | 'stopped' = 'cancelled'): Promise<boolean> {
  const goal = await getActiveGoal(conversationId)
  if (!goal) return false
  await finishGoal(goal.id, status, reason)
  await internalNote(goal.bot_id, conversationId, `🎯 [Objetivo de asistente]: Detenido — ${reason}. Objetivo: "${goal.goal}"`)
  return true
}

async function notifyGoalAdmins(opts: { botId: string; botSettings: any; conversationId: string; message: string; extraName?: string | null }): Promise<void> {
  try {
    const admins: any[] = Array.isArray(opts.botSettings?.admins) ? opts.botSettings.admins : []
    let names: string[] = (Array.isArray(opts.botSettings?.aiTools?.superasistenteRecipients) ? opts.botSettings.aiTools.superasistenteRecipients : [])
      .map((n: string) => String(n).trim()).filter(Boolean)
    if (names.length === 0) names = admins.filter(a => a?.role === 'Owner' && a?.name).map(a => String(a.name).trim())
    if (opts.extraName && !names.includes(opts.extraName.trim())) names.push(opts.extraName.trim())
    if (names.length === 0) return
    await fetch(`${APP_BASE_URL}/api/notifications/notify-admins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
      body: JSON.stringify({ botId: opts.botId, admins: names, message: opts.message, conversationId: opts.conversationId, whatsapp: true })
    })
  } catch (err) {
    console.error('ASSISTANT_GOAL: Error avisando a los administradores:', err)
  }
}

export type StartGoalResult = { ok: true; goal: AssistantGoal } | { ok: false; error: string; status: number }

export async function startGoal(opts: {
  botId: string
  conversationId: string
  goal: string
  context?: string
  maxTurns?: number
  createdBy?: string
  startNow?: boolean
}): Promise<StartGoalResult> {
  const goalText = String(opts.goal || '').trim()
  if (goalText.length < 5) return { ok: false, error: 'Escribe el objetivo (mínimo unas palabras).', status: 400 }
  if (goalText.length > 1500) return { ok: false, error: 'El objetivo es demasiado largo (máximo 1,500 caracteres).', status: 400 }
  const contextText = String(opts.context || '').trim().slice(0, 4000)

  const { data: bot } = await supabaseAdmin.from('bots').select('name, settings').eq('id', opts.botId).maybeSingle()
  if (!bot) return { ok: false, error: 'Bot no encontrado.', status: 404 }
  if (bot.settings?.aiTools?.assistantGoal !== true) {
    return { ok: false, error: 'La herramienta "Objetivo de asistente" está apagada — enciéndela en Súper Asistente.', status: 400 }
  }
  if (!(await botCan(opts.botId, 'superAssistant'))) {
    return { ok: false, error: 'Tu paquete no incluye Súper Asistente (disponible desde Business).', status: 403 }
  }
  if (!resolveToolProviderModel(bot.settings || {}, 'superasistente')) {
    return { ok: false, error: 'No hay ninguna cuenta de IA conectada — conéctala en Ajustes.', status: 400 }
  }

  const { data: conv } = await supabaseAdmin.from('conversations').select('id, status, channel_id').eq('id', opts.conversationId).eq('bot_id', opts.botId).maybeSingle()
  if (!conv) return { ok: false, error: 'Conversación no encontrada.', status: 404 }

  const { data: goalChannel } = conv.channel_id
    ? await supabaseAdmin.from('channels').select('type').eq('id', conv.channel_id).maybeSingle()
    : { data: null }
  if (!goalChannel || !['whatsapp', 'instagram', 'facebook'].includes(goalChannel.type)) {
    return { ok: false, error: 'El Objetivo de asistente funciona en conversaciones de WhatsApp, Instagram y Messenger.', status: 400 }
  }
  if (await getActiveGoal(opts.conversationId)) {
    return { ok: false, error: 'Esta conversación ya tiene un objetivo activo. Cancélalo primero para poner otro.', status: 409 }
  }

  const configuredMax = Number(bot.settings?.aiTools?.assistantGoalMaxTurns)
  const maxTurns = Math.min(GOAL_MAX_TURNS_LIMIT, Math.max(1,
    Math.round(Number(opts.maxTurns) || configuredMax || GOAL_DEFAULT_MAX_TURNS)))

  const { data: created, error } = await supabaseAdmin.from('assistant_goals').insert({
    bot_id: opts.botId,
    conversation_id: opts.conversationId,
    goal: goalText,
    context: contextText || null,
    max_turns: maxTurns,
    created_by: opts.createdBy?.trim() || null
  }).select(GOAL_COLUMNS).single()
  if (error || !created) return { ok: false, error: error?.message || 'No se pudo crear el objetivo.', status: 500 }
  const goal = created as AssistantGoal

  let handedOver = ''
  if (conv.status !== 'bot') {
    await supabaseAdmin.from('conversations').update({ status: 'bot' }).eq('id', opts.conversationId)
    handedOver = ' La conversación pasó a Modo Bot para que la IA la lleve.'
  }
  await internalNote(opts.botId, opts.conversationId,
    `🎯 [Objetivo de asistente]${opts.createdBy ? ` — ${opts.createdBy}` : ''}: "${goalText}"${contextText ? `\nContexto: ${contextText}` : ''}\n(máximo ${maxTurns} mensajes.)${handedOver}`)

  if (opts.startNow !== false) {

    runGoalTurn(goal.id, 'start').catch(err => console.error('ASSISTANT_GOAL: Error en el primer turno:', err))
  }
  return { ok: true, goal }
}

export async function handleInboundForGoal(opts: { botId: string; conversationId: string }): Promise<boolean> {
  try {
    const goal = await getActiveGoal(opts.conversationId)
    if (!goal) return false
    const { data: conv } = await supabaseAdmin.from('conversations').select('status').eq('id', opts.conversationId).maybeSingle()
    if (!conv) return false
    if (conv.status !== 'bot') {
      await finishGoal(goal.id, 'stopped', 'El bot se pausó (un humano tomó la conversación).')
      await internalNote(opts.botId, opts.conversationId, `🎯 [Objetivo de asistente]: Detenido — el bot se pausó. Objetivo: "${goal.goal}"`)
      return false
    }

    const myDeadline = Date.now() + GOAL_DEBOUNCE_MS
    await supabaseAdmin.from('conversations').update({ pending_response_at: new Date(myDeadline).toISOString() }).eq('id', opts.conversationId)
    await new Promise(resolve => setTimeout(resolve, GOAL_DEBOUNCE_MS))
    const { data: latest } = await supabaseAdmin.from('conversations').select('pending_response_at').eq('id', opts.conversationId).maybeSingle()
    const latestDeadline = latest?.pending_response_at ? new Date(latest.pending_response_at).getTime() : 0
    if (latestDeadline > myDeadline) return true

    await runGoalTurn(goal.id, 'client_message')
    return true
  } catch (err) {
    console.error('ASSISTANT_GOAL: Error atendiendo el mensaje del cliente:', err)
    await logBotError({ botId: opts.botId, conversationId: opts.conversationId, source: 'Objetivo de asistente', error: err })
    return true
  }
}

type GoalDecision = {
  accion: 'mensaje' | 'objetivo_cumplido' | 'pedir_ayuda' | 'esperar'
  mensaje: string
  resumen: string
}

function parseDecision(text: string): GoalDecision | null {
  const match = (text || '').match(/\{[\s\S]*\}/)
  if (!match) return null
  try {
    const parsed = JSON.parse(match[0])
    const accion = ['mensaje', 'objetivo_cumplido', 'pedir_ayuda', 'esperar'].includes(parsed?.accion) ? parsed.accion : null
    if (!accion) return null
    return { accion, mensaje: String(parsed?.mensaje || '').trim(), resumen: String(parsed?.resumen || '').trim() }
  } catch {
    return null
  }
}

function buildGoalInstructions(goal: AssistantGoal, turnsLeft: number): string {
  return `###IMPORTANT — OBJETIVO ASIGNADO POR TU ADMINISTRADOR (REGLA CRÍTICA, tiene prioridad sobre el flujo normal de tu prompt de negocio):
Tu administrador te puso UN objetivo en esta conversación. Mientras esté activo, tu única tarea al hablar con el cliente es lograrlo.

OBJETIVO: "${goal.goal}"
${goal.context ? `CONTEXTO que te dio tu administrador: "${goal.context}"\n` : ''}
Te quedan como máximo ${turnsLeft} mensaje${turnsLeft === 1 ? '' : 's'} para lograrlo.

Cómo trabajar:
- Lee la conversación completa: no pidas nada que el cliente ya te dio ni repitas lo que ya dijiste.
- Avanza UN paso a la vez, con UN solo mensaje breve y natural, con el tono del negocio. Si el objetivo necesita varios datos, pídelos de uno en uno.
- Usa SOLO la información de tu prompt de negocio y del contexto. Nunca inventes precios, fechas, disponibilidad, políticas ni promesas. No des descuentos ni excepciones y no confirmes horarios de montaje/entrega.
- No sigas el flujo normal de tu prompt (contrato, formulario, cuentas, cotización completa…) salvo que el objetivo lo pida.
- No saludes de nuevo ni te presentes: la conversación ya está en curso. No menciones al "administrador", al "objetivo" ni que eres una herramienta.

Decide UNA de estas acciones y responde ÚNICAMENTE con JSON válido, sin texto extra:
{"accion":"mensaje","mensaje":"<lo que le escribes al cliente ahora>","resumen":""}  → todavía falta para lograr el objetivo.
{"accion":"objetivo_cumplido","mensaje":"<cierre breve y natural para el cliente (puede ir vacío)>","resumen":"<qué se logró, con los datos concretos que dio el cliente>"}  → SOLO cuando el cliente ya dio/confirmó EXPLÍCITAMENTE lo que pedía el objetivo. No lo declares por suposición.
{"accion":"pedir_ayuda","mensaje":"<mensaje breve y amable al cliente avisando que una persona del equipo lo atenderá (puede ir vacío)>","resumen":"<por qué necesitas a una persona>"}  → si el cliente pregunta algo que no sabes responder, pide un descuento/excepción/dinero, se molesta, rechaza el objetivo, pide hablar con una persona, o ves que no vas a lograrlo.
{"accion":"esperar","mensaje":"","resumen":""}  → si NO hace falta escribirle ahora (p. ej. el cliente solo dio las gracias y todavía no toca tu siguiente paso, o el último mensaje ya es tuyo y espera su respuesta).`
}

export async function runGoalTurn(goalId: string, reason: 'start' | 'client_message'): Promise<void> {
  const { data: goalRow } = await supabaseAdmin.from('assistant_goals').select(GOAL_COLUMNS).eq('id', goalId).maybeSingle()
  const goal = goalRow as AssistantGoal | null
  if (!goal || goal.status !== 'active') return
  const botId = goal.bot_id
  const conversationId = goal.conversation_id

  const { data: bot } = await supabaseAdmin.from('bots').select('name, settings').eq('id', botId).maybeSingle()
  const botSettings = bot?.settings || {}
  if (botSettings?.aiTools?.assistantGoal !== true || !(await botCan(botId, 'superAssistant'))) {
    await finishGoal(goal.id, 'stopped', 'La herramienta se apagó.')
    await internalNote(botId, conversationId, '🎯 [Objetivo de asistente]: Detenido — la herramienta está apagada.')
    return
  }
  const toolCfg = resolveToolProviderModel(botSettings, 'superasistente')
  if (!toolCfg) {
    await logBotError({ botId, conversationId, source: 'Objetivo de asistente', error: 'No hay ninguna cuenta de IA conectada.' })
    return
  }

  const { data: conv } = await supabaseAdmin.from('conversations').select('id, contact_id, channel_id, status').eq('id', conversationId).maybeSingle()
  if (!conv || conv.status !== 'bot') {
    await finishGoal(goal.id, 'stopped', 'La conversación ya no está en Modo Bot.')
    return
  }
  const { data: contact } = await supabaseAdmin.from('contacts').select('id, first_name, last_name, email, whatsapp_id, variables').eq('id', conv.contact_id).maybeSingle()
  let channel: any = null
  if (conv.channel_id) channel = (await supabaseAdmin.from('channels').select('*').eq('id', conv.channel_id).maybeSingle()).data
  if (!contact || !channel || !isDeliverableChannelType(channel.type)) {
    await logBotError({ botId, conversationId, source: 'Objetivo de asistente', error: 'La conversación no tiene un canal al que se pueda escribir.' })
    return
  }
  const contactLabel = [contact.first_name, contact.last_name].filter(Boolean).join(' ').trim() || contact.email || contact.whatsapp_id || 'un cliente'
  const recipientId = channel.type === 'email'
    ? contact.email
    : channel.type === 'instagram' && contact.variables?.instagramSendId
      ? contact.variables.instagramSendId
      : contact.whatsapp_id
  if (!recipientId) {
    await logBotError({ botId, conversationId, source: 'Objetivo de asistente', error: 'El contacto no tiene un identificador válido para este canal.' })
    return
  }

  if (goal.turns_used >= goal.max_turns) {
    await stopForHelp(goal, botSettings, contactLabel, `Se llegó al máximo de ${goal.max_turns} mensajes sin lograr el objetivo.`)
    return
  }

  const { data: historyRows } = await supabaseAdmin
    .from('messages').select('sender, content, attachments, created_at')
    .eq('conversation_id', conversationId)
    .or('is_internal_note.is.null,is_internal_note.eq.false')
    .order('created_at', { ascending: false }).limit(40)
  const history: AIChatTurn[] = (historyRows || []).reverse()
    .filter((m: any) => (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && (m.content?.trim() || (Array.isArray(m.attachments) && m.attachments.length > 0)))
    .map((m: any) => {
      const att = Array.isArray(m.attachments) && m.attachments.length > 0
        ? m.attachments.map((a: any) => `[${a.type === 'image' ? 'Imagen' : 'Archivo'}${a.name ? `: ${a.name}` : ''}]`).join(' ')
        : ''
      return { role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' as const : 'user' as const, content: [m.content?.trim(), att].filter(Boolean).join(' ') }
    })

  const mainFlowAction = await findMainFlowAiAction(botId, botSettings)
  const timezone = botSettings?.timezone || 'America/Mexico_City'
  const businessPrompt = String(mainFlowAction?.prompt || 'Eres el asistente virtual de este negocio.')
    .replace(/\{\{\s*(current_user_time|fecha_actual)\s*\}\}/gi, formatNowForAIPrompt(timezone))
  const turnsLeft = goal.max_turns - goal.turns_used
  const systemPrompt = `${businessPrompt}\n\n${buildGoalInstructions(goal, turnsLeft)}`
  const userMessage = reason === 'start'
    ? `Empieza ahora a trabajar en el objetivo («${goal.goal}»). Si el último mensaje del cliente espera respuesta, respóndela encaminando la conversación al objetivo; si no, escribe el mensaje con el que abres el tema. Responde solo el JSON.`
    : `El cliente acaba de escribir. Sigue trabajando en el objetivo («${goal.goal}») y responde solo el JSON.`

  const { text, usage } = await callAIProvider({
    provider: toolCfg.provider, apiKey: toolCfg.apiKey, model: toolCfg.model,
    systemPrompt, history, userMessage, temperature: 0.3, maxTokens: 800
  })
  await logAIUsage(supabaseAdmin, { botId, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow' })

  const decision = parseDecision(text || '')
  if (!decision) {
    await logBotError({ botId, conversationId, source: 'Objetivo de asistente', error: `La IA no devolvió una decisión válida: ${(text || '').slice(0, 200)}` })
    return
  }

  const send = async (content: string): Promise<boolean> => {
    const clean = applyFixedMarkers(content.trim(), mainFlowAction?.markerReplacements)
    if (!clean) return false
    const { data: saved } = await supabaseAdmin.from('messages').insert({
      conversation_id: conversationId, bot_id: botId, sender: 'bot', content: clean,
      payload: { assistant_goal: goal.id }
    }).select('id').single()
    await deliverFlowReplies({
      channel, recipientId, botId, conversationId,
      replies: [{ content: clean, messageId: saved?.id || null }]
    })
    await supabaseAdmin.from('conversations').update({ last_message_preview: clean, last_message_at: new Date().toISOString() }).eq('id', conversationId)
    return true
  }

  if (decision.accion === 'esperar') return

  if (decision.accion === 'mensaje') {
    if (!decision.mensaje) return
    if (await send(decision.mensaje)) {
      await supabaseAdmin.from('assistant_goals').update({ turns_used: goal.turns_used + 1, updated_at: new Date().toISOString() }).eq('id', goal.id)
    }
    return
  }

  if (decision.accion === 'objetivo_cumplido') {
    if (decision.mensaje) await send(decision.mensaje)
    const summary = decision.resumen || 'El cliente cumplió lo que se pedía.'
    await finishGoal(goal.id, 'achieved', summary)
    await supabaseAdmin.from('assistant_goals').update({ turns_used: goal.turns_used + (decision.mensaje ? 1 : 0) }).eq('id', goal.id)
    await internalNote(botId, conversationId, `🎯 [Objetivo de asistente]: ✅ Objetivo cumplido — ${summary}\nObjetivo: "${goal.goal}"`)
    await notifyGoalAdmins({
      botId, botSettings, conversationId, extraName: goal.created_by,
      message: `🎯 Objetivo cumplido con ${contactLabel}: ${summary} (Objetivo: "${goal.goal.slice(0, 120)}")`
    })
    return
  }

  if (decision.mensaje) await send(decision.mensaje)
  await stopForHelp(goal, botSettings, contactLabel, decision.resumen || 'La IA necesita a una persona para continuar.')
}

async function stopForHelp(goal: AssistantGoal, botSettings: any, contactLabel: string, why: string): Promise<void> {
  await finishGoal(goal.id, 'needs_help', why)
  await supabaseAdmin.from('conversations').update({ status: 'open' }).eq('id', goal.conversation_id)
  await internalNote(goal.bot_id, goal.conversation_id, `🎯 [Objetivo de asistente]: ⚠️ Necesita ayuda — ${why}\nObjetivo: "${goal.goal}"\nLa conversación pasó a atención humana.`)
  await notifyGoalAdmins({
    botId: goal.bot_id, botSettings, conversationId: goal.conversation_id, extraName: goal.created_by,
    message: `🎯 El Objetivo de asistente con ${contactLabel} necesita a una persona: ${why} (Objetivo: "${goal.goal.slice(0, 120)}"). La conversación quedó en atención humana.`
  })
}
