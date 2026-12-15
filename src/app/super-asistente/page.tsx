'use client'

import PlanGate from '@/components/PlanGate'
import { SUPERASSISTANT_TEMPLATE_CASES, getSuperassistantTemplate, countTemplateVars, type SuperassistantTemplateCase, type SuggestedTemplate } from '@/lib/superassistantTemplates'
import { useEffect, useState, useMemo } from 'react'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore } from '@/lib/store'
import { ContactAvatar, contactDisplayName } from '@/components/ContactAvatar'
import { getAvailableProviders, getProvider } from '@/lib/aiProviders'
import { isDemoMode } from '@/lib/demoMode'
import { LifeBuoy, Search, X, UserPlus, Bell } from 'lucide-react'
import { isHumanCommReviewOn, type ProviderContactRule, type ProviderContactRules } from '@/lib/providerContactRules'
import ProviderRuleEditor, { type WaTemplate } from '@/components/ProviderRuleEditor'

const PROVIDER_TAG = 'Proveedor/Empleado'

const ROLE_TAG_PREFIX = 'Rol: '
function contactRoleTag(tags: string[] | undefined): string | null {
  return (tags || []).find(t => t.startsWith(ROLE_TAG_PREFIX)) || null
}

function SuperAsistentePageInner() {
  const { bots, activeBotId, flows, contacts, updateBotSettings, updateContactTags } = useChatbotStore()
  const activeBot = bots.find(b => b.id === activeBotId)
  const activeBotFlows = Object.values(flows || {}).filter(flow => flow.bot_id === activeBotId)

  const [providerFallbackFlow, setProviderFallbackFlow] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [knowledgeSearch, setKnowledgeSearch] = useState('')
  const [creatingCase, setCreatingCase] = useState<SuperassistantTemplateCase | null>(null)
  const [templateResults, setTemplateResults] = useState<Partial<Record<SuperassistantTemplateCase, { ok: boolean; message: string }>>>({})

  const [allTemplates, setAllTemplates] = useState<WaTemplate[]>([])
  const [allTemplatesLoading, setAllTemplatesLoading] = useState(false)
  const [allTemplatesError, setAllTemplatesError] = useState('')
  const [testCase, setTestCase] = useState<SuperassistantTemplateCase>('nuevaPregunta')
  const [testPhone, setTestPhone] = useState('')
  const [sendingTest, setSendingTest] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [newRoleName, setNewRoleName] = useState('')
  const [expandedRuleContactId, setExpandedRuleContactId] = useState<string | null>(null)
  const [waTemplates, setWaTemplates] = useState<WaTemplate[]>([])
  const [waTemplatesLoading, setWaTemplatesLoading] = useState(false)
  const [waTemplatesError, setWaTemplatesError] = useState('')
  const [migratingLearnings, setMigratingLearnings] = useState(false)
  const [migrateResult, setMigrateResult] = useState<{ ok: boolean; message: string } | null>(null)

  const [recoveringLearnings, setRecoveringLearnings] = useState(false)
  const [recoverResult, setRecoverResult] = useState<{ ok: boolean; message: string } | null>(null)

  const [showNewContactForm, setShowNewContactForm] = useState(false)
  const [newContactName, setNewContactName] = useState('')
  const [newContactPhone, setNewContactPhone] = useState('')
  const [newContactRole, setNewContactRole] = useState('')
  const [creatingContact, setCreatingContact] = useState(false)
  const [createContactError, setCreateContactError] = useState('')
  const [lastAddedContactName, setLastAddedContactName] = useState('')

  useEffect(() => {
    const settings = activeBot?.settings || {}
    setProviderFallbackFlow(
      settings.providerFallbackFlow && activeBotFlows.some(f => f.id === settings.providerFallbackFlow)
        ? settings.providerFallbackFlow
        : ''
    )
    setSaved(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBotId])

  async function handleSaveFlow() {
    if (!activeBotId || saving) return
    setSaving(true)
    const ok = await updateBotSettings(activeBotId, { providerFallbackFlow })
    setSaving(false)
    if (ok) {
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    }
  }

  const myContacts = useMemo(
    () => (contacts || []).filter(c => !c.bot_id || c.bot_id === activeBotId),
    [contacts, activeBotId]
  )
  const taggedContacts = useMemo(
    () => myContacts.filter(c => (c.tags || []).includes(PROVIDER_TAG)),
    [myContacts]
  )
  const searchResults = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    if (!q) return []
    return myContacts
      .filter(c => contactDisplayName(c).toLowerCase().includes(q) || (c.whatsapp_id || '').toLowerCase().includes(q))
      .slice(0, 30)
  }, [myContacts, searchTerm])

  function toggleProvider(contact: { id: string; tags?: string[] }) {
    const isProvider = (contact.tags || []).includes(PROVIDER_TAG)

    const tags = isProvider
      ? (contact.tags || []).filter(t => t !== PROVIDER_TAG && !t.startsWith(ROLE_TAG_PREFIX))
      : [...(contact.tags || []), PROVIDER_TAG]
    updateContactTags(contact.id, tags)
  }

  const providerRules: ProviderContactRules = (activeBot?.settings?.providerContactRules && typeof activeBot.settings.providerContactRules === 'object')
    ? activeBot.settings.providerContactRules
    : {}

  async function openRuleEditor(contactId: string) {
    setExpandedRuleContactId(prev => (prev === contactId ? null : contactId))
    if (waTemplates.length > 0 || waTemplatesLoading || !activeBotId) return
    setWaTemplatesLoading(true)
    setWaTemplatesError('')
    try {
      const res = await fetch(`/api/whatsapp/templates?botId=${activeBotId}`)
      const data = await res.json()
      if (!res.ok) setWaTemplatesError(data.error || 'No se pudieron cargar las plantillas de Meta.')
      else setWaTemplates((data.templates || []).filter((t: WaTemplate) => t.status === 'APPROVED'))
    } catch {
      setWaTemplatesError('No se pudieron cargar las plantillas de Meta.')
    }
    setWaTemplatesLoading(false)
  }

  async function createProviderTemplate(def: { name: string; bodyText: string; bodyExample: string[] }): Promise<string> {
    if (!activeBotId) throw new Error('Elige un bot primero.')
    const res = await fetch('/api/whatsapp/templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botId: activeBotId, language: 'es_MX', category: 'UTILITY', ...def })
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'No se pudo crear la plantilla.')
    return data.status || 'PENDING'
  }

  function saveProviderRule(contactId: string, rule: ProviderContactRule | null) {
    if (!activeBotId) return
    const next = { ...providerRules }
    if (rule) next[contactId] = rule
    else delete next[contactId]
    updateBotSettings(activeBotId, { providerContactRules: next })
    if (!rule) setExpandedRuleContactId(null)
  }

  const [humanCommHintFor, setHumanCommHintFor] = useState<string | null>(null)
  function toggleHumanComm(contactId: string) {
    const rule = providerRules[contactId]
    if (!rule || !String(rule.when || '').trim()) {
      setHumanCommHintFor(contactId)
      if (expandedRuleContactId !== contactId) openRuleEditor(contactId)
      return
    }
    setHumanCommHintFor(null)
    saveProviderRule(contactId, { ...rule, humanComm: rule.humanComm !== true })
  }

  function setPriceMarkupPercent(contactId: string, raw: string) {
    const rule = providerRules[contactId]
    if (!rule || rule.humanComm !== true) return
    const value = Math.min(1000, Math.max(0, Number(raw.replace(',', '.')) || 0))
    const { priceMarkupPercent: _old, ...rest } = rule
    saveProviderRule(contactId, value > 0 ? { ...rest, priceMarkupPercent: value } : rest)
  }

  function toggleHumanCommReview(contactId: string) {
    const rule = providerRules[contactId]
    if (!rule || rule.humanComm !== true) return
    const { humanCommConsultFirst: _legacy, ...rest } = rule
    saveProviderRule(contactId, { ...rest, humanCommReview: !isHumanCommReviewOn(rule) })
  }

  function toggleQuotesOnly(contactId: string) {
    const rule = providerRules[contactId]
    if (!rule || rule.humanComm !== true) return
    const { allowOrderChanges: _old, ...rest } = rule
    saveProviderRule(contactId, rule.allowOrderChanges === true ? rest : { ...rest, allowOrderChanges: true })
  }

  const roles: string[] = Array.isArray(activeBot?.settings?.superasistenteRoles) ? activeBot!.settings.superasistenteRoles : []

  function addRole() {
    const name = newRoleName.trim()
    if (!activeBotId || !name || roles.includes(name)) return
    updateBotSettings(activeBotId, { superasistenteRoles: [...roles, name] })
    setNewRoleName('')
  }

  function removeRole(name: string) {
    if (!activeBotId) return
    updateBotSettings(activeBotId, { superasistenteRoles: roles.filter(r => r !== name) })
  }

  function setContactRole(contact: { id: string; tags?: string[] }, role: string) {
    const tags = (contact.tags || []).filter(t => !t.startsWith(ROLE_TAG_PREFIX))
    if (role) tags.push(`${ROLE_TAG_PREFIX}${role}`)
    updateContactTags(contact.id, tags)
  }

  async function handleCreateProviderContact(e: React.FormEvent) {
    e.preventDefault()
    if (!newContactName.trim() || !newContactPhone.trim() || !activeBotId || creatingContact) return
    setCreateContactError('')

    let generatedWhatsappId = newContactPhone.replace(/\D/g, '')
    if (generatedWhatsappId.startsWith('521') && generatedWhatsappId.length === 13) {
      generatedWhatsappId = `52${generatedWhatsappId.slice(3)}`
    }
    if (generatedWhatsappId.length === 10) generatedWhatsappId = `52${generatedWhatsappId}`
    if (generatedWhatsappId.length < 8 || generatedWhatsappId.length > 15) {
      setCreateContactError('El teléfono no parece válido.')
      return
    }

    const tags = [PROVIDER_TAG, ...(newContactRole ? [`${ROLE_TAG_PREFIX}${newContactRole}`] : [])]
    const nameToSave = newContactName.trim()
    setCreatingContact(true)
    setLastAddedContactName('')

    const tempId = 'temp-' + Math.random().toString(36).substring(2, 7)
    useChatbotStore.setState((state) => ({
      contacts: [...(state.contacts || []), {
        id: tempId,
        first_name: nameToSave,
        last_name: '',
        email: '',
        whatsapp_id: generatedWhatsappId,
        tags,
        variables: {},
        assigned_admin: 'Sin asignar',
        channel: 'whatsapp' as const,
        bot_id: activeBotId
      }]
    }))

    setNewContactName('')
    setNewContactPhone('')
    setLastAddedContactName(nameToSave)

    if (isDemoMode()) { setCreatingContact(false); return }

    try {
      const { supabase } = await import('@/lib/supabase')
      const { data, error } = await supabase
        .from('contacts')
        .insert({ first_name: nameToSave, last_name: '', whatsapp_id: generatedWhatsappId, tags, variables: {}, bot_id: activeBotId })
        .select()
      if (error) {
        console.error('Error creating provider contact:', error)
        useChatbotStore.setState((state) => ({ contacts: (state.contacts || []).filter(c => c.id !== tempId) }))
        setCreateContactError('No se pudo crear el contacto — revisa si ese teléfono ya existe.')
        setLastAddedContactName('')
      } else if (data && data.length > 0) {
        const saved = data[0]
        useChatbotStore.setState((state) => ({
          contacts: (state.contacts || []).map(c => c.id === tempId ? { ...c, id: saved.id } : c)
        }))
      }
    } catch (err) {
      console.error('Exception creating provider contact:', err)
      useChatbotStore.setState((state) => ({ contacts: (state.contacts || []).filter(c => c.id !== tempId) }))
    } finally {
      setCreatingContact(false)
    }
  }

  const aiToolsSettings: Record<string, any> = activeBot?.settings?.aiTools || {}
  const aiToolsModels: Record<string, { provider?: string; model?: string }> = activeBot?.settings?.aiToolsModels || {}
  const availableAiProviders = getAvailableProviders(activeBot?.settings)
  const hasAnyAiProvider = availableAiProviders.length > 0
  const superasistenteOn = !!aiToolsSettings.superasistente
  const superasistenteRecipients: string[] = Array.isArray(aiToolsSettings.superasistenteRecipients) ? aiToolsSettings.superasistenteRecipients : []
  const superasistenteLearnings: any[] = Array.isArray(activeBot?.settings?.superasistenteLearnings) ? activeBot!.settings.superasistenteLearnings : []

  const legacyLearningsCount = useMemo(() => superasistenteLearnings.filter(l => !l.guideline && (l.question || l.reply)).length, [superasistenteLearnings])
  const filteredLearnings = useMemo(() => {
    const q = knowledgeSearch.trim().toLowerCase()
    const sorted = [...superasistenteLearnings].reverse()
    if (!q) return sorted
    return sorted.filter((l: any) =>
      String(l.guideline || '').toLowerCase().includes(q) ||
      String(l.question || '').toLowerCase().includes(q) ||
      String(l.guidance || '').toLowerCase().includes(q) ||
      String(l.reply || '').toLowerCase().includes(q)
    )
  }, [superasistenteLearnings, knowledgeSearch])
  const admins: any[] = activeBot?.settings?.admins || []

  function toggleAiTool(key: string, value: any) {
    if (!activeBotId) return
    updateBotSettings(activeBotId, { aiTools: { ...aiToolsSettings, [key]: value } })
  }
  function updateSuperasistenteModel(updates: Partial<{ provider: string; model: string }>) {
    if (!activeBotId) return
    updateBotSettings(activeBotId, {
      aiToolsModels: { ...aiToolsModels, superasistente: { ...(aiToolsModels.superasistente || {}), ...updates } }
    })
  }

  async function loadAllTemplates() {
    if (!activeBotId) return
    setAllTemplatesLoading(true)
    setAllTemplatesError('')
    try {
      const res = await fetch(`/api/whatsapp/templates?botId=${activeBotId}`)
      const data = await res.json()
      if (!res.ok) setAllTemplatesError(data.error || 'No se pudieron cargar las plantillas de Meta.')
      else setAllTemplates(data.templates || [])
    } catch {
      setAllTemplatesError('No se pudieron cargar las plantillas de Meta.')
    }
    setAllTemplatesLoading(false)
  }
  useEffect(() => {
    setAllTemplates([])
    if (activeBotId && !isDemoMode()) loadAllTemplates()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBotId])

  function chooseTemplate(caseId: SuperassistantTemplateCase, value: string) {
    const current = (aiToolsSettings.superasistenteTemplates && typeof aiToolsSettings.superasistenteTemplates === 'object') ? aiToolsSettings.superasistenteTemplates : {}
    const next = { ...current }
    if (!value) delete next[caseId]
    else {
      const [name, language] = value.split('|')
      next[caseId] = { name, language }
    }
    toggleAiTool('superasistenteTemplates', next)
  }

  async function handleCreateSuggested(caseId: SuperassistantTemplateCase, template?: SuggestedTemplate) {
    const suggested = template || SUPERASSISTANT_TEMPLATE_CASES.find(c => c.id === caseId)?.suggested
    if (!activeBotId || creatingCase || !suggested) return
    setCreatingCase(caseId)
    setTemplateResults(r => ({ ...r, [caseId]: undefined }))
    try {
      const res = await fetch('/api/whatsapp/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: activeBotId, ...suggested })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo crear la plantilla.')
      setTemplateResults(r => ({ ...r, [caseId]: { ok: true, message: `Plantilla enviada a Meta para revisión (estado: ${data.status || 'PENDING'}). Suele tardar minutos u horas en aprobarse.` } }))
      loadAllTemplates()
    } catch (err: any) {
      setTemplateResults(r => ({ ...r, [caseId]: { ok: false, message: err.message || 'No se pudo crear la plantilla.' } }))
    } finally {
      setCreatingCase(null)
    }
  }

  async function handleSendTest() {
    if (!activeBotId || sendingTest || !testPhone.trim()) return
    setSendingTest(true)
    setTestResult(null)
    try {
      const res = await fetch('/api/whatsapp/send-test-template', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: activeBotId, to: testPhone, caseId: testCase })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo mandar el mensaje de prueba.')
      setTestResult({ ok: true, message: '✅ Mensaje de prueba enviado — revisa ese WhatsApp.' })
    } catch (err: any) {
      setTestResult({ ok: false, message: err.message || 'No se pudo mandar el mensaje de prueba.' })
    } finally {
      setSendingTest(false)
    }
  }

  async function handleMigrateLearnings() {
    if (!activeBotId || migratingLearnings) return
    setMigratingLearnings(true)
    setMigrateResult(null)
    try {
      const res = await fetch('/api/superasistente/migrate-learnings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: activeBotId })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo convertir lo guardado.')
      setMigrateResult({
        ok: true,
        message: data.alreadyDone
          ? 'No había nada por convertir.'
          : `Listo — ${data.migrated} convertidas a línea guía${data.dropped > 0 ? `, ${data.dropped} descartadas por no traer una regla general reutilizable` : ''}.`
      })
    } catch (err: any) {
      setMigrateResult({ ok: false, message: err.message || 'No se pudo convertir lo guardado.' })
    } finally {
      setMigratingLearnings(false)
    }
  }

  async function handleRecoverLearnings() {
    if (!activeBotId || recoveringLearnings) return
    setRecoveringLearnings(true)
    setRecoverResult(null)
    let recovered = 0, duplicates = 0, processed = 0
    let cursor: string | null = null
    try {
      for (let round = 0; round < 200; round++) {
        const res: Response = await fetch('/api/superasistente/recover-learnings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ botId: activeBotId, ...(cursor ? { cursor } : {}) })
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'No se pudieron recuperar los aprendizajes.')
        recovered += data.recovered || 0
        duplicates += data.duplicates || 0
        processed += data.processed || 0
        setRecoverResult({ ok: true, message: `Revisando… ${processed} respuestas revisadas, ${recovered} aprendizajes recuperados, ${duplicates} ya estaban.${data.remaining ? ` Faltan ${data.remaining}.` : ''}` })
        if (!data.processed || !data.remaining) break
        cursor = data.nextCursor
      }
      setRecoverResult({ ok: true, message: `Listo — ${recovered} aprendizajes recuperados (${duplicates} no se agregaron porque ya estaban) de ${processed} respuestas revisadas.` })
    } catch (err: any) {
      setRecoverResult({ ok: false, message: `${err.message || 'No se pudieron recuperar los aprendizajes.'}${recovered ? ` (se alcanzaron a recuperar ${recovered}; vuelve a apretar para seguir)` : ''}` })
    } finally {
      setRecoveringLearnings(false)
    }
  }

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Header />
      <Sidebar />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-4 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)] relative z-10 select-none">
        <div className="bg-white rounded-[24px] border border-gray-100 shadow-xl p-8 text-gray-800 space-y-8 relative z-10 max-w-3xl">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight text-gray-900">
              <LifeBuoy size={22} className="text-teal-600" />
              Súper Asistente
            </h1>
            <p className="mt-1 max-w-xl text-xs text-gray-500">
              Configura cómo responde el bot a proveedores y empleados, por separado de tus
              clientes. Las conversaciones en vivo se ven en la pestaña "Asistente" de la
              Bandeja de Entrada — esta página es solo para configurarlo.
            </p>
          </div>

          <div className="space-y-3 rounded-2xl border border-gray-150 p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-xs font-bold text-gray-900">Cuando el bot no sabe responder</h2>
                <p className="mt-1 max-w-xl text-xs leading-relaxed text-gray-450">
                  En vez de canalizar la conversación con un asesor, el bot le avisa al cliente
                  que está revisando/consultando para darle la mejor respuesta (sin pausarse ni
                  transferir la conversación) y te notifica a ti. Tu respuesta, desde el botón
                  "Superasistente" de esa conversación en el Inbox, se usa para contestarle al
                  cliente en ese momento Y queda guardada para que la IA la recuerde sola en
                  conversaciones futuras parecidas.
                </p>
              </div>
              <label
                className={`relative inline-flex shrink-0 items-center ${hasAnyAiProvider ? 'cursor-pointer' : 'cursor-not-allowed'}`}
                title={hasAnyAiProvider ? undefined : 'Conecta una cuenta de IA en Ajustes para activar esta herramienta'}
              >
                <input
                  type="checkbox"
                  checked={superasistenteOn}
                  disabled={!hasAnyAiProvider}
                  onChange={(e) => toggleAiTool('superasistente', e.target.checked)}
                  className="peer sr-only"
                />
                <div className="peer h-6 w-11 rounded-full bg-gray-200 after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:border after:border-gray-300 after:bg-white after:transition-all after:content-[''] peer-checked:bg-[#FFD400] peer-checked:after:translate-x-full peer-checked:after:border-white peer-focus:outline-none peer-disabled:cursor-not-allowed"></div>
              </label>
            </div>

            {hasAnyAiProvider && superasistenteOn && (() => {
              const saved = aiToolsModels.superasistente
              const selectedProvider = availableAiProviders.find(p => p.id === saved?.provider) || availableAiProviders[0]
              const selectedModel = (saved?.provider === selectedProvider.id && saved?.model) ? saved.model : (selectedProvider.toolDefaultModel || selectedProvider.defaultModel)
              return (
                <div className="space-y-3 border-t border-gray-100 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="shrink-0 text-[9.5px] font-bold uppercase tracking-wider text-gray-400">Modelo de IA:</span>
                    <select
                      value={selectedProvider.id}
                      onChange={(e) => {
                        const p = getProvider(e.target.value)
                        updateSuperasistenteModel({ provider: e.target.value, model: p?.toolDefaultModel || p?.defaultModel })
                      }}
                      className="cursor-pointer rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-[10.5px] font-bold text-gray-700 focus:border-indigo-400 focus:outline-none"
                    >
                      {availableAiProviders.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                    </select>
                    <select
                      value={selectedModel}
                      onChange={(e) => updateSuperasistenteModel({ model: e.target.value })}
                      className="max-w-[220px] cursor-pointer rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-[10.5px] font-bold text-gray-700 focus:border-indigo-400 focus:outline-none"
                    >
                      {selectedProvider.models.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                    </select>
                  </div>

                  <div>
                    <label className="text-[9px] font-bold uppercase tracking-wider text-gray-455">¿A quién le llega el aviso?</label>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {admins.length === 0 && (
                        <p className="text-[10px] italic text-gray-400">No hay administradores configurados todavía — agrégalos en Ajustes → Administradores.</p>
                      )}
                      {admins.map((admin: any) => {
                        const checked = superasistenteRecipients.includes(admin.name)
                        return (
                          <label key={admin.id} className={`flex cursor-pointer select-none items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[10.5px] font-semibold transition-colors ${checked ? 'border-teal-300 bg-teal-50 text-teal-700' : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'}`}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...superasistenteRecipients, admin.name]
                                  : superasistenteRecipients.filter(n => n !== admin.name)
                                toggleAiTool('superasistenteRecipients', next)
                              }}
                              className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                            />
                            {admin.name}
                          </label>
                        )
                      })}
                    </div>
                    {superasistenteRecipients.length === 0 && (
                      <p className="mt-1.5 text-[10px] font-semibold text-amber-700">Falta elegir a quién avisar — sin destinatarios, nadie se entera de que el bot necesita ayuda.</p>
                    )}
                  </div>

                  <div>
                    <label className="flex cursor-pointer select-none items-center gap-2 text-[11px] font-semibold text-gray-700">
                      <input
                        type="checkbox"
                        checked={aiToolsSettings.superasistenteReminders === true}
                        onChange={(e) => toggleAiTool('superasistenteReminders', e.target.checked)}
                        className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                      />
                      Recordar si nadie responde en
                      <select
                        value={String(aiToolsSettings.superasistenteReminderMinutes || 60)}
                        onChange={(e) => toggleAiTool('superasistenteReminderMinutes', Number(e.target.value))}
                        className="cursor-pointer rounded-lg border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[10.5px] font-bold text-gray-700 focus:border-indigo-400 focus:outline-none"
                      >
                        <option value="30">30 min</option>
                        <option value="60">1 hora</option>
                        <option value="120">2 horas</option>
                        <option value="300">5 horas</option>
                      </select>
                    </label>
                    <p className="mt-1 text-[10px] text-gray-400">
                      Si una consulta sigue sin respuesta, se les vuelve a avisar a las mismas personas en la aplicación (notificación, y correo o Telegram si lo tienen activado). Hasta 3 recordatorios por consulta, cada {Number(aiToolsSettings.superasistenteReminderMinutes || 60) >= 180 ? `${Math.round(Number(aiToolsSettings.superasistenteReminderMinutes) / 60)} horas` : '3 horas'}, y nunca entre 10 p.m. y 8 a.m. Si un asesor ya le contestó al cliente directo en el chat, la consulta se cierra sola.
                    </p>
                    {aiToolsSettings.superasistenteReminders === true && (
                      <label className="mt-1.5 flex cursor-pointer select-none items-center gap-2 text-[10.5px] font-semibold text-gray-600">
                        <input
                          type="checkbox"
                          checked={aiToolsSettings.superasistenteRemindersWhatsApp === true}
                          onChange={(e) => toggleAiTool('superasistenteRemindersWhatsApp', e.target.checked)}
                          className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                        />
                        También mandar los recordatorios por WhatsApp
                      </label>
                    )}
                  </div>

                </div>
              )
            })()}
          </div>

          {(() => {
            const quoteDraftsOn = aiToolsSettings.superasistenteQuoteDrafts === true
            const quoteDraftRecipients: string[] = Array.isArray(aiToolsSettings.superasistenteQuoteDraftRecipients) ? aiToolsSettings.superasistenteQuoteDraftRecipients : []
            const quoterAssistantMode = activeBot?.settings?.quoter?.assistantMode === true
            return (
              <div className="space-y-3 rounded-2xl border border-gray-150 p-6">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-xs font-bold text-gray-900">Cotizaciones en borrador por WhatsApp</h2>
                    <p className="mt-1 max-w-xl text-xs leading-relaxed text-gray-450">
                      Cuando el bot deja una cotización en borrador, te llega por WhatsApp con la foto
                      que se cotizó, el desglose y un botón "Enviar". Responde a ese mensaje con lo que
                      hay que cambiar ("quita el letrero", "son 3 guirnaldas") y te regresa la versión
                      corregida; cuando esté lista, toca "Enviar" y se le manda al cliente.
                    </p>
                  </div>
                  <label className="relative inline-flex shrink-0 cursor-pointer items-center">
                    <input
                      type="checkbox"
                      checked={quoteDraftsOn}
                      onChange={(e) => toggleAiTool('superasistenteQuoteDrafts', e.target.checked)}
                      className="peer sr-only"
                    />
                    <div className="peer h-6 w-11 rounded-full bg-gray-200 after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:border after:border-gray-300 after:bg-white after:transition-all after:content-[''] peer-checked:bg-[#FFD400] peer-checked:after:translate-x-full peer-checked:after:border-white peer-focus:outline-none peer-disabled:cursor-not-allowed"></div>
                  </label>
                </div>
                {quoteDraftsOn && (
                  <div className="space-y-2 border-t border-gray-100 pt-3">
                    {!quoterAssistantMode && (
                      <p className="text-[10px] font-semibold text-amber-700">El Cotizador no está en Modo asistente — sin borradores, esto no manda nada. Actívalo en Centro de IA → Herramientas → Cotizador.</p>
                    )}
                    <label className="text-[9px] font-bold uppercase tracking-wider text-gray-455">¿A quién le llega?</label>
                    <div className="flex flex-wrap gap-2">
                      {admins.map((admin: any) => {
                        const checked = quoteDraftRecipients.includes(admin.name)
                        const reachable = !!admin.phone && !!admin.notifyChannels?.whatsapp
                        return (
                          <label
                            key={admin.id}
                            title={reachable ? undefined : 'Sin teléfono o sin el canal WhatsApp activo en Ajustes → Administradores — no le llegaría.'}
                            className={`flex cursor-pointer select-none items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[10.5px] font-semibold transition-colors ${checked ? 'border-teal-300 bg-teal-50 text-teal-700' : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'} ${reachable ? '' : 'opacity-60'}`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => toggleAiTool('superasistenteQuoteDraftRecipients', e.target.checked ? [...quoteDraftRecipients, admin.name] : quoteDraftRecipients.filter(n => n !== admin.name))}
                              className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                            />
                            {admin.name}{reachable ? '' : ' (sin WhatsApp)'}
                          </label>
                        )
                      })}
                    </div>
                    {quoteDraftRecipients.length === 0 && (
                      <p className="text-[10px] font-semibold text-amber-700">Falta elegir a quién le llega.</p>
                    )}
                    <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-gray-150 bg-gray-50 px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={aiToolsSettings.superasistenteQuoteDraftReminders === true}
                        onChange={(e) => toggleAiTool('superasistenteQuoteDraftReminders', e.target.checked)}
                        className="mt-0.5 rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                      />
                      <span className="text-[10.5px] leading-relaxed text-gray-600">
                        <span className="font-bold text-gray-800">Recordar si nadie la envía.</span> Si un borrador lleva 30 min sin que nadie lo corrija ni lo envíe, se les recuerda en la aplicación (y otra vez 1 h 30 min después, máximo 2 veces; nunca de 10 p.m. a 8 a.m.).
                      </span>
                    </label>
                    {aiToolsSettings.superasistenteQuoteDraftReminders === true && (
                      <label className="ml-6 flex cursor-pointer items-center gap-2 text-[10.5px] font-semibold text-gray-600">
                        <input
                          type="checkbox"
                          checked={aiToolsSettings.quoteDraftRemindersWhatsApp === true}
                          onChange={(e) => toggleAiTool('quoteDraftRemindersWhatsApp', e.target.checked)}
                          className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                        />
                        También recordar por WhatsApp (con el botón "Enviar")
                      </label>
                    )}
                    <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-gray-150 bg-gray-50 px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={Number(aiToolsSettings.quoteDraftAutoSendMinutes) > 0}
                        onChange={(e) => { if (!activeBotId) return; updateBotSettings(activeBotId, { aiTools: { ...aiToolsSettings, quoteDraftAutoSendMinutes: e.target.checked ? 120 : 0, ...(e.target.checked ? { quoteDraftAutoSendSince: new Date().toISOString() } : {}) } }) }}
                        className="mt-0.5 rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                      />
                      <span className="text-[10.5px] leading-relaxed text-gray-600">
                        <span className="font-bold text-gray-800">Mandarla sola si nadie la corrige.</span> Si un borrador lleva 2 horas sin que ningún asesor lo corrija ni lo envíe, se le manda al cliente tal como quedó (nunca de 10 p.m. a 8 a.m.). Aplica a las cotizaciones que se armen desde que se activa. No se manda sola si le falta cotizar algún elemento, si un asesor la está modificando o si un asesor ya le escribió al cliente.
                      </span>
                    </label>
                    <p className="text-[10px] leading-relaxed text-gray-400">
                      Si no le has escrito al bot en las últimas 24 horas, WhatsApp no permite el botón: te llega primero el aviso de Súper Asistente — respóndele "ver" y te manda la cotización completa con el botón.
                    </p>
                  </div>
                )}
              </div>
            )
          })()}

          {(() => {
            const goalOn = aiToolsSettings.assistantGoal === true
            const goalMaxTurns = Number(aiToolsSettings.assistantGoalMaxTurns) || 8
            const goalRecipients: string[] = Array.isArray(aiToolsSettings.superasistenteRecipients) ? aiToolsSettings.superasistenteRecipients : []
            return (
              <div className="space-y-3 rounded-2xl border border-gray-150 p-6">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-xs font-bold text-gray-900">Objetivo de asistente</h2>
                    <p className="mt-1 max-w-xl text-xs leading-relaxed text-gray-450">
                      En una conversación en Modo Bot, ponle un objetivo a Súper Asistente (por ejemplo
                      "consigue que mande la dirección y la fecha del evento" o "logra que confirme el anticipo")
                      y, si hace falta, el contexto. Él contesta al cliente con ese único fin; cuando lo logra
                      —o necesita a una persona— te avisa y devuelve el control. Se pone desde la conversación,
                      en el botón "🎯 Objetivo" junto al cuadro de Súper Asistente.
                    </p>
                  </div>
                  <label className="relative inline-flex shrink-0 cursor-pointer items-center">
                    <input
                      type="checkbox"
                      checked={goalOn}
                      onChange={(e) => toggleAiTool('assistantGoal', e.target.checked)}
                      className="peer sr-only"
                    />
                    <div className="peer h-6 w-11 rounded-full bg-gray-200 after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:border after:border-gray-300 after:bg-white after:transition-all after:content-[''] peer-checked:bg-teal-600 peer-checked:after:translate-x-full peer-checked:after:border-white peer-focus:outline-none"></div>
                  </label>
                </div>
                {goalOn && (
                  <div className="space-y-3 border-t border-gray-100 pt-3">
                    <div className="flex items-center gap-2">
                      <label className="text-[9px] font-bold uppercase tracking-wider text-gray-455">Máximo de mensajes por objetivo</label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={goalMaxTurns}
                        onChange={(e) => toggleAiTool('assistantGoalMaxTurns', Math.min(20, Math.max(1, Number(e.target.value) || 8)))}
                        className="w-16 rounded-lg border border-gray-200 px-2 py-1 text-xs"
                      />
                    </div>
                    <ul className="list-disc space-y-1 pl-4 text-[10px] leading-relaxed text-gray-400">
                      <li>Se pone en conversaciones en Modo Bot. Funciona con los mensajes que llegan por WhatsApp, Instagram y Messenger.</li>
                      <li>Se detiene solo si se llega al máximo de mensajes, si el cliente se molesta o pide a una persona, si pregunta algo que no se sabe, o si alguien pausa el bot. Ahí la conversación pasa a atención humana.</li>
                      <li>Los avisos de "objetivo cumplido" y "necesita ayuda" le llegan a {goalRecipients.length > 0 ? goalRecipients.join(', ') : 'los Propietarios'} (los mismos destinatarios de "Cuando el bot no sabe responder"), más quien lo puso.</li>
                    </ul>
                  </div>
                )}
              </div>
            )
          })()}

          {(() => {
            const phoneContextOn = aiToolsSettings.phoneContext === true
            return (
              <div className="space-y-3 rounded-2xl border border-gray-150 p-6">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-xs font-bold text-gray-900">Contexto telefónico</h2>
                    <p className="mt-1 max-w-xl text-xs leading-relaxed text-gray-450">
                      Cuando un asesor habló por teléfono con un cliente, le deja al bot lo que se habló
                      (fecha, lugar, servicios, precios acordados…) para que se base en eso y no le vuelva a
                      pedir los datos. Se pone desde la conversación, en el botón "📞 Contexto telefónico"
                      junto a "🎯 Objetivo". Queda también como nota interna.
                    </p>
                  </div>
                  <label className="relative inline-flex shrink-0 cursor-pointer items-center">
                    <input
                      type="checkbox"
                      checked={phoneContextOn}
                      onChange={(e) => toggleAiTool('phoneContext', e.target.checked)}
                      className="peer sr-only"
                    />
                    <div className="peer h-6 w-11 rounded-full bg-gray-200 after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:border after:border-gray-300 after:bg-white after:transition-all after:content-[''] peer-checked:bg-teal-600 peer-checked:after:translate-x-full peer-checked:after:border-white peer-focus:outline-none"></div>
                  </label>
                </div>
              </div>
            )
          })()}

          <div className="space-y-3 rounded-2xl border border-gray-150 p-6">
            <div>
              <h2 className="text-xs font-bold text-gray-900">Base de conocimiento</h2>
              <p className="mt-1 max-w-xl text-xs leading-relaxed text-gray-450">
                Cada vez que le das una respuesta a Superasistente (desde el Inbox o por
                WhatsApp), se guarda aquí como una línea guía general — sin fechas, nombres ni
                datos de esa conversación puntual — para que el bot la reutilice por su cuenta
                en conversaciones futuras parecidas, sin que tengas que hacer nada más.
              </p>
            </div>

            {legacyLearningsCount > 0 && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
                <p className="flex-1 text-[11px] leading-relaxed text-amber-800">
                  {legacyLearningsCount} respuesta{legacyLearningsCount === 1 ? '' : 's'} guardada{legacyLearningsCount === 1 ? '' : 's'} con el formato viejo (pregunta/respuesta tal cual, con datos de esa conversación) — conviértelas a línea guía general.
                </p>
                <button
                  type="button"
                  onClick={handleMigrateLearnings}
                  disabled={migratingLearnings}
                  className="shrink-0 rounded-xl bg-[#1b1b18] px-3 py-1.5 text-[10.5px] font-bold text-white transition-colors hover:bg-black disabled:opacity-50"
                >
                  {migratingLearnings ? 'Convirtiendo…' : 'Convertir a línea guía'}
                </button>
              </div>
            )}
            {migrateResult && (
              <p className={`text-[11px] font-semibold ${migrateResult.ok ? 'text-teal-700' : 'text-red-600'}`}>{migrateResult.message}</p>
            )}
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-150 bg-gray-50 p-3">
              <p className="flex-1 text-[11px] leading-relaxed text-gray-600">
                Ya no se borra ningún aprendizaje automáticamente, y no se guardan reglas que ya estén en la base. Si antes se perdieron aprendizajes por el límite de 200, se pueden volver a generar desde las respuestas del equipo guardadas en las conversaciones.
              </p>
              <button
                type="button"
                onClick={handleRecoverLearnings}
                disabled={recoveringLearnings}
                className="shrink-0 rounded-xl bg-[#1b1b18] px-3 py-1.5 text-[10.5px] font-bold text-white transition-colors hover:bg-black disabled:opacity-50"
              >
                {recoveringLearnings ? 'Recuperando…' : 'Recuperar aprendizajes borrados'}
              </button>
            </div>
            {recoverResult && (
              <p className={`text-[11px] font-semibold ${recoverResult.ok ? 'text-teal-700' : 'text-red-600'}`}>{recoverResult.message}</p>
            )}

            {superasistenteLearnings.length === 0 ? (
              <p className="text-[11px] italic text-gray-400">Todavía no hay nada guardado — en cuanto respondas una pregunta desde Superasistente, aparecerá aquí.</p>
            ) : (
              <>
                <div className="relative max-w-sm">
                  <input
                    type="text"
                    value={knowledgeSearch}
                    onChange={(e) => setKnowledgeSearch(e.target.value)}
                    placeholder="Buscar en lo aprendido..."
                    className="w-full rounded-xl border border-gray-200 bg-[#f8f9fa] py-2.5 pl-4 pr-10 text-xs placeholder:text-gray-400 focus:border-gray-300 focus:outline-none"
                  />
                  <Search className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                </div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
                  {filteredLearnings.length} de {superasistenteLearnings.length} línea{superasistenteLearnings.length === 1 ? '' : 's'} guía guardada{superasistenteLearnings.length === 1 ? '' : 's'}
                </p>
                <div className="max-h-96 space-y-2 overflow-y-auto rounded-xl border border-gray-100 p-2">
                  {filteredLearnings.length === 0 ? (
                    <p className="px-2 py-3 text-xs italic text-gray-400">Sin resultados.</p>
                  ) : (
                    filteredLearnings.map((l: any) => (
                      <div key={l.id} className="rounded-lg bg-gray-50 p-3 text-[11px]">
                        <p className="text-[9px] font-bold uppercase tracking-wide text-gray-400">
                          {l.createdAt ? new Date(l.createdAt).toLocaleString('es-MX') : ''}
                        </p>
                        {l.guideline ? (
                          <p className="mt-1 text-gray-700">{l.guideline}</p>
                        ) : (
                          <>
                            <p className="mt-1"><span className="font-bold text-gray-700">Pregunta del cliente:</span> <span className="text-gray-600">{l.question}</span></p>
                            {l.guidance && (
                              <p className="mt-1"><span className="font-bold text-gray-700">Tu guía:</span> <span className="text-gray-600">{l.guidance}</span></p>
                            )}
                            <p className="mt-1"><span className="font-bold text-gray-700">Respuesta usada:</span> <span className="text-gray-600">{l.reply}</span></p>
                          </>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>

          <div className="space-y-4 rounded-2xl border border-gray-150 p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xs font-bold text-gray-900">Plantillas de WhatsApp</h2>
                <p className="mt-1 max-w-xl text-xs leading-relaxed text-gray-450">
                  Si un administrador no le ha escrito al bot en las últimas 24 horas, WhatsApp solo
                  deja escribirle con una plantilla aprobada por Meta. Elige qué plantilla se usa en
                  cada caso. Si ya le escribió al bot, el aviso llega como mensaje normal.
                </p>
              </div>
              <button
                type="button"
                onClick={loadAllTemplates}
                disabled={allTemplatesLoading}
                className="shrink-0 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[10.5px] font-bold text-gray-600 hover:border-gray-300 disabled:opacity-50"
              >
                {allTemplatesLoading ? 'Cargando…' : 'Actualizar lista'}
              </button>
            </div>
            {allTemplatesError && <p className="text-[11px] font-semibold text-red-600">{allTemplatesError}</p>}

            {SUPERASSISTANT_TEMPLATE_CASES.map(c => {
              const chosen = getSuperassistantTemplate(activeBot?.settings, c.id)
              const explicit = !!aiToolsSettings.superasistenteTemplates?.[c.id]?.name
              const match = allTemplates.find(t => t.name === chosen.name && t.language === chosen.language)
              const body = match?.components?.find(x => x.type === 'BODY')?.text || ''
              const vars = countTemplateVars(body)
              const statusLabel = (st?: string) => st === 'APPROVED' ? 'aprobada' : st === 'PENDING' ? 'pendiente' : st === 'REJECTED' ? 'rechazada' : (st || '').toLowerCase()
              const suggestedExists = !!c.suggested && allTemplates.some(t => t.name === c.suggested!.name)
              const result = templateResults[c.id]
              return (
                <div key={c.id} className="space-y-2 rounded-xl border border-gray-100 bg-gray-50/60 p-3">
                  <div>
                    <p className="text-[11.5px] font-bold text-gray-800">{c.label}</p>
                    <p className="text-[10.5px] text-gray-500">{c.description}</p>
                  </div>
                  <select
                    value={explicit ? `${chosen.name}|${chosen.language}` : ''}
                    onChange={(e) => chooseTemplate(c.id, e.target.value)}
                    className="w-full cursor-pointer rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-gray-700 focus:border-indigo-400 focus:outline-none"
                  >
                    <option value="">
                      {c.id === 'cotizacionBorrador' ? `La misma que "Cuando el bot no sabe responder" (${chosen.name})` : `Sugerida: ${chosen.name}`}
                    </option>
                    {allTemplates.map(t => (
                      <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>
                        {t.name} · {t.language} · {statusLabel(t.status)}{t.category ? ` · ${String(t.category).toUpperCase()}` : ''}
                      </option>
                    ))}
                  </select>
                  <div className="rounded-lg bg-white p-2.5 text-[10.5px] text-gray-600">
                    {allTemplatesLoading ? (
                      <p className="italic text-gray-400">Cargando plantillas…</p>
                    ) : match ? (
                      <>
                        <p className={`font-bold ${match.status === 'APPROVED' ? 'text-teal-700' : match.status === 'REJECTED' ? 'text-red-600' : 'text-amber-700'}`}>
                          {chosen.name} — {statusLabel(match.status)}{match.status !== 'APPROVED' ? ' (no se puede usar hasta que Meta la apruebe)' : ''}
                        </p>
                        <p className="mt-1 whitespace-pre-line">{body}</p>
                        {match.category === 'MARKETING' && (
                          <p className="mt-1 font-semibold text-amber-700">
                            Meta la clasificó como MARKETING: a esas plantillas WhatsApp les limita cuántas recibe cada persona y muchas veces no las entrega (error 131049). Usa una de categoría UTILITY.
                          </p>
                        )}
                        {vars !== 2 && (
                          <p className="mt-1 font-semibold text-amber-700">
                            Esta plantilla tiene {vars} variable{vars === 1 ? '' : 's'}; este caso manda 2: {'{{1}}'} = {c.variables[0]}, {'{{2}}'} = {c.variables[1]}. Si no coinciden, Meta la rechaza al enviarla.
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="font-semibold text-amber-700">
                        "{chosen.name}" no existe en tu cuenta de WhatsApp todavía{c.suggested && c.suggested.name === chosen.name ? ' — créala con el botón de abajo' : ''}.
                      </p>
                    )}
                    <p className="mt-1 text-[10px] text-gray-400">Variables que manda este caso: {'{{1}}'} = {c.variables[0]}, {'{{2}}'} = {c.variables[1]}.</p>
                  </div>
                  {c.suggested && !suggestedExists && (
                    <button
                      type="button"
                      onClick={() => handleCreateSuggested(c.id)}
                      disabled={!!creatingCase}
                      className="rounded-xl bg-[#FFD400] px-3 py-1.5 text-[11px] font-bold text-black transition-all hover:bg-[#E2B20F] disabled:opacity-50"
                    >
                      {creatingCase === c.id ? 'Enviando a Meta…' : `Crear la sugerida (${c.suggested.name})`}
                    </button>
                  )}
                  {c.utilityAlternative && match?.category === 'MARKETING' && (() => {
                    const alt = c.utilityAlternative!
                    const altRow = allTemplates.find(t => t.name === alt.name)
                    return altRow ? (
                      <p className="text-[10.5px] font-semibold text-gray-600">
                        Ya existe "{alt.name}" ({statusLabel(altRow.status)}, {String(altRow.category || '').toUpperCase()}){altRow.status === 'APPROVED' ? ' — elígela en la lista de arriba.' : '.'}
                      </p>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleCreateSuggested(c.id, alt)}
                        disabled={!!creatingCase}
                        className="rounded-xl bg-[#FFD400] px-3 py-1.5 text-[11px] font-bold text-black transition-all hover:bg-[#E2B20F] disabled:opacity-50"
                      >
                        {creatingCase === c.id ? 'Enviando a Meta…' : `Crear versión de servicio (${alt.name})`}
                      </button>
                    )
                  })()}
                  {result && (
                    <p className={`text-[11px] font-semibold ${result.ok ? 'text-teal-700' : 'text-red-600'}`}>{result.message}</p>
                  )}
                </div>
              )
            })}

            <div className="border-t border-gray-100 pt-3">
              <p className="mb-2 text-[11px] text-gray-450">
                Manda una prueba de la plantilla elegida a cualquier número para confirmar que llega bien.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={testCase}
                  onChange={(e) => setTestCase(e.target.value as SuperassistantTemplateCase)}
                  className="cursor-pointer rounded-xl border border-gray-200 bg-white px-2 py-2 text-xs font-semibold text-gray-700 focus:outline-none"
                >
                  {SUPERASSISTANT_TEMPLATE_CASES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
                <input
                  type="text"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="Tu WhatsApp, ej. 5215512345678"
                  className="max-w-[220px] flex-1 rounded-xl border border-gray-200 bg-[#f8f9fa] px-3 py-2 text-xs placeholder:text-gray-400 focus:border-gray-300 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSendTest}
                  disabled={sendingTest || !testPhone.trim()}
                  className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-bold text-gray-700 hover:border-gray-300 disabled:opacity-50"
                >
                  {sendingTest ? 'Enviando…' : 'Enviar prueba'}
                </button>
              </div>
              {testResult && (
                <p className={`mt-2 text-[11px] font-semibold ${testResult.ok ? 'text-teal-700' : 'text-red-600'}`}>
                  {testResult.message}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-gray-150 p-6">
            <h2 className="text-xs font-bold text-gray-900">Flujo de respuesta</h2>
            <p className="text-xs leading-relaxed text-gray-450">
              Cuando un contacto marcado abajo como proveedor/empleado le escriba al bot por
              WhatsApp, se usará este flujo en vez del Flujo principal. Déjalo en blanco para
              usar el mismo Flujo principal.
            </p>
            <div className="flex items-center gap-3">
              <select
                value={providerFallbackFlow}
                onChange={(e) => setProviderFallbackFlow(e.target.value)}
                className="max-w-[280px] flex-1 cursor-pointer rounded-xl border border-gray-200 bg-[#f8f9fa] px-3 py-2 text-xs text-gray-800 focus:border-indigo-500/80 focus:outline-none"
              >
                <option value="">(Usar el Flujo principal)</option>
                {activeBotFlows.map(f => (
                  <option key={f.id} value={f.id}>
                    🟢 {f.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleSaveFlow}
                disabled={saving}
                className="rounded-xl bg-[#FFD400] px-4 py-2 text-xs font-bold text-black transition-all hover:bg-[#E2B20F] disabled:opacity-50"
              >
                {saving ? 'Guardando…' : saved ? '✓ Guardado' : 'Guardar'}
              </button>
            </div>
          </div>

          <div className="space-y-4 rounded-2xl border border-gray-150 p-6">
            <div>
              <h2 className="text-xs font-bold text-gray-900">Proveedores y empleados</h2>
              <p className="mt-1 text-xs leading-relaxed text-gray-450">
                Busca un contacto que ya te haya escrito por WhatsApp para marcarlo como
                proveedor o empleado, o agrega uno nuevo directo aquí abajo si todavía no
                existe como contacto (también puedes crearlo en{' '}
                <a href="/contacts" className="font-semibold underline">
                  Contactos
                </a>
                {' '}si prefieres).
              </p>
            </div>

            <div>
              <h3 className="mb-2 text-[10px] font-bold uppercase tracking-wide text-gray-400">Roles</h3>
              <p className="mb-2 text-xs leading-relaxed text-gray-450">
                Opcional — crea roles propios (ej. "Contador", "Proveedor de sonido") para
                organizar a tus proveedores y empleados. Es solo una etiqueta: no cambia a qué
                flujo responde el bot ni quién ve la conversación.
              </p>
              <div className="flex flex-wrap gap-2">
                {roles.map(role => (
                  <span key={role} className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1 text-[10.5px] font-semibold text-gray-700">
                    {role}
                    <button type="button" onClick={() => removeRole(role)} className="text-gray-400 hover:text-red-600">
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="text"
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addRole() } }}
                  placeholder="Nombre del rol..."
                  className="max-w-[200px] flex-1 rounded-xl border border-gray-200 bg-[#f8f9fa] px-3 py-1.5 text-xs placeholder:text-gray-400 focus:border-gray-300 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addRole}
                  disabled={!newRoleName.trim()}
                  className="rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-[11px] font-bold text-gray-700 hover:border-gray-300 disabled:opacity-50"
                >
                  Agregar
                </button>
              </div>
            </div>

            <div className="relative max-w-sm">
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por nombre o teléfono..."
                className="w-full rounded-xl border border-gray-200 bg-[#f8f9fa] py-2.5 pl-4 pr-10 text-xs placeholder:text-gray-400 focus:border-gray-300 focus:outline-none"
              />
              <Search className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            </div>

            {searchTerm.trim() && (
              <div className="max-h-64 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-100">
                {searchResults.length === 0 && (
                  <p className="px-4 py-3 text-xs italic text-gray-400">Sin resultados.</p>
                )}
                {searchResults.map(c => {
                  const isProvider = (c.tags || []).includes(PROVIDER_TAG)
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleProvider(c)}
                      className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-gray-50"
                    >
                      <div className="h-8 w-8 shrink-0"><ContactAvatar contact={c} fallbackClassName="bg-gray-100 text-[10px] font-bold text-gray-500" /></div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-gray-800">{contactDisplayName(c)}</p>
                        <p className="truncate text-[10px] text-gray-400">{c.whatsapp_id || c.email || ''}</p>
                      </div>
                      <span className={`shrink-0 rounded-lg px-2.5 py-1 text-[10px] font-bold ${isProvider ? 'bg-teal-50 text-teal-700' : 'bg-gray-100 text-gray-500'}`}>
                        {isProvider ? 'Quitar' : 'Agregar'}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}

            <div>
              {!showNewContactForm ? (
                <button
                  type="button"
                  onClick={() => setShowNewContactForm(true)}
                  className="flex items-center gap-1.5 text-[11px] font-bold text-teal-650 hover:text-teal-700"
                >
                  <UserPlus size={13} /> Agregar contacto nuevo
                </button>
              ) : (
                <form onSubmit={handleCreateProviderContact} className="space-y-2.5 rounded-xl border border-teal-150 bg-teal-50/50 p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-teal-700">Contacto nuevo</p>
                    <button
                      type="button"
                      onClick={() => { setShowNewContactForm(false); setLastAddedContactName(''); setCreateContactError('') }}
                      className="text-teal-400 hover:text-red-500"
                    >
                      <X size={14} />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      value={newContactName}
                      onChange={(e) => { setNewContactName(e.target.value); setLastAddedContactName(''); setCreateContactError('') }}
                      placeholder="Nombre"
                      required
                      className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[11px] text-gray-800 focus:border-teal-500/80 focus:outline-none"
                    />
                    <input
                      type="tel"
                      value={newContactPhone}
                      onChange={(e) => setNewContactPhone(e.target.value)}
                      placeholder="Teléfono (WhatsApp)"
                      required
                      className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[11px] text-gray-800 focus:border-teal-500/80 focus:outline-none"
                    />
                    <select
                      value={newContactRole}
                      onChange={(e) => setNewContactRole(e.target.value)}
                      className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[11px] text-gray-800 focus:outline-none"
                    >
                      <option value="">Sin rol</option>
                      {roles.map(r => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </div>
                  {createContactError && <p className="text-[10px] font-semibold text-red-600">{createContactError}</p>}
                  {lastAddedContactName && !createContactError && (
                    <p className="text-[10px] font-semibold text-teal-700">✓ "{lastAddedContactName}" agregado — puedes seguir agregando más.</p>
                  )}
                  <button
                    type="submit"
                    disabled={creatingContact}
                    className="flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-[10.5px] font-bold text-white transition-colors hover:bg-teal-500 disabled:opacity-50"
                  >
                    <UserPlus size={12} /> {creatingContact ? 'Agregando…' : 'Agregar y marcar'}
                  </button>
                </form>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-[10px] font-bold uppercase tracking-wide text-gray-400">
                {taggedContacts.length === 0 ? 'Todavía no hay ninguno marcado' : `${taggedContacts.length} marcado(s)`}
              </h3>
              {taggedContacts.length > 0 && (
                <div className="divide-y divide-gray-100 rounded-xl border border-gray-100">
                  {taggedContacts.map(c => {
                    const currentRoleTag = contactRoleTag(c.tags)
                    const currentRole = currentRoleTag ? currentRoleTag.slice(ROLE_TAG_PREFIX.length) : ''
                    return (
                      <div key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
                        <div className="h-8 w-8 shrink-0"><ContactAvatar contact={c} fallbackClassName="bg-gray-100 text-[10px] font-bold text-gray-500" /></div>
                        <div className="min-w-[140px] flex-1">
                          <p className="break-words text-xs font-semibold text-gray-800">
                            {contactDisplayName(c)}
                            {providerRules[c.id]?.humanComm === true ? (
                              <span className="ml-2 rounded-md bg-violet-50 px-1.5 py-0.5 align-middle text-[9px] font-bold text-violet-700">Comunicación humana</span>
                            ) : providerRules[c.id]?.enabled !== false && providerRules[c.id]?.when?.trim() && (
                              <span className="ml-2 rounded-md bg-teal-50 px-1.5 py-0.5 align-middle text-[9px] font-bold text-teal-700">Aviso activo</span>
                            )}
                          </p>
                          <p className="break-all text-[11px] font-medium text-gray-500">
                            {c.whatsapp_id ? `📱 ${c.whatsapp_id}` : (c.email || 'Sin teléfono ni correo guardado')}
                          </p>
                        </div>
                        <div className="ml-11 flex shrink-0 items-center gap-2 sm:ml-0">
                        <select
                          value={roles.includes(currentRole) ? currentRole : ''}
                          onChange={(e) => setContactRole(c, e.target.value)}
                          className="shrink-0 max-w-[130px] cursor-pointer rounded-lg border border-gray-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-gray-600 focus:border-indigo-400 focus:outline-none"
                        >
                          <option value="">Sin rol</option>
                          {currentRole && !roles.includes(currentRole) && (
                            <option value={currentRole}>{currentRole}</option>
                          )}
                          {roles.map(role => <option key={role} value={role}>{role}</option>)}
                        </select>
                        <button
                          type="button"
                          onClick={() => toggleHumanComm(c.id)}
                          title="Si el bot no sabe responder una duda de su caso, se la consulta a esta persona (una consulta por duda) y, cuando ella contesta, le responde al cliente 2 minutos después"
                          className={`flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-bold ${providerRules[c.id]?.humanComm === true ? 'bg-violet-600 text-white hover:bg-violet-500' : 'bg-violet-50 text-violet-700 hover:bg-violet-100'}`}
                        >
                          Comunicación humana{providerRules[c.id]?.humanComm === true ? ' ✓' : ''}
                        </button>
                        {providerRules[c.id]?.humanComm === true && (
                          <button
                            type="button"
                            onClick={() => toggleHumanCommReview(c.id)}
                            title="Activado: cuando esta persona conteste, la respuesta que el bot le redacta al cliente primero les llega a los administradores por WhatsApp para que la aprueben (botón Enviar) o la corrijan. Desactivado: se le manda al cliente 2 minutos después"
                            className={`flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-bold ${isHumanCommReviewOn(providerRules[c.id]) ? 'bg-violet-600 text-white hover:bg-violet-500' : 'bg-violet-50 text-violet-700 hover:bg-violet-100'}`}
                          >
                            Revisar lo que contestó {contactDisplayName(c)}{isHumanCommReviewOn(providerRules[c.id]) ? ' ✓' : ''}
                          </button>
                        )}
                        {providerRules[c.id]?.humanComm === true && (
                          <button
                            type="button"
                            onClick={() => toggleQuotesOnly(c.id)}
                            title="Activado (recomendado para proveedores): solo se le consultan cotizaciones y dudas sobre servicios (ej. ¿pueden hacer una barra de pizzas?). Ajustes o cambios a un pedido ya hecho, pagos, facturas o seguimiento se les pasan a los administradores. Desactivado: se le consulta todo lo de su caso"
                            className={`flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-bold ${providerRules[c.id]?.allowOrderChanges !== true ? 'bg-violet-600 text-white hover:bg-violet-500' : 'bg-violet-50 text-violet-700 hover:bg-violet-100'}`}
                          >
                            Solo cotizaciones y dudas de servicios{providerRules[c.id]?.allowOrderChanges !== true ? ' ✓' : ''}
                          </button>
                        )}
                        {providerRules[c.id]?.humanComm === true && (
                          <label
                            className="flex shrink-0 items-center gap-1 rounded-lg bg-violet-50 px-2 py-1 text-[10px] font-bold text-violet-700"
                            title="Cuando este proveedor da un precio, el bot le sube este porcentaje antes de dárselo al cliente (ej. 60: si el proveedor dice $10,000, al cliente le dice $16,000). Vacío = no sube nada"
                          >
                            % que se sube
                            <input
                              key={`${c.id}-${providerRules[c.id]?.priceMarkupPercent ?? ''}`}
                              type="number"
                              min={0}
                              max={1000}
                              step="any"
                              inputMode="decimal"
                              defaultValue={providerRules[c.id]?.priceMarkupPercent ?? ''}
                              onBlur={(e) => setPriceMarkupPercent(c.id, e.target.value)}
                              placeholder="0"
                              className="w-14 rounded-md border border-violet-200 bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-gray-800 focus:border-violet-400 focus:outline-none"
                            />
                          </label>
                        )}
                        <button
                          type="button"
                          onClick={() => openRuleEditor(c.id)}
                          title="Cuándo contactar a esta persona y con qué mensaje"
                          className="flex shrink-0 items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1 text-[10px] font-bold text-teal-700 hover:bg-teal-100"
                        >
                          <Bell size={11} /> Avisos
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleProvider(c)}
                          className="shrink-0 rounded-lg bg-red-50 px-2.5 py-1 text-[10px] font-bold text-red-600 hover:bg-red-100"
                        >
                          Quitar
                        </button>
                        </div>
                        {humanCommHintFor === c.id && (
                          <p className="w-full basis-full rounded-lg bg-violet-50 px-3 py-2 text-[11px] font-semibold text-violet-700">
                            Para activar Comunicación humana primero escribe y guarda abajo en qué caso se le consulta a {contactDisplayName(c)} (ej. "dudas sobre canapés") — luego vuelve a pulsar el botón.
                          </p>
                        )}
                        {expandedRuleContactId === c.id && (
                          <ProviderRuleEditor
                            key={c.id}
                            staffName={contactDisplayName(c)}
                            rule={providerRules[c.id]}
                            templates={waTemplates}
                            templatesError={waTemplatesError}
                            templatesLoading={waTemplatesLoading}
                            humanComm={providerRules[c.id]?.humanComm === true}
                            reviewFirst={isHumanCommReviewOn(providerRules[c.id])}
                            onCreateTemplate={createProviderTemplate}
                            onSave={(rule) => saveProviderRule(c.id, { ...rule, ...(providerRules[c.id]?.humanComm === true ? { humanComm: true, ...(isHumanCommReviewOn(providerRules[c.id]) ? { humanCommReview: true } : {}), ...(providerRules[c.id]?.priceMarkupPercent ? { priceMarkupPercent: providerRules[c.id]!.priceMarkupPercent } : {}), ...(providerRules[c.id]?.allowOrderChanges === true ? { allowOrderChanges: true } : {}) } : {}) })}
                            onClear={() => saveProviderRule(c.id, null)}
                          />
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}

export default function SuperAsistentePage() {
  return (
    <PlanGate feature="superAssistant">
      <SuperAsistentePageInner />
    </PlanGate>
  )
}
