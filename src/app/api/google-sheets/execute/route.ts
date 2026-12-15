import { NextResponse } from 'next/server'
import { createSign } from 'crypto'
import { getConnection, getValidAccessToken as getValidOAuthAccessToken } from '@/lib/googleSheetsOAuthClient'
import { requireBotAccess, requireSignedIn } from '@/lib/internalAuth'

export const dynamic = 'force-dynamic'

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function getAccessToken(botId?: string): Promise<string> {
  if (botId) {
    const connection = await getConnection(botId)
    if (connection) return getValidOAuthAccessToken(connection)
  }
  return getServiceAccountAccessToken()
}

async function getServiceAccountAccessToken(): Promise<string> {
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL
  const rawKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY
  if (!clientEmail || !rawKey) {
    throw new Error('Credenciales de cuenta de servicio de Google no configuradas (GOOGLE_SERVICE_ACCOUNT_EMAIL / GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY).')
  }
  const privateKey = rawKey.replace(/\\n/g, '\n')
  const now = Math.floor(Date.now() / 1000)
  const header = { alg: 'RS256', typ: 'JWT' }
  const claimSet = {
    iss: clientEmail,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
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

function extractSpreadsheetId(url: string): string {
  const match = (url || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)
  if (!match) throw new Error('URL de hoja de cálculo inválida.')
  return match[1]
}

function colIndexToLetter(index: number): string {
  let letter = ''
  let n = index + 1
  while (n > 0) {
    const rem = (n - 1) % 26
    letter = String.fromCharCode(65 + rem) + letter
    n = Math.floor((n - 1) / 26)
  }
  return letter
}

async function fetchSheetValues(accessToken: string, spreadsheetId: string, sheetName: string) {
  const range = sheetName && sheetName.trim() ? sheetName.trim() : 'A1:ZZ10000'
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}`
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } })
  const data = await res.json()
  if (!res.ok) {
    console.error(`GSHEETS_EXECUTE: fetchSheetValues failed (status ${res.status}):`, data.error?.message || data)
    throw new Error(data.error?.message || 'No se pudo leer la hoja.')
  }
  const values: string[][] = data.values || []
  const headers = values[0] || []
  const rows = values.slice(1)
  return { headers, rows }
}

function evaluateFilter(cellValue: any, op: string, targetVal: string): boolean {
  const a = String(cellValue ?? '').trim().toLowerCase()
  const b = String(targetVal ?? '').trim().toLowerCase()
  const an = parseFloat(a)
  const bn = parseFloat(b)
  const bothNumeric = !isNaN(an) && !isNaN(bn)
  switch ((op || '').trim()) {
    case 'Es': return a === b
    case 'No Es': return a !== b
    case 'Contiene': return a.includes(b)
    case 'No contiene': return !a.includes(b)
    case 'Empieza Por': return a.startsWith(b)
    case 'Termina en': return a.endsWith(b)
    case 'Mayor que': return bothNumeric ? an > bn : a > b
    case 'Menor Que': return bothNumeric ? an < bn : a < b
    case 'Mayor o Igual A': return bothNumeric ? an >= bn : a >= b
    case 'Menor o Igual A': return bothNumeric ? an <= bn : a <= b
    default: return true
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const { action, sheetUrl, sheetName, lookupFilters = [], values = {}, botId } = body

    if (!sheetUrl) return NextResponse.json({ error: 'Falta la hoja de cálculo.' }, { status: 400 })

    const authError = botId ? await requireBotAccess(request, botId) : await requireSignedIn()
    if (authError) return authError

    const spreadsheetId = extractSpreadsheetId(sheetUrl)
    const connectionForLog = botId ? await getConnection(botId) : null
    console.log(`GSHEETS_EXECUTE: action="${action}" botId=${botId || 'none'} usingConnection=${!!connectionForLog} connectionEmail=${connectionForLog?.email || 'n/a'}`)
    const accessToken = await getAccessToken(botId)

    if (action === 'Enviar datos') {
      const { headers } = await fetchSheetValues(accessToken, spreadsheetId, sheetName)
      const orderedHeaders = headers.length > 0 ? headers : Object.keys(values)
      const row = orderedHeaders.map((h: string) => values[h] ?? '')
      const range = `${sheetName && sheetName.trim() ? sheetName.trim() + '!' : ''}A1`
      const res = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ values: [row] })
        }
      )
      const data = await res.json()
      if (!res.ok) {
        console.error(`GSHEETS_EXECUTE: append failed (status ${res.status}):`, data.error?.message || data)
        throw new Error(data.error?.message || 'No se pudo escribir en la hoja.')
      }
      return NextResponse.json({ ok: true, updatedRange: data.updates?.updatedRange })
    }

    if (action === 'Actualizar Fila' || action === 'Vaciar Fila') {
      const { headers, rows } = await fetchSheetValues(accessToken, spreadsheetId, sheetName)
      const rowIndex = rows.findIndex((r: string[]) =>
        lookupFilters.every((f: any) => {
          const colIdx = headers.indexOf(f.col)
          const cellVal = colIdx >= 0 ? r[colIdx] : ''
          return evaluateFilter(cellVal, f.op, f.val)
        })
      )
      if (rowIndex === -1) {
        return NextResponse.json({ ok: false, message: 'No se encontró ninguna fila que coincida con los filtros.' })
      }
      const sheetRowNumber = rowIndex + 2
      const lastColLetter = colIndexToLetter(Math.max(headers.length - 1, 0))
      const tabPrefix = sheetName && sheetName.trim() ? sheetName.trim() + '!' : ''
      const range = `${tabPrefix}A${sheetRowNumber}:${lastColLetter}${sheetRowNumber}`

      if (action === 'Vaciar Fila') {
        const res = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}:clear`,
          { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` } }
        )
        const data = await res.json()
        if (!res.ok) throw new Error(data.error?.message || 'No se pudo vaciar la fila.')
        return NextResponse.json({ ok: true })
      } else {
        const existingRow = rows[rowIndex] || []
        const newRow = headers.map((h: string, i: number) => (values[h] !== undefined ? values[h] : (existingRow[i] ?? '')))
        const res = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
          {
            method: 'PUT',
            headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ values: [newRow] })
          }
        )
        const data = await res.json()
        if (!res.ok) throw new Error(data.error?.message || 'No se pudo actualizar la fila.')
        return NextResponse.json({ ok: true, updatedRange: data.updatedRange })
      }
    }

    return NextResponse.json({ error: `Acción no soportada: ${action}` }, { status: 400 })
  } catch (err: any) {
    console.error('GSHEETS_EXECUTE: Error:', err.message || err)
    return NextResponse.json({ error: err.message || 'Error desconocido' }, { status: 500 })
  }
}
