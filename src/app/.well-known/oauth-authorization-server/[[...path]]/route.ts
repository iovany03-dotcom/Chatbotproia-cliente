import { NextResponse } from 'next/server'
import { CORS_HEADERS, authorizationServerMetadata, requestOrigin } from '@/lib/mcpOAuth'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  return NextResponse.json(authorizationServerMetadata(requestOrigin(request)), { headers: CORS_HEADERS })
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS })
}
