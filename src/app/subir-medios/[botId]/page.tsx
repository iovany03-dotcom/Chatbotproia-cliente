'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'

interface FolderInfo {
  id: string
  name: string
}

export default function SubirMediosPage() {
  const params = useParams()
  const botId = params.botId as string

  const [pin, setPin] = useState('')
  const [checkingPin, setCheckingPin] = useState(false)
  const [pinError, setPinError] = useState('')
  const [unlocked, setUnlocked] = useState(false)
  const [botName, setBotName] = useState('')
  const [folders, setFolders] = useState<FolderInfo[]>([])

  const [selectedFolderId, setSelectedFolderId] = useState<string>('')
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')

  const [files, setFiles] = useState<File[]>([])
  const [uploading, setUploading] = useState(false)
  const [uploadResults, setUploadResults] = useState<{ name: string; ok: boolean; error?: string }[]>([])

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(`mediaUploadPin:${botId}`)
      if (saved) {
        setPin(saved)
        void checkPin(saved)
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botId])

  const checkPin = async (pinToCheck: string) => {
    if (!pinToCheck.trim()) return
    setCheckingPin(true)
    setPinError('')
    try {
      const res = await fetch(`/api/public-media-upload?botId=${encodeURIComponent(botId)}&pin=${encodeURIComponent(pinToCheck.trim())}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'PIN incorrecto.')
      setBotName(data.botName || '')
      setFolders(data.folders || [])
      setUnlocked(true)
      try { sessionStorage.setItem(`mediaUploadPin:${botId}`, pinToCheck.trim()) } catch {}
    } catch (err: any) {
      setPinError(err.message || 'PIN incorrecto.')
      setUnlocked(false)
    } finally {
      setCheckingPin(false)
    }
  }

  const handleUpload = async () => {
    if (files.length === 0) return
    setUploading(true)
    setUploadResults([])
    const results: { name: string; ok: boolean; error?: string }[] = []

    let folderIdToUse = creatingFolder ? '' : selectedFolderId
    let folderCreated = false
    for (const file of files) {
      try {
        const form = new FormData()
        form.append('botId', botId)
        form.append('pin', pin.trim())
        form.append('file', file)
        if (creatingFolder && !folderCreated) {
          form.append('newFolderName', newFolderName.trim())
        } else if (folderIdToUse) {
          form.append('folderId', folderIdToUse)
        }
        const res = await fetch('/api/public-media-upload', { method: 'POST', body: form })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'No se pudo subir.')
        if (creatingFolder && !folderCreated && data.item?.folder_id) {
          folderIdToUse = data.item.folder_id
          folderCreated = true
        }
        results.push({ name: file.name, ok: true })
      } catch (err: any) {
        results.push({ name: file.name, ok: false, error: err.message })
      }
      setUploadResults([...results])
    }
    setUploading(false)
    setFiles([])

    if (creatingFolder && folderCreated) {
      setCreatingFolder(false)
      setNewFolderName('')
      setSelectedFolderId(folderIdToUse)
      try {
        const res = await fetch(`/api/public-media-upload?botId=${encodeURIComponent(botId)}&pin=${encodeURIComponent(pin.trim())}`)
        const data = await res.json()
        if (res.ok) setFolders(data.folders || [])
      } catch {}
    }
  }

  if (!unlocked) {
    return (
      <div className="min-h-screen bg-[#f8f9fa] flex items-center justify-center p-4">
        <div className="bg-white border border-gray-150 rounded-2xl shadow-xl w-full max-w-sm p-6 space-y-4">
          <div>
            <h1 className="text-lg font-bold text-gray-900">Subir imágenes a Medios</h1>
            <p className="text-xs text-gray-500 mt-1">Ingresa el PIN que te compartieron para este negocio.</p>
          </div>
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') checkPin(pin) }}
            placeholder="PIN"
            autoFocus
            className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-gray-800 focus:outline-none focus:border-[#FFD400]"
          />
          {pinError && <p className="text-xs text-red-500 font-medium">{pinError}</p>}
          <button
            disabled={checkingPin || !pin.trim()}
            onClick={() => checkPin(pin)}
            className="w-full py-3 bg-[#FFD400] hover:bg-[#E2B20F] disabled:opacity-40 disabled:cursor-not-allowed text-black font-bold text-sm rounded-xl shadow transition-colors"
          >
            {checkingPin ? 'Verificando…' : 'Entrar'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#f8f9fa] flex items-start justify-center p-4 py-10">
      <div className="bg-white border border-gray-150 rounded-2xl shadow-xl w-full max-w-md overflow-hidden">
        <div className="px-6 py-5 border-b border-gray-100">
          <p className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">{botName}</p>
          <h1 className="text-lg font-bold text-gray-900 mt-1">Subir imágenes a Medios</h1>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase font-bold text-gray-500">Carpeta</label>
            {!creatingFolder ? (
              <div className="flex gap-1.5">
                <select
                  value={selectedFolderId}
                  onChange={(e) => setSelectedFolderId(e.target.value)}
                  className="flex-1 min-w-0 bg-white border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-gray-800 focus:outline-none focus:border-[#FFD400]"
                >
                  <option value="">Sin carpeta</option>
                  {folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
                <button
                  type="button"
                  onClick={() => setCreatingFolder(true)}
                  className="shrink-0 px-3 py-2.5 rounded-xl text-xs font-bold border border-gray-200 text-gray-600 hover:border-[#FFD400] transition-colors"
                >
                  + Nueva
                </button>
              </div>
            ) : (
              <div className="flex gap-1.5">
                <input
                  type="text"
                  autoFocus
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Nombre de la carpeta nueva"
                  className="flex-1 min-w-0 bg-white border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-gray-800 focus:outline-none focus:border-[#FFD400]"
                />
                <button
                  type="button"
                  onClick={() => { setCreatingFolder(false); setNewFolderName('') }}
                  className="shrink-0 px-3 py-2.5 rounded-xl text-xs font-bold border border-gray-200 text-gray-600 hover:border-red-300 transition-colors"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] uppercase font-bold text-gray-500">Imágenes</label>
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => setFiles(Array.from(e.target.files || []))}
              className="w-full text-xs text-gray-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-gray-100 file:text-xs file:font-bold file:text-gray-700 hover:file:bg-gray-200"
            />
            {files.length > 0 && <p className="text-[10px] text-gray-400">{files.length} imagen{files.length > 1 ? 'es' : ''} seleccionada{files.length > 1 ? 's' : ''}</p>}
          </div>

          <button
            disabled={uploading || files.length === 0 || (creatingFolder && !newFolderName.trim())}
            onClick={handleUpload}
            className="w-full py-3 bg-[#FFD400] hover:bg-[#E2B20F] disabled:opacity-40 disabled:cursor-not-allowed text-black font-bold text-sm rounded-xl shadow transition-colors"
          >
            {uploading ? 'Subiendo…' : 'Subir'}
          </button>

          {uploadResults.length > 0 && (
            <div className="space-y-1 border-t border-gray-100 pt-3">
              {uploadResults.map((r, i) => (
                <p key={i} className={`text-[11px] font-medium ${r.ok ? 'text-emerald-600' : 'text-red-500'}`}>
                  {r.ok ? '✓' : '✕'} {r.name}{r.error ? ` — ${r.error}` : ''}
                </p>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
