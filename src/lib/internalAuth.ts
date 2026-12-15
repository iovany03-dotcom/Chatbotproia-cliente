import { NextResponse } from 'next/server'
import { getSignedInUser, isUserBotAdmin } from './serverAuth'
import { isSuperAdminEmail } from './authConfig'
import { supabaseAdmin } from './supabaseAdmin'
import { getSuspension, SUSPENDED_ERROR } from './accountSuspension'

export function internalFetchHeaders(): Record<string, string> {
  const secret = process.env.INTERNAL_API_SECRET
  return secret ? { 'x-internal-secret': secret } : {}
}

function isInternalRequest(request: Request): boolean {
  const expected = process.env.INTERNAL_API_SECRET
  if (!expected) return false
  return request.headers.get('x-internal-secret') === expected
}

export async function requireBotAccess(request: Request, botId: string | null | undefined, opts?: { allowSuspended?: boolean }): Promise<NextResponse | null> {
  if (isInternalRequest(request)) return null
  if (!botId) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })
  const user = await getSignedInUser()
  if (!user) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })
  const allowed = await isUserBotAdmin(botId, user)
  if (!allowed) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })

  if (!opts?.allowSuspended && request.method !== 'GET' && request.method !== 'HEAD' && !isSuperAdminEmail(user.email)) {
    const { data: bot } = await supabaseAdmin.from('bots').select('accountSuspended:settings->accountSuspended').eq('id', botId).maybeSingle()
    if (getSuspension({ accountSuspended: (bot as any)?.accountSuspended })) return NextResponse.json({ error: SUSPENDED_ERROR, suspended: true }, { status: 403 })
  }
  return null
}

export async function requireSignedIn(): Promise<NextResponse | null> {
  const user = await getSignedInUser()
  if (!user) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })
  return null
}
