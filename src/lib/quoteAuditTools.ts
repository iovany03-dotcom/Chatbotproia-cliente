import sharp from 'sharp'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { formatMoney, getUsableQuoterItems, qtyWithUnit } from '@/lib/quoterTools'
import { quoteLockedByOther } from '@/lib/quoterDraftActions'
import { draftImageUrlsInOrder } from '@/lib/quoteDraftWhatsApp'
import {
  AUDIT_STATUSES, SAVABLE_STATUSES, applyDraftChanges, catalogItemPhotos, normalizeText, searchCatalogItems, type DraftChange
} from '@/lib/quoteAuditLogic'
import {
  auditCandidates, claimAuditRows, claimIdempotencyKey, draftSendBlockers, ensureAuditRow, getAuditRow, lastClientMessageAt,
  lockConflict, pushHistory, storeIdempotencyResult, syncAuditQueue
} from '@/lib/quoteAudit'

export type McpContent = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
export type McpToolResult = { content: McpContent[]; isError?: boolean }
type ToolDef = { name: string; description: string; inputSchema: any }

const ACTOR = 'ChatGPT (auditoría)'
const text = (t: string, isError = false): McpToolResult => ({ content: [{ type: 'text', text: t }], isError })
const json = (obj: any, isError = false): McpToolResult => text(JSON.stringify(obj, null, 2), isError)

const TOKEN_PROP = { type: 'string', description: 'El token_bloqueo que regresó obtener_cotizaciones_para_auditar. Si otra ejecución tiene reservada la cotización, la operación se rechaza.' }
const IDEM_PROP = { type: 'string', description: 'Opcional. Clave única de esta operación (ej. "<cotizacion_id>-v<version>-agregar-arco"). Si se repite la misma clave, NO se vuelve a ejecutar: regresa el resultado de la primera vez.' }

export const QUOTE_AUDIT_TOOLS: ToolDef[] = [
  {
    name: 'obtener_cotizaciones_para_auditar',
    description: 'PASO 1 de cada ejecución. Regresa SOLO cotizaciones en borrador que requieren trabajo (nuevas, que cambiaron desde la última auditoría, con corrección pedida por un asesor, o cuya ejecución anterior se interrumpió) — no repite las ya auditadas que no han cambiado. Primero las correcciones de asesores, luego eventos próximos, luego las más recientes. Por default las RESERVA (en_proceso, 20 min) con un token_bloqueo para que otra ejecución no las tome; usa ese token en las demás herramientas y termina cada una con guardar_resultado_auditoria. No usa IA.',
    inputSchema: {
      type: 'object',
      properties: {
        dias_atras: { type: 'integer', minimum: 1, maximum: 30, description: 'Cotizaciones creadas o modificadas en los últimos N días (default 7).' },
        limite: { type: 'integer', minimum: 1, maximum: 5, description: 'Tamaño del lote, 1 a 5 (default 3).' },
        estado: { type: 'string', enum: [...AUDIT_STATUSES], description: 'Opcional: solo las que estén en este estado (ej. "bloqueada" o "esperando_aprobacion" para revisarlas). Sin esto: las que requieren trabajo.' },
        reservar: { type: 'boolean', description: 'Default true. false = solo consultar, sin reservar.' }
      }
    }
  },
  {
    name: 'obtener_contexto_completo_cotizacion',
    description: 'PASO 2. Todo lo de una cotización en una sola llamada: cliente, ids, conversación relevante (incluye notas internas de los asesores), FOTOS ORIGINALES del cliente como imagen (puedes verlas directamente), desglose completo con cantidades, precios y total, sin cotizar, datos del evento guardados, cotizaciones ya enviadas, propuestas de producto anteriores, correcciones de asesores, historial de solicitudes de revisión y el estado de auditoría (con su versión de borrador, necesaria para modificar_borrador_directo). No usa IA.',
    inputSchema: {
      type: 'object',
      properties: {
        cotizacion_id: { type: 'string', description: 'Id de la cotización (quote_id). Si no lo tienes, manda conversation_id y se toma su borrador más reciente.' },
        conversation_id: { type: 'string' },
        mensajes: { type: 'integer', minimum: 10, maximum: 200, description: 'Cuántos mensajes recientes de la conversación (default 60).' },
        incluir_fotos: { type: 'boolean', description: 'Default true: incluye las fotos como imagen.' },
        max_fotos: { type: 'integer', minimum: 0, maximum: 8, description: 'Máximo de fotos como imagen (default 4). Las demás van como enlace.' }
      }
    }
  },
  {
    name: 'guardar_resultado_auditoria',
    description: 'ÚLTIMO PASO por cotización: guarda el resultado de tu análisis y libera la reserva. Registra estado, análisis, productos faltantes, datos pendientes (bloquean el botón "Enviar" de los asesores hasta que los quites con una lista vacía), errores encontrados, próxima acción, motivo de bloqueo/descarte y los datos del evento. La cotización no vuelve a la cola hasta que cambie algo (la cotización, un mensaje del cliente, una propuesta o una corrección de un asesor). No usa IA.',
    inputSchema: {
      type: 'object',
      properties: {
        cotizacion_id: { type: 'string' },
        token_bloqueo: TOKEN_PROP,
        estado: { type: 'string', enum: SAVABLE_STATUSES, description: 'auditada (todo bien), producto_faltante, esperando_aprobacion, correccion_solicitada, esperando_informacion, lista_para_revision, revision_enviada, descartada (no es una cotización real/ya no aplica), bloqueada (necesita a una persona), pendiente (volver a la cola).' },
        analisis: { type: 'string', description: 'Resultado del análisis (qué viste en las fotos, qué revisaste, qué está bien o mal).' },
        productos_faltantes: { type: 'array', items: { type: 'string' }, description: 'Productos que se ven/piden y no están en la cotización ni en el catálogo.' },
        datos_pendientes: { type: 'array', items: { type: 'string' }, description: 'Información OBLIGATORIA que falta (ej. "fecha del evento", "dirección"). Mientras haya alguna, el botón Enviar queda bloqueado. Manda [] para quitarlas.' },
        errores: { type: 'array', items: { type: 'string' }, description: 'Errores encontrados en la cotización (cantidades, precios, elementos de más).' },
        proxima_accion: { type: 'string', description: 'Qué sigue (ej. "esperar aprobación del asesor", "preguntar fecha al cliente").' },
        motivo: { type: 'string', description: 'Obligatorio si el estado es bloqueada o descartada.' },
        ultimo_error: { type: 'string', description: 'Opcional: error técnico que encontraste en esta ejecución.' },
        fecha_evento: { type: 'string', description: 'AAAA-MM-DD si ya se conoce (se usa para priorizar).' },
        horario_evento: { type: 'string' },
        direccion_evento: { type: 'string' },
        numero_arreglos: { type: 'integer', minimum: 0, description: 'Cuántos arreglos/decoraciones lleva (aparece en los mensajes a los asesores).' },
        liberar: { type: 'boolean', description: 'Default true: libera la reserva. false = seguir trabajándola en esta ejecución.' }
      },
      required: ['cotizacion_id', 'estado']
    }
  },
  {
    name: 'buscar_productos_catalogo',
    description: 'Busca en el catálogo del Cotizador por nombre, sinónimos, descripción, categoría, material o características (consulta directa, sin IA). Regresa producto_id (úsalo en modificar_borrador_directo), nombre, precio, unidad, descripción, cómo reconocerlo, fotos y disponibilidad de inventario cuando existe.',
    inputSchema: {
      type: 'object',
      properties: {
        texto: { type: 'string', description: 'Qué buscar (ej. "arco de globos dorado", "mampara redonda").' },
        categoria: { type: 'string', description: 'Opcional: limitar a una categoría.' },
        limite: { type: 'integer', minimum: 1, maximum: 50, description: 'Default 15.' }
      }
    }
  },
  {
    name: 'modificar_borrador_directo',
    description: 'Modifica una cotización en borrador con cambios ESTRUCTURADOS (sin IA): agregar (producto_id del catálogo + cantidad; el precio sale del catálogo, nunca se inventa), modificar (nueva cantidad) o eliminar una línea; y marcar o quitar conceptos "sin cotizar". Recalcula subtotales y total. Exige version_esperada (la de obtener_contexto_completo_cotizacion): si la cotización cambió mientras tanto, no se aplica nada y te dice la versión actual. Aplica todos los cambios o ninguno. Sigue siendo borrador: NO le llega al cliente.',
    inputSchema: {
      type: 'object',
      properties: {
        cotizacion_id: { type: 'string' },
        version_esperada: { type: 'integer', minimum: 1 },
        cambios: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              operacion: { type: 'string', enum: ['agregar', 'modificar', 'eliminar'] },
              producto_id: { type: 'string', description: 'Id del catálogo (buscar_productos_catalogo).' },
              nombre_linea: { type: 'string', description: 'Solo para modificar/eliminar una línea que no es del catálogo (cargo manual): su nombre exacto en la cotización.' },
              cantidad: { type: 'number', description: 'agregar: cuántas se suman; modificar: la nueva cantidad.' }
            },
            required: ['operacion']
          }
        },
        quitar_sin_cotizar: { type: 'array', items: { type: 'string' }, description: 'Textos EXACTOS de "sin cotizar" que ya quedaron resueltos.' },
        marcar_sin_cotizar: { type: 'array', items: { type: 'string' }, description: 'Conceptos que faltan y no están en el catálogo (bloquean el envío hasta resolverse).' },
        motivo: { type: 'string', description: 'Por qué se hace el cambio (queda en la conversación como nota interna).' },
        token_bloqueo: TOKEN_PROP,
        clave_idempotencia: IDEM_PROP
      },
      required: ['cotizacion_id', 'version_esperada', 'motivo']
    }
  },
  {
    name: 'ver_historial_revisiones',
    description: 'Todas las solicitudes de aprobación de producto y de revisión de cotización que se le mandaron a asesores por WhatsApp para una cotización (o conversación): id de solicitud, id de propuesta, fecha, destinatario, estado, versión de la cotización notificada (y si ya cambió), si llevaba botón Enviar, resultado de entrega de WhatsApp y las correcciones de los asesores. No usa IA.',
    inputSchema: {
      type: 'object',
      properties: { cotizacion_id: { type: 'string' }, conversation_id: { type: 'string' } }
    }
  }
]

export const QUOTE_AUDIT_TOOL_NAMES = new Set(QUOTE_AUDIT_TOOLS.map(t => t.name))

function todayInMexico(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

function contactName(c: any): string {
  return [c?.first_name, c?.last_name].filter(Boolean).join(' ').trim() || c?.whatsapp_id || c?.email || 'Cliente'
}

async function loadQuote(botId: string, args: any): Promise<any | null> {
  const quoteId = String(args.cotizacion_id || '').trim()
  if (quoteId) {
    const { data } = await supabaseAdmin.from('quoter_quotes').select('*').eq('id', quoteId).eq('bot_id', botId).maybeSingle()
    return data || null
  }
  const conversationId = String(args.conversation_id || '').trim()
  if (!conversationId) return null
  const { data } = await supabaseAdmin.from('quoter_quotes').select('*').eq('bot_id', botId).eq('conversation_id', conversationId)
    .eq('status', 'draft').order('created_at', { ascending: false }).limit(1).maybeSingle()
  return data || null
}

function quoteLines(q: any) {
  const currency = q?.currency || '$'
  return (Array.isArray(q?.items) ? q.items : []).map((it: any) => ({
    nombre: it.name,
    cantidad: Number(it.quantity) || 0,
    unidad: it.unit || null,
    precio_unitario: Number(it.unitPrice) || 0,
    subtotal: Number(it.subtotal) || 0,
    texto: `${it.name}: ${qtyWithUnit(it.quantity, it.unit, false)} × ${formatMoney(Number(it.unitPrice) || 0, currency)} = ${formatMoney(Number(it.subtotal) || 0, currency)}`
  }))
}

const IMAGE_MAX_BYTES = 12 * 1024 * 1024

async function imageBlock(url: string): Promise<{ data: string; mimeType: string } | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) return null
    const type = (res.headers.get('content-type') || '').split(';')[0].trim()
    if (type && !type.startsWith('image/')) return null
    const buf = Buffer.from(await res.arrayBuffer())
    if (!buf.length || buf.length > IMAGE_MAX_BYTES) return null
    const out = await sharp(buf).rotate().resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer()
    return { data: out.toString('base64'), mimeType: 'image/jpeg' }
  } catch {
    return null
  }
}

async function auditSummary(row: any) {
  if (!row) return null
  return {
    auditoria_id: row.id,
    estado: row.status,
    estado_anterior: row.previous_status || null,
    intentos: row.attempts,
    ultima_auditoria: row.last_audited_at,
    version_auditada: row.audited_quote_version,
    analisis: row.analysis || null,
    productos_faltantes: row.missing_products || [],
    datos_pendientes: row.pending_info || [],
    errores: row.errors_found || [],
    proxima_accion: row.next_action || null,
    motivo_bloqueo_o_descarte: row.block_reason || null,
    ultimo_error: row.last_error || null,
    evento: { fecha: row.event_date || null, horario: row.event_time || null, direccion: row.event_address || null },
    numero_arreglos: row.arrangements ?? null,
    propuestas_ids: row.proposal_ids || [],
    solicitudes_revision_ids: row.review_request_ids || [],
    reservada_hasta: row.locked_until || null,
    historial: (Array.isArray(row.history) ? row.history : []).slice(-15)
  }
}

async function reviewHistory(botId: string, filter: { quoteId?: string | null; conversationId?: string | null }) {
  let q = supabaseAdmin.from('quote_review_requests').select('*').eq('bot_id', botId).order('created_at', { ascending: true }).limit(100)
  if (filter.quoteId && filter.conversationId) q = q.or(`quote_id.eq.${filter.quoteId},conversation_id.eq.${filter.conversationId}`)
  else if (filter.quoteId) q = q.eq('quote_id', filter.quoteId)
  else if (filter.conversationId) q = q.eq('conversation_id', filter.conversationId)
  const { data: requests } = await q
  const reqs = (requests || []) as any[]

  const wamids = reqs.map(r => r.wamid).filter(Boolean)
  const delivery = new Map<string, any>()
  for (let i = 0; i < wamids.length; i += 50) {
    const { data } = await supabaseAdmin.from('messages').select('external_id, payload').in('external_id', wamids.slice(i, i + 50))
    for (const m of (data || []) as any[]) delivery.set(m.external_id, m.payload || {})
  }
  const proposalIds = Array.from(new Set(reqs.map(r => r.proposal_id).filter(Boolean)))
  const { data: props } = proposalIds.length ? await supabaseAdmin.from('quoter_product_proposals').select('id, name, status, correction_note, result_note, approved_by').in('id', proposalIds) : { data: [] as any[] }
  const propById = new Map((props || []).map((p: any) => [p.id, p]))
  const quoteIds = Array.from(new Set(reqs.map(r => r.quote_id).filter(Boolean)))
  const { data: quotes } = quoteIds.length ? await supabaseAdmin.from('quoter_quotes').select('id, version, status').in('id', quoteIds) : { data: [] as any[] }
  const quoteById = new Map((quotes || []).map((x: any) => [x.id, x]))
  return reqs.map(r => {
    const d = r.wamid ? delivery.get(r.wamid) : null
    const p = r.proposal_id ? propById.get(r.proposal_id) : null
    const cur = r.quote_id ? quoteById.get(r.quote_id) : null
    return {
      solicitud_id: r.id,
      tipo: r.kind === 'producto' ? 'aprobación de producto' : 'revisión de cotización',
      propuesta_id: r.proposal_id || null,
      producto: p?.name || null,
      estado_propuesta: p?.status || null,
      correccion: p?.correction_note || null,
      resultado_propuesta: p?.result_note || null,
      cotizacion_id: r.quote_id,
      fecha_envio: r.created_at,
      destinatario: r.recipient_name,
      estado: r.status === 'template' ? 'plantilla (ventana de 24 h cerrada: le llega completa cuando responda)' : r.status,
      error: r.error || null,
      version_notificada: r.quote_version,
      version_actual: cur?.version ?? null,
      desactualizada: !!(cur?.version && r.quote_version && cur.version !== r.quote_version),
      con_boton_enviar: r.with_send_button,
      total: r.total,
      total_tentativo: r.tentative_total,
      solicitada_por: r.requested_by,
      entrega_whatsapp: d ? { estado: d.delivery_status || 'sin confirmación', actualizado: d.delivery_updated_at || null, error: d.delivery_error || null } : (r.wamid ? { estado: 'sin confirmación' } : null)
    }
  })
}

async function cotizadorNotes(conversationId: string, limit = 30) {
  const { data } = await supabaseAdmin.from('messages').select('content, created_at').eq('conversation_id', conversationId).eq('is_internal_note', true)
    .or('content.ilike.%[Cotizador]%,content.ilike.%Recordatorio Cotización%').order('created_at', { ascending: false }).limit(limit)
  return ((data || []) as any[]).reverse().map(m => ({ fecha: m.created_at, nota: String(m.content || '').slice(0, 600) }))
}

export async function callQuoteAuditTool(bot: { id: string; name: string; settings: any }, name: string, args: any): Promise<McpToolResult> {
  const botId = bot.id
  switch (name) {
    case 'obtener_cotizaciones_para_auditar': {
      const dias = Math.min(Math.max(Number(args.dias_atras) || 7, 1), 30)
      const limite = Math.min(Math.max(Number(args.limite) || 3, 1), 5)
      const estado = args.estado ? String(args.estado) : null
      if (estado && !(AUDIT_STATUSES as readonly string[]).includes(estado)) return text(`estado inválido. Usa uno de: ${AUDIT_STATUSES.join(', ')}.`, true)
      const reservar = args.reservar !== false
      const sync = await syncAuditQueue(botId, dias)
      const candidates = await auditCandidates(botId, { estado, todayIso: todayInMexico(), limit: 500 })
      const picked = reservar ? await claimAuditRows(candidates, limite) : { token: null, claimed: candidates.slice(0, limite), lockedUntil: null }
      const rows = picked.claimed
      const quoteIds = rows.map(r => r.quote_id)
      const { data: quotes } = quoteIds.length ? await supabaseAdmin.from('quoter_quotes').select('id, conversation_id, contact_id, total, currency, not_found, version, created_at, updated_at, status').in('id', quoteIds) : { data: [] as any[] }
      const qById = new Map((quotes || []).map((q: any) => [q.id, q]))
      const contactIds = Array.from(new Set((quotes || []).map((q: any) => q.contact_id).filter(Boolean)))
      const { data: contacts } = contactIds.length ? await supabaseAdmin.from('contacts').select('id, first_name, last_name, whatsapp_id, email').in('id', contactIds) : { data: [] as any[] }
      const cById = new Map((contacts || []).map((c: any) => [c.id, c]))
      const list = []
      for (const r of rows) {
        const q: any = qById.get(r.quote_id)
        const blockers = q ? await draftSendBlockers(botId, q) : null
        const lastChange = [...(Array.isArray(r.history) ? r.history : [])].reverse().find((h: any) => h.evento === 'cambio_estado' || h.evento === 'en_cola')
        list.push({
          cotizacion_id: r.quote_id,
          conversation_id: r.conversation_id,
          cliente: q ? contactName(cById.get(q.contact_id)) : null,
          estado: r.status,
          estado_anterior: r.previous_status || null,
          motivo_en_cola: lastChange?.nota || null,
          intento: r.attempts,
          version_borrador: q?.version ?? null,
          total: q ? formatMoney(Number(q.total) || 0, q.currency || '$') : null,
          sin_cotizar: blockers?.missing || [],
          productos_por_aprobar: blockers?.pendingProposals.map(p => p.name) || [],
          datos_pendientes: blockers?.pendingInfo || [],
          fecha_evento: r.event_date || null,
          ultima_auditoria: r.last_audited_at || null,
          modificada: q?.updated_at || q?.created_at || null
        })
      }
      return json({
        token_bloqueo: picked.token,
        reservada_hasta: picked.lockedUntil,
        cola: { nuevas: sync.added, reabiertas: sync.reopened, cerradas: sync.closed, esperando_trabajo: Math.max(0, candidates.length - rows.length) },
        cotizaciones: list,
        siguiente_paso: list.length
          ? 'Para cada una: obtener_contexto_completo_cotizacion → (buscar_productos_catalogo / modificar_borrador_directo / enviar_producto_a_aprobacion / mandar_cotizacion_a_revision) → guardar_resultado_auditoria con este token_bloqueo.'
          : 'No hay cotizaciones que requieran trabajo ahorita.'
      })
    }

    case 'obtener_contexto_completo_cotizacion': {
      const quote = await loadQuote(botId, args)
      if (!quote) return text('No encontré esa cotización (o la conversación no tiene borrador) en este negocio.', true)
      const conversationId = quote.conversation_id
      const nMsgs = Math.min(Math.max(Number(args.mensajes) || 60, 10), 200)
      const withPhotos = args.incluir_fotos !== false
      const maxPhotos = Math.min(Math.max(args.max_fotos === undefined ? 4 : Number(args.max_fotos) || 0, 0), 8)
      const [{ data: contact }, { data: msgs }, { data: sent }, { data: proposals }, audit, blockers, history, notes] = await Promise.all([
        quote.contact_id ? supabaseAdmin.from('contacts').select('id, first_name, last_name, whatsapp_id, email, tags').eq('id', quote.contact_id).maybeSingle() : Promise.resolve({ data: null }),
        conversationId ? supabaseAdmin.from('messages').select('sender, content, created_at, attachments, is_internal_note, payload').eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(nMsgs) : Promise.resolve({ data: [] }),
        conversationId ? supabaseAdmin.from('quoter_quotes').select('id, total, currency, items, not_found, sent_at, sent_by, created_at').eq('bot_id', botId).eq('conversation_id', conversationId).eq('status', 'sent').order('created_at', { ascending: false }).limit(5) : Promise.resolve({ data: [] }),
        conversationId ? supabaseAdmin.from('quoter_product_proposals').select('*').eq('bot_id', botId).eq('conversation_id', conversationId).order('created_at', { ascending: true }).limit(50) : Promise.resolve({ data: [] }),
        ensureAuditRow(botId, quote),
        draftSendBlockers(botId, quote),
        reviewHistory(botId, { quoteId: quote.id, conversationId }),
        conversationId ? cotizadorNotes(conversationId) : Promise.resolve([])
      ])
      const messages = ((msgs || []) as any[]).reverse()

      const clientPhotos = messages.filter(m => m.sender === 'contact').flatMap(m => (Array.isArray(m.attachments) ? m.attachments : []).filter((a: any) => a?.type === 'image' && a?.url).map((a: any) => ({ url: String(a.url), fecha: m.created_at })))
      const photoList: { url: string; origen: string; fecha?: string }[] = []
      for (const u of draftImageUrlsInOrder(quote)) photoList.push({ url: u, origen: 'foto de la cotización' })
      for (const p of clientPhotos.reverse()) if (!photoList.some(x => x.url === p.url)) photoList.push({ url: p.url, origen: 'foto que mandó el cliente', fecha: p.fecha })
      const currency = quote.currency || '$'
      const pendingTotal = blockers.pendingProposals.reduce((s, p) => s + p.sale_price * p.quantity, 0)
      const ctx = {
        negocio: bot.name,
        cotizacion: {
          cotizacion_id: quote.id,
          conversation_id: conversationId,
          estado: quote.status,
          version_borrador: quote.version ?? 1,
          creada: quote.created_at,
          modificada: quote.updated_at,
          bloqueada_por_asesor: quoteLockedByOther(quote, ACTOR),
          desglose: quoteLines(quote),
          total: Number(quote.total) || 0,
          total_texto: formatMoney(Number(quote.total) || 0, currency),
          total_tentativo_con_productos_por_aprobar: formatMoney((Number(quote.total) || 0) + pendingTotal, currency),
          sin_cotizar: blockers.missing,
          productos_por_aprobar: blockers.pendingProposals,
          datos_pendientes: blockers.pendingInfo,
          se_puede_enviar: blockers.complete,
          falta_para_enviar: blockers.blockers,
          nota: quote.note || null
        },
        cliente: contact ? { nombre: contactName(contact), whatsapp: (contact as any).whatsapp_id || null, correo: (contact as any).email || null, etiquetas: (contact as any).tags || [] } : null,
        evento_guardado: { fecha: audit?.event_date || null, horario: audit?.event_time || null, direccion: audit?.event_address || null, nota: 'Lo que guardaste antes con guardar_resultado_auditoria. Si no está, búscalo en la conversación.' },
        auditoria: await auditSummary(audit),
        fotos: photoList.map((p, i) => ({ n: i + 1, ...p, como_imagen: withPhotos && i < maxPhotos })),
        conversacion: messages.map(m => ({
          fecha: m.created_at,
          de: m.is_internal_note ? 'nota interna' : m.sender === 'contact' ? 'cliente' : m.sender === 'operator' ? `asesor${m.payload?.operator_name ? ` (${m.payload.operator_name})` : ''}` : 'bot',
          texto: String(m.content || '').slice(0, 1500),
          ...(Array.isArray(m.attachments) && m.attachments.length ? { adjuntos: m.attachments.map((a: any) => `${a?.type || 'archivo'}: ${a?.url || ''}`) } : {})
        })),
        cotizaciones_enviadas: ((sent || []) as any[]).map(s => ({ cotizacion_id: s.id, enviada: s.sent_at || s.created_at, por: s.sent_by || null, total: formatMoney(Number(s.total) || 0, s.currency || '$'), desglose: quoteLines(s).map((l: any) => l.texto), sin_cotizar: s.not_found || [] })),
        propuestas_producto: ((proposals || []) as any[]).map(p => ({ propuesta_id: p.id, cotizacion_id: p.draft_id, producto: p.name, estado: p.status, precio_venta: Number(p.sale_price), precio_compra: p.cost_price === null ? null : Number(p.cost_price), cantidad: Number(p.quantity), asesor: p.admin_name, correccion: p.correction_note || null, resultado: p.result_note || null, aprobada_por: p.approved_by || null, fecha: p.created_at })),
        correcciones_y_notas_de_asesores: notes,
        historial_revisiones: history
      }
      const content: McpContent[] = [{ type: 'text', text: JSON.stringify(ctx, null, 2) }]
      if (withPhotos) {
        const shown = photoList.slice(0, maxPhotos)
        const blocks = await Promise.all(shown.map(p => imageBlock(p.url)))
        shown.forEach((p, i) => {
          const b = blocks[i]
          content.push({ type: 'text', text: `Foto ${i + 1} (${p.origen}${p.fecha ? `, ${p.fecha}` : ''}): ${p.url}${b ? '' : ' — no se pudo adjuntar como imagen; usa el enlace.'}` })
          if (b) content.push({ type: 'image', data: b.data, mimeType: b.mimeType })
        })
      }
      return { content }
    }

    case 'guardar_resultado_auditoria': {
      const quoteId = String(args.cotizacion_id || '').trim()
      const estado = String(args.estado || '').trim()
      if (!quoteId) return text('Falta cotizacion_id.', true)
      if (!(SAVABLE_STATUSES as string[]).includes(estado)) return text(`estado inválido. Usa uno de: ${SAVABLE_STATUSES.join(', ')}.`, true)
      const motivo = String(args.motivo || '').trim()
      if ((estado === 'bloqueada' || estado === 'descartada') && !motivo) return text(`Para "${estado}" se necesita el motivo.`, true)
      const { data: quote } = await supabaseAdmin.from('quoter_quotes').select('id, conversation_id, version, created_at, updated_at, status').eq('id', quoteId).eq('bot_id', botId).maybeSingle()
      if (!quote) return text('No encontré esa cotización en este negocio.', true)
      const row = await ensureAuditRow(botId, quote)
      if (!row) return text('No se pudo crear el registro de auditoría.', true)
      const conflict = lockConflict(row, args.token_bloqueo ? String(args.token_bloqueo) : null)
      if (conflict) return text(conflict, true)
      const fecha = String(args.fecha_evento || '').trim()
      if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return text('fecha_evento debe ir como AAAA-MM-DD.', true)
      const list = (v: any) => (Array.isArray(v) ? v.map((x: any) => String(x || '').trim().slice(0, 300)).filter(Boolean).slice(0, 50) : undefined)
      const liberar = args.liberar !== false
      const clientAt = quote.conversation_id ? await lastClientMessageAt(quote.conversation_id) : null
      const nowIso = new Date().toISOString()
      const patch: Record<string, any> = {
        status: estado,
        last_audited_at: nowIso,
        audited_quote_version: Number(quote.version) || 1,
        audited_client_message_at: clientAt,
        quote_updated_at: quote.updated_at || quote.created_at,
        updated_at: nowIso,
        ...(args.analisis !== undefined ? { analysis: String(args.analisis || '').slice(0, 8000) } : {}),
        ...(list(args.productos_faltantes) ? { missing_products: list(args.productos_faltantes) } : {}),
        ...(list(args.datos_pendientes) ? { pending_info: list(args.datos_pendientes) } : {}),
        ...(list(args.errores) ? { errors_found: list(args.errores) } : {}),
        ...(args.proxima_accion !== undefined ? { next_action: String(args.proxima_accion || '').slice(0, 1000) } : {}),
        ...(motivo ? { block_reason: motivo.slice(0, 1000) } : (estado !== 'bloqueada' && estado !== 'descartada' ? { block_reason: null } : {})),
        ...(args.ultimo_error ? { last_error: String(args.ultimo_error).slice(0, 1000) } : {}),
        ...(fecha ? { event_date: fecha } : {}),
        ...(args.horario_evento ? { event_time: String(args.horario_evento).slice(0, 200) } : {}),
        ...(args.direccion_evento ? { event_address: String(args.direccion_evento).slice(0, 500) } : {}),
        ...(args.numero_arreglos !== undefined && Number.isFinite(Number(args.numero_arreglos)) ? { arrangements: Math.max(0, Math.round(Number(args.numero_arreglos))) } : {}),
        ...(liberar ? { lock_token: null, locked_until: null, attempts: 0 } : {}),
        history: pushHistory(row.history, { evento: 'resultado', por: ACTOR, de: row.status, a: estado, version: Number(quote.version) || 1, nota: String(args.proxima_accion || motivo || args.analisis || '').slice(0, 300) })
      }
      const { error } = await supabaseAdmin.from('quote_audits').update(patch).eq('id', row.id)
      if (error) return text(`No se pudo guardar: ${error.message}`, true)
      const pend = list(args.datos_pendientes)
      return json({
        ok: true,
        cotizacion_id: quoteId,
        estado,
        version_auditada: Number(quote.version) || 1,
        reserva: liberar ? 'liberada' : `sigue reservada hasta ${row.locked_until}`,
        envio: pend && pend.length ? `El botón "Enviar" queda bloqueado mientras falte: ${pend.join('; ')}.` : undefined,
        nota: 'No vuelve a la cola hasta que cambie la cotización, el cliente escriba, cambie una propuesta o un asesor pida una corrección.'
      })
    }

    case 'buscar_productos_catalogo': {
      const quoter = bot.settings?.quoter || {}
      const items = getUsableQuoterItems(quoter)
      if (!items.length) return text('El Cotizador de este negocio no tiene productos.', true)
      const texto = String(args.texto || '').trim()
      if (!texto && !String(args.categoria || '').trim()) return text('Manda texto o categoria para buscar.', true)
      const hits = searchCatalogItems(items, texto, { categoria: args.categoria, limite: args.limite })
      const currency = String(quoter.currency || '').trim() || '$'

      return json({
        resultados: hits.length,
        productos: hits.map(h => {
          const it = h.item
          return {
            producto_id: it.id,
            nombre: String(it.name).trim(),
            precio: Number(it.price),
            precio_texto: `${formatMoney(Number(it.price), currency)}${it.unit ? ` por ${it.unit}` : ''}`,
            unidad: it.unit || null,
            categoria: it.category || null,
            descripcion: it.description || null,
            como_reconocerlo: it.hints || null,
            sinonimos: Array.isArray(it.synonyms) ? it.synonyms : [],
            material: it.material || null,
            caracteristicas: it.features || null,
            tipo_uso: it.usage || null,
            fotos: catalogItemPhotos(it),
            coincidencia: h.matched
          }
        }),
        ...(hits.length ? {} : { sugerencia: 'No hay coincidencias. Si el producto no existe, propónlo con enviar_producto_a_aprobacion o márcalo con modificar_borrador_directo (marcar_sin_cotizar).' })
      })
    }

    case 'modificar_borrador_directo': {
      const quoteId = String(args.cotizacion_id || '').trim()
      const expected = Number(args.version_esperada)
      const motivo = String(args.motivo || '').trim()
      if (!quoteId || !Number.isInteger(expected) || expected < 1) return text('Faltan cotizacion_id y version_esperada (entero).', true)
      if (!motivo) return text('Falta el motivo del cambio.', true)
      const idemKey = String(args.clave_idempotencia || '').trim()
      if (idemKey) {
        const claim = await claimIdempotencyKey(botId, name, idemKey)
        if ('response' in claim) return { ...(claim.response as McpToolResult), content: [{ type: 'text', text: `(Ya se había hecho con esta clave_idempotencia; no se repitió.)` }, ...((claim.response as McpToolResult).content || [])] }
        if ('busy' in claim) return text('Otra llamada con esa misma clave_idempotencia sigue en curso. Espera y vuelve a consultar.', true)
      }
      const result = await modifyDraft(bot, quoteId, expected, args, motivo)
      if (idemKey) await storeIdempotencyResult(botId, name, idemKey, result, !result.isError)
      return result
    }

    case 'ver_historial_revisiones': {
      const quote = String(args.cotizacion_id || '').trim()
      const conv = String(args.conversation_id || '').trim()
      if (!quote && !conv) return text('Manda cotizacion_id o conversation_id.', true)
      if (quote) {
        const { data } = await supabaseAdmin.from('quoter_quotes').select('id').eq('id', quote).eq('bot_id', botId).maybeSingle()
        if (!data) return text('No encontré esa cotización en este negocio.', true)
      }
      if (conv) {
        const { data } = await supabaseAdmin.from('conversations').select('id').eq('id', conv).eq('bot_id', botId).maybeSingle()
        if (!data) return text('No encontré esa conversación en este negocio.', true)
      }
      const history = await reviewHistory(botId, { quoteId: quote || null, conversationId: quote ? null : conv })
      let convId = conv
      if (!convId && quote) {
        const { data } = await supabaseAdmin.from('quoter_quotes').select('conversation_id').eq('id', quote).maybeSingle()
        convId = data?.conversation_id || ''
      }
      return json({ solicitudes: history, correcciones_y_notas_de_asesores: convId ? await cotizadorNotes(convId) : [] })
    }
  }
  return text(`Herramienta desconocida: ${name}`, true)
}

async function modifyDraft(bot: { id: string; name: string; settings: any }, quoteId: string, expected: number, args: any, motivo: string): Promise<McpToolResult> {
  const botId = bot.id
  const { data: draft } = await supabaseAdmin.from('quoter_quotes').select('*').eq('id', quoteId).eq('bot_id', botId).maybeSingle()
  if (!draft) return text('No encontré esa cotización en este negocio.', true)
  if (draft.status !== 'draft') return text(`Esa cotización ya no es borrador (${draft.status}); no se modificó.`, true)
  const humanLock = quoteLockedByOther(draft, ACTOR)
  if (humanLock) return text(`No se modificó: ${humanLock}`, true)
  const row = await getAuditRow(botId, quoteId)
  const conflict = lockConflict(row, args.token_bloqueo ? String(args.token_bloqueo) : null)
  if (conflict) return text(conflict, true)
  const current = Number(draft.version) || 1
  if (current !== expected) return json({ ok: false, error: 'La cotización cambió desde que la leíste; no se aplicó nada.', version_esperada: expected, version_actual: current, siguiente_paso: 'Vuelve a leerla con obtener_contexto_completo_cotizacion y decide otra vez.' }, true)
  const changes: DraftChange[] = Array.isArray(args.cambios) ? args.cambios : []
  const catalog = getUsableQuoterItems(bot.settings?.quoter || {})
  const res = applyDraftChanges(draft, changes, catalog, { quitar: args.quitar_sin_cotizar, marcar: args.marcar_sin_cotizar })
  if (res.ok === false) return json({ ok: false, errores: res.errors, nota: 'No se aplicó ningún cambio.' }, true)
  const { data: saved, error } = await supabaseAdmin.from('quoter_quotes')
    .update({ items: res.items, total: res.total, not_found: res.notFound, updated_at: new Date().toISOString() })
    .eq('id', quoteId).eq('status', 'draft').eq('version', expected).select('*')
  if (error) return text(`No se pudo guardar: ${error.message}`, true)
  const updated = (saved || [])[0]
  if (!updated) {
    const { data: now } = await supabaseAdmin.from('quoter_quotes').select('version, status').eq('id', quoteId).maybeSingle()
    return json({ ok: false, error: 'La cotización cambió mientras se guardaba; no se aplicó nada.', version_actual: now?.version ?? null, estado: now?.status ?? null }, true)
  }
  const currency = updated.currency || '$'
  if (updated.conversation_id) {
    await supabaseAdmin.from('messages').insert({
      conversation_id: updated.conversation_id, bot_id: botId, sender: 'bot', is_internal_note: true,
      content: `🧮 [Cotizador]: ${ACTOR} modificó el borrador — ${motivo.slice(0, 300)}. Cambios: ${res.applied.join('; ')}. Nuevo total ${formatMoney(res.total, currency)}.`
    })
  }
  if (row) {
    await supabaseAdmin.from('quote_audits').update({
      history: pushHistory(row.history, { evento: 'borrador_modificado', por: ACTOR, version: updated.version, cambios: res.applied, motivo: motivo.slice(0, 300) }),
      updated_at: new Date().toISOString()
    }).eq('id', row.id)
  }
  const blockers = await draftSendBlockers(botId, updated)
  return json({
    ok: true,
    cotizacion_id: quoteId,
    version_nueva: updated.version,
    cambios_aplicados: res.applied,
    avisos: res.warnings,
    desglose: quoteLines(updated).map((l: any) => l.texto),
    total: formatMoney(res.total, currency),
    sin_cotizar: res.notFound,
    se_puede_enviar: blockers.complete,
    falta_para_enviar: blockers.blockers,
    nota: 'Sigue siendo borrador: NO le llegó nada al cliente.'
  })
}
