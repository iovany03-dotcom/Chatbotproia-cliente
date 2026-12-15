import { NextResponse } from 'next/server'
import { CORS_HEADERS, isAllowedRedirectUri, issueClientId, OAUTH_SCOPE } from '@/lib/mcpOAuth'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  let body: any
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'invalid_client_metadata', error_description: 'El cuerpo no es JSON válido.' }, { status: 400, headers: CORS_HEADERS })
  }
  const redirectUris: string[] = Array.isArray(body?.redirect_uris) ? body.redirect_uris.map((u: unknown) => String(u)) : []
  if (redirectUris.length === 0 || redirectUris.length > 10 || !redirectUris.every(isAllowedRedirectUri)) {
    return NextResponse.json({ error: 'invalid_redirect_uri', error_description: 'redirect_uris debe traer de 1 a 10 direcciones https (o http://localhost).' }, { status: 400, headers: CORS_HEADERS })
  }
  const clientName = String(body?.client_name || 'Cliente MCP')
  return NextResponse.json({
    client_id: issueClientId(redirectUris, clientName),
    client_name: clientName,
    redirect_uris: redirectUris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    scope: OAUTH_SCOPE
  }, { status: 201, headers: CORS_HEADERS })
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS })
}
