import { NextRequest, NextResponse } from 'next/server'
import { lastInboundAt, WHATSAPP_WINDOW_MS } from '@/lib/whatsappWindow'
import fs from 'fs'
import path from 'path'
import os from 'os'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { patchBotSettings } from '@/lib/botSettingsWrite'
import { authenticatePublicApi } from '@/lib/publicApiAuth'
import { whatsappIdVariants } from '@/lib/conversationImport'
import { createWhatsAppTemplate } from '@/lib/whatsappTemplates'
import { type IncomingWebhookConfig, validateIncomingWebhookUrl } from '@/lib/incomingWebhook'

const DB_FILE = path.join(os.tmpdir(), 'api_db.json')

function phoneSearchVariants(value: string): string[] {
  const digits = value.replace(/\D/g, '')
  if (!digits) return []
  const variants = new Set(whatsappIdVariants(digits))
  if (digits.length === 10) {
    variants.add('52' + digits)
    variants.add('521' + digits)
  }
  return Array.from(variants)
}

function normalizeWhatsappNumber(value: unknown, defaultCountryCode: string): string | null {
  let digits = String(value || '').replace(/\D/g, '')
  if (!digits) return null
  if (digits.startsWith('521') && digits.length === 13) digits = `52${digits.slice(3)}`
  if (defaultCountryCode === '52' && digits.length === 10) digits = `52${digits}`
  else if (defaultCountryCode === '34' && /^[67]\d{8}$/.test(digits)) digits = `34${digits}`
  return digits.length >= 8 && digits.length <= 15 ? digits : null
}

function getDB() {
  if (!fs.existsSync(DB_FILE)) {
    const initialData = {
      account: {
        id: 1079750,
        name: "ChatbotPro IA Business",
        fb_page_id: 1000721446,
        instagram_id: 2000721446,
        waba_id: 3000721446,
        wa_phone_id: 4000721446,
        viber_id: 5000721446,
        active: true,
        plan: "Enterprise",
        created: 1714557600,
        total_users: 14,
        stats: {
          messages_today: 128,
          active_conversations: 5,
          bot_handover_rate: "92%",
          avg_response_time: "1.2s"
        }
      },
      admins: [
        { id: 1, email: "admin@chatbotpro.ia", first_name: "Administrador", last_name: "Principal", full_name: "Administrador Principal", profile_pic: "", available: true, role: "owner" }
      ],
      teams: [
        { id: 1, name: "Ventas" },
        { id: 2, name: "Soporte Técnico" },
        { id: 3, name: "Operaciones" }
      ],
      tags: [
        { id: 1995, name: "Lead" },
        { id: 1996, name: "Cliente" },
        { id: 1997, name: "Vip" },
        { id: 1998, name: "Sin responder" }
      ],
      flows: [
        { id: 11111, name: "Flujo Principal de Bienvenida" },
        { id: 22222, name: "Flujo de Ventas y Productos" },
        { id: 33333, name: "Flujo de Preguntas Frecuentes (FAQ)" }
      ],
      custom_fields: [
        { id: 123, name: "lead_score", type: 1, description: "Calificación del cliente potencial" },
        { id: 124, name: "ciudad", type: 0, description: "Ciudad de residencia" },
        { id: 125, name: "fecha_registro", type: 2, description: "Fecha de registro del usuario" }
      ],
      bot_fields: [
        { id: 501, name: "agent_name", type: 0, value: "ProBot IA" },
        { id: 502, name: "support_email", type: 0, value: "contacto@chatbotpro.ia" }
      ],
      integrations: {
        openai: { active: true },
        gemini: { active: true },
        claude: { active: true },
        xai: { active: false },
        deepseek: { active: true },
        google_sheets: { active: false },
        email: { active: true }
      },
      contacts: [
        {
          id: 1,
          page_id: 1079750,
          first_name: "John",
          last_name: "Smith",
          channel: 5,
          profile_pic: "",
          locale: "es_MX",
          gender: 1,
          timezone: -6,
          last_sent: 1718000000000,
          last_delivered: 1718000000000,
          last_seen: 1718000000000,
          last_interaction: 1718000000000,
          subscribed_date: "2026-06-01 12:00:00",
          subscribed: 1,
          phone: "+1234567890",
          email: "john.smith@gmail.com",
          tags: [
            { id: 1995, name: "Lead" }
          ],
          custom_fields: [
            { id: 123, name: "lead_score", type: 1, value: "85" },
            { id: 124, name: "ciudad", type: 0, value: "Monterrey" }
          ],
          messages: [
            { text: "Hi there! How can I assist you today?", type: "text", role: "assistant" }
          ]
        }
      ],
      pipelines: [
        { id: 101, name: "Embudo de Ventas" },
        { id: 102, name: "Soporte Técnico" }
      ],
      pipeline_stages: {
        "101": [
          { id: 1011, name: "Contacto Inicial" },
          { id: 1012, name: "Reunión Agendada" },
          { id: 1013, name: "Propuesta Enviada" },
          { id: 1014, name: "Negociación" },
          { id: 1015, name: "Cerrado Ganado" }
        ],
        "102": [
          { id: 1021, name: "Nuevo Ticket" },
          { id: 1022, name: "En Análisis" },
          { id: 1023, name: "Esperando Cliente" },
          { id: 1024, name: "Resuelto" }
        ]
      },
      opportunities: [
        {
          id: 5001,
          pipeline_id: 101,
          stage_id: 1011,
          contact_id: 1,
          title: "Cotización Servicios DJ & Eventos",
          description: "Cliente interesado en paquete completo con iluminación",
          value: 15000,
          status: "open",
          priority: "high",
          assigned_admins: [1],
          custom_fields: [
            { id: 123, value: "90" }
          ],
          created_at: "2026-07-23 10:00:00"
        }
      ],
      opportunity_comments: [
        {
          id: 9001,
          pipeline_id: 101,
          opportunity_id: 5001,
          content: "Se agendó llamada de seguimiento para el viernes a las 11am.",
          created_by: "Administrador Principal",
          created_at: "2026-07-23 11:30:00"
        }
      ],
      agents: [
        {
          id: 101,
          name: "Asistente General de Atencion",
          prompt: "Eres un asistente virtual amable y profesional para el negocio.",
          max_output_tokens: 1024,
          model: {
            openAI: "gpt-4o",
            gemini: "gemini-2.5-flash",
            claude: "claude-3-7-sonnet",
            xAI: "grok-2",
            deepseek: "deepseek-r1"
          },
          status: "active"
        }
      ],
      agent_functions: [
        { id: 1, name: "agendar_cita", description: "Agendar citas en Google Calendar", created_by: 1, created_at: "2026-07-01 10:00:00" },
        { id: 2, name: "consultar_catalogo", description: "Consultar catálogo de productos y precios", created_by: 1, created_at: "2026-07-01 10:00:00" }
      ],
      agent_mcps: [
        { id: 1, name: "supabase_db_reader", description: "Lector MCP de base de datos Supabase", created_by: 1, created_at: "2026-07-15 12:00:00" },
        { id: 2, name: "google_sheets_sync", description: "Sincronizador MCP con Google Sheets", created_by: 1, created_at: "2026-07-15 12:00:00" }
      ],
      agent_files: [
        { id: "file-01", name: "catalogo_productos_2026.pdf", size: 1048576, created_at: "2026-07-01 10:00:00" },
        { id: "file-02", name: "politicas_de_envio.pdf", size: 524288, created_at: "2026-07-01 10:00:00" }
      ],
      webhooks: [
        { id: 1, url: "https://midominio.com/api/webhook-receiver", events: ["contact.created", "message.received", "opportunity.stage_changed"], active: true }
      ]
    }
    fs.writeFileSync(DB_FILE, JSON.stringify(initialData, null, 2))
  }
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'))
}

function saveDB(data: any) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2))
}

async function handleRequest(request: NextRequest, segments: string[], method: string) {

  const auth = await authenticatePublicApi(request)
  if ('error' in auth) return auth.error
  const bot = auth.bot

  const db = getDB()
  const pathStr = segments.join('/')

  if (pathStr === 'accounts/me' && method === 'GET') {
    const { count } = await supabaseAdmin.from('contacts').select('id', { count: 'exact', head: true }).eq('bot_id', bot.id)
    return NextResponse.json({
      page_id: bot.id,
      name: bot.name,
      active: bot.status === 'active',
      created: bot.created_at,
      total_users: count || 0
    })
  }

  if (pathStr === 'accounts/stats' && method === 'GET') {
    return NextResponse.json({
      total_contacts: db.contacts.length,
      active_pipelines: db.pipelines.length,
      total_opportunities: db.opportunities?.length || 0,
      integrations_active: Object.values(db.integrations).filter((i: any) => i.active).length,
      messages_today: db.account.stats?.messages_today || 128
    })
  }

  if (pathStr === 'accounts/admins' && method === 'GET') {
    return NextResponse.json(db.admins)
  }

  if (pathStr === 'accounts/teams' && method === 'GET') {
    return NextResponse.json(db.teams)
  }

  if (pathStr === 'accounts/tags') {
    if (method === 'GET') return NextResponse.json(db.tags)
    if (method === 'POST') {
      let name = ''
      try {
        const contentType = request.headers.get('content-type') || ''
        if (contentType.includes('application/x-www-form-urlencoded')) {
          const formData = await request.formData()
          name = formData.get('name') as string || ''
        } else {
          const body = await request.json()
          name = body.name || ''
        }
      } catch (e) {}

      if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 })
      const newTag = { id: Date.now(), name }
      db.tags.push(newTag)
      saveDB(db)
      return NextResponse.json({ id: newTag.id, name: newTag.name })
    }
  }

  if (segments[0] === 'accounts' && segments[1] === 'tags' && segments[2] && !segments[3]) {
    const tagId = parseInt(segments[2])
    if (method === 'GET') {
      const tag = db.tags.find((t: any) => t.id === tagId)
      if (!tag) return NextResponse.json({ error: "Tag not found" }, { status: 404 })
      return NextResponse.json(tag)
    }
    if (method === 'DELETE') {
      db.tags = db.tags.filter((t: any) => t.id !== tagId)
      saveDB(db)
      return NextResponse.json({ success: true })
    }
  }

  if (segments[0] === 'accounts' && segments[1] === 'tags' && segments[2] === 'name' && segments[3]) {
    const tagName = decodeURIComponent(segments[3])
    if (method === 'GET') {
      const tag = db.tags.find((t: any) => t.name.toLowerCase() === tagName.toLowerCase())
      if (!tag) return NextResponse.json({ error: "Tag not found" }, { status: 404 })
      return NextResponse.json(tag)
    }
  }

  if (pathStr === 'accounts/flows' && method === 'GET') {
    return NextResponse.json(db.flows)
  }

  if (pathStr === 'accounts/custom_fields') {
    if (method === 'GET') return NextResponse.json(db.custom_fields)
    if (method === 'POST') {
      let body: any = {}
      try { body = await request.json() } catch (e) {}
      if (!body.name) return NextResponse.json({ error: "Name is required" }, { status: 400 })
      const newCuf = {
        id: Date.now(),
        name: body.name,
        type: typeof body.type === 'number' ? body.type : 0,
        description: body.description || ""
      }
      db.custom_fields.push(newCuf)
      saveDB(db)
      return NextResponse.json({ id: newCuf.id, name: newCuf.name })
    }
  }

  if (segments[0] === 'accounts' && segments[1] === 'custom_fields' && segments[2] && !segments[3]) {
    const cufId = parseInt(segments[2])
    if (method === 'GET') {
      const cuf = db.custom_fields.find((c: any) => c.id === cufId)
      if (!cuf) return NextResponse.json({ error: "Custom field not found" }, { status: 404 })
      return NextResponse.json(cuf)
    }
  }

  if (segments[0] === 'accounts' && segments[1] === 'custom_fields' && segments[2] === 'name' && segments[3]) {
    const cufName = decodeURIComponent(segments[3])
    if (method === 'GET') {
      const cuf = db.custom_fields.find((c: any) => c.name.toLowerCase() === cufName.toLowerCase())
      if (!cuf) return NextResponse.json({ error: "Custom field not found" }, { status: 404 })
      return NextResponse.json(cuf)
    }
  }

  if (segments[0] === 'accounts' && segments[1] === 'bot_fields' && segments[2]) {
    const bfId = parseInt(segments[2])
    const bf = db.bot_fields.find((b: any) => b.id === bfId)

    if (method === 'GET') {
      if (!bf) return NextResponse.json({ error: "Bot field not found" }, { status: 404 })
      return NextResponse.json(bf)
    }
    if (method === 'POST') {
      let value = ''
      try {
        const contentType = request.headers.get('content-type') || ''
        if (contentType.includes('application/x-www-form-urlencoded')) {
          const formData = await request.formData()
          value = formData.get('value') as string || ''
        } else {
          const body = await request.json()
          value = body.value || ''
        }
      } catch (e) {}

      if (bf) {
        bf.value = value
      } else {
        db.bot_fields.push({ id: bfId, name: `field_${bfId}`, type: 0, value })
      }
      saveDB(db)
      return NextResponse.json({ success: true })
    }
    if (method === 'DELETE') {
      db.bot_fields = db.bot_fields.filter((b: any) => b.id !== bfId)
      saveDB(db)
      return NextResponse.json({ success: true })
    }
  }

  if (pathStr === 'accounts/integrations' && method === 'GET') {
    return NextResponse.json(db.integrations)
  }

  if (pathStr === 'contacts' && method === 'POST') {
    let body: any = {}
    try { body = await request.json() } catch (e) {}

    const email = String(body.email || '').trim().toLowerCase()
    if (!body.phone && !email) {
      return NextResponse.json({ error: 'Phone or email is required' }, { status: 400 })
    }
    const firstName = String(body.first_name || 'Nuevo').trim()
    const lastName = String(body.last_name || '').trim()

    const { data: whatsappChannel, error: channelError } = await supabaseAdmin
      .from('channels')
      .select('id, credentials')
      .eq('bot_id', bot.id)
      .eq('type', 'whatsapp')
      .limit(1)
      .maybeSingle()
    if (channelError) return NextResponse.json({ error: channelError.message }, { status: 500 })

    let whatsappId: string | null = null
    if (body.phone) {
      const businessNumber = String(whatsappChannel?.credentials?.connectedWhatsAppPhoneNumber || '').replace(/\D/g, '')
      const defaultCountryCode = businessNumber.startsWith('34') ? '34' : businessNumber.startsWith('52') ? '52' : ''
      whatsappId = normalizeWhatsappNumber(body.phone, defaultCountryCode)
      if (!whatsappId) return NextResponse.json({ error: 'El teléfono no es válido (incluye código de país).' }, { status: 400 })
    }

    const orFilters: string[] = []
    if (whatsappId) orFilters.push(...whatsappIdVariants(whatsappId).map(v => `whatsapp_id.eq.${v}`))
    if (email) orFilters.push(`email.eq.${email}`)
    const { data: matchingContacts, error: lookupError } = await supabaseAdmin
      .from('contacts')
      .select('*')
      .eq('bot_id', bot.id)
      .or(orFilters.join(','))
      .order('created_at', { ascending: true })
      .limit(1)
    if (lookupError) return NextResponse.json({ error: lookupError.message }, { status: 500 })
    let contact = matchingContacts?.[0] || null

    if (!contact) {
      const { data: insertedContact, error: createError } = await supabaseAdmin
        .from('contacts')
        .insert({
          first_name: firstName,
          last_name: lastName,
          email: email || null,
          whatsapp_id: whatsappId,
          tags: [],
          variables: {},
          bot_id: bot.id
        })
        .select('*')
        .single()
      if (createError || !insertedContact) {
        return NextResponse.json({ error: createError?.message || 'No se pudo crear el contacto.' }, { status: 500 })
      }
      contact = insertedContact
    }

    if (Array.isArray(body.actions) && body.actions.length > 0) {
      const tags = new Set<string>(contact.tags || [])
      const variables = { ...(contact.variables || {}) }
      for (const act of body.actions) {
        if (act?.action === 'add_tag' && act.tag_name) tags.add(String(act.tag_name))
        else if (act?.action === 'set_field_value' && act.field_name && act.value !== undefined) {
          variables[String(act.field_name)] = String(act.value)
        }
      }
      const { data: updatedContact, error: updateError } = await supabaseAdmin
        .from('contacts')
        .update({ tags: Array.from(tags), variables })
        .eq('id', contact.id)
        .select('*')
        .single()
      if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 })
      contact = updatedContact
    }

    if (whatsappChannel?.id) {
      const { data: existingConversation } = await supabaseAdmin
        .from('conversations')
        .select('id')
        .eq('bot_id', bot.id)
        .eq('contact_id', contact.id)
        .eq('channel_id', whatsappChannel.id)
        .limit(1)
        .maybeSingle()

      const wantedStatus = body.conversation_status === 'bot' ? 'bot' : null
      if (existingConversation && wantedStatus) {
        await supabaseAdmin.from('conversations').update({ status: wantedStatus }).eq('id', existingConversation.id)
      }
      if (!existingConversation) {
        await supabaseAdmin.from('conversations').insert({
          contact_id: contact.id,
          channel_id: whatsappChannel.id,
          bot_id: bot.id,
          status: wantedStatus || 'open',
          last_message_preview: 'Contacto creado vía API pública',
          last_message_at: new Date().toISOString()
        })
      }
    }

    return NextResponse.json({ success: true, id: contact.id })
  }

  if (pathStr === 'contacts/find_by_custom_field' && method === 'GET') {
    const searchParams = request.nextUrl.searchParams
    const fieldId = searchParams.get('field_id') || ''
    const value = searchParams.get('value') || ''
    if (!fieldId || !value) return NextResponse.json({ error: 'Faltan los parámetros field_id y/o value.' }, { status: 400 })

    let query = supabaseAdmin
      .from('contacts')
      .select('id, first_name, last_name, whatsapp_id, email, tags, variables, created_at')
      .eq('bot_id', bot.id)

    if (fieldId === 'phone') {

      const variants = phoneSearchVariants(value)
      if (variants.length === 0) return NextResponse.json({ data: [] })
      query = query.in('whatsapp_id', variants)
    } else if (fieldId === 'email') {
      query = query.eq('email', value)
    } else {

      query = query.eq(`variables->>${fieldId}`, value)
    }

    const { data, error } = await query.limit(100)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const contactIds = (data || []).map((c: any) => c.id)
    const conversationIdByContact = new Map<string, string>()
    if (contactIds.length > 0) {
      const { data: convRows } = await supabaseAdmin
        .from('conversations')
        .select('id, contact_id, last_message_at')
        .eq('bot_id', bot.id)
        .in('contact_id', contactIds)
        .order('last_message_at', { ascending: false })
      for (const conv of convRows || []) {
        if (!conversationIdByContact.has(conv.contact_id)) conversationIdByContact.set(conv.contact_id, conv.id)
      }
    }

    return NextResponse.json({
      data: (data || []).map((c: any) => ({
        id: c.id,
        page_id: bot.id,
        first_name: c.first_name,
        last_name: c.last_name || '',
        phone: c.whatsapp_id || '',
        email: c.email || '',
        tags: (c.tags || []).map((t: string) => ({ name: t })),
        custom_fields: Object.entries(c.variables || {}).map(([k, v]) => ({ id: k, name: k, value: v })),
        created_at: c.created_at,
        conversation_id: conversationIdByContact.get(c.id) || null
      }))
    })
  }

  if (pathStr === 'whatsapp/message-templates' && method === 'GET') {
    const { data: botRow, error: botRowError } = await supabaseAdmin.from('bots').select('settings').eq('id', bot.id).single()
    if (botRowError || !botRow) return NextResponse.json({ error: 'No se pudo leer la configuración del bot.' }, { status: 500 })
    const wabaId = botRow.settings?.connectedWhatsAppWabaId
    const token = botRow.settings?.connectedWhatsAppToken
    if (!wabaId || !token) {
      return NextResponse.json({ error: 'Este bot no tiene un WhatsApp Business Account conectado.' }, { status: 409 })
    }

    const metaRes = await fetch(
      `https://graph.facebook.com/v18.0/${wabaId}/message_templates?fields=name,status,category,language,components&limit=100&access_token=${token}`
    )
    const metaData = await metaRes.json()
    if (!metaRes.ok || metaData.error) {
      return NextResponse.json({ error: metaData.error?.message || 'No se pudieron obtener las plantillas de Meta.' }, { status: 502 })
    }

    return NextResponse.json({
      data: (metaData.data || []).map((t: any) => {

        const body = (t.components || []).find((c: any) => c.type === 'BODY')
        return {
          name: t.name,
          language: t.language,
          status: t.status,
          category: t.category,
          body_text: body?.text || null,
          param_count: body?.text ? (body.text.match(/\{\{\d+\}\}/g) || []).length : 0,
        }
      }),
    })
  }

  if (pathStr === 'whatsapp/message-templates' && method === 'POST') {
    let body: any = {}
    try { body = await request.json() } catch (e) {}
    const name = String(body?.name || '').trim()
    const language = String(body?.language || 'es_MX').trim()
    const category = String(body?.category || 'UTILITY').trim().toUpperCase()
    const bodyText = String(body?.body_text || '').trim()
    const bodyExample: string[] = Array.isArray(body?.body_example) ? body.body_example.map((v: unknown) => String(v)) : []
    const headerText = String(body?.header_text || '').trim()
    const footerText = String(body?.footer_text || '').trim()
    const quickReplies: string[] = Array.isArray(body?.quick_replies)
      ? body.quick_replies.map((v: unknown) => String(v).trim()).filter(Boolean)
      : []
    if (!/^[a-z0-9_]{1,512}$/.test(name)) {
      return NextResponse.json({ error: 'El nombre solo puede tener minúsculas, números y guion bajo (ej. hoja_de_pago).' }, { status: 400 })
    }
    if (!bodyText) return NextResponse.json({ error: 'Falta body_text.' }, { status: 400 })
    if (!['UTILITY', 'MARKETING', 'AUTHENTICATION'].includes(category)) {
      return NextResponse.json({ error: 'category debe ser UTILITY, MARKETING o AUTHENTICATION.' }, { status: 400 })
    }
    if (quickReplies.length > 3 || quickReplies.some((q) => q.length > 25)) {
      return NextResponse.json({ error: 'Máximo 3 botones de respuesta rápida, de hasta 25 caracteres.' }, { status: 400 })
    }
    const ub = body?.url_button
    const urlButton = ub && typeof ub.text === 'string' && typeof ub.url === 'string'
      ? { text: ub.text.trim(), url: ub.url.trim(), example: typeof ub.example === 'string' ? ub.example.trim() : undefined }
      : undefined
    if (urlButton && (!urlButton.text || urlButton.text.length > 25 || !/^https:\/\/\S+$/.test(urlButton.url) || (/\{\{/.test(urlButton.url) && !/\{\{1\}\}$/.test(urlButton.url)))) {
      return NextResponse.json({ error: 'url_button: texto de hasta 25 caracteres y una URL https; si lleva variable, solo {{1}} al final.' }, { status: 400 })
    }
    if (headerText.length > 60 || footerText.length > 60) {
      return NextResponse.json({ error: 'El encabezado y el pie de página son de hasta 60 caracteres.' }, { status: 400 })
    }
    const result = await createWhatsAppTemplate(bot.id, {
      name, language, category, bodyText, bodyExample,
      headerText: headerText || undefined, footerText: footerText || undefined, quickReplies, urlButton,
    })
    if (result.ok === false) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json({ data: { id: result.id, name, language, status: result.status, category: result.category } }, { status: 201 })
  }

  if (pathStr === 'settings/incoming-webhook' && (method === 'GET' || method === 'POST')) {
    const { data: botRow, error: botRowError } = await supabaseAdmin.from('bots').select('settings').eq('id', bot.id).single()
    if (botRowError || !botRow) return NextResponse.json({ error: 'No se pudo leer la configuración del bot.' }, { status: 500 })
    const current: IncomingWebhookConfig = botRow.settings?.incomingWebhook || {}
    if (method === 'GET') {
      return NextResponse.json({ data: { url: current.url || null, enabled: !!current.enabled, updated_at: current.updatedAt || null } })
    }
    let body: any = {}
    try { body = await request.json() } catch (e) {}
    const enabled = body?.enabled !== false
    const url = String(body?.url ?? current.url ?? '').trim()
    if (enabled) {
      const invalid = validateIncomingWebhookUrl(url)
      if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
    }
    const next: IncomingWebhookConfig = { url: url || undefined, enabled, updatedAt: new Date().toISOString() }
    const saved = await patchBotSettings(bot.id, () => ({ incomingWebhook: next }))
    if (!saved.ok) return NextResponse.json({ error: `No se pudo guardar: ${saved.error}` }, { status: 500 })
    return NextResponse.json({ data: { url: next.url || null, enabled: next.enabled, updated_at: next.updatedAt } })
  }

  if (segments[0] === 'contacts' && segments[1] && segments[2] === 'custom_fields' && segments[3] && method === 'POST') {
    const fieldId = segments[3]
    const { data: contact, error: contactError } = await supabaseAdmin
      .from('contacts')
      .select('id, variables')
      .eq('id', segments[1])
      .eq('bot_id', bot.id)
      .maybeSingle()
    if (contactError) return NextResponse.json({ error: contactError.message }, { status: 500 })
    if (!contact) return NextResponse.json({ error: 'Contacto no encontrado.' }, { status: 404 })

    let value = ''
    try {
      const contentType = request.headers.get('content-type') || ''
      if (contentType.includes('application/x-www-form-urlencoded')) {
        const formData = await request.formData()
        value = (formData.get('value') as string) || ''
      } else {
        const body = await request.json()
        value = body?.value ?? ''
      }
    } catch (e) {}

    const nextVariables = { ...(contact.variables || {}), [fieldId]: value }
    const { error: updateError } = await supabaseAdmin
      .from('contacts')
      .update({ variables: nextVariables })
      .eq('id', contact.id)
    if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 })

    return NextResponse.json({ success: true, id: fieldId, name: fieldId, value })
  }

  if (segments[0] === 'conversations' && method === 'GET' && (segments.length === 1 || (segments.length === 3 && segments[2] === 'messages'))) {
    const { listConversationsForApi, conversationMessagesForApi } = await import('@/lib/publicReviewApi')
    const result = segments.length === 1
      ? await listConversationsForApi(bot, request.nextUrl.searchParams)
      : await conversationMessagesForApi(bot, segments[1], request.nextUrl.searchParams)
    return NextResponse.json(result.body, { status: result.status })
  }

  if (segments[0] === 'quotes' && method === 'GET' && segments.length <= 2) {
    const { listQuotesForApi, getQuoteForApi } = await import('@/lib/publicQuotesApi')
    const result = segments.length === 1
      ? await listQuotesForApi(bot, request.nextUrl.searchParams)
      : await getQuoteForApi(bot, segments[1])
    return NextResponse.json(result.body, { status: result.status })
  }
  if (pathStr === 'copilot/pending' && method === 'GET') {
    const { copilotPendingForApi } = await import('@/lib/publicReviewApi')
    const result = await copilotPendingForApi(bot, request.nextUrl.searchParams)
    return NextResponse.json(result.body, { status: result.status })
  }

  if (segments[0] === 'contacts' && segments[1] && segments[2] === 'messages' && segments.length === 3 && method === 'GET') {
    const { data: contact, error: contactError } = await supabaseAdmin
      .from('contacts')
      .select('id, first_name, last_name')
      .eq('id', segments[1])
      .eq('bot_id', bot.id)
      .maybeSingle()
    if (contactError) return NextResponse.json({ error: contactError.message }, { status: 500 })
    if (!contact) return NextResponse.json({ error: 'Contacto no encontrado.' }, { status: 404 })

    const requestedLimit = Number(request.nextUrl.searchParams.get('limit'))
    const limit = Number.isFinite(requestedLimit) && requestedLimit > 0 ? Math.min(Math.floor(requestedLimit), 500) : 200

    const { data: conversation, error: conversationError } = await supabaseAdmin
      .from('conversations')
      .select('id')
      .eq('bot_id', bot.id)
      .eq('contact_id', contact.id)
      .order('last_message_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (conversationError) return NextResponse.json({ error: conversationError.message }, { status: 500 })
    if (!conversation) return NextResponse.json({ data: [], conversation_id: null })

    const { data: rows, error: messagesError } = await supabaseAdmin
      .from('messages')
      .select('sender, content, attachments, created_at, is_internal_note')
      .eq('conversation_id', conversation.id)
      .order('created_at', { ascending: false })
      .limit(limit)
    if (messagesError) return NextResponse.json({ error: messagesError.message }, { status: 500 })

    const data = (rows || [])
      .filter((m: any) => !m.is_internal_note)
      .reverse()
      .map((m: any) => {
        const hasAttachment = Array.isArray(m.attachments) ? m.attachments.length > 0 : !!m.attachments
        const text = String(m.content || '').trim()
        return {
          from: m.sender === 'contact' || m.sender === 'user' ? 'cliente' : (m.sender === 'bot' ? 'bot' : 'asesor'),
          text: hasAttachment ? (text ? `${text} [adjunto]` : '[adjunto]') : text,
          created_at: m.created_at
        }
      })
      .filter((m: any) => m.text)

    return NextResponse.json({
      conversation_id: conversation.id,
      contact: { id: contact.id, name: `${contact.first_name || ''} ${contact.last_name || ''}`.trim() },
      data
    })
  }

  if (segments[0] === 'email' && segments[1] === 'send' && !segments[2] && method === 'POST') {
    let body: any = {}
    try { body = await request.json() } catch (e) {}
    const { sendApiEmail } = await import('@/lib/apiEmailSend')
    const result = await sendApiEmail({ id: bot.id, name: bot.name }, body)
    if (result.ok === false) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json({ success: true, ...result })
  }

  if (segments[0] === 'contacts' && segments[1] && segments[2] === 'send' && segments[3] === 'whatsapp' && method === 'POST') {
    const { data: contact, error: contactError } = await supabaseAdmin
      .from('contacts')
      .select('id, whatsapp_id')
      .eq('id', segments[1])
      .eq('bot_id', bot.id)
      .maybeSingle()
    if (contactError) return NextResponse.json({ error: contactError.message }, { status: 500 })
    if (!contact) return NextResponse.json({ error: 'Contacto no encontrado.' }, { status: 404 })
    if (!contact.whatsapp_id) return NextResponse.json({ error: 'El contacto no tiene un número de WhatsApp asociado.' }, { status: 409 })

    let body: any = {}
    try { body = await request.json() } catch (e) {}
    const text = typeof body.text === 'string' ? body.text.trim() : ''
    const document = body.document && typeof body.document.url === 'string'
      ? { url: body.document.url, filename: typeof body.document.filename === 'string' ? body.document.filename : undefined }
      : null
    const template = body.template && typeof body.template.name === 'string' && typeof body.template.language === 'string'
      ? {
          name: body.template.name,
          language: body.template.language,
          parameters: Array.isArray(body.template.parameters) ? body.template.parameters.map((v: unknown) => String(v ?? '')) : [],

          urlParameter: typeof body.template.url_parameter === 'string' && body.template.url_parameter ? body.template.url_parameter : null,
          urlButtonIndex: Number.isInteger(body.template.url_button_index) ? body.template.url_button_index : 0
        }
      : null
    if (!text && !document && !template) {
      return NextResponse.json({ error: 'Falta text, document o template en el cuerpo de la solicitud.' }, { status: 400 })
    }

    const { data: botRow, error: botRowError } = await supabaseAdmin.from('bots').select('settings').eq('id', bot.id).single()
    if (botRowError || !botRow) return NextResponse.json({ error: 'No se pudo leer la configuración del bot.' }, { status: 500 })
    const token = botRow.settings?.connectedWhatsAppToken
    const phoneId = botRow.settings?.connectedWhatsAppPhoneId
    const wabaId = botRow.settings?.connectedWhatsAppWabaId
    if (!token || !phoneId) {
      return NextResponse.json({ error: 'Este bot no tiene un número de WhatsApp conectado.' }, { status: 409 })
    }

    let renderedTemplateText: string | null = null

    let templateBodyOnly = false
    if (template && wabaId) {
      try {
        const tplRes = await fetch(
          `https://graph.facebook.com/v18.0/${wabaId}/message_templates?name=${encodeURIComponent(template.name)}&fields=name,language,components&access_token=${token}`
        )
        const tplData = await tplRes.json()
        const match = (tplData.data || []).find((t: any) => t.language === template.language)
        const components = match?.components || []
        const bodyText = components.find((c: any) => c.type === 'BODY')?.text
        templateBodyOnly = components.length > 0 && components.every((c: any) => c.type === 'BODY')
        if (bodyText) {
          renderedTemplateText = template.parameters.reduce(
            (acc: string, param: string, idx: number) => acc.replace(new RegExp(`\\{\\{${idx + 1}\\}\\}`, 'g'), param),
            bodyText
          )
        }
      } catch {
        // Falls back to the "[Plantilla: name]" placeholder below.
      }
    }

    const { data: lastConversation } = await supabaseAdmin
      .from('conversations')
      .select('id, last_message_at')
      .eq('bot_id', bot.id)
      .eq('contact_id', contact.id)
      .order('last_message_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    const lastInbound = await lastInboundAt(bot.id, contact.id)
    const withinWindow = lastInbound !== null && (Date.now() - lastInbound) < WHATSAPP_WINDOW_MS

    if (!template && !withinWindow) {
      return NextResponse.json({
        error: 'El contacto está fuera de la ventana de 24 horas de WhatsApp; se requiere enviar una plantilla pre-aprobada (campo "template").',
        requiresTemplate: true,
        lastMessageAt: lastConversation?.last_message_at || null,
        lastInboundAt: lastInbound ? new Date(lastInbound).toISOString() : null
      }, { status: 409 })
    }

    const to = String(contact.whatsapp_id).replace(/\D/g, '')
    const messageIds: string[] = []
    let textMessageId: string | null = null
    let documentMessageId: string | null = null
    const sendToMeta = async (payload: Record<string, unknown>) => {
      const res = await fetch(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`)
      return data?.messages?.[0]?.id as string | undefined
    }

    let usedTemplate = false
    const sendTemplate = async () => {
      const id = await sendToMeta({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'template',
        template: {
          name: template.name,
          language: { code: template.language },
          ...(template.parameters.length > 0 || template.urlParameter
            ? { components: [
                ...(template.parameters.length > 0 ? [{ type: 'body', parameters: template.parameters.map((p: string) => ({ type: 'text', text: p })) }] : []),
                ...(template.urlParameter ? [{ type: 'button', sub_type: 'url', index: String(template.urlButtonIndex), parameters: [{ type: 'text', text: template.urlParameter }] }] : [])
              ] }
            : {})
        }
      })
      if (id) messageIds.push(id)
      usedTemplate = true
    }

    try {
      if (template) {

        if (withinWindow && renderedTemplateText && templateBodyOnly) {
          try {
            const id = await sendToMeta({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body: renderedTemplateText } })
            if (id) messageIds.push(id)
          } catch {
            await sendTemplate()
          }
        } else {
          await sendTemplate()
        }
      } else {
        if (text) {
          const id = await sendToMeta({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body: text } })
          if (id) { messageIds.push(id); textMessageId = id }
        }
        if (document) {
          const id = await sendToMeta({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to,
            type: 'document',
            document: { link: document.url, ...(document.filename ? { filename: document.filename } : {}) }
          })
          if (id) { messageIds.push(id); documentMessageId = id }
        }
      }
    } catch (err: any) {
      return NextResponse.json({ error: err?.message || 'Meta rechazó el mensaje.' }, { status: 502 })
    }

    if (lastConversation?.id) {
      const preview = template ? (renderedTemplateText || `[Plantilla: ${template.name}]`) : (document ? `📄 ${document.filename || 'Documento'}${text ? `: ${text}` : ''}` : text)
      const payload = { source: 'public_api', delivery_status: 'accepted', ...(usedTemplate ? { whatsapp_template: { name: template!.name, language: template!.language, ...(template!.parameters.length > 0 ? { parameters: template!.parameters } : {}) } } : {}) }
      if (!template && document && documentMessageId) {

        const rows: any[] = []
        if (text && textMessageId) {
          rows.push({ conversation_id: lastConversation.id, bot_id: bot.id, sender: 'operator', content: text, payload: { ...payload, meta_message_id: textMessageId }, status: 'pending', external_id: textMessageId })
        }
        rows.push({
          conversation_id: lastConversation.id, bot_id: bot.id, sender: 'operator', content: '',
          attachments: [{ url: document.url, type: 'document', name: document.filename || 'Documento.pdf' }],
          payload: { ...payload, meta_message_id: documentMessageId }, status: 'pending', external_id: documentMessageId
        })
        for (const row of rows) await supabaseAdmin.from('messages').insert(row)
      } else await supabaseAdmin.from('messages').insert({
        conversation_id: lastConversation.id,
        bot_id: bot.id,
        sender: 'operator',
        content: text || preview,
        payload: { ...payload, ...(messageIds.length ? { meta_message_id: messageIds[messageIds.length - 1] } : {}) },
        status: 'pending',
        external_id: messageIds[messageIds.length - 1] || null
      })
      await supabaseAdmin.from('conversations').update({
        last_message_preview: preview,
        last_message_at: new Date().toISOString(),

        ...(body.activate_bot === true ? { status: 'bot' } : {})
      }).eq('id', lastConversation.id)
    }

    return NextResponse.json({ ok: true, messageIds, messageType: template ? 'template' : (document ? 'document' : 'text') })
  }

  if (segments[0] === 'contacts' && segments[1]) {
    const contactId = parseInt(segments[1])
    const contact = db.contacts.find((c: any) => c.id === contactId)

    if (!segments[2] && method === 'GET') {
      if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 })
      return NextResponse.json(contact)
    }

    if (segments[2] === 'tags') {
      if (!segments[3] && method === 'GET') {
        if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 })
        return NextResponse.json(contact.tags || [])
      }
      if (segments[3]) {
        const tagId = parseInt(segments[3])
        if (method === 'POST') {
          if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 })
          const tag = db.tags.find((t: any) => t.id === tagId)
          if (!tag) return NextResponse.json({ error: "Tag not found" }, { status: 404 })
          if (!contact.tags.some((t: any) => t.id === tagId)) {
            contact.tags.push(tag)
            saveDB(db)
          }
          return NextResponse.json({ success: true })
        }
        if (method === 'DELETE') {
          if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 })
          contact.tags = contact.tags.filter((t: any) => t.id !== tagId)
          saveDB(db)
          return NextResponse.json({ success: true })
        }
      }
    }

    if (segments[2] === 'custom_fields') {
      if (!segments[3] && method === 'GET') {
        if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 })
        return NextResponse.json(contact.custom_fields || [])
      }
      if (segments[3]) {
        const cufId = parseInt(segments[3])
        if (method === 'GET') {
          if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 })
          const field = contact.custom_fields.find((cf: any) => cf.id === cufId)
          if (!field) return NextResponse.json({ error: "Custom field value not set" }, { status: 404 })
          return NextResponse.json(field)
        }
        if (method === 'POST') {
          if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 })
          let value = ''
          try {
            const contentType = request.headers.get('content-type') || ''
            if (contentType.includes('application/x-www-form-urlencoded')) {
              const formData = await request.formData()
              value = formData.get('value') as string || ''
            } else {
              const body = await request.json()
              value = body.value || ''
            }
          } catch (e) {}

          const cfDef = db.custom_fields.find((c: any) => c.id === cufId)
          const idx = contact.custom_fields.findIndex((cf: any) => cf.id === cufId)
          if (idx >= 0) {
            contact.custom_fields[idx].value = value
          } else {
            contact.custom_fields.push({ id: cufId, name: cfDef?.name || `field_${cufId}`, type: cfDef?.type || 0, value })
          }
          saveDB(db)
          return NextResponse.json({ success: true })
        }
        if (method === 'DELETE') {
          if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 })
          contact.custom_fields = contact.custom_fields.filter((cf: any) => cf.id !== cufId)
          saveDB(db)
          return NextResponse.json({ success: true })
        }
      }
    }

    if (segments[2] === 'send' && segments[3] === 'text' && method === 'POST') {
      if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 })
      let body: any = {}
      try { body = await request.json() } catch (e) {}
      contact.messages.push({ text: body.text || "", type: "text", role: "assistant", channel: body.channel || "omnichannel" })
      saveDB(db)
      return NextResponse.json({ success: true })
    }

    if (segments[2] === 'send' && segments[3] === 'file' && method === 'POST') {
      if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 })
      let body: any = {}
      try { body = await request.json() } catch (e) {}
      contact.messages.push({ text: `[Enviado archivo: ${body.type || 'archivo'} (${body.url || ''})]`, type: body.type || "file", role: "assistant" })
      saveDB(db)
      return NextResponse.json({ success: true })
    }

    if (segments[2] === 'send_content' && method === 'POST') {
      if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 })
      let body: any = {}
      try { body = await request.json() } catch (e) {}
      if (body.messages && Array.isArray(body.messages)) {
        body.messages.forEach((m: any) => {
          if (m.message && m.message.text) {
            contact.messages.push({ text: m.message.text, type: "text", role: "assistant" })
          }
        })
        saveDB(db)
      }
      return NextResponse.json({ success: true })
    }

    if (segments[2] === 'ai' && segments[3] === 'save_messages' && method === 'POST') {
      if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 })
      let body: any = {}
      try { body = await request.json() } catch (e) {}
      if (body.messages && Array.isArray(body.messages)) {
        body.messages.forEach((m: any) => {
          contact.messages.push({ text: m.text || "", type: m.type || "text", role: m.role || "user" })
        })
        saveDB(db)
      }
      return NextResponse.json({ success: true })
    }
  }

  if (pathStr === 'pipelines' && method === 'GET') {
    return NextResponse.json({ data: db.pipelines })
  }

  if (segments[0] === 'pipelines' && segments[1]) {
    const pipelineId = parseInt(segments[1])
    const p = db.pipelines.find((pipe: any) => pipe.id === pipelineId)

    if (!segments[2] && method === 'GET') {
      if (!p) return NextResponse.json({ error: "Pipeline not found" }, { status: 404 })
      return NextResponse.json(p)
    }

    if (segments[2] === 'stages' && method === 'GET') {
      const stages = db.pipeline_stages[String(pipelineId)] || []
      return NextResponse.json({ data: stages })
    }

    if (segments[2] === 'custom_fields' && method === 'GET') {
      return NextResponse.json({ data: db.custom_fields })
    }

    if (segments[2] === 'opportunities') {

      if (!segments[3]) {
        if (method === 'GET') {
          const searchParams = request.nextUrl.searchParams
          const contactIdFilter = searchParams.get('contact_id')
          let opps = db.opportunities.filter((o: any) => o.pipeline_id === pipelineId)
          if (contactIdFilter) {
            opps = opps.filter((o: any) => String(o.contact_id) === String(contactIdFilter))
          }
          return NextResponse.json({ data: opps })
        }
        if (method === 'POST') {
          let body: any = {}
          try { body = await request.json() } catch (e) {}
          const newOpp = {
            id: Date.now(),
            pipeline_id: pipelineId,
            stage_id: body.stage_id || (db.pipeline_stages[String(pipelineId)]?.[0]?.id || 1011),
            contact_id: body.contact_id,
            title: body.title || "Nueva Oportunidad",
            description: body.description || "",
            value: typeof body.value === 'number' ? body.value : 0,
            status: body.status || "open",
            priority: body.priority || "medium",
            assigned_admins: body.assigned_admins || [],
            custom_fields: body.custom_fields || [],
            created_at: new Date().toISOString().slice(0, 19).replace('T', ' ')
          }
          db.opportunities = db.opportunities || []
          db.opportunities.push(newOpp)
          saveDB(db)
          return NextResponse.json({ success: true, data: newOpp })
        }
      } else {
        const oppId = parseInt(segments[3])
        const opp = (db.opportunities || []).find((o: any) => o.id === oppId)

        if (!segments[4]) {
          if (method === 'GET') {
            if (!opp) return NextResponse.json({ error: "Opportunity not found" }, { status: 404 })
            return NextResponse.json(opp)
          }
          if (method === 'POST') {
            if (!opp) return NextResponse.json({ error: "Opportunity not found" }, { status: 404 })
            let body: any = {}
            try { body = await request.json() } catch (e) {}
            if (body.title) opp.title = body.title
            if (body.description !== undefined) opp.description = body.description
            if (body.stage_id) opp.stage_id = body.stage_id
            if (body.value !== undefined) opp.value = body.value
            if (body.status) opp.status = body.status
            if (body.priority) opp.priority = body.priority
            if (body.assigned_admins) opp.assigned_admins = body.assigned_admins
            if (body.custom_fields) opp.custom_fields = body.custom_fields
            saveDB(db)
            return NextResponse.json({ success: true, data: opp })
          }
          if (method === 'DELETE') {
            db.opportunities = (db.opportunities || []).filter((o: any) => o.id !== oppId)
            saveDB(db)
            return NextResponse.json({ success: true })
          }
        }

        if (segments[4] === 'transfer-to-pipeline' && method === 'POST') {
          if (!opp) return NextResponse.json({ error: "Opportunity not found" }, { status: 404 })
          let body: any = {}
          try { body = await request.json() } catch (e) {}
          if (body.target_pipeline_id) opp.pipeline_id = body.target_pipeline_id
          if (body.target_stage_id) opp.stage_id = body.target_stage_id
          saveDB(db)
          return NextResponse.json({ success: true })
        }

        if (segments[4] === 'comments') {
          if (!segments[5]) {
            if (method === 'GET') {
              const comments = (db.opportunity_comments || []).filter((c: any) => c.opportunity_id === oppId)
              return NextResponse.json({ data: comments })
            }
            if (method === 'POST') {
              let body: any = {}
              try { body = await request.json() } catch (e) {}
              const newComment = {
                id: Date.now(),
                pipeline_id: pipelineId,
                opportunity_id: oppId,
                content: body.content || "",
                created_by: "Agente API",
                created_at: new Date().toISOString().slice(0, 19).replace('T', ' ')
              }
              db.opportunity_comments = db.opportunity_comments || []
              db.opportunity_comments.push(newComment)
              saveDB(db)
              return NextResponse.json(newComment)
            }
          } else {
            const commentId = parseInt(segments[5])
            if (method === 'DELETE') {
              db.opportunity_comments = (db.opportunity_comments || []).filter((c: any) => c.id !== commentId)
              saveDB(db)
              return NextResponse.json({ success: true })
            }
          }
        }
      }
    }
  }

  if (pathStr === 'agents' && method === 'GET') {
    const { data: botRow, error: botRowError } = await supabaseAdmin.from('bots').select('settings').eq('id', bot.id).single()
    if (botRowError || !botRow) return NextResponse.json({ error: 'No se pudo leer la configuración del bot.' }, { status: 500 })
    const agentsList = Array.isArray(botRow.settings?.aiAgentsList) ? botRow.settings.aiAgentsList : []
    return NextResponse.json({
      data: agentsList.map((a: any) => ({
        id: a.id,
        name: a.name,
        specialty: a.specialty || null,
        provider: a.provider,
        model: a.model,
        is_default: a.isDefault === true
      })),
      auto_routing_enabled: botRow.settings?.aiTools?.agentsAutoRouting === true
    })
  }

  if (segments[0] === 'agents' && segments[1] && !['functions', 'mcp', 'files'].includes(segments[1])) {
    const { data: botRow, error: botRowError } = await supabaseAdmin.from('bots').select('settings').eq('id', bot.id).single()
    if (botRowError || !botRow) return NextResponse.json({ error: 'No se pudo leer la configuración del bot.' }, { status: 500 })
    const agentsList = Array.isArray(botRow.settings?.aiAgentsList) ? botRow.settings.aiAgentsList : []
    const agent = agentsList.find((a: any) => a.id === segments[1])

    if (method === 'GET') {
      if (!agent) return NextResponse.json({ error: 'Agente de IA no encontrado.' }, { status: 404 })
      return NextResponse.json({
        id: agent.id,
        name: agent.name,
        specialty: agent.specialty || null,
        provider: agent.provider,
        model: agent.model,
        system_prompt: agent.systemPrompt,
        knowledge_base: agent.knowledgeBase,
        temperature: agent.temperature,
        is_default: agent.isDefault === true
      })
    }
  }

  if (pathStr === 'agents/functions' && method === 'GET') {
    return NextResponse.json({ data: db.agent_functions })
  }

  if (pathStr === 'agents/mcp' && method === 'GET') {
    return NextResponse.json({ data: db.agent_mcps })
  }

  if (pathStr === 'agents/files' && method === 'GET') {
    return NextResponse.json({ data: db.agent_files })
  }

  if (pathStr === 'webhooks/subscriptions') {
    if (method === 'GET') {
      return NextResponse.json({ data: db.webhooks || [] })
    }
    if (method === 'POST') {
      let body: any = {}
      try { body = await request.json() } catch (e) {}
      const newWebhook = {
        id: Date.now(),
        url: body.url || "",
        events: body.events || ["contact.created", "message.received"],
        active: true,
        created_at: new Date().toISOString().slice(0, 19).replace('T', ' ')
      }
      db.webhooks = db.webhooks || []
      db.webhooks.push(newWebhook)
      saveDB(db)
      return NextResponse.json({ success: true, data: newWebhook })
    }
  }

  return NextResponse.json({ error: "Resource not found or method not supported" }, { status: 404 })
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ path?: string[] }> }) {
  return handleRequest(request, (await params).path || [], 'GET')
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ path?: string[] }> }) {
  return handleRequest(request, (await params).path || [], 'POST')
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ path?: string[] }> }) {
  return handleRequest(request, (await params).path || [], 'DELETE')
}
