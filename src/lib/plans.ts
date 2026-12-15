export type PlanId = 'free' | 'start' | 'pro' | 'unlimited' | 'business'

export type PlanFeature =
  | 'inbox' | 'flows' | 'botBuilder' | 'broadcasts' | 'aiCenter' | 'aiTools' | 'mcp'
  | 'basicAnalytics' | 'advancedAnalytics' | 'crm' | 'copilot' | 'api' | 'superAssistant'
  | 'enterpriseAutomation' | 'customPlatforms'

export const PLAN_FEATURE_LABELS: Record<PlanFeature, string> = {
  inbox: 'Bandeja de entrada',
  flows: 'Flujos',
  botBuilder: 'Constructor de Bot',
  broadcasts: 'Retransmisiones',
  aiCenter: 'Centro de IA',
  aiTools: 'Herramientas de IA',
  mcp: 'Modificación / herramientas MCP',
  basicAnalytics: 'Analítica básica',
  advancedAnalytics: 'Analítica avanzada por usuario',
  crm: 'CRM',
  copilot: 'Copiloto',
  api: 'API',
  superAssistant: 'Súper Asistente',
  enterpriseAutomation: 'Automatización empresarial avanzada',
  customPlatforms: 'Integración con plataformas personalizadas con IA'
}

export const PLAN_FEATURE_ORDER: PlanFeature[] = [
  'inbox', 'flows', 'botBuilder', 'broadcasts', 'aiCenter', 'aiTools', 'mcp', 'basicAnalytics',
  'advancedAnalytics', 'crm', 'copilot', 'api', 'superAssistant', 'enterpriseAutomation', 'customPlatforms'
]

const CORE: PlanFeature[] = ['inbox', 'flows', 'botBuilder', 'broadcasts', 'aiCenter', 'aiTools', 'mcp', 'basicAnalytics']
const FROM_UNLIMITED: PlanFeature[] = [...CORE, 'advancedAnalytics', 'crm', 'copilot', 'api']

export interface Plan {
  id: PlanId
  name: string
  priceMxn: number
  contactLimit: number | null
  userLimit: number | null
  tagline: string
  highlights: string[]
  excludes: string[]
  features: PlanFeature[]

  badge: string
}

export const PLANS: Plan[] = [
  {
    id: 'start',
    name: 'Start',
    priceMxn: 499,
    contactLimit: 300,
    userLimit: 1,
    tagline: 'Entrada a ChatbotProIA para negocios pequeños que quieren automatizar atención sin pagar por funciones empresariales.',
    highlights: [
      'WhatsApp, Instagram, Facebook y correo sin límite de canales conectados',
      'Bandeja de entrada para centralizar conversaciones',
      'Flujos, Constructor de Bot y retransmisiones',
      'Centro de IA y herramientas cognitivas',
      'Modificación y configuración de herramientas MCP',
      'Analítica básica: contactos, nuevos contactos, canal de origen y atención humano/bot'
    ],
    excludes: ['CRM', 'Copiloto', 'API', 'Súper Asistente', 'Analítica avanzada por usuario'],
    features: CORE,
    badge: 'Start'
  },
  {
    id: 'pro',
    name: 'Pro',
    priceMxn: 999,
    contactLimit: 2500,
    userLimit: 2,
    tagline: 'El mismo núcleo de IA de Start, con mayor capacidad para negocios con más conversaciones.',
    highlights: [
      'Todo lo incluido en Start',
      'Hasta 2,500 contactos activos al mes',
      'Acceso para 2 usuarios',
      'Centro de IA completo y modificación de herramientas MCP'
    ],
    excludes: ['CRM', 'Copiloto', 'API', 'Súper Asistente', 'Analítica avanzada por usuario'],
    features: CORE,
    badge: 'Pro'
  },
  {
    id: 'unlimited',
    name: 'Unlimited',
    priceMxn: 1499,
    contactLimit: null,
    userLimit: null,
    tagline: 'El punto de entrada a la plataforma completa de ChatbotProIA.',
    highlights: [
      'Todo Pro, con contactos y usuarios ilimitados',
      'CRM integrado',
      'Copiloto: sugerencias de respuesta con el historial de la conversación',
      'API para conectar con otros sistemas',
      'Analítica avanzada por usuario: tiempos de respuesta, mensajes contestados y rangos de tiempo'
    ],
    excludes: ['Súper Asistente', 'Integración con plataformas personalizadas con IA'],
    features: FROM_UNLIMITED,
    badge: 'Unlimited'
  },
  {
    id: 'business',
    name: 'Business',
    priceMxn: 2499,
    contactLimit: null,
    userLimit: null,
    tagline: 'Para empresas que quieren llevar ChatbotProIA más allá de atención y conectar automatizaciones con su operación.',
    highlights: [
      'Todo Unlimited',
      'Automatizaciones empresariales avanzadas (procesos de varios pasos y lógica operativa compleja)',
      'Integraciones operativas avanzadas: API, webhooks y herramientas MCP',
      'Súper Asistente, con uso empresarial para equipos y operación interna',
      'Integración con plataformas personalizadas que tengan IA'
    ],
    excludes: [],
    features: [...FROM_UNLIMITED, 'superAssistant', 'enterpriseAutomation', 'customPlatforms'],
    badge: 'Business'
  }
]

export const FREE_PLAN: Plan = {
  id: 'free',
  name: 'Free',
  priceMxn: 0,
  contactLimit: null,
  userLimit: null,
  tagline: 'Prueba gratis de 7 días con acceso a todas las funciones.',
  highlights: ['Acceso a todas las funciones por 7 días', 'Contactos y usuarios sin límite durante la prueba'],
  excludes: [],
  features: PLAN_FEATURE_ORDER,
  badge: 'Free'
}

export const ALL_PLANS: Plan[] = [FREE_PLAN, ...PLANS]

export const PLAN_NOTES = [
  'Todos los planes incluyen canales ilimitados: WhatsApp, Instagram, Facebook y correo.',
  'Los costos de terceros —como el consumo de modelos de IA y los cargos de Meta/WhatsApp— son independientes de la mensualidad de la plataforma.',
  'Contacto activo: una persona única que interactúa con las automatizaciones durante el mes; cuenta una sola vez aunque envíe varios mensajes.'
]

export const TRIAL_DAYS = 7

export function getPlan(id: string | null | undefined): Plan | null {
  return ALL_PLANS.find(p => p.id === id) || null
}

export function minPlanFor(feature: PlanFeature): Plan | null {
  return PLANS.find(p => p.features.includes(feature)) || null
}

export const SUBSCRIPTION_STATUSES = ['pending', 'trialing', 'active', 'past_due', 'paused', 'canceled'] as const
export type SubscriptionStatus = typeof SUBSCRIPTION_STATUSES[number]

export const STATUS_LABELS: Record<SubscriptionStatus, string> = {
  pending: 'Pendiente de pago',
  trialing: 'En prueba',
  active: 'Activa',
  past_due: 'Pago vencido',
  paused: 'Pausada',
  canceled: 'Cancelada'
}

export interface AccountSubscription {
  bot_id: string
  plan_id: PlanId
  grandfathered: boolean
  status: SubscriptionStatus
  current_period_start: string | null
  current_period_end: string | null
  cancel_at_period_end: boolean
  stripe_customer_id: string | null
  stripe_subscription_id: string | null
  stripe_price_id: string | null
  notes: string | null
  updated_by: string | null
  updated_at: string
}

type SubAccess = Pick<AccountSubscription, 'plan_id' | 'grandfathered'> & Partial<Pick<AccountSubscription, 'status' | 'current_period_end' | 'stripe_subscription_id'>>

export function trialDaysLeft(sub: SubAccess | null | undefined, now = Date.now()): number | null {
  if (!sub || sub.grandfathered || sub.status !== 'trialing' || sub.stripe_subscription_id || !sub.current_period_end) return null
  const ms = new Date(sub.current_period_end).getTime() - now
  return ms > 0 ? Math.ceil(ms / 86_400_000) : 0
}

export function isTrialExpired(sub: SubAccess | null | undefined, now = Date.now()): boolean {
  return trialDaysLeft(sub, now) === 0
}

export function hasPlanFeature(sub: SubAccess | null | undefined, feature: PlanFeature, enforced: boolean): boolean {
  if (!enforced || !sub || sub.grandfathered) return true
  if (isTrialExpired(sub)) return false
  return !!getPlan(sub.plan_id)?.features.includes(feature)
}

export function getContactLimit(sub: Pick<AccountSubscription, 'plan_id' | 'grandfathered'> | null | undefined, enforced: boolean): number | null {
  if (!enforced || !sub || sub.grandfathered) return null
  return getPlan(sub.plan_id)?.contactLimit ?? null
}

export function getUserLimit(sub: Pick<AccountSubscription, 'plan_id' | 'grandfathered'> | null | undefined, enforced: boolean): number | null {
  if (!enforced || !sub || sub.grandfathered) return null
  return getPlan(sub.plan_id)?.userLimit ?? null
}

export function formatPriceMxn(amount: number): string {
  return `$${amount.toLocaleString('es-MX')}`
}

export function planBadge(sub: SubAccess | null | undefined): string {
  if (!sub) return 'Pro'
  if (sub.grandfathered) return 'Pro'
  const left = trialDaysLeft(sub)
  if (left !== null) return left === 0 ? 'Prueba terminada' : `Prueba · ${left} d`
  return getPlan(sub.plan_id)?.badge || 'Pro'
}
