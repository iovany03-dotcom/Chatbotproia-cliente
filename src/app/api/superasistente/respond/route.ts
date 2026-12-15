import { NextResponse } from 'next/server'
import { requireBotAccess } from '@/lib/internalAuth'
import { respondAsSuperassistant } from '@/lib/superassistantTools'

export async function POST(request: Request) {
  try {
    const { botId, conversationId, guidance, adminName, emailTo, attachmentUrl, attachmentName, attachmentType, attachments, replyToMessageId, template } = await request.json()

    const hasAttachments = (Array.isArray(attachments) && attachments.length > 0) || !!attachmentUrl
    const hasTemplate = !!(template?.name && template?.language)
    if (!botId || !conversationId || (!String(guidance || '').trim() && !hasAttachments && !hasTemplate)) {
      return NextResponse.json({ error: 'Falta botId, conversationId o la respuesta a redactar.' }, { status: 400 })
    }
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const result = await respondAsSuperassistant({ botId, conversationId, guidance: guidance || '', adminName, emailTo, attachmentUrl, attachmentName, attachmentType, attachments, replyToMessageId, template })
    if (result.ok === false) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json(result)
  } catch (err: any) {
    console.error('Error in /api/superasistente/respond:', err)
    return NextResponse.json({ error: err.message || 'Error interno al responder con el Superasistente.' }, { status: 500 })
  }
}
