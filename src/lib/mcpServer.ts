import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { patchBotSettings } from '@/lib/botSettingsWrite'
import { respondAsSuperassistant, findMainFlowAiAction, updateMainFlowAiPrompt } from '@/lib/superassistantTools'
import { MCP_MEDIA_TOOLS, MCP_MEDIA_TOOL_NAMES, callMcpMediaTool } from '@/lib/mcpMediaTools'
import { GROUP_MCP_TOOLS, GROUP_MCP_TOOL_NAMES, callGroupMcpTool } from '@/lib/whatsappGroupsMcp'
import { deliverFlowReplies, hasOpenWhatsAppWindow, isDeliverableChannelType } from '@/lib/channelDelivery'
import { rehostImageUrl } from '@/lib/imageOptimize'
import { buildQuoterExecutor, getUsableQuoterItems, formatMoney, qtyWithUnit, QUOTER_TOOL_NAME } from '@/lib/quoterTools'
import { sendQuoterDraftToClient, correctQuoterDraft } from '@/lib/quoterDraftActions'
import { notifyQuoteDraftTeam, sendQuoteDraftToAdmin, contactLabelForConversation, quoteDraftWhatsAppTargets } from '@/lib/quoteDraftWhatsApp'
import { createAndSendProductProposal, approveProductProposal, isDraftComplete, sendProposalToAdmin, updateProductProposal, type ProposalPatch } from '@/lib/productProposals'
import { USAGE_TYPES, normalizeUsageType } from '@/lib/quoteAuditLogic'
import { storeImageFromSource } from '@/lib/mcpMediaTools'
import { QUOTE_AUDIT_TOOLS, QUOTE_AUDIT_TOOL_NAMES, callQuoteAuditTool, type McpContent } from '@/lib/quoteAuditTools'
import { ensureAuditRow, getAuditRow, lockConflict } from '@/lib/quoteAudit'

export async function resolveMcpBotByToken(token: string | null): Promise<{ id: string; name: string; settings: any } | null> {
  if (!token?.trim()) return null
  const { data } = await supabaseAdmin
    .from('bots')
    .select('id, name, settings')
    .eq('settings->>chatbotToken', token.trim())
    .maybeSingle()
  return data || null
}

function contactLabel(c: { first_name?: string; last_name?: string; whatsapp_id?: string; email?: string } | null | undefined): string {
  const full = [c?.first_name, c?.last_name].filter(Boolean).join(' ').trim()
  return full || c?.whatsapp_id || c?.email || 'Usuario'
}

const TOGGLE_ALLOWLIST: Record<string, string> = {
  superasistente: 'Súper Asistente — el bot le escala al equipo las preguntas que no sabe responder',
  imageProposalsGenerate: 'Propuestas Visuales — generar imágenes nuevas con IA',
  imageProposalsModifyUserImage: 'Propuestas Visuales — modificar una foto que mande el cliente',
  imageProposalsUseMediaReference: 'Propuestas Visuales — usar fotos de Medios como referencia',
  imageProposalsModifyLastSent: 'Propuestas Visuales — modificar la última imagen que mandó el bot',
  imageProposalsSearch: 'Propuestas Visuales — buscar imágenes en internet',
  imageProposalsSiteFilter: 'Propuestas Visuales — limitar la búsqueda de internet a un sitio',
  imageProposalsCustomPrompt: 'Propuestas Visuales — permitir instrucción personalizada',
  smartImages: 'Imágenes inteligentes — el bot decide solo cuándo mandar fotos del catálogo',
  smartCalendar: 'Calendario inteligente',
  depositGuardrail: 'Candado de depósito/anticipo antes de agendar',
  forbiddenTopicsGuardrail: 'Bloqueo de temas prohibidos',
  agentsAutoRouting: 'Enrutamiento automático a agentes/roles',
  dateAnnouncements: 'Avisos programados por fecha',
  followUp: 'Seguimiento automático a clientes inactivos',
  notifyAdmin: 'Herramienta de flujo "Notificar Administrador"',
  notifyAdminOnEveryMessage: 'Notificar administrador en cada mensaje del cliente'
}

export type McpToolDef = { name: string; description: string; inputSchema: any }

const BASE_MCP_TOOLS: McpToolDef[] = [
  {
    name: 'buscar_conversaciones',
    description: 'Busca conversaciones de este bot por nombre o teléfono del contacto, y/o por estado, y/o por asesor asignado. Devuelve un resumen con el asesor asignado y el último asesor que contestó (no el historial completo — para eso usa ver_conversacion con el id).',
    inputSchema: {
      type: 'object',
      properties: {
        contacto: { type: 'string', description: 'Nombre o teléfono del contacto a buscar (parcial, sin distinguir mayúsculas). Si se omite, trae las más recientes de todos los contactos.' },
        estado: { type: 'string', enum: ['bot', 'open', 'resolved', 'todos'], description: '"bot" = el bot responde automático. "open" = un humano ya tomó el control. "resolved" = cerrada. "todos" = sin filtrar (default).' },
        asesor: { type: 'string', description: 'Nombre (parcial) de un asesor: trae solo las conversaciones que tiene asignadas.' },
        limite: { type: 'integer', minimum: 1, maximum: 50, description: 'Máximo de resultados (default 20).' }
      }
    }
  },
  {
    name: 'ver_conversacion',
    description: 'Trae el historial de mensajes de UNA conversación (el id lo da buscar_conversaciones), del más antiguo al más reciente, incluyendo notas internas. Cada mensaje de un asesor lleva su nombre ("Asesor (Ivonne)") y al inicio se resume quién la tiene asignada y qué asesores contestaron y cuántos mensajes mandó cada uno.',
    inputSchema: {
      type: 'object',
      properties: {
        conversation_id: { type: 'string', description: 'Id de la conversación.' },
        limite: { type: 'integer', minimum: 1, maximum: 100, description: 'Cuántos mensajes recientes traer (default 40).' }
      },
      required: ['conversation_id']
    }
  },
  {
    name: 'listar_contactos',
    description: 'Busca contactos de este bot por nombre o teléfono.',
    inputSchema: {
      type: 'object',
      properties: {
        busqueda: { type: 'string', description: 'Nombre o teléfono (parcial). Si se omite, trae los más recientes.' },
        limite: { type: 'integer', minimum: 1, maximum: 50, description: 'Máximo de resultados (default 20).' }
      }
    }
  },
  {
    name: 'ver_aprendizajes_superasistente',
    description: 'Lista las reglas de negocio que Súper Asistente ha ido guardando de respuestas anteriores del equipo (la Base de Conocimiento que se ve en /super-asistente).',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'ver_estadisticas',
    description: 'Números generales de este bot: contactos, conversaciones por estado y mensajes recientes.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'ver_prompt_del_flujo',
    description: 'Muestra el prompt de negocio real que usa el bot para responder (el del Flujo Principal — Ajustes → Flujo de Respaldo), tal cual está guardado hoy.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'editar_prompt_del_flujo',
    description: 'Modifica el prompt de negocio real del bot (el mismo que lee ver_prompt_del_flujo). Usa "agregar_regla" para sumar una instrucción nueva sin tocar el resto (recomendado — más seguro), o "reemplazar_completo" para sustituir TODO el prompt por el texto que mandes.',
    inputSchema: {
      type: 'object',
      properties: {
        modo: { type: 'string', enum: ['agregar_regla', 'reemplazar_completo'], description: 'agregar_regla (default) o reemplazar_completo.' },
        texto: { type: 'string', description: 'Con agregar_regla: la regla/instrucción nueva a sumar. Con reemplazar_completo: el prompt completo nuevo.' }
      },
      required: ['texto']
    }
  },
  {
    name: 'listar_funciones',
    description: 'Lista las funciones del bot que se pueden activar/desactivar con activar_o_desactivar_funcion, y si cada una está prendida o apagada ahora mismo.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'activar_o_desactivar_funcion',
    description: 'Prende o apaga una función del bot de la lista fija que da listar_funciones (ej. "superasistente", "smartImages"). No acepta ninguna función fuera de esa lista.',
    inputSchema: {
      type: 'object',
      properties: {
        funcion: { type: 'string', enum: Object.keys(TOGGLE_ALLOWLIST), description: 'Clave exacta de la función (ver listar_funciones).' },
        activar: { type: 'boolean', description: 'true para prender, false para apagar.' }
      },
      required: ['funcion', 'activar']
    }
  },
  {
    name: 'responder_a_cliente',
    description: 'Responde de verdad a un cliente real en una conversación (modo Súper Asistente): tu instrucción se usa como guía para que la IA redacte el mensaje final y se lo mande al cliente por su canal (WhatsApp, etc.). Escribe la guía como instrucción ("dile que…", "pregúntale…"); NUNCA se manda tal cual salvo que pongas enviar_tal_cual en true. Solo funciona si la conversación sigue en Modo Bot. ESTO SÍ LE LLEGA AL CLIENTE.',
    inputSchema: {
      type: 'object',
      properties: {
        conversation_id: { type: 'string', description: 'Id de la conversación (ver buscar_conversaciones).' },
        guia: { type: 'string', description: 'La respuesta, dato o instrucción para el cliente (ej. "Sí tenemos disponibilidad, dile que cuesta $3,500").' },
        nombre: { type: 'string', description: 'Cómo firmar el aprendizaje/nota interna (ej. "ChatGPT" o tu nombre). Opcional.' },
        enviar_tal_cual: { type: 'boolean', description: 'Solo true si "guia" ya es EXACTAMENTE el mensaje final para el cliente (redactado en segunda persona, listo para enviarse). Por defecto false: la IA redacta el mensaje a partir de tu guía y tus instrucciones nunca llegan al cliente.' }
      },
      required: ['conversation_id', 'guia']
    }
  },
  {
    name: 'cambiar_modo_conversacion',
    description: 'Pasa una conversación de Modo Bot a Modo Humano (el bot deja de contestarle al cliente y queda en espera de un asesor) o de Modo Humano a Modo Bot (el bot vuelve a contestar los mensajes nuevos del cliente). Es el mismo cambio que "Pausar Bot" / "Activar Bot" en la Bandeja. Al pasar a bot NO se manda ningún mensaje: el bot contesta cuando el cliente escriba de nuevo.',
    inputSchema: {
      type: 'object',
      properties: {
        conversation_id: { type: 'string', description: 'Id de la conversación (ver buscar_conversaciones).' },
        modo: { type: 'string', enum: ['humano', 'bot'], description: '"humano" para pausar el bot, "bot" para reactivarlo.' },
        nombre: { type: 'string', description: 'Cómo firmar la nota interna del cambio (ej. "ChatGPT"). Opcional.' }
      },
      required: ['conversation_id', 'modo']
    }
  },
  {
    name: 'responder_como_humano',
    description: 'Manda un mensaje REAL al cliente, tal cual lo escribes, como si lo hubiera escrito un asesor (queda en la Bandeja como mensaje de asesor). Puede llevar texto, archivos adjuntos (fotos, videos, audios, PDF) o ambos; las fotos de la biblioteca de Medios salen de listar_medios (campo URL). Solo funciona si la conversación está en Modo Humano (si está en Modo Bot usa responder_a_cliente, o primero cambiar_modo_conversacion con modo "humano"). En WhatsApp solo se puede dentro de las 24 h posteriores al último mensaje del cliente. ESTO SÍ LE LLEGA AL CLIENTE.',
    inputSchema: {
      type: 'object',
      properties: {
        conversation_id: { type: 'string', description: 'Id de la conversación (ver buscar_conversaciones).' },
        mensaje: { type: 'string', description: 'El mensaje final EXACTO que recibirá el cliente, en segunda persona y listo para enviarse. Opcional si mandas adjuntos (entonces se mandan solos).' },
        adjuntos: {
          type: 'array',
          maxItems: 10,
          description: 'Archivos para mandar junto con el mensaje (o solos).',
          items: {
            type: 'object',
            properties: {
              url: { type: 'string', description: 'URL pública https del archivo.' },
              nombre: { type: 'string', description: 'Nombre del archivo (se muestra en documentos). Opcional.' },
              tipo: { type: 'string', enum: ['image', 'video', 'audio', 'document'], description: 'Tipo de archivo. Si se omite se deduce de la extensión (default image).' }
            },
            required: ['url']
          }
        },
        nombre: { type: 'string', description: 'Nombre con el que queda registrado en la Bandeja (ej. "ChatGPT"). Opcional.' }
      },
      required: ['conversation_id']
    }
  },
  {
    name: 'asignar_conversacion',
    description: 'Asigna una conversación a un asesor del equipo (o le quita la asignación). Una conversación puede tener varios asesores asignados: por defecto "agregar" suma al asesor sin quitar a los demás. Los asesores válidos son los administradores del negocio (usa el nombre tal como aparece en la Bandeja).',
    inputSchema: {
      type: 'object',
      properties: {
        conversation_id: { type: 'string', description: 'Id de la conversación (ver buscar_conversaciones).' },
        asesor: { type: 'string', description: 'Nombre (o parte del nombre) del asesor, ej. "Lucy".' },
        accion: { type: 'string', enum: ['agregar', 'quitar', 'reemplazar'], description: 'agregar (default): suma al asesor; quitar: lo saca de la conversación; reemplazar: deja SOLO a ese asesor.' },
        nombre: { type: 'string', description: 'Cómo firmar la nota interna (ej. "ChatGPT"). Opcional.' }
      },
      required: ['conversation_id', 'asesor']
    }
  }
]

const QUOTER_MCP_TOOLS: McpToolDef[] = [
  {
    name: 'ver_pendientes',
    description: 'Lista lo que se quedó pendiente de atender: (1) conversaciones donde el ÚLTIMO mensaje es del cliente y nadie le ha contestado, con cuánto lleva esperando; (2) cotizaciones en borrador que todavía no se le mandan al cliente. Úsala para saber qué cotizar o contestar.',
    inputSchema: {
      type: 'object',
      properties: {
        dias: { type: 'integer', minimum: 1, maximum: 14, description: 'Cuántos días hacia atrás revisar (default 3).' },
        limite: { type: 'integer', minimum: 1, maximum: 50, description: 'Máximo de conversaciones sin responder a listar (default 25).' }
      }
    }
  },
  {
    name: 'ver_catalogo_cotizador',
    description: 'Lista los elementos que se pueden cotizar (nombre EXACTO, precio y unidad) y los aprendizajes aprobados del Cotizador. Úsala antes de cotizar para saber qué nombres usar.',
    inputSchema: { type: 'object', properties: { busqueda: { type: 'string', description: 'Filtrar por texto (opcional), ej. "mampara".' } } }
  },
  {
    name: 'ver_cotizacion_pendiente',
    description: 'Muestra el borrador de cotización más reciente de una conversación: elementos, cantidades, precios, total, lo que quedó sin cotizar y las fotos sobre las que se cotizó.',
    inputSchema: { type: 'object', properties: { conversation_id: { type: 'string' } }, required: ['conversation_id'] }
  },
  {
    name: 'ver_cotizaciones_enviadas',
    description: 'Muestra las cotizaciones que YA se le enviaron al cliente en una conversación (de la más reciente a la más antigua): elementos, cantidades, precios, total y las fotos sobre las que se cotizó. Solo lectura. Sirve para pasar la cotización aceptada al contrato del sistema de operaciones.',
    inputSchema: { type: 'object', properties: { conversation_id: { type: 'string' }, limite: { type: 'number', description: 'Cuántas traer (1 a 5, default 3).' } }, required: ['conversation_id'] }
  },
  {
    name: 'cotizar',
    description: 'Arma una cotización con los precios REALES del catálogo para una conversación y la deja como BORRADOR (no le llega al cliente todavía; para mandarla usa enviar_cotizacion). Usa los nombres exactos de ver_catalogo_cotizador. Reemplaza cualquier borrador anterior de esa conversación.',
    inputSchema: {
      type: 'object',
      properties: {
        conversation_id: { type: 'string' },
        elementos: {
          type: 'array',
          items: { type: 'object', properties: { nombre: { type: 'string', description: 'Nombre EXACTO del catálogo.' }, cantidad: { type: 'number' } }, required: ['nombre', 'cantidad'] }
        },
        cargos_manuales: {
          type: 'array',
          description: 'Solo cargos que el usuario te dio con nombre y precio exactos y que no están en el catálogo (ej. logística $700). Nunca inventes un precio.',
          items: { type: 'object', properties: { nombre: { type: 'string' }, precio: { type: 'number' }, cantidad: { type: 'number' } }, required: ['nombre', 'precio'] }
        },
        nota: { type: 'string', description: 'Opcional: en qué te basaste.' }
      },
      required: ['conversation_id', 'elementos']
    }
  },
  {
    name: 'corregir_cotizacion',
    description: 'Corrige con lenguaje natural el borrador de cotización de una conversación (ej. "quita el letrero", "son 4 metros de guirnalda", "agrega transportación zona 7") — recalcula con el catálogo real. Sigue siendo borrador.',
    inputSchema: {
      type: 'object',
      properties: { conversation_id: { type: 'string' }, correccion: { type: 'string' }, nombre: { type: 'string', description: 'Cómo firmar (ej. "ChatGPT").' } },
      required: ['conversation_id', 'correccion']
    }
  },
  {
    name: 'enviar_producto_a_aprobacion',
    description: 'Manda por WhatsApp a un asesor (por default el primer administrador con teléfono) un PRODUCTO NUEVO (que NO está en el catálogo) que falta en una cotización pendiente, para que lo apruebe. Le llega con la foto original del cliente, nombre del cliente, el producto con cantidad y precio, la cotización completa, los otros productos por aprobar, total actual y tentativo, número de arreglos, información pendiente y botones reales "Aprobar" (autoriza SOLO este producto) y "Enviar" (bloqueado en el servidor mientras falte algo). NO lo agrega al catálogo ni a la cotización todavía (eso pasa cuando lo aprueban) y NUNCA le llega nada al cliente. Una llamada por producto. Si el producto ya está en el catálogo, usa modificar_borrador_directo. Repetirla con el mismo producto no lo duplica. No usa IA.',
    inputSchema: {
      type: 'object',
      properties: {
        conversation_id: { type: 'string' },
        nombre: { type: 'string', description: 'Nombre del producto como lo diría el negocio.' },
        precio_compra: { type: 'number', description: 'Lo que cuesta comprarlo (por unidad).' },
        precio_venta: { type: 'number', description: 'Precio por unidad que se le cobraría al cliente.' },
        cantidad: { type: 'number', description: 'Cuántas unidades lleva esta cotización (default 1).' },
        link_proveedor: { type: 'string', description: 'Link de la tienda/proveedor de donde salió el precio de compra.' },
        foto: { type: 'string', description: 'Foto del producto: URL https o la imagen en base64 (data:image/...). Se guarda una copia en el almacenamiento del negocio.' },
        unidad: { type: 'string', description: 'Qué es una unidad (pieza, metro, juego). Opcional.' },
        categoria: { type: 'string', description: 'Categoría del catálogo. Default "Agregado por ChatGPT".' },
        descripcion: { type: 'string', description: 'Qué incluye. Opcional.' },
        como_reconocerlo: { type: 'string', description: 'Cómo se ve en una foto (forma, material, colores). Opcional.' },
        elemento_sin_cotizar: { type: 'string', description: 'El texto EXACTO de "Sin cotizar" de la cotización que este producto resuelve (para quitarlo al aprobar).' },
        asesor: { type: 'string', description: 'A quién mandárselo (nombre como está en Ajustes → Administradores; si no se manda, al primer administrador con teléfono).' },
        tipo_uso: { type: 'string', enum: [...USAGE_TYPES], description: 'reutilizable (se renta y regresa: estructuras, mamparas, mobiliario, letreros de madera/neón) o desechable (se queda o se consume: globos, flores, impresos, confeti). Se le muestra al asesor y pasa al catálogo al aprobarlo.' },
        token_bloqueo: { type: 'string', description: 'Opcional: el token_bloqueo de obtener_cotizaciones_para_auditar (si otra ejecución tiene reservada la cotización, se rechaza).' }
      },
      required: ['conversation_id', 'nombre', 'precio_venta']
    }
  },
  {
    name: 'corregir_propuesta_producto',
    description: 'Corrige una propuesta de producto que SIGUE PENDIENTE (pending o correcting), por ejemplo lo que pidió el asesor en su corrección (ver_propuestas_producto / ver_historial_revisiones). Cambia SOLO los campos que mandes (nombre, precios, cantidad, link, foto, unidad, categoría, descripción, cómo reconocerlo, tipo de uso, "sin cotizar" que resuelve, asesor), deja constancia y le vuelve a mandar la propuesta al asesor con los botones Aprobar / Enviar. Si nada cambió, no manda nada. No sirve para propuestas ya aprobadas o descartadas (manda una nueva). No usa IA y nunca le llega nada al cliente.',
    inputSchema: {
      type: 'object',
      properties: {
        propuesta_id: { type: 'string' },
        nombre: { type: 'string' },
        precio_venta: { type: 'number' },
        precio_compra: { type: 'number' },
        cantidad: { type: 'number' },
        link_proveedor: { type: 'string' },
        foto: { type: 'string', description: 'URL https o base64 (data:image/...).' },
        unidad: { type: 'string' },
        categoria: { type: 'string' },
        descripcion: { type: 'string' },
        como_reconocerlo: { type: 'string' },
        tipo_uso: { type: 'string', enum: [...USAGE_TYPES] },
        elemento_sin_cotizar: { type: 'string', description: 'Texto EXACTO de "sin cotizar" que resuelve.' },
        asesor: { type: 'string', description: 'Mandársela a otro asesor (nombre de Ajustes → Administradores).' },
        motivo: { type: 'string', description: 'Por qué se corrige (queda en la conversación).' },
        reenviar: { type: 'boolean', description: 'Default true: le vuelve a mandar la propuesta corregida al asesor.' },
        token_bloqueo: { type: 'string', description: 'Opcional: el token_bloqueo de obtener_cotizaciones_para_auditar.' }
      },
      required: ['propuesta_id']
    }
  },
  {
    name: 'aprobar_elemento_pendiente_cotizador',
    description: 'Aprueba una propuesta de producto pendiente (la misma acción que el botón "Aprobar" de WhatsApp): la agrega al catálogo si no existe, la suma a la cotización pendiente y le confirma al asesor el nuevo total. NUNCA le manda nada al cliente (eso solo pasa con el botón "Enviar" del WhatsApp, y solo si la cotización está completa). Úsala SOLO si el usuario te pidió aprobarla él mismo en este chat; si no, espera a que la aprueben por WhatsApp.',
    inputSchema: {
      type: 'object',
      properties: {
        propuesta_id: { type: 'string', description: 'Id de la propuesta (lo regresa enviar_producto_a_aprobacion o ver_propuestas_producto).' },
        nombre: { type: 'string', description: 'Quién la aprueba (ej. "Ana").' }
      },
      required: ['propuesta_id']
    }
  },
  {
    name: 'reenviar_producto_a_aprobacion',
    description: 'Vuelve a mandar por WhatsApp una propuesta de producto que sigue pendiente, con el formato actual (foto del cliente, cotización completa y botones Aprobar / Enviar). Úsala si el asesor no la vio o le llegó con un formato anterior. No cambia nada de la cotización ni le manda nada al cliente.',
    inputSchema: { type: 'object', properties: { propuesta_id: { type: 'string' } }, required: ['propuesta_id'] }
  },
  {
    name: 'ver_propuestas_producto',
    description: 'Lista las propuestas de producto de una conversación (o de todo el negocio): estado (pending, correcting, approved), precios, cantidad y la corrección que pidió el asesor si la hay. Úsala para saber qué te corrigieron y volver a mandarla con enviar_producto_a_aprobacion.',
    inputSchema: { type: 'object', properties: { conversation_id: { type: 'string', description: 'Opcional.' } } }
  },
  {
    name: 'mandar_cotizacion_a_revision',
    description: 'Manda por WhatsApp a uno o varios asesores el borrador PENDIENTE de cotización de una conversación: foto original, nombre del cliente, desglose con cantidades y precios, productos por aprobar diferenciados, total actual y tentativo, número de arreglos, información pendiente y el botón real "Enviar" (solo si está completa; además el servidor vuelve a validar al tocarlo y rechaza si falta algo o si la cotización cambió desde ese mensaje). El asesor la manda al cliente con ese botón o la corrige respondiendo. NO le llega al cliente. La misma versión de la cotización no se le vuelve a mandar al mismo asesor (usa forzar_reenvio si de verdad hace falta). No usa IA.',
    inputSchema: {
      type: 'object',
      properties: {
        conversation_id: { type: 'string' },
        asesores: { type: 'array', items: { type: 'string' }, description: 'Nombres de los asesores a los que les llega (ej. ["Ana", "Luis"]). Si no se manda, les llega a los que reciben las cotizaciones en borrador.' },
        elementos_nuevos: { type: 'array', items: { type: 'string' }, description: 'Elementos que agregaste al catálogo para esta cotización (ej. ["Cadena de perlas — $350 por metro"]), para que el asesor los vea en el mensaje.' },
        comentario: { type: 'string', description: 'Nota corta para el asesor (opcional).' },
        forzar_reenvio: { type: 'boolean', description: 'true = mandarla aunque ese asesor ya haya recibido esta misma versión.' },
        token_bloqueo: { type: 'string', description: 'Opcional: el token_bloqueo de obtener_cotizaciones_para_auditar.' }
      },
      required: ['conversation_id']
    }
  },
  {
    name: 'enviar_cotizacion',
    description: 'Le manda AL CLIENTE el borrador de cotización de una conversación (igual que el botón "Enviar" del panel: lista de elementos y total). Si ya pasaron más de 24 h desde su último mensaje, se le manda la plantilla para retomar y la cotización le llega en cuanto conteste. ESTO SÍ LE LLEGA AL CLIENTE — confirma con el usuario antes de usarla.',
    inputSchema: {
      type: 'object',
      properties: { conversation_id: { type: 'string' }, nombre: { type: 'string', description: 'Quién la manda (ej. "ChatGPT" o tu nombre).' } },
      required: ['conversation_id']
    }
  }
]

export const MCP_TOOLS: McpToolDef[] = [...BASE_MCP_TOOLS, ...QUOTER_MCP_TOOLS, ...QUOTE_AUDIT_TOOLS, ...MCP_MEDIA_TOOLS, ...GROUP_MCP_TOOLS]

async function latestQuoteDraft(botId: string, conversationId: string): Promise<any | null> {
  const { data } = await supabaseAdmin
    .from('quoter_quotes')
    .select('*')
    .eq('bot_id', botId)
    .eq('conversation_id', conversationId)
    .eq('status', 'draft')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return data || null
}

function describeQuote(q: any): string {
  const currency = q?.currency || '$'
  const items: any[] = Array.isArray(q?.items) ? q.items : []
  const notFound: string[] = Array.isArray(q?.not_found) ? q.not_found : []
  const photos = [q?.image_url, ...(Array.isArray(q?.image_urls) ? q.image_urls : [])].filter(Boolean)
  return [
    ...items.map(it => `- ${it.name}: ${qtyWithUnit(it.quantity, it.unit, false)} × ${formatMoney(Number(it.unitPrice) || 0, currency)} = ${formatMoney(Number(it.subtotal) || 0, currency)}`),
    `TOTAL: ${formatMoney(Number(q?.total) || 0, currency)}`,
    ...(notFound.length ? [`Sin cotizar (no está en el catálogo): ${notFound.join(', ')}`] : []),
    ...(q?.note ? [`Nota: ${q.note}`] : []),
    ...(photos.length ? [`Fotos: ${Array.from(new Set(photos)).join(' , ')}`] : [])
  ].join('\n')
}

function adminNamesById(settings: any): Map<string, string> {
  const admins: any[] = Array.isArray(settings?.admins) ? settings.admins : []
  return new Map(admins.filter(a => a?.id).map(a => [String(a.id), String(a.name || '').trim() || String(a.id)]))
}

function textResult(text: string, isError = false) {
  return { content: [{ type: 'text' as const, text }], isError }
}

export async function callMcpTool(bot: { id: string; name: string; settings: any }, name: string, rawArgs: any): Promise<{ content: McpContent[]; isError?: boolean }> {
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {}
  const botId = bot.id

  try {
    if (MCP_MEDIA_TOOL_NAMES.has(name)) return await callMcpMediaTool(bot, name, args)
    if (GROUP_MCP_TOOL_NAMES.has(name)) return await callGroupMcpTool(bot, name, args)
    if (QUOTE_AUDIT_TOOL_NAMES.has(name)) return await callQuoteAuditTool(bot, name, args)
    switch (name) {
      case 'buscar_conversaciones': {
        const limite = Math.min(Math.max(Number(args.limite) || 20, 1), 50)
        let contactIds: string[] | null = null
        const busqueda = String(args.contacto || '').trim()
        if (busqueda) {
          const { data: matchedContacts } = await supabaseAdmin
            .from('contacts')
            .select('id, first_name, last_name, whatsapp_id')
            .eq('bot_id', botId)
            .or(`first_name.ilike.%${busqueda}%,last_name.ilike.%${busqueda}%,whatsapp_id.ilike.%${busqueda}%`)
            .limit(200)
          contactIds = (matchedContacts || []).map(c => c.id)
          if (contactIds.length === 0) return textResult(`No encontré ningún contacto que coincida con "${busqueda}".`)
        }

        let query = supabaseAdmin
          .from('conversations')
          .select('id, contact_id, status, last_message_preview, last_message_at, assigned_admin_ids')
          .eq('bot_id', botId)
          .order('last_message_at', { ascending: false })
          .limit(limite)
        if (contactIds) query = query.in('contact_id', contactIds)
        const adminNames = adminNamesById(bot.settings)
        const asesorBuscado = String(args.asesor || '').trim().toLowerCase()
        let asesorIds: string[] | null = null
        if (asesorBuscado) {
          const matchingIds = Array.from(adminNames.entries()).filter(([, n]) => n.toLowerCase().includes(asesorBuscado)).map(([id]) => id)
          if (matchingIds.length === 0) return textResult(`No encontré ningún asesor que coincida con "${args.asesor}". Asesores: ${Array.from(adminNames.values()).join(', ') || 'ninguno'}.`)

          asesorIds = matchingIds
          query = query.limit(300)
        }
        const estado = String(args.estado || '').trim()
        if (estado && estado !== 'todos') query = query.eq('status', estado)

        const { data: convsRaw, error } = await query
        if (error) return textResult(`Error buscando conversaciones: ${error.message}`, true)
        const convs = asesorIds
          ? (convsRaw || []).filter((c: any) => (Array.isArray(c.assigned_admin_ids) ? c.assigned_admin_ids : []).some((id: string) => asesorIds!.includes(String(id)))).slice(0, limite)
          : convsRaw
        if (!convs || convs.length === 0) return textResult('No encontré conversaciones con esos criterios.')

        const ids = Array.from(new Set(convs.map(c => c.contact_id).filter(Boolean)))
        const { data: contactRows } = ids.length > 0
          ? await supabaseAdmin.from('contacts').select('id, first_name, last_name, whatsapp_id, email').in('id', ids)
          : { data: [] as any[] }
        const contactsById = new Map((contactRows || []).map(c => [c.id, c]))

        const { data: operatorRows } = await supabaseAdmin
          .from('messages')
          .select('conversation_id, payload, created_at')
          .in('conversation_id', convs.map(c => c.id))
          .eq('sender', 'operator')
          .or('is_internal_note.is.null,is_internal_note.eq.false')
          .order('created_at', { ascending: false })
          .limit(1000)
        const lastAdvisorByConv = new Map<string, string>()
        for (const r of (operatorRows || []) as any[]) {
          const nm = String(r.payload?.operator_name || '').trim()
          if (nm && !lastAdvisorByConv.has(r.conversation_id)) lastAdvisorByConv.set(r.conversation_id, nm)
        }
        const statusLabel: Record<string, string> = { bot: 'Automático (Modo Bot)', open: 'Con un humano', resolved: 'Cerrada' }
        const lines = convs.map((c: any) => {
          const contact = contactsById.get(c.contact_id)
          const assigned = (Array.isArray(c.assigned_admin_ids) ? c.assigned_admin_ids : []).map((id: string) => adminNames.get(String(id)) || id).join(', ')
          return `• ${c.id} — ${contactLabel(contact)} (${contact?.whatsapp_id || 'sin teléfono'}) — ${statusLabel[c.status] || c.status} — asignado a: ${assigned || 'nadie'} — último asesor que contestó: ${lastAdvisorByConv.get(c.id) || 'ninguno'} — último: "${(c.last_message_preview || '').slice(0, 80)}" (${c.last_message_at || 'sin fecha'})`
        })
        return textResult(lines.join('\n'))
      }

      case 'ver_conversacion': {
        const conversationId = String(args.conversation_id || '').trim()
        if (!conversationId) return textResult('Falta conversation_id.', true)
        const { data: conv } = await supabaseAdmin.from('conversations').select('id, contact_id, status, assigned_admin_ids').eq('id', conversationId).eq('bot_id', botId).maybeSingle()
        if (!conv) return textResult('No encontré esa conversación en este bot.', true)
        const limite = Math.min(Math.max(Number(args.limite) || 40, 1), 100)
        const { data: msgs, error } = await supabaseAdmin
          .from('messages')
          .select('sender, content, is_internal_note, created_at, attachments, payload')
          .eq('conversation_id', conversationId)
          .order('created_at', { ascending: false })
          .limit(limite)
        if (error) return textResult(`Error trayendo mensajes: ${error.message}`, true)
        const ordered = (msgs || []).slice().reverse()
        if (ordered.length === 0) return textResult('Esta conversación todavía no tiene mensajes.')
        const adminNames = adminNamesById(bot.settings)
        const lines = ordered.map((m: any) => {
          const operatorName = m.sender === 'operator' ? String(m.payload?.operator_name || '').trim() : ''
          const who = m.is_internal_note ? '🔒 NOTA INTERNA' : (m.sender === 'contact' ? 'Cliente' : m.sender === 'operator' ? `Asesor${operatorName ? ` (${operatorName})` : ' (nombre no registrado)'}` : 'Bot')
          const urls = Array.isArray(m.attachments) ? m.attachments.map((a: any) => a?.url).filter(Boolean) : []
          const attachmentNote = Array.isArray(m.attachments) && m.attachments.length > 0
            ? ` [${m.attachments.length} adjunto(s)${urls.length ? `: ${urls.join(' , ')}` : ''}]`
            : ''
          return `[${m.created_at}] ${who}: ${(m.content || '').trim()}${attachmentNote}`
        })

        const assigned = (Array.isArray(conv.assigned_admin_ids) ? conv.assigned_admin_ids : []).map((id: string) => adminNames.get(String(id)) || id)
        const counts = new Map<string, number>()
        let lastAdvisor = ''
        for (const m of ordered as any[]) {
          if (m.sender !== 'operator' || m.is_internal_note) continue
          const nm = String(m.payload?.operator_name || '').trim() || 'nombre no registrado'
          counts.set(nm, (counts.get(nm) || 0) + 1)
          lastAdvisor = nm
        }
        const header = [
          `Asesor(es) asignado(s): ${assigned.length > 0 ? assigned.join(', ') : 'nadie'}`,
          `Asesores que contestaron (en los ${ordered.length} mensajes mostrados): ${counts.size > 0 ? Array.from(counts.entries()).map(([n, c]) => `${n} (${c})`).join(', ') : 'ninguno'}`,
          `Último asesor que contestó: ${lastAdvisor || 'ninguno'}`
        ].join('\n')
        return textResult(`${header}\n\n${lines.join('\n')}`)
      }

      case 'listar_contactos': {
        const limite = Math.min(Math.max(Number(args.limite) || 20, 1), 50)
        let query = supabaseAdmin
          .from('contacts')
          .select('id, first_name, last_name, whatsapp_id, email, tags, created_at')
          .eq('bot_id', botId)
          .order('created_at', { ascending: false })
          .limit(limite)
        const busqueda = String(args.busqueda || '').trim()
        if (busqueda) query = query.or(`first_name.ilike.%${busqueda}%,last_name.ilike.%${busqueda}%,whatsapp_id.ilike.%${busqueda}%`)
        const { data, error } = await query
        if (error) return textResult(`Error buscando contactos: ${error.message}`, true)
        if (!data || data.length === 0) return textResult('No encontré contactos con esos criterios.')
        const lines = data.map((c: any) => `• ${c.id} — ${contactLabel(c)} — ${c.whatsapp_id || c.email || 'sin teléfono/correo'}${(c.tags || []).length > 0 ? ` — tags: ${c.tags.join(', ')}` : ''}`)
        return textResult(lines.join('\n'))
      }

      case 'ver_aprendizajes_superasistente': {
        const learnings: any[] = Array.isArray(bot.settings?.superasistenteLearnings) ? bot.settings.superasistenteLearnings : []
        if (learnings.length === 0) return textResult('Todavía no hay ningún aprendizaje guardado.')
        const lines = learnings.slice(-100).map((l: any) => `• ${l.guideline}`)
        return textResult(lines.join('\n'))
      }

      case 'ver_estadisticas': {
        const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
        const [{ count: totalContactos }, { count: totalConvs }, { count: convsBot }, { count: convsOpen }, { count: msgs7d }] = await Promise.all([
          supabaseAdmin.from('contacts').select('id', { count: 'exact', head: true }).eq('bot_id', botId),
          supabaseAdmin.from('conversations').select('id', { count: 'exact', head: true }).eq('bot_id', botId),
          supabaseAdmin.from('conversations').select('id', { count: 'exact', head: true }).eq('bot_id', botId).eq('status', 'bot'),
          supabaseAdmin.from('conversations').select('id', { count: 'exact', head: true }).eq('bot_id', botId).eq('status', 'open'),
          supabaseAdmin.from('messages').select('id', { count: 'exact', head: true }).eq('bot_id', botId).gte('created_at', sevenDaysAgo)
        ])
        return textResult([
          `Contactos totales: ${totalContactos ?? 0}`,
          `Conversaciones totales: ${totalConvs ?? 0}`,
          `  · En Modo Bot (automático): ${convsBot ?? 0}`,
          `  · Con un humano: ${convsOpen ?? 0}`,
          `Mensajes en los últimos 7 días: ${msgs7d ?? 0}`
        ].join('\n'))
      }

      case 'ver_prompt_del_flujo': {
        const action = await findMainFlowAiAction(botId, bot.settings)
        if (!action?.prompt) return textResult('Este bot no tiene un prompt de IA configurado en su Flujo Principal.')
        return textResult(String(action.prompt))
      }

      case 'editar_prompt_del_flujo': {
        const texto = String(args.texto || '').trim()
        if (!texto) return textResult('Falta texto.', true)
        const modo = args.modo === 'reemplazar_completo' ? 'reemplazar_completo' : 'agregar_regla'
        const result = await updateMainFlowAiPrompt(botId, bot.settings, modo, texto)

        if ('error' in result) return textResult(result.error, true)
        return textResult(`Listo. ${modo === 'reemplazar_completo' ? 'El prompt se reemplazó por completo' : 'Se agregó la regla al final del prompt'}.\n\nPrompt nuevo:\n${result.promptNuevo}`)
      }

      case 'listar_funciones': {
        const aiTools = bot.settings?.aiTools || {}
        const lines = Object.entries(TOGGLE_ALLOWLIST).map(([key, label]) => `• ${key} — ${aiTools[key] === true ? 'PRENDIDA ✅' : 'apagada'} — ${label}`)
        return textResult(lines.join('\n'))
      }

      case 'activar_o_desactivar_funcion': {
        const funcion = String(args.funcion || '').trim()
        if (!Object.prototype.hasOwnProperty.call(TOGGLE_ALLOWLIST, funcion)) {
          return textResult(`"${funcion}" no es una función reconocida. Usa listar_funciones para ver las válidas.`, true)
        }
        if (typeof args.activar !== 'boolean') return textResult('Falta "activar" (true o false).', true)
        const saved = await patchBotSettings(botId, fresh => ({ aiTools: { ...(fresh.aiTools || {}), [funcion]: args.activar } }))
        if (!saved.ok) return textResult(`No se pudo guardar: ${saved.error}`, true)
        return textResult(`Listo — "${funcion}" quedó ${args.activar ? 'PRENDIDA ✅' : 'apagada'}.`)
      }

      case 'responder_a_cliente': {
        const conversationId = String(args.conversation_id || '').trim()
        const guia = String(args.guia || '').trim()
        if (!conversationId || !guia) return textResult('Faltan conversation_id o guia.', true)
        const result = await respondAsSuperassistant({
          botId,
          conversationId,
          guidance: guia,
          adminName: String(args.nombre || '').trim() || 'Asistente externo (MCP)',

          literalMode: args.enviar_tal_cual === true ? 'auto' : 'never'
        })
        if ('error' in result) return textResult(result.error, true)
        if ('adminAnswer' in result && result.adminAnswer) return textResult(result.adminAnswer)
        if ('reply' in result) return textResult(result.reply ? `Listo, se le mandó al cliente: "${result.reply}"` : 'Listo.')
        return textResult('Listo.')
      }

      case 'cambiar_modo_conversacion': {
        const conversationId = String(args.conversation_id || '').trim()
        const modo = String(args.modo || '').trim().toLowerCase()
        if (!conversationId || (modo !== 'humano' && modo !== 'bot')) return textResult('Faltan conversation_id o modo ("humano" o "bot").', true)
        const { data: conv } = await supabaseAdmin
          .from('conversations')
          .select('id, status')
          .eq('id', conversationId)
          .eq('bot_id', botId)
          .maybeSingle()
        if (!conv) return textResult('Conversación no encontrada.', true)
        const signer = String(args.nombre || '').trim() || 'Asistente externo (MCP)'
        const toBot = modo === 'bot'
        if (toBot === (conv.status === 'bot')) {
          return textResult(toBot ? 'Esa conversación ya estaba en Modo Bot; no se cambió nada.' : 'Esa conversación ya estaba en Modo Humano; no se cambió nada.')
        }
        const { error: updateError } = await supabaseAdmin.from('conversations').update({ status: toBot ? 'bot' : 'open' }).eq('id', conversationId)
        if (updateError) return textResult(`No se pudo cambiar el modo: ${updateError.message}`, true)

        await supabaseAdmin.from('messages').insert({
          conversation_id: conversationId,
          bot_id: botId,
          sender: 'bot',
          is_internal_note: true,
          content: `${toBot ? '🤖 [Transferido]: Conversación asignada al bot.' : '⏸️ [Bot Pausado] Conversación en espera de agente.'} (por ${signer}, vía MCP)`
        })
        return textResult(toBot
          ? 'Listo — la conversación quedó en MODO BOT 🤖. El bot contestará cuando el cliente escriba de nuevo.'
          : 'Listo — la conversación quedó en MODO HUMANO ⏸️. El bot ya no le contesta al cliente.')
      }

      case 'responder_como_humano': {
        const conversationId = String(args.conversation_id || '').trim()
        const mensaje = String(args.mensaje || '').trim()
        const rawFiles: any[] = Array.isArray(args.adjuntos) ? args.adjuntos.slice(0, 10) : []
        if (!conversationId || (!mensaje && rawFiles.length === 0)) return textResult('Faltan conversation_id y el mensaje o los adjuntos.', true)
        const guessType = (url: string): 'image' | 'video' | 'audio' | 'document' => {
          const ext = (url.split('?')[0].split('#')[0].split('.').pop() || '').toLowerCase()
          if (['mp4', 'mov', '3gp', 'webm'].includes(ext)) return 'video'
          if (['mp3', 'ogg', 'opus', 'aac', 'm4a', 'wav'].includes(ext)) return 'audio'
          if (['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv'].includes(ext)) return 'document'
          return 'image'
        }
        const files: { url: string; type: 'image' | 'video' | 'audio' | 'document'; name?: string }[] = []
        for (const f of rawFiles) {
          const url = String(f?.url || '').trim()
          if (!/^https:\/\//i.test(url)) return textResult(`Cada adjunto necesita una URL pública https. Recibí: "${url.slice(0, 80)}"`, true)
          const type = ['image', 'video', 'audio', 'document'].includes(f?.tipo) ? f.tipo : guessType(url)

          const finalUrl = type === 'image' && /\.webp($|[?#])/i.test(url)
            ? (await rehostImageUrl(url, `mcp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)) || url
            : url
          files.push({ url: finalUrl, type, ...(f?.nombre ? { name: String(f.nombre).slice(0, 120) } : {}) })
        }
        const { data: conv } = await supabaseAdmin
          .from('conversations')
          .select('id, contact_id, channel_id, status')
          .eq('id', conversationId)
          .eq('bot_id', botId)
          .maybeSingle()
        if (!conv) return textResult('Conversación no encontrada.', true)
        if (conv.status === 'bot') {
          return textResult('Esa conversación está en Modo Bot. Usa responder_a_cliente (el bot redacta con tu guía) o primero cambiar_modo_conversacion con modo "humano".', true)
        }
        const { data: contact } = await supabaseAdmin
          .from('contacts')
          .select('id, email, whatsapp_id, variables')
          .eq('id', conv.contact_id)
          .maybeSingle()
        if (!contact) return textResult('Contacto no encontrado.', true)
        let channel: any = null
        if (conv.channel_id) {
          const { data } = await supabaseAdmin.from('channels').select('*').eq('id', conv.channel_id).maybeSingle()
          channel = data
        }
        if (!channel || !isDeliverableChannelType(channel.type)) return textResult('Este canal no puede recibir mensajes salientes.', true)
        const recipientId = channel.type === 'email'
          ? contact.email
          : channel.type === 'instagram' && contact.variables?.instagramSendId
            ? contact.variables.instagramSendId
            : contact.whatsapp_id
        if (!recipientId) return textResult('El contacto no tiene un identificador válido para este canal.', true)

        if (channel.type === 'whatsapp' && !(await hasOpenWhatsAppWindow(botId, contact.whatsapp_id || ''))) {
          return textResult('No se mandó: pasaron más de 24 h desde el último mensaje del cliente y WhatsApp no permite texto libre fuera de esa ventana (hace falta una plantilla aprobada, desde la Bandeja).', true)
        }
        const signer = String(args.nombre || '').trim() || 'Asistente externo (MCP)'
        const { data: saved, error: saveError } = await supabaseAdmin.from('messages').insert({
          conversation_id: conversationId,
          bot_id: botId,
          sender: 'operator',
          content: mensaje,
          ...(files.length > 0 ? { attachments: files } : {}),
          status: channel.type === 'email' ? 'sent' : 'pending',
          payload: { operator_name: signer, via: 'mcp', delivery_status: channel.type === 'email' ? 'sent' : 'accepted' }
        }).select('id').single()
        if (saveError || !saved) return textResult(`No se pudo guardar el mensaje: ${saveError?.message || 'error desconocido'}`, true)
        await deliverFlowReplies({
          channel,
          recipientId,
          replies: [{ content: mensaje, messageId: saved.id, ...(files.length > 0 ? { attachments: files as any } : {}) }],
          botId,
          conversationId
        })
        await supabaseAdmin.from('conversations').update({
          last_message_preview: mensaje || (files.length === 1 ? `📎 ${files[0].name || 'Archivo'}` : `📎 ${files.length} archivos`),
          last_message_at: new Date().toISOString()
        }).eq('id', conversationId)
        const sentLabel = `${mensaje ? `"${mensaje}"` : ''}${mensaje && files.length ? ' + ' : ''}${files.length ? `${files.length} archivo(s)` : ''}`
        if (channel.type === 'whatsapp') {

          const { data: after } = await supabaseAdmin.from('messages').select('status').eq('id', saved.id).maybeSingle()
          if (after?.status !== 'sent') {
            return textResult(`El mensaje quedó guardado en la Bandeja pero WhatsApp no confirmó la entrega: puede que NO le haya llegado al cliente. Revisa Flujos → Registro de Errores o reenvíalo desde la Bandeja. Contenido: ${sentLabel}`, true)
          }
        }
        return textResult(`Listo, se le mandó al cliente como asesor (${signer}): ${sentLabel}`)
      }

      case 'asignar_conversacion': {
        const conversationId = String(args.conversation_id || '').trim()
        const asesorQuery = String(args.asesor || '').trim()
        const accion = ['agregar', 'quitar', 'reemplazar'].includes(String(args.accion)) ? String(args.accion) : 'agregar'
        if (!conversationId || !asesorQuery) return textResult('Faltan conversation_id o asesor.', true)
        const fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
        const admins: any[] = (Array.isArray(bot.settings?.admins) ? bot.settings.admins : []).filter((a: any) => a?.id)
        const q = fold(asesorQuery)
        const exact = admins.filter(a => fold(String(a.name || '')) === q || String(a.id) === asesorQuery)
        const matches = exact.length > 0 ? exact : admins.filter(a => fold(String(a.name || '')).includes(q))
        if (matches.length === 0) return textResult(`No encontré a ningún asesor llamado "${asesorQuery}". Asesores disponibles: ${admins.map(a => a.name || a.id).join(', ') || 'ninguno'}.`, true)
        if (matches.length > 1) return textResult(`"${asesorQuery}" coincide con varios asesores (${matches.map(a => a.name).join(', ')}). Dime el nombre completo.`, true)
        const advisor = matches[0]
        const advisorName = String(advisor.name || advisor.id)
        const signer = String(args.nombre || '').trim() || 'Asistente externo (MCP)'
        let result: string | null = null

        for (let attempt = 0; attempt < 3 && !result; attempt++) {
          const { data: conv } = await supabaseAdmin.from('conversations').select('id, assigned_admin_ids').eq('id', conversationId).eq('bot_id', botId).maybeSingle()
          if (!conv) return textResult('Conversación no encontrada.', true)
          const current: string[] = Array.isArray(conv.assigned_admin_ids) ? conv.assigned_admin_ids : []
          const next = accion === 'quitar'
            ? current.filter(id => id !== String(advisor.id))
            : accion === 'reemplazar' ? [String(advisor.id)] : (current.includes(String(advisor.id)) ? current : [...current, String(advisor.id)])
          if (JSON.stringify(next) === JSON.stringify(current)) {
            result = accion === 'quitar' ? `${advisorName} no estaba asignado a esa conversación; no se cambió nada.` : `${advisorName} ya estaba asignado a esa conversación; no se cambió nada.`
            break
          }
          const { data: updated } = await supabaseAdmin.from('conversations').update({ assigned_admin_ids: next }).eq('id', conversationId).eq('assigned_admin_ids', JSON.stringify(current)).select('id')
          if (updated && updated.length > 0) {
            await supabaseAdmin.from('messages').insert({
              conversation_id: conversationId,
              bot_id: botId,
              sender: 'bot',
              is_internal_note: true,
              content: `👤 [Asignación]: ${signer} (vía MCP) ${accion === 'quitar' ? `quitó a ${advisorName} de` : accion === 'reemplazar' ? `dejó solo a ${advisorName} en` : `agregó a ${advisorName} en`} los asesores asignados.`
            })
            const names = next.map(id => String(admins.find(a => String(a.id) === id)?.name || id))
            result = `Listo — asesores asignados ahora: ${names.length ? names.join(', ') : 'nadie'}.`
          }
        }
        return textResult(result || 'No se pudo asignar (la conversación cambió al mismo tiempo); intenta de nuevo.', !result)
      }

      case 'ver_pendientes': {
        const dias = Math.min(Math.max(Number(args.dias) || 3, 1), 14)
        const limite = Math.min(Math.max(Number(args.limite) || 25, 1), 50)
        const since = new Date(Date.now() - dias * 24 * 60 * 60 * 1000).toISOString()
        const { data: convs } = await supabaseAdmin
          .from('conversations')
          .select('id, contact_id, status, last_message_at')
          .eq('bot_id', botId)
          .gte('last_message_at', since)
          .order('last_message_at', { ascending: false })
          .limit(200)
        const convIds = (convs || []).map(c => c.id)
        const lastByConv = new Map<string, any>()
        for (let i = 0; i < convIds.length; i += 50) {
          const { data: msgs } = await supabaseAdmin
            .from('messages')
            .select('conversation_id, sender, content, created_at, attachments')
            .in('conversation_id', convIds.slice(i, i + 50))
            .or('is_internal_note.is.null,is_internal_note.eq.false')
            .gte('created_at', since)
            .order('created_at', { ascending: false })
            .limit(2000)
          for (const m of (msgs || []) as any[]) if (!lastByConv.has(m.conversation_id)) lastByConv.set(m.conversation_id, m)
        }
        const unanswered = (convs || []).filter(c => lastByConv.get(c.id)?.sender === 'contact').slice(0, limite)
        const contactIds = Array.from(new Set([...unanswered.map(c => c.contact_id)].filter(Boolean)))
        const { data: drafts } = await supabaseAdmin
          .from('quoter_quotes')
          .select('id, conversation_id, contact_id, total, currency, created_at, not_found')
          .eq('bot_id', botId)
          .eq('status', 'draft')
          .or('is_test.is.null,is_test.eq.false')
          .gte('created_at', since)
          .order('created_at', { ascending: false })
          .limit(50)
        for (const d of drafts || []) if (d.contact_id) contactIds.push(d.contact_id)
        const { data: contactRows } = contactIds.length
          ? await supabaseAdmin.from('contacts').select('id, first_name, last_name, whatsapp_id, email, tags').in('id', Array.from(new Set(contactIds)))
          : { data: [] as any[] }
        const contactsById = new Map((contactRows || []).map((c: any) => [c.id, c]))
        const ago = (iso: string) => {
          const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
          return min < 60 ? `${min} min` : min < 1440 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} días`
        }
        const statusLabel: Record<string, string> = { bot: 'Modo Bot', open: 'Con un humano', resolved: 'Cerrada' }
        const unansweredLines = unanswered
          .filter(c => !((contactsById.get(c.contact_id) as any)?.tags || []).includes('Spam'))
          .map(c => {
            const m = lastByConv.get(c.id)
            const fotos = Array.isArray(m?.attachments) && m.attachments.length ? ` [${m.attachments.length} foto(s)/archivo(s)]` : ''
            return `• ${c.id} — ${contactLabel(contactsById.get(c.contact_id))} — ${statusLabel[c.status] || c.status} — esperando ${ago(m.created_at)} — último mensaje: "${String(m?.content || '').slice(0, 120)}"${fotos}`
          })
        const draftLines = (drafts || []).map((d: any) =>
          `• ${d.conversation_id} — ${contactLabel(contactsById.get(d.contact_id))} — borrador de ${formatMoney(Number(d.total) || 0, d.currency || '$')} hecho hace ${ago(d.created_at)}${Array.isArray(d.not_found) && d.not_found.length ? ` — sin cotizar: ${d.not_found.join(', ')}` : ''}`)
        return textResult([
          `SIN RESPONDER (el último mensaje es del cliente), últimos ${dias} días: ${unansweredLines.length}`,
          ...(unansweredLines.length ? unansweredLines : ['(ninguna)']),
          '',
          `COTIZACIONES EN BORRADOR SIN ENVIAR: ${draftLines.length}`,
          ...(draftLines.length ? draftLines : ['(ninguna)']),
          '',
          'Para ver una: ver_conversacion / ver_cotizacion_pendiente con el id.'
        ].join('\n'))
      }

      case 'ver_catalogo_cotizador': {
        const quoter = bot.settings?.quoter || {}
        const q = String(args.busqueda || '').trim().toLowerCase()
        const items = getUsableQuoterItems(quoter).filter((it: any) => !q || String(it.name).toLowerCase().includes(q) || String(it.category || '').toLowerCase().includes(q))
        if (items.length === 0) return textResult(q ? `No hay elementos que coincidan con "${args.busqueda}".` : 'El Cotizador no tiene elementos configurados.')
        const currency = quoter.currency?.trim() || '$'
        const learnings: any[] = Array.isArray(quoter.learnings) ? quoter.learnings.filter((l: any) => l?.status === 'approved') : []
        return textResult([
          ...items.map((it: any) => `- "${String(it.name).trim()}": ${formatMoney(Number(it.price), currency)}${it.unit ? ` por ${it.unit}` : ''}${it.description ? ` — ${String(it.description).trim()}` : ''}${it.hints ? ` — cómo reconocerlo: ${String(it.hints).trim()}` : ''}`),
          ...(q ? [] : ['', `APRENDIZAJES APROBADOS (${learnings.length}) — síguelos al cotizar:`, ...learnings.map(l => `- ${l.kind === 'visual' ? '(según la foto) ' : ''}${String(l.text).trim()}`)])
        ].join('\n'))
      }

      case 'ver_cotizacion_pendiente': {
        const conversationId = String(args.conversation_id || '').trim()
        const draft = await latestQuoteDraft(botId, conversationId)
        if (!draft) return textResult('Esa conversación no tiene ningún borrador de cotización pendiente. Puedes armar uno con cotizar.')
        return textResult(`Borrador ${draft.id} (creado ${draft.created_at}):\n${describeQuote(draft)}`)
      }

      case 'ver_cotizaciones_enviadas': {
        const conversationId = String(args.conversation_id || '').trim()
        const { data: conv } = await supabaseAdmin.from('conversations').select('id').eq('id', conversationId).eq('bot_id', botId).maybeSingle()
        if (!conv) return textResult('No encontré esa conversación en este bot.', true)
        const limite = Math.min(Math.max(Number(args.limite) || 3, 1), 5)
        const { data: sent, error } = await supabaseAdmin
          .from('quoter_quotes')
          .select('*')
          .eq('bot_id', botId)
          .eq('conversation_id', conversationId)
          .eq('status', 'sent')
          .eq('is_test', false)
          .order('created_at', { ascending: false })
          .limit(limite)
        if (error) return textResult(`Error trayendo cotizaciones: ${error.message}`, true)
        if (!sent || sent.length === 0) return textResult('Esa conversación no tiene cotizaciones enviadas al cliente.')
        return textResult(sent.map((q: any, i: number) => `${i === 0 ? 'MÁS RECIENTE — ' : ''}Cotización ${q.id} (enviada ${q.sent_at || q.created_at}):\n${describeQuote(q)}`).join('\n\n'))
      }

      case 'cotizar': {
        const conversationId = String(args.conversation_id || '').trim()
        const { data: conv } = await supabaseAdmin.from('conversations').select('id, contact_id').eq('id', conversationId).eq('bot_id', botId).maybeSingle()
        if (!conv) return textResult('No encontré esa conversación en este bot.', true)
        const quoter = { ...(bot.settings?.quoter || {}), autoSendKeywords: [] }
        if (getUsableQuoterItems(quoter).length === 0) return textResult('El Cotizador no tiene elementos configurados.', true)
        let saved: any = null
        const executor = buildQuoterExecutor({
          settings: quoter,
          assistantMode: true,
          allowManualItems: true,
          logQuote: async (entry) => { saved = entry }
        })
        const out = await executor(QUOTER_TOOL_NAME, {
          elementos: Array.isArray(args.elementos) ? args.elementos : [],
          elementos_manuales: Array.isArray(args.cargos_manuales) ? args.cargos_manuales : [],
          nota: args.nota
        })
        if (!saved) return textResult(out, true)

        const { data: photoRows } = await supabaseAdmin
          .from('messages')
          .select('attachments')
          .eq('conversation_id', conversationId)
          .eq('sender', 'contact')
          .not('attachments', 'is', null)
          .order('created_at', { ascending: false })
          .limit(10)
        const photo = (photoRows || []).flatMap((r: any) => Array.isArray(r.attachments) ? r.attachments : []).find((a: any) => a?.type === 'image' && a?.url)?.url || null
        await supabaseAdmin.from('quoter_quotes').update({ status: 'superseded', updated_at: new Date().toISOString() })
          .eq('bot_id', botId).eq('conversation_id', conversationId).eq('status', 'draft')
        const { data: row, error } = await supabaseAdmin.from('quoter_quotes').insert({
          bot_id: botId,
          conversation_id: conversationId,
          contact_id: conv.contact_id,
          currency: saved.currency,
          total: saved.total,
          items: saved.items,
          not_found: saved.notFound,
          note: saved.note || null,
          status: 'draft',
          image_url: photo
        }).select('*').single()
        if (error) return textResult(`No se pudo guardar el borrador: ${error.message}`, true)
        await supabaseAdmin.from('messages').insert({
          conversation_id: conversationId, bot_id: botId, sender: 'bot', is_internal_note: true,
          content: `🧮 [Cotizador]: Borrador armado vía MCP (${String(args.nota || '').trim() || 'asistente externo'}) — total ${formatMoney(Number(saved.total) || 0, saved.currency || '$')}.`
        })
        return textResult(`Borrador guardado (todavía NO se le manda al cliente):\n${describeQuote(row)}\n\nPara mandarlo: enviar_cotizacion. Para cambiarlo: corregir_cotizacion.`)
      }

      case 'corregir_cotizacion': {
        const conversationId = String(args.conversation_id || '').trim()
        const correccion = String(args.correccion || '').trim()
        if (!correccion) return textResult('Falta la corrección.', true)
        const draft = await latestQuoteDraft(botId, conversationId)
        if (!draft) return textResult('Esa conversación no tiene borrador pendiente. Arma uno con cotizar.', true)
        const res = await correctQuoterDraft({ botId, draftId: draft.id, correctionText: correccion, adminName: String(args.nombre || '').trim() || 'ChatGPT (MCP)' })
        if (res.ok === false) return textResult(res.error, true)
        return textResult(`Borrador corregido:\n${describeQuote(res.draft)}${res.assistantReply ? `\n\n${res.assistantReply}` : ''}`)
      }

      case 'enviar_producto_a_aprobacion': {

        const conversationId = String(args.conversation_id || '').trim()
        const nombre = String(args.nombre || '').trim()
        const venta = Number(args.precio_venta)
        if (!conversationId || !nombre) return textResult('Faltan conversation_id y nombre.', true)
        if (!Number.isFinite(venta) || venta < 0) return textResult('Falta un precio_venta válido.', true)
        const compraRaw = args.precio_compra
        const compra = compraRaw === undefined || compraRaw === null || compraRaw === '' ? null : Number(compraRaw)
        if (compra !== null && (!Number.isFinite(compra) || compra < 0)) return textResult('precio_compra debe ser un número mayor o igual a 0.', true)
        const cantidad = args.cantidad === undefined || args.cantidad === null || args.cantidad === '' ? 1 : Number(args.cantidad)
        if (!Number.isFinite(cantidad) || cantidad <= 0) return textResult('cantidad debe ser mayor a 0.', true)
        const { data: conv } = await supabaseAdmin.from('conversations').select('id').eq('id', conversationId).eq('bot_id', botId).maybeSingle()
        if (!conv) return textResult('No encontré esa conversación en este bot.', true)
        const lockedDraft = await latestQuoteDraft(botId, conversationId)
        if (lockedDraft) {
          const conflict = lockConflict(await getAuditRow(botId, lockedDraft.id), args.token_bloqueo ? String(args.token_bloqueo) : null)
          if (conflict) return textResult(conflict, true)
        }
        const settings = bot.settings || {}
        const admins: any[] = Array.isArray(settings.admins) ? settings.admins : []
        const wantedAdmin = String(args.asesor || '').trim().toLowerCase()
        const adminRow = wantedAdmin
          ? admins.find(a => String(a?.name || '').trim().toLowerCase() === wantedAdmin && a?.phone)
          : admins.find(a => a?.phone)
        if (!adminRow) return textResult(wantedAdmin ? `No encontré al asesor "${args.asesor}" con teléfono en Ajustes → Administradores.` : 'No hay ningún administrador con teléfono en Ajustes → Administradores.', true)
        let imageUrl: string | null = null
        let photoNote = ''
        if (String(args.foto || '').trim()) {
          const stored = await storeImageFromSource(String(args.foto), nombre)
          if ('error' in stored) photoNote = ` (la foto no se pudo guardar: ${stored.error})`
          else imageUrl = stored.url
        }
        const res = await createAndSendProductProposal({
          botId,
          settings,
          conversationId,
          admin: { name: String(adminRow.name).trim(), phone: String(adminRow.phone).replace(/\D/g, '') },
          fields: {
            name: nombre,
            salePrice: venta,
            quantity: cantidad,
            costPrice: compra,
            supplierUrl: String(args.link_proveedor || ''),
            unit: String(args.unidad || ''),
            category: String(args.categoria || '') || 'Agregado por ChatGPT',
            description: String(args.descripcion || ''),
            hints: String(args.como_reconocerlo || ''),
            imageUrl,
            replacesNotFound: String(args.elemento_sin_cotizar || ''),
            createdBy: 'ChatGPT (MCP)',
            usageType: normalizeUsageType(args.tipo_uso)
          }
        })

        if (res.ok === false) return textResult(res.duplicateOf ? `${res.error} (propuesta ${res.duplicateOf}; no se volvió a mandar)` : res.error, !res.duplicateOf)
        const currency = res.draft?.currency || '$'
        return textResult([
          `Listo, le llegó a ${String(adminRow.name).trim()} por WhatsApp con la cotización completa y los botones Aprobar / Enviar${photoNote}. Propuesta ${res.proposal.id}.`,
          `${nombre}: ${formatMoney(venta, currency)} × ${cantidad} = ${formatMoney(venta * cantidad, currency)}. Total tentativo de la cotización: ${formatMoney((Number(res.draft?.total) || 0) + venta * cantidad, currency)}.`,
          'Todavía NO está en el catálogo ni en la cotización: se agrega cuando la aprueben. Si la corrigen, lo verás con ver_propuestas_producto.'
        ].join('\n'))
      }

      case 'aprobar_elemento_pendiente_cotizador': {
        const propuestaId = String(args.propuesta_id || '').trim()
        if (!propuestaId) return textResult('Falta propuesta_id.', true)
        const res = await approveProductProposal({ botId, settings: bot.settings || {}, proposalId: propuestaId, approvedBy: String(args.nombre || '').trim() || 'ChatGPT (MCP)' })
        return textResult(res.message, !res.ok)
      }

      case 'corregir_propuesta_producto': {
        const propuestaId = String(args.propuesta_id || '').trim()
        if (!propuestaId) return textResult('Falta propuesta_id.', true)
        const { data: p0 } = await supabaseAdmin.from('quoter_product_proposals').select('id, draft_id').eq('id', propuestaId).eq('bot_id', botId).maybeSingle()
        if (!p0) return textResult('No encontré esa propuesta en este negocio.', true)
        if (p0.draft_id) {
          const conflict = lockConflict(await getAuditRow(botId, p0.draft_id), args.token_bloqueo ? String(args.token_bloqueo) : null)
          if (conflict) return textResult(conflict, true)
        }
        const num = (v: any, label: string, min = 0): number | undefined | string => {
          if (v === undefined || v === null || v === '') return undefined
          const n = Number(v)
          return Number.isFinite(n) && n >= min ? n : `${label} debe ser un número válido.`
        }
        const patch: ProposalPatch = {}
        const venta = num(args.precio_venta, 'precio_venta'); if (typeof venta === 'string') return textResult(venta, true); if (venta !== undefined) patch.sale_price = venta
        const compra = num(args.precio_compra, 'precio_compra'); if (typeof compra === 'string') return textResult(compra, true); if (compra !== undefined) patch.cost_price = compra
        const cantidad = num(args.cantidad, 'cantidad', 0.0001); if (typeof cantidad === 'string') return textResult(cantidad, true); if (cantidad !== undefined) patch.quantity = cantidad
        const txt = (v: any) => (v === undefined ? undefined : String(v || '').trim() || null)
        if (txt(args.nombre)) patch.name = String(txt(args.nombre)).slice(0, 120)
        if (args.link_proveedor !== undefined) patch.supplier_url = txt(args.link_proveedor)
        if (args.unidad !== undefined) patch.unit = txt(args.unidad)
        if (args.categoria !== undefined) patch.category = txt(args.categoria)
        if (args.descripcion !== undefined) patch.description = txt(args.descripcion)
        if (args.como_reconocerlo !== undefined) patch.hints = txt(args.como_reconocerlo)
        if (args.elemento_sin_cotizar !== undefined) patch.replaces_not_found = txt(args.elemento_sin_cotizar)
        if (args.tipo_uso !== undefined) {
          const u = normalizeUsageType(args.tipo_uso)
          if (!u) return textResult('tipo_uso debe ser "reutilizable" o "desechable".', true)
          patch.usage_type = u
        }
        if (String(args.foto || '').trim()) {
          const stored = await storeImageFromSource(String(args.foto), String(patch.name || 'producto'))
          if ('error' in stored) return textResult(`La foto no se pudo guardar: ${stored.error}`, true)
          patch.image_url = stored.url
        }
        if (String(args.asesor || '').trim()) {
          const admins: any[] = Array.isArray(bot.settings?.admins) ? bot.settings.admins : []
          const a = admins.find(x => String(x?.name || '').trim().toLowerCase() === String(args.asesor).trim().toLowerCase() && x?.phone)
          if (!a) return textResult(`No encontré al asesor "${args.asesor}" con teléfono en Ajustes → Administradores.`, true)
          patch.admin_name = String(a.name).trim()
          patch.admin_phone = String(a.phone).replace(/\D/g, '')
        }
        const res = await updateProductProposal({ botId, settings: bot.settings || {}, proposalId: propuestaId, patch, editor: 'ChatGPT (MCP)', reason: String(args.motivo || ''), resend: args.reenviar !== false })
        if (res.ok === false) return textResult(res.error, true)
        if (!res.changed.length) return textResult('No había nada distinto que corregir; no se cambió ni se volvió a mandar nada.')
        const pr = res.proposal
        return textResult([
          `Propuesta ${pr.id} corregida (${res.changed.join(', ')}): ${pr.name} — ${formatMoney(Number(pr.sale_price), '$')} × ${pr.quantity}${pr.usage_type ? ` — ${pr.usage_type}` : ''}. Sigue pendiente de aprobación.`,
          res.resent ? `Se le volvió a mandar a ${pr.admin_name} con los botones Aprobar / Enviar.` : (args.reenviar === false ? 'No se reenvió (reenviar: false).' : `No se pudo reenviar: ${res.resendError}`)
        ].join('\n'), args.reenviar !== false && !res.resent)
      }

      case 'reenviar_producto_a_aprobacion': {
        const propuestaId = String(args.propuesta_id || '').trim()
        const { data: p } = await supabaseAdmin.from('quoter_product_proposals').select('*').eq('id', propuestaId).eq('bot_id', botId).maybeSingle()
        if (!p) return textResult('No encontré esa propuesta en este negocio.', true)
        if (!['pending', 'correcting'].includes(p.status)) return textResult(`Esa propuesta ya no está pendiente (${p.status}); no se reenvió.`, true)
        const res = await sendProposalToAdmin({ botId, settings: bot.settings || {}, proposal: p as any })
        if (!res.ok) return textResult(res.error || 'No se pudo reenviar.', true)
        return textResult(res.viaTemplate
          ? `La ventana de 24 h de ${p.admin_name} está cerrada: le llegó la plantilla; cuando responda "ver" le llega la notificación completa con foto y botones.`
          : `Listo, se le reenvió a ${p.admin_name}${res.withPhoto ? ' con la foto del cliente' : ' (esta cotización no tiene foto)'}, la cotización completa y los botones Aprobar / Enviar.`)
      }

      case 'ver_propuestas_producto': {
        const conversationId = String(args.conversation_id || '').trim()
        let q = supabaseAdmin.from('quoter_product_proposals').select('*').eq('bot_id', botId).order('created_at', { ascending: false }).limit(30)
        if (conversationId) q = q.eq('conversation_id', conversationId)
        const { data, error } = await q
        if (error) return textResult(`Error: ${error.message}`, true)
        if (!data || data.length === 0) return textResult('No hay propuestas de producto.')
        return textResult(data.map((p: any) => `• ${p.id} — ${p.name} — ${p.status}${p.usage_type ? ` — ${p.usage_type}` : ''} — venta $${p.sale_price} × ${p.quantity}${p.cost_price !== null ? ` (compra $${p.cost_price})` : ''} — conversación ${p.conversation_id}${p.correction_note ? ` — corrección: ${p.correction_note}` : ''}${p.result_note ? ` — ${p.result_note}` : ''}`).join('\n'))
      }

      case 'mandar_cotizacion_a_revision': {

        const conversationId = String(args.conversation_id || '').trim()
        const draft = await latestQuoteDraft(botId, conversationId)
        if (!draft) return textResult('Esa conversación ya no tiene una cotización pendiente (o ya se le mandó al cliente); no se mandó nada.', true)
        const revConflict = lockConflict(await getAuditRow(botId, draft.id), args.token_bloqueo ? String(args.token_bloqueo) : null)
        if (revConflict) return textResult(revConflict, true)
        const settings = bot.settings || {}
        const admins: any[] = Array.isArray(settings.admins) ? settings.admins : []
        const wanted = (Array.isArray(args.asesores) ? args.asesores : []).map((n: any) => String(n || '').trim().toLowerCase()).filter(Boolean)
        const targets = wanted.length
          ? admins
              .filter(a => wanted.includes(String(a?.name || '').trim().toLowerCase()) && a?.phone)
              .map(a => ({ name: String(a.name).trim(), phone: String(a.phone).replace(/\D/g, '') }))
              .filter(a => a.phone)
          : quoteDraftWhatsAppTargets(settings)
        if (targets.length === 0) {
          return textResult(`No encontré a quién mandarla${wanted.length ? ` (${args.asesores.join(', ')})` : ''}: el asesor tiene que existir en Ajustes → Administradores con teléfono. Asesores: ${admins.map(a => String(a?.name || '').trim()).filter(Boolean).join(', ')}.`, true)
        }
        const nuevos = (Array.isArray(args.elementos_nuevos) ? args.elementos_nuevos : []).map((x: any) => String(x || '').trim()).filter(Boolean)
        const comentario = String(args.comentario || '').trim()
        const comment = [
          '🤖 Revisada por ChatGPT.',
          ...(nuevos.length ? [`Elementos nuevos agregados al catálogo: ${nuevos.join('; ')}.`] : []),
          ...(comentario ? [comentario] : [])
        ].join(' ')
        const contactLabel = await contactLabelForConversation(conversationId)

        const completeness = await isDraftComplete(botId, draft)

        await ensureAuditRow(botId, draft)
        const sentTo: string[] = []
        const failed: string[] = []
        const already: string[] = []
        const requestIds: string[] = []
        for (const admin of targets) {

          const idempotencyKey = args.forzar_reenvio === true ? undefined : `rev:${botId}:${draft.id}:v${Number(draft.version) || 1}:${completeness.complete ? 'lista' : 'incompleta'}:${admin.phone.slice(-10)}`
          const res = await sendQuoteDraftToAdmin({ botId, settings, draft, admin, contactLabel, comment, withSendButton: completeness.complete, requestedBy: 'ChatGPT (MCP)', idempotencyKey })
          if (res.requestId) requestIds.push(res.requestId)
          if (res.duplicate) already.push(`${admin.name} (solicitud ${res.duplicate.id}, ${res.duplicate.created_at})`)
          else if (res.ok) sentTo.push(admin.name)
          else failed.push(`${admin.name} (${res.error})`)
        }
        if (sentTo.length) {
          await supabaseAdmin.from('messages').insert({
            conversation_id: conversationId, bot_id: botId, sender: 'bot', is_internal_note: true,
            content: `🧮 [Cotizador]: ChatGPT mandó la cotización a revisión por WhatsApp a ${sentTo.join(', ')}${nuevos.length ? ` — elementos nuevos: ${nuevos.join('; ')}` : ''}.`
          })
        }
        return textResult([
          sentTo.length
            ? (completeness.complete
              ? `Listo, le llegó con el botón "Enviar" a: ${sentTo.join(', ')}. Todavía NO se le manda al cliente.`
              : `Le llegó a ${sentTo.join(', ')} SIN botón "Enviar" porque todavía no está completa (falta: ${[...completeness.missing, ...completeness.pendingProposals.map(n => `${n} (esperando aprobación)`), ...completeness.pendingInfo.map(i => `dato pendiente: ${i}`)].join(', ')}). El botón llega cuando se completa.`)
            : already.length ? 'No se volvió a mandar a nadie.' : 'No le llegó a nadie.',
          ...(already.length ? [`Ya tenían esta misma versión (v${Number(draft.version) || 1}): ${already.join('; ')}. Usa forzar_reenvio si de verdad hay que mandarla otra vez.`] : []),
          ...(failed.length ? [`No se pudo a: ${failed.join('; ')}`] : []),
          ...(requestIds.length ? [`Solicitudes: ${requestIds.join(', ')} (ver_historial_revisiones).`] : []),
          ...(Array.isArray(draft.not_found) && draft.not_found.length ? [`Ojo: todavía tiene elementos sin cotizar: ${draft.not_found.join(', ')}.`] : [])
        ].join('\n'), sentTo.length === 0 && already.length === 0)
      }

      case 'enviar_cotizacion': {
        const conversationId = String(args.conversation_id || '').trim()
        const draft = await latestQuoteDraft(botId, conversationId)
        if (!draft) return textResult('Esa conversación no tiene borrador pendiente para enviar.', true)
        const signer = String(args.nombre || '').trim() || 'ChatGPT (MCP)'
        const res = await sendQuoterDraftToClient({ botId, draftId: draft.id, adminName: signer, via: 'panel' })
        if (res.ok === false) return textResult(`No se pudo mandar: ${res.error}`, true)
        await notifyQuoteDraftTeam({ botId, settings: bot.settings || {}, draftId: draft.id, actorName: signer, action: 'sent', via: 'whatsapp', announce: true, total: formatMoney(Number(draft.total) || 0, draft.currency || '$') })
        const { data: held } = await supabaseAdmin.from('messages').select('id').eq('conversation_id', conversationId).eq('payload->>awaiting_window', 'true').limit(1)
        return textResult(held && held.length
          ? `Listo. Como pasaron más de 24 h, se le mandó la plantilla para retomar y la cotización (${formatMoney(Number(draft.total) || 0, draft.currency || '$')}) le llega en cuanto conteste.`
          : `Listo, se le mandó la cotización al cliente (${formatMoney(Number(draft.total) || 0, draft.currency || '$')}).`)
      }

      default:
        return textResult(`Herramienta desconocida: ${name}`, true)
    }
  } catch (err: any) {
    console.error('MCP: Error ejecutando herramienta', name, err)
    return textResult(`Error inesperado: ${err.message || String(err)}`, true)
  }
}
