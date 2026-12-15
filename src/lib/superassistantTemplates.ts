export type SuperassistantTemplateCase = 'nuevaPregunta' | 'yaRespondida' | 'cotizacionBorrador' | 'avisoGeneral'

export interface SuggestedTemplate {
  name: string
  language: string
  category: string
  bodyText: string
  bodyExample: string[]
}

export const SUPERASSISTANT_NEW_QUESTION_TEMPLATE: SuggestedTemplate = {
  name: 'superasistente_nueva_pregunta',
  language: 'es_MX',
  category: 'UTILITY',
  bodyText: '🦸 Nueva pregunta de {{1}}:\n\n"{{2}}"\n\nResponde citando este mensaje con la respuesta que le quieres dar al cliente.',
  bodyExample: ['Carlos', '¿Tienen servicio para 150 personas?']
}

export const SUPERASSISTANT_NEW_QUESTION_UTILITY_TEMPLATE: SuggestedTemplate = {
  name: 'superasistente_consulta_pendiente',
  language: 'es_MX',
  category: 'UTILITY',
  bodyText: 'Tienes una consulta pendiente del cliente {{1}}: {{2}}. Responde a este mensaje para atenderla.',
  bodyExample: ['Carlos', '¿Tienen servicio para 150 personas?']
}

export const SUPERASSISTANT_NEW_QUESTION_LINK_TEMPLATE: SuggestedTemplate = {
  name: 'superasistente_consulta_enlace',
  language: 'es_MX',
  category: 'UTILITY',
  bodyText: 'Tienes una consulta pendiente del cliente {{1}}: {{2}}. Para verla entra a {{3}} y responde a este mensaje para atenderla.',
  bodyExample: ['Carlos', '¿Tienen servicio para 150 personas?', 'https://panel.tudominio.com/inbox?conversation=00000000-0000-0000-0000-000000000000']
}

export const SUPERASSISTANT_ANSWERED_TEMPLATE: SuggestedTemplate = {
  name: 'superasistente_ya_respondida',
  language: 'es_MX',
  category: 'UTILITY',
  bodyText: '✅ {{1}} ya le dio respuesta a la consulta de Súper Asistente de {{2}}. No hace falta que tú también contestes.',
  bodyExample: ['Lucy', 'Oscar']
}

export const ADMIN_GENERAL_NOTICE_TEMPLATE: SuggestedTemplate = {
  name: 'aviso_administrador',
  language: 'es_MX',
  category: 'UTILITY',
  bodyText: 'Aviso de {{1}}: {{2}}. Revisa la conversación en ChatbotProIA.',
  bodyExample: ['Mi Empresa', 'Rafael mandó su comprobante de anticipo']
}

export const PROVIDER_SERVICE_INQUIRY_TEMPLATE: SuggestedTemplate = {
  name: 'proveedor_servicio_fecha',
  language: 'es_MX',
  category: 'UTILITY',
  bodyText: 'Hola {{1}}, tenemos un cliente interesado en {{2}} para el {{3}}. ¿Nos confirmas si tienes disponibilidad? Responde a este mensaje.',
  bodyExample: ['Juan', 'DJ con audio e iluminación', 'sábado 14 de noviembre']
}

export const TEMPLATE_VARIABLE_LABELS: Record<string, string[]> = {
  [PROVIDER_SERVICE_INQUIRY_TEMPLATE.name]: ['Nombre del proveedor', 'Servicio de interés', 'Para qué fecha']
}

export const SUPERASSISTANT_TEMPLATE_CASES: {
  id: SuperassistantTemplateCase
  label: string
  description: string
  variables: [string, string]
  suggested?: SuggestedTemplate

  utilityAlternative?: SuggestedTemplate
}[] = [
  {
    id: 'nuevaPregunta',
    label: 'Cuando el bot no sabe responder',
    description: 'El aviso de que un cliente necesita tu ayuda. Respondes citándolo.',
    variables: ['nombre del cliente', 'la pregunta'],
    suggested: SUPERASSISTANT_NEW_QUESTION_TEMPLATE,
    utilityAlternative: SUPERASSISTANT_NEW_QUESTION_UTILITY_TEMPLATE
  },
  {
    id: 'yaRespondida',
    label: 'Cuando otro administrador ya respondió',
    description: 'Avisa a los demás que alguien ya contestó, para que no contesten dos veces.',
    variables: ['quién respondió', 'nombre del cliente'],
    suggested: SUPERASSISTANT_ANSWERED_TEMPLATE
  },
  {
    id: 'cotizacionBorrador',
    label: 'Cotización en borrador',
    description: 'Primer aviso de una cotización por revisar. Al responderle, te llega completa con la foto y el botón "Enviar".',
    variables: ['nombre del cliente', 'el resumen de la cotización'],
    utilityAlternative: SUPERASSISTANT_NEW_QUESTION_UTILITY_TEMPLATE
  },
  {
    id: 'avisoGeneral',
    label: 'Avisos de reglas (Notificar Administrador)',
    description: 'Avisos como "dio un anticipo", "se le hace caro" o "la IA se quedó sin saldo", para los administradores con WhatsApp activo.',
    variables: ['nombre del negocio', 'el aviso'],
    suggested: ADMIN_GENERAL_NOTICE_TEMPLATE
  }
]

export function getSuperassistantTemplate(settings: any, caseId: SuperassistantTemplateCase): { name: string; language: string } {
  const chosen = settings?.aiTools?.superasistenteTemplates?.[caseId]
  if (chosen?.name && chosen?.language) return { name: String(chosen.name), language: String(chosen.language) }
  if (caseId === 'avisoGeneral') return { name: ADMIN_GENERAL_NOTICE_TEMPLATE.name, language: ADMIN_GENERAL_NOTICE_TEMPLATE.language }
  if (caseId === 'yaRespondida') return { name: SUPERASSISTANT_ANSWERED_TEMPLATE.name, language: SUPERASSISTANT_ANSWERED_TEMPLATE.language }

  if (caseId === 'cotizacionBorrador') return getSuperassistantTemplate(settings, 'nuevaPregunta')
  return { name: SUPERASSISTANT_NEW_QUESTION_TEMPLATE.name, language: SUPERASSISTANT_NEW_QUESTION_TEMPLATE.language }
}

export function countTemplateVars(bodyText: string): number {
  let max = 0
  for (const m of String(bodyText || '').matchAll(/\{\{\s*(\d+)\s*\}\}/g)) max = Math.max(max, Number(m[1]))
  return max
}

export type TemplateAudience = 'asistente' | 'clientes'

export function assistantTemplateNames(settings: any): Set<string> {
  const names = new Set<string>([
    SUPERASSISTANT_NEW_QUESTION_TEMPLATE.name,
    SUPERASSISTANT_NEW_QUESTION_UTILITY_TEMPLATE.name,
    SUPERASSISTANT_NEW_QUESTION_LINK_TEMPLATE.name,
    SUPERASSISTANT_ANSWERED_TEMPLATE.name,
    ADMIN_GENERAL_NOTICE_TEMPLATE.name,
    PROVIDER_SERVICE_INQUIRY_TEMPLATE.name
  ])
  for (const c of SUPERASSISTANT_TEMPLATE_CASES) names.add(getSuperassistantTemplate(settings, c.id).name)
  const rules = settings?.providerContactRules
  if (rules && typeof rules === 'object') {
    for (const r of Object.values(rules) as any[]) if (r?.templateName) names.add(String(r.templateName))
  }
  return names
}

export function templateAudience(settings: any, templateName: string, derived?: Set<string>): TemplateAudience {
  const manual = settings?.templateAudience?.[templateName]
  if (manual === 'asistente' || manual === 'clientes') return manual
  return (derived || assistantTemplateNames(settings)).has(templateName) ? 'asistente' : 'clientes'
}
