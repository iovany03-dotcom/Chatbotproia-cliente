import nodemailer from 'nodemailer'
import { emailAttachmentContentType } from '@/lib/emailAttachments'

export async function sendBotEmail(opts: {
  settings: any
  to: string
  subject: string
  text: string
  attachments?: { filename: string; content: Buffer }[]
}): Promise<{ ok: boolean; error?: string }> {
  const { settings, to, subject, text, attachments } = opts
  const useBotSmtp = !!String(settings?.smtpHost || '').trim()
  const smtpHost = String((useBotSmtp ? settings?.smtpHost : process.env.SMTP_HOST) || '').trim()
  const smtpUser = String((useBotSmtp ? settings?.smtpUser : process.env.SMTP_USER) || '').trim()
  const smtpPassword = String((useBotSmtp ? settings?.smtpPassword : process.env.SMTP_PASSWORD) || '')
  const smtpPort = Number((useBotSmtp ? settings?.smtpPort : process.env.SMTP_PORT) || 465)
  const smtpSender = String((useBotSmtp ? settings?.smtpSender : process.env.SMTP_FROM) || smtpUser).trim()
  const appName = String(process.env.NEXT_PUBLIC_APP_NAME || 'ChatbotProIA').trim()

  if (smtpHost && smtpUser && smtpPassword && Number.isFinite(smtpPort)) {
    try {
      const transport = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: { user: smtpUser, pass: smtpPassword }
      })
      await transport.sendMail({
        from: `${appName} <${smtpSender}>`, to, subject, text,
        attachments: attachments?.map(a => ({ ...a, contentType: emailAttachmentContentType(a.filename) }))
      })
      return { ok: true }
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Error al enviar por SMTP.' }
    }
  }

  const resendKey = process.env.RESEND_API_KEY
  if (!resendKey) {
    return { ok: false, error: 'No hay correo configurado (variables SMTP_HOST/SMTP_USER/SMTP_PASSWORD, Super Administrador → Login con Email, o RESEND_API_KEY).' }
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.RESEND_FROM_EMAIL || `${appName} <onboarding@resend.dev>`,
        to,
        subject,
        text,
        ...(attachments && attachments.length > 0
          ? { attachments: attachments.map(a => ({ filename: a.filename, content: a.content.toString('base64') })) }
          : {})
      })
    })
    const data = await res.json()
    return { ok: res.ok, error: res.ok ? undefined : (data.message || JSON.stringify(data)) }
  } catch (err: any) {
    return { ok: false, error: err.message }
  }
}
