export interface PrestashopCredentials {
  baseUrl: string
  apiKey: string
}

export interface PrestashopOrderSummary {
  id: number
  reference: string
  status: string
  total: string
  date: string
  items: string
  payment: string
  shipping: string
  discount: string
  note: string
}

export interface PrestashopOrderFieldsConfig {
  status?: boolean
  total?: boolean
  date?: boolean
  items?: boolean
  payment?: boolean
  shipping?: boolean
  discount?: boolean
  note?: boolean
}

export const DEFAULT_PRESTASHOP_ORDER_FIELDS: Required<PrestashopOrderFieldsConfig> = {
  status: true,
  total: true,
  date: true,
  items: true,
  payment: false,
  shipping: false,
  discount: false,
  note: false
}

export interface PrestashopProductSummary {
  id: number
  name: string
  price: string
  stock: number
  reference: string
  description: string
  manufacturer: string
  weight: string
  condition: string
  availableForOrder: boolean
  link: string
}

export interface PrestashopProductFieldsConfig {
  price?: boolean
  stock?: boolean
  reference?: boolean
  description?: boolean
  manufacturer?: boolean
  weight?: boolean
  condition?: boolean
  availableForOrder?: boolean
  link?: boolean

  shortenLink?: boolean

  bestSellers?: boolean

  categories?: boolean
}

export const DEFAULT_PRESTASHOP_PRODUCT_FIELDS: Required<PrestashopProductFieldsConfig> = {
  price: true,
  stock: true,
  reference: true,
  description: true,
  manufacturer: false,
  weight: false,
  condition: false,
  availableForOrder: false,
  link: false,
  shortenLink: false,
  bestSellers: false,
  categories: false
}

export interface PrestashopToolFieldsConfig {
  product?: PrestashopProductFieldsConfig
  order?: PrestashopOrderFieldsConfig
}

export const DEFAULT_PRESTASHOP_TOOL_FIELDS: Required<PrestashopToolFieldsConfig> = {
  product: DEFAULT_PRESTASHOP_PRODUCT_FIELDS,
  order: DEFAULT_PRESTASHOP_ORDER_FIELDS
}

export function normalizePrestashopFieldsConfig(raw: any): Required<PrestashopToolFieldsConfig> {
  if (!raw || typeof raw !== 'object') return DEFAULT_PRESTASHOP_TOOL_FIELDS
  if (raw.product || raw.order) {
    return {
      product: { ...DEFAULT_PRESTASHOP_PRODUCT_FIELDS, ...(raw.product || {}) },
      order: { ...DEFAULT_PRESTASHOP_ORDER_FIELDS, ...(raw.order || {}) }
    }
  }
  return {
    product: { ...DEFAULT_PRESTASHOP_PRODUCT_FIELDS, ...raw },
    order: DEFAULT_PRESTASHOP_ORDER_FIELDS
  }
}

function multilang(value: any): string {
  if (Array.isArray(value)) return value[0]?.value ?? ''
  return value ?? ''
}

function formatMoney(value: any): string {
  const n = Number(value)
  return Number.isFinite(n) ? `$${n.toFixed(2)}` : String(value ?? '')
}

function toBase64(value: string): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(value).toString('base64')
  return btoa(value)
}

async function psFetch(creds: PrestashopCredentials, path: string, params: Record<string, string> = {}): Promise<any> {
  const base = creds.baseUrl.trim().replace(/\/+$/, '')
  const url = new URL(`${base}/api/${path}`)
  url.searchParams.set('output_format', 'JSON')
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))

  const res = await fetch(url.toString(), {
    headers: { Authorization: 'Basic ' + toBase64(`${creds.apiKey}:`) }
  })

  if (!res.ok) {
    let msg = `La tienda respondió con error ${res.status}.`
    if (res.status === 401) msg = 'La clave API de PrestaShop no es válida o no tiene permisos.'
    try {
      const body = await res.json()
      if (body?.errors?.[0]?.message) msg = body.errors[0].message
    } catch {}
    throw new Error(msg)
  }
  return res.json()
}

export async function testPrestashopConnection(creds: PrestashopCredentials): Promise<{ ok: boolean; error?: string }> {
  try {
    const data = await psFetch(creds, '')
    if (!Array.isArray(data)) throw new Error('Respuesta inesperada de la tienda.')
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err.message || 'No se pudo conectar con la tienda.' }
  }
}

async function resolveOrderStatusName(creds: PrestashopCredentials, stateId: string): Promise<string> {
  if (!stateId) return 'Desconocido'
  try {
    const data = await psFetch(creds, `order_states/${stateId}`)
    return multilang(data?.order_state?.name) || 'Desconocido'
  } catch {
    return 'Desconocido'
  }
}

export async function findPrestashopOrder(creds: PrestashopCredentials, lookup: string): Promise<PrestashopOrderSummary | null> {
  const clean = lookup.trim()
  if (!clean) return null

  let orderId: number | null = null
  const byReference = await psFetch(creds, 'orders', {
    'filter[reference]': clean,
    display: '[id,reference,current_state,total_paid,date_add]'
  })
  const refMatch = byReference?.orders?.[0]
  if (refMatch) {
    orderId = refMatch.id
  } else if (/^\d+$/.test(clean)) {
    orderId = Number(clean)
  }
  if (!orderId) return null

  const data = await psFetch(creds, `orders/${orderId}`)
  const order = data?.order
  if (!order) return null

  const statusName = await resolveOrderStatusName(creds, order.current_state)
  const rows = order.associations?.order_rows || []
  const items = rows
    .map((r: any) => `${r.product_quantity}x ${r.product_name}`)
    .join(', ') || 'Sin artículos'

  return {
    id: order.id,
    reference: order.reference,
    status: statusName,
    total: formatMoney(order.total_paid),
    date: (order.date_add || '').split(' ')[0] || '',
    items,
    payment: order.payment || '',
    shipping: formatMoney(order.total_shipping),
    discount: formatMoney(order.total_discounts),
    note: (order.note || '').trim()
  }
}

async function fetchStockByProductIds(creds: PrestashopCredentials, ids: number[]): Promise<Map<number, number>> {
  const stockByProductId = new Map<number, number>()
  if (ids.length === 0) return stockByProductId
  const data = await psFetch(creds, 'stock_availables', {
    'filter[id_product]': `[${ids.join('|')}]`,
    display: '[id_product,quantity]'
  })
  const rows: any[] = data?.stock_availables || []
  for (const row of rows) {
    const productId = Number(row.id_product)
    const qty = Number(row.quantity) || 0
    stockByProductId.set(productId, (stockByProductId.get(productId) || 0) + qty)
  }
  return stockByProductId
}

const SHORT_LINK_SLUG_ALPHABET = 'abcdefghijkmnpqrstuvwxyzACDEFGHJKLMNPQRSTUVWXY123456789'
function randomSlug(length = 7): string {
  let slug = ''
  for (let i = 0; i < length; i++) slug += SHORT_LINK_SLUG_ALPHABET[Math.floor(Math.random() * SHORT_LINK_SLUG_ALPHABET.length)]
  return slug
}
async function shortenUrl(longUrl: string): Promise<string> {
  try {
    const { supabaseAdmin } = await import('@/lib/supabaseAdmin')
    const { APP_BASE_URL } = await import('@/lib/appConfig')

    for (let attempt = 0; attempt < 3; attempt++) {
      const slug = randomSlug()
      const { error } = await supabaseAdmin.from('short_links').insert({ slug, target_url: longUrl })
      if (!error) return `${APP_BASE_URL}/s/${slug}`
      if (!String(error.message || '').includes('duplicate')) break
    }
    return longUrl
  } catch {
    return longUrl
  }
}

const SPANISH_STOPWORDS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'unos', 'unas', 'y', 'o', 'para', 'con', 'en', 'que', 'tienen', 'tiene', 'hay'])
function significantWords(term: string): string[] {
  return term.trim().toLowerCase().split(/\s+/).filter(w => (w.length >= 3 || /\d/.test(w)) && !SPANISH_STOPWORDS.has(w))
}

async function searchProductIds(creds: PrestashopCredentials, nameFilter: string, limit: number): Promise<number[]> {

  const list = await psFetch(creds, 'products', {
    'filter[name]': nameFilter,
    display: '[id]',
    limit: String(limit)
  })
  return (list?.products || []).map((p: any) => p.id)
}

async function fetchProductSummaries(
  creds: PrestashopCredentials,
  ids: number[],
  stockByProductId: Map<number, number>,
  fieldsConfig: PrestashopProductFieldsConfig
): Promise<PrestashopProductSummary[]> {
  const products = await Promise.all(ids.map(async (id) => {

    const data = await psFetch(creds, `products/${id}`, { display: 'full' })
    const p = data?.products?.[0]
    if (!p) return null

    let link = `${creds.baseUrl.trim().replace(/\/+$/, '')}/index.php?controller=product&id_product=${p.id}`

    if (fieldsConfig.link && fieldsConfig.shortenLink) link = await shortenUrl(link)
    const summary: PrestashopProductSummary = {
      id: p.id,
      name: multilang(p.name),
      price: formatMoney(p.price),
      stock: Math.max(0, stockByProductId.get(p.id) ?? 0),
      reference: p.reference || '',
      description: multilang(p.description_short).replace(/<[^>]+>/g, '').trim(),
      manufacturer: p.manufacturer_name || '',
      weight: p.weight && Number(p.weight) > 0 ? `${Number(p.weight)} kg` : '',
      condition: p.condition === 'new' ? 'Nuevo' : p.condition === 'used' ? 'Usado' : p.condition === 'refurbished' ? 'Reacondicionado' : '',
      availableForOrder: p.available_for_order === '1' || p.available_for_order === 1,
      link
    }
    return summary
  }))
  return products.filter((p): p is PrestashopProductSummary => p !== null)
}

export interface PrestashopProductSearchResult {
  products: PrestashopProductSummary[]

  approximate: boolean
}

export async function findPrestashopProducts(
  creds: PrestashopCredentials,
  term: string,
  limit = 5,
  fieldsConfig: PrestashopProductFieldsConfig = DEFAULT_PRESTASHOP_PRODUCT_FIELDS
): Promise<PrestashopProductSearchResult> {
  const clean = term.trim()
  if (!clean) return { products: [], approximate: false }

  let ids = await searchProductIds(creds, `%[${clean}]%`, limit)
  let approximate = false

  if (ids.length === 0) {
    const words = significantWords(clean)
    if (words.length > 1) {

      const PER_WORD_FALLBACK_LIMIT = 1000
      const perWordResults = await Promise.all(words.map(w => searchProductIds(creds, `%[${w}]%`, PER_WORD_FALLBACK_LIMIT)))
      const matchCount = new Map<number, number>()
      const firstSeenOrder: number[] = []
      perWordResults.forEach(wordIds => {
        wordIds.forEach(id => {
          if (!matchCount.has(id)) firstSeenOrder.push(id)
          matchCount.set(id, (matchCount.get(id) || 0) + 1)
        })
      })
      const ranked = [...firstSeenOrder].sort((a, b) => (matchCount.get(b) || 0) - (matchCount.get(a) || 0))
      ids = ranked.slice(0, limit)
      approximate = ids.length > 0
    }
  }
  if (ids.length === 0) return { products: [], approximate: false }

  const stockByProductId = fieldsConfig.stock !== false
    ? await fetchStockByProductIds(creds, ids)
    : new Map<number, number>()
  const products = await fetchProductSummaries(creds, ids, stockByProductId, fieldsConfig)
  return { products, approximate }
}

const BEST_SELLERS_SAMPLE_SIZE = 500
async function fetchRecentOrderDetailLines(creds: PrestashopCredentials): Promise<{ productId: number; quantity: number }[]> {
  const data = await psFetch(creds, 'order_details', {
    sort: 'id_DESC',
    limit: String(BEST_SELLERS_SAMPLE_SIZE),
    display: '[product_id,product_quantity]'
  })
  const rows: any[] = data?.order_details || []
  return rows
    .map(r => ({ productId: Number(r.product_id), quantity: Number(r.product_quantity) || 0 }))
    .filter(r => r.productId > 0)
}

export async function findBestSellingProducts(
  creds: PrestashopCredentials,
  limit = 5,
  fieldsConfig: PrestashopProductFieldsConfig = DEFAULT_PRESTASHOP_PRODUCT_FIELDS
): Promise<PrestashopProductSearchResult> {
  const lines = await fetchRecentOrderDetailLines(creds)
  const totalsByProductId = new Map<number, number>()
  lines.forEach(l => totalsByProductId.set(l.productId, (totalsByProductId.get(l.productId) || 0) + l.quantity))

  const CANDIDATE_POOL_SIZE = Math.max(limit * 4, 20)
  const rankedIds = Array.from(totalsByProductId.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, CANDIDATE_POOL_SIZE)
    .map(([id]) => id)
  if (rankedIds.length === 0) return { products: [], approximate: false }

  const stockByProductId = fieldsConfig.stock !== false
    ? await fetchStockByProductIds(creds, rankedIds)
    : new Map<number, number>()
  const allProducts = await fetchProductSummaries(creds, rankedIds, stockByProductId, fieldsConfig)
  return { products: allProducts.slice(0, limit), approximate: false }
}

const NON_MERCHANDISE_CATEGORY_IDS = new Set([1, 2])
export async function findPrestashopCategories(creds: PrestashopCredentials, limit = 60): Promise<string[]> {
  const data = await psFetch(creds, 'categories', {
    'filter[active]': '1',
    display: '[id,name]',
    limit: String(limit + NON_MERCHANDISE_CATEGORY_IDS.size)
  })
  const rows: any[] = data?.categories || []
  const names = rows
    .filter(c => !NON_MERCHANDISE_CATEGORY_IDS.has(Number(c.id)))
    .map(c => multilang(c.name))
    .filter(Boolean)
  return Array.from(new Set(names)).slice(0, limit)
}

export const PRESTASHOP_TOOL_DEFINITIONS = [
  {
    name: 'buscar_pedido_prestashop',
    description: 'Busca un pedido en la tienda PrestaShop por su número o referencia. Úsala cuando el cliente pregunte por el estado, total o contenido de un pedido específico.',
    input_schema: {
      type: 'object',
      properties: {
        referencia: { type: 'string', description: 'Número o referencia del pedido que dio el cliente (ej. "RITJXVKVA" o "1045").' }
      },
      required: ['referencia']
    }
  },
  {
    name: 'buscar_producto_prestashop',

    description: 'Busca productos en el catálogo de la tienda PrestaShop por nombre o palabra clave. Úsala cuando el cliente pregunte por precio, existencias, disponibilidad, o cualquier característica de un producto puntual (talla, medida, tamaño, material, color, contenido, etc.) — nunca respondas "no tengo información" sobre un producto sin buscarlo primero aquí.',
    input_schema: {
      type: 'object',
      properties: {
        termino: { type: 'string', description: 'Nombre o palabra clave del producto que busca el cliente.' }
      },
      required: ['termino']
    }
  }
]

export const PRESTASHOP_BESTSELLERS_TOOL_DEFINITION = {
  name: 'productos_mas_vendidos_prestashop',
  description: 'Consulta cuáles son los productos más vendidos recientemente en la tienda PrestaShop. Úsala cuando el cliente pregunte qué es lo más popular, lo que más se vende, o pida una recomendación general sin especificar un producto en concreto.',
  input_schema: {
    type: 'object',
    properties: {
      limite: { type: 'number', description: 'Cuántos productos mostrar como máximo (por defecto 5).' }
    },
    required: []
  }
}

export const PRESTASHOP_CATEGORIES_TOOL_DEFINITION = {
  name: 'categorias_prestashop',
  description: 'Consulta las categorías de productos que maneja la tienda PrestaShop. Úsala cuando el cliente pregunte qué tipo de productos venden, qué categorías hay, o para orientarlo antes de buscar un producto específico.',
  input_schema: {
    type: 'object',
    properties: {},
    required: []
  }
}

function formatOrderForModel(order: PrestashopOrderSummary, fieldsConfig: PrestashopOrderFieldsConfig): string {
  const parts: string[] = [`Pedido ${order.reference} (#${order.id})`]
  if (fieldsConfig.status !== false) parts.push(`Estado: ${order.status}`)
  if (fieldsConfig.total !== false) parts.push(`Total: ${order.total}`)
  if (fieldsConfig.shipping && order.shipping) parts.push(`Envío: ${order.shipping}`)
  if (fieldsConfig.discount && order.discount && order.discount !== '$0.00') parts.push(`Descuento: ${order.discount}`)
  if (fieldsConfig.payment && order.payment) parts.push(`Pago: ${order.payment}`)
  if (fieldsConfig.date !== false) parts.push(`Fecha: ${order.date}`)
  if (fieldsConfig.items !== false) parts.push(`Artículos: ${order.items}`)
  const note = fieldsConfig.note && order.note ? `\n  Nota: ${order.note}` : ''
  return parts.join('. ') + '.' + note
}

function formatProductsForModel(result: PrestashopProductSearchResult, fieldsConfig: PrestashopProductFieldsConfig): string {
  const lines = result.products.map(p => {
    const parts: string[] = [p.name]
    if (fieldsConfig.price !== false && p.price) parts.push(p.price)
    if (fieldsConfig.stock !== false) parts.push(p.stock > 0 ? `${p.stock} en stock` : 'sin stock')
    if (fieldsConfig.reference && p.reference) parts.push(`ref. ${p.reference}`)
    if (fieldsConfig.manufacturer && p.manufacturer) parts.push(`marca ${p.manufacturer}`)
    if (fieldsConfig.weight && p.weight) parts.push(p.weight)
    if (fieldsConfig.condition && p.condition) parts.push(p.condition)
    if (fieldsConfig.availableForOrder) parts.push(p.availableForOrder ? 'disponible para pedido' : 'no disponible para pedido')
    const head = parts.join(' — ')
    const desc = fieldsConfig.description !== false && p.description ? `\n  ${p.description}` : ''
    const linkLine = fieldsConfig.link && p.link ? `\n  Enlace: ${p.link}` : ''
    return `${head}${desc}${linkLine}`
  })
  const prefix = result.approximate
    ? 'No se encontró una coincidencia exacta, pero estos productos tienen nombres parecidos:\n'
    : ''
  return prefix + lines.join('\n')
}

export async function executePrestashopTool(
  creds: PrestashopCredentials,
  name: string,
  input: Record<string, any>,
  fieldsConfig?: PrestashopToolFieldsConfig | PrestashopProductFieldsConfig
): Promise<string> {
  const normalized = normalizePrestashopFieldsConfig(fieldsConfig)
  try {
    if (name === 'buscar_pedido_prestashop') {
      const referencia = String(input?.referencia || '').trim()
      if (!referencia) return 'No se proporcionó un número o referencia de pedido válido.'
      const order = await findPrestashopOrder(creds, referencia)
      if (!order) return `No se encontró ningún pedido con la referencia "${referencia}". Pide al cliente que confirme el número.`
      return formatOrderForModel(order, normalized.order)
    }
    if (name === 'buscar_producto_prestashop') {
      const termino = String(input?.termino || '').trim()
      if (!termino) return 'No se proporcionó un término de búsqueda válido.'
      const result = await findPrestashopProducts(creds, termino, 5, normalized.product)
      if (result.products.length === 0) return `No se encontraron productos que coincidan con "${termino}", ni siquiera con nombres parecidos.`
      return formatProductsForModel(result, normalized.product)
    }
    if (name === 'productos_mas_vendidos_prestashop') {
      const limite = Number(input?.limite) > 0 ? Math.min(Math.round(Number(input.limite)), 10) : 5
      const result = await findBestSellingProducts(creds, limite, normalized.product)
      if (result.products.length === 0) return 'No se pudo determinar los productos más vendidos (sin historial de ventas reciente).'
      return 'Productos más vendidos recientemente:\n' + formatProductsForModel(result, normalized.product)
    }
    if (name === 'categorias_prestashop') {
      const categories = await findPrestashopCategories(creds)
      if (categories.length === 0) return 'No se encontraron categorías configuradas en la tienda.'
      return 'Categorías disponibles:\n' + categories.map(c => `- ${c}`).join('\n')
    }
    return `Herramienta desconocida: ${name}.`
  } catch (err: any) {
    return `Error al consultar la tienda: ${err.message || 'error desconocido'}.`
  }
}
