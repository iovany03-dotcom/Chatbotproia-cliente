import { supabaseAdmin } from '@/lib/supabaseAdmin'

export async function getConnection(connectionId?: string, botId?: string) {
  let query = supabaseAdmin.from('google_calendar_connections').select('*')
  query = connectionId ? query.eq('id', connectionId) : query.eq('bot_id', botId)
  const { data, error } = await query.limit(1)
  if (error) throw new Error(error.message)
  const connection = data?.[0]
  if (!connection) throw new Error('No hay ninguna cuenta de Google Calendar conectada.')
  return connection
}

export async function getValidAccessToken(connection: any): Promise<string> {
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

  connection.access_token = data.access_token
  return data.access_token
}

export async function getFreeBusy(connection: any, timeMinISO: string, timeMaxISO: string): Promise<{ start: string, end: string }[]> {
  const accessToken = await getValidAccessToken(connection)
  const calendarId = connection.calendar_id || 'primary'
  const res = await fetch('https://www.googleapis.com/calendar/v3/freeBusy', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ timeMin: timeMinISO, timeMax: timeMaxISO, items: [{ id: calendarId }] })
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error?.message || 'No se pudo consultar la disponibilidad del calendario.')
  return data.calendars?.[calendarId]?.busy || []
}

export async function createCalendarEvent(connection: any, summary: string, description: string, startISO: string, durationMinutes: number) {
  const accessToken = await getValidAccessToken(connection)
  const calendarId = encodeURIComponent(connection.calendar_id || 'primary')
  const start = new Date(startISO)
  const end = new Date(start.getTime() + durationMinutes * 60_000)

  const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      summary,
      description,
      start: { dateTime: start.toISOString() },
      end: { dateTime: end.toISOString() }
    })
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error?.message || 'No se pudo crear el evento en Google Calendar.')
  return data
}

export async function updateCalendarEventTime(connection: any, eventId: string, startISO: string, durationMinutes: number) {
  const accessToken = await getValidAccessToken(connection)
  const calendarId = encodeURIComponent(connection.calendar_id || 'primary')
  const start = new Date(startISO)
  const end = new Date(start.getTime() + durationMinutes * 60_000)

  const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events/${eventId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      start: { dateTime: start.toISOString() },
      end: { dateTime: end.toISOString() }
    })
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error?.message || 'No se pudo reagendar el evento en Google Calendar.')
  return data
}

export async function cancelCalendarEvent(connection: any, eventId: string) {
  const accessToken = await getValidAccessToken(connection)
  const calendarId = encodeURIComponent(connection.calendar_id || 'primary')
  const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events/${eventId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` }
  })
  if (!res.ok && res.status !== 410 && res.status !== 404) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data.error?.message || 'No se pudo cancelar el evento en Google Calendar.')
  }
}
