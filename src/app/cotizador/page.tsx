'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore } from '@/lib/store'
import { ArrowLeft, Plus, Trash, Info, Calculator, ChevronDown, ChevronRight, FlaskConical, Paperclip, X, Send, Loader2, FolderPlus, Save, Check, MapPin, Target, History, ExternalLink, Search } from 'lucide-react'
import { resolveToolProviderModel, getAvailableProviders, getProvider, type AIChatTurn } from '@/lib/aiProviders'

const SIN_CATEGORIA = 'Sin categoría'

export default function CotizadorPage() {
  const router = useRouter()
  const { bots, activeBotId, updateBotSettings, syncBotsAndFlowsToSupabase } = useChatbotStore()
  const activeBot = bots.find(b => b.id === activeBotId) || bots.find(b => b.status === 'active') || bots[0]

  const quoter = activeBot?.settings?.quoter || {}
  const items: any[] = Array.isArray(quoter.items) ? quoter.items : []

  const existingCategories: string[] = Array.from(
    new Set(items.map(i => String(i.category || '').trim()).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, 'es'))
  const currency = String(quoter.currency ?? '$')

  const pricePrefixPadding = 12 + currency.length * 7 + 8
  const smartImagesOn = activeBot?.settings?.aiTools?.smartImages === true

  const availableAiProviders = getAvailableProviders(activeBot?.settings)
  const aiToolsModels: Record<string, { provider?: string; model?: string }> = activeBot?.settings?.aiToolsModels || {}
  const updateToolModel = (toolKey: string, updates: Partial<{ provider: string; model: string }>) => {
    if (!activeBot) return
    updateBotSettings(activeBot.id, {
      aiToolsModels: { ...aiToolsModels, [toolKey]: { ...(aiToolsModels[toolKey] || {}), ...updates } }
    })
  }

  const saveQuoter = (patch: Record<string, any>) => {
    if (!activeBot) return
    updateBotSettings(activeBot.id, { ...activeBot.settings, quoter: { ...quoter, ...patch } })
  }
  const updateItem = (id: string, patch: Record<string, any>) =>
    saveQuoter({ items: items.map(item => item.id === id ? { ...item, ...patch } : item) })

  const addItem = (category?: string) => {
    const newId = 'qi-' + Date.now()
    const cat = String(category || '').trim() || SIN_CATEGORIA
    saveQuoter({ items: [...items, { id: newId, category: category || '', name: '', description: '', price: '', costPrice: '', unit: '', hints: '', imageUrls: [] }] })
    setCollapsed(prev => { if (!prev.has(cat)) return prev; const next = new Set(prev); next.delete(cat); return next })
    setExpandedItems(prev => new Set(prev).add(newId))
  }

  const addCategory = () => {
    const name = window.prompt('Nombre de la nueva categoría o carpeta:', '')
    const trimmed = (name || '').trim()
    if (!trimmed) return

    const existing = existingCategories.find(c => c.toLowerCase() === trimmed.toLowerCase())
    addItem(existing || trimmed)
  }
  const removeItem = (id: string) =>
    saveQuoter({ items: items.filter(item => item.id !== id) })

  const getItemImageUrls = (item: any): string[] => {
    if (Array.isArray(item.imageUrls)) return item.imageUrls.filter(Boolean)
    return item.imageUrl ? [item.imageUrl] : []
  }
  const handleItemFileSelected = async (itemId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (files.length === 0) return
    setItemUploadError(prev => ({ ...prev, [itemId]: '' }))
    setItemUploading(prev => ({ ...prev, [itemId]: true }))
    try {
      const uploadedUrls: string[] = []
      for (const file of files) {
        const formData = new FormData()
        formData.append('file', file)
        formData.append('type', 'image')
        const res = await fetch('/api/upload-media', { method: 'POST', body: formData })
        const data = await res.json()
        if (data.url) uploadedUrls.push(data.url)
      }
      if (uploadedUrls.length > 0) {
        const item = items.find(i => i.id === itemId)
        const current = item ? getItemImageUrls(item) : []
        updateItem(itemId, { imageUrls: [...current, ...uploadedUrls], imageUrl: undefined })
      }
      if (uploadedUrls.length < files.length) {
        setItemUploadError(prev => ({ ...prev, [itemId]: 'Alguna imagen no se pudo subir.' }))
      }
    } catch {
      setItemUploadError(prev => ({ ...prev, [itemId]: 'No se pudo subir la imagen.' }))
    } finally {
      setItemUploading(prev => ({ ...prev, [itemId]: false }))
    }
  }
  const removeItemImage = (itemId: string, url: string) => {
    const item = items.find(i => i.id === itemId)
    if (!item) return
    updateItem(itemId, { imageUrls: getItemImageUrls(item).filter(u => u !== url), imageUrl: undefined })
  }

  const [markerBusy, setMarkerBusy] = useState<Record<string, boolean>>({})
  const [markerError, setMarkerError] = useState<Record<string, string>>({})

  const uploadFile = async (file: File | Blob, filename: string): Promise<string> => {
    const formData = new FormData()
    formData.append('file', file instanceof File ? file : new File([file], filename, { type: file.type || 'image/png' }))
    formData.append('type', 'image')
    const res = await fetch('/api/upload-media', { method: 'POST', body: formData })
    const data = await res.json()
    if (!data.url) throw new Error(data.error || 'No se pudo subir la imagen.')
    return data.url as string
  }

  const loadImageElement = (src: string): Promise<HTMLImageElement> =>
    new Promise((resolve, reject) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('No se pudo cargar la imagen para marcarla.'))
      img.src = src
    })

  const drawMarker = async (imageUrl: string, xPct: number, yPct: number): Promise<Blob> => {
    const img = await loadImageElement(imageUrl)
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth || 800
    canvas.height = img.naturalHeight || 800
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('No se pudo preparar el lienzo.')
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const x = (xPct / 100) * canvas.width
    const y = (yPct / 100) * canvas.height
    const r = Math.max(canvas.width, canvas.height) * 0.035
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.strokeStyle = '#ef4444'
    ctx.lineWidth = Math.max(4, r * 0.18)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(x, y, r * 0.22, 0, Math.PI * 2)
    ctx.fillStyle = '#ef4444'
    ctx.fill()
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('No se pudo generar la imagen marcada.')), 'image/png')
    })
  }

  const handleMarkerFileSelected = async (itemId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setMarkerError(prev => ({ ...prev, [itemId]: '' }))
    setMarkerBusy(prev => ({ ...prev, [itemId]: true }))
    try {
      const originalUrl = await uploadFile(file, file.name)
      updateItem(itemId, { markerImage: { originalUrl, url: originalUrl, x: 50, y: 50, marked: false, useForRecognition: false } })
    } catch {
      setMarkerError(prev => ({ ...prev, [itemId]: 'No se pudo subir la imagen.' }))
    } finally {
      setMarkerBusy(prev => ({ ...prev, [itemId]: false }))
    }
  }

  const placeMarker = async (itemId: string, e: React.MouseEvent<HTMLDivElement>) => {
    const item = items.find(i => i.id === itemId)
    if (!item?.markerImage || markerBusy[itemId]) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100))
    const y = Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100))
    setMarkerError(prev => ({ ...prev, [itemId]: '' }))
    setMarkerBusy(prev => ({ ...prev, [itemId]: true }))
    try {
      const blob = await drawMarker(item.markerImage.originalUrl, x, y)
      const url = await uploadFile(blob, 'marcador.png')
      updateItem(itemId, { markerImage: { ...item.markerImage, url, x, y, marked: true } })
    } catch {
      setMarkerError(prev => ({ ...prev, [itemId]: 'No se pudo colocar el marcador — intenta de nuevo.' }))
    } finally {
      setMarkerBusy(prev => ({ ...prev, [itemId]: false }))
    }
  }

  const removeMarkerImage = (itemId: string) => updateItem(itemId, { markerImage: undefined })

  const toggleMarkerRecognition = (itemId: string, useForRecognition: boolean) => {
    const item = items.find(i => i.id === itemId)
    if (!item?.markerImage) return
    updateItem(itemId, { markerImage: { ...item.markerImage, useForRecognition } })
  }

  const [recognitionUploading, setRecognitionUploading] = useState<Record<string, boolean>>({})
  const [recognitionError, setRecognitionError] = useState<Record<string, string>>({})

  const handleRecognitionFileSelected = async (itemId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (files.length === 0) return
    setRecognitionError(prev => ({ ...prev, [itemId]: '' }))
    setRecognitionUploading(prev => ({ ...prev, [itemId]: true }))
    try {
      const uploadedUrls: string[] = []
      for (const file of files) {
        try {
          uploadedUrls.push(await uploadFile(file, file.name))
        } catch {}
      }
      if (uploadedUrls.length > 0) {
        const item = items.find(i => i.id === itemId)
        const current = item?.recognitionImageUrls || []
        updateItem(itemId, { recognitionImageUrls: [...current, ...uploadedUrls] })
      }
      if (uploadedUrls.length < files.length) {
        setRecognitionError(prev => ({ ...prev, [itemId]: 'Alguna imagen no se pudo subir.' }))
      }
    } finally {
      setRecognitionUploading(prev => ({ ...prev, [itemId]: false }))
    }
  }

  const removeRecognitionImage = (itemId: string, url: string) => {
    const item = items.find(i => i.id === itemId)
    if (!item) return
    updateItem(itemId, { recognitionImageUrls: (item.recognitionImageUrls || []).filter(u => u !== url) })
  }

  const recognitionImageCount = items.filter(i => i.markerImage?.marked && i.markerImage?.useForRecognition).length

  const [itemSearch, setItemSearch] = useState('')
  const normalizeSearch = (value: string) => value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
  const itemSearchNorm = normalizeSearch(itemSearch)
  const visibleItems = itemSearchNorm
    ? items.filter(item => {
        const haystack = normalizeSearch([item.name, item.description, item.hints, item.category, ...(Array.isArray((item as any).synonyms) ? (item as any).synonyms : []), (item as any).material, (item as any).features].filter(Boolean).join(' '))
        return haystack.includes(itemSearchNorm)
      })
    : items

  const categoryOrder: string[] = []
  const itemsByCategory = new Map<string, any[]>()
  for (const item of visibleItems) {
    const cat = String(item.category || '').trim() || SIN_CATEGORIA
    if (!itemsByCategory.has(cat)) { itemsByCategory.set(cat, []); categoryOrder.push(cat) }
    itemsByCategory.get(cat)!.push(item)
  }

  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(items.length > 20 ? categoryOrder : []))
  const toggleCategory = (cat: string) => setCollapsed(prev => {
    const next = new Set(prev)
    if (next.has(cat)) next.delete(cat); else next.add(cat)
    return next
  })

  const [expandedItems, setExpandedItems] = useState<Set<string>>(new Set())
  const toggleItem = (id: string) => setExpandedItems(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })

  const [categoryDrafts, setCategoryDrafts] = useState<Record<string, string>>({})

  const [synonymDrafts, setSynonymDrafts] = useState<Record<string, string>>({})
  const commitSynonymDraft = (itemId: string) => {
    if (!(itemId in synonymDrafts)) return
    const list = Array.from(new Set(synonymDrafts[itemId].split(',').map(x => x.trim()).filter(Boolean))).slice(0, 30)
    updateItem(itemId, { synonyms: list } as any)
    setSynonymDrafts(prev => { const next = { ...prev }; delete next[itemId]; return next })
  }
  const commitCategoryDraft = (id: string) => {
    setCategoryDrafts(prev => {
      if (!(id in prev)) return prev
      const typed = prev[id].trim()

      const existing = existingCategories.find(c => c.toLowerCase() === typed.toLowerCase())
      updateItem(id, { category: existing || prev[id] })
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  const [itemSaveStatus, setItemSaveStatus] = useState<Record<string, 'saving' | 'saved' | 'error'>>({})
  const saveItemNow = async (itemId: string) => {
    setItemSaveStatus(prev => ({ ...prev, [itemId]: 'saving' }))
    try {
      await syncBotsAndFlowsToSupabase()
      setItemSaveStatus(prev => ({ ...prev, [itemId]: 'saved' }))
    } catch {
      setItemSaveStatus(prev => ({ ...prev, [itemId]: 'error' }))
    } finally {
      setTimeout(() => setItemSaveStatus(prev => { const next = { ...prev }; delete next[itemId]; return next }), 2000)
    }
  }

  const [testOpen, setTestOpen] = useState(false)

  const [testMessages, setTestMessages] = useState<(AIChatTurn & { imageUrl?: string })[]>([])
  const [testInput, setTestInput] = useState('')
  const [testImageUrl, setTestImageUrl] = useState('')
  const [testUploading, setTestUploading] = useState(false)
  const [testLoading, setTestLoading] = useState(false)
  const [itemUploading, setItemUploading] = useState<Record<string, boolean>>({})
  const [itemUploadError, setItemUploadError] = useState<Record<string, string>>({})
  const [testError, setTestError] = useState('')
  const testFileInputRef = useRef<HTMLInputElement>(null)

  const uploadTestImage = async (file: File) => {
    setTestError('')
    setTestUploading(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('type', 'image')
      const res = await fetch('/api/upload-media', { method: 'POST', body: formData })
      const data = await res.json()
      if (data.url) setTestImageUrl(data.url)
      else setTestError('No se pudo subir la imagen.')
    } catch {
      setTestError('No se pudo subir la imagen.')
    } finally {
      setTestUploading(false)
    }
  }

  const handleTestFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (testFileInputRef.current) testFileInputRef.current.value = ''
    if (!file) return
    await uploadTestImage(file)
  }

  const handleTestPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const items = e.clipboardData?.items
    if (!items) return
    const imageItem = Array.from(items).find(item => item.type.startsWith('image/'))
    if (!imageItem) return
    const file = imageItem.getAsFile()
    if (!file) return
    e.preventDefault()
    uploadTestImage(file)
  }

  const handleSendTest = async () => {
    const text = testInput.trim()
    if ((!text && !testImageUrl) || testLoading || !activeBot) return
    setTestError('')
    const toolConfig = resolveToolProviderModel(activeBot?.settings, 'cotizador')
    if (!toolConfig) {
      setTestError('No hay ninguna cuenta de IA conectada. Ve a Ajustes → Integraciones y conecta OpenAI, Claude, Gemini o DeepSeek.')
      return
    }
    const priorMessages = testMessages
    const sentImageUrl = testImageUrl
    setTestMessages(prev => [...prev, { role: 'user', content: text || (sentImageUrl ? '(envió una imagen)' : ''), imageUrl: sentImageUrl || undefined }])
    setTestInput('')
    setTestImageUrl('')
    setTestLoading(true)
    try {

      const res = await fetch(`/api/bots/${activeBot.id}/cotizador-test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          history: priorMessages.map(m => ({ role: m.role, content: m.content })),
          userMessage: text,
          imageUrl: sentImageUrl || undefined
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || 'No se pudo consultar la IA.')
      setTestMessages(prev => [...prev, { role: 'assistant', content: data.reply }])
    } catch (err: any) {

      const rawMessage = String(err?.message || '')
      const isConnectionInterrupted = /load failed|failed to fetch|network ?error|network connection was lost/i.test(rawMessage)
      const friendlyMessage = isConnectionInterrupted
        ? 'Se interrumpió la conexión — esto pasa si cierras el navegador por completo mientras la IA está pensando. No es un error de la cotización: vuelve a intentarlo.'
        : `Error al consultar la IA: ${rawMessage || 'inténtalo de nuevo.'}`
      setTestMessages(prev => [...prev, { role: 'assistant', content: friendlyMessage }])
    } finally {
      setTestLoading(false)
    }
  }

  const openTest = () => {
    setTestMessages([])
    setTestInput('')
    setTestImageUrl('')
    setTestError('')
    setTestOpen(true)
  }

  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [historyQuotes, setHistoryQuotes] = useState<any[]>([])

  const openHistory = async () => {
    setHistoryOpen(true)
    if (!activeBot) return
    setHistoryError('')
    setHistoryLoading(true)
    try {
      const res = await fetch(`/api/bots/${activeBot.id}/quoter-history`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo cargar el historial.')
      setHistoryQuotes(Array.isArray(data.quotes) ? data.quotes : [])
    } catch (err: any) {
      setHistoryError(err?.message || 'No se pudo cargar el historial.')
    } finally {
      setHistoryLoading(false)
    }
  }

  const usableCount = items.filter(item => {
    if (!String(item?.name || '').trim()) return false
    const raw = item?.price
    if (raw === '' || raw === null || raw === undefined) return false
    const price = Number(raw)
    return Number.isFinite(price) && price >= 0
  }).length
  const incompleteCount = items.length - usableCount

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Sidebar />
      <Header />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-10 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)]">
        <div className="max-w-4xl space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => router.push('/tools')}
                className="flex items-center gap-1.5 text-[10px] font-bold text-gray-400 hover:text-gray-700 transition-colors mb-2"
              >
                <ArrowLeft size={12} /> Volver a Herramientas
              </button>
              <h1 className="text-2xl font-extrabold tracking-tight text-gray-900 flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-full bg-[#FFD400] flex items-center justify-center shadow-sm">
                  <Calculator size={17} className="text-[#0c0c14]" strokeWidth={2.5} />
                </span>
                Cotizador
              </h1>
              <p className="text-gray-400 text-[10.5px] mt-1.5 font-medium leading-relaxed max-w-2xl">
                Captura los elementos que cotizas y su precio. La IA los identifica en la foto que manda el cliente
                (o en lo que describa) y arma la cotización con el total real.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0">
              <button
                type="button"
                onClick={openHistory}
                className="flex items-center gap-1.5 bg-white border border-gray-150 hover:border-gray-300 text-gray-700 font-bold text-[10.5px] px-3.5 py-3 rounded-2xl shadow-sm transition-all"
              >
                <History size={13} /> Ver historial
              </button>
              <button
                type="button"
                onClick={openTest}
                className="flex items-center gap-1.5 bg-white border border-gray-150 hover:border-gray-300 text-gray-700 font-bold text-[10.5px] px-3.5 py-3 rounded-2xl shadow-sm transition-all"
              >
                <FlaskConical size={13} /> Probar cotizador
              </button>
              <label className="flex items-center gap-2.5 cursor-pointer select-none bg-white border border-gray-150 rounded-2xl px-4 py-3 shadow-sm">
                <span className="text-[11px] font-bold text-gray-900">{quoter.enabled === true ? 'Activo' : 'Inactivo'}</span>
                <span className="relative inline-flex items-center">
                  <input
                    type="checkbox"
                    checked={quoter.enabled === true}
                    onChange={(e) => saveQuoter({ enabled: e.target.checked })}
                    className="sr-only peer"
                  />
                  <span className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-[#FFD400] after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full"></span>
                </span>
              </label>
            </div>
          </div>

          {quoter.enabled === true && !smartImagesOn && (
            <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-150 rounded-2xl p-4">
              <Info size={14} className="text-amber-600 shrink-0 mt-0.5" />
              <p className="text-[10.5px] text-amber-800 leading-relaxed">
                Para que la IA cotice <strong>a partir de una foto</strong> necesitas activar también “Imágenes Inteligentes”
                en Centro de IA → Herramientas, y usar un modelo con visión. Sin eso, el cotizador solo puede usar lo que el cliente escriba.
              </p>
            </div>
          )}

          <div className="bg-white border border-gray-150 rounded-2xl p-5 shadow-sm">
            <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Símbolo de moneda</label>
            <input
              type="text"
              value={currency}
              onChange={(e) => saveQuoter({ currency: e.target.value })}
              placeholder="$"
              className="w-32 bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500 mt-1 block"
            />
          </div>

          <div className="bg-white border border-gray-150 rounded-2xl p-5 shadow-sm space-y-4">
            <div>
              <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Modelo de IA para cotizar</label>
              <p className="text-[10px] text-gray-400 mt-0.5 mb-2">El modelo que el bot usará cuando cotice — elige uno con soporte de visión si el cliente suele mandar fotos.</p>
              {availableAiProviders.length === 0 ? (
                <p className="text-[10.5px] text-gray-400">Conecta al menos un proveedor de IA en Ajustes para poder elegir un modelo.</p>
              ) : (() => {
                const saved = aiToolsModels['cotizador']
                const selectedProvider = availableAiProviders.find(p => p.id === saved?.provider) || availableAiProviders[0]
                const selectedModel = (saved?.provider === selectedProvider.id && saved?.model) ? saved.model : (selectedProvider.toolDefaultModel || selectedProvider.defaultModel)
                return (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedProvider.id}
                      onChange={(e) => {
                        const p = getProvider(e.target.value)
                        updateToolModel('cotizador', { provider: e.target.value, model: p?.toolDefaultModel || p?.defaultModel })
                      }}
                      className="bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:outline-none focus:border-indigo-500 cursor-pointer"
                    >
                      {availableAiProviders.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                    </select>
                    <select
                      value={selectedModel}
                      onChange={(e) => updateToolModel('cotizador', { model: e.target.value })}
                      className="bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:outline-none focus:border-indigo-500 cursor-pointer max-w-[260px]"
                    >
                      {selectedProvider.models.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                    </select>
                  </div>
                )
              })()}
            </div>
            <div className="pt-4 border-t border-gray-100">
              <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Límite de cotización</label>
              <p className="text-[10px] text-gray-400 mt-0.5 mb-2">Si el total de una cotización supera este monto, se notifica automáticamente a los administradores (mismos canales de "Notificar a Administradores": correo, Telegram, push). Déjalo vacío para no avisar nunca.</p>
              <div className="relative w-40">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-gray-400 font-semibold pointer-events-none">{currency}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={quoter.notifyLimit ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^0-9.]/g, '')
                    saveQuoter({ notifyLimit: raw === '' ? '' : raw })
                  }}
                  placeholder="7000"
                  style={{ paddingLeft: `${pricePrefixPadding}px` }}
                  className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl pr-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
            <div className="pt-4 border-t border-gray-100">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Mostrar desglose por elemento</label>
                  <p className="text-[10px] text-gray-400 mt-0.5 max-w-md">Con esto activo, la IA le muestra al cliente cada elemento con su precio y cantidad. Si lo apagas, solo le da una descripción de lo cotizado y el total — sin desglosar el precio por elemento. Solo aplica cuando el Cotizador manda la cotización directo (Modo asistente apagado) — con Modo asistente activo, el asesor SIEMPRE ve el desglose completo en el panel del Inbox, y al cliente solo se le manda el total (ver abajo).</p>
                </div>
                <label className="flex items-center cursor-pointer select-none shrink-0">
                  <span className="relative inline-flex items-center">
                    <input
                      type="checkbox"
                      checked={quoter.showBreakdown !== false}
                      onChange={(e) => saveQuoter({ showBreakdown: e.target.checked })}
                      className="sr-only peer"
                    />
                    <span className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-[#FFD400] after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full"></span>
                  </span>
                </label>
              </div>
            </div>
            <div className="pt-4 border-t border-gray-100">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Mandar condiciones con la primera cotización</label>
                  <p className="text-[10px] text-gray-400 mt-0.5 max-w-md">Al mandarle una cotización al cliente (botón Enviar, WhatsApp o envío automático), justo después se le manda este mensaje de condiciones. Solo se manda UNA vez por conversación: las cotizaciones siguientes o actualizadas ya no lo repiten.</p>
                </div>
                <label className="flex items-center cursor-pointer select-none shrink-0">
                  <span className="relative inline-flex items-center">
                    <input
                      type="checkbox"
                      checked={quoter.conditionsEnabled === true}
                      onChange={(e) => saveQuoter({ conditionsEnabled: e.target.checked })}
                      className="sr-only peer"
                    />
                    <span className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-[#FFD400] after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full"></span>
                  </span>
                </label>
              </div>
              {quoter.conditionsEnabled === true && (
                <textarea
                  value={String(quoter.conditionsMessage || '')}
                  onChange={(e) => saveQuoter({ conditionsMessage: e.target.value })}
                  rows={6}
                  placeholder="Ej. 50% de anticipo y el otro 50% antes del montaje…"
                  className="mt-3 w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500"
                />
              )}
            </div>
            <div className="pt-4 border-t border-gray-100">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Modo asistente</label>
                  <p className="text-[10px] text-gray-400 mt-0.5 max-w-md">
                    Con esto activo, cada cotización que arme la IA NO se le manda al cliente de inmediato — queda como borrador en la pestaña <strong>Cotizador</strong> de esa conversación en el Inbox. Ahí puedes revisarla, corregirla conversando con la IA, y mandarla tú con el botón Enviar cuando esté lista. El bot sigue respondiendo con normalidad mientras tanto. Aplica a todas las conversaciones de este bot. En el panel siempre ves el desglose completo por elemento; al mandarla con el botón Enviar, al cliente solo le llega el total, nunca el desglose.
                  </p>
                </div>
                <label className="flex items-center cursor-pointer select-none shrink-0">
                  <span className="relative inline-flex items-center">
                    <input
                      type="checkbox"
                      checked={quoter.assistantMode === true}
                      onChange={(e) => saveQuoter({ assistantMode: e.target.checked })}
                      className="sr-only peer"
                    />
                    <span className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-[#FFD400] after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full"></span>
                  </span>
                </label>
              </div>
              {quoter.assistantMode === true && (() => {
                const admins: any[] = activeBot?.settings?.admins || []
                const recipients: string[] = Array.isArray(quoter.assistantModeRecipients) ? quoter.assistantModeRecipients : []
                const autoSendText = (Array.isArray(quoter.autoSendKeywords) ? quoter.autoSendKeywords : []).join(', ')
                return (
                  <div className="mt-4 pt-4 border-t border-gray-100">
                    <div className="mb-4">
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Mandar sin aprobación cuando la cotización es de…</label>
                      <p className="text-[10px] text-gray-400 mt-0.5 mb-2 max-w-md">
                        Palabras separadas por coma (ej. aro, shimmer, mampara). Si la cotización incluye uno de estos productos y TODO lo que se ve en la foto está en el catálogo, el bot se la manda al cliente sin esperar a que la apruebes. Si hay algo sin precio, queda como borrador como siempre. Vacío = todas pasan por revisión.
                      </p>
                      <input
                        key={autoSendText}
                        type="text"
                        defaultValue={autoSendText}
                        onBlur={(e) => {
                          const next = e.target.value.split(',').map(x => x.trim()).filter(Boolean)
                          if (next.join(', ') !== autoSendText) saveQuoter({ autoSendKeywords: next })
                        }}
                        placeholder="aro, shimmer, mampara"
                        className="w-full max-w-md border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 bg-white focus:outline-none focus:border-orange-400"
                      />
                    </div>
                    <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">¿A quién le avisamos cuando haya una cotización lista para revisar?</label>
                    <p className="text-[10px] text-gray-400 mt-0.5 mb-2 max-w-md">
                      Solo avisa (mismos canales que "Notificar a Administradores": correo, Telegram, push) — no pausa el bot ni transfiere la conversación a un humano.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {admins.length === 0 && (
                        <p className="text-[10px] text-gray-400 italic">No hay administradores configurados todavía — agrégalos en Ajustes → Administradores.</p>
                      )}
                      {admins.map((admin: any) => {
                        const checked = recipients.includes(admin.name)
                        return (
                          <label key={admin.id} className={`flex items-center gap-1.5 border rounded-lg px-2.5 py-1.5 text-[10.5px] font-semibold cursor-pointer select-none transition-colors ${checked ? 'bg-orange-50 border-orange-300 text-orange-700' : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300'}`}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...recipients, admin.name]
                                  : recipients.filter(n => n !== admin.name)
                                saveQuoter({ assistantModeRecipients: next })
                              }}
                              className="rounded border-gray-300 text-orange-600 focus:ring-orange-500"
                            />
                            {admin.name}
                          </label>
                        )
                      })}
                    </div>
                  </div>
                )
              })()}
            </div>
          </div>

          <datalist id="quoter-category-options">
            {existingCategories.map(cat => <option key={cat} value={cat} />)}
          </datalist>

          <div className="bg-white border border-gray-150 rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-xs font-extrabold text-gray-900 uppercase tracking-wider">Elementos cotizables</h2>
                <p className="text-[10px] text-gray-400 mt-0.5">
                  {items.length === 0
                    ? 'Sin elementos todavía.'
                    : `${usableCount} listo${usableCount === 1 ? '' : 's'} para cotizar${incompleteCount > 0 ? ` · ${incompleteCount} sin nombre o sin precio (no se usan)` : ''}`}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={addCategory}
                  className="flex items-center gap-1.5 bg-white border border-gray-200 hover:border-gray-300 text-gray-700 font-bold text-[10px] uppercase tracking-wider px-3.5 py-2 rounded-xl shadow-sm transition-all"
                >
                  <FolderPlus size={13} /> Agregar carpeta
                </button>
                <button
                  type="button"
                  onClick={() => addItem()}
                  className="flex items-center gap-1.5 bg-[#FFD400] hover:brightness-95 text-[#0c0c14] font-bold text-[10px] uppercase tracking-wider px-3.5 py-2 rounded-xl shadow-sm transition-all"
                >
                  <Plus size={13} /> Agregar elemento
                </button>
              </div>
            </div>

            {recognitionImageCount > 0 && (
              <div className="flex items-start gap-2 bg-amber-50 border border-amber-150 rounded-xl p-3">
                <Target size={13} className="text-amber-600 shrink-0 mt-0.5" />
                <p className="text-[10px] text-amber-800 leading-relaxed">
                  {recognitionImageCount} elemento{recognitionImageCount === 1 ? '' : 's'} con imagen marcada para reconocimiento — se manda{recognitionImageCount === 1 ? '' : 'n'} a la IA junto con la foto del cliente en cada mensaje de este tipo, lo que aumenta el consumo de IA. Actívalo solo en los elementos que realmente lo necesiten.
                </p>
              </div>
            )}

            {items.length > 0 && (
              <div className="relative">
                <Search size={13} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-350 pointer-events-none" />
                <input
                  type="text"
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder="Buscar elemento por nombre, descripción o categoría…"
                  className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl pl-9 pr-9 py-2.5 text-[11.5px] text-gray-800 focus:outline-none focus:border-indigo-500"
                />
                {itemSearch && (
                  <button
                    type="button"
                    onClick={() => setItemSearch('')}
                    title="Limpiar búsqueda"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-350 hover:text-gray-600"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            )}

            {items.length === 0 ? (
              <div className="border border-dashed border-gray-200 rounded-xl p-8 text-center">
                <p className="text-[11px] text-gray-455 leading-relaxed max-w-md mx-auto">
                  Agrega los elementos que cotizas con su precio — por ejemplo “Bolsa de 50 globos”, $120, por bolsa.
                  Entre más claro sea el nombre y la descripción, mejor los identifica la IA.
                </p>
              </div>
            ) : visibleItems.length === 0 ? (
              <div className="border border-dashed border-gray-200 rounded-xl p-8 text-center">
                <p className="text-[11px] text-gray-455 leading-relaxed max-w-md mx-auto">
                  Ningún elemento coincide con "{itemSearch}".
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {categoryOrder.map(cat => {
                  const catItems = itemsByCategory.get(cat)!
                  const isCollapsed = itemSearchNorm ? false : collapsed.has(cat)
                  return (
                    <div key={cat} className="border border-gray-150 rounded-xl overflow-hidden">
                      <button
                        type="button"
                        onClick={() => toggleCategory(cat)}
                        className="w-full flex items-center justify-between gap-3 bg-[#f8f9fa] px-4 py-2.5 hover:bg-gray-100 transition-colors"
                      >
                        <span className="flex items-center gap-1.5 text-[10.5px] font-extrabold text-gray-700 uppercase tracking-wider">
                          {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                          {cat}
                          <span className="text-gray-400 font-semibold normal-case">({catItems.length})</span>
                        </span>
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => { e.stopPropagation(); addItem(cat === SIN_CATEGORIA ? '' : cat) }}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); addItem(cat === SIN_CATEGORIA ? '' : cat) } }}
                          title={`Agregar elemento en "${cat}"`}
                          className="flex items-center gap-1 text-[9.5px] font-bold text-indigo-600 hover:text-indigo-800 shrink-0"
                        >
                          <Plus size={11} /> Agregar aquí
                        </span>
                      </button>

                      {!isCollapsed && (
                        <div className="p-4 space-y-3">
                          {catItems.map((item, index) => {
                            const isItemExpanded = expandedItems.has(item.id)
                            return (
                            <div key={item.id} className="border border-gray-150 rounded-xl p-4 space-y-3 hover:border-gray-200 transition-colors">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => toggleItem(item.id)}
                                  title={isItemExpanded ? 'Colapsar elemento' : 'Abrir elemento'}
                                  className="shrink-0 text-gray-400 hover:text-gray-700 p-1"
                                >
                                  {isItemExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                </button>
                                <span className="text-[9px] font-bold text-gray-350 shrink-0 w-4">{index + 1}</span>
                                <input
                                  type="text"
                                  value={String(item.name || '')}
                                  onChange={(e) => updateItem(item.id, { name: e.target.value })}
                                  placeholder="Nombre del elemento — ej. Bolsa de 50 globos"
                                  className="flex-1 min-w-0 bg-[#f8f9fa] border border-gray-200 rounded-lg px-3 py-2 text-[11.5px] font-semibold text-gray-800 focus:outline-none focus:border-indigo-500"
                                />
                                {!isItemExpanded && (item.price === 0 || item.price) && (
                                  <span className="shrink-0 text-[10.5px] font-bold text-gray-500 hidden sm:inline">{currency}{item.price}</span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => saveItemNow(item.id)}
                                  disabled={itemSaveStatus[item.id] === 'saving'}
                                  title={
                                    itemSaveStatus[item.id] === 'error'
                                      ? 'No se pudo guardar — intenta de nuevo'
                                      : itemSaveStatus[item.id] === 'saved'
                                        ? 'Guardado'
                                        : 'Guardar este elemento ahora'
                                  }
                                  className={`shrink-0 transition-colors p-2 rounded-lg hover:bg-gray-50 disabled:opacity-50 ${
                                    itemSaveStatus[item.id] === 'error'
                                      ? 'text-red-500'
                                      : itemSaveStatus[item.id] === 'saved'
                                        ? 'text-green-600'
                                        : 'text-gray-350 hover:text-indigo-600'
                                  }`}
                                >
                                  {itemSaveStatus[item.id] === 'saving' ? (
                                    <Loader2 size={13} className="animate-spin" />
                                  ) : itemSaveStatus[item.id] === 'saved' ? (
                                    <Check size={13} />
                                  ) : (
                                    <Save size={13} />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeItem(item.id)}
                                  title="Eliminar elemento"
                                  className="shrink-0 text-gray-350 hover:text-red-500 transition-colors p-2 rounded-lg hover:bg-gray-50"
                                >
                                  <Trash size={13} />
                                </button>
                              </div>

                              {isItemExpanded && (
                              <div className="pl-7 space-y-3">
                                <div>
                                  <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Categoría</label>
                                  <input
                                    type="text"
                                    list="quoter-category-options"
                                    value={item.id in categoryDrafts ? categoryDrafts[item.id] : String(item.category || '')}
                                    onChange={(e) => setCategoryDrafts(prev => ({ ...prev, [item.id]: e.target.value }))}
                                    onBlur={() => commitCategoryDraft(item.id)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                                    placeholder={SIN_CATEGORIA}
                                    className="w-full sm:w-48 bg-[#f8f9fa] border border-gray-200 rounded-lg px-3 py-2 text-[11px] text-gray-500 focus:outline-none focus:border-indigo-500 mt-1"
                                  />
                                </div>
                                <div className="flex items-start gap-3">
                                  <div className="flex-1 min-w-0">
                                    <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Descripción</label>
                                    <textarea
                                      value={String(item.description || '')}
                                      onChange={(e) => updateItem(item.id, { description: e.target.value })}
                                      rows={2}
                                      placeholder="Qué incluye o qué es — ej. globos de 12 pulgadas, incluye inflado con helio y montaje"
                                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-lg px-3 py-2 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500 mt-1 resize-y"
                                    />
                                  </div>
                                  <div className="shrink-0 w-[136px]">
                                    <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider block text-center">Fotos</label>
                                    <div className="mt-1 flex flex-wrap justify-center gap-1.5">
                                      {getItemImageUrls(item).map((url) => (
                                        <div key={url} className="relative w-16 h-16">
                                          <img src={url} alt={String(item.name || 'Elemento')} className="w-16 h-16 rounded-lg object-cover border border-gray-200" />
                                          <button
                                            type="button"
                                            onClick={() => removeItemImage(item.id, url)}
                                            title="Quitar foto"
                                            className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-white border border-gray-200 text-gray-400 hover:text-red-500 flex items-center justify-center shadow-sm"
                                          >
                                            <X size={9} />
                                          </button>
                                        </div>
                                      ))}
                                      <label className="flex flex-col items-center justify-center gap-1 w-16 h-16 rounded-lg border border-dashed border-gray-250 bg-[#f8f9fa] text-gray-400 hover:border-indigo-400 hover:text-indigo-600 transition-colors cursor-pointer">
                                        {itemUploading[item.id] ? <Loader2 size={13} className="animate-spin" /> : <Paperclip size={13} />}
                                        <span className="text-[8px] font-semibold">{itemUploading[item.id] ? 'Subiendo' : 'Adjuntar'}</span>
                                        <input
                                          type="file"
                                          accept="image/*"
                                          multiple
                                          className="hidden"
                                          disabled={!!itemUploading[item.id]}
                                          onChange={(e) => handleItemFileSelected(item.id, e)}
                                        />
                                      </label>
                                    </div>
                                    {itemUploadError[item.id] && (
                                      <p className="text-[8px] text-red-500 mt-0.5 text-center leading-tight">{itemUploadError[item.id]}</p>
                                    )}
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                  <div>
                                    <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Precio</label>
                                    <div className="relative mt-1">
                                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-gray-400 font-semibold pointer-events-none whitespace-nowrap">{currency}</span>
                                      <input
                                        type="number"
                                        inputMode="decimal"
                                        min="0"
                                        step="0.01"
                                        value={item.price === 0 || item.price ? String(item.price) : ''}
                                        onChange={(e) => updateItem(item.id, { price: e.target.value === '' ? '' : Number(e.target.value) })}
                                        placeholder="120"
                                        style={{ paddingLeft: pricePrefixPadding }}
                                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-lg pr-3 py-2 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500"
                                      />
                                    </div>
                                  </div>
                                  <div>
                                    <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Precio de compra (opcional)</label>
                                    <div className="relative mt-1">
                                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-gray-400 font-semibold pointer-events-none whitespace-nowrap">{currency}</span>
                                      <input
                                        type="number"
                                        inputMode="decimal"
                                        min="0"
                                        step="0.01"
                                        value={item.costPrice === 0 || item.costPrice ? String(item.costPrice) : ''}
                                        onChange={(e) => updateItem(item.id, { costPrice: e.target.value === '' ? '' : Number(e.target.value) })}
                                        placeholder="80"
                                        style={{ paddingLeft: pricePrefixPadding }}
                                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-lg pr-3 py-2 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500"
                                      />
                                    </div>

                                    {Number.isFinite(Number(item.price)) && String(item.price).trim() !== '' &&
                                     Number.isFinite(Number(item.costPrice)) && String(item.costPrice).trim() !== '' && (
                                      <p className="text-[9.5px] text-gray-400 mt-1">
                                        {(() => {
                                          const price = Number(item.price)
                                          const cost = Number(item.costPrice)
                                          const margin = price - cost
                                          const pct = price > 0 ? (margin / price) * 100 : 0
                                          return `Margen: ${currency}${margin.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${pct.toFixed(0)}%)`
                                        })()}
                                      </p>
                                    )}
                                    {typeof (item as any).costSourceUrl === 'string' && /^https?:\/\//i.test((item as any).costSourceUrl) && (
                                      <a href={(item as any).costSourceUrl} target="_blank" rel="noopener noreferrer" className="block text-[9.5px] text-indigo-500 hover:underline mt-0.5 truncate">
                                        Ver dónde se compra
                                      </a>
                                    )}
                                  </div>
                                  <div>
                                    <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Unidad (opcional)</label>
                                    <input
                                      type="text"
                                      value={String(item.unit || '')}
                                      onChange={(e) => updateItem(item.id, { unit: e.target.value })}
                                      placeholder="bolsa"
                                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-lg px-3 py-2 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500 mt-1"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Cómo reconocerlo en una foto</label>
                                    <input
                                      type="text"
                                      value={String(item.hints || '')}
                                      onChange={(e) => updateItem(item.id, { hints: e.target.value })}
                                      placeholder="globos de látex redondos"
                                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-lg px-3 py-2 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500 mt-1"
                                    />
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                                  <div>
                                    <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Sinónimos (separados por coma)</label>
                                    <input
                                      type="text"
                                      value={item.id in synonymDrafts ? synonymDrafts[item.id] : (Array.isArray((item as any).synonyms) ? (item as any).synonyms.join(', ') : '')}
                                      onChange={(e) => setSynonymDrafts(prev => ({ ...prev, [item.id]: e.target.value }))}
                                      onBlur={() => commitSynonymDraft(item.id)}
                                      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                                      placeholder="guirnalda orgánica, arco de globos"
                                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-lg px-3 py-2 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500 mt-1"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Material (opcional)</label>
                                    <input
                                      type="text"
                                      value={String((item as any).material || '')}
                                      onChange={(e) => updateItem(item.id, { material: e.target.value } as any)}
                                      placeholder="madera, metal, tela"
                                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-lg px-3 py-2 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500 mt-1"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Tipo de uso</label>
                                    <select
                                      value={String((item as any).usage || '')}
                                      onChange={(e) => updateItem(item.id, { usage: e.target.value || undefined })}
                                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-lg px-3 py-2 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500 mt-1"
                                    >
                                      <option value="">Sin clasificar</option>
                                      <option value="reutilizable">Reutilizable (se renta y regresa)</option>
                                      <option value="desechable">Desechable (se queda o se consume)</option>
                                    </select>
                                  </div>
                                  <div>
                                    <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">% del subtotal (opcional)</label>
                                    <input
                                      type="number"
                                      inputMode="decimal"
                                      min="0"
                                      max="100"
                                      step="0.1"
                                      value={(item as any).percentOfSubtotal ? String((item as any).percentOfSubtotal) : ''}
                                      onChange={(e) => updateItem(item.id, { percentOfSubtotal: e.target.value === '' ? undefined : Number(e.target.value) } as any)}
                                      placeholder="30"
                                      title="Cargo que es un porcentaje del resto de la cotización (ej. desmontaje el mismo día = 30%). El sistema calcula el monto; el precio de arriba se ignora."
                                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-lg px-3 py-2 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500 mt-1"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Características (opcional)</label>
                                    <input
                                      type="text"
                                      value={String((item as any).features || '')}
                                      onChange={(e) => updateItem(item.id, { features: e.target.value } as any)}
                                      placeholder="redonda, 2 m, con luz"
                                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-lg px-3 py-2 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500 mt-1"
                                    />
                                  </div>
                                </div>

                                <div className="pt-3 border-t border-gray-100">
                                  <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider flex items-center gap-1">
                                    <MapPin size={11} /> Marcar elemento en una imagen
                                  </label>
                                  <p className="text-[9.5px] text-gray-400 mt-0.5 max-w-md">
                                    Sube una foto (ej. un montaje completo) y haz clic sobre ella para señalar exactamente dónde está este elemento.
                                  </p>

                                  {!item.markerImage ? (
                                    <label className="mt-2 flex items-center gap-1.5 w-fit bg-[#f8f9fa] border border-dashed border-gray-250 rounded-lg px-3 py-2 text-[10.5px] font-semibold text-gray-500 hover:border-indigo-400 hover:text-indigo-600 transition-colors cursor-pointer">
                                      {markerBusy[item.id] ? <Loader2 size={13} className="animate-spin" /> : <Paperclip size={13} />}
                                      {markerBusy[item.id] ? 'Subiendo…' : 'Adjuntar imagen'}
                                      <input
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        disabled={!!markerBusy[item.id]}
                                        onChange={(e) => handleMarkerFileSelected(item.id, e)}
                                      />
                                    </label>
                                  ) : (
                                    <div className="mt-2 space-y-2">
                                      <div
                                        className="relative inline-block max-w-full rounded-lg overflow-hidden border border-gray-200 cursor-crosshair"
                                        onClick={(e) => placeMarker(item.id, e)}
                                        title="Haz clic para colocar o mover el marcador"
                                      >
                                        <img
                                          src={item.markerImage.url}
                                          alt={String(item.name || 'Elemento')}
                                          className="max-h-56 max-w-full object-contain block select-none"
                                          draggable={false}
                                        />
                                        {markerBusy[item.id] && (
                                          <div className="absolute inset-0 bg-white/60 flex items-center justify-center">
                                            <Loader2 size={18} className="animate-spin text-indigo-600" />
                                          </div>
                                        )}
                                        {!item.markerImage.marked && !markerBusy[item.id] && (
                                          <div className="absolute inset-0 bg-black/40 flex items-center justify-center pointer-events-none px-3">
                                            <p className="text-[10.5px] font-bold text-white text-center leading-snug">
                                              Haz clic en la imagen para señalar dónde está este elemento
                                            </p>
                                          </div>
                                        )}
                                      </div>
                                      <div className="flex flex-wrap items-center gap-3">
                                        <button
                                          type="button"
                                          onClick={() => removeMarkerImage(item.id)}
                                          className="text-[9.5px] font-bold text-gray-400 hover:text-red-500 flex items-center gap-1"
                                        >
                                          <X size={11} /> Quitar imagen
                                        </button>
                                        {item.markerImage.marked && (
                                          <label className="flex items-center gap-1.5 cursor-pointer select-none">
                                            <input
                                              type="checkbox"
                                              checked={item.markerImage.useForRecognition === true}
                                              onChange={(e) => toggleMarkerRecognition(item.id, e.target.checked)}
                                              className="rounded border-gray-300"
                                            />
                                            <span className="text-[9.5px] font-bold text-gray-600 flex items-center gap-1">
                                              <Target size={10} /> Usar esta imagen para que la IA identifique este elemento
                                            </span>
                                          </label>
                                        )}
                                      </div>
                                      {item.markerImage.marked && (
                                        <p className="text-[9px] text-gray-400 max-w-md">Puedes hacer clic en la imagen otra vez para recolocar el marcador.</p>
                                      )}
                                    </div>
                                  )}
                                  {markerError[item.id] && (
                                    <p className="text-[9.5px] text-red-500 mt-1">{markerError[item.id]}</p>
                                  )}
                                </div>

                                <div className="pt-3 border-t border-gray-100">
                                  <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider flex items-center gap-1">
                                    <Target size={11} /> Fotos de referencia para la IA (foto completa)
                                  </label>
                                  <p className="text-[9.5px] text-gray-400 mt-0.5 max-w-md">
                                    Para cuando la foto completa YA ES este elemento (ej. una guirnalda que ocupa toda la
                                    imagen) — sin marcar ningún punto. Puedes subir varias, ej. para distintos colores.
                                  </p>
                                  <div className="mt-2 flex flex-wrap gap-2">
                                    {(item.recognitionImageUrls || []).map((url) => (
                                      <div key={url} className="relative w-16 h-16">
                                        <img src={url} alt={String(item.name || 'Elemento')} className="w-16 h-16 rounded-lg object-cover border border-gray-200" />
                                        <button
                                          type="button"
                                          onClick={() => removeRecognitionImage(item.id, url)}
                                          title="Quitar foto"
                                          className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-white border border-gray-200 text-gray-400 hover:text-red-500 flex items-center justify-center shadow-sm"
                                        >
                                          <X size={9} />
                                        </button>
                                      </div>
                                    ))}
                                    <label className="flex flex-col items-center justify-center gap-1 w-16 h-16 rounded-lg border border-dashed border-gray-250 bg-[#f8f9fa] text-gray-400 hover:border-indigo-400 hover:text-indigo-600 transition-colors cursor-pointer">
                                      {recognitionUploading[item.id] ? <Loader2 size={13} className="animate-spin" /> : <Paperclip size={13} />}
                                      <span className="text-[8px] font-semibold">{recognitionUploading[item.id] ? 'Subiendo' : 'Adjuntar'}</span>
                                      <input
                                        type="file"
                                        accept="image/*"
                                        multiple
                                        className="hidden"
                                        disabled={!!recognitionUploading[item.id]}
                                        onChange={(e) => handleRecognitionFileSelected(item.id, e)}
                                      />
                                    </label>
                                  </div>
                                  {recognitionError[item.id] && (
                                    <p className="text-[9.5px] text-red-500 mt-1">{recognitionError[item.id]}</p>
                                  )}
                                </div>
                              </div>
                              )}
                            </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="bg-white border border-gray-150 rounded-2xl p-5 shadow-sm">
            <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Prompt personalizado (opcional)</label>
            <textarea
              value={String(quoter.customPrompt || '')}
              onChange={(e) => saveQuoter({ customPrompt: e.target.value })}
              rows={5}
              placeholder={'Instrucciones específicas para cotizar — ej. "Siempre aclara que es un estimado y que el precio final depende de la visita. Agrega 15% si el evento es fuera de la ciudad."'}
              className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2.5 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500 mt-1 resize-y"
            />
            <p className="text-[9.5px] text-gray-400 leading-relaxed mt-1.5">
              Se le entrega a la IA junto con la lista de elementos, así que sirve tanto para “cuándo cotizar” como para “cómo presentar la cotización”.
            </p>
          </div>

          <div className="bg-white border border-gray-150 rounded-2xl p-5 shadow-sm">
            <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Solo cotizar fotos de… (opcional)</label>
            <input
              type="text"
              value={String(quoter.imageSubject || '')}
              onChange={(e) => saveQuoter({ imageSubject: e.target.value })}
              placeholder='Ej. "decoración con globos"'
              className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2.5 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500 mt-1"
            />
            <p className="text-[9.5px] text-gray-400 leading-relaxed mt-1.5">
              Antes de ponerle una foto a una cotización en borrador, la IA revisa las fotos de la conversación y descarta las que no muestran esto (comprobantes de pago, capturas, otras cosas). Las propuestas visuales del bot siempre cuentan. Vacío = no se filtra.
            </p>
            <label className="mt-3 flex items-center gap-2 text-[11px] font-semibold text-gray-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={quoter.requireImage === true}
                onChange={(e) => saveQuoter({ requireImage: e.target.checked })}
                className="rounded border-gray-300"
              />
              No cotizar sin imagen
            </label>
            <p className="text-[9.5px] text-gray-400 leading-relaxed mt-1">
              Solo cotiza si en la plática hay una foto del cliente (de lo de arriba, si lo llenaste) o una propuesta que el bot ya le mandó. Si no, el bot le pide una foto o le manda propuestas antes de dar precio.
            </p>
          </div>

          <div className="bg-white border border-gray-150 rounded-2xl p-5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Aprendizajes de las correcciones</label>
              <label className="flex items-center gap-2 text-[11px] font-semibold text-gray-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={quoter.learningEnabled === true}
                  onChange={(e) => saveQuoter({ learningEnabled: e.target.checked })}
                  className="rounded border-gray-300"
                />
                Aprender de los asesores
              </label>
            </div>
            <p className="text-[9.5px] text-gray-400 leading-relaxed mt-1.5">
              Cada vez que un asesor corrige una cotización (en el Inbox o por WhatsApp), la IA propone qué aprender de ese cambio. Solo los que apruebes aquí se usan al cotizar. Los de tipo “según la foto” guardan la imagen como ejemplo para cotizar fotos parecidas.
            </p>
            {(() => {
              const learnings: any[] = Array.isArray(quoter.learnings) ? quoter.learnings : []
              const pending = learnings.filter(l => l?.status !== 'approved')
              const approved = learnings.filter(l => l?.status === 'approved')
              const updateLearning = (id: string, patch: Record<string, any>) =>
                saveQuoter({ learnings: learnings.map(l => l.id === id ? { ...l, ...patch } : l) })
              const removeLearning = (id: string) => {
                if (!window.confirm('¿Borrar este aprendizaje?')) return
                saveQuoter({ learnings: learnings.filter(l => l.id !== id) })
              }
              const renderLearning = (l: any) => (
                <div key={l.id} className={`flex gap-3 rounded-xl border p-3 ${l.status === 'approved' ? 'border-emerald-100 bg-emerald-50/40' : 'border-amber-100 bg-amber-50/40'}`}>
                  {l.kind === 'visual' && l.imageUrl && (
                    <a href={l.imageUrl} target="_blank" rel="noreferrer" className="shrink-0">
                      <img src={l.imageUrl} alt="Foto de ejemplo" className="h-16 w-16 rounded-lg object-cover border border-black/10" />
                    </a>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-gray-400">
                      {l.kind === 'visual' ? 'Según la foto' : 'Regla general'}
                      {l.createdBy ? ` · enseñó ${l.createdBy}` : ''}
                      {l.createdAt ? ` · ${new Date(l.createdAt).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}` : ''}
                    </p>
                    <textarea
                      value={String(l.text || '')}
                      onChange={(e) => updateLearning(l.id, { text: e.target.value })}
                      rows={2}
                      className="mt-1 w-full resize-y rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-[11px] text-gray-800 focus:border-indigo-500 focus:outline-none"
                    />
                    {l.correction && (
                      <p className="mt-1 text-[9.5px] text-gray-400">Corrección del asesor: “{l.correction}”</p>
                    )}
                    <div className="mt-2 flex items-center gap-2">
                      {l.status !== 'approved' ? (
                        <button
                          type="button"
                          onClick={() => updateLearning(l.id, { status: 'approved' })}
                          className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-emerald-500"
                        >
                          <Check size={11} /> Aprobar
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => updateLearning(l.id, { status: 'pending' })}
                          className="rounded-lg bg-gray-100 px-2.5 py-1 text-[10px] font-bold text-gray-600 hover:bg-gray-200"
                        >
                          Quitar aprobación
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => removeLearning(l.id)}
                        className="flex items-center gap-1 rounded-lg bg-red-50 px-2.5 py-1 text-[10px] font-bold text-red-600 hover:bg-red-100"
                      >
                        <Trash size={11} /> Borrar
                      </button>
                    </div>
                  </div>
                </div>
              )
              if (learnings.length === 0) {
                return <p className="mt-3 text-[10.5px] text-gray-400">Todavía no hay aprendizajes.</p>
              }
              return (
                <div className="mt-3 space-y-4">
                  {pending.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[10px] font-bold text-amber-700">Por aprobar ({pending.length})</p>
                      {pending.slice().reverse().map(renderLearning)}
                    </div>
                  )}
                  {approved.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[10px] font-bold text-emerald-700">Aprobados — se usan al cotizar ({approved.length})</p>
                      {approved.slice().reverse().map(renderLearning)}
                    </div>
                  )}
                </div>
              )
            })()}
          </div>

          <div className="flex items-start gap-2.5 bg-indigo-50 border border-indigo-100 rounded-2xl p-4">
            <Info size={14} className="text-indigo-650 shrink-0 mt-0.5" />
            <p className="text-[10.5px] text-gray-650 leading-relaxed">
              Las multiplicaciones y el total los calcula el sistema con estos precios, no el modelo — la IA solo identifica
              qué elementos hay y cuántos. Si detecta algo que no está en esta lista, lo reporta en vez de inventarle precio.
            </p>
          </div>
        </div>
      </main>

      {testOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-[2px] z-[9999] flex items-center justify-center p-4">
          <div className="flex h-[600px] max-h-[85vh] w-[min(480px,92vw)] flex-col overflow-hidden rounded-2xl border border-black/10 bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-[#1b1b18] px-4 py-3.5 shrink-0">
              <div className="flex items-center gap-2">
                <FlaskConical size={14} className="text-[#FFD400]" />
                <span className="text-[11.5px] font-bold text-white">Probar cotizador</span>
              </div>
              <button onClick={() => setTestOpen(false)} className="text-white/60 hover:text-white" type="button">
                <X size={15} />
              </button>
            </div>

            {usableCount === 0 && (
              <div className="flex items-start gap-2 bg-amber-50 border-b border-amber-150 px-4 py-2.5 shrink-0">
                <Info size={12} className="text-amber-600 shrink-0 mt-0.5" />
                <p className="text-[10px] text-amber-800 leading-relaxed">
                  Todavía no hay elementos listos para cotizar (con nombre y precio), así que la IA no podrá calcular ningún total.
                </p>
              </div>
            )}

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {testMessages.length === 0 && (
                <p className="mt-6 text-center text-[10.5px] text-gray-400 leading-relaxed px-4">
                  Escribe como si fueras un cliente — puedes adjuntar o pegar (Ctrl+V) una foto — y mira exactamente qué respondería la IA con tu catálogo real.
                </p>
              )}
              {testMessages.map((m, i) => (
                <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] space-y-2 rounded-2xl px-3.5 py-2.5 text-[11.5px] leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'rounded-tr-md bg-[#FFD400] text-[#211f16]'
                      : 'rounded-tl-md border border-black/[0.07] bg-[#f8f9fa] text-[#33332f]'
                  }`}>
                    {m.imageUrl && (
                      <img src={m.imageUrl} alt="Imagen enviada" className="max-h-40 w-auto rounded-lg object-cover" />
                    )}
                    {m.content && <p>{m.content}</p>}
                  </div>
                </div>
              ))}
              {testLoading && (
                <div className="flex justify-start">
                  <div className="rounded-2xl rounded-tl-md border border-black/[0.07] bg-[#f8f9fa] px-3.5 py-2.5">
                    <Loader2 size={13} className="animate-spin text-gray-400" />
                  </div>
                </div>
              )}
            </div>

            {testError && (
              <p className="px-4 pb-1 text-[10px] font-semibold text-red-500 shrink-0">{testError}</p>
            )}

            <div className="border-t border-gray-150 p-3 space-y-2 shrink-0">
              {testImageUrl && (
                <div className="flex items-center gap-2 bg-gray-50 border border-gray-150 rounded-lg px-2.5 py-1.5">
                  <img src={testImageUrl} alt="Adjunto" className="w-8 h-8 rounded-md object-cover" />
                  <span className="flex-1 text-[10px] text-gray-500 truncate">Imagen adjunta</span>
                  <button type="button" onClick={() => setTestImageUrl('')} className="text-gray-350 hover:text-red-500 shrink-0">
                    <X size={13} />
                  </button>
                </div>
              )}
              <div className="flex items-center gap-2">
                <input
                  ref={testFileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleTestFileSelected}
                />
                <button
                  type="button"
                  onClick={() => testFileInputRef.current?.click()}
                  disabled={testUploading}
                  title="Adjuntar imagen"
                  className="shrink-0 p-2.5 rounded-xl border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:opacity-50"
                >
                  {testUploading ? <Loader2 size={14} className="animate-spin" /> : <Paperclip size={14} />}
                </button>
                <input
                  type="text"
                  value={testInput}
                  onChange={(e) => setTestInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSendTest() } }}
                  onPaste={handleTestPaste}
                  placeholder="Escribe como si fueras el cliente… (puedes pegar una imagen)"
                  disabled={testLoading}
                  className="flex-1 min-w-0 bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2.5 text-[11.5px] text-gray-800 focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={handleSendTest}
                  disabled={testLoading || (!testInput.trim() && !testImageUrl)}
                  className="shrink-0 p-2.5 rounded-xl bg-[#FFD400] hover:brightness-95 text-[#0c0c14] disabled:opacity-40"
                >
                  <Send size={14} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {historyOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-[2px] z-[9999] flex items-center justify-center p-4">
          <div className="flex h-[600px] max-h-[85vh] w-[min(560px,92vw)] flex-col overflow-hidden rounded-2xl border border-black/10 bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-[#1b1b18] px-4 py-3.5 shrink-0">
              <div className="flex items-center gap-2">
                <History size={14} className="text-[#FFD400]" />
                <span className="text-[11.5px] font-bold text-white">Historial de cotizaciones</span>
              </div>
              <button onClick={() => setHistoryOpen(false)} className="text-white/60 hover:text-white" type="button">
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {historyLoading && (
                <div className="flex items-center justify-center py-10">
                  <Loader2 size={18} className="animate-spin text-gray-400" />
                </div>
              )}
              {!historyLoading && historyError && (
                <p className="text-[10.5px] font-semibold text-red-500 text-center py-6">{historyError}</p>
              )}
              {!historyLoading && !historyError && historyQuotes.length === 0 && (
                <p className="text-[10.5px] text-gray-400 text-center py-10 leading-relaxed px-4">
                  Todavía no hay ninguna cotización registrada. Aparecerán aquí en cuanto la IA calcule una con un cliente real.
                </p>
              )}
              {historyQuotes.map((q) => {
                const contactName = q.is_test
                  ? `Prueba${q.tested_by ? ` — ${q.tested_by}` : ''}`
                  : [q.contacts?.first_name, q.contacts?.last_name].filter(Boolean).join(' ').trim() || 'Contacto sin nombre'
                const quoteItems: any[] = Array.isArray(q.items) ? q.items : []
                const notFound: string[] = Array.isArray(q.not_found) ? q.not_found : []
                return (
                  <div key={q.id} className="border border-gray-150 rounded-xl p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-[11px] font-bold text-gray-900 truncate">{contactName}</p>
                          {q.is_test && (
                            <span className="shrink-0 text-[8.5px] font-bold uppercase tracking-wide text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                              Prueba
                            </span>
                          )}
                        </div>
                        <p className="text-[9.5px] text-gray-400">
                          {new Date(q.created_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}
                        </p>
                      </div>
                      {q.conversation_id && (
                        <a
                          href={`/inbox?conversation=${q.conversation_id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 flex items-center gap-1 text-[9.5px] font-bold text-indigo-600 hover:text-indigo-800"
                        >
                          Ver chat <ExternalLink size={10} />
                        </a>
                      )}
                    </div>
                    {quoteItems.length > 0 && (
                      <div className="mt-2 space-y-1">
                        {quoteItems.map((it, i) => (
                          <div key={i} className="flex items-center justify-between gap-2 text-[10.5px] text-gray-600">
                            <span className="truncate">
                              {it.name}{it.unit ? ` (${it.quantity} ${it.unit}${it.quantity === 1 ? '' : 's'})` : ` x${it.quantity}`}
                            </span>
                            <span className="shrink-0 font-semibold text-gray-700">
                              {q.currency}{Number(it.subtotal).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {notFound.length > 0 && (
                      <p className="mt-1.5 text-[9.5px] text-amber-600">No encontrado en catálogo: {notFound.join(', ')}</p>
                    )}
                    {q.note && (
                      <p className="mt-1.5 text-[9.5px] text-gray-400 italic">"{q.note}"</p>
                    )}
                    <div className="mt-2 pt-2 border-t border-gray-100 flex items-center justify-between">
                      <span className="text-[9px] uppercase font-bold text-gray-400 tracking-wider">Total</span>
                      <span className="text-[12px] font-extrabold text-gray-900">
                        {q.currency}{Number(q.total).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
