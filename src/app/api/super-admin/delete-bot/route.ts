import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { getSignedInUser } from '@/lib/serverAuth'
import { isSuperAdminEmail } from '@/lib/authConfig'

export async function POST(request: Request) {
  try {
    const user = await getSignedInUser()
    if (!user || !isSuperAdminEmail(user.email)) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    }

    const { botId } = await request.json() as { botId: string }
    if (!botId) {
      return NextResponse.json({ error: 'Falta botId.' }, { status: 400 })
    }

    const { data: contactRows, error: contactsLookupErr } = await supabaseAdmin
      .from('contacts').select('id').eq('bot_id', botId)
    if (contactsLookupErr) throw new Error(`Buscando contactos: ${contactsLookupErr.message}`)
    const contactIds = (contactRows || []).map(c => c.id)

    const { data: convRows, error: convsLookupErr } = await supabaseAdmin
      .from('conversations').select('id').eq('bot_id', botId)
    if (convsLookupErr) throw new Error(`Buscando conversaciones: ${convsLookupErr.message}`)
    const convIds = (convRows || []).map(c => c.id)

    if (convIds.length > 0) {
      const { error } = await supabaseAdmin.from('messages').delete().in('conversation_id', convIds)
      if (error) throw new Error(`Borrando mensajes: ${error.message}`)
    }

    const { error: convDelErr } = await supabaseAdmin.from('conversations').delete().eq('bot_id', botId)
    if (convDelErr) throw new Error(`Borrando conversaciones: ${convDelErr.message}`)

    if (contactIds.length > 0) {
      const { error } = await supabaseAdmin.from('contacts').delete().eq('bot_id', botId)
      if (error) throw new Error(`Borrando contactos: ${error.message}`)
    }

    const { error: channelsDelErr } = await supabaseAdmin.from('channels').delete().eq('bot_id', botId)
    if (channelsDelErr) throw new Error(`Borrando canales: ${channelsDelErr.message}`)

    return NextResponse.json({
      ok: true,
      summary: { contactsDeleted: contactIds.length, conversationsDeleted: convIds.length }
    })
  } catch (err: any) {
    console.error('DELETE_BOT_CASCADE: Error:', err)
    return NextResponse.json({ error: err.message || 'Error inesperado al eliminar los datos del bot.' }, { status: 500 })
  }
}
