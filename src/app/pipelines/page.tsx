'use client'

import PlanGate from '@/components/PlanGate'
import { useState, useRef } from 'react'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore } from '@/lib/store'
import {
  Plus,
  Search,
  Trash2,
  X,
  Paperclip,
  Loader2,
  FileText,
  DollarSign,
  Calendar,
  Settings,
  Filter,
  ArrowUpDown,
  TrendingUp,
  FolderOpen,
  Briefcase,
  Check,
  ChevronRight,
  FolderSymlink,
  MessageSquare
} from 'lucide-react'
import { Opportunity, Contact } from '@/types'

function PipelinesPageInner() {
  const {
    pipelines,
    pipelineStages,
    opportunities,
    contacts,
    activeBotId,
    addPipeline,
    updatePipelineName,
    deletePipeline,
    addPipelineStage,
    updatePipelineStageName,
    deletePipelineStage,
    addOpportunity,
    updateOpportunity,
    deleteOpportunity,
    moveOpportunity
  } = useChatbotStore()

  const botPipelines = pipelines.filter(p => p.bot_id === activeBotId)

  const [selectedPipelineId, setSelectedPipelineId] = useState<string | null>(
    botPipelines.length > 0 ? botPipelines[0].id : null
  )

  const activePipeline = botPipelines.find(p => p.id === selectedPipelineId) || botPipelines[0]

  const [isCreatePipelineOpen, setIsCreatePipelineOpen] = useState(false)
  const [newPipeName, setNewPipeName] = useState('')

  const [isRenamingPipeline, setIsRenamingPipeline] = useState(false)
  const [renamedPipeName, setRenamedPipeName] = useState('')

  const [searchTerm, setSearchTerm] = useState('')
  const [activeSort, setActiveSort] = useState<'value-desc' | 'value-asc' | 'date-desc'>('date-desc')

  const [isAddingStage, setIsAddingStage] = useState(false)
  const [newStageName, setNewStageName] = useState('')
  const [editingStageId, setEditingStageId] = useState<string | null>(null)
  const [editingStageName, setEditingStageName] = useState('')

  const [isAddOppOpen, setIsAddOppOpen] = useState(false)
  const [addOppStep, setAddOppStep] = useState<1 | 2>(1)
  const [oppSearchContact, setOppSearchContact] = useState('')
  const [selectedContact, setSelectedContact] = useState<Contact | null>(null)

  const [oppName, setOppName] = useState('')
  const [oppValue, setOppValue] = useState<number>(0)
  const [oppDescription, setOppDescription] = useState('')
  const [oppAttachments, setOppAttachments] = useState<{ name: string; url: string }[]>([])
  const [isUploading, setIsUploading] = useState(false)
  const [targetStageIdForNewOpp, setTargetStageIdForNewOpp] = useState<string | null>(null)

  const [selectedOppId, setSelectedOppId] = useState<string | null>(null)
  const [newNoteText, setNewNoteText] = useState('')
  const [attachedFileToMoveIdx, setAttachedFileToMoveIdx] = useState<number | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const modalFileInputRef = useRef<HTMLInputElement>(null)

  const activeStages = activePipeline ? (pipelineStages[activePipeline.id] || []) : []

  const pipelineOpps = opportunities.filter(o => o.pipeline_id === (activePipeline?.id || ''))

  const getFilteredOpps = (stageId: string) => {
    let filtered = pipelineOpps.filter(o => o.stage_id === stageId)

    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase()
      filtered = filtered.filter(o => {
        const contact = contacts.find(c => c.id === o.contact_id)
        const contactName = contact ? `${contact.first_name} ${contact.last_name || ''}`.toLowerCase() : ''
        return o.name.toLowerCase().includes(term) || contactName.includes(term)
      })
    }

    if (activeSort === 'value-desc') {
      filtered.sort((a, b) => b.value - a.value)
    } else if (activeSort === 'value-asc') {
      filtered.sort((a, b) => a.value - b.value)
    } else if (activeSort === 'date-desc') {
      filtered.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    }

    return filtered
  }

  const handleCreatePipeline = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newPipeName.trim()) return
    const id = addPipeline(newPipeName.trim(), activeBotId || 'default')
    setSelectedPipelineId(id)
    setNewPipeName('')
    setIsCreatePipelineOpen(false)
  }

  const handleRenamePipelineSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!renamedPipeName.trim() || !activePipeline) return
    updatePipelineName(activePipeline.id, renamedPipeName.trim())
    setIsRenamingPipeline(false)
  }

  const handleDeletePipelineClick = () => {
    if (!activePipeline) return
    if (confirm(`¿Estás seguro de que deseas eliminar el embudo "${activePipeline.name}"? Esto borrará todas sus etapas y oportunidades.`)) {
      deletePipeline(activePipeline.id)
      setSelectedPipelineId(botPipelines.length > 1 ? botPipelines[0].id : null)
    }
  }

  const handleCreateStage = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newStageName.trim() || !activePipeline) return
    addPipelineStage(activePipeline.id, newStageName.trim())
    setNewStageName('')
    setIsAddingStage(false)
  }

  const handleRenameStageSubmit = (stageId: string) => {
    if (!editingStageName.trim()) return
    updatePipelineStageName(stageId, editingStageName.trim())
    setEditingStageId(null)
  }

  const handleDeleteStageClick = (stageId: string, stageName: string) => {
    if (confirm(`¿Estás seguro de que deseas eliminar la etapa "${stageName}"? Se eliminarán todas las oportunidades asociadas.`)) {
      deletePipelineStage(stageId)
    }
  }

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>, isModal = false) => {
    const file = e.target.files?.[0]
    if (!file) return

    setIsUploading(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('type', file.type.startsWith('image/') ? 'image' : 'document')

      const res = await fetch('/api/upload-media', { method: 'POST', body: formData })
      if (!res.ok) throw new Error('Error al subir archivo')
      const data = await res.json()

      if (data.url) {
        const newAttachment = { name: file.name, url: data.url }
        if (isModal && selectedOppId) {
          const opp = opportunities.find(o => o.id === selectedOppId)
          if (opp) {
            updateOpportunity(selectedOppId, {
              attachments: [...(opp.attachments || []), newAttachment]
            })
          }
        } else {
          setOppAttachments(prev => [...prev, newAttachment])
        }
      }
    } catch (err) {
      alert('Error al subir el archivo. Inténtalo de nuevo.')
    } finally {
      setIsUploading(false)
      e.target.value = ''
    }
  }

  const handleCreateOppSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!oppName.trim() || !selectedContact || !activePipeline) return

    const stageId = targetStageIdForNewOpp || (activeStages[0]?.id || '')
    addOpportunity({
      pipeline_id: activePipeline.id,
      stage_id: stageId,
      contact_id: selectedContact.id,
      name: oppName.trim(),
      value: oppValue,
      description: oppDescription.trim(),
      attachments: oppAttachments,
      notes: []
    })

    setOppName('')
    setOppValue(0)
    setOppDescription('')
    setOppAttachments([])
    setSelectedContact(null)
    setAddOppStep(1)
    setTargetStageIdForNewOpp(null)
    setIsAddOppOpen(false)
  }

  const handleDragStart = (e: React.DragEvent, oppId: string) => {
    e.dataTransfer.setData('text/plain', oppId)
  }

  const handleDrop = (e: React.DragEvent, targetStageId: string) => {
    e.preventDefault()
    const oppId = e.dataTransfer.getData('text/plain')
    if (oppId) {
      moveOpportunity(oppId, targetStageId)
    }
  }

  const activeOppDetails = opportunities.find(o => o.id === selectedOppId)
  const oppContact = activeOppDetails ? contacts.find(c => c.id === activeOppDetails.contact_id) : null

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newNoteText.trim() || !selectedOppId || !activeOppDetails) return

    const newNote = {
      id: 'note-' + Math.random().toString(36).substring(2, 7),
      text: newNoteText.trim(),
      createdAt: new Date().toLocaleString('es-MX', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })
    }

    updateOpportunity(selectedOppId, {
      notes: [...(activeOppDetails.notes || []), newNote]
    })
    setNewNoteText('')
  }

  const handleMoveFileToOpp = (fileIdx: number, targetOppId: string) => {
    if (!activeOppDetails) return
    const file = activeOppDetails.attachments[fileIdx]
    const targetOpp = opportunities.find(o => o.id === targetOppId)
    if (!targetOpp) return

    updateOpportunity(activeOppDetails.id, {
      attachments: activeOppDetails.attachments.filter((_, idx) => idx !== fileIdx)
    })
    updateOpportunity(targetOpp.id, {
      attachments: [...(targetOpp.attachments || []), file]
    })
    setAttachedFileToMoveIdx(null)
  }

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Header />
      <Sidebar />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-4 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)] relative z-10 select-none">

        {!activePipeline ? (
          <div className="h-[70vh] flex items-center justify-center">
            <div className="bg-white rounded-[24px] border border-gray-100 shadow-xl p-8 max-w-xl text-center space-y-6">
              <div className="w-16 h-16 rounded-2xl bg-indigo-50 flex items-center justify-center text-indigo-600 mx-auto">
                <Briefcase size={28} />
              </div>
              <h2 className="text-2xl font-extrabold text-gray-900">Pipelines</h2>
              <p className="text-xs text-gray-500 leading-relaxed">
                Rastrea leads y negocios visualmente con un tablero Kanban. Prioriza, gestiona etapas y cierra negocios más rápido con una interfaz intuitiva de arrastrar y soltar.
              </p>
              <button
                onClick={() => setIsCreatePipelineOpen(true)}
                className="bg-[#FFD400] hover:bg-[#E2B20F] text-white px-6 py-3 rounded-xl text-xs font-bold transition-all shadow-md inline-flex items-center gap-1.5"
              >
                <Plus size={14} />
                Añadir
              </button>
            </div>
          </div>
        ) : (

          <div className="space-y-6">

            <div className="bg-white rounded-[24px] border border-gray-100 shadow-md p-6 flex flex-col md:flex-row gap-4 items-stretch md:items-center justify-between">

              <div className="flex items-center gap-3">
                <div className="relative">
                  <select
                    value={selectedPipelineId || ''}
                    onChange={(e) => setSelectedPipelineId(e.target.value)}
                    className="appearance-none bg-gray-50 border border-gray-200 text-sm font-bold text-gray-800 rounded-xl pl-4 pr-10 py-2.5 focus:outline-none focus:border-gray-300 cursor-pointer shadow-sm"
                  >
                    {botPipelines.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  <Plus className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4 pointer-events-none" />
                </div>

                <button
                  onClick={() => {
                    setRenamedPipeName(activePipeline.name)
                    setIsRenamingPipeline(true)
                  }}
                  className="p-2.5 rounded-xl hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-colors"
                  title="Configurar embudo"
                >
                  <Settings size={15} />
                </button>

                <button
                  onClick={() => setIsCreatePipelineOpen(true)}
                  className="text-xs font-bold text-indigo-600 hover:underline flex items-center gap-1"
                >
                  <Plus size={13} />
                  Crear embudo
                </button>
              </div>

              <div className="hidden lg:block text-center flex-1">
                <h1 className="text-base font-extrabold text-gray-900">Opportunities Center</h1>
                <p className="text-[10px] text-gray-400 mt-0.5">{pipelineOpps.length} oportunidades activas</p>
              </div>

              <div className="flex flex-wrap gap-2.5 items-center">

                <div className="relative">
                  <input
                    type="text"
                    placeholder="Buscar oportunidad o contacto..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="bg-gray-50 border border-gray-200 rounded-xl pl-3 pr-8 py-2 text-xs text-gray-700 w-48 focus:outline-none"
                  />
                  <Search size={12} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                </div>

                <select
                  value={activeSort}
                  onChange={(e) => setActiveSort(e.target.value as any)}
                  className="bg-white border border-gray-200 rounded-xl px-2.5 py-2 text-[10px] font-bold text-gray-600 focus:outline-none"
                >
                  <option value="date-desc">Recientes</option>
                  <option value="value-desc">Mayor valor</option>
                  <option value="value-asc">Menor valor</option>
                </select>

                <button
                  onClick={() => {
                    setTargetStageIdForNewOpp(activeStages[0]?.id || null)
                    setIsAddOppOpen(true)
                  }}
                  className="bg-[#FFD400] hover:bg-[#E2B20F] text-white px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all shadow-md flex items-center gap-1.5"
                >
                  <Plus size={13} />
                  Agregar Oportunidad
                </button>
              </div>
            </div>

            <div className="flex gap-4 overflow-x-auto pb-4 select-none items-start min-h-[60vh]">
              {activeStages.map(stage => {
                const stageOpps = getFilteredOpps(stage.id)
                const totalStageValue = stageOpps.reduce((acc, curr) => acc + curr.value, 0)

                return (
                  <div
                    key={stage.id}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => handleDrop(e, stage.id)}
                    className="w-72 bg-gray-100/60 rounded-2xl p-4 flex flex-col shrink-0 border border-gray-200/40"
                  >

                    <div className="flex justify-between items-center mb-3">
                      <div>
                        {editingStageId === stage.id ? (
                          <input
                            type="text"
                            value={editingStageName}
                            onChange={(e) => setEditingStageName(e.target.value)}
                            onBlur={() => handleRenameStageSubmit(stage.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleRenameStageSubmit(stage.id)
                              else if (e.key === 'Escape') setEditingStageId(null)
                            }}
                            autoFocus
                            className="bg-white border border-gray-300 rounded px-1.5 py-0.5 text-xs font-bold text-gray-800 focus:outline-none"
                          />
                        ) : (
                          <h3
                            onClick={() => {
                              setEditingStageId(stage.id)
                              setEditingStageName(stage.name)
                            }}
                            className="text-xs font-bold text-gray-800 hover:bg-gray-200/50 rounded px-1 cursor-pointer truncate"
                            title="Haz clic para renombrar"
                          >
                            {stage.name}
                          </h3>
                        )}
                        <p className="text-[9px] text-gray-400 font-semibold mt-0.5">${totalStageValue.toLocaleString('es-MX')} MXN • {stageOpps.length}</p>
                      </div>

                      <button
                        onClick={() => handleDeleteStageClick(stage.id, stage.name)}
                        className="text-gray-400 hover:text-red-500 p-1 rounded hover:bg-gray-200/30 transition-colors"
                        title="Eliminar etapa"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>

                    <div className="space-y-2.5 min-h-[150px] overflow-y-auto max-h-[50vh] pr-1">
                      {stageOpps.length === 0 ? (
                        <div className="h-28 border border-dashed border-gray-300 rounded-xl flex items-center justify-center text-center p-3 text-[10px] text-gray-400 italic">
                          Arrastra leads o haz clic abajo para agregar
                        </div>
                      ) : (
                        stageOpps.map(opp => {
                          const contact = contacts.find(c => c.id === opp.contact_id)
                          const contactName = contact ? `${contact.first_name} ${contact.last_name || ''}`.trim() : 'Sin contacto'

                          return (
                            <div
                              key={opp.id}
                              draggable
                              onDragStart={(e) => handleDragStart(e, opp.id)}
                              onClick={() => setSelectedOppId(opp.id)}
                              className="bg-white hover:bg-gray-50 border border-gray-150 p-3 rounded-xl shadow-sm cursor-grab active:cursor-grabbing transition-all hover:shadow-md animate-fade-in text-left space-y-2"
                            >
                              <h4 className="text-xs font-bold text-gray-800 leading-tight">{opp.name}</h4>
                              <p className="text-[10px] text-gray-400 font-medium leading-none">{contactName}</p>

                              <div className="flex items-center justify-between pt-1 border-t border-gray-50 mt-1 select-none">
                                <span className="text-[10px] font-extrabold text-[#E2B20F]">
                                  ${opp.value.toLocaleString('es-MX')} MXN
                                </span>

                                <div className="flex gap-2 text-[9px] text-gray-400 font-bold items-center">
                                  {opp.notes && opp.notes.length > 0 && (
                                    <span title="Notas" className="flex items-center gap-0.5">
                                      📝 {opp.notes.length}
                                    </span>
                                  )}
                                  {opp.attachments && opp.attachments.length > 0 && (
                                    <span title="Archivos" className="flex items-center gap-0.5">
                                      📎 {opp.attachments.length}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          )
                        })
                      )}
                    </div>

                    <button
                      onClick={() => {
                        setTargetStageIdForNewOpp(stage.id)
                        setIsAddOppOpen(true)
                      }}
                      className="mt-3 text-center text-indigo-600 hover:text-indigo-700 font-bold text-[10px] py-1.5 rounded-lg border border-transparent hover:border-indigo-100 hover:bg-indigo-50/20 transition-all select-none"
                    >
                      + Agregar Oportunidad
                    </button>
                  </div>
                )
              })}

              <div className="w-72 shrink-0 select-none">
                {isAddingStage ? (
                  <form onSubmit={handleCreateStage} className="bg-white rounded-2xl p-4 border border-gray-200 shadow-sm space-y-3">
                    <input
                      type="text"
                      placeholder="Nombre de la etapa..."
                      value={newStageName}
                      onChange={(e) => setNewStageName(e.target.value)}
                      required
                      autoFocus
                      className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none"
                    />
                    <div className="flex justify-between items-center text-[10px]">
                      <button
                        type="button"
                        onClick={() => setIsAddingStage(false)}
                        className="text-gray-550 hover:underline font-bold"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="bg-[#FFD400] text-white px-3 py-1 rounded-lg font-bold"
                      >
                        Guardar
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    onClick={() => setIsAddingStage(true)}
                    className="w-full border-2 border-dashed border-gray-300 hover:border-indigo-300 hover:bg-indigo-50/10 rounded-2xl py-8 text-center text-gray-400 hover:text-indigo-650 transition-all flex flex-col items-center justify-center gap-1.5"
                  >
                    <Plus size={16} />
                    <span className="text-[10px] font-bold">Agregar Etapa</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {isCreatePipelineOpen && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 text-gray-800">
            <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl relative border border-gray-100 font-sans animate-in fade-in zoom-in-95 duration-150">
              <button
                onClick={() => setIsCreatePipelineOpen(false)}
                className="absolute top-5 right-5 text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X size={18} />
              </button>

              <h3 className="text-base font-extrabold text-gray-900 mb-4">Añadir Nuevo Embudo</h3>

              <form onSubmit={handleCreatePipeline} className="space-y-4 text-xs">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-700 block">Nombre del Embudo</label>
                  <input
                    type="text"
                    required
                    value={newPipeName}
                    onChange={(e) => setNewPipeName(e.target.value)}
                    placeholder="Ej. Ventas Corporativas"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 focus:outline-none focus:ring-1 focus:ring-yellow-500"
                  />
                </div>

                <div className="flex justify-between items-center pt-4 border-t border-gray-100 bg-white">
                  <button
                    type="button"
                    onClick={() => setIsCreatePipelineOpen(false)}
                    className="px-5 py-2.5 border border-gray-300 rounded-lg text-xs font-semibold text-gray-500 hover:bg-gray-50 transition-colors bg-white"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-6 py-2.5 bg-[#FFD400] hover:bg-[#E2B20F] text-white font-bold text-xs rounded-lg shadow transition-colors"
                  >
                    Guardar
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {isRenamingPipeline && activePipeline && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 text-gray-800">
            <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl relative border border-gray-100 font-sans animate-in fade-in zoom-in-95 duration-150">
              <button
                onClick={() => setIsRenamingPipeline(false)}
                className="absolute top-5 right-5 text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X size={18} />
              </button>

              <h3 className="text-base font-extrabold text-gray-900 mb-2">Configurar Embudo</h3>
              <p className="text-[10px] text-gray-400 mb-4 font-medium">Edita el nombre o elimina por completo este embudo.</p>

              <form onSubmit={handleRenamePipelineSubmit} className="space-y-4 text-xs">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-700 block">Nombre del Embudo</label>
                  <input
                    type="text"
                    required
                    value={renamedPipeName}
                    onChange={(e) => setRenamedPipeName(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 focus:outline-none focus:ring-1 focus:ring-yellow-500"
                  />
                </div>

                <div className="flex justify-between items-center pt-4 border-t border-gray-100 bg-white">
                  <button
                    type="button"
                    onClick={handleDeletePipelineClick}
                    className="px-4 py-2.5 bg-red-50 hover:bg-red-100 text-red-600 font-bold rounded-lg transition-colors flex items-center gap-1"
                  >
                    <Trash2 size={13} />
                    Eliminar Embudo
                  </button>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setIsRenamingPipeline(false)}
                      className="px-4 py-2.5 border border-gray-300 rounded-lg text-xs font-semibold text-gray-500 hover:bg-gray-50 transition-colors bg-white"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2.5 bg-[#FFD400] hover:bg-[#E2B20F] text-white font-bold text-xs rounded-lg shadow transition-colors"
                    >
                      Guardar
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}

        {isAddOppOpen && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 text-gray-800">
            <div className="bg-white rounded-2xl w-full max-w-xl p-6 shadow-2xl relative border border-gray-100 font-sans animate-in fade-in zoom-in-95 duration-150">
              <button
                onClick={() => {
                  setIsAddOppOpen(false)
                  setAddOppStep(1)
                  setSelectedContact(null)
                  setOppAttachments([])
                }}
                className="absolute top-5 right-5 text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X size={18} />
              </button>

              <div className="flex justify-center items-center gap-4 mb-6 border-b border-gray-100 pb-4 select-none">
                <div className="flex items-center gap-2">
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs ${addOppStep === 1 ? 'bg-indigo-600 text-white' : 'bg-green-500 text-white'}`}>
                    {addOppStep === 1 ? '1' : <Check size={12} />}
                  </div>
                  <span className={`text-[11px] font-bold ${addOppStep === 1 ? 'text-indigo-600' : 'text-gray-500'}`}>Paso 1: Contacto</span>
                </div>
                <div className="w-12 h-0.5 bg-gray-200" />
                <div className="flex items-center gap-2">
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs ${addOppStep === 2 ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-405'}`}>
                    2
                  </div>
                  <span className={`text-[11px] font-bold ${addOppStep === 2 ? 'text-indigo-600' : 'text-gray-405'}`}>Paso 2: Detalles</span>
                </div>
              </div>

              {addOppStep === 1 ? (
                <div className="space-y-4">
                  <h3 className="text-base font-extrabold text-gray-900 leading-none">Seleccionar Contacto</h3>
                  <p className="text-[10px] text-gray-400 font-semibold mt-0.5">Asigna la oportunidad a un cliente de tus contactos.</p>

                  <div className="relative">
                    <input
                      type="text"
                      placeholder="Buscar por nombre o teléfono..."
                      value={oppSearchContact}
                      onChange={(e) => setOppSearchContact(e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-3 pr-8 py-2 text-xs text-gray-800 focus:outline-none"
                    />
                    <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  </div>

                  <div className="max-h-[220px] overflow-y-auto divide-y divide-gray-100 border border-gray-150 rounded-xl bg-gray-50/30">
                    {contacts
                      .filter(c => !c.bot_id || c.bot_id === activeBotId)
                      .filter(c => {
                        const fullName = `${c.first_name} ${c.last_name || ''}`.toLowerCase()
                        return fullName.includes(oppSearchContact.toLowerCase()) || (c.whatsapp_id || '').includes(oppSearchContact)
                      })
                      .map(c => (
                        <div
                          key={c.id}
                          onClick={() => {
                            setSelectedContact(c)
                            setOppName(`Oportunidad - ${c.first_name}`)
                            setAddOppStep(2)
                          }}
                          className="flex items-center justify-between p-3 hover:bg-indigo-50/40 cursor-pointer transition-colors"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600 text-xs font-bold">
                              {c.first_name.substring(0,2).toUpperCase()}
                            </div>
                            <div>
                              <p className="text-xs font-bold text-gray-800">{c.first_name} {c.last_name || ''}</p>
                              <p className="text-[10px] text-gray-400 mt-0.5">{c.whatsapp_id || 'Sin teléfono'}</p>
                            </div>
                          </div>
                          <ChevronRight size={14} className="text-gray-400" />
                        </div>
                      ))}
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      onClick={() => setIsAddOppOpen(false)}
                      className="px-4 py-2 border border-gray-300 rounded-lg text-xs font-semibold text-gray-500 hover:bg-gray-50 transition-colors bg-white"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (

                <form onSubmit={handleCreateOppSubmit} className="space-y-4 text-xs text-left">
                  <h3 className="text-base font-extrabold text-gray-900 leading-none">Detalles de la Oportunidad</h3>

                  {selectedContact && (
                    <div className="p-2.5 bg-indigo-50/30 border border-indigo-100 rounded-xl flex items-center justify-between select-none">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600 font-bold text-[10px]">
                          {selectedContact.first_name.substring(0,2).toUpperCase()}
                        </div>
                        <span className="text-[10px] font-bold text-gray-800">{selectedContact.first_name} {selectedContact.last_name || ''}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedContact(null)
                          setAddOppStep(1)
                        }}
                        className="text-[10px] font-bold text-indigo-650 hover:underline"
                      >
                        Cambiar
                      </button>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-gray-700 block">Nombre de la Oportunidad</label>
                    <input
                      type="text"
                      required
                      value={oppName}
                      onChange={(e) => setOppName(e.target.value)}
                      placeholder="Ej. Venta de Licencias"
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 focus:outline-none focus:ring-1 focus:ring-yellow-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-gray-700 block">Valor de la Oportunidad (MXN)</label>
                      <div className="flex items-center border border-gray-300 rounded-lg overflow-hidden">
                        <span className="bg-gray-50 border-r border-gray-300 px-3 py-2 text-gray-400 select-none">$</span>
                        <input
                          type="number"
                          required
                          value={oppValue === 0 ? '' : oppValue}
                          onChange={(e) => setOppValue(Number(e.target.value))}
                          placeholder="0"
                          className="w-full px-3 py-2 text-xs text-gray-700 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5 bg-white">
                      <label className="text-xs font-semibold text-gray-700 block">Etapa inicial</label>
                      <select
                        value={targetStageIdForNewOpp || ''}
                        onChange={(e) => setTargetStageIdForNewOpp(e.target.value)}
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 focus:outline-none cursor-pointer bg-white"
                      >
                        {activeStages.map(s => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-gray-700 block">Descripción</label>
                    <textarea
                      value={oppDescription}
                      onChange={(e) => setOppDescription(e.target.value)}
                      rows={3}
                      placeholder="Agrega una descripción..."
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 focus:outline-none focus:ring-1 focus:ring-yellow-500"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-gray-700 block">Archivos adjuntos</label>
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={(e) => handleUploadFile(e, false)}
                      className="hidden"
                    />

                    <div className="flex flex-wrap gap-2 items-center">
                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() => fileInputRef.current?.click()}
                        className="border border-gray-300 hover:bg-gray-50 text-gray-700 font-bold px-3 py-2 rounded-lg flex items-center gap-1 disabled:opacity-50 select-none text-xs bg-white"
                      >
                        {isUploading ? (
                          <Loader2 size={13} className="animate-spin text-indigo-650" />
                        ) : (
                          <Paperclip size={13} />
                        )}
                        <span>Subir archivo</span>
                      </button>

                      {oppAttachments.map((att, idx) => (
                        <div key={idx} className="flex items-center gap-1 px-2.5 py-1 bg-gray-100 rounded-full text-[10px] font-semibold text-gray-700 border border-gray-200 max-w-[150px] truncate select-none">
                          <span className="truncate">{att.name}</span>
                          <button
                            type="button"
                            onClick={() => setOppAttachments(prev => prev.filter((_, i) => i !== idx))}
                            className="text-gray-400 hover:text-red-500 font-bold text-xs"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex justify-between items-center pt-4 border-t border-gray-100 bg-white select-none">
                    <button
                      type="button"
                      onClick={() => setAddOppStep(1)}
                      className="px-5 py-2.5 border border-gray-300 rounded-lg text-xs font-semibold text-gray-500 hover:bg-gray-50 bg-white"
                    >
                      Atrás
                    </button>
                    <button
                      type="submit"
                      className="px-6 py-2.5 bg-[#FFD400] hover:bg-[#E2B20F] text-white font-bold text-xs rounded-lg shadow transition-colors"
                    >
                      Guardar Oportunidad
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        {selectedOppId && activeOppDetails && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 text-gray-800">
            <div className="bg-white rounded-2xl w-full max-w-2xl p-6 shadow-2xl relative border border-gray-100 font-sans animate-in fade-in zoom-in-95 duration-150 flex flex-col md:flex-row gap-6 max-h-[85vh] overflow-y-auto">

              <button
                onClick={() => {
                  setSelectedOppId(null)
                  setAttachedFileToMoveIdx(null)
                }}
                className="absolute top-5 right-5 text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X size={18} />
              </button>

              <div className="flex-1 space-y-4 text-left">
                <h3 className="text-base font-extrabold text-gray-900 leading-tight">{activeOppDetails.name}</h3>

                {oppContact && (
                  <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl flex items-center gap-3 select-none">
                    <div className="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-650 font-extrabold text-xs">
                      {oppContact.first_name.substring(0,2).toUpperCase()}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-gray-800">{oppContact.first_name} {oppContact.last_name || ''}</p>
                      <p className="text-[10px] text-gray-400 mt-0.5">{oppContact.whatsapp_id || 'Sin teléfono'}</p>
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Valor de la Oportunidad</label>
                  <p className="text-sm font-extrabold text-[#E2B20F]">${activeOppDetails.value.toLocaleString('es-MX')} MXN</p>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Descripción</label>
                  <div className="p-3 bg-gray-50 rounded-xl text-xs text-gray-700 min-h-[60px] whitespace-pre-wrap border border-gray-200/50">
                    {activeOppDetails.description || <span className="italic text-gray-400">Sin descripción.</span>}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Archivos Adjuntos</label>

                  <input
                    type="file"
                    ref={modalFileInputRef}
                    onChange={(e) => handleUploadFile(e, true)}
                    className="hidden"
                  />

                  <div className="space-y-1.5 max-h-[140px] overflow-y-auto pr-1">
                    {(!activeOppDetails.attachments || activeOppDetails.attachments.length === 0) ? (
                      <p className="text-[10px] text-gray-400 italic">No hay archivos adjuntos.</p>
                    ) : (
                      activeOppDetails.attachments.map((att, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-2 p-2 bg-gray-50 border border-gray-200/50 rounded-lg select-none">
                          <a
                            href={att.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1.5 text-[10px] font-bold text-indigo-650 hover:underline min-w-0 flex-1"
                          >
                            <FileText size={12} className="shrink-0" />
                            <span className="truncate pr-1">{att.name}</span>
                          </a>

                          <div className="relative">
                            {attachedFileToMoveIdx === idx ? (
                              <select
                                onChange={(e) => {
                                  if (e.target.value) {
                                    handleMoveFileToOpp(idx, e.target.value)
                                  }
                                }}
                                className="bg-white border border-indigo-200 rounded px-1.5 py-0.5 text-[9px] font-bold text-indigo-650 focus:outline-none"
                              >
                                <option value="">Mover a...</option>
                                {opportunities
                                  .filter(o => o.id !== activeOppDetails.id)
                                  .map(o => (
                                    <option key={o.id} value={o.id}>{o.name}</option>
                                  ))}
                              </select>
                            ) : (
                              <button
                                onClick={() => setAttachedFileToMoveIdx(idx)}
                                className="text-gray-400 hover:text-indigo-600 p-1 hover:bg-gray-150/40 rounded transition-colors"
                                title="Trasladar archivo a otra oportunidad"
                              >
                                <FolderSymlink size={12} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => modalFileInputRef.current?.click()}
                    className="border border-gray-300 hover:bg-gray-50 text-gray-700 font-bold px-3 py-1.5 rounded-lg flex items-center gap-1 disabled:opacity-50 text-[10px] select-none bg-white"
                  >
                    {isUploading ? (
                      <Loader2 size={11} className="animate-spin text-indigo-650" />
                    ) : (
                      <Paperclip size={11} />
                    )}
                    <span>Adjuntar archivo</span>
                  </button>
                </div>

                <div className="pt-2 flex justify-between select-none">
                  <button
                    onClick={() => {
                      if (confirm('¿Estás seguro de que deseas eliminar esta oportunidad?')) {
                        deleteOpportunity(activeOppDetails.id)
                        setSelectedOppId(null)
                      }
                    }}
                    className="text-red-500 hover:text-red-650 font-bold hover:underline"
                  >
                    Eliminar
                  </button>
                </div>
              </div>

              <div className="w-full md:w-72 flex flex-col border-t md:border-t-0 md:border-l border-gray-200 pt-4 md:pt-0 md:pl-6 text-left">
                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-3">Anotaciones y Seguimiento</label>

                <div className="flex-1 min-h-[150px] max-h-[220px] overflow-y-auto space-y-2 pr-1 mb-4 select-text">
                  {(!activeOppDetails.notes || activeOppDetails.notes.length === 0) ? (
                    <div className="h-full flex items-center justify-center text-center text-[10px] text-gray-450 italic">
                      Sin anotaciones registradas.
                    </div>
                  ) : (
                    activeOppDetails.notes.map(note => (
                      <div key={note.id} className="p-2.5 bg-yellow-50/20 border border-yellow-100 rounded-xl space-y-1">
                        <p className="text-[10px] text-gray-700 leading-normal font-medium">{note.text}</p>
                        <span className="text-[8px] text-gray-400 block text-right font-semibold">{note.createdAt}</span>
                      </div>
                    ))
                  )}
                </div>

                <form onSubmit={handleAddNote} className="space-y-2 select-none">
                  <textarea
                    required
                    rows={2}
                    value={newNoteText}
                    onChange={(e) => setNewNoteText(e.target.value)}
                    placeholder="Escribe una anotación..."
                    className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-[10px] text-gray-700 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="w-full bg-[#FFD400] hover:bg-[#E2B20F] text-white font-extrabold text-[10px] py-2 rounded-lg transition-colors shadow-sm"
                  >
                    Agregar Nota
                  </button>
                </form>
              </div>

            </div>
          </div>
        )}

      </main>
    </div>
  )
}

export default function PipelinesPage() {
  return (
    <PlanGate feature="crm">
      <PipelinesPageInner />
    </PlanGate>
  )
}
