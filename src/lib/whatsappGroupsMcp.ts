import type { McpToolDef } from '@/lib/mcpServer'
import { loadWhatsAppCreds, listGroups, createGroup, groupInfo, groupInviteLink, sendGroupText, inviteToGroup } from '@/lib/whatsappGroups'

type McpResult = { content: { type: 'text'; text: string }[]; isError?: boolean }
const text = (t: string, isError = false): McpResult => ({ content: [{ type: 'text', text: t }], isError })

export const GROUP_MCP_TOOLS: McpToolDef[] = [
  {
    name: 'listar_grupos_whatsapp',
    description: 'Lista los grupos de WhatsApp del número del negocio (id y nombre). Úsala antes de invitar o escribir en un grupo.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'crear_grupo_whatsapp',
    description: 'Crea un grupo de WhatsApp con el número del negocio (máximo 8 personas; solo números con cuenta oficial). El negocio no puede agregar personas directamente: después usa invitar_a_grupo_whatsapp para mandarles la liga. El grupo aparece en listar_grupos_whatsapp a los pocos segundos.',
    inputSchema: {
      type: 'object',
      properties: {
        nombre: { type: 'string', description: 'Nombre del grupo (máx. 128 caracteres).' },
        descripcion: { type: 'string', description: 'Descripción (opcional).' },
        aprobar_entradas: { type: 'boolean', description: 'true para que cada persona que quiera entrar tenga que ser aprobada. Default false.' }
      },
      required: ['nombre']
    }
  },
  {
    name: 'invitar_a_grupo_whatsapp',
    description: 'Manda la invitación a un grupo de WhatsApp a uno o varios números. Si la persona escribió en las últimas 24 h le llega la liga como mensaje; si no, se usa la plantilla de invitación configurada en el panel. ESTO SÍ LES LLEGA.',
    inputSchema: {
      type: 'object',
      properties: {
        grupo_id: { type: 'string', description: 'Id del grupo (ver listar_grupos_whatsapp).' },
        telefonos: { type: 'array', items: { type: 'string' }, description: 'Números de WhatsApp con lada (ej. 5215512345678). Máx. 8.' }
      },
      required: ['grupo_id', 'telefonos']
    }
  },
  {
    name: 'mensaje_a_grupo_whatsapp',
    description: 'Escribe un mensaje de texto en un grupo de WhatsApp del negocio, tal cual. ESTO SÍ LE LLEGA A TODO EL GRUPO.',
    inputSchema: {
      type: 'object',
      properties: {
        grupo_id: { type: 'string', description: 'Id del grupo (ver listar_grupos_whatsapp).' },
        mensaje: { type: 'string', description: 'Texto exacto que se manda al grupo.' }
      },
      required: ['grupo_id', 'mensaje']
    }
  },
  {
    name: 'ver_grupo_whatsapp',
    description: 'Detalle de un grupo de WhatsApp: participantes, liga de invitación y si está suspendido.',
    inputSchema: { type: 'object', properties: { grupo_id: { type: 'string' } }, required: ['grupo_id'] }
  }
]

export const GROUP_MCP_TOOL_NAMES = new Set(GROUP_MCP_TOOLS.map(t => t.name))

export async function callGroupMcpTool(bot: { id: string }, name: string, args: any): Promise<McpResult> {
  const creds = await loadWhatsAppCreds(bot.id)
  if (!creds) return text('Este negocio no tiene un número de WhatsApp conectado.', true)
  const groupId = String(args?.grupo_id || '').trim()

  switch (name) {
    case 'listar_grupos_whatsapp': {
      const r = await listGroups(creds)
      if (!r.ok) return text(`Meta no dio la lista de grupos: ${r.error}`, true)
      if (r.groups.length === 0) return text('El número todavía no tiene grupos.')
      return text(r.groups.map(g => `- ${g.subject || 'Sin nombre'} (id: ${g.id})`).join('\n'))
    }
    case 'crear_grupo_whatsapp': {
      const r = await createGroup(creds, { subject: args?.nombre, description: args?.descripcion, approvalRequired: args?.aprobar_entradas === true })
      if (!r.ok) return text(`Meta no creó el grupo: ${r.error}`, true)
      return text(`Grupo "${String(args?.nombre).trim()}" en creación. En unos segundos aparece en listar_grupos_whatsapp con su id; luego invita a las personas con invitar_a_grupo_whatsapp.`)
    }
    case 'invitar_a_grupo_whatsapp': {
      if (!groupId) return text('Falta grupo_id.', true)
      const phones: string[] = (Array.isArray(args?.telefonos) ? args.telefonos : []).map(String).filter(Boolean).slice(0, 8)
      if (phones.length === 0) return text('Falta a quién invitar (telefonos).', true)
      const info = await groupInfo(creds, groupId)
      const lines: string[] = []
      for (const phone of phones) {
        const r = await inviteToGroup({ ...creds, botId: bot.id }, groupId, phone, info.info?.subject)
        lines.push(r.ok ? `✅ ${phone}: invitación enviada (${r.via}).` : `❌ ${phone}: ${r.error}`)
      }
      return text(lines.join('\n'))
    }
    case 'mensaje_a_grupo_whatsapp': {
      if (!groupId) return text('Falta grupo_id.', true)
      const r = await sendGroupText({ ...creds, botId: bot.id }, groupId, args?.mensaje, 'ChatGPT (MCP)')
      return r.ok ? text('Mensaje enviado al grupo.') : text(`Meta no mandó el mensaje: ${r.error}`, true)
    }
    case 'ver_grupo_whatsapp': {
      if (!groupId) return text('Falta grupo_id.', true)
      const [info, link] = await Promise.all([groupInfo(creds, groupId), groupInviteLink(creds, groupId)])
      if (!info.ok) return text(`Meta no dio el grupo: ${info.error}`, true)
      const i: any = info.info || {}
      const parts: any[] = Array.isArray(i.participants?.data) ? i.participants.data : Array.isArray(i.participants) ? i.participants : []
      return text([
        `Grupo: ${i.subject || 'Sin nombre'}${i.suspended ? ' (⚠️ suspendido por Meta)' : ''}`,
        i.description ? `Descripción: ${i.description}` : '',
        `Participantes (${i.total_participant_count ?? parts.length}/8): ${parts.map(p => p.username || (p.wa_id ? `+${p.wa_id}` : p.user_id)).join(', ') || 'ninguno todavía'}`,
        `Liga de invitación: ${link.link || 'no disponible'}`
      ].filter(Boolean).join('\n'))
    }
    default:
      return text('Herramienta desconocida.', true)
  }
}
