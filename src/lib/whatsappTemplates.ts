import { supabaseAdmin } from '@/lib/supabaseAdmin'

export async function createWhatsAppTemplate(botId: string, def: { name: string; language: string; category?: string; bodyText: string; bodyExample?: string[]; headerText?: string; footerText?: string; quickReplies?: string[]; urlButton?: { text: string; url: string; example?: string } }): Promise<{ ok: true; id?: string; status: string; category: string } | { ok: false; error: string; status: number }> {
  const [{ data: bot, error }, { data: whatsappChannel }] = await Promise.all([
    supabaseAdmin.from('bots').select('settings').eq('id', botId).single(),
    supabaseAdmin.from('channels').select('credentials').eq('bot_id', botId).eq('type', 'whatsapp').limit(1).maybeSingle()
  ])
  if (error || !bot) return { ok: false, error: 'Bot no encontrado', status: 404 }
  const settings = { ...(bot.settings || {}), ...(whatsappChannel?.credentials || {}) }
  const wabaId = settings.connectedWhatsAppWabaId
  const token = settings.connectedWhatsAppToken
  if (!wabaId || !token || String(token).endsWith('...')) {
    return { ok: false, error: 'No hay un WhatsApp Business Account conectado.', status: 400 }
  }
  const category = def.category || 'UTILITY'
  const bodyExample = def.bodyExample || []
  const components: any[] = []
  if (def.headerText) components.push({ type: 'HEADER', format: 'TEXT', text: def.headerText })
  components.push({
    type: 'BODY',
    text: def.bodyText,
    ...(bodyExample.length > 0 ? { example: { body_text: [bodyExample] } } : {})
  })
  if (def.footerText) components.push({ type: 'FOOTER', text: def.footerText })

  const buttons: any[] = []
  if (def.urlButton) {
    buttons.push({
      type: 'URL', text: def.urlButton.text, url: def.urlButton.url,
      ...(/\{\{1\}\}/.test(def.urlButton.url) ? { example: [def.urlButton.example || def.urlButton.url.replace('{{1}}', 'ejemplo')] } : {})
    })
  }
  for (const text of def.quickReplies || []) buttons.push({ type: 'QUICK_REPLY', text })
  if (buttons.length) components.push({ type: 'BUTTONS', buttons })
  const metaRes = await fetch(`https://graph.facebook.com/v18.0/${wabaId}/message_templates`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: def.name, language: def.language, category, components })
  })
  const metaData = await metaRes.json().catch(() => ({}))
  if (!metaRes.ok || metaData.error) {
    const raw = String(metaData.error?.error_user_msg || metaData.error?.message || '')

    if (/ya est[aá] asociada|already exists|ya existe|categor[ií]a .* no coincide|does not match/i.test(raw)) {
      return { ok: false, error: `La plantilla "${def.name}" ya existe en tu cuenta de WhatsApp — no hace falta crearla otra vez. Elígela en la lista (aparece con su estado: aprobada, pendiente o rechazada). Detalle de Meta: ${raw}`, status: 409 }
    }
    return { ok: false, error: raw || 'No se pudo crear la plantilla en Meta.', status: 502 }
  }
  return { ok: true, id: metaData.id, status: metaData.status || 'PENDING', category: metaData.category || category }
}
