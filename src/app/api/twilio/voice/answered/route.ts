import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { validateTwilioSignature, adminIdFromIdentity, type VoiceChannelCredentials } from '@/lib/twilioClient'
import { decrypt } from '@/lib/crypto'
import { notifyCallAnswered } from '@/lib/callAnswered'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const url = new URL(request.url)
  const botId = url.searchParams.get('botId')
  const form = await request.formData()
  const params: Record<string, string> = {}
  for (const [key, value] of form.entries()) params[key] = String(value)
  const signature = request.headers.get('x-twilio-signature')

  if (!botId) return new NextResponse(null, { status: 204 })
  const { data: channel } = await supabaseAdmin.from('channels').select('credentials').eq('type', 'voice').eq('bot_id', botId).maybeSingle()
  if (!channel?.credentials) return new NextResponse(null, { status: 204 })
  const creds = channel.credentials as VoiceChannelCredentials
  if (!validateTwilioSignature(decrypt(creds.authTokenEncrypted), request.url, params, signature)) {
    return NextResponse.json({ error: 'Firma inválida.' }, { status: 403 })
  }

  if (params.CallStatus === 'in-progress') {
    const adminId = adminIdFromIdentity((params.To || '').replace(/^client:/, ''))
    const parentCallSid = params.ParentCallSid
    if (adminId && parentCallSid) {
      try {
        await notifyCallAnswered({ botId, parentCallSid, answeredAdminId: adminId })
      } catch (err) {
        console.error('TWILIO_ANSWERED: Error notificando quién contestó:', err)
      }
    }
  }
  return new NextResponse(null, { status: 204 })
}
