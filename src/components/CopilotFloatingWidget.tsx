'use client'

import { usePlanAccess } from '@/lib/usePlanAccess'
import { useState, useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { usePathname, useRouter } from 'next/navigation'
import { X, Send, ChevronDown, ChevronRight } from 'lucide-react'
import { useChatbotStore } from '@/lib/store'
import { contactDisplayName } from '@/components/ContactAvatar'
import { buildCopilotBaseTools } from '@/lib/copilotTools'
import { resolveToolProviderModel, callAIProvider, callAIProviderWithTools, DEFAULT_COPILOT_PROMPT, COPILOT_ROLE_GUARD, COPILOT_INFORMATIC_TONE, type AIToolDefinition, type AIToolExecutor } from '@/lib/aiProviders'
import { selectRelevantCopilotBlocks } from '@/lib/cognitiveTools'
import { isPromiseMessage } from '@/lib/promisePending'
import { latestDismissByConversation } from '@/lib/pendingDismiss'
import { findAdminForUser, canAdminDismissPending } from '@/lib/adminPermissions'

const PUBLIC_PATH_PREFIXES = ['/booking', '/book/', '/s/', '/data-deletion', '/privacy', '/terms']

const TICK_MS = 30000

const REMINDER_INTERVAL_MS = 5 * 60000

const BOT_REVIEW_MAX_CONVERSATIONS = 25
const BOT_REVIEW_MAX_MESSAGES_PER_CONVERSATION = 20

interface PendingItem {
  conversationId: string
  contactName: string
  waitingMinutes: number
}

interface PendingSend {
  conversationId: string
  contactName: string
  text: string
}

interface BotReviewFlag {
  conversationId: string
  contactName: string
  reason: string
}

function extractJsonArray(raw: string): any[] {
  const trimmed = raw.trim()
  try {
    const parsed = JSON.parse(trimmed)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    const match = trimmed.match(/\[[\s\S]*\]/)
    if (!match) return []
    try {
      const parsed = JSON.parse(match[0])
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
}

function CopilotFloatingWidgetInner() {
  const pathname = usePathname()
  const router = useRouter()
  const currentUserEmail = useChatbotStore(s => s.currentUserEmail)
  const currentUserId = useChatbotStore(s => s.currentUserId)
  const activeBotId = useChatbotStore(s => s.activeBotId)
  const bots = useChatbotStore(s => s.bots)
  const conversations = useChatbotStore(s => s.conversations)
  const contacts = useChatbotStore(s => s.contacts)
  const messages = useChatbotStore(s => s.messages)
  const searchConversations = useChatbotStore(s => s.searchConversations)
  const sendMessage = useChatbotStore(s => s.sendMessage)
  const updateBotSettings = useChatbotStore(s => s.updateBotSettings)
  const inboxTemplateComposerOpen = useChatbotStore(s => s.inboxTemplateComposerOpen)

  const activeBot = bots.find(b => b.id === activeBotId) || bots.find(b => b.status === 'active') || bots[0]
  const floatingEnabled = !!activeBot?.settings?.copilotIA?.floatingEnabled
  const thresholdMinutes = Number(activeBot?.settings?.copilotIA?.floatingThresholdMinutes) || 10
  const autopilotEnabled = !!activeBot?.settings?.copilotIA?.autopilotEnabled
  const autopilotInstructions = activeBot?.settings?.copilotIA?.autopilotInstructions || ''

  const [open, setOpen] = useState(false)

  const [, setTick] = useState(0)
  const [chatLog, setChatLog] = useState<{ role: 'user' | 'assistant'; text: string }[]>([])
  const [chatInput, setChatInput] = useState('')
  const [asking, setAsking] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [pendingSend, setPendingSend] = useState<PendingSend | null>(null)
  const [sendingNow, setSendingNow] = useState(false)
  const lastReminderAtRef = useRef<number>(0)
  const seededRef = useRef(false)

  const [dockMinimized, setDockMinimized] = useState(false)
  const [dockEl, setDockEl] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!pathname?.startsWith('/inbox')) {
      setDockEl(null)
      return
    }
    setDockEl(document.getElementById('copiloto-dock-slot'))
  }, [pathname])

  const [headerEl, setHeaderEl] = useState<HTMLElement | null>(null)
  useEffect(() => {
    let tries = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const find = () => {
      const el = document.getElementById('copiloto-header-slot')
      if (el || tries++ >= 20) { setHeaderEl(el); return }
      timer = setTimeout(find, 150)
    }
    find()
    return () => { if (timer) clearTimeout(timer) }
  }, [pathname])

  const [autopilotDrafts, setAutopilotDrafts] = useState<PendingSend[]>([])
  const [autopilotSummary, setAutopilotSummary] = useState<{ text: string; at: number }[]>([])
  const [autopilotSendingId, setAutopilotSendingId] = useState<string | null>(null)
  const [autopilotRunning, setAutopilotRunning] = useState(false)
  const autopilotDraftedForRef = useRef<Record<string, number>>({})
  const autopilotCycleRunningRef = useRef(false)

  const [botReviewRunning, setBotReviewRunning] = useState(false)
  const [botReviewResults, setBotReviewResults] = useState<BotReviewFlag[] | null>(null)
  const [botReviewScanned, setBotReviewScanned] = useState(0)
  const [botReviewError, setBotReviewError] = useState<string | null>(null)

  useEffect(() => {
    const t = setInterval(() => setTick(v => v + 1), TICK_MS)
    return () => clearInterval(t)
  }, [])

  const contactsById = useMemo(() => new Map(contacts.map(c => [c.id, c])), [contacts])

  const isSpamContact = (contactId: string) => (contactsById.get(contactId)?.tags || []).includes('Spam')

  const lastRealByConvId = useMemo(() => {
    const map = new Map<string, { sender: string; createdAt: number }>()
    for (const m of messages) {
      if (m.is_internal_note) continue
      const existing = map.get(m.conversation_id)
      const createdAt = new Date(m.created_at).getTime()
      if (!existing || createdAt > existing.createdAt) {
        map.set(m.conversation_id, { sender: m.sender, createdAt })
      }
    }
    return map
  }, [messages])

  const dismissedAtByConv = useMemo(() => latestDismissByConversation(messages as any[]), [messages])

  const localPending: PendingItem[] = useMemo(() => {
    if (!activeBot?.id) return []
    const thresholdMs = thresholdMinutes * 60000
    const now = Date.now()
    const items: PendingItem[] = []
    for (const c of conversations) {
      if (c.bot_id !== activeBot.id) continue

      const last = lastRealByConvId.get(c.id)
      if (!last || last.sender !== 'contact') continue
      if (last.createdAt <= (dismissedAtByConv.get(c.id) || 0)) continue
      if (isSpamContact(c.contact_id)) continue
      const elapsedMs = now - last.createdAt
      if (elapsedMs < thresholdMs) continue
      items.push({
        conversationId: c.id,
        contactName: contactDisplayName(contactsById.get(c.contact_id)),
        waitingMinutes: Math.floor(elapsedMs / 60000)
      })
    }
    return items.sort((a, b) => b.waitingMinutes - a.waitingMinutes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations, lastRealByConvId, contactsById, activeBot?.id, thresholdMinutes, dismissedAtByConv])

  const localSuperassistantPending: PendingItem[] = useMemo(() => {
    if (!activeBot?.id) return []
    const latestByConv = new Map<string, { content: string; createdAt: number }>()
    for (const m of messages) {
      if (!m.is_internal_note || !m.content?.startsWith('🦸 [Superasistente]:')) continue
      const createdAt = new Date(m.created_at).getTime()
      const existing = latestByConv.get(m.conversation_id)
      if (!existing || createdAt > existing.createdAt) {
        latestByConv.set(m.conversation_id, { content: m.content, createdAt })
      }
    }
    const now = Date.now()
    const items: PendingItem[] = []
    for (const [conversationId, latest] of latestByConv) {
      if (!latest.content.startsWith('🦸 [Superasistente]: Avisando al equipo')) continue
      const conv = conversations.find(c => c.id === conversationId)

      if (!conv || conv.bot_id !== activeBot.id || conv.status !== 'bot') continue
      if (isSpamContact(conv.contact_id)) continue
      items.push({
        conversationId,
        contactName: contactDisplayName(contactsById.get(conv.contact_id)),
        waitingMinutes: Math.floor((now - latest.createdAt) / 60000)
      })
    }
    return items.sort((a, b) => b.waitingMinutes - a.waitingMinutes)
  }, [messages, conversations, contactsById, activeBot?.id])

  const localPromisePending: PendingItem[] = useMemo(() => {
    if (!activeBot?.id) return []
    const thresholdMs = thresholdMinutes * 60000
    const maxAgeMs = 7 * 24 * 60 * 60000
    const now = Date.now()
    const lastOutboundByConv = new Map<string, { sender: string; createdAt: number; content: string; hasAttachments: boolean }>()
    for (const m of messages) {
      if (m.is_internal_note || (m.sender !== 'operator' && m.sender !== 'bot')) continue
      const createdAt = new Date(m.created_at).getTime()
      const existing = lastOutboundByConv.get(m.conversation_id)
      if (!existing || createdAt > existing.createdAt) {
        lastOutboundByConv.set(m.conversation_id, {
          sender: m.sender,
          createdAt,
          content: m.content || '',
          hasAttachments: (Array.isArray(m.attachments) && m.attachments.length > 0) || !!m.media_url
        })
      }
    }
    const items: PendingItem[] = []
    for (const c of conversations) {
      if (c.bot_id !== activeBot.id) continue
      const lastOut = lastOutboundByConv.get(c.id)
      if (!lastOut || lastOut.sender !== 'operator') continue
      if (!isPromiseMessage(lastOut.content, lastOut.hasAttachments)) continue
      if (lastOut.createdAt <= (dismissedAtByConv.get(c.id) || 0)) continue
      if (isSpamContact(c.contact_id)) continue
      const elapsedMs = now - lastOut.createdAt
      if (elapsedMs < thresholdMs || elapsedMs > maxAgeMs) continue

      const lastReal = lastRealByConvId.get(c.id)
      if (c.status === 'resolved' && (!lastReal || lastReal.sender !== 'contact')) continue
      items.push({
        conversationId: c.id,
        contactName: contactDisplayName(contactsById.get(c.contact_id)),
        waitingMinutes: Math.floor(elapsedMs / 60000)
      })
    }
    return items.sort((a, b) => b.waitingMinutes - a.waitingMinutes)
  }, [messages, conversations, contactsById, lastRealByConvId, activeBot?.id, thresholdMinutes, dismissedAtByConv])

  const [serverPending, setServerPending] = useState<{ items: { conversationId: string; contactName: string; waitingMinutes: number; kind: 'cliente' | 'superasistente' | 'promesa' }[]; fetchedAt: number } | null>(null)
  useEffect(() => {
    if (!activeBot?.id) return
    let cancelled = false
    const load = async () => {
      try {
        const res = await fetch(`/api/copilot/pending?botId=${activeBot.id}&thresholdMinutes=${thresholdMinutes}`)
        if (!res.ok) return
        const data = await res.json()
        if (!cancelled && Array.isArray(data.items)) setServerPending({ items: data.items, fetchedAt: data.fetchedAt || Date.now() })
      } catch { /* sin red: se queda con el cálculo local */ }
    }
    load()
    const timer = setInterval(load, 60000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [activeBot?.id, thresholdMinutes])

  const mergeServerItems = useMemo(() => (local: PendingItem[], kind: 'cliente' | 'superasistente' | 'promesa'): PendingItem[] => {
    if (!serverPending) return local
    const seen = new Set(local.map(p => p.conversationId))
    const extraMinutes = Math.max(0, Math.floor((Date.now() - serverPending.fetchedAt) / 60000))
    const extra: PendingItem[] = []
    for (const item of serverPending.items) {
      if (item.kind !== kind || seen.has(item.conversationId)) continue

      if (lastRealByConvId.has(item.conversationId)) continue
      extra.push({ conversationId: item.conversationId, contactName: item.contactName, waitingMinutes: item.waitingMinutes + extraMinutes })
    }
    return extra.length === 0 ? local : [...local, ...extra].sort((a, b) => b.waitingMinutes - a.waitingMinutes)
  }, [serverPending, lastRealByConvId])

  const [dismissedNow, setDismissedNow] = useState<Set<string>>(new Set())
  const [dismissingId, setDismissingId] = useState<string | null>(null)
  const canDismissPending = useMemo(
    () => canAdminDismissPending(findAdminForUser(activeBot?.settings, { id: currentUserId || undefined, email: currentUserEmail }), currentUserEmail),
    [activeBot?.settings, currentUserId, currentUserEmail]
  )
  const notDismissed = (list: PendingItem[]) => (dismissedNow.size === 0 ? list : list.filter(p => !dismissedNow.has(p.conversationId)))
  const pending = useMemo(() => notDismissed(mergeServerItems(localPending, 'cliente')), [mergeServerItems, localPending, dismissedNow]) // eslint-disable-line react-hooks/exhaustive-deps
  const superassistantPending = useMemo(() => notDismissed(mergeServerItems(localSuperassistantPending, 'superasistente')), [mergeServerItems, localSuperassistantPending, dismissedNow]) // eslint-disable-line react-hooks/exhaustive-deps
  const promisePending = useMemo(() => notDismissed(mergeServerItems(localPromisePending, 'promesa')), [mergeServerItems, localPromisePending, dismissedNow]) // eslint-disable-line react-hooks/exhaustive-deps
  const dismissPending = async (conversationId: string, kind: 'cliente' | 'superasistente' | 'promesa') => {
    if (!activeBot?.id || dismissingId) return
    setDismissingId(conversationId)
    try {
      const res = await fetch('/api/copilot/pending/dismiss', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: activeBot.id, conversationId, kind })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'No se pudo quitar el pendiente.')
      setDismissedNow(prev => new Set(prev).add(conversationId))
    } catch (err: any) {
      if (typeof window !== 'undefined') window.alert(err?.message || 'No se pudo quitar el pendiente.')
    } finally {
      setDismissingId(null)
    }
  }
  const dismissButton = (conversationId: string, kind: 'cliente' | 'superasistente' | 'promesa') => canDismissPending ? (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); void dismissPending(conversationId, kind) }}
      disabled={dismissingId === conversationId}
      title="Quitar de pendientes (no se le manda nada al cliente)"
      className="shrink-0 rounded-lg border border-gray-200 bg-white px-2 py-1 text-[9.5px] font-bold text-gray-500 transition-colors hover:border-red-200 hover:text-red-600 disabled:opacity-40"
    >
      {dismissingId === conversationId ? '…' : 'Quitar'}
    </button>
  ) : null

  const allPendingItems: (PendingItem & { kind: 'cliente' | 'superasistente' | 'promesa' })[] = useMemo(() => {
    const seen = new Set<string>()
    const out: (PendingItem & { kind: 'cliente' | 'superasistente' | 'promesa' })[] = []
    const add = (list: PendingItem[], kind: 'cliente' | 'superasistente' | 'promesa') => {
      for (const p of list) {
        if (seen.has(p.conversationId)) continue
        seen.add(p.conversationId)
        out.push({ ...p, kind })
      }
    }
    add(pending, 'cliente')
    add(superassistantPending, 'superasistente')
    add(promisePending, 'promesa')
    return out.sort((a, b) => b.waitingMinutes - a.waitingMinutes)
  }, [pending, superassistantPending, promisePending])

  const badgeCount = pending.length + superassistantPending.length + promisePending.length

  useEffect(() => {
    if (!seededRef.current) {
      seededRef.current = true
      if (pending.length > 0 || promisePending.length > 0) lastReminderAtRef.current = Date.now()
      return
    }
    if (pending.length === 0 && promisePending.length === 0) {
      lastReminderAtRef.current = 0
      return
    }
    const now = Date.now()
    if (lastReminderAtRef.current !== 0 && now - lastReminderAtRef.current < REMINDER_INTERVAL_MS) return
    lastReminderAtRef.current = now
    if (open) return
    const total = pending.length + promisePending.length
    setToast(total === 1
      ? (pending.length === 1
        ? `${pending[0].contactName} lleva ${pending[0].waitingMinutes} min sin respuesta`
        : `Le prometieron algo a ${promisePending[0].contactName} hace ${promisePending[0].waitingMinutes} min y no se ha mandado`)
      : `${total} conversaciones están pendientes (sin respuesta o con algo prometido que no se ha mandado)`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, promisePending])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 6000)
    return () => clearTimeout(timer)
  }, [toast])

  const runAutopilotCycle = async () => {
    if (!autopilotEnabled || !activeBot?.id) return
    if (autopilotCycleRunningRef.current) return
    const targets = localPending.filter(p => {
      const last = lastRealByConvId.get(p.conversationId)
      return last && autopilotDraftedForRef.current[p.conversationId] !== last.createdAt
    })
    if (targets.length === 0) return
    const toolConfig = resolveToolProviderModel(activeBot?.settings, 'copiloto')
    if (!toolConfig) return
    autopilotCycleRunningRef.current = true
    setAutopilotRunning(true)
    try {
      const { provider, apiKey, model } = toolConfig

      const copilotPrompt = activeBot?.settings?.aiSystemPrompt || DEFAULT_COPILOT_PROMPT
      const promptBlocks = activeBot?.settings?.copilotIA?.promptBlocks || []
      const { tools, execute } = buildCopilotBaseTools({ bot: activeBot })
      const newSummaryLines: { text: string; at: number }[] = []
      for (const item of targets) {
        const last = lastRealByConvId.get(item.conversationId)
        if (!last) continue

        autopilotDraftedForRef.current[item.conversationId] = last.createdAt
        try {
          const convMessages = messages
            .filter(m => m.conversation_id === item.conversationId && !m.is_internal_note)
            .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
            .slice(-30)
          const transcript = convMessages.map(m =>
            `${m.sender === 'contact' ? item.contactName : m.sender === 'bot' ? 'Bot' : 'Asesor'}: ${m.content}`
          ).join('\n')
          let catalogText = ''
          if (promptBlocks.length > 0) {
            const relevantIds = await selectRelevantCopilotBlocks(toolConfig, transcript, [], promptBlocks)
            const relevantBlocks = promptBlocks.filter((b: any) => relevantIds.includes(b.id))
            if (relevantBlocks.length > 0) catalogText = '\n\n' + relevantBlocks.map((b: any) => `## ${b.title}\n${b.content}`).join('\n\n')
          }
          const systemPrompt = [
            COPILOT_ROLE_GUARD,
            '',
            copilotPrompt + catalogText,
            '',
            'PILOTO AUTOMÁTICO: estás redactando, en nombre del asesor, un mensaje de respuesta para el CLIENTE de la conversación de abajo — lleva rato esperando y nadie le ha contestado. Responde ÚNICAMENTE con el texto exacto que se le mandaría al cliente (sin comillas, sin dirigirte al asesor, sin explicaciones tipo "aquí tienes"). Sigue esta instrucción del negocio para decidir qué contestar:',
            autopilotInstructions.trim() || '(sin instrucción específica del negocio — usa buen criterio con el resto de estas instrucciones)',
            '',
            `Conversación con ${item.contactName} hasta ahora:`,
            transcript || '(sin mensajes previos)'
          ].join('\n')

          const { text } = await callAIProviderWithTools({
            provider,
            apiKey,
            model,
            systemPrompt,
            history: [],
            userMessage: 'Genera ahora el mensaje sugerido para el cliente.',
            temperature: 0.4,
            maxTokens: 700,
            tools,
            executeTool: execute
          })
          const draftText = (text || '').trim()
          if (draftText) {
            setAutopilotDrafts(prev => [
              ...prev.filter(d => d.conversationId !== item.conversationId),
              { conversationId: item.conversationId, contactName: item.contactName, text: draftText }
            ])
            newSummaryLines.push({ text: `Preparé una respuesta sugerida para ${item.contactName}.`, at: Date.now() })
          }
        } catch (err: any) {
          newSummaryLines.push({ text: `No pude preparar una respuesta para ${item.contactName}: ${err.message || 'error desconocido'}.`, at: Date.now() })
        }
      }
      if (newSummaryLines.length > 0) {
        setAutopilotSummary(prev => [...newSummaryLines, ...prev].slice(0, 20))
      }
    } finally {
      autopilotCycleRunningRef.current = false
      setAutopilotRunning(false)
    }
  }

  const runAutopilotCycleRef = useRef(runAutopilotCycle)
  useEffect(() => { runAutopilotCycleRef.current = runAutopilotCycle })

  useEffect(() => {
    if (!autopilotEnabled) return
    runAutopilotCycleRef.current()
    const t = setInterval(() => runAutopilotCycleRef.current(), REMINDER_INTERVAL_MS)
    return () => clearInterval(t)
  }, [autopilotEnabled, activeBot?.id])

  const confirmAutopilotDraft = async (draft: PendingSend) => {
    setAutopilotSendingId(draft.conversationId)
    try {
      sendMessage(draft.conversationId, 'operator', draft.text)
      setAutopilotDrafts(prev => prev.filter(d => d.conversationId !== draft.conversationId))
      setAutopilotSummary(prev => [{ text: `✅ Se le mandó a ${draft.contactName} la respuesta sugerida.`, at: Date.now() }, ...prev].slice(0, 20))
    } finally {
      setAutopilotSendingId(null)
    }
  }

  const dismissAutopilotDraft = (draft: PendingSend) => {
    setAutopilotDrafts(prev => prev.filter(d => d.conversationId !== draft.conversationId))
  }

  const runBotConversationsReview = async () => {
    if (!activeBot?.id || botReviewRunning) return
    setBotReviewRunning(true)
    setBotReviewError(null)
    try {
      const toolConfig = resolveToolProviderModel(activeBot?.settings, 'copiloto')
      if (!toolConfig) {
        setBotReviewError('No hay ninguna cuenta de IA conectada. Ve a Ajustes → Integraciones y conecta OpenAI, Claude, Gemini o DeepSeek.')
        return
      }

      const { supabase } = await import('@/lib/supabase')
      const { data: botConvs, error: convsError } = await supabase
        .from('conversations')
        .select('id, contact_id, last_message_at')
        .eq('bot_id', activeBot.id)
        .eq('status', 'bot')
        .order('last_message_at', { ascending: false })
        .limit(BOT_REVIEW_MAX_CONVERSATIONS)
      if (convsError) throw new Error(convsError.message)

      if (!botConvs || botConvs.length === 0) {
        setBotReviewResults([])
        setBotReviewScanned(0)
        return
      }

      const convIds = botConvs.map(c => c.id)
      const contactIds = Array.from(new Set(botConvs.map(c => c.contact_id).filter(Boolean)))
      const [{ data: msgs, error: msgsError }, { data: contactsData }] = await Promise.all([
        supabase.from('messages')
          .select('conversation_id, sender, content, created_at, is_internal_note')
          .in('conversation_id', convIds)
          .order('created_at', { ascending: true })
          .limit(2000),
        contactIds.length > 0
          ? supabase.from('contacts').select('id, first_name, last_name').in('id', contactIds)
          : Promise.resolve({ data: [] as any[] })
      ])
      if (msgsError) throw new Error(msgsError.message)

      const contactNameById = new Map((contactsData || []).map((c: any) => [c.id, `${c.first_name || ''} ${c.last_name || ''}`.trim() || 'Contacto']))
      const msgsByConv = new Map<string, any[]>()
      for (const m of msgs || []) {
        if (m.is_internal_note) continue
        if (!msgsByConv.has(m.conversation_id)) msgsByConv.set(m.conversation_id, [])
        msgsByConv.get(m.conversation_id)!.push(m)
      }

      const entries = botConvs
        .map((c, i) => {
          const convMsgs = (msgsByConv.get(c.id) || []).slice(-BOT_REVIEW_MAX_MESSAGES_PER_CONVERSATION)
          const contactName = contactNameById.get(c.contact_id) || 'Contacto'
          const transcript = convMsgs.map(m => `${m.sender === 'contact' ? contactName : m.sender === 'bot' ? 'Bot' : 'Asesor'}: ${m.content}`).join('\n')
          return { index: i, conversationId: c.id, contactName, transcript }
        })
        .filter(e => e.transcript.trim().length > 0)

      if (entries.length === 0) {
        setBotReviewResults([])
        setBotReviewScanned(0)
        return
      }

      const flowContext = String(activeBot?.settings?.aiSystemPrompt || '').trim()
      const conversationsBlock = entries.map(e => `### Conversación #${e.index} — cliente: ${e.contactName}\n${e.transcript}`).join('\n\n')

      const systemPrompt = [
        'Eres un auditor de calidad para un chatbot automatizado de atención al cliente por WhatsApp/Messenger/Instagram.',
        'Vas a revisar varias conversaciones que el BOT sigue llevando en este momento (todavía no pasan a un asesor humano) y decidir, para cada una, si el bot dejó algo INCONCLUSO. Ejemplos de inconcluso: prometió algo (pasar con un asesor, confirmar un dato, dar un precio) y la conversación se quedó ahí sin que pasara; hizo una pregunta, el cliente respondió, y el bot no le dio ningún siguiente paso; el cliente pidió algo que el bot nunca llegó a resolver; un flujo de cotización que se ve claramente atorado a la mitad.',
        'NO marques como inconclusa una conversación que simplemente terminó de forma normal (el cliente se despidió, ya se resolvió lo que pedía) ni una donde el bot está esperando una respuesta del cliente que aún no ha llegado — eso es solo esperar, no es inconcluso.',
        flowContext ? `Estas son las instrucciones que sigue este bot — úsalas para juzgar qué cuenta como un flujo completo según las reglas propias del negocio:\n${flowContext}` : '',
        '',
        'Responde ÚNICAMENTE con un array JSON (sin markdown, sin explicación fuera del JSON) con un objeto por cada conversación que SÍ quedó inconclusa, de la forma [{"index": 0, "razon": "..."}]. La razón debe ser una frase corta y concreta, en español, sobre qué quedó a medias. Si ninguna conversación quedó inconclusa, responde [].'
      ].filter(Boolean).join('\n\n')

      const { text } = await callAIProvider({
        provider: toolConfig.provider,
        apiKey: toolConfig.apiKey,
        model: toolConfig.model,
        systemPrompt,
        history: [],
        userMessage: conversationsBlock,
        temperature: 0,
        maxTokens: 1800
      })

      const flagged = extractJsonArray(text || '[]')
        .map((item: any) => {
          const entry = entries.find(e => e.index === Number(item?.index))
          if (!entry) return null
          const reason = String(item?.razon || '').trim() || 'El bot dejó algo pendiente en esta conversación.'
          return { conversationId: entry.conversationId, contactName: entry.contactName, reason }
        })
        .filter((f): f is BotReviewFlag => f !== null)

      setBotReviewResults(flagged)
      setBotReviewScanned(entries.length)
    } catch (err: any) {
      setBotReviewError(err.message || 'Error al revisar las conversaciones del bot.')
    } finally {
      setBotReviewRunning(false)
    }
  }

  const toggleAutopilot = () => {
    if (!activeBot) return
    updateBotSettings(activeBot.id, {
      copilotIA: { ...(activeBot.settings?.copilotIA || {}), autopilotEnabled: !autopilotEnabled }
    })
  }

  const formatWait = (mins: number) => {
    if (mins < 60) return `${mins} min`
    const hours = Math.floor(mins / 60)
    if (hours < 24) return `${hours} h ${mins % 60} min`
    const days = Math.floor(hours / 24)
    return `${days} d ${hours % 24} h`
  }

  const buildPendingSummary = () => {
    const sections: string[] = []
    const fmt = (p: PendingItem) => `• ${p.contactName} (conversation_id: ${p.conversationId}) — ${formatWait(p.waitingMinutes)}`
    const block = (title: string, list: PendingItem[]) => {
      if (list.length === 0) return
      const top = list.slice(0, 8)
      const extra = list.length > top.length ? `\n…y ${list.length - top.length} más.` : ''
      sections.push(`${title} (${list.length}):\n${top.map(fmt).join('\n')}${extra}`)
    }
    block('Conversaciones donde el CLIENTE escribió y nadie le ha contestado (tiempo esperando)', pending)
    block('Consultas de Súper Asistente sin resolver: el bot avisó al equipo y nadie ha respondido (tiempo esperando)', superassistantPending)
    block('Promesas sin cumplir: un asesor le dijo al cliente "ahorita te lo mando"/"un momento y te cotizo" y no ha mandado nada después (tiempo desde la promesa)', promisePending)
    if (sections.length === 0) return 'No hay pendientes ahora mismo — todo al día.'
    return sections.join('\n\n')
  }

  const executeBuscarContacto = async (input: Record<string, any>): Promise<string> => {
    const query = String(input?.query || '').trim()
    if (!query) return 'Falta el término de búsqueda (nombre o teléfono).'
    if (!activeBot?.id) return 'No hay un bot activo.'
    await searchConversations(activeBot.id, query)
    const state = useChatbotStore.getState()
    const digits = query.replace(/\D/g, '')
    const q = query.toLowerCase()
    const matches = state.contacts.filter(c => {
      if (c.bot_id && c.bot_id !== activeBot.id) return false
      const nameMatch = contactDisplayName(c).toLowerCase().includes(q)
      const phoneMatch = digits.length >= 4 && (c.whatsapp_id || '').includes(digits)
      return nameMatch || phoneMatch
    }).slice(0, 5)
    if (matches.length === 0) return `No encontré ningún contacto que coincida con "${query}" en este bot.`
    const results = matches.map(c => {
      const conv = state.conversations.find(cv => cv.contact_id === c.id && cv.bot_id === activeBot.id)
      return conv ? { contact_id: c.id, nombre: contactDisplayName(c), telefono: c.whatsapp_id || '', conversation_id: conv.id } : null
    }).filter(Boolean)
    if (results.length === 0) return `Encontré a alguien que coincide con "${query}", pero no tiene ninguna conversación en este bot todavía.`
    return JSON.stringify(results)
  }

  const executeRedactarMensaje = async (input: Record<string, any>): Promise<string> => {
    const conversationId = String(input?.conversation_id || '').trim()
    const text = String(input?.mensaje || '').trim()
    if (!conversationId || !text) return 'Faltan "conversation_id" (usa buscar_contacto primero) o "mensaje".'
    const state = useChatbotStore.getState()
    const conv = state.conversations.find(c => c.id === conversationId)
    if (!conv) return `No encontré ninguna conversación con conversation_id "${conversationId}". Usa buscar_contacto primero para conseguir el id correcto.`
    const contactName = String(input?.contacto_nombre || '').trim() || contactDisplayName(state.contacts.find(c => c.id === conv.contact_id))
    setPendingSend({ conversationId, contactName, text })
    return `Mensaje listo para "${contactName}": "${text}". Se le mostró al asesor para que lo confirme — todavía NO se ha enviado.`
  }

  const handleAsk = async () => {
    const q = chatInput.trim()
    if (!q || asking) return
    setChatInput('')
    const priorLog = chatLog
    setChatLog(prev => [...prev, { role: 'user', text: q }])
    setAsking(true)
    try {
      const toolConfig = resolveToolProviderModel(activeBot?.settings, 'copiloto')
      if (!toolConfig) {
        setChatLog(prev => [...prev, { role: 'assistant', text: 'No hay ninguna cuenta de IA conectada. Ve a Ajustes → Integraciones y conecta OpenAI, Claude, Gemini o DeepSeek.' }])
        return
      }
      const { provider, apiKey, model } = toolConfig

      const copilotPrompt = activeBot?.settings?.aiSystemPrompt || DEFAULT_COPILOT_PROMPT

      const promptBlocks = activeBot?.settings?.copilotIA?.promptBlocks || []
      let catalogText = ''
      if (promptBlocks.length > 0) {
        const relevantIds = await selectRelevantCopilotBlocks(
          toolConfig,
          q,
          priorLog.map(m => ({ role: m.role, content: m.text })),
          promptBlocks
        )
        const relevantBlocks = promptBlocks.filter((b: any) => relevantIds.includes(b.id))
        if (relevantBlocks.length > 0) {
          catalogText = '\n\n' + relevantBlocks.map((b: any) => `## ${b.title}\n${b.content}`).join('\n\n')
        }
      }
      const systemPrompt = [
        COPILOT_ROLE_GUARD,
        '',
        COPILOT_INFORMATIC_TONE,
        '',
        copilotPrompt + catalogText,
        '',
        `Estás en el ícono flotante del Copiloto, visible en TODA la app — no dentro de una conversación específica con un cliente. El asesor te habla a TI, nunca al cliente.`,
        '',
        `Estado real de pendientes en "${activeBot?.name || 'este bot'}" ahora mismo (dato exacto, no lo recalcules ni lo inventes):`,
        buildPendingSummary(),
        '',
        'Si el asesor te pide buscar a alguien o mandarle un mensaje: primero usa buscar_contacto para conseguir su conversation_id EXACTO (nunca lo inventes), y después redactar_mensaje_a_contacto con ese id. redactar_mensaje_a_contacto NO manda el mensaje — solo lo deja listo para que el asesor lo confirme con un clic. Nunca digas que ya se envió; di que quedó listo para confirmar.'
      ].join('\n')

      const { tools: baseTools, execute: executeBase } = buildCopilotBaseTools({ bot: activeBot })
      const BUSCAR_CONTACTO_TOOL: AIToolDefinition = {
        name: 'buscar_contacto',
        description: 'Busca un contacto de este negocio por nombre o teléfono. Devuelve su conversation_id, necesario para redactar_mensaje_a_contacto.',
        input_schema: {
          type: 'object',
          properties: { query: { type: 'string', description: 'Nombre o teléfono a buscar.' } },
          required: ['query']
        }
      }
      const REDACTAR_MENSAJE_TOOL: AIToolDefinition = {
        name: 'redactar_mensaje_a_contacto',
        description: 'Deja listo un mensaje para mandarle a un contacto por su canal (WhatsApp/Messenger/etc.). NO lo envía — se lo muestra al asesor para que lo confirme. Usa el conversation_id exacto que devolvió buscar_contacto.',
        input_schema: {
          type: 'object',
          properties: {
            conversation_id: { type: 'string', description: 'conversation_id exacto devuelto por buscar_contacto.' },
            contacto_nombre: { type: 'string', description: 'Nombre del contacto, para mostrárselo al asesor.' },
            mensaje: { type: 'string', description: 'Texto exacto del mensaje, en español, listo para el cliente.' }
          },
          required: ['conversation_id', 'mensaje']
        }
      }

      const tools: AIToolDefinition[] = [...baseTools, BUSCAR_CONTACTO_TOOL, REDACTAR_MENSAJE_TOOL]
      const executeTool: AIToolExecutor = async (name, input) => {
        if (name === 'buscar_contacto') return executeBuscarContacto(input)
        if (name === 'redactar_mensaje_a_contacto') return executeRedactarMensaje(input)
        return executeBase(name, input)
      }

      const { text } = await callAIProviderWithTools({
        provider,
        apiKey,
        model,
        systemPrompt,
        history: priorLog.map(m => ({ role: m.role, content: m.text })),
        userMessage: q,
        temperature: 0.5,

        maxTokens: 8000,
        tools,
        executeTool
      })
      setChatLog(prev => [...prev, { role: 'assistant', text: text || 'No pude generar una respuesta. Intenta de nuevo.' }])
    } catch (err: any) {
      setChatLog(prev => [...prev, { role: 'assistant', text: `Error al consultar la IA: ${err.message || 'inténtalo de nuevo.'}` }])
    } finally {
      setAsking(false)
    }
  }

  const confirmSend = async () => {
    if (!pendingSend) return
    setSendingNow(true)
    try {
      sendMessage(pendingSend.conversationId, 'operator', pendingSend.text)
      setChatLog(prev => [...prev, { role: 'assistant', text: `✅ Mensaje enviado a "${pendingSend.contactName}".` }])
    } finally {
      setSendingNow(false)
      setPendingSend(null)
    }
  }

  const cancelSend = () => {
    setChatLog(prev => [...prev, { role: 'assistant', text: `Cancelado — no se le mandó nada a "${pendingSend?.contactName}".` }])
    setPendingSend(null)
  }

  const lastPendingVisitedRef = useRef<string | null>(null)
  const goToNextPending = () => {
    if (allPendingItems.length === 0) return
    let current: string | null = null
    try { current = new URLSearchParams(window.location.search).get('conversationId') } catch {}
    const anchor = (current && allPendingItems.some(p => p.conversationId === current)) ? current : lastPendingVisitedRef.current
    const idx = anchor ? allPendingItems.findIndex(p => p.conversationId === anchor) : -1
    const next = allPendingItems[(idx + 1) % allPendingItems.length]
    goToConversation(next.conversationId)
  }

  const goToConversation = (id: string) => {
    lastPendingVisitedRef.current = id
    setOpen(false)

    if (pathname?.startsWith('/inbox')) {
      window.history.pushState(null, '', `/inbox?conversationId=${id}`)
      window.dispatchEvent(new CustomEvent('copiloto:go-to-conversation'))
    } else {
      router.push(`/inbox?conversationId=${id}`)
    }
  }

  const renderPanelBody = () => (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-gray-100 bg-[#fafaf8] px-3.5 py-2">
        <span className="text-[10px] font-bold text-gray-600">🚀 Piloto Automático{autopilotEnabled ? ' activado' : ''}</span>
        <label className="relative inline-flex shrink-0 cursor-pointer items-center" title="Prender/apagar Piloto Automático">
          <input type="checkbox" checked={autopilotEnabled} onChange={toggleAutopilot} className="peer sr-only" />
          <div className="h-5 w-9 rounded-full bg-gray-200 transition-colors after:absolute after:left-[2px] after:top-[2px] after:h-4 after:w-4 after:rounded-full after:border after:border-gray-300 after:bg-white after:transition-all after:content-[''] peer-checked:bg-[#FFD400] peer-checked:after:translate-x-full peer-checked:after:border-white"></div>
        </label>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {pending.length === 0 && superassistantPending.length === 0 && promisePending.length === 0 && chatLog.length === 0 && (
          <p className="mt-6 text-center text-[10.5px] text-gray-400">Sin pendientes por ahora. Pregúntame cuando quieras.</p>
        )}

        {pending.length > 0 && chatLog.length === 0 && (
          <div className="space-y-1.5">
            {pending.slice(0, 8).map(p => (
              <div key={p.conversationId} className="flex items-center gap-1.5">
                <button
                  onClick={() => goToConversation(p.conversationId)}
                  type="button"
                  className="min-w-0 flex-1 rounded-xl border border-gray-150 bg-[#f7f7f4] px-2.5 py-2 text-left transition-colors hover:border-gray-300"
                >
                  <p className="truncate text-[10.5px] font-bold text-gray-800">{p.contactName}</p>
                  <p className="text-[9.5px] text-gray-450">{p.waitingMinutes} min esperando</p>
                </button>
                {dismissButton(p.conversationId, 'cliente')}
              </div>
            ))}
            {pending.length > 8 && (
              <p className="px-1 text-[9.5px] font-semibold text-gray-450">…y {pending.length - 8} más — usa "Siguiente ›" para ir recorriéndolas.</p>
            )}
          </div>
        )}

        {promisePending.length > 0 && chatLog.length === 0 && (
          <div className="space-y-1.5 border-t border-gray-100 pt-2">
            <p className="text-[9.5px] font-bold uppercase tracking-wide text-gray-450">⏳ Prometieron algo y no lo mandaron</p>
            {promisePending.slice(0, 8).map(p => (
              <div key={p.conversationId} className="flex items-center gap-1.5">
                <button
                  onClick={() => goToConversation(p.conversationId)}
                  type="button"
                  className="min-w-0 flex-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-left transition-colors hover:border-amber-300"
                >
                  <p className="truncate text-[10.5px] font-bold text-gray-800">{p.contactName}</p>
                  <p className="text-[9.5px] text-gray-450">hace {formatWait(p.waitingMinutes)} y no ha salido nada</p>
                </button>
                {dismissButton(p.conversationId, 'promesa')}
              </div>
            ))}
          </div>
        )}

        {superassistantPending.length > 0 && chatLog.length === 0 && (
          <div className="space-y-1.5 border-t border-gray-100 pt-2">
            <p className="text-[9.5px] font-bold uppercase tracking-wide text-gray-450">🦸 Súper Asistente sin resolver</p>
            {superassistantPending.slice(0, 8).map(p => (
              <div key={p.conversationId} className="flex items-center gap-1.5">
                <button
                  onClick={() => goToConversation(p.conversationId)}
                  type="button"
                  className="min-w-0 flex-1 rounded-xl border border-teal-200 bg-teal-50 px-2.5 py-2 text-left transition-colors hover:border-teal-300"
                >
                  <p className="truncate text-[10.5px] font-bold text-gray-800">{p.contactName}</p>
                  <p className="text-[9.5px] text-gray-450">{p.waitingMinutes} min esperando</p>
                </button>
                {dismissButton(p.conversationId, 'superasistente')}
              </div>
            ))}
          </div>
        )}

        {autopilotEnabled && chatLog.length === 0 && (autopilotDrafts.length > 0 || autopilotSummary.length > 0 || autopilotRunning) && (
          <div className="space-y-1.5 border-t border-gray-100 pt-2">
            <p className="flex items-center gap-1.5 text-[9.5px] font-bold uppercase tracking-wide text-gray-450">
              🚀 Piloto Automático
              {autopilotRunning && <span className="text-gray-350 normal-case">preparando…</span>}
            </p>

            {autopilotDrafts.map(draft => (
              <div key={draft.conversationId} className="rounded-xl border border-[#FFD400] bg-[#fffdf2] p-2.5 space-y-2">
                <p className="text-[9.5px] font-bold text-[#8a7300]">Sugerencia para {draft.contactName}</p>
                <p className="whitespace-pre-wrap rounded-lg border border-gray-150 bg-white p-2 text-[10.5px] text-gray-800">{draft.text}</p>
                <div className="flex gap-1.5">
                  <button
                    onClick={() => dismissAutopilotDraft(draft)}
                    disabled={autopilotSendingId === draft.conversationId}
                    type="button"
                    className="flex-1 rounded-lg border border-gray-200 py-1.5 text-[10px] font-bold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-40"
                  >
                    Descartar
                  </button>
                  <button
                    onClick={() => confirmAutopilotDraft(draft)}
                    disabled={autopilotSendingId === draft.conversationId}
                    type="button"
                    className="flex-1 rounded-lg bg-[#FFD400] py-1.5 text-[10px] font-bold text-[#1b1b18] transition-colors hover:bg-[#E2B20F] disabled:opacity-40"
                  >
                    {autopilotSendingId === draft.conversationId ? 'Enviando…' : 'Enviar'}
                  </button>
                </div>
              </div>
            ))}

            {autopilotSummary.length > 0 && (
              <div className="space-y-1 rounded-xl bg-[#f7f7f4] p-2.5">
                {autopilotSummary.slice(0, 5).map((s, i) => (
                  <p key={i} className="text-[9.5px] leading-relaxed text-gray-500">{s.text}</p>
                ))}
              </div>
            )}
          </div>
        )}

        {chatLog.length === 0 && (
          <div className="space-y-1.5 border-t border-gray-100 pt-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[9.5px] font-bold uppercase tracking-wide text-gray-450">🔎 Revisión del Bot</p>
              <button
                onClick={runBotConversationsReview}
                disabled={botReviewRunning}
                type="button"
                className="shrink-0 rounded-lg bg-[#1b1b18] px-2 py-1 text-[9.5px] font-bold text-white transition-colors hover:bg-black disabled:opacity-40"
              >
                {botReviewRunning ? 'Revisando…' : 'Revisar'}
              </button>
            </div>

            {botReviewError && (
              <p className="text-[9.5px] leading-relaxed text-red-500">{botReviewError}</p>
            )}

            {!botReviewRunning && !botReviewError && botReviewResults !== null && botReviewResults.length === 0 && (
              <p className="text-[9.5px] leading-relaxed text-gray-450">
                {botReviewScanned === 0
                  ? 'El bot no tiene conversaciones activas en este momento.'
                  : `Sin nada inconcluso — revisé ${botReviewScanned} conversación${botReviewScanned === 1 ? '' : 'es'} que sigue el bot.`}
              </p>
            )}

            {botReviewResults && botReviewResults.length > 0 && (
              <div className="space-y-1.5">
                {botReviewResults.map(r => (
                  <button
                    key={r.conversationId}
                    onClick={() => goToConversation(r.conversationId)}
                    type="button"
                    className="w-full rounded-xl border border-orange-200 bg-orange-50 px-2.5 py-2 text-left transition-colors hover:border-orange-300"
                  >
                    <p className="truncate text-[10.5px] font-bold text-gray-800">{r.contactName}</p>
                    <p className="text-[9.5px] leading-relaxed text-gray-500">{r.reason}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {chatLog.map((m, i) => (
          <div
            key={i}
            className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-2.5 py-2 text-[10.5px] leading-relaxed ${
              m.role === 'user' ? 'ml-auto rounded-br-sm bg-[#FFD400] text-[#1b1b18]' : 'rounded-bl-sm bg-[#f1f1ed] text-gray-800'
            }`}
          >
            {m.text}
          </div>
        ))}

        {asking && (
          <div className="rounded-2xl rounded-bl-sm bg-[#f1f1ed] px-2.5 py-2 text-[10.5px] text-gray-400">Pensando…</div>
        )}

        {pendingSend && (
          <div className="rounded-xl border border-[#FFD400] bg-[#fffdf2] p-2.5 space-y-2">
            <p className="text-[9.5px] font-bold uppercase tracking-wide text-[#8a7300]">Confirmar envío a {pendingSend.contactName}</p>
            <p className="whitespace-pre-wrap rounded-lg bg-white p-2 text-[10.5px] text-gray-800 border border-gray-150">{pendingSend.text}</p>
            <div className="flex gap-1.5">
              <button
                onClick={cancelSend}
                disabled={sendingNow}
                type="button"
                className="flex-1 rounded-lg border border-gray-200 py-1.5 text-[10px] font-bold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-40"
              >
                Cancelar
              </button>
              <button
                onClick={confirmSend}
                disabled={sendingNow}
                type="button"
                className="flex-1 rounded-lg bg-[#FFD400] py-1.5 text-[10px] font-bold text-[#1b1b18] transition-colors hover:bg-[#E2B20F] disabled:opacity-40"
              >
                {sendingNow ? 'Enviando…' : 'Enviar'}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 border-t border-gray-100 p-2.5">
        <input
          type="text"
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleAsk() }}
          placeholder="Pregúntale al Copiloto…"
          disabled={asking}
          className="flex-1 rounded-xl border border-gray-200 bg-white px-2.5 py-1.5 text-[10.5px] outline-none focus:border-indigo-400 disabled:opacity-60"
        />
        <button
          onClick={handleAsk}
          disabled={!chatInput.trim() || asking}
          type="button"
          className="shrink-0 rounded-xl bg-[#1b1b18] p-1.5 text-white disabled:opacity-30"
        >
          <Send size={12} />
        </button>
      </div>
    </>
  )

  if (!currentUserEmail) return null
  if (PUBLIC_PATH_PREFIXES.some(p => pathname?.startsWith(p))) return null
  if (!floatingEnabled) return null

  if (inboxTemplateComposerOpen) return null

  const isInboxPath = pathname?.startsWith('/inbox')

  return (

    <>
    <div className={headerEl
      ? 'fixed right-2 top-16 z-[100] flex flex-col items-end gap-2 sm:right-4'
      : `fixed bottom-24 left-4 z-[100] flex flex-col items-start gap-2 sm:left-5 ${isInboxPath ? 'xl:hidden' : 'sm:bottom-5'}`}>
      {toast && !open && (
        <button
          onClick={() => { setOpen(true); setToast(null) }}
          className="max-w-[70vw] rounded-2xl rounded-bl-sm bg-[#1b1b18] px-3.5 py-2.5 text-left text-[11px] font-semibold text-white shadow-xl sm:max-w-[240px]"
        >
          {toast}
        </button>
      )}

      {open && (
        <div className="flex h-[460px] max-h-[75vh] w-[min(320px,85vw)] flex-col overflow-hidden rounded-2xl border border-black/10 bg-white shadow-2xl">
          <div className="flex items-center justify-between bg-[#1b1b18] px-3.5 py-3">
            <div className="flex items-center gap-2">
              <img src="/copiloto-icon.png" alt="Copiloto" className="h-4 w-4 object-contain" />
              <span className="text-[11px] font-bold text-white">Copiloto</span>
              {badgeCount > 0 && (
                <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[9px] font-extrabold text-white">{badgeCount}</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {allPendingItems.length > 0 && (
                <button onClick={goToNextPending} className="flex items-center gap-0.5 rounded-md bg-white/10 px-1.5 py-0.5 text-[9.5px] font-bold text-white hover:bg-white/20" type="button" title="Ir al siguiente pendiente">
                  Siguiente <ChevronRight size={11} />
                </button>
              )}
              <button onClick={() => setOpen(false)} className="text-white/60 hover:text-white" type="button">
                <X size={14} />
              </button>
            </div>
          </div>

          {renderPanelBody()}
        </div>
      )}

      {!headerEl && (
        <button
          onClick={() => { setOpen(v => !v); setToast(null) }}
          type="button"
          className="relative flex h-16 w-16 items-center justify-center transition-transform hover:scale-105 active:scale-95 sm:h-20 sm:w-20"
          title="Copiloto"
        >
          <img src="/copiloto-icon.png" alt="Copiloto" className="h-full w-full object-contain drop-shadow-[0_4px_14px_rgba(0,0,0,0.35)]" />
          {badgeCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-extrabold text-white">
              {badgeCount > 9 ? '9+' : badgeCount}
            </span>
          )}
        </button>
      )}
    </div>

    {headerEl && createPortal(
      <div className="flex items-center gap-1">
      <button
        onClick={() => { setOpen(v => !v); setToast(null) }}
        type="button"
        className={`relative flex h-8 w-8 items-center justify-center rounded-lg border transition-all ${open ? 'border-gray-900 bg-gray-900' : 'border-gray-150 bg-gray-50 hover:bg-gray-100 hover:border-gray-300'}`}
        title="Copiloto"
      >

        <img src="/copiloto-icon.png" alt="Copiloto" className={`h-6 w-6 object-contain grayscale ${open ? 'invert' : 'contrast-125'}`} />
        {badgeCount > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-gray-900 px-1 text-[8px] font-extrabold text-white ring-2 ring-white">
            {badgeCount > 9 ? '9+' : badgeCount}
          </span>
        )}
      </button>
      {allPendingItems.length > 0 && (
        <button
          onClick={goToNextPending}
          type="button"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-150 bg-gray-50 text-gray-700 transition-all hover:border-gray-300 hover:bg-gray-100"
          title={`Ir al siguiente pendiente (${allPendingItems.length})`}
          aria-label="Ir al siguiente pendiente"
        >
          <ChevronRight size={16} />
        </button>
      )}
      </div>,
      headerEl
    )}

    {dockEl && createPortal(
      <div className="flex w-full flex-col overflow-hidden rounded-xl border border-black/[0.06] bg-white">
        <button
          type="button"
          onClick={() => setDockMinimized(v => !v)}
          className="flex items-center justify-between gap-1.5 px-2.5 py-2 hover:bg-[#f6f6f2]"
        >
          <span className="flex items-center gap-1.5">
            <img src="/copiloto-icon.png" alt="" className="h-4 w-4 object-contain" />
            <span className="text-[9px] font-bold uppercase tracking-[0.13em] text-[#98978f]">Copiloto</span>
            {badgeCount > 0 && (
              <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[9px] font-extrabold text-white">{badgeCount}</span>
            )}
          </span>
          <ChevronDown size={12} className={`shrink-0 text-[#98978f] transition-transform ${dockMinimized ? '' : 'rotate-180'}`} />
        </button>

        {!dockMinimized && (
          <div className="flex max-h-[420px] flex-col overflow-hidden border-t border-black/[0.06]">
            {renderPanelBody()}
          </div>
        )}
      </div>,
      dockEl
    )}
    </>
  )
}

export default function CopilotFloatingWidget() {
  const { loaded, can } = usePlanAccess()
  if (!loaded || !can('copilot')) return null
  return <CopilotFloatingWidgetInner />
}
