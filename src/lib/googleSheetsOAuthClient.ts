import { supabaseAdmin } from '@/lib/supabaseAdmin'

export async function getConnection(botId?: string) {
  if (!botId) return null
  const { data, error } = await supabaseAdmin
    .from('google_sheets_connections')
    .select('*')
    .eq('bot_id', botId)
    .order('connected_at', { ascending: false })
    .limit(1)
  if (error) throw new Error(error.message)
  return data?.[0] || null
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
  if (!res.ok) throw new Error(data.error_description || data.error || 'No se pudo renovar el acceso a Google Sheets.')

  const newExpiresAt = new Date(Date.now() + (data.expires_in || 3600) * 1000).toISOString()
  await supabaseAdmin
    .from('google_sheets_connections')
    .update({ access_token: data.access_token, expires_at: newExpiresAt })
    .eq('id', connection.id)

  connection.access_token = data.access_token
  return data.access_token
}
