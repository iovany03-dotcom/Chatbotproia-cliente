'use client'

import { useState, useRef, useEffect } from 'react'
import { Handle, Position } from 'reactflow'
import {
  MessageSquare,
  HelpCircle,
  GitFork,
  Sparkles,
  Play,
  Trash2,
  Zap,
  Clock,
  Mail,
  Split,
  Plus,
  Trash,
  ChevronDown,
  Eye,
  Link,
  Fingerprint,
  Pencil,
  Copy,
  Sliders,
  ChevronRight,
  UserCheck,
  Bot,
  UserPlus,
  RefreshCw,
  Star,
  Archive,
  ShieldAlert,
  FileSpreadsheet,
  Bell,
  Clipboard,
  GitBranch,
  Paperclip,
  Loader2,
  X,
  Maximize2,
  Minimize2
} from 'lucide-react'
import { useChatbotStore } from '@/lib/store'
import {
  AI_PROVIDERS,
  getAvailableProviders,
  getProvider,
  resolveActionProvider,
  resolveActionModel,
  type AIProvider
} from '@/lib/aiProviders'

const AI_ACTION_TYPE = 'aiResponse'
const LEGACY_AI_ACTION_TYPES = ['openai', 'gemini', 'deepseek']
function isAIAction(act: any): boolean {
  return act?.type === AI_ACTION_TYPE || LEGACY_AI_ACTION_TYPES.includes(act?.type)
}

function aiActionModelLabel(act: any): string {
  const provider = resolveActionProvider(act)
  const modelId = resolveActionModel(act, provider)
  const model = provider.models.find(m => m.id === modelId)
  return `${provider.label} · ${model?.label || modelId}`
}

const TARGET_HANDLE_CLASS = '!h-3 !w-3 !border-2 !border-white !bg-gray-400 !shadow-sm !cursor-crosshair !z-20'

function NodeWrapper({ id, data, title, icon: Icon, colorClass, borderClass, children, isStartType = false }: any) {
  const deleteNode = useChatbotStore((state) => state.deleteNode)
  const activeFlowId = useChatbotStore((state) => state.activeFlowId)
  const flows = useChatbotStore((state) => state.flows)
  const setStartNodeId = useChatbotStore((state) => state.setStartNodeId)
  const duplicateNode = useChatbotStore((state) => state.duplicateNode)
  const updateNodeData = useChatbotStore((state) => state.updateNodeData)

  const [tooltip, setTooltip] = useState('')
  const [isRenaming, setIsRenaming] = useState(false)
  const [draftNodeName, setDraftNodeName] = useState(data?.nodeName || title)

  const beginRename = () => {
    setDraftNodeName(data?.nodeName || title)
    setIsRenaming(true)
  }

  const saveNodeName = () => {
    updateNodeData(id, { nodeName: draftNodeName.trim() })
    setIsRenaming(false)
  }

  const cancelNodeName = () => {
    setDraftNodeName(data?.nodeName || title)
    setIsRenaming(false)
  }

  const startNodeId = activeFlowId ? flows[activeFlowId]?.startNodeId : undefined

  let isFallbackRoot = false;
  if (!startNodeId && activeFlowId && flows[activeFlowId]) {
    const currentFlow = flows[activeFlowId];
    const flowNodes = currentFlow.nodes || [];
    const flowEdges = currentFlow.edges || [];

    const targets = new Set(flowEdges.map(e => e.target));

    const rootNodes = flowNodes.filter(n => !targets.has(n.id));

    if (rootNodes.length > 0) {

      const startNodeFound = rootNodes.find(n => n.type === 'startNode');
      const actionsNodeFound = rootNodes.find(n => n.type === 'actionsNode');
      const aiNodeFound = rootNodes.find(n => n.type === 'aiNode' || n.type === 'conditionNode');
      const messageNodeFound = rootNodes.find(n => n.type === 'messageNode');

      const bestRoot = startNodeFound || actionsNodeFound || aiNodeFound || messageNodeFound || rootNodes[0];
      if (bestRoot && bestRoot.id === id) {
        isFallbackRoot = true;
      }
    } else if (flowNodes[0]?.id === id) {
      isFallbackRoot = true;
    }
  }

  const isStart = activeFlowId
    ? (startNodeId === id || isFallbackRoot)
    : isStartType

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text)
    setTooltip(label)
    setTimeout(() => setTooltip(''), 2000)
  }

  return (
    <div className={`flow-builder-node w-[280px] bg-white/95 backdrop-blur-md border ${isStart ? 'border-emerald-500 shadow-emerald-500/15' : borderClass} rounded-2xl p-4 shadow-xl text-gray-800 font-sans text-xs select-none relative group transition-all duration-200 hover:shadow-2xl hover:shadow-indigo-500/5 hover:-translate-y-0.5`}>

      <div className="nodrag absolute -top-12 left-0 flex items-center gap-1.5 bg-white border border-gray-200 rounded-xl p-1.5 shadow-xl opacity-0 group-hover:opacity-100 transition-all duration-200 pointer-events-none group-hover:pointer-events-auto z-50 after:content-[''] after:absolute after:-bottom-4 after:left-0 after:right-0 after:h-4 after:bg-transparent">

        <button
          type="button"
          onClick={() => {
            if (activeFlowId) {
              setStartNodeId(activeFlowId, id)
              setTooltip('Paso inicial establecido')
              setTimeout(() => setTooltip(''), 2000)
            }
          }}
          title="Establecer como paso inicial"
          className={`nodrag p-2 rounded-lg transition-colors ${
            isStart
              ? 'bg-emerald-500/20 text-emerald-600 border border-emerald-500/30'
              : 'text-gray-600 hover:text-indigo-600 hover:bg-indigo-50/50'
          }`}
        >
          <Play size={15} fill={isStart ? 'currentColor' : 'none'} />
        </button>

        <button
          type="button"
          title="Visualizar"
          className="nodrag p-2 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-default"
        >
          <Eye size={15} />
        </button>

        <button
          type="button"
          onClick={() => handleCopy(`https://chatbotpro.ia/webhook/trigger/${id}`, 'Enlace de trigger copiado')}
          title="Copiar enlace de webhook"
          className="nodrag p-2 rounded-lg text-gray-600 hover:text-indigo-600 hover:bg-indigo-50/50 transition-colors"
        >
          <Link size={15} />
        </button>

        <button
          type="button"
          onClick={() => handleCopy(id, 'ID de nodo copiado')}
          title="Copiar ID de nodo"
          className="nodrag p-2 rounded-lg text-gray-600 hover:text-indigo-600 hover:bg-indigo-50/50 transition-colors"
        >
          <Fingerprint size={15} />
        </button>

        <button
          type="button"
          onClick={() => {
            duplicateNode(id)
            setTooltip('Nodo duplicado')
            setTimeout(() => setTooltip(''), 2000)
          }}
          title="Duplicar nodo"
          className="nodrag p-2 rounded-lg text-gray-600 hover:text-indigo-600 hover:bg-indigo-50/50 transition-colors"
        >
          <Copy size={15} />
        </button>
      </div>

      {tooltip && (
        <div className="absolute -top-20 left-1/2 -translate-x-1/2 bg-indigo-600 text-white text-[9px] font-bold px-2 py-1 rounded-md shadow-md z-[60] whitespace-nowrap transition-all duration-150">
          {tooltip}
        </div>
      )}

      <div className="flex cursor-grab items-center justify-between mb-3 border-b border-gray-150 pb-2 active:cursor-grabbing">
        <div className="flex min-w-0 items-center gap-2">
          <div className={`w-6 h-6 rounded-lg flex items-center justify-center border border-gray-150 bg-gray-50 ${colorClass}`}>
            <Icon size={12} />
          </div>
          {isRenaming ? (
            <input
              autoFocus
              value={draftNodeName}
              onChange={(event) => setDraftNodeName(event.target.value)}
              onBlur={saveNodeName}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  saveNodeName()
                }
                if (event.key === 'Escape') {
                  event.preventDefault()
                  cancelNodeName()
                }
              }}
              onPointerDown={(event) => event.stopPropagation()}
              aria-label="Nombre del nodo"
              className="nodrag nowheel min-w-0 max-w-[150px] rounded-md border border-indigo-300 bg-white px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-gray-800 outline-none ring-2 ring-indigo-100"
            />
          ) : (
            <div className="flex min-w-0 items-center gap-1">
              <span className="truncate font-bold tracking-wide uppercase text-[10px] text-gray-700">
                {data?.nodeName || title}
              </span>
              <button
                type="button"
                onClick={beginRename}
                onPointerDown={(event) => event.stopPropagation()}
                title="Cambiar nombre"
                aria-label={`Cambiar nombre de ${data?.nodeName || title}`}
                className="nodrag shrink-0 rounded-md p-1 text-gray-400 transition-colors hover:bg-indigo-50 hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
              >
                <Pencil size={11} />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">

          <button
            type="button"
            onClick={() => {
              if (activeFlowId) {
                setStartNodeId(activeFlowId, id)
                setTooltip('Paso inicial establecido')
                setTimeout(() => setTooltip(''), 2000)
              }
            }}
            title={isStart ? "Paso inicial de la conversación (activo)" : "Establecer como paso inicial"}
            className={`nodrag p-1 rounded-md border transition-all duration-150 ${
              isStart
                ? 'text-emerald-600 bg-emerald-500/20 border-emerald-500/30'
                : 'text-gray-300 hover:text-emerald-600 hover:bg-emerald-50/50 border-transparent opacity-0 group-hover:opacity-100'
            }`}
          >
            <Play size={10} fill={isStart ? 'currentColor' : 'none'} />
          </button>

          {id !== 'node-start' && id !== 'start' && (
            <button
              onClick={() => deleteNode(id)}
              className="nodrag text-gray-450 hover:text-red-400 p-1 hover:bg-red-500/10 rounded-md transition-all duration-150 opacity-0 group-hover:opacity-100"
            >
              <Trash2 size={12} />
            </button>
          )}
        </div>
      </div>
      <div className="space-y-2.5">{children}</div>
    </div>
  )
}

export function StartNode({ id, data }: { id: string; data?: any }) {
  return (
    <NodeWrapper id={id} data={data} title="Inicio del Flujo" icon={Play} colorClass="text-emerald-600 bg-emerald-50/50 border-emerald-100" borderClass="border-emerald-100" isStartType={true}>
      <p className="text-gray-500 text-[10px] leading-relaxed">
        Punto de entrada de la conversación. El bot comenzará a ejecutar desde aquí.
      </p>
      <Handle type="source" position={Position.Bottom} className="w-3 h-3 bg-emerald-500 border-2 border-[#12121a]" />
    </NodeWrapper>
  )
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

export function MessageNode({ id, data }: { id: string; data: any }) {
  const updateNodeData = useChatbotStore((state) => state.updateNodeData)
  const cufsRaw = useChatbotStore((state) => state.cufs) || []
  const activeBotId = useChatbotStore((state) => state.activeBotId)
  const cufs = cufsRaw.filter(c => !c.bot_id || c.bot_id === activeBotId)
  const flows = useChatbotStore((state) => state.flows) || {}
  const activeFlowId = useChatbotStore((state) => state.activeFlowId)
  const nodes = useChatbotStore((state) => state.nodes) || []

  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [filterText, setFilterText] = useState('')
  const [triggerIndex, setTriggerIndex] = useState(-1)
  const [uploadType, setUploadType] = useState<'image' | 'video' | 'audio' | 'document' | null>(null)
  const [showContentMenu, setShowContentMenu] = useState(false)
  const [isUploading, setIsUploading] = useState(false)

  const [showLocationForm, setShowLocationForm] = useState(false)
  const [locationName, setLocationName] = useState('')
  const [locationAddress, setLocationAddress] = useState('')
  const [locationLat, setLocationLat] = useState('')
  const [locationLng, setLocationLng] = useState('')

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !uploadType) return

    const sizeInMB = file.size / (1024 * 1024)
    if (uploadType === 'image' && sizeInMB > 5) {
      alert(`La imagen excede el límite de WhatsApp de 5 MB (Tamaño: ${sizeInMB.toFixed(2)} MB)`)
      return
    }
    if (uploadType === 'video' && sizeInMB > 16) {
      alert(`El video excede el límite de WhatsApp de 16 MB (Tamaño: ${sizeInMB.toFixed(2)} MB)`)
      return
    }
    if (uploadType === 'audio' && sizeInMB > 16) {
      alert(`El audio excede el límite de WhatsApp de 16 MB (Tamaño: ${sizeInMB.toFixed(2)} MB)`)
      return
    }
    if (uploadType === 'document' && sizeInMB > 100) {
      alert(`El archivo excede el límite de WhatsApp de 100 MB (Tamaño: ${sizeInMB.toFixed(2)} MB)`)
      return
    }

    setIsUploading(true)
    const formData = new FormData()
    formData.append('file', file)
    formData.append('type', uploadType)

    try {
      const res = await fetch('/api/upload-media', {
        method: 'POST',
        body: formData
      })
      const resData = await res.json()
      if (!res.ok) {
        throw new Error(resData.error || 'Fallo al subir el archivo.')
      }

      const newAttachment = {
        url: resData.url,
        type: uploadType,
        name: file.name
      }

      const currentAttachments = data.attachments || []
      updateNodeData(id, {
        attachments: [...currentAttachments, newAttachment],
        attachmentUrl: resData.url,
        attachmentType: uploadType,
        attachmentName: file.name
      })
    } catch (err: any) {
      console.error(err)
      alert(err.message || 'Error al subir el archivo.')
    } finally {
      setIsUploading(false)
      setUploadType(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleAddLocation = () => {
    const lat = Number(locationLat)
    const lng = Number(locationLng)
    if (!locationName.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)) return
    const newAttachment = {
      url: `https://www.google.com/maps?q=${lat},${lng}`,
      type: 'location',
      name: locationName.trim(),
      address: locationAddress.trim() || undefined,
      latitude: lat,
      longitude: lng
    }
    const currentAttachments = data.attachments || []
    updateNodeData(id, { attachments: [...currentAttachments, newAttachment] })
    setLocationName('')
    setLocationAddress('')
    setLocationLat('')
    setLocationLng('')
    setShowLocationForm(false)
  }

  const handleRemoveAttachment = (index: number) => {
    const currentAttachments = data.attachments || []
    const updated = currentAttachments.filter((_: any, i: number) => i !== index)
    updateNodeData(id, {
      attachments: updated,
      attachmentUrl: updated[0]?.url || undefined,
      attachmentType: updated[0]?.type || undefined,
      attachmentName: updated[0]?.name || undefined
    })
  }

  const handleRenameAttachment = (index: number, newName: string) => {
    const currentAttachments = data.attachments || []
    const updated = currentAttachments.map((a: any, i: number) => i === index ? { ...a, name: newName } : a)
    updateNodeData(id, {
      attachments: updated,
      attachmentName: index === 0 ? newName : data.attachmentName
    })
  }

  const buttons: any[] = Array.isArray(data.buttons) ? data.buttons : []

  const addButton = () => {
    if (buttons.length >= 3) return
    const newButton = { id: `btn_${Date.now()}_${buttons.length}`, label: `Botón #${buttons.length + 1}`, action: 'message' as const }
    updateNodeData(id, { buttons: [...buttons, newButton] })
  }

  const updateButton = (buttonId: string, patch: Record<string, any>) => {
    updateNodeData(id, { buttons: buttons.map(b => b.id === buttonId ? { ...b, ...patch } : b) })
  }

  const removeButton = (buttonId: string) => {
    updateNodeData(id, { buttons: buttons.filter(b => b.id !== buttonId) })
  }

  const otherFlows = Object.values(flows).filter((f: any) => f.id !== activeFlowId && f.bot_id === activeBotId)

  const nodeLabel = (n: any) => {
    const preview = (n?.data?.message || n?.data?.name || '').trim()
    const typeLabel = NODE_TYPE_LABELS[n?.type as string] || n?.type || 'Nodo'
    return preview ? `${typeLabel}: ${preview.slice(0, 24)}` : typeLabel
  }
  const stepTargetOptions = nodes.filter((n: any) => n.id !== '__metadata__' && n.id !== id)
  const externalStepFlowNodes = (flowId: string) => ((flows[flowId]?.nodes || []) as any[]).filter((n: any) => n.id !== '__metadata__')

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value
    const cursor = e.target.selectionStart
    updateNodeData(id, { message: val })

    const lastBraceIndex = val.lastIndexOf('{', cursor - 1)
    if (lastBraceIndex !== -1 && !val.substring(lastBraceIndex, cursor).includes('}')) {
      const textAfterBrace = val.substring(lastBraceIndex + 1, cursor)
      setShowSuggestions(true)
      setFilterText(textAfterBrace.replace('{', ''))
      setTriggerIndex(lastBraceIndex)
    } else {
      setShowSuggestions(false)
    }
  }

  const insertCuf = (cufKey: string) => {
    if (!textareaRef.current) return
    const val = data.message || ''
    const cursor = textareaRef.current.selectionStart

    const beforeTrigger = val.substring(0, triggerIndex)
    const afterCursor = val.substring(cursor)

    const newVal = `${beforeTrigger}{{${cufKey}}}${afterCursor}`
    updateNodeData(id, { message: newVal })

    setShowSuggestions(false)

    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus()
        const newCursorPos = beforeTrigger.length + cufKey.length + 4
        textareaRef.current.setSelectionRange(newCursorPos, newCursorPos)
      }
    }, 50)
  }

  const allSuggestions = [
    { key: 'Ultimo_mensaje', description: 'Último mensaje recibido del usuario' },
    ...cufs
  ]

  const filteredSuggestions = allSuggestions.filter(c =>
    c.key.toLowerCase().includes(filterText.toLowerCase())
  )

  return (
    <NodeWrapper id={id} data={data} title="Enviar Mensaje" icon={MessageSquare} colorClass="text-indigo-600 bg-indigo-50/50 border-indigo-500/20" borderClass="border-indigo-500/20">
      <Handle type="target" position={Position.Top} className={TARGET_HANDLE_CLASS} />

      <div className="nodrag relative">
        <label className="text-[9px] uppercase tracking-wider text-gray-400 font-semibold mb-1 block">Mensaje</label>
        <textarea
          ref={textareaRef}
          rows={3}
          value={data.message || ''}
          onChange={handleTextareaChange}
          placeholder="Escribe el mensaje del bot... (usa '{' para variables)"
          className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded-lg p-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 resize-none leading-relaxed font-sans"
        />

        {showSuggestions && (
          <div className="absolute left-0 right-0 bg-white border border-gray-200 rounded-xl shadow-2xl p-2 z-[999] max-h-40 overflow-y-auto mt-1 select-none">
            <p className="text-[9px] uppercase font-bold text-gray-400 px-2 py-1 mb-1 border-b border-gray-150">Insertar Variable (CUF)</p>
            {filteredSuggestions.length === 0 ? (
              <p className="text-[10px] text-gray-300 italic px-2 py-1">No se encontraron variables.</p>
            ) : (
              filteredSuggestions.map(c => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => insertCuf(c.key)}
                  className="nodrag w-full text-left px-2 py-1.5 hover:bg-gray-100 rounded-lg text-[10px] font-semibold text-indigo-600 font-mono flex items-center justify-between transition-colors"
                >
                  <span>{`{{${c.key}}}`}</span>
                  <span className="text-[8px] text-gray-400 font-sans font-normal max-w-[120px] truncate" title={c.description}>
                    {c.description || 'Variable'}
                  </span>
                </button>
              ))
            )}
          </div>
        )}

        <div className="mt-3 border-t border-gray-100 pt-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[8px] font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1">
              <Paperclip size={10} />
              Archivos Adjuntos
            </span>
            {isUploading && (
              <span className="text-[8px] text-indigo-650 font-bold flex items-center gap-1">
                <Loader2 size={10} className="animate-spin" />
                Subiendo...
              </span>
            )}
          </div>

          {data.attachments && data.attachments.length > 0 && (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {data.attachments.map((att: any, index: number) => (
                <div key={index} className="group relative bg-gray-50 border border-gray-200 hover:border-indigo-200 rounded-xl p-2 flex items-center gap-2.5 transition-all shadow-sm">

                  {att.type === 'image' ? (
                    <div className="w-12 h-12 rounded-lg bg-gray-250 border border-gray-300 overflow-hidden shrink-0">
                      <img src={att.url} alt="Miniatura" className="w-full h-full object-cover" />
                    </div>
                  ) : att.type === 'video' ? (
                    <div className="w-12 h-12 rounded-lg bg-gray-900 border border-gray-700 flex items-center justify-center shrink-0 relative">
                      <div className="w-4 h-4 rounded-full bg-white/20 flex items-center justify-center text-white text-[8px] font-bold">▶</div>
                    </div>
                  ) : att.type === 'audio' ? (
                    <div className="w-12 h-12 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center shrink-0 text-[18px]">
                      🎵
                    </div>
                  ) : att.type === 'location' ? (
                    <div className="w-12 h-12 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0 text-[18px]">
                      📍
                    </div>
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-amber-50 border border-amber-100 flex items-center justify-center shrink-0 text-[18px]">
                      📄
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <span className="text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-indigo-100/60 text-indigo-700 inline-block mb-1 select-none">
                      {att.type === 'image' ? 'Imagen' : att.type === 'video' ? 'Video' : att.type === 'audio' ? 'Audio' : att.type === 'location' ? 'Ubicación' : 'Documento'}
                    </span>
                    <input
                      type="text"
                      value={att.name || ''}
                      onChange={(e) => handleRenameAttachment(index, e.target.value)}
                      placeholder="Nombre descriptivo (ej. Mesa exterior)"
                      title="Nombre del adjunto — ayuda a la IA a saber de qué trata"
                      className="nodrag w-full bg-transparent border-b border-transparent hover:border-gray-300 focus:border-indigo-400 text-[9px] font-bold text-gray-700 truncate leading-tight pr-4 focus:outline-none transition-colors"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRemoveAttachment(index)}
                    className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-gray-200/80 hover:bg-red-500 text-gray-500 hover:text-white flex items-center justify-center text-[9px] font-extrabold transition-all active:scale-90"
                    title="Eliminar adjunto"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="nodrag relative">
            <button
              type="button"
              disabled={isUploading}
              onClick={() => setShowContentMenu(v => !v)}
              className="w-full flex items-center justify-center gap-1.5 bg-gray-50 hover:bg-gray-100 border border-dashed border-gray-300 text-gray-500 font-bold text-[9px] py-1.5 rounded-lg transition-colors uppercase tracking-tight"
            >
              <Plus size={11} />
              Añadir Contenido
            </button>

            {showContentMenu && (
              <div className="absolute left-0 right-0 bottom-full mb-1 bg-white border border-gray-200 rounded-xl shadow-2xl p-1.5 z-[999] select-none">
                {[
                  { t: 'image', label: 'Imagen' },
                  { t: 'video', label: 'Video' },
                  { t: 'audio', label: 'Audio' },
                  { t: 'document', label: 'Documento' }
                ].map(({ t, label }) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setUploadType(t as any)
                      setShowContentMenu(false)
                      setTimeout(() => fileInputRef.current?.click(), 50)
                    }}
                    className="w-full text-left px-2 py-1.5 hover:bg-gray-100 rounded-lg text-[10px] font-semibold text-gray-700 transition-colors"
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setShowContentMenu(false)
                    setShowLocationForm(true)
                  }}
                  className="w-full text-left px-2 py-1.5 hover:bg-gray-100 rounded-lg text-[10px] font-semibold text-gray-700 transition-colors"
                >
                  📍 Ubicación
                </button>
              </div>
            )}

            {showLocationForm && (
              <div className="nodrag absolute left-0 right-0 bottom-full mb-1 bg-white border border-gray-200 rounded-xl shadow-2xl p-2.5 z-[999] space-y-1.5">
                <input
                  type="text"
                  placeholder="Nombre (ej. Sucursal CDMX)"
                  value={locationName}
                  onChange={(e) => setLocationName(e.target.value)}
                  className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-[10px] text-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-400"
                />
                <input
                  type="text"
                  placeholder="Dirección (opcional)"
                  value={locationAddress}
                  onChange={(e) => setLocationAddress(e.target.value)}
                  className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-[10px] text-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-400"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    placeholder="Latitud"
                    value={locationLat}
                    onChange={(e) => setLocationLat(e.target.value)}
                    className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-[10px] text-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-400"
                  />
                  <input
                    type="text"
                    placeholder="Longitud"
                    value={locationLng}
                    onChange={(e) => setLocationLng(e.target.value)}
                    className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-[10px] text-gray-700 focus:outline-none focus:ring-1 focus:ring-indigo-400"
                  />
                </div>
                <p className="text-[8.5px] text-gray-400 leading-snug">Tip: en Google Maps, clic derecho sobre el punto y copia las coordenadas.</p>
                <div className="flex gap-1.5 pt-0.5">
                  <button type="button" onClick={() => setShowLocationForm(false)} className="flex-1 text-[9px] font-bold uppercase text-gray-500 hover:bg-gray-100 rounded-lg py-1.5">Cancelar</button>
                  <button type="button" onClick={handleAddLocation} className="flex-1 text-[9px] font-bold uppercase text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg py-1.5">Agregar</button>
                </div>
              </div>
            )}
          </div>

          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileUpload}
            accept={
              uploadType === 'image' ? 'image/*' :
              uploadType === 'video' ? 'video/*' :
              uploadType === 'audio' ? 'audio/*' :
              '*'
            }
            className="hidden"
          />
        </div>

        <div className="nodrag mt-3 border-t border-gray-100 pt-2.5 space-y-2">
          <span className="text-[8px] font-bold text-gray-400 uppercase tracking-wider block">
            Botones ({buttons.length}/3)
          </span>

          {buttons.map((btn, index) => (
            <div key={btn.id} className="bg-gray-50 border border-gray-200 rounded-xl p-2 space-y-1.5">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={btn.label}
                  maxLength={20}
                  onChange={(e) => updateButton(btn.id, { label: e.target.value })}
                  placeholder={`Botón #${index + 1}`}
                  className="flex-1 min-w-0 border border-gray-200 rounded-lg px-2 py-1 text-[10px] text-gray-800 bg-white focus:outline-none focus:border-indigo-500/80"
                />
                <button
                  type="button"
                  onClick={() => removeButton(btn.id)}
                  className="shrink-0 w-5 h-5 rounded-full bg-gray-200/80 hover:bg-red-500 text-gray-500 hover:text-white flex items-center justify-center transition-all active:scale-90"
                  title="Eliminar botón"
                >
                  <Trash size={9} />
                </button>
              </div>
              <select
                value={btn.action || 'message'}
                onChange={(e) => updateButton(btn.id, {
                  action: e.target.value,

                  flowId: undefined, targetNodeId: undefined, url: undefined, phone: undefined,
                  runActionType: undefined, runActionKey: undefined, runActionValue: undefined
                })}
                className="w-full border border-gray-200 rounded-lg px-2 py-1 text-[9px] text-gray-700 bg-white focus:outline-none focus:border-indigo-500/80 cursor-pointer"
              >
                <option value="message">Al presionar: Enviar mensaje (conecta abajo)</option>
                <option value="url">Al presionar: Abrir sitio Web</option>
                <option value="call">Al presionar: Número de llamada</option>
                <option value="runAction">Al presionar: Realizar Acción</option>
                <option value="flow">Al presionar: Iniciar otro flujo</option>
                <option value="step">Al presionar: Iniciar otro paso (mismo flujo)</option>
                <option value="externalStep">Al presionar: Iniciar paso externo (otro flujo)</option>
              </select>

              {btn.action === 'flow' && (
                <select
                  value={btn.flowId || ''}
                  onChange={(e) => updateButton(btn.id, { flowId: e.target.value })}
                  className="w-full border border-gray-200 rounded-lg px-2 py-1 text-[9px] text-indigo-600 font-mono bg-white focus:outline-none focus:border-indigo-500/80 cursor-pointer"
                >
                  <option value="">-- Seleccionar Flujo --</option>
                  {otherFlows.map((f: any) => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </select>
              )}

              {btn.action === 'url' && (
                <input
                  type="text"
                  value={btn.url || ''}
                  onChange={(e) => updateButton(btn.id, { url: e.target.value })}
                  placeholder="https://ejemplo.com"
                  className="w-full border border-gray-200 rounded-lg px-2 py-1 text-[9px] text-gray-700 bg-white focus:outline-none focus:border-indigo-500/80"
                />
              )}

              {btn.action === 'call' && (
                <input
                  type="text"
                  value={btn.phone || ''}
                  onChange={(e) => updateButton(btn.id, { phone: e.target.value })}
                  placeholder="+52 55 1234 5678"
                  className="w-full border border-gray-200 rounded-lg px-2 py-1 text-[9px] text-gray-700 bg-white focus:outline-none focus:border-indigo-500/80"
                />
              )}

              {btn.action === 'runAction' && (
                <div className="space-y-1.5">
                  <select
                    value={btn.runActionType || 'addTag'}
                    onChange={(e) => updateButton(btn.id, { runActionType: e.target.value, runActionKey: undefined, runActionValue: undefined })}
                    className="w-full border border-gray-200 rounded-lg px-2 py-1 text-[9px] text-gray-700 bg-white focus:outline-none focus:border-indigo-500/80 cursor-pointer"
                  >
                    <option value="addTag">Añadir Etiqueta</option>
                    <option value="removeTag">Quitar Etiqueta</option>
                    <option value="setCUF">Actualizar Campo Personalizado</option>
                  </select>
                  {btn.runActionType === 'setCUF' && (
                    <select
                      value={btn.runActionKey || ''}
                      onChange={(e) => updateButton(btn.id, { runActionKey: e.target.value })}
                      className="w-full border border-gray-200 rounded-lg px-2 py-1 text-[9px] text-gray-700 bg-white focus:outline-none focus:border-indigo-500/80 cursor-pointer"
                    >
                      <option value="">-- Seleccionar Campo --</option>
                      {cufs.map((c: any) => (
                        <option key={c.key} value={c.key}>{c.key}</option>
                      ))}
                    </select>
                  )}
                  <input
                    type="text"
                    value={btn.runActionValue || ''}
                    onChange={(e) => updateButton(btn.id, { runActionValue: e.target.value })}
                    placeholder={btn.runActionType === 'setCUF' ? 'Valor a guardar...' : 'Nombre de la etiqueta...'}
                    className="w-full border border-gray-200 rounded-lg px-2 py-1 text-[9px] text-gray-700 bg-white focus:outline-none focus:border-indigo-500/80"
                  />
                </div>
              )}

              {btn.action === 'step' && (
                <select
                  value={btn.targetNodeId || ''}
                  onChange={(e) => updateButton(btn.id, { targetNodeId: e.target.value })}
                  className="w-full border border-gray-200 rounded-lg px-2 py-1 text-[9px] text-indigo-600 font-mono bg-white focus:outline-none focus:border-indigo-500/80 cursor-pointer"
                >
                  <option value="">-- Seleccionar Paso --</option>
                  {stepTargetOptions.map((n: any) => (
                    <option key={n.id} value={n.id}>{nodeLabel(n)}</option>
                  ))}
                </select>
              )}

              {btn.action === 'externalStep' && (
                <div className="space-y-1.5">
                  <select
                    value={btn.flowId || ''}
                    onChange={(e) => updateButton(btn.id, { flowId: e.target.value, targetNodeId: undefined })}
                    className="w-full border border-gray-200 rounded-lg px-2 py-1 text-[9px] text-indigo-600 font-mono bg-white focus:outline-none focus:border-indigo-500/80 cursor-pointer"
                  >
                    <option value="">-- Seleccionar Flujo --</option>
                    {otherFlows.map((f: any) => (
                      <option key={f.id} value={f.id}>{f.name}</option>
                    ))}
                  </select>
                  {btn.flowId && (
                    <select
                      value={btn.targetNodeId || ''}
                      onChange={(e) => updateButton(btn.id, { targetNodeId: e.target.value })}
                      className="w-full border border-gray-200 rounded-lg px-2 py-1 text-[9px] text-indigo-600 font-mono bg-white focus:outline-none focus:border-indigo-500/80 cursor-pointer"
                    >
                      <option value="">-- Seleccionar Paso --</option>
                      {externalStepFlowNodes(btn.flowId).map((n: any) => (
                        <option key={n.id} value={n.id}>{nodeLabel(n)}</option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </div>
          ))}

          {buttons.length < 3 && (
            <button
              type="button"
              onClick={addButton}
              className="w-full flex items-center justify-center gap-1.5 bg-gray-50 hover:bg-gray-100 border border-dashed border-gray-300 text-gray-500 font-bold text-[9px] py-1.5 rounded-lg transition-colors uppercase tracking-tight"
            >
              <Plus size={11} />
              Añadir Botón
            </button>
          )}
        </div>
      </div>

      {buttons.length > 0 ? (
        <div className="flex justify-between mt-3 text-[8px] text-gray-400 font-bold px-1 relative h-3">
          {buttons.map((btn, index) => {

            const noHandle = btn.action === 'flow' || btn.action === 'step' || btn.action === 'externalStep'
            if (noHandle) {
              return (
                <span
                  key={btn.id}
                  style={{ left: `${((index + 1) / (buttons.length + 1)) * 100}%` }}
                  className="absolute -translate-x-1/2 w-3 h-3 rounded-full border-2 border-[#12121a] !bg-purple-500"
                  title={
                    btn.action === 'flow' ? 'Salta directo al flujo seleccionado (no requiere conexión)'
                    : btn.action === 'step' ? 'Salta directo al paso seleccionado (no requiere conexión)'
                    : 'Salta directo al paso externo seleccionado (no requiere conexión)'
                  }
                />
              )
            }
            return (
              <Handle
                key={btn.id}
                type="source"
                position={Position.Bottom}
                id={btn.id}
                style={{ left: `${((index + 1) / (buttons.length + 1)) * 100}%` }}
                className="w-3 h-3 border-2 border-[#12121a] !bg-indigo-500"
                title={btn.label}
              />
            )
          })}
        </div>
      ) : (
        <Handle type="source" position={Position.Bottom} className="w-3 h-3 bg-indigo-500 border-2 border-[#12121a]" />
      )}
    </NodeWrapper>
  )
}

export function InputNode({ id, data }: { id: string; data: any }) {
  const updateNodeData = useChatbotStore((state) => state.updateNodeData)
  const cufsRaw = useChatbotStore((state) => state.cufs) || []
  const activeBotId = useChatbotStore((state) => state.activeBotId)
  const cufs = cufsRaw.filter(c => !c.bot_id || c.bot_id === activeBotId)

  return (
    <NodeWrapper id={id} data={data} title="Capturar Entrada" icon={HelpCircle} colorClass="text-purple-600 bg-purple-50/50 border-purple-500/20" borderClass="border-purple-500/20">
      <Handle type="target" position={Position.Top} className={TARGET_HANDLE_CLASS} />

      <div className="nodrag space-y-2.5">
        <div>
          <label className="text-[9px] uppercase tracking-wider text-gray-400 font-semibold mb-1 block">Pregunta al usuario</label>
          <input
            type="text"
            value={data.message || ''}
            onChange={(e) => updateNodeData(id, { message: e.target.value })}
            placeholder="Ej: ¿Cuál es tu correo?"
            className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-purple-500/80"
          />
        </div>
        <div>
          <label className="text-[9px] uppercase tracking-wider text-gray-400 font-semibold mb-1 block">Guardar en variable (CUF)</label>
          <select
            value={cufs.some(c => c.key === data.variable) ? data.variable : (data.variable ? 'custom_input' : '')}
            onChange={(e) => {
              const val = e.target.value
              if (val === 'custom_input') {
                updateNodeData(id, { variable: '' })
              } else {
                updateNodeData(id, { variable: val })
              }
            }}
            className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-indigo-600 font-mono focus:outline-none focus:border-purple-500/80 cursor-pointer mb-1.5"
          >
            <option className="bg-white" value="">-- Seleccionar Campo --</option>
            {cufs.map(c => (
              <option className="bg-white" key={c.key} value={c.key}>
                {c.key}
              </option>
            ))}
            <option className="bg-white" value="custom_input">-- Escribir nuevo... --</option>
          </select>

          {(!cufs.some(c => c.key === data.variable) || data.variable === '') && (
            <input
              type="text"
              value={data.variable || ''}
              onChange={(e) => updateNodeData(id, { variable: e.target.value.toLowerCase().replace(/\s+/g, '_') })}
              placeholder="Nombre de variable..."
              className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-indigo-600 font-mono focus:outline-none focus:border-purple-500/80"
            />
          )}
        </div>
      </div>

      <Handle type="source" position={Position.Bottom} className="w-3 h-3 bg-purple-500 border-2 border-[#12121a]" />
    </NodeWrapper>
  )
}

function getConditionBranches(data: any): { id: string; logic?: 'AND' | 'OR'; conditions: { id: string; variable: string; condition: string; value: string }[] }[] {
  if (Array.isArray(data?.branches) && data.branches.length > 0) return data.branches
  return [{
    id: 'true',
    logic: 'AND',
    conditions: [{ id: 'legacy', variable: data?.variable || '', condition: data?.condition || 'igual a', value: data?.value || '' }]
  }]
}

function ConditionRuleEditor({ variable, condition, value, onChange, cufs, allTags, onRemove, onDuplicate }: {
  variable: string
  condition: string
  value: string
  onChange: (patch: Record<string, any>) => void
  cufs: { key: string }[]
  allTags: string[]
  onRemove?: () => void
  onDuplicate?: () => void
}) {
  const [forceCustomTag, setForceCustomTag] = useState(false)

  const selectedVar = variable || '';
  const isDateVar = [
    "Fecha de creación del contacto",
    "Fecha Actual",
    "Último enviado",
    "Último entregado",
    "Última Vez Visto",
    "Última interacción",
    "Mensaje Enviado",
    "Flujo enviado",
    "Paso enviado"
  ].includes(selectedVar);

  const isTimeVar = [
    "Hora Actual"
  ].includes(selectedVar);

  const isBooleanVar = [
    "Suscrito al bot",
    "Interactuado en las últimas 24h",
    "Conversación transferida a humano",
    "Seguimiento",
    "Archivado",
    "Blocked",
    "Contacto Existente",
    "Tiene oportunidad abierta",
    "Tiene oportunidad ganada",
    "Tiene oportunidad perdida",
    "El mensaje es una respuesta a una historia de Instagram",
    "Sigue a la empresa en Instagram",
    "La empresa sigue al usuario en Instagram",
    "Cuenta Verificada en Instagram",
    "Sin responder",
    "No leído",
    "Suscrito a la secuencia",
    "Conversación asignada",
    "Respuesta automatizada recibida",
    "Correo electrónico Verificado",
    "Opted in for Email",
    "Correo electrónico Enviado",
    "Correo electrónico Entregado",
    "Correo electrónico Abierto",
    "Correo electrónico Clickado",
    "Está dentro del horario laboral"
  ].includes(selectedVar);

  const isNumberVar = [
    "Fecha de creación del contacto (hace minutos)",
    "Número de Seguidores en Instagram",
    "Última visualización (hace unos minutos)",
    "Última interacción (hace unos minutos)",
    "Flujos de WhatsApp completados"
  ].includes(selectedVar) || selectedVar.toLowerCase().includes('edad') || selectedVar.toLowerCase().includes('seguidores');

  const showNumericOps = isNumberVar || isDateVar || isTimeVar;
  const requiresValue = !['existe', 'no existe', 'has no value', 'tiene algún valor', 'tiene algun valor'].includes(String(condition || '').toLowerCase());

  const isCustomTag = value && !allTags.includes(value);
  const selectTagValue = forceCustomTag ? 'custom_value' : (value ? (isCustomTag ? 'custom_value' : value) : '');

  const systemOptions = [
    "Idioma",
    "Nombre Completo",
    "País",
    "Continente",
    "Género",
    "Suscrito al bot",
    "Fecha de creación del contacto",
    "Fecha de creación del contacto (hace minutos)",
    "Origen",
    "Interactuado en las últimas 24h",
    "Conversación transferida a humano",
    "Seguimiento",
    "Archivado",
    "Blocked",
    "Contacto Existente",
    "Canal Actual",
    "Tiene oportunidad (Abierta, Ganada, Perdida)",
    "Tiene oportunidad abierta",
    "Tiene oportunidad ganada",
    "Tiene oportunidad perdida",
    "El mensaje es una respuesta a una historia de Instagram",
    "Sigue a la empresa en Instagram",
    "La empresa sigue al usuario en Instagram",
    "Cuenta Verificada en Instagram",
    "Número de Seguidores en Instagram",
    "Último enviado",
    "Último entregado",
    "Última Vez Visto",
    "Última visualización (hace unos minutos)",
    "Última interacción",
    "Última interacción (hace unos minutos)",
    "Sin responder",
    "No leído",
    "Etiquetas",
    "Flujos de WhatsApp completados",
    "Lista de Messenger",
    "Suscrito a la secuencia",
    "Conversación asignada",
    "Enlaces de punto de entrada",
    "Mensaje Enviado",
    "Respuesta automatizada recibida",
    "Flujo enviado",
    "Paso enviado",
    "Último mensaje de usuario",
    "Tipo de último mensaje",
    "Dirección Email",
    "Correo electrónico Verificado",
    "Opted in for Email",
    "Correo electrónico Enviado",
    "Correo electrónico Entregado",
    "Correo electrónico Abierto",
    "Correo electrónico Clickado",
    "Está dentro del horario laboral",
    "Fecha Actual",
    "Hora Actual",
    "Día actual del mes",
    "Día actual de la semana",
    "Mes Actual"
  ];

  const isSystemOrCufValue = systemOptions.includes(variable) || cufs.some(c => c.key === variable);
  const selectValue = variable ? (isSystemOrCufValue ? variable : 'custom_input') : '';

  return (
    <div className="condition-rule-compact relative rounded-lg border border-gray-200 bg-white p-1.5">
      {(onDuplicate || onRemove) && (
        <div className="absolute -right-1 -top-2 z-10 flex items-center gap-1">
          {onDuplicate && (
            <button
              type="button"
              onClick={onDuplicate}
              className="flex h-5 w-5 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 shadow-sm transition-[background-color,color,transform] duration-150 hover:bg-amber-500 hover:text-white active:scale-95"
              title="Duplicar condición"
            >
              <Copy size={8} />
            </button>
          )}
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              className="flex h-5 w-5 items-center justify-center rounded-full border border-gray-200 bg-white text-[9px] font-extrabold text-gray-500 shadow-sm transition-[background-color,color,transform] duration-150 hover:bg-red-500 hover:text-white active:scale-95"
              title="Eliminar condición"
            >
              ✕
            </button>
          )}
        </div>
      )}
      <div className={`grid items-end gap-1.5 ${requiresValue ? 'grid-cols-[minmax(0,1.3fr)_minmax(0,.72fr)_minmax(0,1fr)]' : 'grid-cols-2'}`}>
      <div className="min-w-0">
        <label className="text-[9px] uppercase tracking-wider text-gray-400 font-semibold mb-1 block">Variable a validar</label>
        <select
          value={selectValue}
          onChange={(e) => {
            const val = e.target.value
            onChange({ variable: val === 'custom_input' ? '' : val })
          }}
          className="nodrag w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-amber-500/80 cursor-pointer mb-1.5"
        >
          <option className="bg-white" value="">-- Seleccionar Variable --</option>

          <optgroup className="bg-white" label="Idioma y CRM">
            <option value="Idioma">Idioma</option>
            <option value="Nombre Completo">Nombre Completo</option>
            <option value="País">País</option>
            <option value="Continente">Continente</option>
            <option value="Género">Género</option>
            <option value="Suscrito al bot">Suscrito al bot</option>
            <option value="Fecha de creación del contacto">Fecha de creación del contacto</option>
            <option value="Fecha de creación del contacto (hace minutos)">Fecha de creación del contacto (hace minutos)</option>
            <option value="Origen">Origen</option>
            <option value="Interactuado en las últimas 24h">Interactuado en las últimas 24h</option>
            <option value="Conversación transferida a humano">Conversación transferida a humano</option>
            <option value="Seguimiento">Seguimiento</option>
            <option value="Archivado">Archivado</option>
            <option value="Blocked">Blocked</option>
            <option value="Contacto Existente">Contacto Existente</option>
            <option value="Canal Actual">Canal Actual</option>
            <option value="Tiene oportunidad (Abierta, Ganada, Perdida)">Tiene oportunidad (Abierta, Ganada, Perdida)</option>
            <option value="Tiene oportunidad abierta">Tiene oportunidad abierta</option>
            <option value="Tiene oportunidad ganada">Tiene oportunidad ganada</option>
            <option value="Tiene oportunidad perdida">Tiene oportunidad perdida</option>
          </optgroup>

          <optgroup className="bg-white" label="Instagram">
            <option value="El mensaje es una respuesta a una historia de Instagram">El mensaje es una respuesta a una historia de Instagram</option>
            <option value="Sigue a la empresa en Instagram">Sigue a la empresa en Instagram</option>
            <option value="La empresa sigue al usuario en Instagram">La empresa sigue al usuario en Instagram</option>
            <option value="Cuenta Verificada en Instagram">Cuenta Verificada en Instagram</option>
            <option value="Número de Seguidores en Instagram">Número de Seguidores en Instagram</option>
          </optgroup>

          <optgroup className="bg-white" label="Analytics">
            <option value="Último enviado">Último enviado</option>
            <option value="Último entregado">Último entregado</option>
            <option value="Última Vez Visto">Última Vez Visto</option>
            <option value="Última visualización (hace unos minutos)">Última visualización (hace unos minutos)</option>
            <option value="Última interacción">Última interacción</option>
            <option value="Última interacción (hace unos minutos)">Última interacción (hace unos minutos)</option>
            <option value="Sin responder">Sin responder</option>
            <option value="No leído">No leído</option>
            <option value="Etiquetas">Etiquetas</option>
            <option value="Flujos de WhatsApp completados">Flujos de WhatsApp completados</option>
            <option value="Lista de Messenger">Lista de Messenger</option>
            <option value="Suscrito a la secuencia">Suscrito a la secuencia</option>
            <option value="Conversación asignada">Conversación asignada</option>
            <option value="Enlaces de punto de entrada">Enlaces de punto de entrada</option>
            <option value="Mensaje Enviado">Mensaje Enviado</option>
            <option value="Respuesta automatizada recibida">Respuesta automatizada recibida</option>
            <option value="Flujo enviado">Flujo enviado</option>
            <option value="Paso enviado">Paso enviado</option>
          </optgroup>

          <optgroup className="bg-white" label="Campos del sistema">
            <option value="Último mensaje de usuario">Último mensaje de usuario</option>
            <option value="Tipo de último mensaje">Tipo de último mensaje</option>
          </optgroup>

          <optgroup className="bg-white" label="Email">
            <option value="Dirección Email">Dirección Email</option>
            <option value="Correo electrónico Verificado">Correo electrónico Verificado</option>
            <option value="Opted in for Email">Opted in for Email</option>
            <option value="Correo electrónico Enviado">Correo electrónico Enviado</option>
            <option value="Correo electrónico Entregado">Correo electrónico Entregado</option>
            <option value="Correo electrónico Abierto">Correo electrónico Abierto</option>
            <option value="Correo electrónico Clickado">Correo electrónico Clickado</option>
          </optgroup>

          <optgroup className="bg-white" label="Date & Time">
            <option value="Está dentro del horario laboral">Está dentro del horario laboral</option>
            <option value="Fecha Actual">Fecha Actual</option>
            <option value="Hora Actual">Hora Actual</option>
            <option value="Día actual del mes">Día actual del mes</option>
            <option value="Día actual de la semana">Día actual de la semana</option>
            <option value="Mes Actual">Mes Actual</option>
          </optgroup>

          <optgroup className="bg-white" label="Variables Personalizadas (CUF)">
            {cufs.map(c => (
              <option key={c.key} value={c.key}>{c.key}</option>
            ))}
          </optgroup>

          <option className="bg-white font-semibold text-yellow-600" value="custom_input">-- Escribir nueva variable... --</option>
        </select>

        {!isSystemOrCufValue && (
          <input
            type="text"
            value={variable || ''}
            onChange={(e) => onChange({ variable: e.target.value })}
            placeholder="Ej: opcion_interes"
            className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 font-mono focus:outline-none focus:border-amber-500/80"
          />
        )}
      </div>
      <div>
        <label className="text-[9px] uppercase tracking-wider text-gray-400 font-semibold mb-1 block">Operador</label>
        <select
          value={condition || 'igual a'}
          onChange={(e) => onChange({ condition: e.target.value })}
          className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-amber-500/80 cursor-pointer"
        >
          <option className="bg-white" value="igual a">Es</option>
          <option className="bg-white" value="no es">No Es</option>
          <option className="bg-white" value="existe">Tiene algún valor</option>
          <option className="bg-white" value="no existe">No tiene ningún valor</option>
          <option className="bg-white" value="mayor que" disabled={!showNumericOps}>Mayor que</option>
          <option className="bg-white" value="menor que" disabled={!showNumericOps}>Menor Que</option>
          <option className="bg-white" value="mayor o igual a" disabled={!showNumericOps}>Mayor o Igual A</option>
          <option className="bg-white" value="menor o igual a" disabled={!showNumericOps}>Menor o Igual A</option>
          <option className="bg-white" value="contiene">Contiene</option>
          <option className="bg-white" value="no contiene">No contiene</option>
          <option className="bg-white" value="empieza por">Empieza Por</option>
          <option className="bg-white" value="termina en">Termina en</option>
          <option className="bg-white" value="en el intervalo" disabled={!showNumericOps}>En el Intervalo</option>
          <option className="bg-white" value="fuera del intervalo" disabled={!showNumericOps}>Fuera del intervalo</option>
        </select>
      </div>
      {requiresValue && (
        <div className="min-w-0">
          <label className="text-[9px] uppercase tracking-wider text-gray-400 font-semibold mb-1 block">Valor</label>

          {selectedVar === 'Etiquetas' && (
            <>
              <select
                value={selectTagValue}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'custom_value') {
                    setForceCustomTag(true);
                    onChange({ value: '' });
                  } else {
                    setForceCustomTag(false);
                    onChange({ value: val });
                  }
                }}
                className="nodrag w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-indigo-600 focus:outline-none focus:border-amber-500/80 cursor-pointer mb-1.5"
              >
                <option value="">-- Seleccionar Etiqueta --</option>
                {allTags.map(tag => (
                  <option key={tag} value={tag}>{tag}</option>
                ))}
                <option value="custom_value">-- Escribir etiqueta manual... --</option>
              </select>
              {(selectTagValue === 'custom_value' || isCustomTag) && (
                <input
                  type="text"
                  value={value || ''}
                  onChange={(e) => onChange({ value: e.target.value })}
                  placeholder="Nombre de la etiqueta..."
                  className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-amber-500/80 font-semibold"
                />
              )}
            </>
          )}

          {selectedVar === 'País' && (
            <select
              value={value || ''}
              onChange={(e) => onChange({ value: e.target.value })}
              className="nodrag w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-amber-500/80 cursor-pointer"
            >
              <option value="">-- Seleccionar País --</option>
              {['México', 'España', 'Colombia', 'Argentina', 'Chile', 'Perú', 'Ecuador', 'Venezuela', 'Estados Unidos'].map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          )}

          {selectedVar === 'Continente' && (
            <select
              value={value || ''}
              onChange={(e) => onChange({ value: e.target.value })}
              className="nodrag w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-amber-500/80 cursor-pointer"
            >
              <option value="">-- Seleccionar Continente --</option>
              {['América', 'Europa', 'Asia', 'África', 'Oceanía'].map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          )}

          {selectedVar === 'Idioma' && (
            <select
              value={value || ''}
              onChange={(e) => onChange({ value: e.target.value })}
              className="nodrag w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-amber-500/80 cursor-pointer"
            >
              <option value="">-- Seleccionar Idioma --</option>
              {['Spanish', 'English', 'Portuguese', 'French', 'German'].map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          )}

          {selectedVar === 'Género' && (
            <select
              value={value || ''}
              onChange={(e) => onChange({ value: e.target.value })}
              className="nodrag w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-amber-500/80 cursor-pointer"
            >
              <option value="">-- Seleccionar Género --</option>
              {['Masculino', 'Femenino', 'Otro'].map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          )}

          {(selectedVar === 'Canal Actual' || selectedVar === 'Origen') && (
            <select
              value={value || ''}
              onChange={(e) => onChange({ value: e.target.value })}
              className="nodrag w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-amber-500/80 cursor-pointer"
            >
              <option value="">-- Seleccionar Canal --</option>
              {['WhatsApp', 'Webchat', 'Instagram', 'Messenger'].map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          )}

          {selectedVar === 'Tipo de último mensaje' && (
            <select
              value={value || ''}
              onChange={(e) => onChange({ value: e.target.value })}
              className="nodrag w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-amber-500/80 cursor-pointer"
            >
              <option value="">-- Seleccionar Tipo --</option>
              {['Texto', 'Audio', 'Imagen', 'Vídeo', 'Archivo', 'Ubicación'].map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          )}

          {isBooleanVar && (
            <select
              value={value || ''}
              onChange={(e) => onChange({ value: e.target.value })}
              className="nodrag w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-amber-500/80 cursor-pointer"
            >
              <option value="">-- Seleccionar --</option>
              <option value="Sí">Sí</option>
              <option value="No">No</option>
            </select>
          )}

          {isDateVar && (
            <div className="space-y-1">
              <input
                type="date"
                value={value || ''}
                onChange={(e) => onChange({ value: e.target.value })}
                className="nodrag w-full bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-amber-500/80"
              />
              <span className="text-[8px] text-gray-400 block mt-0.5">Formato requerido: YYYY-MM-DD</span>
            </div>
          )}

          {isTimeVar && (
            <div className="space-y-1">
              <input
                type="time"
                value={value || ''}
                onChange={(e) => onChange({ value: e.target.value })}
                className="nodrag w-full bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-amber-500/80"
              />
              <span className="text-[8px] text-gray-400 block mt-0.5">Formato requerido: HH:MM (24h)</span>
            </div>
          )}

          {isNumberVar && (
            <input
              type="number"
              value={value || ''}
              onChange={(e) => onChange({ value: e.target.value })}
              placeholder="Ej: 10"
              className="nodrag w-full bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-amber-500/80"
            />
          )}

          {!['Etiquetas', 'País', 'Continente', 'Idioma', 'Género', 'Canal Actual', 'Origen', 'Tipo de último mensaje'].includes(selectedVar) && !isBooleanVar && !isDateVar && !isTimeVar && !isNumberVar && (
            <input
              type="text"
              value={value || ''}
              onChange={(e) => onChange({ value: e.target.value })}
              placeholder="Ej: Ventas"
              className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-amber-500/80"
            />
          )}
        </div>
      )}
      </div>
    </div>
  )
}

export function ConditionNode({ id, data }: { id: string; data: any }) {
  const updateNodeData = useChatbotStore((state) => state.updateNodeData)
  const cufsRaw = useChatbotStore((state) => state.cufs) || []
  const contacts = useChatbotStore((state) => state.contacts) || []
  const activeBotId = useChatbotStore((state) => state.activeBotId)
  const cufs = cufsRaw.filter(c => !c.bot_id || c.bot_id === activeBotId)
  const nodes = useChatbotStore((state) => state.nodes) || []

  const contactTags = contacts.filter(c => !c.bot_id || c.bot_id === activeBotId).flatMap(c => c.tags || [])
  const actionTags: string[] = []
  nodes.forEach(n => {
    if (n.type === 'actionsNode' && n.data?.actions) {
      n.data.actions.forEach((act: any) => {
        if ((act.type === 'addTag' || act.type === 'removeTag') && act.value) {
          actionTags.push(act.value)
        }
      })
    }
    if (n.type === 'conditionNode') {
      getConditionBranches(n.data).forEach(b => {
        b.conditions.forEach(c => {
          if (c.variable === 'Etiquetas' && c.value) actionTags.push(c.value)
        })
      })
    }
  })
  const allTags = Array.from(new Set([...contactTags, ...actionTags])).filter(Boolean)

  const branches = getConditionBranches(data)

  const saveBranches = (updated: typeof branches) => updateNodeData(id, { branches: updated })

  const updateConditionInBranch = (branchId: string, condId: string, patch: Record<string, any>) => {
    saveBranches(branches.map(b => b.id !== branchId ? b : {
      ...b,
      conditions: b.conditions.map(c => c.id === condId ? { ...c, ...patch } : c)
    }))
  }

  const addConditionToBranch = (branchId: string) => {
    saveBranches(branches.map(b => b.id !== branchId ? b : {
      ...b,
      conditions: [...b.conditions, { id: `cond_${Date.now()}`, variable: '', condition: 'igual a', value: '' }]
    }))
  }

  const removeConditionFromBranch = (branchId: string, condId: string) => {
    saveBranches(branches.map(b => b.id !== branchId ? b : { ...b, conditions: b.conditions.filter(c => c.id !== condId) }))
  }

  const setBranchLogic = (branchId: string, logic: 'AND' | 'OR') => {
    saveBranches(branches.map(b => b.id !== branchId ? b : { ...b, logic }))
  }

  const addBranch = () => {
    saveBranches([...branches, { id: `branch_${Date.now()}`, logic: 'AND', conditions: [{ id: `cond_${Date.now()}`, variable: '', condition: 'igual a', value: '' }] }])
  }

  const removeBranch = (branchId: string) => {
    if (branches.length <= 1) return
    saveBranches(branches.filter(b => b.id !== branchId))
  }

  const duplicateBranch = (branchId: string) => {
    const idx = branches.findIndex(b => b.id === branchId)
    if (idx === -1) return
    const original = branches[idx]
    const cloned = {
      ...original,
      id: `branch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      conditions: original.conditions.map((c, i) => ({ ...c, id: `cond_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}` }))
    }
    saveBranches([...branches.slice(0, idx + 1), cloned, ...branches.slice(idx + 1)])
  }

  const duplicateConditionInBranch = (branchId: string, condId: string) => {
    saveBranches(branches.map(b => {
      if (b.id !== branchId) return b
      const idx = b.conditions.findIndex(c => c.id === condId)
      if (idx === -1) return b
      const clonedCond = { ...b.conditions[idx], id: `cond_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` }
      return { ...b, conditions: [...b.conditions.slice(0, idx + 1), clonedCond, ...b.conditions.slice(idx + 1)] }
    }))
  }

  return (
    <NodeWrapper id={id} data={data} title="Condición" icon={GitFork} colorClass="text-yellow-600 bg-yellow-50/50 border-yellow-100" borderClass="border-yellow-100">
      <Handle type="target" position={Position.Top} className={TARGET_HANDLE_CLASS} />

      <div className="nodrag space-y-2">
        {branches.map((branch, bIndex) => (

          <div key={branch.id} className="relative space-y-1.5 rounded-lg border border-amber-100 bg-amber-50/40 p-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1 text-[8px] font-semibold text-gray-500">
                <span className="shrink-0 uppercase tracking-wide text-amber-700">Rama {bIndex + 1}</span>
                <span className="text-gray-300">·</span>
                {branch.conditions.length > 1 ? (
                  <>
                    <span>Cumple</span>
                    <select
                      value={branch.logic || 'AND'}
                      onChange={(e) => setBranchLogic(branch.id, e.target.value as 'AND' | 'OR')}
                      className="nodrag cursor-pointer border-none bg-transparent p-0 text-[8px] font-bold text-amber-700 underline"
                    >
                      <option value="AND">todas</option>
                      <option value="OR">alguna</option>
                    </select>
                    <span>las reglas</span>
                  </>
                ) : (
                  <span className="truncate">Cumple esta regla</span>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => duplicateBranch(branch.id)}
                  className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-gray-500 shadow-sm transition-[background-color,color,transform] duration-150 hover:bg-amber-500 hover:text-white active:scale-95"
                  title="Duplicar esta condición"
                >
                  <Copy size={9} />
                </button>
                {branches.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeBranch(branch.id)}
                    className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-gray-500 shadow-sm transition-[background-color,color,transform] duration-150 hover:bg-red-500 hover:text-white active:scale-95"
                    title="Eliminar esta condición"
                  >
                    <Trash2 size={9} />
                  </button>
                )}
              </div>
            </div>

            {branch.conditions.map((cond, cIndex) => (
              <ConditionRuleEditor
                key={cond.id}
                variable={cond.variable}
                condition={cond.condition}
                value={cond.value}
                cufs={cufs}
                allTags={allTags}
                onChange={(patch) => updateConditionInBranch(branch.id, cond.id, patch)}
                onRemove={branch.conditions.length > 1 ? () => removeConditionFromBranch(branch.id, cond.id) : undefined}
                onDuplicate={() => duplicateConditionInBranch(branch.id, cond.id)}
              />
            ))}

            <button
              type="button"
              onClick={() => addConditionToBranch(branch.id)}
              className="flex w-full items-center justify-center gap-1 rounded-md border border-dashed border-amber-200 bg-white py-1 text-[8px] font-bold uppercase tracking-tight text-amber-700 transition-[background-color,transform] duration-150 hover:bg-amber-50 active:scale-[0.98]"
            >
              <Plus size={10} />
              Añadir regla
            </button>

            <Handle
              type="source"
              position={Position.Right}
              id={branch.id}
              className="!w-3 !h-3 !bg-emerald-500 !border-2 !border-[#12121a]"
              title={branches.length > 1 ? `Rama ${bIndex + 1}` : 'Sí'}
            />
          </div>
        ))}

        <button
          type="button"
          onClick={addBranch}
          className="flex w-full items-center justify-center gap-1 rounded-md border border-dashed border-gray-300 bg-gray-50 py-1 text-[8px] font-bold uppercase tracking-tight text-gray-500 transition-[background-color,transform] duration-150 hover:bg-gray-100 active:scale-[0.98]"
        >
          <Plus size={11} />
          Añadir otra rama
        </button>

        <div className="relative rounded-lg border border-red-100 bg-red-50/50 px-2 py-1.5">
          <p className="pr-3 text-[9px] font-semibold leading-snug text-gray-700">
            El usuario no cumple ninguna de estas condiciones
          </p>
          <Handle
            type="source"
            position={Position.Right}
            id="false"
            className="!w-3 !h-3 !bg-red-500 !border-2 !border-[#12121a]"
            title="No cumple ninguna"
          />
        </div>
      </div>
    </NodeWrapper>
  )
}

export function AiNode({ id, data }: { id: string; data: any }) {
  const updateNodeData = useChatbotStore((state) => state.updateNodeData)

  return (
    <NodeWrapper id={id} data={data} title="Respuesta con IA" icon={Sparkles} colorClass="text-pink-400 bg-pink-500/10 border-pink-500/20" borderClass="border-pink-500/20">
      <Handle type="target" position={Position.Top} className={TARGET_HANDLE_CLASS} />

      <div className="nodrag">
        <label className="text-[9px] uppercase tracking-wider text-gray-400 font-semibold mb-1 block">Instrucciones / Prompt del Agente</label>
        <textarea
          rows={3}
          value={data.prompt || ''}
          onChange={(e) => updateNodeData(id, { prompt: e.target.value })}
          placeholder="Ej: Responde amablemente sobre planes..."
          className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded-lg p-2 text-xs text-gray-800 focus:outline-none focus:border-pink-500/80 resize-none font-mono text-[10px]"
        />
      </div>

      <Handle type="source" position={Position.Bottom} className="w-3 h-3 bg-pink-500 border-2 border-[#12121a]" />
    </NodeWrapper>
  )
}

function CufAutocompleteTextarea({ value, onChange, cufs, calendars, mediaFolders, mediaImages, triggers, placeholder, rows = 2, className }: {
  value: string
  onChange: (next: string) => void
  cufs: { key: string; description?: string }[]

  calendars?: { id: string; name: string }[]

  mediaFolders?: { id: string; name: string }[]
  mediaImages?: { id: string; name: string }[]

  triggers?: { id: string; name: string }[]
  placeholder?: string
  rows?: number
  className?: string
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [suggestionMode, setSuggestionMode] = useState<'cuf' | 'calendar' | 'mediaFolder' | 'mediaImage' | 'trigger' | null>(null)
  const [filterText, setFilterText] = useState('')
  const [triggerIndex, setTriggerIndex] = useState(-1)

  const [isFullscreen, setIsFullscreen] = useState(false)
  useEffect(() => {
    if (isFullscreen) textareaRef.current?.focus()
  }, [isFullscreen])

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value
    const cursor = e.target.selectionStart
    onChange(val)

    const lastBraceIndex = val.lastIndexOf('{', cursor - 1)
    const braceOpen = lastBraceIndex !== -1 && !val.substring(lastBraceIndex, cursor).includes('}')

    const lastTripleIndex = triggers ? val.lastIndexOf('[[[', cursor - 1) : -1
    const tripleOpen = lastTripleIndex !== -1 && !val.substring(lastTripleIndex + 3, cursor).includes(']')
    const lastBracketIndex = calendars ? val.lastIndexOf('[', cursor - 1) : -1
    const bracketOpen = !tripleOpen && lastBracketIndex !== -1 && !val.substring(lastBracketIndex, cursor).includes(']')

    const lastFolderIndex = mediaFolders ? val.lastIndexOf('*+', cursor - 1) : -1
    const folderOpen = lastFolderIndex !== -1 && !/\*\+|\+\*/.test(val.substring(lastFolderIndex + 2, cursor)) && !val.substring(lastFolderIndex + 2, cursor).includes('\n')
    const lastImageIndex = mediaImages ? val.lastIndexOf('**', cursor - 1) : -1
    const imageOpen = lastImageIndex !== -1 && !val.substring(lastImageIndex + 2, cursor).includes('**') && !val.substring(lastImageIndex + 2, cursor).includes('\n')

    const candidates: { mode: 'cuf' | 'calendar' | 'mediaFolder' | 'mediaImage' | 'trigger'; idx: number; len: number }[] = []
    if (braceOpen) candidates.push({ mode: 'cuf', idx: lastBraceIndex, len: 1 })
    if (tripleOpen) candidates.push({ mode: 'trigger', idx: lastTripleIndex, len: 3 })
    if (bracketOpen) candidates.push({ mode: 'calendar', idx: lastBracketIndex, len: 1 })
    if (folderOpen) candidates.push({ mode: 'mediaFolder', idx: lastFolderIndex, len: 2 })
    if (imageOpen) candidates.push({ mode: 'mediaImage', idx: lastImageIndex, len: 2 })
    candidates.sort((a, b) => b.idx - a.idx)
    const winner = candidates[0]

    if (winner) {
      setSuggestionMode(winner.mode)
      setFilterText(val.substring(winner.idx + winner.len, cursor))
      setTriggerIndex(winner.idx)
    } else {
      setSuggestionMode(null)
    }
  }

  const insertCuf = (cufKey: string) => {
    if (!textareaRef.current) return
    const cursor = textareaRef.current.selectionStart

    const scrollTop = textareaRef.current.scrollTop
    const beforeTrigger = value.substring(0, triggerIndex)
    const afterCursor = value.substring(cursor)
    const newVal = `${beforeTrigger}{{${cufKey}}}${afterCursor}`
    onChange(newVal)
    setSuggestionMode(null)
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus()
        const newCursorPos = beforeTrigger.length + cufKey.length + 4
        textareaRef.current.setSelectionRange(newCursorPos, newCursorPos)
        textareaRef.current.scrollTop = scrollTop
      }
    }, 50)
  }

  const insertCalendar = (name: string) => {
    if (!textareaRef.current) return
    const cursor = textareaRef.current.selectionStart
    const scrollTop = textareaRef.current.scrollTop
    const beforeTrigger = value.substring(0, triggerIndex)
    const afterCursor = value.substring(cursor)
    const newVal = `${beforeTrigger}[${name}]${afterCursor}`
    onChange(newVal)
    setSuggestionMode(null)
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus()
        const newCursorPos = beforeTrigger.length + name.length + 2
        textareaRef.current.setSelectionRange(newCursorPos, newCursorPos)
        textareaRef.current.scrollTop = scrollTop
      }
    }, 50)
  }

  const insertTrigger = (name: string) => {
    if (!textareaRef.current) return
    const cursor = textareaRef.current.selectionStart
    const scrollTop = textareaRef.current.scrollTop
    const beforeTrigger = value.substring(0, triggerIndex)
    const afterCursor = value.substring(cursor)
    const newVal = `${beforeTrigger}[[[${name}]]]${afterCursor}`
    onChange(newVal)
    setSuggestionMode(null)
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus()
        const newCursorPos = beforeTrigger.length + name.length + 6
        textareaRef.current.setSelectionRange(newCursorPos, newCursorPos)
        textareaRef.current.scrollTop = scrollTop
      }
    }, 50)
  }

  const insertMediaMarker = (name: string, wrapper: '*+' | '**') => {
    if (!textareaRef.current) return
    const cursor = textareaRef.current.selectionStart
    const scrollTop = textareaRef.current.scrollTop
    const beforeTrigger = value.substring(0, triggerIndex)
    const afterCursor = value.substring(cursor)
    const newVal = `${beforeTrigger}${wrapper}${name}${wrapper}${afterCursor}`
    onChange(newVal)
    setSuggestionMode(null)
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus()
        const newCursorPos = beforeTrigger.length + name.length + wrapper.length * 2
        textareaRef.current.setSelectionRange(newCursorPos, newCursorPos)
        textareaRef.current.scrollTop = scrollTop
      }
    }, 50)
  }

  const allSuggestions = [{ key: 'Ultimo_mensaje', description: 'Último mensaje recibido del usuario' }, ...cufs]
  const filteredCufSuggestions = allSuggestions.filter(c => c.key.toLowerCase().includes(filterText.toLowerCase()))
  const filteredCalendarSuggestions = (calendars || []).filter(c => c.name.toLowerCase().includes(filterText.toLowerCase()))
  const filteredTriggerSuggestions = (triggers || []).filter(t => t.name.toLowerCase().includes(filterText.toLowerCase()))
  const filteredMediaFolderSuggestions = (mediaFolders || []).filter(f => f.name.toLowerCase().includes(filterText.toLowerCase()))
  const filteredMediaImageSuggestions = (mediaImages || []).filter(m => m.name.toLowerCase().includes(filterText.toLowerCase()))

  return (
    <div className={isFullscreen ? "fixed inset-0 z-[10050] bg-black/50 flex items-center justify-center p-3 sm:p-6" : "nodrag relative"}>
      <div className={isFullscreen ? "nodrag relative w-full h-full sm:h-[85vh] sm:max-w-3xl bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden" : "nodrag relative"}>
        {isFullscreen && (
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-150 shrink-0">
            <p className="text-xs font-bold text-gray-700">Editando prompt — pantalla completa</p>
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className="nodrag flex items-center gap-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-[11px] font-bold px-3 py-1.5 rounded-lg transition-colors"
            >
              <Minimize2 size={12} /> Listo
            </button>
          </div>
        )}
        <textarea
          ref={textareaRef}
          rows={isFullscreen ? undefined : rows}
          value={value}
          onChange={handleChange}
          placeholder={placeholder}
          className={
            isFullscreen
              ? "nodrag w-full flex-1 min-h-0 p-4 text-xs text-gray-800 focus:outline-none resize-none font-mono leading-relaxed"
              : (className || "nodrag w-full bg-gray-100/50 border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-800 focus:outline-none resize-none font-mono")
          }
        />
        {!isFullscreen && (
          <button
            type="button"
            onClick={() => setIsFullscreen(true)}
            title="Expandir a pantalla completa"
            className="nodrag absolute top-1.5 right-1.5 bg-white/90 hover:bg-white border border-gray-200 text-gray-500 hover:text-gray-800 rounded-md p-1 shadow-sm transition-colors"
          >
            <Maximize2 size={11} />
          </button>
        )}
      {suggestionMode === 'cuf' && (
        <div className="absolute left-0 right-0 bg-white border border-gray-200 rounded-xl shadow-2xl p-2 z-[999] max-h-40 overflow-y-auto mt-1 select-none">
          <p className="text-[9px] uppercase font-bold text-gray-400 px-2 py-1 mb-1 border-b border-gray-150">Insertar Variable (CUF)</p>
          {filteredCufSuggestions.length === 0 ? (
            <p className="text-[10px] text-gray-300 italic px-2 py-1">No se encontraron variables.</p>
          ) : (
            filteredCufSuggestions.map(c => (
              <button
                key={c.key}
                type="button"
                onClick={() => insertCuf(c.key)}
                className="nodrag w-full text-left px-2 py-1.5 hover:bg-gray-100 rounded-lg text-[10px] font-semibold text-indigo-600 font-mono flex items-center justify-between transition-colors"
              >
                <span>{`{{${c.key}}}`}</span>
                <span className="text-[8px] text-gray-400 font-sans font-normal max-w-[120px] truncate" title={c.description}>
                  {c.description || 'Variable'}
                </span>
              </button>
            ))
          )}
        </div>
      )}
      {suggestionMode === 'calendar' && (
        <div className="absolute left-0 right-0 bg-white border border-gray-200 rounded-xl shadow-2xl p-2 z-[999] max-h-40 overflow-y-auto mt-1 select-none">
          <p className="text-[9px] uppercase font-bold text-gray-400 px-2 py-1 mb-1 border-b border-gray-150">Insertar Calendario Inteligente</p>
          {filteredCalendarSuggestions.length === 0 ? (
            <p className="text-[10px] text-gray-300 italic px-2 py-1">No hay calendarios inteligentes configurados.</p>
          ) : (
            filteredCalendarSuggestions.map(c => (
              <button
                key={c.id}
                type="button"
                onClick={() => insertCalendar(c.name)}
                className="nodrag w-full text-left px-2 py-1.5 hover:bg-gray-100 rounded-lg text-[10px] font-semibold text-amber-600 font-mono transition-colors"
              >
                {`[${c.name}]`}
              </button>
            ))
          )}
        </div>
      )}
      {suggestionMode === 'trigger' && (
        <div className="absolute left-0 right-0 bg-white border border-gray-200 rounded-xl shadow-2xl p-2 z-[999] max-h-40 overflow-y-auto mt-1 select-none">
          <p className="text-[9px] uppercase font-bold text-gray-400 px-2 py-1 mb-1 border-b border-gray-150">Mencionar Disparador de IA</p>
          {filteredTriggerSuggestions.length === 0 ? (
            <p className="text-[10px] text-gray-300 italic px-2 py-1">No hay disparadores de IA configurados.</p>
          ) : (
            filteredTriggerSuggestions.map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => insertTrigger(t.name)}
                className="nodrag w-full text-left px-2 py-1.5 hover:bg-gray-100 rounded-lg text-[10px] font-semibold text-fuchsia-600 font-mono transition-colors"
              >
                {`[[[${t.name}]]]`}
              </button>
            ))
          )}
        </div>
      )}
      {suggestionMode === 'mediaFolder' && (
        <div className="absolute left-0 right-0 bg-white border border-gray-200 rounded-xl shadow-2xl p-2 z-[999] max-h-40 overflow-y-auto mt-1 select-none">
          <p className="text-[9px] uppercase font-bold text-gray-400 px-2 py-1 mb-1 border-b border-gray-150">Insertar carpeta de Medios (manda todas sus imágenes)</p>
          {filteredMediaFolderSuggestions.length === 0 ? (
            <p className="text-[10px] text-gray-300 italic px-2 py-1">No hay carpetas en Medios.</p>
          ) : (
            filteredMediaFolderSuggestions.map(f => (
              <button
                key={f.id}
                type="button"
                onClick={() => insertMediaMarker(f.name, '*+')}
                className="nodrag w-full text-left px-2 py-1.5 hover:bg-gray-100 rounded-lg text-[10px] font-semibold text-emerald-600 font-mono transition-colors"
              >
                {`*+${f.name}*+`}
              </button>
            ))
          )}
        </div>
      )}
      {suggestionMode === 'mediaImage' && (
        <div className="absolute left-0 right-0 bg-white border border-gray-200 rounded-xl shadow-2xl p-2 z-[999] max-h-40 overflow-y-auto mt-1 select-none">
          <p className="text-[9px] uppercase font-bold text-gray-400 px-2 py-1 mb-1 border-b border-gray-150">Insertar imagen específica de Medios</p>
          {filteredMediaImageSuggestions.length === 0 ? (
            <p className="text-[10px] text-gray-300 italic px-2 py-1">No hay imágenes en Medios.</p>
          ) : (
            filteredMediaImageSuggestions.map(m => (
              <button
                key={m.id}
                type="button"
                onClick={() => insertMediaMarker(m.name, '**')}
                className="nodrag w-full text-left px-2 py-1.5 hover:bg-gray-100 rounded-lg text-[10px] font-semibold text-pink-600 font-mono transition-colors"
              >
                {`**${m.name}**`}
              </button>
            ))
          )}
        </div>
      )}
      </div>
    </div>
  )
}

function NotifyAdminsPicker({ selected, options, onChange }: {
  selected: string[]
  options: { id: string; name: string }[]
  onChange: (next: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const [customInput, setCustomInput] = useState('')

  const removeAt = (index: number) => {
    onChange(selected.filter((_, i) => i !== index))
  }
  const addValue = (val: string) => {
    const clean = val.trim()
    if (!clean || selected.includes(clean)) return
    onChange([...selected, clean])
  }

  const availableOptions = options.filter(o => !selected.includes(o.name))

  return (
    <div className="relative">
      <div
        onClick={() => setOpen(v => !v)}
        className="nodrag min-h-[30px] w-full bg-gray-100/50 border border-gray-200 rounded-lg px-2 py-1 flex flex-wrap gap-1 items-center cursor-pointer"
      >
        {selected.length === 0 && (
          <span className="text-[10px] text-gray-400">-- Seleccionar administradores --</span>
        )}
        {selected.map((name, idx) => (
          <span key={`${name}-${idx}`} className="inline-flex items-center gap-1 bg-white border border-gray-200 rounded px-1.5 py-0.5 text-[9px] font-semibold text-gray-700">
            {name}
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); removeAt(idx) }}
              className="text-gray-400 hover:text-red-500 font-bold"
            >
              ✕
            </button>
          </span>
        ))}
        <ChevronDown size={11} className={`ml-auto text-gray-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </div>

      {open && (
        <div className="nodrag absolute left-0 right-0 top-full mt-1 bg-white border border-gray-200 rounded-xl shadow-2xl p-1.5 z-[999] max-h-48 overflow-y-auto select-none">
          {availableOptions.length === 0 && (
            <p className="text-[9px] text-gray-300 italic px-2 py-1">No hay más administradores para añadir.</p>
          )}
          {availableOptions.map(o => (
            <button
              key={o.id}
              type="button"
              onClick={() => addValue(o.name)}
              className="w-full text-left px-2 py-1.5 hover:bg-gray-100 rounded-lg text-[10px] font-semibold text-gray-700 transition-colors"
            >
              {o.name}
            </button>
          ))}
          <div className="flex items-center gap-1 mt-1 pt-1 border-t border-gray-100">
            <input
              type="text"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); addValue(customInput); setCustomInput('') }
              }}
              placeholder="Otro (nombre o teléfono)..."
              className="flex-1 min-w-0 border border-gray-200 rounded-lg px-2 py-1 text-[10px] text-gray-800 focus:outline-none focus:border-amber-500/80"
            />
            <button
              type="button"
              onClick={() => { addValue(customInput); setCustomInput('') }}
              className="shrink-0 w-6 h-6 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center"
            >
              <Plus size={11} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export function ActionsNode({ id, data }: { id: string; data: any }) {
  const updateNodeData = useChatbotStore((state) => state.updateNodeData)
  const cufsRaw = useChatbotStore((state) => state.cufs) || []
  const aiTriggersRaw = useChatbotStore((state) => state.aiTriggers) || []
  const mediaItemsRaw = useChatbotStore((state) => state.mediaItems) || []
  const mediaFoldersRaw = useChatbotStore((state) => state.mediaFolders) || []
  const contacts = useChatbotStore((state) => state.contacts) || []
  const nodes = useChatbotStore((state) => state.nodes) || []
  const bots = useChatbotStore((state) => state.bots) || []
  const activeBotId = useChatbotStore((state) => state.activeBotId)
  const flows = useChatbotStore((state) => state.flows) || {}
  const activeFlowId = useChatbotStore((state) => state.activeFlowId)
  const otherFlows = Object.values(flows).filter((f: any) => f.id !== activeFlowId && f.bot_id === activeBotId)
  const cufs = cufsRaw.filter(c => !c.bot_id || c.bot_id === activeBotId)
  const aiTriggers = aiTriggersRaw.filter(t => t.bot_id === activeBotId)
  const updateBotSettings = useChatbotStore((state) => state.updateBotSettings)
  const sequences = useChatbotStore((state) => state.sequences) || []
  const loadSequences = useChatbotStore((state) => state.loadSequences)
  const activeBot = bots.find(b => b.id === activeBotId) || bots.find(b => b.status === 'active') || bots[0]
  const googleSheetsList = activeBot?.settings?.googleSheetsList || []

  const availableAIProviders = getAvailableProviders(activeBot?.settings)

  const smartCalendars = (activeBot?.settings?.bookingEventTypes || [])
    .filter((e: any) => e?.ai?.enabled === true && e.active !== false)
    .map((e: any) => ({ id: e.id, name: e.name }))

  const smartImagesEnabled = activeBot?.settings?.aiTools?.smartImages === true
  const smartMediaFolders = smartImagesEnabled
    ? mediaFoldersRaw.filter((f: any) => f.bot_id === activeBotId).map((f: any) => ({ id: f.id, name: f.name }))
    : []
  const smartMediaImages = smartImagesEnabled
    ? mediaItemsRaw.filter((m: any) => m.bot_id === activeBotId).map((m: any) => ({ id: m.id, name: m.name }))
    : []
  const [forceCustomActions, setForceCustomActions] = useState<Record<string, boolean>>({})
  const [googleCalendarConnections, setGoogleCalendarConnections] = useState<any[]>([])

  useEffect(() => {
    if (!activeBot) return
    fetch(`/api/google-calendar/connections?botId=${activeBot.id}`)
      .then(res => res.json())
      .then(data => setGoogleCalendarConnections(data.connections || []))
      .catch(() => {})
  }, [activeBot?.id])

  useEffect(() => {
    if (!activeBot) return
    loadSequences(activeBot.id)
  }, [activeBot?.id])

  const contactTags = contacts.filter(c => !c.bot_id || c.bot_id === activeBotId).flatMap(c => c.tags || [])
  const actionTags: string[] = []
  nodes.forEach(n => {
    if (n.type === 'actionsNode' && n.data?.actions) {
      n.data.actions.forEach((act: any) => {
        if ((act.type === 'addTag' || act.type === 'removeTag') && act.value) {
          actionTags.push(act.value)
        }
      })
    }
    if (n.type === 'conditionNode') {
      getConditionBranches(n.data).forEach(b => {
        b.conditions.forEach(c => {
          if (c.variable === 'Etiquetas' && c.value) actionTags.push(c.value)
        })
      })
    }
  })
  const allTags = Array.from(new Set([...contactTags, ...actionTags])).filter(Boolean)
  const [showAddMenu, setShowAddMenu] = useState(false)
  const [hoveredCategory, setHoveredCategory] = useState<string | null>(null)

  const [editingAction, setEditingAction] = useState<any | null>(null)

  const [modalMode, setModalMode] = useState('Generar texto')
  const [modalProvider, setModalProvider] = useState<string>('')
  const [modalModel, setModalModel] = useState('')
  const [modalPrompt, setModalPrompt] = useState('')

  const [modalPromptBlocks, setModalPromptBlocks] = useState<{ id: string; title: string; description: string; content: string; alwaysInclude?: boolean; keywords?: string }[]>([])
  const [modalShowBlockEditor, setModalShowBlockEditor] = useState<string | null>(null)
  const [modalUserMessage, setModalUserMessage] = useState('{{last_input}}')
  const [modalCufKey, setModalCufKey] = useState('')
  const [modalAiTools, setModalAiTools] = useState<string[]>([])
  const [modalUsePrestashop, setModalUsePrestashop] = useState(false)
  const [modalUseSkydropxQuote, setModalUseSkydropxQuote] = useState(false)
  const [modalUseSkydropxTrack, setModalUseSkydropxTrack] = useState(false)
  const [modalRememberConv, setModalRememberConv] = useState('Sí')
  const [modalTemp, setModalTemp] = useState(0.5)
  const [modalMaxTok, setModalMaxTok] = useState(1000)
  const [modalImageCufKey, setModalImageCufKey] = useState('')
  const [modalInputType, setModalInputType] = useState('Texto')
  const [modalExtractFields, setModalExtractFields] = useState<{ id: string; label: string; cufKey: string }[]>([])
  const [modalQuality, setModalQuality] = useState('Automático')
  const [modalImageSize, setModalImageSize] = useState('Automático')

  const [modalUseAgentRouting, setModalUseAgentRouting] = useState(false)

  const [editingCufAction, setEditingCufAction] = useState<any | null>(null)
  const [cufModalKey, setCufModalKey] = useState('')
  const [cufModalOp, setCufModalOp] = useState('Asignar A')
  const [cufModalVal, setCufModalVal] = useState('{{last_input}}')

  const openCufEditModal = (act: any) => {
    setEditingCufAction(act)
    setCufModalKey(act.key || '')
    setCufModalOp(act.operation || 'Asignar A')
    setCufModalVal(act.value || '{{last_input}}')
  }

  const [editingSheetsAction, setEditingSheetsAction] = useState<any | null>(null)
  const [sheetsModalAction, setSheetsModalAction] = useState('Enviar datos')
  const [sheetsModalSheetId, setSheetsModalSheetId] = useState('')
  const [sheetsModalTabName, setSheetsModalTabName] = useState('')
  const [showBuilderAddSheetModal, setShowBuilderAddSheetModal] = useState(false)
  const [builderNewSheetName, setBuilderNewSheetName] = useState('')
  const [builderNewSheetUrl, setBuilderNewSheetUrl] = useState('')

  const [sheetColumns, setSheetColumns] = useState<string[]>([])
  const [sheetColumnsLoading, setSheetColumnsLoading] = useState(false)
  const [sheetColumnsError, setSheetColumnsError] = useState('')

  const [sheetTabs, setSheetTabs] = useState<string[]>([])
  const [sheetTabsLoading, setSheetTabsLoading] = useState(false)

  const [colMapping, setColMapping] = useState<Record<string, string>>({})

  const [lookupFilters, setLookupFilters] = useState<{col: string, op: string, val: string}[]>([])

  const [sheetsModalMaxRows, setSheetsModalMaxRows] = useState('')
  const [sheetsModalSaveField, setSheetsModalSaveField] = useState('')

  const [galleryImageUrl, setGalleryImageUrl] = useState('')
  const [galleryCardUrl, setGalleryCardUrl] = useState('')
  const [galleryButtons, setGalleryButtons] = useState<{label: string, url: string}[]>([])

  const fetchSheetTabs = async (sheetId: string, existingTabName?: string) => {
    const sheet = googleSheetsList.find((s: any) => s.id === sheetId)
    if (!sheet) return
    setSheetTabsLoading(true)
    setSheetColumnsLoading(true)
    setSheetTabs([])
    setSheetColumnsError('')
    try {
      const params = new URLSearchParams({ sheetUrl: sheet.url, sheetName: existingTabName || '' })
      if (activeBotId) params.set('botId', activeBotId)
      const res = await fetch(`/api/google-sheets/inspect?${params.toString()}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo leer la hoja.')
      setSheetTabs(data.tabs || [])
      setSheetsModalTabName(data.resolvedTab || '')
      if (data.headers?.length) {
        setSheetColumns(data.headers)
        setColMapping((prev: Record<string, string>) => {
          const map: Record<string, string> = {}
          data.headers.forEach((h: string) => { map[h] = prev[h] || '' })
          return map
        })
      } else {
        setSheetColumnsError('No se encontraron columnas en esta pestaña.')
      }
    } catch (e: any) {
      setSheetColumnsError(e.message || 'Error al leer la hoja. Verifica que esté compartida con acceso de lectura.')
    }
    setSheetTabsLoading(false)
    setSheetColumnsLoading(false)
  }

  const fetchSheetColumns = async (sheetId: string, tabName: string) => {
    if (!sheetId) return
    const sheet = googleSheetsList.find((s: any) => s.id === sheetId)
    if (!sheet) return
    setSheetColumnsLoading(true)
    setSheetColumnsError('')
    setSheetColumns([])
    try {
      const params = new URLSearchParams({ sheetUrl: sheet.url, sheetName: tabName || '' })
      if (activeBotId) params.set('botId', activeBotId)
      const res = await fetch(`/api/google-sheets/inspect?${params.toString()}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo leer la hoja.')
      if (data.tabs?.length) setSheetTabs(data.tabs)

      const headers: string[] = data.headers || []
      if (headers.length) {
        setSheetColumns(headers)
        setColMapping(prev => {
          const map: Record<string, string> = {}
          headers.forEach((h: string) => { map[h] = prev[h] || '' })
          return map
        })
      } else {
        setSheetColumnsError('No se encontraron columnas en esta pestaña.')
      }
    } catch (e: any) {
      setSheetColumnsError(e.message || 'Error al leer la hoja. Verifica que esté compartida con acceso de lectura.')
    }
    setSheetColumnsLoading(false)
  }

  const openSheetsEditModal = (act: any) => {
    setEditingSheetsAction(act)
    setSheetsModalAction(act.value || 'Enviar datos')
    setSheetsModalSheetId(act.sheetId || '')
    setSheetsModalTabName(act.sheetName || '')
    setSheetColumns(act.sheetColumns || [])
    setSheetTabs([])
    setColMapping(act.colMapping || {})
    setLookupFilters(act.lookupFilters || [])
    setSheetsModalMaxRows(act.maxRows || '')
    setSheetsModalSaveField(act.saveField || '')
    setGalleryImageUrl(act.galleryImageUrl || '')
    setGalleryCardUrl(act.galleryCardUrl || '')
    setGalleryButtons(act.galleryButtons || [])
    setSheetColumnsError('')

    if (act.sheetId) fetchSheetTabs(act.sheetId, act.sheetName || '')
  }

  const saveSheetsModalChanges = () => {
    if (!editingSheetsAction) return
    updateAction(editingSheetsAction.id, {
      value: sheetsModalAction,
      sheetId: sheetsModalSheetId,
      sheetName: sheetsModalTabName,
      sheetColumns,
      colMapping,
      lookupFilters,
      maxRows: sheetsModalMaxRows,
      saveField: sheetsModalSaveField,
      galleryImageUrl,
      galleryCardUrl,
      galleryButtons
    })
    setEditingSheetsAction(null)
  }

  const handleBuilderAddSheet = () => {
    if (!builderNewSheetName.trim() || !builderNewSheetUrl.trim()) return
    const id = 'sheet-' + Date.now()
    const updatedList = [...googleSheetsList, { id, name: builderNewSheetName.trim(), url: builderNewSheetUrl.trim() }]

    if (activeBot) {
      updateBotSettings(activeBot.id, {
        ...activeBot.settings,
        googleSheetsList: updatedList
      })
    }

    setSheetsModalSheetId(id)
    setBuilderNewSheetName('')
    setBuilderNewSheetUrl('')
    setShowBuilderAddSheetModal(false)
  }

  const saveCufModalChanges = () => {
    if (!editingCufAction) return
    updateAction(editingCufAction.id, {
      key: cufModalKey,
      operation: cufModalOp,
      value: cufModalVal
    })
    setEditingCufAction(null)
  }

  const actionsList = data.actions || []

  const openEditModal = (act: any) => {
    setEditingAction(act)
    const savedProvider = resolveActionProvider(act)

    const provider = availableAIProviders.some(p => p.id === savedProvider.id)
      ? savedProvider
      : (availableAIProviders[0] || savedProvider)
    setModalProvider(provider.id)
    setModalModel(provider.id === savedProvider.id ? resolveActionModel(act, provider) : provider.defaultModel)

    setModalMode(provider.id === 'openai' ? (act.mode || 'Generar texto') : 'Generar texto')
    setModalPrompt(act.prompt ?? '')
    setModalPromptBlocks(Array.isArray(act.promptBlocks) ? act.promptBlocks : [])
    setModalShowBlockEditor(null)
    setModalUserMessage(act.userMessage || '{{last_input}}')
    setModalCufKey(act.cufKey || provider.defaultCufKey)

    let toolsArr: string[] = []
    if (Array.isArray(act.aiTools)) {
      toolsArr = act.aiTools
    } else if (typeof act.aiTools === 'string' && act.aiTools !== 'Seleccionar' && act.aiTools.trim() !== '') {
      toolsArr = act.aiTools.split(',').map((s: string) => s.trim())
    }
    setModalAiTools(toolsArr)
    setModalUsePrestashop(act.usePrestashop === true)

    setModalUseSkydropxQuote((act.useSkydropxQuote ?? act.useSkydropx) === true)
    setModalUseSkydropxTrack((act.useSkydropxTrack ?? act.useSkydropx) === true)

    setModalRememberConv(act.rememberConversation || 'Sí')
    setModalTemp(act.temperature !== undefined ? act.temperature : 0.5)
    setModalMaxTok(act.maxTokens !== undefined ? act.maxTokens : 1000)
    setModalImageCufKey(act.imageCufKey || '')
    setModalInputType(act.inputType || 'Texto')
    setModalExtractFields(Array.isArray(act.extractFields) && act.extractFields.length > 0
      ? act.extractFields
      : [{ id: `ef_${Date.now()}`, label: '', cufKey: '' }])
    setModalQuality(act.quality || 'Automático')
    setModalImageSize(act.imageSize || 'Automático')
    setModalUseAgentRouting(act.useAgentRouting === true)
  }

  const saveModalChanges = () => {
    if (!editingAction) return
    updateAction(editingAction.id, {

      type: AI_ACTION_TYPE,
      provider: modalProvider,
      mode: modalMode,
      model: modalModel,
      prompt: modalPrompt,
      promptBlocks: modalPromptBlocks,
      userMessage: modalUserMessage,
      cufKey: modalCufKey,
      aiTools: modalAiTools,
      usePrestashop: modalUsePrestashop,

      useSkydropxQuote: modalUseSkydropxQuote,
      useSkydropxTrack: modalUseSkydropxTrack,
      rememberConversation: modalRememberConv,
      temperature: modalTemp,
      maxTokens: modalMaxTok,
      imageCufKey: modalImageCufKey,
      inputType: modalInputType,
      extractFields: modalExtractFields.filter(f => f.label.trim() && f.cufKey.trim()),
      quality: modalQuality,
      imageSize: modalImageSize,
      useAgentRouting: modalUseAgentRouting
    })
    setEditingAction(null)
  }

  const addPromptBlock = () => {
    const block = { id: 'block-' + Date.now(), title: '', description: '', content: '' }
    setModalPromptBlocks(prev => [...prev, block])
    setModalShowBlockEditor(block.id)
  }
  const updatePromptBlock = (id: string, patch: Partial<{ title: string; description: string; content: string; alwaysInclude: boolean; keywords: string }>) => {
    setModalPromptBlocks(prev => prev.map(b => b.id === id ? { ...b, ...patch } : b))
  }
  const removePromptBlock = (id: string) => {
    setModalPromptBlocks(prev => prev.filter(b => b.id !== id))
  }

  function addAction(type: string) {
    const newAction: any = {
      id: 'act-' + Math.random().toString(36).substring(2, 7),
      type,
      key: type === 'setCUF' || type === 'clearCUF' ? 'nombre_variable' : '',
      value: ''
    }

    if (isAIAction({ type })) {

      const provider = availableAIProviders[0]
      newAction.provider = provider?.id || ''
      newAction.model = provider?.defaultModel || ''
      newAction.prompt = ''
      newAction.cufKey = provider?.defaultCufKey || 'respuesta_ia'
      newAction.userMessage = '{{last_input}}'
      newAction.mode = 'Generar texto'
      newAction.aiTools = []
      newAction.rememberConversation = 'Sí'
      newAction.temperature = 0.5
      newAction.maxTokens = 1000
    } else if (type === 'pipelines') {
      newAction.value = 'Etapa 1: Interesado'
    } else if (type === 'sheets') {
      newAction.value = 'Enviar datos'
      newAction.sheetName = 'Hoja1'
      newAction.sheetId = ''
    } else if (type === 'prestashop') {
      newAction.value = 'Buscar Pedido'
      newAction.lookupValue = '{{ultimo_mensaje}}'
      newAction.colMapping = {}
    } else if (type === 'calendar') {
      newAction.value = 'Crear evento en calendario'
      newAction.calendarName = 'Principal'
      newAction.eventTitle = 'Reunión con {{first_name}}'
      newAction.eventDateTime = '{{fecha_y_hora}}'
      newAction.eventDuration = 30
      newAction.calendarConnectionId = ''
    } else if (type === 'sms') {
      newAction.phone = '{{whatsapp_id}}'
      newAction.value = 'Mensaje automático de recordatorio.'
    } else if (type === 'addNotes') {
      newAction.value = 'Nota interna de contacto.'
    } else if (type === 'notifyAdmins') {
      newAction.value = 'El cliente inició una acción clave.'
    }

    updateNodeData(id, { actions: [...actionsList, newAction] })
    setShowAddMenu(false)
  }

  function removeAction(actionId: string) {
    updateNodeData(id, { actions: actionsList.filter((a: any) => a.id !== actionId) })
  }

  function updateAction(actionId: string, fields: any) {
    const updated = actionsList.map((a: any) =>
      a.id === actionId ? { ...a, ...fields } : a
    )
    updateNodeData(id, { actions: updated })
  }

  const actionTypes = [
    { type: AI_ACTION_TYPE, label: '🤖 Respuesta con IA' },
    { type: 'addTag', label: '🏷️ Añadir Etiqueta' },
    { type: 'removeTag', label: '🏷️ Quitar Etiqueta' },
    { type: 'notifyAdmins', label: '🔔 Notificar a Administradores' },
    { type: 'jumpFlow', label: '🔀 Iniciar Otro Flujo' },
    { type: 'setCUF', label: '⚙️ Establecer Campo (CUF)' },
    { type: 'clearCUF', label: '⚙️ Limpiar Campo (CUF)' },
    { type: 'startSequence', label: '⏱️ Iniciar Secuencia' },
    { type: 'pipelines', label: '📋 Pipelines' },
    { type: 'sheets', label: '📊 Hojas de Google' },
    { type: 'calendar', label: '📅 Google Calendar' },
    { type: 'fbAnalytics', label: '📊 Enviar Analíticas a Facebook' },
    { type: 'customEvent', label: '📈 Registro de Eventos Personalizados' },
    { type: 'sms', label: '💬 SMS' },
    { type: 'messenger', label: '💬 Messenger' },
    { type: 'instagram', label: '📸 Instagram' },
    { type: 'elevenlabs', label: '🔊 ElevenLabs' },
    { type: 'subscribeBroadcast', label: '⚡ Suscribir a Transmisiones' },
    { type: 'unsubscribeBroadcast', label: '⚡ Dar de baja de Transmisiones' },
    { type: 'deleteUser', label: '🗑️ Borrar Información del Usuario' },
    { type: 'transferHuman', label: '👤 Transferir a humano' },
    { type: 'transferBot', label: '🤖 Transferir a bot' },
    { type: 'assignAdmin', label: '👥 Asignar a un administrador' },
    { type: 'roundRobin', label: '🔄 Round Robin (Asignar equitativo)' },
    { type: 'removeTask', label: '❌ Quitar Tarea' },
    { type: 'addNotes', label: '📝 Añadir Notas' },
    { type: 'markFollowUp', label: '⭐ Marcar como Continuación' },
    { type: 'removeFollowUp', label: '☆ Quitar de Continuación' },
    { type: 'archive', label: '📥 Archivar' },
    { type: 'unarchive', label: '📤 Desarchivar' },
    { type: 'blockContact', label: '🚫 Bloquear contacto' }
  ]

  const actionLabels: Record<string, string> = {
    [AI_ACTION_TYPE]: 'Respuesta con IA',

    openai: 'Respuesta con IA',
    gemini: 'Respuesta con IA',
    deepseek: 'Respuesta con IA',
    pipelines: 'Pipelines',
    sheets: 'Hojas de Google',
    prestashop: 'PrestaShop',
    calendar: 'Google Calendar',
    addTag: 'Añadir Etiqueta',
    removeTag: 'Quitar Etiqueta',
    notifyAdmins: 'Notificar Administradores',
    jumpFlow: 'Iniciar Otro Flujo',
    setCUF: 'Establecer Campo',
    clearCUF: 'Limpiar Campo',
    startSequence: 'Iniciar Secuencia',
    fbAnalytics: 'Enviar Analíticas a FB',
    customEvent: 'Registro de Eventos',
    sms: 'Enviar SMS',
    messenger: 'Acción Messenger',
    instagram: 'Acción Instagram',
    elevenlabs: 'ElevenLabs',
    subscribeBroadcast: 'Suscribir a Transmisión',
    unsubscribeBroadcast: 'Dar de baja de Transmisiones',
    deleteUser: 'Borrar Info Usuario',
    transferHuman: 'Transferir a Humano',
    transferBot: 'Transferir a Bot',
    assignAdmin: 'Asignar Administrador',
    roundRobin: 'Asignar Round Robin',
    removeTask: 'Quitar Tarea',
    addNotes: 'Añadir Notas',
    markFollowUp: 'Marcar Continuación',
    removeFollowUp: 'Quitar Continuación',
    archive: 'Archivar',
    unarchive: 'Desarchivar',
    blockContact: 'Bloquear Contacto',
    clearChatHistory: 'Borrar historial de mensajes'
  }

  return (
    <NodeWrapper id={id} data={data} title="Acciones" icon={Zap} colorClass="text-yellow-600 bg-yellow-50/50 border-yellow-100" borderClass="border-yellow-100">
      <Handle type="target" position={Position.Top} className={TARGET_HANDLE_CLASS} />

      <div className="nodrag space-y-3">

        <div className="nodrag space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
          {actionsList.length === 0 ? (
            <p className="text-[10px] text-gray-400 italic text-center py-2">Sin acciones añadidas aún.</p>
          ) : (
            actionsList.map((act: any) => (
              <div key={act.id} className="bg-gray-50 border border-gray-150 rounded-xl p-2.5 relative space-y-1.5 text-left">
                <div className="flex justify-between items-center pr-12 relative">
                  <span className="text-[8px] font-bold text-yellow-600 uppercase tracking-wider">{actionLabels[act.type] || act.type}</span>

                  <div className="flex gap-1.5 absolute right-0 top-0 z-10">
                    {(isAIAction(act) || act.type === 'sheets') && (
                      <button
                        type="button"
                        onClick={() => act.type === 'sheets' ? openSheetsEditModal(act) : openEditModal(act)}
                        className="nodrag text-gray-400 hover:text-indigo-650 p-0.5 rounded transition-colors"
                        title={`Configurar ${actionLabels[act.type]}`}
                      >
                        <Sliders size={10} />
                      </button>
                    )}
                    <button
                      type="button"
                      onPointerDownCapture={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => { e.stopPropagation(); removeAction(act.id) }}
                      className="nodrag text-gray-300 hover:text-red-400 p-0.5 rounded transition-colors"
                    >
                      <Trash size={10} />
                    </button>
                  </div>
                </div>

                {isAIAction(act) && (
                  <div className="text-[9px] text-gray-650 space-y-1 bg-gray-100/50 p-2 rounded-lg border border-gray-150">
                    <p className="font-bold text-gray-700">Modelo: <span className="text-indigo-600 font-mono font-bold">{aiActionModelLabel(act)}</span></p>
                    <p className="truncate">Prompt: <span className="text-gray-500">{act.prompt ? act.prompt.substring(0, 30) + '...' : 'Sin prompt'}</span></p>
                    <p className="font-medium">Guardar en: <span className="text-indigo-600 font-mono">{act.cufKey || 'Respuesta'}</span></p>
                    {resolveActionProvider(act).id === 'openai' && act.aiTools && (Array.isArray(act.aiTools) ? act.aiTools.length > 0 : (act.aiTools !== 'Seleccionar' && act.aiTools.trim() !== '')) && (
                      <p className="font-medium">Disparador IA: <span className="text-yellow-600 font-bold">
                        {Array.isArray(act.aiTools) ? act.aiTools.join(', ') : act.aiTools}
                      </span></p>
                    )}
                    {act.usePrestashop && (
                      <p className="font-medium">🛒 <span className="text-yellow-600 font-bold">Conectado a PrestaShop</span></p>
                    )}
                    {((act.useSkydropxQuote ?? act.useSkydropx) || (act.useSkydropxTrack ?? act.useSkydropx)) && (
                      <p className="font-medium">📦 <span className="text-sky-600 font-bold">Conectado a Skydropx</span></p>
                    )}
                    {!availableAIProviders.some(p => p.id === resolveActionProvider(act).id) && (
                      <p className="font-bold text-red-500">
                        ⚠️ Sin API key de {resolveActionProvider(act).label}: esta acción no se ejecutará.
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(act)}
                      className="nodrag w-full mt-1.5 bg-indigo-50/50 hover:bg-indigo-500/20 border border-indigo-500/20 text-indigo-600 text-[9px] font-bold py-1 rounded-md transition-all text-center"
                    >
                      Configurar Respuesta con IA
                    </button>
                  </div>
                )}

                {act.type === 'pipelines' && (
                  <div className="text-[9px] text-gray-650 space-y-1 bg-gray-100/50 p-2 rounded-lg border border-gray-150 text-left">
                    <p className="font-bold text-gray-705">Mover a Pipeline:</p>
                    <select
                      value={act.value || 'Etapa 1: Interesado'}
                      onChange={(e) => updateAction(act.id, { value: e.target.value })}
                      className="nodrag w-full bg-white border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-850 focus:outline-none cursor-pointer"
                    >
                      <option value="Etapa 1: Interesado">Etapa 1: Interesado</option>
                      <option value="Etapa 2: Contactado">Etapa 2: Contactado</option>
                      <option value="Etapa 3: Cotización Enviada">Etapa 3: Cotización Enviada</option>
                      <option value="Etapa 4: Negociando">Etapa 4: Negociando</option>
                      <option value="Etapa 5: Ganado / Cerrado">Etapa 5: Ganado / Cerrado</option>
                      <option value="Etapa 6: Perdido">Etapa 6: Perdido</option>
                    </select>
                  </div>
                )}

                {act.type === 'prestashop' && (() => {
                  const fieldsByAction: Record<string, { key: string; label: string }[]> = {
                    'Buscar Pedido': [
                      { key: 'reference', label: 'Referencia' },
                      { key: 'status', label: 'Estado' },
                      { key: 'total', label: 'Total pagado' },
                      { key: 'date', label: 'Fecha' },
                      { key: 'items', label: 'Artículos' }
                    ],
                    'Buscar Producto': [
                      { key: 'name', label: 'Nombre' },
                      { key: 'price', label: 'Precio' },
                      { key: 'stock', label: 'Existencias' },
                      { key: 'reference', label: 'Referencia' },
                      { key: 'description', label: 'Descripción' }
                    ]
                  }
                  const actionName = act.value || 'Buscar Pedido'
                  const fields = fieldsByAction[actionName] || []
                  const colMapping = act.colMapping || {}
                  return (
                    <div className="text-[9px] text-gray-650 space-y-1.5 bg-gray-100/50 p-2 rounded-lg border border-gray-150 text-left">
                      <p className="font-bold text-gray-705">Acción:</p>
                      <select
                        value={actionName}
                        onChange={(e) => updateAction(act.id, { value: e.target.value, colMapping: {} })}
                        className="nodrag w-full bg-white border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-850 focus:outline-none cursor-pointer"
                      >
                        <option value="Buscar Pedido">Buscar Pedido</option>
                        <option value="Buscar Producto">Buscar Producto</option>
                      </select>

                      <p className="font-bold text-gray-705 mt-1.5">
                        {actionName === 'Buscar Pedido' ? 'Referencia del pedido:' : 'Nombre del producto a buscar:'}
                      </p>
                      <input
                        type="text"
                        value={act.lookupValue ?? '{{ultimo_mensaje}}'}
                        onChange={(e) => updateAction(act.id, { lookupValue: e.target.value })}
                        placeholder="{{ultimo_mensaje}}"
                        className="nodrag w-full bg-white border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-850 focus:outline-none font-mono"
                      />

                      <p className="font-bold text-gray-705 mt-1.5">Guardar en Campos (CUF):</p>
                      <div className="space-y-1">
                        {fields.map(f => (
                          <div key={f.key} className="flex items-center gap-1.5">
                            <span className="w-[70px] shrink-0 text-gray-500 font-semibold">{f.label}</span>
                            <input
                              type="text"
                              value={colMapping[f.key] || ''}
                              onChange={(e) => updateAction(act.id, { colMapping: { ...colMapping, [f.key]: e.target.value } })}
                              placeholder={`{{cuf_${f.key}}}`}
                              className="nodrag flex-1 min-w-0 bg-white border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-850 focus:outline-none font-mono"
                            />
                          </div>
                        ))}
                      </div>
                      {!(activeBot?.settings?.prestashopUrl && activeBot?.settings?.prestashopApiKey) && (
                        <p className="font-bold text-red-500 pt-1">⚠️ Sin tienda PrestaShop conectada (Ajustes → Integraciones): esta acción no se ejecutará.</p>
                      )}
                    </div>
                  )
                })()}

                {act.type === 'jumpFlow' && (
                  <div className="text-[9px] text-gray-650 space-y-1 bg-gray-100/50 p-2 rounded-lg border border-gray-150 text-left">
                    <p className="font-bold text-gray-705">Flujo a iniciar:</p>
                    <select
                      value={act.flowId || ''}
                      onChange={(e) => updateAction(act.id, { flowId: e.target.value })}
                      className="nodrag w-full bg-white border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-850 focus:outline-none cursor-pointer"
                    >
                      <option value="">-- Seleccionar Flujo --</option>
                      {otherFlows.map((f: any) => (
                        <option key={f.id} value={f.id}>{f.name}</option>
                      ))}
                    </select>
                    <p className="text-[8.5px] text-gray-450 italic">Detiene las acciones restantes de este nodo y salta directo al inicio del flujo elegido.</p>
                  </div>
                )}

                {act.type === 'sheets' && (
                  <div className="text-[9px] text-gray-650 bg-gray-100/50 p-2 rounded-lg border border-gray-150 text-left space-y-1">
                    <p className="font-bold text-gray-700">Acción: <span className="text-indigo-600 font-bold">{act.value || 'Enviar datos'}</span></p>
                    <p className="truncate">Hoja: <span className="text-gray-500 font-semibold">{googleSheetsList.find((s: any) => s.id === act.sheetId)?.name || 'Sin seleccionar'}</span></p>
                    <p className="font-medium">Pestaña: <span className="text-indigo-650 font-mono">{act.sheetName || 'Hoja1'}</span></p>
                    <button
                      type="button"
                      onClick={() => openSheetsEditModal(act)}
                      className="nodrag w-full mt-1.5 bg-yellow-50/50 hover:bg-yellow-500/20 border border-[#FFC915]/30 text-yellow-600 text-[9px] font-bold py-1 rounded-md transition-all text-center"
                    >
                      Configurar Google Sheets
                    </button>
                  </div>
                )}

                {act.type === 'calendar' && (
                  <div className="text-[9px] text-gray-650 bg-gray-100/50 p-2 rounded-lg border border-gray-150 text-left space-y-1.5">
                    <div>
                      <p className="font-bold text-gray-705 mb-0.5">Acción Google Calendar:</p>
                      <select
                        value={act.value || 'Crear evento en calendario'}
                        onChange={(e) => updateAction(act.id, { value: e.target.value })}
                        className="nodrag w-full bg-white border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-850 focus:outline-none cursor-pointer"
                      >
                        <option value="Crear evento en calendario">Crear evento en calendario</option>
                        <option value="Cancelar evento en calendario">Cancelar evento en calendario</option>
                        <option value="Buscar eventos del día">Buscar eventos del día</option>
                        <option value="Enviar enlace de reserva">Enviar enlace de reserva</option>
                        <option value="Enviar enlace de cancelación">Enviar enlace de cancelación</option>
                        <option value="Enviar enlace de reagendado">Enviar enlace de reagendado</option>
                      </select>
                    </div>

                    {(act.value === 'Enviar enlace de reserva' || act.value === 'Enviar enlace de cancelación' || act.value === 'Enviar enlace de reagendado') ? (
                      <>
                        <div>
                          <p className="font-bold text-gray-705 mb-0.5">Tipo de evento (Gestor de reservas):</p>
                          <select
                            value={act.bookingEventTypeId || ''}
                            onChange={(e) => updateAction(act.id, { bookingEventTypeId: e.target.value })}
                            className="nodrag w-full bg-white border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-850 focus:outline-none cursor-pointer"
                          >
                            <option value="">-- Seleccionar --</option>
                            {(activeBot?.settings?.bookingEventTypes || []).map((et: any) => (
                              <option key={et.id} value={et.id}>{et.name}</option>
                            ))}
                          </select>
                          {(activeBot?.settings?.bookingEventTypes || []).length === 0 && (
                            <p className="text-[9px] text-gray-400 mt-1">Crea un tipo de evento en Herramientas → Gestor de reservas.</p>
                          )}
                        </div>
                        <div>
                          <p className="font-bold text-gray-705 mb-0.5">Mensaje:</p>
                          <input
                            type="text"
                            placeholder={
                              act.value === 'Enviar enlace de cancelación' ? 'Si necesitas cancelar tu cita, hazlo aquí: {{link}}'
                              : act.value === 'Enviar enlace de reagendado' ? '¿Necesitas cambiar tu cita? Reagenda aquí: {{link}}'
                              : '¡Agenda tu cita aquí! {{link}}'
                            }
                            value={act.linkMessage ?? (
                              act.value === 'Enviar enlace de cancelación' ? 'Si necesitas cancelar tu cita, hazlo aquí: {{link}}'
                              : act.value === 'Enviar enlace de reagendado' ? '¿Necesitas cambiar tu cita? Reagenda aquí: {{link}}'
                              : '¡Agenda tu cita aquí! {{link}}'
                            )}
                            onChange={(e) => updateAction(act.id, { linkMessage: e.target.value })}
                            className="nodrag w-full bg-white border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-800 focus:outline-none"
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <p className="font-bold text-gray-705 mb-0.5">Título del Evento:</p>
                          <input
                            type="text"
                            placeholder="Reunión con {{first_name}}..."
                            value={act.eventTitle || 'Reunión con {{first_name}}'}
                            onChange={(e) => updateAction(act.id, { eventTitle: e.target.value })}
                            className="nodrag w-full bg-white border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-800 focus:outline-none"
                          />
                        </div>
                        <div>
                          <p className="font-bold text-gray-705 mb-0.5">Fecha y Hora:</p>
                          <input
                            type="text"
                            placeholder="{{fecha_y_hora}}"
                            value={act.eventDateTime ?? '{{fecha_y_hora}}'}
                            onChange={(e) => updateAction(act.id, { eventDateTime: e.target.value })}
                            className="nodrag w-full bg-white border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-800 focus:outline-none"
                          />
                        </div>
                        {act.value === 'Crear evento en calendario' && (
                          <div>
                            <p className="font-bold text-gray-705 mb-0.5">Duración (minutos):</p>
                            <input
                              type="number"
                              min={1}
                              value={act.eventDuration ?? 30}
                              onChange={(e) => updateAction(act.id, { eventDuration: parseInt(e.target.value, 10) || 30 })}
                              className="nodrag w-full bg-white border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-800 focus:outline-none"
                            />
                          </div>
                        )}
                      </>
                    )}

                    {!(act.value === 'Enviar enlace de reserva' || act.value === 'Enviar enlace de cancelación' || act.value === 'Enviar enlace de reagendado') && (
                    <div>
                      <p className="font-bold text-gray-705 mb-0.5">Calendario Conectado:</p>
                      <select
                        value={act.calendarConnectionId || ''}
                        onChange={(e) => updateAction(act.id, { calendarConnectionId: e.target.value })}
                        className="nodrag w-full bg-white border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-850 focus:outline-none cursor-pointer"
                      >
                        <option value="">Usar la única cuenta conectada</option>
                        {googleCalendarConnections.map((c: any) => (
                          <option key={c.id} value={c.id}>{c.email}</option>
                        ))}
                      </select>
                      {googleCalendarConnections.length === 0 && (
                        <p className="text-[9px] text-gray-400 mt-1">Sin cuentas conectadas — ve a Herramientas → Gestor de reservas.</p>
                      )}
                    </div>
                    )}
                  </div>
                )}

                {act.type === 'addTag' && (
                  <>
                    <select
                      value={forceCustomActions[act.id] ? 'custom_value' : (act.value && !allTags.includes(act.value) ? 'custom_value' : (act.value || ''))}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'custom_value') {
                          setForceCustomActions(prev => ({ ...prev, [act.id]: true }))
                          updateAction(act.id, { value: '' })
                        } else {
                          setForceCustomActions(prev => ({ ...prev, [act.id]: false }))
                          updateAction(act.id, { value: val })
                        }
                      }}
                      className="nodrag w-full bg-white border border-gray-200 rounded px-2 py-1 text-[10px] text-indigo-600 focus:outline-none cursor-pointer mb-1"
                    >
                      <option className="bg-white" value="">-- Seleccionar Etiqueta --</option>
                      {allTags.map(tag => (
                        <option className="bg-white" key={tag} value={tag}>{tag}</option>
                      ))}
                      <option className="bg-white" value="custom_value">-- Escribir etiqueta manual... --</option>
                    </select>
                    {(forceCustomActions[act.id] || (act.value && !allTags.includes(act.value)) || act.value === '') && (
                      <input
                        type="text"
                        value={act.value || ''}
                        onChange={(e) => updateAction(act.id, { value: e.target.value })}
                        placeholder="Escribe el nombre de la etiqueta..."
                        className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-800 focus:outline-none"
                      />
                    )}
                  </>
                )}
                {act.type === 'removeTag' && (
                  <>
                    <select
                      value={forceCustomActions[act.id] ? 'custom_value' : (act.value && !allTags.includes(act.value) ? 'custom_value' : (act.value || ''))}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'custom_value') {
                          setForceCustomActions(prev => ({ ...prev, [act.id]: true }))
                          updateAction(act.id, { value: '' })
                        } else {
                          setForceCustomActions(prev => ({ ...prev, [act.id]: false }))
                          updateAction(act.id, { value: val })
                        }
                      }}
                      className="nodrag w-full bg-white border border-gray-200 rounded px-2 py-1 text-[10px] text-indigo-600 focus:outline-none cursor-pointer mb-1"
                    >
                      <option className="bg-white" value="">-- Seleccionar Etiqueta --</option>
                      {allTags.map(tag => (
                        <option className="bg-white" key={tag} value={tag}>{tag}</option>
                      ))}
                      <option className="bg-white" value="custom_value">-- Escribir etiqueta manual... --</option>
                    </select>
                    {(forceCustomActions[act.id] || (act.value && !allTags.includes(act.value)) || act.value === '') && (
                      <input
                        type="text"
                        value={act.value || ''}
                        onChange={(e) => updateAction(act.id, { value: e.target.value })}
                        placeholder="Escribe el nombre de la etiqueta..."
                        className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-800 focus:outline-none"
                      />
                    )}
                  </>
                )}
                {act.type === 'startSequence' && (
                  <div className="space-y-1">
                    <select
                      value={act.value || ''}
                      onChange={(e) => updateAction(act.id, { value: e.target.value })}
                      className="nodrag w-full bg-white border border-gray-200 rounded px-2 py-1 text-[10px] text-indigo-600 focus:outline-none cursor-pointer"
                    >
                      <option className="bg-white" value="">-- Seleccionar Secuencia --</option>
                      {sequences.filter((s: any) => s.bot_id === activeBotId).map((s: any) => (
                        <option className="bg-white" key={s.id} value={s.id}>{s.name}{s.active === false ? ' (inactiva)' : ''}</option>
                      ))}
                    </select>
                    {sequences.filter((s: any) => s.bot_id === activeBotId).length === 0 && (
                      <p className="text-[9px] text-gray-400 italic">Crea una secuencia en Herramientas → Secuencias de Mensajes.</p>
                    )}
                  </div>
                )}
                {act.type === 'setCUF' && (
                  <div className="bg-gray-100/50 p-2 rounded-lg border border-gray-150 space-y-1.5 text-left relative group/item">
                    <p className="font-bold text-gray-600 text-[9px]">
                      Campo: <span className="text-indigo-600 font-mono font-bold">{act.key || 'Sin seleccionar'}</span>
                    </p>
                    <p className="text-gray-500 text-[9px] truncate">
                      Valor: <span className="font-mono text-gray-700">{act.value || '{{last_input}}'}</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => openCufEditModal(act)}
                      className="nodrag w-full mt-1.5 bg-indigo-50/50 hover:bg-indigo-500/20 border border-indigo-500/20 text-indigo-600 text-[9px] font-bold py-1 rounded-md transition-all text-center"
                    >
                      Configurar Campo
                    </button>
                  </div>
                )}
                {act.type === 'clearCUF' && (
                  <div className="space-y-1.5">
                    <select
                      value={cufs.some(c => c.key === act.key) ? act.key : (act.key ? 'custom_input' : '')}
                      onChange={(e) => {
                        const val = e.target.value
                        if (val === 'custom_input') {
                          updateAction(act.id, { key: '' })
                        } else {
                          updateAction(act.id, { key: val })
                        }
                      }}
                      className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded px-2 py-1 text-[10px] text-indigo-600 font-mono focus:outline-none cursor-pointer"
                    >
                      <option className="bg-white" value="">-- Seleccionar Campo --</option>
                      {cufs.map(c => (
                        <option className="bg-white" key={c.key} value={c.key}>
                          {c.key}
                        </option>
                      ))}
                      <option className="bg-white" value="custom_input">-- Escribir nuevo... --</option>
                    </select>

                    {(!cufs.some(c => c.key === act.key) || act.key === '') && (
                      <input
                        type="text"
                        value={act.key || ''}
                        onChange={(e) => updateAction(act.id, { key: e.target.value.toLowerCase().replace(/\s+/g, '_') })}
                        placeholder="Variable a borrar..."
                        className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded px-2 py-1 text-[10px] text-indigo-600 font-mono focus:outline-none"
                      />
                    )}
                  </div>
                )}

                {act.type === 'notifyAdmins' && (
                  <div className="space-y-1.5">
                    <label className="text-[9px] uppercase tracking-wider text-gray-400 font-semibold block">Notificar a Administradores</label>
                    <NotifyAdminsPicker
                      selected={Array.isArray(act.admins) ? act.admins : []}
                      options={(activeBot?.settings?.admins || []).map((a: any) => ({ id: a.id, name: a.name }))}
                      onChange={(next) => updateAction(act.id, { admins: next })}
                    />
                    <label className="text-[9px] uppercase tracking-wider text-gray-400 font-semibold block pt-0.5">Texto de Notificación</label>
                    <CufAutocompleteTextarea
                      value={act.value || ''}
                      onChange={(next) => updateAction(act.id, { value: next })}
                      cufs={cufs}
                      placeholder="Escribe '{' para insertar una variable, ej. {{first_name}}"
                    />
                  </div>
                )}

                {(act.type === 'fbAnalytics' || act.type === 'customEvent') && (
                  <input
                    type="text"
                    value={act.value || ''}
                    onChange={(e) => updateAction(act.id, { value: e.target.value })}
                    placeholder="Nombre del evento..."
                    className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-800 focus:outline-none"
                  />
                )}

                {act.type === 'sms' && (
                  <div className="space-y-1">
                    <input
                      type="text"
                      value={act.phone || ''}
                      onChange={(e) => updateAction(act.id, { phone: e.target.value })}
                      placeholder="Teléfono (ej: {{whatsapp_id}})..."
                      className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-800 focus:outline-none"
                    />
                    <textarea
                      rows={1}
                      value={act.value || ''}
                      onChange={(e) => updateAction(act.id, { value: e.target.value })}
                      placeholder="Mensaje del SMS..."
                      className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded p-1 text-[10px] text-gray-800 focus:outline-none resize-none font-sans"
                    />
                  </div>
                )}

                {act.type === 'elevenlabs' && (
                  <textarea
                    rows={1}
                    value={act.value || ''}
                    onChange={(e) => updateAction(act.id, { value: e.target.value })}
                    placeholder="Texto a convertir a voz..."
                    className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded p-1 text-[10px] text-gray-800 focus:outline-none resize-none font-sans"
                  />
                )}

                {act.type === 'assignAdmin' && (() => {

                  const nodeAdmins: any[] = Array.isArray(activeBot?.settings?.admins) ? activeBot!.settings.admins : []
                  return (
                    <div className="space-y-1.5">
                      <select
                        value={act.value || ''}
                        onChange={(e) => updateAction(act.id, { value: e.target.value })}
                        className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded px-2 py-1 text-[10px] text-gray-800 focus:outline-none cursor-pointer"
                      >
                        <option className="bg-white" value="">Selecciona un administrador…</option>
                        <option className="bg-white" value="__random__">🎲 Aleatorio (elige uno al azar)</option>
                        {nodeAdmins.map((admin: any) => (
                          <option className="bg-white" key={admin.id} value={admin.id}>
                            {admin.name || admin.email}
                          </option>
                        ))}
                      </select>
                      {act.value === '__random__' && (
                        <>
                          <label className="text-[9px] uppercase tracking-wider text-gray-400 font-semibold block pt-0.5">Entre quiénes elegir al azar</label>
                          <NotifyAdminsPicker
                            selected={Array.isArray(act.admins) ? act.admins : []}
                            options={nodeAdmins.map((a: any) => ({ id: a.id, name: a.name }))}
                            onChange={(next) => updateAction(act.id, { admins: next })}
                          />
                          <p className="text-[8px] text-gray-400 italic leading-tight">Vacío = elige entre todos los administradores del bot.</p>
                        </>
                      )}
                    </div>
                  )
                })()}

                {act.type === 'addNotes' && (
                  <textarea
                    rows={1}
                    value={act.value || ''}
                    onChange={(e) => updateAction(act.id, { value: e.target.value })}
                    placeholder="Contenido de la nota..."
                    className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded p-1 text-[10px] text-gray-800 focus:outline-none resize-none font-sans"
                  />
                )}

                {[
                  'pauseBot', 'closeConv', 'subscribeBroadcast', 'unsubscribeBroadcast',
                  'deleteUser', 'transferHuman', 'transferBot', 'roundRobin', 'removeTask',
                  'markFollowUp', 'removeFollowUp', 'archive', 'unarchive', 'blockContact',
                  'messenger', 'instagram', 'clearChatHistory'
                ].includes(act.type) && (
                  <p className="text-[8px] text-gray-400 italic leading-tight">Acción automática (sin parámetros).</p>
                )}
              </div>
            ))
          )}
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setShowAddMenu(!showAddMenu)}
            className="nodrag w-full bg-gray-100 hover:bg-gray-200 border border-gray-150 text-gray-700 py-1.5 rounded-xl text-[10px] font-bold transition-all flex items-center justify-center gap-1.5"
          >
            <Plus size={11} />
            Añadir Acción
            <ChevronDown size={10} className={`transition-transform duration-200 ${showAddMenu ? 'rotate-180' : ''}`} />
          </button>

          {showAddMenu && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => {
                setShowAddMenu(false)
                setHoveredCategory(null)
              }} />
              <div className="absolute left-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-2xl py-1.5 z-40 text-left w-[240px]">

                <div
                  className="relative"
                  onMouseEnter={() => setHoveredCategory('inbox')}
                >
                  <button
                    type="button"
                    className={`nodrag w-full text-left px-3 py-1.5 hover:bg-gray-100 text-[10px] font-semibold text-gray-700 flex items-center justify-between transition-colors ${hoveredCategory === 'inbox' ? 'bg-gray-100 text-indigo-650' : ''}`}
                  >
                    <div className="flex items-center gap-2">
                      <MessageSquare size={12} className="text-gray-405" />
                      <span>Bandeja de Entrada</span>
                    </div>
                    <ChevronRight size={10} className="text-gray-400" />
                  </button>

                  {hoveredCategory === 'inbox' && (
                    <div
                      className="absolute left-full top-0 ml-1 bg-white border border-gray-200 rounded-xl shadow-2xl py-1.5 z-50 w-[280px] text-left nodrag"
                      onMouseLeave={() => setHoveredCategory(null)}
                    >
                      {[
                        { type: 'transferHuman', label: 'Transferir conversación a humano', icon: UserCheck },
                        { type: 'transferBot', label: 'Transferir conversación a bot', icon: Bot },
                        { type: 'assignAdmin', label: 'Asignar conversación a un administrador', icon: UserPlus },
                        { type: 'roundRobin', label: 'Round Robin (Asignar conversaciones equitativamente)', icon: RefreshCw },
                        { type: 'removeTask', label: 'Quitar Tarea', icon: Trash },
                        { type: 'addNotes', label: 'Añadir Notas', icon: Clipboard },
                        { type: 'markFollowUp', label: 'Marcar Conversación como Continuación', icon: Star, colorClass: 'text-amber-500 fill-amber-500' },
                        { type: 'removeFollowUp', label: 'Quitar Conversación De Continuación', icon: Star },
                        { type: 'archive', label: 'Archivar', icon: Archive },
                        { type: 'unarchive', label: 'Desarchivar', icon: Archive },
                        { type: 'blockContact', label: 'Bloquear contacto', icon: ShieldAlert },
                        { type: 'clearChatHistory', label: 'Borrar historial de mensajes', icon: Trash }
                      ].map((subAct) => {
                        const SubIcon = subAct.icon
                        return (
                          <button
                            key={subAct.type}
                            type="button"
                            onClick={() => {
                              addAction(subAct.type)
                              setShowAddMenu(false)
                              setHoveredCategory(null)
                            }}
                            className="nodrag w-full text-left px-3 py-1.5 hover:bg-gray-100 text-[10px] font-semibold text-gray-700 hover:text-indigo-650 flex items-center gap-2 transition-colors"
                          >
                            <SubIcon size={12} className={subAct.colorClass || 'text-gray-450'} />
                            <span>{subAct.label}</span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>

                {[
                  { type: AI_ACTION_TYPE, label: 'Respuesta con IA', icon: Sparkles },
                  { type: 'addTag', label: 'Añadir Etiqueta', icon: Plus },
                  { type: 'removeTag', label: 'Quitar Etiqueta', icon: Trash },
                  { type: 'notifyAdmins', label: 'Notificar a Administradores', icon: Bell },
                  { type: 'jumpFlow', label: 'Iniciar Otro Flujo', icon: GitBranch },
                  { type: 'setCUF', label: 'Establecer Campo Personalizado', icon: Sliders },
                  { type: 'clearCUF', label: 'Limpiar Campo Personalizado', icon: Trash },
                  { type: 'pipelines', label: 'Pipelines', icon: Sliders },
                  { type: 'sheets', label: 'Hojas de Google', icon: FileSpreadsheet },

                  { type: 'sms', label: 'SMS', icon: MessageSquare },
                  { type: 'messenger', label: 'Acción Messenger', icon: MessageSquare },
                  { type: 'instagram', label: 'Acción Instagram', icon: MessageSquare },
                  { type: 'elevenlabs', label: 'ElevenLabs', icon: Sparkles },
                  { type: 'subscribeBroadcast', label: 'Suscribir a Transmisión', icon: Plus },
                  { type: 'unsubscribeBroadcast', label: 'Dar de baja de Transmisiones', icon: Trash },
                  { type: 'deleteUser', label: 'Borrar Info Usuario', icon: Trash }
                ].map((action) => {
                  const ActIcon = action.icon
                  return (
                    <button
                      key={action.type}
                      type="button"
                      onMouseEnter={() => setHoveredCategory(null)}
                      onClick={() => {
                        addAction(action.type)
                        setShowAddMenu(false)
                      }}
                      className="nodrag w-full text-left px-3 py-1.5 hover:bg-gray-100 text-[10px] font-semibold text-gray-700 hover:text-indigo-650 flex items-center gap-2 transition-colors"
                    >
                      <ActIcon size={12} className="text-gray-400" />
                      {action.label}
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </div>
      </div>

      <Handle type="source" position={Position.Bottom} className="w-3 h-3 bg-amber-500 border-2 border-[#12121a]" />

      {editingAction && (
        <div className="nodrag fixed inset-0 bg-black/60 backdrop-blur-[2px] z-[9999] flex items-center justify-center p-4 select-text">
          <div className="bg-white rounded-2xl w-[460px] max-h-[85vh] flex flex-col text-gray-800 border border-gray-200 overflow-hidden font-sans">

            <div className="flex justify-between items-center px-5 py-4 border-b border-gray-100 shrink-0 select-none">
              <span className="w-5" />
              <h3 className="text-sm font-bold text-gray-700 mx-auto">Respuesta con IA</h3>
              <button
                type="button"
                onClick={() => setEditingAction(null)}
                className="text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-lg hover:bg-gray-100"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs select-text">

              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-700 block">Proveedor de IA</label>
                {availableAIProviders.length === 0 ? (
                  <p className="text-[11px] text-red-500 bg-red-50 border border-red-150 rounded-lg px-3 py-2 leading-relaxed">
                    No hay ninguna API key configurada. Agrega la de OpenAI, Claude, Gemini o
                    DeepSeek en <span className="font-bold">Ajustes → Integraciones de IA</span> para
                    poder elegir un modelo.
                  </p>
                ) : (
                  <select
                    value={modalProvider}
                    onChange={(e) => {
                      const next = getProvider(e.target.value)
                      if (!next) return
                      setModalProvider(next.id)

                      setModalModel(next.defaultModel)
                      if (next.id !== 'openai') setModalMode('Generar texto')
                    }}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                  >
                    {availableAIProviders.map(p => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                )}
                {AI_PROVIDERS.length > availableAIProviders.length && availableAIProviders.length > 0 && (
                  <p className="text-[10px] text-gray-400 leading-relaxed">
                    Sin API key (no disponibles): {AI_PROVIDERS.filter(p => !availableAIProviders.some(a => a.id === p.id)).map(p => p.label).join(', ')}.
                  </p>
                )}
              </div>

              <label className="flex items-start gap-2 bg-indigo-50/60 border border-indigo-100 rounded-lg px-3 py-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={modalUseAgentRouting}
                  onChange={(e) => setModalUseAgentRouting(e.target.checked)}
                  className="mt-0.5 cursor-pointer"
                />
                <span className="text-[11px] text-gray-700 leading-relaxed">
                  <span className="font-semibold">Enrutar con Agentes de IA en este paso.</span> Con 2 o más
                  agentes configurados en Centro de IA → Agentes de IA (cada uno con su "Especialidad"), la IA
                  elige el más adecuado y usa su propio modelo/prompt/base de conocimiento para responder aquí.
                </span>
              </label>

              {availableAIProviders.length > 0 && modalProvider === 'openai' && (
                <div>
                  <select
                    value={modalMode}
                    onChange={(e) => setModalMode(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                  >
                    <option value="Generar texto">Generar texto</option>
                    <option value="Extraer datos">Extraer datos de texto/imagen/archivos</option>
                    <option value="Analizar imagen">Analizar imagen</option>
                    <option value="Generar imagen">Generar imagen</option>
                    <option value="Editar imagen">Editar imagen</option>
                  </select>
                </div>
              )}

              {(modalMode === 'Analizar imagen' || modalMode === 'Editar imagen') && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 block">Imagen</label>
                  <select
                    value={modalImageCufKey}
                    onChange={(e) => setModalImageCufKey(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                  >
                    <option value="">-- Seleccionar Campo --</option>
                    <option value="imagen_recibida">imagen_recibida (última imagen recibida por WhatsApp)</option>
                    {cufs.filter(c => c.key !== 'imagen_recibida').map(c => (
                      <option key={c.key} value={c.key}>{c.key}</option>
                    ))}
                  </select>
                </div>
              )}

              {modalMode === 'Analizar imagen' && (
                <>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-700 block">Prompt</label>
                    <CufAutocompleteTextarea
                      value={modalPrompt}
                      onChange={setModalPrompt}
                      cufs={cufs}
                      rows={1}
                      placeholder="¿Qué hay en esta imagen?"
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 resize-none font-sans"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-700 block">Modelo</label>
                    <select
                      value={modalModel}
                      onChange={(e) => setModalModel(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                    >
                      <option value="gpt-4o mini">GPT-4o mini</option>
                      <option value="gpt-4o">GPT-4o</option>
                    </select>
                  </div>
                </>
              )}

              {modalMode === 'Generar imagen' && (
                <>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-700 block">Mensaje de Usuario</label>
                    <CufAutocompleteTextarea
                      value={modalUserMessage}
                      onChange={setModalUserMessage}
                      cufs={cufs}
                      rows={1}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 resize-none font-sans"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-700 block">Modelo</label>
                    <select
                      value={modalModel}
                      onChange={(e) => setModalModel(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                    >
                      <option value="GPT Image 1">GPT Image 1</option>
                      <option value="GPT Image 2">GPT Image 2</option>
                      <option value="DALL-E 3">DALL-E 3</option>
                      <option value="DALL-E 2">DALL-E 2</option>
                    </select>
                  </div>
                  {modalModel !== 'GPT Image 2' && (
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-gray-700 block">Calidad</label>
                      <select
                        value={modalQuality}
                        onChange={(e) => setModalQuality(e.target.value)}
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                      >
                        <option value="Automático">Automático</option>
                        <option value="Alta">Alta</option>
                        <option value="Media">Media</option>
                        <option value="Baja">Baja</option>
                      </select>
                    </div>
                  )}
                  {modalModel === 'GPT Image 2' && (
                    <p className="text-[11px] text-gray-400 -mt-1">GPT Image 2 siempre genera en calidad alta y máxima fidelidad — no es configurable.</p>
                  )}
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-700 block">Tamaño de Imagen</label>
                    <select
                      value={modalImageSize}
                      onChange={(e) => setModalImageSize(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                    >
                      {modalModel !== 'GPT Image 2' && <option value="Automático">Automático</option>}
                      {modalModel !== 'GPT Image 2' && <option value="1024x1024">1024x1024 (cuadrado)</option>}
                      <option value="1536x1024">1536x1024 (horizontal)</option>
                      <option value="1024x1536">1024x1536 (vertical)</option>
                    </select>
                  </div>
                </>
              )}

              {modalMode === 'Editar imagen' && (
                <>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-700 block">Mensaje de Usuario</label>
                    <CufAutocompleteTextarea
                      value={modalUserMessage}
                      onChange={setModalUserMessage}
                      cufs={cufs}
                      rows={1}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 resize-none font-sans"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-700 block">Modelo</label>
                    <select
                      value={modalModel}
                      onChange={(e) => setModalModel(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                    >
                      <option value="GPT Image 1">GPT Image 1</option>
                      <option value="GPT Image 2">GPT Image 2</option>
                    </select>
                  </div>
                  {modalModel === 'GPT Image 2' && (
                    <>
                      <p className="text-[11px] text-gray-400 -mt-1">GPT Image 2 siempre edita en calidad alta y máxima fidelidad al original — no es configurable.</p>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-gray-700 block">Tamaño de Imagen</label>
                        <select
                          value={modalImageSize}
                          onChange={(e) => setModalImageSize(e.target.value)}
                          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                        >
                          <option value="1536x1024">1536x1024 (horizontal)</option>
                          <option value="1024x1536">1024x1536 (vertical)</option>
                        </select>
                      </div>
                    </>
                  )}
                </>
              )}

              {modalMode === 'Extraer datos' && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 block">Tipo de entrada</label>
                  <select
                    value={modalInputType}
                    onChange={(e) => setModalInputType(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                  >
                    <option value="Texto">Texto</option>
                    <option value="Imagen">Imagen</option>
                    <option value="Archivo">Archivo</option>
                  </select>
                </div>
              )}

              {modalMode === 'Extraer datos' && modalInputType !== 'Texto' && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 block">{modalInputType}</label>
                  <select
                    value={modalImageCufKey}
                    onChange={(e) => setModalImageCufKey(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                  >
                    <option value="">-- Seleccionar Campo --</option>
                    <option value="imagen_recibida">imagen_recibida (última imagen recibida por WhatsApp)</option>
                    {cufs.filter(c => c.key !== 'imagen_recibida').map(c => (
                      <option key={c.key} value={c.key}>{c.key}</option>
                    ))}
                  </select>
                </div>
              )}

              {availableAIProviders.length > 0 && (modalMode === 'Generar texto' || modalMode === 'Extraer datos') && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 block">Modelo</label>
                  <select
                    value={modalModel}
                    onChange={(e) => setModalModel(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                  >
                    {(getProvider(modalProvider)?.models || []).map(m => (
                      <option key={m.id} value={m.id}>{m.label}</option>
                    ))}
                  </select>
                </div>
              )}

              {modalMode === 'Generar texto' && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 block">
                    Información de la empresa (Prompt) <span className="text-gray-400 font-normal select-none">(Opcional)</span>
                  </label>
                  <CufAutocompleteTextarea
                    value={modalPrompt}
                    onChange={setModalPrompt}
                    cufs={cufs}
                    calendars={smartCalendars}
                    mediaFolders={smartMediaFolders}
                    mediaImages={smartMediaImages}
                    triggers={aiTriggers}
                    rows={8}
                    className="w-full border border-gray-300 rounded-lg p-2.5 pr-7 text-[11px] text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 font-sans leading-relaxed resize-y max-h-[45vh]"
                  />
                  {smartCalendars.length > 0 && (
                    <p className="text-[9px] text-gray-400">Escribe "[" para referirte a un calendario de Calendario Inteligente por su nombre exacto.</p>
                  )}
                  {smartImagesEnabled && (
                    <p className="text-[9px] text-gray-400">Escribe "*+" para mandar toda una carpeta de Medios, o "**" para mandar una imagen específica — dile al prompt cuándo usarlas (ej. "si preguntan por DJ, manda *+DJ BASICO*+").</p>
                  )}
                  {aiTriggers.length > 0 && (
                    <p className="text-[9px] text-gray-400">Escribe "[[[" para mencionar un Disparador de IA por su nombre exacto.</p>
                  )}

                  <div className="mt-3 pt-3 border-t border-gray-100 space-y-2">
                    <div>
                      <label className="text-[10px] font-bold text-gray-700 block">Bloques de catálogo (opcional)</label>
                      <p className="text-[9.5px] text-gray-400 font-medium mt-0.5">
                        Para prompts grandes: divide la información específica de servicios/productos en bloques con su propio título y descripción. Antes de responder, esta acción decide qué bloques aplican a la conversación (puede ser más de uno, ej. si el cliente cotiza varios servicios) y solo manda esos — no el prompt completo — ahorrando tokens sin perder de vista lo de arriba (rol, reglas, formato). Sin bloques configurados, todo sigue funcionando exactamente igual que ahora.
                      </p>
                    </div>

                    {modalPromptBlocks.map((block) => {
                      const isOpen = modalShowBlockEditor === block.id
                      return (
                        <div key={block.id} className="border border-gray-150 rounded-xl overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setModalShowBlockEditor(isOpen ? null : block.id)}
                            className="w-full flex items-center justify-between gap-2 bg-gray-50 px-3 py-2 hover:bg-gray-100 transition-colors"
                          >
                            <span className="flex items-center gap-1.5 min-w-0 text-[10.5px] font-bold text-gray-700">
                              {isOpen ? <ChevronDown size={12} className="shrink-0" /> : <ChevronRight size={12} className="shrink-0" />}
                              <span className="truncate">{block.title.trim() || 'Bloque sin título'}</span>
                            </span>
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={(e) => { e.stopPropagation(); removePromptBlock(block.id) }}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); removePromptBlock(block.id) } }}
                              title="Eliminar bloque"
                              className="shrink-0 text-gray-350 hover:text-red-500 p-1 rounded-lg hover:bg-white transition-colors"
                            >
                              <Trash2 size={12} />
                            </span>
                          </button>
                          {isOpen && (
                            <div className="p-3 space-y-2.5 bg-white">
                              <div>
                                <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Título</label>
                                <input
                                  type="text"
                                  value={block.title}
                                  onChange={(e) => updatePromptBlock(block.id, { title: e.target.value })}
                                  placeholder="Ej. Servicios de Mobiliario (Sillas y Mesas)"
                                  className="w-full mt-1 border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] text-gray-800 focus:outline-none focus:border-yellow-500"
                                />
                              </div>
                              <div>
                                <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Descripción</label>
                                <p className="text-[9.5px] text-gray-400 mt-0.5 mb-1">De qué trata este bloque, para que decida cuándo cargarlo — entre más clara, mejor decide.</p>
                                <input
                                  type="text"
                                  value={block.description}
                                  onChange={(e) => updatePromptBlock(block.id, { description: e.target.value })}
                                  placeholder="Ej. Precios y reglas de envío a domicilio."
                                  className="w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] text-gray-800 focus:outline-none focus:border-yellow-500"
                                />
                              </div>
                              <div>
                                <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Palabras que disparan este bloque</label>
                                <p className="text-[9.5px] text-gray-400 mt-0.5 mb-1">Separadas por coma. En cuanto el cliente menciona una, se carga este bloque (y solo los bloques que mencione; pueden dispararse varios a la vez). Ej. <code>mesero, bartender, mixólogo</code>. Termina en * para aceptar variantes: <code>mes*</code> cubre mesa y mesas. Sin palabras, la IA decide si el bloque aplica.</p>
                                <input
                                  type="text"
                                  value={block.keywords || ''}
                                  onChange={(e) => updatePromptBlock(block.id, { keywords: e.target.value })}
                                  placeholder="Ej. mesero*, bartender*, barman, mixólogo*"
                                  className="w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] text-gray-800 focus:outline-none focus:border-yellow-500"
                                />
                              </div>
                              <label className="flex items-start gap-2 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={block.alwaysInclude === true}
                                  onChange={(e) => updatePromptBlock(block.id, { alwaysInclude: e.target.checked })}
                                  className="mt-0.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                                />
                                <span className="text-[10px] font-semibold text-gray-600 leading-snug">Incluir siempre en cada respuesta <span className="font-normal text-gray-400">(para los servicios principales: no depende de que la IA lo detecte, pero cuesta más tokens)</span></span>
                              </label>
                              <div>
                                <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Contenido</label>
                                <textarea
                                  value={block.content}
                                  onChange={(e) => updatePromptBlock(block.id, { content: e.target.value })}
                                  rows={6}
                                  placeholder="El texto real de este bloque — solo se manda a la IA cuando el bloque fue seleccionado."
                                  className="w-full mt-1 border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] text-gray-800 focus:outline-none focus:border-yellow-500 resize-y"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    })}

                    <button
                      type="button"
                      onClick={addPromptBlock}
                      className="flex items-center gap-1.5 text-[10px] font-bold text-indigo-600 hover:text-indigo-800 transition-colors"
                    >
                      <Plus size={12} /> Agregar bloque
                    </button>
                  </div>
                </div>
              )}

              {modalMode === 'Extraer datos' && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 block">
                    Instrucciones de extracción <span className="text-gray-400 font-normal select-none">(Opcional)</span>
                  </label>
                  <CufAutocompleteTextarea
                    value={modalPrompt}
                    onChange={setModalPrompt}
                    cufs={cufs}
                    rows={4}
                    placeholder="Ej: Extrae los datos de contacto que mencione el usuario."
                    className="w-full border border-gray-300 rounded-lg p-2.5 text-[11px] text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 font-sans leading-relaxed resize-y max-h-40"
                  />
                </div>
              )}

              {modalMode === 'Generar texto' && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 block">Mensaje de Usuario</label>
                  <CufAutocompleteTextarea
                    value={modalUserMessage}
                    onChange={setModalUserMessage}
                    cufs={cufs}
                    rows={1}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 resize-none font-sans"
                  />
                </div>
              )}

              {modalMode === 'Extraer datos' && (
                <div className="space-y-1">
                  <div className="flex justify-between items-center mb-0.5">
                    <label className="text-xs font-semibold text-gray-700 block">Campos a extraer</label>
                  </div>
                  <div className="space-y-2">
                    {modalExtractFields.map((f, idx) => (
                      <div key={f.id} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={f.label}
                          onChange={(e) => setModalExtractFields(prev => prev.map(x => x.id === f.id ? { ...x, label: e.target.value } : x))}
                          placeholder="Ej: Dirección Email"
                          className="flex-1 min-w-0 border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500"
                        />
                        <span className="text-gray-400 shrink-0">→</span>
                        <select
                          value={f.cufKey}
                          onChange={(e) => setModalExtractFields(prev => prev.map(x => x.id === f.id ? { ...x, cufKey: e.target.value } : x))}
                          className="flex-1 min-w-0 border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                        >
                          <option value="">Campos Personalizado</option>
                          {cufs.map(c => (
                            <option key={c.key} value={c.key}>{c.key}</option>
                          ))}
                        </select>
                        {modalExtractFields.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setModalExtractFields(prev => prev.filter(x => x.id !== f.id))}
                            className="shrink-0 text-gray-400 hover:text-red-500"
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setModalExtractFields(prev => [...prev, { id: `ef_${Date.now()}`, label: '', cufKey: '' }])}
                    className="w-full py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold text-xs rounded-lg transition-colors mt-1"
                  >
                    Añadir Nuevo
                  </button>
                </div>
              )}

              {modalMode !== 'Extraer datos' && (
                <div className="space-y-1">
                  <div className="flex justify-between items-center mb-0.5">
                    <label className="text-xs font-semibold text-gray-700 block">Guardar respuesta en un campo personalizado.</label>
                    <button
                      type="button"
                      onClick={() => {
                        const key = prompt('Nombre del nuevo campo (CUF):')
                        if (key) {
                          const cleanKey = key.trim().toLowerCase().replace(/\s+/g, '_')
                          useChatbotStore.getState().addCuf(cleanKey, 'text')
                          setModalCufKey(cleanKey)
                        }
                      }}
                      className="text-blue-500 text-[10px] font-bold hover:underline"
                    >
                      Añadir Nuevo
                    </button>
                  </div>
                  <select
                    value={modalCufKey}
                    onChange={(e) => setModalCufKey(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                  >
                    <option value="">-- Seleccionar Campo --</option>
                    {cufs.map(c => (
                      <option key={c.key} value={c.key}>{c.key}</option>
                    ))}
                  </select>
                </div>
              )}

              {modalMode === 'Generar texto' && (
                <>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-700 block">
                      Disparador IA <span className="text-gray-400 font-normal select-none">(Opcional)</span>
                    </label>
                    <div className="flex flex-wrap gap-1.5 p-2 border border-gray-300 rounded-lg bg-white min-h-[38px] items-center">
                      {modalAiTools.map((tool) => (
                        <span key={tool} className="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-lg px-2 py-0.5 text-xs text-gray-600 font-medium select-none">
                          {tool}
                          <button
                            type="button"
                            onClick={() => setModalAiTools(prev => prev.filter(t => t !== tool))}
                            className="text-gray-400 hover:text-red-500 rounded-full w-3.5 h-3.5 flex items-center justify-center transition-colors ml-0.5 font-bold"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                      <select
                        value=""
                        onChange={(e) => {
                          const selected = e.target.value
                          if (selected && !modalAiTools.includes(selected)) {
                            setModalAiTools(prev => [...prev, selected])
                          }
                        }}
                        className="flex-1 bg-transparent text-xs text-gray-500 border-none outline-none focus:ring-0 min-w-[120px] cursor-pointer"
                      >
                        <option value="" disabled>Añadir herramienta...</option>
                        {aiTriggers
                          .filter(trig => !modalAiTools.includes(trig.name))
                          .map((trig) => (
                            <option key={trig.id} value={trig.name}>
                              {trig.name}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-700 block">Recordar conversación</label>
                    <select
                      value={modalRememberConv}
                      onChange={(e) => setModalRememberConv(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                    >
                      <option value="Sí">Sí</option>
                      <option value="No">No</option>
                    </select>
                  </div>

                  {Boolean(activeBot?.settings?.prestashopUrl && activeBot?.settings?.prestashopApiKey) && (
                    <div className="space-y-1">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={modalUsePrestashop}
                          onChange={(e) => setModalUsePrestashop(e.target.checked)}
                          className="nodrag rounded border-gray-300 text-yellow-600 focus:ring-yellow-500"
                        />
                        <span className="text-xs font-semibold text-gray-700">🛒 Conectar con PrestaShop</span>
                      </label>
                      <p className="text-[10px] text-gray-500 pl-6">
                        La IA podrá buscar pedidos y productos en tu tienda por su cuenta, cuantas veces lo necesite, y responder con esa información.
                      </p>
                    </div>
                  )}

                  {Boolean(activeBot?.settings?.skydropxClientId && activeBot?.settings?.skydropxClientSecret) && (
                    <div className="space-y-1">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={modalUseSkydropxQuote}
                          onChange={(e) => setModalUseSkydropxQuote(e.target.checked)}
                          className="nodrag rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                        />
                        <span className="text-xs font-semibold text-gray-700">📦 Cotizar envío (Skydropx)</span>
                      </label>
                      <p className="text-[10px] text-gray-500 pl-6">
                        La IA podrá cotizar el costo real de un envío (tarifas, sin costo — nunca compra ni genera guías) y decírselo al cliente.
                      </p>
                      <label className="flex items-center gap-2 cursor-pointer select-none pt-1">
                        <input
                          type="checkbox"
                          checked={modalUseSkydropxTrack}
                          onChange={(e) => setModalUseSkydropxTrack(e.target.checked)}
                          className="nodrag rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                        />
                        <span className="text-xs font-semibold text-gray-700">🔍 Rastrear envío (Skydropx)</span>
                      </label>
                      <p className="text-[10px] text-gray-500 pl-6">
                        La IA podrá rastrear un envío por su número de guía y decirle al cliente su estado actual.
                      </p>
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-700 block">Temperatura</label>
                    <div className="flex border border-gray-300 rounded-lg overflow-hidden w-full bg-white select-none items-center">
                      <button
                        type="button"
                        onClick={() => setModalTemp(prev => Math.max(0, Math.round((prev - 0.1) * 10) / 10))}
                        className="px-4 py-1.5 bg-gray-50 border-r border-gray-300 text-gray-500 hover:bg-gray-100 font-semibold text-lg"
                      >
                        −
                      </button>
                      <div className="flex-1 text-center text-xs text-gray-700 bg-white py-2 font-medium">
                        {modalTemp}
                      </div>
                      <button
                        type="button"
                        onClick={() => setModalTemp(prev => Math.min(1, Math.round((prev + 0.1) * 10) / 10))}
                        className="px-4 py-1.5 bg-gray-50 border-l border-gray-300 text-gray-500 hover:bg-gray-100 font-semibold text-lg"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-700 block">
                      Maximum number of output tokens <span className="text-gray-400 font-normal select-none">(Opcional)</span>
                    </label>
                    <div className="flex border border-gray-300 rounded-lg overflow-hidden w-full bg-white select-none items-center">
                      <button
                        type="button"
                        onClick={() => setModalMaxTok(prev => Math.max(1, prev - 50))}
                        className="px-4 py-1.5 bg-gray-50 border-r border-gray-300 text-gray-500 hover:bg-gray-100 font-semibold text-lg shrink-0"
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min={1}
                        value={modalMaxTok}
                        onChange={(e) => {
                          const val = Number(e.target.value)
                          setModalMaxTok(Number.isFinite(val) ? val : 0)
                        }}
                        onBlur={() => setModalMaxTok(prev => Math.max(1, Math.round(prev) || 1))}
                        className="flex-1 min-w-0 text-center text-xs text-gray-700 bg-white py-2 font-medium focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                      <button
                        type="button"
                        onClick={() => setModalMaxTok(prev => prev + 50)}
                        className="px-4 py-1.5 bg-gray-50 border-l border-gray-300 text-gray-500 hover:bg-gray-100 font-semibold text-lg shrink-0"
                      >
                        +
                      </button>
                    </div>
                    <p className="text-[9.5px] text-gray-400 mt-1">Cuántos tokens puede usar la IA para redactar su respuesta — si un mensaje se corta o el bot se queda sin contestar en conversaciones largas/con muchas reglas, sube este valor.</p>
                  </div>
                </>
              )}

            </div>

            <div className="flex justify-between items-center px-6 py-4 border-t border-gray-100 bg-gray-50 shrink-0 select-none">
              <button
                type="button"
                onClick={() => setEditingAction(null)}
                className="px-5 py-2.5 border border-gray-300 rounded-xl text-xs font-semibold text-gray-700 bg-white hover:bg-gray-50 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={saveModalChanges}
                className="px-6 py-2.5 bg-[#FFC915] hover:bg-[#E2B20F] text-black font-bold text-xs rounded-xl shadow transition-colors"
              >
                Guardar
              </button>
            </div>

          </div>
        </div>
      )}

      {editingCufAction && (
        <div className="nodrag fixed inset-0 bg-black/60 backdrop-blur-[2px] z-[9999] flex items-center justify-center p-4 select-text">
          <div className="bg-white rounded-2xl w-[460px] flex flex-col shadow-2xl text-gray-800 border border-gray-200 overflow-hidden font-sans">

            <div className="flex justify-between items-center px-6 py-5 border-b border-gray-100 shrink-0 select-none">
              <span className="w-5" />
              <h3 className="text-sm font-bold text-gray-700 mx-auto">Establecer Campo Personalizado</h3>
              <button
                type="button"
                onClick={() => setEditingCufAction(null)}
                className="text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-lg hover:bg-gray-100"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="px-6 py-5 space-y-5 text-xs select-text">

              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-semibold text-gray-700 block">Campos Personalizado</label>
                  <button
                    type="button"
                    onClick={() => {
                      const name = prompt('Nombre del nuevo campo (CUF):')
                      if (name) {
                        const cleanKey = name.trim().toLowerCase().replace(/\s+/g, '_')
                        useChatbotStore.getState().addCuf(cleanKey, 'text')
                        setCufModalKey(cleanKey)
                      }
                    }}
                    className="text-[#3b82f6] hover:text-blue-700 text-xs font-semibold transition-colors"
                  >
                    Añadir Nuevo
                  </button>
                </div>
                <select
                  value={cufModalKey}
                  onChange={(e) => setCufModalKey(e.target.value)}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                >
                  <option value="">-- Seleccionar Campo --</option>
                  {cufs.map(c => (
                    <option key={c.key} value={c.key}>{c.key}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700 block">Operación</label>
                <select
                  value={cufModalOp}
                  onChange={(e) => setCufModalOp(e.target.value)}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                >
                  <option value="Asignar A">Asignar A</option>
                  <option value="Anexar al final">Anexar al final</option>
                  <option value="Anexar al inicio">Anexar al inicio</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700 block">Valor</label>
                <CufAutocompleteTextarea
                  value={cufModalVal}
                  onChange={setCufModalVal}
                  cufs={cufs}
                  rows={4}
                  placeholder="{{last_input}}"
                  className="w-full border border-gray-200 rounded-lg p-2.5 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 font-sans resize-y min-h-[80px]"
                />
              </div>

            </div>

            <div className="flex justify-between items-center px-6 py-4 border-t border-gray-100 bg-white shrink-0 select-none">
              <button
                type="button"
                onClick={() => setEditingCufAction(null)}
                className="px-5 py-2 border border-gray-200 rounded-lg text-xs font-semibold text-gray-500 bg-white hover:bg-gray-50 hover:text-gray-700 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={saveCufModalChanges}
                className="px-8 py-2 bg-[#FFD400] hover:bg-[#E2B20F] text-black font-bold text-xs rounded-lg shadow transition-colors"
              >
                Guardar
              </button>
            </div>

          </div>
        </div>
      )}

      {editingSheetsAction && (
        <div className="nodrag fixed inset-0 bg-black/60 backdrop-blur-[2px] z-[9999] flex items-center justify-center p-4 select-text">
          <div className="bg-white rounded-2xl w-[560px] max-h-[90vh] flex flex-col shadow-2xl text-gray-800 border border-gray-200 overflow-hidden font-sans">

            <div className="flex justify-between items-center px-6 py-5 border-b border-gray-100 shrink-0 select-none">
              <span className="w-5" />
              <h3 className="text-sm font-bold text-gray-700 mx-auto">Google Sheets</h3>
              <button
                type="button"
                onClick={() => setEditingSheetsAction(null)}
                className="text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-lg hover:bg-gray-100"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-xs text-left">

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700 block">Acciones</label>
                <select
                  value={sheetsModalAction}
                  onChange={(e) => setSheetsModalAction(e.target.value)}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-xs text-gray-750 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                >
                  <option value="Enviar datos">Enviar datos</option>
                  <option value="Obtener Fila">Obtener Fila</option>
                  <option value="Actualizar Fila">Actualizar Fila</option>
                  <option value="Obtener múltiples filas">Obtener múltiples filas</option>
                  <option value="Vaciar Fila">Vaciar Fila</option>
                  <option value="Obtener Fila Aleatoria">Obtener Fila Aleatoria</option>
                  <option value="Generar galería dinámica desde cualquier hoja de Google">Generar galería dinámica desde cualquier hoja de Google</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between items-center mb-0.5">
                  <label className="text-xs font-semibold text-gray-700 block">Hoja de cálculo</label>
                  <button
                    type="button"
                    onClick={() => setShowBuilderAddSheetModal(true)}
                    className="text-[#3b82f6] hover:text-blue-755 text-xs font-bold transition-colors"
                  >
                    Añadir Nuevo
                  </button>
                </div>
                <select
                  value={sheetsModalSheetId}
                  onChange={(e) => {
                    setSheetsModalSheetId(e.target.value)
                    setSheetColumns([])
                    setColMapping({})
                    setSheetTabs([])
                    setSheetsModalTabName('')
                    if (e.target.value) fetchSheetTabs(e.target.value)
                  }}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-xs text-gray-750 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                >
                  <option value="">-- Seleccionar Hoja --</option>
                  {googleSheetsList.map((s: any) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700 block">
                  Hoja de trabajo
                  {sheetTabs.length === 0 && (
                    <span className="text-gray-400 font-normal ml-1">(Opcional — vacío = primera pestaña)</span>
                  )}
                </label>
                <div className="flex items-center gap-2">
                  {sheetTabs.length > 0 ? (
                    <select
                      value={sheetsModalTabName}
                      onChange={(e) => {
                        setSheetsModalTabName(e.target.value)
                        if (sheetsModalSheetId) fetchSheetColumns(sheetsModalSheetId, e.target.value)
                      }}
                      className="flex-1 border border-gray-200 rounded-lg px-3 py-2.5 text-xs text-gray-750 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                    >
                      {sheetTabs.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={sheetsModalTabName}
                      onChange={(e) => setSheetsModalTabName(e.target.value)}
                      onBlur={() => sheetsModalSheetId && fetchSheetColumns(sheetsModalSheetId, sheetsModalTabName)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && sheetsModalSheetId) fetchSheetColumns(sheetsModalSheetId, sheetsModalTabName) }}
                      placeholder="Ej: COMPETENCIA (dejar vacío para auto-detectar)"
                      className="flex-1 border border-gray-200 rounded-lg px-3 py-2.5 text-xs text-gray-750 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500"
                    />
                  )}
                  {sheetColumnsLoading && (
                    <span className="text-[10px] text-yellow-500 animate-pulse whitespace-nowrap">Cargando...</span>
                  )}
                </div>
              </div>

              {sheetColumnsError && (
                <p className="text-[10px] text-red-500 font-medium">{sheetColumnsError}</p>
              )}

              {['Obtener Fila', 'Actualizar Fila', 'Obtener múltiples filas', 'Vaciar Fila', 'Obtener Fila Aleatoria', 'Generar galería dinámica desde cualquier hoja de Google'].includes(sheetsModalAction) && sheetColumns.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5">
                    <label className="text-xs font-semibold text-gray-700">Lookup Columns</label>
                    <span className="text-[10px] text-yellow-500 font-semibold">
                      {['Vaciar Fila', 'Generar galería dinámica desde cualquier hoja de Google'].includes(sheetsModalAction)
                        ? 'Devuelve las filas que coinciden con alguno de los filtros.'
                        : 'Devuelve las filas que coinciden con todos los filtros.'}
                    </span>
                  </div>
                  {lookupFilters.map((f, i) => (
                    <div key={i} className="flex gap-1.5 items-center">
                      <select
                        value={f.col}
                        onChange={e => { const lf = [...lookupFilters]; lf[i] = {...lf[i], col: e.target.value}; setLookupFilters(lf) }}
                        className="flex-1 border border-gray-200 rounded px-2 py-1.5 text-[10px] bg-white focus:outline-none"
                      >
                        {sheetColumns.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                      <select
                        value={f.op}
                        onChange={e => { const lf = [...lookupFilters]; lf[i] = {...lf[i], op: e.target.value}; setLookupFilters(lf) }}
                        className="w-24 border border-gray-200 rounded px-2 py-1.5 text-[10px] bg-white focus:outline-none"
                      >
                        <option value="Es">Es</option>
                        <option value="No Es">No Es</option>
                        <option value="Mayor o Igual A">Mayor o Igual A</option>
                        <option value="Menor o Igual A">Menor o Igual A</option>
                        <option value="Mayor que">Mayor que</option>
                        <option value="Menor Que">Menor Que</option>
                        <option value="Contiene">Contiene</option>
                        <option value="No contiene">No contiene</option>
                        <option value="Empieza Por">Empieza Por</option>
                        <option value="Termina en">Termina en</option>
                      </select>
                      <input
                        type="text"
                        value={f.val}
                        onChange={e => { const lf = [...lookupFilters]; lf[i] = {...lf[i], val: e.target.value}; setLookupFilters(lf) }}
                        placeholder="Valor..."
                        className="flex-1 border border-gray-200 rounded px-2 py-1.5 text-[10px] bg-white focus:outline-none"
                      />
                      <button type="button" onClick={() => setLookupFilters(lookupFilters.filter((_, j) => j !== i))} className="text-red-400 hover:text-red-600 font-bold text-xs px-1">✕</button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setLookupFilters([...lookupFilters, { col: sheetColumns[0] || '', op: 'Es', val: '' }])}
                    className="w-full border border-dashed border-gray-300 text-gray-500 hover:text-gray-700 py-1.5 rounded-lg text-[10px] font-semibold transition-colors"
                  >
                    + Filter
                  </button>
                </div>
              )}

              {sheetColumns.length > 0 && !['Obtener múltiples filas', 'Vaciar Fila', 'Generar galería dinámica desde cualquier hoja de Google'].includes(sheetsModalAction) && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Campos Personalizado</span>
                    <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider text-right">Títulos de columnas de Google</span>
                  </div>
                  {sheetColumns.map((col) => (
                    <div key={col} className="flex items-center gap-2">
                      <select
                        value={colMapping[col] || ''}
                        onChange={e => setColMapping({...colMapping, [col]: e.target.value})}
                        className="flex-1 border border-gray-200 rounded px-2 py-1.5 text-[10px] bg-white focus:outline-none cursor-pointer text-gray-700"
                      >
                        <option value="">---</option>
                        <option value="{{whatsapp_id}}">WhatsApp ID</option>
                        <option value="{{full_name}}">Nombre completo</option>
                        <option value="{{phone}}">Teléfono</option>
                        <option value="{{email}}">Email</option>
                        <option value="{{last_input}}">Último mensaje</option>
                        <option value="{{date}}">Fecha</option>
                        <option value="{{time}}">Hora</option>
                        {cufs.map((c: any) => (
                          <option key={c.key} value={`{{${c.key}}}`}>{c.key}</option>
                        ))}
                      </select>
                      <span className="text-gray-400 text-sm">←</span>
                      <input
                        readOnly
                        value={col}
                        className="flex-1 border border-gray-200 rounded px-2 py-1.5 text-[10px] bg-gray-50 text-gray-500 focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              )}

              {sheetsModalAction === 'Obtener múltiples filas' && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-gray-700 block">Número máximo de filas a devolver</label>
                    <input
                      type="number"
                      min={1}
                      value={sheetsModalMaxRows}
                      onChange={(e) => setSheetsModalMaxRows(e.target.value)}
                      placeholder="Ej: 10"
                      className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-xs text-gray-750 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center mb-0.5">
                      <label className="text-xs font-semibold text-gray-700 block">Guardar en Campo Personalizado</label>
                      <button
                        type="button"
                        onClick={() => {
                          const key = prompt('Nombre del nuevo campo (CUF):')
                          if (key) {
                            const cleanKey = key.trim().toLowerCase().replace(/\s+/g, '_')
                            useChatbotStore.getState().addCuf(cleanKey, 'text')
                            setSheetsModalSaveField(cleanKey)
                          }
                        }}
                        className="text-blue-500 text-[10px] font-bold hover:underline"
                      >
                        Añadir Nuevo
                      </button>
                    </div>
                    <select
                      value={sheetsModalSaveField}
                      onChange={(e) => setSheetsModalSaveField(e.target.value)}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-xs text-gray-750 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                    >
                      <option value="">-- Seleccionar Campo --</option>
                      {cufs.map((c: any) => (
                        <option key={c.key} value={c.key}>{c.key}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {sheetsModalAction === 'Generar galería dinámica desde cualquier hoja de Google' && (
                <div className="space-y-2">
                  <p className="text-[10px] text-gray-400">Utilizar índices de columna {'{{A}}'} {'{{B}}'} {'{{C}}'} ...</p>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-gray-700 block">Image URL</label>
                    <input
                      type="text"
                      value={galleryImageUrl}
                      onChange={(e) => setGalleryImageUrl(e.target.value)}
                      placeholder="{{C}}"
                      className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-xs text-gray-750 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500"
                    />
                  </div>

                  <div className="border border-gray-200 rounded-xl p-3 space-y-2 bg-gray-50/50">
                    <div className="w-full h-20 rounded-lg bg-gray-100 border border-gray-200 flex items-center justify-center text-gray-300">
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14M14 8h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                    </div>
                    <p className="text-xs font-semibold text-gray-700">{'{{A}}'}</p>
                    <p className="text-[11px] text-gray-500">{'{{B}}'}</p>

                    <input
                      type="text"
                      value={galleryCardUrl}
                      onChange={(e) => setGalleryCardUrl(e.target.value)}
                      placeholder="Card URL (optional)"
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-750 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500"
                    />

                    {galleryButtons.map((btn, i) => (
                      <div key={i} className="flex gap-1.5 items-center">
                        <input
                          type="text"
                          value={btn.label}
                          onChange={(e) => { const b = [...galleryButtons]; b[i] = { ...b[i], label: e.target.value }; setGalleryButtons(b) }}
                          placeholder="Texto del botón"
                          className="flex-1 border border-gray-200 rounded px-2 py-1.5 text-[10px] bg-white focus:outline-none"
                        />
                        <input
                          type="text"
                          value={btn.url}
                          onChange={(e) => { const b = [...galleryButtons]; b[i] = { ...b[i], url: e.target.value }; setGalleryButtons(b) }}
                          placeholder="URL o {{A}}"
                          className="flex-1 border border-gray-200 rounded px-2 py-1.5 text-[10px] bg-white focus:outline-none"
                        />
                        <button type="button" onClick={() => setGalleryButtons(galleryButtons.filter((_, j) => j !== i))} className="text-red-400 hover:text-red-600 font-bold text-xs px-1">✕</button>
                      </div>
                    ))}

                    <button
                      type="button"
                      onClick={() => setGalleryButtons([...galleryButtons, { label: '', url: '' }])}
                      className="w-full border border-dashed border-gray-300 text-gray-500 hover:text-gray-700 py-1.5 rounded-lg text-[10px] font-semibold transition-colors"
                    >
                      Añadir Botón
                    </button>
                  </div>
                </div>
              )}

              {!sheetColumnsLoading && sheetColumns.length === 0 && sheetsModalSheetId && !sheetColumnsError && (
                <div className="text-center py-4 text-[10px] text-gray-400">
                  Cargando columnas…
                </div>
              )}

            </div>

            <div className="flex justify-end items-center px-6 py-4 border-t border-gray-100 bg-gray-50 gap-3 shrink-0 select-none">
              <button
                type="button"
                onClick={() => setEditingSheetsAction(null)}
                className="px-5 py-2.5 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 bg-white hover:bg-gray-50 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={saveSheetsModalChanges}
                className="px-8 py-2.5 bg-[#FFD400] hover:bg-[#E2B20F] text-black font-bold text-xs rounded-xl shadow transition-colors"
              >
                Guardar
              </button>
            </div>

          </div>

          {showBuilderAddSheetModal && (
            <div className="fixed inset-0 bg-black/70 backdrop-blur-[1px] z-[10000] flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl w-[420px] flex flex-col shadow-2xl text-gray-800 border border-gray-200 overflow-hidden font-sans">

                <div className="flex justify-between items-center px-5 py-4 border-b border-gray-100 shrink-0">
                  <span className="w-5" />
                  <h3 className="text-sm font-bold text-gray-700 mx-auto">Añadir Nuevo</h3>
                  <button
                    type="button"
                    onClick={() => setShowBuilderAddSheetModal(false)}
                    className="text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-lg hover:bg-gray-100"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>

                <div className="px-5 py-4 space-y-3.5 text-xs text-left">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-700 block">Nombre</label>
                    <input
                      type="text"
                      value={builderNewSheetName}
                      onChange={(e) => setBuilderNewSheetName(e.target.value)}
                      placeholder="Ej: MAYORISTAS"
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-[#FFC915]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-700 block">Hoja de cálculo Enlace</label>
                    <input
                      type="text"
                      value={builderNewSheetUrl}
                      onChange={(e) => setBuilderNewSheetUrl(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-[#FFC915]"
                    />
                  </div>
                </div>

                <div className="flex justify-between items-center px-5 py-3 border-t border-gray-100 bg-gray-50 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowBuilderAddSheetModal(false)}
                    className="px-4 py-2 border border-gray-300 rounded-lg text-xs font-semibold text-gray-700 bg-white hover:bg-gray-50 transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleBuilderAddSheet}
                    className="px-5 py-2 bg-[#FFC915] hover:bg-[#E2B20F] text-black font-bold text-xs rounded-lg shadow transition-colors"
                  >
                    Continuar
                  </button>
                </div>

              </div>
            </div>
          )}
        </div>
      )}
    </NodeWrapper>
  )
}

export function WaitNode({ id, data }: { id: string; data: any }) {
  const updateNodeData = useChatbotStore((state) => state.updateNodeData)

  return (
    <NodeWrapper id={id} data={data} title="Esperar" icon={Clock} colorClass="text-blue-400 bg-blue-500/10 border-blue-500/20" borderClass="border-blue-500/20">
      <Handle type="target" position={Position.Top} className={TARGET_HANDLE_CLASS} />

      <div className="nodrag">
        <label className="text-[9px] uppercase tracking-wider text-gray-400 font-semibold mb-1 block">Retardo de Tiempo</label>
        <div className="flex gap-2">
          <input
            type="number"
            min={1}
            value={data.seconds || 10}
            onChange={(e) => updateNodeData(id, { seconds: Math.max(1, parseInt(e.target.value) || 1) })}
            className="nodrag w-20 bg-gray-100/50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none"
          />
          <div className="flex-1 bg-gray-100/50 border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-500 text-center font-bold">
            Segundos
          </div>
        </div>
      </div>

      <Handle type="source" position={Position.Bottom} className="w-3 h-3 bg-blue-500 border-2 border-[#12121a]" />
    </NodeWrapper>
  )
}

export function EmailNode({ id, data }: { id: string; data: any }) {
  const updateNodeData = useChatbotStore((state) => state.updateNodeData)

  return (
    <NodeWrapper id={id} data={data} title="Enviar Correo" icon={Mail} colorClass="text-emerald-600 bg-emerald-50/50 border-emerald-100" borderClass="border-emerald-100">
      <Handle type="target" position={Position.Top} className={TARGET_HANDLE_CLASS} />

      <div className="nodrag space-y-2">
        <div>
          <label className="text-[9px] uppercase tracking-wider text-gray-400 font-semibold mb-1 block">Destinatario (Email)</label>
          <input
            type="text"
            value={data.to || ''}
            onChange={(e) => updateNodeData(id, { to: e.target.value })}
            placeholder="Ej: {{email}}"
            className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-emerald-500/80"
          />
        </div>
        <div>
          <label className="text-[9px] uppercase tracking-wider text-gray-400 font-semibold mb-1 block">Asunto</label>
          <input
            type="text"
            value={data.subject || ''}
            onChange={(e) => updateNodeData(id, { subject: e.target.value })}
            placeholder="Ej: Registro Completo"
            className="nodrag w-full bg-gray-100/50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-emerald-500/80"
          />
        </div>
      </div>

      <Handle type="source" position={Position.Bottom} className="w-3 h-3 bg-emerald-500 border-2 border-[#12121a]" />
    </NodeWrapper>
  )
}

export function SplitNode({ id, data }: { id: string; data: any }) {
  const updateNodeData = useChatbotStore((state) => state.updateNodeData)

  const percentA = data.percentA || 50
  const percentB = 100 - percentA

  function handleSlider(val: number) {
    updateNodeData(id, { percentA: val, percentB: 100 - val })
  }

  return (
    <NodeWrapper id={id} data={data} title="Dividir Tráfico" icon={Split} colorClass="text-purple-600 bg-purple-50/50 border-purple-500/20" borderClass="border-purple-500/20">
      <Handle type="target" position={Position.Top} className={TARGET_HANDLE_CLASS} />

      <div className="nodrag space-y-2">
        <div className="flex justify-between items-center text-[10px] text-gray-500 font-bold mb-1">
          <span>Camino A: {percentA}%</span>
          <span>Camino B: {percentB}%</span>
        </div>

        <input
          type="range"
          min="0"
          max="100"
          value={percentA}
          onChange={(e) => handleSlider(parseInt(e.target.value))}
          className="nodrag w-full accent-indigo-500 bg-gray-200 h-1 rounded-lg appearance-none cursor-pointer"
        />

        <p className="text-[9px] text-gray-400 leading-normal mt-1">
          El bot distribuirá los contactos de manera aleatoria según las probabilidades configuradas.
        </p>
      </div>

      <div className="flex justify-between mt-3 text-[10px] text-gray-400 font-bold px-1 relative">
        <span>Camino A</span>
        <span>Camino B</span>
        <Handle
          type="source"
          position={Position.Bottom}
          id="pathA"
          style={{ left: '25%' }}
          className="w-3 h-3 bg-indigo-500 border-2 border-[#12121a]"
        />
        <Handle
          type="source"
          position={Position.Bottom}
          id="pathB"
          style={{ left: '75%' }}
          className="w-3 h-3 bg-purple-500 border-2 border-[#12121a]"
        />
      </div>
    </NodeWrapper>
  )
}

export const nodeTypes = {
  startNode: StartNode,
  messageNode: MessageNode,
  inputNode: InputNode,
  conditionNode: ConditionNode,
  aiNode: AiNode,
  actionsNode: ActionsNode,
  waitNode: WaitNode,
  emailNode: EmailNode,
  splitNode: SplitNode
}
