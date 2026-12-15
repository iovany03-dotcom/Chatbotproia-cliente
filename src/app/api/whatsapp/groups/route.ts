import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import {
  loadWhatsAppCreds, listGroups, createGroup, groupInfo, groupInviteLink, groupJoinRequests,
  answerJoinRequests, removeParticipants, deleteGroup, updateGroup, sendGroupText, inviteToGroup
} from '@/lib/whatsappGroups'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const botId = params.get('botId')
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  const creds = await loadWhatsAppCreds(botId!)
  if (!creds) return NextResponse.json({ error: 'No hay un número de WhatsApp conectado.' }, { status: 400 })

  const groupId = params.get('groupId')
  if (groupId) {
    const [info, link, joins] = await Promise.all([groupInfo(creds, groupId), groupInviteLink(creds, groupId), groupJoinRequests(creds, groupId)])
    if (!info.ok) return NextResponse.json({ error: info.error }, { status: 502 })
    return NextResponse.json({ info: info.info, inviteLink: link.link || null, joinRequests: joins.requests })
  }

  const list = await listGroups(creds)
  if (!list.ok) return NextResponse.json({ error: list.error, groups: [] }, { status: 502 })
  return NextResponse.json({ groups: list.groups, inviteTemplate: creds.settings?.whatsappGroupInviteTemplate || null })
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  const botId = body?.botId
  const authError = await requireBotAccess(request, botId)
  if (authError) return authError
  const creds = await loadWhatsAppCreds(botId)
  if (!creds) return NextResponse.json({ error: 'No hay un número de WhatsApp conectado.' }, { status: 400 })
  const groupId = String(body?.groupId || '').trim()
  const needGroup = () => NextResponse.json({ error: 'Falta el grupo.' }, { status: 400 })
  const fail = (error: string) => NextResponse.json({ error }, { status: 502 })

  switch (String(body?.action || '')) {
    case 'create': {
      const r = await createGroup(creds, { subject: body?.subject, description: body?.description, approvalRequired: body?.approvalRequired === true })
      return r.ok ? NextResponse.json({ ok: true, result: r.data }) : fail(r.error)
    }
    case 'invite': {
      if (!groupId) return needGroup()
      const phones: string[] = (Array.isArray(body?.phones) ? body.phones : [body?.phone]).map((p: unknown) => String(p || '')).filter(Boolean)
      if (phones.length === 0) return NextResponse.json({ error: 'Falta a quién invitar.' }, { status: 400 })
      const results = []
      for (const phone of phones.slice(0, 8)) {
        const r = await inviteToGroup({ ...creds, botId }, groupId, phone, body?.subject)
        results.push({ phone, ok: r.ok, via: r.via, error: r.error || null })
      }
      return NextResponse.json({ ok: results.every(r => r.ok), results })
    }
    case 'send': {
      if (!groupId) return needGroup()
      const r = await sendGroupText({ ...creds, botId }, groupId, body?.text, body?.senderLabel)
      return r.ok ? NextResponse.json({ ok: true, wamid: r.wamid }) : fail(r.error)
    }
    case 'remove': {
      if (!groupId) return needGroup()
      const r = await removeParticipants(creds, groupId, Array.isArray(body?.phones) ? body.phones : [body?.phone])
      return r.ok ? NextResponse.json({ ok: true }) : fail(r.error)
    }
    case 'approve':
    case 'reject': {
      if (!groupId) return needGroup()
      const ids: string[] = (Array.isArray(body?.joinRequestIds) ? body.joinRequestIds : []).map(String).filter(Boolean)
      if (ids.length === 0) return NextResponse.json({ error: 'Falta la solicitud.' }, { status: 400 })
      const r = await answerJoinRequests(creds, groupId, ids, body.action === 'approve')
      return r.ok ? NextResponse.json({ ok: true }) : fail(r.error)
    }
    case 'reset_link': {
      if (!groupId) return needGroup()
      const r = await groupInviteLink(creds, groupId, true)
      return r.ok ? NextResponse.json({ ok: true, inviteLink: r.link }) : fail(r.error)
    }
    case 'update': {
      if (!groupId) return needGroup()
      const r = await updateGroup(creds, groupId, { subject: body?.subject, description: body?.description })
      return r.ok ? NextResponse.json({ ok: true }) : fail(r.error)
    }
    case 'delete': {
      if (!groupId) return needGroup()
      const r = await deleteGroup(creds, groupId)
      return r.ok ? NextResponse.json({ ok: true }) : fail(r.error)
    }
    case 'save_template': {
      const name = String(body?.name || '').trim()
      const language = String(body?.language || '').trim()
      const { data: bot } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()
      const params: string[] = (Array.isArray(body?.params) ? body.params : []).map((p: unknown) => String(p ?? '').trim()).filter(Boolean)
      const settings = { ...(bot?.settings || {}), whatsappGroupInviteTemplate: name && language ? { name, language, params } : null }
      const { error } = await supabaseAdmin.from('bots').update({ settings }).eq('id', botId)
      return error ? NextResponse.json({ error: error.message }, { status: 500 }) : NextResponse.json({ ok: true })
    }
    default:
      return NextResponse.json({ error: 'Acción no válida.' }, { status: 400 })
  }
}
