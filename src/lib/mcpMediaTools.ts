import { lookup } from 'dns/promises'
import { isIP } from 'net'
import sharp from 'sharp'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { patchBotSettings } from '@/lib/botSettingsWrite'
import { optimizeImageIfPossible, extensionForContentType } from '@/lib/imageOptimize'
import type { McpToolDef } from '@/lib/mcpServer'

const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const MAX_REDIRECTS = 3

const normalizeName = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

type McpResult = { content: { type: 'text'; text: string }[]; isError?: boolean }
const text = (t: string, isError = false): McpResult => ({ content: [{ type: 'text', text: t }], isError })

const SOURCE_PROPS = {
  url: { type: 'string', description: 'URL pública (https) de la imagen. Usa esta o "base64".' },
  base64: { type: 'string', description: 'Contenido de la imagen en base64 (con o sin prefijo "data:image/...;base64,"). Recomendado solo para imágenes de hasta ~3 MB; para archivos más grandes usa "url".' },
  tipo_mime: { type: 'string', description: 'Solo con "base64" sin prefijo data: — ej. image/jpeg, image/png. Default image/jpeg.' }
}

export const MCP_MEDIA_TOOLS: McpToolDef[] = [
  {
    name: 'listar_carpetas_medios',
    description: 'Lista las carpetas de la biblioteca de Medios de este negocio y cuántos archivos tiene cada una.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'listar_medios',
    description: 'Busca archivos en la biblioteca de Medios por nombre y/o carpeta. Devuelve id, nombre, carpeta y URL (el id sirve para reemplazar una imagen con subir_medio).',
    inputSchema: {
      type: 'object',
      properties: {
        busqueda: { type: 'string', description: 'Parte del nombre (sin distinguir mayúsculas ni acentos).' },
        carpeta: { type: 'string', description: 'Nombre de la carpeta.' },
        limite: { type: 'integer', minimum: 1, maximum: 50, description: 'Máximo de resultados (default 20).' }
      }
    }
  },
  {
    name: 'subir_medio',
    description: 'Sube una imagen a la biblioteca de Medios (la que usa el bot para mandar fotos a los clientes). Se optimiza y se guarda igual que una subida desde el panel. Con "reemplazar_id" cambia la foto de un medio que ya existe (conserva nombre, carpeta y descripción) en vez de crear uno nuevo. NO le manda nada al cliente.',
    inputSchema: {
      type: 'object',
      properties: {
        ...SOURCE_PROPS,
        nombre: { type: 'string', description: 'Nombre del medio (el bot lo usa para buscarlo y como pie de foto). Obligatorio al crear uno nuevo.' },
        carpeta: { type: 'string', description: 'Carpeta destino; si no existe se crea. Sin carpeta queda suelto.' },
        descripcion: { type: 'string', description: 'Descripción para que el bot sepa cuándo usarla.' },
        reemplazar_id: { type: 'string', description: 'Id de un medio existente (ver listar_medios) para cambiarle la imagen.' }
      }
    }
  },
  {
    name: 'listar_elementos_cotizador',
    description: 'Lista los elementos del catálogo del Cotizador (id, nombre, precio) y cuántas fotos tiene cada uno, para elegir a cuál agregarle una imagen con subir_imagen_cotizador.',
    inputSchema: {
      type: 'object',
      properties: {
        busqueda: { type: 'string', description: 'Parte del nombre o categoría.' },
        limite: { type: 'integer', minimum: 1, maximum: 100, description: 'Máximo de resultados (default 30).' }
      }
    }
  },
  {
    name: 'subir_imagen_cotizador',
    description: 'Sube una imagen y la agrega a un elemento del catálogo del Cotizador. destino "galeria" (default) = foto de referencia del elemento; "reconocimiento" = foto que se le manda al modelo de visión para reconocer ese elemento en las fotos de los clientes (cuesta tokens en cada turno, úsala solo donde haga falta). Si el elemento ya tiene fotos, se agrega al final sin borrar las anteriores.',
    inputSchema: {
      type: 'object',
      properties: {
        ...SOURCE_PROPS,
        elemento: { type: 'string', description: 'Id exacto o nombre del elemento del catálogo (ver listar_elementos_cotizador).' },
        destino: { type: 'string', enum: ['galeria', 'reconocimiento'], description: '"galeria" (default) o "reconocimiento".' }
      },
      required: ['elemento']
    }
  }
  ,
  {
    name: 'agregar_elemento_cotizador',
    description: 'Agrega un elemento NUEVO al catálogo del Cotizador (nombre, precio, unidad, qué incluye y cómo reconocerlo), opcionalmente con fotos de referencia (URL de internet o la imagen en base64; en los dos casos se guarda una copia en el almacenamiento del negocio). Desde ese momento el bot y cotizar lo pueden usar con precio real. El precio SIEMPRE debe venir del usuario o del negocio — nunca lo inventes; confirma nombre y precio con el usuario antes de usarla. Si ya existe un elemento con ese nombre, no se duplica (usa subir_imagen_cotizador para agregarle fotos).',
    inputSchema: {
      type: 'object',
      properties: {
        nombre: { type: 'string', description: 'Nombre exacto con el que se va a cotizar (ej. "Arco de flores blancas").' },
        precio: { type: 'number', description: 'Precio por unidad que se le cobra al cliente.' },
        precio_compra: { type: 'number', description: 'Opcional: cuánto le cuesta al negocio comprarlo (por unidad). Se guarda como dato interno para ver el margen en el panel; el bot y el cliente nunca lo ven.' },
        link_compra: { type: 'string', description: 'Opcional: link de donde salió el precio de compra, para que el negocio lo pueda verificar. Solo se ve en el panel.' },
        unidad: { type: 'string', description: 'Qué es una unidad (ej. "pieza", "metro lineal"). Opcional.' },
        categoria: { type: 'string', description: 'Categoría para organizar el catálogo (ej. "Globos", "Estructura"). Opcional.' },
        descripcion: { type: 'string', description: 'Qué incluye. Opcional.' },
        como_reconocerlo: { type: 'string', description: 'Pistas para reconocerlo en una foto del cliente (forma, material, colores). Opcional pero recomendado.' },
        sinonimos: { type: 'array', items: { type: 'string' }, description: 'Otros nombres con los que se conoce (para encontrarlo con buscar_productos_catalogo). Opcional.' },
        material: { type: 'string', description: 'Material (madera, metal, tela…). Opcional.' },
        caracteristicas: { type: 'string', description: 'Características (forma, medida, color, con luz…). Opcional.' },
        fotos: { type: 'array', items: { type: 'string' }, description: 'Fotos de referencia, máximo 4. Cada una puede ser una URL https de internet o la imagen misma en base64 (con prefijo "data:image/...;base64,"). En los dos casos la imagen se descarga y se guarda en el almacenamiento del negocio (no queda como enlace). Se guardan como galería del elemento.' },
        fotos_para_reconocimiento: { type: 'boolean', description: 'true para que esas fotos también se usen para reconocer el elemento en las fotos de los clientes (cuesta tokens en cada turno; úsalo solo si es un elemento difícil de distinguir).' }
      },
      required: ['nombre', 'precio']
    }
  }
]

export const MCP_MEDIA_TOOL_NAMES = new Set(MCP_MEDIA_TOOLS.map(t => t.name))

function isPrivateOrReservedIp(ip: string): boolean {
  if (ip.includes(':')) {
    const lower = ip.toLowerCase()
    if (lower === '::1' || lower === '::') return true
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true
    if (lower.startsWith('::ffff:')) return isPrivateOrReservedIp(lower.slice(7))
    return false
  }
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some(n => Number.isNaN(n))) return false
  const [a, b] = parts
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

async function assertPublicHttpsUrl(raw: string): Promise<URL> {
  let u: URL
  try { u = new URL(raw) } catch { throw new Error('La URL no es válida.') }
  if (u.protocol !== 'https:') throw new Error('Solo se aceptan URLs https.')
  const host = u.hostname.toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) throw new Error('No se permiten hosts internos.')
  if (isIP(host)) {
    if (isPrivateOrReservedIp(host)) throw new Error('No se permiten direcciones IP internas.')
  } else {
    const resolved = await lookup(host, { all: true })
    if (resolved.some(r => isPrivateOrReservedIp(r.address))) throw new Error('No se permiten direcciones IP internas.')
  }
  return u
}

type LoadedImage = { buffer: Buffer; contentType: string; baseName: string }

async function loadImage(args: any): Promise<LoadedImage | { error: string }> {
  const url = String(args.url || '').trim()
  const b64raw = String(args.base64 || '').trim()
  if (!url && !b64raw) return { error: 'Manda la imagen: "url" (https pública) o "base64".' }
  if (url && b64raw) return { error: 'Manda solo una fuente: "url" o "base64", no las dos.' }

  let buffer: Buffer
  let contentType = 'image/jpeg'
  let baseName = 'imagen'

  if (url) {
    try {
      let current = await assertPublicHttpsUrl(url)
      let res: Response | null = null
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        res = await fetch(current.toString(), { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ChatbotProIA-MCP)' } })
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
          current = await assertPublicHttpsUrl(new URL(res.headers.get('location')!, current).toString())
          continue
        }
        break
      }
      if (!res || !res.ok) return { error: `No pude descargar la imagen (HTTP ${res?.status ?? 'sin respuesta'}).` }
      const len = Number(res.headers.get('content-length') || 0)
      if (len > MAX_IMAGE_BYTES) return { error: `La imagen pesa más de 5 MB (${(len / 1048576).toFixed(1)} MB).` }
      buffer = Buffer.from(await res.arrayBuffer())
      contentType = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim()
      baseName = decodeURIComponent(current.pathname.split('/').pop() || 'imagen').replace(/\.[^./]+$/, '') || 'imagen'
    } catch (err: any) {
      return { error: `No pude descargar la imagen: ${err.message || err}` }
    }
  } else {
    const m = b64raw.match(/^data:([^;,]+)(?:;[^,]*)?;base64,([\s\S]*)$/)
    contentType = m ? m[1] : String(args.tipo_mime || 'image/jpeg').trim()
    buffer = Buffer.from((m ? m[2] : b64raw).replace(/\s+/g, ''), 'base64')
  }

  if (buffer.length === 0) return { error: 'La imagen llegó vacía.' }
  if (buffer.length > MAX_IMAGE_BYTES) return { error: `La imagen pesa más de 5 MB (${(buffer.length / 1048576).toFixed(1)} MB).` }
  try {
    const meta = await sharp(buffer).metadata()
    if (!meta.format) throw new Error('formato desconocido')
    if (!contentType.startsWith('image/')) contentType = `image/${meta.format}`
  } catch {
    return { error: 'El archivo no es una imagen válida (JPEG, PNG, WebP o GIF).' }
  }
  return { buffer, contentType, baseName }
}

async function uploadToMediaBucket(img: LoadedImage, label: string): Promise<{ url: string } | { error: string }> {
  const { buffer, contentType } = await optimizeImageIfPossible(img.buffer, img.contentType)
  const ext = extensionForContentType(contentType)
  const clean = `${Date.now()}-${(label || img.baseName).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9.-]/g, '_')}.${ext}`
  const { error } = await supabaseAdmin.storage.from('media').upload(clean, buffer, { contentType, upsert: true })
  if (error) return { error: `No se pudo guardar la imagen: ${error.message}` }
  const { data } = supabaseAdmin.storage.from('media').getPublicUrl(clean)
  if (!data?.publicUrl) return { error: 'No se pudo generar la URL pública de la imagen.' }
  return { url: data.publicUrl }
}

export async function callMcpMediaTool(bot: { id: string; name: string; settings: any }, name: string, args: any): Promise<McpResult> {
  const botId = bot.id

  switch (name) {
    case 'listar_carpetas_medios': {
      const [{ data: folders }, { data: items }] = await Promise.all([
        supabaseAdmin.from('media_folders').select('id, name').eq('bot_id', botId).order('name'),
        supabaseAdmin.from('media_items').select('folder_id').eq('bot_id', botId).limit(5000)
      ])
      const counts = new Map<string | null, number>()
      for (const it of items || []) counts.set(it.folder_id ?? null, (counts.get(it.folder_id ?? null) || 0) + 1)
      const lines = (folders || []).map(f => `• ${f.name} — ${counts.get(f.id) || 0} archivo(s)`)
      if (counts.get(null)) lines.push(`• (sin carpeta) — ${counts.get(null)} archivo(s)`)
      return text(lines.length ? lines.join('\n') : 'Todavía no hay carpetas ni archivos en Medios.')
    }

    case 'listar_medios': {
      const limite = Math.min(Math.max(Number(args.limite) || 20, 1), 50)
      const { data: folders } = await supabaseAdmin.from('media_folders').select('id, name').eq('bot_id', botId)
      const folderById = new Map((folders || []).map(f => [f.id, f.name]))
      let folderId: string | null = null
      const carpeta = String(args.carpeta || '').trim()
      if (carpeta) {
        const f = (folders || []).find(x => normalizeName(x.name) === normalizeName(carpeta))
        if (!f) return text(`No existe la carpeta "${carpeta}". Usa listar_carpetas_medios para ver las disponibles.`, true)
        folderId = f.id
      }
      let q = supabaseAdmin.from('media_items').select('id, name, folder_id, url, file_type').eq('bot_id', botId).order('created_at', { ascending: false }).limit(300)
      if (folderId) q = q.eq('folder_id', folderId)
      const { data, error } = await q
      if (error) return text(`Error buscando medios: ${error.message}`, true)
      const wanted = normalizeName(String(args.busqueda || ''))
      const rows = (data || []).filter(r => !wanted || normalizeName(r.name || '').includes(wanted)).slice(0, limite)
      if (rows.length === 0) return text('No encontré medios con esos criterios.')
      return text(rows.map(r => `• ${r.id} — ${r.name} — carpeta: ${folderById.get(r.folder_id) || '(sin carpeta)'} — ${r.file_type || 'archivo'} — ${r.url}`).join('\n'))
    }

    case 'subir_medio': {
      const reemplazarId = String(args.reemplazar_id || '').trim()
      const nombre = String(args.nombre || '').trim()
      if (!reemplazarId && !nombre) return text('Falta "nombre" para el medio nuevo.', true)

      let existing: { id: string; name: string } | null = null
      if (reemplazarId) {
        const { data } = await supabaseAdmin.from('media_items').select('id, name, file_type').eq('id', reemplazarId).eq('bot_id', botId).maybeSingle()
        if (!data) return text('No encontré ese medio en este negocio (revisa el id con listar_medios).', true)
        if (data.file_type && data.file_type !== 'image') return text('Ese medio no es una imagen; solo puedo reemplazar imágenes.', true)
        existing = data
      }

      const img = await loadImage(args)
      if ('error' in img) return text(img.error, true)
      const uploaded = await uploadToMediaBucket(img, existing?.name || nombre)
      if ('error' in uploaded) return text(uploaded.error, true)

      if (existing) {
        const patch: Record<string, any> = { url: uploaded.url, updated_at: new Date().toISOString() }
        if (nombre) patch.name = nombre
        if (typeof args.descripcion === 'string') patch.description = args.descripcion.trim()
        const { error } = await supabaseAdmin.from('media_items').update(patch).eq('id', existing.id).eq('bot_id', botId)
        if (error) return text(`La imagen se subió pero no se pudo actualizar el medio: ${error.message}`, true)
        return text(`Listo — cambié la imagen de "${nombre || existing.name}".\nURL: ${uploaded.url}`)
      }

      let folderId: string | null = null
      let folderNote = ''
      const carpeta = String(args.carpeta || '').trim()
      if (carpeta) {
        const { data: folders } = await supabaseAdmin.from('media_folders').select('id, name').eq('bot_id', botId)
        const found = (folders || []).find(f => normalizeName(f.name) === normalizeName(carpeta))
        if (found) {
          folderId = found.id
        } else {
          const { data: created, error: fErr } = await supabaseAdmin.from('media_folders').insert({ bot_id: botId, name: carpeta }).select('id').single()
          if (fErr) return text(`La imagen se subió pero no pude crear la carpeta "${carpeta}": ${fErr.message}`, true)
          folderId = created.id
          folderNote = ` (carpeta nueva "${carpeta}")`
        }
      }
      const { data: item, error } = await supabaseAdmin
        .from('media_items')
        .insert({ bot_id: botId, folder_id: folderId, name: nombre, description: String(args.descripcion || '').trim(), url: uploaded.url, file_type: 'image' })
        .select('id')
        .single()
      if (error) return text(`La imagen se subió pero no se pudo guardar en Medios: ${error.message}`, true)
      return text(`Listo — "${nombre}" quedó en Medios${folderNote}.\nId: ${item.id}\nURL: ${uploaded.url}`)
    }

    case 'listar_elementos_cotizador': {
      const items: any[] = Array.isArray(bot.settings?.quoter?.items) ? bot.settings.quoter.items : []
      if (items.length === 0) return text('El Cotizador de este negocio no tiene elementos en el catálogo.')
      const limite = Math.min(Math.max(Number(args.limite) || 30, 1), 100)
      const wanted = normalizeName(String(args.busqueda || ''))
      const rows = items.filter(i => !wanted || normalizeName(`${i.name || ''} ${i.category || ''}`).includes(wanted)).slice(0, limite)
      if (rows.length === 0) return text('No encontré elementos con esa búsqueda.')
      return text(rows.map(i => {
        const gallery = Array.isArray(i.imageUrls) ? i.imageUrls.filter(Boolean).length : (i.imageUrl ? 1 : 0)
        const recog = Array.isArray(i.recognitionImageUrls) ? i.recognitionImageUrls.filter(Boolean).length : 0
        return `• ${i.id} — ${i.name} — $${i.price}${i.category ? ` — ${i.category}` : ''} — fotos: ${gallery}, reconocimiento: ${recog}`
      }).join('\n'))
    }

    case 'subir_imagen_cotizador': {
      const wantedRaw = String(args.elemento || '').trim()
      if (!wantedRaw) return text('Falta "elemento" (id o nombre).', true)
      const destino = args.destino === 'reconocimiento' ? 'reconocimiento' : 'galeria'

      const readFresh = async () => (await supabaseAdmin.from('bots').select('settings').eq('id', botId).maybeSingle()).data?.settings
      const settings0 = await readFresh()
      const items0: any[] = Array.isArray(settings0?.quoter?.items) ? settings0.quoter.items : []
      if (items0.length === 0) return text('El Cotizador de este negocio no tiene elementos en el catálogo.', true)

      const w = normalizeName(wantedRaw)
      const matches = items0.filter(i => i.id === wantedRaw)
      const pool = matches.length ? matches : items0.filter(i => normalizeName(i.name || '') === w)
      const found = pool.length ? pool : items0.filter(i => normalizeName(i.name || '').includes(w))
      if (found.length === 0) return text(`No encontré el elemento "${wantedRaw}". Usa listar_elementos_cotizador.`, true)
      if (found.length > 1) return text(`"${wantedRaw}" coincide con varios elementos; manda el id exacto:\n${found.slice(0, 10).map(i => `• ${i.id} — ${i.name}`).join('\n')}`, true)
      const target = found[0]

      const img = await loadImage(args)
      if ('error' in img) return text(img.error, true)
      const uploaded = await uploadToMediaBucket(img, target.name || 'cotizador')
      if ('error' in uploaded) return text(uploaded.error, true)

      let missing = false
      const saved = await patchBotSettings(botId, settings => {
        const items: any[] = Array.isArray(settings?.quoter?.items) ? settings.quoter.items : []
        const idx = items.findIndex(i => i.id === target.id)
        if (idx < 0) { missing = true; return null }
        missing = false
        const item = { ...items[idx] }
        if (destino === 'reconocimiento') {
          item.recognitionImageUrls = [...(Array.isArray(item.recognitionImageUrls) ? item.recognitionImageUrls : []), uploaded.url]
        } else {
          const current: string[] = Array.isArray(item.imageUrls) ? item.imageUrls.filter(Boolean) : (item.imageUrl ? [item.imageUrl] : [])
          item.imageUrls = [...current, uploaded.url]
          delete item.imageUrl
        }
        return { quoter: { ...(settings.quoter || {}), items: items.map((i, n) => n === idx ? item : i) } }
      })
      if (missing) return text('El elemento ya no existe en el catálogo (alguien lo borró mientras se subía la imagen).', true)
      if (!saved.ok) return text(`La imagen se subió pero no se pudo guardar en el catálogo: ${saved.error}`, true)
      return text(`Listo — agregué la imagen a "${target.name}" (${destino === 'reconocimiento' ? 'reconocimiento' : 'galería'}).\nURL: ${uploaded.url}`)
    }

    case 'agregar_elemento_cotizador': {

      const nombre = String(args.nombre || '').trim()
      const precio = Number(args.precio)
      if (!nombre) return text('Falta "nombre".', true)
      if (!Number.isFinite(precio) || precio < 0) return text('Falta un "precio" válido (número mayor o igual a 0).', true)
      const precioCompraRaw = args.precio_compra
      const precioCompra = precioCompraRaw === undefined || precioCompraRaw === null || precioCompraRaw === '' ? null : Number(precioCompraRaw)
      if (precioCompra !== null && (!Number.isFinite(precioCompra) || precioCompra < 0)) return text('"precio_compra" debe ser un número mayor o igual a 0.', true)
      const linkCompra = String(args.link_compra || '').trim()
      const known: any[] = Array.isArray(bot.settings?.quoter?.items) ? bot.settings.quoter.items : []
      const dup = known.find(i => normalizeName(i.name || '') === normalizeName(nombre))
      if (dup) return text(`Ya existe "${dup.name}" en el catálogo (id ${dup.id}, $${dup.price}). Para agregarle fotos usa subir_imagen_cotizador.`, true)
      const urls = (Array.isArray(args.fotos) ? args.fotos : []).map((u: any) => String(u || '').trim()).filter(Boolean).slice(0, 4)
      const uploadedUrls: string[] = []
      const failed: string[] = []
      for (const [n, u] of urls.entries()) {
        const stored = await storeImageFromSource(u, nombre)
        if ('error' in stored) { failed.push(`${/^https?:\/\//i.test(u) ? u : `imagen ${n + 1} (base64)`} (${stored.error})`); continue }
        uploadedUrls.push(stored.url)
      }
      const added = await addQuoterCatalogItem(botId, {
        nombre,
        precio,
        precioCompra,
        linkCompra,
        unidad: String(args.unidad || ''),
        categoria: String(args.categoria || ''),
        descripcion: String(args.descripcion || ''),
        comoReconocerlo: String(args.como_reconocerlo || ''),
        sinonimos: Array.isArray(args.sinonimos) ? args.sinonimos.map((x: any) => String(x || '')) : [],
        material: String(args.material || ''),
        caracteristicas: String(args.caracteristicas || ''),
        imageUrls: uploadedUrls,
        usarParaReconocimiento: args.fotos_para_reconocimiento === true
      })
      if (added.ok === false) {
        return text(added.existing
          ? `Ya existe "${added.existing.name}" en el catálogo (id ${added.existing.id}, $${added.existing.price}). Para agregarle fotos usa subir_imagen_cotizador.`
          : added.error, true)
      }
      const item = added.item
      return text([
        `Listo — "${nombre}" quedó en el catálogo del Cotizador a $${precio}${item.unit ? ` por ${item.unit}` : ''} (id ${item.id}).${precioCompra !== null ? ` Precio de compra guardado: $${precioCompra}${precioCompra > 0 ? ` (${Math.round(((precio - precioCompra) / precioCompra) * 100)}% sobre la compra)` : ''}.` : ''}`,
        uploadedUrls.length ? `Fotos guardadas (${uploadedUrls.length}): ${uploadedUrls.join(' , ')}` : 'Sin fotos.',
        ...(failed.length ? [`No se pudieron bajar: ${failed.join('; ')}`] : [])
      ].join('\n'))
    }

    default:
      return text(`Herramienta desconocida: ${name}`, true)
  }
}

export async function storeImageFromSource(source: string, label: string): Promise<{ url: string } | { error: string }> {
  const src = String(source || '').trim()
  if (!src) return { error: 'Falta la imagen.' }
  const img = await loadImage(/^https?:\/\//i.test(src) ? { url: src } : { base64: src })
  if ('error' in img) return img
  return uploadToMediaBucket(img, label)
}

export async function addQuoterCatalogItem(botId: string, f: {
  nombre: string
  precio: number
  precioCompra?: number | null
  linkCompra?: string
  unidad?: string
  categoria?: string
  descripcion?: string
  comoReconocerlo?: string
  sinonimos?: string[]
  material?: string
  caracteristicas?: string
  imageUrls?: string[]
  usarParaReconocimiento?: boolean
  tipoUso?: 'reutilizable' | 'desechable' | null
}): Promise<{ ok: true; item: any } | { ok: false; error: string; existing?: any }> {
  const nombre = String(f.nombre || '').trim()
  if (!nombre) return { ok: false, error: 'Falta el nombre.' }
  if (!Number.isFinite(f.precio) || f.precio < 0) return { ok: false, error: 'Falta un precio válido.' }
  const imageUrls = (f.imageUrls || []).filter(Boolean)
  const item: Record<string, any> = {
    id: `item-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: nombre,
    price: f.precio,

    ...(f.precioCompra !== null && f.precioCompra !== undefined && Number.isFinite(f.precioCompra) ? { costPrice: f.precioCompra } : {}),
    ...(String(f.linkCompra || '').trim() ? { costSourceUrl: String(f.linkCompra).trim() } : {}),
    ...(String(f.unidad || '').trim() ? { unit: String(f.unidad).trim() } : {}),
    ...(String(f.categoria || '').trim() ? { category: String(f.categoria).trim() } : {}),
    ...(String(f.descripcion || '').trim() ? { description: String(f.descripcion).trim() } : {}),
    ...(String(f.comoReconocerlo || '').trim() ? { hints: String(f.comoReconocerlo).trim() } : {}),
    ...((f.sinonimos || []).map(x => String(x || '').trim()).filter(Boolean).length ? { synonyms: Array.from(new Set((f.sinonimos || []).map(x => String(x || '').trim()).filter(Boolean))).slice(0, 30) } : {}),
    ...(String(f.material || '').trim() ? { material: String(f.material).trim() } : {}),
    ...(f.tipoUso ? { usage: f.tipoUso } : {}),
    ...(String(f.caracteristicas || '').trim() ? { features: String(f.caracteristicas).trim() } : {}),
    ...(imageUrls.length ? { imageUrls } : {}),
    ...(imageUrls.length && f.usarParaReconocimiento ? { recognitionImageUrls: imageUrls } : {})
  }
  let existing: any = null
  const saved = await patchBotSettings(botId, settings => {
    const items: any[] = Array.isArray(settings?.quoter?.items) ? settings.quoter.items : []
    existing = items.find(i => normalizeName(i.name || '') === normalizeName(nombre)) || null
    if (existing) return null
    return { quoter: { ...(settings.quoter || {}), items: [...items, item] } }
  })
  if (existing) return { ok: false, error: `Ya existe "${existing.name}" en el catálogo.`, existing }
  if (!saved.ok) return { ok: false, error: `No se pudo guardar en el catálogo: ${saved.error}` }
  return { ok: true, item }
}
