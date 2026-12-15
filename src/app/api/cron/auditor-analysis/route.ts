import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { patchBotSettings } from '@/lib/botSettingsWrite'
import { resolveToolProviderModel, callAIProvider, logAIUsage } from '@/lib/aiProviders'
import { listUnansweredForAuditor, AUDITOR_PRIORITIES as PRIORITIES, type AuditorPriority, type AuditorSummaryItem } from '@/lib/auditorUnanswered'

export const dynamic = 'force-dynamic'

const DEFAULT_ANALYSIS_PROMPT = 'Revisa las conversaciones sin responder y da un resumen breve y accionable, priorizando lo más urgente (quejas, temas de pago, clientes esperando hace más tiempo).'
const MAX_ITEMS_FOR_AI = 40

const PRIORITY_TITLE: Record<AuditorPriority, string> = { urgente: '🔴 Urgente', alta: '🟠 Alta', media: '🟡 Media', baja: '🟢 Baja', ninguna: '⚪ No requieren respuesta' }

function waitLabel(minutes: number): string {
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${Math.round(minutes % 60)}m` : `${Math.round(minutes)} min`
}

function renderSummaryText(intro: string, items: AuditorSummaryItem[], waitingById: Map<string, number>): string {
  const pending = items.filter(i => i.prioridad !== 'ninguna')
  const lines: string[] = [`📋 Conversaciones sin responder (${pending.length})`]
  if (intro) lines.push('', intro)
  for (const p of PRIORITIES) {
    const group = items.filter(i => i.prioridad === p)
    if (group.length === 0) continue
    lines.push('', PRIORITY_TITLE[p])
    for (const i of group) {
      const wait = waitingById.get(i.conversationId)
      lines.push(`• ${i.contactName}${wait != null && p !== 'ninguna' ? ` — ${waitLabel(wait)} sin respuesta` : ''}: ${i.motivo}${i.accion ? ` → ${i.accion}` : ''}`)
    }
  }
  return lines.join('\n')
}
export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization')
  const expected = process.env.CRON_SECRET
  if (expected && authHeader !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data: bots, error: botsError } = await supabaseAdmin.from('bots').select('id, settings')
  if (botsError) {
    console.error('CRON_AUDITOR: Error fetching bots:', botsError)
    return NextResponse.json({ error: botsError.message }, { status: 500 })
  }

  let analyzed = 0
  let skipped = 0
  let failed = 0

  for (const bot of bots || []) {
    const settings = bot.settings || {}
    const auditor = settings.auditorIA
    if (!auditor?.enabled) continue

    const intervalHours = Number(auditor.intervalHours) > 0 ? Number(auditor.intervalHours) : 6
    const lastAt = auditor.lastSummaryAt ? new Date(auditor.lastSummaryAt).getTime() : 0
    if (Date.now() - lastAt < intervalHours * 60 * 60 * 1000) {
      skipped++
      continue
    }

    const toolConfig = resolveToolProviderModel(settings, 'auditorIA')
    if (!toolConfig) {

      skipped++
      continue
    }

    try {
      const thresholdMinutes = Number(auditor.thresholdMinutes) > 0 ? Number(auditor.thresholdMinutes) : 30
      const unanswered = await listUnansweredForAuditor(bot.id, { thresholdMinutes })
      const forAi = unanswered.slice(0, MAX_ITEMS_FOR_AI)
      const waitingById = new Map(unanswered.map(u => [u.conversationId, u.waitingMinutes]))

      let intro = ''
      const items: AuditorSummaryItem[] = forAi.map(u => ({
        conversationId: u.conversationId,
        contactName: u.contactName,
        lastContactAt: u.lastContactAt,
        prioridad: 'media' as AuditorPriority,
        motivo: `Escribió: "${(u.messages[u.messages.length - 1] || '').slice(0, 140)}"`,
        accion: 'Revisar y contestar.'
      }))

      if (forAi.length > 0) {
        const customPrompt = String(auditor.analysisPrompt || '').trim() || DEFAULT_ANALYSIS_PROMPT
        const systemPrompt = `Eres un auditor de atención al cliente para un negocio que usa WhatsApp/Messenger/Instagram/correo. ${customPrompt}

Te paso las conversaciones en las que el cliente escribió y nadie del equipo le ha contestado todavía. Para CADA una decide:
- prioridad: "urgente" (queja, amenaza, riesgo legal o reputacional, un evento de hoy o mañana en riesgo), "alta" (pagos, facturas, contratos, cliente listo para contratar), "media" (dudas o seguimiento), "baja" (poco importante, pero conviene contestar), "ninguna" (NO necesita respuesta: solo agradece, se despide o confirma algo que ya quedó resuelto, p. ej. "ya llegaron").
- motivo: qué pide o qué pasó, en una oración corta.
- accion: qué debe hacer el equipo, en una oración corta (vacío si la prioridad es "ninguna").
En la duda entre "ninguna" y otra prioridad, NO uses "ninguna".

Responde ÚNICAMENTE con JSON válido: {"resumen":"1 o 2 oraciones con lo más importante","items":[{"id":1,"prioridad":"urgente|alta|media|baja|ninguna","motivo":"…","accion":"…"}]}`
        const userMessage = forAi.map((u, idx) => `[${idx + 1}] ${u.contactName} — ${waitLabel(u.waitingMinutes)} sin respuesta. El cliente escribió: ${u.messages.map(m => `"${m.replace(/\s+/g, ' ').slice(0, 300)}"`).join(' / ')}`).join('\n')

        const { text, usage } = await callAIProvider({
          provider: toolConfig.provider,
          apiKey: toolConfig.apiKey,
          model: toolConfig.model,
          systemPrompt,
          history: [],
          userMessage,
          temperature: 0.2,
          maxTokens: Math.min(3500, 300 + forAi.length * 90)
        })
        await logAIUsage(supabaseAdmin, { botId: bot.id, provider: toolConfig.provider, model: toolConfig.model, usage, source: 'auditor' })

        let parsed: any = null
        try {
          const json = (text || '').match(/\{[\s\S]*\}/)
          parsed = json ? JSON.parse(json[0]) : null
        } catch { parsed = null }
        if (!parsed || !Array.isArray(parsed.items)) {

          console.error('CRON_AUDITOR: la IA no regresó JSON válido para', bot.id)
        } else {
          intro = String(parsed.resumen || '').trim().slice(0, 400)
          for (const it of parsed.items) {
            const idx = Number(it?.id) - 1
            if (!Number.isInteger(idx) || idx < 0 || idx >= items.length) continue
            const prioridad = PRIORITIES.includes(String(it?.prioridad) as AuditorPriority) ? String(it.prioridad) as AuditorPriority : 'media'
            items[idx] = {
              ...items[idx],
              prioridad,
              motivo: String(it?.motivo || '').trim().slice(0, 240) || items[idx].motivo,
              accion: prioridad === 'ninguna' ? '' : (String(it?.accion || '').trim().slice(0, 240) || items[idx].accion)
            }
          }
        }
      }
      const order = (p: AuditorPriority) => PRIORITIES.indexOf(p)
      items.sort((a, b) => order(a.prioridad) - order(b.prioridad) || (waitingById.get(b.conversationId) || 0) - (waitingById.get(a.conversationId) || 0))
      const summary = forAi.length > 0 ? renderSummaryText(intro, items, waitingById) : 'No hay conversaciones sin responder en este momento. ✅'

      await patchBotSettings(bot.id, fresh => ({
        auditorIA: { ...(fresh.auditorIA || auditor), lastSummary: summary, lastSummaryIntro: intro, lastSummaryItems: items, lastSummaryAt: new Date().toISOString() }
      }))
      analyzed++
    } catch (err) {
      console.error('CRON_AUDITOR: Exception analyzing bot', bot.id, err)
      failed++
    }
  }

  return NextResponse.json({ ok: true, analyzed, skipped, failed })
}
