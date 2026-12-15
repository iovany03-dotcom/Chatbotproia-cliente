import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { data } = await supabaseAdmin.from('short_links').select('target_url').eq('slug', slug).maybeSingle()
  if (!data?.target_url) {
    return new NextResponse('Enlace no encontrado.', { status: 404 })
  }
  return NextResponse.redirect(data.target_url, { status: 302 })
}
