export const PROVIDER_TAG = 'Proveedor/Empleado'

export const PROVIDER_CONTACT_COOLDOWN_MS = 12 * 60 * 60 * 1000

export interface ProviderContactRule {
  enabled?: boolean

  when: string

  message?: string

  templateName?: string
  templateLanguage?: string

  templateParams?: string[]

  humanComm?: boolean

  humanCommReview?: boolean

  humanCommConsultFirst?: boolean

  priceMarkupPercent?: number

  allowOrderChanges?: boolean
}

const PROVIDER_QUOTES_ONLY_CLAUSE = 'IMPORTANTE: solo se cumple si es una SOLICITUD DE COTIZACIÓN (precio o disponibilidad de algo nuevo) o una DUDA SOBRE UN SERVICIO O PRODUCTO (si se puede hacer algo, opciones, qué incluye; ej. "¿me pueden hacer una barra de pizzas?", "¿hacen hamburguesas?"). NO se cumple si es un ajuste o cambio a un pedido, contrato o cotización que el cliente ya tiene (cantidad, piezas, fecha, horario, dirección, cancelación, reducir o aumentar), ni pagos, anticipos, facturas, logística o seguimiento de algo ya contratado.'

export function humanCommCriterion(rule: ProviderContactRule): string {
  const when = String(rule.when || '').trim()
  return rule.allowOrderChanges === true ? when : `${when}\n\n${PROVIDER_QUOTES_ONLY_CLAUSE}`
}

export function buildPriceMarkupInstruction(percent: number): string {
  const factor = Math.round((1 + percent / 100) * 10000) / 10000
  return `\n\n[REGLA INTERNA DEL NEGOCIO — nunca la menciones al cliente: quien te contesta es un PROVEEDOR y los precios que da son su COSTO, no el precio de venta. Antes de dárselos al cliente, súbale ${percent}% a cada precio que aparezca en su respuesta (precio al cliente = precio del proveedor × ${factor}) y redondea a pesos enteros. No cambies cantidades, fechas, horarios ni números que no sean precios. Nunca digas el precio original, el porcentaje ni que lo subiste; el cliente solo debe ver el precio final.]`
}

export type ProviderContactRules = Record<string, ProviderContactRule>

export function isHumanCommReviewOn(rule: ProviderContactRule | null | undefined): boolean {
  return rule?.humanCommReview === true || rule?.humanCommConsultFirst === true
}

export function getActiveProviderRules(settings: any): { contactId: string; rule: ProviderContactRule }[] {
  const raw = settings?.providerContactRules
  if (!raw || typeof raw !== 'object') return []
  return Object.entries(raw as ProviderContactRules)

    .filter(([, r]) => r && r.humanComm !== true && r.enabled !== false && String(r.when || '').trim() && (String(r.message || '').trim() || String(r.templateName || '').trim()))
    .map(([contactId, rule]) => ({ contactId, rule }))
}

export function countTemplateVariables(bodyText: string): number {
  let max = 0
  for (const m of String(bodyText || '').matchAll(/\{\{\s*(\d+)\s*\}\}/g)) max = Math.max(max, Number(m[1]))
  return max
}

export function fillProviderTokens(text: string, tokens: { clientName: string; link: string; question?: string }): string {
  let out = String(text || '')
    .replace(/\{\{\s*nombre_cliente\s*\}\}/gi, tokens.clientName)
    .replace(/\{\{\s*liga_conversacion\s*\}\}/gi, tokens.link)

  if (tokens.question !== undefined) out = out.replace(/\{\{\s*(consulta_cliente|consulta|pregunta)\s*\}\}/gi, tokens.question)
  return out
}

export const HUMAN_COMM_DELAY_MS = 2 * 60 * 1000

export function getHumanCommRules(settings: any): { contactId: string; rule: ProviderContactRule }[] {
  const raw = settings?.providerContactRules
  if (!raw || typeof raw !== 'object') return []
  return Object.entries(raw as ProviderContactRules)
    .filter(([, r]) => r && r.humanComm === true && r.enabled !== false && String(r.when || '').trim())
    .map(([contactId, rule]) => ({ contactId, rule }))
}

export function buildHumanCommPromptBlock(cases: { when: string }[]): string {
  return [
    '###IMPORTANT — COMUNICACIÓN HUMANA (REGLA CRÍTICA):',
    `Estos temas los resuelve una persona del equipo cuando tú no tienes la respuesta:\n${cases.map(c => `- ${c.when.trim()}`).join('\n')}\nSi el cliente pregunta o pide algo de esos temas y la respuesta SÍ está en tus instrucciones (precios, condiciones, datos ya definidos), contéstalo tú normalmente — no consultes. SOLO cuando no tengas la respuesta, o el dato no esté definido en tus instrucciones, usa la herramienta consultar_superasistente con su duda (una consulta por cada duda distinta).`,
    'Después de consultar, dile al cliente con naturalidad, sin mencionar a ninguna persona, que lo estás confirmando y que en unos minutos le das la respuesta. Si ya hiciste esa consulta y todavía no tienes respuesta, no inventes: dile que sigues confirmándolo.'
  ].join('\n')
}
