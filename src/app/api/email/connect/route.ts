import { NextResponse } from 'next/server'
import { ImapFlow } from 'imapflow'
import nodemailer from 'nodemailer'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { encrypt } from '@/lib/crypto'

export async function POST(request: Request) {
  try {
    const { botId, email, password, imapHost, imapPort, smtpHost, smtpPort } = await request.json()

    const missing = !botId || !email || !password || !imapHost || !imapPort || !smtpHost || !smtpPort
    if (missing) {
      return NextResponse.json({ error: 'Faltan datos: correo, contraseña, servidor/puerto IMAP y servidor/puerto SMTP.' }, { status: 400 })
    }

    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const cleanEmail = String(email).trim()
    const cleanPassword = String(password)
    const cleanImapHost = String(imapHost).trim()
    const cleanSmtpHost = String(smtpHost).trim()
    const imapPortNum = Number(imapPort)
    const smtpPortNum = Number(smtpPort)

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return NextResponse.json({ error: 'La dirección de correo no es válida.' }, { status: 400 })
    }
    if (!Number.isFinite(imapPortNum) || !Number.isFinite(smtpPortNum)) {
      return NextResponse.json({ error: 'El puerto IMAP y SMTP deben ser números.' }, { status: 400 })
    }

    const imapClient = new ImapFlow({
      host: cleanImapHost,
      port: imapPortNum,
      secure: imapPortNum === 993,
      auth: { user: cleanEmail, pass: cleanPassword },
      logger: false
    })
    try {
      await imapClient.connect()
      await imapClient.logout()
    } catch (err: any) {
      try { imapClient.close() } catch {}
      return NextResponse.json({ error: `No se pudo conectar por IMAP: ${err?.message || 'credenciales o servidor inválidos.'}` }, { status: 400 })
    }

    const smtpTransport = nodemailer.createTransport({
      host: cleanSmtpHost,
      port: smtpPortNum,
      secure: smtpPortNum === 465,
      auth: { user: cleanEmail, pass: cleanPassword }
    })
    try {
      await smtpTransport.verify()
    } catch (err: any) {
      return NextResponse.json({ error: `No se pudo conectar por SMTP: ${err?.message || 'credenciales o servidor inválidos.'}` }, { status: 400 })
    }

    const { data: existing } = await supabaseAdmin.from('channels').select('id, credentials').eq('type', 'email').eq('bot_id', botId)

    const pollSince = (existing && existing.length > 0 && existing[0]?.credentials?.pollSince) || new Date().toISOString()
    const credentials = {
      email: cleanEmail,
      imapHost: cleanImapHost,
      imapPort: imapPortNum,
      smtpHost: cleanSmtpHost,
      smtpPort: smtpPortNum,
      emailPasswordEncrypted: encrypt(cleanPassword),
      pollSince
    }

    if (existing && existing.length > 0) {
      await supabaseAdmin.from('channels').update({ credentials }).eq('id', existing[0].id)
    } else {
      await supabaseAdmin.from('channels').insert({ type: 'email', name: cleanEmail, credentials, bot_id: botId })
    }

    return NextResponse.json({ ok: true, email: cleanEmail })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Error inesperado al conectar el correo.' }, { status: 500 })
  }
}
