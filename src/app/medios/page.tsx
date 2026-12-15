'use client'

import { useMemo, useRef, useState } from 'react'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore } from '@/lib/store'
import {
  Image as ImageIcon,
  Sparkles,
  Folder,
  FolderPlus,
  Upload,
  Loader2,
  Trash2,
  Pencil,
  X,
  Check,
  FolderOpen,
  FileText,
  ShieldCheck,
  Video as VideoIcon
} from 'lucide-react'
import type { MediaChannelType } from '@/types'
import { supabase } from '@/lib/supabase'

const MEDIA_CHANNEL_OPTIONS: { value: MediaChannelType; label: string }[] = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Correo' },
  { value: 'facebook', label: 'Messenger' },
  { value: 'instagram', label: 'Instagram' }
]

export default function MediosPage() {
  const {
    bots,
    activeBotId,
    mediaFolders,
    mediaItems,
    createMediaFolder,
    renameMediaFolder,
    deleteMediaFolder,
    addMediaItem,
    updateMediaItem,
    deleteMediaItem,
    updateBotSettings
  } = useChatbotStore()

  const activeBot = bots.find(b => b.id === activeBotId) || bots.find(b => b.status === 'active') || bots[0]
  const botId = activeBot?.id || ''

  const myFolders = useMemo(
    () => mediaFolders.filter(f => f.bot_id === botId).sort((a, b) => a.name.localeCompare(b.name)),
    [mediaFolders, botId]
  )

  const [pinDraft, setPinDraft] = useState('')
  const [showUploadPortal, setShowUploadPortal] = useState(false)
  const [linkCopied, setLinkCopied] = useState(false)
  const savedPin = String(activeBot?.settings?.mediaUploadPin || '')
  const uploadPortalUrl = typeof window !== 'undefined' && botId ? `${window.location.origin}/subir-medios/${botId}` : ''

  const [activeTab, setActiveTab] = useState<'images' | 'documents'>('images')
  const myItems = useMemo(() => mediaItems.filter(m => m.bot_id === botId && m.file_type !== 'document'), [mediaItems, botId])
  const myDocuments = useMemo(() => mediaItems.filter(m => m.bot_id === botId && m.file_type === 'document'), [mediaItems, botId])

  const [selectedFolderId, setSelectedFolderId] = useState<'all' | 'none' | string>('all')

  const proposalReferenceFolderIds: string[] = Array.isArray(activeBot?.settings?.aiTools?.proposalReferenceFolderIds)
    ? activeBot.settings.aiTools.proposalReferenceFolderIds.map(String)
    : []
  const toggleProposalReferenceFolder = (folderId: string) => {
    if (!activeBot) return
    const next = proposalReferenceFolderIds.includes(folderId)
      ? proposalReferenceFolderIds.filter(id => id !== folderId)
      : [...proposalReferenceFolderIds, folderId]
    updateBotSettings(activeBot.id, { aiTools: { ...(activeBot.settings?.aiTools || {}), proposalReferenceFolderIds: next } })
  }
  const visibleItems = useMemo(() => {
    if (selectedFolderId === 'all') return myItems
    if (selectedFolderId === 'none') return myItems.filter(m => !m.folder_id)
    return myItems.filter(m => m.folder_id === selectedFolderId)
  }, [myItems, selectedFolderId])

  const [showNewFolder, setShowNewFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null)
  const [renamingFolderName, setRenamingFolderName] = useState('')

  const [isUploading, setIsUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [isConvertingWebp, setIsConvertingWebp] = useState(false)
  const [webpResult, setWebpResult] = useState<string | null>(null)
  const webpItemCount = useMemo(
    () => mediaItems.filter(i => i.bot_id === botId && /\.webp($|[?#])/i.test(i.url || '')).length,
    [mediaItems, botId]
  )

  const handleConvertWebp = async () => {
    if (!botId || isConvertingWebp) return
    setIsConvertingWebp(true)
    setWebpResult(null)
    try {
      const res = await fetch('/api/media/convert-webp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudieron convertir las imágenes.')
      if (data.converted > 0) {
        setWebpResult(`✅ ${data.converted} imagen(es) convertida(s) a JPG. Recargando…`)

        setTimeout(() => window.location.reload(), 1200)
      } else {
        setWebpResult(data.total === 0 ? 'No hay imágenes WebP que convertir.' : `No se pudo convertir ninguna (${data.failed} con error).`)
      }
    } catch (err: any) {
      setWebpResult(err.message || 'No se pudieron convertir las imágenes.')
    } finally {
      setIsConvertingWebp(false)
    }
  }

  const handleCreateFolder = () => {
    const name = newFolderName.trim()
    if (!name || !botId) return
    createMediaFolder(botId, name)
    setNewFolderName('')
    setShowNewFolder(false)
  }

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    if (files.length === 0 || !botId) return
    const targetFolderId = selectedFolderId === 'all' || selectedFolderId === 'none' ? null : selectedFolderId
    setIsUploading(true)
    setUploadError(null)
    setUploadProgress({ done: 0, total: files.length })
    const failedNames: string[] = []

    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      try {
        const form = new FormData()
        form.append('file', file)
        form.append('type', 'image')
        const res = await fetch('/api/upload-media', { method: 'POST', body: form })
        const data = await res.json()
        if (!res.ok || !data.url) throw new Error(data.error || 'No se pudo subir la imagen.')
        await addMediaItem(botId, {
          folderId: targetFolderId,
          name: file.name.replace(/\.[^./]+$/, ''),
          description: '',
          url: data.url
        })
      } catch (err: any) {
        failedNames.push(file.name)
      }
      setUploadProgress({ done: i + 1, total: files.length })
    }
    if (failedNames.length > 0) {
      setUploadError(`No se pudieron subir ${failedNames.length} imagen(es): ${failedNames.join(', ')}`)
    }
    setIsUploading(false)
    setUploadProgress(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const [isUploadingVideo, setIsUploadingVideo] = useState(false)
  const [videoProgress, setVideoProgress] = useState<{ done: number; total: number; phase: 'subiendo' | 'comprimiendo' } | null>(null)
  const videoInputRef = useRef<HTMLInputElement>(null)

  const handleVideoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    if (files.length === 0 || !botId) return
    const targetFolderId = selectedFolderId === 'all' || selectedFolderId === 'none' ? null : selectedFolderId
    setIsUploadingVideo(true)
    setUploadError(null)
    const failures: string[] = []
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      try {
        setVideoProgress({ done: i, total: files.length, phase: 'subiendo' })
        const prep = await fetch('/api/media/signed-upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ botId, fileName: file.name, size: file.size, contentType: file.type })
        })
        const info = await prep.json()
        if (!prep.ok || !info.token) throw new Error(`${file.name}: ${info.error || 'no se pudo preparar la subida.'}`)
        const { error: upErr } = await supabase.storage.from('media').uploadToSignedUrl(info.path, info.token, file, { contentType: info.contentType })
        if (upErr) throw new Error(`${file.name}: ${upErr.message}`)

        setVideoProgress({ done: i, total: files.length, phase: 'comprimiendo' })
        const res = await fetch('/api/media/compress-video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ botId, path: info.path })
        })
        const out = await res.json().catch(() => ({}))
        if (!res.ok || !out.publicUrl) throw new Error(`${file.name}: ${out.error || 'no se pudo comprimir el video.'}`)

        await addMediaItem(botId, {
          folderId: targetFolderId,
          name: file.name.replace(/\.[^./]+$/, ''),
          description: '',
          url: out.publicUrl,
          fileType: 'video'
        })
      } catch (err: any) {
        failures.push(err?.message || file.name)
      }
    }
    if (failures.length > 0) setUploadError(failures.join(' · '))
    setIsUploadingVideo(false)
    setVideoProgress(null)
    if (videoInputRef.current) videoInputRef.current.value = ''
  }

  const [isUploadingDoc, setIsUploadingDoc] = useState(false)
  const [docUploadProgress, setDocUploadProgress] = useState<{ done: number; total: number } | null>(null)
  const [docUploadError, setDocUploadError] = useState<string | null>(null)
  const docFileInputRef = useRef<HTMLInputElement>(null)

  const handleDocumentFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    if (files.length === 0 || !botId) return
    setIsUploadingDoc(true)
    setDocUploadError(null)
    setDocUploadProgress({ done: 0, total: files.length })
    const failedNames: string[] = []
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      try {
        const form = new FormData()
        form.append('file', file)

        form.append('type', 'document')
        const res = await fetch('/api/upload-media', { method: 'POST', body: form })
        const data = await res.json()
        if (!res.ok || !data.url) throw new Error(data.error || 'No se pudo subir el documento.')
        await addMediaItem(botId, {
          folderId: null,
          name: file.name.replace(/\.[^./]+$/, ''),
          description: '',
          url: data.url,
          fileType: 'document'
        })
      } catch (err: any) {
        failedNames.push(file.name)
      }
      setDocUploadProgress({ done: i + 1, total: files.length })
    }
    if (failedNames.length > 0) {
      setDocUploadError(`No se pudieron subir ${failedNames.length} documento(s): ${failedNames.join(', ')}`)
    }
    setIsUploadingDoc(false)
    setDocUploadProgress(null)
    if (docFileInputRef.current) docFileInputRef.current.value = ''
  }

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Sidebar />
      <Header />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-4 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)] relative z-10">
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-gray-900">Medios</h1>
            <p className="text-gray-400 text-[10px] mt-1 font-medium max-w-2xl">
              Biblioteca de imágenes y videos organizada en carpetas. "Imágenes Inteligentes" (Centro de IA) puede buscar y mandar estas imágenes según su descripción, y los asesores pueden adjuntarlas manualmente desde la Bandeja de Entrada.
            </p>
          </div>

          <div className="bg-white border border-gray-150 rounded-2xl shadow-sm">
            <button
              type="button"
              onClick={() => setShowUploadPortal(v => !v)}
              className="w-full flex items-center justify-between px-4 py-3 text-left"
            >
              <span className="text-xs font-extrabold text-gray-700">
                Portal de subida sin login {savedPin ? <span className="text-emerald-600 font-bold">· activo</span> : <span className="text-gray-400 font-medium">· sin activar</span>}
              </span>
              <span className="text-gray-400 text-[10px] font-bold">{showUploadPortal ? 'Ocultar' : 'Configurar'}</span>
            </button>
            {showUploadPortal && (
              <div className="px-4 pb-4 space-y-3 border-t border-gray-100 pt-3">
                <p className="text-[10.5px] text-gray-500 leading-relaxed max-w-xl">
                  Comparte este enlace con tu equipo para que suban fotos a Medios sin necesidad de loguearse en el panel — solo necesitan el PIN que definas aquí. Déjalo vacío para desactivar el portal para este bot.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={pinDraft || savedPin}
                    onChange={(e) => setPinDraft(e.target.value)}
                    placeholder="Ej. 4821"
                    className="w-32 bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => { if (activeBot) { updateBotSettings(activeBot.id, { mediaUploadPin: pinDraft.trim() }); setPinDraft('') } }}
                    className="bg-[#FFD400] hover:bg-[#e6be00] text-gray-900 text-[10.5px] font-extrabold px-3.5 py-2 rounded-xl transition-colors"
                  >
                    Guardar PIN
                  </button>
                </div>
                {savedPin && uploadPortalUrl && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={uploadPortalUrl}
                      className="flex-1 min-w-0 bg-gray-50 border border-gray-150 rounded-xl px-3 py-2 text-[11px] text-gray-500 font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => { navigator.clipboard.writeText(uploadPortalUrl); setLinkCopied(true); setTimeout(() => setLinkCopied(false), 2000) }}
                      className="shrink-0 bg-white border border-gray-200 hover:border-gray-300 text-gray-700 text-[10.5px] font-bold px-3 py-2 rounded-xl transition-colors"
                    >
                      {linkCopied ? 'Copiado ✓' : 'Copiar enlace'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 bg-white border border-gray-150 rounded-2xl p-1.5 shadow-sm w-fit">
            <button
              onClick={() => setActiveTab('images')}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[10.5px] font-bold transition-colors ${activeTab === 'images' ? 'bg-[#FFD400] text-gray-900' : 'text-gray-500 hover:bg-gray-50'}`}
            >
              <ImageIcon size={13} /> Imágenes
            </button>
            <button
              onClick={() => setActiveTab('documents')}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[10.5px] font-bold transition-colors ${activeTab === 'documents' ? 'bg-[#FFD400] text-gray-900' : 'text-gray-500 hover:bg-gray-50'}`}
            >
              <ShieldCheck size={13} /> Documentos con seguridad
              <span className="text-[9px] font-semibold opacity-60">{myDocuments.length}</span>
            </button>
          </div>

          {activeTab === 'images' && (
          <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-5 items-start">

            <div className="bg-white border border-gray-150 rounded-2xl p-3 shadow-sm space-y-1">
              <button
                onClick={() => setSelectedFolderId('all')}
                className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold transition-colors ${selectedFolderId === 'all' ? 'bg-[#FFD400] text-gray-900' : 'text-gray-600 hover:bg-gray-50'}`}
              >
                <ImageIcon size={14} /> Todas <span className="ml-auto text-[10px] font-semibold opacity-60">{myItems.length}</span>
              </button>
              <button
                onClick={() => setSelectedFolderId('none')}
                className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold transition-colors ${selectedFolderId === 'none' ? 'bg-[#FFD400] text-gray-900' : 'text-gray-600 hover:bg-gray-50'}`}
              >
                <FolderOpen size={14} /> Sin carpeta
                <span className="ml-auto text-[10px] font-semibold opacity-60">{myItems.filter(m => !m.folder_id).length}</span>
              </button>

              <div className="pt-1 mt-1 border-t border-gray-100 space-y-1">
                {myFolders.map(folder => (
                  <div key={folder.id} className="group relative">
                    {renamingFolderId === folder.id ? (
                      <div className="flex items-center gap-1 px-2 py-1">
                        <input
                          autoFocus
                          value={renamingFolderName}
                          onChange={(e) => setRenamingFolderName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') { renameMediaFolder(folder.id, renamingFolderName); setRenamingFolderId(null) }
                            if (e.key === 'Escape') setRenamingFolderId(null)
                          }}
                          className="flex-1 min-w-0 text-xs font-semibold border border-indigo-300 rounded-lg px-2 py-1 focus:outline-none"
                        />
                        <button onClick={() => { renameMediaFolder(folder.id, renamingFolderName); setRenamingFolderId(null) }} className="text-emerald-600 p-1"><Check size={13} /></button>
                        <button onClick={() => setRenamingFolderId(null)} className="text-gray-400 p-1"><X size={13} /></button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setSelectedFolderId(folder.id)}
                        className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold transition-colors ${selectedFolderId === folder.id ? 'bg-[#FFD400] text-gray-900' : 'text-gray-600 hover:bg-gray-50'}`}
                      >
                        <Folder size={14} className="shrink-0" />
                        <span className="truncate">{folder.name}</span>
                        {proposalReferenceFolderIds.includes(folder.id) && (
                          <span title="Referencia para propuesta visual" className="shrink-0 text-violet-500"><Sparkles size={11} /></span>
                        )}
                        <span className="ml-auto text-[10px] font-semibold opacity-60 shrink-0">{myItems.filter(m => m.folder_id === folder.id).length}</span>
                      </button>
                    )}
                    {renamingFolderId !== folder.id && (
                      <div className="hidden group-hover:flex items-center gap-0.5 absolute right-1 top-1/2 -translate-y-1/2 bg-white/95 rounded-lg px-0.5">
                        <button
                          onClick={(e) => { e.stopPropagation(); setRenamingFolderId(folder.id); setRenamingFolderName(folder.name) }}
                          className="p-1 text-gray-400 hover:text-indigo-600"
                          title="Renombrar carpeta"
                        >
                          <Pencil size={11} />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            if (confirm(`¿Eliminar la carpeta "${folder.name}"? Las imágenes dentro pasarán a "Sin carpeta".`)) {
                              deleteMediaFolder(folder.id)
                              if (selectedFolderId === folder.id) setSelectedFolderId('all')
                            }
                          }}
                          className="p-1 text-gray-400 hover:text-red-500"
                          title="Eliminar carpeta"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {showNewFolder ? (
                <div className="flex items-center gap-1 px-1 pt-1">
                  <input
                    autoFocus
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleCreateFolder(); if (e.key === 'Escape') setShowNewFolder(false) }}
                    placeholder="Nombre de la carpeta"
                    className="flex-1 min-w-0 text-xs font-semibold border border-indigo-300 rounded-lg px-2 py-1.5 focus:outline-none"
                  />
                  <button onClick={handleCreateFolder} className="text-emerald-600 p-1"><Check size={14} /></button>
                  <button onClick={() => setShowNewFolder(false)} className="text-gray-400 p-1"><X size={14} /></button>
                </div>
              ) : (
                <button
                  onClick={() => setShowNewFolder(true)}
                  className="w-full flex items-center gap-2 px-3 py-2 mt-1 rounded-xl text-[11px] font-bold text-gray-400 hover:text-indigo-600 hover:bg-gray-50 transition-colors border-2 border-dashed border-gray-150"
                >
                  <FolderPlus size={13} /> Nueva carpeta
                </button>
              )}
            </div>

            <div className="bg-white border border-gray-150 rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xs font-extrabold text-gray-700">
                  {selectedFolderId === 'all' ? 'Todas las imágenes y videos' : selectedFolderId === 'none' ? 'Sin carpeta' : myFolders.find(f => f.id === selectedFolderId)?.name || ''}
                </h3>
                <div className="flex items-center gap-2">
                  {selectedFolderId !== 'all' && selectedFolderId !== 'none' && (() => {
                    const isRef = proposalReferenceFolderIds.includes(selectedFolderId)
                    return (
                      <button
                        type="button"
                        onClick={() => toggleProposalReferenceFolder(selectedFolderId)}
                        title="La IA usará las fotos de esta carpeta como base para generar una propuesta visual cuando el cliente no mande su propia referencia (siempre de una sola carpeta). Requiere Propuestas Visuales con Generar con IA o Referencia de Medios activo."
                        className={`flex items-center gap-1.5 border text-[10px] font-extrabold px-3.5 py-2 rounded-xl transition-colors ${isRef ? 'bg-violet-600 border-violet-600 text-white hover:bg-violet-700' : 'bg-white border-gray-200 text-gray-700 hover:border-gray-300'}`}
                      >
                        <Sparkles size={13} />
                        {isRef ? 'Referencia para propuesta visual ✓' : 'Referencia para propuesta visual'}
                      </button>
                    )
                  })()}
                  {uploadError && <span className="text-[10px] font-semibold text-red-600 max-w-[320px]" title={uploadError}>{uploadError}</span>}
                  {webpResult && <span className="text-[10px] font-semibold text-gray-600 max-w-[280px] truncate" title={webpResult}>{webpResult}</span>}
                  {webpItemCount > 0 && (
                    <button
                      type="button"
                      disabled={isConvertingWebp || !botId}
                      onClick={handleConvertWebp}
                      title="WhatsApp no acepta imágenes en formato WebP — esto las convierte a JPG para que sí se puedan mandar."
                      className="flex items-center gap-1.5 bg-white border border-gray-200 hover:border-gray-300 disabled:opacity-50 text-gray-700 text-[10px] font-extrabold px-3.5 py-2 rounded-xl transition-colors"
                    >
                      {isConvertingWebp && <Loader2 size={13} className="animate-spin" />}
                      {isConvertingWebp ? 'Convirtiendo…' : `Convertir ${webpItemCount} WebP a JPG`}
                    </button>
                  )}
                  <input ref={videoInputRef} type="file" accept="video/*" multiple className="hidden" onChange={handleVideoSelected} />
                  <button
                    type="button"
                    disabled={isUploadingVideo || !botId}
                    onClick={() => videoInputRef.current?.click()}
                    title="Se comprimen automáticamente a MP4 de máximo 16 MB (lo que acepta WhatsApp). Hasta 100 MB y 3 minutos."
                    className="flex items-center gap-1.5 bg-white border border-gray-200 hover:border-gray-300 disabled:opacity-50 text-gray-700 text-[10px] font-extrabold px-3.5 py-2 rounded-xl transition-colors"
                  >
                    {isUploadingVideo ? <Loader2 size={13} className="animate-spin" /> : <VideoIcon size={13} />}
                    {videoProgress ? `${videoProgress.phase === 'comprimiendo' ? 'Comprimiendo' : 'Subiendo'} ${videoProgress.done + 1}/${videoProgress.total}...` : 'Subir videos'}
                  </button>
                  <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleFileSelected} />
                  <button
                    type="button"
                    disabled={isUploading || !botId}
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-1.5 bg-[#FFD400] hover:bg-[#e6be00] disabled:opacity-50 text-gray-900 text-[10px] font-extrabold px-3.5 py-2 rounded-xl transition-colors"
                  >
                    {isUploading ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                    {uploadProgress ? `Subiendo ${uploadProgress.done}/${uploadProgress.total}...` : 'Subir imágenes'}
                  </button>
                </div>
              </div>

              {visibleItems.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-16 text-center select-none">
                  <div className="w-12 h-12 rounded-2xl bg-gray-50 border border-gray-150 flex items-center justify-center">
                    <ImageIcon size={20} className="text-gray-300" />
                  </div>
                  <p className="text-xs font-bold text-gray-400">Sin imágenes todavía</p>
                  <p className="text-[10px] text-gray-350 max-w-[220px]">Sube una imagen y descríbela para que la IA y los asesores puedan encontrarla.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                  {visibleItems.map(item => (
                    <MediaCard
                      key={item.id}
                      item={item}
                      folders={myFolders}
                      onUpdate={(updates) => updateMediaItem(item.id, updates)}
                      onDelete={() => { if (confirm('¿Eliminar este elemento?')) deleteMediaItem(item.id) }}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
          )}

          {activeTab === 'documents' && (
            <div className="bg-white border border-gray-150 rounded-2xl p-5 shadow-sm">
              <div className="flex items-start justify-between gap-4 mb-4">
                <div>
                  <h3 className="text-xs font-extrabold text-gray-700">Documentos con seguridad</h3>
                  <p className="text-[10px] text-gray-400 mt-1 max-w-xl">
                    Archivos (ej. PDFs) que solo se mandan si se cumple la regla que configures — canal permitido y/o correo corporativo. Tanto la IA como los asesores respetan esta regla al mandarlos.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {docUploadError && <span className="text-[10px] font-semibold text-red-600 max-w-[240px] truncate" title={docUploadError}>{docUploadError}</span>}
                  <input ref={docFileInputRef} type="file" accept=".pdf,application/pdf,.doc,.docx" multiple className="hidden" onChange={handleDocumentFileSelected} />
                  <button
                    type="button"
                    disabled={isUploadingDoc || !botId}
                    onClick={() => docFileInputRef.current?.click()}
                    className="flex items-center gap-1.5 bg-[#FFD400] hover:bg-[#e6be00] disabled:opacity-50 text-gray-900 text-[10px] font-extrabold px-3.5 py-2 rounded-xl transition-colors"
                  >
                    {isUploadingDoc ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                    {docUploadProgress ? `Subiendo ${docUploadProgress.done}/${docUploadProgress.total}...` : 'Subir documentos'}
                  </button>
                </div>
              </div>

              {myDocuments.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-16 text-center select-none">
                  <div className="w-12 h-12 rounded-2xl bg-gray-50 border border-gray-150 flex items-center justify-center">
                    <FileText size={20} className="text-gray-300" />
                  </div>
                  <p className="text-xs font-bold text-gray-400">Sin documentos todavía</p>
                  <p className="text-[10px] text-gray-350 max-w-[260px]">Sube un PDF y configura por quién se puede mandar — ej. solo por Correo y solo a un cliente con correo corporativo.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {myDocuments.map(item => (
                    <DocumentCard
                      key={item.id}
                      item={item}
                      onUpdate={(updates) => updateMediaItem(item.id, updates)}
                      onDelete={() => { if (confirm('¿Eliminar este documento?')) deleteMediaItem(item.id) }}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

function MediaCard({
  item,
  folders,
  onUpdate,
  onDelete
}: {
  item: { id: string; url: string; name: string; description: string; folder_id: string | null; send_once_smart?: boolean; file_type?: string }
  folders: { id: string; name: string }[]
  onUpdate: (updates: { name?: string; description?: string; folder_id?: string | null; send_once_smart?: boolean }) => void
  onDelete: () => void
}) {
  return (
    <div className="group relative bg-gray-50 border border-gray-150 hover:border-indigo-200 rounded-2xl overflow-hidden transition-colors">
      <div className="aspect-square bg-gray-200 overflow-hidden">
        {item.file_type === 'video'
          ? <video src={item.url} controls playsInline preload="metadata" className="w-full h-full object-cover bg-black" />
          : <img src={item.url} alt={item.name} className="w-full h-full object-cover" />}
      </div>
      <div className="p-2.5 space-y-1.5">
        <input
          type="text"
          value={item.name}
          onChange={(e) => onUpdate({ name: e.target.value })}
          placeholder="Nombre"
          className="w-full bg-transparent text-[11px] font-bold text-gray-800 focus:outline-none border-b border-transparent focus:border-indigo-300"
        />
        <textarea
          value={item.description}
          onChange={(e) => onUpdate({ description: e.target.value })}
          placeholder="Descripción (ej. Mesa exterior con sillas, color blanco)"
          rows={2}
          className="w-full bg-white border border-gray-150 rounded-lg px-2 py-1.5 text-[10px] text-gray-600 resize-none focus:outline-none focus:border-indigo-300"
        />
        <select
          value={item.folder_id || ''}
          onChange={(e) => onUpdate({ folder_id: e.target.value || null })}
          className="w-full bg-white border border-gray-150 rounded-lg px-2 py-1.5 text-[10px] font-semibold text-gray-600 focus:outline-none focus:border-indigo-300"
        >
          <option value="">Sin carpeta</option>
          {folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <label className="flex items-center gap-1.5 pt-0.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={item.send_once_smart === true}
            onChange={(e) => onUpdate({ send_once_smart: e.target.checked })}
            className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
          />
          <span className="text-[9px] font-semibold text-gray-500 leading-tight">Mandar una sola vez de forma inteligente</span>
        </label>
      </div>
      <button
        onClick={onDelete}
        className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-white/90 hover:bg-red-500 text-gray-500 hover:text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all shadow-sm"
        title="Eliminar"
      >
        <Trash2 size={12} />
      </button>
    </div>
  )
}

function DocumentCard({
  item,
  onUpdate,
  onDelete
}: {
  item: { id: string; url: string; name: string; description: string; security_rules?: { allowedChannels?: MediaChannelType[]; requireCorporateEmail?: boolean } | null }
  onUpdate: (updates: { name?: string; description?: string; security_rules?: { allowedChannels?: MediaChannelType[]; requireCorporateEmail?: boolean } | null }) => void
  onDelete: () => void
}) {
  const rules = item.security_rules || {}
  const allowedChannels: MediaChannelType[] = rules.allowedChannels || []
  const toggleChannel = (ch: MediaChannelType) => {
    const next = allowedChannels.includes(ch) ? allowedChannels.filter(c => c !== ch) : [...allowedChannels, ch]
    onUpdate({ security_rules: { ...rules, allowedChannels: next } })
  }
  return (
    <div className="group relative bg-gray-50 border border-gray-150 hover:border-indigo-200 rounded-2xl p-3.5 transition-colors">
      <div className="flex items-start gap-3">
        <a
          href={item.url}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 w-11 h-11 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-500 hover:bg-indigo-100 transition-colors"
          title="Ver documento"
        >
          <FileText size={18} />
        </a>
        <div className="flex-1 min-w-0 space-y-1.5">
          <input
            type="text"
            value={item.name}
            onChange={(e) => onUpdate({ name: e.target.value })}
            placeholder="Nombre del documento"
            className="w-full bg-transparent text-[11.5px] font-bold text-gray-800 focus:outline-none border-b border-transparent focus:border-indigo-300"
          />
          <textarea
            value={item.description}
            onChange={(e) => onUpdate({ description: e.target.value })}
            placeholder="Descripción (ej. Cotización formal con lista de precios)"
            rows={2}
            className="w-full bg-white border border-gray-150 rounded-lg px-2 py-1.5 text-[10px] text-gray-600 resize-none focus:outline-none focus:border-indigo-300"
          />
        </div>
        <button
          onClick={onDelete}
          className="shrink-0 text-gray-350 hover:text-red-500 transition-colors p-1.5 rounded-lg hover:bg-white"
          title="Eliminar documento"
        >
          <Trash2 size={13} />
        </button>
      </div>

      <div className="mt-3 pt-3 border-t border-gray-150 flex flex-col sm:flex-row sm:items-center gap-3">
        <div>
          <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider block mb-1">Canales permitidos (vacío = cualquiera)</label>
          <div className="flex flex-wrap gap-2.5">
            {MEDIA_CHANNEL_OPTIONS.map(opt => (
              <label key={opt.value} className="flex items-center gap-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={allowedChannels.includes(opt.value)}
                  onChange={() => toggleChannel(opt.value)}
                  className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="text-[9.5px] font-semibold text-gray-600">{opt.label}</span>
              </label>
            ))}
          </div>
        </div>
        <label className="flex items-center gap-1.5 cursor-pointer select-none sm:ml-auto sm:pl-3 sm:border-l sm:border-gray-150">
          <input
            type="checkbox"
            checked={rules.requireCorporateEmail === true}
            onChange={(e) => onUpdate({ security_rules: { ...rules, requireCorporateEmail: e.target.checked } })}
            className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
          />
          <span className="text-[9.5px] font-semibold text-gray-600">Solo si el correo del cliente es corporativo</span>
        </label>
      </div>
    </div>
  )
}
