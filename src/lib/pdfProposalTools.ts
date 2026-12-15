import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import type { AIToolDefinition, AIToolExecutor } from '@/lib/aiProviders'

export interface PdfProposalField {
  key: string
  label: string
}

export interface PdfProposalSettings {
  enabled?: boolean
  title?: string
  introText?: string
  closingText?: string
  fields?: PdfProposalField[]

  logoUrl?: string

  businessAddress?: string
  businessPhone?: string

  clausesText?: string

  bankInfoText?: string

  saveFormalEnabled?: boolean
  emailFormalEnabled?: boolean
}

export function isPdfProposalEnabled(settings: PdfProposalSettings | undefined | null): boolean {
  return settings?.enabled === true && Array.isArray(settings.fields) && settings.fields.length > 0
}

const PAGE_WIDTH = 612
const PAGE_HEIGHT = 792
const MARGIN = 56

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (current && font.widthOfTextAtSize(candidate, size) > maxWidth) {
      lines.push(current)
      current = word
    } else {
      current = candidate
    }
  }
  if (current) lines.push(current)
  return lines
}

const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

function formatFormalDateEs(d: Date): string {
  return `${d.getDate()} DE ${MESES_ES[d.getMonth()].toUpperCase()} ${d.getFullYear()}`
}

export interface PdfProposalItem {
  description: string

  quantity?: string
  unitPrice?: string
  amount: number

  option?: string
}

export function parseProposalNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const raw = String(value ?? '').replace(/\s/g, '')
  const match = raw.match(/-?\d[\d.,]*/)
  if (!match) return null
  let t = match[0].replace(/[.,]$/, '')
  if (t.includes(',') && t.includes('.')) {

    t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')
  } else if (t.includes(',')) {
    t = /^-?\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.')
  } else if ((t.match(/\./g) || []).length > 1) {
    t = t.replace(/\./g, '')
  }
  const n = parseFloat(t)
  return Number.isFinite(n) ? n : null
}

export function proposalLineAmount(it: { amount?: unknown; quantity?: unknown; unitPrice?: unknown }): number | null {
  const amount = parseProposalNumber(it.amount)
  if (amount !== null && amount > 0) return Math.round(amount * 100) / 100
  const qty = parseProposalNumber(it.quantity)
  const unit = parseProposalNumber(it.unitPrice)
  if (qty !== null && unit !== null && qty > 0 && unit > 0) return Math.round(qty * unit * 100) / 100
  return null
}

export function normalizeProposalItems(raw: any[] | null | undefined): PdfProposalItem[] {
  return (Array.isArray(raw) ? raw : [])
    .map(it => {
      const quantity = it?.quantity != null ? String(it.quantity).trim() : ''
      const unitPrice = it?.unitPrice != null ? String(it.unitPrice).trim() : ''
      return {
        description: String(it?.description ?? '').trim(),
        quantity: quantity || undefined,
        unitPrice: unitPrice || undefined,
        amount: proposalLineAmount(it) ?? 0,
        option: it?.option ? String(it.option).trim() || undefined : undefined
      }
    })
    .filter(it => it.description && (it.amount > 0 || !!it.quantity || !!it.unitPrice))
}

export interface ProposalOptionTotal { option: string; total: number }

export function summarizeProposalTotals(items: PdfProposalItem[]): { options: ProposalOptionTotal[]; total: number | null } {
  const names: string[] = []
  for (const it of items) {
    const name = it.option?.trim()
    if (name && !names.includes(name)) names.push(name)
  }
  const common = items.filter(it => !it.option?.trim()).reduce((sum, it) => sum + it.amount, 0)
  if (names.length < 2) return { options: [], total: items.reduce((sum, it) => sum + it.amount, 0) }
  return {
    options: names.map(name => ({ option: name, total: common + items.filter(it => it.option?.trim() === name).reduce((sum, it) => sum + it.amount, 0) })),
    total: null
  }
}

export async function generateProposalPdfBytes(opts: {
  settings: PdfProposalSettings
  businessName: string

  values: Record<string, string>

  items?: PdfProposalItem[]

  recipientName?: string

  date?: Date
}): Promise<Uint8Array> {
  const { settings, businessName, values, items, recipientName, date } = opts
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold)
  const maxWidth = PAGE_WIDTH - MARGIN * 2

  let page: PDFPage = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])
  let y = PAGE_HEIGHT - MARGIN

  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN) {
      page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])
      y = PAGE_HEIGHT - MARGIN
    }
  }

  const drawParagraph = (text: string, f: PDFFont, size: number, color = rgb(0.16, 0.16, 0.16), lineGap = 5) => {
    const trimmed = text.trim()
    if (!trimmed) return
    for (const line of wrapText(trimmed, f, size, maxWidth)) {
      ensureSpace(size + lineGap)
      page.drawText(line, { x: MARGIN, y, size, font: f, color })
      y -= size + lineGap
    }
  }

  const drawDivider = () => {
    ensureSpace(20)
    page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_WIDTH - MARGIN, y }, thickness: 1, color: rgb(0.87, 0.87, 0.87) })
    y -= 20
  }

  const drawCenteredParagraph = (text: string, f: PDFFont, size: number, color = rgb(0.16, 0.16, 0.16), lineGap = 5) => {
    const trimmed = text.trim()
    if (!trimmed) return
    for (const line of wrapText(trimmed, f, size, maxWidth)) {
      ensureSpace(size + lineGap)
      const lineWidth = f.widthOfTextAtSize(line, size)
      page.drawText(line, { x: MARGIN + (maxWidth - lineWidth) / 2, y, size, font: f, color })
      y -= size + lineGap
    }
  }

  if (settings.logoUrl?.trim()) {
    try {
      const logoRes = await fetch(settings.logoUrl.trim())
      if (logoRes.ok) {
        const logoBytes = new Uint8Array(await logoRes.arrayBuffer())
        const contentType = logoRes.headers.get('content-type') || ''
        const logoImage = contentType.includes('png') || settings.logoUrl.toLowerCase().includes('.png')
          ? await doc.embedPng(logoBytes)
          : await doc.embedJpg(logoBytes)
        const maxLogoHeight = 70
        const maxLogoWidth = 190
        const scale = Math.min(maxLogoHeight / logoImage.height, maxLogoWidth / logoImage.width, 1)
        const logoWidth = logoImage.width * scale
        const logoHeight = logoImage.height * scale
        ensureSpace(logoHeight + 10)
        page.drawImage(logoImage, {
          x: MARGIN + (maxWidth - logoWidth) / 2,
          y: y - logoHeight,
          width: logoWidth,
          height: logoHeight
        })
        y -= logoHeight + 10
      }
    } catch {
      // Sin logo esta vez — el resto del documento se genera igual.
    }
  }

  drawCenteredParagraph(businessName || 'Propuesta', boldFont, 11, rgb(0.1, 0.1, 0.1), 4)
  if (settings.businessAddress?.trim()) drawCenteredParagraph(settings.businessAddress, font, 9, rgb(0.4, 0.4, 0.4), 3)
  if (settings.businessPhone?.trim()) drawCenteredParagraph(`Tel. ${settings.businessPhone.trim()}`, font, 9, rgb(0.4, 0.4, 0.4), 3)
  y -= 14
  drawCenteredParagraph(settings.title?.trim() || 'Propuesta de Servicio', boldFont, 18, rgb(0.06, 0.06, 0.06), 6)
  y -= 6
  drawDivider()

  if (recipientName?.trim()) {
    drawParagraph(`A la atención de: ${recipientName.trim()}`, boldFont, 11, rgb(0.1, 0.1, 0.1), 6)
    y -= 8
  }

  if (settings.introText?.trim()) {
    const introWithDate = settings.introText.replace(/\{\{\s*fecha\s*\}\}/gi, formatFormalDateEs(date || new Date()))
    drawParagraph(introWithDate, font, 11, rgb(0.25, 0.25, 0.25), 6)
    y -= 12
  }

  for (const field of settings.fields || []) {
    const value = (values[field.key] || '').trim()
    if (!value) continue
    ensureSpace(34)
    drawParagraph(field.label, boldFont, 9.5, rgb(0.4, 0.4, 0.4), 3)
    drawParagraph(value, font, 12.5, rgb(0.08, 0.08, 0.08), 4)
    y -= 10
  }

  const realItems = normalizeProposalItems(items)
  if (realItems.length > 0) {
    y -= 6
    const tableX = MARGIN
    const tableWidth = maxWidth
    const colConcepto = tableWidth * 0.42
    const colCantidad = tableWidth * 0.15
    const colPrecio = tableWidth * 0.20
    const col2X = tableX + colConcepto
    const col3X = col2X + colCantidad
    const col4X = col3X + colPrecio
    const cellPad = 6
    const rowFontSize = 10
    const rowLineHeight = rowFontSize + 4
    const gridColor = rgb(0.75, 0.75, 0.75)
    const money = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

    const drawRow = (cells: { concepto: string; cantidad: string; precio: string; total: string }, opts: { bold?: boolean; fill?: ReturnType<typeof rgb> } = {}) => {
      const f = opts.bold ? boldFont : font
      const conceptoLines = cells.concepto ? wrapText(cells.concepto, f, rowFontSize, colConcepto - cellPad * 2) : ['']
      const rowHeight = Math.max(1, conceptoLines.length) * rowLineHeight + cellPad * 2
      ensureSpace(rowHeight)
      const rowTop = y
      if (opts.fill) {
        page.drawRectangle({ x: tableX, y: rowTop - rowHeight, width: tableWidth, height: rowHeight, color: opts.fill })
      }
      let lineY = rowTop - cellPad - rowFontSize
      for (const line of conceptoLines) {
        if (line) page.drawText(line, { x: tableX + cellPad, y: lineY, size: rowFontSize, font: f, color: rgb(0.12, 0.12, 0.12) })
        lineY -= rowLineHeight
      }
      const firstLineY = rowTop - cellPad - rowFontSize
      if (cells.cantidad) page.drawText(cells.cantidad, { x: col2X + cellPad, y: firstLineY, size: rowFontSize, font: f, color: rgb(0.12, 0.12, 0.12) })
      if (cells.precio) page.drawText(cells.precio, { x: col3X + cellPad, y: firstLineY, size: rowFontSize, font: f, color: rgb(0.12, 0.12, 0.12) })
      if (cells.total) page.drawText(cells.total, { x: col4X + cellPad, y: firstLineY, size: rowFontSize, font: f, color: rgb(0.12, 0.12, 0.12) })
      page.drawLine({ start: { x: tableX, y: rowTop }, end: { x: tableX + tableWidth, y: rowTop }, thickness: 1, color: gridColor })
      for (const lineX of [tableX, col2X, col3X, col4X, tableX + tableWidth]) {
        page.drawLine({ start: { x: lineX, y: rowTop }, end: { x: lineX, y: rowTop - rowHeight }, thickness: 1, color: gridColor })
      }
      y = rowTop - rowHeight
    }

    drawRow({ concepto: 'CONCEPTO', cantidad: 'CANTIDAD', precio: 'PRECIO UNITARIO', total: 'TOTAL' }, { bold: true, fill: rgb(0.94, 0.94, 0.94) })
    const itemRow = (item: PdfProposalItem) => drawRow({
      concepto: item.description.trim(),
      cantidad: item.quantity?.trim() || '',
      precio: item.unitPrice?.trim() || '',
      total: item.amount > 0 ? money(item.amount) : ''
    })
    const summary = summarizeProposalTotals(realItems)
    if (summary.options.length >= 2) {

      const commonItems = realItems.filter(it => !it.option?.trim())
      for (const item of commonItems) itemRow(item)
      for (const opt of summary.options) {
        drawRow({ concepto: opt.option.toUpperCase(), cantidad: '', precio: '', total: '' }, { bold: true, fill: rgb(0.94, 0.96, 1) })
        for (const item of realItems.filter(it => it.option?.trim() === opt.option)) itemRow(item)
        drawRow({ concepto: `TOTAL ${opt.option.toUpperCase()}${commonItems.length > 0 ? ' (incluye los conceptos comunes de arriba)' : ''}`, cantidad: '', precio: '', total: money(opt.total) }, { bold: true, fill: rgb(0.97, 0.97, 0.97) })
      }
    } else {
      for (const item of realItems) itemRow(item)
      drawRow({ concepto: '', cantidad: '', precio: 'TOTAL', total: money(summary.total || 0) }, { bold: true, fill: rgb(0.97, 0.97, 0.97) })
    }
    page.drawLine({ start: { x: tableX, y }, end: { x: tableX + tableWidth, y }, thickness: 1, color: gridColor })
    y -= 16
  }

  if (settings.closingText?.trim()) {
    y -= 6
    drawDivider()
    drawParagraph(settings.closingText, font, 9, rgb(0.5, 0.5, 0.5), 5)
  }

  if (settings.clausesText?.trim()) {
    y -= 14
    ensureSpace(30)
    drawCenteredParagraph('CLÁUSULAS', boldFont, 12, rgb(0.06, 0.06, 0.06), 6)
    y -= 6
    for (const paragraph of settings.clausesText.split(/\n{2,}/)) {
      drawParagraph(paragraph, font, 9, rgb(0.2, 0.2, 0.2), 4)
      y -= 8
    }
  }

  if (settings.bankInfoText?.trim()) {
    y -= 10
    ensureSpace(20)
    for (const line of settings.bankInfoText.split('\n')) {
      drawCenteredParagraph(line, boldFont, 10, rgb(0.06, 0.06, 0.06), 5)
    }
  }

  y -= 12
  ensureSpace(20)
  const dateStr = new Date().toLocaleDateString('es-MX', { year: 'numeric', month: 'long', day: 'numeric' })
  drawParagraph(`Generado el ${dateStr}`, font, 8, rgb(0.65, 0.65, 0.65))

  return doc.save()
}

const PDF_PROPOSAL_ITEMS_SCHEMA = {
  type: 'array',
  description: 'Los mismos conceptos y precios de la cotización que ya le diste al cliente en el chat (ej. "10 Mesas Redondas — $3,500", "Transportación — $2,000"). Sin esto, el PDF sale sin la tabla de precios. No inventes ningún concepto ni monto — usa solo los que ya calculaste/mencionaste en esta conversación.',
  items: {
    type: 'object',
    properties: {
      description: { type: 'string', description: 'Concepto (ej. "Mesas Redondas", "Transportación", "Incremento por montaje antes de las 8:00 a.m.").' },
      quantity: { type: 'string', description: 'Cantidad, solo si aplica a este concepto (ej. "10"). Déjalo vacío si el concepto no tiene una cantidad propia (ej. transportación).' },
      unitPrice: { type: 'string', description: 'Precio unitario, solo si aplica (ej. "$350"). Déjalo vacío si el concepto no tiene un precio unitario propio.' },
      amount: { type: 'number', description: 'Monto total de este concepto (obligatorio, mayor a 0).' },
      option: { type: 'string', description: 'Varios servicios para el MISMO evento (ej. DJ + meseros + mobiliario) se SUMAN en una sola cotización: en ese caso NO llenes este campo. Llénalo SOLO si el cliente pidió cotizar dos o más paquetes ALTERNATIVOS para elegir uno (ej. DJ Plata u Oro): el nombre de la opción a la que pertenece este concepto (ej. "Opción 1 — DJ Plata"). Cada opción lleva su propio total y nunca se suman. Déjalo vacío en los conceptos que aplican a todas las opciones (ej. transportación) o si es una sola cotización.' }
    },
    required: ['description', 'amount']
  }
}

export const PDF_PROPOSAL_TOOL_NAME = 'mandar_propuesta_pdf'

export const PDF_PROPOSAL_SAVE_TOOL_NAME = 'guardar_propuesta_formal'
export const PDF_PROPOSAL_SEND_EMAIL_TOOL_NAME = 'enviar_propuesta_formal_correo'

export function buildPdfProposalToolDefinitions(settings: PdfProposalSettings): AIToolDefinition[] {
  if (!isPdfProposalEnabled(settings)) return []
  const properties: Record<string, any> = {}
  for (const field of settings.fields || []) {
    properties[field.key] = {
      type: 'string',
      description: `${field.label} — solo si ya lo sabes por esta conversación. Si no lo tienes, no incluyas esta propiedad; nunca inventes un valor.`
    }
  }
  const tools: AIToolDefinition[] = [
    {
      name: PDF_PROPOSAL_TOOL_NAME,
      description: 'Prepara un PDF de propuesta formal con los datos y la cotización que ya se acordaron en esta conversación — lo deja como BORRADOR para que un asesor lo revise y lo mande, nunca lo manda por su cuenta. Úsala ÚNICAMENTE cuando el cliente lo pida explícitamente (ej. "una propuesta formal", "algo por escrito", "mándamelo en PDF") — nunca por tu propia cuenta solo porque ya tengas los datos confirmados; que los datos estén completos no es, por sí solo, motivo para generar el documento. No inventes ningún dato: usa solo lo que el cliente ya dijo en el chat. Después de llamarla, dile al cliente con naturalidad que ya estás preparando su propuesta formal y que en breve se la comparte tu equipo — nunca digas que ya se la mandaste.',
      input_schema: { type: 'object', properties: { ...properties, items: PDF_PROPOSAL_ITEMS_SCHEMA }, required: [] }
    }
  ]
  if (settings.saveFormalEnabled === true) {
    tools.push({
      name: PDF_PROPOSAL_SAVE_TOOL_NAME,
      description: 'Genera la propuesta/cotización formal en PDF con los datos de cliente/evento ya acordados en esta conversación y la GUARDA — no la manda a ningún lado todavía (ni por WhatsApp ni por correo). Úsala ÚNICAMENTE cuando el cliente lo pida explícitamente (ej. "una propuesta formal", "algo por escrito", "mándamelo en PDF/por correo") — nunca por tu propia cuenta solo porque ya tengas los datos confirmados; que los datos estén completos no es, por sí solo, motivo para generar el documento. No inventes ningún dato: usa solo lo que el cliente ya dijo en el chat.',
      input_schema: { type: 'object', properties, required: [] }
    })
  }
  if (settings.emailFormalEnabled === true) {
    tools.push({
      name: PDF_PROPOSAL_SEND_EMAIL_TOOL_NAME,
      description: 'Manda por CORREO ELECTRÓNICO la propuesta/cotización formal que ya se guardó antes en este chat con guardar_propuesta_formal. Solo tiene sentido llamarla DESPUÉS de haber guardado la propuesta — si todavía no se guardó ninguna, primero usa guardar_propuesta_formal. Requiere el correo del cliente; si todavía no lo tienes, pídeselo primero y no llames esta función hasta tenerlo.',
      input_schema: {
        type: 'object',
        properties: {
          email: {
            type: 'string',
            description: 'Correo electrónico del cliente al que se debe enviar la cotización formal ya guardada. Obligatorio — solo llama esta función si el cliente ya te lo dio en el chat.'
          }
        },
        required: ['email']
      }
    })
  }
  return tools
}

export function buildPdfProposalExecutor(opts: {
  settings: PdfProposalSettings

  contactValues: Record<string, any>

  saveDraft: (values: Record<string, string>, items: PdfProposalItem[]) => Promise<void>
  logNote: (content: string) => Promise<void> | void
}): AIToolExecutor {
  return async (name, input) => {
    if (name !== PDF_PROPOSAL_TOOL_NAME) return `Herramienta desconocida: ${name}.`
    const values: Record<string, string> = {}
    for (const field of opts.settings.fields || []) {
      const fromModel = typeof input?.[field.key] === 'string' ? input[field.key].trim() : ''
      const fromContact = typeof opts.contactValues?.[field.key] === 'string' ? String(opts.contactValues[field.key]).trim() : ''
      values[field.key] = fromModel || fromContact
    }

    const items: PdfProposalItem[] = normalizeProposalItems(input?.items)
    if (Object.values(values).every(v => !v) && items.length === 0) {
      return 'No hay ningún dato de cliente/evento ni cotización conocida todavía para llenar la propuesta — pregúntale al cliente los datos principales antes de prepararla.'
    }
    await opts.logNote('📄 [Propuesta PDF]: Borrador generado — pendiente de revisar y enviar desde Herramientas → Cotización PDF')
    await opts.saveDraft(values, items)
    return 'Borrador de la propuesta PDF listo (con los datos y la cotización que reportaste) para que un asesor lo revise y lo mande — todavía NO se le mandó nada al cliente. Avísale que estás preparando su propuesta formal y que en breve se la comparte tu equipo.'
  }
}

export function buildPdfProposalSaveExecutor(opts: {
  settings: PdfProposalSettings
  contactValues: Record<string, any>
  saveProposal: (values: Record<string, string>) => Promise<void>
  logNote: (content: string) => Promise<void> | void
}): AIToolExecutor {
  return async (name, input) => {
    if (name !== PDF_PROPOSAL_SAVE_TOOL_NAME) return `Herramienta desconocida: ${name}.`
    const values: Record<string, string> = {}
    for (const field of opts.settings.fields || []) {
      const fromModel = typeof input?.[field.key] === 'string' ? input[field.key].trim() : ''
      const fromContact = typeof opts.contactValues?.[field.key] === 'string' ? String(opts.contactValues[field.key]).trim() : ''
      values[field.key] = fromModel || fromContact
    }
    if (Object.values(values).every(v => !v)) {
      return 'No hay ningún dato de cliente/evento conocido todavía para llenar la propuesta — pregúntale al cliente los datos principales antes de guardarla.'
    }
    await opts.logNote('📄 [Propuesta PDF]: Propuesta formal generada y guardada')
    await opts.saveProposal(values)
    return 'Propuesta formal generada y guardada. Todavía no se le mandó nada al cliente — si quiere que se la mandes a su correo, pídeselo y usa enviar_propuesta_formal_correo.'
  }
}

export function buildPdfProposalSendEmailExecutor(opts: {
  contactValues: Record<string, any>
  sendEmail: (email: string, values: Record<string, string>) => Promise<{ ok: boolean; error?: string }>
  logNote: (content: string) => Promise<void> | void
}): AIToolExecutor {
  return async (name, input) => {
    if (name !== PDF_PROPOSAL_SEND_EMAIL_TOOL_NAME) return `Herramienta desconocida: ${name}.`
    const email = typeof input?.email === 'string' ? input.email.trim() : ''
    if (!email || !email.includes('@')) {
      return 'Falta un correo electrónico válido del cliente — pídeselo antes de volver a llamar esta función.'
    }
    const savedRaw = opts.contactValues?.__pdfProposalFormalSaved
    let savedValues: Record<string, string> | null = null
    if (typeof savedRaw === 'string' && savedRaw.trim()) {
      try {
        const parsed = JSON.parse(savedRaw)
        if (parsed?.values && typeof parsed.values === 'object') savedValues = parsed.values
      } catch {
        // Estado guardado corrupto/ilegible — se trata igual que "no hay nada guardado".
      }
    }
    if (!savedValues) {
      return 'Todavía no hay ninguna propuesta formal guardada para este cliente — primero genérala y guárdala con guardar_propuesta_formal.'
    }
    await opts.logNote(`📧 [Propuesta PDF]: Enviando cotización formal guardada por correo a ${email}`)
    const result = await opts.sendEmail(email, savedValues)
    if (!result.ok) {
      return `No se pudo enviar el correo (${result.error || 'error desconocido'}). Avísale al cliente que hubo un problema y que un asesor se la mandará.`
    }
    return `Cotización formal en PDF enviada por correo a ${email}.`
  }
}
