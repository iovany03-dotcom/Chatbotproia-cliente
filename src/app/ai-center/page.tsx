'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore } from '@/lib/store'
import { DEFAULT_SENTIMENT_OPTIONS, type SentimentOption } from '@/lib/cognitiveTools'
import { getAvailableProviders, getProvider, getApiKey, DEFAULT_COPILOT_PROMPT } from '@/lib/aiProviders'
import { generateProposalImage, editProposalImage, IMAGE_PROPOSAL_MODELS } from '@/lib/imageProposalTools'
import { searchMediaItems } from '@/lib/mediaLibraryTools'
import { findAdminForUser } from '@/lib/adminPermissions'
import { isQuoterEnabled } from '@/lib/quoterTools'
import type { AITriggerCufField, CopilotPromptBlock, AIAgent } from '@/types'
import { isSuperAdminEmail } from '@/lib/authConfig'
import {
  Brain,
  HelpCircle,
  Thermometer,
  Settings2,
  FileText,
  CheckCircle2,
  Cpu,
  FolderPlus,
  Search,
  MoreVertical,
  ArrowLeft,
  Plus,
  Trash2,
  Copy,
  MessageSquare,
  Globe,
  X,
  Sparkles,
  Zap,
  Folder,
  Save,
  ChevronRight,
  ChevronDown,
  Edit2,
  AlertTriangle,
  Clock,
  Eye,
  CalendarClock,
  Wand2,
  ShieldAlert,
  Bell,
  Megaphone,
  UserCheck
} from 'lucide-react'

interface KeywordRule {
  id: string
  trigger: string
  reply: string
  active: boolean
  modified: string
}

export default function AiCenterPage() {
  const router = useRouter()
  const {
    bots, activeBotId, updateBotSettings, initMockData, flows,
    cufs: cufsRaw, aiTriggers: aiTriggersRaw, createAiTrigger, updateAiTrigger, deleteAiTrigger,
    currentUserId, currentUserEmail, mediaItems, mediaFolders
  } = useChatbotStore()

  const activeBot = bots.find(b => b.id === activeBotId) || bots.find(b => b.status === 'active') || bots[0]

  const currentAdmin = findAdminForUser(activeBot?.settings, { id: currentUserId, email: currentUserEmail })
  const canSeeAuditorSummary = currentAdmin?.role === 'Owner' || isSuperAdminEmail(currentUserEmail)
  const aiToolsSettings: Record<string, any> = activeBot?.settings?.aiTools || {}
  const toggleAiTool = (key: string, value: any) => {
    if (!activeBot) return
    updateBotSettings(activeBot.id, { ...activeBot.settings, aiTools: { ...aiToolsSettings, [key]: value } })
  }

  const [showSentimentEditor, setShowSentimentEditor] = useState(false)

  const [showFollowUpEditor, setShowFollowUpEditor] = useState(false)
  const [newFollowUpDelay, setNewFollowUpDelay] = useState('después de 1 hora')

  type FollowUpStepCfg = { id: string; delay: string; prompt?: string; template?: { name: string; language: string; bodyText?: string } }
  const followUpSteps: FollowUpStepCfg[] = Array.isArray(aiToolsSettings.followUpSteps) ? aiToolsSettings.followUpSteps : []
  const updateFollowUpSteps = (next: FollowUpStepCfg[]) => toggleAiTool('followUpSteps', next)
  const addFollowUpStep = () => updateFollowUpSteps([...followUpSteps, { id: `fu-${Date.now()}`, delay: newFollowUpDelay }])
  const deleteFollowUpStep = (id: string) => updateFollowUpSteps(followUpSteps.filter(s => s.id !== id))
  const updateFollowUpStepPrompt = (id: string, prompt: string) =>
    updateFollowUpSteps(followUpSteps.map(s => s.id === id ? { ...s, prompt } : s))

  const updateFollowUpStepTemplate = (id: string, name: string) =>
    updateFollowUpSteps(followUpSteps.map(s => {
      if (s.id !== id) return s
      const clean = name.trim()
      if (!clean) { const { template: _drop, ...rest } = s; return rest }
      return { ...s, template: { ...(s.template || {}), name: clean, language: s.template?.language || aiToolsSettings.followUpTemplate?.language || 'es_MX' } }
    }))
  const sentimentOptions: SentimentOption[] = activeBot?.settings?.sentimentOptions?.length
    ? activeBot.settings.sentimentOptions
    : DEFAULT_SENTIMENT_OPTIONS
  const updateSentimentOptions = (next: SentimentOption[]) => {
    if (!activeBot) return
    updateBotSettings(activeBot.id, { sentimentOptions: next })
  }
  const updateSentimentOption = (id: string, updates: Partial<SentimentOption>) => {
    updateSentimentOptions(sentimentOptions.map(o => o.id === id ? { ...o, ...updates } : o))
  }
  const deleteSentimentOption = (id: string) => {
    updateSentimentOptions(sentimentOptions.filter(o => o.id !== id))
  }
  const addSentimentOption = () => {
    updateSentimentOptions([
      ...sentimentOptions,
      { id: 'sent-' + Math.random().toString(36).substring(2, 8), label: 'Nueva categoría', icon: '🙂' }
    ])
  }

  const [showObjectionEditor, setShowObjectionEditor] = useState(false)
  const objectionHandlingGuide: string = activeBot?.settings?.objectionHandlingGuide || ''
  const updateObjectionHandlingGuide = (value: string) => {
    if (!activeBot) return
    updateBotSettings(activeBot.id, { objectionHandlingGuide: value })
  }

  const [imageSearchTestQuery, setImageSearchTestQuery] = useState('')
  const [imageSearchTestLoading, setImageSearchTestLoading] = useState(false)
  const [imageSearchTestError, setImageSearchTestError] = useState('')
  const [imageSearchTestResults, setImageSearchTestResults] = useState<{ url: string; titulo: string; fuente: string }[] | null>(null)
  const handleTestImageSearch = async () => {
    if (!activeBot || !imageSearchTestQuery.trim()) return
    setImageSearchTestLoading(true)
    setImageSearchTestError('')
    setImageSearchTestResults(null)
    try {
      const res = await fetch('/api/image-search/tool-call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botId: activeBot.id,
          apiKey: activeBot.settings?.serperApiKey,
          consulta: imageSearchTestQuery.trim(),
          siteFilter: activeBot.settings?.aiTools?.imageProposalsSiteFilter || ''
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Error al buscar imágenes.')
      setImageSearchTestResults(data.results || [])
    } catch (err: any) {
      setImageSearchTestError(err.message || 'Error al buscar imágenes.')
    } finally {
      setImageSearchTestLoading(false)
    }
  }

  const [imageGenerateTestDescription, setImageGenerateTestDescription] = useState('')
  const [imageGenerateTestLoading, setImageGenerateTestLoading] = useState(false)
  const [imageGenerateTestError, setImageGenerateTestError] = useState('')
  const [imageGenerateTestResultUrl, setImageGenerateTestResultUrl] = useState('')
  const uploadTestGeneratedImage = async (b64: string, name: string): Promise<string | null> => {
    try {
      const byteChars = atob(b64)
      const byteNumbers = new Array(byteChars.length)
      for (let i = 0; i < byteChars.length; i++) byteNumbers[i] = byteChars.charCodeAt(i)
      const blob = new Blob([new Uint8Array(byteNumbers)], { type: 'image/png' })
      const form = new FormData()
      form.append('file', blob, name)
      form.append('type', 'image')
      const res = await fetch('/api/upload-media', { method: 'POST', body: form })
      const data = await res.json()
      return data.url || null
    } catch {
      return null
    }
  }
  const handleTestImageGenerate = async () => {
    const openaiApiKey = getApiKey(activeBot?.settings, getProvider('openai')!)
    if (!activeBot || !openaiApiKey || !imageGenerateTestDescription.trim()) return
    setImageGenerateTestLoading(true)
    setImageGenerateTestError('')
    setImageGenerateTestResultUrl('')
    try {

      const useMediaReference = !!aiToolsSettings.imageProposalsUseMediaReference

      const testImageModel = String(aiToolsSettings.imageProposalsGenerateModel || '')
      let url: string | null
      if (useMediaReference) {
        const botMediaItems = mediaItems.filter(m => m.bot_id === activeBot.id)
        const botMediaFolders = mediaFolders.filter(f => f.bot_id === activeBot.id)
        const referenceMatch = searchMediaItems(botMediaItems, botMediaFolders, imageGenerateTestDescription.trim())[0]
        if (!referenceMatch) throw new Error('No se encontró ninguna imagen de referencia en Medios para esa búsqueda — prueba con otras palabras o revisa que la imagen tenga un nombre/descripción que coincida.')
        url = await editProposalImage(openaiApiKey, referenceMatch.url, imageGenerateTestDescription.trim(), uploadTestGeneratedImage, testImageModel)
      } else {
        url = await generateProposalImage(openaiApiKey, imageGenerateTestDescription.trim(), uploadTestGeneratedImage, testImageModel)
      }
      if (!url) throw new Error('No se pudo generar la imagen — intenta de nuevo o con otra descripción.')
      setImageGenerateTestResultUrl(url)
    } catch (err: any) {
      setImageGenerateTestError(err.message || 'Error al generar la imagen.')
    } finally {
      setImageGenerateTestLoading(false)
    }
  }

  const [showAuditorEditor, setShowAuditorEditor] = useState(false)

  const auditorSettings: { enabled: boolean; thresholdMinutes: number; analysisPrompt: string; intervalHours: number; lastSummary: string; lastSummaryAt: string } = {
    enabled: !!activeBot?.settings?.auditorIA?.enabled,
    thresholdMinutes: activeBot?.settings?.auditorIA?.thresholdMinutes || 30,
    analysisPrompt: activeBot?.settings?.auditorIA?.analysisPrompt || '',
    intervalHours: activeBot?.settings?.auditorIA?.intervalHours || 6,
    lastSummary: activeBot?.settings?.auditorIA?.lastSummary || '',
    lastSummaryAt: activeBot?.settings?.auditorIA?.lastSummaryAt || ''
  }
  const updateAuditorSettings = (updates: Partial<{ enabled: boolean; thresholdMinutes: number; analysisPrompt: string; intervalHours: number }>) => {
    if (!activeBot) return
    updateBotSettings(activeBot.id, { auditorIA: { ...auditorSettings, ...updates } })
  }

  const [showCopilotEditor, setShowCopilotEditor] = useState(false)

  const [showBlockEditor, setShowBlockEditor] = useState<string | null>(null)
  const copilotSettings: { enabled: boolean; prompt: string; promptBlocks: CopilotPromptBlock[]; usePrestashop: boolean; useSkydropx: boolean; useQuoter: boolean; floatingEnabled: boolean; floatingThresholdMinutes: number; autopilotEnabled: boolean; autopilotInstructions: string } = {
    enabled: !!activeBot?.settings?.copilotIA?.enabled,
    prompt: activeBot?.settings?.copilotIA?.prompt || DEFAULT_COPILOT_PROMPT,
    promptBlocks: Array.isArray(activeBot?.settings?.copilotIA?.promptBlocks) ? activeBot!.settings.copilotIA.promptBlocks : [],
    usePrestashop: !!activeBot?.settings?.copilotIA?.usePrestashop,
    useSkydropx: !!activeBot?.settings?.copilotIA?.useSkydropx,


    useQuoter: !!activeBot?.settings?.copilotIA?.useQuoter,

    floatingEnabled: !!activeBot?.settings?.copilotIA?.floatingEnabled,
    floatingThresholdMinutes: Number(activeBot?.settings?.copilotIA?.floatingThresholdMinutes) || 10,

    autopilotEnabled: !!activeBot?.settings?.copilotIA?.autopilotEnabled,
    autopilotInstructions: activeBot?.settings?.copilotIA?.autopilotInstructions || ''
  }
  const updateCopilotSettings = (updates: Partial<{ enabled: boolean; prompt: string; promptBlocks: CopilotPromptBlock[]; usePrestashop: boolean; useSkydropx: boolean; useQuoter: boolean; floatingEnabled: boolean; floatingThresholdMinutes: number; autopilotEnabled: boolean; autopilotInstructions: string }>) => {
    if (!activeBot) return
    updateBotSettings(activeBot.id, { copilotIA: { ...copilotSettings, ...updates } })
  }
  const addCopilotBlock = () => {
    const block: CopilotPromptBlock = { id: 'block-' + Date.now(), title: '', description: '', content: '' }
    updateCopilotSettings({ promptBlocks: [...copilotSettings.promptBlocks, block] })
    setShowBlockEditor(block.id)
  }
  const updateCopilotBlock = (id: string, patch: Partial<CopilotPromptBlock>) => {
    updateCopilotSettings({ promptBlocks: copilotSettings.promptBlocks.map(b => b.id === id ? { ...b, ...patch } : b) })
  }
  const removeCopilotBlock = (id: string) => {
    updateCopilotSettings({ promptBlocks: copilotSettings.promptBlocks.filter(b => b.id !== id) })
    if (showBlockEditor === id) setShowBlockEditor(null)
  }
  const hasPrestashopConfigured = !!(activeBot?.settings?.prestashopUrl && activeBot?.settings?.prestashopApiKey)
  const hasSkydropxConfigured = !!(activeBot?.settings?.skydropxClientId && activeBot?.settings?.skydropxClientSecret)
  const hasQuoterConfigured = isQuoterEnabled(activeBot?.settings?.quoter)
  const hasSerperConfigured = !!activeBot?.settings?.serperApiKey
  const hasOpenaiConfigured = !!getApiKey(activeBot?.settings, getProvider('openai')!)
  const availableAiProviders = getAvailableProviders(activeBot?.settings)
  const hasAnyAiProvider = availableAiProviders.length > 0

  const aiToolsModels: Record<string, { provider?: string; model?: string }> = activeBot?.settings?.aiToolsModels || {}
  const updateToolModel = (toolKey: string, updates: Partial<{ provider: string; model: string }>) => {
    if (!activeBot) return
    updateBotSettings(activeBot.id, {
      aiToolsModels: { ...aiToolsModels, [toolKey]: { ...(aiToolsModels[toolKey] || {}), ...updates } }
    })
  }
  const renderToolModelPicker = (toolKey: string) => {
    if (availableAiProviders.length === 0) return null
    const saved = aiToolsModels[toolKey]
    const selectedProvider = availableAiProviders.find(p => p.id === saved?.provider) || availableAiProviders[0]
    const selectedModel = (saved?.provider === selectedProvider.id && saved?.model) ? saved.model : (selectedProvider.toolDefaultModel || selectedProvider.defaultModel)
    return (
      <div className="mt-3 pt-3 border-t border-gray-100 flex flex-wrap items-center gap-2">
        <span className="text-[9.5px] uppercase font-bold text-gray-400 tracking-wider shrink-0">Modelo de IA:</span>
        <select
          value={selectedProvider.id}
          onChange={(e) => {
            const p = getProvider(e.target.value)
            updateToolModel(toolKey, { provider: e.target.value, model: p?.toolDefaultModel || p?.defaultModel })
          }}
          className="bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-[10.5px] font-bold text-gray-700 focus:outline-none focus:border-indigo-400 cursor-pointer"
        >
          {availableAiProviders.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        <select
          value={selectedModel}
          onChange={(e) => updateToolModel(toolKey, { model: e.target.value })}
          className="bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-[10.5px] font-bold text-gray-700 focus:outline-none focus:border-indigo-400 cursor-pointer max-w-[220px]"
        >
          {selectedProvider.models.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </div>
    )
  }

  const activeBotFlows = Object.values(flows || {}).filter(flow => flow.bot_id === activeBot?.id)

  const cufs = (cufsRaw || []).filter(c => !c.bot_id || c.bot_id === activeBot?.id)
  const aiTriggers = (aiTriggersRaw || []).filter(t => t.bot_id === activeBot?.id)

  const [activeTab, setActiveTab] = useState<'agentes' | 'herramientas' | 'palabras' | 'disparadores'>('agentes')

  const [agents, setAgents] = useState<AIAgent[]>([])
  const [keywords, setKeywords] = useState<KeywordRule[]>([])

  const [editingAgentId, setEditingAgentId] = useState<string | null>(null)

  const [agentName, setAgentName] = useState('')
  const [aiProvider, setAiProvider] = useState('openai')
  const [aiModel, setAiModel] = useState('gpt-4o')
  const [aiSystemPrompt, setAiSystemPrompt] = useState('')
  const [aiTemperature, setAiTemperature] = useState(0.4)
  const [knowledgeBase, setKnowledgeBase] = useState('')

  const [agentSpecialty, setAgentSpecialty] = useState('')

  const [showAddAgentModal, setShowAddAgentModal] = useState(false)
  const [newAgentName, setNewAgentName] = useState('')

  const [showAddKeywordModal, setShowAddKeywordModal] = useState(false)
  const [editingKeywordId, setEditingKeywordId] = useState<string | null>(null)
  const [newKeywordTrigger, setNewKeywordTrigger] = useState('')
  const [newKeywordReplyType, setNewKeywordReplyType] = useState<'text' | 'flow'>('flow')
  const [newKeywordReplyText, setNewKeywordReplyText] = useState('')
  const [newKeywordReplyFlowId, setNewKeywordReplyFlowId] = useState('')

  const [keywordSearchQuery, setKeywordSearchQuery] = useState('')

  const [openAgentMenuId, setOpenAgentMenuId] = useState<string | null>(null)
  const [openKeywordMenuId, setOpenKeywordMenuId] = useState<string | null>(null)
  const [openTriggerMenuId, setOpenTriggerMenuId] = useState<string | null>(null)

  const [savedMessage, setSavedMessage] = useState('')

  const [isTriggerModalOpen, setIsTriggerModalOpen] = useState(false)
  const [editingTriggerId, setEditingTriggerId] = useState<string | null>(null)
  const [trigName, setTrigName] = useState('')
  const [trigDesc, setTrigDesc] = useState('')
  const [trigTargetNode, setTrigTargetNode] = useState('')
  const [selectedCufs, setSelectedCufs] = useState<AITriggerCufField[]>([])
  const [trigOutputMessage, setTrigOutputMessage] = useState('')
  const [showAddCufSelect, setShowAddCufSelect] = useState(false)

  useEffect(() => {
    initMockData()
  }, [])

  useEffect(() => {
    if (activeBot && activeBot.settings) {
      const settings = activeBot.settings

      if (settings.aiAgentsList && Array.isArray(settings.aiAgentsList)) {
        setAgents(settings.aiAgentsList)
      } else {
        const defaultAgents: AIAgent[] = [
          {
            id: 'agent-default',
            name: 'Agente Predeterminado',
            provider: availableAiProviders[0]?.id || 'openai',
            model: settings.aiModel || availableAiProviders[0]?.defaultModel || 'gpt-4o-mini',
            systemPrompt: settings.aiSystemPrompt || 'Actúa como un asistente de ventas virtual y amigable. Responde las preguntas de los clientes usando la información de la base de conocimiento.',
            temperature: settings.aiTemperature !== undefined ? Number(settings.aiTemperature) : 0.4,
            knowledgeBase: settings.knowledgeBase || '',

            specialty: '',
            isDefault: true,
            modified: 'Hoy'
          }
        ]
        setAgents(defaultAgents)
      }

      if (settings.keywordsList && Array.isArray(settings.keywordsList)) {
        setKeywords(settings.keywordsList)
      } else {
        const defaultKeywords: KeywordRule[] = [
          {
            id: 'kw-1',
            trigger: 'reset',
            reply: 'Flow: Borras historial',
            active: true,
            modified: 'Hoy'
          }
        ]
        setKeywords(defaultKeywords)
      }
    }
  }, [activeBot])

  const persistData = async (updatedAgents: AIAgent[], updatedKeywords: KeywordRule[]) => {
    if (!activeBot) return

    const defaultAgent = updatedAgents.find(a => a.isDefault)

    const settingsUpdate: any = {
      aiAgentsList: updatedAgents,
      keywordsList: updatedKeywords
    }

    if (defaultAgent) {
      settingsUpdate.aiModel = defaultAgent.model
      settingsUpdate.aiSystemPrompt = defaultAgent.systemPrompt
      settingsUpdate.aiTemperature = defaultAgent.temperature
      settingsUpdate.knowledgeBase = defaultAgent.knowledgeBase
    }

    await updateBotSettings(activeBot.id, settingsUpdate)
  }

  const handleEditAgent = (agent: AIAgent) => {
    setEditingAgentId(agent.id)
    setAgentName(agent.name)
    setAiProvider(agent.provider || availableAiProviders[0]?.id || 'openai')
    setAiModel(agent.model)
    setAiSystemPrompt(agent.systemPrompt)
    setAiTemperature(agent.temperature)
    setKnowledgeBase(agent.knowledgeBase)
    setAgentSpecialty(agent.specialty || '')
    setOpenAgentMenuId(null)
  }

  const handleSaveAgent = (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingAgentId) return

    const updated = agents.map(a => {
      if (a.id === editingAgentId) {
        return {
          ...a,
          name: agentName,
          provider: aiProvider,
          model: aiModel,
          systemPrompt: aiSystemPrompt,
          temperature: aiTemperature,
          knowledgeBase: knowledgeBase,
          specialty: agentSpecialty,
          modified: 'Hoy'
        }
      }
      return a
    })

    setAgents(updated)
    persistData(updated, keywords)
    setEditingAgentId(null)
    setSavedMessage('Configuración del Agente guardada con éxito.')
    setTimeout(() => setSavedMessage(''), 3000)
  }

  const handleCreateAgent = () => {
    if (!newAgentName.trim()) return
    const defaultProvider = availableAiProviders[0]
    const newAgent: AIAgent = {
      id: `agent-${Date.now()}`,
      name: newAgentName.trim(),
      provider: defaultProvider?.id || 'openai',
      model: defaultProvider?.defaultModel || 'gpt-4o-mini',
      systemPrompt: 'Eres un nuevo asistente virtual para atender consultas de usuarios.',
      temperature: 0.4,
      knowledgeBase: '',
      specialty: '',
      isDefault: false,
      modified: 'Hoy'
    }

    const updated = [...agents, newAgent]
    setAgents(updated)
    persistData(updated, keywords)
    setNewAgentName('')
    setShowAddAgentModal(false)
    handleEditAgent(newAgent)
  }

  const handleDeleteAgent = (id: string) => {
    const agent = agents.find(a => a.id === id)
    if (agent?.isDefault) {
      alert('No puedes eliminar el agente predeterminado del bot.')
      return
    }

    if (confirm(`¿Estás seguro de que deseas eliminar al agente "${agent?.name}"?`)) {
      const updated = agents.filter(a => a.id !== id)
      setAgents(updated)
      persistData(updated, keywords)
      setOpenAgentMenuId(null)
    }
  }

  const handleOpenEditKeywordModal = (rule: KeywordRule) => {
    setEditingKeywordId(rule.id)
    setNewKeywordTrigger(rule.trigger)

    if (rule.reply.startsWith('Flow: ')) {
      setNewKeywordReplyType('flow')
      const flowName = rule.reply.replace('Flow: ', '')
      const foundFlow = activeBotFlows.find(f => f.name === flowName)
      setNewKeywordReplyFlowId(foundFlow ? foundFlow.id : '')
      setNewKeywordReplyText('')
    } else {
      setNewKeywordReplyType('text')
      setNewKeywordReplyText(rule.reply)
      setNewKeywordReplyFlowId('')
    }

    setShowAddKeywordModal(true)
    setOpenKeywordMenuId(null)
  }

  const handleSaveKeyword = () => {
    if (!newKeywordTrigger.trim()) return

    let botReply = ''
    if (newKeywordReplyType === 'text') {
      botReply = newKeywordReplyText.trim() || 'Respuesta por defecto'
    } else {
      const selectedFlow = activeBotFlows.find(f => f.id === newKeywordReplyFlowId)
      botReply = `Flow: ${selectedFlow ? selectedFlow.name : 'Flujo sin nombre'}`
    }

    let updated: KeywordRule[]
    if (editingKeywordId) {
      updated = keywords.map(kw => {
        if (kw.id === editingKeywordId) {
          return {
            ...kw,
            trigger: newKeywordTrigger.trim().toLowerCase(),
            reply: botReply,
            modified: 'Hoy'
          }
        }
        return kw
      })
      setSavedMessage('Regla de palabra clave actualizada.')
    } else {
      const newRule: KeywordRule = {
        id: `kw-${Date.now()}`,
        trigger: newKeywordTrigger.trim().toLowerCase(),
        reply: botReply,
        active: true,
        modified: 'Hoy'
      }
      updated = [...keywords, newRule]
      setSavedMessage('Palabra clave añadida con éxito.')
    }

    setKeywords(updated)
    persistData(agents, updated)

    setNewKeywordTrigger('')
    setNewKeywordReplyText('')
    setNewKeywordReplyFlowId('')
    setEditingKeywordId(null)
    setShowAddKeywordModal(false)
    setTimeout(() => setSavedMessage(''), 3000)
  }

  const handleToggleKeyword = (id: string, active: boolean) => {
    const updated = keywords.map(kw => kw.id === id ? { ...kw, active } : kw)
    setKeywords(updated)
    persistData(agents, updated)
  }

  const handleDeleteKeyword = (id: string) => {
    if (confirm('¿Deseas eliminar esta palabra clave?')) {
      const updated = keywords.filter(kw => kw.id !== id)
      setKeywords(updated)
      persistData(agents, updated)
      setOpenKeywordMenuId(null)
    }
  }

  const openCreateTriggerModal = () => {
    setEditingTriggerId(null)
    setTrigName('')
    setTrigDesc('')
    setTrigTargetNode(bots[0]?.id || '')
    setSelectedCufs([])
    setTrigOutputMessage('')
    setShowAddCufSelect(false)
    setIsTriggerModalOpen(true)
  }

  const openEditTriggerModal = (trig: any) => {
    setEditingTriggerId(trig.id)
    setTrigName(trig.name)
    setTrigDesc(trig.description)
    setTrigTargetNode(trig.targetNodeId || '')

    setSelectedCufs((trig.cufsToCollect || []).map((f: any) => typeof f === 'string' ? { key: f, question: '' } : f))
    setTrigOutputMessage(trig.outputMessage || '')
    setShowAddCufSelect(false)
    setIsTriggerModalOpen(true)
    setOpenTriggerMenuId(null)
  }

  const handleSaveTrigger = (e: React.FormEvent) => {
    e.preventDefault()
    if (!trigName.trim() || !trigDesc.trim()) return

    const triggerData = {
      name: trigName.trim().replace(/\s+/g, '_'),
      description: trigDesc.trim(),
      targetNodeId: trigTargetNode,
      cufsToCollect: selectedCufs,
      outputMessage: trigOutputMessage.trim()
    }

    if (editingTriggerId) {
      updateAiTrigger(editingTriggerId, triggerData)
      setSavedMessage('Disparador de IA actualizado con éxito.')
    } else {
      createAiTrigger(triggerData)
      setSavedMessage('Disparador de IA registrado con éxito.')
    }

    setIsTriggerModalOpen(false)
    setTimeout(() => setSavedMessage(''), 3000)
  }

  const handleAddCufParam = (cufKey: string) => {
    if (!selectedCufs.some(f => f.key === cufKey)) {
      setSelectedCufs([...selectedCufs, { key: cufKey, question: '' }])
    }
    setShowAddCufSelect(false)
  }

  const handleRemoveCufParam = (cufKey: string) => {
    setSelectedCufs(selectedCufs.filter(f => f.key !== cufKey))
  }

  const handleUpdateCufQuestion = (cufKey: string, question: string) => {
    setSelectedCufs(selectedCufs.map(f => f.key === cufKey ? { ...f, question } : f))
  }

  const handleToggleCufAiSearch = (cufKey: string) => {
    setSelectedCufs(selectedCufs.map(f => f.key === cufKey ? { ...f, aiSearch: !f.aiSearch } : f))
  }

  const handleUpdateCufValidation = (cufKey: string, validation: string) => {
    setSelectedCufs(selectedCufs.map(f => f.key === cufKey ? { ...f, validation: validation as AITriggerCufField['validation'] } : f))
  }

  const getTempDesc = (temp: number) => {
    if (temp <= 0.2) return 'Muy Preciso & Factual (Soporte)'
    if (temp <= 0.5) return 'Balanceado & Profesional (Predeterminado)'
    if (temp <= 0.8) return 'Creativo & Conversacional (Ventas)'
    return 'Altamente Creativo & Variado (Brainstorming)'
  }

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800 select-none">
      <Sidebar />
      <Header />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-4 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)] relative z-10">

        <div className="absolute top-0 right-1/4 w-[500px] h-[300px] bg-indigo-50/25 rounded-full blur-[120px] pointer-events-none" />

        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight bg-gradient-to-r text-gray-900 flex items-center gap-3">
              <Brain className="text-indigo-650 animate-pulse-subtle" size={28} />
              Centro de IA
            </h1>
            <p className="text-gray-455 text-xs mt-1.5 font-semibold">
              Administra los agentes inteligentes de tu bot, automatizaciones de palabras clave y herramientas de entrenamiento cognitivo.
            </p>
          </div>
          {savedMessage && (
            <div className="bg-emerald-50 border border-emerald-100 text-emerald-600 px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-emerald-500/5 animate-scale-in">
              <CheckCircle2 size={13} />
              {savedMessage}
            </div>
          )}
        </div>

        <div className="flex items-center border-b border-gray-150 mb-6 gap-6">
          <button
            type="button"
            onClick={() => { setActiveTab('agentes'); setEditingAgentId(null); }}
            className={`pb-3 text-xs font-bold transition-all relative ${
              activeTab === 'agentes' ? 'text-[#1877F2]' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Agentes de IA
            {activeTab === 'agentes' && <div className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-[#1877F2]" />}
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('herramientas'); setEditingAgentId(null); }}
            className={`pb-3 text-xs font-bold transition-all relative ${
              activeTab === 'herramientas' ? 'text-[#1877F2]' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Herramientas de IA
            {activeTab === 'herramientas' && <div className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-[#1877F2]" />}
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('palabras'); setEditingAgentId(null); }}
            className={`pb-3 text-xs font-bold transition-all relative ${
              activeTab === 'palabras' ? 'text-[#1877F2]' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Palabras Clave
            {activeTab === 'palabras' && <div className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-[#1877F2]" />}
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('disparadores'); setEditingAgentId(null); }}
            className={`pb-3 text-xs font-bold transition-all relative ${
              activeTab === 'disparadores' ? 'text-[#1877F2]' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Disparador de IA
            {activeTab === 'disparadores' && <div className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-[#1877F2]" />}
          </button>
        </div>

        {activeTab === 'agentes' && (
          <div className="space-y-6">
            {!editingAgentId ? (
              <div className="bg-white border border-gray-150 rounded-3xl p-8 shadow-xl">
                <div className="flex items-center justify-between gap-4 mb-6 bg-indigo-50/60 border border-indigo-100 rounded-2xl px-5 py-4">
                  <div className="flex items-start gap-3">
                    <Zap size={16} className="text-indigo-650 mt-0.5 shrink-0" />
                    <div>
                      <p className="text-xs font-bold text-gray-800">Enrutamiento automático entre agentes</p>
                      <p className="text-[11px] text-gray-500 leading-relaxed mt-0.5 max-w-xl">
                        Con 2 o más agentes configurados (cada uno con su "Especialidad"), la IA elige sola a cuál canalizar cada conversación en TODAS las acciones "Respuesta con IA" del bot. Para activarlo solo en un paso específico del flujo, deja este switch apagado y usa el switch propio de ese nodo en el constructor.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleAiTool('agentsAutoRouting', !aiToolsSettings.agentsAutoRouting)}
                    className={`shrink-0 relative w-11 h-6 rounded-full transition-colors ${aiToolsSettings.agentsAutoRouting ? 'bg-indigo-600' : 'bg-gray-300'}`}
                  >
                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${aiToolsSettings.agentsAutoRouting ? 'translate-x-5' : ''}`} />
                  </button>
                </div>

                <div className="flex justify-end mb-6">
                  <button
                    type="button"
                    onClick={() => setShowAddAgentModal(true)}
                    className="bg-[#FFD400] hover:bg-[#e6be00] text-gray-900 px-5 py-2.5 rounded-xl text-xs font-extrabold shadow-md active:scale-95 transition-all"
                  >
                    Añadir Nuevo
                  </button>
                </div>

                <div className="border border-gray-150 rounded-2xl overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-150">
                        <th className="py-4 px-6 text-[10px] uppercase font-bold text-gray-500 tracking-wider w-1/3">Nombre</th>
                        <th className="py-4 px-6 text-[10px] uppercase font-bold text-gray-500 tracking-wider w-1/3">Especialidad</th>
                        <th className="py-4 px-6 text-[10px] uppercase font-bold text-gray-500 tracking-wider">Modificado</th>
                        <th className="py-4 px-6 text-[10px] uppercase font-bold text-gray-500 tracking-wider w-16"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {agents.map((agent) => (
                        <tr key={agent.id} className="hover:bg-gray-50/50 transition-colors">
                          <td className="py-4 px-6">
                            <div className="flex items-center gap-3">
                              <span
                                onClick={() => handleEditAgent(agent)}
                                className="text-xs font-bold text-gray-700 hover:text-indigo-650 cursor-pointer"
                              >
                                {agent.name}
                              </span>
                              {agent.isDefault && (
                                <div className="flex items-center gap-1.5 bg-indigo-50 border border-indigo-100 text-indigo-650 text-[9.5px] font-extrabold px-2.5 py-0.5 rounded-lg shadow-sm">
                                  <Cpu size={10} />
                                  <span>Agente Predeterminado</span>
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="py-4 px-6 text-[11px] text-gray-500 font-medium max-w-xs truncate" title={agent.specialty}>
                            {agent.specialty || '—'}
                          </td>
                          <td className="py-4 px-6 text-xs text-gray-450 font-semibold">
                            {agent.modified}
                          </td>
                          <td className="py-4 px-6 text-right relative">
                            <button
                              type="button"
                              onClick={() => setOpenAgentMenuId(openAgentMenuId === agent.id ? null : agent.id)}
                              className="text-gray-400 hover:text-gray-600 transition-colors p-1"
                            >
                              <MoreVertical size={16} />
                            </button>
                            {openAgentMenuId === agent.id && (
                              <div className="absolute right-6 mt-1 w-36 bg-white border border-gray-150 rounded-xl shadow-lg z-20 py-1 font-semibold text-[11px] text-gray-650">
                                <button
                                  type="button"
                                  onClick={() => handleEditAgent(agent)}
                                  className="w-full text-left px-4 py-2 hover:bg-gray-50 hover:text-indigo-605 transition-colors"
                                >
                                  Editar Agente
                                </button>
                                {!agent.isDefault && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteAgent(agent.id)}
                                    className="w-full text-left px-4 py-2 hover:bg-red-50 text-red-500 transition-colors"
                                  >
                                    Eliminar
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (

              <div className="space-y-6 animate-scale-in">
                <button
                  type="button"
                  onClick={() => setEditingAgentId(null)}
                  className="flex items-center gap-2 border border-gray-150 hover:border-gray-200 bg-white hover:bg-gray-50 text-gray-700 px-4 py-2 rounded-xl text-xs font-bold shadow-sm transition-all"
                >
                  <ArrowLeft size={14} />
                  Volver al Listado de Agentes
                </button>

                <form onSubmit={handleSaveAgent} className="grid grid-cols-1 lg:grid-cols-3 gap-8">

                  <div className="lg:col-span-2 space-y-6">
                    <div className="bg-white border border-gray-150 p-8 rounded-3xl space-y-5 shadow-xl">
                      <div className="flex items-center justify-between border-b border-gray-150 pb-4">
                        <div className="flex items-center gap-3">
                          <Brain size={18} className="text-indigo-650" />
                          <h2 className="text-sm font-bold text-gray-900 uppercase tracking-wide">Instrucciones del Agente</h2>
                        </div>
                        <input
                          type="text"
                          value={agentName}
                          onChange={(e) => setAgentName(e.target.value)}
                          placeholder="Nombre del Agente"
                          className="bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-1.5 text-xs text-gray-850 focus:outline-none font-bold"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider block mb-2 flex items-center gap-1">
                          Especialidad (para el enrutamiento automático)
                          <span className="normal-case font-medium text-gray-400" title="Describe en qué tema se especializa este agente, para que el sistema decida cuándo canalizar la conversación aquí — ej. 'Casas: venta y renta de casas, cotizaciones y visitas'. Déjalo vacío si este es el agente predeterminado (atiende todo lo que no calce con ningún especialista).">
                            <HelpCircle size={12} />
                          </span>
                        </label>
                        <input
                          type="text"
                          value={agentSpecialty}
                          onChange={(e) => setAgentSpecialty(e.target.value)}
                          placeholder="ej. Casas: venta y renta de casas, cotizaciones y visitas"
                          className="w-full bg-gray-55 border border-gray-150 rounded-xl px-4 py-3 text-xs text-gray-805 placeholder:text-gray-400 focus:outline-none focus:border-indigo-500/80 transition-all font-semibold"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider block mb-2">Comportamiento & Rol cognitivo del Agente</label>
                        <textarea
                          value={aiSystemPrompt}
                          onChange={(e) => setAiSystemPrompt(e.target.value)}
                          rows={6}
                          className="w-full bg-gray-55 border border-gray-150 rounded-2xl p-4 text-xs text-gray-805 placeholder:text-gray-400 leading-relaxed focus:outline-none focus:border-indigo-500/80 transition-all font-sans resize-none font-semibold"
                          placeholder="Instrucciones para el comportamiento del agente..."
                        />
                      </div>
                    </div>

                    <div className="bg-white border border-gray-150 p-8 rounded-3xl space-y-5 shadow-xl">
                      <div className="flex items-center gap-3 border-b border-gray-150 pb-4">
                        <FileText size={18} className="text-purple-650" />
                        <h2 className="text-sm font-bold text-gray-900 uppercase tracking-wide">Base de Conocimiento (Knowledge Base)</h2>
                      </div>

                      <div>
                        <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider block mb-2">Información del Negocio y Documentación FAQ</label>
                        <textarea
                          value={knowledgeBase}
                          onChange={(e) => setKnowledgeBase(e.target.value)}
                          rows={8}
                          className="w-full bg-gray-55 border border-gray-150 rounded-2xl p-4 text-xs text-gray-805 placeholder:text-gray-400 leading-relaxed focus:outline-none focus:border-indigo-500/80 transition-all font-sans resize-none font-semibold"
                          placeholder="Pega la información que usará el agente para responder preguntas..."
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-6">
                    <div className="bg-white border border-gray-150 p-8 rounded-3xl space-y-6 shadow-xl">
                      <div className="flex items-center gap-3 border-b border-gray-150 pb-4">
                        <Settings2 size={18} className="text-emerald-600" />
                        <h2 className="text-sm font-bold text-gray-900 uppercase tracking-wide">Parámetros del Modelo</h2>
                      </div>

                      <div>
                        <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider block mb-2">Modelo LLM Principal</label>
                        {hasAnyAiProvider ? (
                          <div className="flex gap-2">
                            <div className="bg-white border border-gray-150 px-4 py-3 rounded-xl flex-1">
                              <select
                                value={aiProvider}
                                onChange={(e) => {
                                  const p = getProvider(e.target.value)
                                  setAiProvider(e.target.value)
                                  if (p) setAiModel(p.defaultModel)
                                }}
                                className="bg-transparent text-xs text-gray-750 focus:outline-none w-full cursor-pointer font-bold"
                              >
                                {availableAiProviders.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                              </select>
                            </div>
                            <div className="bg-white border border-gray-150 px-4 py-3 rounded-xl flex-1">
                              <select
                                value={aiModel}
                                onChange={(e) => setAiModel(e.target.value)}
                                className="bg-transparent text-xs text-gray-750 focus:outline-none w-full cursor-pointer font-bold"
                              >
                                {(availableAiProviders.find(p => p.id === aiProvider)?.models || []).map(m => (
                                  <option key={m.id} value={m.id}>{m.label}</option>
                                ))}
                              </select>
                            </div>
                          </div>
                        ) : (
                          <p className="text-[11px] text-amber-600 font-semibold bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">
                            No hay ninguna cuenta de IA conectada — ve a Ajustes → Integraciones para conectar OpenAI, Claude, Gemini o DeepSeek antes de que este agente pueda responder.
                          </p>
                        )}
                      </div>

                      <div>
                        <div className="flex justify-between items-center mb-2">
                          <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider flex items-center gap-1">
                            Temperatura LLM: {aiTemperature}
                          </label>
                        </div>
                        <input
                          type="range"
                          min="0.0"
                          max="1.0"
                          step="0.1"
                          value={aiTemperature}
                          onChange={(e) => setAiTemperature(Number(e.target.value))}
                          className="w-full accent-indigo-500 bg-gray-200 h-1.5 rounded-lg appearance-none cursor-pointer mb-2"
                        />
                        <span className="text-[9.5px] font-bold text-indigo-650 uppercase tracking-wider block">
                          {getTempDesc(aiTemperature)}
                        </span>
                      </div>
                    </div>

                    <div className="bg-white border border-gray-150 p-6 rounded-3xl space-y-4 shadow-xl flex flex-col justify-between">
                      <div className="space-y-3 text-left">
                        <h3 className="text-xs font-bold text-gray-650 uppercase tracking-wider flex items-center gap-1.5">
                          <HelpCircle size={14} className="text-indigo-650" />
                          ¿Cómo funciona este Agente?
                        </h3>
                        <p className="text-[11px] text-gray-500 leading-relaxed font-semibold">
                          Este agente procesará interacciones cognitivas y responderá utilizando el prompt asignado y la base de conocimiento estructurada.
                        </p>
                      </div>

                      <button
                        type="submit"
                        className="w-full mt-4 flex items-center justify-center gap-2 bg-[#FFD400] hover:bg-[#e6be00] text-gray-900 px-6 py-3.5 rounded-xl text-xs font-extrabold shadow-lg shadow-yellow-500/10 transition-all duration-150"
                      >
                        <Save size={14} />
                        Guardar Configuración Agente
                      </button>
                    </div>
                  </div>

                </form>
              </div>
            )}
          </div>
        )}

        {activeTab === 'herramientas' && (
          <div className="bg-white border border-gray-150 rounded-3xl p-8 shadow-xl">
            <h3 className="text-xs font-extrabold text-gray-400 uppercase tracking-wider mb-6 font-semibold text-left">Herramientas Cognitivas Disponibles</h3>

            {!hasAnyAiProvider && (
              <div className="flex items-start gap-3 bg-amber-50 border border-amber-150 rounded-2xl p-4 mb-6 text-left">
                <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="text-xs font-bold text-amber-800">No se pueden usar sin una cuenta de IA conectada</p>
                  <p className="text-[10.5px] text-amber-700 mt-0.5 leading-relaxed">Estas herramientas hacen llamadas reales a un modelo de IA para analizar cada mensaje. Conecta OpenAI, Claude, Gemini o DeepSeek en Ajustes para activarlas.</p>
                </div>
                <button
                  type="button"
                  onClick={() => router.push('/settings')}
                  className="shrink-0 bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold px-3 py-1.5 rounded-lg transition-colors"
                >
                  Ir a Ajustes
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {[
                { key: 'leadClassifier', name: 'Lead Classifier', desc: 'Clasifica de manera automática los leads en base a sus mensajes de chat.', icon: Sparkles, color: 'text-indigo-600 bg-indigo-50 border-indigo-100' },
                { key: 'sentimentAnalyzer', name: 'Sentiment Analyzer', desc: 'Detecta emociones (feliz, enojado, neutral) para priorizar atención humana.', icon: Brain, color: 'text-purple-650 bg-purple-50 border-purple-100' },
                { key: 'dataExtractor', name: 'Data Extractor', desc: 'Extrae correos, teléfonos y nombres de conversaciones de forma estructurada.', icon: FileText, color: 'text-emerald-600 bg-emerald-50 border-emerald-100' },
                { key: 'languageTranslator', name: 'Language Translator', desc: 'Traduce mensajes entrantes de clientes internacionales en tiempo real.', icon: Globe, color: 'text-pink-650 bg-pink-50 border-pink-100' },
                { key: 'objectionHandling', name: 'Manejo de Objeciones', desc: 'Detecta si el cliente puso una objeción (precio, confianza, tiempos, logística) y solo entonces le agrega tu guía a la respuesta — en el resto de los mensajes no se envía, para no pagarla de más.', icon: AlertTriangle, color: 'text-amber-600 bg-amber-50 border-amber-100' },
                { key: 'smartImages', name: 'Imágenes Inteligentes', desc: 'En el nodo "Respuesta con IA", la IA ve y toma en cuenta la última foto de la conversación — ya sea que la mande el cliente o el propio flujo (ej. un nodo "Enviar Mensaje" con imagen) — al generar su respuesta (requiere un modelo con soporte de visión, ej. GPT-4o).', icon: Eye, color: 'text-sky-600 bg-sky-50 border-sky-100' },
                { key: 'smartCalendar', name: 'Calendario Inteligente', desc: 'En el nodo "Respuesta con IA", la IA puede ofrecer, verificar disponibilidad real y agendar citas de los "Tipos de Evento" marcados como IA en Herramientas → Gestor de Reservas — todo dentro de la conversación, sin botones ni enlaces.', icon: CalendarClock, color: 'text-emerald-600 bg-emerald-50 border-emerald-100' },
                { key: 'imageProposalsSearch', name: 'Propuestas Visuales: Buscar en Internet', desc: 'En el nodo "Respuesta con IA", la IA busca imágenes reales en internet (opcionalmente limitado a un sitio, configurable abajo) y se las manda al cliente como propuesta. Requiere la API key de Serper en Ajustes → Integraciones.', icon: Search, color: 'text-rose-600 bg-rose-50 border-rose-100' },
                { key: 'imageProposalsGenerate', name: 'Propuestas Visuales: Generar con IA', desc: 'En el nodo "Respuesta con IA", la IA genera una imagen original (no es una foto real) a partir de una descripción y se la manda al cliente como propuesta. Requiere una cuenta de OpenAI conectada en Ajustes.', icon: Wand2, color: 'text-violet-600 bg-violet-50 border-violet-100' },
                { key: 'depositGuardrail', name: 'Guardarraíl de Anticipo', desc: 'Bloquea (y le pide a la IA que se autocorrija) cualquier mensaje que pida el anticipo/adelanto o "reservar tu fecha" sin haber dado antes un precio real en la conversación. Pensado para negocios que cotizan por evento — si tu negocio cobra un precio fijo o "reservar" solo significa agendar una cita, déjalo apagado.', icon: ShieldAlert, color: 'text-red-600 bg-red-50 border-red-100' },
                { key: 'forbiddenTopicsGuardrail', name: 'Guardarraíl de Temas Prohibidos', desc: 'Detecta (por palabra, no por IA) si el bot va a mencionar u ofrecer algo que el cliente nunca pidió, y le pide a la IA que se autocorrija sin esa parte. Útil cuando una regla del prompt tipo "nunca ofrezcas X por tu cuenta" no se respeta de forma consistente. Escribe las palabras separadas por coma abajo.', icon: ShieldAlert, color: 'text-orange-600 bg-orange-50 border-orange-100' },
                { key: 'followUp', name: 'Seguimiento', desc: 'Si el cliente deja la conversación sin contestar tras un mensaje real del bot, la IA le manda un mensaje de seguimiento propio — basado en el contexto real de esa conversación, no un texto fijo — después de la demora que configures. Puede insistir varias veces con demoras crecientes; se cancela en cuanto el cliente responde.', icon: Clock, color: 'text-blue-600 bg-blue-50 border-blue-100' },
                { key: 'notifyAdmin', name: 'Notificar Administrador', desc: 'En el nodo "Respuesta con IA", la IA decide POR SU CUENTA cuándo avisarle a un administrador durante la conversación — según la descripción que definas abajo — sin transferirle toda la conversación ni interrumpir su respuesta al cliente. El mensaje que le llega al administrador y a quién le llega son fijos, los defines tú abajo.', icon: Bell, color: 'text-orange-600 bg-orange-50 border-orange-100' },
                { key: 'economicReplies', name: 'Respuestas Económicas', desc: 'Antes de contestar, un modelo económico revisa el mensaje del cliente: si es simple (saludo, gracias, "ok", despedida, horario, dirección, ubicación), la respuesta la escribe el modelo económico que elijas abajo — con el mismo prompt, historial y herramientas. Cotizaciones, precios, fechas, apartados, pagos, fotos y cualquier duda siguen con el modelo principal. El modelo económico debe ser del mismo proveedor que el de "Respuesta con IA" (ej. Claude Haiku si el bot usa Claude Sonnet).', icon: Sparkles, color: 'text-lime-700 bg-lime-50 border-lime-100' },
                { key: 'claudeLongCache', name: 'Caché de 1 hora (Claude)', desc: 'Claude guarda el prompt del bot en caché 1 hora en vez de 5 minutos. En horas de poco tráfico (una respuesta cada 6–10 minutos) el caché corto caducaba y el prompt completo se volvía a pagar en cada respuesta. Conviene si el bot contesta al menos unos cuantos mensajes por hora; en un bot con muy poco tráfico saldría más caro.', icon: Clock, color: 'text-teal-700 bg-teal-50 border-teal-100' },
                { key: 'autoAssignOnReply', name: 'Asignar al contestar', desc: 'Cuando un asesor le contesta a un cliente desde el Inbox, la conversación se le asigna automáticamente a él. Si ya tenía otro asesor asignado, quien contesta se suma a los asignados (puede haber varios) — nunca se la quita a nadie. Deja una nota interna con quién se asignó.', icon: UserCheck, color: 'text-emerald-600 bg-emerald-50 border-emerald-100' },
                { key: 'dateAnnouncements', name: 'Anuncios por Día', desc: 'Configura una fecha concreta con una indicación — cuando el cliente la mencione (directa o indirectamente, ej. "el próximo jueves" si cae en esa fecha), esa indicación se le agrega al bot para que la use al responder en ese momento. Útil para promociones, fechas ya agotadas, avisos especiales de un día en particular, etc.', icon: Megaphone, color: 'text-fuchsia-600 bg-fuchsia-50 border-fuchsia-100' }

              ].map((tool) => {
                const Icon = tool.icon
                const isOn = !!aiToolsSettings[tool.key]
                const isSentiment = tool.key === 'sentimentAnalyzer'

                const hasOwnModelPicker = ['leadClassifier', 'sentimentAnalyzer', 'dataExtractor', 'languageTranslator', 'objectionHandling', 'followUp', 'economicReplies'].includes(tool.key)
                const isObjectionHandling = tool.key === 'objectionHandling'
                const isImageProposalsSearch = tool.key === 'imageProposalsSearch'
                const isImageProposalsGenerate = tool.key === 'imageProposalsGenerate'
                const isFollowUp = tool.key === 'followUp'
                const isNotifyAdmin = tool.key === 'notifyAdmin'
                const isDateAnnouncements = tool.key === 'dateAnnouncements'
                const isForbiddenTopicsGuardrail = tool.key === 'forbiddenTopicsGuardrail'

                const toolEnabled = isImageProposalsSearch ? hasSerperConfigured
                  : isImageProposalsGenerate ? hasOpenaiConfigured
                  : tool.key === 'depositGuardrail' ? true
                  : tool.key === 'autoAssignOnReply' ? true
                  : tool.key === 'forbiddenTopicsGuardrail' ? true
                  : hasAnyAiProvider
                return (
                  <div key={tool.key} className={`bg-white border border-gray-150 p-5 rounded-2xl shadow-sm hover:border-gray-200 transition-all ${!toolEnabled ? 'opacity-60' : ''} ${(isSentiment && showSentimentEditor) || (isObjectionHandling && showObjectionEditor) || (isFollowUp && showFollowUpEditor) ? 'md:col-span-2' : ''}`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 ${tool.color}`}>
                          <Icon size={18} />
                        </div>
                        <div className="text-left">
                          <h4 className="text-xs font-bold text-gray-900">{tool.name}</h4>
                          <p className="text-[10px] text-gray-455 leading-relaxed font-semibold mt-0.5 max-w-sm">{tool.desc}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 ml-4">
                        {isSentiment && (
                          <button
                            type="button"
                            onClick={() => setShowSentimentEditor(v => !v)}
                            className="text-[10px] font-bold text-purple-650 hover:text-purple-800 transition-colors"
                          >
                            {showSentimentEditor ? 'Ocultar' : 'Configurar categorías'}
                          </button>
                        )}
                        {isObjectionHandling && (
                          <button
                            type="button"
                            onClick={() => setShowObjectionEditor(v => !v)}
                            className="text-[10px] font-bold text-amber-700 hover:text-amber-900 transition-colors"
                          >
                            {showObjectionEditor ? 'Ocultar' : 'Configurar guía'}
                          </button>
                        )}
                        {isFollowUp && (
                          <button
                            type="button"
                            onClick={() => setShowFollowUpEditor(v => !v)}
                            className="text-[10px] font-bold text-blue-650 hover:text-blue-800 transition-colors"
                          >
                            {showFollowUpEditor ? 'Ocultar' : 'Configurar pasos'}
                          </button>
                        )}
                        <label className={`relative inline-flex items-center ${toolEnabled ? 'cursor-pointer' : 'cursor-not-allowed'}`} title={toolEnabled ? undefined : isImageProposalsSearch ? 'Configura la API key de Serper en Ajustes → Integraciones para activar esta herramienta' : isImageProposalsGenerate ? 'Conecta una cuenta de OpenAI en Ajustes para activar esta herramienta' : 'Conecta una cuenta de IA en Ajustes para activar esta herramienta'}>
                          <input
                            type="checkbox"
                            checked={isOn}
                            disabled={!toolEnabled}
                            onChange={(e) => toggleAiTool(tool.key, e.target.checked)}
                            className="sr-only peer"
                          />
                          <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#FFD400] peer-disabled:cursor-not-allowed"></div>
                        </label>
                      </div>
                    </div>

                    {hasOwnModelPicker && toolEnabled && renderToolModelPicker(tool.key)}

                    {isForbiddenTopicsGuardrail && isOn && (
                      <div className="mt-4 pt-4 border-t border-gray-100 space-y-2">
                        <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Palabras prohibidas (separadas por coma)</label>
                        <textarea
                          value={String(aiToolsSettings.forbiddenTopicsKeywords || '')}
                          onChange={(e) => toggleAiTool('forbiddenTopicsKeywords', e.target.value)}
                          rows={2}
                          placeholder='ej. "charola, guantes"'
                          className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-[11px] text-gray-800 focus:outline-none resize-y"
                        />
                        <p className="text-[9.5px] text-gray-400 leading-relaxed">
                          Si el bot menciona/pregunta por cualquiera de estas palabras y el cliente nunca la mencionó primero en la conversación, se le pide a la IA que reescriba el mensaje sin esa parte.
                        </p>
                      </div>
                    )}

                    {isImageProposalsSearch && toolEnabled && (
                      <div className="mt-4 pt-4 border-t border-gray-100 space-y-3">
                        <div>
                          <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Limitar la búsqueda a un sitio (opcional)</label>
                          <input
                            type="text"
                            value={String(aiToolsSettings.imageProposalsSiteFilter || '')}
                            onChange={(e) => toggleAiTool('imageProposalsSiteFilter', e.target.value)}
                            placeholder="ej. pinterest.com — vacío busca en todo internet"
                            className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-[11px] text-gray-800 font-mono focus:outline-none mt-1"
                          />
                        </div>
                        <div>
                          <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Prompt personalizado (opcional)</label>
                          <textarea
                            value={String(aiToolsSettings.imageProposalsCustomPrompt || '')}
                            onChange={(e) => toggleAiTool('imageProposalsCustomPrompt', e.target.value)}
                            rows={3}
                            placeholder={'Instrucciones para la IA sobre cuándo y qué buscar — ej. "Solo busca imágenes si el cliente pide ver decoraciones. Prioriza estilos elegantes y minimalistas."'}
                            className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-[11px] text-gray-800 focus:outline-none mt-1 resize-y"
                          />
                        </div>

                        <div className="bg-rose-50/60 border border-rose-150 rounded-xl p-3 space-y-2">
                          <p className="text-[10px] font-bold text-gray-700 uppercase tracking-wider">Probar antes de activar</p>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={imageSearchTestQuery}
                              onChange={(e) => setImageSearchTestQuery(e.target.value)}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleTestImageSearch() } }}
                              placeholder="ej. decoracion salon boda rosa y dorado"
                              className="flex-1 bg-white border border-gray-200 rounded-lg px-3 py-2 text-[11px] text-gray-800 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={handleTestImageSearch}
                              disabled={imageSearchTestLoading || !imageSearchTestQuery.trim()}
                              className="bg-white hover:bg-gray-50 text-gray-700 font-bold text-[10px] uppercase tracking-wider px-3 py-2 rounded-lg border border-gray-300 shadow-sm transition-all disabled:opacity-50 shrink-0"
                            >
                              {imageSearchTestLoading ? 'Buscando…' : 'Buscar'}
                            </button>
                          </div>
                          {imageSearchTestError && (
                            <p className="text-[10px] font-semibold text-red-500">{imageSearchTestError}</p>
                          )}
                          {imageSearchTestResults && (
                            imageSearchTestResults.length === 0 ? (
                              <p className="text-[10px] text-gray-455">Sin resultados para esa búsqueda.</p>
                            ) : (
                              <div className="grid grid-cols-5 gap-2">
                                {imageSearchTestResults.map((r, i) => (
                                  <a key={i} href={r.url} target="_blank" rel="noopener noreferrer" title={`${r.titulo} — ${r.fuente}`} className="block">
                                    <img src={r.url} alt={r.titulo} className="w-full aspect-square object-cover rounded-lg border border-gray-200" />
                                  </a>
                                ))}
                              </div>
                            )
                          )}
                        </div>
                      </div>
                    )}

                    {isImageProposalsGenerate && toolEnabled && (
                      <div className="mt-4 pt-4 border-t border-gray-100 space-y-3">
                        <div>
                          <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Modelo de imagen de OpenAI</label>
                          <select
                            value={String(aiToolsSettings.imageProposalsGenerateModel || 'gpt-image-1')}
                            onChange={(e) => toggleAiTool('imageProposalsGenerateModel', e.target.value)}
                            className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-[11px] text-gray-800 focus:outline-none mt-1"
                          >
                            {IMAGE_PROPOSAL_MODELS.map(m => (
                              <option key={m.id} value={m.id}>{m.label}</option>
                            ))}
                          </select>
                          <p className="text-[9.5px] text-gray-400 leading-relaxed mt-1">
                            {IMAGE_PROPOSAL_MODELS.find(m => m.id === String(aiToolsSettings.imageProposalsGenerateModel || 'gpt-image-1'))?.note}
                          </p>
                          {String(aiToolsSettings.imageProposalsGenerateModel || 'gpt-image-1') === 'dall-e-3' &&
                            (aiToolsSettings.imageProposalsModifyUserImage || aiToolsSettings.imageProposalsUseMediaReference || aiToolsSettings.imageProposalsModifyLastSent) && (
                            <p className="text-[9.5px] text-amber-700 leading-relaxed mt-1 font-semibold">
                              DALL·E 3 no puede editar fotos: “Modificar la imagen del usuario”, “Referencia de Medios” y “Modificar la última propuesta” usarán GPT Image 1 automáticamente.
                            </p>
                          )}
                        </div>
                        <div>
                          <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Prompt personalizado (opcional)</label>
                          <textarea
                            value={String(aiToolsSettings.imageProposalsGenerateCustomPrompt || '')}
                            onChange={(e) => toggleAiTool('imageProposalsGenerateCustomPrompt', e.target.value)}
                            rows={3}
                            placeholder={'Instrucciones para la IA sobre cuándo y cómo generar/editar imágenes — ej. "No muestres imágenes con marca de agua. Solo genera con globos."'}
                            className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-[11px] text-gray-800 focus:outline-none mt-1 resize-y"
                          />
                        </div>

                        <label className="flex items-center gap-2 text-[10.5px] text-gray-700 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={!!aiToolsSettings.imageProposalsModifyUserImage}
                            onChange={(e) => toggleAiTool('imageProposalsModifyUserImage', e.target.checked)}
                            className="rounded border-gray-300 text-violet-600 focus:ring-violet-500"
                          />
                          Modificar la imagen del usuario (edita la última foto real que mandó el cliente — no se puede probar aquí, pruébalo en el Simulador con una foto real)
                        </label>
                        <label className="flex items-center gap-2 text-[10.5px] text-gray-700 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={!!aiToolsSettings.imageProposalsUseMediaReference}
                            onChange={(e) => toggleAiTool('imageProposalsUseMediaReference', e.target.checked)}
                            className="rounded border-gray-300 text-violet-600 focus:ring-violet-500"
                          />
                          Tomar como referencia imágenes de Medios
                        </label>
                        <label className="flex items-center gap-2 text-[10.5px] text-gray-700 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={!!aiToolsSettings.imageProposalsModifyLastSent}
                            onChange={(e) => toggleAiTool('imageProposalsModifyLastSent', e.target.checked)}
                            className="rounded border-gray-300 text-violet-600 focus:ring-violet-500"
                          />
                          Modificar la última propuesta que mandó el bot (edita la última imagen que TÚ le mandaste al cliente — de una búsqueda o generación anterior — cuando pida un cambio como "así pero en otro color" sobre algo que ya le mostraste)
                        </label>
                        <label className="flex items-center gap-2 text-[10.5px] text-gray-700 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={!!aiToolsSettings.imageProposalsWebSendDirect}
                            onChange={(e) => toggleAiTool('imageProposalsWebSendDirect', e.target.checked)}
                            className="rounded border-gray-300 text-violet-600 focus:ring-violet-500"
                          />
                          Mandar directo al cliente las imágenes encontradas en internet (sin esto, quedan como borrador en la pestaña Propuesta Visual para que un asesor las revise)
                        </label>

                        <div className="bg-violet-50/60 border border-violet-150 rounded-xl p-3 space-y-2">
                          <p className="text-[10px] font-bold text-gray-700 uppercase tracking-wider">Probar antes de activar</p>
                          <p className="text-[10px] text-gray-455">
                            {aiToolsSettings.imageProposalsUseMediaReference
                              ? 'Con "Tomar como referencia imágenes de Medios" marcado, busca en Medios una imagen que coincida y genera a partir de ella.'
                              : 'Genera desde cero, a partir solo de la descripción (texto puro).'}
                          </p>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={imageGenerateTestDescription}
                              onChange={(e) => setImageGenerateTestDescription(e.target.value)}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleTestImageGenerate() } }}
                              placeholder={aiToolsSettings.imageProposalsUseMediaReference ? 'ej. aro de globos (debe coincidir con el nombre/descripción en Medios)' : 'ej. arco de globos dorado y blanco para boda'}
                              className="flex-1 bg-white border border-gray-200 rounded-lg px-3 py-2 text-[11px] text-gray-800 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={handleTestImageGenerate}
                              disabled={imageGenerateTestLoading || !imageGenerateTestDescription.trim()}
                              className="bg-white hover:bg-gray-50 text-gray-700 font-bold text-[10px] uppercase tracking-wider px-3 py-2 rounded-lg border border-gray-300 shadow-sm transition-all disabled:opacity-50 shrink-0"
                            >
                              {imageGenerateTestLoading ? 'Generando…' : 'Generar'}
                            </button>
                          </div>
                          {imageGenerateTestError && (
                            <p className="text-[10px] font-semibold text-red-500">{imageGenerateTestError}</p>
                          )}
                          {imageGenerateTestResultUrl && (
                            <img src={imageGenerateTestResultUrl} alt="Imagen generada de prueba" className="w-40 aspect-square object-cover rounded-lg border border-gray-200" />
                          )}
                        </div>
                      </div>
                    )}

                    {isSentiment && showSentimentEditor && (
                      <div className="mt-4 pt-4 border-t border-gray-100 space-y-2.5">
                        <p className="text-[10px] text-gray-400 font-medium">
                          Cada categoría define el ícono que aparece en la Bandeja de Entrada y, opcionalmente, una etiqueta que se agrega automáticamente al contacto (ej. "Enojado" → "Prioridad Alta").
                        </p>
                        {sentimentOptions.map(opt => (
                          <div key={opt.id} className="flex items-center gap-2 bg-gray-50 border border-gray-150 rounded-xl p-2.5">
                            <input
                              type="text"
                              value={opt.icon}
                              onChange={(e) => updateSentimentOption(opt.id, { icon: e.target.value })}
                              maxLength={4}
                              className="w-10 shrink-0 text-center border border-gray-200 rounded-lg px-1 py-1.5 text-sm bg-white focus:outline-none focus:border-indigo-400"
                              title="Ícono (emoji)"
                            />
                            <input
                              type="text"
                              value={opt.label}
                              onChange={(e) => updateSentimentOption(opt.id, { label: e.target.value })}
                              placeholder="Nombre de la categoría"
                              className="flex-1 min-w-0 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-gray-800 bg-white focus:outline-none focus:border-indigo-400"
                            />
                            <input
                              type="text"
                              value={opt.alertTag || ''}
                              onChange={(e) => updateSentimentOption(opt.id, { alertTag: e.target.value || undefined })}
                              placeholder="Etiqueta automática (opcional)"
                              className="flex-1 min-w-0 border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] text-gray-600 bg-white focus:outline-none focus:border-indigo-400"
                            />
                            <button
                              type="button"
                              onClick={() => deleteSentimentOption(opt.id)}
                              className="shrink-0 text-gray-300 hover:text-red-500 p-1"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={addSentimentOption}
                          className="w-full flex items-center justify-center gap-1.5 border-2 border-dashed border-gray-200 hover:border-purple-300 rounded-xl py-2 text-[11px] text-gray-400 hover:text-purple-600 font-semibold transition-colors"
                        >
                          <Plus size={12} /> Agregar categoría
                        </button>
                      </div>
                    )}

                    {isObjectionHandling && showObjectionEditor && (
                      <div className="mt-4 pt-4 border-t border-gray-100 space-y-2">
                        <p className="text-[10px] text-gray-400 font-medium">
                          Este texto se agrega al prompt de "Respuesta con IA" únicamente en el turno donde se detecta una objeción — no en cada mensaje. Escribe aquí lo que antes tenías fijo en el prompt (ej. cómo reencuadrar el precio, qué garantías mencionar, alternativas si el cliente sigue dudando).
                        </p>
                        <textarea
                          value={objectionHandlingGuide}
                          onChange={(e) => updateObjectionHandlingGuide(e.target.value)}
                          rows={10}
                          placeholder={'Ej.\n1. Detecta y etiqueta la objeción: precio, confianza, tiempos, logística, competencia.\n2. Empatiza en una línea.\n3. Reencuadra con 1-2 beneficios conectados al dolor.\n4. Prueba social o garantía.\n5. Si el precio sigue siendo objeción, ofrece una alternativa (paquete inferior, quitar extras).'}
                          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-[11px] text-gray-700 bg-white focus:outline-none focus:border-amber-400 font-sans resize-y"
                        />
                        {!objectionHandlingGuide.trim() && (
                          <p className="text-[10px] text-amber-700 font-semibold">Sin guía configurada, esta herramienta no hace nada aunque esté activada.</p>
                        )}
                      </div>
                    )}

                    {isFollowUp && showFollowUpEditor && (
                      <div className="mt-4 pt-4 border-t border-gray-100 space-y-3">
                        <p className="text-[10px] text-gray-400 font-medium">
                          Cada paso define cuánto esperar sin respuesta del cliente antes de insistir de nuevo — el mensaje lo escribe la IA en el momento según el contexto real de cada conversación, no hay texto que llenar aquí. Sin pasos, esta herramienta no hace nada aunque esté activada. Cada paso admite además un prompt especial opcional: si lo dejas vacío el paso siempre manda algo; si escribes una condición, ese paso SOLO se manda cuando se cumple — si no aplica, no se manda nada.
                        </p>
                        <div className="flex items-center gap-2 bg-gray-50 border border-gray-150 rounded-xl p-2.5">
                          <select
                            value={newFollowUpDelay}
                            onChange={(e) => setNewFollowUpDelay(e.target.value)}
                            className="flex-1 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none cursor-pointer"
                          >
                            <option value="después de 1 hora">1 hora sin responder</option>
                            <option value="después de 23 horas">23 horas sin responder (antes de que cierre la ventana de WhatsApp)</option>
                            <option value="después de 24 horas">24 horas sin responder</option>
                            <option value="después de 2 días">2 días sin responder</option>
                            <option value="después de 3 días">3 días sin responder</option>
                            <option value="después de 4 días">4 días sin responder</option>
                            <option value="después de 7 días">7 días sin responder</option>
                          </select>
                          <button
                            type="button"
                            onClick={addFollowUpStep}
                            className="shrink-0 flex items-center gap-1 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-lg px-3 py-1.5 text-[10px] transition-colors"
                          >
                            <Plus size={12} /> Añadir Paso
                          </button>
                        </div>
                        {followUpSteps.length === 0 && (
                          <p className="text-[10px] text-gray-400 italic text-center py-1">Sin pasos aún — añade al menos uno para poder activar el seguimiento.</p>
                        )}
                        {followUpSteps.map((step, i) => (
                          <div key={step.id} className="bg-gray-50 border border-gray-150 rounded-xl px-3 py-2 space-y-2">
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-[10px] font-bold text-gray-700">
                                Seguimiento {i + 1}: <span className="text-blue-650">{step.delay}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => deleteFollowUpStep(step.id)}
                                className="shrink-0 text-gray-300 hover:text-red-500 p-1"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                            <textarea
                              value={step.prompt || ''}
                              onChange={(e) => updateFollowUpStepPrompt(step.id, e.target.value)}
                              rows={2}
                              placeholder='Prompt especial (opcional) — ej. "Solo si el cliente preguntó precios y no confirmó". Vacío = siempre manda algo.'
                              className="w-full resize-none rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-[10px] text-gray-700 outline-none focus:border-blue-400"
                            />
                            <input
                              type="text"
                              defaultValue={step.template?.name || ''}
                              onBlur={(e) => { if ((step.template?.name || '') !== e.target.value.trim()) updateFollowUpStepTemplate(step.id, e.target.value) }}
                              placeholder="Plantilla de WhatsApp para este paso si ya pasaron 24 h (opcional — vacío usa la general)"
                              className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-[10px] text-gray-700 outline-none focus:border-blue-400"
                            />
                          </div>
                        ))}
                      </div>
                    )}

                    {isNotifyAdmin && toolEnabled && (
                      <div className="mt-4 pt-4 border-t border-gray-100 space-y-3">
                        <div className="flex items-center justify-between gap-3 bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2.5">
                          <div className="min-w-0">
                            <p className="text-[11px] font-bold text-gray-800">Notificar en cada mensaje nuevo</p>
                            <p className="text-[10px] text-gray-450 leading-relaxed mt-0.5">
                              En vez de que la IA decida (descripción de abajo), avisa siempre que un cliente escribe y la conversación NO está en manos del bot — cuando un humano es quien debe responder. No avisa mientras el bot contesta solo.
                            </p>
                          </div>
                          <label className="relative inline-flex items-center cursor-pointer shrink-0">
                            <input
                              type="checkbox"
                              checked={aiToolsSettings.notifyAdminOnEveryMessage === true}
                              onChange={(e) => toggleAiTool('notifyAdminOnEveryMessage', e.target.checked)}
                              className="sr-only peer"
                            />
                            <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                          </label>
                        </div>
                        {aiToolsSettings.notifyAdminOnEveryMessage === true
                          ? !(Array.isArray(aiToolsSettings.notifyAdminRecipients) && aiToolsSettings.notifyAdminRecipients.length > 0) && (
                            <p className="text-[10px] text-amber-700 font-semibold">Falta elegir a quién avisar — sin destinatarios, "cada mensaje nuevo" no manda nada.</p>
                          )
                          : null}

                        <div className="bg-[#f8f9fa] border border-gray-200 rounded-xl p-3 space-y-2.5">
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-[11px] font-bold text-gray-800">Avisar de conversaciones sin respuesta</p>
                              <p className="text-[10px] text-gray-450 leading-relaxed mt-0.5">
                                Avisa cuando una conversación en manos de un humano lleva más de cierto tiempo esperando respuesta — sin importar si el cliente vuelve a escribir o no. Corre por separado (no depende de que llegue un mensaje nuevo).
                              </p>
                            </div>
                            <label className="relative inline-flex items-center cursor-pointer shrink-0">
                              <input
                                type="checkbox"
                                checked={aiToolsSettings.notifyUnansweredEnabled === true}
                                onChange={(e) => toggleAiTool('notifyUnansweredEnabled', e.target.checked)}
                                className="sr-only peer"
                              />
                              <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                            </label>
                          </div>
                          {aiToolsSettings.notifyUnansweredEnabled === true && (
                            <>
                              <div>
                                <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Avisar después de (minutos)</label>
                                <input
                                  type="number"
                                  min={1}
                                  value={Number(aiToolsSettings.notifyUnansweredMinutes) > 0 ? aiToolsSettings.notifyUnansweredMinutes : 60}
                                  onChange={(e) => toggleAiTool('notifyUnansweredMinutes', parseInt(e.target.value, 10) || 60)}
                                  className="w-24 bg-white border border-gray-200 rounded-lg px-3 py-1.5 text-[11px] text-gray-800 focus:outline-none mt-1"
                                />
                              </div>
                              <div>
                                <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">¿A quién le llega?</label>
                                <div className="mt-1 flex flex-wrap gap-2">
                                  {(activeBot?.settings?.admins || []).length === 0 && (
                                    <p className="text-[10px] text-gray-400 italic">No hay administradores configurados todavía — agrégalos en Ajustes → Administradores.</p>
                                  )}
                                  {(activeBot?.settings?.admins || []).map((admin: any) => {
                                    const recipients: string[] = Array.isArray(aiToolsSettings.notifyUnansweredRecipients) ? aiToolsSettings.notifyUnansweredRecipients : []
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
                                            toggleAiTool('notifyUnansweredRecipients', next)
                                          }}
                                          className="rounded border-gray-300 text-orange-600 focus:ring-orange-500"
                                        />
                                        {admin.name}
                                      </label>
                                    )
                                  })}
                                </div>
                              </div>
                              {!(Array.isArray(aiToolsSettings.notifyUnansweredRecipients) && aiToolsSettings.notifyUnansweredRecipients.length > 0) && (
                                <p className="text-[10px] text-amber-700 font-semibold">Falta elegir a quién avisar — sin destinatarios, esto no manda nada.</p>
                              )}
                            </>
                          )}
                        </div>

                        <div className="bg-white border border-gray-200 rounded-xl p-3.5 space-y-2.5">
                          <div>
                            <p className="text-[11px] font-bold text-gray-800">🚨 Avisar si la IA falla o se queda sin saldo</p>
                            <p className="text-[10px] text-gray-500 mt-0.5">Les llega un aviso (correo, Telegram o notificación del navegador, según el canal de cada administrador) cuando se acaba el saldo o la cuota de la IA, o cuando no pudo responder por un error. Máximo uno cada 30 minutos por tipo de problema.</p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {(activeBot?.settings?.admins || []).length === 0 && (
                              <p className="text-[10px] text-gray-400 italic">No hay administradores configurados todavía — agrégalos en Ajustes → Administradores.</p>
                            )}
                            {(activeBot?.settings?.admins || []).map((admin: any) => {
                              const recipients: string[] = Array.isArray(aiToolsSettings.aiErrorAlertRecipients) ? aiToolsSettings.aiErrorAlertRecipients : []
                              const checked = recipients.includes(admin.name)
                              return (
                                <label key={admin.id} className={`flex items-center gap-1.5 border rounded-lg px-2.5 py-1.5 text-[10.5px] font-semibold cursor-pointer select-none transition-colors ${checked ? 'bg-red-50 border-red-300 text-red-700' : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300'}`}>
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => toggleAiTool('aiErrorAlertRecipients', e.target.checked ? [...recipients, admin.name] : recipients.filter(n => n !== admin.name))}
                                    className="rounded border-gray-300 text-red-600 focus:ring-red-500"
                                  />
                                  {admin.name}
                                </label>
                              )
                            })}
                          </div>
                          {!(Array.isArray(aiToolsSettings.aiErrorAlertRecipients) && aiToolsSettings.aiErrorAlertRecipients.length > 0) && (
                            <p className="text-[10px] text-amber-700 font-semibold">Sin destinatarios, no se avisa de nada.</p>
                          )}
                        </div>

                        {aiToolsSettings.notifyAdminOnEveryMessage !== true && (() => {

                            type NotifyAdminRule = { id: string; description: string; message: string; recipients: string[]; transferToHuman?: boolean; pendingTag?: string }
                            const rules: NotifyAdminRule[] = Array.isArray(aiToolsSettings.notifyAdminRules) ? aiToolsSettings.notifyAdminRules : []
                            const updateRules = (next: NotifyAdminRule[]) => toggleAiTool('notifyAdminRules', next)
                            const updateRule = (id: string, updates: Partial<NotifyAdminRule>) =>
                              updateRules(rules.map(r => r.id === id ? { ...r, ...updates } : r))
                            const addRule = () => updateRules([...rules, { id: `nar-${Date.now()}`, description: '', message: '', recipients: [] }])
                            const deleteRule = (id: string) => updateRules(rules.filter(r => r.id !== id))
                            const admins: any[] = activeBot?.settings?.admins || []
                            return (
                              <div className="space-y-3">
                                {rules.length === 0 && (
                                  <p className="text-[10px] text-gray-400 italic">Sin reglas de notificación aún — agrega al menos una.</p>
                                )}
                                {rules.map((rule, idx) => (
                                  <div key={rule.id} className="bg-[#f8f9fa] border border-gray-200 rounded-xl p-3 space-y-2.5">
                                    <div className="flex items-center justify-between">
                                      <span className="text-[10px] font-bold text-gray-600">Regla {idx + 1}</span>
                                      <button type="button" onClick={() => deleteRule(rule.id)} className="shrink-0 text-gray-300 hover:text-red-500 p-1">
                                        <Trash2 size={13} />
                                      </button>
                                    </div>
                                    <div>
                                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Descripción — ¿cuándo debe activarse?</label>
                                      <textarea
                                        value={rule.description}
                                        onChange={(e) => updateRule(rule.id, { description: e.target.value })}
                                        rows={2}
                                        placeholder={'Este texto es el criterio que revisa un asistente aparte, que solo observa la conversación y decide si avisar — ej. "El cliente pide hablar con un asesor/humano" o "El cliente menciona una queja grave sobre el servicio ya recibido". Ese asistente no interviene en lo que el bot le responde al cliente.'}
                                        className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-[11px] text-gray-800 focus:outline-none mt-1 resize-y"
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Mensaje fijo que recibirá el administrador</label>
                                      <textarea
                                        value={rule.message}
                                        onChange={(e) => updateRule(rule.id, { message: e.target.value })}
                                        rows={2}
                                        placeholder={'Ej. "{{first_name}} quiere hablar con un asesor"'}
                                        className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-[11px] text-gray-800 focus:outline-none mt-1 resize-y"
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">¿A quién le llega?</label>
                                      <div className="mt-1 flex flex-wrap gap-2">
                                        {admins.length === 0 && (
                                          <p className="text-[10px] text-gray-400 italic">No hay administradores configurados todavía — agrégalos en Ajustes → Administradores.</p>
                                        )}
                                        {admins.map((admin: any) => {
                                          const checked = rule.recipients.includes(admin.name)
                                          return (
                                            <label key={admin.id} className={`flex items-center gap-1.5 border rounded-lg px-2.5 py-1.5 text-[10.5px] font-semibold cursor-pointer select-none transition-colors ${checked ? 'bg-orange-50 border-orange-300 text-orange-700' : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300'}`}>
                                              <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={(e) => {
                                                  const next = e.target.checked
                                                    ? [...rule.recipients, admin.name]
                                                    : rule.recipients.filter(n => n !== admin.name)
                                                  updateRule(rule.id, { recipients: next })
                                                }}
                                                className="rounded border-gray-300 text-orange-600 focus:ring-orange-500"
                                              />
                                              {admin.name}
                                            </label>
                                          )
                                        })}
                                      </div>
                                    </div>
                                    <div className="flex items-center justify-between gap-3 bg-white border border-gray-200 rounded-lg px-3 py-2">
                                      <div className="min-w-0">
                                        <p className="text-[10.5px] font-bold text-gray-700">Transferir la conversación a un humano</p>
                                        <p className="text-[9.5px] text-gray-450 leading-relaxed mt-0.5">
                                          Además de avisar, pausa al bot en esta conversación (queda en manos de un asesor) al momento de dispararse esta regla.
                                        </p>
                                      </div>
                                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                                        <input
                                          type="checkbox"
                                          checked={rule.transferToHuman === true}
                                          onChange={(e) => updateRule(rule.id, { transferToHuman: e.target.checked })}
                                          className="sr-only peer"
                                        />
                                        <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-orange-500"></div>
                                      </label>
                                    </div>
                                    {rule.transferToHuman === true && (
                                      <div>
                                        <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Etiqueta a aplicar al contacto (opcional)</label>
                                        <input
                                          type="text"
                                          value={rule.pendingTag || ''}
                                          onChange={(e) => updateRule(rule.id, { pendingTag: e.target.value })}
                                          placeholder='Ej. "Cotización pendiente"'
                                          className="w-full bg-white border border-gray-200 rounded-lg px-3 py-1.5 text-[11px] text-gray-800 focus:outline-none mt-1"
                                        />
                                      </div>
                                    )}
                                    {(!rule.description.trim() || !rule.message.trim() || rule.recipients.length === 0) && (
                                      <p className="text-[10px] text-amber-700 font-semibold">Falta completar la descripción, el mensaje o a quién avisar — sin los tres, esta regla no hace nada.</p>
                                    )}
                                  </div>
                                ))}
                                <button
                                  type="button"
                                  onClick={addRule}
                                  className="flex items-center gap-1 bg-orange-600 hover:bg-orange-500 text-white font-bold rounded-lg px-3 py-1.5 text-[10px] transition-colors"
                                >
                                  <Plus size={12} /> Agregar regla
                                </button>
                              </div>
                            )
                          })()}
                      </div>
                    )}

                    {isDateAnnouncements && toolEnabled && isOn && (() => {

                      type DateAnnouncement = { id: string; date: string; instruction: string }
                      const announcements: DateAnnouncement[] = Array.isArray(aiToolsSettings.dateAnnouncementRules) ? aiToolsSettings.dateAnnouncementRules : []
                      const updateAnnouncements = (next: DateAnnouncement[]) => toggleAiTool('dateAnnouncementRules', next)
                      const updateAnnouncement = (id: string, updates: Partial<DateAnnouncement>) =>
                        updateAnnouncements(announcements.map(a => a.id === id ? { ...a, ...updates } : a))
                      const addAnnouncement = () => updateAnnouncements([...announcements, { id: `da-${Date.now()}`, date: '', instruction: '' }])
                      const deleteAnnouncement = (id: string) => updateAnnouncements(announcements.filter(a => a.id !== id))
                      return (
                        <div className="mt-4 pt-4 border-t border-gray-100 space-y-3">
                          {announcements.length === 0 && (
                            <p className="text-[10px] text-gray-400 italic">Sin anuncios aún — agrega al menos uno.</p>
                          )}
                          {announcements.map((ann, idx) => (
                            <div key={ann.id} className="bg-[#f8f9fa] border border-gray-200 rounded-xl p-3 space-y-2.5">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-bold text-gray-600">Anuncio {idx + 1}</span>
                                <button type="button" onClick={() => deleteAnnouncement(ann.id)} className="shrink-0 text-gray-300 hover:text-red-500 p-1">
                                  <Trash2 size={13} />
                                </button>
                              </div>
                              <div>
                                <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Fecha</label>
                                <input
                                  type="date"
                                  value={ann.date}
                                  onChange={(e) => updateAnnouncement(ann.id, { date: e.target.value })}
                                  className="w-full bg-white border border-gray-200 rounded-lg px-3 py-1.5 text-[11px] text-gray-800 focus:outline-none mt-1"
                                />
                              </div>
                              <div>
                                <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Indicación para la IA</label>
                                <textarea
                                  value={ann.instruction}
                                  onChange={(e) => updateAnnouncement(ann.id, { instruction: e.target.value })}
                                  rows={2}
                                  placeholder='Ej. "Ese día ya no tenemos disponibilidad — ofrécele la fecha más cercana antes o después." o "Ese día hay 15% de descuento en todos los paquetes, menciónaselo."'
                                  className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-[11px] text-gray-800 focus:outline-none mt-1 resize-y"
                                />
                              </div>
                              {(!ann.date || !ann.instruction.trim()) && (
                                <p className="text-[10px] text-amber-700 font-semibold">Falta la fecha o la indicación — sin ambas, este anuncio no hace nada.</p>
                              )}
                            </div>
                          ))}
                          <button
                            type="button"
                            onClick={addAnnouncement}
                            className="flex items-center gap-1 bg-fuchsia-600 hover:bg-fuchsia-500 text-white font-bold rounded-lg px-3 py-1.5 text-[10px] transition-colors"
                          >
                            <Plus size={12} /> Agregar anuncio
                          </button>
                        </div>
                      )
                    })()}
                  </div>
                )
              })}
            </div>

            <div className="mt-6 bg-white border border-gray-150 p-5 rounded-2xl shadow-sm hover:border-gray-200 transition-all">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 text-orange-600 bg-orange-50 border-orange-100">
                    <Clock size={18} />
                  </div>
                  <div className="text-left">
                    <h4 className="text-xs font-bold text-gray-900">Auditor IA</h4>
                    <p className="text-[10px] text-gray-455 leading-relaxed font-semibold mt-0.5 max-w-sm">Revisa las conversaciones tomadas por un administrador humano y avisa en el Dashboard cuando llevan demasiado tiempo sin respuesta.</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0 ml-4">
                  <button
                    type="button"
                    onClick={() => setShowAuditorEditor(v => !v)}
                    className="text-[10px] font-bold text-orange-600 hover:text-orange-800 transition-colors"
                  >
                    {showAuditorEditor ? 'Ocultar' : 'Configurar'}
                  </button>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={auditorSettings.enabled}
                      onChange={(e) => updateAuditorSettings({ enabled: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                  </label>
                </div>
              </div>

              {showAuditorEditor && (
                <div className="mt-4 pt-4 border-t border-gray-100 space-y-3">
                  <p className="text-[10px] text-gray-400 font-medium">
                    Solo revisa conversaciones que ya están en manos de un administrador (no las que sigue llevando el bot) y donde el último mensaje es del cliente.
                  </p>
                  {renderToolModelPicker('auditorIA')}
                  <div className="flex items-center gap-2.5">
                    <label className="text-[11px] font-bold text-gray-700 shrink-0">Avisar tras</label>
                    <input
                      type="number"
                      min={1}
                      value={auditorSettings.thresholdMinutes}
                      onChange={(e) => updateAuditorSettings({ thresholdMinutes: Math.max(1, Number(e.target.value) || 1) })}
                      className="w-20 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-gray-800 bg-white focus:outline-none focus:border-orange-400"
                    />
                    <span className="text-[11px] font-semibold text-gray-500">minutos sin respuesta</span>
                  </div>

                  <div className="pt-3 border-t border-gray-100 space-y-2">
                    <label className="text-[10px] font-bold text-gray-700 block">Prompt de análisis</label>
                    <p className="text-[10px] text-gray-400 font-medium">
                      Qué debe revisar la IA al analizar las conversaciones sin responder — con este prompt genera un resumen ejecutivo real (no solo la lista de nombres/minutos de arriba).
                    </p>
                    <textarea
                      value={auditorSettings.analysisPrompt}
                      onChange={(e) => updateAuditorSettings({ analysisPrompt: e.target.value })}
                      placeholder="Ej. Prioriza quejas y temas de pago. Menciona si algún cliente parece a punto de irse con la competencia."
                      rows={3}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-xs text-gray-800 bg-white focus:outline-none focus:border-orange-400 resize-y"
                    />
                  </div>

                  <div className="flex items-center gap-2.5">
                    <label className="text-[11px] font-bold text-gray-700 shrink-0">Analizar cada</label>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={auditorSettings.intervalHours}
                      onChange={(e) => updateAuditorSettings({ intervalHours: Math.min(24, Math.max(1, Number(e.target.value) || 1)) })}
                      className="w-20 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-gray-800 bg-white focus:outline-none focus:border-orange-400"
                    />
                    <span className="text-[11px] font-semibold text-gray-500">horas</span>
                  </div>
                  <p className="text-[9.5px] text-gray-400 leading-relaxed">
                    Por ahora el análisis corre una vez al día (8am) sin importar este valor — la cuenta de Vercel de este proyecto sigue limitada a tareas programadas diarias.
                  </p>
                  <p className="text-[9.5px] text-gray-400 leading-relaxed">
                    El resumen generado solo lo puede ver un administrador con perfil <strong>Propietario (Owner)</strong> — se muestra en el Dashboard.
                  </p>
                  {auditorSettings.lastSummary && canSeeAuditorSummary && (
                    <div className="bg-orange-50/60 border border-orange-100 rounded-xl p-3">
                      <p className="text-[9px] uppercase font-bold text-orange-700 tracking-wider mb-1">
                        Último resumen {auditorSettings.lastSummaryAt ? `— ${new Date(auditorSettings.lastSummaryAt).toLocaleString('es-MX')}` : ''}
                      </p>
                      <p className="text-[10.5px] text-gray-700 leading-relaxed whitespace-pre-line">{auditorSettings.lastSummary}</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="mt-6 bg-white border border-gray-150 p-5 rounded-2xl shadow-sm hover:border-gray-200 transition-all">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 bg-indigo-50 border-indigo-100 overflow-hidden">
                    <img src="/copiloto-icon.png" alt="Copiloto" className="h-7 w-7 object-contain" />
                  </div>
                  <div className="text-left">
                    <h4 className="text-xs font-bold text-gray-900">Copiloto</h4>
                    <p className="text-[10px] text-gray-455 leading-relaxed font-semibold mt-0.5 max-w-sm">Chat lateral en la Bandeja de Entrada donde el asesor le pregunta a la IA qué responderle al cliente, con el historial de esa conversación como contexto.</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0 ml-4">
                  <button
                    type="button"
                    onClick={() => setShowCopilotEditor(v => !v)}
                    className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 transition-colors"
                  >
                    {showCopilotEditor ? 'Ocultar' : 'Configurar'}
                  </button>
                  <label className={`relative inline-flex items-center ${hasAnyAiProvider ? 'cursor-pointer' : 'cursor-not-allowed'}`} title={hasAnyAiProvider ? undefined : 'Conecta una cuenta de IA en Ajustes para activar esta herramienta'}>
                    <input
                      type="checkbox"
                      checked={copilotSettings.enabled}
                      disabled={!hasAnyAiProvider}
                      onChange={(e) => updateCopilotSettings({ enabled: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#FFD400] peer-disabled:cursor-not-allowed"></div>
                  </label>
                </div>
              </div>

              {showCopilotEditor && (
                <div className="mt-4 pt-4 border-t border-gray-100 space-y-2">
                  <label className="text-[10px] font-bold text-gray-700 block">Prompt del Copiloto</label>
                  <p className="text-[10px] text-gray-400 font-medium">
                    El Copiloto ya no usa un prompt propio que haya que mantener aparte — automáticamente usa el mismo prompt con el que este bot le contesta a los clientes (Detalles del bot → Prompt), catálogo y reglas incluidos, para que nunca se desactualice uno sin el otro. Al asesor le responde siempre con un enfoque informático/interno, nunca con el tono de atención a cliente de ese prompt. El historial reciente de la conversación se agrega automáticamente como contexto en cada pregunta.
                  </p>

                  <div className="mt-4 pt-4 border-t border-gray-100 space-y-2.5">
                    <div>
                      <label className="text-[10px] font-bold text-gray-700 block">Bloques de catálogo (opcional)</label>
                      <p className="text-[10px] text-gray-400 font-medium mt-0.5">
                        Para prompts grandes: divide la información específica de productos/servicios en bloques con su propio título y descripción. Antes de responder, el Copiloto solo carga los bloques relevantes a esa pregunta puntual — no el prompt completo — así ahorra tokens sin perder de vista lo que ya tiene arriba (rol, formato, líneas guía). Sin bloques configurados, todo sigue funcionando exactamente igual que ahora.
                      </p>
                    </div>

                    {copilotSettings.promptBlocks.map((block) => {
                      const isOpen = showBlockEditor === block.id
                      return (
                        <div key={block.id} className="border border-gray-150 rounded-xl overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setShowBlockEditor(isOpen ? null : block.id)}
                            className="w-full flex items-center justify-between gap-2 bg-gray-50 px-3 py-2 hover:bg-gray-100 transition-colors"
                          >
                            <span className="flex items-center gap-1.5 min-w-0 text-[10.5px] font-bold text-gray-700">
                              {isOpen ? <ChevronDown size={12} className="shrink-0" /> : <ChevronRight size={12} className="shrink-0" />}
                              <span className="truncate">{block.title.trim() || 'Bloque sin título'}</span>
                            </span>
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={(e) => { e.stopPropagation(); removeCopilotBlock(block.id) }}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); removeCopilotBlock(block.id) } }}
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
                                  onChange={(e) => updateCopilotBlock(block.id, { title: e.target.value })}
                                  placeholder="Ej. Servicios de Mobiliario (Sillas y Mesas)"
                                  className="w-full mt-1 border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-400"
                                />
                              </div>
                              <div>
                                <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Descripción</label>
                                <p className="text-[9.5px] text-gray-400 mt-0.5 mb-1">De qué trata este bloque, para que el Copiloto sepa cuándo cargarlo — entre más clara, mejor decide.</p>
                                <input
                                  type="text"
                                  value={block.description}
                                  onChange={(e) => updateCopilotBlock(block.id, { description: e.target.value })}
                                  placeholder="Ej. Precios y reglas de envío a domicilio."
                                  className="w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-400"
                                />
                              </div>
                              <div>
                                <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Contenido</label>
                                <textarea
                                  value={block.content}
                                  onChange={(e) => updateCopilotBlock(block.id, { content: e.target.value })}
                                  rows={6}
                                  placeholder="El texto real de este bloque — solo se le manda a la IA cuando el bloque fue seleccionado."
                                  className="w-full mt-1 border border-gray-200 rounded-lg px-2.5 py-1.5 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-400 resize-y"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    })}

                    <button
                      type="button"
                      onClick={addCopilotBlock}
                      className="flex items-center gap-1.5 text-[10px] font-bold text-indigo-600 hover:text-indigo-800 transition-colors"
                    >
                      <Plus size={12} /> Agregar bloque
                    </button>
                  </div>

                  {renderToolModelPicker('copiloto')}

                  <label className={`mt-3 flex items-start gap-2.5 rounded-xl border p-3 ${hasPrestashopConfigured ? 'border-gray-150 cursor-pointer' : 'border-gray-100 opacity-60 cursor-not-allowed'}`}>
                    <input
                      type="checkbox"
                      checked={copilotSettings.usePrestashop}
                      disabled={!hasPrestashopConfigured}
                      onChange={(e) => updateCopilotSettings({ usePrestashop: e.target.checked })}
                      className="mt-0.5 h-3.5 w-3.5 accent-indigo-600 shrink-0"
                    />
                    <span className="text-[10px] font-semibold text-gray-600 leading-relaxed">
                      Dar acceso a PrestaShop — el Copiloto podrá consultar precios, existencias y pedidos reales de la tienda al responderle al asesor.
                      {!hasPrestashopConfigured && <span className="block mt-0.5 text-gray-400">Configura PrestaShop en Ajustes para activar esto.</span>}
                    </span>
                  </label>

                  <label className={`mt-2 flex items-start gap-2.5 rounded-xl border p-3 ${hasSkydropxConfigured ? 'border-gray-150 cursor-pointer' : 'border-gray-100 opacity-60 cursor-not-allowed'}`}>
                    <input
                      type="checkbox"
                      checked={copilotSettings.useSkydropx}
                      disabled={!hasSkydropxConfigured}
                      onChange={(e) => updateCopilotSettings({ useSkydropx: e.target.checked })}
                      className="mt-0.5 h-3.5 w-3.5 accent-indigo-600 shrink-0"
                    />
                    <span className="text-[10px] font-semibold text-gray-600 leading-relaxed">
                      Dar acceso a Skydropx — el Copiloto podrá cotizar y rastrear envíos reales al responderle al asesor.
                      {!hasSkydropxConfigured && <span className="block mt-0.5 text-gray-400">Configura Skydropx en Ajustes para activar esto.</span>}
                    </span>
                  </label>

                  <label className={`mt-2 flex items-start gap-2.5 rounded-xl border p-3 ${hasQuoterConfigured ? 'border-gray-150 cursor-pointer' : 'border-gray-100 opacity-60 cursor-not-allowed'}`}>
                    <input
                      type="checkbox"
                      checked={copilotSettings.useQuoter}
                      disabled={!hasQuoterConfigured}
                      onChange={(e) => updateCopilotSettings({ useQuoter: e.target.checked })}
                      className="mt-0.5 h-3.5 w-3.5 accent-indigo-600 shrink-0"
                    />
                    <span className="text-[10px] font-semibold text-gray-600 leading-relaxed">
                      Dar acceso al Cotizador — el Copiloto podrá calcular cotizaciones reales (con el catálogo de Herramientas → Cotizador) al responderle al asesor.
                      {!hasQuoterConfigured && <span className="block mt-0.5 text-gray-400">Activa el Cotizador y agrega al menos un elemento con precio en Herramientas → Cotizador para activar esto.</span>}
                    </span>
                  </label>

                  <div className="mt-3 rounded-xl border border-gray-150 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="text-left">
                        <p className="text-[10px] font-bold text-gray-700">Widget flotante</p>
                        <p className="text-[10px] text-gray-450 leading-relaxed mt-0.5 max-w-xs">
                          Un ícono flotante visible en todo el panel (no solo en el Inbox) que avisa cuando un cliente lleva rato esperando respuesta y deja preguntarle "¿qué tenemos pendiente?".
                        </p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={copilotSettings.floatingEnabled}
                          onChange={(e) => updateCopilotSettings({ floatingEnabled: e.target.checked })}
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                      </label>
                    </div>
                    {copilotSettings.floatingEnabled && (
                      <div className="mt-3 flex items-center gap-2">
                        <label className="text-[10px] font-semibold text-gray-600">Avisar tras</label>
                        <input
                          type="number"
                          min={1}
                          value={copilotSettings.floatingThresholdMinutes}
                          onChange={(e) => updateCopilotSettings({ floatingThresholdMinutes: Math.max(1, parseInt(e.target.value, 10) || 10) })}
                          className="w-16 border border-gray-200 rounded-lg px-2 py-1 text-[10.5px] text-center focus:outline-none focus:border-indigo-400"
                        />
                        <span className="text-[10px] font-semibold text-gray-600">minutos sin respuesta</span>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 rounded-xl border border-gray-150 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="text-left">
                        <p className="text-[10px] font-bold text-gray-700">Piloto Automático</p>
                        <p className="text-[10px] text-gray-450 leading-relaxed mt-0.5 max-w-xs">
                          Mientras esté prendido, cada vez que el Widget flotante detecte una conversación pendiente (arriba), el Copiloto prepara una respuesta sugerida siguiendo la instrucción que le des — nunca la manda solo, queda lista para que el asesor la confirme con un clic desde el ícono flotante. Solo funciona mientras alguien tenga el panel abierto en el navegador.
                        </p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={copilotSettings.autopilotEnabled}
                          onChange={(e) => updateCopilotSettings({ autopilotEnabled: e.target.checked })}
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                      </label>
                    </div>
                    {copilotSettings.autopilotEnabled && (
                      <div className="mt-3 space-y-1">
                        <label className="text-[10px] font-semibold text-gray-600">Instrucción para el Piloto Automático</label>
                        <textarea
                          value={copilotSettings.autopilotInstructions}
                          onChange={(e) => updateCopilotSettings({ autopilotInstructions: e.target.value })}
                          rows={3}
                          placeholder='Ej. "Responde de forma breve y amable con la información del catálogo. Si preguntan algo que no está en las instrucciones, o quieren reservar/pagar, no propongas nada — solo indica que hay que esperar a un asesor."'
                          className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-2 text-[10.5px] text-gray-800 focus:outline-none focus:border-indigo-400 resize-y"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'palabras' && (
          <div className="bg-white border border-gray-150 rounded-3xl p-8 shadow-xl">
            <div className="flex items-center justify-between mb-6 flex-wrap gap-4">
              <div className="flex items-center gap-3">
                <h2 className="text-base font-extrabold text-gray-900 tracking-tight">Palabras Clave</h2>
                <button
                  type="button"
                  className="flex items-center gap-1.5 border border-dashed border-gray-300 hover:border-gray-450 text-gray-500 hover:text-gray-700 px-3 py-1.5 rounded-xl text-[10px] font-bold transition-all bg-white shadow-sm"
                >
                  <FolderPlus size={11} />
                  Nueva Carpeta
                </button>
              </div>

              <div className="flex items-center gap-3">
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Buscar regla..."
                    value={keywordSearchQuery}
                    onChange={(e) => setKeywordSearchQuery(e.target.value)}
                    className="bg-[#f8f9fa] border border-gray-205 rounded-xl pl-3 pr-8 py-2 text-xs font-semibold focus:outline-none focus:border-indigo-500/80 transition-all text-gray-800 w-44"
                  />
                  <Search className="absolute right-2.5 top-2.5 text-gray-400" size={13} />
                </div>

                <button
                  type="button"
                  onClick={() => setShowAddKeywordModal(true)}
                  className="bg-[#FFD400] hover:bg-[#e6be00] text-gray-900 px-5 py-2.5 rounded-xl text-xs font-extrabold shadow-md active:scale-95 transition-all"
                >
                  Añadir
                </button>
              </div>
            </div>

            <div className="border border-gray-150 rounded-2xl overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-150">
                    <th className="py-4 px-6 text-[10px] uppercase font-bold text-gray-500 tracking-wider w-8">
                      <input type="checkbox" className="accent-indigo-650" />
                    </th>
                    <th className="py-4 px-6 text-[10px] uppercase font-bold text-gray-500 tracking-wider">Mensaje de Usuario</th>
                    <th className="py-4 px-6 text-[10px] uppercase font-bold text-gray-500 tracking-wider">Respuesta Bot</th>
                    <th className="py-4 px-6 text-[10px] uppercase font-bold text-gray-500 tracking-wider w-32">Estado</th>
                    <th className="py-4 px-6 text-[10px] uppercase font-bold text-gray-500 tracking-wider w-16"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {keywords
                    .filter(rule => rule.trigger.toLowerCase().includes(keywordSearchQuery.toLowerCase()))
                    .map((rule) => (
                      <tr key={rule.id} className="hover:bg-gray-50/50 transition-colors">
                        <td className="py-4 px-6">
                          <input type="checkbox" className="accent-indigo-650" />
                        </td>
                        <td className="py-4 px-6">
                          <span
                            onClick={() => handleOpenEditKeywordModal(rule)}
                            className="text-xs font-bold text-gray-750 hover:text-indigo-650 cursor-pointer"
                          >
                            {rule.trigger}
                          </span>
                        </td>
                        <td className="py-4 px-6 text-xs text-gray-450 font-semibold">
                          {rule.reply.startsWith('Flow:') ? (
                            <span className="flex items-center gap-1.5 text-indigo-600 font-bold bg-indigo-50 border border-indigo-100 rounded-lg px-2.5 py-0.5 w-max">
                              <Zap size={10} />
                              {rule.reply}
                            </span>
                          ) : (
                            <span className="text-gray-600">{rule.reply}</span>
                          )}
                        </td>
                        <td className="py-4 px-6">
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={rule.active}
                              onChange={(e) => handleToggleKeyword(rule.id, e.target.checked)}
                              className="sr-only peer"
                            />
                            <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                          </label>
                        </td>
                        <td className="py-4 px-6 text-right relative">
                          <button
                            type="button"
                            onClick={() => setOpenKeywordMenuId(openKeywordMenuId === rule.id ? null : rule.id)}
                            className="text-gray-400 hover:text-gray-600 transition-colors p-1"
                          >
                            <MoreVertical size={16} />
                          </button>
                          {openKeywordMenuId === rule.id && (
                            <div className="absolute right-6 mt-1 w-32 bg-white border border-gray-150 rounded-xl shadow-lg z-20 py-1 font-semibold text-[11px] text-gray-650">
                              <button
                                type="button"
                                onClick={() => handleOpenEditKeywordModal(rule)}
                                className="w-full text-left px-4 py-2 hover:bg-gray-50 hover:text-indigo-605 transition-colors"
                              >
                                Editar Regla
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteKeyword(rule.id)}
                                className="w-full text-left px-4 py-2 hover:bg-red-50 text-red-500 transition-colors"
                              >
                                Eliminar
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  {keywords.filter(rule => rule.trigger.toLowerCase().includes(keywordSearchQuery.toLowerCase())).length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-gray-400 text-xs italic font-semibold">
                        No se encontraron reglas de palabras clave. ¡Crea una nueva presionando el botón "Añadir"!
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'disparadores' && (
          <div className="space-y-6">
            <div className="bg-white border border-gray-100 rounded-2xl shadow-xl p-6 space-y-4">
              <div className="flex justify-between items-center select-none">
                <div>
                  <h2 className="text-base font-bold text-gray-800">Disparadores de IA</h2>
                  <p className="text-gray-400 text-[10.5px] mt-1 font-medium">
                    Configura detonadores basados en intenciones semánticas para activar flujos del bot o recopilar datos.
                  </p>
                </div>
                <button
                  onClick={openCreateTriggerModal}
                  className="flex items-center gap-1.5 bg-[#FFD400] hover:bg-[#E2B20F] text-white px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-md shrink-0"
                >
                  <Plus size={14} strokeWidth={2.5} />
                  Crear Nuevo
                </button>
              </div>

              <div className="divide-y divide-gray-100 border-t border-gray-100 mt-2">
                {!aiTriggers || aiTriggers.length === 0 ? (
                  <p className="text-xs text-gray-400 italic text-center py-12">
                    No hay disparadores inteligentes registrados. Presiona "Crear Nuevo".
                  </p>
                ) : (
                  aiTriggers.map((trig) => {
                    const targetFlow = flows[trig.targetNodeId]
                    const targetBot = bots.find(b => b.id === trig.targetNodeId)
                    const flowLabel = targetFlow ? targetFlow.name : (targetBot ? targetBot.name : 'Flujo Principal')

                    return (
                      <div
                        key={trig.id}
                        className="py-4 flex items-center justify-between hover:bg-gray-50/50 px-2 transition-all group relative"
                      >
                        <div className="flex items-center gap-3">
                          <ChevronRight size={14} className="text-gray-400 group-hover:text-indigo-600 transition-colors" />
                          <div>
                            <p className="text-sm font-bold text-gray-800 group-hover:text-indigo-600 transition-colors">
                              {trig.name}
                            </p>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-[10px] text-gray-400 font-medium">Ejecuta flujo:</span>
                              <span className="text-[10px] text-indigo-600 font-bold bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-100">
                                {flowLabel}
                              </span>
                              {trig.cufsToCollect.length > 0 && (
                                <span className="text-[10px] text-purple-600 font-bold bg-purple-50 px-1.5 py-0.5 rounded border border-purple-100">
                                  Recopila {trig.cufsToCollect.length} CUFs
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="relative">
                          <button
                            onClick={() => setOpenTriggerMenuId(openTriggerMenuId === trig.id ? null : trig.id)}
                            className="w-8 h-8 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-700 flex items-center justify-center transition-colors"
                          >
                            <MoreVertical size={14} />
                          </button>

                          {openTriggerMenuId === trig.id && (
                            <>
                              <div className="fixed inset-0 z-30" onClick={() => setOpenTriggerMenuId(null)} />
                              <div className="absolute right-0 mt-1 w-36 bg-white border border-gray-100 rounded-xl shadow-2xl py-1.5 z-40 text-left">
                                <button
                                  onClick={() => openEditTriggerModal(trig)}
                                  className="w-full flex items-center gap-2 px-3 py-2 hover:bg-gray-50 text-[11px] font-semibold text-gray-700 hover:text-gray-950 transition-colors"
                                >
                                  <Edit2 size={11} />
                                  Editar disparador
                                </button>
                                <button
                                  onClick={() => {
                                    setOpenTriggerMenuId(null)
                                    createAiTrigger({
                                      name: `${trig.name}_copia`,
                                      description: trig.description,
                                      cufsToCollect: trig.cufsToCollect,
                                      targetNodeId: trig.targetNodeId,
                                      outputMessage: trig.outputMessage
                                    })
                                    setSavedMessage('Disparador duplicado.')
                                    setTimeout(() => setSavedMessage(''), 2000)
                                  }}
                                  className="w-full flex items-center gap-2 px-3 py-2 hover:bg-gray-50 text-[11px] font-semibold text-gray-700 hover:text-gray-950 transition-colors"
                                >
                                  <Copy size={11} />
                                  Duplicar
                                </button>
                                <button
                                  onClick={() => {
                                    setOpenTriggerMenuId(null)
                                    deleteAiTrigger(trig.id)
                                    setSavedMessage('Disparador eliminado.')
                                    setTimeout(() => setSavedMessage(''), 2000)
                                  }}
                                  className="w-full flex items-center gap-2 px-3 py-2 hover:bg-red-50 text-[11px] font-semibold text-red-600 hover:text-red-700 transition-colors"
                                >
                                  <Trash2 size={11} />
                                  Eliminar
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {showAddAgentModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
            <div className="w-full max-w-md bg-white border border-gray-150 rounded-3xl shadow-2xl overflow-hidden flex flex-col font-sans text-gray-800 animate-scale-in">
              <div className="bg-white border-b border-gray-150 px-6 py-4 flex items-center justify-between">
                <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">Añadir Nuevo Agente de IA</h3>
                <button type="button" onClick={() => setShowAddAgentModal(false)} className="text-gray-400 hover:text-gray-600 transition-colors">
                  <X size={16} />
                </button>
              </div>
              <div className="p-6 space-y-4 text-left">
                <div className="space-y-1.5">
                  <label className="text-[10px] uppercase font-bold text-gray-500 font-semibold">Nombre del Agente</label>
                  <input
                    type="text"
                    value={newAgentName}
                    onChange={(e) => setNewAgentName(e.target.value)}
                    placeholder="Ej. Agente de Soporte Técnico"
                    className="w-full bg-[#f8f9fa] border border-gray-250 rounded-xl px-3 py-2 text-xs focus:outline-none font-semibold text-gray-850"
                  />
                </div>
              </div>
              <div className="bg-gray-50 border-t border-gray-150 px-6 py-4 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowAddAgentModal(false)}
                  className="bg-white border border-gray-250 hover:bg-gray-55 text-gray-700 px-4 py-2 rounded-xl text-xs font-bold transition-all border border-gray-300"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleCreateAgent}
                  className="bg-[#FFD400] hover:bg-[#e6be00] text-gray-900 px-5 py-2.5 rounded-xl text-xs font-extrabold shadow-md active:scale-95 transition-all"
                >
                  Crear Agente
                </button>
              </div>
            </div>
          </div>
        )}

        {showAddKeywordModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in">
            <div className="w-full max-w-lg bg-white border border-gray-150 rounded-3xl shadow-2xl overflow-hidden flex flex-col font-sans text-gray-800 animate-scale-in">

              <div className="bg-white border-b border-gray-150 px-6 py-4 flex items-center justify-between">
                <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                  {editingKeywordId ? 'Editar Palabra Clave' : 'Crear Palabra Clave'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddKeywordModal(false)
                    setEditingKeywordId(null)
                    setNewKeywordTrigger('')
                    setNewKeywordReplyText('')
                    setNewKeywordReplyFlowId('')
                  }}
                  className="text-gray-400 hover:text-gray-600 transition-colors"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-6 space-y-6 text-left">

                <div className="space-y-2">
                  <div className="flex items-baseline gap-2">
                    <label className="text-xs font-extrabold text-gray-850">Mensaje de Usuario</label>
                    <span className="text-[10px] text-gray-400 font-semibold">Palabra Clave</span>
                  </div>
                  <input
                    type="text"
                    value={newKeywordTrigger}
                    onChange={(e) => setNewKeywordTrigger(e.target.value)}
                    placeholder="Escriba la palabra detonadora..."
                    className="w-full bg-white border border-gray-250 rounded-xl px-4 py-3 text-xs focus:outline-none focus:border-indigo-500/80 transition-all font-semibold text-gray-850"
                  />
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-extrabold text-gray-850">Respuesta Bot</label>

                    <div className="flex border border-gray-200 rounded-xl overflow-hidden shadow-sm text-[10px] font-bold">
                      <button
                        type="button"
                        onClick={() => setNewKeywordReplyType('flow')}
                        className={`px-4 py-2 transition-all ${
                          newKeywordReplyType === 'flow'
                            ? 'bg-[#1877F2] text-white'
                            : 'bg-white text-gray-655 hover:bg-gray-50'
                        }`}
                      >
                        Flujo
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewKeywordReplyType('text')}
                        className={`px-4 py-2 border-l border-gray-200 transition-all ${
                          newKeywordReplyType === 'text'
                            ? 'bg-[#1877F2] text-white'
                            : 'bg-white text-gray-655 hover:bg-gray-50'
                        }`}
                      >
                        Escriba Mensaje
                      </button>
                    </div>
                  </div>

                  {newKeywordReplyType === 'flow' ? (
                    <div className="relative">
                      {newKeywordReplyFlowId ? (
                        <div className="w-full bg-white border border-gray-250 rounded-xl px-4 py-3 text-xs text-gray-800 flex items-center justify-between font-semibold">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setNewKeywordReplyFlowId('')}
                              className="text-red-400 hover:text-red-500 font-bold text-[13px] hover:bg-red-50 rounded-full w-5 h-5 flex items-center justify-center border border-transparent transition-colors"
                              title="Desconectar flujo"
                            >
                              ❌
                            </button>
                            <span className="text-gray-850 font-bold select-text">
                              {activeBotFlows.find(f => f.id === newKeywordReplyFlowId)?.name || 'Flujo seleccionado'}
                            </span>
                          </div>
                          <span className="text-gray-400 text-[10px]">▼</span>
                        </div>
                      ) : (
                        <select
                          value={newKeywordReplyFlowId}
                          onChange={(e) => setNewKeywordReplyFlowId(e.target.value)}
                          className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-3 text-xs font-bold text-gray-800 focus:outline-none cursor-pointer"
                        >
                          <option value="">Seleccionar un flujo...</option>
                          {activeBotFlows.map(flow => (
                            <option key={flow.id} value={flow.id}>{flow.name}</option>
                          ))}
                        </select>
                      )}
                    </div>
                  ) : (
                    <div>
                      <textarea
                        rows={4}
                        value={newKeywordReplyText}
                        onChange={(e) => setNewKeywordReplyText(e.target.value)}
                        placeholder="Escriba el mensaje de respuesta..."
                        className="w-full bg-white border border-gray-250 rounded-xl p-4 text-xs font-semibold focus:outline-none focus:border-indigo-500/80 transition-all text-gray-850 resize-none"
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-gray-50 border-t border-gray-150 px-6 py-4 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddKeywordModal(false)
                    setEditingKeywordId(null)
                    setNewKeywordTrigger('')
                    setNewKeywordReplyText('')
                    setNewKeywordReplyFlowId('')
                  }}
                  className="bg-white border border-gray-250 hover:bg-gray-55 text-gray-700 px-4 py-2 rounded-xl text-xs font-bold transition-all border border-gray-300"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveKeyword}
                  className="bg-[#FFD400] hover:bg-[#e6be00] text-gray-900 px-5 py-2.5 rounded-xl text-xs font-extrabold shadow-md active:scale-95 transition-all"
                >
                  {editingKeywordId ? 'Guardar Cambios' : 'Añadir Palabra'}
                </button>
              </div>
            </div>
          </div>
        )}

        {isTriggerModalOpen && (
          <div className="nodrag fixed inset-0 bg-black/60 backdrop-blur-[2px] z-[9999] flex items-center justify-center p-4 select-text">
            <div className="bg-white rounded-2xl w-[460px] max-h-[90vh] flex flex-col shadow-2xl text-gray-800 border border-gray-100 overflow-hidden font-sans">

              <div className="flex justify-between items-center px-6 py-5 border-b border-gray-100 shrink-0 select-none">
                <span className="w-5" />
                <h3 className="text-sm font-bold text-gray-700 mx-auto">
                  {editingTriggerId ? 'Editar Disparador' : 'Nuevo Disparador de IA'}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsTriggerModalOpen(false)}
                  className="text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-lg hover:bg-gray-100"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveTrigger} className="flex-1 overflow-y-auto px-6 py-5 space-y-4 text-xs select-text">

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-700 block">Nombre</label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      maxLength={64}
                      value={trigName}
                      onChange={(e) => setTrigName(e.target.value)}
                      placeholder="Ej. Cotizar_alimentos"
                      className="w-full border border-gray-300 rounded-lg pl-3 pr-12 py-2.5 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 font-mono"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-gray-400 select-none">
                      {trigName.length}/64
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-700 block">¿Qué hace este disparador?</label>
                  <div className="relative">
                    <textarea
                      required
                      maxLength={300}
                      rows={3}
                      value={trigDesc}
                      onChange={(e) => setTrigDesc(e.target.value)}
                      placeholder="Ej. Permite al usuario cotizar canapes y coffebreack"
                      className="w-full border border-gray-300 rounded-lg pl-3 pr-14 py-2.5 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 font-sans resize-none"
                    />
                    <span className="absolute right-3 bottom-2 text-[10px] text-gray-400 select-none">
                      {trigDesc.length}/300
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-700 block">¿Qué datos recopilar?</label>

                  {selectedCufs.length > 0 && (
                    <div className="space-y-1.5 bg-gray-50 border border-gray-200 rounded-lg p-2.5">
                      {selectedCufs.map(field => (
                        <div key={field.key} className="bg-white border border-gray-200 rounded px-2.5 py-1.5 space-y-1">
                          <div className="flex justify-between items-center">
                            <span className="font-mono text-gray-700 font-bold">{field.key}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveCufParam(field.key)}
                              className="text-gray-400 hover:text-red-500 transition-colors"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                          <input
                            type="text"
                            value={field.question || ''}
                            onChange={(e) => handleUpdateCufQuestion(field.key, e.target.value)}
                            placeholder="Pregunta exacta para pedir este dato (opcional — vacío deja que la IA decida cómo preguntarlo)"
                            className="w-full border border-gray-200 rounded px-2 py-1 text-[11px] text-gray-700 bg-gray-50 focus:outline-none focus:border-indigo-400"
                          />
                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              onClick={() => handleToggleCufAiSearch(field.key)}
                              title="Antes de preguntarlo, intenta encontrarlo en lo que el cliente ya escribió en la conversación"
                              className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold transition-colors ${
                                field.aiSearch ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                              }`}
                            >
                              <Sparkles size={10} />
                              Buscar con IA
                            </button>
                            <select
                              value={field.validation || 'none'}
                              onChange={(e) => handleUpdateCufValidation(field.key, e.target.value)}
                              title="Formato que debe cumplir la respuesta — si no calza, se le vuelve a preguntar al cliente"
                              className="border border-gray-200 rounded px-1.5 py-1 text-[10px] text-gray-600 bg-white focus:outline-none cursor-pointer"
                            >
                              <option value="none">Sin validar</option>
                              <option value="phone">Teléfono</option>
                              <option value="email">Correo</option>
                              <option value="number">Número</option>
                            </select>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {showAddCufSelect ? (
                    <div className="flex gap-2">
                      <select
                        onChange={(e) => handleAddCufParam(e.target.value)}
                        defaultValue=""
                        className="flex-1 border border-gray-300 rounded-lg px-2 py-1.5 text-xs text-gray-700 bg-white focus:outline-none cursor-pointer"
                      >
                        <option value="">-- Seleccionar Campo --</option>
                        {cufs
                          .filter(c => !selectedCufs.some(f => f.key === c.key))
                          .map(c => (
                            <option key={c.key} value={c.key}>{c.key}</option>
                          ))
                        }
                      </select>
                      <button
                        type="button"
                        onClick={() => setShowAddCufSelect(false)}
                        className="px-3 py-1.5 border border-gray-300 rounded-lg text-gray-500 hover:bg-gray-50 text-xs font-semibold"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowAddCufSelect(true)}
                      className="w-full py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-lg border border-dashed border-gray-300 transition-colors flex items-center justify-center gap-1.5"
                    >
                      Añadir Nuevo
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-700 block">¿Qué flujo se desencadena?</label>
                  <select
                    value={trigTargetNode}
                    onChange={(e) => setTrigTargetNode(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 cursor-pointer"
                  >
                    <option value="">-- Seleccionar Flujo --</option>
                    {activeBotFlows.map(f => (
                      <option key={f.id} value={f.id}>{f.name}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-700 block">
                    ¿Qué mensaje se emite? <span className="text-gray-400 font-normal select-none">(Opcional)</span>
                  </label>
                  <input
                    type="text"
                    value={trigOutputMessage}
                    onChange={(e) => setTrigOutputMessage(e.target.value)}
                    placeholder="Ha reservado una cita con éxito."
                    className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500"
                  />
                </div>

              </form>

              <div className="flex justify-between items-center px-6 py-4 border-t border-gray-100 bg-white shrink-0 select-none">
                <button
                  type="button"
                  onClick={() => setIsTriggerModalOpen(false)}
                  className="px-5 py-2.5 border border-gray-300 rounded-xl text-xs font-semibold text-gray-600 bg-white hover:bg-gray-50 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveTrigger}
                  className="px-6 py-2.5 bg-[#FFD400] hover:bg-[#E2B20F] text-white font-bold text-xs rounded-xl shadow transition-colors"
                >
                  Continuar
                </button>
              </div>

            </div>
          </div>
        )}

      </main>
    </div>
  )
}
