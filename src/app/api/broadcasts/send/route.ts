import { NextResponse } from 'next/server'
import { contactsWithinWindow } from '@/lib/whatsappWindow'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'

export const dynamic = 'force-dynamic'

export const maxDuration = 300

interface BroadcastCondition {
  field: string
  operator: string
  value: string
}

function matchesCondition(contact: any, cond: BroadcastCondition): boolean {
  let actual: string
  switch (cond.field) {
    case 'tag':
      actual = ''
      break
    case 'channel':
      actual = contact.channel || ''
      break
    case 'email':
      actual = contact.email || ''
      break
    case 'assigned_admin':
      actual = contact.assigned_admin || ''
      break
    default:
      return true
  }
  if (cond.field === 'tag') {
    const tags: string[] = Array.isArray(contact.tags) ? contact.tags : []
    const has = tags.includes(cond.value)
    return cond.operator === 'not_equals' ? !has : has
  }
  if (cond.operator === 'not_equals') return actual !== cond.value
  if (cond.operator === 'contains') return actual.toLowerCase().includes((cond.value || '').toLowerCase())
  return actual === cond.value
}

function resolveFlowOpeningMessage(nodes: any[]): string {
  const nodesArray = Array.isArray(nodes) ? nodes : []
  const metadataNode = nodesArray.find((n: any) => n.id === '__metadata__')
  const startNodeId = metadataNode?.data?.startNodeId
  const realNodes = nodesArray.filter((n: any) => n.id !== '__metadata__')
  const startNode = (startNodeId && realNodes.find((n: any) => n.id === startNodeId)) || realNodes[0]
  return startNode?.data?.message || ''
}

function personalize(text: string, contact: any): string {
  return String(text || '')
    .replace(/\{\{first_name\}\}/g, contact.first_name || '')
    .replace(/\{\{last_name\}\}/g, contact.last_name || '')
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const {
      botId,
      broadcastType,
      flowId,
      templateName,
      templateLanguage,
      templateComponents,
      conditions = []
    }: {
      botId: string
      broadcastType: 'template' | 'active_24h'
      flowId?: string
      templateName?: string
      templateLanguage?: string
      templateComponents?: any[]
      conditions?: BroadcastCondition[]
    } = body

    if (!botId) return NextResponse.json({ error: 'Falta botId.' }, { status: 400 })
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    if (broadcastType === 'template' && !templateName) {
      return NextResponse.json({ error: 'Falta seleccionar una plantilla.' }, { status: 400 })
    }
    if (broadcastType === 'active_24h' && !flowId) {
      return NextResponse.json({ error: 'Falta seleccionar un flujo.' }, { status: 400 })
    }

    const { data: bot, error: botError } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).single()
    if (botError || !bot) return NextResponse.json({ error: 'Bot no encontrado.' }, { status: 404 })
    const settings = bot.settings || {}
    if (settings.accountSuspended?.active === true) {
      return NextResponse.json({ error: 'Cuenta suspendida por falta de pago. Contacta a soporte para reactivarla.' }, { status: 403 })
    }
    const token = settings.connectedWhatsAppToken
    const phoneId = settings.connectedWhatsAppPhoneId
    if (!token || !phoneId || String(token).endsWith('...')) {
      return NextResponse.json({ error: 'Este bot no tiene un número de WhatsApp conectado.' }, { status: 400 })
    }

    const { data: contacts, error: contactsError } = await supabaseAdmin
      .from('contacts')
      .select('id, first_name, last_name, whatsapp_id, email, tags, channel, assigned_admin')
      .eq('bot_id', botId)
    if (contactsError) throw contactsError

    let eligible = (contacts || []).filter(c => !!c.whatsapp_id)

    if (broadcastType === 'active_24h' || broadcastType === 'template') {

      const recentContactIds = await contactsWithinWindow(botId)
      eligible = broadcastType === 'active_24h'
        ? eligible.filter(c => recentContactIds.has(c.id))
        : eligible.filter(c => !recentContactIds.has(c.id))
    }

    if (Array.isArray(conditions) && conditions.length > 0) {
      eligible = eligible.filter(contact => conditions.every(cond => matchesCondition(contact, cond)))
    }

    let flowMessage = ''
    if (broadcastType === 'active_24h') {
      const { data: flow, error: flowError } = await supabaseAdmin.from('flows').select('nodes').eq('id', flowId).single()
      if (flowError || !flow) return NextResponse.json({ error: 'El flujo seleccionado no existe.' }, { status: 404 })
      flowMessage = resolveFlowOpeningMessage(flow.nodes)
      if (!flowMessage.trim()) {
        return NextResponse.json({ error: 'El flujo seleccionado no tiene un mensaje de inicio configurado.' }, { status: 400 })
      }
    }

    let sent = 0
    let failed = 0
    for (const contact of eligible) {
      const to = String(contact.whatsapp_id).replace(/^\+/, '')
      const payload = broadcastType === 'template'
        ? {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to,
            type: 'template',
            template: {
              name: templateName,
              language: { code: templateLanguage || 'es' },
              ...(templateComponents && templateComponents.length > 0 ? { components: templateComponents } : {})
            }
          }
        : {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to,
            type: 'text',
            text: { body: personalize(flowMessage, contact) }
          }

      try {
        const res = await fetch(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        })
        if (res.ok) {
          sent++
        } else {
          failed++
          console.error('BROADCAST_SEND: Meta rejected message for contact', contact.id, await res.text())
        }
      } catch (err) {
        failed++
        console.error('BROADCAST_SEND: Exception sending to contact', contact.id, err)
      }

      await sleep(100)
    }

    return NextResponse.json({ sent, failed, total: eligible.length })
  } catch (err: any) {
    console.error('BROADCAST_SEND_FAILED:', err?.message || err)
    return NextResponse.json({ error: 'No se pudo enviar la retransmisión.' }, { status: 500 })
  }
}
