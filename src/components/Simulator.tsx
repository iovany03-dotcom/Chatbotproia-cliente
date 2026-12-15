'use client'

import React, { useState, useEffect, useRef } from 'react'
import { useChatbotStore } from '@/lib/store'
import { getSimIdentity } from '@/lib/simIdentity'
import { uploadFileDirect } from '@/lib/directStorageUpload'
import { Bot, RefreshCw, X, MessageSquare, Database, AlertCircle, Send, Tag, Trash, Paperclip, Loader2, DollarSign } from 'lucide-react'

const BUTTON_ACTION_ICON: Record<string, string> = {
  url: '🔗',
  call: '📞',
  runAction: '⚡',
  flow: '↗️',
  step: '⏭️',
  externalStep: '↪️'
}

function getConditionBranches(data: any): { id: string; logic?: string; conditions: { variable: string; condition: string; value: string }[] }[] {
  if (Array.isArray(data?.branches) && data.branches.length > 0) return data.branches
  return [{
    id: 'true',
    logic: 'AND',
    conditions: [{ variable: data?.variable || '', condition: data?.condition || 'igual a', value: data?.value || '' }]
  }]
}

export default function Simulator() {
  const {
    showSimulator,
    setShowSimulator,
    messages,
    sendMessage,
    triggerBotResponse,
    contacts,
    conversations,
    updateContactTags,
    updateContactVariables,
    deleteContactVariable,
    resetConversation,
    ensureSimIdentity,
    simulatorErrors = [],
    activeBotId,
    nodes,
    currentUserId,
    bots,
    updateBotSettings
  } = useChatbotStore()

  const activeBotForSettings = bots.find(b => b.id === activeBotId)
  const simulatorCheapModel = !!activeBotForSettings?.settings?.simulatorCheapModel

  const [simulatorTab, setSimulatorTab] = useState<'chat' | 'variables' | 'errors'>('chat')
  const [simulatedInput, setSimulatedInput] = useState('')
  const simulatorEndRef = useRef<HTMLDivElement>(null)

  const [attachedFile, setAttachedFile] = useState<{ url: string; type: 'image' | 'video' | 'audio' | 'document'; name: string } | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const { contactId: activeContactId, conversationId: activeConversationId } = getSimIdentity(activeBotId, currentUserId)
  const simContact = contacts.find(c => c.id === activeContactId)
  const simMessages = messages
    .filter(m => m.conversation_id === activeConversationId)
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())

  const simContactTags = contacts.filter(c => !c.bot_id || c.bot_id === activeBotId).flatMap(c => c.tags || [])
  const simActionTags: string[] = []
  ;(nodes || []).forEach((n: any) => {
    if (n.type === 'actionsNode' && n.data?.actions) {
      n.data.actions.forEach((act: any) => {
        if ((act.type === 'addTag' || act.type === 'removeTag') && act.value) simActionTags.push(act.value)
      })
    }
    if (n.type === 'conditionNode') {
      getConditionBranches(n.data).forEach(b => {
        b.conditions.forEach(c => {
          if (c.variable === 'Etiquetas' && c.value) simActionTags.push(c.value)
        })
      })
    }
  })
  const allSimTags = Array.from(new Set([...simContactTags, ...simActionTags])).filter(Boolean)

  useEffect(() => {
    if (showSimulator) {
      setTimeout(() => {
        simulatorEndRef.current?.scrollIntoView({ behavior: 'smooth' })
      }, 50)
    }
  }, [simMessages.length, showSimulator])

  if (!showSimulator) return null

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    let type: 'image' | 'video' | 'audio' | 'document' = 'document'
    if (file.type.startsWith('image/')) type = 'image'
    else if (file.type.startsWith('video/')) type = 'video'
    else if (file.type.startsWith('audio/')) type = 'audio'

    if (type !== 'image') {

      setIsUploading(true)
      try {
        const { url, error } = await uploadFileDirect(file, type)
        if (error) throw new Error(error)
        if (url) setAttachedFile({ url, type, name: file.name })
      } catch (err: any) {
        alert(err.message || 'Error al subir el archivo')
      } finally {
        setIsUploading(false)
        e.target.value = ''
      }
      return
    }

    if (file.size > 4 * 1024 * 1024) {
      alert(`"${file.name}" pesa ${(file.size / (1024 * 1024)).toFixed(1)} MB — el máximo para adjuntar una imagen aquí es 4 MB. Prueba comprimirla.`)
      e.target.value = ''
      return
    }

    setIsUploading(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('type', type)

      const res = await fetch('/api/upload-media', {
        method: 'POST',
        body: formData
      })
      if (!res.ok) {
        const errData = await res.json()
        throw new Error(errData.error || 'Error al subir archivo')
      }
      const data = await res.json()
      if (data.url) {
        setAttachedFile({
          url: data.url,
          type,
          name: file.name
        })
      }
    } catch (err: any) {
      alert(err.message || 'Error al subir el archivo')
    } finally {
      setIsUploading(false)
      e.target.value = ''
    }
  }

  const handleSendSimulatedMessage = (e: React.FormEvent) => {
    e.preventDefault()
    const input = simulatedInput.trim()
    if (!input && !attachedFile) return

    if (attachedFile) {

      const mediaContent = JSON.stringify({
        _isMedia: true,
        attachments: [attachedFile],
        text: input
      })
      sendMessage(activeConversationId, 'contact', mediaContent)
      setAttachedFile(null)
    } else {
      sendMessage(activeConversationId, 'contact', input)
    }
    setSimulatedInput('')
  }

  const handleResetSimulation = async () => {

    ensureSimIdentity(activeBotId)
    await resetConversation(activeConversationId)

    setTimeout(() => {
      triggerBotResponse(activeConversationId, '')
    }, 150)
  }

  return (
    <div className="fixed top-0 right-0 bottom-0 w-[380px] bg-white border-l border-gray-200 shadow-2xl z-50 flex flex-col font-sans select-none animate-slide-left">

      <div className="p-4 border-b border-gray-200 bg-white flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-yellow-50/50 border border-yellow-100 flex items-center justify-center text-yellow-600">
            <Bot size={16} />
          </div>
          <div>
            <h3 className="text-xs font-bold text-gray-800">Simulador de Chat</h3>
            <p className="text-[9px] text-gray-400 font-medium">Prueba tu flujo interactivo</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => activeBotId && updateBotSettings(activeBotId, { simulatorCheapModel: !simulatorCheapModel })}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[9px] font-bold transition-all duration-150 shadow-sm border ${
              simulatorCheapModel
                ? 'bg-green-50 border-green-200 text-green-700 hover:bg-green-100'
                : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'
            }`}
            title={simulatorCheapModel
              ? 'Probando con modelo económico (no representa la redacción final de producción). Clic para volver al modelo configurado en el flujo.'
              : 'Usar un modelo económico solo aquí en el Simulador, para probar la lógica del flujo sin pagar precio de producción'}
          >
            <DollarSign size={10} />
            {simulatorCheapModel ? 'Modelo económico' : 'Modelo de producción'}
          </button>
          <button
            onClick={handleResetSimulation}
            className="flex items-center gap-1 bg-[#FFC915] hover:bg-[#E2B20F] text-black px-2.5 py-1.5 rounded-lg text-[9px] font-bold transition-all duration-150 shadow-sm"
            title="Reiniciar conversación y limpiar variables"
          >
            <RefreshCw size={10} />
            Reiniciar
          </button>
          <button
            onClick={() => setShowSimulator(false)}
            className="w-7 h-7 rounded-lg hover:bg-gray-100 border border-transparent hover:border-gray-150 flex items-center justify-center text-gray-500 hover:text-gray-800 transition-colors"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="flex border-b border-gray-200 bg-gray-50/50 shrink-0">
        <button
          onClick={() => setSimulatorTab('chat')}
          className={`flex-1 py-2 text-[10px] font-bold text-center border-b-2 transition-colors flex items-center justify-center gap-1.5 ${
            simulatorTab === 'chat'
              ? 'border-indigo-500 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <MessageSquare size={12} />
          Chat de Prueba
        </button>
        <button
          onClick={() => setSimulatorTab('variables')}
          className={`flex-1 py-2 text-[10px] font-bold text-center border-b-2 transition-colors flex items-center justify-center gap-1.5 ${
            simulatorTab === 'variables'
              ? 'border-indigo-500 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <Database size={12} />
          Variables
        </button>
        <button
          onClick={() => setSimulatorTab('errors')}
          className={`flex-1 py-2 text-[10px] font-bold text-center border-b-2 transition-colors flex items-center justify-center gap-1.5 ${
            simulatorTab === 'errors'
              ? 'border-indigo-500 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <AlertCircle size={12} />
          Registro de errores
          {simulatorErrors.length > 0 && (
            <span className="bg-red-500 text-white text-[8px] font-bold rounded-full px-1.5 py-0.5 leading-none">
              {simulatorErrors.length}
            </span>
          )}
        </button>
      </div>

      {simulatorTab === 'chat' ? (
        <div className="flex-1 flex flex-col min-h-0 bg-white">

          <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
            {simMessages.length === 0 ? (
              <div className="h-full flex items-center justify-center flex-col text-center p-6 space-y-2">
                <Bot size={24} className="text-gray-300 animate-bounce" />
                <p className="text-[10px] text-gray-400 italic">Presiona "Reiniciar" o escribe un mensaje para iniciar el flujo.</p>
              </div>
            ) : (
              simMessages.map((msg) => {
                const isBot = msg.sender === 'bot'
                const isSystemAction = isBot && (
                  msg.content.startsWith('🤖 [') ||
                  msg.content.startsWith('⏸️ [') ||
                  msg.content.startsWith('✅ [') ||
                  msg.content.startsWith('🔔 [') ||
                  msg.content.startsWith('📱 [') ||
                  msg.content.startsWith('🔊 [') ||
                  msg.content.startsWith('📝 [') ||
                  msg.content.startsWith('📊 [') ||
                  msg.content.startsWith('📈 [') ||
                  msg.content.startsWith('📢 [') ||
                  msg.content.startsWith('🔕 [') ||
                  msg.content.startsWith('🗑️ [') ||
                  msg.content.startsWith('👤 [') ||
                  msg.content.startsWith('🔄 [') ||
                  msg.content.startsWith('⏳ [') ||
                  msg.content.startsWith('📧 [')
                )

                if (isSystemAction) {
                  return (
                    <div key={msg.id} className="mx-auto max-w-[85%] bg-indigo-50/50 border border-indigo-500/10 rounded-xl p-2.5 text-[9px] text-indigo-650 font-mono text-center leading-relaxed">
                      {msg.content}
                    </div>
                  )
                }

                return (
                  <div key={msg.id} className={`flex items-start gap-2.5 max-w-[85%] ${isBot ? '' : 'ml-auto flex-row-reverse'}`}>
                    {isBot && (
                      <div className="w-6 h-6 rounded-full bg-indigo-655/10 border border-indigo-500/20 flex items-center justify-center shrink-0 text-indigo-650">
                        <Bot size={11} />
                      </div>
                    )}
                    <div className={`rounded-2xl p-3 text-xs leading-relaxed ${
                      isBot
                        ? 'bg-gray-50 border border-gray-200 text-gray-800'
                        : 'bg-indigo-600 text-white rounded-tr-none'
                      }`}>
                      {(() => {
                        let isMedia = false
                        let attachmentsList: any[] = []
                        let mediaText = ''
                        try {
                          const parsed = JSON.parse(msg.content)
                          if (parsed && parsed._isMedia) {
                            isMedia = true
                            mediaText = parsed.text || ''
                            if (parsed.attachments && Array.isArray(parsed.attachments)) {
                              attachmentsList = parsed.attachments
                            } else if (parsed.mediaUrl && parsed.mediaType) {
                              attachmentsList = [{ url: parsed.mediaUrl, type: parsed.mediaType, name: parsed.name }]
                            }
                          }
                        } catch (e) {}

                        if (isMedia && attachmentsList.length > 0) {
                          return (
                            <div className="space-y-3 max-w-xs">
                              {mediaText && <p className="whitespace-pre-wrap mb-1">{mediaText}</p>}

                              <div className="space-y-2">
                                {attachmentsList.map((att: any, idx: number) => (
                                  <div key={idx} className={`overflow-hidden rounded-xl border p-1 bg-black/5 border-gray-200/50`}>
                                    {att.type === 'image' && (
                                      <img src={att.url} alt={att.name || 'Imagen'} className="max-w-full max-h-48 rounded-lg object-cover mx-auto" />
                                    )}
                                    {att.type === 'video' && (
                                      <video src={att.url} controls className="max-w-full max-h-48 rounded-lg mx-auto" />
                                    )}
                                    {att.type === 'audio' && (
                                      <audio src={att.url} controls className="w-full" />
                                    )}
                                    {att.type === 'document' && (
                                      <a href={att.url} target="_blank" rel="noopener noreferrer" className={`flex items-center justify-between gap-1.5 p-2 rounded-lg font-bold text-[9px] uppercase transition-all select-none ${isBot ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-650' : 'bg-white/10 hover:bg-white/20 text-white'}`}>
                                        <span className="truncate pr-2">{att.name || '📄 Descargar Archivo'}</span>
                                        <span className="shrink-0">⬇️</span>
                                      </a>
                                    )}
                                    {att.type === 'location' && (
                                      <a href={att.url} target="_blank" rel="noopener noreferrer" className={`flex flex-col gap-0.5 p-2.5 rounded-lg font-semibold text-[10px] transition-all select-none ${isBot ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-650' : 'bg-white/10 hover:bg-white/20 text-white'}`}>
                                        <span className="flex items-center gap-1">📍 {att.name || 'Ubicación compartida'}</span>
                                        {att.address && <span className="font-normal opacity-75">{att.address}</span>}
                                        <span className="mt-0.5 text-[9px] font-bold uppercase opacity-75">Ver en Google Maps ↗</span>
                                      </a>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )
                        }

                        return <p className="whitespace-pre-wrap">{msg.content}</p>
                      })()}
                      {isBot && msg.buttons && msg.buttons.length > 0 && (
                        <div className="mt-2 space-y-1">
                          {msg.buttons.map((btn) => (
                            <button
                              key={btn.id}
                              type="button"
                              onClick={() => {

                                const b = btn as any
                                if (b.action === 'url' && b.url) {
                                  window.open(b.url, '_blank', 'noopener,noreferrer')
                                  return
                                }
                                if (b.action === 'call' && b.phone) {
                                  window.open(`tel:${b.phone}`, '_self')
                                  return
                                }
                                sendMessage(activeConversationId, 'contact', btn.label)
                              }}
                              className="w-full text-center bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-650 font-bold text-[10px] py-1.5 rounded-lg transition-colors"
                            >
                              {BUTTON_ACTION_ICON[(btn as any).action] || ''} {btn.label}
                            </button>
                          ))}
                        </div>
                      )}
                      <span className="text-[8px] text-gray-400 block mt-1 text-right select-none">
                        {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  </div>
                )
              })
            )}
            <div ref={simulatorEndRef} />
          </div>

          <form onSubmit={handleSendSimulatedMessage} className="p-3 border-t border-gray-200 bg-white flex flex-col gap-2 shrink-0">

            {attachedFile && (
              <div className="flex items-center justify-between gap-2 p-2 bg-indigo-50/55 border border-indigo-100 rounded-xl animate-fade-in">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-indigo-150 flex items-center justify-center text-indigo-600 font-bold text-xs shrink-0 select-none">
                    {attachedFile.type === 'image' && '📷'}
                    {attachedFile.type === 'video' && '🎥'}
                    {attachedFile.type === 'audio' && '🎵'}
                    {attachedFile.type === 'document' && '📄'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold text-gray-800 truncate leading-none">{attachedFile.name}</p>
                    <p className="text-[8px] text-gray-400 capitalize leading-none mt-1">{attachedFile.type}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachedFile(null)}
                  className="w-6 h-6 rounded-lg hover:bg-red-50 flex items-center justify-center text-gray-400 hover:text-red-500 transition-colors shrink-0"
                >
                  <X size={12} />
                </button>
              </div>
            )}

            <div className="flex gap-2 items-center">

              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept="image/*,video/*,audio/*,application/pdf,text/*"
                className="hidden"
              />
              <button
                type="button"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
                className={`w-9 h-9 rounded-xl border border-gray-200 flex items-center justify-center text-gray-500 hover:text-indigo-650 hover:border-indigo-150 hover:bg-indigo-50/30 transition-all shrink-0 active:scale-95 disabled:opacity-50`}
                title="Adjuntar imagen o archivo"
              >
                {isUploading ? (
                  <Loader2 size={13} className="animate-spin text-indigo-650" />
                ) : (
                  <Paperclip size={13} />
                )}
              </button>

              <input
                type="text"
                value={simulatedInput}
                onChange={(e) => setSimulatedInput(e.target.value)}
                placeholder={attachedFile ? "Añadir leyenda..." : "Escribe un mensaje de prueba..."}
                className="flex-1 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 transition-colors"
              />

              <button
                type="submit"
                disabled={isUploading}
                className="w-9 h-9 rounded-xl bg-indigo-600 hover:bg-indigo-500 flex items-center justify-center text-white shrink-0 shadow-lg shadow-indigo-600/20 transition-all active:scale-95 disabled:opacity-50"
              >
                <Send size={13} />
              </button>
            </div>
          </form>

        </div>
      ) : simulatorTab === 'variables' ? (

        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-white">

          <div>
            <h4 className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <Tag size={10} className="text-yellow-600" />
              Etiquetas del Contacto
            </h4>
            <div className="flex flex-wrap gap-1.5 p-3 rounded-2xl bg-gray-50 border border-gray-200 min-h-[50px] items-center">
              {(!simContact || !simContact.tags || simContact.tags.length === 0) ? (
                <span className="text-[10px] text-gray-400 italic self-center mx-auto">Sin etiquetas asignadas.</span>
              ) : (
                simContact.tags.map((tag) => (
                  <span key={tag} className="flex items-center gap-1 text-[9px] font-bold bg-indigo-50 border border-indigo-500/20 text-indigo-650 px-2.5 py-0.5 rounded-full select-none">
                    {tag}
                    <button
                      type="button"
                      onClick={() => {
                        const newTags = simContact.tags.filter(t => t !== tag)
                        updateContactTags(activeContactId, newTags)
                      }}
                      className="text-indigo-400 hover:text-red-500 font-extrabold text-[10px] ml-0.5 select-none focus:outline-none"
                      title="Quitar etiqueta"
                    >
                      ×
                    </button>
                  </span>
                ))
              )}
            </div>

            <div className="flex gap-2 items-center mt-2 justify-end select-none">
              <select
                onChange={(e) => {
                  const val = e.target.value
                  if (!val || !simContact) return
                  if (val === 'NEW_TAG_OPTION') {
                    const name = prompt('Nombre de la nueva etiqueta:')
                    if (name && name.trim()) {
                      const clean = name.trim()
                      if (!simContact.tags.includes(clean)) {
                        const newTags = [...(simContact.tags || []), clean]
                        updateContactTags(activeContactId, newTags)
                      }
                    }
                  } else {
                    if (!simContact.tags.includes(val)) {
                      const newTags = [...(simContact.tags || []), val]
                      updateContactTags(activeContactId, newTags)
                    }
                  }
                  e.target.value = ''
                }}
                className="bg-white border border-gray-200 rounded-lg px-2 py-1 text-[9px] font-bold text-gray-700 hover:border-gray-300 focus:outline-none cursor-pointer"
              >
                <option value="">+ Añadir etiqueta...</option>
                <option value="NEW_TAG_OPTION">[Crear nueva etiqueta]</option>
                {allSimTags.filter(tag => !simContact?.tags?.includes(tag)).map(tag => (
                  <option key={tag} value={tag}>{tag}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <h4 className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <Database size={10} className="text-yellow-600" />
              Campos Personalizados (CUF)
            </h4>
            <div className="border border-gray-200 rounded-2xl overflow-hidden bg-gray-50/50">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-[8px] font-bold text-gray-400 uppercase tracking-wider">
                    <th className="py-2 px-3">Variable</th>
                    <th className="py-2 px-3">Valor</th>
                    <th className="py-2 px-2 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-150">
                  {(!simContact || !simContact.variables || Object.keys(simContact.variables).filter(k => !k.startsWith('__')).length === 0) ? (
                    <tr>
                      <td colSpan={3} className="py-4 px-3 text-[10px] text-gray-400 italic text-center">
                        Sin variables registradas.
                      </td>
                    </tr>
                  ) : (
                    Object.entries(simContact.variables).filter(([key]) => !key.startsWith('__')).map(([key, val]) => (
                      <tr key={key} className="hover:bg-white transition-colors text-[10px] text-gray-700">
                        <td className="py-2 px-3 font-mono font-medium text-gray-500 break-all">{key}</td>
                        <td className="py-2 px-3 break-all font-semibold text-gray-800">{String(val)}</td>
                        <td className="py-2 px-2 text-right">
                          <button
                            onClick={() => deleteContactVariable(activeContactId, key)}
                            className="text-gray-400 hover:text-red-500 p-1 rounded hover:bg-gray-100 transition-colors"
                            title="Eliminar variable"
                          >
                            <Trash size={10} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      ) : (

        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-white">
          <div className="flex items-center justify-between border-b border-gray-100 pb-2 mb-2">
            <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Registro de Ejecución</span>
            {simulatorErrors.length > 0 && (
              <button
                onClick={() => useChatbotStore.setState({ simulatorErrors: [] })}
                className="text-[9px] font-bold text-red-500 hover:text-red-650 hover:underline"
              >
                Limpiar todo
              </button>
            )}
          </div>

          {simulatorErrors.length === 0 ? (
            <div className="h-full flex items-center justify-center flex-col text-center p-6 text-gray-300">
              <Bot size={24} className="mb-2" />
              <p className="text-[10px] text-gray-400 italic">No se han registrado alertas ni errores en esta simulación.</p>
            </div>
          ) : (
            simulatorErrors.map((err) => (
              <div key={err.id} className="p-3 rounded-xl border border-red-100 bg-red-50/20 space-y-1.5 animate-slide-left">
                <div className="flex justify-between items-start gap-2">
                  <span className="text-[10px] font-bold text-red-650">{err.nodeName} ({err.actionType})</span>
                  <span className="text-[8px] text-gray-400">{err.timestamp}</span>
                </div>
                <p className="text-[10px] text-red-500 leading-relaxed font-mono whitespace-pre-wrap">{err.error}</p>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}
