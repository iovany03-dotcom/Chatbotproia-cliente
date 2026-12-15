import { NextResponse } from 'next/server'
import { createSign } from 'crypto'
import { getConnection, getValidAccessToken as getValidOAuthAccessToken } from '@/lib/googleSheetsOAuthClient'
import { requireBotAccess, requireSignedIn } from '@/lib/internalAuth'

export const dynamic = 'force-dynamic'

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function getServiceAccountAccessToken(): Promise<string> {
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL
  const rawKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY
  if (!clientEmail || !rawKey) {
    throw new Error('Credenciales de cuenta de servicio de Google no configuradas.')
  }
  const privateKey = rawKey.replace(/\\n/g, '\n')
  const now = Math.floor(Date.now() / 1000)
  const header = { alg: 'RS256', typ: 'JWT' }
  const claimSet = {
    iss: clientEmail,
    scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now
  }
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claimSet))}`
  const signer = createSign('RSA-SHA256')
  signer.update(unsigned)
  signer.end()
  const signature = signer.sign(privateKey)
  const jwt = `${unsigned}.${base64url(signature)}`

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt
    })
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error_description || data.error || 'No se pudo obtener el token de acceso de Google.')
  return data.access_token
}

async function getAccessToken(botId?: string): Promise<string> {
  if (botId) {
    const connection = await getConnection(botId)
    if (connection) return getValidOAuthAccessToken(connection)
  }
  return getServiceAccountAccessToken()
}

function extractSpreadsheetId(url: string): string {
  const match = (url || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)
  if (!match) throw new Error('URL de hoja de cálculo inválida.')
  return match[1]
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url)
    const sheetUrl = searchParams.get('sheetUrl') || ''
    const requestedTab = searchParams.get('sheetName') || ''
    const botId = searchParams.get('botId') || undefined
    const authError = botId ? await requireBotAccess(req, botId) : await requireSignedIn()
    if (authError) return authError

    const spreadsheetId = extractSpreadsheetId(sheetUrl)
    const accessToken = await getAccessToken(botId)

    const metaRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    )
    const metaData = await metaRes.json()
    if (!metaRes.ok) throw new Error(metaData.error?.message || 'No se pudo leer la hoja de cálculo.')
    const tabs: string[] = (metaData.sheets || []).map((s: any) => s.properties?.title).filter(Boolean)

    const resolvedTab = requestedTab && tabs.includes(requestedTab) ? requestedTab : (tabs[0] || '')

    let headers: string[] = []
    if (resolvedTab) {
      const range = `${resolvedTab}!1:1`
      const valuesRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      )
      const valuesData = await valuesRes.json()
      if (!valuesRes.ok) throw new Error(valuesData.error?.message || 'No se pudo leer los encabezados de la hoja.')
      headers = (valuesData.values?.[0] || []).map((h: any) => String(h ?? '').trim()).filter(Boolean)
    }

    return NextResponse.json({ tabs, headers, resolvedTab })
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Error inspeccionando la hoja de cálculo.' }, { status: 400 })
  }
}
