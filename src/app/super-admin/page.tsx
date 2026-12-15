'use client'

import { useEffect, useState, useRef, useMemo, Fragment } from 'react'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import SuperAdminBilling from '@/components/SuperAdminBilling'
import { APP_BASE_URL } from '@/lib/appConfig'
import { useChatbotStore, USE_CASE_OPTIONS } from '@/lib/store'
import { normalizeImportedConversation, detectDistinctSenders, RawConversation, SenderMapping } from '@/lib/conversationImport'
import { DEFAULT_BOT_BUILDER_SYSTEM_PROMPT } from '@/lib/botBuilderPrompt'
import {
  Settings,
  Save,
  ShieldCheck,
  Key,
  Eye,
  Code,
  Database,
  Trash2,
  Plus,
  Globe,
  Activity,
  Bot,
  Facebook,
  Link as LinkIcon,
  CheckCircle,
  HelpCircle,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Upload,
  X
} from 'lucide-react'

export default function SuperAdminPage() {
  const { bots, updateBotSettings, createBot, deleteBot, initMockData } = useChatbotStore()

  const origin = typeof window !== 'undefined' ? window.location.origin : APP_BASE_URL

  const [activeTab, setActiveTab] = useState<'chatbots' | 'config' | 'recursos' | 'planes'>('chatbots')
  const [resourceUsage, setResourceUsage] = useState<any[] | null>(null)
  const [resourceUsageLoading, setResourceUsageLoading] = useState(false)
  const [resourceUsageError, setResourceUsageError] = useState('')
  const [resourceSortKey, setResourceSortKey] = useState<'aiTokensMonth' | 'messages90d' | 'images90d' | 'conversations' | 'contacts' | 'aiCostMonth'>('aiTokensMonth')
  const [showPricingPanel, setShowPricingPanel] = useState(false)
  const [expandedRecoBotId, setExpandedRecoBotId] = useState<string | null>(null)

  const aiPricing: Record<string, { inputPerM: number; outputPerM: number }> = bots[0]?.settings?.aiPricing || {}
  const updateAiPricing = (modelKey: string, updates: Partial<{ inputPerM: number; outputPerM: number }>) => {
    if (!bots[0]) return
    const current = aiPricing[modelKey] || { inputPerM: 0, outputPerM: 0 }
    const nextPricing = { ...aiPricing, [modelKey]: { ...current, ...updates } }
    bots.forEach(bot => updateBotSettings(bot.id, { aiPricing: nextPricing }))
  }

  useEffect(() => {
    if (activeTab !== 'recursos') return
    setResourceUsageLoading(true)
    setResourceUsageError('')
    fetch('/api/super-admin/resource-usage')
      .then(async (res) => {
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'No se pudo cargar el uso de recursos.')
        setResourceUsage(data.bots || [])
      })
      .catch((err) => setResourceUsageError(err.message || 'Error al cargar el uso de recursos.'))
      .finally(() => setResourceUsageLoading(false))
  }, [activeTab])

  const [selectedBotId, setSelectedBotId] = useState<string | null>(null)
  const [newBotName, setNewBotName] = useState('')
  const [newBotUseCase, setNewBotUseCase] = useState<string>(USE_CASE_OPTIONS[0])
  const [savedMessage, setSavedMessage] = useState('')

  const [importTargetBot, setImportTargetBot] = useState<{ id: string; name: string } | null>(null)
  const [importRawConversations, setImportRawConversations] = useState<RawConversation[] | null>(null)
  const [importFileName, setImportFileName] = useState('')
  const [importParseError, setImportParseError] = useState('')
  const [importSenderMap, setImportSenderMap] = useState<Record<string, SenderMapping>>({})
  const [importDefaultStatus, setImportDefaultStatus] = useState<'open' | 'resolved' | 'bot'>('resolved')
  const [importTag, setImportTag] = useState('Importado')
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<any | null>(null)
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null)

  const [metaAppId, setMetaAppId] = useState('')
  const [metaAppSecret, setMetaAppSecret] = useState('')
  const [instagramAppId, setInstagramAppId] = useState('')
  const [instagramAppSecret, setInstagramAppSecret] = useState('')
  const [metaWebhookVerifyToken, setMetaWebhookVerifyToken] = useState('')

  const [smtpHost, setSmtpHost] = useState('')
  const [smtpPort, setSmtpPort] = useState('')
  const [smtpUser, setSmtpUser] = useState('')
  const [smtpSender, setSmtpSender] = useState('')
  const [smtpPassword, setSmtpPassword] = useState('')

  const [whatsappMetaAppId, setWhatsappMetaAppId] = useState('')
  const [whatsappMetaAppSecret, setWhatsappMetaAppSecret] = useState('')
  const [whatsappMetaConfigId, setWhatsappMetaConfigId] = useState('')

  const [googleClientId, setGoogleClientId] = useState('')
  const [googleClientSecret, setGoogleClientSecret] = useState('')

  const [botBuilderSystemPrompt, setBotBuilderSystemPrompt] = useState('')

  const [smtpExpanded, setSmtpExpanded] = useState(true)
  const [whatsappExpanded, setWhatsappExpanded] = useState(true)
  const [googleExpanded, setGoogleExpanded] = useState(true)
  const [botBuilderExpanded, setBotBuilderExpanded] = useState(true)

  const [isEditingSmtp, setIsEditingSmtp] = useState(false)
  const [isEditingWhatsapp, setIsEditingWhatsapp] = useState(false)
  const [isEditingGoogle, setIsEditingGoogle] = useState(false)
  const [isEditingBotBuilder, setIsEditingBotBuilder] = useState(false)

  const [showSecret, setShowSecret] = useState(false)
  const [showInstagramSecret, setShowInstagramSecret] = useState(false)

  useEffect(() => {
    initMockData()
  }, [])

  useEffect(() => {
    if (bots.length > 0) {
      const firstBot = bots[0]
      if (firstBot && firstBot.settings) {
        const settings = firstBot.settings
        setMetaAppId(settings.metaAppId || '')
        setMetaAppSecret(settings.metaAppSecret || '')
        setInstagramAppId(settings.instagramAppId || '')
        setInstagramAppSecret(settings.instagramAppSecret || '')
        setMetaWebhookVerifyToken(settings.metaWebhookVerifyToken || '')

        if (!isEditingSmtp) {
          setSmtpHost(settings.smtpHost || '')
          setSmtpPort(settings.smtpPort || '')
          setSmtpUser(settings.smtpUser || '')
          setSmtpSender(settings.smtpSender || '')
          setSmtpPassword(settings.smtpPassword || '')
        }

        if (!isEditingWhatsapp) {
          setWhatsappMetaAppId(settings.whatsappMetaAppId || '')
          setWhatsappMetaAppSecret(settings.whatsappMetaAppSecret || '')
          setWhatsappMetaConfigId(settings.whatsappMetaConfigId || '')
        }

        if (!isEditingGoogle) {
          setGoogleClientId(settings.googleClientId || '')
          setGoogleClientSecret(settings.googleClientSecret || '')
        }

        if (!isEditingBotBuilder) {
          setBotBuilderSystemPrompt(settings.botBuilderSystemPrompt || DEFAULT_BOT_BUILDER_SYSTEM_PROMPT)
        }
      }
    }
  }, [bots, isEditingSmtp, isEditingWhatsapp, isEditingGoogle, isEditingBotBuilder])

  useEffect(() => {
    if (document.getElementById('facebook-jssdk-admin')) return
    const js = document.createElement('script')
    js.id = 'facebook-jssdk-admin'
    js.src = 'https://connect.facebook.net/es_LA/sdk.js'

    ;(window as any).fbAsyncInit = function() {
      ;(window as any).FB.init({
        appId: metaAppId || '',
        cookie: true,
        xfbml: true,
        version: 'v18.0'
      })
      console.log('Facebook SDK loaded in Super Admin')
    }
    document.body.appendChild(js)
  }, [])

  function saveGlobalSettings(newSettings: Record<string, any>) {
    bots.forEach(bot => {
      updateBotSettings(bot.id, newSettings)
    })
  }

  function handleCreateBot() {
    if (!newBotName.trim()) return

    createBot(newBotName.trim(), newBotUseCase)

    setNewBotName('')
    setNewBotUseCase(USE_CASE_OPTIONS[0])
    setSavedMessage('Nueva cuenta de bot creada.')
    setTimeout(() => setSavedMessage(''), 3000)
  }

  function handleRenameBot(id: string) {
    const selectedBot = bots.find(b => b.id === id)
    if (!selectedBot) return
    const newName = prompt('Ingresa el nuevo nombre para este chatbot:', selectedBot.name)
    if (newName && newName.trim()) {
      useChatbotStore.setState((state) => ({
        bots: state.bots.map(b => b.id === id ? { ...b, name: newName.trim() } : b)
      }))
      setSavedMessage('Chatbot renombrado con éxito.')
      setTimeout(() => setSavedMessage(''), 3000)
    }
  }

  const [statusBusyId, setStatusBusyId] = useState<string | null>(null)
  const [suspendedOverride, setSuspendedOverride] = useState<Record<string, boolean>>({})
  const isBotSuspended = (bot: any) => bot.id in suspendedOverride ? suspendedOverride[bot.id] : bot.settings?.accountSuspended?.active === true
  async function handleToggleBotActive(id: string, makeActive: boolean) {
    const selectedBot = bots.find(b => b.id === id)
    if (!selectedBot) return
    const ok = makeActive
      ? confirm(`¿Reactivar la cuenta "${selectedBot.name}"? El bot vuelve a responder y su equipo puede usar el panel otra vez.`)
      : confirm(`¿Desactivar la cuenta "${selectedBot.name}"?\n\nEl bot deja de responder a los clientes (sus mensajes se siguen guardando), no salen seguimientos ni difusiones y su equipo ve el panel bloqueado. No se borra nada y la puedes reactivar cuando quieras.`)
    if (!ok) return
    setStatusBusyId(id)
    try {
      const res = await fetch('/api/super-admin/bot-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: id, active: makeActive })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo cambiar el estado.')

      setSuspendedOverride(prev => ({ ...prev, [id]: !makeActive }))
      setSavedMessage(makeActive ? 'Cuenta reactivada.' : 'Cuenta desactivada.')
      setTimeout(() => setSavedMessage(''), 3000)
    } catch (err: any) {
      alert(err.message || 'No se pudo cambiar el estado.')
    } finally {
      setStatusBusyId(null)
    }
  }

  async function handleDeleteBot(id: string) {
    if (bots.length <= 1) {
      alert('Debe haber al menos un bot en el sistema.')
      return
    }
    if (confirm('¿Estás seguro de que deseas eliminar este bot? Esto borra también, de forma permanente, TODOS sus contactos, conversaciones y mensajes — no solo la configuración. Esta acción no se puede deshacer.')) {

      try {
        const res = await fetch('/api/super-admin/delete-bot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ botId: id })
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || 'No se pudieron borrar los datos del bot.')
      } catch (err: any) {
        alert(`No se pudo completar el borrado: ${err.message || err}. La cuenta no fue eliminada — intenta de nuevo.`)
        return
      }
      deleteBot(id)
      setSavedMessage('Bot eliminado con éxito.')
      setTimeout(() => setSavedMessage(''), 3000)
    }
  }

  function handleOpenImport(bot: { id: string; name: string }) {
    setImportTargetBot(bot)
    setImportRawConversations(null)
    setImportFileName('')
    setImportParseError('')
    setImportSenderMap({})
    setImportResult(null)
    setImportTag('Importado')
    setImportDefaultStatus('resolved')
  }

  async function handleImportFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setImportFileName(file.name)
    setImportParseError('')
    setImportResult(null)
    try {
      const text = await file.text()
      const data = JSON.parse(text)
      if (!Array.isArray(data)) throw new Error('El archivo debe ser un arreglo JSON de conversaciones.')
      setImportRawConversations(data)
      const senders = detectDistinctSenders(data)
      setImportSenderMap(Object.fromEntries(senders.map(s => [s.value, 'bot' as SenderMapping])))
    } catch (err: any) {
      setImportParseError(err.message || 'No se pudo leer el archivo. ¿Es un JSON válido?')
      setImportRawConversations(null)
    }
  }

  const IMPORT_CHUNK_MAX_BYTES = 3_000_000

  function chunkConversationsByByteSize(conversations: RawConversation[], maxBytes: number): RawConversation[][] {
    const chunks: RawConversation[][] = []
    let current: RawConversation[] = []
    let currentSize = 0
    for (const conv of conversations) {
      const size = JSON.stringify(conv).length
      if (current.length > 0 && currentSize + size > maxBytes) {
        chunks.push(current)
        current = []
        currentSize = 0
      }
      current.push(conv)
      currentSize += size
    }
    if (current.length > 0) chunks.push(current)
    return chunks
  }

  async function handleRunImport() {
    if (!importTargetBot || !importRawConversations) return
    setImporting(true)
    setImportParseError('')
    setImportResult(null)

    const chunks = chunkConversationsByByteSize(importRawConversations, IMPORT_CHUNK_MAX_BYTES)
    setImportProgress({ done: 0, total: chunks.length })

    const aggregated = {
      contactsCreated: 0,
      contactsFound: 0,
      conversationsCreated: 0,
      conversationsReused: 0,
      messagesInserted: 0,
      messagesDeduped: 0,
      conversationsSkipped: 0,
      errors: [] as any[]
    }

    try {
      for (let i = 0; i < chunks.length; i++) {

        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 65000)
        try {
          const res = await fetch('/api/import/conversations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              botId: importTargetBot.id,
              tag: importTag,
              defaultStatus: importDefaultStatus,
              senderMap: importSenderMap,
              conversations: chunks[i]
            })
          })
          const data = await res.json()
          if (!res.ok) throw new Error(data.error || 'Error al importar.')
          aggregated.contactsCreated += data.summary.contactsCreated
          aggregated.contactsFound += data.summary.contactsFound
          aggregated.conversationsCreated += data.summary.conversationsCreated
          aggregated.conversationsReused += data.summary.conversationsReused || 0
          aggregated.messagesInserted += data.summary.messagesInserted
          aggregated.messagesDeduped += data.summary.messagesDeduped || 0
          aggregated.conversationsSkipped += data.summary.conversationsSkipped
          aggregated.errors.push(...(data.summary.errors || []))
        } finally {
          clearTimeout(timeout)
        }
        setImportProgress({ done: i + 1, total: chunks.length })

        setImportResult({ ...aggregated })
      }
    } catch (err: any) {
      const doneSoFar = aggregated.conversationsCreated + aggregated.conversationsReused
      const partialNote = doneSoFar > 0
        ? ` Ya se guardaron ${doneSoFar} conversaciones antes de la falla — revisa Contactos antes de reintentar para no duplicar.`
        : ''
      if (err.name === 'AbortError') {
        setImportParseError(`Un lote de la importación tardó demasiado y se canceló.${partialNote}`)
      } else {
        setImportParseError((err.message || 'Error al importar.') + partialNote)
      }
    } finally {
      setImporting(false)
      setImportProgress(null)
    }
  }

  const importSenderOptions = useMemo(
    () => (importRawConversations ? detectDistinctSenders(importRawConversations) : []),
    [importRawConversations]
  )

  const importPreview = useMemo(() => {
    if (!importRawConversations) return null
    const normalized = importRawConversations.map(c => normalizeImportedConversation(c, importSenderMap))
    return {
      normalized,
      totalMessages: normalized.reduce((sum, c) => sum + c.messages.length, 0),
      totalSkipped: normalized.reduce((sum, c) => sum + c.skippedCount, 0),
      withSourceError: normalized.filter(c => c.sourceError).length,
      emptyConversations: normalized.filter(c => c.messages.length === 0).length
    }
  }, [importRawConversations, importSenderMap])

  function handleSaveSettings() {
    saveGlobalSettings({
      metaAppId,
      metaAppSecret,
      instagramAppId,
      instagramAppSecret,
      metaWebhookVerifyToken,

      smtpHost,
      smtpPort,
      smtpUser,
      smtpSender,
      smtpPassword,

      whatsappMetaAppId,
      whatsappMetaAppSecret,
      whatsappMetaConfigId,

      googleClientId,
      googleClientSecret
    })

    setSavedMessage('Ajustes globales guardados para todos los bots.')
    setTimeout(() => setSavedMessage(''), 3000)
  }

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Sidebar />
      <Header />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-4 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)] relative z-10">

        <div className="absolute top-0 right-1/4 w-[500px] h-[300px] bg-indigo-50/20 rounded-full blur-[120px] pointer-events-none" />

        <div className="flex items-center justify-between mb-6 select-none">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight bg-gradient-to-r text-gray-900 flex items-center gap-3">
              <ShieldCheck className="text-indigo-650" size={28} />
              Panel de Super Administrador
            </h1>
            <p className="text-gray-400 text-xs mt-1.5 font-medium">
              Gestiona los chatbots del sistema y configura las credenciales oficiales globales para webhooks e integraciones.
            </p>
          </div>
          {savedMessage && (
            <div className="bg-emerald-50/50 border border-emerald-100 text-emerald-600 px-4 py-2 rounded-xl text-xs font-semibold animate-pulse shadow-sm">
              {savedMessage}
            </div>
          )}
        </div>

        <div className="flex border-b border-gray-200 mb-8 select-none gap-6">
          <button
            type="button"
            onClick={() => setActiveTab('chatbots')}
            className={`pb-4 text-xs font-bold transition-all relative ${
              activeTab === 'chatbots'
                ? 'text-indigo-650'
                : 'text-gray-400 hover:text-gray-650'
            }`}
          >
            Gestión de Chatbots
            {activeTab === 'chatbots' && (
              <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 rounded-full" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('config')}
            className={`pb-4 text-xs font-bold transition-all relative ${
              activeTab === 'config'
                ? 'text-indigo-650'
                : 'text-gray-400 hover:text-gray-650'
            }`}
          >
            Configuración Global (Meta, SMTP, APIs)
            {activeTab === 'config' && (
              <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 rounded-full" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('recursos')}
            className={`pb-4 text-xs font-bold transition-all relative ${
              activeTab === 'recursos'
                ? 'text-indigo-650'
                : 'text-gray-400 hover:text-gray-650'
            }`}
          >
            Uso de Recursos
            {activeTab === 'recursos' && (
              <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 rounded-full" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('planes')}
            className={`pb-4 text-xs font-bold transition-all relative ${
              activeTab === 'planes'
                ? 'text-indigo-650'
                : 'text-gray-400 hover:text-gray-650'
            }`}
          >
            Planes y cobros
            {activeTab === 'planes' && (
              <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 rounded-full" />
            )}
          </button>
        </div>

        {activeTab === 'chatbots' ? (
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">

            <div className="lg:col-span-1">
              <div className="bg-white border border-gray-150 p-6 rounded-3xl shadow-lg space-y-4">
                <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wide flex items-center gap-2">
                  <Plus size={14} className="text-indigo-650" />
                  Crear Nuevo Chatbot
                </h3>
                <div className="space-y-3">
                  <input
                    type="text"
                    value={newBotName}
                    onChange={(e) => setNewBotName(e.target.value)}
                    placeholder="Nombre del chatbot"
                    className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2.5 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 transition-all font-medium"
                  />
                  <select
                    value={newBotUseCase}
                    onChange={(e) => setNewBotUseCase(e.target.value)}
                    className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2.5 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 transition-all font-medium cursor-pointer"
                  >
                    {USE_CASE_OPTIONS.map(option => (
                      <option key={option} value={option}>{option}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleCreateBot}
                    className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white py-2.5 rounded-xl text-xs font-bold shadow-md shadow-indigo-500/10 transition-all active:scale-98"
                  >
                    <Plus size={14} />
                    Crear Bot
                  </button>
                </div>
              </div>
            </div>

            <div className="lg:col-span-3">
              <div className="bg-white border border-gray-150 p-6 rounded-3xl shadow-lg flex flex-col min-h-[400px]">
                <h3 className="text-xs font-bold text-gray-950 uppercase tracking-wide border-b border-gray-150 pb-4 mb-4">
                  Cuentas de Chatbots Activas ({bots.length})
                </h3>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-gray-100 text-[10px] uppercase font-bold text-gray-455 tracking-wider select-none">
                        <th className="pb-3 pl-2">Chatbot</th>
                        <th className="pb-3">ID de Bot</th>
                        <th className="pb-3">Uso</th>
                        <th className="pb-3">Estado</th>
                        <th className="pb-3">Última Modificación</th>
                        <th className="pb-3 pr-2 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {bots.map((bot) => {
                        return (
                          <tr key={bot.id} className="hover:bg-gray-50/50 transition-colors">
                            <td className="py-3.5 pl-2">
                              <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                                  <Bot size={15} />
                                </div>
                                <span className="text-xs font-bold text-gray-900">{bot.name}</span>
                              </div>
                            </td>
                            <td className="py-3.5 text-xs font-mono text-gray-450 font-semibold">{bot.id}</td>
                            <td className="py-3.5">
                              {bot.settings?.useCase ? (
                                <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-600 border border-indigo-100/50">
                                  {bot.settings.useCase}
                                </span>
                              ) : (
                                <span className="text-[10px] text-gray-300">—</span>
                              )}
                            </td>
                            <td className="py-3.5">
                              {isBotSuspended(bot) ? (
                                <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-red-50 text-red-600 border border-red-100/50">
                                  Desactivada
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-100/50">
                                  Activo
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 text-xs text-gray-450 font-medium">
                              {bot.modified_at || new Date().toISOString().split('T')[0]}
                            </td>
                            <td className="py-3.5 pr-2 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleOpenImport({ id: bot.id, name: bot.name })}
                                  className="text-emerald-650 hover:text-emerald-700 hover:bg-emerald-50 border border-emerald-100 px-2.5 py-1.5 rounded-xl text-[10px] font-bold transition-all flex items-center gap-1"
                                >
                                  <Upload size={11} />
                                  Importar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRenameBot(bot.id)}
                                  className="text-indigo-650 hover:text-indigo-700 hover:bg-indigo-50 border border-indigo-100 px-2.5 py-1.5 rounded-xl text-[10px] font-bold transition-all"
                                >
                                  Renombrar
                                </button>
                                {isBotSuspended(bot) ? (
                                  <button
                                    type="button"
                                    disabled={statusBusyId === bot.id}
                                    onClick={() => handleToggleBotActive(bot.id, true)}
                                    className="text-emerald-650 hover:text-emerald-700 hover:bg-emerald-50 border border-emerald-100 px-2.5 py-1.5 rounded-xl text-[10px] font-bold transition-all disabled:opacity-50"
                                  >
                                    {statusBusyId === bot.id ? '…' : 'Reactivar'}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={statusBusyId === bot.id}
                                    onClick={() => handleToggleBotActive(bot.id, false)}
                                    className="text-red-600 hover:text-red-700 hover:bg-red-50 border border-red-100 px-2.5 py-1.5 rounded-xl text-[10px] font-bold transition-all disabled:opacity-50"
                                  >
                                    {statusBusyId === bot.id ? '…' : 'Desactivar'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={bots.length <= 1}
                                  onClick={() => handleDeleteBot(bot.id)}
                                  className={`p-2 rounded-xl transition-all ${
                                    bots.length <= 1
                                      ? 'text-gray-200 cursor-not-allowed'
                                      : 'text-gray-400 hover:text-red-500 hover:bg-red-50'
                                  }`}
                                  title="Eliminar chatbot"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'config' ? (
          <div className="bg-white border border-gray-150 p-8 rounded-3xl shadow-xl space-y-8">

            <div className="flex items-center justify-between border-b border-gray-150 pb-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shadow-inner">
                  <Settings size={18} />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-gray-950">
                    Configuración Global del Sistema (Aplica a todos los Chatbots)
                  </h2>
                  <p className="text-[10px] text-gray-400 font-semibold mt-0.5">
                    Modifica las credenciales de Meta Developer, SMTP e integraciones principales.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSaveSettings}
                className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-5 py-2.5 rounded-xl text-xs font-bold shadow-lg shadow-indigo-500/20 transition-all active:scale-98"
              >
                <Save size={14} />
                Guardar Configuración Global
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">

              <div className="space-y-6">
                <h3 className="text-xs font-bold text-gray-800 uppercase tracking-wider flex items-center gap-2">
                  <span>🔑</span> 1. FACEBOOK APP CONFIGURACIÓN
                </h3>

                <div className="space-y-2">
                  <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider block font-semibold">
                    APP ID
                  </label>
                  <input
                    type="text"
                    value={metaAppId}
                    onChange={(e) => setMetaAppId(e.target.value)}
                    placeholder="Ej: 123456789012345"
                    className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-3 text-xs text-gray-800 font-mono focus:outline-none focus:border-indigo-500/80 transition-all"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider block font-semibold flex justify-between">
                    <span>APP SECRET</span>
                    <button
                      type="button"
                      onClick={() => setShowSecret(!showSecret)}
                      className="text-[10px] text-[#1877F2] font-semibold hover:underline"
                    >
                      {showSecret ? 'Ocultar' : 'Mostrar'}
                    </button>
                  </label>
                  <input
                    type={showSecret ? "text" : "password"}
                    value={metaAppSecret}
                    onChange={(e) => setMetaAppSecret(e.target.value)}
                    placeholder="Ingresa el App Secret de Meta"
                    className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-3 text-xs text-gray-800 font-mono focus:outline-none focus:border-indigo-500/80 transition-all"
                  />
                </div>

                <div className="border-t border-gray-150 pt-5">
                  <div className="mb-4 flex items-start gap-3 rounded-xl border border-pink-100 bg-pink-50/60 px-3.5 py-3">
                    <span className="mt-0.5 text-base" aria-hidden="true">Instagram</span>
                    <div>
                      <p className="text-[11px] font-bold text-gray-800">Credenciales de Instagram Login</p>
                      <p className="mt-1 text-[10px] leading-4 text-gray-500">Copia estos valores desde Meta → Instagram → API setup with Instagram login. Son distintos del App ID general de Facebook.</p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      Instagram App ID
                    </label>
                    <input
                      type="text"
                      value={instagramAppId}
                      onChange={(e) => setInstagramAppId(e.target.value)}
                      placeholder="ID del producto Instagram"
                      className="w-full rounded-xl border border-gray-200 bg-[#f8f9fa] px-4 py-3 font-mono text-xs text-gray-800 transition-all focus:border-pink-400 focus:outline-none"
                    />
                  </div>

                  <div className="mt-4 space-y-2">
                    <label className="flex justify-between text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      <span>Instagram App Secret</span>
                      <button
                        type="button"
                        onClick={() => setShowInstagramSecret(!showInstagramSecret)}
                        className="font-semibold normal-case tracking-normal text-[#C13584] hover:underline"
                      >
                        {showInstagramSecret ? 'Ocultar' : 'Mostrar'}
                      </button>
                    </label>
                    <input
                      type={showInstagramSecret ? 'text' : 'password'}
                      value={instagramAppSecret}
                      onChange={(e) => setInstagramAppSecret(e.target.value)}
                      placeholder="Secret del producto Instagram"
                      className="w-full rounded-xl border border-gray-200 bg-[#f8f9fa] px-4 py-3 font-mono text-xs text-gray-800 transition-all focus:border-pink-400 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-6">
                <h3 className="text-xs font-bold text-indigo-650 uppercase tracking-wider flex items-center gap-2">
                  <Globe size={14} className="text-indigo-650" />
                  2. CONFIGURAR WEBHOOKS DE META
                </h3>

                <div className="space-y-2">
                  <label className="text-[10px] uppercase font-bold text-gray-400 block">URL de Callback (Webhook Endpoint)</label>
                  <input
                    type="text"
                    readOnly
                    value={`${origin}/api/webhooks/meta`}
                    className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-3 text-xs text-gray-800 font-mono focus:outline-none select-all font-bold"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] uppercase font-bold text-gray-400 block">Verify Token (Token de Verificación)</label>
                  <input
                    type="text"
                    readOnly
                    value="El mismo valor que pusiste en META_WEBHOOK_VERIFY_TOKEN (variables de entorno de Vercel)"
                    className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-3 text-xs text-gray-800 font-mono focus:outline-none select-all font-bold"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-6 pt-4 border-t border-gray-100">

              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => setSmtpExpanded(!smtpExpanded)}
                  className="w-full flex justify-between items-center text-left py-2 focus:outline-none select-none group"
                >
                  <span className="text-[#3b82f6] hover:text-blue-600 font-medium text-sm transition-colors hover:underline">
                    Login with Email and Email Notifications (SMTP)
                  </span>
                  {smtpExpanded ? (
                    <ChevronUp size={16} className="text-gray-400 group-hover:text-gray-600" />
                  ) : (
                    <ChevronDown size={16} className="text-gray-400 group-hover:text-gray-600" />
                  )}
                </button>

                {smtpExpanded && (
                  <div className="pl-1 space-y-4">
                    {!isEditingSmtp ? (
                      <div className="space-y-3.5 text-xs text-gray-800">
                        <p><strong className="font-bold text-gray-950">Anfitrión</strong>: {smtpHost || <span className="text-gray-400 italic">No configurado</span>}</p>
                        <p><strong className="font-bold text-gray-950">Puerto</strong>: {smtpPort || <span className="text-gray-400 italic">No configurado</span>}</p>
                        <p><strong className="font-bold text-gray-950">Email / Usuario</strong>: {smtpUser || <span className="text-gray-400 italic">No configurado</span>}</p>
                        <p><strong className="font-bold text-gray-950">Dirección Email</strong>: {smtpSender || <span className="text-gray-400 italic">No configurado</span>}</p>
                        <p><strong className="font-bold text-gray-950">Contraseña SMTP</strong>: {smtpPassword ? '••••••••' : <span className="text-gray-400 italic">No configurada</span>}</p>
                        <button
                          type="button"
                          onClick={() => setIsEditingSmtp(true)}
                          className="w-full bg-[#f1f3f5] hover:bg-gray-200 text-gray-800 font-semibold py-2.5 rounded-xl text-xs transition-colors"
                        >
                          Editar
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-gray-50/50 border border-gray-150 p-5 rounded-2xl">
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-gray-450 uppercase tracking-wide">Anfitrión</label>
                          <input
                            type="text"
                            value={smtpHost}
                            onChange={(e) => setSmtpHost(e.target.value)}
                            placeholder="smtp.hostinger.com"
                            className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-gray-450 uppercase tracking-wide">Puerto</label>
                          <input
                            type="text"
                            value={smtpPort}
                            onChange={(e) => setSmtpPort(e.target.value)}
                            placeholder="465"
                            className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-gray-450 uppercase tracking-wide">Email / Usuario</label>
                          <input
                            type="text"
                            value={smtpUser}
                            onChange={(e) => setSmtpUser(e.target.value)}
                            placeholder="notificaciones@tudominio.com"
                            className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-gray-450 uppercase tracking-wide">Dirección Email</label>
                          <input
                            type="text"
                            value={smtpSender}
                            onChange={(e) => setSmtpSender(e.target.value)}
                            placeholder="notificaciones@tudominio.com"
                            className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                        <div className="space-y-1 sm:col-span-2">
                          <label className="text-[10px] font-bold text-gray-450 uppercase tracking-wide">Contraseña SMTP</label>
                          <input
                            type="password"
                            value={smtpPassword}
                            onChange={(e) => setSmtpPassword(e.target.value)}
                            placeholder="Contraseña de la cuenta SMTP"
                            className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                        <div className="flex gap-3 sm:col-span-2 mt-2">
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingSmtp(false)
                              saveGlobalSettings({
                                smtpHost,
                                smtpPort,
                                smtpUser,
                                smtpSender,
                                smtpPassword
                              })
                              setSavedMessage('Configuración SMTP guardada para todos los bots.')
                              setTimeout(() => setSavedMessage(''), 3000)
                            }}
                            className="flex-1 bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-2 rounded-xl text-xs transition-colors"
                          >
                            Aceptar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingSmtp(false)
                              if (bots.length > 0 && bots[0].settings) {
                                const s = bots[0].settings
                                setSmtpHost(s.smtpHost || '')
                                setSmtpPort(s.smtpPort || '')
                                setSmtpUser(s.smtpUser || '')
                                setSmtpSender(s.smtpSender || '')
                                setSmtpPassword(s.smtpPassword || '')
                              }
                            }}
                            className="flex-1 bg-gray-150 hover:bg-gray-200 text-gray-800 font-bold py-2 rounded-xl text-xs transition-colors"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <hr className="border-gray-150" />

              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => setWhatsappExpanded(!whatsappExpanded)}
                  className="w-full flex justify-between items-center text-left py-2 focus:outline-none select-none group"
                >
                  <span className="text-gray-800 font-semibold text-sm transition-colors hover:underline">
                    Meta App for WhatsApp automation
                  </span>
                  {whatsappExpanded ? (
                    <ChevronUp size={16} className="text-gray-400 group-hover:text-gray-600" />
                  ) : (
                    <ChevronDown size={16} className="text-gray-400 group-hover:text-gray-600" />
                  )}
                </button>

                {whatsappExpanded && (
                  <div className="pl-1 space-y-4">
                    {!isEditingWhatsapp ? (
                      <div className="space-y-3.5 text-xs text-gray-800">
                        <p><strong className="font-bold text-gray-950">App ID</strong>: {whatsappMetaAppId || <span className="text-gray-400 italic">No configurado</span>}</p>
                        <p><strong className="font-bold text-gray-950">App Secret</strong>: {whatsappMetaAppSecret ? '••••••••' : <span className="text-gray-400 italic">No configurado</span>}</p>
                        <p><strong className="font-bold text-gray-950">Configuration ID</strong>: {whatsappMetaConfigId || <span className="text-gray-400 italic">No configurado</span>}</p>
                        <button
                          type="button"
                          onClick={() => setIsEditingWhatsapp(true)}
                          className="w-full bg-[#f1f3f5] hover:bg-gray-200 text-gray-800 font-semibold py-2.5 rounded-xl text-xs transition-colors"
                        >
                          Editar
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-gray-50/50 border border-gray-150 p-5 rounded-2xl">
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-gray-450 uppercase tracking-wide">App ID</label>
                          <input
                            type="text"
                            value={whatsappMetaAppId}
                            onChange={(e) => setWhatsappMetaAppId(e.target.value)}
                            placeholder="123456789012345"
                            className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-gray-450 uppercase tracking-wide">App Secret</label>
                          <input
                            type="password"
                            value={whatsappMetaAppSecret}
                            onChange={(e) => setWhatsappMetaAppSecret(e.target.value)}
                            placeholder="App Secret de Meta"
                            className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-gray-450 uppercase tracking-wide">Configuration ID</label>
                          <input
                            type="text"
                            value={whatsappMetaConfigId}
                            onChange={(e) => setWhatsappMetaConfigId(e.target.value)}
                            placeholder="123456789012345"
                            className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                        <div className="flex gap-3 sm:grid-cols-3 mt-2">
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingWhatsapp(false)
                              saveGlobalSettings({
                                whatsappMetaAppId,
                                whatsappMetaAppSecret,
                                whatsappMetaConfigId
                              })
                              setSavedMessage('Configuración de WhatsApp guardada para todos los bots.')
                              setTimeout(() => setSavedMessage(''), 3000)
                            }}
                            className="flex-1 bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-2 rounded-xl text-xs transition-colors"
                          >
                            Aceptar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingWhatsapp(false)
                              if (bots.length > 0 && bots[0].settings) {
                                const s = bots[0].settings
                                setWhatsappMetaAppId(s.whatsappMetaAppId || '')
                                setWhatsappMetaAppSecret(s.whatsappMetaAppSecret || '')
                                setWhatsappMetaConfigId(s.whatsappMetaConfigId || '')
                              }
                            }}
                            className="flex-1 bg-gray-150 hover:bg-gray-200 text-gray-800 font-bold py-2 rounded-xl text-xs transition-colors"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <hr className="border-gray-150" />

              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => setGoogleExpanded(!googleExpanded)}
                  className="w-full flex justify-between items-center text-left py-2 focus:outline-none select-none group"
                >
                  <span className="text-[#3b82f6] hover:text-blue-600 font-medium text-sm transition-colors hover:underline">
                    Login with Google, Google Sheets and Google Calendar
                  </span>
                  {googleExpanded ? (
                    <ChevronUp size={16} className="text-gray-400 group-hover:text-gray-600" />
                  ) : (
                    <ChevronDown size={16} className="text-gray-400 group-hover:text-gray-600" />
                  )}
                </button>

                {googleExpanded && (
                  <div className="pl-1 space-y-4">
                    {!isEditingGoogle ? (
                      <div className="space-y-3.5 text-xs text-gray-800">
                        <p><strong className="font-bold text-gray-950">Client ID</strong>: {googleClientId || <span className="text-gray-400 italic">No configurado</span>}</p>
                        <p><strong className="font-bold text-gray-950">Client Secret</strong>: {googleClientSecret ? '••••••••' : <span className="text-gray-400 italic">No configurado</span>}</p>
                        <button
                          type="button"
                          onClick={() => setIsEditingGoogle(true)}
                          className="w-full bg-[#f1f3f5] hover:bg-gray-200 text-gray-800 font-semibold py-2.5 rounded-xl text-xs transition-colors"
                        >
                          Editar
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-4 bg-gray-50/50 border border-gray-150 p-5 rounded-2xl">
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-gray-450 uppercase tracking-wide">Client ID</label>
                          <input
                            type="text"
                            value={googleClientId}
                            onChange={(e) => setGoogleClientId(e.target.value)}
                            placeholder="123456789012-abcdefghijklmnopqrstuvwxyz123456.apps.googleusercontent.com"
                            className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-gray-450 uppercase tracking-wide">Client Secret</label>
                          <input
                            type="password"
                            value={googleClientSecret}
                            onChange={(e) => setGoogleClientSecret(e.target.value)}
                            placeholder="Google Console Client Secret"
                            className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                        <div className="flex gap-3 mt-2">
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingGoogle(false)
                              saveGlobalSettings({
                                googleClientId,
                                googleClientSecret
                              })
                              setSavedMessage('Configuración de Google guardada para todos los bots.')
                              setTimeout(() => setSavedMessage(''), 3000)
                            }}
                            className="flex-1 bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-2 rounded-xl text-xs transition-colors"
                          >
                            Aceptar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingGoogle(false)
                              if (bots.length > 0 && bots[0].settings) {
                                const s = bots[0].settings
                                setGoogleClientId(s.googleClientId || '')
                                setGoogleClientSecret(s.googleClientSecret || '')
                              }
                            }}
                            className="flex-1 bg-gray-150 hover:bg-gray-200 text-gray-800 font-bold py-2 rounded-xl text-xs transition-colors"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <hr className="border-gray-150" />

              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => setBotBuilderExpanded(!botBuilderExpanded)}
                  className="w-full flex justify-between items-center text-left py-2 focus:outline-none select-none group"
                >
                  <span className="text-[#3b82f6] hover:text-blue-600 font-medium text-sm transition-colors hover:underline">
                    Constructor de Bot — Instrucciones del Asistente
                  </span>
                  {botBuilderExpanded ? (
                    <ChevronUp size={16} className="text-gray-400 group-hover:text-gray-600" />
                  ) : (
                    <ChevronDown size={16} className="text-gray-400 group-hover:text-gray-600" />
                  )}
                </button>

                {botBuilderExpanded && (
                  <div className="pl-1 space-y-4">
                    <p className="text-[10px] text-gray-450 leading-relaxed">
                      Este es el texto completo que sigue el asistente de "Constructor de Bot" (preguntas que hace, tono, reglas y el formato del prompt final que genera). Se aplica a todos los bots.
                    </p>
                    {!isEditingBotBuilder ? (
                      <div className="space-y-3.5 text-xs text-gray-800">
                        <div className="bg-gray-50/50 border border-gray-150 rounded-2xl p-4 max-h-64 overflow-y-auto whitespace-pre-wrap text-[10px] leading-relaxed text-gray-700 font-mono">
                          {botBuilderSystemPrompt || DEFAULT_BOT_BUILDER_SYSTEM_PROMPT}
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsEditingBotBuilder(true)}
                          className="w-full bg-[#f1f3f5] hover:bg-gray-200 text-gray-800 font-semibold py-2.5 rounded-xl text-xs transition-colors"
                        >
                          Editar
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3 bg-gray-50/50 border border-gray-150 p-5 rounded-2xl">
                        <textarea
                          value={botBuilderSystemPrompt}
                          onChange={(e) => setBotBuilderSystemPrompt(e.target.value)}
                          rows={16}
                          className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-[10px] font-mono text-gray-800 focus:outline-none focus:border-indigo-500 leading-relaxed"
                        />
                        <div className="flex gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingBotBuilder(false)
                              saveGlobalSettings({ botBuilderSystemPrompt })
                              setSavedMessage('Instrucciones del Constructor de Bot guardadas para todos los bots.')
                              setTimeout(() => setSavedMessage(''), 3000)
                            }}
                            className="flex-1 bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-2 rounded-xl text-xs transition-colors"
                          >
                            Aceptar
                          </button>
                          <button
                            type="button"
                            onClick={() => setBotBuilderSystemPrompt(DEFAULT_BOT_BUILDER_SYSTEM_PROMPT)}
                            className="flex-1 bg-gray-150 hover:bg-gray-200 text-gray-800 font-bold py-2 rounded-xl text-xs transition-colors"
                          >
                            Restaurar predeterminado
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingBotBuilder(false)
                              if (bots.length > 0 && bots[0].settings) {
                                setBotBuilderSystemPrompt(bots[0].settings.botBuilderSystemPrompt || DEFAULT_BOT_BUILDER_SYSTEM_PROMPT)
                              }
                            }}
                            className="flex-1 bg-gray-150 hover:bg-gray-200 text-gray-800 font-bold py-2 rounded-xl text-xs transition-colors"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <hr className="border-gray-150" />
            </div>

            <div className="bg-amber-50/50 border border-amber-100 p-4.5 rounded-2xl flex items-start gap-3 select-text text-xs leading-relaxed text-amber-800 font-medium">
              <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <strong className="font-bold">Guía del Super Administrador:</strong>
                <p className="text-[11px]">
                  Asegúrate de agregar la URL de Callback y el Verify Token en la consola de <a href="https://developers.facebook.com/" target="_blank" rel="noreferrer" className="text-indigo-650 hover:underline font-bold">Meta for Developers</a> bajo el producto de <strong>Messenger</strong>. Además, suscríbete a los campos de webhook <code className="bg-amber-100/50 px-1 py-0.5 rounded font-mono">messages</code> y <code className="bg-amber-100/50 px-1 py-0.5 rounded font-mono">messaging_postbacks</code> para recibir mensajes de usuarios reales en la plataforma.
                </p>
              </div>
            </div>
          </div>
        ) : null}

        {activeTab === 'recursos' && (
          <div className="space-y-6">
            <div className="bg-amber-50/50 border border-amber-100 p-4 rounded-2xl flex items-start gap-3 text-xs leading-relaxed text-amber-800 font-medium">
              <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
              <p className="text-[11px]">
                Mensajes e imágenes cubren los últimos 90 días (no todo el historial). Tokens de IA muestra el mes en curso y, en la columna de la derecha, el acumulado de esos mismos 90 días. El costo estimado es solo eso — una estimación con los precios que llenes abajo, sobre el total de tokens (no distingue lectura de caché, más barata, de tokens nuevos). Ordena haciendo clic en cualquier encabezado de columna.
              </p>
            </div>

            {resourceUsageLoading && (
              <p className="text-xs text-gray-450 italic text-center py-12">Cargando uso de recursos...</p>
            )}
            {resourceUsageError && (
              <p className="text-xs text-red-500 font-semibold text-center py-12">{resourceUsageError}</p>
            )}

            {!resourceUsageLoading && !resourceUsageError && resourceUsage && (() => {

              const distinctModelKeys = Array.from(new Set(
                resourceUsage.flatMap((r: any) => (r.aiByModelMonth || []).map((m: any) => `${m.provider}:${m.model}`))
              )).sort()
              const hasAnyPricing = Object.values(aiPricing).some((p: any) => (p?.inputPerM || 0) > 0 || (p?.outputPerM || 0) > 0)
              const estimateBotCost = (row: any): number => {
                return (row.aiByModelMonth || []).reduce((sum: number, m: any) => {
                  const price = aiPricing[`${m.provider}:${m.model}`]
                  if (!price) return sum
                  return sum + (m.inputTokens / 1_000_000) * (price.inputPerM || 0) + (m.outputTokens / 1_000_000) * (price.outputPerM || 0)
                }, 0)
              }
              const rowsWithCost = resourceUsage.map((row: any) => ({ ...row, aiCostMonth: estimateBotCost(row) }))

              return (
                <>
                  <div className="bg-white border border-gray-150 rounded-3xl shadow-lg overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowPricingPanel(v => !v)}
                      className="w-full flex items-center justify-between px-5 py-3.5 text-xs font-bold text-gray-700 hover:bg-gray-50/70 transition-colors"
                    >
                      <span>💲 Configurar precios por modelo ($/1M tokens) — para calcular el costo estimado</span>
                      {showPricingPanel ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                    {showPricingPanel && (
                      <div className="border-t border-gray-150 p-5">
                        {distinctModelKeys.length === 0 ? (
                          <p className="text-[10.5px] text-gray-400 italic">Aún no hay uso de IA registrado este mes.</p>
                        ) : (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {distinctModelKeys.map(key => {
                              const price = aiPricing[key] || { inputPerM: 0, outputPerM: 0 }
                              return (
                                <div key={key} className="flex items-center gap-2 bg-gray-50 border border-gray-150 rounded-xl p-2.5">
                                  <span className="flex-1 min-w-0 truncate text-[10.5px] font-bold text-gray-700" title={key}>{key}</span>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <span className="text-[9px] text-gray-400">Entrada $</span>
                                    <input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      value={price.inputPerM || ''}
                                      onChange={(e) => updateAiPricing(key, { inputPerM: parseFloat(e.target.value) || 0 })}
                                      className="w-16 border border-gray-200 rounded-lg px-1.5 py-1 text-[10px] text-right bg-white focus:outline-none"
                                    />
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <span className="text-[9px] text-gray-400">Salida $</span>
                                    <input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      value={price.outputPerM || ''}
                                      onChange={(e) => updateAiPricing(key, { outputPerM: parseFloat(e.target.value) || 0 })}
                                      className="w-16 border border-gray-200 rounded-lg px-1.5 py-1 text-[10px] text-right bg-white focus:outline-none"
                                    />
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="bg-white border border-gray-150 rounded-3xl shadow-lg overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-gray-150 bg-gray-50/50">
                            <th className="text-left px-4 py-3 font-bold text-gray-700">Cuenta</th>
                            {([
                              ['contacts', 'Contactos'],
                              ['conversations', 'Conversaciones'],
                              ['messages90d', 'Mensajes (90d)'],
                              ['images90d', 'Imágenes (90d)'],
                              ['aiTokensMonth', 'Tokens IA (mes)'],
                              ['aiCostMonth', 'Costo IA estimado (mes)']
                            ] as const).map(([key, label]) => (
                              <th
                                key={key}
                                onClick={() => setResourceSortKey(key)}
                                className={`text-right px-4 py-3 font-bold cursor-pointer select-none transition-colors ${resourceSortKey === key ? 'text-indigo-650' : 'text-gray-700 hover:text-indigo-500'}`}
                              >
                                {label} {resourceSortKey === key && '▾'}
                              </th>
                            ))}
                            <th className="text-right px-4 py-3 font-bold text-gray-700">Tokens IA (mes) por modelo</th>
                            <th className="text-right px-4 py-3 font-bold text-gray-700">Recomendaciones</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...rowsWithCost]
                            .sort((a, b) => (b[resourceSortKey] || 0) - (a[resourceSortKey] || 0))
                            .map((row, idx) => (
                              <Fragment key={row.botId}>
                                <tr className={`border-b border-gray-100 ${expandedRecoBotId !== row.botId ? 'last:border-0' : ''} ${idx === 0 ? 'bg-amber-50/40' : 'hover:bg-gray-50/50'}`}>
                                  <td className="px-4 py-3 font-bold text-gray-800">
                                    {idx === 0 && <span className="text-amber-600 mr-1" title="Mayor consumo en esta columna">★</span>}
                                    {row.botName}
                                  </td>
                                  <td className="text-right px-4 py-3 text-gray-650">{(row.contacts || 0).toLocaleString('es-MX')}</td>
                                  <td className="text-right px-4 py-3 text-gray-650">{(row.conversations || 0).toLocaleString('es-MX')}</td>
                                  <td className="text-right px-4 py-3 text-gray-650">{(row.messages90d || 0).toLocaleString('es-MX')}</td>
                                  <td className="text-right px-4 py-3 text-gray-650">{(row.images90d || 0).toLocaleString('es-MX')}</td>
                                  <td className="text-right px-4 py-3 font-bold text-gray-800">{(row.aiTokensMonth || 0).toLocaleString('es-MX')}</td>
                                  <td className="text-right px-4 py-3 font-bold text-emerald-700">
                                    {hasAnyPricing ? `$${row.aiCostMonth.toLocaleString('es-MX', { maximumFractionDigits: 2 })}` : <span className="text-gray-350 font-normal">Sin precios</span>}
                                  </td>
                                  <td className="text-right px-4 py-3 text-gray-500">
                                    {(row.aiByModelMonth || []).length === 0 ? (
                                      <span className="text-gray-350">—</span>
                                    ) : (
                                      [...row.aiByModelMonth]
                                        .sort((a: any, b: any) => (b.inputTokens + b.outputTokens) - (a.inputTokens + a.outputTokens))
                                        .map((m: any) => `${m.model} (${(m.inputTokens + m.outputTokens).toLocaleString('es-MX')})`)
                                        .join(' · ')
                                    )}
                                  </td>
                                  <td className="text-right px-4 py-3">
                                    {(row.recommendations || []).length === 0 ? (
                                      <span className="text-gray-350">—</span>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setExpandedRecoBotId(v => v === row.botId ? null : row.botId)}
                                        className="text-[10.5px] font-bold text-amber-700 hover:text-amber-900 transition-colors whitespace-nowrap"
                                      >
                                        ⚠️ {row.recommendations.length} {expandedRecoBotId === row.botId ? '▴' : '▾'}
                                      </button>
                                    )}
                                  </td>
                                </tr>
                                {expandedRecoBotId === row.botId && (row.recommendations || []).length > 0 && (
                                  <tr className="border-b border-gray-100 last:border-0 bg-amber-50/30">
                                    <td colSpan={9} className="px-4 py-3">
                                      <ul className="space-y-1.5 list-disc list-inside">
                                        {row.recommendations.map((reco: string, i: number) => (
                                          <li key={i} className="text-[10.5px] text-amber-800 leading-relaxed">{reco}</li>
                                        ))}
                                      </ul>
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            ))}
                          {resourceUsage.length === 0 && (
                            <tr>
                              <td colSpan={9} className="text-center py-10 text-gray-400 italic">No hay datos de uso todavía.</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )
            })()}
          </div>
        )}

        {activeTab === 'planes' && <SuperAdminBilling />}

      </main>

      {importTargetBot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 select-none">
          <div className="w-full max-w-2xl max-h-[90vh] bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col animate-scale-in">
            <div className="px-6 py-4 border-b border-gray-150 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                  <Upload size={15} className="text-emerald-600" />
                  Importar Conversaciones
                </h3>
                <p className="text-[10px] text-gray-400 font-semibold mt-0.5">Cuenta destino: <strong>{importTargetBot.name}</strong></p>
              </div>
              <button
                type="button"
                onClick={() => setImportTargetBot(null)}
                className="w-7 h-7 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-400 hover:text-gray-700 transition-all"
              >
                <X size={14} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-700 block">Archivo JSON exportado de otra plataforma</label>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportFileSelect}
                  className="w-full text-xs text-gray-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-[10px] file:font-bold file:bg-emerald-50 file:text-emerald-650 hover:file:bg-emerald-100 cursor-pointer"
                />
                <p className="text-[10px] text-gray-400">
                  Formato esperado: arreglo de <code className="bg-gray-100 px-1 rounded font-mono">{'{ contact_name, phone, ms_id, messages: [{ sender, timestamp, text }] }'}</code>.
                </p>
              </div>

              {importParseError && (
                <div className="bg-red-50 border border-red-100 text-red-600 text-[11px] font-semibold rounded-xl p-3">
                  {importParseError}
                </div>
              )}

              {importPreview && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="bg-gray-50 border border-gray-150 rounded-xl p-3 text-center">
                      <p className="text-lg font-extrabold text-gray-900">{importRawConversations?.length || 0}</p>
                      <p className="text-[9px] text-gray-450 font-bold uppercase tracking-wide">Conversaciones</p>
                    </div>
                    <div className="bg-gray-50 border border-gray-150 rounded-xl p-3 text-center">
                      <p className="text-lg font-extrabold text-emerald-600">{importPreview.totalMessages}</p>
                      <p className="text-[9px] text-gray-450 font-bold uppercase tracking-wide">Mensajes a importar</p>
                    </div>
                    <div className="bg-gray-50 border border-gray-150 rounded-xl p-3 text-center">
                      <p className="text-lg font-extrabold text-gray-450">{importPreview.totalSkipped}</p>
                      <p className="text-[9px] text-gray-450 font-bold uppercase tracking-wide">Omitidos (vacíos)</p>
                    </div>
                    <div className="bg-gray-50 border border-gray-150 rounded-xl p-3 text-center">
                      <p className="text-lg font-extrabold text-amber-600">{importPreview.withSourceError}</p>
                      <p className="text-[9px] text-gray-450 font-bold uppercase tracking-wide">Con error de origen</p>
                    </div>
                  </div>

                  {importSenderOptions.length > 0 && (
                    <div className="space-y-2">
                      <div>
                        <h4 className="text-xs font-bold text-gray-800">Remitentes desconocidos encontrados</h4>
                        <p className="text-[10px] text-gray-400 leading-relaxed">
                          Estos valores no eran &quot;Usuario&quot; ni &quot;Bot&quot; en el archivo original (nombres de sucursal, de agentes humanos, o datos corruptos). Decide cómo tratar cada uno antes de importar — por defecto se tratan como Bot.
                        </p>
                      </div>
                      <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                        {importSenderOptions.map(opt => (
                          <div key={opt.value} className="flex items-center justify-between gap-2 bg-gray-50 border border-gray-150 rounded-lg px-3 py-1.5">
                            <span className="text-[11px] text-gray-700 font-semibold truncate flex-1" title={opt.value}>
                              &quot;{opt.value}&quot; <span className="text-gray-400 font-normal">({opt.count})</span>
                            </span>
                            <select
                              value={importSenderMap[opt.value] || 'bot'}
                              onChange={(e) => setImportSenderMap(m => ({ ...m, [opt.value]: e.target.value as SenderMapping }))}
                              className="bg-white border border-gray-200 rounded-lg px-2 py-1 text-[10px] text-gray-700 focus:outline-none cursor-pointer shrink-0"
                            >
                              <option value="bot">Tratar como Bot</option>
                              <option value="operator">Tratar como Agente Humano</option>
                              <option value="contact">Tratar como Cliente</option>
                              <option value="skip">Omitir estos mensajes</option>
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[10px] uppercase font-bold text-gray-405 tracking-wider block">Etiqueta para contactos nuevos</label>
                      <input
                        type="text"
                        value={importTag}
                        onChange={(e) => setImportTag(e.target.value)}
                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] uppercase font-bold text-gray-405 tracking-wider block">Estado de las conversaciones</label>
                      <select
                        value={importDefaultStatus}
                        onChange={(e) => setImportDefaultStatus(e.target.value as 'open' | 'resolved' | 'bot')}
                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 cursor-pointer"
                      >
                        <option value="resolved">Resuelta (recomendado, es historial) — lado humano</option>
                        <option value="open">Abierta — lado humano</option>
                        <option value="bot">Bot — puede responder automáticamente si escriben de nuevo</option>
                      </select>
                      <p className="text-[9.5px] text-gray-405 leading-relaxed">Si el archivo trae el campo <code>mode</code> (&quot;Bot&quot;/&quot;Humano&quot;) por conversación, se usa ese valor automáticamente en vez de esto — este selector solo aplica a las conversaciones que no lo traigan.</p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h4 className="text-xs font-bold text-gray-800">Vista previa (primeras 3 conversaciones)</h4>
                    <div className="space-y-2">
                      {importPreview.normalized.slice(0, 3).map((c, i) => (
                        <div key={i} className="border border-gray-150 rounded-xl p-2.5">
                          <div className="flex items-center justify-between mb-1">
                            <strong className="text-[11px] text-gray-800">{c.contactName}</strong>
                            <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded ${c.whatsappId ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-500'}`}>
                              {c.whatsappId || 'sin ID válido ⚠️'}
                            </span>
                          </div>
                          <p className="text-[9px] text-gray-400 mb-1">{c.messages.length} mensajes{c.sourceError ? ' · ⚠️ error de origen' : ''}</p>
                          {c.messages.slice(0, 2).map((m, j) => (
                            <p key={j} className="text-[10px] text-gray-600 truncate">
                              <span className="font-bold text-gray-450">[{m.sender}]</span>{' '}
                              {m.attachments?.[0] && <span className="text-indigo-600">📎 {m.attachments[0].type} </span>}
                              {m.content.slice(0, 90)}
                            </p>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {importResult && (
                <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-3.5 text-xs text-emerald-800 space-y-1">
                  <strong className="block font-bold">Importación completada</strong>
                  <p>Contactos creados: {importResult.contactsCreated} · encontrados ya existentes: {importResult.contactsFound}</p>
                  <p>Conversaciones creadas: {importResult.conversationsCreated} · reutilizadas (contacto ya tenía chat): {importResult.conversationsReused || 0} · omitidas (sin ID válido): {importResult.conversationsSkipped}</p>
                  <p>Mensajes insertados: {importResult.messagesInserted}{importResult.messagesDeduped > 0 ? ` · ya existían (no duplicados): ${importResult.messagesDeduped}` : ''}</p>
                  {importResult.errors?.length > 0 && (
                    <p className="text-red-600 font-semibold">{importResult.errors.length} mensaje(s) rechazado(s) — revisa la consola del servidor.</p>
                  )}
                </div>
              )}
            </div>

            {importParseError && (
              <div className="mx-6 mb-3 bg-red-50 border border-red-100 text-red-600 text-[11px] font-semibold rounded-xl p-3 shrink-0">
                {importParseError}
              </div>
            )}
            {importResult && (
              <div className="mx-6 mb-3 bg-emerald-50 border border-emerald-100 text-emerald-800 text-[11px] font-semibold rounded-xl p-3 shrink-0 flex items-center gap-2">
                <CheckCircle size={14} className="text-emerald-600 shrink-0" />
                <span>
                  Importación completada — {importResult.messagesInserted} mensajes en {importResult.conversationsCreated} conversaciones nuevas
                  {importResult.conversationsReused > 0 ? ` + ${importResult.conversationsReused} agregados a chats ya existentes` : ''}
                  {importResult.errors?.length > 0 ? ` (${importResult.errors.length} con error)` : ''}.
                </span>
              </div>
            )}

            <div className="px-6 py-4 border-t border-gray-150 flex gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setImportTargetBot(null)}
                className="flex-1 bg-[#E4E6EB] hover:bg-[#D8DADF] text-[#050505] font-bold text-xs py-2.5 rounded-lg transition-colors"
              >
                Cerrar
              </button>
              <button
                type="button"
                disabled={!importPreview || importing || importPreview.totalMessages === 0 || !!importResult}
                onClick={handleRunImport}
                className="flex-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs py-2.5 rounded-lg transition-colors"
              >
                {importing
                  ? (importProgress ? `Importando… lote ${importProgress.done}/${importProgress.total}` : 'Importando...')
                  : importResult ? 'Importado ✓' : `Importar ${importPreview?.totalMessages || 0} mensajes ahora`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
