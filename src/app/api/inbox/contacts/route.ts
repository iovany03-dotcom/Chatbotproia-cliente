import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'
import { whatsappIdVariants } from '@/lib/conversationImport'
import { PROVIDER_TAG } from '@/lib/providerContactRules'

export const dynamic = 'force-dynamic'

function normalizeWhatsappNumber(value: unknown, defaultCountryCode: string): string | null {
  let digits = String(value || '').replace(/\D/g, '')
  if (!digits) return null

  if (digits.startsWith('521') && digits.length === 13) digits = `52${digits.slice(3)}`

  if (defaultCountryCode === '52' && digits.length === 10) digits = `52${digits}`
  else if (defaultCountryCode === '34' && /^[67]\d{8}$/.test(digits)) digits = `34${digits}`

  return digits.length >= 8 && digits.length <= 15 ? digits : null
}

async function createEmailContact({ botId, name, email }: { botId: string; name: string; email: string }): Promise<NextResponse> {
  const cleanEmail = email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return NextResponse.json({ error: 'Escribe un nombre y un correo válido.' }, { status: 400 })
  }

  const { data: emailChannel, error: channelError } = await supabaseAdmin
    .from('channels')
    .select('id')
    .eq('bot_id', botId)
    .eq('type', 'email')
    .limit(1)
    .maybeSingle()

  if (channelError) throw new Error(channelError.message)
  if (!emailChannel) {
    return NextResponse.json({ error: 'Esta cuenta no tiene un canal de Email conectado.' }, { status: 409 })
  }

  const { data: matchingContacts, error: contactLookupError } = await supabaseAdmin
    .from('contacts')
    .select('*')
    .eq('bot_id', botId)
    .eq('email', cleanEmail)
    .order('created_at', { ascending: true })
    .limit(1)

  if (contactLookupError) throw new Error(contactLookupError.message)
  const existingContact = matchingContacts?.[0] || null

  let contact = existingContact
  let createdContactId: string | null = null
  if (!contact) {
    const now = new Date()
    const contactDate = new Intl.DateTimeFormat('es-MX', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
    }).format(now)

    const { data: insertedContact, error: createContactError } = await supabaseAdmin
      .from('contacts')
      .insert({
        first_name: name,
        last_name: '',
        email: cleanEmail,
        source_channel: 'email',
        tags: ['Todo'],
        variables: { contact_date: contactDate, contact_origin: 'Mensaje de Entrada' },
        bot_id: botId
      })
      .select('*')
      .single()

    if (createContactError || !insertedContact) {
      throw new Error(createContactError?.message || 'No se pudo crear el contacto.')
    }
    contact = insertedContact
    createdContactId = insertedContact.id
  } else if (name && name !== contact.first_name) {
    const { data: updatedContact, error: updateError } = await supabaseAdmin
      .from('contacts')
      .update({ first_name: name })
      .eq('id', contact.id)
      .select('*')
      .single()
    if (updateError) throw new Error(updateError.message)
    contact = updatedContact || contact
  }

  const { data: existingConversation, error: conversationLookupError } = await supabaseAdmin
    .from('conversations')
    .select('*')
    .eq('bot_id', botId)
    .eq('contact_id', contact.id)
    .eq('channel_id', emailChannel.id)
    .order('last_message_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (conversationLookupError) throw new Error(conversationLookupError.message)

  let conversation = existingConversation
  if (!conversation) {
    const now = new Date().toISOString()
    const { data: insertedConversation, error: createConversationError } = await supabaseAdmin
      .from('conversations')
      .insert({
        contact_id: contact.id,
        channel_id: emailChannel.id,
        bot_id: botId,
        status: 'open',
        last_message_preview: 'Contacto creado para enviar un correo',
        last_message_at: now
      })
      .select('*')
      .single()

    if (createConversationError || !insertedConversation) {
      if (createdContactId) {
        await supabaseAdmin.from('contacts').delete().eq('id', createdContactId)
      }
      throw new Error(createConversationError?.message || 'No se pudo crear la conversación.')
    }
    conversation = insertedConversation
  }

  return NextResponse.json({ ok: true, contact, conversation, reused: Boolean(existingContact || existingConversation) })
}

export async function POST(request: Request) {
  let createdContactId: string | null = null

  try {
    const body = await request.json()
    const botId = String(body?.botId || '').trim()
    const name = String(body?.name || '').trim()
    const email = String(body?.email || '').trim()

    const channelType = body?.channelType === 'email' ? 'email' : 'whatsapp'

    const isProvider = body?.contactType === 'proveedor'
    const providerStatus = body?.botEnabled === true ? 'bot' : 'open'

    if (!botId || !name) {
      return NextResponse.json(
        { error: channelType === 'email' ? 'Escribe un nombre y un correo válido.' : 'Escribe un nombre y un número de WhatsApp válido con código de país.' },
        { status: 400 }
      )
    }

    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    if (channelType === 'email') {
      return await createEmailContact({ botId, name, email })
    }

    const { data: whatsappChannel, error: channelError } = await supabaseAdmin
      .from('channels')
      .select('id, credentials')
      .eq('bot_id', botId)
      .eq('type', 'whatsapp')
      .limit(1)
      .maybeSingle()

    if (channelError) throw new Error(channelError.message)
    if (!whatsappChannel) {
      return NextResponse.json(
        { error: 'Esta cuenta no tiene un canal de WhatsApp conectado.' },
        { status: 409 }
      )
    }

    const credentials = whatsappChannel.credentials || {}
    if (!credentials.connectedWhatsAppPhoneId || !credentials.connectedWhatsAppToken) {
      return NextResponse.json(
        { error: 'El canal de WhatsApp está incompleto. Reconéctalo en Ajustes > Canales.' },
        { status: 409 }
      )
    }

    const businessNumber = String(credentials.connectedWhatsAppPhoneNumber || '').replace(/\D/g, '')
    const defaultCountryCode = businessNumber.startsWith('34') ? '34'
      : businessNumber.startsWith('52') ? '52'
      : ''
    const whatsappId = normalizeWhatsappNumber(body?.phone, defaultCountryCode)
    if (!whatsappId) {
      return NextResponse.json(
        { error: 'Escribe un nombre y un número de WhatsApp válido con código de país.' },
        { status: 400 }
      )
    }

    const { data: matchingContacts, error: contactLookupError } = await supabaseAdmin
      .from('contacts')
      .select('*')
      .eq('bot_id', botId)
      .in('whatsapp_id', whatsappIdVariants(whatsappId))
      .order('created_at', { ascending: true })
      .limit(1)

    if (contactLookupError) throw new Error(contactLookupError.message)
    const existingContact = matchingContacts?.[0] || null

    let contact = existingContact
    if (!contact) {
      const now = new Date()
      const contactDate = new Intl.DateTimeFormat('es-MX', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(now)

      const { data: insertedContact, error: createContactError } = await supabaseAdmin
        .from('contacts')
        .insert({
          first_name: name,
          last_name: '',
          email,
          whatsapp_id: whatsappId,
          tags: isProvider ? ['Todo', PROVIDER_TAG] : ['Todo'],
          variables: {
            contact_date: contactDate,
            contact_origin: 'Mensaje de Entrada'
          },
          bot_id: botId
        })
        .select('*')
        .single()

      if (createContactError || !insertedContact) {
        throw new Error(createContactError?.message || 'No se pudo crear el contacto.')
      }
      contact = insertedContact
      createdContactId = insertedContact.id
    } else {

      const updates: Record<string, any> = {}
      if (name && name !== contact.first_name) updates.first_name = name
      if (email && email !== contact.email) updates.email = email
      const currentTags: string[] = Array.isArray(contact.tags) ? contact.tags : []
      if (isProvider && !currentTags.includes(PROVIDER_TAG)) updates.tags = [...currentTags, PROVIDER_TAG]
      if (Object.keys(updates).length > 0) {
        const { data: updatedContact, error: updateError } = await supabaseAdmin
          .from('contacts')
          .update(updates)
          .eq('id', contact.id)
          .select('*')
          .single()
        if (updateError) throw new Error(updateError.message)
        contact = updatedContact || contact
      }
    }

    const { data: existingConversation, error: conversationLookupError } = await supabaseAdmin
      .from('conversations')
      .select('*')
      .eq('bot_id', botId)
      .eq('contact_id', contact.id)
      .eq('channel_id', whatsappChannel.id)
      .order('last_message_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (conversationLookupError) throw new Error(conversationLookupError.message)

    let conversation = existingConversation
    if (!conversation) {
      const now = new Date().toISOString()
      const { data: insertedConversation, error: createConversationError } = await supabaseAdmin
        .from('conversations')
        .insert({
          contact_id: contact.id,
          channel_id: whatsappChannel.id,
          bot_id: botId,
          status: isProvider ? providerStatus : 'open',
          last_message_preview: 'Contacto creado para enviar plantilla',
          last_message_at: now
        })
        .select('*')
        .single()

      if (createConversationError || !insertedConversation) {
        if (createdContactId) {
          await supabaseAdmin.from('contacts').delete().eq('id', createdContactId)
        }
        throw new Error(createConversationError?.message || 'No se pudo crear la conversación.')
      }
      conversation = insertedConversation
    } else if (isProvider && conversation.status !== providerStatus) {
      const { data: updatedConversation } = await supabaseAdmin
        .from('conversations')
        .update({ status: providerStatus })
        .eq('id', conversation.id)
        .select('*')
        .single()
      conversation = updatedConversation || conversation
    }

    return NextResponse.json({
      ok: true,
      contact,
      conversation,
      reused: Boolean(existingContact || existingConversation)
    })
  } catch (error: any) {
    console.error('INBOX_CONTACT_CREATE:', error?.message || error)
    return NextResponse.json(
      { error: error?.message || 'No se pudo crear el contacto de WhatsApp.' },
      { status: 500 }
    )
  }
}
