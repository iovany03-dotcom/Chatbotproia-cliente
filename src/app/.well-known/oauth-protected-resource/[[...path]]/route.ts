import { NextResponse } from 'next/server'
import { CORS_HEADERS, protectedResourceMetadata, requestOrigin, profileFromResource } from '@/lib/mcpOAuth'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const path = new URL(request.url).pathname.replace(/^\/\.well-known\/oauth-protected-resource/, '')
  return NextResponse.json(protectedResourceMetadata(requestOrigin(request), profileFromResource(path)), { headers: CORS_HEADERS })
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS })
}
