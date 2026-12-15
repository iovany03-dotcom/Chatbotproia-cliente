import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { publishSocialPost } from '@/lib/socialPublish'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const MAX_PER_RUN = 5

async function handle(request: Request) {
  const expected = process.env.EMAIL_POLL_SECRET || process.env.CRON_SECRET
  if (!expected || request.headers.get('authorization') !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  await supabaseAdmin
    .from('social_posts')
    .update({ status: 'failed', updated_at: new Date().toISOString() })
    .eq('status', 'publishing')
    .lt('updated_at', new Date(Date.now() - 10 * 60 * 1000).toISOString())

  const { data: due, error } = await supabaseAdmin
    .from('social_posts')
    .select('id')
    .eq('status', 'scheduled')
    .lte('scheduled_at', new Date().toISOString())
    .order('scheduled_at', { ascending: true })
    .limit(MAX_PER_RUN)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const results: { id: string; status: string }[] = []
  for (const row of due || []) {
    try {
      const r = await publishSocialPost(row.id)
      results.push({ id: row.id, status: r.status })
    } catch (err) {
      console.error('SOCIAL_POSTS_CRON: Error publicando', row.id, err)
      results.push({ id: row.id, status: 'error' })
    }
  }
  return NextResponse.json({ ok: true, published: results })
}

export const POST = handle
export const GET = handle
