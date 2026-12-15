import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { internalFetchHeaders } from '@/lib/internalAuth'
import { parseIanaTimeZone, zonedMinutesOfDay } from '@/lib/timezone'
import { callAIProvider, resolveToolProviderModel, logAIUsage } from '@/lib/aiProviders'
import { quoteDraftRemindersEnabled, remindPendingQuoteDrafts } from '@/lib/quoteDraftWhatsApp'
import { reactSuperassistantConsultHandled } from '@/lib/adminNoticeReactions'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const REMINDER_PREFIX = '⏰ [Recordatorio Súper Asistente]'
const MAX_REMINDERS = 3

const MIN_REPEAT_EVERY_MS = 3 * 60 * 60 * 1000
const MAX_AGE_MS = 48 * 60 * 60 * 1000

const CLOSE_CHECK_DAYS = 7
const QUIET_START_MIN = 22 * 60
const QUIET_END_MIN = 8 * 60
const MAX_PER_RUN = 25

const TIME_BUDGET_MS = 150 * 1000

function formatWait(ms: number): string {
  const minutes = Math.floor(ms / 60000)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  return hours === 1 ? '1 hora' : `${hours} horas`
}

async function resolvedInConversation(botId: string, settings: any, conversationId: string, askedAt: string, question: string): Promise<string | null> {
  const toolCfg = resolveToolProviderModel(settings, 'superasistente')
  if (!toolCfg) return null
  const { data: msgs } = await supabaseAdmin
    .from('messages')
    .select('sender, content, created_at')
    .eq('conversation_id', conversationId)
    .eq('is_internal_note', false)
    .gt('created_at', askedAt)
    .order('created_at', { ascending: true })
    .limit(40)
  const after = (msgs || []).filter((m: any) => String(m.content || '').trim())

  if (!after.some((m: any) => m.sender !== 'contact')) return null
  const transcript = after
    .map((m: any) => `${m.sender === 'contact' ? 'Cliente' : 'Negocio'}: ${String(m.content).slice(0, 600)}`)
    .join('\n')
  try {
    const { text, usage } = await callAIProvider({
      provider: toolCfg.provider,
      apiKey: toolCfg.apiKey,
      model: toolCfg.model,
      systemPrompt: `El asistente de un negocio no supo contestar algo y le avisó al equipo humano. Decide si lo que pasó DESPUÉS en la conversación ya resolvió esa duda, de modo que ya no hace falta que un humano conteste.

DUDA QUE SE LE PASÓ AL EQUIPO:
"${question || '(sin texto)'}"

CONVERSACIÓN DESPUÉS DEL AVISO:
${transcript}

Está resuelta si el cliente dio el dato que faltaba y el negocio ya le contestó con eso, si el negocio ya respondió la pregunta, o si el cliente ya no la necesita (cambió de tema y se atendió, se despidió, desistió). NO está resuelta si el negocio le dijo que un asesor le confirmaría, si el cliente sigue esperando esa respuesta, o si hay duda.

Responde ÚNICAMENTE con JSON válido: {"resuelta":true|false,"motivo":"una oración breve"}`,
      history: [],
      userMessage: 'Responde solo el JSON.',
      temperature: 0,
      maxTokens: 200
    })
    await logAIUsage(supabaseAdmin, { botId, provider: toolCfg.provider, model: toolCfg.model, usage, source: 'flow', conversationId })
    const json = (text || '').match(/\{[\s\S]*\}/)
    if (!json) return null
    const parsed = JSON.parse(json[0])
    if (parsed?.resuelta !== true) return null
    return String(parsed?.motivo || '').trim() || 'la conversación ya resolvió la duda'
  } catch (err) {
    console.error('SUPERASISTENTE_REMINDERS: no se pudo revisar si ya estaba resuelta', conversationId, err)
    return null
  }
}

async function handle(request: Request) {
  const expected = process.env.EMAIL_POLL_SECRET || process.env.CRON_SECRET
  if (!expected || request.headers.get('authorization') !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data: bots } = await supabaseAdmin.from('bots').select('id, name, settings')
  const enabled = (bots || []).filter((b: any) => b.settings?.aiTools?.superasistente && b.settings?.aiTools?.superasistenteReminders === true)
  const sent: { botId: string; conversationId: string; to: string[] }[] = []
  const now = Date.now()
  const outOfTime = () => Date.now() - now > TIME_BUDGET_MS

  const origin = new URL(request.url).origin

  for (const bot of enabled) {
    if (sent.length >= MAX_PER_RUN || outOfTime()) break
    const settings = bot.settings || {}
    const tz = parseIanaTimeZone(settings.timeZone)
    const minuteOfDay = zonedMinutesOfDay(new Date(), tz)
    if (minuteOfDay >= QUIET_START_MIN || minuteOfDay < QUIET_END_MIN) continue

    const thresholdMs = Math.max(15, Number(settings.aiTools?.superasistenteReminderMinutes) || 60) * 60000
    const repeatEveryMs = Math.max(MIN_REPEAT_EVERY_MS, thresholdMs)
    const recipientNames: string[] = Array.isArray(settings.aiTools?.superasistenteRecipients) ? settings.aiTools.superasistenteRecipients.map((n: string) => String(n || '').trim()).filter(Boolean) : []
    const admins: any[] = Array.isArray(settings.admins) ? settings.admins : []
    const to = admins
      .filter(a => String(a?.name || '').trim() && a?.notifyOnAdminMention !== false && (recipientNames.length === 0 || recipientNames.includes(String(a.name).trim())))
      .map(a => String(a.name).trim())
    if (to.length === 0) continue


    const { data: rows, error } = await supabaseAdmin.rpc('copilot_pending_state', { p_bot_id: bot.id, p_days: CLOSE_CHECK_DAYS })
    if (error) {
      console.error('SUPERASISTENTE_REMINDERS: copilot_pending_state falló para', bot.id, error.message)
      continue
    }
    for (const row of (rows || []) as any[]) {
      if (sent.length >= MAX_PER_RUN || outOfTime()) break
      if (row.conv_status !== 'bot' || !row.sa_last_at) continue
      if (typeof row.sa_last_content !== 'string' || !row.sa_last_content.startsWith('🦸 [Superasistente]: Avisando al equipo')) continue
      if (Array.isArray(row.contact_tags) && row.contact_tags.includes('Spam')) continue
      const askedAt = new Date(row.sa_last_at).getTime()
      const waited = now - askedAt
      if (waited < thresholdMs) continue

      const { data: previous } = await supabaseAdmin
        .from('messages')
        .select('created_at')
        .eq('conversation_id', row.conversation_id)
        .eq('is_internal_note', true)
        .like('content', `${REMINDER_PREFIX}%`)
        .gt('created_at', row.sa_last_at)
        .order('created_at', { ascending: false })
      const count = previous?.length || 0
      const reminderDue = waited <= MAX_AGE_MS && count < MAX_REMINDERS &&
        !(count > 0 && now - new Date(previous![0].created_at).getTime() < repeatEveryMs)

      const { data: humanReplies } = await supabaseAdmin
        .from('messages')
        .select('created_at, payload')
        .eq('conversation_id', row.conversation_id)
        .eq('sender', 'operator')
        .or('is_internal_note.is.null,is_internal_note.eq.false')
        .gt('created_at', row.sa_last_at)
        .order('created_at', { ascending: false })
        .limit(20)
      const human = ((humanReplies || []) as any[]).find(m => String(m.payload?.source || '') !== 'public_api')
      if (human) {
        const who = String(human.payload?.operator_name || '').trim() || (human.payload?.source === 'whatsapp_app_echo' ? 'un asesor desde la app de WhatsApp' : 'un asesor')
        await supabaseAdmin.from('messages').insert({
          conversation_id: row.conversation_id,
          bot_id: bot.id,
          sender: 'bot',
          is_internal_note: true,
          content: `🦸 [Superasistente]: Consulta cerrada automáticamente — ${who} ya le contestó al cliente directo en el chat.${reminderDue ? ' No se mandó recordatorio.' : ''}`
        })
        await reactSuperassistantConsultHandled(row.conversation_id)
        continue
      }

      const { data: note } = await supabaseAdmin
        .from('messages')
        .select('content')
        .eq('conversation_id', row.conversation_id)
        .eq('is_internal_note', true)
        .like('content', '🦸 [Superasistente]: Avisando al equipo%')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      const question = String(note?.content || '').match(/Avisando al equipo — "([\s\S]*)"\s*$/)?.[1]?.trim() || ''

      if (!reminderDue) continue

      const resolvedReason = await resolvedInConversation(bot.id, settings, row.conversation_id, row.sa_last_at, question)
      if (resolvedReason) {
        await supabaseAdmin.from('messages').insert({
          conversation_id: row.conversation_id,
          bot_id: bot.id,
          sender: 'bot',
          is_internal_note: true,
          content: `🦸 [Superasistente]: Consulta cerrada automáticamente — ${resolvedReason.replace(/\.$/, '')}. No se mandó recordatorio.`
        })
        await reactSuperassistantConsultHandled(row.conversation_id)
        continue
      }

      const contactName = row.contact_name || 'un cliente'

      const viaWhatsApp = settings.aiTools?.superasistenteRemindersWhatsApp === true
      const message = `⏰ La consulta de Súper Asistente de ${contactName} lleva ${formatWait(waited)} sin respuesta${question ? `: "${question.slice(0, 300)}"` : '.'}${viaWhatsApp ? '\n\nPara contestarle al cliente, responde citando este mismo mensaje.' : ''}`

      const { data: claimNote } = await supabaseAdmin.from('messages').insert({
        conversation_id: row.conversation_id,
        bot_id: bot.id,
        sender: 'bot',
        is_internal_note: true,
        content: `${REMINDER_PREFIX}: Lleva ${formatWait(waited)} sin respuesta — se le recordó a ${to.join(', ')}${viaWhatsApp ? '' : ' (en la aplicación)'}${count + 1 < MAX_REMINDERS ? '' : ' (último recordatorio)'}.`
      }).select('id').single()

      const { data: racing } = await supabaseAdmin
        .from('messages')
        .select('id')
        .eq('conversation_id', row.conversation_id)
        .eq('is_internal_note', true)
        .like('content', `${REMINDER_PREFIX}%`)
        .gt('created_at', new Date(Date.now() - 5 * 60 * 1000).toISOString())
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .limit(1)
      if (claimNote?.id && racing?.[0]?.id && racing[0].id !== claimNote.id) {
        await supabaseAdmin.from('messages').delete().eq('id', claimNote.id)
        continue
      }

      try {
        const res = await fetch(`${origin}/api/notifications/notify-admins`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...internalFetchHeaders() },
          body: JSON.stringify({ botId: bot.id, admins: to, message, conversationId: row.conversation_id, whatsapp: viaWhatsApp, superasistenteReply: viaWhatsApp })
        })
        if (!res.ok) {
          console.error('SUPERASISTENTE_REMINDERS: notify-admins respondió', res.status, 'para', row.conversation_id)
          if (claimNote?.id) await supabaseAdmin.from('messages').delete().eq('id', claimNote.id)
          continue
        }
        sent.push({ botId: bot.id, conversationId: row.conversation_id, to })
      } catch (err) {
        console.error('SUPERASISTENTE_REMINDERS: Error mandando el recordatorio', row.conversation_id, err)
        if (claimNote?.id) await supabaseAdmin.from('messages').delete().eq('id', claimNote.id)
      }
    }
  }

  let quoteDraftReminders = 0
  for (const bot of (bots || []) as any[]) {
    if (outOfTime()) break
    const settings = bot.settings || {}
    if (!quoteDraftRemindersEnabled(settings) || settings.accountSuspended?.active === true) continue
    const minuteOfDay = zonedMinutesOfDay(new Date(), parseIanaTimeZone(settings.timeZone))
    if (minuteOfDay >= QUIET_START_MIN || minuteOfDay < QUIET_END_MIN) continue
    quoteDraftReminders += await remindPendingQuoteDrafts({ botId: bot.id, settings, maxReminders: 10 })
  }
  return NextResponse.json({ ok: true, sent: sent.length, quoteDraftReminders })
}

export const POST = handle
export const GET = handle
