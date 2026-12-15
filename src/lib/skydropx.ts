export interface SkydropxCredentials {
  clientId: string
  clientSecret: string
}

const SKYDROPX_API_BASE = 'https://api-pro.skydropx.com/api/v1'

const tokenCache = new Map<string, { token: string; expiresAt: number }>()

async function getSkydropxToken(creds: SkydropxCredentials): Promise<string> {
  const cached = tokenCache.get(creds.clientId)
  if (cached && cached.expiresAt > Date.now() + 30_000) return cached.token

  const res = await fetch(`${SKYDROPX_API_BASE}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      grant_type: 'client_credentials'
    })
  })
  if (!res.ok) {
    let msg = res.status === 401
      ? 'El Client ID o Client Secret de Skydropx no son válidos.'
      : `Skydropx respondió con error ${res.status} al autenticar.`
    try {
      const body = await res.json()
      if (body?.error_description) msg = body.error_description
    } catch {}
    throw new Error(msg)
  }
  const data = await res.json()
  const token = data?.access_token
  if (!token) throw new Error('Skydropx no devolvió un token de acceso válido.')
  const expiresInMs = (Number(data.expires_in) || 7200) * 1000
  tokenCache.set(creds.clientId, { token, expiresAt: Date.now() + expiresInMs })
  return token
}

export async function testSkydropxConnection(creds: SkydropxCredentials): Promise<{ ok: boolean; error?: string }> {
  try {
    tokenCache.delete(creds.clientId)
    await getSkydropxToken(creds)
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err.message || 'No se pudo conectar con Skydropx.' }
  }
}

export interface SkydropxTrackingSummary {
  trackingNumber: string
  carrierName: string
  status: string
  events: { date: string; description: string }[]
}

export async function trackSkydropxShipment(
  creds: SkydropxCredentials,
  trackingNumber: string,
  carrierName: string
): Promise<SkydropxTrackingSummary | null> {
  const token = await getSkydropxToken(creds)
  const res = await fetch(
    `${SKYDROPX_API_BASE}/shipments/tracking/${encodeURIComponent(trackingNumber)}/${encodeURIComponent(carrierName)}`,
    { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } }
  )
  if (res.status === 404) return null
  if (!res.ok) {
    let msg = `Skydropx respondió con error ${res.status} al rastrear el envío.`
    try {
      const body = await res.json()
      if (body?.error || body?.message) msg = body.error || body.message
    } catch {}
    throw new Error(msg)
  }
  const data = await res.json()
  const root = data?.data || data
  const status = root?.status || root?.tracking_status || root?.shipment_status || 'Desconocido'
  const rawEvents = root?.events || root?.tracking_history || root?.movements || []
  const events = (Array.isArray(rawEvents) ? rawEvents : []).map((e: any) => ({
    date: e.date || e.created_at || e.timestamp || '',
    description: e.description || e.message || e.status || (typeof e === 'string' ? e : '')
  }))
  return { trackingNumber, carrierName, status: String(status), events }
}

export interface SkydropxRate {
  carrier: string
  service: string
  price: string
  currency: string
  estimatedDays: string
}

export interface SkydropxQuoteSummary {
  rates: SkydropxRate[]
}

const QUOTE_POLL_ATTEMPTS = 6
const QUOTE_POLL_DELAY_MS = 1500

export async function quoteSkydropxShipment(
  creds: SkydropxCredentials,
  params: {
    originPostalCode: string
    originAreaLevel1: string
    originAreaLevel2: string
    originAreaLevel3: string
    destinationPostalCode: string
    destinationAreaLevel1: string
    destinationAreaLevel2: string
    destinationAreaLevel3: string
    weightKg: number
    heightCm: number
    widthCm: number
    lengthCm: number
  }
): Promise<SkydropxQuoteSummary> {
  const token = await getSkydropxToken(creds)

  const createRes = await fetch(`${SKYDROPX_API_BASE}/quotations`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quotation: {
        address_from: {
          country_code: 'MX',
          postal_code: params.originPostalCode,
          area_level1: params.originAreaLevel1,
          area_level2: params.originAreaLevel2,
          area_level3: params.originAreaLevel3
        },
        address_to: {
          country_code: 'MX',
          postal_code: params.destinationPostalCode,
          area_level1: params.destinationAreaLevel1,
          area_level2: params.destinationAreaLevel2,
          area_level3: params.destinationAreaLevel3
        },
        parcel: {
          weight: params.weightKg,
          height: params.heightCm,
          width: params.widthCm,
          length: params.lengthCm
        }
      }
    })
  })
  if (!createRes.ok) {
    let msg = `Skydropx respondió con error ${createRes.status} al cotizar el envío.`
    try {
      const body = await createRes.json()
      if (body?.error || body?.message) msg = body.error || body.message

      if (body?.errors && typeof body.errors === 'object') {
        const parts: string[] = []
        for (const [field, sub] of Object.entries(body.errors)) {
          if (sub && typeof sub === 'object') {
            for (const [subField, msgs] of Object.entries(sub as Record<string, any>)) {
              parts.push(`${field}.${subField}: ${Array.isArray(msgs) ? msgs.join(', ') : msgs}`)
            }
          } else {
            parts.push(`${field}: ${sub}`)
          }
        }
        if (parts.length > 0) msg = parts.join(' | ')
      }
    } catch {}
    throw new Error(msg)
  }
  const created = await createRes.json()
  const quotationId = created?.id || created?.data?.id
  if (!quotationId) throw new Error('Skydropx no devolvió un identificador de cotización.')

  const extractRates = (payload: any): any[] => {
    const root = payload?.data || payload
    return root?.rates || root?.data?.rates || payload?.included || []
  }
  const isDone = (payload: any): boolean => {
    const root = payload?.data || payload
    return Boolean(root?.is_completed ?? root?.attributes?.is_completed ?? payload?.is_completed)
  }

  let lastPayload: any = created
  if (!isDone(created)) {
    for (let i = 0; i < QUOTE_POLL_ATTEMPTS; i++) {
      await new Promise(resolve => setTimeout(resolve, QUOTE_POLL_DELAY_MS))
      const pollRes = await fetch(`${SKYDROPX_API_BASE}/quotations/${encodeURIComponent(String(quotationId))}`, {
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
      })
      if (!pollRes.ok) continue
      lastPayload = await pollRes.json()
      if (isDone(lastPayload) || extractRates(lastPayload).length > 0) break
    }
  }

  const rawRates = extractRates(lastPayload)
  const rates: SkydropxRate[] = rawRates.map((r: any) => {
    const attrs = r?.attributes || r
    return {
      carrier: attrs?.carrier_name || attrs?.carrier || attrs?.provider_name || 'Desconocida',
      service: attrs?.service_level_name || attrs?.service_level_code || attrs?.service || 'Estándar',
      price: attrs?.total_pricing || attrs?.amount || attrs?.price || attrs?.total || '',
      currency: attrs?.currency || 'MXN',
      estimatedDays: String(attrs?.days || attrs?.estimated_days || attrs?.delivery_estimate || '')
    }
  })

  return { rates }
}

export async function listAvailableCarriers(
  creds: SkydropxCredentials,
  origin: { postalCode: string; areaLevel1: string; areaLevel2: string; areaLevel3: string }
): Promise<string[]> {
  const result = await quoteSkydropxShipment(creds, {
    originPostalCode: origin.postalCode,
    originAreaLevel1: origin.areaLevel1,
    originAreaLevel2: origin.areaLevel2,
    originAreaLevel3: origin.areaLevel3,
    destinationPostalCode: origin.postalCode,
    destinationAreaLevel1: origin.areaLevel1,
    destinationAreaLevel2: origin.areaLevel2,
    destinationAreaLevel3: origin.areaLevel3,
    weightKg: 1,
    heightCm: 20,
    widthCm: 20,
    lengthCm: 20
  })
  const names = Array.from(new Set(result.rates.map(r => r.carrier).filter(Boolean)))
  names.sort((a, b) => a.localeCompare(b))
  return names
}

export interface SkydropxBoxSize {
  id: string
  name: string
  weightKg: number
  heightCm: number
  widthCm: number
  lengthCm: number
}

export interface SkydropxToolSettings {
  originPostalCode?: string
  originAreaLevel1?: string
  originAreaLevel2?: string
  originAreaLevel3?: string
  boxSizes?: SkydropxBoxSize[]
  aiPicksBoxSize?: boolean

  enabledCarriers?: string[]
}

const DESTINATION_AREA_PROPERTIES = {
  codigo_postal_destino: { type: 'string', description: 'Código postal del domicilio del cliente.' },
  estado_destino: { type: 'string', description: 'Estado del domicilio del cliente (ej. "Ciudad de México", "Jalisco").' },
  municipio_destino: { type: 'string', description: 'Municipio o alcaldía del domicilio del cliente (ej. "Benito Juárez", "Guadalajara").' },
  colonia_destino: { type: 'string', description: 'Colonia del domicilio del cliente.' }
}
const DESTINATION_AREA_REQUIRED = ['codigo_postal_destino', 'estado_destino', 'municipio_destino', 'colonia_destino']

const TRACK_TOOL_DEFINITION = {
  name: 'rastrear_envio_skydropx',
  description: 'Consulta el estado y la ubicación actual de un envío en Skydropx usando el número de guía y la paquetería. Úsala cuando el cliente pregunte dónde está su pedido o el estado de su envío.',
  input_schema: {
    type: 'object',
    properties: {
      numero_guia: { type: 'string', description: 'Número de guía (tracking number) que dio el cliente.' },
      paqueteria: { type: 'string', description: 'Nombre de la paquetería/carrier (ej. "estafeta", "fedex", "dhl", "ups", "redpack"). Si el cliente no lo sabe, pregúntaselo antes de usar esta herramienta.' }
    },
    required: ['numero_guia', 'paqueteria']
  }
}

function buildQuoteToolDefinition(settings?: SkydropxToolSettings) {
  const boxSizes = settings?.boxSizes || []
  if (boxSizes.length === 0) {

    return {
      name: 'cotizar_envio_skydropx',
      description: 'Cotiza el costo de un envío en Skydropx (consulta de tarifas, sin costo ni compromiso — NO compra ni genera ninguna guía). Úsala cuando el cliente pregunte cuánto cuesta enviar algo a su domicilio. Necesitas su código postal, estado, municipio/alcaldía y colonia de destino (Skydropx los exige para cotizar — pídeselos si no los ha dado, NO necesitas calle ni número) además del peso/dimensiones del paquete — si no los sabe, estima algo razonable según lo que esté comprando.',
      input_schema: {
        type: 'object',
        properties: {
          ...DESTINATION_AREA_PROPERTIES,
          peso_kg: { type: 'number', description: 'Peso del paquete en kilogramos.' },
          alto_cm: { type: 'number', description: 'Alto del paquete en centímetros.' },
          ancho_cm: { type: 'number', description: 'Ancho del paquete en centímetros.' },
          largo_cm: { type: 'number', description: 'Largo del paquete en centímetros.' }
        },
        required: [...DESTINATION_AREA_REQUIRED, 'peso_kg', 'alto_cm', 'ancho_cm', 'largo_cm']
      }
    }
  }

  const boxNames = boxSizes.map(b => b.name)
  const pickInstruction = settings?.aiPicksBoxSize !== false
    ? 'Elige tú la caja que mejor se ajuste a lo que el cliente está comprando/enviando.'
    : 'Muéstrale al cliente las opciones de caja disponibles y pídele que elija una antes de cotizar — no la elijas por tu cuenta.'
  return {
    name: 'cotizar_envio_skydropx',
    description: `Cotiza el costo de un envío en Skydropx (consulta de tarifas, sin costo ni compromiso — NO compra ni genera ninguna guía). Úsala cuando el cliente pregunte cuánto cuesta enviar algo a su domicilio. ${pickInstruction} Necesitas su código postal, estado, municipio/alcaldía y colonia de destino (Skydropx los exige para cotizar — pídeselos si no los ha dado, NO necesitas calle ni número).`,
    input_schema: {
      type: 'object',
      properties: {
        ...DESTINATION_AREA_PROPERTIES,
        caja: { type: 'string', enum: boxNames, description: `Tamaño de caja a usar. Opciones disponibles: ${boxNames.join(', ')}.` }
      },
      required: [...DESTINATION_AREA_REQUIRED, 'caja']
    }
  }
}

export function buildSkydropxToolDefinitions(opts: { useQuote: boolean; useTrack: boolean; settings?: SkydropxToolSettings }) {
  const tools: any[] = []
  if (opts.useTrack) tools.push(TRACK_TOOL_DEFINITION)
  if (opts.useQuote) tools.push(buildQuoteToolDefinition(opts.settings))
  return tools
}

function formatTrackingForModel(t: SkydropxTrackingSummary): string {
  const lines = [`Guía ${t.trackingNumber} (${t.carrierName}) — Estado: ${t.status}`]
  if (t.events.length > 0) {
    lines.push('Historial reciente:')
    t.events.slice(0, 5).forEach(e => lines.push(`- ${e.date ? `${e.date}: ` : ''}${e.description}`))
  }
  return lines.join('\n')
}

function formatQuoteForModel(q: SkydropxQuoteSummary): string {
  if (q.rates.length === 0) return 'Skydropx no devolvió tarifas disponibles para ese origen/destino. Pide al cliente que confirme los códigos postales, o sugiere intentar de nuevo en un momento.'
  const lines = ['Cotización de envío (tarifas, NO es una compra):']
  q.rates.slice(0, 6).forEach(r => {
    const days = r.estimatedDays ? ` — entrega estimada ${r.estimatedDays} día(s)` : ''
    lines.push(`- ${r.carrier} (${r.service}): $${r.price} ${r.currency}${days}`)
  })
  return lines.join('\n')
}

export async function executeSkydropxTool(
  creds: SkydropxCredentials,
  name: string,
  input: Record<string, any>,
  toolSettings?: SkydropxToolSettings
): Promise<string> {
  try {
    if (name === 'rastrear_envio_skydropx') {
      const trackingNumber = String(input?.numero_guia || '').trim()
      const carrierName = String(input?.paqueteria || '').trim()
      if (!trackingNumber || !carrierName) return 'Falta el número de guía o la paquetería para rastrear el envío.'
      const result = await trackSkydropxShipment(creds, trackingNumber, carrierName)
      if (!result) return `No se encontró ningún envío con la guía "${trackingNumber}" en la paquetería "${carrierName}". Pide al cliente que confirme ambos datos.`
      return formatTrackingForModel(result)
    }
    if (name === 'cotizar_envio_skydropx') {
      const originPostalCode = String(toolSettings?.originPostalCode || '').trim()
      const originAreaLevel1 = String(toolSettings?.originAreaLevel1 || '').trim()
      const originAreaLevel2 = String(toolSettings?.originAreaLevel2 || '').trim()
      const originAreaLevel3 = String(toolSettings?.originAreaLevel3 || '').trim()
      if (!originPostalCode || !originAreaLevel1 || !originAreaLevel2 || !originAreaLevel3) {
        return 'Falta configurar el punto de partida completo (código postal, estado, municipio y colonia) en Ajustes → Integraciones → Skydropx. Avísale al negocio que lo complete antes de poder cotizar.'
      }

      const destinationPostalCode = String(input?.codigo_postal_destino || '').trim()
      const destinationAreaLevel1 = String(input?.estado_destino || '').trim()
      const destinationAreaLevel2 = String(input?.municipio_destino || '').trim()
      const destinationAreaLevel3 = String(input?.colonia_destino || '').trim()
      if (!destinationPostalCode || !destinationAreaLevel1 || !destinationAreaLevel2 || !destinationAreaLevel3) {
        return 'Falta el código postal, estado, municipio/alcaldía o colonia de destino para cotizar el envío — pídeselos al cliente.'
      }

      const boxSizes = toolSettings?.boxSizes || []
      let weightKg: number, heightCm: number, widthCm: number, lengthCm: number
      if (boxSizes.length > 0) {
        const requestedName = String(input?.caja || '').trim().toLowerCase()
        const box = boxSizes.find(b => b.name.trim().toLowerCase() === requestedName)
        if (!box) return `No reconozco la caja "${input?.caja || ''}". Opciones válidas: ${boxSizes.map(b => b.name).join(', ')}.`
        ;({ weightKg, heightCm, widthCm, lengthCm } = box)
      } else {
        weightKg = Number(input?.peso_kg)
        heightCm = Number(input?.alto_cm)
        widthCm = Number(input?.ancho_cm)
        lengthCm = Number(input?.largo_cm)
        if (!weightKg || !heightCm || !widthCm || !lengthCm) return 'Faltan el peso o las dimensiones del paquete para cotizar el envío.'
      }

      const result = await quoteSkydropxShipment(creds, {
        originPostalCode, originAreaLevel1, originAreaLevel2, originAreaLevel3,
        destinationPostalCode, destinationAreaLevel1, destinationAreaLevel2, destinationAreaLevel3,
        weightKg, heightCm, widthCm, lengthCm
      })

      const enabledCarriers = (toolSettings?.enabledCarriers || []).map(c => c.trim().toLowerCase()).filter(Boolean)
      const filteredResult = enabledCarriers.length > 0
        ? { rates: result.rates.filter(r => enabledCarriers.includes(r.carrier.trim().toLowerCase())) }
        : result

      return formatQuoteForModel(filteredResult)
    }
    return `Herramienta desconocida: ${name}.`
  } catch (err: any) {
    return `Error al consultar Skydropx: ${err.message || 'error desconocido'}.`
  }
}
