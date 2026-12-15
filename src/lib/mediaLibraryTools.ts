import type { AIToolDefinition, AIToolExecutor } from '@/lib/aiProviders'
import type { MediaSecurityRules, MediaChannelType } from '@/types'

export interface MediaToolItem {
  id: string
  name: string
  description: string
  folder_id: string | null
  url: string
  send_once_smart?: boolean

  file_type?: 'image' | 'document' | 'video'

  security_rules?: MediaSecurityRules | null
}

export interface MediaToolFolder {
  id: string
  name: string
}

const PERSONAL_EMAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.es', 'hotmail.com.mx',
  'outlook.com', 'outlook.es', 'live.com', 'live.com.mx', 'msn.com',
  'yahoo.com', 'yahoo.com.mx', 'yahoo.es', 'icloud.com', 'me.com', 'aol.com',
  'protonmail.com', 'proton.me'
])

export function isCorporateEmail(email: string | undefined | null): boolean {
  const trimmed = String(email || '').trim().toLowerCase()
  const at = trimmed.lastIndexOf('@')
  if (at === -1 || at === trimmed.length - 1) return false
  const domain = trimmed.slice(at + 1)
  return domain.length > 0 && !PERSONAL_EMAIL_DOMAINS.has(domain)
}

export interface MediaSendContext {

  channelType?: MediaChannelType | string
  contactEmail?: string | null
}

const CHANNEL_LABELS: Record<string, string> = { whatsapp: 'WhatsApp', email: 'Correo', facebook: 'Messenger', instagram: 'Instagram' }

export function checkMediaSecurityRules(item: { security_rules?: MediaSecurityRules | null }, ctx: MediaSendContext): string | null {
  const rules = item.security_rules
  if (!rules) return null
  const allowed = Array.isArray(rules.allowedChannels) ? rules.allowedChannels : []
  if (allowed.length > 0 && !(ctx.channelType && allowed.includes(ctx.channelType as MediaChannelType))) {
    return `Este documento tiene seguridad activada: solo se puede enviar por ${allowed.map(c => CHANNEL_LABELS[c] || c).join(' o ')}, y esta conversación no es por ese canal.`
  }
  if (rules.requireCorporateEmail && !isCorporateEmail(ctx.contactEmail)) {
    return 'Este documento tiene seguridad activada: solo se puede enviar si el correo del cliente es corporativo, y no se cumple esa condición.'
  }
  return null
}

export const MEDIA_SEARCH_TOOL_DEFINITION: AIToolDefinition = {
  name: 'buscar_imagenes_medios',
  description: 'Busca imágenes en la biblioteca de Medios del negocio por palabra clave, comparando contra el nombre y la descripción de cada imagen. Úsala para encontrar una foto de un producto/lugar/artículo que el cliente pida, o para identificar cuál imagen de la biblioteca coincide con una foto que el cliente acaba de mandar (compara lo que ves en su foto contra las descripciones que te regresa esta búsqueda). REGLA ESTRICTA: la búsqueda devuelve cualquier imagen que coincida con aunque sea UNA palabra, así que un resultado NO significa que sirva. Antes de mandar una, lee su nombre y descripción y confirma que muestra lo que el cliente pidió (mismo producto y mismos elementos); si solo coincide una palabra suelta (campo "coincidencia" parcial, ej. "globos plateados" en la foto de un picnic), NO la mandes. Si ninguna corresponde de verdad, no mandes nada y dile al cliente que no tienes una foto exacta de eso.',
  input_schema: {
    type: 'object',
    properties: {
      consulta: { type: 'string', description: 'Palabra o frase a buscar, ej. "mesa exterior blanca" o "globo número 5".' },
      carpeta: { type: 'string', description: 'Opcional — nombre exacto de una carpeta para limitar la búsqueda solo a esa carpeta.' }
    },
    required: ['consulta']
  }
}

export const MEDIA_SEND_IMAGE_TOOL_DEFINITION: AIToolDefinition = {
  name: 'enviar_imagen_medios',
  description: 'Manda al cliente UNA imagen específica de la biblioteca de Medios. Usa el "id" exacto que te devolvió buscar_imagenes_medios — nunca inventes un id. Solo mándala si su nombre y descripción corresponden de verdad a lo que el cliente pidió, y al comentarla describe SOLO lo que dicen su nombre y descripción: nunca le atribuyas detalles (tamaños, acabados, cantidades) que no estén ahí.',
  input_schema: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'ID exacto de la imagen a enviar (viene de buscar_imagenes_medios).' },
      reenviar: { type: 'boolean', description: 'Pon true SOLO si el cliente pidió explícitamente volver a ver fotos que ya se le mandaron en esta conversación. Por default las fotos ya enviadas no se repiten.' }
    },
    required: ['id']
  }
}

export const MEDIA_SEND_FOLDER_TOOL_DEFINITION: AIToolDefinition = {
  name: 'enviar_carpeta_medios',
  description: 'Manda al cliente TODAS las imágenes de una carpeta completa de la biblioteca de Medios de una sola vez — úsala cuando el cliente pida ver "todo el catálogo"/"todas las opciones" de algo en vez de una sola imagen. Las fotos que ya se mandaron en esta conversación no se repiten. Mandar fotos nunca sustituye la respuesta: en tu mensaje responde siempre lo que el cliente preguntó.',
  input_schema: {
    type: 'object',
    properties: {
      carpeta: { type: 'string', description: 'Nombre exacto de la carpeta a enviar completa.' },
      reenviar: { type: 'boolean', description: 'Pon true SOLO si el cliente pidió explícitamente volver a ver fotos que ya se le mandaron en esta conversación. Por default las fotos ya enviadas no se repiten.' }
    },
    required: ['carpeta']
  }
}

export function buildMediaLibraryToolDefinitions(): AIToolDefinition[] {
  return [MEDIA_SEARCH_TOOL_DEFINITION, MEDIA_SEND_IMAGE_TOOL_DEFINITION, MEDIA_SEND_FOLDER_TOOL_DEFINITION]
}

export function searchMediaItems(
  items: MediaToolItem[],
  folders: MediaToolFolder[],
  query: string,
  folderName?: string
): (MediaToolItem & { folder_name: string | null })[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []

  let pool = items
  if (folderName?.trim()) {
    const folder = folders.find(f => f.name.toLowerCase() === folderName.trim().toLowerCase())
    pool = folder ? items.filter(i => i.folder_id === folder.id) : []
  }

  return pool
    .map(item => {
      const haystack = `${item.name} ${item.description}`.toLowerCase()
      const matches = words.filter(w => haystack.includes(w)).length
      return { item, matches }
    })
    .filter(s => s.matches > 0)
    .sort((a, b) => b.matches - a.matches)
    .slice(0, 10)
    .map(({ item }) => ({
      ...item,
      folder_name: folders.find(f => f.id === item.folder_id)?.name || null
    }))
}

export interface ResolvedMediaMarkers {
  cleanText: string
  imagesToSend: (MediaToolItem & { folder_name: string | null })[]
  notFound: string[]
}

export function extractImageMarkerNames(promptText: string): Set<string> {
  const names = new Set<string>()
  for (const m of promptText.matchAll(/\*\*([^*]+?)\*\*/g)) names.add(m[1].trim().toLowerCase())
  return names
}

export function resolveMediaMarkersInText(
  text: string,
  items: MediaToolItem[],
  folders: MediaToolFolder[],
  alreadySentOnceIds: string[] = [],

  allowedImageMarkerNames?: Set<string>
): ResolvedMediaMarkers {
  const imagesToSend: (MediaToolItem & { folder_name: string | null })[] = []
  const seenIds = new Set<string>()
  const notFound: string[] = []

  const addItem = (item: MediaToolItem) => {
    if (seenIds.has(item.id)) return
    if (item.send_once_smart && alreadySentOnceIds.includes(item.id)) return
    seenIds.add(item.id)
    imagesToSend.push({ ...item, folder_name: folders.find(f => f.id === item.folder_id)?.name || null })
  }

  let cleanText = text.replace(/\*\+([^*]+?)(?:\*\+|\+\*)/g, (_match, rawName) => {
    const folderName = String(rawName).trim()
    const folder = folders.find(f => f.name.toLowerCase() === folderName.toLowerCase())
    const folderItems = folder ? items.filter(i => i.folder_id === folder.id) : []
    if (!folder || folderItems.length === 0) notFound.push(`carpeta "${folderName}"`)
    else folderItems.forEach(addItem)
    return ''
  })

  cleanText = cleanText.replace(/\*\*([^*]+)\*\*/g, (_match, rawName) => {
    const imageName = String(rawName).trim()
    const item = items.find(i => i.name.toLowerCase() === imageName.toLowerCase())
    const allowed = !allowedImageMarkerNames || allowedImageMarkerNames.has(imageName.toLowerCase())
    if (item && allowed) { addItem(item); return '' }
    return imageName
  })

  cleanText = cleanText.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim()

  return { cleanText, imagesToSend, notFound }
}

export interface RewrittenMediaPrompt {
  rewrittenPrompt: string
  notFound: string[]
}

export function rewriteMediaMarkersInPrompt(
  promptText: string,
  items: MediaToolItem[],
  folders: MediaToolFolder[]
): RewrittenMediaPrompt {
  const notFound: string[] = []

  let rewrittenPrompt = promptText.replace(/\*\+([^*]+?)(?:\*\+|\+\*)/g, (_match, rawName) => {
    const folderName = String(rawName).trim()
    const folder = folders.find(f => f.name.toLowerCase() === folderName.toLowerCase())
    if (!folder) {
      notFound.push(`carpeta "${folderName}"`)
      return `[⚠️ instrucción rota: no existe la carpeta "${folderName}" en Medios]`
    }
    return `[cuando corresponda esta instrucción de negocio, LLAMA la herramienta enviar_carpeta_medios con carpeta="${folder.name}" — no escribas esto como texto en tu respuesta, solo ejecuta la herramienta]`
  })

  rewrittenPrompt = rewrittenPrompt.replace(/\*\*([^*]+?)\*\*/g, (_match, rawName) => {
    const imageName = String(rawName).trim()
    const item = items.find(i => i.name.toLowerCase() === imageName.toLowerCase())
    if (!item) return imageName
    return `[cuando corresponda esta instrucción de negocio, LLAMA la herramienta enviar_imagen_medios con id="${item.id}" — no escribas esto como texto en tu respuesta, solo ejecuta la herramienta]`
  })

  return { rewrittenPrompt, notFound }
}

export function buildSendOnceSmartPromptNote(
  items: MediaToolItem[],
  folders: MediaToolFolder[],
  alreadySentOnceIds: string[]
): string {
  const sendOnceItems = items.filter(i => i.send_once_smart)
  if (sendOnceItems.length === 0) return ''

  const describe = (item: MediaToolItem) => {
    const folderName = folders.find(f => f.id === item.folder_id)?.name
    return `"${item.name}"${item.description ? ` (${item.description})` : ''}${folderName ? ` [carpeta: ${folderName}]` : ''}`
  }

  const pending = sendOnceItems.filter(i => !alreadySentOnceIds.includes(i.id))
  const alreadySent = sendOnceItems.filter(i => alreadySentOnceIds.includes(i.id))

  const lines: string[] = []
  if (pending.length > 0) {
    lines.push(`Estas imágenes de Medios están marcadas para enviarse UNA VEZ de forma proactiva a este cliente, sin que él las pida — mándalas con la herramienta enviar_imagen_medios en el momento oportuno de la conversación: ${pending.map(describe).join(', ')}.`)
  }
  if (alreadySent.length > 0) {
    lines.push(`Estas otras ya se le mandaron antes a este cliente de forma automática — NO las vuelvas a mandar por tu cuenta, solo si el cliente la pide explícitamente: ${alreadySent.map(describe).join(', ')}.`)
  }
  return lines.join('\n')
}

export function buildMediaLibraryExecutor(opts: {
  items: MediaToolItem[]
  folders: MediaToolFolder[]
  sendImage: (item: MediaToolItem) => Promise<void>
  logNote: (content: string) => Promise<void> | void
  alreadySentOnceIds?: string[]
  markSentOnce?: (itemId: string) => void

  sendContext?: MediaSendContext

  getAlreadySentUrls?: () => Promise<string[]>
}): AIToolExecutor {
  const { items, folders, sendImage, logNote, alreadySentOnceIds = [], markSentOnce, sendContext = {} } = opts
  let sentUrlsCache: Set<string> | null = null
  const alreadySentInConversation = async (item: MediaToolItem): Promise<boolean> => {
    if (!opts.getAlreadySentUrls || !item.url) return false
    if (!sentUrlsCache) {
      try { sentUrlsCache = new Set(await opts.getAlreadySentUrls()) } catch { sentUrlsCache = new Set() }
    }
    return sentUrlsCache.has(item.url)
  }
  const ANSWER_REMINDER = ' Ahora, en tu mensaje, responde lo que el cliente preguntó en su último mensaje — las fotos no sustituyen esa respuesta.'

  const sendAndTrack = async (item: MediaToolItem): Promise<boolean> => {
    if (item.send_once_smart && alreadySentOnceIds.includes(item.id)) return false
    await sendImage(item)
    if (item.send_once_smart) markSentOnce?.(item.id)
    return true
  }
  return async (name, input) => {
    if (name === 'buscar_imagenes_medios') {
      const consulta = String(input?.consulta || '').trim()
      const carpeta = input?.carpeta ? String(input.carpeta) : undefined
      await logNote(`🖼️ [Medios]: Buscando "${consulta}"${carpeta ? ` en carpeta "${carpeta}"` : ''}`)
      const results = searchMediaItems(items, folders, consulta, carpeta)
      if (results.length === 0) return 'Sin resultados. No hay ninguna imagen en Medios que coincida con esa búsqueda.'

      const queryWords = consulta.toLowerCase().split(/\s+/).filter(Boolean)
      return JSON.stringify(results.map(r => {
        const haystack = `${r.name} ${r.description}`.toLowerCase()
        const matched = queryWords.filter(w => haystack.includes(w)).length
        return {
          id: r.id,
          nombre: r.name,
          descripcion: r.description,
          carpeta: r.folder_name,
          coincidencia: matched === queryWords.length ? 'completa' : `parcial (${matched} de ${queryWords.length} palabras)`
        }
      }))
    }

    if (name === 'enviar_imagen_medios') {
      const id = String(input?.id || '').trim()
      const item = items.find(i => i.id === id)
      if (!item) return `No existe ninguna imagen con id "${id}". Usa buscar_imagenes_medios primero para obtener un id real.`
      const blockedReason = checkMediaSecurityRules(item, sendContext)
      if (blockedReason) return blockedReason
      if (item.send_once_smart && alreadySentOnceIds.includes(item.id)) {
        return `La imagen "${item.name}" ya se le mandó antes a este cliente (está marcada "mandar una sola vez") — no se volvió a enviar.`
      }
      if (input?.reenviar !== true && await alreadySentInConversation(item)) {
        await logNote(`🖼️ [Medios]: "${item.name}" ya se había mandado en esta conversación — no se repitió`)
        return `La imagen "${item.name}" ya se le mandó antes en esta conversación — no se repitió (el cliente ya la tiene).${ANSWER_REMINDER}`
      }
      await logNote(`🖼️ [Medios]: Enviando imagen "${item.name}"`)
      await sendAndTrack(item)
      return `Imagen "${item.name}" enviada al cliente.${ANSWER_REMINDER}`
    }

    if (name === 'enviar_carpeta_medios') {
      const carpeta = String(input?.carpeta || '').trim()
      const folder = folders.find(f => f.name.toLowerCase() === carpeta.toLowerCase())
      if (!folder) return `No existe ninguna carpeta llamada "${carpeta}".`
      const folderItems = items.filter(i => i.folder_id === folder.id)
      if (folderItems.length === 0) return `La carpeta "${folder.name}" no tiene imágenes.`
      const repeated: MediaToolItem[] = []
      const toSend: MediaToolItem[] = []
      for (const item of folderItems) {
        if (input?.reenviar !== true && await alreadySentInConversation(item)) repeated.push(item)
        else toSend.push(item)
      }
      if (toSend.length === 0) {
        await logNote(`🖼️ [Medios]: Carpeta "${folder.name}" ya se había mandado en esta conversación — no se repitió`)
        return `Las fotos de la carpeta "${folder.name}" ya se le mandaron antes en esta conversación — no se repitieron (el cliente ya las tiene).${ANSWER_REMINDER}`
      }
      await logNote(`🖼️ [Medios]: Enviando carpeta completa "${folder.name}" (${toSend.length} imágenes)${repeated.length > 0 ? ` — ${repeated.length} ya enviada(s) antes, no se repiten` : ''}`)
      let sentCount = 0
      let blockedCount = 0
      for (const item of toSend) {
        if (checkMediaSecurityRules(item, sendContext)) { blockedCount++; continue }
        if (await sendAndTrack(item)) sentCount++
      }
      if (sentCount === 0 && blockedCount > 0) return `Ninguna imagen de "${folder.name}" se pudo enviar — todas tienen seguridad activada que no se cumple en esta conversación.`
      if (sentCount === 0) return `Todas las imágenes de "${folder.name}" ya se le habían mandado antes a este cliente (mandar una sola vez) — no se volvió a enviar ninguna.${ANSWER_REMINDER}`
      const skipped = toSend.length - sentCount - blockedCount + repeated.length
      return `Se enviaron ${sentCount} imágenes de la carpeta "${folder.name}" al cliente.${skipped > 0 ? ` (${skipped} ya se habían mandado antes y no se repitieron)` : ''}${blockedCount > 0 ? ` (${blockedCount} no se enviaron por seguridad)` : ''}${ANSWER_REMINDER}`
    }

    return `Herramienta desconocida: ${name}.`
  }
}
