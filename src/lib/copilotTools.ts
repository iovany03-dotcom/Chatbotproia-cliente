import type { AIToolDefinition, AIToolExecutor } from '@/lib/aiProviders'
import { PRESTASHOP_TOOL_DEFINITIONS, PRESTASHOP_BESTSELLERS_TOOL_DEFINITION, PRESTASHOP_CATEGORIES_TOOL_DEFINITION } from '@/lib/prestashop'
import { buildSkydropxToolDefinitions, type SkydropxToolSettings } from '@/lib/skydropx'
import { buildQuoterToolDefinitions, buildQuoterExecutor, isQuoterEnabled, QUOTER_TOOL_NAME } from '@/lib/quoterTools'
import type { Bot } from '@/types'

export function buildCopilotBaseTools(opts: {
  bot: Bot | undefined
  logNote?: (content: string) => Promise<void> | void
}): { tools: AIToolDefinition[]; execute: AIToolExecutor } {
  const settings = opts.bot?.settings
  const copilotIA = settings?.copilotIA || {}

  const prestashopCreds = (settings?.prestashopUrl && settings?.prestashopApiKey)
    ? { baseUrl: String(settings.prestashopUrl), apiKey: String(settings.prestashopApiKey) }
    : null
  const usePrestashopTools = !!(copilotIA.usePrestashop && prestashopCreds)

  const skydropxCreds = (settings?.skydropxClientId && settings?.skydropxClientSecret)
    ? { clientId: String(settings.skydropxClientId), clientSecret: String(settings.skydropxClientSecret) }
    : null
  const useSkydropxTools = !!(copilotIA.useSkydropx && skydropxCreds)
  const skydropxToolSettings: SkydropxToolSettings = {
    originPostalCode: settings?.skydropxOriginPostalCode,
    originAreaLevel1: settings?.skydropxOriginAreaLevel1,
    originAreaLevel2: settings?.skydropxOriginAreaLevel2,
    originAreaLevel3: settings?.skydropxOriginAreaLevel3,
    boxSizes: settings?.skydropxBoxSizes,
    aiPicksBoxSize: settings?.skydropxAiPicksBoxSize,
    enabledCarriers: settings?.skydropxEnabledCarriers
  }

  const quoterSettings = settings?.quoter
  const useQuoterTools = !!(copilotIA.useQuoter && isQuoterEnabled(quoterSettings))
  const quoterExecutor = useQuoterTools ? buildQuoterExecutor({ settings: quoterSettings!, logNote: opts.logNote }) : null

  const tools: AIToolDefinition[] = [
    ...(usePrestashopTools ? PRESTASHOP_TOOL_DEFINITIONS : []),
    ...(usePrestashopTools && settings?.prestashopFields?.product?.bestSellers ? [PRESTASHOP_BESTSELLERS_TOOL_DEFINITION] : []),
    ...(usePrestashopTools && settings?.prestashopFields?.product?.categories ? [PRESTASHOP_CATEGORIES_TOOL_DEFINITION] : []),
    ...(useSkydropxTools ? buildSkydropxToolDefinitions({ useQuote: true, useTrack: true, settings: skydropxToolSettings }) : []),
    ...(useQuoterTools ? buildQuoterToolDefinitions(quoterSettings!) : [])
  ]

  const execute: AIToolExecutor = async (toolName, toolInput) => {
    if (!opts.bot) return 'No hay un bot activo.'
    if (toolName === 'buscar_pedido_prestashop' || toolName === 'buscar_producto_prestashop' || toolName === 'productos_mas_vendidos_prestashop' || toolName === 'categorias_prestashop') {
      try {
        const res = await fetch('/api/prestashop/tool-call', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ botId: opts.bot.id, baseUrl: prestashopCreds!.baseUrl, apiKey: prestashopCreds!.apiKey, name: toolName, input: toolInput, fieldsConfig: settings?.prestashopFields })
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Error al consultar la tienda.')
        return data.result || ''
      } catch (err: any) {
        return `Error al consultar la tienda: ${err.message || 'error desconocido'}.`
      }
    }
    if (toolName === 'rastrear_envio_skydropx' || toolName === 'cotizar_envio_skydropx') {
      try {
        const res = await fetch('/api/skydropx/tool-call', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ botId: opts.bot.id, clientId: skydropxCreds!.clientId, clientSecret: skydropxCreds!.clientSecret, name: toolName, input: toolInput, toolSettings: skydropxToolSettings })
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Error al consultar Skydropx.')
        return data.result || ''
      } catch (err: any) {
        return `Error al consultar Skydropx: ${err.message || 'error desconocido'}.`
      }
    }
    if (toolName === QUOTER_TOOL_NAME && quoterExecutor) {
      return quoterExecutor(toolName, toolInput)
    }
    return `Herramienta desconocida: ${toolName}.`
  }

  return { tools, execute }
}
