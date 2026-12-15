import { recalcPercentLines } from '@/lib/quoterTools'

export const AUDIT_STATUSES = [
  'pendiente', 'en_proceso', 'auditada', 'producto_faltante', 'esperando_aprobacion',
  'correccion_solicitada', 'esperando_informacion', 'lista_para_revision', 'revision_enviada',
  'resuelta', 'descartada', 'bloqueada'
] as const
export type AuditStatus = typeof AUDIT_STATUSES[number]

export const SAVABLE_STATUSES: AuditStatus[] = [
  'auditada', 'producto_faltante', 'esperando_aprobacion', 'correccion_solicitada', 'esperando_informacion',
  'lista_para_revision', 'revision_enviada', 'descartada', 'bloqueada', 'pendiente'
]

export const WORK_STATUSES: AuditStatus[] = ['pendiente', 'correccion_solicitada']

export const LOCK_MINUTES = 20

export const MAX_ATTEMPTS = 5

export const normalizeText = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100

const STOPWORDS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'unos', 'unas', 'con', 'para', 'por', 'y', 'o', 'en', 'a', 'al'])

function stem(w: string): string {
  if (w.length > 4 && w.endsWith('ces')) return `${w.slice(0, -3)}z`
  if (w.length > 4 && /[rlndj]es$/.test(w)) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('s')) return w.slice(0, -1)
  return w
}

export function searchTokens(q: string): string[] {
  return Array.from(new Set(normalizeText(q).split(' ').filter(w => w.length >= 2 && !STOPWORDS.has(w)).map(stem)))
}

function fieldWords(v: unknown): string[] {
  const text = Array.isArray(v) ? v.join(' ') : String(v ?? '')
  return normalizeText(text).split(' ').filter(Boolean).map(stem)
}

const hasToken = (words: string[], t: string) => words.some(w => w === t || (t.length >= 4 && w.startsWith(t)) || (w.length >= 4 && t.startsWith(w)))

export type CatalogSearchHit = { item: any; score: number; matched: string[] }

export function searchCatalogItems(items: any[], query: string, opts: { categoria?: string; limite?: number } = {}): CatalogSearchHit[] {
  const tokens = searchTokens(query)
  const phrase = normalizeText(query)
  const cat = normalizeText(opts.categoria || '')
  const limite = Math.min(Math.max(Number(opts.limite) || 15, 1), 50)
  const hits: CatalogSearchHit[] = []
  for (const item of items || []) {
    if (cat && !normalizeText(item?.category).includes(cat)) continue
    const name = fieldWords(item?.name)
    const syn = fieldWords(item?.synonyms)
    const category = fieldWords(item?.category)
    const other = fieldWords([item?.description, item?.hints, item?.material, Array.isArray(item?.features) ? item.features.join(' ') : item?.features].filter(Boolean).join(' '))
    let score = 0
    const matched: string[] = []
    if (phrase && normalizeText(item?.name).includes(phrase)) { score += 10; matched.push('nombre completo') }
    if (phrase && (Array.isArray(item?.synonyms) ? item.synonyms : []).some((s: any) => normalizeText(s) === phrase)) { score += 10; matched.push('sinónimo') }
    for (const t of tokens) {
      if (hasToken(name, t)) { score += 4; matched.push(`nombre:${t}`) }
      else if (hasToken(syn, t)) { score += 4; matched.push(`sinónimo:${t}`) }
      else if (hasToken(category, t)) { score += 2; matched.push(`categoría:${t}`) }
      else if (hasToken(other, t)) { score += 1; matched.push(`descripción:${t}`) }
    }
    if (!tokens.length && !phrase) score = cat ? 1 : 0
    if (score > 0) hits.push({ item, score, matched })
  }
  return hits.sort((a, b) => b.score - a.score || String(a.item?.name).localeCompare(String(b.item?.name))).slice(0, limite)
}

export function catalogItemPhotos(item: any): string[] {
  const urls = [
    ...(Array.isArray(item?.imageUrls) ? item.imageUrls : []),
    ...(Array.isArray(item?.recognitionImageUrls) ? item.recognitionImageUrls : []),
    item?.markerImage?.originalUrl
  ].filter((u: any) => typeof u === 'string' && /^https?:\/\//i.test(u))
  return Array.from(new Set(urls))
}

export type DraftChange = {
  operacion?: string
  producto_id?: string
  nombre_linea?: string
  cantidad?: number
}

export type DraftChangeResult =
  | { ok: true; items: any[]; total: number; notFound: string[]; applied: string[]; warnings: string[] }
  | { ok: false; errors: string[] }

export function applyDraftChanges(
  draft: { items?: any[]; not_found?: any[] },
  changes: DraftChange[],
  catalog: any[],
  notFoundOps: { quitar?: string[]; marcar?: string[] } = {}
): DraftChangeResult {
  const items: any[] = (Array.isArray(draft?.items) ? draft.items : []).map(it => ({ ...it }))
  let notFound: string[] = (Array.isArray(draft?.not_found) ? draft.not_found : []).map((n: any) => String(n || '').trim()).filter(Boolean)
  const errors: string[] = []
  const applied: string[] = []
  const warnings: string[] = []
  const byId = new Map((catalog || []).filter(i => i?.id).map(i => [String(i.id), i]))
  const findLine = (name: string) => items.findIndex(it => normalizeText(it?.name) === normalizeText(name))

  ;(changes || []).forEach((c, i) => {
    const n = i + 1
    const op = normalizeText(c?.operacion)
    const catalogItem = c?.producto_id ? byId.get(String(c.producto_id).trim()) : null
    if (c?.producto_id && !catalogItem) { errors.push(`Cambio ${n}: no existe el producto_id "${c.producto_id}" en el catálogo (búscalo con buscar_productos_catalogo).`); return }
    const lineName = catalogItem ? String(catalogItem.name).trim() : String(c?.nombre_linea || '').trim()
    const qty = Number(c?.cantidad)
    if (!['agregar', 'modificar', 'eliminar'].includes(op)) { errors.push(`Cambio ${n}: operacion debe ser agregar, modificar o eliminar.`); return }
    if (!lineName) { errors.push(`Cambio ${n}: falta producto_id (o nombre_linea para un cargo manual que ya está en la cotización).`); return }
    const idx = findLine(lineName)
    if (op === 'agregar') {
      if (!catalogItem) { errors.push(`Cambio ${n}: para agregar se necesita el producto_id del catálogo (no se aceptan precios inventados).`); return }
      if (!Number.isFinite(qty) || qty <= 0) { errors.push(`Cambio ${n}: cantidad debe ser mayor a 0.`); return }
      const price = Number(catalogItem.price)
      if (!Number.isFinite(price) || price < 0) { errors.push(`Cambio ${n}: "${catalogItem.name}" no tiene precio válido en el catálogo.`); return }
      if (idx >= 0) {
        const q = (Number(items[idx].quantity) || 0) + qty
        const unitPrice = Number(items[idx].unitPrice)
        items[idx] = { ...items[idx], quantity: q, subtotal: round2(unitPrice * q) }
        if (round2(unitPrice) !== round2(price)) warnings.push(`"${lineName}" ya estaba a ${unitPrice} por unidad (el catálogo dice ${price}); se respetó el precio de la cotización.`)
        applied.push(`agregar ${qty} a "${lineName}" (ahora ${q})`)
      } else {
        items.push({ name: lineName, quantity: qty, ...(catalogItem.unit ? { unit: String(catalogItem.unit).trim() } : {}), unitPrice: price, subtotal: round2(price * qty) })
        applied.push(`agregar "${lineName}" × ${qty} a ${price}`)
      }
      return
    }
    if (idx < 0) { errors.push(`Cambio ${n}: "${lineName}" no está en la cotización.`); return }
    if (op === 'eliminar') {
      items.splice(idx, 1)
      applied.push(`eliminar "${lineName}"`)
      return
    }
    if (!Number.isFinite(qty) || qty <= 0) { errors.push(`Cambio ${n}: cantidad debe ser mayor a 0 (para quitarlo usa eliminar).`); return }
    const unitPrice = Number(items[idx].unitPrice)
    items[idx] = { ...items[idx], quantity: qty, subtotal: round2(unitPrice * qty) }
    applied.push(`modificar "${lineName}" a ${qty}`)
  })

  for (const q of notFoundOps.quitar || []) {
    const t = normalizeText(q)
    if (!t) continue
    const before = notFound.length
    notFound = notFound.filter(x => normalizeText(x) !== t)
    if (notFound.length === before) errors.push(`"${q}" no está en "sin cotizar" de esta cotización.`)
    else applied.push(`quitar de sin cotizar "${q}"`)
  }
  for (const m of notFoundOps.marcar || []) {
    const v = String(m || '').trim().slice(0, 200)
    if (!v) continue
    if (!notFound.some(x => normalizeText(x) === normalizeText(v))) { notFound.push(v); applied.push(`marcar sin cotizar "${v}"`) }
  }

  if (errors.length) return { ok: false, errors }
  if (!applied.length) return { ok: false, errors: ['No hay ningún cambio que aplicar.'] }

  const recalculated = recalcPercentLines(items, catalog)
  return { ok: true, items: recalculated.items, total: recalculated.total, notFound, applied, warnings }
}

export type AuditSignals = {
  quoteStatus: string
  quoteVersion: number
  lastClientMessageAt: string | null
  lastProposalChangeAt: string | null
  correctionRequested: boolean
  nowMs: number
}

export type AuditTransition = { status: AuditStatus; reason: string; resetAttempts?: boolean; releaseLock?: boolean } | null

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) || 0 : 0)

export function auditTransition(row: any, s: AuditSignals): AuditTransition {
  const status = String(row?.status || 'pendiente') as AuditStatus
  if (s.quoteStatus === 'sent') return status === 'resuelta' ? null : { status: 'resuelta', reason: 'la cotización ya se le mandó al cliente', releaseLock: true }
  if (s.quoteStatus !== 'draft') return status === 'descartada' ? null : { status: 'descartada', reason: `la cotización ya no es borrador (${s.quoteStatus})`, releaseLock: true }

  const lockActive = !!row?.locked_until && ms(row.locked_until) > s.nowMs
  if (status === 'en_proceso') {
    if (lockActive) return null
    if ((Number(row?.attempts) || 0) >= MAX_ATTEMPTS) return { status: 'bloqueada', reason: `se reservó ${row.attempts} veces sin que se guardara un resultado`, releaseLock: true }
    return null
  }

  const versionChanged = (Number(s.quoteVersion) || 1) > (Number(row?.audited_quote_version) || 0)
  const neverAudited = !row?.last_audited_at
  const clientWrote = ms(s.lastClientMessageAt) > Math.max(ms(row?.audited_client_message_at), 0) && !!s.lastClientMessageAt && !neverAudited
  const proposalChanged = ms(s.lastProposalChangeAt) > ms(row?.last_audited_at) && !neverAudited

  if (status === 'resuelta') return { status: 'pendiente', reason: 'la cotización volvió a ser borrador', resetAttempts: true }
  if (status === 'descartada') return versionChanged && !neverAudited ? { status: 'pendiente', reason: 'la cotización cambió después de descartarla', resetAttempts: true } : null
  if (WORK_STATUSES.includes(status)) {
    if (status === 'pendiente' && s.correctionRequested && !neverAudited) return { status: 'correccion_solicitada', reason: 'un asesor pidió una corrección' }
    return null
  }
  if (neverAudited) return { status: 'pendiente', reason: 'nunca se ha auditado', resetAttempts: true }
  if (!(versionChanged || clientWrote || proposalChanged)) return null
  const why = [versionChanged ? 'la cotización cambió' : '', clientWrote ? 'el cliente escribió' : '', proposalChanged ? 'cambió una propuesta de producto' : ''].filter(Boolean).join(', ')
  return { status: s.correctionRequested ? 'correccion_solicitada' : 'pendiente', reason: why, resetAttempts: true }
}

export function auditPriority(row: any, todayIso: string): [number, number] {
  const today = Date.parse(`${todayIso}T00:00:00Z`)
  const ev = row?.event_date ? Date.parse(`${String(row.event_date).slice(0, 10)}T00:00:00Z`) : NaN
  const updated = ms(row?.quote_updated_at) || ms(row?.created_at)
  if (row?.status === 'correccion_solicitada') return [0, Number.isFinite(ev) && ev >= today ? ev : -updated]
  if (Number.isFinite(ev) && ev >= today) return [1, ev]
  if (!Number.isFinite(ev)) return [2, -updated]
  return [3, -ev]
}

export function sortByAuditPriority<T>(rows: T[], todayIso: string): T[] {
  return [...rows].sort((a, b) => {
    const pa = auditPriority(a, todayIso)
    const pb = auditPriority(b, todayIso)
    return pa[0] - pb[0] || pa[1] - pb[1]
  })
}

export const AUDIT_PROFILE_TOOLS = new Set([

  'obtener_cotizaciones_para_auditar',
  'obtener_contexto_completo_cotizacion',
  'guardar_resultado_auditoria',
  'buscar_productos_catalogo',
  'modificar_borrador_directo',
  'ver_historial_revisiones',

  'buscar_conversaciones',
  'ver_conversacion',
  'listar_contactos',
  'ver_pendientes',
  'ver_catalogo_cotizador',
  'ver_cotizacion_pendiente',
  'ver_cotizaciones_enviadas',
  'ver_propuestas_producto',

  'enviar_producto_a_aprobacion',
  'corregir_propuesta_producto',
  'reenviar_producto_a_aprobacion',
  'mandar_cotizacion_a_revision'
])

export const AUDIT_PROFILE = 'auditoria'

export const USAGE_TYPES = ['reutilizable', 'desechable'] as const
export type UsageType = typeof USAGE_TYPES[number]
export function normalizeUsageType(v: unknown): UsageType | null {
  const t = normalizeText(v)
  if (/^reutiliz|^reusable|^renta/.test(t)) return 'reutilizable'
  if (/^desechab|^consumible|^un solo uso|^de un uso/.test(t)) return 'desechable'
  return null
}

export function sendButtonDecision(o: { currentVersion: number | null; buttonVersion: number | null; allowedVersions?: (number | null | undefined)[]; blockers: string[] }):
  | { ok: true }
  | { ok: false; reason: 'incompleta' | 'version'; detail: string } {
  if (o.blockers.length) return { ok: false, reason: 'incompleta', detail: o.blockers.join(', ') }
  if (o.buttonVersion && o.currentVersion && o.currentVersion !== o.buttonVersion && !(o.allowedVersions || []).includes(o.currentVersion)) {
    return { ok: false, reason: 'version', detail: `el asesor vio la versión ${o.buttonVersion} y la actual es ${o.currentVersion}` }
  }
  return { ok: true }
}

export function parseVersionPart(part: string | undefined): number | null {
  return part && /^v\d+$/.test(part) ? Number(part.slice(1)) : null
}
