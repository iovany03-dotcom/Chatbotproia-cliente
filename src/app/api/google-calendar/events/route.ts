import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess, requireSignedIn } from '@/lib/internalAuth'

export const dynamic = 'force-dynamic'

async function getValidAccessToken(connection: any): Promise<string> {
  const expiresAt = connection.expires_at ? new Date(connection.expires_at).getTime() : 0
  const stillValid = expiresAt - Date.now() > 60_000
  if (stillValid && connection.access_token) return connection.access_token

  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET
  if (!clientId || !clientSecret) throw new Error('GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET no están configurados.')

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: connection.refresh_token,
      grant_type: 'refresh_token'
    })
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error_description || data.error || 'No se pudo renovar el acceso a Google Calendar.')

  const newExpiresAt = new Date(Date.now() + (data.expires_in || 3600) * 1000).toISOString()
  await supabaseAdmin
    .from('google_calendar_connections')
    .update({ access_token: data.access_token, expires_at: newExpiresAt })
    .eq('id', connection.id)

  return data.access_token
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const { connectionId, botId, action, title, startISO, durationMinutes } = body

    const earlyAuthError = botId ? await requireBotAccess(request, botId) : null
    if (earlyAuthError) return earlyAuthError

    let query = supabaseAdmin.from('google_calendar_connections').select('*')
    query = connectionId ? query.eq('id', connectionId) : query.eq('bot_id', botId)
    const { data: connections, error: connErr } = await query.limit(1)
    if (connErr) throw new Error(connErr.message)
    const connection = connections?.[0]
    if (!connection) throw new Error('No hay ninguna cuenta de Google Calendar conectada.')

    const effectiveBotId = connection.bot_id || botId
    const authError = effectiveBotId ? await requireBotAccess(request, effectiveBotId) : await requireSignedIn()
    if (authError) return authError

    const accessToken = await getValidAccessToken(connection)
    const calendarId = encodeURIComponent(connection.calendar_id || 'primary')

    if (action === 'Crear evento en calendario') {
      const start = startISO ? new Date(startISO) : new Date()
      if (isNaN(start.getTime())) throw new Error('No se pudo interpretar la fecha/hora del evento.')
      const end = new Date(start.getTime() + (Number(durationMinutes) || 30) * 60_000)

      const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          summary: title || 'Nuevo evento',
          start: { dateTime: start.toISOString() },
          end: { dateTime: end.toISOString() }
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error?.message || 'No se pudo crear el evento.')
      return NextResponse.json({ ok: true, eventId: data.id, htmlLink: data.htmlLink, start: start.toISOString() })
    }

    if (action === 'Cancelar evento en calendario') {
      const around = startISO ? new Date(startISO) : new Date()
      const timeMin = new Date(around.getTime() - 24 * 60 * 60_000).toISOString()
      const timeMax = new Date(around.getTime() + 24 * 60 * 60_000).toISOString()
      const listUrl = `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events?timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}&q=${encodeURIComponent(title || '')}`
      const listRes = await fetch(listUrl, { headers: { Authorization: `Bearer ${accessToken}` } })
      const listData = await listRes.json()
      if (!listRes.ok) throw new Error(listData.error?.message || 'No se pudo buscar el evento a cancelar.')
      const match = (listData.items || [])[0]
      if (!match) return NextResponse.json({ ok: false, message: 'No se encontró ningún evento que coincida para cancelar.' })

      const delRes = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events/${match.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` }
      })
      if (!delRes.ok && delRes.status !== 410) {
        const delData = await delRes.json().catch(() => ({}))
        throw new Error(delData.error?.message || 'No se pudo cancelar el evento.')
      }
      return NextResponse.json({ ok: true, cancelledTitle: match.summary })
    }

    if (action === 'Buscar eventos del día') {
      const day = startISO ? new Date(startISO) : new Date()
      const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, 0, 0)
      const dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59)
      const listUrl = `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events?timeMin=${encodeURIComponent(dayStart.toISOString())}&timeMax=${encodeURIComponent(dayEnd.toISOString())}&singleEvents=true&orderBy=startTime`
      const listRes = await fetch(listUrl, { headers: { Authorization: `Bearer ${accessToken}` } })
      const listData = await listRes.json()
      if (!listRes.ok) throw new Error(listData.error?.message || 'No se pudo buscar los eventos del día.')
      const events = (listData.items || []).map((e: any) => ({
        summary: e.summary,
        start: e.start?.dateTime || e.start?.date
      }))
      return NextResponse.json({ ok: true, events })
    }

    return NextResponse.json({ error: `Acción no soportada: ${action}` }, { status: 400 })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error desconocido' }, { status: 500 })
  }
}
