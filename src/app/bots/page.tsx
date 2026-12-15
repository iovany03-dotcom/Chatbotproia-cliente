'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore } from '@/lib/store'
import { getSimIdentity } from '@/lib/simIdentity'
import { v4 as uuidv4 } from 'uuid'
import {
  Plus,
  Search,
  MoreVertical,
  Edit3,
  Copy,
  Trash2,
  ArrowRight,
  GitBranch,
  Database,
  Tag,
  Calendar,
  Hash,
  CheckSquare,
  Type,
  FileText,
  X,
  Trash,
  Folder,
  FolderPlus,
  FolderInput,
  ChevronRight,
  Clock,
  ListChecks
} from 'lucide-react'

const ACTIVITY_FIELD_LABELS: Record<string, string> = {
  'quoter.enabled': 'Cotizador',
  'quoter.showBreakdown': 'Cotizador — Mostrar desglose por elemento',
  'pdfProposal.enabled': 'Propuesta PDF',
  'pdfProposal.saveFormalEnabled': 'Propuesta PDF — Hacer propuesta y guardar',
  'pdfProposal.emailFormalEnabled': 'Propuesta PDF — Enviar por correo',
  'aiTools.notifyAdmin': 'Notificar Administrador',
  'aiTools.notifyAdminOnEveryMessage': 'Notificar Administrador — cada mensaje nuevo',
  'aiTools.notifyUnansweredEnabled': 'Avisar de conversaciones sin respuesta',
  'aiTools.smartImages': 'Imágenes Inteligentes',
  'aiTools.followUp': 'Seguimiento',
  'emailAiRepliesEnabled': 'Respuestas de IA en el canal de Email'
}
function formatActivityField(path: string): string {
  return ACTIVITY_FIELD_LABELS[path] || path
}

export default function BotsListPage() {
  const {
    bots,
    flows,
    activeBotId,
    createBot,
    createFlow,
    duplicateFlow,
    deleteFlow,
    renameFlow,
    setFlowFolder,
    updateBotSettings,
    toggleFlowActive,
    toggleFlowInbox,
    initMockData,
    cufs: cufsRaw,
    addCuf,
    deleteCuf,
    contacts,
    updateContactTags,
    renameTag,
    simulatorErrors,
    clearSimulatorErrors,
    currentUserId
  } = useChatbotStore()

  const [activeTab, setActiveTab] = useState<'flows' | 'tags' | 'cufs' | 'errors' | 'activity'>('flows')

  const [serverErrors, setServerErrors] = useState<{ id: string; conversation_id: string | null; source: string; category: string; node_name: string | null; error_message: string; created_at: string }[]>([])
  const [serverErrorsLoading, setServerErrorsLoading] = useState(false)

  const [activityLog, setActivityLog] = useState<{ id: string; admin_name: string | null; admin_email: string | null; field_path: string; old_value: boolean | null; new_value: boolean; created_at: string }[]>([])
  const [activityLoading, setActivityLoading] = useState(false)

  const [searchTerm, setSearchTerm] = useState('')
  const [cufSearchTerm, setCufSearchTerm] = useState('')
  const [tagSearchTerm, setTagSearchTerm] = useState('')

  const [newBotName, setNewBotName] = useState('')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null)

  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null)
  const [isFolderModalOpen, setIsFolderModalOpen] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [moveMenuFlowId, setMoveMenuFlowId] = useState<string | null>(null)

  const [isCufModalOpen, setIsCufModalOpen] = useState(false)
  const [newCufKey, setNewCufKey] = useState('')
  const [newCufType, setNewCufType] = useState<'text' | 'number' | 'date' | 'datetime' | 'boolean' | 'long_text' | 'select'>('text')
  const [newCufDesc, setNewCufDesc] = useState('')

  const [newTagName, setNewTagName] = useState('')

  const router = useRouter()

  useEffect(() => {
    initMockData()
  }, [])

  useEffect(() => {
    if (activeTab !== 'errors' || !activeBotId) return
    let cancelled = false
    setServerErrorsLoading(true)
    fetch(`/api/bots/${activeBotId}/error-log`)
      .then(res => res.json())
      .then(data => { if (!cancelled) setServerErrors(data.errors || []) })
      .catch(() => { if (!cancelled) setServerErrors([]) })
      .finally(() => { if (!cancelled) setServerErrorsLoading(false) })
    return () => { cancelled = true }
  }, [activeTab, activeBotId])

  const handleDismissServerError = async (errorId: string) => {
    setServerErrors(prev => prev.filter(e => e.id !== errorId))
    try {
      await fetch(`/api/bots/${activeBotId}/error-log?errorId=${errorId}`, { method: 'DELETE' })
    } catch {}
  }

  useEffect(() => {
    if (activeTab !== 'activity' || !activeBotId) return
    let cancelled = false
    setActivityLoading(true)
    fetch(`/api/bots/${activeBotId}/activity-log`)
      .then(res => res.json())
      .then(data => { if (!cancelled) setActivityLog(data.entries || []) })
      .catch(() => { if (!cancelled) setActivityLog([]) })
      .finally(() => { if (!cancelled) setActivityLoading(false) })
    return () => { cancelled = true }
  }, [activeTab, activeBotId])

  function handleCreateFlow(e: React.FormEvent) {
    e.preventDefault()
    if (!newBotName.trim()) return
    let currentBotId = activeBotId || (bots[0]?.id)
    if (!currentBotId) {
      currentBotId = createBot('Chatbot Principal')
    }
    const id = createFlow(newBotName.trim(), currentBotId)
    setNewBotName('')
    setIsModalOpen(false)
    router.push(`/bots/${id}`)
  }

  function handleCreateCuf(e: React.FormEvent) {
    e.preventDefault()
    if (!newCufKey.trim()) return
    const cleanKey = newCufKey.trim().toLowerCase().replace(/\s+/g, '_')
    addCuf(cleanKey, newCufType, newCufDesc.trim())
    setNewCufKey('')
    setNewCufDesc('')
    setIsCufModalOpen(false)
  }

  function handleCreateTag(e: React.FormEvent) {
    e.preventDefault()
    if (!newTagName.trim() || !activeBotId) return
    const cleanTag = newTagName.trim()

    const { contactId } = getSimIdentity(activeBotId, currentUserId)
    const targetContact = contacts.find(c => c.id === contactId)
    const updatedTags = Array.from(new Set([...(targetContact?.tags || []), cleanTag]))
    updateContactTags(contactId, updatedTags)
    setNewTagName('')
  }

  function handleDeleteTag(tagName: string) {

    useChatbotStore.setState((state) => ({
      contacts: state.contacts.map(c => (c.bot_id && c.bot_id !== activeBotId) ? c : ({
        ...c,
        tags: (c.tags || []).filter(t => t !== tagName)
      }))
    }))
  }

  function handleRenameTag(tagName: string) {
    if (!activeBotId) return
    const name = prompt('Renombrar etiqueta:', tagName)
    if (!name || !name.trim() || name.trim() === tagName) return
    if (allTags.includes(name.trim())) {
      alert(`Ya existe una etiqueta llamada "${name.trim()}".`)
      return
    }
    renameTag(activeBotId, tagName, name.trim())
  }

  const activeBot = bots.find(b => b.id === activeBotId) || bots[0]
  const activeBotFlows = Object.values(flows || {}).filter(flow => flow.bot_id === (activeBotId || activeBot?.id))
  const flowFolders: { id: string; name: string }[] = activeBot?.settings?.flowFolders || []
  const filteredFlows = activeBotFlows
    .filter(flow => flow.name.toLowerCase().includes(searchTerm.toLowerCase()))
    .filter(flow => {
      if (selectedFolderId === null) return true
      if (selectedFolderId === '__none__') return !flow.folderId
      return flow.folderId === selectedFolderId
    })

  function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault()
    if (!newFolderName.trim() || !activeBot) return
    const newFolder = { id: uuidv4(), name: newFolderName.trim() }
    updateBotSettings(activeBot.id, { ...activeBot.settings, flowFolders: [...flowFolders, newFolder] })
    setNewFolderName('')
    setIsFolderModalOpen(false)
  }

  function handleRenameFolder(folderId: string, currentName: string) {
    if (!activeBot) return
    const name = prompt('Renombrar carpeta:', currentName)
    if (!name || !name.trim() || name.trim() === currentName) return
    updateBotSettings(activeBot.id, {
      ...activeBot.settings,
      flowFolders: flowFolders.map(f => f.id === folderId ? { ...f, name: name.trim() } : f)
    })
  }

  function handleDeleteFolder(folderId: string) {
    if (!activeBot) return
    if (!confirm('¿Eliminar esta carpeta? Los flujos dentro quedarán sin carpeta.')) return
    updateBotSettings(activeBot.id, {
      ...activeBot.settings,
      flowFolders: flowFolders.filter(f => f.id !== folderId)
    })
    activeBotFlows.filter(f => f.folderId === folderId).forEach(f => setFlowFolder(f.id, null))
    if (selectedFolderId === folderId) setSelectedFolderId(null)
  }

  const filteredCufs = (cufsRaw || [])
    .filter(cuf => !cuf.bot_id || cuf.bot_id === activeBotId)
    .filter(cuf =>
      cuf.key.toLowerCase().includes(cufSearchTerm.toLowerCase()) ||
      (cuf.description || '').toLowerCase().includes(cufSearchTerm.toLowerCase())
    )

  const allTags = Array.from(new Set(
    (contacts || [])
      .filter(c => !c.bot_id || c.bot_id === activeBotId)
      .flatMap(c => c.tags || [])
  ))

  const filteredTags = allTags.filter(tag =>
    tag.toLowerCase().includes(tagSearchTerm.toLowerCase())
  )

  const circleColors: Record<string, string> = {
    'ChatbotProIA': 'bg-[#FFD400]',
    'Confirmacion de cita': 'bg-blue-400',
    'OP comentarios': 'bg-sky-400',
    'default': 'bg-emerald-400'
  }

  const getCufIcon = (type: string) => {
    switch (type) {
      case 'number': return <Hash size={13} className="text-yellow-600" />
      case 'date': return <Calendar size={13} className="text-emerald-600" />
      case 'datetime': return <Clock size={13} className="text-emerald-600" />
      case 'boolean': return <CheckSquare size={13} className="text-purple-600" />
      case 'long_text': return <FileText size={13} className="text-blue-600" />
      case 'select': return <ListChecks size={13} className="text-pink-600" />
      default: return <Type size={13} className="text-indigo-600" />
    }
  }

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Sidebar />
      <Header />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-4 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)] relative z-10">

        <div className="absolute top-0 right-1/4 w-[500px] h-[300px] bg-indigo-50/20 rounded-full blur-[120px] pointer-events-none" />

        <div className="space-y-6">

          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight bg-gradient-to-r text-gray-900">
                Flujos de Conversación
              </h1>
              <p className="text-gray-400 text-[10px] mt-1 font-medium">
                Crea, edita y gestiona tus chatbots automatizados, etiquetas y variables.
              </p>
            </div>

            {activeTab === 'flows' && (
              <button
                onClick={() => setIsModalOpen(true)}
                className="flex items-center gap-1.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white px-4 py-2 rounded-xl text-xs font-semibold shadow-lg shadow-indigo-500/20 transition-all duration-200"
              >
                <Plus size={14} strokeWidth={2.5} />
                Crear Flujo
              </button>
            )}
            {activeTab === 'cufs' && (
              <button
                onClick={() => setIsCufModalOpen(true)}
                className="flex items-center gap-1.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white px-4 py-2 rounded-xl text-xs font-semibold shadow-lg shadow-indigo-500/20 transition-all duration-200"
              >
                <Plus size={14} strokeWidth={2.5} />
                Añadir CUF
              </button>
            )}
            {activeTab === 'errors' && (simulatorErrors || []).length > 0 && (
              <button
                onClick={clearSimulatorErrors}
                className="flex items-center gap-1.5 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 px-4 py-2 rounded-xl text-xs font-semibold transition-all duration-200"
              >
                <Trash size={14} strokeWidth={2.5} />
                Limpiar Logs
              </button>
            )}
          </div>

          <div className="flex border-b border-gray-150 gap-6 mb-6 select-none">
            <button
              onClick={() => setActiveTab('flows')}
              className={`pb-3 text-xs font-bold transition-all relative ${
                activeTab === 'flows' ? 'text-indigo-600' : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              Flujos
              {activeTab === 'flows' && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-500 rounded-full" />}
            </button>
            <button
              onClick={() => setActiveTab('tags')}
              className={`pb-3 text-xs font-bold transition-all relative ${
                activeTab === 'tags' ? 'text-indigo-600' : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              Etiquetas
              {activeTab === 'tags' && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-500 rounded-full" />}
            </button>
            <button
              onClick={() => setActiveTab('cufs')}
              className={`pb-3 text-xs font-bold transition-all relative ${
                activeTab === 'cufs' ? 'text-indigo-600' : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              CUFs
              {activeTab === 'cufs' && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-500 rounded-full" />}
            </button>
            <button
              onClick={() => setActiveTab('errors')}
              className={`pb-3 text-xs font-bold transition-all relative flex items-center ${
                activeTab === 'errors' ? 'text-indigo-600' : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              Registro de Errores
              {(simulatorErrors || []).length > 0 && (
                <span className="ml-1.5 px-1.5 py-0.5 text-[8.5px] font-extrabold bg-red-500 text-white rounded-full leading-none shrink-0">
                  {(simulatorErrors || []).length}
                </span>
              )}
              {activeTab === 'errors' && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-500 rounded-full" />}
            </button>
            <button
              onClick={() => setActiveTab('activity')}
              className={`pb-3 text-xs font-bold transition-all relative ${
                activeTab === 'activity' ? 'text-indigo-600' : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              Registro de Actividad
              {activeTab === 'activity' && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-500 rounded-full" />}
            </button>
          </div>

          <div className="w-full">

            {activeTab === 'flows' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2 select-none">
                  <button
                    onClick={() => setSelectedFolderId(null)}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-bold transition-colors ${
                      selectedFolderId === null ? 'bg-indigo-600 text-white' : 'bg-white border border-gray-150 text-gray-500 hover:bg-gray-50'
                    }`}
                  >
                    Todos
                  </button>
                  <button
                    onClick={() => setSelectedFolderId('__none__')}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-bold transition-colors ${
                      selectedFolderId === '__none__' ? 'bg-indigo-600 text-white' : 'bg-white border border-gray-150 text-gray-500 hover:bg-gray-50'
                    }`}
                  >
                    Sin carpeta
                  </button>
                  {flowFolders.map(folder => (
                    <div
                      key={folder.id}
                      className={`group flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                        selectedFolderId === folder.id ? 'bg-indigo-600 text-white' : 'bg-white border border-gray-150 text-gray-500 hover:bg-gray-50'
                      }`}
                      onClick={() => setSelectedFolderId(folder.id)}
                    >
                      <Folder size={11} />
                      <span onDoubleClick={(e) => { e.stopPropagation(); handleRenameFolder(folder.id, folder.name) }} title="Doble clic para renombrar">
                        {folder.name}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handleDeleteFolder(folder.id) }}
                        className={`p-0.5 rounded transition-colors ${
                          selectedFolderId === folder.id ? 'hover:bg-white/20 text-white/70 hover:text-white' : 'text-gray-300 hover:text-red-400 hover:bg-red-500/10'
                        }`}
                        title="Eliminar carpeta"
                      >
                        <X size={10} />
                      </button>
                    </div>
                  ))}
                  <button
                    onClick={() => setIsFolderModalOpen(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-bold text-indigo-600 border border-dashed border-indigo-200 hover:bg-indigo-50/50 transition-colors"
                  >
                    <FolderPlus size={11} />
                    Nueva Carpeta
                  </button>
                </div>

                <div className="relative w-full max-w-xs select-none">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={14} />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Buscar flujo..."
                    className="w-full bg-white border border-gray-150 rounded-xl pl-9 pr-4 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 transition-all"
                  />
                </div>

                <div className="bg-white border border-gray-150 rounded-2xl overflow-hidden shadow-xl">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs select-none">
                      <thead>
                        <tr className="border-b border-gray-150 bg-gray-50/50 text-gray-400 font-bold uppercase tracking-wider text-[9px]">
                          <th className="py-3.5 px-4 w-10 text-center">
                            <input type="checkbox" className="rounded bg-black/40 border-gray-200 text-indigo-600 focus:ring-0 focus:ring-offset-0 cursor-pointer" />
                          </th>
                          <th className="py-3.5 px-4">Nombre</th>
                          <th className="py-3.5 px-4">Carpeta</th>
                          <th className="py-3.5 px-4 text-center">Estado</th>
                          <th className="py-3.5 px-4 text-center">Bandeja</th>
                          <th className="py-3.5 px-4">Modificado</th>
                          <th className="py-3.5 px-4 w-16 text-center">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {filteredFlows.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-12 text-center text-gray-300">
                              No se encontraron flujos creados.
                            </td>
                          </tr>
                        ) : (
                          filteredFlows.map((flow, index) => {
                            const colorCircle = circleColors[flow.name] || circleColors['default']
                            const isLast = index === filteredFlows.length - 1
                            return (
                              <tr key={flow.id} className="hover:bg-gray-50/75 transition-all">
                                <td className="py-3.5 px-4 text-center">
                                  <input type="checkbox" className="rounded bg-black/40 border-gray-200 text-indigo-600 focus:ring-0 focus:ring-offset-0 cursor-pointer" />
                                </td>
                                <td className="py-3.5 px-4 font-semibold text-gray-900">
                                  <div className="flex items-center gap-2.5">
                                    <span className={`w-2 h-2 rounded-full ${colorCircle} shrink-0`} />
                                    <span
                                      onClick={() => router.push(`/bots/${flow.id}`)}
                                      className="hover:text-indigo-600 cursor-pointer transition-colors truncate max-w-[200px] md:max-w-[400px]"
                                      title={flow.name}
                                    >
                                      {flow.name}
                                    </span>
                                  </div>
                                </td>
                                <td className="py-3.5 px-4">
                                  {flow.folderId && flowFolders.find(f => f.id === flow.folderId) ? (
                                    <span className="inline-flex items-center gap-1 bg-gray-100 text-gray-500 px-2 py-1 rounded-md text-[9.5px] font-bold">
                                      <Folder size={10} />
                                      {flowFolders.find(f => f.id === flow.folderId)?.name}
                                    </span>
                                  ) : (
                                    <span className="text-gray-300 text-[9.5px]">—</span>
                                  )}
                                </td>
                                <td className="py-3.5 px-4 text-center">
                                  <button
                                    type="button"
                                    onClick={() => toggleFlowActive(flow.id)}
                                    className={`relative inline-flex h-4.5 w-9 shrink-0 cursor-pointer rounded-full border border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                                      flow.is_active ? 'bg-amber-400' : 'bg-gray-200'
                                    }`}
                                  >
                                    <span
                                      className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-black shadow ring-0 transition duration-200 ease-in-out ${
                                        flow.is_active ? 'translate-x-4.5' : 'translate-x-0 bg-white/70'
                                      }`}
                                    />
                                  </button>
                                </td>
                                <td className="py-3.5 px-4 text-center">
                                  <button
                                    type="button"
                                    onClick={() => toggleFlowInbox(flow.id)}
                                    className={`relative inline-flex h-4.5 w-9 shrink-0 cursor-pointer rounded-full border border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                                      flow.inbox_integration ? 'bg-amber-400' : 'bg-gray-200'
                                    }`}
                                  >
                                    <span
                                      className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-black shadow ring-0 transition duration-200 ease-in-out ${
                                        flow.inbox_integration ? 'translate-x-4.5' : 'translate-x-0 bg-white/70'
                                      }`}
                                    />
                                  </button>
                                </td>
                                <td className="py-3.5 px-4 text-gray-500 font-medium">
                                  {flow.modified_at || '2026-06-04'}
                                </td>
                                <td className="py-3.5 px-4 text-center relative">
                                  <button
                                    onClick={() => setActiveMenuId(activeMenuId === flow.id ? null : flow.id)}
                                    className="w-7 h-7 rounded-lg bg-gray-50 border border-gray-150 hover:bg-gray-150 text-gray-700 hover:text-indigo-650 flex items-center justify-center mx-auto transition-colors"
                                  >
                                    <MoreVertical size={13} />
                                  </button>
                                  {activeMenuId === flow.id && (
                                    <>
                                      <div className="fixed inset-0 z-30" onClick={() => { setActiveMenuId(null); setMoveMenuFlowId(null) }} />
                                      <div className={`absolute right-full mr-2 w-40 bg-white border border-gray-200 rounded-xl shadow-2xl py-1.5 z-40 text-left ${
                                        isLast ? 'bottom-0' : 'top-0'
                                      }`}>
                                        <button
                                          onClick={() => {
                                            setActiveMenuId(null)
                                            router.push(`/bots/${flow.id}`)
                                          }}
                                          className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-100 text-[10px] font-semibold text-gray-700 hover:text-indigo-650 transition-colors"
                                        >
                                          <Edit3 size={11} />
                                          Editar flujo
                                        </button>
                                        <button
                                          onClick={() => {
                                            setActiveMenuId(null)
                                            const newName = prompt('Renombrar flujo:', flow.name)
                                            if (newName && newName.trim() && newName.trim() !== flow.name) {
                                              renameFlow(flow.id, newName)
                                            }
                                          }}
                                          className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-100 text-[10px] font-semibold text-gray-700 hover:text-indigo-650 transition-colors"
                                        >
                                          <Type size={11} />
                                          Renombrar
                                        </button>
                                        <button
                                          onClick={() => {
                                            setActiveMenuId(null)
                                            duplicateFlow(flow.id)
                                          }}
                                          className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-gray-100 text-[10px] font-semibold text-gray-700 hover:text-indigo-650 transition-colors"
                                        >
                                          <Copy size={11} />
                                          Duplicar
                                        </button>
                                        <button
                                          onClick={() => setMoveMenuFlowId(moveMenuFlowId === flow.id ? null : flow.id)}
                                          className="w-full flex items-center justify-between gap-2 px-3 py-1.5 hover:bg-gray-100 text-[10px] font-semibold text-gray-700 hover:text-indigo-650 transition-colors"
                                        >
                                          <span className="flex items-center gap-2">
                                            <FolderInput size={11} />
                                            Mover a carpeta
                                          </span>
                                          <ChevronRight size={10} className={`transition-transform ${moveMenuFlowId === flow.id ? 'rotate-90' : ''}`} />
                                        </button>
                                        {moveMenuFlowId === flow.id && (
                                          <div className="max-h-32 overflow-y-auto border-y border-gray-100 py-1">
                                            <button
                                              onClick={() => { setFlowFolder(flow.id, null); setActiveMenuId(null); setMoveMenuFlowId(null) }}
                                              className="w-full text-left pl-7 pr-3 py-1 text-[9.5px] font-semibold text-gray-500 hover:bg-gray-100 transition-colors"
                                            >
                                              Sin carpeta
                                            </button>
                                            {flowFolders.length === 0 ? (
                                              <p className="pl-7 pr-3 py-1 text-[9px] text-gray-350 italic">Sin carpetas creadas</p>
                                            ) : (
                                              flowFolders.map(folder => (
                                                <button
                                                  key={folder.id}
                                                  onClick={() => { setFlowFolder(flow.id, folder.id); setActiveMenuId(null); setMoveMenuFlowId(null) }}
                                                  className="w-full text-left pl-7 pr-3 py-1 text-[9.5px] font-semibold text-gray-600 hover:bg-gray-100 truncate transition-colors"
                                                >
                                                  {folder.name}
                                                </button>
                                              ))
                                            )}
                                          </div>
                                        )}
                                        <button
                                          onClick={() => {
                                            setActiveMenuId(null)
                                            deleteFlow(flow.id)
                                          }}
                                          className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-500/10 text-[10px] font-semibold text-red-400 hover:text-red-350 transition-colors"
                                        >
                                          <Trash2 size={11} />
                                          Eliminar
                                        </button>
                                      </div>
                                    </>
                                  )}
                                </td>
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'tags' && (
              <div className="bg-white border border-gray-150 rounded-2xl p-6 shadow-xl space-y-6">
                <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
                  <div className="relative w-full max-w-xs">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={14} />
                    <input
                      type="text"
                      value={tagSearchTerm}
                      onChange={(e) => setTagSearchTerm(e.target.value)}
                      placeholder="Buscar etiqueta..."
                      className="w-full bg-[#f8f9fa] border border-gray-150 rounded-xl pl-9 pr-4 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 transition-all"
                    />
                  </div>

                  <form onSubmit={handleCreateTag} className="flex gap-2 w-full max-w-sm">
                    <input
                      type="text"
                      required
                      value={newTagName}
                      onChange={(e) => setNewTagName(e.target.value)}
                      placeholder="Nueva etiqueta (ej: Interesado, Soporte)..."
                      className="bg-[#f8f9fa] border border-gray-150 rounded-xl px-4 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 transition-colors flex-1"
                    />
                    <button
                      type="submit"
                      className="bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-xl text-xs font-bold transition-colors shrink-0"
                    >
                      Añadir Etiqueta
                    </button>
                  </form>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                  {filteredTags.length === 0 ? (
                    <p className="col-span-full text-xs text-gray-400 italic text-center py-12 bg-gray-50 border border-dashed border-gray-150 rounded-xl">
                      No se encontraron etiquetas registradas en el CRM.
                    </p>
                  ) : (
                    filteredTags.map((tag) => (
                      <div key={tag} className="bg-gray-50 border border-gray-150 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2 hover:bg-gray-100 transition-all">
                        <span className="text-xs font-bold text-indigo-600 truncate" title={tag}>{tag}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleRenameTag(tag)}
                            className="text-gray-300 hover:text-indigo-500 p-0.5 rounded transition-colors"
                            title="Renombrar etiqueta"
                          >
                            <Edit3 size={11} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTag(tag)}
                            className="text-gray-300 hover:text-red-400 p-0.5 rounded transition-colors"
                            title="Eliminar del CRM"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {activeTab === 'cufs' && (
              <div className="bg-white border border-gray-150 rounded-2xl p-6 shadow-xl space-y-6">
                <div className="relative w-full max-w-xs">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={14} />
                  <input
                    type="text"
                    value={cufSearchTerm}
                    onChange={(e) => setCufSearchTerm(e.target.value)}
                    placeholder="Buscar variable (CUF)..."
                    className="w-full bg-[#f8f9fa] border border-gray-150 rounded-xl pl-9 pr-4 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 transition-all"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredCufs.length === 0 ? (
                    <p className="col-span-full text-xs text-gray-400 italic text-center py-12 bg-black/10 border border-dashed border-gray-150 rounded-xl">
                      No se encontraron variables personalizadas creadas.
                    </p>
                  ) : (
                    filteredCufs.map((cuf) => (
                      <div key={cuf.key} className="bg-gray-50 border border-gray-150 rounded-2xl p-4 flex flex-col gap-2.5 hover:bg-gray-100 transition-all relative group select-text">
                        <div className="flex justify-between items-center">
                          <div className="flex items-center gap-2">
                            <div className="w-6 h-6 rounded-lg bg-indigo-50/50 border border-indigo-500/20 flex items-center justify-center">
                              {getCufIcon(cuf.type)}
                            </div>
                            <span className="font-mono text-indigo-600 font-bold text-xs truncate max-w-[150px]" title={cuf.key}>
                              {cuf.key}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[9px] bg-gray-100 text-gray-400 px-1.5 py-0.5 rounded font-bold uppercase tracking-wider">
                              {cuf.type}
                            </span>
                            <button
                              onClick={() => deleteCuf(cuf.key)}
                              className="text-gray-300 hover:text-red-400 p-1 hover:bg-red-500/10 rounded-lg transition-colors"
                              title="Eliminar de la biblioteca"
                            >
                              <Trash size={11} />
                            </button>
                          </div>
                        </div>
                        {cuf.description && (
                          <p className="text-gray-400 text-[10px] leading-relaxed bg-[#f8f9fa]/30 p-2.5 rounded-lg border border-gray-150 select-text">
                            {cuf.description}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {activeTab === 'errors' && (
              <div className="bg-white border border-gray-150 rounded-2xl p-6 shadow-xl space-y-6">
                <div className="flex justify-between items-center border-b border-gray-150 pb-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-red-400 flex items-center gap-2">
                    Logs de Errores Técnicos
                  </h3>
                </div>

                <div className="space-y-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Servidor (WhatsApp / Telegram — tráfico real) {serverErrorsLoading && '· cargando…'}
                  </p>
                  {(!serverErrors || serverErrors.length === 0) ? (
                    <p className="text-xs text-gray-400 italic text-center py-6 bg-gray-50 border border-dashed border-gray-150 rounded-xl">
                      Sin errores registrados en el servidor.
                    </p>
                  ) : (
                    serverErrors.map((err) => (
                      <div key={err.id} className="bg-red-500/5 border border-red-500/10 rounded-xl p-4 flex justify-between items-start gap-4">
                        <div className="space-y-2 flex-1">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="text-[10px] font-mono text-gray-400 font-bold">{new Date(err.created_at).toLocaleString('es-MX')}</span>
                            <span className="text-[10px] bg-red-100/50 text-red-700 px-2 py-0.5 rounded-md font-bold uppercase tracking-wide border border-red-200/50">
                              {err.source}
                            </span>
                            {err.category === 'ai_balance' && (
                              <span className="text-[10px] bg-amber-100 text-amber-700 px-2 py-0.5 rounded-md font-bold uppercase tracking-wide border border-amber-200">
                                💳 Sin saldo / crédito
                              </span>
                            )}
                            {err.category === 'channel_disconnected' && (
                              <span className="text-[10px] bg-purple-100 text-purple-700 px-2 py-0.5 rounded-md font-bold uppercase tracking-wide border border-purple-200">
                                🔌 Canal desconectado
                              </span>
                            )}
                            {err.node_name && (
                              <span className="text-[10px] font-bold text-gray-700">
                                Nodo: <span className="text-indigo-600 font-bold">{err.node_name}</span>
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-red-700 font-mono leading-relaxed select-text bg-red-50/50 p-3 rounded-lg border border-red-200">
                            {err.error_message}
                          </p>
                        </div>
                        <button
                          onClick={() => handleDismissServerError(err.id)}
                          className="text-gray-300 hover:text-red-400 p-1 hover:bg-red-500/10 rounded-lg transition-colors shrink-0"
                          title="Borrar log"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))
                  )}

                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 pt-3 border-t border-gray-100">
                    Navegador (Simulador / envío manual desde el Inbox)
                  </p>
                  {(!simulatorErrors || simulatorErrors.length === 0) ? (
                    <p className="text-xs text-gray-400 italic text-center py-6 bg-gray-50 border border-dashed border-gray-150 rounded-xl">
                      No hay registros de errores en este momento. ¡El simulador funciona de forma correcta!
                    </p>
                  ) : (
                    simulatorErrors.map((err) => (
                      <div key={err.id} className="bg-red-500/5 border border-red-500/10 rounded-xl p-4 flex justify-between items-start gap-4">
                        <div className="space-y-2 flex-1">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="text-[10px] font-mono text-gray-400 font-bold">{err.timestamp}</span>
                            <span className="text-[10px] bg-red-100/50 text-red-700 px-2 py-0.5 rounded-md font-bold uppercase tracking-wide border border-red-200/50">
                              {err.actionType}
                            </span>
                            <span className="text-[10px] font-bold text-gray-700">
                              Nodo: <span className="text-indigo-600 font-bold">{err.nodeName}</span>
                            </span>
                          </div>
                          <p className="text-xs text-red-700 font-mono leading-relaxed select-text bg-red-50/50 p-3 rounded-lg border border-red-200">
                            {err.error}
                          </p>
                        </div>
                        <button
                          onClick={() => {
                            useChatbotStore.setState((state) => ({
                              simulatorErrors: state.simulatorErrors.filter(e => e.id !== err.id)
                            }))
                          }}
                          className="text-gray-300 hover:text-red-400 p-1 hover:bg-red-500/10 rounded-lg transition-colors shrink-0"
                          title="Borrar log"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {activeTab === 'activity' && (
              <div className="bg-white border border-gray-150 rounded-2xl p-6 shadow-xl space-y-4">
                <div className="flex justify-between items-center border-b border-gray-150 pb-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-500 flex items-center gap-2">
                    Quién prendió/apagó qué herramienta {activityLoading && '· cargando…'}
                  </h3>
                </div>
                {(!activityLog || activityLog.length === 0) ? (
                  <p className="text-xs text-gray-400 italic text-center py-6 bg-gray-50 border border-dashed border-gray-150 rounded-xl">
                    Sin actividad registrada todavía. Aparecerá aquí en cuanto alguien active o desactive una herramienta.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {activityLog.map((entry) => (
                      <div key={entry.id} className="flex items-center justify-between gap-3 bg-gray-50/60 border border-gray-150 rounded-xl px-4 py-3">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-gray-800 truncate">{formatActivityField(entry.field_path)}</p>
                          <p className="text-[10.5px] text-gray-450 mt-0.5">
                            {entry.admin_name || entry.admin_email || 'Cuenta desconocida'}
                            {' · '}
                            {new Date(entry.created_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}
                          </p>
                        </div>
                        <span className={`shrink-0 text-[10px] font-extrabold uppercase tracking-wide px-2.5 py-1 rounded-lg ${
                          entry.new_value ? 'bg-green-100 text-green-700 border border-green-200' : 'bg-red-100 text-red-700 border border-red-200'
                        }`}>
                          {entry.new_value ? 'Activado' : 'Desactivado'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

          </div>

        </div>

        {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="bg-white border border-gray-200 rounded-3xl w-full max-w-md p-8 shadow-2xl relative">
              <h3 className="text-lg font-bold text-gray-800 mb-2">Crear Nuevo Flujo</h3>
              <p className="text-gray-400 text-xs mb-6 leading-relaxed">
                Asigna un nombre a tu nuevo flujo para identificarlo y configurarlo en los activadores.
              </p>
              <form onSubmit={handleCreateFlow} className="space-y-4">
                <div>
                  <label className="text-[10px] font-bold text-gray-500 mb-1.5 block uppercase tracking-wider">Nombre del Flujo</label>
                  <input
                    type="text"
                    required
                    value={newBotName}
                    onChange={(e) => setNewBotName(e.target.value)}
                    placeholder="Ej: OP comentarios, Confirmación de cita"
                    className="w-full bg-gray-100/50 border border-gray-200 rounded-xl px-4 py-3 text-sm text-gray-800 focus:outline-none focus:border-indigo-500/80 transition-all"
                  />
                </div>
                <div className="flex gap-3 justify-end pt-2 select-none">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="bg-gray-50 border border-gray-150 hover:bg-gray-150 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white px-5 py-2.5 rounded-xl text-xs font-semibold shadow-lg shadow-indigo-500/20 transition-all"
                  >
                    Crear Flujo
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {isFolderModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="bg-white border border-gray-200 rounded-3xl w-full max-w-md p-8 shadow-2xl relative">
              <h3 className="text-lg font-bold text-gray-800 mb-2">Nueva Carpeta</h3>
              <p className="text-gray-400 text-xs mb-6 leading-relaxed">
                Agrupa tus flujos por carpeta para encontrarlos más fácil.
              </p>
              <form onSubmit={handleCreateFolder} className="space-y-4">
                <div>
                  <label className="text-[10px] font-bold text-gray-500 mb-1.5 block uppercase tracking-wider">Nombre de la Carpeta</label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="Ej: Ventas, Soporte, Reservas"
                    className="w-full bg-gray-100/50 border border-gray-200 rounded-xl px-4 py-3 text-sm text-gray-800 focus:outline-none focus:border-indigo-500/80 transition-all"
                  />
                </div>
                <div className="flex gap-3 justify-end pt-2 select-none">
                  <button
                    type="button"
                    onClick={() => { setIsFolderModalOpen(false); setNewFolderName('') }}
                    className="bg-gray-50 border border-gray-150 hover:bg-gray-150 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white px-5 py-2.5 rounded-xl text-xs font-semibold shadow-lg shadow-indigo-500/20 transition-all"
                  >
                    Crear Carpeta
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {isCufModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="bg-white border border-gray-200 rounded-3xl w-full max-w-md p-8 shadow-2xl relative select-text">
              <h3 className="text-lg font-bold text-gray-800 mb-2">Crear Campo Personalizado (CUF)</h3>
              <p className="text-gray-400 text-xs mb-6 leading-relaxed">
                Define un nuevo campo para recopilar información de los contactos durante el flujo.
              </p>
              <form onSubmit={handleCreateCuf} className="space-y-4">
                <div>
                  <label className="text-[10px] font-bold text-gray-500 mb-1.5 block uppercase tracking-wider">Nombre del Campo</label>
                  <input
                    type="text"
                    required
                    value={newCufKey}
                    onChange={(e) => setNewCufKey(e.target.value)}
                    placeholder="Ej: correo_secundario"
                    className="w-full bg-gray-100/50 border border-gray-200 rounded-xl px-4 py-3 text-sm text-gray-800 focus:outline-none focus:border-indigo-500/80 transition-all font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-gray-500 mb-1.5 block uppercase tracking-wider">Tipo de Dato</label>
                  <select
                    value={newCufType}
                    onChange={(e) => setNewCufType(e.target.value as any)}
                    className="w-full bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm text-indigo-600 focus:outline-none focus:border-indigo-500/80 cursor-pointer"
                  >
                    <option className="bg-white" value="text">Texto</option>
                    <option className="bg-white" value="number">Número</option>
                    <option className="bg-white" value="date">Fecha</option>
                    <option className="bg-white" value="datetime">Fecha y Hora</option>
                    <option className="bg-white" value="boolean">Verdadero/Falso</option>
                    <option className="bg-white" value="long_text">Texto largo</option>
                    <option className="bg-white" value="select">Selección única</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-gray-500 mb-1.5 block uppercase tracking-wider font-semibold">¿Qué hace el campo? (Descripción)</label>
                  <textarea
                    rows={3}
                    value={newCufDesc}
                    onChange={(e) => setNewCufDesc(e.target.value)}
                    placeholder="Ej: Almacena la dirección de correo secundaria ingresada por el usuario."
                    className="w-full bg-white border border-gray-200 rounded-xl p-4 text-sm text-gray-800 focus:outline-none focus:border-indigo-500/80 resize-none font-sans"
                  />
                </div>
                <div className="flex gap-3 justify-end pt-2 select-none">
                  <button
                    type="button"
                    onClick={() => setIsCufModalOpen(false)}
                    className="bg-gray-50 border border-gray-150 hover:bg-gray-150 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white px-5 py-2.5 rounded-xl text-xs font-semibold shadow-lg shadow-indigo-500/20 transition-all"
                  >
                    Crear Campo
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

      </main>
    </div>
  )
}
