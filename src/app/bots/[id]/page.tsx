'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter, useParams } from 'next/navigation'
import ReactFlow, { ReactFlowProvider, Controls, ControlButton, Background, MiniMap, useReactFlow, getBezierPath, EdgeProps, Position, type Node, type Edge } from 'reactflow'
import 'reactflow/dist/style.css'

import Header from '@/components/Header'
import { nodeTypes } from '@/components/builder/CustomNode'
import { useChatbotStore } from '@/lib/store'
import { getSimIdentity } from '@/lib/simIdentity'
import { findAdminForUser, hasInboxPermission } from '@/lib/adminPermissions'
import { analyzeFlowStatic, summarizeFlowForAI, type FlowFinding } from '@/lib/flowAnalyzer'
import {
  ArrowLeft,
  Save,
  Sparkles,
  AlertCircle,
  MessageSquare,
  Zap,
  GitFork,
  Clock,
  Mail,
  Split,
  Play,
  X,
  Send,
  Database,
  Tag,
  RefreshCw,
  ChevronDown,
  Plus,
  Trash,
  Sliders,
  Bot,
  Undo2,
  Wand2,
  XCircle,
  AlertTriangle,
  Lightbulb,
  CheckCircle2,
  Loader2
} from 'lucide-react'

const NODE_TYPES_BAR = [
  { type: 'messageNode', label: 'Enviar mensaje', desc: 'Envía texto a los usuarios', icon: MessageSquare, color: 'text-indigo-600 border-indigo-200 bg-indigo-50/50' },
  { type: 'actionsNode', label: 'Acciones', desc: 'Ejecuta tareas en secuencia', icon: Zap, color: 'text-amber-600 border-amber-200 bg-amber-50/50' },
  { type: 'conditionNode', label: 'Condición', desc: 'Filtra según variables', icon: GitFork, color: 'text-purple-600 border-purple-200 bg-purple-50/50' },
  { type: 'waitNode', label: 'Esperar', desc: 'Retardos en la conversación', icon: Clock, color: 'text-blue-600 border-blue-200 bg-blue-50/50' },
  { type: 'emailNode', label: 'Enviar Correo', desc: 'Envía un email simulado', icon: Mail, color: 'text-emerald-600 border-emerald-200 bg-emerald-50/50' },
  { type: 'splitNode', label: 'Dividir Tráfico', desc: 'Probabilidades aleatorias', icon: Split, color: 'text-pink-600 border-pink-200 bg-pink-50/50' },
]

function ButtonEdge(props: EdgeProps) {
  const {
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    style = {},
    markerEnd,
    source,
    target,
  } = props

  const { getNode } = useReactFlow()
  const targetNode = getNode(target)
  const [isHovered, setIsHovered] = useState(false)

  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showEdgeUI = () => {
    if (hideTimerRef.current) { clearTimeout(hideTimerRef.current); hideTimerRef.current = null }
    setIsHovered(true)
  }
  const scheduleHideEdgeUI = () => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    hideTimerRef.current = setTimeout(() => setIsHovered(false), 250)
  }
  useEffect(() => () => { if (hideTimerRef.current) clearTimeout(hideTimerRef.current) }, [])

  let finalTargetX = targetX
  let finalTargetY = targetY
  let finalTargetPosition = targetPosition

  if (targetNode) {
    const { x: tX, y: tY } = targetNode.position
    const tWidth = targetNode.width || 280
    const tHeight = targetNode.height || 145

    const targetCenterX = tX + tWidth / 2
    const targetCenterY = tY + tHeight / 2

    const dx = targetCenterX - sourceX
    const dy = targetCenterY - sourceY

    const xMin = tX
    const xMax = tX + tWidth
    const yMin = tY
    const yMax = tY + tHeight

    let bestT = 1.0
    let intersection = { x: targetCenterX, y: targetCenterY }

    const testIntersection = (t: number, xVal: number, yVal: number, isVertical: boolean) => {
      if (t >= 0 && t <= 1) {
        if (isVertical) {
          if (yVal >= yMin - 1 && yVal <= yMax + 1) {
            if (t < bestT) {
              bestT = t
              intersection = { x: xVal, y: yVal }
            }
          }
        } else {
          if (xVal >= xMin - 1 && xVal <= xMax + 1) {
            if (t < bestT) {
              bestT = t
              intersection = { x: xVal, y: yVal }
            }
          }
        }
      }
    }

    if (dx !== 0) {
      const t1 = (xMin - sourceX) / dx
      testIntersection(t1, xMin, sourceY + t1 * dy, true)

      const t2 = (xMax - sourceX) / dx
      testIntersection(t2, xMax, sourceY + t2 * dy, true)
    }

    if (dy !== 0) {
      const t3 = (yMin - sourceY) / dy
      testIntersection(t3, sourceX + t3 * dx, yMin, false)

      const t4 = (yMax - sourceY) / dy
      testIntersection(t4, sourceX + t4 * dx, yMax, false)
    }

    finalTargetX = intersection.x
    finalTargetY = intersection.y

    if (Math.abs(intersection.x - xMin) < 1) finalTargetPosition = Position.Left
    else if (Math.abs(intersection.x - xMax) < 1) finalTargetPosition = Position.Right
    else if (Math.abs(intersection.y - yMin) < 1) finalTargetPosition = Position.Top
    else if (Math.abs(intersection.y - yMax) < 1) finalTargetPosition = Position.Bottom
  }

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX: finalTargetX,
    targetY: finalTargetY,
    targetPosition: finalTargetPosition,
  })

  const onEdgeClick = (evt: React.MouseEvent) => {
    evt.stopPropagation()
    useChatbotStore.setState((state) => ({
      edges: state.edges.filter((edge) => edge.id !== id)
    }))
  }

  return (
    <>

      <path
        id={id}
        style={style}
        className={`react-flow__edge-path stroke-[2px] transition-[stroke] ${isHovered ? 'stroke-indigo-400' : 'stroke-gray-300'}`}
        d={edgePath}
        markerEnd={markerEnd}
      />

      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={30}
        className="cursor-pointer"
        onMouseEnter={showEdgeUI}
        onMouseLeave={scheduleHideEdgeUI}
      />
      {isHovered && (
        <foreignObject
          width={34}
          height={34}
          x={labelX - 17}
          y={labelY - 17}
          className="pointer-events-none"
          requiredExtensions="http://www.w3.org/1999/xhtml"
          onMouseEnter={showEdgeUI}
          onMouseLeave={scheduleHideEdgeUI}
        >
          <div className="flex items-center justify-center w-full h-full animate-in fade-in zoom-in-90 duration-150">
            <button
              type="button"
              className="flex items-center justify-center bg-white hover:bg-red-50 text-red-500 hover:text-red-600 rounded-full w-8 h-8 shadow-lg border border-gray-200 transition-all pointer-events-auto focus:outline-none hover:scale-110 active:scale-95"
              onClick={onEdgeClick}
              title="Eliminar conexión"
            >
              <Trash size={14} strokeWidth={2.5} />
            </button>
          </div>
        </foreignObject>
      )}
    </>
  )
}

const edgeTypes = {
  smoothstep: ButtonEdge,
}

type FlowEditSnapshot = {
  nodes: Node[]
  edges: Edge[]
  startNodeId?: string
}

const FLOW_HISTORY_LIMIT = 50

function createFlowEditSnapshot(nodes: Node[], edges: Edge[], startNodeId?: string): FlowEditSnapshot {
  const cleanNodes = nodes.map(({ selected, dragging, width, height, ...node }) => ({
    ...node,
    position: { ...node.position },
    data: JSON.parse(JSON.stringify(node.data || {}))
  })) as Node[]
  const cleanEdges = edges.map(({ selected, ...edge }) => ({ ...edge })) as Edge[]
  return { nodes: cleanNodes, edges: cleanEdges, startNodeId }
}

function cloneFlowEditSnapshot(snapshot: FlowEditSnapshot): FlowEditSnapshot {
  return JSON.parse(JSON.stringify(snapshot))
}

function flowEditSnapshotKey(snapshot: FlowEditSnapshot): string {
  return JSON.stringify(snapshot)
}

const ORGANIZE_HORIZONTAL_GAP = 160
const ORGANIZE_VERTICAL_GAP = 72
const ORGANIZE_COMPONENT_GAP = 180

function getOrganizedNodeHeight(node: Node): number {
  if (typeof node.height === 'number' && node.height > 0) return Math.max(node.height, 120)

  const fallbackByType: Record<string, number> = {
    startNode: 145,
    messageNode: 220,
    inputNode: 210,
    conditionNode: 220,
    aiNode: 190,
    actionsNode: 230,
    waitNode: 170,
    emailNode: 190,
    splitNode: 180,
  }
  return fallbackByType[node.type || ''] || 180
}

function organizeFlowSteps(nodes: Node[], edges: Edge[], startNodeId?: string): Node[] {
  if (nodes.length < 2) return nodes.map(node => ({ ...node, position: { ...node.position } }))

  const nodeById = new Map(nodes.map(node => [node.id, node]))
  const outgoing = new Map(nodes.map(node => [node.id, new Set<string>()]))
  const incoming = new Map(nodes.map(node => [node.id, new Set<string>()]))
  const undirected = new Map(nodes.map(node => [node.id, new Set<string>()]))

  edges.forEach(edge => {
    if (edge.source === edge.target || !nodeById.has(edge.source) || !nodeById.has(edge.target)) return
    outgoing.get(edge.source)?.add(edge.target)
    incoming.get(edge.target)?.add(edge.source)
    undirected.get(edge.source)?.add(edge.target)
    undirected.get(edge.target)?.add(edge.source)
  })

  const visualOrder = [...nodes].sort((a, b) => {
    if (a.id === startNodeId) return -1
    if (b.id === startNodeId) return 1
    return a.position.x - b.position.x || a.position.y - b.position.y || a.id.localeCompare(b.id)
  })

  const visited = new Set<string>()
  const components: string[][] = []

  visualOrder.forEach(seed => {
    if (visited.has(seed.id)) return
    const component: string[] = []
    const stack = [seed.id]
    visited.add(seed.id)

    while (stack.length) {
      const current = stack.pop()!
      component.push(current)
      undirected.get(current)?.forEach(neighbor => {
        if (visited.has(neighbor)) return
        visited.add(neighbor)
        stack.push(neighbor)
      })
    }

    components.push(component)
  })

  const originX = Math.min(...nodes.map(node => node.position.x))
  const originY = Math.min(...nodes.map(node => node.position.y))
  const positions = new Map<string, { x: number; y: number }>()
  let componentTop = originY

  components.forEach(component => {
    const componentIds = new Set(component)
    const sortedComponent = [...component].sort((a, b) => {
      const nodeA = nodeById.get(a)!
      const nodeB = nodeById.get(b)!
      if (a === startNodeId) return -1
      if (b === startNodeId) return 1
      return nodeA.position.x - nodeB.position.x || nodeA.position.y - nodeB.position.y || a.localeCompare(b)
    })

    const roots = sortedComponent.filter(id => {
      if (id === startNodeId) return true
      return Array.from(incoming.get(id) || []).every(parentId => !componentIds.has(parentId))
    })
    const rootCandidates = Array.from(new Set([...roots, ...sortedComponent]))
    const depthById = new Map<string, number>()

    rootCandidates.forEach(rootId => {
      if (depthById.has(rootId)) return
      depthById.set(rootId, 0)
      const queue = [rootId]

      for (let index = 0; index < queue.length; index += 1) {
        const currentId = queue[index]
        const currentDepth = depthById.get(currentId) || 0
        outgoing.get(currentId)?.forEach(targetId => {
          if (!componentIds.has(targetId) || depthById.has(targetId)) return
          depthById.set(targetId, currentDepth + 1)
          queue.push(targetId)
        })
      }
    })

    const layers = new Map<number, string[]>()
    sortedComponent.forEach(id => {
      const depth = depthById.get(id) || 0
      const layer = layers.get(depth) || []
      layer.push(id)
      layers.set(depth, layer)
    })

    const depths = Array.from(layers.keys()).sort((a, b) => a - b)
    depths.forEach(depth => {
      layers.get(depth)?.sort((a, b) => {
        const parentAverageY = (id: string) => {
          const parents = Array.from(incoming.get(id) || [])
            .filter(parentId => componentIds.has(parentId))
            .map(parentId => nodeById.get(parentId)?.position.y)
            .filter((value): value is number => typeof value === 'number')
          return parents.length
            ? parents.reduce((sum, value) => sum + value, 0) / parents.length
            : nodeById.get(id)!.position.y
        }
        return parentAverageY(a) - parentAverageY(b) || nodeById.get(a)!.position.y - nodeById.get(b)!.position.y
      })
    })

    const layerHeights = new Map<number, number>()
    const layerWidths = new Map<number, number>()
    depths.forEach(depth => {
      const layer = layers.get(depth) || []
      layerHeights.set(depth, layer.reduce((sum, id) => sum + getOrganizedNodeHeight(nodeById.get(id)!), 0) + Math.max(0, layer.length - 1) * ORGANIZE_VERTICAL_GAP)
      layerWidths.set(depth, Math.max(...layer.map(id => nodeById.get(id)?.width || 280)))
    })

    const componentHeight = Math.max(180, ...Array.from(layerHeights.values()))
    let layerX = originX

    depths.forEach(depth => {
      const layer = layers.get(depth) || []
      const layerHeight = layerHeights.get(depth) || 0
      let layerY = componentTop + (componentHeight - layerHeight) / 2

      layer.forEach(id => {
        positions.set(id, { x: layerX, y: layerY })
        layerY += getOrganizedNodeHeight(nodeById.get(id)!) + ORGANIZE_VERTICAL_GAP
      })

      layerX += (layerWidths.get(depth) || 280) + ORGANIZE_HORIZONTAL_GAP
    })

    componentTop += componentHeight + ORGANIZE_COMPONENT_GAP
  })

  return nodes.map(node => ({
    ...node,
    position: positions.get(node.id) || { ...node.position },
  }))
}

function BuilderCanvas() {
  const router = useRouter()
  const params = useParams()
  const flowId = params.id as string
  const { project, fitView } = useReactFlow()

  const {
    bots,
    flows,
    nodes,
    edges,
    onNodesChange,
    onEdgesChange,
    onConnect,
    addNode,
    setActiveFlow,
    saveActiveFlow,
    initMockData,
    activeFlowId,
    activeBotId,
    setActiveBot,
    conversations,
    contacts,
    messages,
    sendMessage,
    triggerBotResponse,
    cufs: cufsRaw,
    addCuf,
    deleteCuf,
    updateContactVariables,
    updateContactTags,
    simulatorErrors = [],
    clearSimulatorErrors,
    aiTriggers: aiTriggersRaw,
    showSimulator,
    setShowSimulator,
    currentUserId,
    currentUserEmail
  } = useChatbotStore()

  const cufs = cufsRaw.filter(c => !c.bot_id || c.bot_id === activeBotId)
  const aiTriggers = aiTriggersRaw.filter(t => t.bot_id === activeBotId)

  const activeBotForPermissions = bots.find(b => b.id === activeBotId)
  const currentAdmin = findAdminForUser(activeBotForPermissions?.settings, { id: currentUserId, email: currentUserEmail })
  const canAccessSimulator = hasInboxPermission(currentAdmin, 'canAccessSimulator', currentUserEmail)

  const reactFlowWrapper = useRef<HTMLDivElement>(null)
  const simulatorEndRef = useRef<HTMLDivElement>(null)
  const historyFlowIdRef = useRef<string | null>(null)
  const undoStackRef = useRef<FlowEditSnapshot[]>([])
  const lastCommittedSnapshotRef = useRef<FlowEditSnapshot | null>(null)
  const historyCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const applyingUndoRef = useRef(false)
  const historyResetRequestedRef = useRef(true)
  const [canUndo, setCanUndo] = useState(false)

  const [menu, setMenu] = useState<{ show: boolean; x: number; y: number } | null>(null)

  const [sidebarTab, setSidebarTab] = useState<'blocks' | 'variables'>('blocks')

  const [showNewCufForm, setShowNewCufForm] = useState(false)
  const [newCufKey, setNewCufKey] = useState('')
  const [newCufType, setNewCufType] = useState<'text' | 'number' | 'boolean' | 'date'>('text')
  const [newCufDesc, setNewCufDesc] = useState('')

  const [newTagName, setNewTagName] = useState('')

  useEffect(() => {
    initMockData()
  }, [])

  useEffect(() => {
    if (showSimulator && !canAccessSimulator) setShowSimulator(false)
  }, [showSimulator, canAccessSimulator, setShowSimulator])

  const lastSyncedFlowRef = useRef<any>(null)
  useEffect(() => {
    if (!flowId || Object.keys(flows || {}).length === 0) return
    const currentFlow = flows[flowId]
    if (!currentFlow) return

    const isExternalFlowChange =
      lastSyncedFlowRef.current !== null &&
      lastSyncedFlowRef.current !== currentFlow &&
      currentFlow.nodes !== nodes

    if (activeFlowId !== flowId || isExternalFlowChange) {
      historyResetRequestedRef.current = true
      setActiveFlow(flowId)
    }
    lastSyncedFlowRef.current = currentFlow
  }, [flowId, activeFlowId, flows, setActiveFlow, nodes])

  const lastSyncedBotFlowIdRef = useRef<string | null>(null)
  useEffect(() => {
    if (!flowId || lastSyncedBotFlowIdRef.current === flowId) return
    const owningBotId = flows[flowId]?.bot_id
    if (!owningBotId) return
    lastSyncedBotFlowIdRef.current = flowId
    if (owningBotId !== activeBotId) {
      setActiveBot(owningBotId)
    }
  }, [flowId, flows, activeBotId, setActiveBot])

  useEffect(() => {
    if (nodes.length > 0) {
      const timer = setTimeout(() => {
        saveActiveFlow()
      }, 1000)
      return () => clearTimeout(timer)
    }
  }, [nodes, edges, saveActiveFlow])

  const flow = flows[flowId]
  const bot = bots.find(b => b.id === flow?.bot_id)
  const [isBuilderPanelOpen, setIsBuilderPanelOpen] = useState(false)

  const [showAnalyzer, setShowAnalyzer] = useState(false)
  const [analyzerFindings, setAnalyzerFindings] = useState<FlowFinding[]>([])
  const [analyzerAiLoading, setAnalyzerAiLoading] = useState(false)
  const [analyzerSummary, setAnalyzerSummary] = useState('')
  const [analyzerHasKey, setAnalyzerHasKey] = useState(true)
  const [analyzerRanAt, setAnalyzerRanAt] = useState<string | null>(null)

  const handleAnalyzeFlow = async () => {
    if (!flow || !bot) return
    setShowAnalyzer(true)
    setAnalyzerSummary('')
    setAnalyzerRanAt(null)

    const siblingFlows = Object.values(flows)
      .filter(f => f.bot_id === bot.id && f.id !== flowId)
      .map(f => ({ id: f.id, name: f.name, nodes: f.nodes || [] }))
    const customCufKeys = cufs.filter((c: any) => c.bot_id === bot.id).map((c: any) => c.key)

    const staticFindings = analyzeFlowStatic({
      nodes,
      edges,
      startNodeId: flow.startNodeId,
      siblingFlows,
      customCufKeys
    })
    setAnalyzerFindings(staticFindings)
    setAnalyzerRanAt(new Date().toISOString())

    setAnalyzerAiLoading(true)
    try {
      const flowSummary = summarizeFlowForAI(nodes, edges, flow.startNodeId)
      const res = await fetch('/api/flow-analyzer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: bot.id, flowName: flow.name, flowSummary, staticFindingsCount: staticFindings.length })
      })
      const data = await res.json()
      if (res.ok) {
        setAnalyzerHasKey(data.hasKey !== false)
        if (Array.isArray(data.findings) && data.findings.length > 0) {
          setAnalyzerFindings(prev => [...prev, ...data.findings])
        }
        setAnalyzerSummary(data.summary || '')
      }
    } catch {
      // Silent fail on the AI pass — the static findings above already landed and stay useful.
    }
    setAnalyzerAiLoading(false)
  }

  const jumpToAnalyzerNode = (nodeId?: string) => {
    if (!nodeId) return
    fitView({ nodes: [{ id: nodeId }], duration: 400, maxZoom: 1.1, padding: 0.4 })
  }

  useEffect(() => {
    if (!flowId || !flow) return

    const snapshot = createFlowEditSnapshot(nodes, edges, flow.startNodeId)
    const snapshotKey = flowEditSnapshotKey(snapshot)

    if (historyFlowIdRef.current !== flowId || historyResetRequestedRef.current) {
      if (historyCommitTimerRef.current) clearTimeout(historyCommitTimerRef.current)
      historyFlowIdRef.current = flowId
      undoStackRef.current = [snapshot]
      lastCommittedSnapshotRef.current = snapshot
      historyResetRequestedRef.current = false
      applyingUndoRef.current = false
      setCanUndo(false)
      return
    }

    if (applyingUndoRef.current) {
      applyingUndoRef.current = false
      lastCommittedSnapshotRef.current = snapshot
      setCanUndo(undoStackRef.current.length > 1)
      return
    }

    const committed = lastCommittedSnapshotRef.current
    const hasUncommittedChange = !committed || flowEditSnapshotKey(committed) !== snapshotKey
    setCanUndo(hasUncommittedChange || undoStackRef.current.length > 1)

    if (!hasUncommittedChange) return
    if (historyCommitTimerRef.current) clearTimeout(historyCommitTimerRef.current)
    historyCommitTimerRef.current = setTimeout(() => {
      const stack = undoStackRef.current
      if (!stack.length || flowEditSnapshotKey(stack[stack.length - 1]) !== snapshotKey) {
        stack.push(snapshot)
        if (stack.length > FLOW_HISTORY_LIMIT) stack.shift()
      }
      lastCommittedSnapshotRef.current = snapshot
      setCanUndo(stack.length > 1)
    }, 450)
  }, [flowId, flow, nodes, edges])

  useEffect(() => () => {
    if (historyCommitTimerRef.current) clearTimeout(historyCommitTimerRef.current)
  }, [])

  const handleUndo = () => {
    if (historyCommitTimerRef.current) {
      clearTimeout(historyCommitTimerRef.current)
      historyCommitTimerRef.current = null
    }

    const stack = undoStackRef.current
    if (!stack.length) return

    const current = createFlowEditSnapshot(nodes, edges, flow?.startNodeId)
    const lastCommitted = stack[stack.length - 1]
    let target: FlowEditSnapshot | null = null

    if (flowEditSnapshotKey(current) !== flowEditSnapshotKey(lastCommitted)) {

      target = lastCommitted
    } else if (stack.length > 1) {
      stack.pop()
      target = stack[stack.length - 1]
    }

    if (!target) {
      setCanUndo(false)
      return
    }

    const restored = cloneFlowEditSnapshot(target)
    applyingUndoRef.current = true
    lastCommittedSnapshotRef.current = restored
    useChatbotStore.setState((state) => ({
      nodes: restored.nodes,
      edges: restored.edges,
      flows: state.flows[flowId] ? {
        ...state.flows,
        [flowId]: {
          ...state.flows[flowId],
          nodes: restored.nodes,
          edges: restored.edges,
          startNodeId: restored.startNodeId || ''
        }
      } : state.flows
    }))
    setCanUndo(stack.length > 1)
  }

  const handleOrganizeSteps = () => {
    const organizedNodes = organizeFlowSteps(nodes, edges, flow?.startNodeId)

    useChatbotStore.setState(state => ({
      nodes: organizedNodes,
      flows: state.flows[flowId] ? {
        ...state.flows,
        [flowId]: {
          ...state.flows[flowId],
          nodes: organizedNodes,
        },
      } : state.flows,
    }))

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        fitView({ padding: 0.2, minZoom: 0.15, maxZoom: 0.85, duration: 220 })
      })
    })
  }

  const { contactId: activeContactId } = getSimIdentity(flow?.bot_id || activeBotId, currentUserId)

  const handleCreateCuf = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newCufKey.trim()) return
    const key = newCufKey.trim().toLowerCase().replace(/\s+/g, '_')
    addCuf(key, newCufType, newCufDesc.trim())
    setNewCufKey('')
    setNewCufDesc('')
    setShowNewCufForm(false)
  }

  const handleCreateTag = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTagName.trim()) return
    const cleanTag = newTagName.trim()

    useChatbotStore.setState((state) => ({
      contacts: state.contacts.map(c =>
        c.id === activeContactId
          ? { ...c, tags: Array.from(new Set([...(c.tags || []), cleanTag])) }
          : c
      )
    }))
    setNewTagName('')
  }

  const handleDeleteTag = (tagName: string) => {

    useChatbotStore.setState((state) => ({
      contacts: state.contacts.map(c => (c.bot_id && c.bot_id !== activeBotId) ? c : ({
        ...c,
        tags: (c.tags || []).filter(t => t !== tagName)
      }))
    }))
  }

  const allTags = Array.from(new Set(
    (contacts || [])
      .filter(c => !c.bot_id || c.bot_id === activeBotId)
      .flatMap(c => c.tags || [])
  ))

  const handleAddNode = (type: string) => {
    const bounds = reactFlowWrapper.current?.getBoundingClientRect()
    const position = bounds
      ? project({ x: bounds.width / 2 - 140, y: bounds.height / 2 - 80 })
      : { x: 250, y: 300 }
    addNode(type, position)
    if (window.innerWidth < 768) setIsBuilderPanelOpen(false)
  }

  const handleContextAddNode = (type: string) => {
    if (!menu) return

    const coords = project({ x: menu.x - 140, y: menu.y - 40 })
    addNode(type, coords)
    setMenu(null)
  }

  const handleSave = () => {
    saveActiveFlow()
    alert('Flujo guardado con éxito localmente.')
  }

  if (!bot) {
    return (
      <div className="flex h-screen bg-[#f8f9fa] items-center justify-center font-sans text-gray-800 text-xs">
        <div className="text-center space-y-4">
          <AlertCircle className="mx-auto text-red-400" size={32} />
          <p className="text-gray-700">No se pudo encontrar el bot especificado.</p>
          <button onClick={() => router.push('/bots')} className="text-indigo-650 hover:underline">
            Volver a Mis Bots
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800"
      onClick={() => {
        if (menu) setMenu(null)
      }}
    >

      <Header />

      <div className="ml-0 flex-1 flex flex-col h-screen pt-14 max-w-full relative overflow-hidden">

        <header className="z-10 flex h-[60px] shrink-0 select-none items-center justify-between gap-2 border-b border-gray-150 bg-white px-2 sm:px-3 md:h-[68px] md:px-6">
          <div className="flex min-w-0 items-center gap-2 md:gap-4">
            <button
              onClick={() => router.push('/bots')}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-gray-150 bg-gray-50 text-gray-700 transition-[background-color,color,transform] duration-150 hover:bg-gray-100 hover:text-gray-950 active:scale-95"
            >
              <ArrowLeft size={16} />
            </button>
            <div className="min-w-0 max-w-[92px] sm:max-w-[160px] md:max-w-none">
              <h1 className="mb-0.5 truncate text-xs font-bold leading-none text-gray-800 md:mb-1 md:text-sm">{bot.name}</h1>
              <p className="truncate text-[8px] font-medium uppercase tracking-wider text-gray-400 md:text-[10px]">Editor de flujo</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 md:gap-3">
            <button
              type="button"
              onClick={handleUndo}
              disabled={!canUndo}
              title={canUndo ? 'Deshacer último cambio' : 'No hay cambios para deshacer'}
              className="flex h-9 w-9 items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white text-[11px] font-semibold text-gray-700 shadow-sm transition-[background-color,border-color,color,transform] duration-150 ease-out hover:border-gray-300 hover:bg-gray-50 hover:text-gray-950 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-gray-200 disabled:hover:bg-white disabled:hover:text-gray-700 lg:w-auto lg:px-3"
            >
              <Undo2 size={14} />
              <span className="hidden lg:inline">Deshacer</span>
            </button>
            <span className="hidden items-center gap-1.5 rounded-full border border-indigo-500/20 bg-indigo-50/50 px-2.5 py-1 text-[10px] font-bold text-indigo-600 shadow-sm lg:flex">
              <Sparkles size={10} />
              Simulador Auto-Save
            </span>
            <button
              onClick={handleAnalyzeFlow}
              title="Analizar este flujo con IA en busca de errores"
              className="flex h-9 w-9 items-center justify-center gap-2 rounded-xl border border-purple-200 bg-purple-50/60 text-xs font-semibold text-purple-650 shadow-sm transition-[background-color,border-color,color,transform] duration-150 hover:border-purple-300 hover:bg-purple-100 active:scale-[0.97] md:w-auto md:px-3 lg:px-4"
            >
              <Wand2 size={14} />
              <span className="hidden md:inline">Analizar</span><span className="hidden lg:inline"> con IA</span>
            </button>
            {canAccessSimulator && (
              <button
                onClick={() => {
                  const nextShow = !showSimulator
                  setShowSimulator(nextShow)
                  if (nextShow) {
                    const activeConversationId = '00000000-0000-0000-0000-000000000004'
                    const simMsgList = messages.filter(m => m.conversation_id === activeConversationId)
                    if (simMsgList.length === 0) {
                      triggerBotResponse(activeConversationId, '')
                    }
                  }
                }}
                className={`flex h-9 w-9 items-center justify-center gap-2 rounded-xl border text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] md:w-auto md:px-3 lg:px-4 ${
                  showSimulator
                    ? 'bg-[#FFC915] text-black border-[#FFC915] shadow-lg shadow-amber-500/10 font-bold'
                    : 'bg-gray-50 border-gray-150 text-gray-700 hover:text-gray-900 hover:bg-gray-100 hover:border-gray-300'
                }`}
              >
                <Bot size={14} />
                <span className="hidden md:inline">Simulador</span><span className="hidden lg:inline"> Chat</span>
              </button>
            )}
            <button
              onClick={handleSave}
              title="Guardar flujo"
              className="flex h-9 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 transition-[background-color,transform] duration-150 hover:bg-indigo-500 active:scale-[0.97] lg:gap-2 lg:px-4"
            >
              <Save size={14} />
              <span className="lg:hidden">Guardar</span>
              <span className="hidden lg:inline">Guardar Flujo</span>
            </button>
          </div>
        </header>

        <div className="flex-1 flex relative overflow-hidden" ref={reactFlowWrapper}>

          <div className="flex-1 h-full relative">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              connectOnClick={false}
              connectionRadius={28}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              defaultEdgeOptions={{ type: 'smoothstep' }}
              fitView
              minZoom={0.15}
              className="bg-white"
              onNodeDragStart={() => window.getSelection()?.removeAllRanges()}
              onNodeDragStop={() => window.getSelection()?.removeAllRanges()}
              onPaneClick={() => window.getSelection()?.removeAllRanges()}
              onPaneContextMenu={(event) => {
                event.preventDefault()
                const bounds = reactFlowWrapper.current?.getBoundingClientRect()
                if (bounds) {
                  setMenu({
                    show: true,
                    x: event.clientX - bounds.left,
                    y: event.clientY - bounds.top
                  })
                }
              }}
            >
              <Background color="#161622" gap={24} size={1.2} />
              <Controls className="flow-editor-controls bg-white border border-gray-200 rounded-xl text-gray-600 fill-gray-600 [&_button]:border-b [&_button]:border-gray-150 [&_button:last-child]:border-0">
                <ControlButton
                  onClick={handleOrganizeSteps}
                  title="Organizar pasos"
                  aria-label="Organizar pasos"
                  className="transition-[background-color,transform] duration-150 active:scale-95"
                >
                  <Sparkles size={15} strokeWidth={2} />
                </ControlButton>
              </Controls>
              <MiniMap
                nodeColor={() => '#12121a'}
                maskColor="rgba(7, 7, 10, 0.7)"
                className="bg-white border border-gray-150 rounded-xl overflow-hidden hidden md:block"
              />
            </ReactFlow>

            {menu && (
              <div
                className="absolute bg-white border border-gray-200 rounded-2xl shadow-2xl py-2 z-50 w-56 text-xs text-gray-700 select-none divide-y divide-gray-100"
                style={{ top: menu.y, left: menu.x }}
              >
                <div className="py-1">
                  <button
                    onClick={() => handleContextAddNode('messageNode')}
                    className="w-full text-left px-4 py-2 hover:bg-gray-100 flex items-center gap-2.5 transition-colors font-semibold"
                  >
                    <MessageSquare size={13} className="text-indigo-600" />
                    Enviar mensaje
                  </button>
                </div>
                <div className="py-1">
                  <button
                    onClick={() => handleContextAddNode('actionsNode')}
                    className="w-full text-left px-4 py-2 hover:bg-gray-100 flex items-center gap-2.5 transition-colors font-semibold"
                  >
                    <Zap size={13} className="text-amber-600" />
                    Acciones
                  </button>
                  <button
                    onClick={() => handleContextAddNode('conditionNode')}
                    className="w-full text-left px-4 py-2 hover:bg-gray-100 flex items-center gap-2.5 transition-colors font-semibold"
                  >
                    <GitFork size={13} className="text-purple-600" />
                    Condición
                  </button>
                  <button
                    onClick={() => handleContextAddNode('waitNode')}
                    className="w-full text-left px-4 py-2 hover:bg-gray-100 flex items-center gap-2.5 transition-colors font-semibold"
                  >
                    <Clock size={13} className="text-blue-600" />
                    Esperar
                  </button>
                </div>
                <div className="py-1">
                  <button
                    onClick={() => handleContextAddNode('emailNode')}
                    className="w-full text-left px-4 py-2 hover:bg-gray-100 flex items-center gap-2.5 transition-colors font-semibold"
                  >
                    <Mail size={13} className="text-emerald-600" />
                    Enviar Correo electrónico
                  </button>
                  <button
                    onClick={() => handleContextAddNode('splitNode')}
                    className="w-full text-left px-4 py-2 hover:bg-gray-100 flex items-center gap-2.5 transition-colors font-semibold"
                  >
                    <Split size={13} className="text-pink-600" />
                    Dividir Tráfico
                  </button>
                </div>
              </div>
            )}
          </div>

          {!isBuilderPanelOpen && (
            <button
              onClick={() => setIsBuilderPanelOpen(true)}
              className="fixed bottom-[calc(env(safe-area-inset-bottom)+5rem)] right-4 z-30 flex h-11 items-center gap-2 rounded-full bg-indigo-600 px-4 text-xs font-bold text-white shadow-[0_12px_30px_rgba(79,70,229,0.32)] transition-[background-color,transform] duration-150 hover:bg-indigo-500 active:scale-[0.97] md:hidden"
              type="button"
              title="Agregar bloque"
            >
              <Plus size={17} />
              Agregar bloque
            </button>
          )}

          {isBuilderPanelOpen && (
            <button
              type="button"
              aria-label="Cerrar selector de bloques"
              onClick={() => setIsBuilderPanelOpen(false)}
              className="fixed inset-0 top-[116px] z-[19] bg-black/20 md:hidden"
            />
          )}

          <div className={`fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-30 max-h-[48dvh] w-auto shrink-0 select-none flex-col gap-3 overflow-y-auto rounded-2xl border border-gray-200 bg-white p-3 shadow-[0_24px_70px_rgba(20,20,16,0.24)] md:static md:z-10 md:flex md:max-h-none md:w-[280px] md:translate-y-0 md:gap-4 md:rounded-none md:border-y-0 md:border-r-0 md:border-l md:border-gray-150 md:p-5 md:shadow-none ${
            isBuilderPanelOpen ? 'flex translate-y-0' : 'hidden translate-y-full md:flex'
          }`}>

            <div className="flex shrink-0 items-center justify-between md:hidden">
              <div>
                <h3 className="text-xs font-extrabold text-gray-800">Agregar al flujo</h3>
                <p className="text-[9px] text-gray-400">Elige un bloque para colocarlo en el centro</p>
              </div>
              <button
                type="button"
                onClick={() => setIsBuilderPanelOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-gray-100 text-gray-500 transition-[background-color,transform] duration-150 active:scale-95"
                aria-label="Cerrar"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex border-b border-gray-150 shrink-0">
              <button
                onClick={() => setSidebarTab('blocks')}
                className={`flex-1 pb-3 text-xs font-bold text-center border-b-2 transition-all duration-150 flex items-center justify-center gap-1.5 ${
                  sidebarTab === 'blocks'
                    ? 'border-indigo-500 text-indigo-650 font-extrabold'
                    : 'border-transparent text-gray-400 hover:text-gray-600'
                }`}
              >
                <Sliders size={12} />
                Bloques
              </button>
              <button
                onClick={() => setSidebarTab('variables')}
                className={`flex-1 pb-3 text-xs font-bold text-center border-b-2 transition-all duration-150 flex items-center justify-center gap-1.5 ${
                  sidebarTab === 'variables'
                    ? 'border-indigo-500 text-indigo-650 font-extrabold'
                    : 'border-transparent text-gray-400 hover:text-gray-600'
                }`}
              >
                <Database size={12} />
                Variables & Tags
              </button>
            </div>

            {sidebarTab === 'blocks' ? (
              <div className="space-y-4 flex-1 flex flex-col min-h-0">
                <div className="hidden md:block">
                  <h3 className="text-xs font-bold text-gray-600 uppercase tracking-wider mb-1">Caja de Bloques</h3>
                  <p className="text-[10px] text-gray-400 leading-relaxed font-medium">
                    Haz clic en cualquier bloque o presiona clic derecho en el lienzo para añadir bloques y conectarlos.
                  </p>
                </div>

                <div className="mt-1 grid grid-cols-2 gap-2 overflow-y-auto pr-0.5 md:block md:space-y-3">
                  {NODE_TYPES_BAR.map((btn) => {
                    const Icon = btn.icon
                    return (
                      <button
                        key={btn.type}
                        onClick={() => handleAddNode(btn.type)}
                        className="flex w-full items-center gap-2 rounded-xl border border-gray-150 bg-gray-50 p-3 text-left transition-[background-color,border-color,transform] duration-150 hover:border-gray-200 hover:bg-gray-100 active:scale-[0.98] md:items-start md:gap-3.5 md:rounded-2xl md:p-4"
                      >
                        <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border md:h-9 md:w-9 md:rounded-xl ${btn.color}`}>
                          <Icon size={16} />
                        </div>
                        <div>
                          <h4 className="text-[10px] font-bold leading-tight text-gray-800 md:mb-0.5 md:text-xs md:leading-none">{btn.label}</h4>
                          <p className="hidden text-[10px] leading-tight text-gray-400 md:block">{btn.desc}</p>
                        </div>
                      </button>
                    )
                  })}
                </div>

                <div className="mt-auto hidden shrink-0 border-t border-gray-150 pt-4 md:block">
                  <div className="p-4 rounded-2xl bg-gradient-to-tr from-indigo-950/20 to-purple-950/20 border border-indigo-500/10">
                    <h4 className="text-[11px] font-bold text-indigo-600 mb-1 flex items-center gap-1.5">
                      💡 Tip de Builder
                    </h4>
                    <p className="text-[10px] text-gray-400 leading-relaxed font-medium">
                      Usa el nodo **Acciones** para añadir tags, o para establecer campos personalizados como respuesta del usuario de manera inmediata.
                    </p>
                  </div>
                </div>
              </div>
            ) : (

              <div className="space-y-5 flex-1 flex flex-col min-h-0">

                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[11px] font-bold text-gray-600 uppercase tracking-wider flex items-center gap-1.5">
                      <Database size={11} className="text-indigo-600" />
                      Campos (CUFs)
                    </h4>
                    <button
                      onClick={() => setShowNewCufForm(!showNewCufForm)}
                      className="text-[9px] font-bold bg-indigo-50/50 hover:bg-indigo-500/20 text-indigo-600 border border-indigo-500/20 px-2 py-1 rounded-lg transition-colors flex items-center gap-1"
                    >
                      <Plus size={10} />
                      Nuevo
                    </button>
                  </div>

                  {showNewCufForm && (
                    <form onSubmit={handleCreateCuf} className="p-3.5 bg-gray-50 border border-gray-200 rounded-2xl space-y-2.5 text-[10px] select-text">
                      <div>
                        <label className="text-[9px] font-bold text-gray-400 mb-1 block uppercase">Nombre de Variable</label>
                        <input
                          type="text"
                          required
                          value={newCufKey}
                          onChange={(e) => setNewCufKey(e.target.value)}
                          placeholder="Ej: edad_cliente"
                          className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-gray-400 mb-1 block uppercase">Tipo de Dato</label>
                        <select
                          value={newCufType}
                          onChange={(e) => setNewCufType(e.target.value as any)}
                          className="w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-indigo-600 focus:outline-none"
                        >
                          <option className="bg-white" value="text">Texto</option>
                          <option className="bg-white" value="number">Número</option>
                          <option className="bg-white" value="boolean">Booleano</option>
                          <option className="bg-white" value="date">Fecha</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[9px] font-bold text-gray-400 mb-1 block uppercase">¿Qué hace? (Descripción)</label>
                        <textarea
                          rows={2}
                          value={newCufDesc}
                          onChange={(e) => setNewCufDesc(e.target.value)}
                          placeholder="Describe qué datos guarda este campo..."
                          className="w-full bg-white border border-gray-200 rounded-lg p-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 resize-none"
                        />
                      </div>
                      <div className="flex gap-2 justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => setShowNewCufForm(false)}
                          className="bg-gray-100 hover:bg-gray-200 px-2.5 py-1.5 rounded-lg font-semibold transition-colors"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          className="bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 rounded-lg font-bold text-white shadow-md shadow-indigo-600/10 transition-colors"
                        >
                          Añadir CUF
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="space-y-2 max-h-[220px] overflow-y-auto pr-0.5 select-text">
                    {cufs.length === 0 ? (
                      <p className="text-[10px] text-gray-400 italic text-center py-4 bg-gray-50/50 border border-dashed border-gray-150 rounded-2xl">
                        No hay campos creados.
                      </p>
                    ) : (
                      cufs.map((c) => (
                        <div key={c.key} className="p-3 bg-gray-50 border border-gray-150 rounded-2xl flex flex-col gap-1 hover:border-gray-200 transition-colors">
                          <div className="flex justify-between items-center">
                            <span className="font-mono text-indigo-600 font-bold text-[10px] truncate max-w-[130px]" title={c.key}>
                              {c.key}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[8px] bg-gray-100 border border-gray-150 text-gray-600 px-1.5 py-0.5 rounded uppercase font-bold tracking-wider">
                                {c.type}
                              </span>
                              <button
                                onClick={() => deleteCuf(c.key)}
                                className="text-gray-450 hover:text-red-500 p-1 hover:bg-red-500/10 rounded transition-colors"
                                title="Eliminar Campo"
                              >
                                <Trash size={10} />
                              </button>
                            </div>
                          </div>
                          {c.description && (
                            <p className="text-[9px] text-gray-400 leading-relaxed font-medium mt-0.5 border-t border-gray-150 pt-1">
                              {c.description}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-2.5 border-t border-gray-200 pt-4">
                  <h4 className="text-[11px] font-bold text-gray-600 uppercase tracking-wider flex items-center gap-1.5">
                    <Tag size={11} className="text-indigo-600" />
                    Etiquetas del Sistema
                  </h4>

                  <form onSubmit={handleCreateTag} className="flex gap-1.5 text-[10px] select-text">
                    <input
                      type="text"
                      required
                      value={newTagName}
                      onChange={(e) => setNewTagName(e.target.value)}
                      placeholder="Nueva etiqueta..."
                      className="flex-1 bg-gray-100/50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80"
                    />
                    <button
                      type="submit"
                      className="bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 rounded-lg font-bold text-white shrink-0 transition-colors"
                    >
                      Añadir
                    </button>
                  </form>

                  <div className="flex flex-wrap gap-1.5 max-h-[140px] overflow-y-auto pr-0.5 select-text p-2 rounded-2xl bg-gray-50/50 border border-gray-150 min-h-[50px] items-start content-start">
                    {allTags.length === 0 ? (
                      <span className="text-[10px] text-gray-400 italic mx-auto self-center">Sin etiquetas en el sistema.</span>
                    ) : (
                      allTags.map((tag) => (
                        <span key={tag} className="text-[9px] font-bold bg-indigo-50/50 border border-indigo-500/20 text-indigo-600 px-2 py-0.5 rounded-full flex items-center gap-1">
                          {tag}
                          <button
                            type="button"
                            onClick={() => handleDeleteTag(tag)}
                            className="text-indigo-600/40 hover:text-red-400 font-extrabold ml-0.5 text-[9px]"
                          >
                            ×
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                </div>

              </div>
            )}

          </div>

        </div>
      </div>

      {showAnalyzer && (
        <>
          <div className="fixed inset-0 z-40 bg-black/20" onClick={() => setShowAnalyzer(false)} />
          <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[420px] flex-col border-l border-gray-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-gray-150 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-purple-200 bg-purple-50 text-purple-600">
                  <Wand2 size={15} />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-gray-900">Análisis del flujo</h3>
                  <p className="text-[10px] text-gray-400">{flow?.name}</p>
                </div>
              </div>
              <button
                onClick={() => setShowAnalyzer(false)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
              {!analyzerRanAt ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                  <Loader2 size={20} className="animate-spin text-purple-400" />
                  <p className="text-[11px] text-gray-400">Revisando el flujo…</p>
                </div>
              ) : (
                <>

                  <div className="flex gap-2">
                    {(['error', 'warning', 'suggestion'] as const).map(sev => {
                      const count = analyzerFindings.filter(f => f.severity === sev).length
                      const style = sev === 'error' ? 'bg-red-50 border-red-100 text-red-600' : sev === 'warning' ? 'bg-amber-50 border-amber-100 text-amber-700' : 'bg-blue-50 border-blue-100 text-blue-600'
                      const label = sev === 'error' ? 'Errores' : sev === 'warning' ? 'Avisos' : 'Sugerencias'
                      return (
                        <div key={sev} className={`flex-1 rounded-xl border px-2.5 py-2 text-center ${style}`}>
                          <p className="text-sm font-extrabold leading-none">{count}</p>
                          <p className="mt-1 text-[8.5px] font-bold uppercase tracking-wide">{label}</p>
                        </div>
                      )
                    })}
                  </div>

                  {analyzerAiLoading && (
                    <div className="flex items-center gap-2 rounded-xl border border-purple-100 bg-purple-50/50 px-3 py-2 text-[10px] font-semibold text-purple-650">
                      <Loader2 size={12} className="animate-spin" />
                      Revisando redacción y lógica con IA…
                    </div>
                  )}
                  {!analyzerAiLoading && !analyzerHasKey && (
                    <div className="flex items-start gap-2 rounded-xl border border-gray-150 bg-gray-50 px-3 py-2 text-[10px] text-gray-500">
                      <AlertCircle size={12} className="mt-0.5 shrink-0" />
                      Conecta una clave real de OpenAI en Ajustes para un análisis más profundo (redacción, lógica) además de estas comprobaciones estructurales.
                    </div>
                  )}
                  {analyzerSummary && (
                    <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 px-3 py-2.5 text-[10.5px] leading-relaxed text-indigo-800">
                      <span className="font-bold">Veredicto de la IA: </span>{analyzerSummary}
                    </div>
                  )}

                  {analyzerFindings.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 py-10 text-center">
                      <CheckCircle2 size={22} className="text-emerald-400" />
                      <p className="text-[11px] font-semibold text-gray-600">No se detectaron problemas.</p>
                      <p className="max-w-[240px] text-[10px] text-gray-400">Este análisis revisa la estructura del flujo — sigue probando casos reales en el Simulador para estar seguro.</p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {analyzerFindings.map(f => {
                        const Icon = f.severity === 'error' ? XCircle : f.severity === 'warning' ? AlertTriangle : Lightbulb
                        const iconColor = f.severity === 'error' ? 'text-red-500' : f.severity === 'warning' ? 'text-amber-500' : 'text-blue-500'
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => jumpToAnalyzerNode(f.nodeId)}
                            disabled={!f.nodeId}
                            className={`w-full rounded-xl border border-gray-150 bg-white p-3 text-left transition-colors ${f.nodeId ? 'hover:border-purple-200 hover:bg-purple-50/30 cursor-pointer' : 'cursor-default'}`}
                          >
                            <div className="flex items-start gap-2">
                              <Icon size={14} className={`mt-0.5 shrink-0 ${iconColor}`} />
                              <div className="min-w-0">
                                <p className="text-[11px] font-bold text-gray-800">{f.title}</p>
                                <p className="mt-0.5 text-[10px] leading-relaxed text-gray-500">{f.description}</p>
                                {f.nodeId && <p className="mt-1 text-[9px] font-bold uppercase tracking-wide text-purple-500">Clic para ver el nodo →</p>}
                              </div>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export default function BuilderPage() {
  return (
    <ReactFlowProvider>
      <BuilderCanvas />
    </ReactFlowProvider>
  )
}
