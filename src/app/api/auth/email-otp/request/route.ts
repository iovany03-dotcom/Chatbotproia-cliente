import { NextResponse } from 'next/server'
import nodemailer from 'nodemailer'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { isSuperAdminEmail } from '@/lib/authConfig'

export async function POST(request: Request) {
  try {
    const { email } = await request.json()
    const cleanEmail = String(email || '').trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return NextResponse.json({ error: 'Escribe un correo válido.' }, { status: 400 })
    }

    const openSignup = String(process.env.ALLOW_OPEN_SIGNUP || '').trim().toLowerCase() === 'true'
    if (!openSignup && !isSuperAdminEmail(cleanEmail)) {
      const { data: identity } = await supabaseAdmin
        .from('bot_admin_identities')
        .select('bot_id')
        .eq('email', cleanEmail)
        .limit(1)
        .maybeSingle()
      if (!identity) {
        return NextResponse.json({ error: 'Este correo no tiene acceso. Pide al administrador que te agregue como asesor.' }, { status: 403 })
      }
    }

    let smtp = {
      host: String(process.env.SMTP_HOST || '').trim(),
      user: String(process.env.SMTP_USER || '').trim(),
      password: String(process.env.SMTP_PASSWORD || ''),
      port: Number(process.env.SMTP_PORT || 465),
      sender: String(process.env.SMTP_FROM || '').trim()
    }
    if (!smtp.host) {
      const { data: botRow } = await supabaseAdmin.from('bots').select('settings').not('settings->>smtpHost', 'is', null).neq('settings->>smtpHost', '').limit(1).maybeSingle()
      const settings = botRow?.settings || {}
      smtp = {
        host: String(settings?.smtpHost || '').trim(),
        user: String(settings?.smtpUser || '').trim(),
        password: String(settings?.smtpPassword || ''),
        port: Number(settings?.smtpPort || 465),
        sender: String(settings?.smtpSender || '').trim()
      }
    }
    if (!smtp.host || !smtp.user || !smtp.password || !Number.isFinite(smtp.port)) {
      return NextResponse.json({ error: 'El correo de la plataforma no está configurado (variables SMTP_HOST, SMTP_USER y SMTP_PASSWORD).' }, { status: 400 })
    }

    const { error: createError } = await supabaseAdmin.auth.admin.createUser({ email: cleanEmail, email_confirm: true })
    if (createError && !/already|registered|exists/i.test(createError.message || '')) {
      return NextResponse.json({ error: createError.message || 'No se pudo preparar tu cuenta.' }, { status: 500 })
    }

    const { data, error } = await supabaseAdmin.auth.admin.generateLink({ type: 'magiclink', email: cleanEmail })
    if (error || !data?.properties?.email_otp) {
      return NextResponse.json({ error: error?.message || 'No se pudo generar el código de acceso.' }, { status: 500 })
    }
    const code = data.properties.email_otp

    const sender = smtp.sender || smtp.user
    const appName = String(process.env.NEXT_PUBLIC_APP_NAME || 'ChatbotProIA').trim()
    const transport = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.port === 465,
      auth: { user: smtp.user, pass: smtp.password }
    })
    await transport.sendMail({
      from: `${appName} <${sender}>`,
      to: cleanEmail,
      subject: `${code} — Tu código de acceso a ${appName}`,
      text: `Tu código de acceso es: ${code}\n\nEscríbelo en la pantalla de inicio de sesión para entrar. Vence en unos minutos — si tú no lo pediste, ignora este correo.`
    })

    return NextResponse.json({ ok: true })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error inesperado al enviar el código.' }, { status: 500 })
  }
}
