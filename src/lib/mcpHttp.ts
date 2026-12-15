import { NextResponse } from 'next/server'
import { resolveMcpBotByToken, callMcpTool } from '@/lib/mcpServer'
import { textResult, pickBusiness, multiBusinessTools, singleBusinessTools, withBusinessHeader, toolAllowedInProfile } from '@/lib/mcpBusinesses'
import { resolveAccessToken, loadFullBot, requestOrigin, AUDIT_MCP_PATH, type McpBotRef, type McpProfile } from '@/lib/mcpOAuth'

const SERVER_INFO = { name: 'chatbotproia', title: 'ChatbotProIA', version: '1.0.0' }
const DEFAULT_PROTOCOL_VERSION = '2025-06-18'

function jsonRpcResult(id: any, result: any) {
  return NextResponse.json({ jsonrpc: '2.0', id, result })
}
function jsonRpcError(id: any, code: number, message: string, status = 200, headers?: Record<string, string>) {
  return NextResponse.json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, { status, headers })
}

function unauthorizedHeaders(request: Request, endpointProfile: McpProfile): Record<string, string> {
  const path = endpointProfile === 'auditoria' ? `/.well-known/oauth-protected-resource${AUDIT_MCP_PATH}` : '/.well-known/oauth-protected-resource'
  return { 'WWW-Authenticate': `Bearer resource_metadata="${requestOrigin(request)}${path}"` }
}

const AUDIT_INSTRUCTIONS = 'Perfil de AUDITORÍA DE COTIZACIONES: solo puedes consultar, modificar borradores con cambios estructurados, guardar resultados y pedir aprobaciones/revisiones internas a los asesores por WhatsApp. No puedes mandarle nada a un cliente ni aprobar productos: eso lo decide un asesor. Ninguna herramienta usa IA del servidor: tú haces el análisis (fotos, productos, precios). Flujo por ejecución: obtener_cotizaciones_para_auditar (lote de 3 a 5, con token_bloqueo) → por cada una obtener_contexto_completo_cotizacion → buscar_productos_catalogo / modificar_borrador_directo / enviar_producto_a_aprobacion / mandar_cotizacion_a_revision → guardar_resultado_auditoria (siempre, aunque no hayas cambiado nada). Si la ejecución se corta, la reserva vence sola y la cotización vuelve a salir.'

export async function handleMcpPost(request: Request, endpointProfile: McpProfile = ''): Promise<NextResponse> {
  const authHeader = request.headers.get('authorization') || ''
  const token = authHeader.match(/^Bearer\s+(.+)$/i)?.[1] || null

  const direct = await resolveMcpBotByToken(token)
  const oauth = direct ? null : await resolveAccessToken(token)
  const bots: McpBotRef[] | null = direct ? [{ id: direct.id, name: direct.name }] : oauth?.bots || null
  const profile: McpProfile = endpointProfile === 'auditoria' || oauth?.profile === 'auditoria' ? 'auditoria' : ''

  let body: any
  try {
    body = await request.json()
  } catch {
    return jsonRpcError(null, -32700, 'Parse error: el cuerpo no es JSON válido.')
  }

  const { id, method, params } = body || {}
  const isNotification = id === undefined

  if (!bots) {
    if (isNotification) return new NextResponse(null, { status: 401, headers: unauthorizedHeaders(request, endpointProfile) })
    return jsonRpcError(id, -32001, 'Token inválido o faltante. Manda "Authorization: Bearer <tu token>" — el mismo token de Ajustes → Integraciones → API.', 401, unauthorizedHeaders(request, endpointProfile))
  }

  if (isNotification) {

    return new NextResponse(null, { status: 202 })
  }

  try {
    switch (method) {
      case 'initialize': {
        const clientProtocolVersion = typeof params?.protocolVersion === 'string' ? params.protocolVersion : DEFAULT_PROTOCOL_VERSION
        return jsonRpcResult(id, {
          protocolVersion: clientProtocolVersion,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
          instructions: profile === 'auditoria'
            ? `${bots.length === 1 ? `Conector de ${bots[0].name} en ChatbotProIA.` : `Conector de ChatbotProIA con ${bots.length} negocios: ${bots.map(b => b.name).join(', ')}. Cada herramienta pide "negocio" (nombre o id).`} ${AUDIT_INSTRUCTIONS}`
            : bots.length === 1
            ? `Conector de ${bots[0].name} en ChatbotProIA. Puedes consultar conversaciones, contactos y estadísticas, ver y modificar el prompt de negocio, prender/apagar funciones, y responder a un cliente real (modo Súper Asistente).`
            : `Conector de ChatbotProIA con ${bots.length} negocios: ${bots.map(b => b.name).join(', ')}. Cada herramienta pide el parámetro "negocio" (nombre o id) para saber sobre cuál trabajar; usa listar_negocios para verlos. Puedes consultar conversaciones, contactos y estadísticas, ver y modificar el prompt de negocio, prender/apagar funciones, y responder a un cliente real (modo Súper Asistente).`
        })
      }
      case 'ping':
        return jsonRpcResult(id, {})
      case 'tools/list':
        return jsonRpcResult(id, { tools: bots.length === 1 ? singleBusinessTools(bots[0], profile) : multiBusinessTools(bots, profile) })
      case 'tools/call': {
        const toolName = String(params?.name || '')
        const rawArgs = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {}

        if (!toolAllowedInProfile(toolName, profile)) {
          return jsonRpcResult(id, textResult(`La herramienta "${toolName}" no está permitida en el perfil de auditoría de cotizaciones (no puede mandarle nada al cliente, aprobar productos ni cambiar la configuración).`, true))
        }
        if (toolName === 'listar_negocios') {
          return jsonRpcResult(id, textResult(JSON.stringify(bots, null, 2)))
        }
        let target: McpBotRef | null = bots[0]
        const { negocio, ...toolArgs } = rawArgs as Record<string, any>
        if (bots.length > 1) {
          const picked = pickBusiness(bots, negocio)
          if (typeof picked === 'string') return jsonRpcResult(id, textResult(picked, true))
          target = picked
        } else if (String(negocio ?? '').trim() && typeof pickBusiness(bots, negocio) === 'string') {

          return jsonRpcResult(id, textResult(`Esta conexión solo tiene acceso al negocio "${bots[0].name}", no a "${String(negocio).trim()}". Para consultar otro negocio hay que conectarlo (ChatGPT → Complementos → ChatbotProIA, y marcar el negocio al autorizar).`, true))
        }
        const bot = (direct && direct.id === target.id) ? direct : await loadFullBot(target.id)
        if (!bot) return jsonRpcResult(id, textResult('Ese negocio ya no existe.', true))
        const result = await callMcpTool(bot, toolName, toolArgs)
        return jsonRpcResult(id, withBusinessHeader(result, bot.name))
      }
      default:
        return jsonRpcError(id, -32601, `Método no soportado: ${method}`)
    }
  } catch (err: any) {
    console.error('MCP: Error procesando request', method, err)
    return jsonRpcError(id, -32603, err.message || 'Error interno.')
  }
}
