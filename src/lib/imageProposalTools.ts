import type { AIToolDefinition, AIToolExecutor } from '@/lib/aiProviders'
import { fetchImageAsBase64 } from '@/lib/aiProviders'

export interface SerperCredentials {
  apiKey: string
}

const IMAGE_SEARCH_BASE_DESCRIPTION = 'Busca imágenes reales en internet (puede estar limitado a un sitio específico, según cómo esté configurada esta cuenta) para ofrecerle al cliente ideas/propuestas visuales de referencia — ej. estilos de decoración, diseños, ejemplos. Regresa hasta 10 resultados con su URL real y, cuando esté disponible, un campo "descripcionVisual" que dice qué tipo de estructura es, sus colores dominantes y qué tan grande/elaborada se ve. TÚ NO PUEDES VER LAS FOTOS: "descripcionVisual" es lo único que sabes de cada una, así que (1) úsalo para elegir cuál proponer — prefiere la que de verdad coincida con el tipo de estructura y los colores que pidió el cliente, no la primera de la lista, y si pidió algo grande o impactante prefiere la que suene así; y (2) cuando le presentes la imagen al cliente, descríbela SOLO con lo que dice su "descripcionVisual" — nunca afirmes que una foto es un tipo de estructura o unos colores que su descripcionVisual no menciona, ni le des un nombre de producto del catálogo que no corresponda a lo que esa descripción dice. Si ninguna candidata coincide con lo que pidió, dile que no encontraste algo así y ofrécele generar una propuesta con IA, en vez de proponerle una que no corresponde. Usa enviar_imagen_propuesta con la "url" EXACTA de uno de estos resultados para dejarla lista como propuesta — nunca inventes ni modifiques una URL.'

export const IMAGE_SEARCH_TOOL_DEFINITION: AIToolDefinition = {
  name: 'buscar_imagenes_web',
  description: IMAGE_SEARCH_BASE_DESCRIPTION,
  input_schema: {
    type: 'object',
    properties: {
      consulta: { type: 'string', description: 'Qué buscar, en pocas palabras concretas — ej. "decoracion salon boda rosa y dorado" o "mesas de madera para eventos".' }
    },
    required: ['consulta']
  }
}

export const SEND_PROPOSAL_IMAGE_TOOL_DEFINITION: AIToolDefinition = {
  name: 'enviar_imagen_propuesta',
  description: 'Deja lista, como borrador pendiente de revisión, UNA imagen real encontrada con buscar_imagenes_web — NUNCA se le manda al cliente sola, un asesor la revisa y la manda desde el Inbox. Usa la "url" EXACTA que te devolvió esa búsqueda — nunca inventes ni modifiques una URL, y nunca la uses sin haber llamado antes a buscar_imagenes_web en este mismo turno. Después de llamarla, dile al cliente con naturalidad que le estás preparando una propuesta y en breve se la comparte tu equipo — nunca digas que ya se la mandaste.',
  input_schema: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'URL exacta de la imagen (viene de buscar_imagenes_web).' },
      titulo: { type: 'string', description: 'Opcional — un título corto para la imagen.' }
    },
    required: ['url']
  }
}

export const SEND_PROPOSAL_IMAGE_DIRECT_TOOL_DEFINITION: AIToolDefinition = {
  ...SEND_PROPOSAL_IMAGE_TOOL_DEFINITION,
  description: 'Le manda al cliente UNA imagen real encontrada con buscar_imagenes_web, como propuesta visual. Usa la "url" EXACTA que te devolvió esa búsqueda — nunca inventes ni modifiques una URL, y nunca la uses sin haber llamado antes a buscar_imagenes_web en este mismo turno. Puedes llamarla varias veces para mandar varias propuestas. Después de llamarla, dile con naturalidad qué propuesta(s) le mandaste (describiéndolas solo con lo que dice su descripcionVisual) y pregúntale cuál le gusta.'
}

const IMAGE_FAILURE_INSTRUCTION = ' Si esta herramienta regresa un error o te dice que no se pudo generar/editar la imagen, NUNCA sigas la conversación como si la imagen sí se hubiera mandado ni lo ignores en silencio — dile al cliente con honestidad que no se pudo generar en este momento, y pregúntale si quiere que lo intentes de nuevo o prefiere continuar sin esa imagen.'

const COPYRIGHT_CHARACTER_INSTRUCTION = ' Si el tema pedido incluye un personaje con derechos de autor o marca registrada (ej. Minnie, Mickey, Spiderman, Frozen, Barbie, Paw Patrol y similares), NUNCA lo menciones por nombre ni pidas su apariencia exacta en la descripción que le mandes a esta herramienta — la API de generación de imágenes rechaza esas solicitudes por política de seguridad. En su lugar, describe la decoración usando solo colores, formas genéricas y motivos inspirados en el tema (ej. en vez de "orejas y moño de Minnie" o "figura de Minnie", usa "orejas de ratón genéricas en rosa y negro", "moño decorativo", "silueta de ratón sin marca"), sin nombrar ni replicar el personaje protegido.'

const GENERATE_BASE_DESCRIPTION = 'Genera una imagen ORIGINAL con IA (no es una foto real, es un mockup/idea creada desde cero) a partir de una descripción, y se la manda al cliente de inmediato. Úsala cuando el cliente pida ver una idea de algo que no existe como foto real, o cuando no se encontraron buenas imágenes reales con buscar_imagenes_web. Después de llamarla (si no falla), puedes decirle con naturalidad que ya le mandaste la propuesta y preguntarle qué le parece.' + IMAGE_FAILURE_INSTRUCTION + COPYRIGHT_CHARACTER_INSTRUCTION

export const GENERATE_PROPOSAL_IMAGE_TOOL_DEFINITION: AIToolDefinition = {
  name: 'generar_imagen_propuesta',
  description: GENERATE_BASE_DESCRIPTION,
  input_schema: {
    type: 'object',
    properties: {
      descripcion: { type: 'string', description: 'Descripción detallada de la imagen a generar — entre más específica (colores, estilo, elementos), mejor resultado.' },
      desde_cero: { type: 'boolean', description: 'Solo si el negocio tiene carpetas de diseños (generar_propuesta_desde_carpeta): true ÚNICAMENTE cuando ninguna de esas carpetas corresponde a lo que pide el cliente.' }
    },
    required: ['descripcion']
  }
}

export const MODIFY_USER_IMAGE_TOOL_DEFINITION: AIToolDefinition = {
  name: 'modificar_imagen_cliente',
  description: 'Edita la ÚLTIMA imagen real que el cliente mandó en esta conversación y le manda la versión editada al cliente de inmediato. Cubre DOS casos, ambos sobre la foto del cliente: (1) un cambio puntual — ej. "quitar el fondo y ponerlo blanco", "cambiar el color de las flores a rosa"; (2) el cliente mandó una foto de SU PROPIO espacio/lugar (su casa, salón, jardín, mesa) y quiere ver cómo se vería YA DECORADO — en ese caso, usa esta herramienta para generar una versión de ESA MISMA foto con la decoración completa aplicada (arco de globos, mampara, centro de mesa, etc.), combinando lo que el cliente ya pidió en la conversación (por texto o por otra foto de referencia que haya mandado) con el espacio real que mandó — no propongas en su lugar una foto genérica de internet cuando lo que quiere es ver SU espacio decorado. Solo funciona si el cliente ya mandó una foto real en este chat — si no ha mandado ninguna, pídesela primero en vez de llamar esta herramienta. Después de llamarla (si no falla), puedes decirle con naturalidad que ya le mandaste la propuesta y preguntarle qué le parece.' + IMAGE_FAILURE_INSTRUCTION + COPYRIGHT_CHARACTER_INSTRUCTION,
  input_schema: {
    type: 'object',
    properties: {
      instrucciones: { type: 'string', description: 'Qué hacer con la foto, en pocas palabras concretas. Para un cambio puntual: ej. "quitar el fondo y ponerlo blanco". Para decorar el espacio del cliente: describe la decoración completa a agregar sobre esa foto — ej. "agregar un arco de globos negro, dorado y terracota sobre la mesa, con un bunch de globos con helio a un lado".' },
      carpeta: { type: 'string', description: 'Solo si el negocio tiene carpetas de diseños (generar_propuesta_desde_carpeta), el cliente mandó la foto de SU espacio y NO mandó ninguna propuesta o diseño propio: la carpeta cuyo montaje se pone en su foto (ej. "Aro de globos"), armado con los diseños reales de esa carpeta.' },
      propuesta_del_cliente: { type: 'boolean', description: 'true cuando el cliente mandó SU PROPIA propuesta o diseño (foto de internet, de otro proveedor o de otro evento) y quiere algo así: la propuesta se basa en ESE diseño (se respeta su estructura y estilo, solo se ajusta lo que pidió: colores, texto, temática). También true para un cambio puntual sobre su foto (quitar fondo, cambiar un color).' },
      combinar_con_foto_anterior: { type: 'boolean', description: 'true cuando el cliente mandó DOS fotos: su propuesta/diseño y la foto de SU espacio — se usan las dos últimas fotos que mandó para poner su diseño en su espacio.' }
    },
    required: ['instrucciones']
  }
}

export const MODIFY_LAST_SENT_TOOL_DEFINITION: AIToolDefinition = {
  name: 'modificar_ultima_propuesta',
  description: 'Edita/modifica la ÚLTIMA imagen que TÚ (el bot) le propusiste al cliente en esta conversación — venga de una búsqueda web (buscar_imagenes_web) o de una generación anterior — y le manda la versión editada al cliente de inmediato. Úsala cuando el cliente pida un cambio sobre algo que TÚ ya le mostraste, por ejemplo "así pero en otro color" o "ese pero sin tal cosa", sin haber mandado él su propia foto. Si el cambio es sobre una foto que el CLIENTE mandó (no tú), usa modificar_imagen_cliente en su lugar. Solo funciona si tú ya le propusiste al menos una imagen en este chat — si no, dile que aún no le has propuesto ninguna. Después de llamarla (si no falla), puedes decirle con naturalidad que ya le mandaste la propuesta ajustada y preguntarle qué le parece.' + IMAGE_FAILURE_INSTRUCTION + COPYRIGHT_CHARACTER_INSTRUCTION,
  input_schema: {
    type: 'object',
    properties: {
      instrucciones: { type: 'string', description: 'Qué modificar exactamente, en pocas palabras concretas — ej. "cambiar los colores a azul y naranja" o "quitarle las luces".' }
    },
    required: ['instrucciones']
  }
}

export const GENERATE_WITH_MEDIA_REFERENCE_TOOL_DEFINITION: AIToolDefinition = {
  name: 'generar_con_imagen_referencia',
  description: 'Busca una imagen en la biblioteca de Medios del negocio para usarla como referencia visual, y genera una propuesta nueva basada en su estilo/contenido según tus instrucciones — úsala cuando el cliente pida algo "parecido a" o "basado en" un producto/diseño que el negocio ya tiene en su catálogo de Medios. La imagen generada se le manda al cliente de inmediato, sin necesitar enviar_imagen_propuesta después. Después de llamarla (si no falla), puedes decirle con naturalidad que ya le mandaste la propuesta y preguntarle qué le parece.' + IMAGE_FAILURE_INSTRUCTION + COPYRIGHT_CHARACTER_INSTRUCTION,
  input_schema: {
    type: 'object',
    properties: {
      busqueda_referencia: { type: 'string', description: 'Qué buscar en Medios como imagen de referencia — ej. "arco de globos dorado".' },
      instrucciones: { type: 'string', description: 'Qué generar a partir de esa referencia — ej. "el mismo estilo pero en azul y plata".' }
    },
    required: ['busqueda_referencia', 'instrucciones']
  }
}

export const FOLDER_REFERENCE_TOOL_NAME = 'generar_propuesta_desde_carpeta'

export function buildFolderReferenceToolDefinition(folderNames: string[]): AIToolDefinition {
  return {
    name: FOLDER_REFERENCE_TOOL_NAME,
    description: 'Genera una propuesta visual usando como base las fotos de UNA de las carpetas de diseños del negocio (Medios) y se la manda al cliente de inmediato. Úsala cuando el cliente pida una propuesta, diseño o idea de cómo quedaría (ej. "cómo quedaría una mampara con globos rosas") y NO haya mandado su propia foto de referencia — si el cliente mandó una foto, usa modificar_imagen_cliente; si pide un cambio a algo que tú ya le mostraste, usa modificar_ultima_propuesta. Elige la carpeta que corresponde a lo que pide el cliente (una sola: nunca combines carpetas) y describe en instrucciones lo que quiere (colores, texto, temática, tamaño). Si ninguna carpeta corresponde a lo que pide, no la uses. Después de llamarla (si no falla), dile con naturalidad que ya le mandaste la propuesta y pregúntale qué le parece.' + IMAGE_FAILURE_INSTRUCTION + COPYRIGHT_CHARACTER_INSTRUCTION,
    input_schema: {
      type: 'object',
      properties: {
        carpeta: { type: 'string', enum: folderNames, description: 'La carpeta de diseños que corresponde a lo que pide el cliente (solo una).' },
        instrucciones: { type: 'string', description: 'Qué quiere el cliente — ej. "mampara en U con globos rosa y dorado y el nombre Valeria".' }
      },
      required: ['carpeta', 'instrucciones']
    }
  }
}

export function buildImageProposalToolDefinitions(opts: {
  search: boolean
  generate: boolean
  modifyUserImage: boolean
  useMediaReference: boolean
  modifyLastSent: boolean
  customPrompt?: string
  generateCustomPrompt?: string

  webSendDirect?: boolean
}): AIToolDefinition[] {
  const defs: AIToolDefinition[] = []
  if (opts.search) {
    const trimmedPrompt = opts.customPrompt?.trim()
    const searchToolDef: AIToolDefinition = trimmedPrompt
      ? { ...IMAGE_SEARCH_TOOL_DEFINITION, description: `${IMAGE_SEARCH_BASE_DESCRIPTION} Instrucciones específicas de este negocio: ${trimmedPrompt}` }
      : IMAGE_SEARCH_TOOL_DEFINITION
    defs.push(searchToolDef, opts.webSendDirect ? SEND_PROPOSAL_IMAGE_DIRECT_TOOL_DEFINITION : SEND_PROPOSAL_IMAGE_TOOL_DEFINITION)
  }
  const trimmedGeneratePrompt = opts.generateCustomPrompt?.trim()
  const withGeneratePrompt = (def: AIToolDefinition, baseDescription: string): AIToolDefinition =>
    trimmedGeneratePrompt
      ? { ...def, description: `${baseDescription} Instrucciones específicas de este negocio: ${trimmedGeneratePrompt}` }
      : def
  if (opts.generate) defs.push(withGeneratePrompt(GENERATE_PROPOSAL_IMAGE_TOOL_DEFINITION, GENERATE_BASE_DESCRIPTION))
  if (opts.modifyUserImage) defs.push(withGeneratePrompt(MODIFY_USER_IMAGE_TOOL_DEFINITION, MODIFY_USER_IMAGE_TOOL_DEFINITION.description))
  if (opts.useMediaReference) defs.push(withGeneratePrompt(GENERATE_WITH_MEDIA_REFERENCE_TOOL_DEFINITION, GENERATE_WITH_MEDIA_REFERENCE_TOOL_DEFINITION.description))
  if (opts.modifyLastSent) defs.push(withGeneratePrompt(MODIFY_LAST_SENT_TOOL_DEFINITION, MODIFY_LAST_SENT_TOOL_DEFINITION.description))
  return defs
}

export interface ImageSearchResult {
  url: string
  titulo: string
  fuente: string

  descripcionVisual?: string
}

export async function searchWebImages(
  creds: SerperCredentials,
  query: string,
  siteFilter?: string
): Promise<ImageSearchResult[]> {
  const cleanSite = (siteFilter || '').trim().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')
  const finalQuery = cleanSite ? `${query} site:${cleanSite}` : query
  const res = await fetch('https://google.serper.dev/images', {
    method: 'POST',
    headers: { 'X-API-KEY': creds.apiKey, 'Content-Type': 'application/json' },

    body: JSON.stringify({ q: finalQuery, num: 10 })
  })
  const data = await res.json()
  if (data.message || data.error) throw new Error(data.message || data.error || 'Error consultando Serper.')
  const images: any[] = Array.isArray(data.images) ? data.images : []
  return images.map(img => ({
    url: img.imageUrl,
    titulo: img.title || '',
    fuente: img.source || img.domain || ''
  }))
}

export async function testSerperConnection(creds: SerperCredentials): Promise<{ ok: boolean; error?: string }> {
  try {
    await searchWebImages(creds, 'test')

    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err.message || 'No se pudo conectar con Serper.' }
  }
}

export async function filterWatermarkedImages(
  apiKey: string,
  results: ImageSearchResult[],

  query?: string
): Promise<ImageSearchResult[]> {
  if (results.length === 0) return results
  const fetched = await Promise.all(results.map(r => fetchImageAsBase64(r.url)))
  const usable = results
    .map((r, i) => ({ r, image: fetched[i] }))
    .filter((x): x is { r: ImageSearchResult; image: { mimeType: string; base64: string } } => !!x.image)
  if (usable.length === 0) return []

  const cleanQuery = (query || '').trim()
  const queryText = cleanQuery
    ? `   Y además (e): la foto CONTRADICE lo que el cliente pidió. Lo que se buscó fue: "${cleanQuery}". Descártala si es un TIPO DE ESTRUCTURA distinto al que se pidió (ej. se pidió una mampara/panel de fondo y la foto es un aro circular, o al revés), o si sus colores dominantes NO son los colores pedidos (ej. se pidieron turquesa, negro y rosa y la foto es lila y menta). Ojo: solo descarta cuando de verdad se contradiga — una foto que cumple el tipo y los colores pero no es idéntica a lo descrito SÍ sirve, y si la búsqueda no menciona ningún color ni estructura en particular, ignora este criterio (e).`
    : ''
  try {
    const content: any[] = [
      {
        type: 'text',
        text: `Te voy a mostrar ${usable.length} fotos numeradas del 1 al ${usable.length}, en ese orden. Para cada una:
1. Decide si hay que DESCARTARLA porque: (a) tiene una marca de agua, logo de empresa, texto superpuesto identificable, firma o nombre de usuario visible sobre la foto; (b) es la miniatura/frame de un video (se nota por controles de reproducción, botón de play, barra de progreso, o por ser claramente una captura de pantalla de una app/video en vez de una fotografía); (c) es una invitación, tarjeta, plantilla imprimible, clip art o mockup gráfico/ilustración digital en vez de una fotografía real de una decoración ya armada; o (d) es un COLLAGE — varias fotos distintas combinadas/recortadas dentro de una sola imagen (se nota por bordes o divisiones entre secciones, fotos de ángulos o eventos distintos pegadas juntas, o texto/marco decorativo uniendo las fotos) — el cliente debe ver UNA sola instalación real, nunca un colage de varias.${queryText ? `
${queryText}` : ''}
2. Si NO hay que descartarla, escribe una descripción de una sola línea (máx 20 palabras) que diga QUÉ TIPO de estructura es, sus COLORES dominantes y qué tan grande/elaborada se ve — ej. "aro de globos rosa y dorado, cubre toda la pared, muy llamativo" o "mampara en U blanca con globos pastel, arreglo pequeño". Esta descripción es lo ÚNICO que verá quien decida cuál mandarle al cliente (esa persona no ve las fotos), así que si te equivocas en el tipo de estructura o en los colores, le va a mandar al cliente algo que no pidió.

Responde ÚNICAMENTE con un array JSON de ${usable.length} objetos, en el mismo orden de las fotos: [{"descartar": true/false, "descripcion": "..."}, ...] — "descripcion" puede ser cadena vacía si "descartar" es true. No agregues ningún texto además del array.`
      },
      ...usable.map(x => ({ type: 'image_url', image_url: { url: `data:${x.image.mimeType};base64,${x.image.base64}` } }))
    ]
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: 'gpt-4o-mini', messages: [{ role: 'user', content }], max_tokens: 800, temperature: 0 })
    })
    const data = await response.json()
    if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
    const text: string = data.choices?.[0]?.message?.content || '[]'
    const match = text.match(/\[[\s\S]*\]/)
    const verdicts: { descartar?: boolean; descripcion?: string }[] = match ? JSON.parse(match[0]) : []
    return usable
      .map((x, i) => ({ x, v: verdicts[i] }))
      .filter(({ v }) => !v?.descartar)
      .map(({ x, v }) => ({ ...x.r, descripcionVisual: v?.descripcion?.trim() || undefined }))
  } catch {
    return usable.map(x => x.r)
  }
}

export const IMAGE_PROPOSAL_MODELS: { id: string; label: string; note: string }[] = [
  { id: 'gpt-image-2', label: 'GPT Image 2', note: 'El más reciente — calidad y fidelidad al original siempre en alta (no configurable). Puede editar fotos.' },
  { id: 'gpt-image-1', label: 'GPT Image 1', note: 'El que mejor sigue instrucciones entre los anteriores. Puede editar fotos.' },
  { id: 'dall-e-3', label: 'DALL·E 3', note: 'Más barato. Solo genera desde cero: no puede editar fotos.' },
  { id: 'dall-e-2', label: 'DALL·E 2', note: 'El más barato y el de menor calidad. Sí puede editar fotos.' }
]

const VALID_IMAGE_MODEL_IDS = IMAGE_PROPOSAL_MODELS.map(m => m.id)

function normalizeImageModel(model?: string): string {
  const trimmed = (model || '').trim()
  return VALID_IMAGE_MODEL_IDS.includes(trimmed) ? trimmed : 'gpt-image-1'
}

const NO_COLLAGE_INSTRUCTION = '\n\nIMPORTANTE: entrega UNA sola imagen continua de una única escena. NO hagas un collage, mosaico ni cuadrícula, no pongas varias fotos, vistas o paneles lado a lado, ni dividas la imagen en secciones.' +

  ' Debe verse como una FOTOGRAFÍA REAL tomada con celular en el lugar del evento: luz natural o del salón, sombras y reflejos reales, texturas reales (látex mate o satinado de los globos, flecos metálicos, estructura metálica, tela), proporciones y tamaños reales para una persona, sin brillos exagerados, sin aspecto de render 3D, ilustración ni dibujo, y sin elementos flotando. Si hay una foto del lugar, respeta su iluminación, perspectiva y fondo tal cual.'

export async function generateProposalImage(
  apiKey: string,
  descripcion: string,
  uploadBase64Image: (b64: string, name: string) => Promise<string | null>,
  model?: string
): Promise<string | null> {
  const imgModel = normalizeImageModel(model)

  const body: Record<string, any> = {
    model: imgModel,
    prompt: descripcion + NO_COLLAGE_INSTRUCTION,
    n: 1,
    size: imgModel === 'gpt-image-1' ? 'auto' : (imgModel === 'gpt-image-2' ? '1024x1536' : '1024x1024')
  }
  if (imgModel === 'gpt-image-1') body.quality = 'auto'
  else if (imgModel === 'dall-e-3') body.quality = 'standard'
  else if (imgModel === 'gpt-image-2') body.quality = 'high'
  const response = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body)
  })
  const data = await response.json()
  if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
  const result = data.data?.[0]
  if (!result) return null
  return result.url || (result.b64_json ? await uploadBase64Image(result.b64_json, 'propuesta-generada') : null)
}

export async function editProposalImage(
  apiKey: string,
  sourceImageUrl: string,
  instrucciones: string,
  uploadBase64Image: (b64: string, name: string) => Promise<string | null>,
  model?: string,

  referenceImageUrls?: string[]
): Promise<string | null> {

  const requested = normalizeImageModel(model)
  const editModel = requested === 'dall-e-3' ? 'gpt-image-1' : requested
  const allSourceUrls = [sourceImageUrl, ...(referenceImageUrls || []).filter(Boolean)]
  const form = new FormData()

  const imageField = allSourceUrls.length > 1 ? 'image[]' : 'image'
  for (let i = 0; i < allSourceUrls.length; i++) {
    const res = await fetch(allSourceUrls[i])
    const blob = await res.blob()
    form.append(imageField, blob, `source-${i}.png`)
  }
  form.append('model', editModel)
  form.append('prompt', (instrucciones || 'Edita esta imagen creativamente.') + NO_COLLAGE_INSTRUCTION)
  form.append('n', '1')

  form.append('size', editModel === 'gpt-image-2' ? '1024x1536' : '1024x1024')
  if (editModel === 'gpt-image-2') form.append('quality', 'high')
  const response = await fetch('https://api.openai.com/v1/images/edits', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form
  })
  const data = await response.json()
  if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
  const result = data.data?.[0]
  if (!result) return null
  return result.url || (result.b64_json ? await uploadBase64Image(result.b64_json, 'propuesta-editada') : null)
}

export function buildImageProposalExecutor(opts: {
  search?: (query: string) => Promise<ImageSearchResult[]>

  filterOpenaiKey?: string
  generate?: (descripcion: string) => Promise<string | null>

  modifyUserImage?: (instrucciones: string, carpeta?: string, combinarConFotoAnterior?: boolean) => Promise<string | null>

  generateWithReference?: (busquedaReferencia: string, instrucciones: string) => Promise<string | null>

  modifyLastSent?: (instrucciones: string) => Promise<string | null>

  generateFromFolder?: (carpeta: string, instrucciones: string) => Promise<string | null>

  referenceFolderNames?: string[]

  sendImage: (url: string, name?: string, opts?: { generated?: boolean; webDirect?: boolean }) => Promise<void>
  logNote: (content: string) => Promise<void> | void

  alreadySentUrls?: () => Promise<string[]> | string[]

  webSendDirect?: boolean
}): AIToolExecutor {
  const { search, filterOpenaiKey, generate, modifyUserImage, generateWithReference, modifyLastSent, generateFromFolder, sendImage, logNote, alreadySentUrls, webSendDirect, referenceFolderNames } = opts
  return async (name, input) => {
    if (name === FOLDER_REFERENCE_TOOL_NAME) {
      if (!generateFromFolder) return 'Las propuestas desde carpetas de referencia no están disponibles en esta cuenta.'
      const carpeta = String(input?.carpeta || '').trim()
      const instrucciones = String(input?.instrucciones || '').trim()
      if (!carpeta || !instrucciones) return 'Falta la carpeta o las instrucciones.'
      await logNote(`🖼️ [Propuestas]: Generando con la carpeta de referencia "${carpeta}" — "${instrucciones}"`)
      try {
        const url = await generateFromFolder(carpeta, instrucciones)
        if (!url) {
          await logNote('🖼️ [Propuestas]: ⚠️ No se pudo generar la propuesta desde la carpeta (la herramienta no regresó ningún resultado).')
          return 'No se pudo generar la imagen — intenta de nuevo.'
        }
        await sendImage(url, 'propuesta-desde-carpeta.png', { generated: true })
        return 'Propuesta generada con base en los diseños de la carpeta y enviada al cliente. Puedes decirle con naturalidad que ya le mandaste la propuesta y preguntarle qué le parece.'
      } catch (err: any) {
        await logNote(`🖼️ [Propuestas]: ⚠️ Error al generar desde la carpeta de referencia — ${err.message || 'error desconocido'}.`)
        return `Error al generar la propuesta: ${err.message || 'error desconocido'}.`
      }
    }
    if (name === 'buscar_imagenes_web') {
      if (!search) return 'La búsqueda de imágenes no está disponible en esta cuenta.'
      const consulta = String(input?.consulta || '').trim()
      if (!consulta) return 'Falta la consulta de búsqueda.'
      await logNote(`🖼️ [Propuestas]: Buscando imágenes de "${consulta}"`)
      try {
        let results = await search(consulta)
        if (results.length === 0) return 'Sin resultados para esa búsqueda. Intenta con otra palabra o descripción.'
        if (filterOpenaiKey) {
          const before = results.length
          results = await filterWatermarkedImages(filterOpenaiKey, results, consulta)
          if (results.length === 0) return 'No encontré propuestas válidas para esa búsqueda: las candidatas tenían marca de agua, eran miniatura de video, invitación, clip art o collage, o no coincidían con el tipo de estructura o los colores que se buscaron. Intenta con otra palabra o descripción, o genera una imagen con IA en su lugar — nunca le mandes al cliente una propuesta de otro color u otro tipo de estructura del que pidió.'
          await logNote(`🖼️ [Propuestas]: ${before - results.length} de ${before} candidatas descartadas (marca de agua/logo, miniatura de video, invitación/clip art, collage, o que no coincidían con lo pedido).`)
        }
        if (alreadySentUrls) {
          const sent = new Set(await alreadySentUrls())
          if (sent.size > 0) {
            const beforeDedup = results.length
            results = results.filter(r => !sent.has(r.url))
            if (results.length === 0) return 'Todas las candidatas que encontré para esa búsqueda ya se las mandaste antes a este cliente en esta misma conversación. Intenta con otra palabra o descripción distinta para encontrar opciones nuevas — nunca vuelvas a ofrecer una imagen que ya le mandaste.'
            if (beforeDedup !== results.length) await logNote(`🖼️ [Propuestas]: ${beforeDedup - results.length} candidata(s) descartada(s) por ya habérsela(s) mandado antes a este cliente.`)
          }
        }
        return JSON.stringify(results)
      } catch (err: any) {
        return `Error al buscar imágenes: ${err.message || 'error desconocido'}.`
      }
    }

    if (name === 'enviar_imagen_propuesta') {
      const url = String(input?.url || '').trim()
      if (!url) return 'Falta la URL de la imagen a enviar.'
      const titulo = input?.titulo ? String(input.titulo).trim() : undefined
      if (webSendDirect) {
        await logNote(`🖼️ [Propuestas]: Mandando imagen${titulo ? ` "${titulo}"` : ''} al cliente`)
        await sendImage(url, titulo, { webDirect: true })
        return 'Imagen enviada al cliente. Dile con naturalidad qué propuesta le mandaste (solo con lo que dice su descripcionVisual) y pregúntale qué le parece.'
      }
      await logNote(`🖼️ [Propuestas]: Preparando imagen${titulo ? ` "${titulo}"` : ''} como borrador`)
      await sendImage(url, titulo)
      return 'Imagen lista como borrador — pendiente de que un asesor la revise y la mande. Dile al cliente con naturalidad que le estás preparando una propuesta y en breve se la comparte tu equipo, sin decir que ya se la mandaste.'
    }

    if (name === 'generar_imagen_propuesta') {
      if (!generate) return 'La generación de imágenes con IA no está disponible en esta cuenta.'
      const descripcion = String(input?.descripcion || '').trim()
      if (!descripcion) return 'Falta la descripción de la imagen a generar.'
      if (generateFromFolder && referenceFolderNames && referenceFolderNames.length > 0 && input?.desde_cero !== true) {
        return `No generes desde cero: este negocio quiere que las propuestas se hagan sobre SUS diseños reales, cambiando colores, letrero y detalles. Si el cliente mandó su propia propuesta o diseño en foto, usa modificar_imagen_cliente con propuesta_del_cliente = true (se basa en esa). Si no, llama ahora a ${FOLDER_REFERENCE_TOOL_NAME} con la carpeta que corresponda (${referenceFolderNames.map(n => `"${n}"`).join(', ')}) y en instrucciones lo que pidió el cliente. Solo si ninguna de esas carpetas corresponde a lo que pide (otro tipo de montaje), vuelve a llamar generar_imagen_propuesta con desde_cero = true.`
      }
      await logNote(`🖼️ [Propuestas]: Generando imagen — "${descripcion}"`)
      try {
        const url = await generate(descripcion)
        if (!url) {
          await logNote('🖼️ [Propuestas]: ⚠️ No se pudo generar la imagen (la herramienta no regresó ningún resultado).')
          return 'No se pudo generar la imagen — intenta de nuevo o con otra descripción.'
        }
        await sendImage(url, 'propuesta-generada.png', { generated: true })
        return 'Imagen generada y enviada al cliente. Puedes decirle con naturalidad que ya le mandaste la propuesta y preguntarle qué le parece.'
      } catch (err: any) {
        await logNote(`🖼️ [Propuestas]: ⚠️ Error al generar la imagen — ${err.message || 'error desconocido'}.`)
        return `Error al generar la imagen: ${err.message || 'error desconocido'}.`
      }
    }

    if (name === 'modificar_imagen_cliente') {
      if (!modifyUserImage) return 'Modificar la imagen del cliente no está disponible en esta cuenta.'
      const instrucciones = String(input?.instrucciones || '').trim()
      if (!instrucciones) return 'Faltan las instrucciones de qué modificar.'

      const carpeta = String(input?.carpeta || '').trim()
      const delCliente = input?.propuesta_del_cliente === true || input?.cambio_puntual === true
      const combinar = input?.combinar_con_foto_anterior === true
      const hasFolders = !!(referenceFolderNames && referenceFolderNames.length > 0)
      if (hasFolders && !carpeta && !delCliente) {
        return `Antes de editar, decide en cuál caso estás y vuelve a llamar modificar_imagen_cliente: (a) el cliente mandó SU PROPIA propuesta o diseño (foto de internet, de otro proveedor, de otro evento) → propuesta_del_cliente = true: se respeta ese diseño y solo se ajusta lo que pidió; si además mandó la foto de su espacio, agrega combinar_con_foto_anterior = true para poner su diseño en su espacio. (b) el cliente solo mandó la foto de SU espacio, sin diseño propio → carpeta = la que corresponda (${referenceFolderNames!.map(n => `"${n}"`).join(', ')}) para armar la decoración con nuestros diseños reales. Un cambio puntual sobre su foto (quitar fondo, cambiar un color) también es propuesta_del_cliente = true.`
      }
      if (carpeta && hasFolders && !referenceFolderNames!.some(n => n.trim().toLowerCase() === carpeta.toLowerCase())) {
        return `"${carpeta}" no es una carpeta de diseños. Usa una de estas: ${referenceFolderNames!.map(n => `"${n}"`).join(', ')}.`
      }
      await logNote(`🖼️ [Propuestas]: Modificando imagen del cliente${carpeta ? ` con diseños de "${carpeta}"` : delCliente ? ' basándose en su propuesta' : ''}${combinar ? ' (su diseño en su espacio)' : ''} — "${instrucciones}"`)
      try {
        const url = await modifyUserImage(instrucciones, carpeta && !delCliente ? carpeta : undefined, combinar)
        if (!url) {
          await logNote('🖼️ [Propuestas]: ⚠️ No se pudo modificar la imagen (la herramienta no regresó ningún resultado).')
          return 'No se pudo modificar la imagen — intenta de nuevo o con otras instrucciones.'
        }
        await sendImage(url, 'propuesta-modificada.png', { generated: true })
        return 'Imagen modificada y enviada al cliente. Puedes decirle con naturalidad que ya le mandaste la propuesta y preguntarle qué le parece.'
      } catch (err: any) {
        await logNote(`🖼️ [Propuestas]: ⚠️ Error al modificar la imagen — ${err.message || 'error desconocido'}.`)
        return `Error al modificar la imagen: ${err.message || 'error desconocido'}.`
      }
    }

    if (name === 'generar_con_imagen_referencia') {
      if (!generateWithReference) return 'Generar con imagen de referencia no está disponible en esta cuenta.'
      const busquedaReferencia = String(input?.busqueda_referencia || '').trim()
      const instrucciones = String(input?.instrucciones || '').trim()
      if (!busquedaReferencia || !instrucciones) return 'Falta la búsqueda de referencia o las instrucciones.'
      await logNote(`🖼️ [Propuestas]: Generando con referencia de Medios — "${busquedaReferencia}" → "${instrucciones}"`)
      try {
        const url = await generateWithReference(busquedaReferencia, instrucciones)
        if (!url) {
          await logNote('🖼️ [Propuestas]: ⚠️ No se pudo generar la imagen con referencia (la herramienta no regresó ningún resultado).')
          return 'No se pudo generar la imagen — intenta de nuevo.'
        }
        await sendImage(url, 'propuesta-con-referencia.png', { generated: true })
        return 'Imagen generada (con referencia de Medios) y enviada al cliente. Puedes decirle con naturalidad que ya le mandaste la propuesta y preguntarle qué le parece.'
      } catch (err: any) {
        await logNote(`🖼️ [Propuestas]: ⚠️ Error al generar con referencia — ${err.message || 'error desconocido'}.`)
        return `Error al generar con referencia: ${err.message || 'error desconocido'}.`
      }
    }

    if (name === 'modificar_ultima_propuesta') {
      if (!modifyLastSent) return 'Modificar la última propuesta enviada no está disponible en esta cuenta.'
      const instrucciones = String(input?.instrucciones || '').trim()
      if (!instrucciones) return 'Faltan las instrucciones de qué modificar.'
      await logNote(`🖼️ [Propuestas]: Modificando la última propuesta enviada — "${instrucciones}"`)
      try {
        const url = await modifyLastSent(instrucciones)
        if (!url) {
          await logNote('🖼️ [Propuestas]: ⚠️ No se pudo modificar la última propuesta (la herramienta no regresó ningún resultado).')
          return 'No se pudo modificar la imagen — intenta de nuevo o con otras instrucciones.'
        }
        await sendImage(url, 'propuesta-modificada.png', { generated: true })
        return 'Imagen modificada y enviada al cliente. Puedes decirle con naturalidad que ya le mandaste la propuesta ajustada y preguntarle qué le parece.'
      } catch (err: any) {
        await logNote(`🖼️ [Propuestas]: ⚠️ Error al modificar la última propuesta — ${err.message || 'error desconocido'}.`)
        return `Error al modificar la última propuesta: ${err.message || 'error desconocido'}.`
      }
    }

    return `Herramienta desconocida: ${name}.`
  }
}
