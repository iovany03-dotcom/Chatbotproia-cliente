import { NextResponse } from 'next/server'
import { CORS_HEADERS, issueTokens, issueUserTokens, loadBotForFingerprint, loadBotsForUser, pkceMatches, tokenFingerprint, verifyValue } from '@/lib/mcpOAuth'

export const dynamic = 'force-dynamic'

const err = (error: string, description: string, status = 400) =>
  NextResponse.json({ error, error_description: description }, { status, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } })

export async function POST(request: Request) {
  let params: URLSearchParams
  const contentType = request.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    const json = await request.json().catch(() => ({}))
    params = new URLSearchParams(Object.entries(json || {}).map(([k, v]) => [k, String(v)]))
  } else {
    params = new URLSearchParams(await request.text())
  }

  const grantType = params.get('grant_type')

  if (grantType === 'authorization_code') {
    const code = verifyValue<{ m?: string; b: string; fp: string; u?: string; e?: string; bs?: string[]; c: string; ru: string; cc: string; pf?: string }>(params.get('code'), 'code')
    if (!code) return err('invalid_grant', 'El código no es válido o ya caducó. Vuelve a conectar.')
    if (params.get('client_id') !== code.c) return err('invalid_grant', 'El código pertenece a otro cliente.')
    if (params.get('redirect_uri') !== code.ru) return err('invalid_grant', 'redirect_uri no coincide con el de la autorización.')
    const verifier = params.get('code_verifier') || ''
    if (!verifier || !pkceMatches(verifier, code.cc)) return err('invalid_grant', 'Falló la verificación PKCE (code_verifier).')
    if (code.m === 'user') {
      const bots = await loadBotsForUser(code.e || null, Array.isArray(code.bs) ? code.bs : [])
      if (bots.length === 0) return err('invalid_grant', 'Tu cuenta ya no tiene acceso a esos negocios. Vuelve a conectar.')
      return NextResponse.json(issueUserTokens(String(code.u), code.e || '', bots.map(b => b.id), code.pf === 'auditoria' ? 'auditoria' : ''), { headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } })
    }
    const bot = await loadBotForFingerprint(code.b, code.fp)
    if (!bot) return err('invalid_grant', 'El token del negocio cambió o ya no existe. Vuelve a conectar.')
    return NextResponse.json(issueTokens(bot.id, tokenFingerprint(String(bot.settings.chatbotToken)), code.pf === 'auditoria' ? 'auditoria' : ''), { headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } })
  }

  if (grantType === 'refresh_token') {
    const rt = verifyValue<{ m?: string; b: string; fp: string; u?: string; e?: string; bs?: string[]; pf?: string }>(params.get('refresh_token'), 'rt')
    if (!rt) return err('invalid_grant', 'El refresh token no es válido o ya caducó. Vuelve a conectar.')
    if (rt.m === 'user') {

      const bots = await loadBotsForUser(rt.e || null, Array.isArray(rt.bs) ? rt.bs : [])
      if (bots.length === 0) return err('invalid_grant', 'Tu cuenta ya no tiene acceso a esos negocios. Vuelve a conectar.')
      return NextResponse.json(issueUserTokens(String(rt.u), rt.e || '', bots.map(b => b.id), rt.pf === 'auditoria' ? 'auditoria' : ''), { headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } })
    }
    const bot = await loadBotForFingerprint(rt.b, rt.fp)
    if (!bot) return err('invalid_grant', 'El token del negocio cambió o ya no existe. Vuelve a conectar.')
    return NextResponse.json(issueTokens(bot.id, rt.fp, rt.pf === 'auditoria' ? 'auditoria' : ''), { headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } })
  }

  return err('unsupported_grant_type', 'Solo se soporta authorization_code y refresh_token.')
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS })
}
