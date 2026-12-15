import { PHONE_CONTEXT_VARIABLE, buildPhoneContextPromptBlock } from '@/lib/phoneContext'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { applyNodeChanges, applyEdgeChanges, addEdge, Connection, Edge, Node, NodeChange, EdgeChange } from 'reactflow'
import { Bot, Flow, Contact, Conversation, Message, Channel, Broadcast, BroadcastCondition, CUF, AITrigger, Attachment, MessageButton, Pipeline, PipelineStage, Opportunity, MessageSequence, MediaFolder, MediaItem, AIAgent } from '@/types'
import { v4 as uuidv4 } from 'uuid'
import { APP_BASE_URL } from '@/lib/appConfig'
import { getSimIdentity } from '@/lib/simIdentity'
import { isSuperAdminEmail } from '@/lib/authConfig'
import { adminMatchesUser } from '@/lib/adminPermissions'
import {
  callAIProvider,
  callAIProviderWithTools,
  getApiKey,
  getProvider,
  resolveActionProvider,
  resolveActionModel,
  logAIUsage,
  supportsCustomTemperature,
  type AIChatTurn,
  type AIToolDefinition,
  type AIToolExecutor
} from '@/lib/aiProviders'
import { PRESTASHOP_TOOL_DEFINITIONS, PRESTASHOP_BESTSELLERS_TOOL_DEFINITION, PRESTASHOP_CATEGORIES_TOOL_DEFINITION } from '@/lib/prestashop'
import { buildSkydropxToolDefinitions, type SkydropxToolSettings } from '@/lib/skydropx'
import { buildMediaLibraryToolDefinitions, buildMediaLibraryExecutor, resolveMediaMarkersInText, rewriteMediaMarkersInPrompt, extractImageMarkerNames, buildSendOnceSmartPromptNote, searchMediaItems } from '@/lib/mediaLibraryTools'
import { buildCalendarToolDefinitions, buildCalendarToolsExecutor, getAiEnabledEventTypes } from '@/lib/calendarTools'
import { buildImageProposalToolDefinitions, buildImageProposalExecutor, generateProposalImage, editProposalImage } from '@/lib/imageProposalTools'
import { formatNowForAIPrompt } from '@/lib/timezone'
import { DEMO_EMAIL, DEMO_STORAGE_KEY, isDemoMode } from '@/lib/demoMode'

export const GLOBAL_ONLY_SETTINGS_KEYS = [
  'metaAppId', 'metaAppSecret', 'instagramAppId', 'instagramAppSecret', 'metaWebhookVerifyToken',
  'smtpHost', 'smtpPort', 'smtpUser', 'smtpSender', 'smtpPassword',
  'whatsappMetaAppId', 'whatsappMetaAppSecret', 'whatsappMetaConfigId',
  'googleClientId', 'googleClientSecret',
  'botBuilderSystemPrompt'
]

export const USE_CASE_OPTIONS = ['Ventas', 'Reclutamiento', 'Asistente personal'] as const

function diffBooleanToggles(oldObj: any, newObj: any, prefix = ''): { path: string; oldValue: boolean | null; newValue: boolean }[] {
  const changes: { path: string; oldValue: boolean | null; newValue: boolean }[] = []
  const oldSafe = oldObj && typeof oldObj === 'object' && !Array.isArray(oldObj) ? oldObj : {}
  const newSafe = newObj && typeof newObj === 'object' && !Array.isArray(newObj) ? newObj : {}
  const keys = new Set([...Object.keys(oldSafe), ...Object.keys(newSafe)])
  for (const key of keys) {
    const oldVal = oldSafe[key]
    const newVal = newSafe[key]
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof newVal === 'boolean') {
      if (oldVal !== newVal) changes.push({ path, oldValue: typeof oldVal === 'boolean' ? oldVal : null, newValue: newVal })
    } else if ((newVal && typeof newVal === 'object' && !Array.isArray(newVal)) || (oldVal && typeof oldVal === 'object' && !Array.isArray(oldVal))) {
      changes.push(...diffBooleanToggles(oldVal, newVal, path))
    }
  }
  return changes
}

function getConditionBranches(data: any): { id: string; logic?: string; conditions: { variable: string; condition: string; value: string }[] }[] {
  if (Array.isArray(data?.branches) && data.branches.length > 0) return data.branches
  return [{
    id: 'true',
    logic: 'AND',
    conditions: [{ variable: data?.variable || '', condition: data?.condition || 'igual a', value: data?.value || '' }]
  }]
}

function linkBookingButtonsToContact(buttons: MessageButton[], contactId: string): MessageButton[] {
  return buttons.map(b => {
    if ((b as any).action !== 'url' || !(b as any).url) return b
    try {
      const url = new URL((b as any).url, APP_BASE_URL)
      const isOwnBookingLink = url.origin === new URL(APP_BASE_URL).origin && /^\/(book|booking\/manage)\//.test(url.pathname)
      if (isOwnBookingLink && !url.searchParams.get('contact')) {
        url.searchParams.set('contact', contactId)
        return { ...b, url: url.toString() }
      }
    } catch {
      // URL inválida — se deja tal cual, no es este el lugar para validarla.
    }
    return b
  })
}

const RESPONSE_DELAY_MS: Record<string, number> = {
  '1 segundo': 1000,
  '2 segundos': 2000,
  '3 segundos': 3000,
  '5 segundos': 5000,
  '10 segundos': 10000,
  '15 segundos': 15000,
  '20 segundos': 20000,
  '25 segundos': 25000,
  '30 segundos': 30000
}
function parseResponseDelayMs(setting: string | undefined): number {
  return RESPONSE_DELAY_MS[setting || ''] || 1000
}

function slugifyTriggerName(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return cleaned || 'disparador'
}

function lastMessageLine(userMessage: string): string {
  const lines = userMessage.split('\n').map(l => l.trim()).filter(Boolean)
  return lines.length > 0 ? lines[lines.length - 1] : userMessage
}

const SIMULATOR_CHEAP_MODEL_BY_PROVIDER: Record<string, string> = {
  openai: 'gpt-4o-mini',
  claude: 'claude-haiku-4-5',
  gemini: 'gemini-1.5-flash',
  deepseek: 'deepseek-chat'
}

type OutboundDeliveryOptions = {
  whatsappTemplate?: {
    name: string
    language: string
    parameters: string[]
  }

  emailSubject?: string

  replyTo?: {
    messageId: string
    sender: string
    preview: string
    attachmentUrl?: string
  }
}

const pendingBotReplyTimers: Record<string, { timer: ReturnType<typeof setTimeout>; buffer: string[] }> = {}

export const createDefaultFlow = () => {
  const welcomeId = 'node-welcome'
  return {
    nodes: [
      {
        id: welcomeId,
        type: 'messageNode',
        position: { x: 250, y: 150 },
        data: {
          nodeName: 'Mensaje de Bienvenida',
          message: '¡Hola! Bienvenido a nuestro servicio automático. ¿Cómo te llamas?',
          quickReplies: []
        }
      }
    ],
    edges: [],
    startNodeId: welcomeId
  }
}

interface ChatbotStore {

  bots: Bot[]
  flows: Record<string, Flow>
  contacts: Contact[]
  conversations: Conversation[]
  messages: Message[]
  channels: Channel[]
  broadcasts: Broadcast[]
  cufs: CUF[]
  mediaFolders: MediaFolder[]
  mediaItems: MediaItem[]
  aiTriggers: AITrigger[]
  sequences: MessageSequence[]
  simulatorErrors: { id: string; timestamp: string; nodeName: string; actionType: string; error: string }[]

  syncConnectionOk: boolean
  lastSyncErrorMessage: string | null

  currentUserEmail: string | null
  setCurrentUserEmail: (email: string | null) => void

  currentUserId: string | null
  setCurrentUserId: (id: string | null) => void

  inboxTemplateComposerOpen: boolean
  setInboxTemplateComposerOpen: (open: boolean) => void

  getAccessibleBots: () => Bot[]

  hasLoadedDatabase: boolean

  botsLoadedFromDb: boolean

  activeBotId: string | null
  activeFlowId: string | null
  nodes: Node[]
  edges: Edge[]

  initMockData: () => void

  refreshFromServer: () => Promise<void>

  createBot: (name: string, useCase?: string) => string
  deleteBot: (id: string) => void
  updateBotSettings: (id: string, settings: Record<string, any>) => Promise<boolean>
  createFlow: (name: string, botId: string) => string
  duplicateFlow: (flowId: string) => string
  deleteFlow: (flowId: string) => void
  toggleFlowActive: (flowId: string) => void
  toggleFlowInbox: (flowId: string) => void
  saveActiveFlow: () => void
  showSimulator: boolean
  setShowSimulator: (val: boolean) => void
  isSidebarOpen: boolean
  setSidebarOpen: (val: boolean) => void

  pendingCallNumber: string | null
  requestCall: (number: string) => void
  clearPendingCall: () => void

  setActiveBot: (botId: string) => void
  ensureSimIdentity: (botId: string) => void
  setActiveFlow: (flowId: string) => void
  onNodesChange: (changes: NodeChange[]) => void
  onEdgesChange: (changes: EdgeChange[]) => void
  onConnect: (connection: Connection) => void
  addNode: (type: string, position: { x: number; y: number }) => void
  deleteNode: (id: string) => void
  updateNodeData: (id: string, data: Record<string, any>) => void

  sendMessage: (conversationId: string, sender: 'contact' | 'operator' | 'bot', content: string, attachments?: Attachment[], mediaUrl?: string, mediaType?: 'image' | 'video' | 'audio' | 'document', buttons?: MessageButton[], deliveryOptions?: OutboundDeliveryOptions) => void

  retryFailedMessage: (messageId: string) => void

  addInternalNote: (conversationId: string, content: string) => Promise<void>
  changeConversationStatus: (conversationId: string, status: 'open' | 'bot' | 'waiting' | 'resolved') => void

  assignConversation: (conversationId: string, adminIds: string[]) => void
  triggerBotResponse: (conversationId: string, userMessage: string) => Promise<void>
  updateContactVariables: (contactId: string, key: string, value: any) => void
  updateContactTags: (contactId: string, tags: string[]) => void
  renameTag: (botId: string, oldName: string, newName: string) => Promise<void>
  createBroadcast: (
    broadcastType: 'template' | 'active_24h',
    flowIdOrTemplateName: string,
    conditions: BroadcastCondition[],
    templateInfo?: { language: string; components?: any[] }
  ) => Promise<void>
  toggleBotActive: (id: string) => void
  toggleBotInbox: (id: string) => void
  deleteContactVariable: (contactId: string, key: string) => void
  setStartNodeId: (flowId: string, nodeId: string) => void
  duplicateNode: (nodeId: string) => void
  syncWithSupabase: () => Promise<void>

  mergeRealtimeMessage: (raw: any) => void
  mergeRealtimeConversation: (raw: any) => void

  mergeRealtimeBotSettings: (raw: any) => void

  loadOlderConversations: (botId: string, beforeTimestamp: string, statusFilter?: string[], channelTypes?: string[]) => Promise<{ fetched: number; hasMore: boolean }>

  searchConversations: (botId: string, query: string, statusFilter?: string[]) => Promise<{ found: number }>

  fetchInboxConversationCounts: (botId: string, adminId: string | null) => Promise<{ total: number; unassigned: number; assignedToMe: number } | null>

  loadConversationMessages: (conversationId: string) => Promise<void>

  loadOlderMessages: (conversationId: string, beforeTimestamp: string) => Promise<{ fetched: number; hasMore: boolean }>

  loadConversationById: (conversationId: string) => Promise<boolean>
  syncBotsAndFlowsToSupabase: () => Promise<void>
  renameFlow: (flowId: string, name: string) => void
  setFlowFolder: (flowId: string, folderId: string | null) => void

  addCuf: (key: string, type: 'text' | 'number' | 'date' | 'datetime' | 'boolean' | 'long_text' | 'select', description?: string) => Promise<void>
  deleteCuf: (key: string) => Promise<void>

  createMediaFolder: (botId: string, name: string) => Promise<void>
  renameMediaFolder: (folderId: string, name: string) => Promise<void>
  deleteMediaFolder: (folderId: string) => Promise<void>
  addMediaItem: (botId: string, item: { folderId: string | null; name: string; description: string; url: string; fileType?: MediaItem['file_type'] }) => Promise<void>
  updateMediaItem: (itemId: string, updates: Partial<Pick<MediaItem, 'name' | 'description' | 'folder_id' | 'send_once_smart' | 'security_rules'>>) => Promise<void>
  deleteMediaItem: (itemId: string) => Promise<void>

  createAiTrigger: (trigger: Omit<AITrigger, 'id'>) => string
  updateAiTrigger: (id: string, trigger: Partial<AITrigger>) => void
  deleteAiTrigger: (id: string) => void

  loadSequences: (botId: string) => Promise<void>
  saveSequence: (sequence: Partial<MessageSequence> & { bot_id: string; name: string; trigger_type: 'tag' | 'action'; steps: any[] }) => Promise<void>
  deleteSequence: (id: string) => Promise<void>

  addSimulatorError: (nodeName: string, actionType: string, error: string) => void
  clearSimulatorErrors: () => void
  resetConversation: (conversationId: string) => Promise<void>

  pipelines: Pipeline[]
  pipelineStages: Record<string, PipelineStage[]>
  opportunities: Opportunity[]

  addPipeline: (name: string, botId: string) => string
  updatePipelineName: (id: string, name: string) => void
  deletePipeline: (id: string) => void
  addPipelineStage: (pipelineId: string, name: string) => string
  updatePipelineStageName: (stageId: string, name: string) => void
  deletePipelineStage: (stageId: string) => void
  addOpportunity: (opportunity: Omit<Opportunity, 'id' | 'created_at'>) => string
  updateOpportunity: (id: string, updates: Partial<Opportunity>) => void
  deleteOpportunity: (id: string) => void
  moveOpportunity: (opportunityId: string, targetStageId: string) => void
}

export const defaultCufsList: CUF[] = [
  { key: 'first_name', type: 'text', description: 'Primer nombre del usuario, útil para crear mensajes personalizados y amigables.' },
  { key: 'last_name', type: 'text', description: 'Apellido del usuario, usado para crear una experiencia personalizada más formal.' },
  { key: 'full_name', type: 'text', description: 'Combina el primer nombre y apellido del usuario para el uso de su nombre completo en las comunicaciones.' },
  { key: 'email', type: 'text', description: 'Dirección de correo electrónico del usuario, típicamente usada para seguimientos y notificaciones por correo.' },
  { key: 'phone', type: 'text', description: 'Número de teléfono del usuario, comúnmente usado para campañas de SMS o llamadas de soporte.' },
  { key: 'user_country', type: 'text', description: 'País del usuario, de utilidad para servicios basados en ubicación, ofertas o mensajes específicos según la región.' },
  { key: 'user_state', type: 'text', description: 'Estado o región del usuario, relevante para interacciones u ofertas más localizadas.' },
  { key: 'user_city', type: 'text', description: 'Ciudad del usuario, útil para promociones o mensajes personalizados ultra-locales.' },
  { key: 'inbox_link', type: 'text', description: 'Enlace a la bandeja de entrada en Chatbot Builder AI, permitiendo a los agentes o administradores acceder directamente a las interacciones del usuario.' },
  { key: 'gender', type: 'text', description: 'Género del usuario, utilizado para mensajes personalizados que requieran ser específicos según el género.' },
  { key: 'locale', type: 'text', description: 'Configuración regional completa del usuario (ej: en_US), que indica el idioma y las preferencias regionales para la comunicación.' },
  { key: 'locale2', type: 'text', description: 'Versión corta de la configuración regional (ej: en) para determinar únicamente el idioma preferido del usuario.' },
  { key: 'username', type: 'text', description: 'Nombre de usuario de Instagram del contacto, útil para interacciones sociales o referencia.' },
  { key: 'profile_pic', type: 'text', description: 'URL de la imagen de perfil del usuario, para una personalización visual y más interactiva.' },
  { key: 'timezone', type: 'text', description: 'Zona horaria del usuario, permitiendo enviar mensajes en horarios específicos y realizar acciones basadas en la hora local del usuario.' },
  { key: 'user_id', type: 'text', description: 'Identificador único del usuario en el sistema Chatbot Builder AI, utilizado para rastreo interno e integraciones de API.' },
  { key: 'subscribed_date', type: 'date', description: 'Fecha en la que el usuario se suscribió o fue agregado al sistema, útil para campañas de suscripción o calcular su antigüedad.' },
  { key: 'fb_chat_link', type: 'text', description: 'Enlace directo a la bandeja de entrada de Facebook Messenger para facilitar el acceso a chats en curso.' },
  { key: 'me', type: 'text', description: 'Enlace que permite a los usuarios ver o eliminar sus datos para cumplir con el GDPR, asegurando transparencia y control de su información.' },
  { key: 'webchat', type: 'text', description: 'Enlace de chat web que se puede compartir con los usuarios, útil para el rastreo y la recuperación. Compatible con payloads.' },
  { key: 'user_code', type: 'text', description: 'Código único asignado al usuario, comúnmente utilizado para identificación o rastreo en sistemas internos.' },
  { key: 'last_btt_title', type: 'text', description: 'Título del último botón presionado por el usuario, útil para rastrear interacciones y preferencias del usuario.' },
  { key: 'last_interaction', type: 'text', description: 'Marca de tiempo de la última interacción del usuario con el chatbot, útil para seguimientos o estrategias de re-engagement.' },
  { key: 'last_order', type: 'text', description: 'Detalles del último pedido realizado por el usuario, especialmente relevante para bots transaccionales y de comercio electrónico.' },
  { key: 'last_seen', type: 'text', description: 'La última vez que se detectó interacción del usuario con el chatbot, proporcionando métricas de engagement.' },
  { key: 'last_text_input', type: 'text', description: 'Último mensaje de texto que el usuario envió al chatbot, útil para analizar respuestas y dar respuestas contextuales.' },
  { key: 'last_input', type: 'text', description: 'Último input (texto, imagen, video, audio o archivo) enviado por el usuario al chatbot, ofreciendo información sobre su actividad.' },
  { key: 'last_input_type', type: 'text', description: 'Especifica el tipo del último input provisto por el usuario (ej: texto, imagen, video), ayudando a categorizar las interacciones.' },
  { key: 'consecutive_failed_reply', type: 'number', description: 'Número de respuestas fallidas consecutivas del chatbot, utilizado para manejo de errores o activar mensajes de respaldo.' },
  { key: 'last_ref', type: 'text', description: 'Último punto de entrada o enlace de referencia en el que hizo clic el usuario, ayudando a identificar las fuentes del contacto.' },
  { key: 'last_ad', type: 'text', description: 'ID del último anuncio de Facebook que dirigió al usuario al chatbot, empleado para atribución y seguimiento de marketing.' },
  { key: 'user_channel', type: 'text', description: 'Indica el canal de comunicación principal utilizado por el usuario (ej: Messenger, Webchat), adaptando las respuestas a la plataforma.' },
  { key: 'user_hash', type: 'text', description: 'Valor hash único del usuario, brindando rastreo e identificación seguros a través de múltiples plataformas.' },
  { key: 'user_tags', type: 'text', description: 'Lista de etiquetas aplicadas al usuario para segmentación, clasificación o campañas dirigidas.' },
  { key: 'user_external_id', type: 'text', description: 'ID de usuario externo empleado para plataformas de terceros como Messenger o Instagram.' },
  { key: 'user_source', type: 'text', description: 'Indica el origen o fuente del usuario (ej: Anuncios, comentarios de Facebook), útil para análisis de marketing.' },
  { key: 'assigned_admin_name', type: 'text', description: 'Nombre del administrador asignado al usuario, permitiendo el rastreo de agentes o asignación de tareas.' },
  { key: 'assigned_admin_id', type: 'text', description: 'ID del administrador asignado al usuario, útil para gestionar las interacciones del equipo y responsabilidades.' },
  { key: 'current_user_time', type: 'text', description: 'Hora local actual del usuario, basada en su zona horaria, útil para notificaciones o mensajes sensibles al tiempo.' },
  { key: 'chat_history', type: 'text', description: 'Devuelve los últimos 50 mensajes intercambiados entre el usuario y el negocio, útil para revisión rápida o contexto.' },
  { key: 'chat_history_large', type: 'text', description: 'Devuelve los últimos 200 mensajes intercambiados entre el usuario y el negocio para una revisión extendida.' },
  { key: 'chat_history_details', type: 'text', description: 'Devuelve los últimos 50 mensajes con los detalles del remitente, ayudando a identificar el flujo de la conversación.' },
  { key: 'chat_history_details_large', type: 'text', description: 'Devuelve los últimos 200 mensajes con detalles del remitente, proporcionando un historial extendido para análisis profundo.' },
  { key: 'last_points', type: 'number', description: 'Puntuación más reciente en cuestionarios del usuario. Se recomienda almacenar en un CUF específico tras cada finalización.' },
  { key: 'user_notes', type: 'text', description: 'Devuelve todas las notas añadidas al perfil del usuario, incluyendo comentarios y feedback para referencia del agente.' },
  { key: 'last_user_note', type: 'text', description: 'Recupera la nota o comentario más reciente agregado al perfil del usuario, para una referencia rápida de la última actividad.' },
  { key: 'last_call_recorded', type: 'text', description: 'URL de la grabación de llamada más reciente asociada al usuario. *Nota: Actualmente solo Twilio soporta esta característica.' },
  { key: 'last_step', type: 'text', description: 'Almacena el ID del último paso ejecutado en un flujo publicado, permitiendo rastrear el progreso del usuario.' },
  { key: 'current_step', type: 'text', description: 'Contiene el ID del paso actualmente activo en el flujo publicado con el que interactúa el usuario.' },
  { key: 'account_name', type: 'text', description: 'Nombre de la cuenta asociada al chatbot, útil para fines de branding o identificación.' },
  { key: 'account_id', type: 'text', description: 'Identificador único de la cuenta, utilizado para seguimiento interno e integraciones del sistema.' },
  { key: 'account_image', type: 'text', description: 'Imagen de perfil asociada a la cuenta, útil para branding o mostrar visuales específicos.' },
  { key: 'api_key', type: 'text', description: 'Clave de API asociada con la cuenta, para integraciones y acceso a servicios externos.' },
  { key: 'webchat_parent_url', type: 'text', description: 'URL de la página web principal donde se visualiza el webchat o se realiza la conversación.' },
  { key: 'active_call_id', type: 'text', description: 'ID de llamada de AudioCodes.' },
  { key: 'assigned_admin_email', type: 'text', description: 'Correo electrónico del administrador asignado al usuario. Útil para seguimiento interno o enrutamiento.' },
  { key: 'last_input_failure', type: 'text', description: 'Describe por qué falló el último intento de "Obtener datos del usuario" (ej: tiempo de espera, omitido por usuario, etc.).' },
  { key: 'admin_name', type: 'text', description: 'Nombre del administrador que envió el último mensaje o flujo al usuario desde la bandeja de entrada.' },
  { key: 'ig_user_name', type: 'text', description: 'Nombre de usuario de Instagram del contacto.' },
  { key: 'ig_followers', type: 'number', description: 'Número total de seguidores de la cuenta de Instagram del usuario.' },
  { key: 'ig_verified', type: 'boolean', description: 'Indica si la cuenta de Instagram del usuario está verificada (true/false).' },
  { key: 'ig_follow_business', type: 'boolean', description: 'Indica si el usuario sigue la cuenta comercial en Instagram (true/false).' },
  { key: 'ig_business_follow_user', type: 'boolean', description: 'Indica si el negocio sigue la cuenta de Instagram del usuario (true/false).' },
  { key: 'last_story_id', type: 'text', description: 'ID de la última historia de Instagram a la que respondió el usuario.' },
  { key: 'last_fb_comment', type: 'text', description: 'Texto del comentario más reciente en Instagram/Facebook hecho por el usuario.' },
  { key: 'last_commented_post_text', type: 'text', description: 'Texto de descripción (caption) guardado de la publicación en la que el usuario comentó.' },
  { key: 'last_post_id', type: 'text', description: 'ID de la última publicación comentada por el usuario (Instagram/Facebook).' },
  { key: 'last_comment_id', type: 'text', description: 'ID del comentario más reciente del usuario (Instagram/Facebook).' },
  { key: 'total_new_tagged', type: 'number', description: 'Número de usuarios que no están en tu lista de contactos etiquetados en el comentario. Solo Facebook.' },
  { key: 'total_tagged', type: 'number', description: 'Número de usuarios no etiquetados en el comentario. Solo Facebook.' },
  { key: 'page_user_name', type: 'text', description: 'Nombre de usuario que interactúa a través de Facebook Messenger.' },
  { key: 'last_latitude', type: 'number', description: 'Última latitud conocida del usuario, si ha compartido su ubicación.' },
  { key: 'last_longitude', type: 'number', description: 'Última longitud conocida del usuario, si ha compartido su ubicación.' },
  { key: 'booking_date', type: 'date', description: 'Fecha de la cita programada del usuario.' },
  { key: 'booking_link', type: 'text', description: 'Enlace a la confirmación de reserva o detalles de la cita.' },
  { key: 'booking_id', type: 'text', description: 'Identificador único de la reserva de cita del usuario.' },
  { key: 'booking_calendar', type: 'text', description: 'Calendario asociado con la cita, para visualización o gestión.' },
  { key: 'rebook_link', type: 'text', description: 'Enlace para agendar una nueva cita en el mismo calendario tras cancelar (recuerda sesión/datos ya conocidos del contacto).' },
  { key: 'cart_checkout_link', type: 'text', description: 'Enlace a la página de pago del usuario para completar la compra.' },
  { key: 'cart_last_item_name', type: 'text', description: 'Nombre del último artículo añadido al carrito de compras.' },
  { key: 'cart_last_item_quantity', type: 'number', description: 'Cantidad del último artículo añadido al carrito de compras.' },
  { key: 'cart_num_items', type: 'number', description: 'Cantidad total de artículos en el carrito del usuario.' },
  { key: 'cart_other_fees', type: 'number', description: 'Cargos adicionales asociados con el carrito del usuario (tarifas de servicio, etc.).' },
  { key: 'cart_shipping_cost', type: 'number', description: 'Costo de envío para los artículos en el carrito del usuario.' },
  { key: 'cart_subtotal', type: 'number', description: 'Subtotal del carrito antes de aplicar impuestos y gastos adicionales.' },
  { key: 'cart_total', type: 'number', description: 'Costo total del carrito de compras, incluyendo impuestos y tarifas.' },
  { key: 'shop_link', type: 'text', description: 'Enlace a la tienda o catálogo de e-commerce.' },
  { key: 'money_symbol', type: 'text', description: 'Símbolo de moneda utilizado para las transacciones (ej: $, €, £).' },
  { key: 'order_coupon_code', type: 'text', description: 'Código de cupón aplicado al pedido.' },
  { key: 'order_coupon_discount', type: 'number', description: 'Descuento aplicado al pedido derivado del cupón de descuento.' },
  { key: 'order_date_account_timezone', type: 'text', description: 'Fecha del pedido en la zona horaria de la cuenta del usuario.' },
  { key: 'order_date_timestamp', type: 'number', description: 'Marca de tiempo exacta en que se realizó el pedido.' },
  { key: 'order_date_utc', type: 'text', description: 'Hora UTC exacta del momento en que se generó la orden.' },
  { key: 'order_discount', type: 'number', description: 'Descuento total aplicado al pedido.' },
  { key: 'order_email', type: 'text', description: 'Correo electrónico asociado con el pedido.' },
  { key: 'order_id', type: 'text', description: 'Identificador único del pedido.' },
  { key: 'order_name', type: 'text', description: 'Nombre completo de quien realizó el pedido.' },
  { key: 'order_payment_method', type: 'text', description: 'Método de pago utilizado en la orden (tarjeta de crédito, PayPal, etc.).' },
  { key: 'order_phone', type: 'text', description: 'Teléfono asociado con el pedido.' },
  { key: 'order_products', type: 'text', description: 'Lista de productos incluidos en el pedido.' },
  { key: 'order_shipping_type', type: 'text', description: 'Tipo de envío seleccionado para el pedido (estándar, exprés, etc.).' },
  { key: 'order_shipping_address1', type: 'text', description: 'Primera línea de la dirección de envío del pedido.' },
  { key: 'order_shipping_address2', type: 'text', description: 'Segunda línea de la dirección de envío (ej: departamento, interior).' },
  { key: 'order_shipping_city', type: 'text', description: 'Ciudad de la dirección de envío del pedido.' },
  { key: 'order_shipping_cost', type: 'number', description: 'Costo del envío del pedido.' },
  { key: 'order_shipping_state', type: 'text', description: 'Estado/región de la dirección de envío del pedido.' },
  { key: 'order_shipping_zip', type: 'text', description: 'Código postal de la dirección de envío del pedido.' },
  { key: 'order_shipping_country', type: 'text', description: 'País de la dirección de envío del pedido.' },
  { key: 'order_shipping', type: 'text', description: 'Información completa del envío del pedido.' },
  { key: 'order_status', type: 'text', description: 'Estado actual del pedido (pendiente, enviado, entregado, etc.).' },
  { key: 'order_subtotal', type: 'number', description: 'Subtotal del pedido antes de impuestos y costos de envío.' },
  { key: 'order_taxes', type: 'number', description: 'Total de impuestos aplicados al pedido.' },
  { key: 'order_total', type: 'number', description: 'Monto total del pedido, incluyendo tasas, impuestos y envío.' },
  { key: 'product_name', type: 'text', description: 'Nombre del producto, usado con triggers de orden o adición al carrito.' },
  { key: 'product_quantity', type: 'number', description: 'Cantidad del producto, usado con triggers de orden o adición al carrito.' },
  { key: 'product_id', type: 'text', description: 'Identificador único del producto, usado con triggers de orden/carrito.' },
  { key: 'cart_products', type: 'text', description: 'Lista estructurada de productos en el carrito, incluyendo nombres, cantidades y precios.' }
]

export const defaultSimContact: Contact = {
  id: '00000000-0000-0000-0000-000000000003',
  first_name: 'user',
  last_name: 'simulador',
  whatsapp_id: '1234567890',
  email: 'simulador@example.com',
  tags: [],
  variables: {
    'contact_date': '29/06/2026 12:00'
  },
  created_at: new Date().toISOString(),
  bot_id: '00000000-0000-0000-0000-000000000001'
}

export const defaultSimConversation: Conversation = {
  id: '00000000-0000-0000-0000-000000000004',
  contact_id: '00000000-0000-0000-0000-000000000003',
  bot_id: '00000000-0000-0000-0000-000000000001',

  channel_id: 'ch-simulator',
  status: 'bot',
  last_message_preview: '',
  last_message_at: new Date().toISOString(),
  created_at: new Date().toISOString()
}

export const defaultBotId = '00000000-0000-0000-0000-000000000001'
export const defaultFlowId = '00000000-0000-0000-0000-000000000002'

export const initialDefaultBot: Bot = {
  id: defaultBotId,
  name: 'Chatbot Principal',
  status: 'active',
  settings: {},
  is_active: true,
  inbox_integration: true,
  modified_at: new Date().toISOString().split('T')[0]
}

export const initialDefaultFlow: Flow = {
  id: defaultFlowId,
  bot_id: defaultBotId,
  name: 'Flujo Principal de Bienvenida',
  nodes: [
    {
      id: 'node-welcome',
      type: 'messageNode',
      position: { x: 250, y: 150 },
      data: {
        nodeName: 'Mensaje de Bienvenida',
        message: '¡Hola! Bienvenido a nuestro servicio automático. ¿Cómo te llamas?',
        quickReplies: []
      }
    }
  ],
  edges: [],
  startNodeId: 'node-welcome',
  is_active: true,
  inbox_integration: true,
  modified_at: new Date().toISOString().split('T')[0]
}

export const DEMO_BOT_ID = '00000000-0000-0000-0000-000000000005'
export const DEMO_FLOW_ID = '00000000-0000-0000-0000-000000000006'

function createDemoState() {
  const now = new Date()
  const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString()
  const bot: Bot = {
    id: DEMO_BOT_ID,
    name: 'Mi negocio demo',
    status: 'active',
    is_active: true,
    inbox_integration: true,
    modified_at: now.toISOString().split('T')[0],
    settings: {
      businessName: 'Mi negocio demo',
      admins: [{
        id: 'demo-admin',
        name: 'Administrador Demo',
        email: DEMO_EMAIL,
        role: 'Owner',
        inboxCanDeleteConversations: true,
        inboxCanResetConversations: true
      }],
      followUpCategories: [
        { id: 'yellow', name: 'Llamar hoy' },
        { id: 'blue', name: 'Enviar propuesta' },
        { id: 'green', name: 'Cliente interesado' },
        { id: 'red', name: 'Atención prioritaria' }
      ],
      messageTemplates: [
        { id: 'demo-template-1', name: 'Información general', content: 'Con gusto te comparto toda la información. ¿Qué te gustaría conocer primero?' }
      ],
      savedReplies: [
        { id: 'demo-reply-1', label: 'Horario', content: 'Nuestro horario de atención es de lunes a viernes de 9:00 a 18:00.' }
      ]
    }
  }

  const flow: Flow = {
    id: DEMO_FLOW_ID,
    bot_id: DEMO_BOT_ID,
    name: 'Atención y calificación de prospectos',
    startNodeId: 'demo-welcome',
    is_active: true,
    inbox_integration: true,
    modified_at: now.toISOString().split('T')[0],
    nodes: [
      {
        id: 'demo-welcome',
        type: 'messageNode',
        position: { x: 80, y: 180 },
        data: {
          nodeName: 'Bienvenida',
          message: '¡Hola! 👋 Soy el asistente virtual. ¿En qué podemos ayudarte hoy?',
          quickReplies: ['Conocer servicios', 'Solicitar cotización', 'Hablar con una persona']
        }
      },
      {
        id: 'demo-name',
        type: 'inputNode',
        position: { x: 440, y: 180 },
        data: { nodeName: 'Solicitar nombre', variable: 'first_name', placeholder: 'Escribe tu nombre...' }
      },
      {
        id: 'demo-condition',
        type: 'conditionNode',
        position: { x: 800, y: 150 },
        data: { nodeName: 'Tipo de solicitud', variable: 'last_input', condition: 'contiene', value: 'cotización' }
      },
      {
        id: 'demo-response',
        type: 'messageNode',
        position: { x: 1160, y: 80 },
        data: { nodeName: 'Confirmar solicitud', message: 'Perfecto, {{first_name}}. Un asesor preparará tu cotización.', quickReplies: [] }
      },
      {
        id: 'demo-handoff',
        type: 'actionsNode',
        position: { x: 1160, y: 360 },
        data: { nodeName: 'Asignar seguimiento', actions: [{ id: 'demo-action', type: 'addTag', tag: 'Prospecto' }] }
      }
    ],
    edges: [
      { id: 'demo-e1', source: 'demo-welcome', target: 'demo-name' },
      { id: 'demo-e2', source: 'demo-name', target: 'demo-condition' },
      { id: 'demo-e3', source: 'demo-condition', sourceHandle: 'true', target: 'demo-response' },
      { id: 'demo-e4', source: 'demo-condition', sourceHandle: 'false', target: 'demo-handoff' }
    ]
  }

  const contacts: Contact[] = []
  const conversations: Conversation[] = []
  const messages: Message[] = []

  return {
    bots: [bot],
    flows: { [DEMO_FLOW_ID]: flow },
    contacts,
    conversations,
    messages,
    channels: [
      { id: 'demo-whatsapp', type: 'whatsapp', name: 'WhatsApp (demostración)' },
      { id: 'demo-instagram', type: 'instagram', name: 'Instagram (demostración)' },
      { id: 'demo-webchat', type: 'webchat', name: 'Webchat (demostración)' }
    ] as Channel[],
    broadcasts: [] as Broadcast[],
    cufs: defaultCufsList,
    aiTriggers: [] as AITrigger[],
    sequences: [] as MessageSequence[],
    pipelines: [{ id: 'demo-pipeline', name: 'Pipeline de ventas', bot_id: DEMO_BOT_ID }] as Pipeline[],
    pipelineStages: {
      'demo-pipeline': [
        { id: 'demo-stage-new', pipeline_id: 'demo-pipeline', name: 'Nuevo prospecto' },
        { id: 'demo-stage-contacted', pipeline_id: 'demo-pipeline', name: 'Contactado' },
        { id: 'demo-stage-proposal', pipeline_id: 'demo-pipeline', name: 'Propuesta enviada' },
        { id: 'demo-stage-won', pipeline_id: 'demo-pipeline', name: 'Ganado' }
      ]
    } as Record<string, PipelineStage[]>,
    opportunities: [] as Opportunity[],
    activeBotId: DEMO_BOT_ID,
    activeFlowId: DEMO_FLOW_ID,
    nodes: flow.nodes,
    edges: flow.edges,
    currentUserEmail: DEMO_EMAIL,
    hasLoadedDatabase: true,
    botsLoadedFromDb: true
  }
}

function shrinkPersistedSnapshot(value: string, level: 1 | 2 | 3): string | null {
  try {
    const parsed = JSON.parse(value)
    const state = parsed?.state
    if (!state || typeof state !== 'object') return null
    state.messages = []
    if (level >= 2) {
      state.conversations = []
      state.contacts = []
    }
    if (level >= 3) {
      state.mediaItems = []
      state.mediaFolders = []
      state.broadcasts = []
      state.opportunities = []
    }
    return JSON.stringify(parsed)
  } catch {
    return null
  }
}

const demoAwareStorage = {
  getItem: (name: string) => {
    if (typeof window === 'undefined') return null
    try {
      return isDemoMode()
        ? window.sessionStorage.getItem(DEMO_STORAGE_KEY)
        : window.localStorage.getItem(name)
    } catch {
      return null
    }
  },

  setItem: (name: string, value: string) => {
    if (typeof window === 'undefined') return

    let store: Storage
    let key: string
    try {
      store = isDemoMode() ? window.sessionStorage : window.localStorage
      key = isDemoMode() ? DEMO_STORAGE_KEY : name
    } catch {
      return
    }

    try {
      store.setItem(key, value)
      return
    } catch {
      // Sin cupo — se reintenta abajo con menos datos.
    }
    for (const level of [1, 2, 3] as const) {
      const smaller = shrinkPersistedSnapshot(value, level)
      if (!smaller) break
      try {
        store.setItem(key, smaller)
        return
      } catch {
        // Sigue sin caber — se prueba el siguiente recorte.
      }
    }
    try { store.removeItem(key) } catch {}
  },
  removeItem: (name: string) => {
    if (typeof window === 'undefined') return
    try {
      if (isDemoMode()) window.sessionStorage.removeItem(DEMO_STORAGE_KEY)
      else window.localStorage.removeItem(name)
    } catch {
      // Almacenamiento no disponible — nada que borrar.
    }
  }
}

const TAB_ACTIVE_BOT_ID_KEY = 'chatbot-tab-active-bot-id'
function readTabActiveBotId(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.sessionStorage.getItem(TAB_ACTIVE_BOT_ID_KEY)
  } catch {
    return null
  }
}

const LAST_ACTIVE_BOT_ID_KEY = 'chatbot-last-active-bot-id'
function readLastActiveBotId(): string | null {
  if (typeof window === 'undefined' || isDemoMode()) return null
  try {
    return window.localStorage.getItem(LAST_ACTIVE_BOT_ID_KEY)
  } catch {
    return null
  }
}
function writeTabActiveBotId(botId: string | null | undefined) {
  if (typeof window === 'undefined') return
  try {
    if (botId && !isDemoMode()) window.localStorage.setItem(LAST_ACTIVE_BOT_ID_KEY, botId)
  } catch {
    // Sin almacenamiento — no pasa nada, solo se pierde este recordatorio.
  }
  try {
    if (botId) window.sessionStorage.setItem(TAB_ACTIVE_BOT_ID_KEY, botId)
    else window.sessionStorage.removeItem(TAB_ACTIVE_BOT_ID_KEY)
  } catch {
    // Almacenamiento no disponible — esta pestaña simplemente vuelve a depender del snapshot
    // compartido, igual que antes de este fix.
  }
}

let lastMessagesSyncAt: string | null = null
let lastConversationsSyncAt: string | null = null
let lastContactsSyncAt: string | null = null
let lastContactsChannelsFullSyncAt = 0

let lastSyncedBotId: string | null = null

let syncBotsAndFlowsInFlight: Promise<void> | null = null
let syncBotsAndFlowsRerunRequested = false

type BotServerBaseline = { settings: Record<string, any>; name: string; status: string }
const botServerBaseline = new Map<string, BotServerBaseline>()

function rememberBotBaseline(bot: { id: string; name: string; status: string; settings?: any }) {
  botServerBaseline.set(bot.id, { settings: bot.settings || {}, name: bot.name, status: bot.status })
}

function stableStringify(value: any): string {
  if (value === undefined) return 'undefined'
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  return `{${Object.keys(value).filter(k => value[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`
}

function sameJson(a: any, b: any): boolean {
  return a === b || stableStringify(a) === stableStringify(b)
}

function changedSettingKeys(local: Record<string, any>, base: Record<string, any>): string[] {
  const keys = new Set([...Object.keys(local || {}), ...Object.keys(base || {})])
  return Array.from(keys).filter(k => !sameJson(local?.[k], base?.[k]))
}

function triggerBelongsToBot(state: Pick<ChatbotStore, 'flows'>, t: AITrigger, botId: string): boolean {
  if (t.bot_id) return t.bot_id === botId
  const targetFlow = state.flows?.[t.targetNodeId]
  if (targetFlow) return targetFlow.bot_id === botId
  return t.targetNodeId === botId
}

function mergeServerBotIntoState(
  state: ChatbotStore,
  botId: string,
  row: { settings?: any; name?: string; status?: string; updated_at?: string },
  localBase: Record<string, any>,
  localBaseName?: string,
  localBaseStatus?: string
): Partial<ChatbotStore> {
  const cur = state.bots.find(b => b.id === botId)

  if (!cur || !row.settings || typeof row.settings !== 'object' || Array.isArray(row.settings)) return {}
  const serverSettings: Record<string, any> = row.settings
  const curTriggers = (state.aiTriggers || []).filter(t => triggerBelongsToBot(state, t, botId))
  const curFull: Record<string, any> = { ...(cur.settings || {}), aiTriggers: curTriggers }
  const localDirty = changedSettingKeys(curFull, localBase)
  const nextSettings: Record<string, any> = { ...serverSettings }
  for (const key of localDirty) {
    if (curFull[key] === undefined) delete nextSettings[key]
    else nextSettings[key] = curFull[key]
  }
  const name = localBaseName !== undefined && cur.name !== localBaseName ? cur.name : (row.name ?? cur.name)
  const status = localBaseStatus !== undefined && cur.status !== localBaseStatus ? cur.status : ((row.status as any) ?? cur.status)
  botServerBaseline.set(botId, { settings: serverSettings, name: row.name ?? cur.name, status: row.status ?? cur.status })

  const result: Partial<ChatbotStore> = {
    bots: state.bots.map(b => b.id === botId ? { ...b, settings: nextSettings, name, status, updated_at: row.updated_at ?? b.updated_at } : b)
  }
  if (!localDirty.includes('aiTriggers')) {
    const serverTriggers: AITrigger[] = Array.isArray(serverSettings.aiTriggers)
      ? serverSettings.aiTriggers.map((t: AITrigger) => ({ ...t, bot_id: botId }))
      : []
    result.aiTriggers = [...(state.aiTriggers || []).filter(t => !triggerBelongsToBot(state, t, botId)), ...serverTriggers]
  }
  return result
}
const CONTACTS_CHANNELS_FULL_SYNC_INTERVAL_MS = 60_000

let consecutiveSyncFailures = 0
let lastSyncAuthRefreshAttemptAt = 0

let lastSyncAttemptAt = 0

function startSupabaseSyncLoop(get: () => ChatbotStore) {
  if (typeof window === 'undefined') return

  if (!(window as any).__chatbotPageshowListenerAttached) {
    ;(window as any).__chatbotPageshowListenerAttached = true
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) get().syncWithSupabase()
    })
  }

  if ((window as any).supabaseSyncInterval) return
  get().syncWithSupabase()

  let lastIntervalSyncAt = 0
  ;(window as any).supabaseSyncInterval = setInterval(() => {
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
    if (hidden && Date.now() - lastIntervalSyncAt < 60000) return
    lastIntervalSyncAt = Date.now()
    get().syncWithSupabase()
  }, 20000)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') get().syncWithSupabase()
  })
  window.addEventListener('focus', () => get().syncWithSupabase())

  const forceSyncOnInteraction = () => {
    if (Date.now() - lastSyncAttemptAt > 15000) get().syncWithSupabase()
  }
  document.addEventListener('touchstart', forceSyncOnInteraction, { passive: true })
  document.addEventListener('pointerdown', forceSyncOnInteraction, { passive: true })
}

let realtimeSyncStarted = false
function startSupabaseRealtimeSync(get: () => ChatbotStore) {
  if (typeof window === 'undefined' || realtimeSyncStarted) return
  realtimeSyncStarted = true
  import('@/lib/supabase').then(({ supabase }) => {
    supabase
      .channel('chatbot-inbox-realtime')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload: any) => {
        get().mergeRealtimeMessage(payload.new)
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, (payload: any) => {

        get().mergeRealtimeMessage(payload.new)
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'conversations' }, (payload: any) => {
        get().mergeRealtimeConversation(payload.new)
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations' }, (payload: any) => {
        get().mergeRealtimeConversation(payload.new)
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'bots' }, (payload: any) => {
        get().mergeRealtimeBotSettings(payload.new)
      })
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') get().syncWithSupabase()
      })
  }).catch(err => console.error('Error starting Supabase Realtime sync:', err))
}

const simSyncPromises = new Map<string, Promise<void>>()
export function waitForSimSync(conversationId: string | null | undefined): Promise<void> {
  if (!conversationId) return Promise.resolve()
  return simSyncPromises.get(conversationId) || Promise.resolve()
}

export const useChatbotStore = create<ChatbotStore>()(
  persist(
    (set, get) => ({
      bots: [initialDefaultBot],
      flows: { [defaultFlowId]: initialDefaultFlow },
      contacts: [defaultSimContact],
      conversations: [defaultSimConversation],
      messages: [],
      channels: [],
      broadcasts: [],
      cufs: [],
      mediaFolders: [],
      mediaItems: [],
      aiTriggers: [],
      sequences: [],
      simulatorErrors: [],
      syncConnectionOk: true,
      lastSyncErrorMessage: null,
      currentUserEmail: null,
      setCurrentUserEmail: (email) => set({ currentUserEmail: email }),
      currentUserId: null,
      setCurrentUserId: (id) => set({ currentUserId: id }),
      inboxTemplateComposerOpen: false,
      setInboxTemplateComposerOpen: (open) => set({ inboxTemplateComposerOpen: open }),
      getAccessibleBots: () => {
        const state = get()
        const email = state.currentUserEmail || ''
        const id = state.currentUserId || ''
        if (!email && !id) return []
        if (isSuperAdminEmail(email)) return state.bots || []
        return (state.bots || []).filter(b =>
          ((b.settings?.admins || []) as any[]).some(a => adminMatchesUser(a, { id, email }))
        )
      },
      hasLoadedDatabase: false,
      botsLoadedFromDb: false,
      pipelines: [],
      pipelineStages: {},
      opportunities: [],

      activeBotId: defaultBotId,
      activeFlowId: defaultFlowId,
      nodes: [],
      edges: [],
      showSimulator: false,
      setShowSimulator: (val) => set({ showSimulator: val }),
      isSidebarOpen: false,
      setSidebarOpen: (val) => set({ isSidebarOpen: val }),
      pendingCallNumber: null,
      requestCall: (number) => set({ pendingCallNumber: number }),
      clearPendingCall: () => set({ pendingCallNumber: null }),

      initMockData: async () => {
        if (isDemoMode()) {
          const state = get()
          if (state.bots.some(bot => bot.id === DEMO_BOT_ID) && !state.contacts.some(c => c.id === 'demo-contact-ana')) {
            set({ currentUserEmail: DEMO_EMAIL, hasLoadedDatabase: true })
          } else {
            set(createDemoState())
          }
          setTimeout(() => {
            get().syncWithSupabase()
          }, 50)
          return
        }
        if (get().hasLoadedDatabase) return
        set({ hasLoadedDatabase: true })
        let state = get()

        const hasSimContact = (state.contacts || []).some(c => c.id === '00000000-0000-0000-0000-000000000003')
        const hasSimConv = (state.conversations || []).some(c => c.id === '00000000-0000-0000-0000-000000000004')

        if (!hasSimContact || !hasSimConv) {
          set({
            contacts: hasSimContact ? state.contacts : [...(state.contacts || []), defaultSimContact],
            conversations: hasSimConv ? state.conversations : [...(state.conversations || []), defaultSimConversation]
          })
        }

        let hasLoadedDb = false
        try {
          const { supabase } = await import('@/lib/supabase')

          await supabase.from('contacts').upsert({
            id: '00000000-0000-0000-0000-000000000003',
            bot_id: defaultSimContact.bot_id,
            first_name: defaultSimContact.first_name,
            last_name: defaultSimContact.last_name,
            whatsapp_id: defaultSimContact.whatsapp_id,
            email: defaultSimContact.email,
            tags: defaultSimContact.tags,
            variables: defaultSimContact.variables,
            created_at: defaultSimContact.created_at
          }, { onConflict: 'id' })

          await supabase.from('conversations').upsert({
            id: '00000000-0000-0000-0000-000000000004',
            contact_id: '00000000-0000-0000-0000-000000000003',
            bot_id: defaultSimConversation.bot_id,

            channel_id: null,
            status: defaultSimConversation.status,
            last_message_preview: defaultSimConversation.last_message_preview,
            last_message_at: defaultSimConversation.last_message_at,
            created_at: defaultSimConversation.created_at
          }, { onConflict: 'id' })

          const botsBeforeFetch = get().bots

          const { data: dbBots, error: botsErr } = await supabase.from('bots').select('*')
          const { data: dbFlows, error: flowsErr } = await supabase.from('flows').select('*')
          const { data: dbCufs } = await supabase.from('cufs').select('*')
          const { data: dbMediaFolders } = await supabase.from('media_folders').select('*')
          const { data: dbMediaItems } = await supabase.from('media_items').select('*')

          if (!botsErr && !flowsErr && dbBots && dbBots.length > 0) {

            const loadedBotsRaw: Bot[] = dbBots.map(dbB => ({
              id: dbB.id,
              name: dbB.name,
              status: dbB.status as 'active' | 'inactive',
              settings: dbB.settings || {},
              updated_at: dbB.updated_at,
              is_active: dbB.status === 'active',
              inbox_integration: true,
              modified_at: new Date().toISOString().split('T')[0]
            }))

            const botsDuringFetch = get().bots

            loadedBotsRaw.forEach(rememberBotBaseline)
            const loadedBots: Bot[] = loadedBotsRaw.map(loadedBot => {
              const before = botsBeforeFetch.find(b => b.id === loadedBot.id)
              const during = botsDuringFetch.find(b => b.id === loadedBot.id)
              if (during && !before) return during
              if (during && before && during.settings !== before.settings) {

                const editedKeys = changedSettingKeys(during.settings || {}, before.settings || {})
                const settings: Record<string, any> = { ...(loadedBot.settings || {}) }
                for (const key of editedKeys) {
                  if (during.settings?.[key] === undefined) delete settings[key]
                  else settings[key] = during.settings[key]
                }
                return { ...loadedBot, settings }
              }
              return loadedBot
            })

            const loadedTriggers: AITrigger[] = []
            loadedBots.forEach(b => {
              if (b.settings && Array.isArray(b.settings.aiTriggers)) {
                loadedTriggers.push(...b.settings.aiTriggers.map((t: AITrigger) => ({ ...t, bot_id: b.id })))
              }
            })

            const loadedCufs: CUF[] = [
              ...defaultCufsList,
              ...((dbCufs || []) as any[]).map(c => ({ key: c.key, type: c.type, description: c.description, bot_id: c.bot_id }))
            ]

            const loadedFlows: Record<string, Flow> = {}
            dbFlows.forEach(dbF => {
              const nodesArray = Array.isArray(dbF.nodes) ? dbF.nodes : []
              const metadataNode = nodesArray.find((n: any) => n.id === '__metadata__')
              const flowName = metadataNode?.data?.name || 'Flujo sin nombre'
              const flowStartId = metadataNode?.data?.startNodeId || undefined
              const flowFolderId = metadataNode?.data?.folderId || undefined

              loadedFlows[dbF.id] = {
                id: dbF.id,
                bot_id: dbF.bot_id,
                updated_at: dbF.updated_at,
                name: flowName,
                nodes: nodesArray.filter((n: any) => n.id !== '__metadata__'),
                edges: Array.isArray(dbF.edges) ? dbF.edges : [],
                startNodeId: flowStartId,
                folderId: flowFolderId,
                is_active: true,
                inbox_integration: true,
                modified_at: new Date().toISOString().split('T')[0]
              }
            })

            const currentActiveBotId = [readTabActiveBotId(), readLastActiveBotId(), get().activeBotId]
              .find(id => id && dbBots.some((b: any) => b.id === id)) || null
            const defaultActiveBot = (currentActiveBotId && loadedBots.find(b => b.id === currentActiveBotId))
              || loadedBots.find(b => b.status === 'active')
              || loadedBots[0]
            const defaultActiveFlow = Object.values(loadedFlows).find(f => f.bot_id === defaultActiveBot.id) || Object.values(loadedFlows)[0]
            const activeBotFlow = defaultActiveFlow ? loadedFlows[defaultActiveFlow.id] : null

            set({
              bots: loadedBots,
              flows: loadedFlows,
              aiTriggers: loadedTriggers,
              cufs: loadedCufs,
              mediaFolders: (dbMediaFolders || []) as MediaFolder[],
              mediaItems: (dbMediaItems || []) as MediaItem[],
              activeBotId: defaultActiveBot ? defaultActiveBot.id : null,
              botsLoadedFromDb: true,
              activeFlowId: defaultActiveFlow ? defaultActiveFlow.id : null,
              nodes: activeBotFlow ? (activeBotFlow.nodes || []) : [],
              edges: activeBotFlow ? (activeBotFlow.edges || []) : []
            })
            writeTabActiveBotId(defaultActiveBot ? defaultActiveBot.id : null)
            hasLoadedDb = true

            state = get()
          }
        } catch (err: any) {
          console.error('Error fetching initial mock data from Supabase:', err.message)
        }

        if (typeof window !== 'undefined') {
          try {
            const hasStorage = localStorage.getItem('chatbot-builder-storage')
            if (hasStorage) {
              const parsed = JSON.parse(hasStorage)
              if (parsed && parsed.state && parsed.state.bots && parsed.state.bots.some((b: any) => b.id === 'bot-demo-1')) {

                localStorage.removeItem('chatbot-builder-storage')
              } else {

                const currentCufs = state.cufs || []
                const missingCufs = defaultCufsList.filter(
                  def => !currentCufs.some(c => c.key === def.key)
                )
                if (missingCufs.length > 0) {
                  set({ cufs: [...currentCufs, ...missingCufs] })
                }

                const simConvIds = new Set(
                  (state.bots || []).map(b => getSimIdentity(b.id, state.currentUserId).conversationId)
                )
                const staleSimConvs = (state.conversations || []).filter(
                  c => simConvIds.has(c.id) && c.channel_id !== 'ch-simulator'
                )
                if (staleSimConvs.length > 0) {
                  set(s => ({
                    conversations: s.conversations.map(c =>
                      simConvIds.has(c.id) ? { ...c, channel_id: 'ch-simulator' } : c
                    )
                  }))
                }

                const activeBot = state.bots.find(b => b.id === state.activeBotId) || state.bots.find(b => b.status === 'active') || state.bots[0]
                if (activeBot && activeBot.settings) {
                  fetch('/api/webhooks/meta?action=configure', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'configure', botId: activeBot.id, settings: activeBot.settings })
                  }).catch(() => {})
                }

                startSupabaseSyncLoop(get)
                startSupabaseRealtimeSync(get)

                if (state.bots.length > 0 && !state.activeBotId) {
                  const defaultBot = state.bots.find(b => b.status === 'active') || state.bots[0]
                  if (defaultBot) {
                    set({ activeBotId: defaultBot.id })
                    writeTabActiveBotId(defaultBot.id)
                  }
                }
                return
              }
            }
          } catch (_) {}
        }

        const currentCufs = state.cufs || []
        const missingCufs = defaultCufsList.filter(
          def => !currentCufs.some(c => c.key === def.key)
        )
        if (missingCufs.length > 0) {
          set({ cufs: [...currentCufs, ...missingCufs] })
        }

        const activeBot = state.bots.find(b => b.id === state.activeBotId) || state.bots.find(b => b.status === 'active') || state.bots[0]
        if (activeBot && activeBot.settings) {
          fetch('/api/webhooks/meta?action=configure', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              action: 'configure',
              botId: activeBot.id,
              settings: activeBot.settings
            })
          }).then(res => res.json()).then(data => {
            console.log('Server settings init sync response:', data)
          }).catch(err => {
            console.error('Error syncing settings to server on init:', err)
          })
        }

        startSupabaseSyncLoop(get)
        startSupabaseRealtimeSync(get)

        if (hasLoadedDb) return

        if (state.bots.length > 0) {
          if (!state.activeBotId) {
            const defaultBot = state.bots.find(b => b.status === 'active') || state.bots[0]
            if (defaultBot) {
              set({ activeBotId: defaultBot.id })
              writeTabActiveBotId(defaultBot.id)
            }
          }
          return
        }
        const initialChannels: Channel[] = [
          { id: 'ch-wa', type: 'whatsapp', name: 'WhatsApp Cloud API' },
          { id: 'ch-web', type: 'webchat', name: 'Webchat Widget' },
          { id: 'ch-ig', type: 'instagram', name: 'Instagram DM' },
          { id: 'ch-messenger', type: 'facebook', name: 'Messenger' },
          { id: 'ch-telegram', type: 'telegram', name: 'Telegram Bot' },
          { id: 'ch-email', type: 'email', name: 'Email' }
        ];

        try {
          const { supabase } = await import('@/lib/supabase')
          await supabase.from('bots').insert({
            id: initialDefaultBot.id,
            name: initialDefaultBot.name,
            status: initialDefaultBot.status,
            settings: initialDefaultBot.settings
          })

          const metadataNode = {
            id: '__metadata__',
            type: 'metadata',
            data: {
              name: initialDefaultFlow.name,
              startNodeId: initialDefaultFlow.startNodeId || ''
            }
          }
          await supabase.from('flows').insert({
            id: initialDefaultFlow.id,
            bot_id: initialDefaultFlow.bot_id,
            nodes: [...initialDefaultFlow.nodes, metadataNode],
            edges: initialDefaultFlow.edges
          })
        } catch (err: any) {
          console.error('Error saving initial default bot/flow to Supabase:', err.message)
        }

        set({
          bots: [initialDefaultBot],
          flows: { [defaultFlowId]: initialDefaultFlow },
          activeBotId: defaultBotId,
          botsLoadedFromDb: true,
          activeFlowId: defaultFlowId,
          channels: initialChannels,
          contacts: [defaultSimContact],
          conversations: [defaultSimConversation],
          messages: [],
          broadcasts: [],
          cufs: defaultCufsList,
          aiTriggers: []
        })
      },

      syncBotsAndFlowsToSupabase: () => {
        if (isDemoMode()) return Promise.resolve()

        if (syncBotsAndFlowsInFlight) {
          syncBotsAndFlowsRerunRequested = true
          return syncBotsAndFlowsInFlight
        }
        const run = async (): Promise<void> => {
          do {
            syncBotsAndFlowsRerunRequested = false
            await runSyncBotsAndFlowsToSupabase()
          } while (syncBotsAndFlowsRerunRequested)
        }
        const runSyncBotsAndFlowsToSupabase = async (): Promise<void> => {
        try {
          const { supabase } = await import('@/lib/supabase')
          const state = get()

          for (const bot of state.bots || []) {

            const botTriggers = (state.aiTriggers || []).filter(t => {
              if (t.bot_id) return t.bot_id === bot.id
              const targetFlow = state.flows[t.targetNodeId]
              if (targetFlow) {
                return targetFlow.bot_id === bot.id
              }
              return t.targetNodeId === bot.id
            })
            const syncedSettings = {
              ...(bot.settings || {}),
              aiTriggers: botTriggers
            }

            const dbBot = {
              id: bot.id,
              name: bot.name,
              status: bot.status,
              settings: syncedSettings
            }

            if (!bot.updated_at) {
              const { data: upserted } = await supabase.from('bots').upsert(dbBot, { onConflict: 'id' }).select('updated_at').single()
              if (upserted) {
                rememberBotBaseline({ ...dbBot })
                set(s => ({ bots: s.bots.map(b => b.id === bot.id ? { ...b, updated_at: upserted.updated_at } : b) }))
              }
              continue
            }

            const baseline = botServerBaseline.get(bot.id)
            if (!baseline) {

              continue
            }
            const dirtyKeys = changedSettingKeys(syncedSettings, baseline.settings)
            const nameChanged = bot.name !== baseline.name
            const statusChanged = bot.status !== baseline.status
            if (dirtyKeys.length === 0 && !nameChanged && !statusChanged) continue

            let saved = false
            for (let attempt = 0; attempt < 3 && !saved; attempt++) {
              const { data: fresh, error: freshErr } = await supabase
                .from('bots')
                .select('settings, name, status, updated_at')
                .eq('id', bot.id)
                .maybeSingle()
              if (freshErr) throw freshErr
              if (!fresh) break
              const nextSettings: Record<string, any> = { ...(fresh.settings || {}) }
              for (const key of dirtyKeys) {
                if (syncedSettings[key] === undefined) delete nextSettings[key]
                else nextSettings[key] = syncedSettings[key]
              }
              const patch: Record<string, any> = { settings: nextSettings }
              if (nameChanged) patch.name = bot.name
              if (statusChanged) patch.status = bot.status
              const { data: updatedRows, error: updErr } = await supabase
                .from('bots')
                .update(patch)
                .eq('id', bot.id)
                .eq('updated_at', fresh.updated_at)
                .select('settings, name, status, updated_at')
              if (updErr) throw updErr
              if (!updatedRows || updatedRows.length === 0) continue
              saved = true
              const row = updatedRows[0]

              set(s => mergeServerBotIntoState(s, bot.id, row, syncedSettings, bot.name, bot.status))
            }
            if (!saved) console.warn(`[sync] No se pudo guardar el bot "${bot.name}" (cambió en el servidor varias veces seguidas); se reintentará en el siguiente guardado.`)
          }

          for (const flowId of Object.keys(state.flows || {})) {
            const flow = state.flows[flowId]
            if (!flow) continue

            const metadataNode = {
              id: '__metadata__',
              type: 'metadata',
              data: {
                name: flow.name,
                startNodeId: flow.startNodeId || '',
                folderId: flow.folderId || ''
              }
            }

            const cleanNodes = (flow.nodes || []).filter((n: any) => n.id !== '__metadata__')
            const nodesWithMetadata = [...cleanNodes, metadataNode]

            const dbFlow = {
              id: flow.id,
              bot_id: flow.bot_id,
              nodes: nodesWithMetadata,
              edges: flow.edges || []
            }

            if (flow.updated_at) {
              const { data: updatedRows, error: updErr } = await supabase
                .from('flows')
                .update(dbFlow)
                .eq('id', flow.id)
                .eq('updated_at', flow.updated_at)
                .select('updated_at')
              if (updErr) throw updErr
              if (!updatedRows || updatedRows.length === 0) {
                console.warn(`[sync] Flujo "${flow.name}" cambió en el servidor desde que se cargó — se omitió este guardado para no pisar el cambio más reciente.`)
                const { data: freshFlow } = await supabase.from('flows').select('*').eq('id', flow.id).single()
                if (freshFlow) {
                  const nodesArray = Array.isArray(freshFlow.nodes) ? freshFlow.nodes : []
                  const metaNode = nodesArray.find((n: any) => n.id === '__metadata__')
                  set(s => ({
                    flows: {
                      ...s.flows,
                      [flow.id]: {
                        ...s.flows[flow.id],
                        nodes: nodesArray.filter((n: any) => n.id !== '__metadata__'),
                        edges: Array.isArray(freshFlow.edges) ? freshFlow.edges : [],
                        name: metaNode?.data?.name || s.flows[flow.id]?.name,
                        startNodeId: metaNode?.data?.startNodeId || undefined,
                        folderId: metaNode?.data?.folderId || undefined,
                        updated_at: freshFlow.updated_at
                      }
                    }
                  }))
                }
                continue
              }
              set(s => ({ flows: { ...s.flows, [flow.id]: { ...s.flows[flow.id], updated_at: updatedRows[0].updated_at } } }))
            } else {
              const { data: upserted } = await supabase.from('flows').upsert(dbFlow, { onConflict: 'id' }).select('updated_at').single()
              if (upserted) set(s => ({ flows: { ...s.flows, [flow.id]: { ...s.flows[flow.id], updated_at: upserted.updated_at } } }))
            }
          }
        } catch (err: any) {
          console.error('Error syncing bots/flows to Supabase:', err.message)
        }
        }
        syncBotsAndFlowsInFlight = run().finally(() => { syncBotsAndFlowsInFlight = null })
        return syncBotsAndFlowsInFlight
      },
      createBot: (name, useCase) => {
        const id = uuidv4()

        const existingBot = (get().bots || [])[0]
        const inheritedGlobalSettings: Record<string, any> = {}
        if (existingBot?.settings) {
          GLOBAL_ONLY_SETTINGS_KEYS.forEach(key => {
            const value = (existingBot.settings as any)[key]
            if (value !== undefined) inheritedGlobalSettings[key] = value
          })
        }
        const newBot: Bot = {
          id,
          name,
          status: 'active',

          settings: {
            ...inheritedGlobalSettings,
            admins: [{ id: 'adm-1', name: 'Administrador Principal', email: get().currentUserEmail || '', userId: get().currentUserId || undefined, role: 'Owner' }],
            ...(useCase ? { useCase } : {})
          },
          is_active: true,
          inbox_integration: true,
          modified_at: new Date().toISOString().split('T')[0]
        }
        const flowId = uuidv4()
        const defaultFlow = {
          id: flowId,
          bot_id: id,
          name: 'Flujo Principal de Bienvenida',
          nodes: createDefaultFlow().nodes,
          edges: createDefaultFlow().edges,
          startNodeId: createDefaultFlow().startNodeId,
          is_active: true,
          inbox_integration: true,
          modified_at: new Date().toISOString().split('T')[0]
        }

        set((state) => ({
          bots: [...(state.bots || []), newBot],
          flows: { ...(state.flows || {}), [flowId]: defaultFlow }
        }))

        setTimeout(() => {
          get().syncBotsAndFlowsToSupabase()
        }, 100)

        return id
      },

      deleteBot: (id) => {
        set((state) => {
          const newBots = (state.bots || []).filter(b => b.id !== id)
          const newFlows = { ...(state.flows || {}) }
          Object.keys(newFlows).forEach(k => {
            if (newFlows[k].bot_id === id) {
              delete newFlows[k]
            }
          })
          return { bots: newBots, flows: newFlows }
        })

        if (isDemoMode()) return

        import('@/lib/supabase').then(({ supabase }) => {
          supabase.from('bots').delete().eq('id', id).then(({ error }) => {
            if (error) console.error('Error deleting bot from Supabase:', error)
          })
        }).catch(console.error)
      },

      updateBotSettings: async (id, settings) => {
        let success = true

        const currentBot = get().bots.find(b => b.id === id)
        const mergedSettings = { ...(currentBot?.settings || {}), ...settings }

        if (!isDemoMode()) {
          const toggleChanges = diffBooleanToggles(currentBot?.settings || {}, mergedSettings)
          if (toggleChanges.length > 0) {
            fetch(`/api/bots/${id}/activity-log`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ changes: toggleChanges })
            }).catch(() => {})
          }
        }

        set((state) => {
          const newBots = (state.bots || []).map(b => b.id === id ? { ...b, settings: mergedSettings } : b)
          return { bots: newBots }
        })

        if (!isDemoMode()) {

          setTimeout(() => {
            get().syncBotsAndFlowsToSupabase()
          }, 100)
        }

        if (mergedSettings) {
          try {
            const res = await fetch('/api/webhooks/meta?action=configure', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                action: 'configure',
                botId: id,
                settings: mergedSettings
              })
            })
            if (!res.ok) {
              success = false
              console.error('Server settings sync failed with status:', res.status)
            } else {
              const data = await res.json()
              console.log('Server settings sync response:', data)
              if (data.error) success = false
            }
          } catch (err) {
            success = false
            console.error('Error syncing settings to server:', err)
          }
        }
        return success
      },

      createFlow: (name, botId) => {
        const flowId = uuidv4()
        const defaultFlow = {
          id: flowId,
          bot_id: botId,
          name,
          nodes: createDefaultFlow().nodes,
          edges: createDefaultFlow().edges,
          startNodeId: createDefaultFlow().startNodeId,
          is_active: true,
          inbox_integration: true,
          modified_at: new Date().toISOString().split('T')[0]
        }

        set((state) => ({
          flows: { ...(state.flows || {}), [flowId]: defaultFlow }
        }))

        setTimeout(() => {
          get().syncBotsAndFlowsToSupabase()
        }, 100)

        return flowId
      },

      duplicateFlow: (flowId) => {
        const source = get().flows[flowId]
        if (!source) return ''
        const newFlowId = uuidv4()

        const duplicated: Flow = {
          ...structuredClone(source),
          id: newFlowId,
          name: `${source.name} (copia)`,
          modified_at: new Date().toISOString().split('T')[0]
        }

        set((state) => ({
          flows: { ...(state.flows || {}), [newFlowId]: duplicated }
        }))

        setTimeout(() => {
          get().syncBotsAndFlowsToSupabase()
        }, 100)

        return newFlowId
      },

      deleteFlow: (flowId) => {
        set((state) => {
          const newFlows = { ...(state.flows || {}) }
          delete newFlows[flowId]
          return { flows: newFlows }
        })

        if (isDemoMode()) return

        import('@/lib/supabase').then(({ supabase }) => {
          supabase.from('flows').delete().eq('id', flowId).then(({ error }) => {
            if (error) console.error('Error deleting flow from Supabase:', error)
          })
        }).catch(console.error)
      },

      toggleFlowActive: (flowId) => {
        set((state) => {
          const flow = state.flows && state.flows[flowId]
          if (!flow) return {}
          return {
            flows: {
              ...(state.flows || {}),
              [flowId]: { ...flow, is_active: !flow.is_active }
            }
          }
        })

        setTimeout(() => {
          get().syncBotsAndFlowsToSupabase()
        }, 100)
      },

      toggleFlowInbox: (flowId) => {
        set((state) => {
          const flow = state.flows && state.flows[flowId]
          if (!flow) return {}
          return {
            flows: {
              ...(state.flows || {}),
              [flowId]: { ...flow, inbox_integration: !flow.inbox_integration }
            }
          }
        })

        setTimeout(() => {
          get().syncBotsAndFlowsToSupabase()
        }, 100)
      },

      renameFlow: (flowId, name) => {
        set((state) => {
          const flow = state.flows && state.flows[flowId]
          if (!flow) return {}
          return {
            flows: {
              ...(state.flows || {}),
              [flowId]: { ...flow, name: name.trim() }
            }
          }
        })

        setTimeout(() => {
          get().syncBotsAndFlowsToSupabase()
        }, 100)
      },

      setFlowFolder: (flowId, folderId) => {
        set((state) => {
          const flow = state.flows && state.flows[flowId]
          if (!flow) return {}
          return {
            flows: {
              ...(state.flows || {}),
              [flowId]: { ...flow, folderId: folderId || undefined }
            }
          }
        })

        setTimeout(() => {
          get().syncBotsAndFlowsToSupabase()
        }, 100)
      },

      setActiveBot: (botId) => {
        set({ activeBotId: botId })
        writeTabActiveBotId(botId)
        get().ensureSimIdentity(botId)
      },

      ensureSimIdentity: (botId) => {
        if (!botId) return
        const state = get()
        const { contactId, conversationId } = getSimIdentity(botId, state.currentUserId)
        const hasContact = state.contacts.some(c => c.id === contactId)
        const hasConv = state.conversations.some(c => c.id === conversationId)
        if (hasContact && hasConv) {

          if (!isDemoMode()) {
            import('@/lib/supabase').then(({ supabase }) => {
              supabase.from('conversations').update({ channel_id: null }).eq('id', conversationId).not('channel_id', 'is', null).then(() => {})
            })
          }
          return
        }

        const newContact: Contact = {
          ...defaultSimContact,
          id: contactId,
          bot_id: botId,
          created_at: new Date().toISOString()
        }
        const newConv: Conversation = {
          ...defaultSimConversation,
          id: conversationId,
          contact_id: contactId,
          bot_id: botId,
          created_at: new Date().toISOString()
        }

        set((s) => ({
          contacts: hasContact ? s.contacts : [...s.contacts, newContact],
          conversations: hasConv ? s.conversations : [...s.conversations, newConv]
        }))

        if (isDemoMode()) return

        const syncPromise = (async () => {
          try {
            const { supabase } = await import('@/lib/supabase')
            if (!hasContact) {
              await supabase.from('contacts').upsert({
                id: contactId,
                first_name: newContact.first_name,
                last_name: newContact.last_name,
                whatsapp_id: newContact.whatsapp_id,
                email: newContact.email,
                tags: newContact.tags,
                variables: newContact.variables,
                bot_id: botId,
                created_at: newContact.created_at
              }, { onConflict: 'id' })
            }
            if (!hasConv) {
              await supabase.from('conversations').upsert({
                id: conversationId,
                contact_id: contactId,

                channel_id: null,
                status: newConv.status,
                last_message_preview: newConv.last_message_preview,
                last_message_at: newConv.last_message_at,
                bot_id: botId,
                created_at: newConv.created_at
              }, { onConflict: 'id' })
            }
          } catch (err) {
            console.error('Error syncing sim identity to Supabase:', err)
          } finally {
            simSyncPromises.delete(conversationId)
          }
        })()
        simSyncPromises.set(conversationId, syncPromise)
      },

      setActiveFlow: (flowId) => {
        const state = get()
        let botFlow = (state.flows && state.flows[flowId])
        if (!botFlow) return

        const startNode = (botFlow.nodes || []).find(n => n.type === 'startNode')
        if (startNode) {
          const legacyStartId = startNode.id
          const outgoingEdge = (botFlow.edges || []).find(e => e.source === legacyStartId)
          const newStartNodeId = outgoingEdge ? outgoingEdge.target : ((botFlow.nodes || []).find(n => n.id !== legacyStartId)?.id || '')

          const migratedNodes = (botFlow.nodes || []).filter(n => n.id !== legacyStartId)
          const migratedEdges = (botFlow.edges || []).filter(e => e.source !== legacyStartId && e.target !== legacyStartId)

          botFlow = {
            ...botFlow,
            nodes: migratedNodes,
            edges: migratedEdges,
            startNodeId: botFlow.startNodeId || newStartNodeId
          }

          set((state) => ({
            flows: {
              ...(state.flows || {}),
              [flowId]: botFlow
            }
          }))
        }

        set({
          activeFlowId: flowId,
          nodes: botFlow.nodes || [],
          edges: botFlow.edges || []
        })
      },

      saveActiveFlow: () => {
        const { activeFlowId, nodes, edges } = get()
        if (!activeFlowId) return

        set((state) => {
          const currentFlow = (state.flows && state.flows[activeFlowId])
          if (!currentFlow) return {}

          const updatedFlow = {
            ...currentFlow,
            nodes,
            edges,
            modified_at: new Date().toISOString().split('T')[0]
          }

          const activeBot = state.bots.find(b => b.id === state.activeBotId) || state.bots[0]
          if (activeBot && activeBot.settings?.fallbackFlow === activeFlowId) {
            const extractedPrompt = (() => {

              const aiNode = nodes.find(n => n.type === 'aiNode')
              if (aiNode && aiNode.data?.prompt) return aiNode.data.prompt

              const actionsNode = nodes.find(n => n.type === 'actionsNode')
              if (actionsNode && actionsNode.data?.actions) {
                const aiAction = actionsNode.data.actions.find((a: any) => a.type === 'openai' || a.type === 'gemini' || a.type === 'deepseek')
                if (aiAction && aiAction.prompt) return aiAction.prompt
              }

              const messageNode = nodes.find(n => n.type === 'messageNode')
              if (messageNode && messageNode.data?.message) {
                return `Actúa según el siguiente mensaje de bienvenida: "${messageNode.data.message}"`
              }
              return null
            })()

            if (extractedPrompt) {
              const updatedSettings = {
                ...activeBot.settings,
                aiSystemPrompt: extractedPrompt
              }

              setTimeout(() => {
                get().updateBotSettings(activeBot.id, updatedSettings)
              }, 50)

              return {
                flows: {
                  ...(state.flows || {}),
                  [activeFlowId]: updatedFlow
                },
                bots: state.bots.map(b => b.id === activeBot.id ? { ...b, settings: updatedSettings } : b)
              }
            }
          }

          return {
            flows: {
              ...(state.flows || {}),
              [activeFlowId]: updatedFlow
            }
          }
        })

        setTimeout(() => {
          get().syncBotsAndFlowsToSupabase()
        }, 100)
      },
      onNodesChange: (changes) => {
        set((state) => ({
          nodes: applyNodeChanges(changes, state.nodes)
        }))
      },

      onEdgesChange: (changes) => {
        set((state) => ({
          edges: applyEdgeChanges(changes, state.edges)
        }))
      },

      onConnect: (connection) => {
        set((state) => {

          const filteredEdges = (state.edges || []).filter(
            (edge) => !(edge.source === connection.source && edge.sourceHandle === connection.sourceHandle)
          )
          return {
            edges: addEdge(connection, filteredEdges)
          }
        })
      },

      addNode: (type, position) => {
        const id = 'node-' + uuidv4().substring(0, 8)
        let nodeName = 'Nodo'
        let initialData: Record<string, any> = {}

        if (type === 'messageNode') {
          nodeName = 'Mensaje de Texto'
          initialData = {
            nodeName,
            message: 'Hola, este es un nuevo mensaje.',
            quickReplies: []
          }
        } else if (type === 'inputNode') {
          nodeName = 'Captura de Datos'
          initialData = {
            nodeName,
            variable: '',
            placeholder: 'Escribe aquí...'
          }
        } else if (type === 'conditionNode') {
          nodeName = 'Condición'
          initialData = {
            nodeName,
            variable: '',
            condition: 'igual a',
            value: ''
          }
        } else if (type === 'aiNode') {
          nodeName = 'Inteligencia Artificial'
          initialData = {
            nodeName,
            prompt: 'Responde la consulta del usuario de manera servicial.'
          }
        } else if (type === 'actionNode') {
          nodeName = 'Acción'
          initialData = {
            nodeName,
            actions: []
          }
        } else {
          nodeName = type
          initialData = {
            nodeName,
            message: ''
          }
        }

        const newNode: Node = {
          id,
          type,
          position,
          data: initialData
        }

        set((state) => ({
          nodes: [...state.nodes, newNode]
        }))
      },

      deleteNode: (id) => {
        set((state) => ({
          nodes: state.nodes.filter(n => n.id !== id),
          edges: state.edges.filter(e => e.source !== id && e.target !== id)
        }))
      },

      updateNodeData: (id, data) => {
        set((state) => ({
          nodes: state.nodes.map(n => n.id === id ? { ...n, data: { ...n.data, ...data } } : n)
        }))
      },

      setStartNodeId: (flowId, nodeId) => {
        set((state) => {
          const currentFlow = state.flows[flowId]
          if (!currentFlow) return {}
          return {
            flows: {
              ...state.flows,
              [flowId]: {
                ...currentFlow,
                startNodeId: nodeId
              }
            }
          }
        })
      },duplicateNode: (nodeId) => {
        const state = get()
        const nodeToCopy = state.nodes.find(n => n.id === nodeId)
        if (!nodeToCopy) return

        const newId = `node-${uuidv4().substring(0, 8)}`
        const newNode: Node = {
          ...nodeToCopy,
          id: newId,
          position: {
            x: nodeToCopy.position.x + 40,
            y: nodeToCopy.position.y + 40
          },
          data: {
            ...nodeToCopy.data
          }
        }

        set((state) => ({
          nodes: [...state.nodes, newNode]
        }))

        setTimeout(() => {
          get().saveActiveFlow()
        }, 100)
      },

      changeConversationStatus: async (conversationId, status) => {
        const prevStatus = get().conversations.find(c => c.id === conversationId)?.status
        const prevIsBot = prevStatus === 'bot'
        const nextIsBot = status === 'bot'

        set((state) => ({
          conversations: state.conversations.map(c => c.id === conversationId ? { ...c, status } : c)
        }))

        if (prevStatus && prevIsBot !== nextIsBot) {
          get().addInternalNote(conversationId, nextIsBot
            ? '🤖 [Transferido]: Conversación asignada al bot.'
            : '⏸️ [Bot Pausado] Conversación en espera de agente.')
        }

        if (isDemoMode()) return

        try {
          const { supabase } = await import('@/lib/supabase')
          const { error } = await supabase
            .from('conversations')
            .update({ status })
            .eq('id', conversationId)
          if (error) {
            console.error('Error updating conversation status in Supabase:', error)
          }
        } catch (e) {
          console.error('Exception updating conversation status in Supabase:', e)
        }
      },

      assignConversation: async (conversationId, adminIds) => {
        const cleanIds = Array.isArray(adminIds) ? adminIds.filter(Boolean) : []
        set((state) => ({
          conversations: state.conversations.map(c => c.id === conversationId ? { ...c, assigned_admin_ids: cleanIds } : c)
        }))

        if (isDemoMode()) return

        try {
          const { supabase } = await import('@/lib/supabase')
          const { error } = await supabase
            .from('conversations')
            .update({ assigned_admin_ids: cleanIds })
            .eq('id', conversationId)
          if (error) {
            console.error('Error updating conversation assignment in Supabase:', error)
          }
        } catch (e) {
          console.error('Exception updating conversation assignment in Supabase:', e)
        }
      },

      updateContactVariables: async (contactId, key, value) => {
        set((state) => ({
          contacts: state.contacts.map(c => {
            if (c.id === contactId) {
              const updatedVars = { ...c.variables, [key]: value }
              return {
                ...c,
                variables: updatedVars,
                email: key === 'email' ? value : c.email,
                whatsapp_id: key === 'whatsapp_id' ? value : c.whatsapp_id,
                first_name: key === 'first_name' ? value : c.first_name
              }
            }
            return c
          })
        }))

        if (isDemoMode()) return

        try {
          const { supabase } = await import('@/lib/supabase')
          const contact = get().contacts.find(c => c.id === contactId)
          if (contact) {
            const updateObj: any = { variables: contact.variables }
            if (key === 'email') updateObj.email = value
            if (key === 'whatsapp_id') updateObj.whatsapp_id = value
            if (key === 'first_name') updateObj.first_name = value

            const { error } = await supabase
              .from('contacts')
              .update(updateObj)
              .eq('id', contactId)
            if (error) {
              console.error('Error updating contact variables in Supabase:', error)
            }
          }
        } catch (e) {
          console.error('Exception updating contact variables in Supabase:', e)
        }
      },

      updateContactTags: async (contactId, tags) => {
        const prevContact = get().contacts.find(c => c.id === contactId)
        const addedTags = tags.filter(t => !(prevContact?.tags || []).includes(t))

        set((state) => ({
          contacts: state.contacts.map(c => c.id === contactId ? { ...c, tags } : c)
        }))

        if (isDemoMode()) return

        try {
          const { supabase } = await import('@/lib/supabase')
          const { error } = await supabase
            .from('contacts')
            .update({ tags })
            .eq('id', contactId)
          if (error) {
            console.error('Error updating contact tags in Supabase:', error)
          }

          if (addedTags.length > 0) {
            const botId = prevContact?.bot_id || get().activeBotId
            const { enrollContactForAddedTags } = await import('@/lib/sequences')
            await enrollContactForAddedTags(supabase, botId, contactId, addedTags)
          }
        } catch (e) {
          console.error('Exception updating contact tags in Supabase:', e)
        }
      },

      renameTag: async (botId, oldNameRaw, newNameRaw) => {
        const oldName = oldNameRaw.trim()
        const newName = newNameRaw.trim()
        if (!oldName || !newName || oldName === newName) return

        const state0 = get()
        const inBotScope = (rowBotId: string | null | undefined) => !rowBotId || rowBotId === botId

        const affectedContacts = state0.contacts.filter(c =>
          inBotScope(c.bot_id) && (c.tags || []).includes(oldName)
        )

        const renameInActions = (actions: any[]) => {
          let changed = false
          const next = actions.map((a: any) => {
            if ((a.type === 'addTag' || a.type === 'removeTag') && a.value === oldName) {
              changed = true
              return { ...a, value: newName }
            }
            return a
          })
          return changed ? next : actions
        }

        const renameInButtons = (buttons: any[]) => {
          let changed = false
          const next = buttons.map((btn: any) => {
            if ((btn.runActionType === 'addTag' || btn.runActionType === 'removeTag') && btn.runActionValue === oldName) {
              changed = true
              return { ...btn, runActionValue: newName }
            }
            return btn
          })
          return changed ? next : buttons
        }

        const renameNode = (node: any) => {
          let data = node.data
          let changed = false

          if (node.type === 'actionsNode' && Array.isArray(data?.actions)) {
            const actions = renameInActions(data.actions)
            if (actions !== data.actions) { data = { ...data, actions }; changed = true }
          }

          if (Array.isArray(data?.buttons)) {
            const buttons = renameInButtons(data.buttons)
            if (buttons !== data.buttons) { data = { ...data, buttons }; changed = true }
          }

          if (node.type === 'conditionNode') {
            if (Array.isArray(data?.branches)) {
              let branchesChanged = false
              const branches = data.branches.map((b: any) => {
                if (!Array.isArray(b.conditions)) return b
                let condChanged = false
                const conditions = b.conditions.map((c: any) => {
                  if (c.variable === 'Etiquetas' && c.value === oldName) {
                    condChanged = true
                    return { ...c, value: newName }
                  }
                  return c
                })
                if (!condChanged) return b
                branchesChanged = true
                return { ...b, conditions }
              })
              if (branchesChanged) { data = { ...data, branches }; changed = true }
            } else if (data?.variable === 'Etiquetas' && data?.value === oldName) {

              data = { ...data, value: newName }
              changed = true
            }
          }

          return changed ? { ...node, data } : node
        }

        const renamedFlows: Record<string, any> = {}
        for (const flow of Object.values(state0.flows || {})) {
          if (flow.bot_id !== botId || !Array.isArray(flow.nodes)) continue
          let flowChanged = false
          const nodes = flow.nodes.map((n: any) => {
            const renamed = renameNode(n)
            if (renamed !== n) flowChanged = true
            return renamed
          })
          if (flowChanged) renamedFlows[flow.id] = { ...flow, nodes }
        }

        const affectedSequences = (state0.sequences || []).filter(s =>
          s.bot_id === botId && s.trigger_type === 'tag' && s.trigger_tag === oldName
        )

        set((state) => ({
          contacts: state.contacts.map(c => {
            if (!inBotScope(c.bot_id) || !(c.tags || []).includes(oldName)) return c
            return { ...c, tags: Array.from(new Set((c.tags || []).map(t => t === oldName ? newName : t))) }
          }),
          flows: { ...state.flows, ...renamedFlows },
          sequences: state.sequences.map(s =>
            (s.bot_id === botId && s.trigger_type === 'tag' && s.trigger_tag === oldName)
              ? { ...s, trigger_tag: newName }
              : s
          )
        }))

        if (isDemoMode()) return

        try {
          const { supabase } = await import('@/lib/supabase')

          await Promise.all(affectedContacts.map(c => {
            const newTags = Array.from(new Set((c.tags || []).map(t => t === oldName ? newName : t)))
            return supabase.from('contacts').update({ tags: newTags }).eq('id', c.id)
          }))

          await Promise.all(Object.values(renamedFlows).map((flow: any) => {
            const cleanNodes = (flow.nodes || []).filter((n: any) => n.id !== '__metadata__')
            const metadataNode = {
              id: '__metadata__',
              type: 'metadata',
              data: { name: flow.name, startNodeId: flow.startNodeId || '', folderId: flow.folderId || '' }
            }
            return supabase.from('flows').upsert(
              { id: flow.id, bot_id: flow.bot_id, nodes: [...cleanNodes, metadataNode], edges: flow.edges || [] },
              { onConflict: 'id' }
            )
          }))

          await Promise.all(affectedSequences.map(s =>
            supabase.from('message_sequences').update({ trigger_tag: newName }).eq('id', s.id)
          ))
        } catch (e) {
          console.error('Exception renaming tag in Supabase:', e)
        }
      },

      toggleBotActive: (id) => {

        get().toggleFlowActive(id)
      },

      toggleBotInbox: (id) => {

        get().toggleFlowInbox(id)
      },deleteContactVariable: (contactId, key) => {
        set((state) => ({
          contacts: state.contacts.map(c => {
            if (c.id === contactId) {
              const nextVars = { ...c.variables }
              delete nextVars[key]
              return { ...c, variables: nextVars }
            }
            return c
          })
        }))
      },
      sendMessage: (conversationId, sender, content, attachments, mediaUrl, mediaType, buttons, deliveryOptions) => {
        const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(conversationId)
        const id = isUUID ? uuidv4() : 'msg-' + uuidv4().substring(0, 8)

        let finalAttachments: Attachment[] = attachments && attachments.length > 0 ? attachments : []
        let isMedia = false
        let mediaText = content

        try {
          const parsed = JSON.parse(content)
          if (parsed && parsed._isMedia) {
            isMedia = true
            mediaText = parsed.text || ''
            if (parsed.attachments && Array.isArray(parsed.attachments)) {
              finalAttachments = parsed.attachments
            } else if (parsed.mediaUrl && parsed.mediaType) {
              finalAttachments = [{ url: parsed.mediaUrl, type: parsed.mediaType, name: parsed.name }]
            }
          }
        } catch (e) {}

        if (!isMedia && (finalAttachments.length > 0 || (mediaUrl && mediaType))) {
          isMedia = true
          mediaText = content
          if (finalAttachments.length === 0 && mediaUrl && mediaType) {
            finalAttachments = [{ url: mediaUrl, type: mediaType as any }]
          }
        }

        let finalContent = content
        if (isMedia) {
          finalContent = JSON.stringify({
            _isMedia: true,
            attachments: finalAttachments,
            text: mediaText
          })
        }

        let preview = finalContent
        if (isMedia) {
          const counts = finalAttachments.reduce((acc, att) => {
            acc[att.type] = (acc[att.type] || 0) + 1
            return acc
          }, {} as Record<string, number>)

          const parts: string[] = []
          if (counts.image) parts.push(`📷 ${counts.image} Foto${counts.image > 1 ? 's' : ''}`)
          if (counts.video) parts.push(`🎥 ${counts.video} Video${counts.video > 1 ? 's' : ''}`)
          if (counts.audio) parts.push(`🎵 ${counts.audio} Audio${counts.audio > 1 ? 's' : ''}`)
          if (counts.document) parts.push(`📄 ${counts.document} Archivo${counts.document > 1 ? 's' : 's'}`)

          preview = parts.length > 0 ? parts.join(', ') : 'Archivo Adjunto'
          if (mediaText) preview += `: ${mediaText}`
        }

        const finalButtons: MessageButton[] = (buttons && buttons.length > 0) ? buttons.slice(0, 3) : []

        let operatorNameForBubble: string | null = null
        if (sender === 'operator') {
          const s = get()
          const activeBot = (s.bots || []).find(b => b.id === s.activeBotId)
          const admin = ((activeBot?.settings?.admins || []) as any[]).find(a =>
            adminMatchesUser(a, { id: s.currentUserId, email: s.currentUserEmail })
          )
          operatorNameForBubble = admin?.name || s.currentUserEmail || 'Operador'
        }

        const operatorPayload = operatorNameForBubble || deliveryOptions?.whatsappTemplate || deliveryOptions?.replyTo
          ? {
              ...(operatorNameForBubble ? { operator_name: operatorNameForBubble } : {}),
              ...(deliveryOptions?.whatsappTemplate
                ? {
                    whatsapp_template: {
                      name: deliveryOptions.whatsappTemplate.name,
                      language: deliveryOptions.whatsappTemplate.language
                    },
                    delivery_status: 'sending'
                  }
                : {}),

              ...(deliveryOptions?.replyTo
                ? {
                    reply_to: {
                      message_id: deliveryOptions.replyTo.messageId,
                      sender: deliveryOptions.replyTo.sender,
                      preview: deliveryOptions.replyTo.preview,
                      ...(deliveryOptions.replyTo.attachmentUrl ? { attachment_url: deliveryOptions.replyTo.attachmentUrl } : {})
                    }
                  }
                : {})
            }
          : null

        const newMessage: Message = {
          id,
          conversation_id: conversationId,
          sender,
          content: finalContent,
          attachments: finalAttachments,
          buttons: finalButtons.length > 0 ? finalButtons : undefined,
          media_url: finalAttachments[0]?.url,
          media_type: finalAttachments[0]?.type,
          payload: operatorPayload,
          created_at: new Date().toISOString()
        }

        set((state) => ({
          messages: [...state.messages, newMessage],
          conversations: state.conversations.map(c =>
            c.id === conversationId
              ? { ...c, last_message_preview: preview, last_message_at: newMessage.created_at }
              : c
          )
        }))

        const operatorName = operatorNameForBubble

        if (isUUID) {
          import('@/lib/supabase').then(async ({ supabase }) => {

            await waitForSimSync(conversationId)

            if (sender !== 'operator') {
              supabase.from('messages').insert({
                id,
                conversation_id: conversationId,
                bot_id: get().conversations.find(c => c.id === conversationId)?.bot_id,
                sender,
                content: finalContent,
                buttons: finalButtons.length > 0 ? finalButtons : null,
                payload: operatorPayload
              }).then(({ error }) => {
                if (error) console.error('Error saving message to Supabase:', error)
              })
            }

            supabase.from('conversations').update({
              last_message_preview: preview,
              last_message_at: new Date().toISOString()
            }).eq('id', conversationId).then(({ error }) => {
              if (error) console.error('Error updating conversation in Supabase:', error)
            })
          })

          if (sender === 'operator') {
            fetch('/api/inbox/send', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',

                'X-Inbox-Delivery-Version': '2'
              },
              body: JSON.stringify({
                conversationId,
                content: finalContent,
                clientMessageId: id,
                persistMessage: true,
                ...(deliveryOptions?.whatsappTemplate
                  ? { template: deliveryOptions.whatsappTemplate }
                  : {}),
                ...(deliveryOptions?.emailSubject
                  ? { subject: deliveryOptions.emailSubject }
                  : {}),
                ...(deliveryOptions?.replyTo
                  ? { replyToMessageId: deliveryOptions.replyTo.messageId }
                  : {})
              })
            })
              .then(async res => {
                if (!res.ok) {
                  const err = await res.json().catch(() => ({}))
                  console.error('No se pudo entregar el mensaje al canal:', err?.error || res.status)
                  set(state => ({
                    messages: state.messages.map(message =>
                      message.id === id
                        ? {
                            ...message,
                            payload: {
                              ...(message.payload || {}),
                              delivery_status: 'failed',
                              delivery_error: { details: err?.error || 'Meta rechazó el envío.' }
                            }
                          }
                        : message
                    )
                  }))

                  set(state => ({
                    simulatorErrors: [
                      ...state.simulatorErrors,
                      {
                        id: uuidv4(),
                        timestamp: new Date().toISOString(),
                        nodeName: 'Bandeja de entrada',
                        actionType: 'Enviar mensaje',
                        error: err?.error || 'No se pudo entregar el mensaje al cliente.'
                      }
                    ]
                  }))
                } else {
                  const delivered = await res.json().catch(() => ({}))
                  if (delivered?.messageId) {
                    const acceptedPayload = {
                      ...(operatorPayload || {}),
                      meta_message_id: delivered.messageId,
                      delivery_status: 'accepted'
                    }
                    set(state => ({
                      messages: state.messages.map(message =>
                        message.id === id ? { ...message, payload: acceptedPayload } : message
                      )
                    }))
                  }
                }
              })
              .catch(e => console.error('Error entregando el mensaje al canal:', e))
          }
        }

        if (sender === 'contact') {
          const conv = get().conversations.find(c => c.id === conversationId)
          if (conv && conv.status === 'bot') {
            const activeBot = get().bots.find(b => b.id === get().activeBotId) || get().bots.find(b => b.status === 'active') || get().bots[0]
            const delayMs = parseResponseDelayMs(activeBot?.settings?.responseDelay)

            const existing = pendingBotReplyTimers[conversationId]
            if (existing) clearTimeout(existing.timer)
            const buffer = existing ? [...existing.buffer, finalContent] : [finalContent]

            const timer = setTimeout(() => {
              delete pendingBotReplyTimers[conversationId]
              get().triggerBotResponse(conversationId, buffer.join('\n'))
            }, delayMs)

            pendingBotReplyTimers[conversationId] = { timer, buffer }
          }
        }

        if (sender === 'bot') {
          const conv = get().conversations.find(c => c.id === conversationId)
          if (conv) {
            const contact = get().contacts.find(c => c.id === conv.contact_id)
            const activeBot = get().bots.find(b => b.id === get().activeBotId) || get().bots.find(b => b.status === 'active') || get().bots[0]
            if (contact && activeBot && activeBot.settings) {
              const recipientId = contact.whatsapp_id

              if (conv.channel_id === 'ch-wa' && recipientId) {
                let token = activeBot.settings.connectedWhatsAppToken
                let phoneId = activeBot.settings.connectedWhatsAppPhoneId

                if (!token || token.endsWith('...')) {
                  const waChannel = get().channels.find(ch => ch.type === 'whatsapp')
                  if (waChannel?.credentials) {
                    token = waChannel.credentials.connectedWhatsAppToken || token
                    phoneId = waChannel.credentials.connectedWhatsAppPhoneId || phoneId
                  }
                }

                if (token && phoneId && !token.endsWith('...')) {
                  const sendWhatsAppSequence = async () => {
                    const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

                    if (finalButtons.length > 0) {
                      const hasLinkOrCallButton = finalButtons.some(b => (b as any).action === 'url' || (b as any).action === 'call')
                      await fetch(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
                        method: 'POST',
                        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
                        body: JSON.stringify(hasLinkOrCallButton ? {
                          messaging_product: 'whatsapp',
                          recipient_type: 'individual',
                          to: recipientId.replace('+', ''),
                          type: 'text',
                          text: {
                            body: [
                              (mediaText && mediaText.trim()) || '',
                              ...finalButtons.map(b => {
                                const bb: any = b
                                if (bb.action === 'url' && bb.url) return `Enlace ${bb.label}: ${bb.url}`
                                if (bb.action === 'call' && bb.phone) return `Tel ${bb.label}: ${bb.phone}`
                                return `- ${bb.label}`
                              })
                            ].filter(Boolean).join('\n')
                          }
                        } : {
                          messaging_product: 'whatsapp',
                          recipient_type: 'individual',
                          to: recipientId.replace('+', ''),
                          type: 'interactive',
                          interactive: {
                            type: 'button',
                            body: { text: (mediaText && mediaText.trim()) || ' ' },
                            action: {
                              buttons: finalButtons.map(b => ({ type: 'reply', reply: { id: b.id, title: (b.label || '').slice(0, 20) } }))
                            }
                          }
                        })
                      }).then(res => res.json()).then(data => {
                        if (data.error) {
                          get().addSimulatorError('WhatsApp API', 'WhatsApp Cloud API', data.error.message || JSON.stringify(data.error))
                        }
                      }).catch(err => {
                        console.error('Error sending WhatsApp interactive buttons:', err)
                        get().addSimulatorError('WhatsApp API', 'WhatsApp Cloud API', err.message || String(err))
                      })
                      return
                    }

                    const hasText = mediaText && mediaText.trim().length > 0
                    const firstType = finalAttachments[0]?.type
                    const useCaption = finalAttachments.length === 1 && (firstType === 'image' || firstType === 'video')

                    if (hasText && !useCaption) {
                      console.log('Sending text block before attachments...')
                      await fetch(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
                        method: 'POST',
                        headers: {
                          'Authorization': `Bearer ${token}`,
                          'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                          messaging_product: 'whatsapp',
                          recipient_type: 'individual',
                          to: recipientId.replace('+', ''),
                          type: 'text',
                          text: { body: mediaText }
                        })
                      }).catch(e => console.error('Error sending WhatsApp text:', e))
                      await delay(500)
                    }

                    for (let i = 0; i < finalAttachments.length; i++) {
                      const att = finalAttachments[i]
                      const payload: any = {
                        messaging_product: 'whatsapp',
                        recipient_type: 'individual',
                        to: recipientId.replace('+', ''),
                        type: att.type
                      }

                      payload[att.type] = att.type === 'location'
                        ? { latitude: att.latitude, longitude: att.longitude, name: att.name, address: att.address }
                        : { link: att.url }

                      if (useCaption && hasText && (att.type === 'image' || att.type === 'video')) {
                        payload[att.type].caption = mediaText
                      }

                      console.log(`Sending attachment ${i + 1}/${finalAttachments.length} (${att.type}) to WhatsApp...`)
                      await fetch(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
                        method: 'POST',
                        headers: {
                          'Authorization': `Bearer ${token}`,
                          'Content-Type': 'application/json'
                        },
                        body: JSON.stringify(payload)
                      }).then(res => res.json()).then(data => {
                        console.log(`Attachment ${i + 1} response:`, data)
                        if (data.error) {
                          get().addSimulatorError('WhatsApp API', 'WhatsApp Cloud API', data.error.message || JSON.stringify(data.error))
                        }
                      }).catch(err => {
                        console.error(`Error sending attachment ${i + 1}:`, err)
                        get().addSimulatorError('WhatsApp API', 'WhatsApp Cloud API', err.message || String(err))
                      })

                      if (i < finalAttachments.length - 1) {
                        await delay(500)
                      }
                    }
                  }

                  sendWhatsAppSequence()
                }
              } else if (conv.channel_id === 'ch-messenger' && recipientId) {
                let token = activeBot.settings.connectedFacebookPageToken || ''
                if (!token || token.endsWith('...')) {
                  const fbChannel = get().channels.find(ch => ch.type === 'facebook')
                  if (fbChannel?.credentials) {
                    token = fbChannel.credentials.connectedFacebookPageToken || token
                  }
                }

                if (token && !token.endsWith('...')) {
                  console.log(`Sending real Messenger message to ${recipientId}...`)
                  fetch(`https://graph.facebook.com/v18.0/me/messages?access_token=${token}`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                      recipient: { id: recipientId },
                      message: { text: content }
                    })
                  }).then(res => res.json()).then(data => {
                    console.log('Real Messenger response:', data)
                    if (data.error) {
                      get().addSimulatorError('Messenger API', 'Messenger Send API', data.error.message || JSON.stringify(data.error))
                    }
                  }).catch(err => {
                    console.error('Error sending Messenger message:', err)
                    get().addSimulatorError('Messenger API', 'Messenger Send API', err.message || String(err))
                  })
                }
              }

              else if (conv.channel_id === 'ch-ig' && recipientId) {
                let token = activeBot.settings.connectedInstagramToken
                let instagramCredentials: any = activeBot.settings

                if (!token || token.endsWith('...')) {
                  const igChannel = get().channels.find(ch => ch.type === 'instagram')
                  if (igChannel?.credentials) {
                    instagramCredentials = igChannel.credentials
                    token = igChannel.credentials.connectedInstagramToken || igChannel.credentials.connectedFacebookPageToken || token
                  }
                }

                if (token && !token.endsWith('...')) {
                  console.log(`Sending real Instagram DM to ${recipientId}...`)
                  const instagramLogin = instagramCredentials.instagramAuthMode === 'instagram_login'
                  const instagramId = instagramCredentials.connectedInstagramId || instagramCredentials.connectedInstagramPageId || 'me'
                  const instagramOrigin = instagramLogin ? 'https://graph.instagram.com' : 'https://graph.facebook.com'
                  fetch(`${instagramOrigin}/v25.0/${instagramId}/messages`, {
                    method: 'POST',
                    headers: {
                      Authorization: `Bearer ${token}`,
                      'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                      recipient: { id: recipientId },
                      message: { text: content },
                      ...(!instagramLogin ? { messaging_type: 'RESPONSE' } : {})
                    })
                  }).then(res => res.json()).then(data => {
                    console.log('Real Instagram response:', data)
                    if (data.error) {
                      get().addSimulatorError('Instagram API', 'Instagram DM API', data.error.message || JSON.stringify(data.error))
                    }
                  }).catch(err => {
                    console.error('Error sending Instagram message:', err)
                    get().addSimulatorError('Instagram API', 'Instagram DM API', err.message || String(err))
                  })
                }
              }

              else if (conv.channel_id === 'ch-telegram' && recipientId) {
                let token = activeBot.settings.connectedTelegramToken || ''
                if (!token) {
                  const tgChannel = get().channels.find(ch => ch.type === 'telegram')
                  if (tgChannel?.credentials) {
                    token = tgChannel.credentials.connectedTelegramToken || token
                  }
                }

                if (token) {
                  console.log(`Sending real Telegram message to chat ${recipientId}...`)
                  fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ chat_id: recipientId, text: content })
                  }).then(res => res.json()).then(data => {
                    console.log('Real Telegram response:', data)
                    if (!data.ok) {
                      get().addSimulatorError('Telegram API', 'Telegram Bot API', data.description || JSON.stringify(data))
                    }
                  }).catch(err => {
                    console.error('Error sending Telegram message:', err)
                    get().addSimulatorError('Telegram API', 'Telegram Bot API', err.message || String(err))
                  })
                }
              }
            }
          }
        }
      },

      retryFailedMessage: (messageId) => {
        const message = get().messages.find(m => m.id === messageId)

        if (!message || (message.sender !== 'operator' && message.sender !== 'bot')) return

        set(state => ({
          messages: state.messages.map(m =>
            m.id === messageId
              ? { ...m, payload: { ...(m.payload || {}), delivery_status: 'sending', delivery_error: undefined } }
              : m
          )
        }))

        const whatsappTemplate = message.payload?.whatsapp_template

        const botAttachments = Array.isArray(message.attachments) ? message.attachments : []
        const contentToSend = botAttachments.length > 0
          ? JSON.stringify({ _isMedia: true, attachments: botAttachments, text: message.content || '' })
          : message.content

        fetch('/api/inbox/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Inbox-Delivery-Version': '2'
          },
          body: JSON.stringify({
            conversationId: message.conversation_id,
            content: contentToSend,
            clientMessageId: messageId,
            persistMessage: true,
            ...(whatsappTemplate ? { template: whatsappTemplate } : {})
          })
        })
          .then(async res => {
            if (!res.ok) {
              const err = await res.json().catch(() => ({}))
              set(state => ({
                messages: state.messages.map(m =>
                  m.id === messageId
                    ? {
                        ...m,
                        payload: {
                          ...(m.payload || {}),
                          delivery_status: 'failed',
                          delivery_error: { details: err?.error || 'Meta rechazó el envío.' }
                        }
                      }
                    : m
                )
              }))
            } else {
              const delivered = await res.json().catch(() => ({}))
              set(state => ({
                messages: state.messages.map(m =>
                  m.id === messageId
                    ? {
                        ...m,
                        payload: {
                          ...(m.payload || {}),
                          ...(delivered?.messageId ? { meta_message_id: delivered.messageId } : {}),
                          delivery_status: 'accepted',
                          delivery_error: undefined
                        }
                      }
                    : m
                )
              }))
            }
          })
          .catch(e => {
            console.error('Error reintentando el envío del mensaje:', e)
            set(state => ({
              messages: state.messages.map(m =>
                m.id === messageId
                  ? {
                      ...m,
                      payload: {
                        ...(m.payload || {}),
                        delivery_status: 'failed',
                        delivery_error: { details: 'No se pudo contactar al servidor.' }
                      }
                    }
                  : m
              )
            }))
          })
      },

      addInternalNote: async (conversationId, content) => {
        if (!content.trim()) return
        const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(conversationId)
        const id = isUUID ? uuidv4() : 'msg-' + uuidv4().substring(0, 8)
        const newMessage: Message = {
          id,
          conversation_id: conversationId,
          sender: 'bot',
          content,
          is_internal_note: true,
          created_at: new Date().toISOString()
        }
        set((state) => ({ messages: [...state.messages, newMessage] }))

        if (isDemoMode() || !isUUID) return
        try {
          const { supabase } = await import('@/lib/supabase')
          await waitForSimSync(conversationId)
          const { error } = await supabase.from('messages').insert({
            id,
            conversation_id: conversationId,
            bot_id: get().conversations.find(c => c.id === conversationId)?.bot_id,
            sender: 'bot',
            content,
            is_internal_note: true
          })
          if (error) console.error('Error saving internal note to Supabase:', error)
        } catch (e) {
          console.error('Exception saving internal note:', e)
        }
      },

      triggerBotResponse: async (conversationId, userMessage) => {
        const state = get()
        const conv = state.conversations.find(c => c.id === conversationId)
        if (!conv) return

        let contact = state.contacts.find(c => c.id === conv.contact_id)
        if (!contact) return

        let actualMessage = userMessage
        let mediaType = 'Texto'
        let mediaUrl = ''
        let hasAttachment = false

        try {
          const parsed = JSON.parse(userMessage)
          if (parsed && parsed._isMedia) {
            actualMessage = parsed.text || ''
            if (parsed.attachments && parsed.attachments[0]) {
              const att = parsed.attachments[0]
              mediaUrl = att.url || ''
              hasAttachment = true

              if (att.type === 'image') mediaType = 'Imagen'
              else if (att.type === 'video') mediaType = 'Vídeo'
              else if (att.type === 'audio') mediaType = 'Audio'
              else if (att.type === 'document') mediaType = 'Archivo'
            }
          }
        } catch (e) {}

        get().updateContactVariables(contact.id, 'tipo_ultimo_mensaje', mediaType)
        if (mediaType === 'Imagen' && mediaUrl) {
          get().updateContactVariables(contact.id, 'imagen_recibida', mediaUrl)
        }

        contact = {
          ...contact,
          variables: {
            ...contact.variables,
            tipo_ultimo_mensaje: mediaType,
            ...(mediaType === 'Imagen' && mediaUrl ? { imagen_recibida: mediaUrl } : {})
          }
        }

        userMessage = actualMessage

        const resolveTemplates = (text: string, contactObj: Contact, userMsg: string, businessTimezone: string = 'America/Mexico_City'): string => {
          if (!text) return ''
          return text.replace(/{{([^}]+)}}/g, (match, p1) => {
            const varName = p1.trim()
            const normalizedVar = varName.toLowerCase().replace(/[\s_-]/g, '')

            if (['currentusertime', 'fechaactual', 'diaactualsemana', 'horaactual'].includes(normalizedVar)) {
              const now = new Date()
              const weekday = new Intl.DateTimeFormat('es-MX', { weekday: 'long', timeZone: businessTimezone }).format(now)
              const dateLabel = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: businessTimezone }).format(now)
              const timeLabel = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: businessTimezone }).format(now)
              if (normalizedVar === 'diaactualsemana') return weekday
              if (normalizedVar === 'horaactual') return timeLabel
              return `${weekday} ${dateLabel}`
            }

            if (['ultimomensaje', 'lastinput', 'textinput', 'userinput', 'mensaje'].includes(normalizedVar)) {
              return userMsg
            }

            const contactVars = contactObj.variables || {}

            if (contactVars[varName] !== undefined) {
              return String(contactVars[varName])
            }

            const targetKey = Object.keys(contactVars).find(k => {
              const normKey = k.toLowerCase().replace(/[\s_-]/g, '')
              return normKey === normalizedVar ||
                     normKey === normalizedVar + 's' ||
                     normalizedVar === normKey + 's'
            })
            if (targetKey && contactVars[targetKey] !== undefined) {
              return String(contactVars[targetKey])
            }

            if (normalizedVar === 'firstname') return contactObj.first_name || ''
            if (normalizedVar === 'lastname') return contactObj.last_name || ''
            if (normalizedVar === 'fullname') return `${contactObj.first_name || ''} ${contactObj.last_name || ''}`.trim()
            if (normalizedVar === 'email') return contactObj.email || ''
            if (normalizedVar === 'phone') return contactObj.whatsapp_id || ''

            return ''
          })
        }

        const resolveVariableValue = (variableName: string, cObj: Contact, userMsg: string): any => {
          if (!variableName) return '';
          const norm = variableName.trim().toLowerCase();

          if (cObj.variables && cObj.variables[variableName] !== undefined) {
            return cObj.variables[variableName];
          }

          if (cObj.variables) {
            const matchedKey = Object.keys(cObj.variables).find(k => k.toLowerCase() === norm);
            if (matchedKey && cObj.variables[matchedKey] !== undefined) {
              return cObj.variables[matchedKey];
            }
          }

          switch (norm) {

            case 'idioma':
              return cObj.variables?.['idioma'] || 'Spanish';
            case 'nombre completo':
            case 'nombre_completo':
              return `${cObj.first_name || ''} ${cObj.last_name || ''}`.trim() || 'Usuario Demo';
            case 'país':
            case 'pais':
              return cObj.variables?.['pais'] || cObj.variables?.['país'] || 'México';
            case 'continente':
              return cObj.variables?.['continente'] || 'América';
            case 'género':
            case 'genero':
              return cObj.variables?.['genero'] || cObj.variables?.['género'] || 'Masculino';
            case 'suscrito al bot':
            case 'suscrito_al_bot':
              return cObj.variables?.['suscrito_al_bot'] || 'Sí';
            case 'fecha de creación del contacto':
            case 'fecha_creacion_contacto': {
              if (cObj.variables?.['contact_date']) {
                return cObj.variables['contact_date'];
              }
              const now = new Date();
              const day = String(now.getDate()).padStart(2, '0');
              const month = String(now.getMonth() + 1).padStart(2, '0');
              const year = now.getFullYear();
              const hours = String(now.getHours()).padStart(2, '0');
              const minutes = String(now.getMinutes()).padStart(2, '0');
              return `${day}/${month}/${year} ${hours}:${minutes}`;
            }
            case 'fecha de creación del contacto (hace minutos)':
            case 'fecha_creacion_contacto_minutos':
              return cObj.variables?.['contact_date_minutos'] || '5';
            case 'origen':
              return cObj.variables?.['origen'] || 'Instagram';
            case 'interactuado en las últimas 24h':
            case 'interactuado_ultimas_24h':
              return cObj.variables?.['interactuado_24h'] || 'Sí';
            case 'conversación transferida a humano':
            case 'conversacion_transferida_humano':
              return cObj.variables?.['transferida_humano'] || 'No';
            case 'seguimiento':
              return cObj.variables?.['seguimiento'] || 'No';
            case 'archivado':
              return cObj.variables?.['archivado'] || 'No';
            case 'blocked':
              return cObj.variables?.['blocked'] || 'No';
            case 'contacto existente':
            case 'contacto_existente':
              return cObj.variables?.['contacto_existente'] || 'Sí';
            case 'canal actual':
            case 'canal_actual':
              return cObj.variables?.['canal_actual'] || 'Instagram';
            case 'tiene oportunidad (abierta, ganada, perdida)':
            case 'tiene_oportunidad':
              return cObj.variables?.['tiene_oportunidad'] || 'Abierta';
            case 'tiene oportunidad abierta':
            case 'oportunidad_abierta':
              return cObj.variables?.['oportunidad_abierta'] || 'Sí';
            case 'tiene oportunidad ganada':
            case 'oportunidad_ganada':
              return cObj.variables?.['oportunidad_ganada'] || 'No';
            case 'tiene oportunidad perdida':
            case 'oportunidad_perdida':
              return cObj.variables?.['oportunidad_perdida'] || 'No';

            case 'el mensaje es una respuesta a una historia de instagram':
            case 'respuesta_historia_ig':
              return cObj.variables?.['respuesta_historia_ig'] || 'No';
            case 'sigue a la empresa en instagram':
            case 'sigue_empresa_ig':
              return cObj.variables?.['sigue_empresa_ig'] || 'Sí';
            case 'la empresa sigue al usuario en instagram':
            case 'empresa_sigue_usuario_ig':
              return cObj.variables?.['empresa_sigue_usuario_ig'] || 'No';
            case 'cuenta verificada en instagram':
            case 'cuenta_verificada_ig':
              return cObj.variables?.['cuenta_verificada_ig'] || 'No';
            case 'número de seguidores en instagram':
            case 'seguidores_ig':
              return cObj.variables?.['seguidores_ig'] || '1500';

            case 'último enviado':
            case 'ultimo_enviado':
              return cObj.variables?.['ultimo_enviado'] || '';
            case 'último entregado':
            case 'ultimo_entregado':
              return cObj.variables?.['ultimo_entregado'] || '';
            case 'última vez visto':
            case 'ultima_vez_visto':
              return cObj.variables?.['ultima_vez_visto'] || '';
            case 'última visualización (hace unos minutos)':
            case 'ultima_visualizacion_minutos':
              return cObj.variables?.['ultima_visualizacion_minutos'] || '3';
            case 'última interacción':
            case 'ultima_interaccion':
              return cObj.variables?.['ultima_interaccion'] || '';
            case 'última interacción (hace unos minutos)':
            case 'ultima_interaccion_minutos':
              return cObj.variables?.['ultima_interaccion_minutos'] || '1';
            case 'sin responder':
              return (cObj.tags || []).includes('Sin responder') ? 'Sí' : 'No';
            case 'no leído':
            case 'no leido':
              return (cObj.tags || []).includes('No leído') ? 'Sí' : 'No';
            case 'etiquetas':
              return cObj.tags || [];
            case 'flujos de whatsapp completados':
            case 'flujos_whatsapp_completados':
              return cObj.variables?.['flujos_wa_completados'] || '0';
            case 'lista de messenger':
            case 'lista_messenger':
              return cObj.variables?.['lista_messenger'] || 'Ninguna';
            case 'suscrito a la secuencia':
            case 'suscrito_secuencia':
              return cObj.variables?.['suscrito_secuencia'] || 'No';
            case 'conversación asignada':
            case 'conversacion_asignada':
              return cObj.variables?.['conversacion_asignada'] || 'No';
            case 'enlaces de punto de entrada':
            case 'enlaces_punto_entrada':
              return cObj.variables?.['enlaces_punto_entrada'] || '';
            case 'mensaje enviado':
            case 'mensaje_enviado':
              return cObj.variables?.['mensaje_enviado'] || '';
            case 'respuesta automatizada recibida':
            case 'respuesta_automatizada_recibida':
              return cObj.variables?.['respuesta_auto_recibida'] || 'Sí';
            case 'flujo enviado':
            case 'flujo_enviado':
              return cObj.variables?.['flujo_enviado'] || '';
            case 'paso enviado':
            case 'paso_enviado':
              return cObj.variables?.['paso_enviado'] || '';

            case 'último mensaje de usuario':
            case 'ultimo_mensaje_usuario':
              return userMsg;
            case 'tipo de último mensaje':
            case 'tipo_ultimo_mensaje':

              return cObj.variables?.['tipo_ultimo_mensaje'] || 'Texto';

            case 'dirección email':
            case 'direccion_email':
              return cObj.email || cObj.variables?.['email'] || '';
            case 'correo electrónico verificado':
            case 'correo_electronico_verificado':
              return cObj.variables?.['email_verificado'] || 'No';
            case 'opted in for email':
              return cObj.variables?.['opted_in_email'] || 'No';
            case 'correo electrónico enviado':
            case 'correo_electronico_enviado':
              return cObj.variables?.['email_enviado'] || 'No';
            case 'correo electrónico entregado':
            case 'correo_electronico_entregado':
              return cObj.variables?.['email_entregado'] || 'No';
            case 'correo electrónico abierto':
            case 'correo_electronico_abierto':
              return cObj.variables?.['email_abierto'] || 'No';
            case 'correo electrónico clickado':
            case 'correo_electronico_clickado':
              return cObj.variables?.['email_clickado'] || 'No';

            case 'está dentro del horario laboral':
            case 'esta_dentro_horario_laboral': {
              const now = new Date();
              const hr = now.getHours();
              const dy = now.getDay();
              return (dy >= 1 && dy <= 5 && hr >= 9 && hr < 18) ? 'Sí' : 'No';
            }
            case 'fecha actual':
            case 'fecha_actual': {
              const now = new Date();
              const year = now.getFullYear();
              const month = String(now.getMonth() + 1).padStart(2, '0');
              const day = String(now.getDate()).padStart(2, '0');
              return `${year}-${month}-${day}`;
            }
            case 'hora actual':
            case 'hora_actual': {
              const now = new Date();
              const hours = String(now.getHours()).padStart(2, '0');
              const minutes = String(now.getMinutes()).padStart(2, '0');
              return `${hours}:${minutes}`;
            }
            case 'día actual del mes':
            case 'dia_actual_mes':
              return new Date().getDate().toString();
            case 'día actual de la semana':
            case 'dia_actual_semana':
              return ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'][new Date().getDay()];
            case 'mes actual':
            case 'mes_actual':
              return ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'][new Date().getMonth()];

            default:
              return '';
          }
        }

        const parseDate = (val: any): Date | null => {
          if (!val) return null;
          const str = String(val).trim();

          const ddmmyyyyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{1,2}))?/);
          if (ddmmyyyyMatch) {
            const d = parseInt(ddmmyyyyMatch[1], 10);
            const m = parseInt(ddmmyyyyMatch[2], 10) - 1;
            const y = parseInt(ddmmyyyyMatch[3], 10);
            const h = ddmmyyyyMatch[4] ? parseInt(ddmmyyyyMatch[4], 10) : 0;
            const min = ddmmyyyyMatch[5] ? parseInt(ddmmyyyyMatch[5], 10) : 0;
            return new Date(y, m, d, h, min);
          }

          const yyyymmddMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
          if (yyyymmddMatch) {
            const y = parseInt(yyyymmddMatch[1], 10);
            const m = parseInt(yyyymmddMatch[2], 10) - 1;
            const d = parseInt(yyyymmddMatch[3], 10);
            const h = yyyymmddMatch[4] ? parseInt(yyyymmddMatch[4], 10) : 0;
            const min = yyyymmddMatch[5] ? parseInt(yyyymmddMatch[5], 10) : 0;
            const s = yyyymmddMatch[6] ? parseInt(yyyymmddMatch[6], 10) : 0;
            return new Date(y, m, d, h, min, s);
          }

          const parsed = new Date(str);
          return isNaN(parsed.getTime()) ? null : parsed;
        }

        const evaluateCondition = (varValue: any, op: string, targetVal: string): boolean => {
          const cleanTarget = (targetVal || '').trim().toLowerCase();
          const cleanOp = (op || '').trim().toLowerCase();

          if (cleanOp === 'existe' || cleanOp === 'tiene algún valor') {
            if (Array.isArray(varValue)) {
              return varValue.length > 0;
            }
            return varValue !== undefined && varValue !== null && String(varValue).trim() !== '';
          }

          if (cleanOp === 'no existe' || cleanOp === 'has no value') {
            if (Array.isArray(varValue)) {
              return varValue.length === 0;
            }
            return varValue === undefined || varValue === null || String(varValue).trim() === '';
          }

          if (Array.isArray(varValue)) {
            const strArray = varValue.map(item => String(item).trim().toLowerCase());
            if (cleanOp === 'igual a' || cleanOp === 'es') {
              return strArray.includes(cleanTarget);
            }
            if (cleanOp === 'no es') {
              return !strArray.includes(cleanTarget);
            }
            if (cleanOp === 'contiene') {
              return strArray.some(item => item.includes(cleanTarget));
            }
            if (cleanOp === 'no contiene') {
              return !strArray.some(item => item.includes(cleanTarget));
            }
            if (cleanOp === 'empieza por') {
              return strArray.some(item => item.startsWith(cleanTarget));
            }
            if (cleanOp === 'termina en') {
              return strArray.some(item => item.endsWith(cleanTarget));
            }
            return false;
          }

          const compareValues = (v1: any, v2: any): number => {
            const date1 = parseDate(v1);
            const date2 = parseDate(v2);
            if (date1 && date2) {
              const d1 = new Date(date1.getFullYear(), date1.getMonth(), date1.getDate());
              const d2 = new Date(date2.getFullYear(), date2.getMonth(), date2.getDate());
              return d1.getTime() - d2.getTime();
            }

            const timeFormat = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;
            const s1 = String(v1 || '').trim();
            const s2 = String(v2 || '').trim();
            if (timeFormat.test(s1) && timeFormat.test(s2)) {
              const [h1, m1] = s1.split(':').map(Number);
              const [h2, m2] = s2.split(':').map(Number);
              if (h1 !== h2) return h1 - h2;
              return m1 - m2;
            }

            const n1 = parseFloat(v1);
            const n2 = parseFloat(v2);
            if (!isNaN(n1) && !isNaN(n2)) {
              return n1 - n2;
            }

            return String(v1).toLowerCase().localeCompare(String(v2).toLowerCase());
          };

          const strValue = String(varValue !== undefined && varValue !== null ? varValue : '').trim().toLowerCase();

          if (cleanOp === 'igual a' || cleanOp === 'es') {
            return compareValues(varValue, targetVal) === 0;
          }
          if (cleanOp === 'no es') {
            return compareValues(varValue, targetVal) !== 0;
          }
          if (cleanOp === 'contiene') {
            return strValue.includes(cleanTarget);
          }
          if (cleanOp === 'no contiene') {
            return !strValue.includes(cleanTarget);
          }
          if (cleanOp === 'empieza por') {
            return strValue.startsWith(cleanTarget);
          }
          if (cleanOp === 'termina en') {
            return strValue.endsWith(cleanTarget);
          }

          if (cleanOp === 'mayor que') {
            return compareValues(varValue, targetVal) > 0;
          }
          if (cleanOp === 'menor que') {
            return compareValues(varValue, targetVal) < 0;
          }
          if (cleanOp === 'mayor o igual a') {
            return compareValues(varValue, targetVal) >= 0;
          }
          if (cleanOp === 'menor o igual a') {
            return compareValues(varValue, targetVal) <= 0;
          }

          if (cleanOp === 'en el intervalo' || cleanOp === 'fuera del intervalo') {
            const parts = cleanTarget.split(',').map(s => s.trim());
            if (parts.length < 2) return false;
            const inRange = compareValues(varValue, parts[0]) >= 0 && compareValues(varValue, parts[1]) <= 0;
            return cleanOp === 'en el intervalo' ? inRange : !inRange;
          }

          return false;
        }

        const activeBot = state.bots.find(b => b.id === state.activeBotId) || state.bots.find(b => b.status === 'active') || state.bots[0]
        if (!activeBot) return
        const businessTimezone: string = (Array.isArray(activeBot.settings?.bookingEventTypes)
          ? activeBot.settings.bookingEventTypes.find((e: any) => e?.timezone)?.timezone
          : undefined) || 'America/Mexico_City'

        import('@/lib/cognitiveTools').then(({ runCognitiveTools }) => {
          runCognitiveTools({
            aiTools: activeBot.settings?.aiTools,
            settings: activeBot.settings,
            userMessage,
            existingVariables: contact.variables,
            sentimentOptions: activeBot.settings?.sentimentOptions,
            updateVariable: (key, value) => get().updateContactVariables(contact.id, key, value),
            addTags: (tagsToAdd) => {
              const liveTags = get().contacts.find(c => c.id === contact.id)?.tags || []
              get().updateContactTags(contact.id, Array.from(new Set([...liveTags, ...tagsToAdd])))
            },
            addInternalNote: (content) => get().addInternalNote(conversationId, content)
          })
        }).catch(err => console.error('COGNITIVE_TOOLS: Error loading module:', err))

        const isEditingFlow = typeof window !== 'undefined' &&
          window.location.pathname.includes('/bots/') &&
          !window.location.pathname.endsWith('/bots')

        const configuredFallbackId = activeBot.settings?.fallbackFlow
        const mainFlowOfBot = (configuredFallbackId && state.flows[configuredFallbackId])
          ? state.flows[configuredFallbackId]
          : Object.values(state.flows).find(f =>
              f.bot_id === activeBot.id &&
              (f.name.toLowerCase().includes('principal') || f.name.toLowerCase().includes('bienvenida'))
            ) || Object.values(state.flows).find(f => f.bot_id === activeBot.id) || Object.values(state.flows)[0]

        const activeFlowId = isEditingFlow ? state.activeFlowId : (mainFlowOfBot ? mainFlowOfBot.id : null)
        if (!activeFlowId) return

        const isLive = isEditingFlow && (activeFlowId === state.activeFlowId)
        let flow = {
          nodes: isLive && state.nodes && state.nodes.length > 0 ? state.nodes : (state.flows[activeFlowId]?.nodes || []),
          edges: isLive && state.edges && state.edges.length > 0 ? state.edges : (state.flows[activeFlowId]?.edges || []),
          startNodeId: state.flows[activeFlowId]?.startNodeId
        }
        if (!flow || !flow.nodes || flow.nodes.length === 0) return

        const botMessages = state.messages.filter(m => m.conversation_id === conversationId && m.sender === 'bot')

        const getNextNode = (nodeId: string, handleId?: string): Node | undefined => {
          const edge = flow.edges.find(e => e.source === nodeId && (!handleId || e.sourceHandle === handleId))
          if (!edge) {
            if (handleId) {
              const fallbackEdge = flow.edges.find(e => e.source === nodeId)
              if (fallbackEdge) return flow.nodes.find(n => n.id === fallbackEdge.target)
            }
            return undefined
          }
          return flow.nodes.find(n => n.id === edge.target)
        }
        const getRootNode = () => {
          const nodes = flow.nodes || []
          const edges = flow.edges || []
          const targets = new Set(edges.map(e => e.target))
          const rootNodes = nodes.filter(n => !targets.has(n.id))
          if (rootNodes.length > 0) {
            const startNodeFound = rootNodes.find(n => n.type === 'startNode')
            if (startNodeFound) return startNodeFound

            const actionsNodeFound = rootNodes.find(n => n.type === 'actionsNode')
            if (actionsNodeFound) return actionsNodeFound

            const aiNodeFound = rootNodes.find(n => n.type === 'aiNode' || n.type === 'conditionNode')
            if (aiNodeFound) return aiNodeFound

            const messageNodeFound = rootNodes.find(n => n.type === 'messageNode')
            if (messageNodeFound) return messageNodeFound

            return rootNodes[0]
          }
          return undefined
        }
        const startNode = flow.nodes.find(n => n.id === flow.startNodeId) || getRootNode() || flow.nodes[0]

        let currentNode: Node | undefined = undefined
        let isRestarting = false

        if (botMessages.length === 0) {
          currentNode = startNode
          isRestarting = true
        } else if (conv.currentNodeId) {
          currentNode = flow.nodes.find(n => n.id === conv.currentNodeId)
          if (!currentNode) {
            currentNode = startNode
            isRestarting = true
          }
        } else {

          const lastInputNode = flow.nodes.find(n => n.type === 'inputNode' && contact.variables[n.data.variable] === undefined)

          if (lastInputNode) {
            currentNode = lastInputNode
          } else {

            const lastBotMsg = botMessages[botMessages.length - 1].content
            const matchingNode = flow.nodes.find(n => n.data.message && lastBotMsg.includes(n.data.message.substring(0, 15)))

            if (matchingNode) {
              currentNode = matchingNode
            } else {
              currentNode = startNode
              isRestarting = true
            }
          }
        }

        if (!currentNode) return

        const turnSentImages: { url: string; name?: string }[] = []

        const depositGuardrailEnabled = activeBot.settings?.aiTools?.depositGuardrail === true
        const hasPriceIndicator = (text: string) => /\$\s?\d|\d\s?(pesos|mxn)\b/i.test(text)

        const asksForDeposit = (text: string): boolean => {
          const sentenceOf = (index: number): string => {
            const sentenceStart = Math.max(text.lastIndexOf('.', index), text.lastIndexOf('!', index), text.lastIndexOf('\n', index))
            let sentenceEnd = text.length
            for (const terminator of ['.', '!', '\n']) {
              const idx = text.indexOf(terminator, index)
              if (idx !== -1 && idx < sentenceEnd) sentenceEnd = idx
            }
            return text.slice(sentenceStart + 1, sentenceEnd)
          }
          const requestCueRe = /\b(manda|mand[aá]nos|env[ií]a(?:nos)?|realiza|dep[oó]sita|transfiere|cubre|paga|efect[uú]a|necesito|necesitamos|requiero|requerimos)\b/i
          const moneyRe = /anticipo|adelanto/gi
          let match: RegExpExecArray | null
          while ((match = moneyRe.exec(text))) {
            const sentence = sentenceOf(match.index)
            if (sentence.includes('?') || requestCueRe.test(sentence)) return true
          }

          const actionRe = /apart[ae]|reserv[ae]|confirm(?!\w*(?:me|nos)\b)\w*\s+(?:tu\s+|la\s+|el\s+)?(?:fecha|evento|reservaci[oó]n|cita)/gi
          while ((match = actionRe.exec(text))) {
            if (sentenceOf(match.index).includes('?')) return true
          }
          return false
        }

        const conversationHasPrice = () => {
          const rows = get().messages
            .filter(m => m.conversation_id === conversationId && m.sender === 'bot' && !m.is_internal_note)
            .slice(-10)
          const lastPriceIdx = rows.reduce((acc, m, i) => (hasPriceIndicator(m.content || '') ? i : acc), -1)
          if (lastPriceIdx === -1) return false
          const questionsSincePrice = rows.slice(lastPriceIdx + 1).filter(m => (m.content || '').includes('?')).length
          return questionsSincePrice === 0
        }

        const REQUOTE_BEFORE_DEPOSIT_DIRECTIVE = [
          'IMPORTANTE — CORRECCIÓN AUTOMÁTICA: la respuesta que ibas a mandar le pedía al cliente el anticipo/adelanto de la reserva SIN haber dado nunca el precio total en esta conversación. Eso no se le puede mandar así.',
          '',
          'Reescribe ese mensaje completo. Usa los datos que el cliente YA te dio en este chat (servicio o paquete elegido, fecha, ubicación/alcaldía, número de personas, pisos o escalones, distancia de acarreo, desmontaje, etc.) junto con los precios y reglas de cobro que tienes en estas instrucciones, y CALCULA el precio total desglosado. Dilo de forma clara y explícita, con su cifra en pesos.',
          '',
          'Después del precio puedes continuar con naturalidad, incluyendo pedirle el anticipo si aplica.',
          '',
          'En esta corrección NO tienes herramientas disponibles: no intentes mandar fotos, agendar, ni consultar nada — las fotos que correspondían ya se le mandaron al cliente en este mismo turno. Responde ÚNICAMENTE con el texto final del mensaje para el cliente.',
          '',
          'Si de plano te falta algún dato indispensable para poder calcular el precio, NO pidas el anticipo: en vez de eso pregunta por ese dato faltante.'
        ].join('\n')
        const requoteBeforeDeposit = async (text: string, regenerate: () => Promise<string>): Promise<string> => {
          if (!depositGuardrailEnabled || !text?.trim() || !asksForDeposit(text) || hasPriceIndicator(text) || conversationHasPrice()) return text
          try {
            const requoted = await regenerate()
            return requoted?.trim() || text
          } catch (err) {
            console.error('DEPOSIT_GUARDRAIL: Error re-cotizando antes de pedir el anticipo:', err)
            return text
          }
        }

        const forbiddenTopicsGuardrailEnabled = activeBot.settings?.aiTools?.forbiddenTopicsGuardrail === true
        const forbiddenTopicsKeywords: string[] = String(activeBot.settings?.aiTools?.forbiddenTopicsKeywords || '')
          .split(',').map(k => k.trim().toLowerCase()).filter(Boolean)
        const findUnmentionedForbiddenTopic = (text: string): string | null => {
          if (!forbiddenTopicsGuardrailEnabled || forbiddenTopicsKeywords.length === 0 || !text?.trim()) return null
          const lowerText = text.toLowerCase()
          const hit = forbiddenTopicsKeywords.find(k => lowerText.includes(k))
          if (!hit) return null
          if (userMessage.toLowerCase().includes(hit)) return null
          const clientMentioned = get().messages
            .filter(m => m.conversation_id === conversationId && m.sender === 'contact')
            .some(m => (m.content || '').toLowerCase().includes(hit))
          return clientMentioned ? null : hit
        }
        const requoteWithoutForbiddenTopic = async (text: string, regenerate: (directive: string) => Promise<string>): Promise<string> => {
          const topic = findUnmentionedForbiddenTopic(text)
          if (!topic) return text
          const directive = [
            `IMPORTANTE — CORRECCIÓN AUTOMÁTICA: la respuesta que ibas a mandar menciona u ofrece "${topic}", pero el cliente NUNCA lo mencionó primero en esta conversación — este negocio tiene la regla de no ofrecerlo ni preguntarlo de forma proactiva.`,
            '',
            `Reescribe ese mensaje completo SIN mencionar "${topic}" para nada — continúa con toda naturalidad (la cotización, la siguiente pregunta pendiente, etc.) como si esa parte nunca hubiera estado.`,
            '',
            'En esta corrección NO tienes herramientas disponibles: no intentes mandar fotos, agendar, ni consultar nada. Responde ÚNICAMENTE con el texto final del mensaje para el cliente.'
          ].join('\n')
          try {
            const corrected = await regenerate(directive)
            return corrected?.trim() || text
          } catch (err) {
            console.error('FORBIDDEN_TOPICS_GUARDRAIL: Error corrigiendo tema prohibido:', err)
            return text
          }
        }

        const execute = async (node: Node, currentContact: Contact) => {
          if (!node) return

          set((state) => ({
            conversations: state.conversations.map(c =>
              c.id === conversationId ? { ...c, currentNodeId: node.id } : c
            )
          }))

          if (node.type === 'actionsNode') {
            const actions = node.data.actions || []
            let updatedContact = { ...currentContact }

            const prestashopCreds = (activeBot?.settings?.prestashopUrl && activeBot?.settings?.prestashopApiKey)
              ? { baseUrl: String(activeBot.settings.prestashopUrl), apiKey: String(activeBot.settings.prestashopApiKey) }
              : null

            const executePrestashopToolFromBrowser: AIToolExecutor = async (name, input) => {
              try {
                const res = await fetch('/api/prestashop/tool-call', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ botId: activeBot.id, baseUrl: prestashopCreds!.baseUrl, apiKey: prestashopCreds!.apiKey, name, input, fieldsConfig: activeBot?.settings?.prestashopFields })
                })
                const data = await res.json()
                if (!res.ok) throw new Error(data.error || 'Error al consultar la tienda.')
                return data.result || ''
              } catch (err: any) {
                return `Error al consultar la tienda: ${err.message || 'error desconocido'}.`
              }
            }

            const skydropxCreds = (activeBot?.settings?.skydropxClientId && activeBot?.settings?.skydropxClientSecret)
              ? { clientId: String(activeBot.settings.skydropxClientId), clientSecret: String(activeBot.settings.skydropxClientSecret) }
              : null
            const skydropxToolSettings: SkydropxToolSettings = {
              originPostalCode: activeBot?.settings?.skydropxOriginPostalCode,
              originAreaLevel1: activeBot?.settings?.skydropxOriginAreaLevel1,
              originAreaLevel2: activeBot?.settings?.skydropxOriginAreaLevel2,
              originAreaLevel3: activeBot?.settings?.skydropxOriginAreaLevel3,
              boxSizes: activeBot?.settings?.skydropxBoxSizes,
              aiPicksBoxSize: activeBot?.settings?.skydropxAiPicksBoxSize,
              enabledCarriers: activeBot?.settings?.skydropxEnabledCarriers
            }
            const executeSkydropxToolFromBrowser: AIToolExecutor = async (name, input) => {
              try {
                const res = await fetch('/api/skydropx/tool-call', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ botId: activeBot.id, clientId: skydropxCreds!.clientId, clientSecret: skydropxCreds!.clientSecret, name, input, toolSettings: skydropxToolSettings })
                })
                const data = await res.json()
                if (!res.ok) throw new Error(data.error || 'Error al consultar Skydropx.')
                return data.result || ''
              } catch (err: any) {
                return `Error al consultar Skydropx: ${err.message || 'error desconocido'}.`
              }
            }

            const mediaLibraryEnabled = activeBot?.settings?.aiTools?.smartImages === true
            const mediaItemsForBot = mediaLibraryEnabled ? get().mediaItems.filter(m => m.bot_id === activeBot.id) : []
            const mediaFoldersForBot = mediaLibraryEnabled ? get().mediaFolders.filter(f => f.bot_id === activeBot.id) : []

            const SENT_ONCE_SMART_VARIABLE_KEY = 'sentOnceSmartMediaIds'
            const getAlreadySentOnceIds = (contactId: string): string[] => {
              const raw = get().contacts.find(c => c.id === contactId)?.variables?.[SENT_ONCE_SMART_VARIABLE_KEY]
              return Array.isArray(raw) ? raw : []
            }
            const markSentOnceSmartMedia = (contactId: string, itemId: string) => {
              const current = getAlreadySentOnceIds(contactId)
              if (current.includes(itemId)) return
              get().updateContactVariables(contactId, SENT_ONCE_SMART_VARIABLE_KEY, [...current, itemId])
            }

            const calendarLibraryEnabled = activeBot?.settings?.aiTools?.smartCalendar === true
            const aiEventTypesForBot = calendarLibraryEnabled ? getAiEnabledEventTypes(activeBot.settings?.bookingEventTypes) : []

            const imageProposalsSearchEnabled = activeBot?.settings?.aiTools?.imageProposalsSearch === true
              && !!activeBot?.settings?.serperApiKey
            const imageProposalsSiteFilter = String(activeBot?.settings?.aiTools?.imageProposalsSiteFilter || '')
            const imageProposalsCustomPrompt = String(activeBot?.settings?.aiTools?.imageProposalsCustomPrompt || '')
            const imageProposalsOpenaiKey = getApiKey(activeBot?.settings, getProvider('openai')!)
            const imageProposalsGenerateEnabled = activeBot?.settings?.aiTools?.imageProposalsGenerate === true && !!imageProposalsOpenaiKey

            const imageProposalsModifyUserImageEnabled = activeBot?.settings?.aiTools?.imageProposalsModifyUserImage === true && !!imageProposalsOpenaiKey
            const imageProposalsUseMediaReferenceEnabled = activeBot?.settings?.aiTools?.imageProposalsUseMediaReference === true && !!imageProposalsOpenaiKey

            const imageProposalsModifyLastSentEnabled = activeBot?.settings?.aiTools?.imageProposalsModifyLastSent === true && !!imageProposalsOpenaiKey
            const imageProposalsGenerateCustomPrompt = String(activeBot?.settings?.aiTools?.imageProposalsGenerateCustomPrompt || '')

            const imageProposalsGenerateModel = String(activeBot?.settings?.aiTools?.imageProposalsGenerateModel || '')

            const mediaItemsForReference = imageProposalsUseMediaReferenceEnabled
              ? (mediaLibraryEnabled ? mediaItemsForBot : get().mediaItems.filter(m => m.bot_id === activeBot.id))
              : []
            const mediaFoldersForReference = imageProposalsUseMediaReferenceEnabled
              ? (mediaLibraryEnabled ? mediaFoldersForBot : get().mediaFolders.filter(f => f.bot_id === activeBot.id))
              : []

            const buildActionTools = (act: any, contactId: string): { tools: AIToolDefinition[]; executeTool: AIToolExecutor } | null => {
              const tools: AIToolDefinition[] = []
              if (act.usePrestashop && prestashopCreds) {
                tools.push(...PRESTASHOP_TOOL_DEFINITIONS)
                if (activeBot?.settings?.prestashopFields?.product?.bestSellers) tools.push(PRESTASHOP_BESTSELLERS_TOOL_DEFINITION)
                if (activeBot?.settings?.prestashopFields?.product?.categories) tools.push(PRESTASHOP_CATEGORIES_TOOL_DEFINITION)
              }

              const useSkydropxQuote = (act.useSkydropxQuote ?? act.useSkydropx) === true
              const useSkydropxTrack = (act.useSkydropxTrack ?? act.useSkydropx) === true
              if ((useSkydropxQuote || useSkydropxTrack) && skydropxCreds) {
                tools.push(...buildSkydropxToolDefinitions({ useQuote: useSkydropxQuote, useTrack: useSkydropxTrack, settings: skydropxToolSettings }))
              }
              if (mediaLibraryEnabled) tools.push(...buildMediaLibraryToolDefinitions())
              if (calendarLibraryEnabled && aiEventTypesForBot.length > 0) tools.push(...buildCalendarToolDefinitions())
              if (imageProposalsSearchEnabled || imageProposalsGenerateEnabled || imageProposalsModifyUserImageEnabled || imageProposalsUseMediaReferenceEnabled || imageProposalsModifyLastSentEnabled) {
                tools.push(...buildImageProposalToolDefinitions({
                  search: imageProposalsSearchEnabled,
                  generate: imageProposalsGenerateEnabled,
                  modifyUserImage: imageProposalsModifyUserImageEnabled,
                  useMediaReference: imageProposalsUseMediaReferenceEnabled,
                  modifyLastSent: imageProposalsModifyLastSentEnabled,
                  customPrompt: imageProposalsCustomPrompt,
                  generateCustomPrompt: imageProposalsGenerateCustomPrompt
                }))
              }
              if (tools.length === 0) return null

              const mediaExecutor = mediaLibraryEnabled ? buildMediaLibraryExecutor({
                items: mediaItemsForBot,
                folders: mediaFoldersForBot,
                sendImage: async (item) => {
                  get().sendMessage(conversationId, 'bot', '', [{ url: item.url, type: 'image', name: item.name }])
                  if (item.send_once_smart) markSentOnceSmartMedia(contactId, item.id)
                },
                logNote: (content) => get().addInternalNote(conversationId, content),
                alreadySentOnceIds: getAlreadySentOnceIds(contactId)
              }) : null

              const uploadGeneratedProposalImage = async (b64: string, name: string): Promise<string | null> => {
                try {
                  const byteChars = atob(b64)
                  const byteNumbers = new Array(byteChars.length)
                  for (let i = 0; i < byteChars.length; i++) byteNumbers[i] = byteChars.charCodeAt(i)
                  const blob = new Blob([new Uint8Array(byteNumbers)], { type: 'image/png' })
                  const form = new FormData()
                  form.append('file', blob, name)
                  form.append('type', 'image')
                  const res = await fetch('/api/upload-media', { method: 'POST', body: form })
                  const data = await res.json()
                  return data.url || null
                } catch {
                  return null
                }
              }
              const imageProposalExecutor = (imageProposalsSearchEnabled || imageProposalsGenerateEnabled || imageProposalsModifyUserImageEnabled || imageProposalsUseMediaReferenceEnabled || imageProposalsModifyLastSentEnabled) ? buildImageProposalExecutor({
                search: imageProposalsSearchEnabled
                  ? async (query) => {
                      const res = await fetch('/api/image-search/tool-call', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          botId: activeBot.id,
                          apiKey: activeBot!.settings!.serperApiKey,
                          consulta: query,
                          siteFilter: imageProposalsSiteFilter
                        })
                      })
                      const data = await res.json()
                      if (!res.ok) throw new Error(data.error || 'Error al buscar imágenes.')
                      return data.results || []
                    }
                  : undefined,
                alreadySentUrls: imageProposalsSearchEnabled
                  ? () => get().messages
                      .filter(m => m.conversation_id === conversationId && m.sender === 'bot')
                      .flatMap(m => Array.isArray(m.attachments) ? m.attachments : [])
                      .filter((a: any) => a?.type === 'image' && typeof a?.url === 'string')
                      .map((a: any) => a.url)
                  : undefined,
                filterOpenaiKey: imageProposalsOpenaiKey || undefined,
                generate: imageProposalsGenerateEnabled
                  ? (descripcion) => generateProposalImage(imageProposalsOpenaiKey!, descripcion, uploadGeneratedProposalImage, imageProposalsGenerateModel)
                  : undefined,
                modifyUserImage: imageProposalsModifyUserImageEnabled
                  ? (instrucciones) => {
                      const sourceUrl = get().contacts.find(c => c.id === contactId)?.variables?.['imagen_recibida']
                      if (typeof sourceUrl !== 'string' || !sourceUrl.trim()) {
                        throw new Error('El cliente no ha mandado ninguna foto en esta conversación todavía.')
                      }
                      return editProposalImage(imageProposalsOpenaiKey!, sourceUrl, instrucciones, uploadGeneratedProposalImage, imageProposalsGenerateModel)
                    }
                  : undefined,
                generateWithReference: imageProposalsUseMediaReferenceEnabled
                  ? (busquedaReferencia, instrucciones) => {
                      const referenceMatch = searchMediaItems(mediaItemsForReference, mediaFoldersForReference, busquedaReferencia)[0]
                      if (!referenceMatch) {
                        throw new Error('No se encontró ninguna imagen de referencia en Medios para esa búsqueda.')
                      }
                      return editProposalImage(imageProposalsOpenaiKey!, referenceMatch.url, instrucciones, uploadGeneratedProposalImage, imageProposalsGenerateModel)
                    }
                  : undefined,
                modifyLastSent: imageProposalsModifyLastSentEnabled
                  ? (instrucciones) => {
                      const lastImage = get().messages
                        .filter(m => m.conversation_id === conversationId && m.sender === 'bot' && !m.is_internal_note)
                        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                        .flatMap(m => m.attachments || [])
                        .find(a => a?.type === 'image' && a?.url?.trim())
                      if (!lastImage) {
                        throw new Error('Todavía no le he mandado ninguna imagen a este cliente en esta conversación.')
                      }
                      return editProposalImage(imageProposalsOpenaiKey!, lastImage.url, instrucciones, uploadGeneratedProposalImage, imageProposalsGenerateModel)
                    }
                  : undefined,
                sendImage: async (url, name) => {
                  get().sendMessage(conversationId, 'bot', '', [{ url, type: 'image', name: name || 'propuesta.jpg' }])
                },
                logNote: (content) => get().addInternalNote(conversationId, content)
              }) : null
              const calendarExecutor = (calendarLibraryEnabled && aiEventTypesForBot.length > 0) ? buildCalendarToolsExecutor({
                eventTypes: aiEventTypesForBot,
                botId: activeBot.id,
                contactId,
                appBaseUrl: APP_BASE_URL,
                cufLabel: (key) => key,
                saveCollectedData: async (data) => {
                  for (const [key, value] of Object.entries(data)) {
                    get().updateContactVariables(contactId, key, value === null || value === undefined ? '' : String(value))
                  }
                },
                logNote: (content) => get().addInternalNote(conversationId, content),

                runFlow: async (flowId) => {
                  const targetFlow = get().flows[flowId]
                  if (!targetFlow) return
                  set({ activeFlowId: targetFlow.id })
                  set((state) => ({
                    conversations: state.conversations.map(c =>
                      c.id === conversationId ? { ...c, currentNodeId: undefined } : c
                    )
                  }))
                  flow = { nodes: targetFlow.nodes || [], edges: targetFlow.edges || [], startNodeId: targetFlow.startNodeId }
                  const newStart = (flow.startNodeId && flow.nodes.find(n => n.id === flow.startNodeId))
                    || flow.nodes.find(n => n.type === 'startNode')
                    || flow.nodes[0]
                  const refreshedContact = get().contacts.find(c => c.id === contactId)
                  if (newStart && refreshedContact) await execute(newStart, refreshedContact)
                },
                existingVariables: get().contacts.find(c => c.id === contactId)?.variables || {}
              }) : null
              const executeTool: AIToolExecutor = async (name, input) => {
                if (name === 'rastrear_envio_skydropx' || name === 'cotizar_envio_skydropx') {

                  const label = name === 'cotizar_envio_skydropx'
                    ? `Cotizando envío a CP "${input?.codigo_postal_destino || ''}"${input?.caja ? ` (caja: ${input.caja})` : ''}`
                    : `Rastreando guía "${input?.numero_guia || ''}"`
                  get().addInternalNote(conversationId, `📦 [Skydropx]: ${label}`)
                  return executeSkydropxToolFromBrowser(name, input)
                }
                if (mediaExecutor && (name === 'buscar_imagenes_medios' || name === 'enviar_imagen_medios' || name === 'enviar_carpeta_medios')) {
                  return mediaExecutor(name, input)
                }
                if (calendarExecutor && (name === 'listar_calendarios_ia' || name === 'verificar_disponibilidad_cita' || name === 'agendar_cita' || name === 'cancelar_cita_ia' || name === 'reagendar_cita_ia')) {
                  return calendarExecutor(name, input)
                }
                if (imageProposalExecutor && (name === 'buscar_imagenes_web' || name === 'enviar_imagen_propuesta' || name === 'generar_imagen_propuesta' || name === 'modificar_imagen_cliente' || name === 'generar_con_imagen_referencia' || name === 'modificar_ultima_propuesta')) {
                  return imageProposalExecutor(name, input)
                }

                const term = (input?.termino || input?.referencia || '').toString().trim()
                const label = name === 'productos_mas_vendidos_prestashop' ? 'Consultando productos más vendidos'
                  : name === 'categorias_prestashop' ? 'Consultando categorías'
                  : name === 'buscar_producto_prestashop' ? 'Buscando producto' : 'Buscando pedido'
                get().addInternalNote(conversationId, `🛒 [PrestaShop]: ${label}${term ? ` "${term}"` : ''}`)
                return executePrestashopToolFromBrowser(name, input)
              }
              return { tools, executeTool }
            }

            const runActions = async (index: number, currentC: Contact) => {
              if (index >= actions.length) {
                const next = getNextNode(node.id)
                if (next) {
                  const refreshedContact = get().contacts.find(c => c.id === currentC.id) || currentC
                  await execute(next, refreshedContact)
                }
                return
              }

              const act = actions[index]
              let updatedC = { ...currentC }

              if (act.type === 'jumpFlow') {

                const targetFlow = act.flowId ? get().flows[act.flowId] : null
                if (targetFlow) {
                  set({ activeFlowId: targetFlow.id })
                  set((state) => ({
                    conversations: state.conversations.map(c =>
                      c.id === conversationId ? { ...c, currentNodeId: undefined } : c
                    )
                  }))
                  flow = { nodes: targetFlow.nodes || [], edges: targetFlow.edges || [], startNodeId: targetFlow.startNodeId }
                  const newStart = (flow.startNodeId && flow.nodes.find(n => n.id === flow.startNodeId))
                    || flow.nodes.find(n => n.type === 'startNode')
                    || flow.nodes[0]
                  if (newStart) {
                    const refreshedContact = get().contacts.find(c => c.id === updatedC.id) || updatedC
                    await execute(newStart, refreshedContact)
                  }
                }
                return
              }

              if (act.type === 'aiResponse' || act.type === 'openai' || act.type === 'gemini' || act.type === 'deepseek') {
                const baseProvider = resolveActionProvider(act)
                const baseModelRaw = resolveActionModel(act, baseProvider)
                const baseModel = activeBot.settings?.simulatorCheapModel ? (SIMULATOR_CHEAP_MODEL_BY_PROVIDER[baseProvider.id] || baseModelRaw) : baseModelRaw
                const baseRealKey = getApiKey(activeBot.settings, baseProvider)

                const agentsList: AIAgent[] = Array.isArray(activeBot.settings?.aiAgentsList) ? activeBot.settings.aiAgentsList : []
                const agentRoutingEnabled = (activeBot.settings?.aiTools?.agentsAutoRouting === true || act?.useAgentRouting === true) && agentsList.length > 1
                let selectedAgent: AIAgent | null = null
                if (agentRoutingEnabled && baseRealKey) {
                  try {
                    const { selectAgentForMessage } = await import('@/lib/cognitiveTools')
                    const agentId = await selectAgentForMessage({ provider: baseProvider, apiKey: baseRealKey, model: baseModel }, userMessage, agentsList)
                    selectedAgent = agentsList.find(a => a.id === agentId) || agentsList.find(a => a.isDefault) || null
                  } catch (err) {
                    console.error('SIMULATOR_AGENT_ROUTING: Error seleccionando agente, se sigue con el proveedor/prompt del nodo:', err)
                  }
                }
                const agentProviderRaw = selectedAgent ? getProvider(selectedAgent.provider) : null
                const agentProviderKey = agentProviderRaw ? getApiKey(activeBot.settings, agentProviderRaw) : null
                const provider = (agentProviderRaw && agentProviderKey) ? agentProviderRaw : baseProvider
                const agentModelRaw = (agentProviderRaw && agentProviderKey && selectedAgent?.model?.trim()) ? selectedAgent.model.trim() : baseModel
                const model = activeBot.settings?.simulatorCheapModel ? (SIMULATOR_CHEAP_MODEL_BY_PROVIDER[provider.id] || agentModelRaw) : agentModelRaw
                const promptTemplate = act.prompt || 'Responde de manera amable.'
                const targetCuf = act.cufKey || provider.defaultCufKey

                const realKey = provider.id === baseProvider.id ? baseRealKey : agentProviderKey
                const isRealKey = realKey !== null
                let prompt = resolveTemplates(promptTemplate, updatedC, userMessage, businessTimezone)
                if (selectedAgent) {
                  prompt = `${selectedAgent.systemPrompt || ''}${selectedAgent.knowledgeBase ? `\n\n${selectedAgent.knowledgeBase}` : ''}\n\n${prompt}`
                }
                const agentTemperature = selectedAgent?.temperature !== undefined ? Number(selectedAgent.temperature) : undefined

                const configuredBlocks: { id: string; title: string; description: string; content: string; alwaysInclude?: boolean; keywords?: string }[] =
                  Array.isArray(act.promptBlocks) ? act.promptBlocks.filter((b: any) => b?.content?.trim()) : []
                if (isRealKey && configuredBlocks.length > 0) {
                  const blocksStateKey = `__flowPromptBlocks_${act.id}`
                  const alreadySelected: string[] = Array.isArray(updatedC.variables?.[blocksStateKey]) ? updatedC.variables[blocksStateKey] : []
                  try {
                    const { selectRelevantFlowPromptBlocks, matchPromptBlocksByKeywords, parseBlockKeywords } = await import('@/lib/cognitiveTools')
                    const blockHistoryTurns = get().messages
                      .filter(m => m.conversation_id === conversationId && (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && !m.is_internal_note && m.content?.trim())
                      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
                      .slice(-30)
                      .map(m => ({ role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' as const : 'user' as const, content: m.content }))

                    const selectableBlocks = configuredBlocks.filter(b => b.alwaysInclude !== true)
                    const keywordBlocks = selectableBlocks.filter(b => parseBlockKeywords(b).length > 0)
                    const aiBlocks = selectableBlocks.filter(b => parseBlockKeywords(b).length === 0)
                    const recentClientTexts = [userMessage, ...blockHistoryTurns.filter(t => t.role === 'user').slice(-3).map(t => t.content)]
                    const keywordHits = matchPromptBlocksByKeywords(keywordBlocks, recentClientTexts)
                    let newlySelected: string[] = aiBlocks.length === 0 ? [] : await selectRelevantFlowPromptBlocks(
                      { provider, apiKey: realKey!, model },
                      userMessage,
                      blockHistoryTurns,
                      aiBlocks
                    )
                    if (keywordBlocks.length > 0 && keywordHits.length === 0 && alreadySelected.length === 0 && newlySelected.length === 0 && userMessage.trim().length > 12) {
                      newlySelected = await selectRelevantFlowPromptBlocks({ provider, apiKey: realKey!, model }, userMessage, blockHistoryTurns, keywordBlocks)
                    }
                    newlySelected = Array.from(new Set([...newlySelected, ...keywordHits]))
                    const mergedIds = Array.from(new Set([...alreadySelected, ...newlySelected]))
                    if (mergedIds.length !== alreadySelected.length) {
                      get().updateContactVariables(updatedC.id, blocksStateKey, mergedIds)
                      updatedC.variables = { ...updatedC.variables, [blocksStateKey]: mergedIds }
                    }
                    const activeBlocks = configuredBlocks.filter(b => b.alwaysInclude === true || mergedIds.includes(b.id))
                    if (activeBlocks.length > 0) {
                      prompt = `${prompt}\n\n${activeBlocks.map(b => b.content.trim()).join('\n\n')}`
                    }
                  } catch (err) {

                    console.error('SIMULATOR_PROMPT_BLOCKS: Error seleccionando bloques, usando todos como respaldo:', err)
                    prompt = `${prompt}\n\n${configuredBlocks.map(b => b.content.trim()).join('\n\n')}`
                  }
                }

                const dateContext = `Fecha y hora actual: ${formatNowForAIPrompt()}. Usa esta fecha real como referencia para calcular cualquier fecha relativa que mencione el cliente (ej. "mañana", "el próximo lunes", "en 3 días") — nunca uses un año distinto al de esta fecha.`

                if (act.usePrestashop && prestashopCreds && activeBot.settings?.prestashopCustomPrompt?.trim()) {
                  prompt = `${prompt}\n\n${activeBot.settings.prestashopCustomPrompt.trim()}`
                }

                if (updatedC.variables?.__objectionGuidance) {
                  prompt = `${prompt}\n\n${updatedC.variables.__objectionGuidance}`
                  get().updateContactVariables(updatedC.id, '__objectionGuidance', '')
                }

                if (updatedC.variables?.analisis_conversacion) {
                  prompt = `${prompt}\n\nContexto de un agente humano que atendió esta conversación antes (puede incluir una cita/reserva ya confirmada — no la ignores ni la vuelvas a pedir):\n${updatedC.variables.analisis_conversacion}`
                }

                if (updatedC.variables?.[PHONE_CONTEXT_VARIABLE]) {
                  const phoneBlock = buildPhoneContextPromptBlock(String(updatedC.variables[PHONE_CONTEXT_VARIABLE]))
                  if (phoneBlock) prompt = `${prompt}\n\n${phoneBlock}`
                }

                const promptImageMarkerNames = extractImageMarkerNames(prompt)
                if (mediaLibraryEnabled) {
                  const { rewrittenPrompt, notFound } = rewriteMediaMarkersInPrompt(prompt, mediaItemsForBot, mediaFoldersForBot)
                  prompt = rewrittenPrompt
                  if (notFound.length > 0) {
                    get().addInternalNote(conversationId, `🖼️ [Medios]: el prompt menciona ${notFound.join(', ')}, pero no se encontró en la biblioteca.`)
                  }
                }

                if (mediaLibraryEnabled) {
                  const sendOnceNote = buildSendOnceSmartPromptNote(mediaItemsForBot, mediaFoldersForBot, getAlreadySentOnceIds(updatedC.id))
                  if (sendOnceNote) prompt = `${prompt}\n\n${sendOnceNote}`
                }

                const mode = provider.id === 'openai' ? (act.mode || 'Generar texto') : 'Generar texto'

                const receivedImage = mediaType !== 'Texto' && typeof updatedC.variables?.imagen_recibida === 'string' && updatedC.variables.imagen_recibida.trim()
                  ? updatedC.variables.imagen_recibida.trim()
                  : undefined
                const flowSentImage = turnSentImages[turnSentImages.length - 1]
                const smartImageUrl = activeBot.settings?.aiTools?.smartImages
                  ? (receivedImage || flowSentImage?.url || undefined)
                  : undefined

                const smartImageLabel = !receivedImage && smartImageUrl === flowSentImage?.url ? flowSentImage?.name?.trim() : undefined

                const setResultCuf = (val: string) => {
                  get().updateContactVariables(updatedC.id, targetCuf, val)
                  updatedC.variables = { ...updatedC.variables, [targetCuf]: val }
                }

                const applyMediaMarkers = async (text: string): Promise<string> => {
                  if (!mediaLibraryEnabled) return text
                  const alreadySentOnceIds = getAlreadySentOnceIds(updatedC.id)
                  const { cleanText, imagesToSend, notFound } = resolveMediaMarkersInText(text, mediaItemsForBot, mediaFoldersForBot, alreadySentOnceIds, promptImageMarkerNames)
                  for (const item of imagesToSend) {
                    await get().sendMessage(conversationId, 'bot', '', [{ url: item.url, type: 'image', name: item.name }])
                    if (item.send_once_smart) markSentOnceSmartMedia(updatedC.id, item.id)
                  }
                  if (notFound.length > 0) {
                    get().addInternalNote(conversationId, `🖼️ [Medios]: el prompt menciona ${notFound.join(', ')}, pero no se encontró en la biblioteca.`)
                  }
                  return cleanText
                }

                const applyFixedMarkers = (text: string): string => {
                  const replacements: { marker?: string; text?: string }[] = Array.isArray(act.markerReplacements) ? act.markerReplacements : []
                  let out = text
                  for (const r of replacements) {
                    if (r.marker && typeof r.text === 'string') out = out.split(r.marker).join(r.text)
                  }
                  return out
                }

                const getImageUrlFromCuf = (cufKey: string): string | null => {
                  const val = updatedC.variables?.[cufKey]
                  return typeof val === 'string' && val.trim() ? val.trim() : null
                }
                const userMsgText = resolveTemplates(act.userMessage || '{{last_input}}', updatedC, userMessage, businessTimezone)
                const userMsgTextForAI = smartImageLabel ? `${userMsgText}\n\n[Imagen adjunta: "${smartImageLabel}"]` : userMsgText

                const uploadBase64Image = async (b64: string, name: string): Promise<string | null> => {
                  try {
                    const byteChars = atob(b64)
                    const byteNumbers = new Array(byteChars.length)
                    for (let i = 0; i < byteChars.length; i++) byteNumbers[i] = byteChars.charCodeAt(i)
                    const blob = new Blob([new Uint8Array(byteNumbers)], { type: 'image/png' })
                    const form = new FormData()
                    form.append('file', blob, name)
                    form.append('type', 'image')
                    const res = await fetch('/api/upload-media', { method: 'POST', body: form })
                    const data = await res.json()
                    return data.url || null
                  } catch {
                    return null
                  }
                }

                if (isRealKey && provider.id !== 'openai') {

                  try {
                    const historyTurns: AIChatTurn[] = []
                    if (act.rememberConversation !== 'No') {

                      const priorMsgs = get().messages
                        .filter(m => m.conversation_id === conversationId && (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && !m.is_internal_note && m.content?.trim())
                        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())

                      while (priorMsgs.length && priorMsgs[priorMsgs.length - 1].sender === 'contact') priorMsgs.pop()
                      for (const m of priorMsgs.slice(-40)) {
                        const replyNote = m.payload?.reply_to ? `[Respondiendo a: "${m.payload.reply_to.preview}"] ` : ''
                        historyTurns.push({ role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' : 'user', content: `${replyNote}${m.content}` })
                      }
                    }
                    const callParams = {
                      provider,
                      apiKey: realKey!,
                      model,
                      systemPrompt: prompt,
                      history: historyTurns,
                      userMessage: userMsgTextForAI,
                      temperature: agentTemperature !== undefined ? agentTemperature : (act.temperature !== undefined ? Number(act.temperature) : 0.7),
                      maxTokens: act.maxTokens !== undefined ? Number(act.maxTokens) : 500,
                      imageUrl: smartImageUrl,
                      volatileContext: dateContext
                    }
                    const actionTools = buildActionTools(act, updatedC.id)
                    const { text: rawAiText, usage } = actionTools
                      ? await callAIProviderWithTools({ ...callParams, ...actionTools })
                      : await callAIProvider(callParams)
                    if (!isDemoMode()) {
                      const { supabase } = await import('@/lib/supabase')
                      await logAIUsage(supabase, { botId: activeBot?.id, provider, model, usage, source: 'simulator' })
                    }
                    const depositCorrectedText = await requoteBeforeDeposit(rawAiText, async () => {

                      const requoted = await callAIProvider({
                        ...callParams,
                        systemPrompt: `${callParams.systemPrompt}\n\n${REQUOTE_BEFORE_DEPOSIT_DIRECTIVE}`
                      })
                      if (!isDemoMode()) {
                        const { supabase } = await import('@/lib/supabase')
                        await logAIUsage(supabase, { botId: activeBot?.id, provider, model, usage: requoted.usage, source: 'simulator' })
                      }
                      return requoted.text
                    })
                    const aiText = await requoteWithoutForbiddenTopic(depositCorrectedText, async (directive) => {
                      const requoted = await callAIProvider({ ...callParams, systemPrompt: `${callParams.systemPrompt}\n\n${directive}` })
                      if (!isDemoMode()) {
                        const { supabase } = await import('@/lib/supabase')
                        await logAIUsage(supabase, { botId: activeBot?.id, provider, model, usage: requoted.usage, source: 'simulator' })
                      }
                      return requoted.text
                    })

                    if (!aiText?.trim()) {
                      const errorMsg = `La IA devolvió una respuesta vacía — posible corte por límite de tokens (maxTokens actual: ${act.maxTokens ?? 'default'}). Considera subir "Maximum number of output tokens" en esta acción.`
                      get().addSimulatorError(node.data.nodeName || 'Respuesta con IA', `${provider.label} API`, errorMsg)
                      get().addInternalNote(conversationId, `⚠️ [IA]: No se envió ningún mensaje al cliente — ${errorMsg}`)
                    }
                    setResultCuf(aiText?.trim() ? applyFixedMarkers(await applyMediaMarkers(aiText)) : '')
                  } catch (err: any) {
                    get().addSimulatorError(node.data.nodeName || 'Respuesta con IA', `${provider.label} API`, err.message || JSON.stringify(err))

                    get().addInternalNote(conversationId, `⚠️ [IA]: No se envió ningún mensaje al cliente — error al llamar a ${provider.label}: ${err.message || JSON.stringify(err)}`)
                    setResultCuf('')
                  }
                } else if (isRealKey) {
                  try {
                    if (mode === 'Extraer datos') {
                      const fields: { label: string; cufKey: string }[] = Array.isArray(act.extractFields) ? act.extractFields : []
                      const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'valor'
                      const fieldSlugs = fields.map(f => ({ ...f, slug: slug(f.label) }))
                      const schemaHint = fieldSlugs.length > 0
                        ? `Responde ÚNICAMENTE con un objeto JSON con estas claves exactas: ${fieldSlugs.map(f => `"${f.slug}"`).join(', ')}. Si un dato no está presente, usa cadena vacía.`
                        : 'Extrae los datos solicitados y responde ÚNICAMENTE con un objeto JSON.'
                      const inputType = act.inputType || 'Texto'
                      const imageUrl = inputType !== 'Texto' ? getImageUrlFromCuf(act.imageCufKey) : null

                      if (inputType !== 'Texto' && !imageUrl) {
                        setResultCuf('No se encontró ninguna imagen/archivo en el campo configurado.')
                      } else {
                        const messages: any[] = inputType !== 'Texto' && imageUrl
                          ? [{ role: 'user', content: [{ type: 'text', text: `${prompt}\n\n${schemaHint}` }, { type: 'image_url', image_url: { url: imageUrl } }] }]
                          : [{ role: 'system', content: `${prompt}\n\n${schemaHint}` }, { role: 'user', content: userMessage }]
                        const extractModel = inputType !== 'Texto' ? 'gpt-4o' : (model.includes('gpt-') ? model : 'gpt-4o-mini')
                        const response = await fetch('https://api.openai.com/v1/chat/completions', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${realKey}` },
                          body: JSON.stringify({
                            model: extractModel,
                            messages,
                            response_format: { type: 'json_object' },
                            ...(supportsCustomTemperature('openai', extractModel) ? { temperature: act.temperature !== undefined ? Number(act.temperature) : 0.2 } : {}),
                            max_completion_tokens: act.maxTokens !== undefined ? Number(act.maxTokens) : 500
                          })
                        })
                        const data = await response.json()
                        if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
                        const raw = data.choices?.[0]?.message?.content || '{}'
                        if (fieldSlugs.length > 0) {
                          let parsed: Record<string, any> = {}
                          try { parsed = JSON.parse(raw) } catch { /* leave parsed empty */ }
                          for (const f of fieldSlugs) {
                            if (f.cufKey) {
                              const v = parsed[f.slug] !== undefined ? String(parsed[f.slug]) : ''
                              get().updateContactVariables(updatedC.id, f.cufKey, v)
                              updatedC.variables = { ...updatedC.variables, [f.cufKey]: v }
                            }
                          }
                        } else if (targetCuf) {
                          setResultCuf(raw)
                        }
                      }
                    } else if (mode === 'Analizar imagen') {
                      const imageUrl = getImageUrlFromCuf(act.imageCufKey)
                      if (!imageUrl) {
                        setResultCuf('No se encontró ninguna imagen en el campo configurado.')
                      } else {
                        const response = await fetch('https://api.openai.com/v1/chat/completions', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${realKey}` },
                          body: JSON.stringify({
                            model: model.includes('gpt-4o') ? model.replace(' mini', '-mini') : 'gpt-4o-mini',
                            messages: [{
                              role: 'user',
                              content: [
                                { type: 'text', text: prompt || 'Describe esta imagen en detalle.' },
                                { type: 'image_url', image_url: { url: imageUrl } }
                              ]
                            }],
                            max_tokens: act.maxTokens !== undefined ? Number(act.maxTokens) : 500
                          })
                        })
                        const data = await response.json()
                        if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
                        setResultCuf(data.choices?.[0]?.message?.content || '')
                      }
                    } else if (mode === 'Generar imagen') {
                      const modelMap: Record<string, string> = { 'GPT Image 1': 'gpt-image-1', 'GPT Image 2': 'gpt-image-2', 'DALL-E 3': 'dall-e-3', 'DALL-E 2': 'dall-e-2' }
                      const imgModel = modelMap[act.model] || 'gpt-image-1'

                      const sizeMap: Record<string, Record<string, string>> = {
                        'gpt-image-1': { 'Automático': 'auto', '1024x1024': '1024x1024', '1536x1024': '1536x1024', '1024x1536': '1024x1536' },
                        'gpt-image-2': { 'Automático': '1024x1536', '1024x1024': '1024x1536', '1536x1024': '1536x1024', '1024x1536': '1024x1536' },
                        'dall-e-3': { 'Automático': '1024x1024', '1024x1024': '1024x1024', '1536x1024': '1792x1024', '1024x1536': '1024x1792' },
                        'dall-e-2': { 'Automático': '1024x1024', '1024x1024': '1024x1024', '1536x1024': '1024x1024', '1024x1536': '1024x1024' }
                      }
                      const qualityMap: Record<string, Record<string, string>> = {
                        'gpt-image-1': { 'Automático': 'auto', 'Alta': 'high', 'Media': 'medium', 'Baja': 'low' },
                        'gpt-image-2': { 'Automático': 'high', 'Alta': 'high', 'Media': 'high', 'Baja': 'high' },
                        'dall-e-3': { 'Automático': 'standard', 'Alta': 'hd', 'Media': 'standard', 'Baja': 'standard' }
                      }
                      const body: any = {
                        model: imgModel,
                        prompt: userMsgText || 'Una imagen genérica',
                        n: 1,
                        size: (sizeMap[imgModel] || sizeMap['gpt-image-1'])[act.imageSize || 'Automático'] || '1024x1024'
                      }
                      if (qualityMap[imgModel]) body.quality = qualityMap[imgModel][act.quality || 'Automático'] || 'auto'

                      const response = await fetch('https://api.openai.com/v1/images/generations', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${realKey}` },
                        body: JSON.stringify(body)
                      })
                      const data = await response.json()
                      if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
                      const result = data.data?.[0]
                      const imageUrl = result?.url || (result?.b64_json ? await uploadBase64Image(result.b64_json, 'imagen-generada.png') : null)
                      if (imageUrl) {
                        setResultCuf(imageUrl)
                        get().sendMessage(conversationId, 'bot', '', [{ url: imageUrl, type: 'image', name: 'imagen-generada.png' }])
                        turnSentImages.push({ url: imageUrl, name: 'Imagen generada por IA' })
                      }
                    } else if (mode === 'Editar imagen') {
                      const sourceUrl = getImageUrlFromCuf(act.imageCufKey)
                      if (!sourceUrl) {
                        setResultCuf('No se encontró ninguna imagen en el campo configurado para editar.')
                      } else {
                        const sourceRes = await fetch(sourceUrl)
                        const sourceBlob = await sourceRes.blob()
                        const editModelMap: Record<string, string> = { 'GPT Image 1': 'gpt-image-1', 'GPT Image 2': 'gpt-image-2' }
                        const editModel = editModelMap[act.model] || 'gpt-image-1'
                        const editSizeMap: Record<string, Record<string, string>> = {
                          'gpt-image-1': { 'Automático': '1024x1024', '1024x1024': '1024x1024', '1536x1024': '1536x1024', '1024x1536': '1024x1536' },
                          'gpt-image-2': { 'Automático': '1024x1536', '1024x1024': '1024x1536', '1536x1024': '1536x1024', '1024x1536': '1024x1536' }
                        }
                        const form = new FormData()
                        form.append('image', sourceBlob, 'source.png')
                        form.append('model', editModel)
                        form.append('prompt', userMsgText || 'Edita esta imagen creativamente.')
                        form.append('n', '1')
                        form.append('size', (editSizeMap[editModel] || editSizeMap['gpt-image-1'])[act.imageSize || 'Automático'] || '1024x1024')

                        if (editModel === 'gpt-image-2') form.append('quality', 'high')
                        const response = await fetch('https://api.openai.com/v1/images/edits', {
                          method: 'POST',
                          headers: { Authorization: `Bearer ${realKey}` },
                          body: form
                        })
                        const data = await response.json()
                        if (data.error) throw new Error(data.error.message || JSON.stringify(data.error))
                        const result = data.data?.[0]
                        const imageUrl = result?.url || (result?.b64_json ? await uploadBase64Image(result.b64_json, 'imagen-editada.png') : null)
                        if (imageUrl) {
                          setResultCuf(imageUrl)
                          get().sendMessage(conversationId, 'bot', '', [{ url: imageUrl, type: 'image', name: 'imagen-editada.png' }])
                          turnSentImages.push({ url: imageUrl, name: 'Imagen editada por IA' })
                        }
                      }
                    } else {

                      const historyMessages: { role: string; content: string }[] = []
                      if (act.rememberConversation !== 'No') {

                        const priorMsgs = get().messages
                          .filter(m => m.conversation_id === conversationId && (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && !m.is_internal_note && m.content && m.content.trim())
                          .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())

                        while (priorMsgs.length && priorMsgs[priorMsgs.length - 1].sender === 'contact') priorMsgs.pop()
                        for (const m of priorMsgs.slice(-40)) {
                          const replyNote = m.payload?.reply_to ? `[Respondiendo a: "${m.payload.reply_to.preview}"] ` : ''
                          historyMessages.push({ role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' : 'user', content: `${replyNote}${m.content}` })
                        }
                      }
                      const openaiActionTools = buildActionTools(act, updatedC.id)
                      const openaiTextCallParams = {
                        provider,
                        apiKey: realKey!,
                        model: model.includes('gpt-') ? model : 'gpt-4o-mini',
                        systemPrompt: prompt,
                        history: historyMessages as AIChatTurn[],
                        userMessage: userMsgTextForAI,
                        temperature: agentTemperature !== undefined ? agentTemperature : (act.temperature !== undefined ? Number(act.temperature) : 0.7),
                        maxTokens: act.maxTokens !== undefined ? Number(act.maxTokens) : 500,
                        imageUrl: smartImageUrl,
                        volatileContext: dateContext
                      }
                      const { text: rawAiText, usage } = openaiActionTools

                        ? await callAIProviderWithTools({ ...openaiTextCallParams, ...openaiActionTools })
                        : await callAIProvider(openaiTextCallParams)
                      if (!isDemoMode()) {
                        const { supabase } = await import('@/lib/supabase')
                        await logAIUsage(supabase, { botId: activeBot?.id, provider, model, usage, source: 'simulator' })
                      }

                      const depositCorrectedText = await requoteBeforeDeposit(rawAiText, async () => {

                        const requoted = await callAIProvider({
                          ...openaiTextCallParams,
                          systemPrompt: `${openaiTextCallParams.systemPrompt}\n\n${REQUOTE_BEFORE_DEPOSIT_DIRECTIVE}`
                        })
                        if (!isDemoMode()) {
                          const { supabase } = await import('@/lib/supabase')
                          await logAIUsage(supabase, { botId: activeBot?.id, provider, model, usage: requoted.usage, source: 'simulator' })
                        }
                        return requoted.text
                      })
                      const aiText = await requoteWithoutForbiddenTopic(depositCorrectedText, async (directive) => {
                        const requoted = await callAIProvider({ ...openaiTextCallParams, systemPrompt: `${openaiTextCallParams.systemPrompt}\n\n${directive}` })
                        if (!isDemoMode()) {
                          const { supabase } = await import('@/lib/supabase')
                          await logAIUsage(supabase, { botId: activeBot?.id, provider, model, usage: requoted.usage, source: 'simulator' })
                        }
                        return requoted.text
                      })

                      if (!aiText?.trim()) {
                        const emptyErrorMsg = `La IA devolvió una respuesta vacía — posible corte por límite de tokens (maxTokens actual: ${act.maxTokens ?? 'default'}). Considera subir "Maximum number of output tokens" en esta acción.`
                        get().addSimulatorError(node.data.nodeName || 'Acción OpenAI', 'OpenAI API', emptyErrorMsg)
                        get().addInternalNote(conversationId, `⚠️ [IA]: No se envió ningún mensaje al cliente — ${emptyErrorMsg}`)
                      }
                      setResultCuf(aiText?.trim() ? applyFixedMarkers(await applyMediaMarkers(aiText)) : '')
                    }
                  } catch (err: any) {
                    const errorMsg = err.message || JSON.stringify(err)
                    get().addSimulatorError(node.data.nodeName || 'Acción OpenAI', 'OpenAI API', errorMsg)

                    get().addInternalNote(conversationId, `⚠️ [IA]: No se envió ningún mensaje al cliente — error al llamar a OpenAI: ${errorMsg}`)
                    setResultCuf('')
                  }
                }
              } else {

                if (act.type === 'addTag' && act.value) {
                  const tags = Array.from(new Set([...(updatedC.tags || []), act.value]))
                  get().updateContactTags(updatedC.id, tags)
                  updatedC.tags = tags
                }
                if (act.type === 'removeTag' && act.value) {
                  const tags = (updatedC.tags || []).filter(t => t !== act.value)
                  get().updateContactTags(updatedC.id, tags)
                  updatedC.tags = tags
                }
                if (act.type === 'setCUF' && act.key) {
                  const currentVal = String(updatedC.variables?.[act.key] || '')
                  let val = resolveTemplates(act.value || '', updatedC, userMessage)

                  const op = act.operation || 'Asignar A'
                  if (op === 'Anexar al final') {
                    val = currentVal + val
                  } else if (op === 'Anexar al inicio') {
                    val = val + currentVal
                  } else if (op === 'Limpiar') {
                    val = ''
                  }

                  get().updateContactVariables(updatedC.id, act.key, val)
                  updatedC.variables = { ...updatedC.variables, [act.key]: val }
                }
                if (act.type === 'clearCUF' && act.key) {
                  get().deleteContactVariable(updatedC.id, act.key)
                  const newVars = { ...updatedC.variables }
                  delete newVars[act.key]
                  updatedC.variables = newVars
                }
                if (act.type === 'startSequence' && act.value) {
                  import('@/lib/supabase').then(({ supabase }) => {
                    import('@/lib/sequences').then(({ enrollContactInSequenceById }) => {
                      enrollContactInSequenceById(supabase, act.value, updatedC.id, activeBot.id)
                    })
                  })
                  get().sendMessage(conversationId, 'bot', `⏱️ [Secuencia]: Contacto inscrito en la secuencia de mensajes.`)
                }
                if (act.type === 'pauseBot') {
                  get().changeConversationStatus(conversationId, 'open')
                  get().sendMessage(conversationId, 'bot', `⏸️ [Bot Pausado] Conversación en espera de agente.`)
                }
                if (act.type === 'closeConv') {
                  get().changeConversationStatus(conversationId, 'resolved')
                  get().sendMessage(conversationId, 'bot', `✅ [Conversación Cerrada] Marcada como resuelta.`)
                }
                if (act.type === 'notifyAdmins') {

                  const resolvedNotification = resolveTemplates(act.value || 'Mensaje de alerta del bot', updatedC, userMessage)
                  fetch('/api/notifications/notify-admins', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ botId: activeBot.id, admins: act.admins || [], message: resolvedNotification, conversationId })
                  }).catch(err => console.error('NOTIFY_ADMINS: Error calling notify-admins route:', err))
                }
                if (act.type === 'fbAnalytics') {
                  const event = act.value || 'Lead'
                  get().sendMessage(conversationId, 'bot', `📊 [Facebook Analytics]: Enviando evento "${event}"`)
                }
                if (act.type === 'customEvent') {
                  const eventName = act.value || 'evento_personalizado'
                  get().sendMessage(conversationId, 'bot', `📈 [Evento Guardado]: "${eventName}"`)
                }
                if (act.type === 'sms') {
                  const phone = act.phone || updatedC.whatsapp_id || '+34600000000'
                  const msg = act.value || 'Mensaje SMS de prueba'
                  get().sendMessage(conversationId, 'bot', `📱 [SMS Enviado a ${phone}]: "${msg}"`)
                }
                if (act.type === 'messenger') {
                  get().sendMessage(conversationId, 'bot', `💬 [Messenger Action]: Evento registrado en Messenger.`)
                }
                if (act.type === 'instagram') {
                  get().sendMessage(conversationId, 'bot', `📸 [Instagram Action]: Evento registrado en Instagram.`)
                }
                if (act.type === 'elevenlabs') {
                  const voiceText = act.value || 'Audio generado exitosamente'
                  get().sendMessage(conversationId, 'bot', `🔊 [Audio ElevenLabs]: Generando voz para "${voiceText}"`)
                }
                if (act.type === 'subscribeBroadcast') {
                  get().sendMessage(conversationId, 'bot', `📢 [Transmisión]: Suscrito a la lista de envíos automáticos.`)
                }
                if (act.type === 'unsubscribeBroadcast') {
                  get().sendMessage(conversationId, 'bot', `🔕 [Transmisión]: Dado de baja de todas las listas de envíos.`)
                }
                if (act.type === 'deleteUser') {
                  try {
                    const isDatabaseConversation = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(conversationId)
                    if (isDatabaseConversation && !isDemoMode()) {
                      const response = await fetch(`/api/inbox/conversations/${conversationId}`, { method: 'DELETE' })
                      const result = await response.json().catch(() => ({}))
                      if (!response.ok) throw new Error(result.error || 'No se pudo borrar el usuario.')
                    }

                    set(state => {
                      const removedConversationIds = new Set(
                        state.conversations
                          .filter(item => item.contact_id === updatedC.id)
                          .map(item => item.id)
                      )
                      return {
                        contacts: state.contacts.filter(item => item.id !== updatedC.id),
                        conversations: state.conversations.filter(item => item.contact_id !== updatedC.id),
                        messages: state.messages.filter(item => !removedConversationIds.has(item.conversation_id))
                      }
                    })
                  } catch (error: any) {
                    const message = error?.message || 'No se pudo borrar el usuario.'
                    get().addSimulatorError(node.data.nodeName || 'Borrar información del usuario', 'Privacidad', message)
                    get().sendMessage(conversationId, 'bot', `⚠️ [Privacidad]: ${message}`)
                  }
                  return
                }
                if (act.type === 'clearChatHistory') {
                  try {
                    const isDatabaseConversation = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(conversationId)
                    if (isDatabaseConversation && !isDemoMode()) {
                      const response = await fetch(`/api/inbox/conversations/${conversationId}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: 'clear-history' })
                      })
                      const result = await response.json().catch(() => ({}))
                      if (!response.ok) throw new Error(result.error || 'No se pudo borrar el historial.')
                    }

                    set(state => ({
                      messages: state.messages.filter(item => item.conversation_id !== conversationId),
                      conversations: state.conversations.map(item => item.id === conversationId
                        ? {
                            ...item,
                            currentNodeId: undefined,
                            status: 'bot',
                            last_message_preview: 'Historial borrado',
                            last_message_at: new Date().toISOString()
                          }
                        : item)
                    }))
                    get().sendMessage(conversationId, 'bot', `🧹 [Mensajes]: Historial de chat borrado con éxito.`)
                  } catch (error: any) {
                    const message = error?.message || 'No se pudo borrar el historial.'
                    get().addSimulatorError(node.data.nodeName || 'Borrar historial de mensajes', 'Mensajes', message)
                    get().sendMessage(conversationId, 'bot', `⚠️ [Mensajes]: ${message}`)
                  }
                  return
                }
                if (act.type === 'transferHuman') {
                  get().changeConversationStatus(conversationId, 'open')
                  get().sendMessage(conversationId, 'bot', `👤 [Transferido]: Conversación asignada a soporte humano.`)
                }
                if (act.type === 'transferBot') {
                  get().changeConversationStatus(conversationId, 'bot')
                  get().sendMessage(conversationId, 'bot', `🤖 [Transferido]: Conversación asignada al bot.`)
                }
                if (act.type === 'assignAdmin') {

                  const simBot = get().bots.find(b => b.id === get().activeBotId) || get().bots.find(b => b.status === 'active') || get().bots[0]
                  const simAdmins: any[] = Array.isArray(simBot?.settings?.admins) ? simBot!.settings.admins : []
                  const simIsRandom = act.value === '__random__'
                  const simRandomPoolNames: string[] = Array.isArray(act.admins) ? act.admins : []

                  const simTrimmedPoolNames = simRandomPoolNames.map(n => n.trim())
                  const simRandomPool = simRandomPoolNames.length > 0
                    ? simAdmins.filter((a: any) => simTrimmedPoolNames.includes((a.name || '').trim()))
                    : simAdmins
                  const simTargetAdmin = simIsRandom
                    ? (simRandomPool.length > 0 ? simRandomPool[Math.floor(Math.random() * simRandomPool.length)] : null)
                    : simAdmins.find((a: any) => a.id === act.value) || null
                  const simMessage = simTargetAdmin
                    ? `👥 [Simulación]: Asignado a ${simTargetAdmin.name || simTargetAdmin.email}${simIsRandom ? ' (al azar)' : ''}.`
                    : '⚠️ [Simulación]: No se encontró un administrador válido para asignar — revisa esta acción en el flujo.'
                  get().sendMessage(conversationId, 'bot', simMessage)
                }
                if (act.type === 'roundRobin') {
                  get().sendMessage(conversationId, 'bot', `🔄 [Round Robin]: Buscando operador disponible... Asignado.`)
                }
                if (act.type === 'removeTask') {
                  get().sendMessage(conversationId, 'bot', `❌ [Tarea Removida]`)
                }
                if (act.type === 'addNotes') {
                  const noteText = act.value || 'Contacto calificado'
                  get().sendMessage(conversationId, 'bot', `📝 [Nota Interna]: "${noteText}"`)
                }
                if (act.type === 'markFollowUp') {
                  const tags = Array.from(new Set([...(updatedC.tags || []), 'Seguimiento']))
                  get().updateContactTags(updatedC.id, tags)
                  updatedC.tags = tags
                  get().sendMessage(conversationId, 'bot', `⭐ [Marcado]: Conversación marcada como Continuación.`)
                }
                if (act.type === 'removeFollowUp') {
                  const tags = (updatedC.tags || []).filter(t => t !== 'Seguimiento')
                  get().updateContactTags(updatedC.id, tags)
                  updatedC.tags = tags
                  get().sendMessage(conversationId, 'bot', `☆ [Desmarcado]: Conversación removida de Continuación.`)
                }
                if (act.type === 'archive') {
                  get().sendMessage(conversationId, 'bot', `📥 [Archivado]: Conversación archivada.`)
                }
                if (act.type === 'unarchive') {
                  get().sendMessage(conversationId, 'bot', `📤 [Desarchivado]: Conversación desarchivada.`)
                }
                if (act.type === 'blockContact') {
                  get().sendMessage(conversationId, 'bot', `🚫 [Contacto Bloqueado]`)
                }
                if (act.type === 'pipelines') {
                  const stage = act.value || 'Etapa 1: Interesado'
                  get().sendMessage(conversationId, 'bot', `📋 [Pipelines]: Moviendo contacto a la etapa "${stage}"`)
                }
                if (act.type === 'sheets') {
                  const actionName = act.value || 'Enviar datos'
                  const sheetName = act.sheetName || 'Hoja1'
                  const sheetMeta = (activeBot.settings?.googleSheetsList || []).find((s: any) => s.id === act.sheetId)
                  get().sendMessage(conversationId, 'bot', `📊 [Google Sheets]: Ejecutando "${actionName}" en la hoja "${sheetName}"`)

                  if (!sheetMeta) {
                    get().sendMessage(conversationId, 'bot', `⚠️ [Google Sheets]: No hay una hoja de Google seleccionada.`)
                  } else if (actionName === 'Obtener Fila' || actionName === 'Obtener múltiples filas' || actionName === 'Obtener Fila Aleatoria') {
                    try {
                      const match = sheetMeta.url.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)
                      if (!match) throw new Error('URL de la hoja inválida')
                      const spreadsheetId = match[1]
                      let url = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:json&tq=select%20*`
                      if (sheetName && sheetName.trim()) url += `&sheet=${encodeURIComponent(sheetName.trim())}`
                      const res = await fetch(url)
                      if (!res.ok) throw new Error('No se pudo leer la hoja. ¿Es pública?')
                      const text = await res.text()
                      const jsonMatch = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\);?\s*$/)
                      if (!jsonMatch) throw new Error('Formato de respuesta inesperado')
                      const sheetData = JSON.parse(jsonMatch[1])
                      if (sheetData.status !== 'ok') throw new Error(sheetData.errors?.[0]?.message || 'Error al leer la hoja')

                      const cols: any[] = sheetData.table?.cols || []
                      const rowsRaw: any[] = sheetData.table?.rows || []
                      const parsedNumHeaders: number = sheetData.table?.parsedNumHeaders ?? 1

                      let headers: string[]
                      let dataRows: any[]
                      if (parsedNumHeaders >= 1) {
                        headers = cols.map((c: any) => (c.label && c.label.trim()) ? c.label.trim() : '')
                        dataRows = rowsRaw
                      } else {
                        headers = (rowsRaw[0]?.c || []).map((cell: any) => cell?.v?.toString()?.trim() || '')
                        dataRows = rowsRaw.slice(1)
                      }

                      const rowObjects = dataRows.map((r: any) => {
                        const obj: Record<string, any> = {}
                        headers.forEach((h, i) => {
                          if (!h) return
                          const cell = r.c?.[i]
                          obj[h] = cell?.f ?? cell?.v ?? ''
                        })
                        return obj
                      })

                      const filters = act.lookupFilters || []
                      const matchedRows = filters.length > 0
                        ? rowObjects.filter((rowObj: Record<string, any>) =>
                            filters.every((f: any) => evaluateCondition(rowObj[f.col], f.op, resolveTemplates(f.val || '', updatedC, userMessage)))
                          )
                        : rowObjects

                      const applyColMapping = (row: Record<string, any>) => {
                        const colMapping = act.colMapping || {}
                        Object.entries(colMapping).forEach(([col, cufTemplate]) => {
                          const cufKeyMatch = String(cufTemplate || '').match(/\{\{(.+?)\}\}/)
                          const cufKey = cufKeyMatch ? cufKeyMatch[1] : null
                          if (cufKey && row[col] !== undefined) {
                            get().updateContactVariables(updatedC.id, cufKey, row[col])
                            updatedC.variables = { ...updatedC.variables, [cufKey]: row[col] }
                          }
                        })
                      }

                      if (actionName === 'Obtener múltiples filas') {
                        const maxRowsNum = parseInt(act.maxRows, 10)
                        const limitedRows = matchedRows.slice(0, isNaN(maxRowsNum) ? matchedRows.length : maxRowsNum)
                        if (act.saveField) {
                          get().updateContactVariables(updatedC.id, act.saveField, JSON.stringify(limitedRows))
                          updatedC.variables = { ...updatedC.variables, [act.saveField]: JSON.stringify(limitedRows) }
                        }
                        get().sendMessage(conversationId, 'bot', `📊 [Google Sheets]: Se encontraron ${limitedRows.length} fila(s) coincidente(s).`)
                      } else {
                        const row = actionName === 'Obtener Fila Aleatoria'
                          ? matchedRows[Math.floor(Math.random() * matchedRows.length)]
                          : matchedRows[0]
                        if (row) {
                          applyColMapping(row)
                          get().sendMessage(conversationId, 'bot', `📊 [Google Sheets]: Fila encontrada. Datos guardados en los campos personalizados.`)
                        } else {
                          get().sendMessage(conversationId, 'bot', `📊 [Google Sheets]: No se encontró ninguna fila que coincida con los filtros.`)
                        }
                      }
                    } catch (err: any) {
                      const errorMsg = err.message || JSON.stringify(err)
                      get().addSimulatorError(node.data.nodeName || 'Acción Google Sheets', 'Google Sheets', errorMsg)
                      get().sendMessage(conversationId, 'bot', `⚠️ [Google Sheets] Error: ${errorMsg}`)
                    }
                  } else if (['Enviar datos', 'Actualizar Fila', 'Vaciar Fila'].includes(actionName)) {
                    try {
                      const colMapping = act.colMapping || {}
                      const writeValues: Record<string, string> = {}
                      Object.entries(colMapping).forEach(([col, template]) => {
                        writeValues[col] = resolveTemplates(String(template || ''), updatedC, userMessage)
                      })
                      const resolvedFilters = (act.lookupFilters || []).map((f: any) => ({
                        col: f.col,
                        op: f.op,
                        val: resolveTemplates(f.val || '', updatedC, userMessage)
                      }))

                      const res = await fetch('/api/google-sheets/execute', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          action: actionName,
                          sheetUrl: sheetMeta.url,
                          sheetName,
                          lookupFilters: resolvedFilters,
                          values: writeValues,
                          botId: activeBot.id
                        })
                      })
                      const data = await res.json()
                      if (!res.ok || data.error) throw new Error(data.error || 'Error al escribir en Google Sheets')

                      if (data.ok === false) {
                        get().sendMessage(conversationId, 'bot', `📊 [Google Sheets]: ${data.message || 'No se encontró ninguna fila que coincida con los filtros.'}`)
                      } else {
                        get().sendMessage(conversationId, 'bot', `📊 [Google Sheets]: "${actionName}" ejecutado con éxito en la hoja "${sheetName}".`)
                      }
                    } catch (err: any) {
                      const errorMsg = err.message || JSON.stringify(err)
                      get().addSimulatorError(node.data.nodeName || 'Acción Google Sheets', 'Google Sheets', errorMsg)
                      get().sendMessage(conversationId, 'bot', `⚠️ [Google Sheets] Error: ${errorMsg}`)
                    }
                  }
                }

                const LINK_CALENDAR_ACTIONS = ['Enviar enlace de reserva', 'Enviar enlace de cancelación', 'Enviar enlace de reagendado']
                if (act.type === 'calendar' && LINK_CALENDAR_ACTIONS.includes(act.value || 'Crear evento en calendario')) {
                  if (!act.bookingEventTypeId) {
                    get().sendMessage(conversationId, 'bot', `⚠️ [Google Calendar]: No se ha configurado un tipo de evento para el enlace.`)
                  } else {

                    const isCancel = act.value === 'Enviar enlace de cancelación'
                    const isReschedule = act.value === 'Enviar enlace de reagendado'
                    const link = (isCancel || isReschedule)
                      ? `${APP_BASE_URL}/booking/manage/${activeBot?.id}/${act.bookingEventTypeId}?contact=${updatedC.id}${isReschedule ? '&action=reschedule' : ''}`
                      : `${APP_BASE_URL}/book/${activeBot?.id}/${act.bookingEventTypeId}?contact=${updatedC.id}`
                    const defaultMessage = isCancel
                      ? 'Si necesitas cancelar tu cita, hazlo aquí: {{link}}'
                      : isReschedule
                        ? '¿Necesitas cambiar tu cita? Reagenda aquí: {{link}}'
                        : '¡Agenda tu cita aquí! {{link}}'
                    const template = act.linkMessage || defaultMessage
                    const resolved = resolveTemplates(template, updatedC, userMessage).replace('{{link}}', link)
                    get().sendMessage(conversationId, 'bot', resolved)
                  }
                }

                if (act.type === 'calendar' && !LINK_CALENDAR_ACTIONS.includes(act.value || 'Crear evento en calendario')) {
                  const calAction = act.value || 'Crear evento en calendario'
                  const title = resolveTemplates(act.eventTitle || 'Reunión con {{first_name}}', updatedC, userMessage)
                  const dateTimeRaw = resolveTemplates(act.eventDateTime || '{{fecha_y_hora}}', updatedC, userMessage)
                  const parsedDate = parseDate(dateTimeRaw)
                  get().sendMessage(conversationId, 'bot', `📅 [Google Calendar]: Ejecutando "${calAction}"...`)

                  if (calAction === 'Crear evento en calendario' && !parsedDate) {
                    get().sendMessage(conversationId, 'bot', `⚠️ [Google Calendar]: No se pudo interpretar la fecha/hora ("${dateTimeRaw}"). El evento no fue creado.`)
                  } else {
                    try {
                      const res = await fetch('/api/google-calendar/events', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          connectionId: act.calendarConnectionId || undefined,
                          botId: activeBot?.id,
                          action: calAction,
                          title,
                          startISO: parsedDate ? parsedDate.toISOString() : undefined,
                          durationMinutes: act.eventDuration || 30
                        })
                      })
                      const data = await res.json()
                      if (!res.ok || data.error) throw new Error(data.error || 'Error al ejecutar la acción de calendario')

                      if (calAction === 'Crear evento en calendario') {
                        get().sendMessage(conversationId, 'bot', `📅 [Google Calendar]: Evento "${title}" creado con éxito para el ${parsedDate!.toLocaleString('es-MX')}.`)
                      } else if (calAction === 'Cancelar evento en calendario') {
                        if (data.ok === false) {
                          get().sendMessage(conversationId, 'bot', `📅 [Google Calendar]: ${data.message}`)
                        } else {
                          get().sendMessage(conversationId, 'bot', `📅 [Google Calendar]: Evento "${data.cancelledTitle}" cancelado.`)
                        }
                      } else if (calAction === 'Buscar eventos del día') {
                        const events = data.events || []
                        if (events.length === 0) {
                          get().sendMessage(conversationId, 'bot', `📅 [Google Calendar]: No hay eventos para ese día.`)
                        } else {
                          const list = events.map((e: any) => `• ${e.summary} — ${new Date(e.start).toLocaleString('es-MX')}`).join('\n')
                          get().sendMessage(conversationId, 'bot', `📅 [Google Calendar]: Eventos encontrados:\n${list}`)
                        }
                      }
                    } catch (err: any) {
                      const errorMsg = err.message || JSON.stringify(err)
                      get().addSimulatorError(node.data.nodeName || 'Acción Google Calendar', 'Google Calendar', errorMsg)
                      get().sendMessage(conversationId, 'bot', `⚠️ [Google Calendar] Error: ${errorMsg}`)
                    }
                  }
                }
              }

              await runActions(index + 1, updatedC)
            }

            await runActions(0, updatedContact)
            return
          }

          if (node.type === 'conditionNode') {
            const branches = getConditionBranches(node.data)
            let matchedHandle = 'false'
            for (const branch of branches) {
              const conds = Array.isArray(branch.conditions) ? branch.conditions : []
              if (conds.length === 0) continue
              const results = conds.map(c => evaluateCondition(resolveVariableValue(c.variable || '', currentContact, userMessage), c.condition || 'igual a', c.value || ''))
              const matched = branch.logic === 'OR' ? results.some(Boolean) : results.every(Boolean)
              if (matched) { matchedHandle = branch.id; break }
            }

            const next = getNextNode(node.id, matchedHandle);
            if (next) {
              await execute(next, currentContact);
            }
            return;
          }

          if (node.type === 'waitNode') {
            const seconds = Number(node.data.seconds || 5)
            get().sendMessage(conversationId, 'bot', `⏳ [Espere ${seconds} segundos...]`)
            const next = getNextNode(node.id)
            if (next) {
              setTimeout(async () => {
                const refreshedContact = get().contacts.find(c => c.id === currentContact.id) || currentContact
                await execute(next, refreshedContact)
              }, seconds * 1000)
            }
            return
          }

          if (node.type === 'emailNode') {
            let to = resolveTemplates(node.data.to || currentContact.email || 'cliente@mail.com', currentContact, userMessage)
            let subject = resolveTemplates(node.data.subject || 'Sin asunto', currentContact, userMessage)

            get().sendMessage(conversationId, 'bot', `📧 [Simulación: Correo enviado a ${to} con asunto "${subject}"]`)
            const next = getNextNode(node.id)
            if (next) {
              await execute(next, currentContact)
            }
            return
          }

          if (node.type === 'splitNode') {
            const isA = Math.random() < 0.5
            const next = getNextNode(node.id, isA ? 'pathA' : 'pathB')
            if (next) {
              await execute(next, currentContact)
            } else {
              const fallbackNext = getNextNode(node.id)
              if (fallbackNext) await execute(fallbackNext, currentContact)
            }
            return
          }

          let botReply = ''
          let nodeAttachments: Attachment[] = []
          let nodeButtons: MessageButton[] = []

          if (node.type === 'messageNode') {
            botReply = node.data.message || ''
            if (node.data.attachments && Array.isArray(node.data.attachments)) {
              nodeAttachments = node.data.attachments
            } else if (node.data.attachmentUrl && node.data.attachmentType) {
              nodeAttachments = [{ url: node.data.attachmentUrl, type: node.data.attachmentType as any, name: node.data.attachmentName }]
            }
            if (Array.isArray(node.data.buttons)) {
              nodeButtons = linkBookingButtonsToContact(node.data.buttons.filter((b: MessageButton) => b.label?.trim()).slice(0, 3), currentContact.id)
            }
          } else if (node.type === 'inputNode') {
            botReply = node.data.message || 'Por favor ingresa tu respuesta:'
          } else if (node.type === 'aiNode') {
            botReply = `[Respuesta inteligente GPT/Gemini] Procesando tu mensaje "${userMessage}". Escribe "humano" para hablar con un agente.`
          } else {
            botReply = '¿En qué más te puedo colaborar?'
          }

          botReply = resolveTemplates(botReply, currentContact, userMessage)

          if (depositGuardrailEnabled && asksForDeposit(botReply) && !hasPriceIndicator(botReply) && !conversationHasPrice()) {
            get().addInternalNote(conversationId, `⚠️ [Guardarraíl de anticipo]: se bloqueó un mensaje que pedía el anticipo/adelanto sin haber dado un precio en esta conversación. Manda tú el precio y confirma el anticipo con el cliente.\n\nMensaje bloqueado (para diagnosticar por qué se activó):\n"${botReply.trim()}"`)
            botReply = ''
          }
          if (botReply.trim() || nodeAttachments.length > 0) {
            get().sendMessage(conversationId, 'bot', botReply, nodeAttachments, undefined, undefined, nodeButtons)
            const sentImage = nodeAttachments.find(a => a.type === 'image')
            if (sentImage?.url) turnSentImages.push({ url: sentImage.url, name: sentImage.name })
          }

          if (node.type !== 'inputNode' && nodeButtons.length === 0) {
            const next = getNextNode(node.id)
            if (next) {
              const refreshedContact = get().contacts.find(c => c.id === currentContact.id) || currentContact
              await execute(next, refreshedContact)
            }
          }
        }

        const pendingCollectRaw = contact.variables?.['__pendingTriggerCollect']
        if (pendingCollectRaw) {
          try {
            const pending = JSON.parse(pendingCollectRaw)
            const pendingTrigger = (state.aiTriggers || []).find(t => t.id === pending.triggerId)
            const rawCufs: any[] = pendingTrigger?.cufsToCollect || []
            const normalizedCufs = rawCufs.map((f: any) => typeof f === 'string' ? { key: f, question: '' } : f)
            const remainingKeys: string[] = pending.remainingKeys || []
            const currentCuf = normalizedCufs.find(f => f.key === remainingKeys[0])
            if (pendingTrigger && currentCuf) {
              let valToSave = hasAttachment ? mediaUrl : lastMessageLine(userMessage)
              if (!hasAttachment) {
                const { validateCufValue } = await import('@/lib/cognitiveTools')

                if (currentCuf.validation && currentCuf.validation !== 'none') {
                  const lines = userMessage.split('\n').map((l: string) => l.trim()).filter(Boolean)
                  for (let i = lines.length - 1; i >= 0; i--) {
                    if (!validateCufValue(lines[i], currentCuf.validation)) { valToSave = lines[i]; break }
                  }
                }
                const validationError = validateCufValue(valToSave, currentCuf.validation)
                if (validationError) {
                  get().sendMessage(conversationId, 'bot', `${validationError} (${currentCuf.question?.trim() || `¿Cuál es tu ${currentCuf.key}?`})`)
                  return
                }
              }
              get().updateContactVariables(contact.id, currentCuf.key, valToSave)
              let rest = remainingKeys.slice(1)

              const restFields = rest.map(k => normalizedCufs.find(f => f.key === k)).filter(Boolean) as any[]
              const aiSearchRest = restFields.filter(f => f.aiSearch)
              if (aiSearchRest.length > 0) {
                const { resolveToolProviderModel } = await import('@/lib/aiProviders')
                const restToolCfg = resolveToolProviderModel(activeBot.settings, 'aiTriggers')
                if (restToolCfg) {
                  const { extractTriggerCufs } = await import('@/lib/cognitiveTools')
                  const fullHistory = get().messages
                    .filter(m => m.conversation_id === conversationId && !m.is_internal_note && (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && m.content?.trim())
                    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
                    .slice(-40)
                    .map(m => ({ role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' as const : 'user' as const, content: m.content }))
                  const extracted = await extractTriggerCufs(restToolCfg, aiSearchRest, fullHistory, userMessage)
                  for (const [key, value] of Object.entries(extracted)) {
                    get().updateContactVariables(contact.id, key, value)
                  }
                  const freshContact2 = get().contacts.find(c => c.id === contact.id) || contact
                  rest = rest.filter(k => !freshContact2.variables?.[k]?.toString()?.trim())
                }
              }
              if (rest.length > 0) {
                const nextCuf = normalizedCufs.find(f => f.key === rest[0])
                get().updateContactVariables(contact.id, '__pendingTriggerCollect', JSON.stringify({ triggerId: pending.triggerId, remainingKeys: rest }))
                get().sendMessage(conversationId, 'bot', nextCuf?.question?.trim() || `¿Cuál es tu ${rest[0]}?`)
                return
              }
              get().updateContactVariables(contact.id, '__pendingTriggerCollect', '')

              const targetFlow = state.flows[pendingTrigger.targetNodeId]
              if (!targetFlow) {
                get().addSimulatorError('Disparadores de IA', pendingTrigger.name, `El disparador "${pendingTrigger.name}" tiene un destino inválido (targetNodeId no corresponde a ningún flujo) — revísalo en Centro de IA → Disparadores.`)
              }
              if (targetFlow) {
                set({ activeFlowId: targetFlow.id })
                set((state) => ({
                  conversations: state.conversations.map(c => c.id === conversationId ? { ...c, currentNodeId: undefined } : c)
                }))
                flow = { nodes: targetFlow.nodes || [], edges: targetFlow.edges || [], startNodeId: targetFlow.startNodeId }
                const newStartNode = (flow.startNodeId && flow.nodes.find(n => n.id === flow.startNodeId))
                  || flow.nodes.find(n => n.type === 'startNode')
                  || flow.nodes[0]
                if (newStartNode) {
                  const refreshedContact = get().contacts.find(c => c.id === contact.id) || contact
                  execute(newStartNode, refreshedContact)
                }
              }
              return
            }

            get().updateContactVariables(contact.id, '__pendingTriggerCollect', '')
          } catch {
            get().updateContactVariables(contact.id, '__pendingTriggerCollect', '')
          }
        }

        const cleanMsg = userMessage.trim().toLowerCase()

        const matchedKeywordRule = (activeBot.settings?.keywordsList || []).find((k: any) => {
          if (!k.active) return false
          const triggerClean = k.trigger.trim().toLowerCase()
          return cleanMsg === triggerClean || cleanMsg.includes(triggerClean)
        })

        const aiTriggersForBot = (state.aiTriggers || []).filter(t => t.bot_id === activeBot.id)
        let matchedTrigger: any = null

        let triggerToolCfg: any = null
        let triggerHistory: { role: 'user' | 'assistant'; content: string }[] = []
        if (aiTriggersForBot.length > 0) {
          const [{ matchAiTrigger }, { resolveToolProviderModel }] = await Promise.all([
            import('@/lib/cognitiveTools'),
            import('@/lib/aiProviders')
          ])
          triggerToolCfg = resolveToolProviderModel(activeBot.settings, 'aiTriggers')
          if (triggerToolCfg) {
            triggerHistory = get().messages
              .filter(m => m.conversation_id === conversationId && !m.is_internal_note && (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && m.content?.trim())
              .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
              .slice(-8)
              .map(m => ({ role: (m.sender === 'bot' || m.sender === 'operator') ? 'assistant' as const : 'user' as const, content: m.content }))
            const todayWeekday = new Intl.DateTimeFormat('es-MX', { weekday: 'long', timeZone: businessTimezone }).format(new Date())
            const todayDateLabel = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: businessTimezone }).format(new Date())
            const matchedId = await matchAiTrigger(triggerToolCfg, userMessage, triggerHistory, aiTriggersForBot, (err) => {
              get().addInternalNote(conversationId, `⚠️ [Disparadores de IA]: falló la evaluación (${err instanceof Error ? err.message : String(err)}) — no se activó ningún disparador este turno.`)
            }, contact.variables?.['analisis_conversacion'], `${todayWeekday} ${todayDateLabel}`)
            matchedTrigger = matchedId ? aiTriggersForBot.find(t => t.id === matchedId) || null : null
          } else {
            matchedTrigger = aiTriggersForBot.find(t => {
              const triggerNameClean = t.name.toLowerCase().replace(/_/g, ' ').trim()
              if (cleanMsg === triggerNameClean) return true
              if (cleanMsg.includes(triggerNameClean)) return true
              const triggerWords = triggerNameClean.split(/\s+/).filter(w => w.length > 2)
              return triggerWords.length > 0 && triggerWords.every(w => cleanMsg.includes(w))
            }) || null
          }
        }

        if (matchedKeywordRule) {
          if (matchedKeywordRule.reply.startsWith('Flow: ')) {
            const flowName = matchedKeywordRule.reply.replace('Flow: ', '')
            const targetFlow = Object.values(state.flows || {}).find(f => f.bot_id === activeBot.id && f.name === flowName)
            if (targetFlow) {

              set({
                activeFlowId: targetFlow.id
              })
              set((state) => ({
                conversations: state.conversations.map(c =>
                  c.id === conversationId
                    ? { ...c, currentNodeId: undefined }
                    : c
                )
              }))

              flow = {
                nodes: targetFlow.nodes || [],
                edges: targetFlow.edges || [],
                startNodeId: targetFlow.startNodeId
              }

              const getNewRootNode = () => {
                const nodes = flow.nodes || []
                if (flow.startNodeId) {
                  const userStartNode = nodes.find(n => n.id === flow.startNodeId)
                  if (userStartNode) return userStartNode
                }
                const systemStartNode = nodes.find(n => n.type === 'startNode')
                if (systemStartNode) return systemStartNode
                return nodes[0]
              }

              const newStartNode = getNewRootNode()
              if (newStartNode) {
                const refreshedContact = get().contacts.find(c => c.id === contact.id) || contact
                execute(newStartNode, refreshedContact)
                return
              }
            }
          } else {

            get().sendMessage(conversationId, 'bot', matchedKeywordRule.reply)
            return
          }
        }

        if (matchedTrigger) {
          const rawTriggerCufs: any[] = matchedTrigger.cufsToCollect || []
          const normalizedTriggerCufs = rawTriggerCufs.map((f: any) => typeof f === 'string' ? { key: f, question: '' } : f)

          let pendingTriggerCufs = normalizedTriggerCufs.filter((f: any) => !contact.variables?.[f.key]?.toString()?.trim())
          const aiSearchFields = normalizedTriggerCufs.filter((f: any) => f.aiSearch)
          if (aiSearchFields.length > 0 && triggerToolCfg) {
            const { extractTriggerCufs } = await import('@/lib/cognitiveTools')
            const extracted = await extractTriggerCufs(triggerToolCfg, aiSearchFields, triggerHistory, userMessage)
            for (const [key, value] of Object.entries(extracted)) {
              get().updateContactVariables(contact.id, key, value)
            }
            const freshContact = get().contacts.find(c => c.id === contact.id) || contact
            pendingTriggerCufs = normalizedTriggerCufs.filter((f: any) => !freshContact.variables?.[f.key]?.toString()?.trim())
          }

          if (pendingTriggerCufs.length > 0) {

            get().updateContactVariables(contact.id, '__pendingTriggerCollect', JSON.stringify({
              triggerId: matchedTrigger.id,
              remainingKeys: pendingTriggerCufs.map((f: any) => f.key)
            }))
            if (matchedTrigger.outputMessage?.trim()) {
              get().sendMessage(conversationId, 'bot', matchedTrigger.outputMessage.trim())
            }
            get().sendMessage(conversationId, 'bot', pendingTriggerCufs[0].question?.trim() || `¿Cuál es tu ${pendingTriggerCufs[0].key}?`)
            return
          }

          const targetFlow = state.flows[matchedTrigger.targetNodeId]
          if (!targetFlow) {
            get().addSimulatorError('Disparadores de IA', matchedTrigger.name, `El disparador "${matchedTrigger.name}" tiene un destino inválido (targetNodeId no corresponde a ningún flujo) — revísalo en Centro de IA → Disparadores.`)
          }
          if (targetFlow) {

            set({
              activeFlowId: targetFlow.id
            })
            set((state) => ({
              conversations: state.conversations.map(c =>
                c.id === conversationId
                  ? { ...c, currentNodeId: undefined }
                  : c
              )
            }))

            if (matchedTrigger.outputMessage?.trim()) {
              get().sendMessage(conversationId, 'bot', matchedTrigger.outputMessage.trim())
            }

            flow = {
              nodes: targetFlow.nodes || [],
              edges: targetFlow.edges || [],
              startNodeId: targetFlow.startNodeId
            }

            const getNewRootNode = () => {
              const nodes = flow.nodes || []
              if (flow.startNodeId) {
                const userStartNode = nodes.find(n => n.id === flow.startNodeId)
                if (userStartNode) return userStartNode
              }
              const systemStartNode = nodes.find(n => n.type === 'startNode')
              if (systemStartNode) return systemStartNode
              return nodes[0]
            }

            const newStartNode = getNewRootNode()
            if (newStartNode) {
              const refreshedContact = get().contacts.find(c => c.id === contact.id) || contact
              execute(newStartNode, refreshedContact)
              return
            }
          }
        }

        if (isRestarting) {
          execute(currentNode, contact)
        } else if (currentNode.type === 'inputNode') {
          const varName = currentNode.data.variable || 'input_usuario'
          const valToSave = hasAttachment ? mediaUrl : lastMessageLine(userMessage)
          get().updateContactVariables(contact.id, varName, valToSave)
          const next = getNextNode(currentNode.id)
          if (next) {
            const refreshedContact = get().contacts.find(c => c.id === contact.id) || contact
            execute(next, refreshedContact)
          } else {
            execute(startNode, contact)
          }
        } else if (currentNode.type === 'messageNode' && Array.isArray(currentNode.data?.buttons) && currentNode.data.buttons.length > 0) {
          const nodeButtons: MessageButton[] = currentNode.data.buttons
          const cleanReply = userMessage.trim().toLowerCase()
          const matchedButton = nodeButtons.find(b => (b.label || '').trim().toLowerCase() === cleanReply)
            || nodeButtons.find(b => cleanReply && (b.label || '').trim().toLowerCase().includes(cleanReply))

          let contactForContinuation = contact
          if ((matchedButton as any)?.action === 'runAction') {
            const mb: any = matchedButton
            if (mb.runActionType === 'addTag' && mb.runActionValue) {
              get().updateContactTags(contact.id, Array.from(new Set([...(contact.tags || []), mb.runActionValue])))
            } else if (mb.runActionType === 'removeTag' && mb.runActionValue) {
              get().updateContactTags(contact.id, (contact.tags || []).filter(t => t !== mb.runActionValue))
            } else if (mb.runActionType === 'setCUF' && mb.runActionKey) {
              get().updateContactVariables(contact.id, mb.runActionKey, resolveTemplates(mb.runActionValue || '', contact, userMessage))
            }
            contactForContinuation = get().contacts.find(c => c.id === contact.id) || contact
          }

          if (matchedButton?.action === 'flow' && matchedButton.flowId && state.flows[matchedButton.flowId]) {
            const targetFlow = state.flows[matchedButton.flowId]
            set({ activeFlowId: targetFlow.id })
            set((state) => ({
              conversations: state.conversations.map(c => c.id === conversationId ? { ...c, currentNodeId: undefined } : c)
            }))
            flow = { nodes: targetFlow.nodes || [], edges: targetFlow.edges || [], startNodeId: targetFlow.startNodeId }
            const newStart = (flow.startNodeId && flow.nodes.find(n => n.id === flow.startNodeId)) || flow.nodes.find(n => n.type === 'startNode') || flow.nodes[0]
            if (newStart) {
              const refreshedContact = get().contacts.find(c => c.id === contact.id) || contact
              execute(newStart, refreshedContact)
            }
          } else if ((matchedButton as any)?.action === 'step' && (matchedButton as any).targetNodeId) {

            const target = flow.nodes.find(n => n.id === (matchedButton as any).targetNodeId)
            execute(target || startNode, contactForContinuation)
          } else if ((matchedButton as any)?.action === 'externalStep' && (matchedButton as any).flowId && (matchedButton as any).targetNodeId && state.flows[(matchedButton as any).flowId]) {
            const mb: any = matchedButton
            const targetFlow = state.flows[mb.flowId]
            set({ activeFlowId: targetFlow.id })
            set((state) => ({
              conversations: state.conversations.map(c => c.id === conversationId ? { ...c, currentNodeId: undefined } : c)
            }))
            flow = { nodes: targetFlow.nodes || [], edges: targetFlow.edges || [], startNodeId: targetFlow.startNodeId }
            const target = flow.nodes.find(n => n.id === mb.targetNodeId)
            execute(target || startNode, contactForContinuation)
          } else {

            const next = getNextNode(currentNode.id, matchedButton?.id)
            if (next) {
              execute(next, contactForContinuation)
            } else {
              execute(startNode, contactForContinuation)
            }
          }
        } else {
          const next = getNextNode(currentNode.id)
          if (next) {
            execute(next, contact)
          } else {
            execute(startNode, contact)
          }
        }
      },

      createBroadcast: async (broadcastType, flowIdOrTemplateName, conditions, templateInfo) => {
        const id = 'broad-' + uuidv4().substring(0, 8)
        const state0 = get()
        const botId = state0.activeBotId
        const flow = broadcastType === 'active_24h' ? state0.flows?.[flowIdOrTemplateName] : undefined
        const autoName = broadcastType === 'template'
          ? `Plantilla ${flowIdOrTemplateName} - ${new Date().toLocaleDateString('es-MX')}`
          : `Activos 24h - ${new Date().toLocaleDateString('es-MX')}`

        const newBroadcast: Broadcast = {
          id,
          name: autoName,
          tag: 'all',
          message: broadcastType === 'template' ? flowIdOrTemplateName : (flow ? flow.name : flowIdOrTemplateName),
          status: 'sending',
          sent_count: 0,
          failed_count: 0,
          total_contacts: 0,
          created_at: new Date().toISOString(),
          broadcast_type: broadcastType,
          flow_id: broadcastType === 'active_24h' ? flowIdOrTemplateName : undefined,
          template_name: broadcastType === 'template' ? flowIdOrTemplateName : undefined,
          template_language: templateInfo?.language,
          conditions
        }

        set((state) => ({ broadcasts: [...state.broadcasts, newBroadcast] }))

        if (!botId) {
          set((state) => ({
            broadcasts: state.broadcasts.map(b => b.id === id
              ? { ...b, status: 'failed', error: 'No hay una cuenta activa.' }
              : b)
          }))
          return
        }

        try {
          const res = await fetch('/api/broadcasts/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              botId,
              broadcastType,
              flowId: broadcastType === 'active_24h' ? flowIdOrTemplateName : undefined,
              templateName: broadcastType === 'template' ? flowIdOrTemplateName : undefined,
              templateLanguage: templateInfo?.language,
              templateComponents: templateInfo?.components,
              conditions
            })
          })
          const result = await res.json().catch(() => ({}))
          if (!res.ok) {
            set((state) => ({
              broadcasts: state.broadcasts.map(b => b.id === id
                ? { ...b, status: 'failed', error: result.error || 'No se pudo enviar la retransmisión.' }
                : b)
            }))
            return
          }
          set((state) => ({
            broadcasts: state.broadcasts.map(b => b.id === id
              ? {
                  ...b,
                  status: result.failed > 0 && result.sent === 0 ? 'failed' : 'completed',
                  sent_count: result.sent || 0,
                  failed_count: result.failed || 0,
                  total_contacts: result.total || 0
                }
              : b)
          }))
        } catch (err: any) {
          set((state) => ({
            broadcasts: state.broadcasts.map(b => b.id === id
              ? { ...b, status: 'failed', error: err?.message || 'No se pudo enviar la retransmisión.' }
              : b)
          }))
        }
      },
      addCuf: async (key, type, description = '') => {
        const cleanKey = key.trim().toLowerCase().replace(/\s+/g, '_')
        if (!cleanKey) return
        const state0 = get()
        const botId = state0.activeBotId
        if (!botId) return

        const visibleToThisBot = state0.cufs.filter(c => !c.bot_id || c.bot_id === botId)
        if (visibleToThisBot.some(c => c.key === cleanKey)) return

        const newCuf: CUF = { key: cleanKey, type, description, bot_id: botId }
        set((state) => ({ cufs: [...state.cufs, newCuf] }))

        if (isDemoMode()) return

        try {
          const { supabase } = await import('@/lib/supabase')
          const { error } = await supabase.from('cufs').insert({ bot_id: botId, key: cleanKey, type, description })
          if (error) console.error('Error saving CUF to Supabase:', error)
        } catch (e) {
          console.error('Exception saving CUF to Supabase:', e)
        }
      },

      deleteCuf: async (key) => {
        const state0 = get()
        const botId = state0.activeBotId

        const target = state0.cufs.find(c => c.key === key && c.bot_id === botId)
        if (!target) return

        set((state) => ({
          cufs: state.cufs.filter(c => !(c.key === key && c.bot_id === botId))
        }))

        if (isDemoMode()) return

        try {
          const { supabase } = await import('@/lib/supabase')
          const { error } = await supabase.from('cufs').delete().eq('bot_id', botId).eq('key', key)
          if (error) console.error('Error deleting CUF from Supabase:', error)
        } catch (e) {
          console.error('Exception deleting CUF from Supabase:', e)
        }
      },

      createMediaFolder: async (botId, name) => {
        const cleanName = name.trim()
        if (!cleanName) return
        const newFolder: MediaFolder = { id: uuidv4(), bot_id: botId, name: cleanName, created_at: new Date().toISOString() }
        set((state) => ({ mediaFolders: [...state.mediaFolders, newFolder] }))
        if (isDemoMode()) return
        try {
          const { supabase } = await import('@/lib/supabase')
          const { error } = await supabase.from('media_folders').insert({ id: newFolder.id, bot_id: botId, name: cleanName })
          if (error) console.error('Error creando carpeta de Medios:', error)
        } catch (e) {
          console.error('Excepción creando carpeta de Medios:', e)
        }
      },

      renameMediaFolder: async (folderId, name) => {
        const cleanName = name.trim()
        if (!cleanName) return
        set((state) => ({
          mediaFolders: state.mediaFolders.map(f => f.id === folderId ? { ...f, name: cleanName } : f)
        }))
        if (isDemoMode()) return
        try {
          const { supabase } = await import('@/lib/supabase')
          const { error } = await supabase.from('media_folders').update({ name: cleanName, updated_at: new Date().toISOString() }).eq('id', folderId)
          if (error) console.error('Error renombrando carpeta de Medios:', error)
        } catch (e) {
          console.error('Excepción renombrando carpeta de Medios:', e)
        }
      },

      deleteMediaFolder: async (folderId) => {
        set((state) => ({
          mediaFolders: state.mediaFolders.filter(f => f.id !== folderId),
          mediaItems: state.mediaItems.map(m => m.folder_id === folderId ? { ...m, folder_id: null } : m)
        }))
        if (isDemoMode()) return
        try {
          const { supabase } = await import('@/lib/supabase')
          const { error } = await supabase.from('media_folders').delete().eq('id', folderId)
          if (error) console.error('Error eliminando carpeta de Medios:', error)
        } catch (e) {
          console.error('Excepción eliminando carpeta de Medios:', e)
        }
      },

      addMediaItem: async (botId, item) => {
        if (!item.url.trim()) return
        const fileType = item.fileType === 'document' ? 'document' : item.fileType === 'video' ? 'video' : 'image'
        const newItem: MediaItem = {
          id: uuidv4(),
          bot_id: botId,
          folder_id: item.folderId,
          name: item.name.trim() || (fileType === 'document' ? 'Documento' : fileType === 'video' ? 'Video' : 'Imagen'),
          description: item.description.trim(),
          url: item.url.trim(),
          file_type: fileType,
          created_at: new Date().toISOString()
        }
        set((state) => ({ mediaItems: [...state.mediaItems, newItem] }))
        if (isDemoMode()) return
        try {
          const { supabase } = await import('@/lib/supabase')
          const { error } = await supabase.from('media_items').insert({
            id: newItem.id,
            bot_id: botId,
            folder_id: newItem.folder_id,
            name: newItem.name,
            description: newItem.description,
            url: newItem.url,
            file_type: fileType
          })
          if (error) console.error('Error guardando imagen en Medios:', error)
        } catch (e) {
          console.error('Excepción guardando imagen en Medios:', e)
        }
      },

      updateMediaItem: async (itemId, updates) => {
        set((state) => ({
          mediaItems: state.mediaItems.map(m => m.id === itemId ? { ...m, ...updates } : m)
        }))
        if (isDemoMode()) return
        try {
          const { supabase } = await import('@/lib/supabase')
          const { error } = await supabase.from('media_items').update({ ...updates, updated_at: new Date().toISOString() }).eq('id', itemId)
          if (error) console.error('Error actualizando imagen de Medios:', error)
        } catch (e) {
          console.error('Excepción actualizando imagen de Medios:', e)
        }
      },

      deleteMediaItem: async (itemId) => {
        set((state) => ({ mediaItems: state.mediaItems.filter(m => m.id !== itemId) }))
        if (isDemoMode()) return
        try {
          const { supabase } = await import('@/lib/supabase')
          const { error } = await supabase.from('media_items').delete().eq('id', itemId)
          if (error) console.error('Error eliminando imagen de Medios:', error)
        } catch (e) {
          console.error('Excepción eliminando imagen de Medios:', e)
        }
      },

      createAiTrigger: (trigger) => {
        const id = 'trig-' + uuidv4().substring(0, 8)
        const newTrigger: AITrigger = {
          ...trigger,
          id,
          bot_id: get().activeBotId,
          name: slugifyTriggerName(trigger.name)
        }
        set((state) => ({
          aiTriggers: [...state.aiTriggers, newTrigger]
        }))

        setTimeout(() => {
          get().syncBotsAndFlowsToSupabase()
        }, 100)

        return id
      },

      updateAiTrigger: (id, fields) => {
        set((state) => ({
          aiTriggers: state.aiTriggers.map(t =>
            t.id === id
              ? {
                  ...t,
                  ...fields,
                  name: fields.name ? slugifyTriggerName(fields.name) : t.name
                }
              : t
          )
        }))

        setTimeout(() => {
          get().syncBotsAndFlowsToSupabase()
        }, 100)
      },

      deleteAiTrigger: (id) => {
        set((state) => ({
          aiTriggers: state.aiTriggers.filter(t => t.id !== id)
        }))

        setTimeout(() => {
          get().syncBotsAndFlowsToSupabase()
        }, 100)
      },

      loadSequences: async (botId) => {
        if (isDemoMode()) return
        try {
          const { supabase } = await import('@/lib/supabase')
          const { data, error } = await supabase
            .from('message_sequences')
            .select('*')
            .eq('bot_id', botId)
            .order('created_at', { ascending: true })
          if (error) {
            console.error('Error loading sequences from Supabase:', error)
            return
          }
          set({ sequences: data || [] })
        } catch (e) {
          console.error('Exception loading sequences from Supabase:', e)
        }
      },

      saveSequence: async (sequence) => {
        if (isDemoMode()) {
          const localSequence: MessageSequence = {
            id: sequence.id || `demo-sequence-${uuidv4().substring(0, 8)}`,
            bot_id: sequence.bot_id,
            name: sequence.name,
            active: sequence.active ?? true,
            trigger_type: sequence.trigger_type,
            trigger_tag: sequence.trigger_type === 'tag' ? (sequence.trigger_tag || null) : null,
            steps: sequence.steps,
            updated_at: new Date().toISOString()
          }
          set(state => ({
            sequences: state.sequences.some(item => item.id === localSequence.id)
              ? state.sequences.map(item => item.id === localSequence.id ? localSequence : item)
              : [...state.sequences, localSequence]
          }))
          return
        }
        try {
          const { supabase } = await import('@/lib/supabase')
          const payload = {
            ...(sequence.id ? { id: sequence.id } : {}),
            bot_id: sequence.bot_id,
            name: sequence.name,
            active: sequence.active,
            trigger_type: sequence.trigger_type,
            trigger_tag: sequence.trigger_type === 'tag' ? (sequence.trigger_tag || null) : null,
            steps: sequence.steps,
            updated_at: new Date().toISOString()
          }
          const { data, error } = await supabase
            .from('message_sequences')
            .upsert(payload, { onConflict: 'id' })
            .select()
            .single()
          if (error) {
            console.error('Error saving sequence to Supabase:', error)
            return
          }
          set((state) => {
            const exists = state.sequences.some(s => s.id === data.id)
            return {
              sequences: exists
                ? state.sequences.map(s => s.id === data.id ? data : s)
                : [...state.sequences, data]
            }
          })
        } catch (e) {
          console.error('Exception saving sequence to Supabase:', e)
        }
      },

      deleteSequence: async (id) => {
        set((state) => ({
          sequences: state.sequences.filter(s => s.id !== id)
        }))
        if (isDemoMode()) return
        try {
          const { supabase } = await import('@/lib/supabase')
          const { error } = await supabase.from('message_sequences').delete().eq('id', id)
          if (error) console.error('Error deleting sequence from Supabase:', error)
        } catch (e) {
          console.error('Exception deleting sequence from Supabase:', e)
        }
      },

      addSimulatorError: (nodeName, actionType, error) => {
        set((state) => ({
          simulatorErrors: [
            ...(state.simulatorErrors || []),
            {
              id: 'err-' + uuidv4().substring(0, 8),
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
              nodeName,
              actionType,
              error
            }
          ]
        }))
      },

      clearSimulatorErrors: () => {
        set({ simulatorErrors: [] })
      },

      resetConversation: async (conversationId) => {
        const state = get()
        const conv = state.conversations.find(c => c.id === conversationId)
        if (!conv) return

        const contactId = conv.contact_id
        const formattedDate = (() => {
          const now = new Date();
          const day = String(now.getDate()).padStart(2, '0');
          const month = String(now.getMonth() + 1).padStart(2, '0');
          const year = now.getFullYear();
          const hours = String(now.getHours()).padStart(2, '0');
          const minutes = String(now.getMinutes()).padStart(2, '0');
          return `${day}/${month}/${year} ${hours}:${minutes}`;
        })();

        set((state) => ({
          contacts: state.contacts.map(c =>
            c.id === contactId
              ? {
                  ...c,
                  variables: { 'contact_date': formattedDate },
                  tags: []
                }
              : c
          ),

          messages: state.messages.filter(m => m.conversation_id !== conversationId),

          conversations: state.conversations.map(c =>
            c.id === conversationId
              ? {
                  ...c,
                  currentNodeId: null,
                  status: 'bot',
                  last_message_preview: 'Conversación reiniciada',
                  last_message_at: new Date().toISOString()
                }
              : c
          )
        }))

        if (isDemoMode()) return

        try {
          const { supabase } = await import('@/lib/supabase')

          const { error: msgErr } = await supabase
            .from('messages')
            .delete()
            .eq('conversation_id', conversationId)
          if (msgErr) console.error('Error deleting messages in resetConversation:', msgErr)

          const { error: contactErr } = await supabase
            .from('contacts')
            .update({
              variables: { 'contact_date': formattedDate },
              tags: []
            })
            .eq('id', contactId)
          if (contactErr) console.error('Error updating contact in resetConversation:', contactErr)

          const { error: convErr } = await supabase
            .from('conversations')
            .update({
              status: 'bot',
              last_message_preview: 'Conversación reiniciada',
              last_message_at: new Date().toISOString()
            })
            .eq('id', conversationId)
          if (convErr) console.error('Error updating conversation in resetConversation:', convErr)

        } catch (e) {
          console.error('Exception in resetConversation:', e)
        }
      },

      syncWithSupabase: async () => {
        lastSyncAttemptAt = Date.now()
        if (get().activeBotId !== lastSyncedBotId) {
          lastSyncedBotId = get().activeBotId
          lastMessagesSyncAt = null
          lastConversationsSyncAt = null
          lastContactsSyncAt = null
        }
        try {
          const { supabase } = await import('@/lib/supabase')
          const tickStartedAt = new Date().toISOString()

          const throwIfError = <T,>({ data, error }: { data: T; error: any }): T => {
            if (error) throw error
            return data
          }

          const shouldFetchChannels =
            Date.now() - lastContactsChannelsFullSyncAt >= CONTACTS_CHANNELS_FULL_SYNC_INTERVAL_MS

          const RECENT_CONTACTS_SYNC_LIMIT = 500
          const contactsSyncCutoff = lastContactsSyncAt
            ? new Date(new Date(lastContactsSyncAt).getTime() - 5000).toISOString()
            : null

          const activeBotIdForContactsSync = get().activeBotId
          const contactsQuery = supabase.from('contacts').select('*').eq('bot_id', activeBotIdForContactsSync)
          const contactsPromise = contactsSyncCutoff
            ? contactsQuery.gte('updated_at', contactsSyncCutoff)
            : contactsQuery.order('updated_at', { ascending: false }).limit(RECENT_CONTACTS_SYNC_LIMIT)

          const RECENT_CONVERSATIONS_SYNC_LIMIT = 15
          const convsSyncCutoff = lastConversationsSyncAt
            ? new Date(new Date(lastConversationsSyncAt).getTime() - 5000).toISOString()
            : null

          const activeBotIdForConversationsSync = get().activeBotId
          const convsQuery = supabase.from('conversations').select('*').eq('bot_id', activeBotIdForConversationsSync)
          const convsPromise = convsSyncCutoff
            ? convsQuery.gte('last_message_at', convsSyncCutoff)
            : convsQuery.order('last_message_at', { ascending: false }).limit(RECENT_CONVERSATIONS_SYNC_LIMIT)

          const FIRST_MESSAGES_SYNC_LIMIT = 100
          const messagesSyncCutoff = lastMessagesSyncAt
            ? new Date(new Date(lastMessagesSyncAt).getTime() - 5000).toISOString()
            : null

          const activeBotIdForMessagesSync = get().activeBotId
          const messagesQuery = supabase.from('messages').select('*').order('created_at', { ascending: false })
            .eq('bot_id', activeBotIdForMessagesSync)
            .limit(messagesSyncCutoff ? 5000 : FIRST_MESSAGES_SYNC_LIMIT)
          const messagesPromise = messagesSyncCutoff
            ? messagesQuery.gte('created_at', messagesSyncCutoff)
            : messagesQuery

          const pendingDeliveryIds = (get().messages || [])
            .filter(message =>
              typeof message.id === 'string' &&
              /^[0-9a-f-]{36}$/i.test(message.id) &&
              ['sending', 'accepted', 'sent'].includes(String(message.payload?.delivery_status || ''))
            )
            .slice(-50)
            .map(message => message.id)

          const channelsResult = shouldFetchChannels
            ? await supabase.from('channels').select('*')
            : { data: null, error: null } as any
          const contactsResult = await contactsPromise
          const convsResult = await convsPromise

          let messagesResult: { data: any[] | null; error: any }
          try {
            messagesResult = await messagesPromise
          } catch (messagesFetchError) {
            messagesResult = { data: null, error: messagesFetchError }
          }
          let deliveryResult: { data: any[] | null; error: any } = { data: null, error: null }
          if (pendingDeliveryIds.length > 0) {
            try {
              deliveryResult = await supabase.from('messages').select('*').in('id', pendingDeliveryIds)
            } catch (deliveryFetchError) {
              deliveryResult = { data: null, error: deliveryFetchError }
            }
          }

          let dbChannelsAll: any[] | null = null
          if (shouldFetchChannels) {
            dbChannelsAll = throwIfError(channelsResult)
            lastContactsChannelsFullSyncAt = Date.now()
          }

          let dbContacts = throwIfError(contactsResult)
          let dbConvs = throwIfError(convsResult)

          if (!convsSyncCutoff && dbConvs && dbConvs.length >= RECENT_CONVERSATIONS_SYNC_LIMIT && activeBotIdForConversationsSync) {
            const simConvId = getSimIdentity(activeBotIdForConversationsSync, get().currentUserId).conversationId
            const newestLocal = get().conversations.reduce<string | null>((max, c) => {
              if (c.bot_id !== activeBotIdForConversationsSync || c.id === simConvId || !c.last_message_at) return max
              return !max || c.last_message_at > max ? c.last_message_at : max
            }, null)
            const oldestFetched = dbConvs.reduce<string | null>((min, c: any) => (!min || (c.last_message_at && c.last_message_at < min)) ? c.last_message_at : min, null)
            if (newestLocal && oldestFetched && newestLocal < oldestFetched) {
              const GAP_FILL_LIMIT = 300
              const gapResult = await supabase.from('conversations').select('*')
                .eq('bot_id', activeBotIdForConversationsSync)
                .gte('last_message_at', new Date(new Date(newestLocal).getTime() - 60_000).toISOString())
                .lt('last_message_at', oldestFetched)
                .order('last_message_at', { ascending: false })
                .limit(GAP_FILL_LIMIT)
              const gapRows = throwIfError(gapResult) || []
              if (gapRows.length > 0) {
                const seen = new Set(dbConvs.map((c: any) => c.id))
                dbConvs = [...dbConvs, ...gapRows.filter((c: any) => !seen.has(c.id))]
              }
            }
          }

          if (dbConvs && dbConvs.length > 0) {
            const knownContactIds = new Set([
              ...(dbContacts || []).map((c: any) => c.id),
              ...get().contacts.map(c => c.id)
            ])
            const missingContactIds = Array.from(new Set(
              (dbConvs as any[]).map(cv => cv.contact_id).filter(id => id && !knownContactIds.has(id))
            ))
            if (missingContactIds.length > 0) {
              const { data: extraContacts } = await supabase.from('contacts').select('*').in('id', missingContactIds)
              if (extraContacts && extraContacts.length > 0) {
                dbContacts = [...(dbContacts || []), ...extraContacts]
              }
            }
          }

          let messagesFetchOk = true
          let messageRows: any[] = []
          try {
            const newlyCreatedMessages = throwIfError(messagesResult)
            const deliveryUpdatedMessages: any[] = pendingDeliveryIds.length > 0
              ? (throwIfError(deliveryResult) || [])
              : []
            messageRows = [...(newlyCreatedMessages || [])]
            deliveryUpdatedMessages.forEach(message => {
              const index = messageRows.findIndex(existing => existing.id === message.id)
              if (index >= 0) messageRows[index] = message
              else messageRows.push(message)
            })
          } catch (messagesError) {
            messagesFetchOk = false
            console.error('Sync: falló la consulta de mensajes; se conservan contactos y conversaciones de este tick:', messagesError)
          }

          const activeBotIdForSync = get().activeBotId
          const dbChannels = (dbChannelsAll || []).filter(ch => ch.bot_id === activeBotIdForSync)

          if (dbChannelsAll) {
            set((state) => {
              let localChannels = state.channels.map(ch => {
                const dbCh = dbChannels.find(dbc => dbc.type === ch.type)

                return { ...ch, bot_id: activeBotIdForSync, credentials: dbCh?.credentials || {} }
              })

              dbChannels.forEach(dbCh => {
                if (!localChannels.some(ch => ch.type === dbCh.type)) {
                  localChannels.push({ id: dbCh.id, type: dbCh.type, name: dbCh.name || dbCh.type, bot_id: activeBotIdForSync, credentials: dbCh.credentials || {} })
                }
              })

              const activeBotId = state.activeBotId
              const newBots = state.bots.map(b => {
                if (b.id === activeBotId) {
                  const mergedSettings = { ...b.settings }

                  const hasFacebook = dbChannels.some(ch => ch.type === 'facebook')
                  const hasWhatsApp = dbChannels.some(ch => ch.type === 'whatsapp')
                  const hasInstagram = dbChannels.some(ch => ch.type === 'instagram')
                  const hasTelegram = dbChannels.some(ch => ch.type === 'telegram')

                  if (!hasFacebook) {
                    mergedSettings.connectedFacebookPageName = null
                    mergedSettings.connectedFacebookPageId = ''
                    mergedSettings.connectedFacebookPageToken = ''
                  }
                  if (!hasWhatsApp) {
                    mergedSettings.connectedWhatsAppPhoneNumber = null
                    mergedSettings.connectedWhatsAppPhoneId = ''
                    mergedSettings.connectedWhatsAppWabaId = ''
                    mergedSettings.connectedWhatsAppToken = ''
                  }
                  if (!hasInstagram) {
                    mergedSettings.connectedInstagramProfileName = null
                    mergedSettings.connectedInstagramUsername = ''
                    mergedSettings.connectedInstagramProfilePicture = ''
                    mergedSettings.connectedInstagramId = ''
                    mergedSettings.connectedInstagramPageId = ''
                    mergedSettings.connectedInstagramToken = ''
                    mergedSettings.instagramAuthMode = ''
                    mergedSettings.instagramTokenExpiresAt = null
                  }
                  if (!hasTelegram) {
                    mergedSettings.connectedTelegramBotUsername = null
                    mergedSettings.connectedTelegramBotId = ''
                    mergedSettings.connectedTelegramToken = ''
                    mergedSettings.connectedTelegramSecretToken = ''
                  }

                  dbChannels.forEach(ch => {
                    if (ch.credentials) {
                      if (ch.type === 'facebook') {
                        if (ch.credentials.connectedFacebookPageName !== undefined) mergedSettings.connectedFacebookPageName = ch.credentials.connectedFacebookPageName
                        if (ch.credentials.connectedFacebookPageId !== undefined) mergedSettings.connectedFacebookPageId = ch.credentials.connectedFacebookPageId
                        if (ch.credentials.connectedFacebookPageToken !== undefined) mergedSettings.connectedFacebookPageToken = ch.credentials.connectedFacebookPageToken
                      } else if (ch.type === 'whatsapp') {
                        if (ch.credentials.connectedWhatsAppPhoneNumber !== undefined) mergedSettings.connectedWhatsAppPhoneNumber = ch.credentials.connectedWhatsAppPhoneNumber
                        if (ch.credentials.connectedWhatsAppPhoneId !== undefined) mergedSettings.connectedWhatsAppPhoneId = ch.credentials.connectedWhatsAppPhoneId
                        if (ch.credentials.connectedWhatsAppWabaId !== undefined) mergedSettings.connectedWhatsAppWabaId = ch.credentials.connectedWhatsAppWabaId
                        if (ch.credentials.connectedWhatsAppToken !== undefined) mergedSettings.connectedWhatsAppToken = ch.credentials.connectedWhatsAppToken
                      } else if (ch.type === 'instagram') {
                        if (ch.credentials.connectedInstagramProfileName !== undefined) mergedSettings.connectedInstagramProfileName = ch.credentials.connectedInstagramProfileName
                        if (ch.credentials.connectedInstagramId !== undefined) mergedSettings.connectedInstagramId = ch.credentials.connectedInstagramId
                        if (ch.credentials.connectedInstagramPageId !== undefined) mergedSettings.connectedInstagramPageId = ch.credentials.connectedInstagramPageId
                        if (ch.credentials.connectedInstagramToken !== undefined) mergedSettings.connectedInstagramToken = ch.credentials.connectedInstagramToken
                        if (ch.credentials.connectedInstagramUsername !== undefined) mergedSettings.connectedInstagramUsername = ch.credentials.connectedInstagramUsername
                        if (ch.credentials.connectedInstagramProfilePicture !== undefined) mergedSettings.connectedInstagramProfilePicture = ch.credentials.connectedInstagramProfilePicture
                        if (ch.credentials.instagramAuthMode !== undefined) mergedSettings.instagramAuthMode = ch.credentials.instagramAuthMode
                        if (ch.credentials.instagramTokenExpiresAt !== undefined) mergedSettings.instagramTokenExpiresAt = ch.credentials.instagramTokenExpiresAt
                      } else if (ch.type === 'telegram') {
                        if (ch.credentials.connectedTelegramBotUsername !== undefined) mergedSettings.connectedTelegramBotUsername = ch.credentials.connectedTelegramBotUsername
                        if (ch.credentials.connectedTelegramBotId !== undefined) mergedSettings.connectedTelegramBotId = ch.credentials.connectedTelegramBotId
                        if (ch.credentials.connectedTelegramToken !== undefined) mergedSettings.connectedTelegramToken = ch.credentials.connectedTelegramToken
                        if (ch.credentials.connectedTelegramSecretToken !== undefined) mergedSettings.connectedTelegramSecretToken = ch.credentials.connectedTelegramSecretToken
                      }
                    }
                  })
                  return { ...b, settings: mergedSettings }
                }
                return b
              })

              return { channels: localChannels, bots: newBots }
            })
          }

          if (dbContacts && dbContacts.length > 0) {
            const mappedContacts = dbContacts.map(c => ({
              id: c.id,
              first_name: c.first_name || 'Contacto',
              last_name: c.last_name || '',
              whatsapp_id: c.whatsapp_id || '',
              email: c.email || '',
              tags: c.tags || [],
              variables: c.variables || {},
              origin: c.origin || c.variables?.contact_origin || 'Mensaje de Entrada',
              assigned_admin: 'Sin asignar',
              last_seen: 'en línea',
              created_at: new Date(c.created_at).toLocaleDateString(),

              channel: (c.source_channel || 'facebook') as any,
              bot_id: c.bot_id || null
            }))

            set((state) => {
              const localContacts = [...state.contacts]
              mappedContacts.forEach(mc => {

                const idx = localContacts.findIndex(lc => lc.id === mc.id || (mc.whatsapp_id && lc.whatsapp_id === mc.whatsapp_id && lc.bot_id === mc.bot_id))
                if (idx >= 0) {

                  const local = localContacts[idx]
                  const nameIsPlaceholder = local.first_name === 'Usuario Facebook' || local.first_name === 'Contacto' || local.first_name === 'Usuario'
                  localContacts[idx] = {
                    ...local,
                    ...mc,
                    first_name: nameIsPlaceholder ? mc.first_name : local.first_name
                  }
                } else {
                  localContacts.push(mc)
                }
              })
              return { contacts: localContacts }
            })
          }

          lastContactsSyncAt = tickStartedAt

          if (dbConvs && dbConvs.length > 0) {
            const mappedConvs = dbConvs.map(cv => {

              let mappedChannelId: string | undefined
              if (cv.channel_id) {
                const allChs = dbChannelsAll || dbChannels || []
                const matchingChannel = allChs.find(ch => ch.id === cv.channel_id)
                if (matchingChannel) {
                  if (matchingChannel.type === 'instagram') {
                    mappedChannelId = 'ch-ig'
                  } else if (matchingChannel.type === 'whatsapp') {
                    mappedChannelId = 'ch-wa'
                  } else if (matchingChannel.type === 'facebook') {
                    mappedChannelId = 'ch-messenger'
                  } else if (matchingChannel.type === 'telegram') {
                    mappedChannelId = 'ch-telegram'
                  } else if (matchingChannel.type === 'email') {
                    mappedChannelId = 'ch-email'
                  }
                }
              }
              return {
                id: cv.id,
                contact_id: cv.contact_id,
                ...(mappedChannelId ? { channel_id: mappedChannelId } : {}),
                bot_id: cv.bot_id || null,
                status: cv.status as any,
                last_message_preview: cv.last_message_preview || '',
                last_message_at: cv.last_message_at,
                assigned_admin_ids: cv.assigned_admin_ids ?? []
              }
            })

            set((state) => {
              let localConvs = [...state.conversations]

              if (!convsSyncCutoff) {
                const fetchedIds = new Set(mappedConvs.map(mc => mc.id))

                const hitLimit = dbConvs.length >= RECENT_CONVERSATIONS_SYNC_LIMIT
                const oldestInBatch = hitLimit
                  ? mappedConvs.reduce((min, mc) => (!min || (mc.last_message_at && mc.last_message_at < min)) ? mc.last_message_at : min, null as string | null)
                  : null
                const prunedIds = new Set(
                  localConvs
                    .filter(lc =>
                      lc.bot_id === activeBotIdForConversationsSync &&
                      !fetchedIds.has(lc.id) &&
                      (!hitLimit || (oldestInBatch && lc.last_message_at > oldestInBatch))
                    )
                    .map(lc => lc.id)
                )
                if (prunedIds.size > 0) {
                  localConvs = localConvs.filter(lc => !prunedIds.has(lc.id))

                  const stillMessages = state.messages.filter(m => !prunedIds.has(m.conversation_id))
                  mappedConvs.forEach(mc => {
                    const idx = localConvs.findIndex(lc => lc.id === mc.id)
                    if (idx >= 0) localConvs[idx] = { ...localConvs[idx], ...mc }
                    else localConvs.push(mc)
                  })
                  return { conversations: localConvs, messages: stillMessages }
                }
              }

              mappedConvs.forEach(mc => {
                const idx = localConvs.findIndex(lc => lc.id === mc.id)
                if (idx >= 0) {
                  localConvs[idx] = { ...localConvs[idx], ...mc }
                } else {
                  localConvs.push(mc)
                }
              })
              return { conversations: localConvs }
            })
          }

          lastConversationsSyncAt = tickStartedAt

          if (messageRows.length > 0) {

            const mappedMessages = messageRows.map(m => ({
              id: m.id,
              conversation_id: m.conversation_id,
              sender: m.sender as any,
              content: m.content,
              attachments: m.attachments || [],
              buttons: m.buttons || undefined,
              media_url: m.attachments?.[0]?.url,
              media_type: m.attachments?.[0]?.type,
              payload: m.payload || null,
              is_internal_note: m.is_internal_note || false,
              created_at: m.created_at
            }))

            set((state) => {
              const localMessages = [...state.messages]
              mappedMessages.forEach(mm => {
                const idx = localMessages.findIndex(lm => lm.id === mm.id)
                if (idx >= 0) {
                  localMessages[idx] = mm
                } else {
                  localMessages.push(mm)
                }
              })
              return { messages: localMessages }
            })
          }

          if (messagesFetchOk) lastMessagesSyncAt = tickStartedAt

          consecutiveSyncFailures = 0
          if (!get().syncConnectionOk || get().lastSyncErrorMessage) {
            set({ syncConnectionOk: true, lastSyncErrorMessage: null })
          }
        } catch (e: any) {
          consecutiveSyncFailures += 1
          console.error(`Error syncing with Supabase (fallo consecutivo #${consecutiveSyncFailures}):`, e)

          const message = String(e?.message || '')
          const looksLikeAuthError = e?.status === 401 || e?.code === 'PGRST301' ||
            /jwt|token|session/i.test(message)
          if (looksLikeAuthError && Date.now() - lastSyncAuthRefreshAttemptAt > 30_000) {
            lastSyncAuthRefreshAttemptAt = Date.now()
            try {
              const { supabase } = await import('@/lib/supabase')
              const { error: refreshError } = await supabase.auth.refreshSession()
              if (refreshError) console.error('Intento de refrescar la sesión también falló:', refreshError)
            } catch (refreshErr) {
              console.error('Excepción al intentar refrescar la sesión:', refreshErr)
            }
          }

          if (consecutiveSyncFailures >= 3) {
            set({
              syncConnectionOk: false,
              lastSyncErrorMessage: message || 'No se pudo sincronizar con el servidor.'
            })
          }
        }
      },

      mergeRealtimeMessage: (raw) => {
        if (!raw?.id || !raw?.conversation_id) return
        const mapped = {
          id: raw.id,
          conversation_id: raw.conversation_id,
          sender: raw.sender,
          content: raw.content,
          attachments: raw.attachments || [],
          buttons: raw.buttons || undefined,
          media_url: raw.attachments?.[0]?.url,
          media_type: raw.attachments?.[0]?.type,
          payload: raw.payload || null,
          is_internal_note: raw.is_internal_note || false,
          created_at: raw.created_at
        }
        set((state) => {
          const idx = state.messages.findIndex(m => m.id === mapped.id)
          if (idx >= 0) {
            const messages = [...state.messages]
            messages[idx] = mapped as any
            return { messages }
          }
          return { messages: [...state.messages, mapped as any] }
        })
      },

      mergeRealtimeConversation: (raw) => {
        if (!raw?.id) return
        set((state) => {

          let mappedChannelId: string | undefined
          if (raw.channel_id) {
            const matchingChannel = state.channels.find(ch => ch.id === raw.channel_id)
            if (matchingChannel?.type === 'instagram') mappedChannelId = 'ch-ig'
            else if (matchingChannel?.type === 'whatsapp') mappedChannelId = 'ch-wa'
            else if (matchingChannel?.type === 'facebook') mappedChannelId = 'ch-messenger'
            else if (matchingChannel?.type === 'telegram') mappedChannelId = 'ch-telegram'
            else if (matchingChannel?.type === 'email') mappedChannelId = 'ch-email'
          }
          const mapped = {
            id: raw.id,
            contact_id: raw.contact_id,
            ...(mappedChannelId ? { channel_id: mappedChannelId } : {}),
            bot_id: raw.bot_id || null,
            status: raw.status,
            last_message_preview: raw.last_message_preview || '',
            last_message_at: raw.last_message_at,
            assigned_admin_ids: raw.assigned_admin_ids ?? []
          }
          const idx = state.conversations.findIndex(c => c.id === mapped.id)
          if (idx >= 0) {
            const conversations = [...state.conversations]
            conversations[idx] = { ...conversations[idx], ...mapped } as any
            return { conversations }
          }
          return { conversations: [...state.conversations, mapped as any] }
        })
      },

      mergeRealtimeBotSettings: (raw) => {
        if (!raw?.id) return

        if (!raw.settings || typeof raw.settings !== 'object' || Array.isArray(raw.settings)) {
          import('@/lib/supabase').then(async ({ supabase }) => {
            const { data: fresh } = await supabase.from('bots').select('id, name, status, settings, updated_at').eq('id', raw.id).maybeSingle()
            if (fresh?.settings && typeof fresh.settings === 'object') get().mergeRealtimeBotSettings(fresh)
          }).catch(() => {})
          return
        }
        set((state) => ({
          ...(() => {
            const b = state.bots.find(x => x.id === raw.id)
            if (!b) return {}
            if (b.updated_at && raw.updated_at && b.updated_at >= raw.updated_at) return {}

            const base = botServerBaseline.get(raw.id)
            return mergeServerBotIntoState(state, raw.id, raw, base?.settings ?? { ...(b.settings || {}) }, base?.name ?? b.name, base?.status ?? b.status)
          })()
        }))
      },

      loadOlderConversations: async (botId, beforeTimestamp, statusFilter, channelTypes) => {
        if (isDemoMode()) return { fetched: 0, hasMore: false }

        const PAGE_SIZE = 15
        try {
          const { supabase } = await import('@/lib/supabase')

          let convsQuery = supabase
            .from('conversations')
            .select('*')
            .eq('bot_id', botId)
            .lt('last_message_at', beforeTimestamp)
            .order('last_message_at', { ascending: false })
            .limit(PAGE_SIZE)
          if (statusFilter && statusFilter.length > 0) convsQuery = convsQuery.in('status', statusFilter)
          const { data: dbChannels } = await supabase.from('channels').select('id, type').eq('bot_id', botId)

          if (channelTypes && channelTypes.length > 0) {
            const ids = (dbChannels || []).filter(ch => channelTypes.includes(String(ch.type))).map(ch => ch.id)
            if (ids.length === 0) return { fetched: 0, hasMore: false }
            convsQuery = convsQuery.in('channel_id', ids)
          }
          const { data: dbConvs, error } = await convsQuery
          if (error || !dbConvs) return { fetched: 0, hasMore: false }

          const mappedConvs = dbConvs.map(cv => {
            let mappedChannelId: string | undefined
            if (cv.channel_id) {
              const matchingChannel = (dbChannels || []).find(ch => ch.id === cv.channel_id)
              if (matchingChannel) {
                if (matchingChannel.type === 'instagram') mappedChannelId = 'ch-ig'
                else if (matchingChannel.type === 'whatsapp') mappedChannelId = 'ch-wa'
                else if (matchingChannel.type === 'facebook') mappedChannelId = 'ch-messenger'
                else if (matchingChannel.type === 'telegram') mappedChannelId = 'ch-telegram'
                else if (matchingChannel.type === 'email') mappedChannelId = 'ch-email'
              }
            }
            return {
              id: cv.id,
              contact_id: cv.contact_id,
              ...(mappedChannelId ? { channel_id: mappedChannelId } : {}),
              bot_id: cv.bot_id || null,
              status: cv.status as any,
              last_message_preview: cv.last_message_preview || '',
              last_message_at: cv.last_message_at,
              assigned_admin_ids: cv.assigned_admin_ids ?? []
            }
          })

          const localContactIds = new Set(get().contacts.map(c => c.id))
          const missingContactIds = Array.from(new Set(mappedConvs.map(mc => mc.contact_id).filter(Boolean)))
            .filter(id => !localContactIds.has(id))
          let fetchedContacts: any[] = []
          if (missingContactIds.length > 0) {
            const { data } = await supabase.from('contacts').select('*').in('id', missingContactIds)
            fetchedContacts = data || []
          }

          set((state) => {
            const localConvs = [...state.conversations]
            mappedConvs.forEach(mc => {
              const idx = localConvs.findIndex(lc => lc.id === mc.id)
              if (idx >= 0) localConvs[idx] = { ...localConvs[idx], ...mc }
              else localConvs.push(mc)
            })

            const localContacts = [...state.contacts]
            fetchedContacts.forEach(c => {
              if (!localContacts.some(lc => lc.id === c.id)) {
                localContacts.push({
                  id: c.id,
                  first_name: c.first_name || 'Contacto',
                  last_name: c.last_name || '',
                  whatsapp_id: c.whatsapp_id || '',
                  email: c.email || '',
                  tags: c.tags || [],
                  variables: c.variables || {},
                  origin: c.origin || c.variables?.contact_origin || 'Mensaje de Entrada',
                  assigned_admin: 'Sin asignar',
                  last_seen: 'en línea',
                  created_at: new Date(c.created_at).toLocaleDateString(),
                  channel: (c.source_channel || 'facebook') as any,
                  bot_id: c.bot_id || null
                })
              }
            })

            return { conversations: localConvs, contacts: localContacts }
          })

          return { fetched: dbConvs.length, hasMore: dbConvs.length === PAGE_SIZE }
        } catch (e) {
          console.error('Error loading older conversations:', e)
          return { fetched: 0, hasMore: false }
        }
      },

      searchConversations: async (botId, query, statusFilter) => {
        const q = query.trim()
        if (isDemoMode() || !q) return { found: 0 }
        const RESULT_LIMIT = 50

        const searchMessages = q.length >= 3
        try {
          const { supabase } = await import('@/lib/supabase')
          const escaped = q.replace(/[%_]/g, c => `\\${c}`)

          const nameTokens = q.split(/\s+/)
            .map(w => w.replace(/[,()"\\]/g, '').replace(/[%_]/g, c => `\\${c}`))
            .filter(Boolean)
            .slice(0, 5)
          let contactQuery = supabase.from('contacts').select('id').eq('bot_id', botId)
          for (const tok of nameTokens) {
            contactQuery = contactQuery.or(`first_name.ilike.%${tok}%,last_name.ilike.%${tok}%,whatsapp_id.ilike.%${tok}%`)
          }

          const [contactRes, messageRes] = await Promise.all([
            nameTokens.length > 0 ? contactQuery.limit(RESULT_LIMIT) : Promise.resolve({ data: [] as { id: string }[] }),
            searchMessages
              ? supabase.from('messages').select('conversation_id')
                  .ilike('content', `%${escaped}%`)
                  .or('is_internal_note.is.null,is_internal_note.eq.false')
                  .order('created_at', { ascending: false })
                  .limit(200)
              : Promise.resolve({ data: [] as { conversation_id: string }[] })
          ])

          const contactIds = Array.from(new Set((contactRes.data || []).map(c => c.id)))
          const messageConvIds = Array.from(new Set((messageRes.data || []).map((m: any) => m.conversation_id)))
          if (contactIds.length === 0 && messageConvIds.length === 0) return { found: 0 }

          let convsQuery = supabase.from('conversations').select('*').eq('bot_id', botId)
          const orParts: string[] = []
          if (contactIds.length > 0) orParts.push(`contact_id.in.(${contactIds.join(',')})`)
          if (messageConvIds.length > 0) orParts.push(`id.in.(${messageConvIds.join(',')})`)
          convsQuery = convsQuery.or(orParts.join(','))
          if (statusFilter && statusFilter.length > 0) convsQuery = convsQuery.in('status', statusFilter)
          const { data: dbConvs } = await convsQuery.order('last_message_at', { ascending: false }).limit(RESULT_LIMIT)
          if (!dbConvs || dbConvs.length === 0) return { found: 0 }

          const { data: dbChannels } = await supabase.from('channels').select('id, type').eq('bot_id', botId)
          const mappedConvs = dbConvs.map(cv => {
            let mappedChannelId: string | undefined
            if (cv.channel_id) {
              const matchingChannel = (dbChannels || []).find(ch => ch.id === cv.channel_id)
              if (matchingChannel) {
                if (matchingChannel.type === 'instagram') mappedChannelId = 'ch-ig'
                else if (matchingChannel.type === 'whatsapp') mappedChannelId = 'ch-wa'
                else if (matchingChannel.type === 'facebook') mappedChannelId = 'ch-messenger'
                else if (matchingChannel.type === 'telegram') mappedChannelId = 'ch-telegram'
                else if (matchingChannel.type === 'email') mappedChannelId = 'ch-email'
              }
            }
            return {
              id: cv.id,
              contact_id: cv.contact_id,
              ...(mappedChannelId ? { channel_id: mappedChannelId } : {}),
              bot_id: cv.bot_id || null,
              status: cv.status as any,
              last_message_preview: cv.last_message_preview || '',
              last_message_at: cv.last_message_at,
              assigned_admin_ids: cv.assigned_admin_ids ?? []
            }
          })

          const localContactIds = new Set(get().contacts.map(c => c.id))
          const missingContactIds = Array.from(new Set(mappedConvs.map(mc => mc.contact_id).filter(Boolean)))
            .filter(id => !localContactIds.has(id))
          let fetchedContacts: any[] = []
          if (missingContactIds.length > 0) {
            const { data } = await supabase.from('contacts').select('*').in('id', missingContactIds)
            fetchedContacts = data || []
          }

          set((state) => {
            const localConvs = [...state.conversations]
            mappedConvs.forEach(mc => {
              const idx = localConvs.findIndex(lc => lc.id === mc.id)
              if (idx >= 0) localConvs[idx] = { ...localConvs[idx], ...mc }
              else localConvs.push(mc)
            })

            const localContacts = [...state.contacts]
            fetchedContacts.forEach(c => {
              if (!localContacts.some(lc => lc.id === c.id)) {
                localContacts.push({
                  id: c.id,
                  first_name: c.first_name || 'Contacto',
                  last_name: c.last_name || '',
                  whatsapp_id: c.whatsapp_id || '',
                  email: c.email || '',
                  tags: c.tags || [],
                  variables: c.variables || {},
                  origin: c.origin || c.variables?.contact_origin || 'Mensaje de Entrada',
                  assigned_admin: 'Sin asignar',
                  last_seen: 'en línea',
                  created_at: new Date(c.created_at).toLocaleDateString(),
                  channel: (c.source_channel || 'facebook') as any,
                  bot_id: c.bot_id || null
                })
              }
            })

            return { conversations: localConvs, contacts: localContacts }
          })

          if (messageConvIds.length > 0) {
            const relevantConvIds = mappedConvs.map(mc => mc.id).filter(id => messageConvIds.includes(id))
            if (relevantConvIds.length > 0) {
              const { data: msgRows } = await supabase.from('messages').select('*').in('conversation_id', relevantConvIds).order('created_at', { ascending: true })
              if (msgRows && msgRows.length > 0) {
                set((state) => {
                  const localMessages = [...state.messages]
                  msgRows.forEach(m => {
                    const idx = localMessages.findIndex(lm => lm.id === m.id)
                    const mapped = {
                      id: m.id,
                      conversation_id: m.conversation_id,
                      sender: m.sender as any,
                      content: m.content,
                      attachments: m.attachments || [],
                      buttons: m.buttons || undefined,
                      media_url: m.attachments?.[0]?.url,
                      media_type: m.attachments?.[0]?.type,
                      payload: m.payload || null,
                      is_internal_note: m.is_internal_note || false,
                      created_at: m.created_at
                    }
                    if (idx >= 0) localMessages[idx] = mapped
                    else localMessages.push(mapped)
                  })
                  return { messages: localMessages }
                })
              }
            }
          }

          return { found: mappedConvs.length }
        } catch (e) {
          console.error('Error searching conversations:', e)
          return { found: 0 }
        }
      },

      loadConversationById: async (conversationId) => {
        if (isDemoMode()) return false
        try {
          const { supabase } = await import('@/lib/supabase')
          const { data: cv, error } = await supabase.from('conversations').select('*').eq('id', conversationId).maybeSingle()
          if (error || !cv) return false

          let mappedChannelId: string | undefined
          if (cv.channel_id) {
            const { data: dbChannel } = await supabase.from('channels').select('type').eq('id', cv.channel_id).maybeSingle()
            if (dbChannel?.type === 'instagram') mappedChannelId = 'ch-ig'
            else if (dbChannel?.type === 'whatsapp') mappedChannelId = 'ch-wa'
            else if (dbChannel?.type === 'facebook') mappedChannelId = 'ch-messenger'
            else if (dbChannel?.type === 'telegram') mappedChannelId = 'ch-telegram'
            else if (dbChannel?.type === 'email') mappedChannelId = 'ch-email'
          }
          const mappedConv = {
            id: cv.id,
            contact_id: cv.contact_id,
            ...(mappedChannelId ? { channel_id: mappedChannelId } : {}),
            bot_id: cv.bot_id || null,
            status: cv.status as any,
            last_message_preview: cv.last_message_preview || '',
            last_message_at: cv.last_message_at,
            assigned_admin_ids: cv.assigned_admin_ids ?? []
          }

          const hasContact = get().contacts.some(c => c.id === cv.contact_id)
          let fetchedContact: any = null
          if (!hasContact && cv.contact_id) {
            const { data } = await supabase.from('contacts').select('*').eq('id', cv.contact_id).maybeSingle()
            fetchedContact = data
          }

          set((state) => {
            const conversations = [...state.conversations]
            const idx = conversations.findIndex(c => c.id === mappedConv.id)
            if (idx >= 0) conversations[idx] = { ...conversations[idx], ...mappedConv }
            else conversations.push(mappedConv)

            let contacts = state.contacts
            if (fetchedContact && !contacts.some(c => c.id === fetchedContact.id)) {
              contacts = [...state.contacts, {
                id: fetchedContact.id,
                first_name: fetchedContact.first_name || 'Contacto',
                last_name: fetchedContact.last_name || '',
                whatsapp_id: fetchedContact.whatsapp_id || '',
                email: fetchedContact.email || '',
                tags: fetchedContact.tags || [],
                variables: fetchedContact.variables || {},
                origin: fetchedContact.origin || fetchedContact.variables?.contact_origin || 'Mensaje de Entrada',
                assigned_admin: 'Sin asignar',
                last_seen: 'en línea',
                created_at: new Date(fetchedContact.created_at).toLocaleDateString(),
                channel: (fetchedContact.source_channel || 'facebook') as any,
                bot_id: fetchedContact.bot_id || null
              }]
            }

            return { conversations, contacts }
          })

          return true
        } catch (e) {
          console.error('Error loading conversation by id:', e)
          return false
        }
      },

      fetchInboxConversationCounts: async (botId, adminId) => {
        if (isDemoMode()) return null
        try {
          const { supabase } = await import('@/lib/supabase')
          const [totalRes, unassignedRes, assignedToMeRes] = await Promise.all([
            supabase.from('conversations').select('id', { count: 'exact', head: true }).eq('bot_id', botId),

            supabase.from('conversations').select('id', { count: 'exact', head: true }).eq('bot_id', botId).eq('assigned_admin_ids', '[]'),

            adminId
              ? supabase.from('conversations').select('id', { count: 'exact', head: true }).eq('bot_id', botId).contains('assigned_admin_ids', JSON.stringify([adminId]))
              : Promise.resolve({ count: 0 } as any)
          ])
          return {
            total: totalRes.count || 0,
            unassigned: unassignedRes.count || 0,
            assignedToMe: (assignedToMeRes as any).count || 0
          }
        } catch (e) {
          console.error('Error fetching inbox conversation counts:', e)
          return null
        }
      },

      loadConversationMessages: async (conversationId) => {
        if (isDemoMode()) return
        try {
          const { supabase } = await import('@/lib/supabase')

          const { data } = await supabase
            .from('messages')
            .select('*')
            .eq('conversation_id', conversationId)
            .order('created_at', { ascending: false })
            .limit(20)
          if (!data || data.length === 0) return

          const mappedMessages = data.reverse().map(m => ({
            id: m.id,
            conversation_id: m.conversation_id,
            sender: m.sender as any,
            content: m.content,
            attachments: m.attachments || [],
            buttons: m.buttons || undefined,
            media_url: m.attachments?.[0]?.url,
            media_type: m.attachments?.[0]?.type,
            payload: m.payload || null,
            is_internal_note: m.is_internal_note || false,
            created_at: m.created_at
          }))

          set((state) => {
            const localMessages = [...state.messages]
            mappedMessages.forEach(mm => {
              const idx = localMessages.findIndex(lm => lm.id === mm.id)
              if (idx >= 0) localMessages[idx] = mm
              else localMessages.push(mm)
            })
            return { messages: localMessages }
          })
        } catch (e) {
          console.error('Error loading conversation messages:', e)
        }
      },

      loadOlderMessages: async (conversationId, beforeTimestamp) => {
        if (isDemoMode()) return { fetched: 0, hasMore: false }
        const MESSAGES_PAGE_SIZE = 20
        try {
          const { supabase } = await import('@/lib/supabase')
          const { data } = await supabase
            .from('messages')
            .select('*')
            .eq('conversation_id', conversationId)
            .lt('created_at', beforeTimestamp)
            .order('created_at', { ascending: false })
            .limit(MESSAGES_PAGE_SIZE)
          if (!data || data.length === 0) return { fetched: 0, hasMore: false }

          const mappedMessages = data.reverse().map(m => ({
            id: m.id,
            conversation_id: m.conversation_id,
            sender: m.sender as any,
            content: m.content,
            attachments: m.attachments || [],
            buttons: m.buttons || undefined,
            media_url: m.attachments?.[0]?.url,
            media_type: m.attachments?.[0]?.type,
            payload: m.payload || null,
            is_internal_note: m.is_internal_note || false,
            created_at: m.created_at
          }))

          set((state) => {
            const localMessages = [...state.messages]
            mappedMessages.forEach(mm => {
              const idx = localMessages.findIndex(lm => lm.id === mm.id)
              if (idx >= 0) localMessages[idx] = mm
              else localMessages.push(mm)
            })
            return { messages: localMessages }
          })
          return { fetched: data.length, hasMore: data.length === MESSAGES_PAGE_SIZE }
        } catch (e) {
          console.error('Error loading older messages:', e)
          return { fetched: 0, hasMore: false }
        }
      },

      refreshFromServer: async () => {
        if (isDemoMode()) return
        try {
          const { supabase } = await import('@/lib/supabase')

          const botsBeforeFetch = get().bots

          const { data: dbBots, error: botsErr } = await supabase.from('bots').select('*')
          const { data: dbFlows, error: flowsErr } = await supabase.from('flows').select('*')
          const { data: dbCufs } = await supabase.from('cufs').select('*')
          const { data: dbMediaFolders } = await supabase.from('media_folders').select('*')
          const { data: dbMediaItems } = await supabase.from('media_items').select('*')

          if (!botsErr && !flowsErr && dbBots && dbBots.length > 0) {
            const loadedBotsRaw: Bot[] = dbBots.map(dbB => ({
              id: dbB.id,
              name: dbB.name,
              status: dbB.status as 'active' | 'inactive',
              settings: dbB.settings || {},
              updated_at: dbB.updated_at,
              is_active: dbB.status === 'active',
              inbox_integration: true,
              modified_at: new Date().toISOString().split('T')[0]
            }))

            const botsDuringFetch = get().bots

            loadedBotsRaw.forEach(rememberBotBaseline)
            const loadedBots: Bot[] = loadedBotsRaw.map(loadedBot => {
              const before = botsBeforeFetch.find(b => b.id === loadedBot.id)
              const during = botsDuringFetch.find(b => b.id === loadedBot.id)
              if (during && !before) return during
              if (during && before && during.settings !== before.settings) {

                const editedKeys = changedSettingKeys(during.settings || {}, before.settings || {})
                const settings: Record<string, any> = { ...(loadedBot.settings || {}) }
                for (const key of editedKeys) {
                  if (during.settings?.[key] === undefined) delete settings[key]
                  else settings[key] = during.settings[key]
                }
                return { ...loadedBot, settings }
              }
              return loadedBot
            })

            const loadedTriggers: AITrigger[] = []
            loadedBots.forEach(b => {
              if (b.settings && Array.isArray(b.settings.aiTriggers)) {
                loadedTriggers.push(...b.settings.aiTriggers.map((t: AITrigger) => ({ ...t, bot_id: b.id })))
              }
            })

            const loadedCufs: CUF[] = [
              ...defaultCufsList,
              ...((dbCufs || []) as any[]).map(c => ({ key: c.key, type: c.type, description: c.description, bot_id: c.bot_id }))
            ]

            const loadedFlows: Record<string, Flow> = {}
            dbFlows.forEach(dbF => {
              const nodesArray = Array.isArray(dbF.nodes) ? dbF.nodes : []
              const metadataNode = nodesArray.find((n: any) => n.id === '__metadata__')
              loadedFlows[dbF.id] = {
                id: dbF.id,
                bot_id: dbF.bot_id,
                updated_at: dbF.updated_at,
                name: metadataNode?.data?.name || 'Flujo sin nombre',
                nodes: nodesArray.filter((n: any) => n.id !== '__metadata__'),
                edges: Array.isArray(dbF.edges) ? dbF.edges : [],
                startNodeId: metadataNode?.data?.startNodeId || undefined,
                folderId: metadataNode?.data?.folderId || undefined,
                is_active: true,
                inbox_integration: true,
                modified_at: new Date().toISOString().split('T')[0]
              }
            })

            set({
              bots: loadedBots,
              flows: loadedFlows,
              aiTriggers: loadedTriggers,
              cufs: loadedCufs,
              mediaFolders: (dbMediaFolders || []) as MediaFolder[],
              mediaItems: (dbMediaItems || []) as MediaItem[]
            })
          }
        } catch (e) {
          console.error('Error refreshing bots/flows from Supabase:', e)
        }

        lastMessagesSyncAt = null
        lastConversationsSyncAt = null
        lastContactsSyncAt = null
        lastContactsChannelsFullSyncAt = 0
        await get().syncWithSupabase()
      },

      addPipeline: (name, botId) => {
        const id = 'pipe-' + uuidv4().substring(0, 8)
        const newPipeline = { id, name, bot_id: botId }
        set((state) => ({
          pipelines: [...state.pipelines, newPipeline],
          pipelineStages: {
            ...state.pipelineStages,
            [id]: [
              { id: id + '-stage-1', pipeline_id: id, name: 'Lead' }
            ]
          }
        }))
        return id
      },
      updatePipelineName: (id, name) => {
        set((state) => ({
          pipelines: state.pipelines.map(p => p.id === id ? { ...p, name } : p)
        }))
      },
      deletePipeline: (id) => {
        set((state) => {
          const { [id]: removed, ...remainingStages } = state.pipelineStages
          return {
            pipelines: state.pipelines.filter(p => p.id !== id),
            pipelineStages: remainingStages,
            opportunities: state.opportunities.filter(o => o.pipeline_id !== id)
          }
        })
      },
      addPipelineStage: (pipelineId, name) => {
        const id = 'stage-' + uuidv4().substring(0, 8)
        const newStage = { id, pipeline_id: pipelineId, name }
        set((state) => ({
          pipelineStages: {
            ...state.pipelineStages,
            [pipelineId]: [...(state.pipelineStages[pipelineId] || []), newStage]
          }
        }))
        return id
      },
      updatePipelineStageName: (stageId, name) => {
        set((state) => {
          const updatedStages: Record<string, any[]> = {}
          Object.keys(state.pipelineStages).forEach(pipeId => {
            updatedStages[pipeId] = state.pipelineStages[pipeId].map(s =>
              s.id === stageId ? { ...s, name } : s
            )
          })
          return { pipelineStages: updatedStages }
        })
      },
      deletePipelineStage: (stageId) => {
        set((state) => {
          const updatedStages: Record<string, any[]> = {}
          Object.keys(state.pipelineStages).forEach(pipeId => {
            updatedStages[pipeId] = state.pipelineStages[pipeId].filter(s => s.id !== stageId)
          })
          return {
            pipelineStages: updatedStages,
            opportunities: state.opportunities.filter(o => o.stage_id !== stageId)
          }
        })
      },
      addOpportunity: (opportunity) => {
        const id = 'opp-' + uuidv4().substring(0, 8)
        const newOpp = {
          ...opportunity,
          id,
          created_at: new Date().toISOString()
        }
        set((state) => ({
          opportunities: [...state.opportunities, newOpp]
        }))
        return id
      },
      updateOpportunity: (id, updates) => {
        set((state) => ({
          opportunities: state.opportunities.map(o => o.id === id ? { ...o, ...updates } : o)
        }))
      },
      deleteOpportunity: (id) => {
        set((state) => ({
          opportunities: state.opportunities.filter(o => o.id !== id)
        }))
      },
      moveOpportunity: (opportunityId, targetStageId) => {
        set((state) => ({
          opportunities: state.opportunities.map(o => o.id === opportunityId ? { ...o, stage_id: targetStageId } : o)
        }))
      }
    }),
    {
      name: 'chatbot-builder-storage',
      storage: createJSONStorage(() => demoAwareStorage),
      partialize: (state) => {

        const MAX_PERSISTED_CONVERSATIONS = 300
        const MAX_PERSISTED_MESSAGES = 3000
        const recentConversations = state.conversations.length > MAX_PERSISTED_CONVERSATIONS
          ? [...state.conversations]
              .sort((a, b) => new Date(b.last_message_at || 0).getTime() - new Date(a.last_message_at || 0).getTime())
              .slice(0, MAX_PERSISTED_CONVERSATIONS)
          : state.conversations
        const keptContactIds = new Set(recentConversations.map(cv => cv.contact_id))
        const recentContacts = state.contacts.length > MAX_PERSISTED_CONVERSATIONS
          ? state.contacts.filter(c => keptContactIds.has(c.id))
          : state.contacts

        const keptConvIds = new Set(recentConversations.map(c => c.id))
        const messagesInKeptConvs = state.conversations.length > MAX_PERSISTED_CONVERSATIONS
          ? state.messages.filter(m => keptConvIds.has(m.conversation_id))
          : state.messages
        const recentMessages = messagesInKeptConvs.length > MAX_PERSISTED_MESSAGES
          ? [...messagesInKeptConvs]
              .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
              .slice(0, MAX_PERSISTED_MESSAGES)
          : messagesInKeptConvs
        return {

          persistedAt: Date.now(),
          activeBotId: state.activeBotId,
          bots: state.bots,
          flows: state.flows,
          contacts: recentContacts,
          conversations: recentConversations,
          messages: recentMessages,
          channels: state.channels,
          broadcasts: state.broadcasts,
          cufs: state.cufs,
          mediaFolders: state.mediaFolders,
          mediaItems: state.mediaItems,
          aiTriggers: state.aiTriggers,
          simulatorErrors: state.simulatorErrors,
          pipelines: state.pipelines,
          pipelineStages: state.pipelineStages,
          opportunities: state.opportunities,
        }
      },

      merge: (persistedState: any, currentState) => {
        const saved = persistedState && typeof persistedState === 'object' ? persistedState : {}
        const arrayOrDefault = <T,>(value: unknown, fallback: T[]): T[] =>
          Array.isArray(value) ? value as T[] : fallback
        const objectOrDefault = <T extends Record<string, any>>(value: unknown, fallback: T): T =>
          value && typeof value === 'object' && !Array.isArray(value) ? value as T : fallback

        const PERSISTED_SNAPSHOT_MAX_AGE_MS = 2 * 60 * 60 * 1000
        const persistedAt = typeof saved.persistedAt === 'number' ? saved.persistedAt : 0
        const snapshotIsStale = Date.now() - persistedAt > PERSISTED_SNAPSHOT_MAX_AGE_MS

        return {
          ...currentState,
          ...saved,
          bots: arrayOrDefault(saved.bots, currentState.bots),
          flows: objectOrDefault(saved.flows, currentState.flows),
          contacts: snapshotIsStale ? currentState.contacts : arrayOrDefault(saved.contacts, currentState.contacts),
          conversations: snapshotIsStale ? currentState.conversations : arrayOrDefault(saved.conversations, currentState.conversations),
          messages: snapshotIsStale ? currentState.messages : arrayOrDefault(saved.messages, currentState.messages),
          channels: arrayOrDefault(saved.channels, currentState.channels),
          broadcasts: arrayOrDefault(saved.broadcasts, currentState.broadcasts),
          cufs: arrayOrDefault(saved.cufs, currentState.cufs),
          mediaFolders: arrayOrDefault(saved.mediaFolders, currentState.mediaFolders),
          mediaItems: arrayOrDefault(saved.mediaItems, currentState.mediaItems),
          aiTriggers: arrayOrDefault(saved.aiTriggers, currentState.aiTriggers),
          simulatorErrors: arrayOrDefault(saved.simulatorErrors, currentState.simulatorErrors),
          pipelines: arrayOrDefault(saved.pipelines, currentState.pipelines),
          pipelineStages: objectOrDefault(saved.pipelineStages, currentState.pipelineStages),
          opportunities: arrayOrDefault(saved.opportunities, currentState.opportunities),

          activeBotId: readTabActiveBotId() || readLastActiveBotId() || (typeof saved.activeBotId === 'string' ? saved.activeBotId : currentState.activeBotId),
        }
      },
    }
  )
)
