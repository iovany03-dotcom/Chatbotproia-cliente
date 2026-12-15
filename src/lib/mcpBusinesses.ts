import { MCP_TOOLS, type McpToolDef } from '@/lib/mcpServer'
import type { McpBotRef, McpProfile } from '@/lib/mcpOAuth'
import { AUDIT_PROFILE_TOOLS } from '@/lib/quoteAuditLogic'

export function textResult(text: string, isError = false) {
  return { content: [{ type: 'text' as const, text }], isError }
}

export const normalizeName = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

export function pickBusiness(bots: McpBotRef[], raw: unknown): McpBotRef | string {
  const list = bots.map(b => b.name).join(', ')
  const wanted = String(raw || '').trim()
  if (!wanted) return `Esta conexión tiene varios negocios (${list}). Indica en "negocio" sobre cuál trabajar.`
  const byId = bots.find(b => b.id === wanted)
  if (byId) return byId
  const w = normalizeName(wanted)
  const exact = bots.filter(b => normalizeName(b.name) === w)
  if (exact.length === 1) return exact[0]
  const partial = bots.filter(b => normalizeName(b.name).includes(w))
  if (partial.length === 1) return partial[0]
  if (partial.length > 1) return `"${wanted}" coincide con varios negocios (${partial.map(b => b.name).join(', ')}). Sé más específico.`
  return `No encontré un negocio llamado "${wanted}". Disponibles: ${list}.`
}

export function toolsForProfile(profile: McpProfile = ''): McpToolDef[] {
  return profile === 'auditoria' ? MCP_TOOLS.filter(t => AUDIT_PROFILE_TOOLS.has(t.name)) : MCP_TOOLS
}

export function toolAllowedInProfile(name: string, profile: McpProfile = ''): boolean {
  return profile !== 'auditoria' || AUDIT_PROFILE_TOOLS.has(name) || name === 'listar_negocios'
}

export function singleBusinessTools(bot: McpBotRef, profile: McpProfile = '') {
  return toolsForProfile(profile).map(t => ({
    ...t,
    description: `[Esta conexión es SOLO del negocio "${bot.name}"] ${t.description}`,
    inputSchema: {
      ...t.inputSchema,
      properties: { negocio: { type: 'string', description: `Opcional. Negocio sobre el que se pide; esta conexión solo tiene acceso a "${bot.name}" y si no coincide devuelve error.` }, ...(t.inputSchema?.properties || {}) }
    }
  }))
}

export function withBusinessHeader<T extends { content: any[] }>(result: T, businessName: string): T {
  const first = result.content?.[0]
  if (!first || first.type !== 'text') return result
  return { ...result, content: [{ ...first, text: `[Negocio: ${businessName}]\n${first.text}` }, ...result.content.slice(1)] }
}

export function multiBusinessTools(bots: McpBotRef[], profile: McpProfile = '') {
  const names = bots.map(b => b.name).join(', ')
  return [
    { name: 'listar_negocios', description: 'Lista los negocios (id y nombre) a los que da acceso esta conexión.', inputSchema: { type: 'object', properties: {} } },
    ...toolsForProfile(profile).map(t => ({
      ...t,
      inputSchema: {
        ...t.inputSchema,
        properties: { negocio: { type: 'string', description: `Negocio sobre el que trabajar (nombre o id). Disponibles: ${names}.` }, ...(t.inputSchema?.properties || {}) },
        required: ['negocio', ...(Array.isArray(t.inputSchema?.required) ? t.inputSchema.required : [])]
      }
    }))
  ]
}

