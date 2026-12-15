'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  Code,
  Copy,
  Check,
  Search,
  BookOpen,
  Cpu,
  Users,
  GitBranch,
  Bot,
  MessageSquare,
  FileText
} from 'lucide-react'

interface EndpointParam {
  name: string
  in: string
  type: string
  required: boolean
  desc: string
}

interface EndpointItem {
  method: string
  path: string
  desc: string
  parameters: EndpointParam[]
  requestBody?: any
  response: any
}

interface EndpointCategory {
  category: string
  icon: any
  items: EndpointItem[]
}

const ENDPOINTS: EndpointCategory[] = [
  {
    category: 'Cuentas (Accounts)',
    icon: Cpu,
    items: [
      {
        method: 'GET',
        path: '/accounts/me',
        desc: 'Obtiene los detalles comerciales de la cuenta del chatbot actual.',
        parameters: [],
        response: {
          page_id: 1079750,
          name: "ChatbotPro IA Business",
          active: true,
          created: 1718000000,
          total_users: 124
        }
      },
      {
        method: 'GET',
        path: '/accounts/admins',
        desc: 'Obtiene el listado de administradores registrados y autorizados en el sistema.',
        parameters: [],
        response: [
          {
            id: 1,
            email: "admin@chatbotpro.ia",
            first_name: "Administrador",
            last_name: "Principal",
            full_name: "Administrador Principal",
            profile_pic: "",
            available: true
          }
        ]
      },
      {
        method: 'GET',
        path: '/accounts/teams',
        desc: 'Obtiene todos los equipos de soporte y agentes definidos para la cuenta.',
        parameters: [],
        response: [
          { id: 1, name: "Ventas" },
          { id: 2, name: "Soporte Técnico" }
        ]
      },
      {
        method: 'GET',
        path: '/accounts/flows',
        desc: 'Obtiene el catálogo de flujos visuales (bots) construidos y listos para ejecutar.',
        parameters: [],
        response: [
          { id: 11111, name: "Flujo Principal de Bienvenida" },
          { id: 22222, name: "Flujo de Ventas y Productos" }
        ]
      },
      {
        method: 'GET',
        path: '/accounts/tags',
        desc: 'Obtiene todas las etiquetas disponibles creadas en la cuenta.',
        parameters: [],
        response: [
          { id: 1995, name: "Lead" },
          { id: 1996, name: "Cliente" }
        ]
      },
      {
        method: 'POST',
        path: '/accounts/tags',
        desc: 'Registra y crea una nueva etiqueta en la cuenta comercial.',
        parameters: [
          { name: 'name', in: 'body/formData', type: 'string', required: true, desc: 'Nombre único de la nueva etiqueta a crear.' }
        ],
        requestBody: {
          name: "Vip_Prospect"
        },
        response: {
          id: 1998
        }
      },
      {
        method: 'DELETE',
        path: '/accounts/tags/{tag_id}',
        desc: 'Elimina de forma permanente una etiqueta creada en la cuenta.',
        parameters: [
          { name: 'tag_id', in: 'path', type: 'integer', required: true, desc: 'ID numérico de la etiqueta a borrar.' }
        ],
        response: {
          success: true
        }
      },
      {
        method: 'GET',
        path: '/accounts/custom_fields',
        desc: 'Obtiene el listado de todas las variables o campos personalizados (CUF) del sistema.',
        parameters: [],
        response: [
          { id: 123, name: "lead_score", type: 1, description: "Calificación del prospecto" },
          { id: 124, name: "ciudad", type: 0, description: "Ciudad de residencia" }
        ]
      },
      {
        method: 'POST',
        path: '/accounts/custom_fields',
        desc: 'Crea una nueva variable o campo personalizado (CUF) en el sistema.',
        parameters: [
          { name: 'name', in: 'body', type: 'string', required: true, desc: 'Nombre de la variable (sin espacios).' },
          { name: 'type', in: 'body', type: 'integer', required: true, desc: 'Tipo: 0-Text, 1-Number, 2-Date, 3-DateTime, 4-Boolean.' },
          { name: 'description', in: 'body', type: 'string', required: false, desc: 'Nota explicativa.' }
        ],
        requestBody: {
          name: "lead_score",
          type: 1,
          description: "Puntuación de leads"
        },
        response: {
          id: 125,
          name: "lead_score"
        }
      },
      {
        method: 'GET',
        path: '/accounts/bot_fields/{bot_field_id}',
        desc: 'Obtiene el valor configurado de una variable global del bot (Bot Field) por su ID.',
        parameters: [
          { name: 'bot_field_id', in: 'path', type: 'integer', required: true, desc: 'ID de la variable del bot.' }
        ],
        response: {
          id: 501,
          name: "agent_name",
          type: 0,
          value: "ProBot"
        }
      },
      {
        method: 'POST',
        path: '/accounts/bot_fields/{bot_field_id}',
        desc: 'Asigna o actualiza el valor de una variable global de bot.',
        parameters: [
          { name: 'bot_field_id', in: 'path', type: 'integer', required: true, desc: 'ID de la variable del bot.' },
          { name: 'value', in: 'body/formData', type: 'string', required: true, desc: 'Nuevo valor a establecer.' }
        ],
        requestBody: {
          value: "Soporte AI"
        },
        response: {
          success: true
        }
      },
      {
        method: 'GET',
        path: '/accounts/integrations',
        desc: 'Obtiene el estado de conexión activa de los proveedores e inteligencias artificiales en el sistema.',
        parameters: [],
        response: {
          openai: { active: true },
          gemini: { active: true },
          claude: { active: true },
          xai: { active: false },
          deepseek: { active: true },
          google_sheets: { active: false },
          email: { active: true }
        }
      }
    ]
  },
  {
    category: 'CRM & Contactos (Contacts)',
    icon: Users,
    items: [
      {
        method: 'POST',
        path: '/contacts',
        desc: 'Registra un nuevo contacto en el CRM (o reusa uno existente por teléfono/correo), con opción de aplicarle etiquetas y variables de forma inmediata. El "id" que regresa es el UUID real del contacto, usable de inmediato en /contacts/{id}/send/whatsapp.',
        parameters: [
          { name: 'phone', in: 'body', type: 'string', required: false, desc: 'Número telefónico con código de país (ej. +528123456789). Obligatorio si no se manda "email".' },
          { name: 'email', in: 'body', type: 'string', required: false, desc: 'Dirección de correo electrónico. Obligatorio si no se manda "phone".' },
          { name: 'first_name', in: 'body', type: 'string', required: false, desc: 'Nombre de pila.' },
          { name: 'last_name', in: 'body', type: 'string', required: false, desc: 'Apellido.' },
          { name: 'actions', in: 'body', type: 'array', required: false, desc: 'Arreglo de acciones iniciales (add_tag, set_field_value).' }
        ],
        requestBody: {
          phone: "+528123456789",
          email: "user@gmail.com",
          first_name: "John",
          last_name: "Smith",
          actions: [
            { action: "add_tag", tag_name: "Lead" },
            { action: "set_field_value", field_name: "ciudad", value: "Monterrey" }
          ]
        },
        response: {
          success: true,
          id: "3f2b9c1e-5a4d-4c3b-8a2f-1e0d9c8b7a65"
        }
      },
      {
        method: 'GET',
        path: '/contacts/{contact_id}',
        desc: 'Obtiene la ficha técnica del contacto por su ID, incluyendo etiquetas y variables asignadas.',
        parameters: [
          { name: 'contact_id', in: 'path', type: 'integer', required: true, desc: 'ID único del contacto en el CRM.' }
        ],
        response: {
          id: 1,
          page_id: 1079750,
          first_name: "John",
          last_name: "Smith",
          channel: 5,
          profile_pic: "",
          locale: "es_MX",
          gender: 1,
          timezone: -6,
          last_sent: 1718000000,
          last_delivered: 1718000000,
          last_seen: 1718000000,
          last_interaction: 1718000000,
          subscribed_date: "2026-06-01 12:00:00",
          subscribed: 1,
          phone: "+1234567890",
          email: "john.smith@gmail.com",
          tags: [
            { id: 1995, name: "Lead" }
          ],
          custom_fields: [
            { id: 123, name: "lead_score", type: 1, value: "85" }
          ]
        }
      },
      {
        method: 'GET',
        path: '/contacts/find_by_custom_field',
        desc: 'Busca contactos en el CRM que coincidan con el valor de una variable específica (ej. correo o teléfono). Retorna hasta 100 resultados, incluyendo el conversation_id de la conversación más reciente de cada contacto (o null si aún no tiene ninguna) — útil para armar un enlace directo a /inbox?conversationId=<uuid>.',
        parameters: [
          { name: 'field_id', in: 'query', type: 'string', required: true, desc: 'ID del campo. Usa "phone" o "email" para búsquedas directas de identidad.' },
          { name: 'value', in: 'query', type: 'string', required: true, desc: 'El valor exacto a buscar.' }
        ],
        response: {
          data: [
            {
              id: 1,
              first_name: "John",
              last_name: "Smith",
              phone: "+1234567890",
              email: "john.smith@gmail.com",
              conversation_id: "3f2b9c1e-5a4d-4c3b-8a2f-1e0d9c8b7a65"
            }
          ]
        }
      },
      {
        method: 'POST',
        path: '/contacts/{contact_id}/tags/{tag_id}',
        desc: 'Asigna una etiqueta específica a un contacto comercial.',
        parameters: [
          { name: 'contact_id', in: 'path', type: 'integer', required: true, desc: 'ID del contacto.' },
          { name: 'tag_id', in: 'path', type: 'integer', required: true, desc: 'ID de la etiqueta.' }
        ],
        response: {
          success: true
        }
      },
      {
        method: 'DELETE',
        path: '/contacts/{contact_id}/tags/{tag_id}',
        desc: 'Remueve una etiqueta específica asignada a un contacto.',
        parameters: [
          { name: 'contact_id', in: 'path', type: 'integer', required: true, desc: 'ID del contacto.' },
          { name: 'tag_id', in: 'path', type: 'integer', required: true, desc: 'ID de la etiqueta.' }
        ],
        response: {
          success: true
        }
      },
      {
        method: 'POST',
        path: '/contacts/{contact_id}/custom_fields/{custom_field_id}',
        desc: 'Asigna el valor de una variable personalizada a un contacto.',
        parameters: [
          { name: 'contact_id', in: 'path', type: 'integer', required: true, desc: 'ID del contacto.' },
          { name: 'custom_field_id', in: 'path', type: 'integer', required: true, desc: 'ID del campo personalizado.' },
          { name: 'value', in: 'body/formData', type: 'string', required: true, desc: 'El valor a guardar.' }
        ],
        requestBody: {
          value: "Monterrey"
        },
        response: {
          success: true
        }
      },
      {
        method: 'POST',
        path: '/contacts/{contact_id}/send/text',
        desc: 'Envía un mensaje de texto inmediato al contacto a través del canal y red de su última interacción.',
        parameters: [
          { name: 'contact_id', in: 'path', type: 'integer', required: true, desc: 'ID del contacto receptor.' },
          { name: 'text', in: 'body', type: 'string', required: true, desc: 'Contenido del mensaje.' },
          { name: 'channel', in: 'body', type: 'string', required: false, desc: 'Canal: messenger, whatsapp, sms, telegram, instagram.' }
        ],
        requestBody: {
          text: "¡Hola! Gracias por escribirnos. ¿Cómo te podemos ayudar?",
          channel: "whatsapp"
        },
        response: {
          success: true
        }
      },
      {
        method: 'POST',
        path: '/contacts/{contact_id}/send/file',
        desc: 'Envía un archivo multimedia (imagen, audio, video, documento) a un contacto.',
        parameters: [
          { name: 'contact_id', in: 'path', type: 'integer', required: true, desc: 'ID del contacto.' },
          { name: 'url', in: 'body', type: 'string', required: true, desc: 'URL pública de descarga directa del archivo.' },
          { name: 'type', in: 'body', type: 'string', required: true, desc: 'Tipo: file, image, audio, video.' },
          { name: 'channel', in: 'body', type: 'string', required: false, desc: 'Canal de mensajería.' }
        ],
        requestBody: {
          url: "https://midominio.com/catalog.pdf",
          type: "file",
          channel: "whatsapp"
        },
        response: {
          success: true
        }
      },
      {
        method: 'GET',
        path: '/whatsapp/message-templates',
        desc: 'Lista las plantillas de WhatsApp del WABA conectado a este bot (mismos datos que Ajustes > Plantillas, en vivo desde Meta), incluyendo el texto real del cuerpo (body_text) y cuántos parámetros {{n}} necesita (param_count). Útil para armar un selector en vez de pedir que se teclee a mano el nombre/idioma/variables de la plantilla.',
        parameters: [],
        response: {
          data: [
            { name: 'contrato_disponible', language: 'en', status: 'APPROVED', category: 'UTILITY', body_text: 'Hola {{1}}, tu contrato ya está listo: {{2}}', param_count: 2 }
          ]
        }
      },
      {
        method: 'POST',
        path: '/contacts/{contact_id}/send/whatsapp',
        desc: 'Envía un mensaje real de WhatsApp al contacto (a diferencia de send/text y send/file, que son endpoints de demostración y no entregan nada). Manda texto libre, un documento por URL pública, o una plantilla pre-aprobada por Meta. Si el contacto lleva más de 24 horas sin escribir, se rechaza con 409 y "requiresTemplate": true a menos que se incluya "template".',
        parameters: [
          { name: 'contact_id', in: 'path', type: 'string', required: true, desc: 'ID (UUID) del contacto, obtenido por ejemplo de find_by_custom_field.' },
          { name: 'text', in: 'body', type: 'string', required: false, desc: 'Texto libre. Solo se envía si el contacto está dentro de la ventana de 24 horas.' },
          { name: 'document', in: 'body', type: 'object', required: false, desc: '{ url, filename }. La URL debe ser pública y accesible por Meta (no acepta binario).' },
          { name: 'template', in: 'body', type: 'object', required: false, desc: '{ name, language, parameters? }. Obligatorio fuera de la ventana de 24 horas; la plantilla debe existir y estar aprobada en Meta Business Manager para este bot.' }
        ],
        requestBody: {
          document: { url: 'https://midominio.com/contrato-1234.pdf', filename: 'Contrato.pdf' },
          template: { name: 'contrato_disponible', language: 'es_MX', parameters: ['https://midominio.com/contrato-1234.pdf'] }
        },
        response: {
          ok: true,
          messageIds: ['wamid.HBgL...'],
          messageType: 'template'
        }
      },
      {
        method: 'POST',
        path: '/contacts/{contact_id}/ai/save_messages',
        desc: 'Añade una conversación histórica al registro del contacto (historial de memoria para IAs).',
        parameters: [
          { name: 'contact_id', in: 'path', type: 'integer', required: true, desc: 'ID del contacto.' },
          { name: 'messages', in: 'body', type: 'array', required: true, desc: 'Arreglo de mensajes conteniendo texto y rol.' }
        ],
        requestBody: {
          messages: [
            { text: "Hola, me interesa agendar una cita.", role: "user", type: "text" },
            { text: "Hola. Con gusto te ayudo a agendar.", role: "assistant", type: "text" }
          ]
        },
        response: {
          success: true
        }
      }
    ]
  },
  {
    category: 'Revisión de chats y pendientes del Copiloto',
    icon: MessageSquare,
    items: [
      {
        method: 'GET',
        path: '/conversations',
        desc: 'Lista las conversaciones de la cuenta, de la más reciente a la más vieja, con el contacto, el último mensaje (con la liga de imágenes/documentos), si está sin responder o sin leer, quién la atiende y sus etiquetas. Para paginar, manda en "before" el "next_before" de la respuesta.',
        parameters: [
          { name: 'filter', in: 'query', type: 'string', required: false, desc: '"all" (por defecto), "unanswered" (el último mensaje es del cliente), "human" (la atiende un asesor) o "bot" (la atiende el bot).' },
          { name: 'updated_since', in: 'query', type: 'string', required: false, desc: 'Solo las que tuvieron actividad desde esta fecha (ISO 8601 o epoch en ms).' },
          { name: 'before', in: 'query', type: 'string', required: false, desc: 'Paginación: solo las anteriores a esta fecha (el next_before de la página anterior).' },
          { name: 'channel', in: 'query', type: 'string', required: false, desc: 'whatsapp, email, facebook o instagram.' },
          { name: 'limit', in: 'query', type: 'integer', required: false, desc: '1 a 100 (por defecto 50).' }
        ],
        response: {
          data: [{
            id: 'c1b2…',
            channel: 'whatsapp',
            handled_by: 'humano',
            status: 'open',
            contact: { id: '9f3a…', name: 'Jorge Pacheco', phone: '5215512345678', email: null },
            last_message: { from: 'cliente', agent_name: null, text: '[Imagen]', attachments: [{ type: 'image', url: 'https://…/comprobante.jpeg', name: 'imagen.jpg' }], at: '2026-12-02T14:11:45Z' },
            unanswered: true,
            waiting_minutes: 12,
            unread: true,
            assigned_to: ['Citla'],
            tags: ['Seguimiento'],
            updated_at: '2026-12-02T14:11:45Z'
          }],
          next_before: '2026-12-02T14:11:45Z'
        }
      },
      {
        method: 'GET',
        path: '/conversations/{conversation_id}/messages',
        desc: 'Historial de una conversación en orden cronológico: quién lo mandó (cliente, bot, asesor con su nombre o sistema), texto, hora y la liga de cada imagen o documento. Para ver mensajes más viejos, manda en "before" el "next_before" de la respuesta.',
        parameters: [
          { name: 'conversation_id', in: 'path', type: 'string', required: true, desc: 'ID de la conversación (el "id" de GET /conversations).' },
          { name: 'limit', in: 'query', type: 'integer', required: false, desc: '1 a 1000 (por defecto 200, los más recientes).' },
          { name: 'before', in: 'query', type: 'string', required: false, desc: 'Paginación hacia atrás: solo mensajes anteriores a esta fecha.' },
          { name: 'include_notes', in: 'query', type: 'boolean', required: false, desc: 'true para incluir las notas internas del equipo (avisos de Súper Asistente, etc.).' }
        ],
        response: {
          conversation: { id: 'c1b2…', channel: 'whatsapp', handled_by: 'bot', status: 'bot', contact: { id: '9f3a…', name: 'Jorge Pacheco', phone: '5215512345678', email: null }, tags: [] },
          messages: [
            { id: 'm1…', at: '2026-12-02T14:11:45Z', from: 'cliente', agent_name: null, text: 'Ya quedó el pago', attachments: [] },
            { id: 'm2…', at: '2026-12-02T14:11:50Z', from: 'cliente', agent_name: null, text: '[Imagen]', attachments: [{ type: 'image', url: 'https://…/comprobante.jpeg', name: 'imagen.jpg' }] },
            { id: 'm3…', at: '2026-12-02T14:12:30Z', from: 'asesor', agent_name: 'Polly', text: '¡Gracias! Ya quedó registrado.', attachments: [], delivery_status: 'read' }
          ],
          next_before: null
        }
      },
      {
        method: 'GET',
        path: '/copilot/pending',
        desc: 'Cola de pendientes del Copiloto, con el motivo de cada uno: "piloto_automatico" (el cliente escribió y nadie le contestó), "promesa" (un asesor prometió algo y no ha salido nada) y "super_asistente" (el bot le pasó una duda al equipo y nadie respondió). Lo que se quitó con "Quitar pendiente" no aparece. Para contestar uno, usa POST /contacts/{contact_id}/send/whatsapp con el "contact.id" que viene aquí (texto, documento o plantilla): eso resuelve "piloto_automatico" y "promesa". Un "super_asistente" NO se cierra con un mensaje por API: después de contestarle al cliente, quítalo con POST /copilot/pending/dismiss.',
        parameters: [
          { name: 'threshold_minutes', in: 'query', type: 'integer', required: false, desc: 'Minutos de espera para contar como pendiente (por defecto el del Copiloto de la cuenta).' }
        ],
        response: {
          threshold_minutes: 10,
          counts: { piloto_automatico: 1, promesa: 0, super_asistente: 1 },
          data: [
            { tipo: 'super_asistente', motivo: 'El bot le pasó una duda al equipo por Súper Asistente y nadie ha respondido.', detalle: 'Cliente pregunta si el montaje puede ser a las 6 am…', conversation_id: 'c1b2…', contact: { id: '9f3a…', name: 'Jorge Pacheco', phone: '5215512345678', email: null }, since: '2026-12-02T13:40:00Z', waiting_minutes: 45 }
          ]
        }
      },
      {
        method: 'POST',
        path: '/copilot/pending/dismiss',
        desc: 'Quita un pendiente del Copiloto, igual que el botón "Quitar" de la app. No se le manda nada al cliente: queda una nota interna con quién lo quitó. Lo anterior a esa nota ya no cuenta como pendiente; si el cliente vuelve a escribir, vuelve a aparecer. En un "super_asistente" además cierra la consulta (deja de mandar recordatorios al equipo).',
        parameters: [
          { name: 'conversation_id', in: 'body', type: 'string', required: true, desc: 'El "conversation_id" de GET /copilot/pending (o el "id" de GET /conversations).' },
          { name: 'tipo', in: 'body', type: 'string', required: false, desc: '"piloto_automatico", "promesa", "super_asistente" o "todos" (por defecto: quita todo lo pendiente de esa conversación y cierra su consulta de Súper Asistente si sigue abierta).' },
          { name: 'quitado_por', in: 'body', type: 'string', required: false, desc: 'Nombre que queda en la nota interna (ej. "Asistente de revisión"). Por defecto "La API".' }
        ],
        requestBody: { conversation_id: 'c1b2…', tipo: 'super_asistente', quitado_por: 'Asistente de revisión' },
        response: { ok: true, conversation_id: 'c1b2…', tipo: 'super_asistente', cerro_consulta_super_asistente: true }
      }
    ]
  },
  {
    category: 'Cotizaciones (solo lectura)',
    icon: FileText,
    items: [
      {
        method: 'GET',
        path: '/quotes',
        desc: 'Lista las cotizaciones del Cotizador, de la más reciente a la más vieja: estado, partidas (nombre, cantidad, unidad, precio unitario y subtotal), total, lo que no se encontró en el catálogo, las fotos de referencia ("images") y los archivos de la cotización que se le mandaron al cliente ("files"). Para paginar, manda en "before" el "next_before" de la respuesta.',
        parameters: [
          { name: 'status', in: 'query', type: 'string', required: false, desc: '"active" (por defecto: borradores y enviadas), "draft", "sent", "superseded" (versiones reemplazadas) o "all".' },
          { name: 'conversation_id', in: 'query', type: 'string', required: false, desc: 'Solo las de esta conversación.' },
          { name: 'contact_id', in: 'query', type: 'string', required: false, desc: 'Solo las de este contacto.' },
          { name: 'updated_since', in: 'query', type: 'string', required: false, desc: 'Solo las modificadas desde esta fecha (ISO 8601 o epoch en ms).' },
          { name: 'before', in: 'query', type: 'string', required: false, desc: 'Paginación: solo las anteriores a esta fecha (el next_before de la página anterior).' },
          { name: 'include_tests', in: 'query', type: 'boolean', required: false, desc: 'true para incluir las cotizaciones de prueba.' },
          { name: 'limit', in: 'query', type: 'integer', required: false, desc: '1 a 100 (por defecto 50).' }
        ],
        response: {
          data: [{
            id: 'q7d1…',
            status: 'sent',
            version: 2,
            is_test: false,
            conversation_id: 'c1b2…',
            contact: { id: '9f3a…', name: 'Jorge Pacheco', phone: '5215512345678', email: null },
            currency: '$',
            total: 4850,
            items: [{ name: 'Arco de globos orgánico', quantity: 1, unit: 'pieza', unit_price: 2500, subtotal: 2500 }],
            not_found: [],
            note: null,
            images: ['https://…/referencia-cliente.jpeg'],
            files: [{ kind: 'quote', via: 'whatsapp', name: 'Cotizacion.png', url: 'https://…/Cotizacion.png', total: 4850, sent_by: 'Polly', at: '2026-12-02T14:20:00Z' }],
            sent_by: 'Polly',
            sent_at: '2026-12-02T14:20:00Z',
            created_at: '2026-12-02T13:55:00Z',
            updated_at: '2026-12-02T14:20:00Z'
          }],
          next_before: null
        }
      },
      {
        method: 'GET',
        path: '/quotes/{quote_id}',
        desc: 'Una cotización con todo su detalle, con la misma forma que cada elemento de GET /quotes.',
        parameters: [
          { name: 'quote_id', in: 'path', type: 'string', required: true, desc: 'ID de la cotización (el "id" de GET /quotes).' }
        ],
        response: {
          id: 'q7d1…',
          status: 'sent',
          total: 4850,
          items: [{ name: 'Arco de globos orgánico', quantity: 1, unit: 'pieza', unit_price: 2500, subtotal: 2500 }],
          images: ['https://…/referencia-cliente.jpeg'],
          files: [{ kind: 'quote', via: 'whatsapp', name: 'Cotizacion.png', url: 'https://…/Cotizacion.png', total: 4850, sent_by: 'Polly', at: '2026-12-02T14:20:00Z' }]
        }
      }
    ]
  },
  {
    category: 'Embudos & Pipelines',
    icon: GitBranch,
    items: [
      {
        method: 'GET',
        path: '/pipelines',
        desc: 'Obtiene el listado de pipelines o embudos de venta configurados.',
        parameters: [],
        response: {
          data: [
            { id: 101, name: "Embudo de Ventas" },
            { id: 102, name: "Soporte Técnico" }
          ]
        }
      },
      {
        method: 'GET',
        path: '/pipelines/{pipeline_id}/stages',
        desc: 'Obtiene las etapas o fases que componen a un pipeline específico.',
        parameters: [
          { name: 'pipeline_id', in: 'path', type: 'integer', required: true, desc: 'ID del pipeline.' }
        ],
        response: {
          data: [
            { id: 1011, name: "Contacto Inicial" },
            { id: 1012, name: "Propuesta Enviada" },
            { id: 1013, name: "Negociación" },
            { id: 1014, name: "Cerrado Ganado" }
          ]
        }
      }
    ]
  },
  {
    category: 'Agentes de IA',
    icon: Bot,
    items: [
      {
        method: 'GET',
        path: '/agents',
        desc: 'Obtiene los agentes de IA especializados configurados en Centro de IA → Agentes de IA (cada uno con su propia especialidad, modelo y base de conocimiento), y si el enrutamiento automático entre ellos está activo para este bot.',
        parameters: [],
        response: {
          data: [
            { id: 'agent-default', name: 'Agente Predeterminado', specialty: null, provider: 'openai', model: 'gpt-4o-mini', is_default: true },
            { id: 'agent-1788300000000', name: 'Casas', specialty: 'Casas: venta y renta de casas, cotizaciones y visitas', provider: 'openai', model: 'gpt-4o-mini', is_default: false }
          ],
          auto_routing_enabled: true
        }
      },
      {
        method: 'GET',
        path: '/agents/{agent_id}',
        desc: 'Obtiene el detalle completo de un agente de IA específico, incluyendo su prompt de sistema y base de conocimiento.',
        parameters: [
          { name: 'agent_id', in: 'path', type: 'string', required: true, desc: 'ID del agente (viene de GET /agents).' }
        ],
        response: {
          id: 'agent-1788300000000',
          name: 'Casas',
          specialty: 'Casas: venta y renta de casas, cotizaciones y visitas',
          provider: 'openai',
          model: 'gpt-4o-mini',
          system_prompt: 'Eres un agente especializado en venta y renta de casas...',
          knowledge_base: '',
          temperature: 0.4,
          is_default: false
        }
      }
    ]
  }
]

export default function ApiDocsPage() {
  const [activeLang, setActiveLang] = useState<'curl' | 'javascript'>('curl')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [selectedEndpoint, setSelectedEndpoint] = useState<EndpointItem>(ENDPOINTS[0].items[0])
  const [searchQuery, setSearchQuery] = useState('')

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 2000)
  }

  const getCodeSample = (endpoint: EndpointItem, lang: 'curl' | 'javascript') => {
    const baseUrl = 'http://localhost:3000/api'

    let finalPath = endpoint.path
    endpoint.parameters.forEach(p => {
      if (p.in === 'path') {
        finalPath = finalPath.replace(`{${p.name}}`, p.name === 'contact_id' ? '1718000293' : p.name === 'tag_id' ? '1995' : '123')
      }
    })

    if (lang === 'curl') {
      let sample = `curl -X ${endpoint.method} "${baseUrl}${finalPath}" \\\n  -H "X-ACCESS-TOKEN: cpt_live_9d28e7c6d5b4a3a2b1c0"`
      if (endpoint.requestBody) {
        sample += ` \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(endpoint.requestBody, null, 2)}'`
      }
      return sample
    } else {
      let options: any = {
        method: endpoint.method,
        headers: {
          'X-ACCESS-TOKEN': 'cpt_live_9d28e7c6d5b4a3a2b1c0'
        }
      }
      if (endpoint.requestBody) {
        options.headers['Content-Type'] = 'application/json'
        options.body = endpoint.requestBody
      }

      const optionsStr = JSON.stringify(options, null, 2).replace(/"body": ({[\s\S]+?})/g, (match, p1) => {
        return `"body": JSON.stringify(${p1.replace(/\n/g, '\n  ')})`
      })

      return `fetch("${baseUrl}${finalPath}", ${optionsStr})\n  .then(response => response.json())\n  .then(data => console.log(data));`
    }
  }

  return (
    <div className="flex h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800 overflow-hidden">

      <aside className="w-[320px] bg-white border-r border-gray-150 flex flex-col h-full shrink-0 select-none">

        <div className="p-5 border-b border-gray-150 space-y-3">
          <Link
            href="/settings"
            className="inline-flex items-center gap-2 text-indigo-650 hover:text-indigo-500 font-bold text-xs uppercase tracking-wider transition-colors"
          >
            <ArrowLeft size={14} />
            Volver a Ajustes
          </Link>
          <div className="flex items-center gap-3.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 flex items-center justify-center border border-indigo-100 text-indigo-600 shadow-sm shrink-0">
              <BookOpen size={18} />
            </div>
            <div>
              <h1 className="text-sm font-extrabold text-gray-900 leading-none">API Referencias</h1>
              <p className="text-[10px] text-gray-400 mt-1 font-medium">Servidor Simulado Local</p>
            </div>
          </div>
        </div>

        <div className="p-3 border-b border-gray-100 bg-gray-50/50">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 text-gray-400" size={13} />
            <input
              type="text"
              placeholder="Buscar endpoint..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-white border border-gray-200 rounded-xl pl-8 pr-3 py-1.5 text-xs text-gray-850 focus:outline-none focus:border-indigo-500/80 transition-all"
            />
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-4 space-y-5">
          {ENDPOINTS.map((cat, idx) => {
            const CatIcon = cat.icon

            const filteredItems = cat.items.filter(item =>
              item.path.toLowerCase().includes(searchQuery.toLowerCase()) ||
              item.desc.toLowerCase().includes(searchQuery.toLowerCase())
            )

            if (filteredItems.length === 0) return null

            return (
              <div key={idx} className="space-y-2">
                <h3 className="text-[9px] font-extrabold uppercase text-gray-400 tracking-wider flex items-center gap-1.5 px-2">
                  <CatIcon size={12} className="text-gray-400" />
                  {cat.category}
                </h3>
                <div className="space-y-0.5">
                  {filteredItems.map((item, itemIdx) => {
                    const isSelected = selectedEndpoint.path === item.path && selectedEndpoint.method === item.method

                    return (
                      <button
                        key={itemIdx}
                        onClick={() => setSelectedEndpoint(item)}
                        className={`w-full text-left px-2.5 py-2 rounded-xl flex items-center justify-between gap-3 transition-all ${
                          isSelected
                            ? 'bg-indigo-50 text-indigo-650 font-bold border border-indigo-100/30'
                            : 'hover:bg-gray-50 text-gray-650 hover:text-gray-900 border border-transparent font-medium'
                        }`}
                      >
                        <span className="font-mono text-[11px] truncate">{item.path}</span>
                        <span className={`px-1.5 py-0.5 rounded text-[8px] font-extrabold ${
                          item.method === 'GET'
                            ? 'bg-emerald-50 text-emerald-600 border border-emerald-100/50'
                            : item.method === 'POST'
                              ? 'bg-blue-50 text-blue-600 border border-blue-100/50'
                              : 'bg-red-50 text-red-600 border border-red-100/50'
                        }`}>
                          {item.method}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </nav>
      </aside>

      <section className="flex-1 h-full overflow-y-auto bg-white p-8 border-r border-gray-150">
        <div className="max-w-2xl space-y-8">

          <div className="space-y-3.5">
            <div className="flex items-center gap-3">
              <span className={`px-3 py-1 rounded-lg font-extrabold text-xs border ${
                selectedEndpoint.method === 'GET'
                  ? 'bg-emerald-50 text-emerald-600 border-emerald-100'
                  : selectedEndpoint.method === 'POST'
                    ? 'bg-blue-50 text-blue-600 border-blue-100'
                    : 'bg-red-50 text-red-600 border-red-100'
              }`}>
                {selectedEndpoint.method}
              </span>
              <h2 className="text-base font-mono font-bold text-gray-900 select-all tracking-tight bg-gray-50 border border-gray-200 px-3 py-1 rounded-xl">
                {selectedEndpoint.path}
              </h2>
            </div>

            <p className="text-sm text-gray-650 leading-relaxed font-medium">
              {selectedEndpoint.desc}
            </p>
          </div>

          <div className="bg-indigo-50 border border-indigo-100/30 rounded-2xl p-5 space-y-2">
            <h4 className="text-xs font-bold text-indigo-650 flex items-center gap-1.5">
              <Code size={14} />
              Requerimiento de Autenticación
            </h4>
            <p className="text-[11px] text-gray-650 leading-relaxed font-medium">
              Todas las llamadas requieren enviar la credencial de seguridad en los encabezados HTTP de la petición.
              Usa el header <code className="bg-white border border-indigo-100 text-indigo-600 font-mono px-1 py-0.5 rounded text-[10px]">X-ACCESS-TOKEN</code>.
            </p>
          </div>

          <div className="space-y-4">
            <h3 className="text-xs font-bold text-gray-950 uppercase tracking-wide border-b border-gray-150 pb-2">
              Parámetros de la Petición (Parameters)
            </h3>

            {selectedEndpoint.parameters.length === 0 ? (
              <p className="text-xs text-gray-400 italic">No requiere parámetros específicos en la cabecera o cuerpo.</p>
            ) : (
              <div className="border border-gray-150 rounded-2xl overflow-hidden shadow-sm">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-gray-50 text-gray-500 uppercase text-[9px] font-bold border-b border-gray-150">
                      <th className="p-3">Nombre</th>
                      <th className="p-3">Ubicación</th>
                      <th className="p-3">Tipo</th>
                      <th className="p-3">Requerido</th>
                      <th className="p-3">Descripción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 font-medium text-gray-700">
                    {selectedEndpoint.parameters.map((p, i) => (
                      <tr key={i} className="hover:bg-gray-50/40">
                        <td className="p-3 font-mono font-bold text-indigo-600">{p.name}</td>
                        <td className="p-3 text-[10px] text-gray-450 uppercase font-semibold">{p.in}</td>
                        <td className="p-3 font-mono text-[10px]">{p.type}</td>
                        <td className="p-3">
                          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${p.required ? 'bg-red-50 text-red-500 border border-red-100/50' : 'bg-gray-100 text-gray-400'}`}>
                            {p.required ? 'Sí' : 'No'}
                          </span>
                        </td>
                        <td className="p-3 text-gray-500 leading-relaxed">{p.desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>


        </div>
      </section>

      <section className="w-[480px] bg-[#0c0c14] border-l border-gray-900 h-full flex flex-col text-white shrink-0 font-sans">

        <div className="flex border-b border-gray-900 px-6 bg-[#08080c] select-none shrink-0">
          {[
            { key: 'curl', label: 'cURL' },
            { key: 'javascript', label: 'NodeJS Fetch' }
          ].map(lang => (
            <button
              key={lang.key}
              onClick={() => setActiveLang(lang.key as any)}
              className={`py-4 text-[10px] font-bold uppercase tracking-wider transition-all border-b-2 px-3 ${
                activeLang === lang.key
                  ? 'border-indigo-500 text-white'
                  : 'border-transparent text-gray-500 hover:text-gray-300'
              }`}
            >
              {lang.label}
            </button>
          ))}
        </div>

        <div className="p-6 space-y-6 flex-1 overflow-y-auto">

          <div className="space-y-2">
            <div className="flex justify-between items-center text-[10px] text-gray-500 uppercase font-bold tracking-wider select-none">
              <span>Código de Solicitud</span>
              <button
                type="button"
                onClick={() => handleCopy(getCodeSample(selectedEndpoint, activeLang), 'request')}
                className="flex items-center gap-1.5 hover:text-white transition-colors"
              >
                {copiedId === 'request' ? (
                  <>
                    <Check size={11} className="text-emerald-400" />
                    <span className="text-emerald-400">Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy size={11} />
                    <span>Copiar</span>
                  </>
                )}
              </button>
            </div>

            <div className="bg-[#08080c] border border-gray-900 rounded-2xl p-4 overflow-x-auto">
              <pre className="font-mono text-[11px] leading-relaxed text-[#14b8a6] whitespace-pre-wrap select-all">
                {getCodeSample(selectedEndpoint, activeLang)}
              </pre>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between items-center text-[10px] text-gray-500 uppercase font-bold tracking-wider select-none">
              <span>Respuesta JSON (Ejemplo 200 OK)</span>
              <button
                type="button"
                onClick={() => handleCopy(JSON.stringify(selectedEndpoint.response, null, 2), 'response')}
                className="flex items-center gap-1.5 hover:text-white transition-colors"
              >
                {copiedId === 'response' ? (
                  <>
                    <Check size={11} className="text-emerald-400" />
                    <span className="text-emerald-400">Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy size={11} />
                    <span>Copiar</span>
                  </>
                )}
              </button>
            </div>

            <div className="bg-[#08080c] border border-gray-900 rounded-2xl p-4 overflow-x-auto">
              <pre className="font-mono text-[11px] leading-relaxed text-[#ffd400] whitespace-pre">
                {JSON.stringify(selectedEndpoint.response, null, 2)}
              </pre>
            </div>
          </div>

        </div>

      </section>

    </div>
  )
}
