export type FindingSeverity = 'error' | 'warning' | 'suggestion'

export interface FlowFinding {
  id: string
  severity: FindingSeverity
  title: string
  description: string
  nodeId?: string
}

function getConditionBranches(data: any): { id: string; logic?: string; conditions: { variable: string; condition: string; value: string }[] }[] {
  if (Array.isArray(data?.branches) && data.branches.length > 0) return data.branches
  return [{
    id: 'true',
    logic: 'AND',
    conditions: [{ variable: data?.variable || '', condition: data?.condition || 'igual a', value: data?.value || '' }]
  }]
}

const NODE_TYPE_LABELS: Record<string, string> = {
  startNode: 'Inicio del Flujo',
  messageNode: 'Enviar Mensaje',
  inputNode: 'Capturar Entrada',
  conditionNode: 'Condición',
  aiNode: 'Respuesta con IA',
  actionsNode: 'Acciones',
  waitNode: 'Esperar',
  emailNode: 'Enviar Correo',
  splitNode: 'Dividir Tráfico'
}

function nodeLabel(node: any): string {
  if (!node) return 'nodo desconocido'
  return node.data?.nodeName || NODE_TYPE_LABELS[node.type] || node.type || node.id
}

function describeBranchConditions(branch: any): string {
  const parts = (branch.conditions || []).map((c: any) => `${c.variable || '¿?'} ${c.condition || 'Es'} "${c.value ?? ''}"`)
  const joiner = branch.logic === 'OR' ? ' o ' : ' y '
  return parts.join(joiner) || 'condición vacía'
}

export interface FlowAnalyzerInput {
  nodes: any[]
  edges: any[]
  startNodeId?: string

  siblingFlows: { id: string; name: string; nodes: any[] }[]

  customCufKeys: string[]
}

export function analyzeFlowStatic(input: FlowAnalyzerInput): FlowFinding[] {
  const { nodes, edges, startNodeId, siblingFlows, customCufKeys } = input
  const findings: FlowFinding[] = []
  const realNodes = nodes.filter(n => n.id !== '__metadata__')
  const nodesById = new Map(realNodes.map(n => [n.id, n]))
  let seq = 0
  const push = (severity: FindingSeverity, title: string, description: string, nodeId?: string) => {
    findings.push({ id: `f-${seq++}`, severity, title, description, nodeId })
  }

  const effectiveStartId = startNodeId && nodesById.has(startNodeId) ? startNodeId : null
  if (!effectiveStartId) {
    push('error', 'Sin paso inicial definido', 'Este flujo no tiene un nodo marcado como "paso inicial" — usa el botón ▶ en un nodo para marcarlo, o el bot no sabrá por dónde empezar a menos que otra regla (palabra clave, disparador de IA) lo mande directo a un nodo específico.')
  } else {
    const adjacency = new Map<string, Set<string>>()
    const addEdge = (a: string, b: string) => {
      if (!adjacency.has(a)) adjacency.set(a, new Set())
      adjacency.get(a)!.add(b)
    }
    for (const e of edges) addEdge(e.source, e.target)

    for (const n of realNodes) {
      if (n.type === 'messageNode') {
        for (const btn of n.data?.buttons || []) {
          if (btn.action === 'step' && btn.targetNodeId && nodesById.has(btn.targetNodeId)) addEdge(n.id, btn.targetNodeId)
        }
      }
    }
    const seen = new Set<string>([effectiveStartId])
    const queue = [effectiveStartId]
    while (queue.length) {
      const cur = queue.shift()!
      for (const next of Array.from(adjacency.get(cur) || [])) {
        if (!seen.has(next) && nodesById.has(next)) { seen.add(next); queue.push(next) }
      }
    }
    for (const n of realNodes) {
      if (!seen.has(n.id)) {
        push('warning', `Nodo inalcanzable: "${nodeLabel(n)}"`, 'Nada en este flujo conecta hacia este nodo desde el paso inicial — si no lo alcanza ninguna palabra clave o disparador tampoco, nunca se va a ejecutar.', n.id)
      }
    }
  }

  const assignableTags = new Set<string>()
  const writtenCufKeys = new Set<string>()
  const cufWriterCount = new Map<string, number>()
  const allFlowNodeLists = [realNodes, ...siblingFlows.map(f => (f.nodes || []).filter((n: any) => n.id !== '__metadata__'))]
  for (const flowNodes of allFlowNodeLists) {
    for (const n of flowNodes) {
      if (n.type === 'actionsNode') {
        for (const act of n.data?.actions || []) {
          if (act.type === 'addTag' && act.value) assignableTags.add(act.value)
          if (act.type === 'setCUF' && act.key) writtenCufKeys.add(act.key)

          if (['aiResponse', 'openai', 'gemini', 'deepseek'].includes(act.type) && act.cufKey) {
            writtenCufKeys.add(act.cufKey)
            cufWriterCount.set(act.cufKey, (cufWriterCount.get(act.cufKey) || 0) + 1)
          }
          if (act.type === 'sheets' && act.colMapping) {
            for (const template of Object.values(act.colMapping) as string[]) {
              const m = String(template || '').match(/\{\{(.+?)\}\}/)
              if (m) writtenCufKeys.add(m[1].trim())
            }
          }
        }
      }
      if (n.type === 'messageNode') {
        for (const btn of n.data?.buttons || []) {
          if (btn.action === 'runAction') {
            if (btn.runActionType === 'addTag' && btn.runActionValue) assignableTags.add(btn.runActionValue)
            if (btn.runActionType === 'setCUF' && btn.runActionKey) writtenCufKeys.add(btn.runActionKey)
          }
        }
      }
      if (n.type === 'inputNode' && n.data?.variable) writtenCufKeys.add(n.data.variable)
    }
  }

  const flaggedTagWarnings = new Set<string>()
  const flaggedCufWarnings = new Set<string>()
  for (const n of realNodes) {
    if (n.type !== 'conditionNode') continue
    const branches = getConditionBranches(n.data)
    const outgoingHandles = new Set(edges.filter(e => e.source === n.id).map(e => e.sourceHandle))

    for (const branch of branches) {
      for (const cond of branch.conditions || []) {
        if (!cond.variable) {
          push('error', `Regla sin variable en "${nodeLabel(n)}"`, 'Hay una regla dentro de este nodo Condición sin ninguna "Variable a validar" elegida — nunca va a coincidir con nada.', n.id)
          continue
        }
        const needsValue = !['existe', 'no existe', 'tiene algún valor', 'no tiene ningún valor'].includes((cond.condition || '').toLowerCase())
        if (needsValue && !String(cond.value ?? '').trim()) {
          push('error', `Regla sin valor en "${nodeLabel(n)}"`, `La regla "${cond.variable} ${cond.condition}" no tiene ningún valor para comparar.`, n.id)
        }
        if (cond.variable === 'Etiquetas' && cond.value && !assignableTags.has(cond.value)) {
          const key = `tag:${cond.value}`
          if (!flaggedTagWarnings.has(key)) {
            flaggedTagWarnings.add(key)
            push('warning', `Etiqueta "${cond.value}" nunca se asigna`, `El nodo "${nodeLabel(n)}" revisa si el contacto tiene la etiqueta "${cond.value}", pero ninguna acción "Añadir Etiqueta" en ningún flujo de este bot la asigna — esta regla solo se cumplirá si alguien la pone a mano desde el CRM.`, n.id)
          }
        }
        if (customCufKeys.includes(cond.variable) && !writtenCufKeys.has(cond.variable)) {
          const key = `cuf:${cond.variable}`
          if (!flaggedCufWarnings.has(key)) {
            flaggedCufWarnings.add(key)
            push('warning', `Campo "${cond.variable}" nunca se escribe`, `El nodo "${nodeLabel(n)}" revisa el campo personalizado "${cond.variable}", pero ninguna acción en ningún flujo de este bot lo guarda — va a estar siempre vacío a menos que se llene de otra forma.`, n.id)
          }
        }
      }
      if (!outgoingHandles.has(branch.id)) {
        push('error', `Rama sin conectar en "${nodeLabel(n)}"`, `Si se cumple "${describeBranchConditions(branch)}", la conversación no tiene a dónde seguir — conecta esta salida a un mensaje o acción.`, n.id)
      }
    }
  }

  for (const [cufKey, count] of Array.from(cufWriterCount.entries())) {
    if (count > 1) {
      push('suggestion', `Varias acciones de IA escriben "${cufKey}"`, `${count} acciones de IA en distintos puntos de tus flujos guardan su respuesta en el mismo campo "${cufKey}". Si más de una puede ejecutarse para el mismo contacto, es fácil perder de vista cuál valor quedó — considera usar un campo distinto por rama.`)
    }
  }

  const allFlowIds = new Set(siblingFlows.map(f => f.id))
  for (const n of realNodes) {
    if (n.type === 'actionsNode') {
      for (const act of n.data?.actions || []) {
        if (act.type === 'jumpFlow') {
          if (!act.flowId) push('warning', `"Iniciar Otro Flujo" sin flujo elegido en "${nodeLabel(n)}"`, 'Esta acción no tiene ningún flujo de destino seleccionado.', n.id)
          else if (!allFlowIds.has(act.flowId)) push('error', `"Iniciar Otro Flujo" apunta a un flujo borrado`, `En "${nodeLabel(n)}" esta acción apunta a un flujo que ya no existe.`, n.id)
        }
      }
      if (!n.data?.actions || n.data.actions.length === 0) {
        push('warning', `Nodo de Acciones vacío: "${nodeLabel(n)}"`, 'Este nodo no tiene ninguna acción configurada — no hace nada.', n.id)
      }
    }
    if (n.type === 'messageNode') {
      const hasText = !!(n.data?.message || '').trim()
      const hasAttachments = (n.data?.attachments || []).length > 0
      if (!hasText && !hasAttachments) {
        push('warning', `Mensaje vacío: "${nodeLabel(n)}"`, 'Este nodo no tiene texto ni contenido adjunto — el bot enviaría un mensaje en blanco.', n.id)
      }
      for (const btn of n.data?.buttons || []) {
        if ((btn.action === 'flow' || btn.action === 'externalStep') && btn.flowId && !allFlowIds.has(btn.flowId)) {
          push('error', `Botón "${btn.label || 'sin nombre'}" apunta a un flujo borrado`, `En "${nodeLabel(n)}" este botón salta a un flujo que ya no existe.`, n.id)
        }
        if (btn.action === 'step' && btn.targetNodeId && !nodesById.has(btn.targetNodeId)) {
          push('error', `Botón "${btn.label || 'sin nombre'}" apunta a un paso borrado`, `En "${nodeLabel(n)}" este botón salta a un nodo que ya no existe en este flujo.`, n.id)
        }
      }
    }
  }

  return findings
}

export function summarizeFlowForAI(nodes: any[], edges: any[], startNodeId?: string): string {
  const realNodes = nodes.filter(n => n.id !== '__metadata__')
  const nodesById = new Map(realNodes.map(n => [n.id, n]))
  const edgesBySource = new Map<string, any[]>()
  for (const e of edges) {
    if (!edgesBySource.has(e.source)) edgesBySource.set(e.source, [])
    edgesBySource.get(e.source)!.push(e)
  }

  const describeNode = (n: any): string => {
    const label = nodeLabel(n)
    switch (n.type) {
      case 'messageNode': {
        const text = (n.data?.message || '').slice(0, 140).replace(/\n/g, ' ')
        const btns = (n.data?.buttons || []).map((b: any) => b.label).filter(Boolean)
        return `[Mensaje] "${text}"${btns.length ? ` (botones: ${btns.join(', ')})` : ''}`
      }
      case 'conditionNode': {
        const branches = getConditionBranches(n.data)
        return `[Condición] ${branches.map((b: any) => describeBranchConditions(b)).join(' | ')}`
      }
      case 'actionsNode': {
        const acts = (n.data?.actions || []).map((a: any) => a.type).join(', ')
        return `[Acciones] ${acts || 'ninguna'}`
      }
      case 'waitNode': return `[Esperar] ${n.data?.seconds || 5}s`
      case 'splitNode': return '[Dividir Tráfico] 50/50'
      case 'emailNode': return `[Enviar Correo] a ${n.data?.to || '(dinámico)'}`
      default: return `[${label}]`
    }
  }

  const lines: string[] = []
  lines.push(`Paso inicial: ${startNodeId ? nodeLabel(nodesById.get(startNodeId)) : '(no definido)'}`)
  for (const n of realNodes) {
    const outs = (edgesBySource.get(n.id) || []).map(e => {
      const target = nodesById.get(e.target)
      const handle = e.sourceHandle ? ` (${e.sourceHandle})` : ''
      return `${handle} → ${target ? nodeLabel(target) : '(nodo eliminado)'}`
    }).join('; ')
    lines.push(`- ${nodeLabel(n)} ${describeNode(n)}${outs ? `  ⇒${outs}` : '  ⇒ (sin salida conectada)'}`)
  }
  return lines.join('\n').slice(0, 6000)
}
