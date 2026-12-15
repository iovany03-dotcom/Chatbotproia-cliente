import { NextResponse } from 'next/server'
import { handleMcpPost } from '@/lib/mcpHttp'

export async function POST(request: Request) {
  return handleMcpPost(request, 'auditoria')
}

export async function GET() {
  return new NextResponse('Method Not Allowed — este servidor MCP solo soporta POST.', { status: 405, headers: { Allow: 'POST' } })
}
