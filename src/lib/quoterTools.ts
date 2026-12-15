import type { AIToolDefinition, AIToolExecutor } from '@/lib/aiProviders'

export interface QuoterItem {
  id: string

  category?: string

  name: string

  price: number

  costPrice?: number

  costSourceUrl?: string

  unit?: string

  description?: string

  hints?: string

  synonyms?: string[]
  material?: string
  features?: string

  usage?: 'reutilizable' | 'desechable'

  percentOfSubtotal?: number

  markerImage?: {
    url: string
    originalUrl: string
    x: number
    y: number

    marked?: boolean
    useForRecognition?: boolean
  }

  recognitionImageUrls?: string[]
}

export interface QuoterSettings {
  enabled?: boolean
  currency?: string
  customPrompt?: string
  items?: QuoterItem[]

  notifyLimit?: number | string

  showBreakdown?: boolean

  assistantMode?: boolean

  assistantModeRecipients?: string[]

  autoSendKeywords?: string[]

  imageSubject?: string

  requireImage?: boolean

  learningEnabled?: boolean
  learnings?: QuoterLearning[]
}

export interface QuoterLearning {
  id: string
  kind: 'rule' | 'visual'
  text: string
  imageUrl?: string
  status: 'pending' | 'approved'
  createdAt: string
  createdBy?: string
  correction?: string
  conversationId?: string
  quoteId?: string
}

const MAX_VISUAL_LEARNING_IMAGES = 3

export function getApprovedQuoterLearnings(settings: QuoterSettings | undefined | null): QuoterLearning[] {
  const list = Array.isArray(settings?.learnings) ? settings!.learnings! : []
  return list.filter(l => l?.status === 'approved' && String(l.text || '').trim())
}

export const QUOTER_TOOL_NAME = 'cotizar_elementos'

export const TEST_QUOTER_SYSTEM_PROMPT = 'Eres el asistente de este negocio. Estás en una prueba interna del Cotizador: quien te escribe es el dueño del negocio simulando ser un cliente, a veces adjuntando una foto. Identifica qué elementos del catálogo aplican (por lo que describa o por lo que veas en la imagen) y usa la herramienta de cotización para calcular el total real — nunca inventes precios ni hagas tú la suma.'

export const IMAGE_QUOTE_SYSTEM_PROMPT = 'Eres el cotizador de este negocio. Un asesor humano te pidió cotizar la decoración que aparece en la foto adjunta, de una conversación real con un cliente. Usa el historial de la conversación (si viene) para saber colores, temática o detalles que el cliente haya pedido por texto, pero cotiza SOLO lo que se ve en esta foto. Identifica qué elementos del catálogo aplican y llama a la herramienta de cotización con sus cantidades para calcular el total real — nunca inventes precios ni hagas tú la suma. No le hables al cliente ni redactes un mensaje para él: esto es un análisis interno que revisará el asesor.'

export function getUsableQuoterItems(settings: QuoterSettings | undefined | null): QuoterItem[] {
  return (settings?.items || []).filter(item => {
    if (!item?.name?.trim()) return false
    const raw = item?.price as unknown
    if (raw === '' || raw === null || raw === undefined) return false
    const price = Number(raw)
    return Number.isFinite(price) && price >= 0
  })
}

export function itemPercentOfSubtotal(item: { percentOfSubtotal?: unknown } | null | undefined): number {
  const p = Number(item?.percentOfSubtotal)
  return Number.isFinite(p) && p > 0 && p <= 100 ? p : 0
}

const round2 = (n: number) => Math.round(n * 100) / 100
const normalizeName = (value: unknown) => String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

export function recalcPercentLines<T extends { name: string; quantity: number; unitPrice: number; subtotal: number }>(
  items: T[],
  catalog: { name?: string; percentOfSubtotal?: unknown }[] | null | undefined
): { items: T[]; total: number } {
  const pctByName = new Map<string, number>()
  for (const c of catalog || []) {
    const p = itemPercentOfSubtotal(c)
    if (p > 0 && c?.name) pctByName.set(normalizeName(c.name), p)
  }
  const pctOf = (it: T) => pctByName.get(normalizeName(it.name)) || 0
  const base = round2(items.filter(it => !pctOf(it)).reduce((s, it) => s + (Number(it.subtotal) || 0), 0))
  const out = items.map(it => {
    const p = pctOf(it)
    if (!p) return it
    const qty = Number(it.quantity) > 0 ? Number(it.quantity) : 1
    const unitPrice = round2(base * p / 100)
    return { ...it, unitPrice, subtotal: round2(unitPrice * qty) }
  })
  return { items: out, total: round2(out.reduce((s, it) => s + (Number(it.subtotal) || 0), 0)) }
}

export function isQuoterEnabled(settings: QuoterSettings | undefined | null): boolean {
  return settings?.enabled === true && getUsableQuoterItems(settings).length > 0
}

export function getQuoterRecognitionImages(settings: QuoterSettings | undefined | null): { url: string; caption: string }[] {
  const items = getUsableQuoterItems(settings)
  const marked = items
    .filter(item => item.markerImage?.marked && item.markerImage?.useForRecognition && item.markerImage?.url)
    .map(item => ({
      url: item.markerImage!.url,
      caption: `Imagen de referencia del catálogo para el elemento "${item.name.trim()}" — el círculo marcado en la foto señala exactamente cuál es.`
    }))
  const wholePhoto = items.flatMap(item =>
    (item.recognitionImageUrls || []).filter(Boolean).map(url => ({
      url,
      caption: `Imagen de referencia del catálogo para el elemento "${item.name.trim()}" — la foto completa muestra cómo se ve ese elemento.`
    }))
  )

  const visualExamples = getApprovedQuoterLearnings(settings)
    .filter(l => l.kind === 'visual' && l.imageUrl)
    .slice(-MAX_VISUAL_LEARNING_IMAGES)
    .map(l => ({
      url: l.imageUrl!,
      caption: `Ejemplo de una cotización que un asesor ya corrigió (NO es la foto a cotizar, solo sirve de referencia): ${l.text.trim()}`
    }))
  return [...marked, ...wholePhoto, ...visualExamples]
}

export function qtyWithUnit(quantity: number, unit: string | undefined | null, pluralize = true): string {
  const u = displayUnit(unit)
  if (!u) return `${quantity}`
  if (/^\d/.test(u)) return `${quantity} (${u})`
  return `${quantity} ${u}${pluralize && quantity !== 1 ? 's' : ''}`
}

export function displayUnit(unit: string | undefined | null): string {
  const u = String(unit || '').trim()
  return u && !/^[\d.,\s]+$/.test(u) ? u : ''
}

export function formatMoney(amount: number, currency: string): string {
  const rounded = Math.round(amount * 100) / 100
  return `${currency}${rounded.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function buildQuoterToolDefinitions(
  settings: QuoterSettings,
  opts?: {

    allowManualItems?: boolean
  }
): AIToolDefinition[] {
  const items = getUsableQuoterItems(settings)
  if (items.length === 0 && !opts?.allowManualItems) return []
  const currency = settings.currency?.trim() || '$'

  const byCategory = new Map<string, QuoterItem[]>()
  for (const item of items) {
    const cat = item.category?.trim() || ''
    if (!byCategory.has(cat)) byCategory.set(cat, [])
    byCategory.get(cat)!.push(item)
  }
  const formatItem = (item: QuoterItem) => {
    const unidad = displayUnit(item.unit) ? ` por ${displayUnit(item.unit)}` : ''
    const descripcion = item.description?.trim() ? ` — ${item.description.trim()}` : ''
    const pistas = item.hints?.trim() ? ` — cómo reconocerlo: ${item.hints.trim()}` : ''
    const pct = itemPercentOfSubtotal(item)
    if (pct > 0) return `- "${item.name.trim()}": ${pct}% del subtotal de los demás elementos (el sistema calcula el monto; pídelo con cantidad 1)${descripcion}${pistas}`
    return `- "${item.name.trim()}": ${formatMoney(Number(item.price), currency)}${unidad}${descripcion}${pistas}`
  }
  const catalogo = Array.from(byCategory.entries())
    .map(([cat, catItems]) => cat ? `${cat.toUpperCase()}:\n${catItems.map(formatItem).join('\n')}` : catItems.map(formatItem).join('\n'))
    .join('\n\n')

  const custom = settings.customPrompt?.trim()
  const learnings = getApprovedQuoterLearnings(settings)

  const description = [
    'Calcula una cotización real para el cliente a partir de los elementos que identifiques.',

    'Úsala SOLO cuando el cliente ya decidió qué quiere cotizar: pidió el precio de algo concreto, o ya dejó claro de qué imagen quiere la cotización (una foto suya que dijo que quiere, o una propuesta que le mandaste y eligió).',
    'NO la uses solo porque llegó una foto (puede ser inspiración, su espacio o algo que solo comenta), ni justo después de mandarle una propuesta que todavía no elige, ni cuando el cliente solo agradece o confirma sin pedir un cambio: si ya cotizaste, no vuelvas a cotizar lo mismo. Vuelve a usarla solo si pide un cambio concreto o elige otra imagen.',
    'Cuando cotices sobre una foto, primero identifica en ella los elementos de la lista de abajo y estima la cantidad de cada uno; después llama esta herramienta con esas cantidades.',
    'IMPORTANTE: usa el nombre EXACTO de la lista para cada elemento — si algo que ves no está en la lista, no lo inventes ni lo sustituyas: mándalo igual y la herramienta te dirá que no está disponible.',
    'No hagas tú las multiplicaciones ni la suma: esta herramienta devuelve el desglose y el total ya calculados con los precios reales. Repítele al cliente exactamente esas cifras.',
    ...(opts?.allowManualItems
      ? ['', 'Si el asesor te pide agregar un cargo que NO está en la lista de abajo pero te da él mismo el nombre Y el precio exactos (ej. "agrega $700 de logística"), no lo rechaces por no estar en el catálogo — mándalo en `elementos_manuales`, nunca en `elementos`. Si te pide agregar algo pero no te dio el precio, no uses la herramienta todavía: pregúntale primero cuál es el precio.']
      : []),
    '',
    'Elementos que este negocio puede cotizar:',
    catalogo,
    ...(custom ? ['', `Instrucciones específicas de este negocio: ${custom}`] : []),
    ...(learnings.length > 0
      ? ['', 'Aprendizajes de las correcciones que ya hicieron los asesores de este negocio (aprobados — síguelos al cotizar; los que dicen "según la foto" dependen de lo que se vea en la imagen que estás cotizando):', ...learnings.map(l => `- ${l.kind === 'visual' ? '(según la foto) ' : ''}${l.text.trim()}`)]
      : [])
  ].join('\n')

  return [{
    name: QUOTER_TOOL_NAME,
    description,
    input_schema: {
      type: 'object',
      properties: {
        elementos: {
          type: 'array',
          description: 'Los elementos detectados y su cantidad, tomados de la lista de elementos cotizables de arriba.',
          items: {
            type: 'object',
            properties: {
              nombre: { type: 'string', description: 'Nombre EXACTO tal como aparece en la lista de elementos cotizables.' },
              cantidad: { type: 'number', description: 'Cuántas unidades de ese elemento. Si no estás seguro, usa tu mejor estimación.' }
            },
            required: ['nombre', 'cantidad']
          }
        },
        ...(opts?.allowManualItems
          ? {
              elementos_manuales: {
                type: 'array',
                description: 'SOLO cargos que el asesor humano pidió agregar dándote él mismo el nombre y el precio (no existen en el catálogo de arriba). Nunca inventes, estimes ni copies un precio de otra parte — usa exactamente el que el asesor escribió en su mensaje.',
                items: {
                  type: 'object',
                  properties: {
                    nombre: { type: 'string', description: 'Nombre del cargo, tal como lo escribió el asesor (ej. "Logística").' },
                    precio: { type: 'number', description: 'Precio EXACTO que dio el asesor para este cargo — nunca lo inventes ni lo redondees.' },
                    cantidad: { type: 'number', description: 'Opcional, por defecto 1.' }
                  },
                  required: ['nombre', 'precio']
                }
              }
            }
          : {}),
        ...(getAutoSendKeywords(settings).length > 0 && !opts?.allowManualItems
          ? {
              elementos_sin_precio: {
                type: 'array',
                items: { type: 'string' },
                description: 'Todo lo que ves en la foto (o que pidió el cliente) que NO está en la lista de elementos cotizables — por ejemplo un mueble, una figura o un material distinto. Sé honesto: si hay algo que no puedes cotizar con la lista, ponlo aquí; la cotización pasará a revisión de un asesor. Vacío solo si TODO lo que se ve está en la lista.'
              }
            }
          : {}),
        nota: { type: 'string', description: 'Opcional — en qué te basaste para estimar las cantidades (ej. "contados sobre la foto que mandó el cliente").' },
        imagen_referencia: { type: 'string', description: 'Opcional — si esta cotización se arma sobre una imagen que TÚ le mandaste al cliente (una propuesta que él eligió, ej. "esta me gusta"), pon aquí la URL EXACTA de ESA imagen, tal como te la devolvió buscar_imagenes_web o como la mandaste con enviar_imagen_propuesta. Nunca inventes ni modifiques una URL, y no pongas ninguna si no estás seguro de cuál eligió. Si la cotización se basa en una foto que mandó el CLIENTE, déjalo vacío: esa se detecta sola.' },
        imagenes_referencia: { type: 'array', items: { type: 'string' }, description: 'Opcional — si UNA sola cotización cubre VARIAS propuestas o fotos (ej. el cliente pidió cotizar el arco Y el centro de mesa que le mandaste), pon aquí las URLs EXACTAS de TODAS esas imágenes, en el orden en que se mandaron. Así la cotización guarda todas las fotos. Nunca inventes URLs.' }
      },
      required: ['elementos']
    }
  }]
}

export interface QuoterQuoteLogEntry {
  currency: string
  total: number
  items: { name: string; quantity: number; unit?: string; unitPrice: number; subtotal: number }[]
  notFound: string[]
  note?: string

  status?: 'draft' | 'sent'

  imageUrl?: string

  imageUrls?: string[]
}

export function buildSentQuoteMessage(
  items: QuoterQuoteLogEntry['items'],
  notFound: string[],
  total: number,
  currency: string,
  showBreakdown: boolean
): string {
  const lines = items.map(it => {
    const cantidad = qtyWithUnit(it.quantity, it.unit)
    return showBreakdown
      ? `- ${it.name}: ${cantidad} x ${formatMoney(it.unitPrice, currency)} = ${formatMoney(it.subtotal, currency)}`
      : `- ${it.name}: ${cantidad}`
  })
  return [
    showBreakdown ? '¡Aquí tienes tu cotización!' : 'Descripción de lo cotizado:',
    ...lines,
    `TOTAL: ${formatMoney(total, currency)}`,
    ...(notFound.length > 0 ? [`No cotizado (no está en la lista): ${notFound.join(', ')}.`] : [])
  ].join('\n')
}

function normalizeQuoterText(value: string): string {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
}

export function getAutoSendKeywords(settings: QuoterSettings | null | undefined): string[] {
  if (settings?.assistantMode !== true) return []
  const raw = Array.isArray(settings?.autoSendKeywords) ? settings!.autoSendKeywords! : []
  return Array.from(new Set(raw.map(k => normalizeQuoterText(k)).filter(Boolean)))
}

export function quoteMatchesAutoSend(itemNames: string[], keywords: string[]): boolean {
  if (keywords.length === 0) return false
  return itemNames.some(name => {
    const n = ` ${normalizeQuoterText(name)} `
    return keywords.some(k => n.includes(` ${k} `))
  })
}

export function buildClientQuoteMessage(
  items: QuoterQuoteLogEntry['items'],
  total: number,
  currency: string,
  notFound: string[]
): string {
  const lines = items.map(it => {
    return `- ${it.name}: ${qtyWithUnit(it.quantity, it.unit)}`
  })
  return [
    '¡Aquí tienes tu cotización!',
    ...(lines.length > 0 ? ['', 'Incluye:', ...lines, ''] : []),
    `TOTAL: ${formatMoney(total, currency)}`,
    ...(notFound.length > 0 ? [`No cotizado (no está en la lista): ${notFound.join(', ')}.`] : [])
  ].join('\n')
}

export function buildQuoterExecutor(opts: {
  settings: QuoterSettings
  logNote?: (content: string) => Promise<void> | void

  logQuote?: (entry: QuoterQuoteLogEntry) => Promise<void> | void

  notifyOverLimit?: (info: { total: number; currency: string; breakdown: string }) => Promise<void> | void

  assistantMode?: boolean

  requireImageCheck?: (declaredImageUrl?: string) => Promise<string | null>

  requoteGuard?: () => Promise<string | null>

  notifyDraftReady?: (info: { total: number; currency: string }) => Promise<void> | void

  isDuplicateDraft?: (info: { total: number; items: QuoterQuoteLogEntry['items'] }) => Promise<boolean>

  allowManualItems?: boolean
}): AIToolExecutor {
  const items = getUsableQuoterItems(opts.settings)
  const currency = opts.settings.currency?.trim() || '$'

  const normalize = (value: string) => value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

  const byName = new Map<string, QuoterItem>()
  for (const item of items) byName.set(normalize(item.name), item)

  const findItem = (rawName: string): QuoterItem | null => {
    const key = normalize(String(rawName || ''))
    if (!key) return null
    const exact = byName.get(key)
    if (exact) return exact

    for (const [itemKey, item] of byName) {
      if (itemKey === `${key}s` || `${key}s` === itemKey || key === `${itemKey}s`) return item
      if (itemKey.includes(key) || key.includes(itemKey)) return item
    }
    return null
  }

  return async (name, input) => {
    if (name !== QUOTER_TOOL_NAME) return `Herramienta desconocida: ${name}.`

    if (opts.requireImageCheck) {
      const imagenReferencia = String(input?.imagen_referencia || '').trim()
      const blocked = await opts.requireImageCheck(/^https?:\/\//i.test(imagenReferencia) ? imagenReferencia : undefined)
      if (blocked) return blocked
    }

    if (opts.requoteGuard) {
      const blocked = await opts.requoteGuard()
      if (blocked) return blocked
    }

    const requested: any[] = Array.isArray(input?.elementos) ? input.elementos : []
    const manualRequested: any[] = opts.allowManualItems && Array.isArray(input?.elementos_manuales) ? input.elementos_manuales : []
    if (requested.length === 0 && manualRequested.length === 0) {
      return 'No mandaste ningún elemento para cotizar. Identifica primero qué elementos de la lista aplican y con qué cantidad.'
    }

    const showBreakdown = opts.settings.showBreakdown !== false
    const lines: string[] = []
    const notFound: string[] = []
    const resolvedItems: QuoterQuoteLogEntry['items'] = []
    let total = 0

    const percentRequested: QuoterItem[] = []

    for (const entry of requested) {
      const item = findItem(entry?.nombre)
      if (!item) {
        notFound.push(String(entry?.nombre || '').trim() || '(sin nombre)')
        continue
      }
      if (itemPercentOfSubtotal(item) > 0) {
        if (!percentRequested.includes(item)) percentRequested.push(item)
        continue
      }

      const rawQty = Number(entry?.cantidad)
      const qty = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 1
      const unitPrice = Number(item.price)
      const subtotal = unitPrice * qty
      total += subtotal
      const cantidad = qtyWithUnit(qty, item.unit)
      lines.push(
        showBreakdown
          ? `- ${item.name.trim()}: ${cantidad} x ${formatMoney(unitPrice, currency)} = ${formatMoney(subtotal, currency)}`

          : `- ${item.name.trim()}: ${cantidad}`
      )
      resolvedItems.push({ name: item.name.trim(), quantity: qty, unit: item.unit?.trim() || undefined, unitPrice, subtotal })
    }

    for (const entry of manualRequested) {
      const nombre = String(entry?.nombre || '').trim()
      const rawPrecio = Number(entry?.precio)
      if (!nombre || !Number.isFinite(rawPrecio) || rawPrecio < 0) {
        notFound.push(nombre || '(cargo manual sin nombre o precio válido)')
        continue
      }
      const rawQty = Number(entry?.cantidad)
      const qty = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 1
      const subtotal = rawPrecio * qty
      total += subtotal
      lines.push(
        showBreakdown
          ? `- ${nombre}: ${qty} x ${formatMoney(rawPrecio, currency)} = ${formatMoney(subtotal, currency)}`
          : `- ${nombre}: ${qty}`
      )
      resolvedItems.push({ name: nombre, quantity: qty, unitPrice: rawPrecio, subtotal })
    }

    if (percentRequested.length > 0) {
      const base = round2(resolvedItems.reduce((s, it) => s + it.subtotal, 0))
      for (const item of percentRequested) {
        const pct = itemPercentOfSubtotal(item)
        const unitPrice = round2(base * pct / 100)
        total += unitPrice
        lines.push(
          showBreakdown
            ? `- ${item.name.trim()} (${pct}% de ${formatMoney(base, currency)}): 1 x ${formatMoney(unitPrice, currency)} = ${formatMoney(unitPrice, currency)}`
            : `- ${item.name.trim()}: 1`
        )
        resolvedItems.push({ name: item.name.trim(), quantity: 1, unit: item.unit?.trim() || undefined, unitPrice, subtotal: unitPrice })
      }
    }

    if (lines.length === 0) {
      return `Ninguno de los elementos que mandaste está en la lista cotizable de este negocio (${notFound.join(', ')}). Dile al cliente que eso no se cotiza automáticamente y ofrécele pasarlo con un asesor.`
    }

    const unpriced: string[] = Array.isArray(input?.elementos_sin_precio)
      ? input.elementos_sin_precio.map((x: any) => String(x || '').trim()).filter(Boolean)
      : []
    for (const u of unpriced) if (!notFound.includes(u)) notFound.push(u)
    const autoSent = opts.assistantMode === true
      && notFound.length === 0
      && manualRequested.length === 0
      && quoteMatchesAutoSend(resolvedItems.map(it => it.name), getAutoSendKeywords(opts.settings))
    const assistantMode = opts.assistantMode === true && !autoSent

    const result = autoSent
      ? [
          'Cotización APROBADA automáticamente (todo lo de la foto está en el catálogo). Mándale al cliente EXACTAMENTE este mensaje, sin cambiar elementos, cantidades ni el total, y sin dar precios por elemento (puedes agregar después, en una línea aparte, lo que tus instrucciones digan que se menciona al mandar una cotización):',
          '',
          buildClientQuoteMessage(resolvedItems, total, currency, [])
        ].join('\n')
      : assistantMode
      ? [
          'Cotización calculada y guardada para que un asesor la revise antes de mandarla — NO le reveles al cliente ningún precio, elemento ni el total todavía, ni digas que "ya está lista", solo confírmale que estás armando su cotización.',
          'Dile al cliente algo natural como que en un momento le confirman los detalles finales de su cotización — el asesor la manda él mismo desde el panel una vez revisada.'
        ].join('\n')
      : [
          showBreakdown ? 'Cotización calculada con los precios reales del negocio:' : 'Descripción de lo cotizado (sin precio por elemento — el negocio configuró que solo se muestre el total):',
          ...lines,
          `TOTAL: ${formatMoney(total, currency)}`,
          ...(notFound.length > 0
            ? [`No cotizado (no está en la lista): ${notFound.join(', ')}. Menciónaselo al cliente en vez de omitirlo.`]
            : []),
          showBreakdown
            ? 'Preséntale al cliente este desglose y el total tal cual, sin recalcular nada.'
            : 'Preséntale al cliente esta descripción de lo cotizado junto con el Total tal cual, SIN mencionar ni inventar el precio de cada elemento por separado — el negocio configuró que solo se muestre el total.'
        ].join('\n')

    if (assistantMode && opts.isDuplicateDraft) {
      let duplicate = false
      try {
        duplicate = await opts.isDuplicateDraft({ total, items: resolvedItems })
      } catch (err) {
        console.error('QUOTER_DUPLICATE_CHECK: Error:', err)
      }
      if (duplicate) {
        return 'Esta cotización es IDÉNTICA a la que ya está armada y en revisión en esta conversación — no se creó otra. No vuelvas a cotizar lo mismo: dile al cliente con naturalidad que su cotización ya está en revisión y que en un momento se la confirmamos, SIN darle precios ni totales. Solo vuelve a usar la herramienta si el cliente pide un cambio concreto o elige otra imagen.'
      }
    }

    const limit = Number(opts.settings.notifyLimit)
    if (opts.notifyOverLimit && Number.isFinite(limit) && limit > 0 && total > limit) {
      try {
        await opts.notifyOverLimit({ total, currency, breakdown: lines.join('\n') })
      } catch (err) {

        console.error('QUOTER_NOTIFY_OVER_LIMIT: Error notificando administradores:', err)
      }
    }

    if (assistantMode && opts.notifyDraftReady) {
      try {
        await opts.notifyDraftReady({ total, currency })
      } catch (err) {
        console.error('QUOTER_NOTIFY_DRAFT_READY: Error notificando administradores:', err)
      }
    }

    const nota = String(input?.nota || '').trim()
    const imagenReferencia = String(input?.imagen_referencia || '').trim()
    const imagenReferenciaUrl = /^https?:\/\//i.test(imagenReferencia) ? imagenReferencia : undefined
    if (opts.logNote) {
      await opts.logNote(
        autoSent
          ? `🧮 [Cotizador]: Cotización enviada sin aprobación (producto base y todo en el catálogo): ${lines.length} elemento(s), total ${formatMoney(total, currency)}${nota ? ` — ${nota}` : ''}`
          : assistantMode
          ? `🧮 [Cotizador]: Borrador listo para revisión (${lines.length} elemento(s), total ${formatMoney(total, currency)}) — ver pestaña Cotizador.${nota ? ` ${nota}` : ''}`
          : `🧮 [Cotizador]: ${lines.length} elemento(s), total ${formatMoney(total, currency)}${nota ? ` — ${nota}` : ''}`
      )
    }
    if (opts.logQuote) {
      try {
        const imagenesReferencia = (Array.isArray(input?.imagenes_referencia) ? input.imagenes_referencia : [])
          .map((u: any) => String(u || '').trim())
          .filter((u: string) => /^https?:\/\//i.test(u))
        await opts.logQuote({ currency, total, items: resolvedItems, notFound, note: nota || undefined, status: assistantMode ? 'draft' : 'sent', imageUrl: imagenReferenciaUrl, imageUrls: imagenesReferencia.length ? Array.from(new Set(imagenesReferencia)) : undefined })
      } catch (err) {

        console.error('QUOTER_LOG_QUOTE: Error guardando en el historial:', err)
      }
    }

    return result
  }
}

export interface ConversationQuoteRow {
  status?: string | null
  total?: number | string | null
  currency?: string | null
  items?: { name?: string; quantity?: number; unitPrice?: number; subtotal?: number }[] | null
  created_at?: string | null
}

export function buildConversationQuotesBlock(rows: ConversationQuoteRow[], timeZone = 'America/Mexico_City'): string {
  const money = (n: unknown) => `$${Number(n || 0).toLocaleString('es-MX', { maximumFractionDigits: 2 })}`
  const sent = (rows || []).filter(r => r && Array.isArray(r.items) && r.items.length > 0 && r.status === 'sent')

  const lastSentAt = sent.reduce((max, r) => Math.max(max, r.created_at ? new Date(r.created_at).getTime() : 0), 0)
  const pendingDraft = (rows || []).some(r => r && r.status === 'draft' && (r.created_at ? new Date(r.created_at).getTime() : 0) > lastSentAt)
  if (sent.length === 0 && !pendingDraft) return ''
  const lines = sent.map(r => {
    const when = r.created_at ? new Date(r.created_at).toLocaleDateString('es-MX', { timeZone, day: '2-digit', month: 'short' }) : ''
    const items = (r.items || []).map(it => `${it.name || 'artículo'} x${it.quantity ?? 1} = ${money(it.subtotal ?? Number(it.unitPrice || 0) * Number(it.quantity ?? 1))}`).join('; ')
    return `- Cotización ENVIADA al cliente (${when}). Total ${money(r.total)} ${r.currency || 'MXN'}. Desglose real: ${items}`
  })
  const parts: string[] = []
  if (lines.length > 0) {
    parts.push(`###COTIZACIONES REALES DE ESTA CONVERSACIÓN (datos del Cotizador — la ÚNICA fuente válida para precios por artículo y totales de lo cotizado):\n${lines.join('\n')}\nSi el cliente menciona un precio distinto al de este desglose, no lo aceptes ni lo repitas: usa el de aquí. Si te preguntan el precio de un artículo que no aparece aquí, no lo inventes ni lo deduzcas del total: consulta con consultar_superasistente.`)
  }
  if (pendingDraft) {
    parts.push('###IMPORTANT — COTIZACIÓN EN REVISIÓN DEL EQUIPO: en esta conversación hay una cotización nueva que un asesor todavía está revisando y aún NO se le ha enviado al cliente. NO le des al cliente ningún precio, desglose, total ni anticipo de lo que se está cotizando (tampoco calculándolo tú con los precios del catálogo), aunque te lo pida, insista o diga "sí"/"ok". Dile con naturalidad que su cotización está en revisión y que en un momento se la confirma el equipo por este medio. El asesor la manda desde el panel cuando la aprueba.')
  }
  return parts.join('\n\n')
}
