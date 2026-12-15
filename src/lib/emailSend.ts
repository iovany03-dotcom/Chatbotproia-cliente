import nodemailer from 'nodemailer'
import { decrypt } from '@/lib/crypto'
import { emailAttachmentContentType } from '@/lib/emailAttachments'

export type EmailChannelCredentials = {
  email: string
  smtpHost: string
  smtpPort: number
  smtpUsername?: string
  emailPasswordEncrypted: string
}

export type SendEmailResult = { ok: boolean; messageId?: string; error?: string }

export async function sendEmail(opts: {
  credentials: EmailChannelCredentials
  to: string
  subject: string
  text?: string
  html?: string
  inReplyTo?: string
  attachments?: { filename: string; path: string; contentType?: string }[]
}): Promise<SendEmailResult> {
  const creds = opts.credentials
  if (!creds?.smtpHost || !creds?.email || !creds?.emailPasswordEncrypted) {
    return { ok: false, error: 'El canal de Email no está configurado.' }
  }
  if (!opts.to) {
    return { ok: false, error: 'El contacto no tiene una dirección de correo.' }
  }

  try {
    const password = decrypt(creds.emailPasswordEncrypted)
    const port = Number(creds.smtpPort) || 587
    const transporter = nodemailer.createTransport({
      host: creds.smtpHost,
      port,

      secure: port === 465,
      auth: { user: creds.smtpUsername || creds.email, pass: password }
    })

    const info = await transporter.sendMail({
      from: creds.email,
      to: opts.to,
      subject: opts.subject || '(sin asunto)',
      text: opts.text || undefined,
      html: opts.html || undefined,
      ...(opts.inReplyTo ? { inReplyTo: opts.inReplyTo, references: opts.inReplyTo } : {}),
      ...(opts.attachments && opts.attachments.length > 0
        ? { attachments: opts.attachments.map(a => ({ ...a, contentType: a.contentType || emailAttachmentContentType(a.filename) })) }
        : {})
    })

    return { ok: true, messageId: info.messageId }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Error inesperado al enviar el correo.' }
  }
}
