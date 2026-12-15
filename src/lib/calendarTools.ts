import type { AIToolDefinition, AIToolExecutor } from '@/lib/aiProviders'

export interface CalendarToolSession {
  id: string
  name: string
  durationMinutes: number
}

export interface CalendarToolCollectField {
  key: string
  question?: string
}

export interface CalendarToolEventType {
  id: string
  name: string
  active?: boolean
  timezone?: string
  restrictions?: { duration?: string | number }
  ai?: {
    enabled?: boolean
    triggerDescription?: string

    customPrompt?: string
    collectFields?: CalendarToolCollectField[]
    sessions?: CalendarToolSession[]

    sessionCufKey?: string
  }
  notifications?: {

    confirmationFlowId?: string
    confirmationPrompt?: string
    cancellationFlowId?: string
    cancellationPrompt?: string
    rescheduleFlowId?: string
    reschedulePrompt?: string
  }
}

function formatLocalDateTime(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleString('es-MX', { timeZone, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: true })
}

function resolveSessionName(rawName: string, datos?: Record<string, any> | null): string {
  return rawName
    .replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
      const val = datos?.[key]
      return (val !== undefined && val !== null && String(val).trim() !== '') ? String(val) : ''
    })
    .replace(/\s+/g, ' ')
    .trim()
}

export function matchSessionByCufValue<T extends { name: string }>(sessions: T[], cufValue: string): T | undefined {
  return matchSessionByCufValueDetailed(sessions, cufValue).match
}

export function computeBookingDayCount(restrictions: any, fallback = 21): number {
  if (restrictions?.schedulingHorizon !== 'Dentro de unos días en el futuro') return fallback
  const rollingDays = parseInt(restrictions?.rollingDays, 10) || 60
  return Math.max(fallback, rollingDays)
}

export function matchSessionByCufValueDetailed<T extends { name: string }>(sessions: T[], cufValue: string): { match?: T; candidates: T[] } {
  const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
  const target = normalize(cufValue)
  if (!target) return { candidates: [] }
  const exact = sessions.find(s => normalize(s.name) === target)
  if (exact) return { match: exact, candidates: [exact] }
  const contained = sessions.filter(s => {
    const name = normalize(s.name)
    return name.includes(target) || target.includes(name)
  })
  return { match: contained.length === 1 ? contained[0] : undefined, candidates: contained }
}

export const CALENDAR_LIST_TOOL_DEFINITION: AIToolDefinition = {
  name: 'listar_calendarios_ia',
  description: 'Lista los tipos de cita disponibles para agendar automáticamente: cuándo ofrecer cada uno y qué datos pedir antes de agendar. Llama esto primero, antes de ofrecer o agendar cualquier cita. REGLA ESTRICTA — elegir el calendario correcto: si hay más de uno disponible, compara el mensaje del cliente contra "cuando_ofrecer" de cada uno. Si el cliente ya dejó claro cuál corresponde (ej. mencionó la mañana, la tarde, el sábado, o cualquier otra distinción que separe a los calendarios entre sí), úsalo directamente. Si NO es claro cuál de los calendarios corresponde (ej. el cliente solo mencionó qué tipo de sesión quiere, sin decir cuándo), PREGÚNTALE directamente cuál opción prefiere (ej. "¿prefieres en la mañana, tarde o sábado?") ANTES de pedir cualquier otro dato o verificar disponibilidad — nunca seas tú quien elija el calendario por su cuenta cuando hay ambigüedad real. REGLA ESTRICTA sobre "datos_a_recopilar": es la lista COMPLETA y ÚNICA de lo que puedes pedir — ni un campo más. Antes de escribir cualquier pregunta al cliente pidiéndole un dato, revisa que ese dato exacto esté en "datos_a_recopilar"; si no está (ej. correo electrónico, fecha de nacimiento, dirección, o cualquier otro dato que te parezca "normal" pedir en un negocio así), NO lo pidas, aunque a ti te parezca razonable o común pedirlo. Si "datos_a_recopilar" tiene 2 campos, tu mensaje pidiendo datos debe tener exactamente 2 líneas, nunca 3. Si un calendario trae "instrucciones_prioritarias", síguelas por encima de cualquier otra instrucción general en cuanto estés ofreciendo, verificando o agendando ese calendario en particular.',
  input_schema: { type: 'object', properties: {} }
}

export const CALENDAR_AVAILABILITY_TOOL_DEFINITION: AIToolDefinition = {
  name: 'verificar_disponibilidad_cita',
  description: 'Consulta la disponibilidad real (contra el calendario real conectado, no una suposición) de un tipo de cita en una fecha específica. Usa el "id" exacto que dio listar_calendarios_ia. FLUJO NORMAL (el que debes seguir casi siempre): NO le muestres al cliente una lista de horarios de entrada — primero pregúntale directamente qué hora prefiere ese día (ej. "¿A qué hora te gustaría?"). Cuando te diga una hora, llama a esta herramienta mandándola en "hora_local" (HH:mm de 24 horas) — el código hace la conversión de zona horaria, nunca la calcules tú mismo ni la copies de memoria de una respuesta anterior, siempre vuelve a llamar la herramienta. Si "hora_solicitada_disponible" es true, usa "hora_solicitada_iso" tal cual y pasa directo a pedir (uno por uno) los "datos_a_recopilar" que falten. Si es false, la herramienta te da en "horarios_alternativos_legibles" un puñado de horarios cercanos — ofrécele SOLO esos como alternativa, no inventes otros. EXCEPCIÓN (mostrar todo el día): solo si el cliente pide explícitamente ver todos los horarios disponibles de un día sin decir una hora concreta (ej. "¿qué horarios tienes el martes?"), llama esta herramienta SIN "hora_local" — ahí sí te regresa la lista completa en "horarios_legibles" y debes mostrarla completa, sin resumirla.',
  input_schema: {
    type: 'object',
    properties: {
      calendario_id: { type: 'string', description: 'ID del tipo de cita (de listar_calendarios_ia).' },
      fecha: { type: 'string', description: 'Fecha a consultar, formato YYYY-MM-DD.' },
      sesion_id: { type: 'string', description: 'ID de la sesión/variante elegida (de "sesiones" en listar_calendarios_ia), si ese calendario tiene varias. Omitir si el calendario no tiene sesiones.' },
      hora_local: { type: 'string', description: 'Opcional — si el cliente pidió una hora exacta, escríbela aquí en formato HH:mm de 24 horas, en la hora local del calendario (ej. "13:00" para la 1 de la tarde). La herramienta calcula por ti si esa hora específica está libre y te da su ISO exacto — no intentes calcular tú el ISO de una hora específica.' }
    },
    required: ['calendario_id', 'fecha']
  }
}

export const CALENDAR_BOOK_TOOL_DEFINITION: AIToolDefinition = {
  name: 'agendar_cita',
  description: 'Crea la cita real en el calendario y confirma la reserva. Solo llámala después de que el cliente confirme un horario obtenido de verificar_disponibilidad_cita, y de haber recopilado todos los datos que listar_calendarios_ia indicó para ese tipo de cita. REGLA ESTRICTA: "fecha_hora_iso" debe ser EXACTAMENTE el valor de "hora_solicitada_iso" (o el de "horarios_disponibles_iso" que el cliente eligió) que ya obtuviste de verificar_disponibilidad_cita — cópialo tal cual, aunque hayan pasado varios mensajes desde que lo obtuviste (ej. mientras pedías los datos del cliente). Nunca lo vuelvas a escribir de memoria ni lo recalcules: si no tienes ese valor exacto a la mano en el historial de esta conversación, llama primero a verificar_disponibilidad_cita de nuevo con "hora_local" en vez de adivinar.',
  input_schema: {
    type: 'object',
    properties: {
      calendario_id: { type: 'string', description: 'ID del tipo de cita (de listar_calendarios_ia).' },
      fecha_hora_iso: { type: 'string', description: 'Fecha y hora exactas del horario elegido, en ISO 8601 — debe ser uno de los "horarios_disponibles_iso" que regresó verificar_disponibilidad_cita.' },
      sesion_id: { type: 'string', description: 'ID de la sesión/variante elegida (de "sesiones" en listar_calendarios_ia), si ese calendario tiene varias. Debe ser la misma que se usó en verificar_disponibilidad_cita.' },
      datos_recopilados: { type: 'object', description: 'Objeto con los datos que el cliente proporcionó, usando las mismas claves que "datos_a_recopilar" de listar_calendarios_ia.' }
    },
    required: ['calendario_id', 'fecha_hora_iso']
  }
}

export const CALENDAR_CANCEL_TOOL_DEFINITION: AIToolDefinition = {
  name: 'cancelar_cita_ia',
  description: 'Cancela una cita ya agendada del cliente. Llámala en cuanto el cliente pida cancelar su cita — no hace falta que confirme dos veces. Si el cliente tiene varias citas de este calendario, la herramienta te las lista (con su hora local) para que le preguntes cuál; cuando te diga la hora, vuelve a llamar mandando esa hora en "hora_local" — nunca intentes adivinar ni copiar de memoria el "booking_id" exacto de la respuesta anterior, el código hace el match por ti.',
  input_schema: {
    type: 'object',
    properties: {
      calendario_id: { type: 'string', description: 'ID del tipo de cita (de listar_calendarios_ia).' },
      booking_id: { type: 'string', description: 'ID exacto de la cita a cancelar, solo si ya lo tienes literalmente (ej. el cliente lo mandó). Si no, usa "hora_local" en vez de intentar recordarlo o inventarlo.' },
      hora_local: { type: 'string', description: 'Si el cliente tiene varias citas y ya dijo cuál (por su hora), escribe esa hora aquí en formato HH:mm de 24 horas, hora local del calendario — el código busca cuál de sus citas coincide. Se puede omitir si el cliente solo tiene una cita.' }
    },
    required: ['calendario_id']
  }
}

export const CALENDAR_RESCHEDULE_TOOL_DEFINITION: AIToolDefinition = {
  name: 'reagendar_cita_ia',
  description: 'Mueve una cita ya agendada del cliente a un horario nuevo (cancela la anterior y crea la nueva). Antes de llamarla, usa verificar_disponibilidad_cita para confirmar que el nuevo horario está libre y que el cliente lo aceptó — nunca inventes un horario. Si el cliente tiene varias citas de este calendario, la herramienta te las lista (con su hora local) para que le preguntes cuál es la que quiere mover; cuando te diga la hora ACTUAL de esa cita, vuelve a llamar mandándola en "hora_local_actual" — nunca intentes adivinar ni copiar de memoria el "booking_id" exacto de la respuesta anterior, el código hace el match por ti.',
  input_schema: {
    type: 'object',
    properties: {
      calendario_id: { type: 'string', description: 'ID del tipo de cita (de listar_calendarios_ia).' },
      booking_id: { type: 'string', description: 'ID de la cita a mover, solo si ya lo tienes literalmente. Si no, usa "hora_local_actual" en vez de intentar recordarlo o inventarlo.' },
      hora_local_actual: { type: 'string', description: 'Si el cliente tiene varias citas y ya dijo cuál quiere mover (por su hora actual), escribe esa hora aquí en formato HH:mm de 24 horas, hora local del calendario. Se puede omitir si el cliente solo tiene una cita.' },
      nueva_fecha_hora_iso: { type: 'string', description: 'Nuevo horario elegido, en ISO 8601 — debe ser uno de los "horarios_disponibles_iso" que regresó verificar_disponibilidad_cita.' },
      sesion_id: { type: 'string', description: 'ID de la nueva sesión/variante elegida, si el cliente cambió de sesión al reagendar y este calendario tiene varias. Si no cambió, se puede omitir.' }
    },
    required: ['calendario_id', 'nueva_fecha_hora_iso']
  }
}

export function buildCalendarToolDefinitions(): AIToolDefinition[] {
  return [
    CALENDAR_LIST_TOOL_DEFINITION,
    CALENDAR_AVAILABILITY_TOOL_DEFINITION,
    CALENDAR_BOOK_TOOL_DEFINITION,
    CALENDAR_CANCEL_TOOL_DEFINITION,
    CALENDAR_RESCHEDULE_TOOL_DEFINITION
  ]
}

export function getAiEnabledEventTypes(eventTypes: any[]): CalendarToolEventType[] {
  return (Array.isArray(eventTypes) ? eventTypes : []).filter((e: any) => e?.ai?.enabled === true && e.active !== false)
}

export function buildCalendarToolsExecutor(opts: {
  eventTypes: CalendarToolEventType[]
  botId: string
  contactId: string | null
  appBaseUrl: string
  cufLabel: (key: string) => string
  saveCollectedData: (data: Record<string, any>) => Promise<void> | void
  logNote: (content: string) => Promise<void> | void

  runFlow?: (flowId: string) => Promise<void> | void

  existingVariables?: Record<string, any>
}): AIToolExecutor {
  const { eventTypes, botId, contactId, appBaseUrl, cufLabel, saveCollectedData, logNote, runFlow, existingVariables = {} } = opts

  const resolveSessionFallback = (eventType: CalendarToolEventType, sessions: CalendarToolSession[]): CalendarToolSession | undefined => {
    const cufKey = eventType.ai?.sessionCufKey
    if (!cufKey) return undefined
    const cufValue = String(existingVariables[cufKey] || '').trim()
    if (!cufValue) return undefined
    return matchSessionByCufValue(sessions, cufValue)
  }

  const runFollowUp = async (flowId: string | undefined, promptText: string | undefined): Promise<string> => {
    if (flowId && runFlow) {

      try {
        await runFlow(flowId)
        return ' Continúa la conversación según el flujo que se acaba de activar — no agregues más texto tú mismo.'
      } catch (err: any) {
        await logNote(`⚠️ [Calendario IA]: No se pudo activar el flujo configurado después de esta acción — ${err.message || 'error desconocido'}.`)

      }
    }
    if (promptText && promptText.trim()) {
      return ` Instrucción para redactar tu respuesta al cliente: ${promptText.trim()}`
    }
    return ''
  }

  const findContactBookings = async (eventTypeId: string): Promise<{ id: string; start_time: string; event_type_name: string }[]> => {
    if (!contactId) return []
    const res = await fetch(`${appBaseUrl}/api/booking/find-by-contact?botId=${encodeURIComponent(botId)}&eventTypeId=${encodeURIComponent(eventTypeId)}&contactId=${encodeURIComponent(contactId)}`)
    if (!res.ok) return []
    const data = await res.json()
    return data.bookings || []
  }

  const findContactBookingsAnyCalendar = async (
    preferredEventType: CalendarToolEventType
  ): Promise<{ id: string; start_time: string; eventType: CalendarToolEventType }[]> => {
    const preferred = await findContactBookings(preferredEventType.id)
    if (preferred.length > 0) return preferred.map(b => ({ id: b.id, start_time: b.start_time, eventType: preferredEventType }))
    const results: { id: string; start_time: string; eventType: CalendarToolEventType }[] = []
    for (const et of eventTypes) {
      if (et.id === preferredEventType.id) continue
      const bookings = await findContactBookings(et.id)
      for (const b of bookings) results.push({ id: b.id, start_time: b.start_time, eventType: et })
    }
    return results
  }

  const matchBookingByLocalTime = (
    bookings: { id: string; start_time: string; eventType?: CalendarToolEventType }[],
    timeZone: string,
    horaLocal: string
  ): { id: string; start_time: string; eventType?: CalendarToolEventType } | undefined => {
    const wanted = horaLocal.trim().match(/^(\d{1,2}):(\d{2})$/)
    if (!wanted) return undefined
    const wantedKey = `${wanted[1].padStart(2, '0')}:${wanted[2]}`
    return bookings.find(b => {
      const bTimeZone = b.eventType?.timezone || timeZone
      const hm = new Intl.DateTimeFormat('en-GB', { timeZone: bTimeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(b.start_time))
      return hm === wantedKey
    })
  }

  const describeBookingsForDisambiguation = (bookings: { id: string; start_time: string; eventType?: CalendarToolEventType }[], timeZone: string): string =>
    bookings.map(b => formatLocalDateTime(b.start_time, b.eventType?.timezone || timeZone)).join('; ')

  const cancelBookingById = async (bookingId: string): Promise<{ ok: boolean; error?: string }> => {
    const res = await fetch(`${appBaseUrl}/api/booking/detail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookingId })
    })
    const data = await res.json()
    if (!res.ok) return { ok: false, error: data.error || 'error desconocido' }
    return { ok: true }
  }

  const getRealSlots = async (eventType: CalendarToolEventType, startISO: string, sessionDurationMinutes?: number): Promise<string[]> => {
    const timeZone = eventType.timezone || 'America/Mexico_City'
    const fecha = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(startISO))
    const durationParam = sessionDurationMinutes ? `&sessionDurationMinutes=${encodeURIComponent(String(sessionDurationMinutes))}` : ''
    const res = await fetch(`${appBaseUrl}/api/booking/availability?botId=${encodeURIComponent(botId)}&eventTypeId=${encodeURIComponent(eventType.id)}&date=${encodeURIComponent(fecha)}${durationParam}`)
    if (!res.ok) return []
    const data = await res.json()
    return data.slots || []
  }

  const buildWrongSlotRejection = (eventType: CalendarToolEventType, startISO: string, realSlots: string[]): string => {
    const timeZone = eventType.timezone || 'America/Mexico_City'
    if (realSlots.length === 0) {
      return `El horario "${startISO}" no coincide con la disponibilidad real de "${eventType.name}" (zona horaria del calendario: ${timeZone}) y ya no quedan horarios libres ese día. Ofrécele al cliente otra fecha.`
    }

    const targetTime = new Date(startISO).getTime()
    const cercanos = [...realSlots]
      .sort((a, b) => Math.abs(new Date(a).getTime() - targetTime) - Math.abs(new Date(b).getTime() - targetTime))
      .slice(0, 6)
      .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
    const horariosLegibles = cercanos.map(s => new Date(s).toLocaleString('es-MX', { timeZone, hour: '2-digit', minute: '2-digit', hour12: true }))
    return `El horario "${startISO}" no coincide con la disponibilidad real de "${eventType.name}" — probablemente se calculó con la zona horaria equivocada (el calendario usa ${timeZone}, no la zona horaria de "hoy" que ves en tus instrucciones). Sugiérele al cliente SOLO estos horarios cercanos (no le digas que "no hay disponibilidad" sin más) — cópialos tal cual, sin recalcularlos: ${JSON.stringify({ horarios_alternativos_iso: cercanos, horarios_alternativos_legibles: horariosLegibles, zona_horaria: timeZone })}`
  }

  return async (name, input) => {
    if (name === 'listar_calendarios_ia') {
      if (eventTypes.length === 0) return 'No hay ningún calendario configurado para agendado automático.'
      return JSON.stringify(eventTypes.map(e => {
        const sessions = e.ai?.sessions || []
        const sessionCufKey = e.ai?.sessionCufKey
        return {
          id: e.id,

          nombre: resolveSessionName(e.name),
          duracion_minutos: parseInt(String(e.restrictions?.duration || '30'), 10),
          sesiones: sessions.length > 0
            ? sessions.map(s => ({ id: s.id, nombre: resolveSessionName(s.name), duracion_minutos: s.durationMinutes }))
            : undefined,
          cuando_ofrecer: e.ai?.triggerDescription || '',

          instrucciones_prioritarias: e.ai?.customPrompt || undefined,
          datos_a_recopilar: [

            ...(sessions.length > 0 && sessionCufKey ? [{
              clave: sessionCufKey,
              etiqueta: 'Sesión que el cliente eligió',
              opciones_validas: sessions.map(s => s.name)
            }] : []),
            ...(e.ai?.collectFields || []).map(f => ({
              clave: f.key,
              etiqueta: cufLabel(f.key),
              pregunta_sugerida: f.question || undefined
            }))
          ]
        }
      }))
    }

    if (name === 'verificar_disponibilidad_cita') {
      const eventType = eventTypes.find(e => e.id === input?.calendario_id)
      if (!eventType) return `No existe ningún calendario con id "${input?.calendario_id}". Usa listar_calendarios_ia primero.`
      const fecha = String(input?.fecha || '').trim()
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return 'La fecha debe tener formato YYYY-MM-DD.'
      const sessions = eventType.ai?.sessions || []
      let session: CalendarToolSession | undefined
      if (sessions.length > 0) {
        session = sessions.find(s => s.id === input?.sesion_id) || resolveSessionFallback(eventType, sessions)
        if (!session) return `Este calendario tiene varias sesiones (${sessions.map(s => `"${s.name}" (id: ${s.id})`).join(', ')}). Pregúntale al cliente cuál le interesa y vuelve a llamar indicando "sesion_id".`
      }
      const resolvedEventTypeName = resolveSessionName(eventType.name)
      const displayName = session ? `${resolvedEventTypeName} (${resolveSessionName(session.name)})` : resolvedEventTypeName
      await logNote(`📅 [Calendario IA]: Verificando disponibilidad de "${displayName}" para ${fecha}`)
      try {
        const durationParam = session ? `&sessionDurationMinutes=${encodeURIComponent(String(session.durationMinutes))}` : ''
        const res = await fetch(`${appBaseUrl}/api/booking/availability?botId=${encodeURIComponent(botId)}&eventTypeId=${encodeURIComponent(eventType.id)}&date=${encodeURIComponent(fecha)}${durationParam}`)
        const data = await res.json()
        if (!res.ok) return `Error consultando disponibilidad: ${data.error || 'error desconocido'}.`
        const slots = (data.slots || []) as string[]
        if (slots.length === 0) return `No hay horarios disponibles para "${displayName}" el ${fecha}. Sugiérele al cliente otra fecha.`
        const tz = data.timezone || eventType.timezone || 'America/Mexico_City'
        const localMinutesOf = (iso: string): number => {
          const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso))
          const h = parseInt(parts.find(p => p.type === 'hour')?.value || '0', 10)
          const m = parseInt(parts.find(p => p.type === 'minute')?.value || '0', 10)
          return h * 60 + m
        }
        const toLegible = (iso: string) => new Date(iso).toLocaleString('es-MX', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: true })

        const parsedHora = String(input?.hora_local || '').trim().match(/^(\d{1,2}):(\d{2})$/)
        if (parsedHora) {
          const targetMinutes = parseInt(parsedHora[1], 10) * 60 + parseInt(parsedHora[2], 10)
          const match = slots.find(s => localMinutesOf(s) === targetMinutes)
          if (match) {
            return JSON.stringify({ hora_solicitada: input.hora_local, hora_solicitada_disponible: true, hora_solicitada_iso: match, zona_horaria: tz })
          }

          const alternativas = [...slots]
            .sort((a, b) => Math.abs(localMinutesOf(a) - targetMinutes) - Math.abs(localMinutesOf(b) - targetMinutes))
            .slice(0, 6)
            .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
          return JSON.stringify({
            hora_solicitada: input.hora_local,
            hora_solicitada_disponible: false,
            horarios_alternativos_iso: alternativas,
            horarios_alternativos_legibles: alternativas.map(toLegible),
            zona_horaria: tz
          })
        }

        const legibles = slots.map(toLegible)
        return JSON.stringify({
          horarios_disponibles_iso: slots,
          horarios_legibles: legibles,
          total_horarios: legibles.length,
          instruccion: `Debes mostrarle al cliente los ${legibles.length} horarios de "horarios_legibles", uno por uno, sin resumir ni omitir ninguno. Antes de responder, cuenta las líneas de horario en tu respuesta y confirma que son exactamente ${legibles.length}.`,
          zona_horaria: tz
        })
      } catch (err: any) {
        return `Error consultando disponibilidad: ${err.message || 'error desconocido'}.`
      }
    }

    if (name === 'agendar_cita') {
      const eventType = eventTypes.find(e => e.id === input?.calendario_id)
      if (!eventType) return `No existe ningún calendario con id "${input?.calendario_id}". Usa listar_calendarios_ia primero.`
      const startISO = String(input?.fecha_hora_iso || '').trim()
      if (!startISO || isNaN(new Date(startISO).getTime())) return 'La fecha y hora deben ser un ISO 8601 válido, tomado de verificar_disponibilidad_cita.'
      const sessions = eventType.ai?.sessions || []
      let session: CalendarToolSession | undefined
      if (sessions.length > 0) {
        session = sessions.find(s => s.id === input?.sesion_id) || resolveSessionFallback(eventType, sessions)
        if (!session) return `Este calendario tiene varias sesiones (${sessions.map(s => `"${s.name}" (id: ${s.id})`).join(', ')}). Pregúntale al cliente cuál le interesa y vuelve a llamar indicando "sesion_id".`
      }

      await logNote(`📅 [Calendario IA]: Intentando agendar "${resolveSessionName(eventType.name)}" el ${formatLocalDateTime(startISO, eventType.timezone || 'America/Mexico_City')}`)
      const realSlots = await getRealSlots(eventType, startISO, session?.durationMinutes)
      if (!realSlots.some(s => new Date(s).getTime() === new Date(startISO).getTime())) {
        return buildWrongSlotRejection(eventType, startISO, realSlots)
      }
      const rawDatos = input?.datos_recopilados
      const datos: Record<string, any> | null = (rawDatos && typeof rawDatos === 'object' && !Array.isArray(rawDatos)) ? { ...rawDatos } : null

      const requiredKeys = (eventType.ai?.collectFields || []).map(f => f.key)
      const missingKeys = requiredKeys.filter(key => {
        const val = datos?.[key]
        return val === undefined || val === null || String(val).trim() === ''
      })
      if (missingKeys.length > 0) {
        return `Todavía faltan datos obligatorios antes de poder agendar esta cita: ${missingKeys.map(k => `"${k}"`).join(', ')}. Pregúntaselos al cliente uno por uno (no los inventes ni los dejes vacíos) y vuelve a llamar a agendar_cita incluyéndolos en "datos_recopilados". No se creó ninguna cita todavía.`
      }
      const resolvedEventTypeName = resolveSessionName(eventType.name, datos)
      const resolvedSessionName = session ? resolveSessionName(session.name, datos) : undefined
      const displayName = resolvedSessionName ? `${resolvedEventTypeName} (${resolvedSessionName})` : resolvedEventTypeName
      try {
        const res = await fetch(`${appBaseUrl}/api/booking/create`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            botId,
            eventTypeId: eventType.id,
            contactId,
            startISO,
            eventTypeNameOverride: resolvedEventTypeName,
            sessionName: resolvedSessionName,
            sessionDurationMinutes: session?.durationMinutes,

            skipConfirmationFlowTrigger: true
          })
        })
        const data = await res.json()
        if (!res.ok) return `No se pudo agendar la cita: ${data.error || 'error desconocido'}.`

        const finalDatos = { ...(datos || {}) }
        if (session && eventType.ai?.sessionCufKey) finalDatos[eventType.ai.sessionCufKey] = session.name
        if (Object.keys(finalDatos).length > 0) await saveCollectedData(finalDatos)
        const followUp = await runFollowUp(eventType.notifications?.confirmationFlowId, eventType.notifications?.confirmationPrompt)
        const horaLegible = formatLocalDateTime(startISO, eventType.timezone || 'America/Mexico_City')
        return `Cita agendada con éxito para "${displayName}" el ${horaLegible}. ${data.confirmationMessage || ''}${followUp}`.trim()
      } catch (err: any) {
        return `No se pudo agendar la cita: ${err.message || 'error desconocido'}.`
      }
    }

    if (name === 'cancelar_cita_ia') {
      const eventType = eventTypes.find(e => e.id === input?.calendario_id)
      if (!eventType) return `No existe ningún calendario con id "${input?.calendario_id}". Usa listar_calendarios_ia primero.`
      const timeZone = eventType.timezone || 'America/Mexico_City'
      let bookingId = String(input?.booking_id || '').trim() || undefined

      let resolvedEventType = eventType
      if (!bookingId) {
        const bookings = await findContactBookingsAnyCalendar(eventType)
        if (bookings.length === 0) return 'El cliente no tiene ninguna cita agendada para cancelar.'
        if (bookings.length > 1) {
          const horaLocal = String(input?.hora_local || '').trim()
          const match = horaLocal ? matchBookingByLocalTime(bookings, timeZone, horaLocal) : undefined
          if (match) {
            bookingId = match.id
            resolvedEventType = match.eventType
          } else {
            return `El cliente tiene varias citas: ${describeBookingsForDisambiguation(bookings, timeZone)}. Pregúntale cuál quiere cancelar y vuelve a llamar indicando su hora en "hora_local".`
          }
        } else {
          bookingId = bookings[0].id
          resolvedEventType = bookings[0].eventType
        }
      }
      await logNote(`📅 [Calendario IA]: Cancelando cita ${bookingId} de "${resolveSessionName(resolvedEventType.name)}"`)
      const result = await cancelBookingById(bookingId)
      if (!result.ok) return `No se pudo cancelar la cita: ${result.error}.`
      const followUp = await runFollowUp(resolvedEventType.notifications?.cancellationFlowId, resolvedEventType.notifications?.cancellationPrompt)
      return `Cita cancelada con éxito.${followUp}`
    }

    if (name === 'reagendar_cita_ia') {
      const eventType = eventTypes.find(e => e.id === input?.calendario_id)
      if (!eventType) return `No existe ningún calendario con id "${input?.calendario_id}". Usa listar_calendarios_ia primero.`
      const newStartISO = String(input?.nueva_fecha_hora_iso || '').trim()
      if (!newStartISO || isNaN(new Date(newStartISO).getTime())) return 'El nuevo horario debe ser un ISO 8601 válido, tomado de verificar_disponibilidad_cita.'
      const timeZoneForMatch = eventType.timezone || 'America/Mexico_City'
      let bookingId = String(input?.booking_id || '').trim() || undefined

      if (!bookingId) {
        const bookings = await findContactBookingsAnyCalendar(eventType)
        if (bookings.length === 0) return 'El cliente no tiene ninguna cita agendada para reagendar.'
        if (bookings.length > 1) {
          const horaLocalActual = String(input?.hora_local_actual || '').trim()
          const match = horaLocalActual ? matchBookingByLocalTime(bookings, timeZoneForMatch, horaLocalActual) : undefined
          if (match) {
            bookingId = match.id
          } else {
            return `El cliente tiene varias citas: ${describeBookingsForDisambiguation(bookings, timeZoneForMatch)}. Pregúntale cuál quiere reagendar y vuelve a llamar indicando su hora actual en "hora_local_actual".`
          }
        } else {
          bookingId = bookings[0].id
        }
      }
      const sessions = eventType.ai?.sessions || []
      let session: CalendarToolSession | undefined
      if (sessions.length > 0 && input?.sesion_id) session = sessions.find(s => s.id === input.sesion_id)
      const realSlots = await getRealSlots(eventType, newStartISO, session?.durationMinutes)
      if (!realSlots.some(s => new Date(s).getTime() === new Date(newStartISO).getTime())) {
        return `${buildWrongSlotRejection(eventType, newStartISO, realSlots)} La cita original sigue intacta.`
      }
      const resolvedEventTypeName = resolveSessionName(eventType.name)
      const resolvedSessionName = session ? resolveSessionName(session.name) : undefined
      const displayName = resolvedSessionName ? `${resolvedEventTypeName} (${resolvedSessionName})` : resolvedEventTypeName
      await logNote(`📅 [Calendario IA]: Reagendando cita ${bookingId} de "${displayName}" a ${formatLocalDateTime(newStartISO, eventType.timezone || 'America/Mexico_City')}`)
      const cancelResult = await cancelBookingById(bookingId)
      if (!cancelResult.ok) return `No se pudo reagendar la cita: ${cancelResult.error}.`
      try {
        const res = await fetch(`${appBaseUrl}/api/booking/create`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            botId,
            eventTypeId: eventType.id,
            contactId,
            startISO: newStartISO,
            eventTypeNameOverride: resolvedEventTypeName,
            sessionName: resolvedSessionName,
            sessionDurationMinutes: session?.durationMinutes,

            skipConfirmationFlowTrigger: true
          })
        })
        const data = await res.json()
        if (!res.ok) return `La cita anterior ya se canceló, pero no se pudo crear la nueva: ${data.error || 'error desconocido'}. Ofrécele al cliente agendar de nuevo con agendar_cita.`
        const followUp = await runFollowUp(eventType.notifications?.rescheduleFlowId, eventType.notifications?.reschedulePrompt)
        const horaLegible = formatLocalDateTime(newStartISO, eventType.timezone || 'America/Mexico_City')
        return `Cita reagendada con éxito para "${displayName}" el ${horaLegible}.${followUp}`
      } catch (err: any) {
        return `La cita anterior ya se canceló, pero no se pudo crear la nueva: ${err.message || 'error desconocido'}. Ofrécele al cliente agendar de nuevo con agendar_cita.`
      }
    }

    return `Herramienta desconocida: ${name}.`
  }
}
