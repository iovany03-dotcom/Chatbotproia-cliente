import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { lastInboundAt, WHATSAPP_WINDOW_MS } from '@/lib/whatsappWindow'

const GRAPH = 'https://graph.facebook.com/v25.0'
export const GROUP_CONTACT_TAG = 'Grupo WhatsApp'
export const MAX_GROUP_PARTICIPANTS = 8

export type WaCreds = { phoneId: string; token: string }

export async function loadWhatsAppCreds(botId: string): Promise<(WaCreds & { channelId: string | null; settings: any }) | null> {
  const [{ data: bot }, { data: channel }] = await Promise.all([
    supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle(),
    supabaseAdmin.from('channels').select('id, credentials').eq('bot_id', botId).eq('type', 'whatsapp').limit(1).maybeSingle()
  ])
  const merged = { ...(bot?.settings || {}), ...(channel?.credentials || {}) }
  const phoneId = String(merged.connectedWhatsAppPhoneId || '').trim()
  const token = String(merged.connectedWhatsAppToken || '').trim()
  if (!phoneId || !token) return null
  return { phoneId, token, channelId: channel?.id || null, settings: bot?.settings || {} }
}

async function graph(path: string, token: string, init?: { method?: string; body?: Record<string, unknown> }) {
  try {
    const res = await fetch(`${GRAPH}/${path}`, {
      method: init?.method || 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
      ...(init?.body ? { body: JSON.stringify(init.body) } : {}),
      cache: 'no-store'
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data?.error) {
      const e = data?.error || {}
      return { ok: false as const, data, error: String(e.error_user_msg || e.message || `HTTP ${res.status}`) + (e.code ? ` (código ${e.code})` : '') }
    }
    return { ok: true as const, data, error: '' }
  } catch (err: any) {
    return { ok: false as const, data: null, error: err?.message || 'Error de red con Meta.' }
  }
}

export async function listGroups(c: WaCreds) {
  const r = await graph(`${encodeURIComponent(c.phoneId)}/groups?limit=100`, c.token)
  if (!r.ok) return { ok: false as const, error: r.error, groups: [] as any[] }
  const raw = r.data?.data?.groups || r.data?.data || []
  const groups = (Array.isArray(raw) ? raw : []).map((g: any) => ({ id: String(g.id), subject: g.subject || '', created_at: g.created_at || null }))
  return { ok: true as const, error: '', groups }
}

export async function createGroup(c: WaCreds, opts: { subject: string; description?: string; approvalRequired?: boolean }) {
  const subject = String(opts.subject || '').trim().slice(0, 128)
  if (!subject) return { ok: false as const, error: 'El grupo necesita un nombre.', data: null }
  const r = await graph(`${encodeURIComponent(c.phoneId)}/groups`, c.token, {
    method: 'POST',
    body: {
      messaging_product: 'whatsapp',
      subject,
      ...(opts.description?.trim() ? { description: opts.description.trim().slice(0, 2048) } : {}),
      join_approval_mode: opts.approvalRequired ? 'approval_required' : 'auto_approve'
    }
  })
  return { ok: r.ok, error: r.error, data: r.data }
}

export async function groupInfo(c: WaCreds, groupId: string) {
  const r = await graph(`${encodeURIComponent(groupId)}?fields=subject,description,participants,total_participant_count,join_approval_mode,suspended,creation_timestamp`, c.token)
  return { ok: r.ok, error: r.error, info: r.ok ? r.data : null }
}

export async function groupInviteLink(c: WaCreds, groupId: string, reset = false) {
  const r = await graph(`${encodeURIComponent(groupId)}/invite_link`, c.token, reset ? { method: 'POST', body: { messaging_product: 'whatsapp' } } : undefined)
  return { ok: r.ok, error: r.error, link: r.ok ? String(r.data?.invite_link || '') : '' }
}

export async function groupJoinRequests(c: WaCreds, groupId: string) {
  const r = await graph(`${encodeURIComponent(groupId)}/join_requests`, c.token)
  return { ok: r.ok, error: r.error, requests: r.ok && Array.isArray(r.data?.data) ? r.data.data : [] }
}

export async function answerJoinRequests(c: WaCreds, groupId: string, ids: string[], approve: boolean) {
  return graph(`${encodeURIComponent(groupId)}/join_requests`, c.token, {
    method: approve ? 'POST' : 'DELETE',
    body: { messaging_product: 'whatsapp', join_requests: ids }
  })
}

export async function removeParticipants(c: WaCreds, groupId: string, phones: string[]) {
  const participants = phones.map(p => String(p).replace(/\D/g, '')).filter(Boolean).slice(0, MAX_GROUP_PARTICIPANTS).map(user => ({ user }))
  if (participants.length === 0) return { ok: false as const, error: 'Falta a quién sacar del grupo.', data: null }
  return graph(`${encodeURIComponent(groupId)}/participants`, c.token, { method: 'DELETE', body: { messaging_product: 'whatsapp', participants } })
}

export async function deleteGroup(c: WaCreds, groupId: string) {
  return graph(encodeURIComponent(groupId), c.token, { method: 'DELETE' })
}

export async function updateGroup(c: WaCreds, groupId: string, opts: { subject?: string; description?: string }) {
  const body: Record<string, unknown> = { messaging_product: 'whatsapp' }
  if (opts.subject?.trim()) body.subject = opts.subject.trim().slice(0, 128)
  if (typeof opts.description === 'string') body.description = opts.description.trim().slice(0, 2048)
  return graph(encodeURIComponent(groupId), c.token, { method: 'POST', body })
}

export async function sendGroupText(c: WaCreds & { botId: string }, groupId: string, text: string, senderLabel?: string) {
  const body = String(text || '').trim()
  if (!body) return { ok: false as const, error: 'El mensaje está vacío.', wamid: null as string | null }
  const r = await graph(`${encodeURIComponent(c.phoneId)}/messages`, c.token, {
    method: 'POST',
    body: { messaging_product: 'whatsapp', recipient_type: 'group', to: groupId, type: 'text', text: { preview_url: true, body } }
  })
  if (!r.ok) return { ok: false as const, error: r.error, wamid: null }
  const wamid = r.data?.messages?.[0]?.id || null
  try {
    const { data: contact } = await supabaseAdmin.from('contacts').select('id').eq('bot_id', c.botId).eq('whatsapp_id', groupId).maybeSingle()
    if (contact) {
      const { data: conv } = await supabaseAdmin.from('conversations').select('id').eq('bot_id', c.botId).eq('contact_id', contact.id).order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (conv) {
        await supabaseAdmin.from('messages').insert({
          conversation_id: conv.id, bot_id: c.botId, sender: 'operator', content: body, external_id: wamid,
          payload: { whatsapp_group_id: groupId, delivery_status: 'accepted', ...(wamid ? { meta_message_id: wamid } : {}), ...(senderLabel ? { operator_name: senderLabel } : {}) }
        })
        await supabaseAdmin.from('conversations').update({ last_message_preview: body.slice(0, 200), last_message_at: new Date().toISOString() }).eq('id', conv.id)
      }
    }
  } catch { /* el envío ya salió; guardarlo es best-effort */ }
  return { ok: true as const, error: '', wamid }
}

function inviteTextParams(tpl: any, subject?: string) {
  const params: string[] = Array.isArray(tpl?.params) ? tpl.params.map(String) : []
  return params.map(p => ({ type: 'text', text: p.split('{grupo}').join(subject || 'el grupo').trim() || '-' }))
}

export async function inviteToGroup(c: WaCreds & { botId: string; settings: any }, groupId: string, phone: string, subject?: string) {
  const to = String(phone || '').replace(/\D/g, '')
  if (to.length < 10) return { ok: false as const, error: 'Número de WhatsApp inválido.', via: null as string | null }
  const variants = Array.from(new Set([to, to.startsWith('521') ? `52${to.slice(3)}` : to.startsWith('52') ? `521${to.slice(2)}` : to]))
  const { data: contact } = await supabaseAdmin.from('contacts').select('id').eq('bot_id', c.botId).in('whatsapp_id', variants).limit(1).maybeSingle()
  const last = contact ? await lastInboundAt(c.botId, contact.id) : null
  const withinWindow = last !== null && Date.now() - last < WHATSAPP_WINDOW_MS

  if (withinWindow) {
    const link = await groupInviteLink(c, groupId)
    if (!link.ok || !link.link) return { ok: false as const, error: link.error || 'Meta no dio la liga de invitación.', via: null }
    const r = await graph(`${encodeURIComponent(c.phoneId)}/messages`, c.token, {
      method: 'POST',
      body: { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: true, body: `Te invitamos al grupo de WhatsApp${subject ? ` "${subject}"` : ''}. Entra con esta liga:\n${link.link}` } }
    })
    return r.ok ? { ok: true as const, error: '', via: 'texto' } : { ok: false as const, error: r.error, via: null }
  }

  const tpl = c.settings?.whatsappGroupInviteTemplate
  if (!tpl?.name || !tpl?.language) {
    return { ok: false as const, error: 'Esta persona no ha escrito en las últimas 24 h y no hay plantilla de invitación configurada. Crea en WhatsApp Manager la plantilla "Group invite" de la biblioteca de Meta y ponla en Configuración → Canales → Grupos de WhatsApp.', via: null }
  }
  const r = await graph(`${encodeURIComponent(c.phoneId)}/messages`, c.token, {
    method: 'POST',
    body: {
      messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'template',
      template: {
        name: String(tpl.name),
        language: { code: String(tpl.language) },
        components: [{ type: 'body', parameters: [...inviteTextParams(tpl, subject), { type: 'group_id', group_id: groupId }] }]
      }
    }
  })
  return r.ok ? { ok: true as const, error: '', via: 'plantilla' } : { ok: false as const, error: r.error, via: null }
}

export async function recordGroupInboundMessage(opts: { botId: string; channelId: string | null; creds: WaCreds | null; msg: any; contacts: any[] }) {
  const { botId, msg } = opts
  const groupId = String(msg?.group_id || '').trim()
  if (!groupId) return
  const wamid = String(msg?.id || '') || null
  if (wamid) {
    const { data: dup } = await supabaseAdmin.from('messages').select('id').eq('external_id', wamid).limit(1).maybeSingle()
    if (dup) return
  }
  const who = (opts.contacts || []).find((ct: any) => ct?.wa_id && ct.wa_id === msg.from) || (opts.contacts || [])[0]
  const senderName = String(who?.profile?.name || '').trim() || (msg.from ? `+${msg.from}` : 'Participante')
  const mediaLabel: Record<string, string> = { image: '[Imagen]', video: '[Vídeo]', audio: '[Audio]', voice: '[Audio]', document: '[Archivo]', sticker: '[Sticker]', location: '[Ubicación]', reaction: '[Reacción]' }
  const text = msg.text?.body || msg.image?.caption || msg.video?.caption || msg.document?.caption || (msg.type === 'reaction' ? (msg.reaction?.emoji || '👍') : '') || mediaLabel[msg.type] || '[Mensaje]'
  const content = `*${senderName}:* ${text}`

  let { data: contact } = await supabaseAdmin.from('contacts').select('id, tags').eq('bot_id', botId).eq('whatsapp_id', groupId).maybeSingle()
  if (!contact) {
    let subject = 'Grupo de WhatsApp'
    if (opts.creds) {
      const info = await groupInfo(opts.creds, groupId)
      if (info.ok && info.info?.subject) subject = String(info.info.subject)
    }
    const { data: created } = await supabaseAdmin.from('contacts').insert({
      bot_id: botId, first_name: `👥 ${subject}`, last_name: '', whatsapp_id: groupId, source_channel: 'whatsapp',
      tags: [GROUP_CONTACT_TAG], variables: { whatsapp_group: true }
    }).select('id, tags').single()
    contact = created
  }
  if (!contact) return
  let { data: conv } = await supabaseAdmin.from('conversations').select('id').eq('bot_id', botId).eq('contact_id', contact.id).order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (!conv) {
    const { data: createdConv } = await supabaseAdmin.from('conversations').insert({
      bot_id: botId, contact_id: contact.id, channel_id: opts.channelId, status: 'open'
    }).select('id').single()
    conv = createdConv
  }
  if (!conv) return
  const nowIso = new Date().toISOString()
  await supabaseAdmin.from('messages').insert({
    conversation_id: conv.id, bot_id: botId, sender: 'contact', content, external_id: wamid,
    payload: { whatsapp_group_id: groupId, group_sender: { wa_id: msg.from || null, user_id: msg.from_user_id || null, name: senderName } }
  })
  await supabaseAdmin.from('conversations').update({ last_message_preview: content.slice(0, 200), last_message_at: nowIso }).eq('id', conv.id)
}
