'use client'

import { ASSISTANT_TAB_TAGS } from '@/lib/employeeTag'
import { useEffect, useLayoutEffect, useState, useRef, useMemo, Fragment, type ReactNode } from 'react'
import { PENDING_DISMISS_PREFIX } from '@/lib/pendingDismiss'
import { assistantTemplateNames, templateAudience, type TemplateAudience, PROVIDER_SERVICE_INQUIRY_TEMPLATE, TEMPLATE_VARIABLE_LABELS } from '@/lib/superassistantTemplates'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore, waitForSimSync } from '@/lib/store'
import { findAdminForUser, hasInboxPermission, canAdminReplyInInbox, isInboxActionAllowed } from '@/lib/adminPermissions'
import { usePlanAccess } from '@/lib/usePlanAccess'
import AssistantGoalPanel from '@/components/AssistantGoalPanel'
import PhoneContextPanel from '@/components/PhoneContextPanel'
import { getSimIdentity, isSimulatorContact } from '@/lib/simIdentity'
import { isDemoMode } from '@/lib/demoMode'
import { DEFAULT_SENTIMENT_OPTIONS, selectRelevantCopilotBlocks } from '@/lib/cognitiveTools'
import { computeBookingDayCount } from '@/lib/calendarTools'
import { callAIProvider, callAIProviderWithTools, getAvailableProviders, getApiKey, resolveActionProvider, resolveActionModel, resolveToolProviderModel, DEFAULT_COPILOT_PROMPT, COPILOT_ROLE_GUARD, COPILOT_INFORMATIC_TONE, type AIChatTurn, type AIToolExecutor } from '@/lib/aiProviders'
import { PRESTASHOP_TOOL_DEFINITIONS, PRESTASHOP_BESTSELLERS_TOOL_DEFINITION, PRESTASHOP_CATEGORIES_TOOL_DEFINITION } from '@/lib/prestashop'
import { buildSkydropxToolDefinitions, type SkydropxToolSettings } from '@/lib/skydropx'
import { buildCopilotBaseTools } from '@/lib/copilotTools'
import { uploadFileDirect } from '@/lib/directStorageUpload'
import { checkMediaSecurityRules } from '@/lib/mediaLibraryTools'
import { mediaAttachmentType } from '@/lib/mediaItemType'
import { generateProposalPdfBytes, summarizeProposalTotals, normalizeProposalItems, proposalLineAmount, type PdfProposalField, type PdfProposalItem } from '@/lib/pdfProposalTools'
import { buildQuotePreview, extractQuoteImageUrl } from '@/lib/quotePreview'
import type { Attachment, Contact, Conversation } from '@/types'
import { WhatsAppIcon } from '@/components/ChannelIcons'
import { contactDisplayName, ContactAvatar } from '@/components/ContactAvatar'
import {
  Inbox,
  Bot,
  Users,
  Send,
  Plus,
  X,
  RefreshCw,
  CheckCircle2,
  Search,
  UserPlus,
  Filter,
  Star,
  MoreVertical,
  Trash,
  Check,
  PlusCircle,
  ChevronDown,
  Mail,
  Archive,
  Ban,
  ArrowLeft,
  MessageSquare,
  Sparkles,
  Paperclip,
  GitBranch,
  CalendarPlus,
  Instagram,
  Facebook,
  Globe,
  Cloud,
  Pencil,
  UserRound,
  Play,
  Pause,
  Images as ImagesIcon,
  Folder as FolderIcon,
  Link2,
  FileText,
  Loader2,
  Save,
  Reply,
  LifeBuoy,
  ShieldCheck as ShieldCheckIcon,
  Calculator,
  Phone,
  Forward
} from 'lucide-react'

const INBOX_CHANNEL_FILTERS: { token: string; label: string; dbTypes: string[]; activeClass: string }[] = [
  { token: 'ch-wa', label: 'WhatsApp', dbTypes: ['whatsapp'], activeClass: 'bg-[#25D366] text-white' },
  { token: 'ch-email', label: 'Correo', dbTypes: ['email'], activeClass: 'bg-amber-500 text-white' },
  { token: 'ch-ig', label: 'Instagram', dbTypes: ['instagram'], activeClass: 'bg-gradient-to-r from-purple-600 via-pink-600 to-yellow-500 text-white' },
  { token: 'ch-messenger', label: 'Messenger', dbTypes: ['facebook'], activeClass: 'bg-blue-600 text-white' },
  { token: 'ch-telegram', label: 'Telegram', dbTypes: ['telegram'], activeClass: 'bg-sky-500 text-white' }
]
const CONTACT_CHANNEL_TOKEN: Record<string, string> = {
  whatsapp: 'ch-wa', instagram: 'ch-ig', facebook: 'ch-messenger', messenger: 'ch-messenger', telegram: 'ch-telegram', email: 'ch-email'
}
function inboxChannelToken(channelId: string | undefined | null, contact: { channel?: string | null } | undefined): string {
  return channelId || (contact?.channel ? CONTACT_CHANNEL_TOKEN[contact.channel] : undefined) || ''
}

const DEFAULT_SAVED_REPLIES = [
  { id: 'rep-1', label: 'Horario de atención', content: 'Nuestro horario de atención es de lunes a viernes de 9:00 a 18:00.' },
  { id: 'rep-2', label: 'Ubicación', content: 'Puedes encontrarnos en nuestra sucursal principal, ¿te comparto la ubicación exacta?' },
  { id: 'rep-3', label: 'Precios', content: 'Con gusto te comparto nuestros precios, ¿qué producto o servicio te interesa?' }
]

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const COPILOT_TRANSCRIPT_MAX_MESSAGES = 100

function getUrlConversationId(): string | null {
  const params = new URLSearchParams(window.location.search)
  return params.get('conversation') || params.get('conversationId')
}

function formatConversationListTimestamp(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  const isToday = date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  if (isToday) {
    return date.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })
  }
  return date.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })
}

function formatMessageDayDivider(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86400000)
  if (diffDays === 0) return 'Hoy'
  if (diffDays === 1) return 'Ayer'
  return date.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })
}

function todayLocalDateInput(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function parseLocalDateInput(value: string): Date {
  const [y, m, day] = value.split('-').map(Number)
  return new Date(y, (m || 1) - 1, day || 1, 12)
}

function renderCopilotText(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={i} className="font-bold">{part.slice(2, -2)}</strong>
    }
    return <Fragment key={i}>{part}</Fragment>
  })
}

type FollowUpCategory = {
  id: string
  name: string
  color: string
}

const DEFAULT_FOLLOW_UP_CATEGORIES: FollowUpCategory[] = [
  { id: 'yellow', name: 'Pendiente', color: '#EAB308' },
  { id: 'blue', name: 'Contactar después', color: '#3B82F6' },
  { id: 'green', name: 'Oportunidad', color: '#22C55E' },
  { id: 'purple', name: 'Seguimiento especial', color: '#A855F7' },
  { id: 'orange', name: 'Urgente', color: '#F97316' },
  { id: 'red', name: 'Prioridad alta', color: '#EF4444' }
]

function FollowUpPicker({
  categories,
  selectedId,
  onSelect,
  onRemove,
  onRename,
  onClose
}: {
  categories: FollowUpCategory[]
  selectedId: string | null
  onSelect: (id: string) => void
  onRemove: () => void
  onRename: (id: string, name: string) => void
  onClose: () => void
}) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const cancelRenameRef = useRef(false)

  function saveName(category: FollowUpCategory) {
    const nextName = draftName.trim()
    if (nextName && nextName !== category.name) onRename(category.id, nextName)
    setEditingId(null)
  }

  return (
    <div
      role="dialog"
      aria-label="Tipos de seguimiento"
      className="absolute right-0 top-full z-[70] mt-2 w-[286px] max-w-[calc(100vw-32px)] origin-top-right overflow-hidden rounded-2xl border border-black/10 bg-white text-left shadow-[0_20px_50px_rgba(20,20,16,0.18)]"
    >
      <div className="flex items-start justify-between border-b border-black/[0.07] px-4 py-3.5">
        <div>
          <p className="text-xs font-extrabold text-[#292925]">Tipo de seguimiento</p>
          <p className="mt-0.5 text-[10px] leading-4 text-[#8a8982]">Elige un color o cambia su nombre.</p>
        </div>
        <button type="button" onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-lg text-gray-400 transition-[background-color,color,transform] duration-150 hover:bg-gray-100 hover:text-gray-700 active:scale-95" aria-label="Cerrar">
          <X size={13} />
        </button>
      </div>

      <div className="space-y-1 p-2">
        {categories.map(category => {
          const selected = selectedId === category.id
          return (
            <div key={category.id} className={`flex items-center gap-1 rounded-xl pr-1 ${selected ? 'bg-[#f7f7f3]' : 'hover:bg-[#f8f8f5]'}`}>
              {editingId === category.id ? (
                <div className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2">
                  <Star size={14} fill={category.color} style={{ color: category.color }} className="shrink-0" />
                  <input
                    autoFocus
                    value={draftName}
                    onChange={event => setDraftName(event.target.value)}
                    onBlur={() => {
                      if (cancelRenameRef.current) {
                        cancelRenameRef.current = false
                        return
                      }
                      saveName(category)
                    }}
                    onKeyDown={event => {
                      if (event.key === 'Enter') event.currentTarget.blur()
                      if (event.key === 'Escape') {
                        cancelRenameRef.current = true
                        setEditingId(null)
                      }
                    }}
                    maxLength={36}
                    aria-label={`Nombre del seguimiento ${category.name}`}
                    className="h-8 min-w-0 flex-1 rounded-lg border border-[#d5b500] bg-white px-2.5 text-xs font-semibold text-[#34342f] outline-none ring-2 ring-[#FFD400]/15"
                  />
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onSelect(category.id)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition-transform duration-150 active:scale-[0.98]"
                    aria-pressed={selected}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: `${category.color}18` }}>
                      <Star size={14} fill={category.color} style={{ color: category.color }} />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[#4b4a45]">{category.name}</span>
                    {selected && <Check size={13} className="shrink-0 text-emerald-600" strokeWidth={3} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      cancelRenameRef.current = false
                      setEditingId(category.id)
                      setDraftName(category.name)
                    }}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-gray-350 transition-[background-color,color,transform] duration-150 hover:bg-white hover:text-gray-700 active:scale-95"
                    title={`Cambiar nombre de ${category.name}`}
                    aria-label={`Cambiar nombre de ${category.name}`}
                  >
                    <Pencil size={11} />
                  </button>
                </>
              )}
            </div>
          )
        })}
      </div>

      {selectedId && (
        <div className="border-t border-black/[0.07] p-2">
          <button type="button" onClick={onRemove} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-[#8b4b4b] transition-[background-color,transform] duration-150 hover:bg-red-50 active:scale-[0.98]">
            <Star size={13} />
            Quitar seguimiento
          </button>
        </div>
      )}
    </div>
  )
}

function ChatImage({ src, alt, onClick }: { src: string; alt: string; onClick: () => void }) {
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const MAX_AUTO_RETRIES = 3
  const effectiveSrc = attempt === 0 ? src : `${src}${src.includes('?') ? '&' : '?'}r=${attempt}`

  useEffect(() => {
    setAttempt(0)
    setFailed(false)
  }, [src])

  if (failed) {
    return (
      <div className="flex flex-col items-center gap-1.5 rounded-lg bg-black/5 px-3 py-4 text-center">
        <p className="text-[10.5px] font-semibold leading-snug opacity-80">No se pudo cargar la foto</p>
        <div className="flex items-center gap-3 text-[10px] font-bold">
          <button type="button" onClick={() => { setFailed(false); setAttempt(a => a + 1) }} className="underline">Reintentar</button>
          <a href={src} target="_blank" rel="noopener noreferrer" className="underline">Abrir</a>
        </div>
      </div>
    )
  }

  return (
    <img
      src={effectiveSrc}
      alt={alt}
      onClick={onClick}
      onError={() => {
        if (attempt < MAX_AUTO_RETRIES) {
          window.setTimeout(() => setAttempt(a => a + 1), 1000 * (attempt + 1))
        } else {
          setFailed(true)
        }
      }}
      className="max-w-full max-h-64 rounded-lg object-cover mx-auto cursor-zoom-in transition-transform hover:scale-[1.02]"
    />
  )
}

function WhatsAppAudioPlayer({ src, variant }: { src: string; variant: 'contact' | 'bot' | 'operator' }) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    const onTime = () => setCurrentTime(audio.currentTime)
    const onLoaded = () => setDuration(audio.duration || 0)
    const onEnd = () => { setIsPlaying(false); setCurrentTime(0) }
    audio.addEventListener('timeupdate', onTime)
    audio.addEventListener('loadedmetadata', onLoaded)
    audio.addEventListener('ended', onEnd)
    return () => {
      audio.removeEventListener('timeupdate', onTime)
      audio.removeEventListener('loadedmetadata', onLoaded)
      audio.removeEventListener('ended', onEnd)
    }
  }, [])

  function togglePlay() {
    const audio = audioRef.current
    if (!audio) return
    if (isPlaying) {
      audio.pause()
      setIsPlaying(false)
    } else {
      audio.play().catch(() => {})
      setIsPlaying(true)
    }
  }

  function formatTime(t: number) {
    if (!isFinite(t) || t < 0) return '0:00'
    const m = Math.floor(t / 60)
    const s = Math.floor(t % 60)
    return `${m}:${s.toString().padStart(2, '0')}`
  }

  const barHeights = useMemo(() => {
    let seed = 0
    for (let i = 0; i < src.length; i++) seed = (seed * 31 + src.charCodeAt(i)) >>> 0
    const bars: number[] = []
    for (let i = 0; i < 28; i++) {
      seed = (seed * 1103515245 + 12345) >>> 0
      bars.push(28 + ((seed >>> 8) % 100) / 100 * 72)
    }
    return bars
  }, [src])

  function handleSeek(e: React.MouseEvent<HTMLDivElement>) {
    const audio = audioRef.current
    if (!audio || !duration) return
    const rect = e.currentTarget.getBoundingClientRect()
    const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
    audio.currentTime = pct * duration
    setCurrentTime(pct * duration)
  }

  const progressPct = duration > 0 ? (currentTime / duration) * 100 : 0
  const theme = {
    contact: { button: 'bg-[#FFD400] text-[#211f16]', played: 'bg-[#FFD400]', unplayed: 'bg-black/10', time: 'text-[#9b9a92]' },
    bot: { button: 'bg-white text-[#292925]', played: 'bg-white', unplayed: 'bg-white/20', time: 'text-white/50' },
    operator: { button: 'bg-[#211f16] text-[#FFD400]', played: 'bg-[#211f16]/80', unplayed: 'bg-black/15', time: 'text-black/45' }
  }[variant]

  return (
    <div className="flex items-center gap-2.5 px-1 py-1">
      <audio ref={audioRef} src={src} preload="metadata" className="hidden" />
      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? 'Pausar audio' : 'Reproducir audio'}
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full shadow-sm transition-transform active:scale-95 ${theme.button}`}
      >
        {isPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" className="ml-0.5" />}
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div onClick={handleSeek} className="flex h-5 flex-1 cursor-pointer items-center gap-[2.5px]">
          {barHeights.map((h, i) => {
            const played = (i / barHeights.length) * 100 < progressPct
            return (
              <span
                key={i}
                style={{ height: `${h}%` }}
                className={`w-[2.5px] shrink-0 rounded-full transition-colors ${played ? theme.played : theme.unplayed}`}
              />
            )
          })}
        </div>
        <span className={`text-[9px] font-bold ${theme.time}`}>
          {formatTime(currentTime > 0 ? currentTime : duration)}
        </span>
      </div>
    </div>
  )
}

export default function InboxPage() {
  const {
    conversations,
    contacts,
    messages,
    initMockData,
    sendMessage,
    retryFailedMessage,
    setInboxTemplateComposerOpen,
    addInternalNote,
    changeConversationStatus,
    assignConversation,
    updateContactVariables,
    deleteContactVariable,
    updateContactTags,
    addCuf,
    resetConversation,
    triggerBotResponse,
    bots,
    activeBotId,
    setActiveBot,
    channels,
    requestCall,
    currentUserEmail,
    currentUserId,
    flows,
    updateBotSettings,
    loadOlderConversations,
    searchConversations,
    fetchInboxConversationCounts,
    loadConversationMessages,
    loadOlderMessages,
    loadConversationById,
    syncConnectionOk,
    lastSyncErrorMessage,
    mediaFolders,
    mediaItems,
    isSidebarOpen
  } = useChatbotStore()

  const [activeConvId, setActiveConvId] = useState<string | null>(null)

  const [loadingMoreConversations, setLoadingMoreConversations] = useState(false)
  const [hasMoreConversations, setHasMoreConversations] = useState(true)

  const [visibleConversationCount, setVisibleConversationCount] = useState(15)

  const [hasMoreMessages, setHasMoreMessages] = useState(true)
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false)
  const [inboxCounts, setInboxCounts] = useState<{ total: number; unassigned: number; assignedToMe: number } | null>(null)
  const [inboxView, setInboxView] = useState<'conversations' | 'chat' | 'details'>('conversations')
  const [inboxFilter, setInboxFilter] = useState<'todo' | 'mi_bandeja' | 'sin_asignar' | 'sin_responder' | 'seguimiento' | 'no_leido' | 'spam'>('todo')
  const [chatMode, setChatMode] = useState<'humano' | 'bot' | 'todo' | 'asistente'>('bot')

  const chatModeStatusFilter = (mode: typeof chatMode): string[] | undefined =>
    mode === 'humano' ? ['open', 'waiting', 'resolved'] : mode === 'bot' ? ['bot'] : undefined
  const [typedMessage, setTypedMessage] = useState('')

  const [superassistantSending, setSuperassistantSending] = useState(false)
  const [superassistantError, setSuperassistantError] = useState('')

  const [superassistantAdminAnswer, setSuperassistantAdminAnswer] = useState('')

  const [superassistantEmailTo, setSuperassistantEmailTo] = useState('')

  const [superassistantAttachments, setSuperassistantAttachments] = useState<Attachment[]>([])
  const [superassistantAttaching, setSuperassistantAttaching] = useState(false)
  const superassistantFileInputRef = useRef<HTMLInputElement>(null)

  const [superassistantMediaMenuOpen, setSuperassistantMediaMenuOpen] = useState(false)
  const [superassistantMediaMenuFolderId, setSuperassistantMediaMenuFolderId] = useState<string | 'none' | null>(null)

  const [superassistantRepliesMenuOpen, setSuperassistantRepliesMenuOpen] = useState(false)

  const [superassistantTemplateMenuOpen, setSuperassistantTemplateMenuOpen] = useState(false)
  const [pendingSuperassistantTemplate, setPendingSuperassistantTemplate] = useState<{
    name: string
    language: string
    parameters: string[]
  } | null>(null)

  const [replyingTo, setReplyingTo] = useState<{
    id: string
    sender: string
    preview: string
    attachmentUrl?: string
  } | null>(null)
  const handleStartReply = (msg: any) => {
    setReplyingTo({
      id: msg.id,
      sender: msg.sender,
      preview: buildQuotePreview(msg.content, msg.attachments),
      attachmentUrl: extractQuoteImageUrl(msg.content, msg.attachments)
    })
    composerTextareaRef.current?.focus()
  }

  const composerTextareaRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = composerTextareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [typedMessage])

  const [emailSubject, setEmailSubject] = useState('')
  const [emailBody, setEmailBody] = useState('')
  const [emailAttachments, setEmailAttachments] = useState<Attachment[]>([])
  const [emailUploading, setEmailUploading] = useState(false)
  const [emailUploadError, setEmailUploadError] = useState('')
  const [emailSending, setEmailSending] = useState(false)
  const emailFileInputRef = useRef<HTMLInputElement>(null)

  const [emailMediaMenuOpen, setEmailMediaMenuOpen] = useState(false)
  const [emailMediaMenuFolderId, setEmailMediaMenuFolderId] = useState<string | 'none' | null>(null)

  const [showComposerMenu, setShowComposerMenu] = useState(false)
  const [composerSubmenu, setComposerSubmenu] = useState<'templates' | 'flows' | 'appointment' | 'bookingLink' | 'pdfProposal' | 'replies' | 'location' | 'media' | 'emoji' | null>(null)

  const [bookingLinkEventTypeId, setBookingLinkEventTypeId] = useState('')

  const [pdfProposalValues, setPdfProposalValues] = useState<Record<string, string>>({})
  const [pdfProposalSending, setPdfProposalSending] = useState(false)
  const [pdfProposalError, setPdfProposalError] = useState('')

  const [pdfProposalDate, setPdfProposalDate] = useState(() => todayLocalDateInput())

  const [pdfProposalRecipient, setPdfProposalRecipient] = useState('')

  const [pdfProposalItems, setPdfProposalItems] = useState<{ id: string; description: string; quantity: string; unitPrice: string; amount: string; option?: string }[]>([])
  const [pdfProposalPreviewing, setPdfProposalPreviewing] = useState(false)

  const [pdfProposalEmailing, setPdfProposalEmailing] = useState(false)
  const [pdfProposalEmailSent, setPdfProposalEmailSent] = useState('')

  const [pdfProposalGenerating, setPdfProposalGenerating] = useState(false)

  const [mediaMenuFolderId, setMediaMenuFolderId] = useState<string | 'none' | null>(null)

  const [selectedMediaItemIds, setSelectedMediaItemIds] = useState<Set<string>>(new Set())
  const [locationSendName, setLocationSendName] = useState('')
  const [locationSendAddress, setLocationSendAddress] = useState('')
  const [locationSendLat, setLocationSendLat] = useState('')
  const [locationSendLng, setLocationSendLng] = useState('')
  const [locationSendGeoError, setLocationSendGeoError] = useState('')
  const [editingReplies, setEditingReplies] = useState(false)
  const [waTemplates, setWaTemplates] = useState<{ name: string; status: string; language: string; components: any[] }[]>([])
  const [waTemplatesLoading, setWaTemplatesLoading] = useState(false)
  const [waTemplatesError, setWaTemplatesError] = useState('')
  const [pendingWaTemplate, setPendingWaTemplate] = useState<{
    name: string
    language: string
    parameters: string[]
  } | null>(null)
  const [aiSuggesting, setAiSuggesting] = useState(false)
  const [uploadingFile, setUploadingFile] = useState(false)
  const [apptEventTypeId, setApptEventTypeId] = useState('')
  const [apptCreating, setApptCreating] = useState(false)
  const [apptError, setApptError] = useState('')

  const [apptInfo, setApptInfo] = useState<any | null>(null)
  const [apptInfoLoading, setApptInfoLoading] = useState(false)
  const [apptSessionId, setApptSessionId] = useState('')
  const [apptFieldValues, setApptFieldValues] = useState<Record<string, string>>({})
  const [apptDate, setApptDate] = useState('')
  const [apptSlots, setApptSlots] = useState<string[]>([])
  const [apptSlotsLoading, setApptSlotsLoading] = useState(false)
  const [apptSlot, setApptSlot] = useState('')

  const [contactBookings, setContactBookings] = useState<any[]>([])
  const [contactBookingsLoading, setContactBookingsLoading] = useState(false)
  const [bookingsRefreshKey, setBookingsRefreshKey] = useState(0)
  const [bookingActionId, setBookingActionId] = useState('')
  const [bookingActionError, setBookingActionError] = useState('')
  const [confirmCancelBookingId, setConfirmCancelBookingId] = useState('')
  const [reschedulingBookingId, setReschedulingBookingId] = useState('')

  const [reschedEventTypeId, setReschedEventTypeId] = useState('')
  const [reschedDate, setReschedDate] = useState('')
  const [reschedSlots, setReschedSlots] = useState<string[]>([])
  const [reschedSlotsLoading, setReschedSlotsLoading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [showBotHandoffConfirm, setShowBotHandoffConfirm] = useState(false)
  const [analyzingHandoff, setAnalyzingHandoff] = useState(false)
  const [triggeringBotResponse, setTriggeringBotResponse] = useState(false)

  const [editingField, setEditingField] = useState<string | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const [isSystemEditing, setIsSystemEditing] = useState<'email' | 'whatsapp_id' | 'first_name' | 'idioma' | 'pais' | 'continente' | 'genero' | null>(null)
  const [systemValue, setSystemValue] = useState('')

  const [newTag, setNewTag] = useState('')
  const [showAddTag, setShowAddTag] = useState(false)

  const [showAddCuf, setShowAddCuf] = useState(false)
  const [newCufKey, setNewCufKey] = useState('')
  const [newCufVal, setNewCufVal] = useState('')

  const [simulatedInput, setSimulatedInput] = useState('')

  const chatEndRef = useRef<HTMLDivElement>(null)
  const chatFeedRef = useRef<HTMLDivElement>(null)

  const prependScrollAdjustRef = useRef<number | null>(null)
  const isPrependingRef = useRef(false)
  const openedConversationFromUrlRef = useRef<string | null>(null)

  const fetchingUrlConversationRef = useRef<string | null>(null)
  const moreDropdownRef = useRef<HTMLDivElement>(null)
  const followUpPickerRef = useRef<HTMLDivElement>(null)
  const assignPickerRef = useRef<HTMLDivElement>(null)
  const filterMenuRef = useRef<HTMLDivElement>(null)
  const [showMoreDropdown, setShowMoreDropdown] = useState(false)
  const [showFollowUpPicker, setShowFollowUpPicker] = useState(false)
  const [showAssignPicker, setShowAssignPicker] = useState(false)

  const [showFilterMenu, setShowFilterMenu] = useState(false)

  const [rightPanelTab, setRightPanelTab] = useState<'detalles' | 'herramientas'>('detalles')
  const [toolsOpenSection, setToolsOpenSection] = useState<'copiloto' | 'pdfProposal' | 'cotizador' | 'imageProposal' | null>(null)
  const [copilotMessages, setCopilotMessages] = useState<AIChatTurn[]>([])
  const [copilotInput, setCopilotInput] = useState('')
  const [copilotLoading, setCopilotLoading] = useState(false)
  const copilotEndRef = useRef<HTMLDivElement>(null)

  const [quoterDraft, setQuoterDraft] = useState<any | null>(null)
  const [quoterDraftLoading, setQuoterDraftLoading] = useState(false)
  const [quoterCorrectionInput, setQuoterCorrectionInput] = useState('')
  const [quoterCorrecting, setQuoterCorrecting] = useState(false)
  const [quoterSending, setQuoterSending] = useState(false)
  const [quoterDraftError, setQuoterDraftError] = useState('')

  const [pendingQuoterDraftConvIds, setPendingQuoterDraftConvIds] = useState<Set<string>>(new Set())

  const [imageProposalDrafts, setImageProposalDrafts] = useState<any[]>([])
  const [imageProposalDraftLoading, setImageProposalDraftLoading] = useState(false)
  const [imageProposalSendingId, setImageProposalSendingId] = useState<string | null>(null)

  const [forwardEmailMsgId, setForwardEmailMsgId] = useState<string | null>(null)
  const [forwardEmailTo, setForwardEmailTo] = useState('')
  const [forwardEmailSending, setForwardEmailSending] = useState(false)
  const [forwardEmailNotice, setForwardEmailNotice] = useState<{ msgId: string; ok: boolean; text: string } | null>(null)
  const [imageProposalDraftError, setImageProposalDraftError] = useState('')
  const [pendingImageProposalConvIds, setPendingImageProposalConvIds] = useState<Set<string>>(new Set())

  const [imageSearchQuery, setImageSearchQuery] = useState('')
  const [imageSearchLoading, setImageSearchLoading] = useState(false)
  const [imageSearchError, setImageSearchError] = useState('')
  const [imageSearchResults, setImageSearchResults] = useState<{ url: string; titulo: string; fuente: string }[] | null>(null)
  const [imageSearchPickingUrl, setImageSearchPickingUrl] = useState<string | null>(null)

  const [imageSearchSelectedUrls, setImageSearchSelectedUrls] = useState<Set<string>>(new Set())
  const [imageSearchSavingSelection, setImageSearchSavingSelection] = useState(false)

  const [imageGenerateDescription, setImageGenerateDescription] = useState('')
  const [imageGenerating, setImageGenerating] = useState(false)
  const [imageGenerateError, setImageGenerateError] = useState('')

  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null)
  const [showSearchBar, setShowSearchBar] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const [channelFilter, setChannelFilter] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [showNewContactModal, setShowNewContactModal] = useState(false)

  const [newContactChannel, setNewContactChannel] = useState<'whatsapp' | 'email'>('whatsapp')
  const [newContactName, setNewContactName] = useState('')
  const [newContactPhone, setNewContactPhone] = useState('')
  const [newContactEmail, setNewContactEmail] = useState('')

  const [newContactType, setNewContactType] = useState<'cliente' | 'proveedor'>('cliente')
  const [newContactBotEnabled, setNewContactBotEnabled] = useState(false)
  const [creatingContact, setCreatingContact] = useState(false)
  const [newContactError, setNewContactError] = useState('')

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (moreDropdownRef.current && !moreDropdownRef.current.contains(event.target as Node)) {
        setShowMoreDropdown(false)
      }
      if (followUpPickerRef.current && !followUpPickerRef.current.contains(event.target as Node)) {
        setShowFollowUpPicker(false)
      }
      if (assignPickerRef.current && !assignPickerRef.current.contains(event.target as Node)) {
        setShowAssignPicker(false)
      }
      if (filterMenuRef.current && !filterMenuRef.current.contains(event.target as Node)) {
        setShowFilterMenu(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [])

  useEffect(() => {
    initMockData()
  }, [])

  const [urlSyncTick, setUrlSyncTick] = useState(0)
  useEffect(() => {
    const handler = () => setUrlSyncTick(t => t + 1)
    window.addEventListener('copiloto:go-to-conversation', handler)
    return () => window.removeEventListener('copiloto:go-to-conversation', handler)
  }, [])

  useEffect(() => {
    const requestedId = getUrlConversationId()
    if (!requestedId || openedConversationFromUrlRef.current === requestedId) return

    const urlBotId = new URLSearchParams(window.location.search).get('botId')
    if (urlBotId && urlBotId !== activeBotId && bots.some(b => b.id === urlBotId)) {
      setActiveBot(urlBotId)
      return
    }
    const ownerBotId = conversations.find(c => c.id === requestedId)?.bot_id
    if (ownerBotId && ownerBotId !== activeBotId && bots.some(b => b.id === ownerBotId)) {
      setActiveBot(ownerBotId)
      return
    }
    const requestedConversation = conversations.find(conversation =>
      conversation.id === requestedId &&
      (!conversation.bot_id || conversation.bot_id === activeBotId)
    )
    if (!requestedConversation) {

      if (fetchingUrlConversationRef.current !== requestedId) {
        fetchingUrlConversationRef.current = requestedId
        loadConversationById(requestedId).finally(() => {
          if (fetchingUrlConversationRef.current === requestedId) fetchingUrlConversationRef.current = null
        })
      }
      return
    }

    openedConversationFromUrlRef.current = requestedId
    setActiveConvId(requestedId)
    setChatMode(requestedConversation.status === 'bot' ? 'bot' : 'humano')
    setInboxFilter('todo')
    setInboxView('chat')
  }, [conversations, activeBotId, urlSyncTick, bots.length])

  useEffect(() => {
    if ((composerSubmenu !== 'templates' && !superassistantTemplateMenuOpen) || !activeBotId) return
    setWaTemplatesLoading(true)
    setWaTemplatesError('')
    fetch(`/api/whatsapp/templates?botId=${activeBotId}`)
      .then(res => res.json())
      .then(data => {
        if (data.error) throw new Error(data.error)
        setWaTemplates(data.templates || [])
      })
      .catch(err => setWaTemplatesError(err.message || 'No se pudieron cargar las plantillas de Meta.'))
      .finally(() => setWaTemplatesLoading(false))
  }, [composerSubmenu, superassistantTemplateMenuOpen, activeBotId])

  type TemplateFillTarget = 'composer' | 'superassistant'
  const [templateFill, setTemplateFill] = useState<{ tpl: { name: string; language: string; components: any[] }; target: TemplateFillTarget; values: string[] } | null>(null)

  function templateBodyText(tpl: { name: string; components: any[] }): string {
    return tpl.components?.find((c: any) => c.type === 'BODY')?.text || tpl.name
  }
  function templateVarCount(text: string): number {
    let max = 0
    for (const m of text.matchAll(/\{\{(\d+)\}\}/g)) max = Math.max(max, Number(m[1]))
    return max
  }
  function applyTemplate(tpl: { name: string; language: string; components: any[] }, target: TemplateFillTarget, parameters: string[]) {
    let text = templateBodyText(tpl)
    parameters.forEach((value, i) => { text = text.replace(new RegExp(`\\{\\{${i + 1}\\}\\}`, 'g'), () => value) })
    if (target === 'composer') {
      setPendingWaTemplate({ name: tpl.name, language: tpl.language, parameters })
      setShowComposerMenu(false)
      setComposerSubmenu(null)
    } else {

      setPendingSuperassistantTemplate({ name: tpl.name, language: tpl.language, parameters })
      setSuperassistantTemplateMenuOpen(false)
    }
    setTypedMessage(text)
    setTemplateFill(null)
  }
  function startTemplate(tpl: { name: string; language: string; components: any[] }, target: TemplateFillTarget) {
    const count = templateVarCount(templateBodyText(tpl))
    if (count === 0) return applyTemplate(tpl, target, [])
    const values = Array.from({ length: count }, () => '')
    if ((activeContact?.tags || []).includes('Proveedor/Empleado')) {
      values[0] = [activeContact?.first_name, activeContact?.last_name].filter(Boolean).join(' ').trim()
    }
    setTemplateFill({ tpl, target, values })
  }
  const insertWaTemplate = (tpl: { name: string; language: string; components: any[] }) => startTemplate(tpl, 'composer')
  const insertSuperassistantTemplate = (tpl: { name: string; language: string; components: any[] }) => startTemplate(tpl, 'superassistant')
  function renderTemplateFillForm(target: TemplateFillTarget) {
    if (!templateFill || templateFill.target !== target) return null
    const { tpl, values } = templateFill
    const labels = TEMPLATE_VARIABLE_LABELS[tpl.name] || []
    const missing = values.some(v => !v.trim())
    return (
      <div className="space-y-2 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <p className="font-bold text-gray-800">{tpl.name}</p>
          <button type="button" onClick={() => setTemplateFill(null)} className="text-[10px] font-semibold text-gray-400 hover:text-gray-700">← Otra plantilla</button>
        </div>
        <p className="whitespace-pre-wrap rounded-lg bg-gray-50 px-2.5 py-2 text-[10px] leading-relaxed text-gray-500">{templateBodyText(tpl)}</p>
        {values.map((value, i) => (
          <div key={i}>
            <label className="mb-0.5 block text-[9px] font-bold uppercase tracking-wide text-gray-400">{labels[i] || `Variable {{${i + 1}}}`}</label>
            <input
              type="text"
              value={value}
              autoFocus={i === values.findIndex(v => !v.trim())}
              onChange={(e) => setTemplateFill(prev => prev ? { ...prev, values: prev.values.map((v, j) => j === i ? e.target.value : v) } : prev)}
              className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-[11px] outline-none focus:border-[#c3a200]"
            />
          </div>
        ))}
        <button
          type="button"
          disabled={missing}
          onClick={() => applyTemplate(tpl, target, values.map(v => v.trim()))}
          className="w-full rounded-lg bg-[#FFD400] py-1.5 text-[11px] font-bold text-[#1f1f1a] hover:bg-[#ebc400] disabled:opacity-50"
        >
          Usar plantilla
        </button>
      </div>
    )
  }

  useEffect(() => {
    setPendingWaTemplate(null)
    setReplyingTo(null)
    setSuperassistantError('')
    setSuperassistantEmailTo('')
    setSuperassistantAttachments([])
    setSuperassistantMediaMenuOpen(false)
    setSuperassistantMediaMenuFolderId(null)
    setEmailMediaMenuOpen(false)
    setEmailMediaMenuFolderId(null)
    setPendingSuperassistantTemplate(null)
    setSuperassistantTemplateMenuOpen(false)
    setTemplateFill(null)
  }, [activeConvId])

  useEffect(() => {
    setInboxTemplateComposerOpen(composerSubmenu === 'templates' || pendingWaTemplate !== null)
  }, [composerSubmenu, pendingWaTemplate, setInboxTemplateComposerOpen])

  useEffect(() => {
    return () => setInboxTemplateComposerOpen(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const activeBotForSimFilter = bots.find(b => b.id === activeBotId)
  const otherAdminsSimConversationIds = new Set(
    (activeBotForSimFilter?.settings?.admins || [])
      .filter((admin: any) => (admin.userId || null) !== (currentUserId || null))
      .map((admin: any) => getSimIdentity(activeBotForSimFilter!.id, admin.userId || null).conversationId)
  )

  const mySimConversationId = activeBotId ? getSimIdentity(activeBotId, currentUserId || null).conversationId : null
  const simulatorContactIds = useMemo(() => new Set(contacts.filter(isSimulatorContact).map(c => c.id)), [contacts])
  const myConversations = conversations
    .filter(c => !c.bot_id || c.bot_id === activeBotId)
    .filter(c => !otherAdminsSimConversationIds.has(c.id))
    .filter(c => {
      if (!simulatorContactIds.has(c.contact_id) && c.channel_id !== 'ch-simulator') return true
      return c.id === mySimConversationId && !!(c.last_message_preview || '').trim()
    })

  const myContacts = contacts.filter(c => !c.bot_id || c.bot_id === activeBotId)

  const contactsById = useMemo(() => new Map(contacts.map(c => [c.id, c])), [contacts])

  const pendingPdfProposalConvIds = useMemo(() => {
    const ids = new Set<string>()
    for (const c of myConversations) {
      const draftRaw = contactsById.get(c.contact_id)?.variables?.__pdfProposalDraft
      if (typeof draftRaw === 'string' && draftRaw.trim()) ids.add(c.id)
    }
    return ids
  }, [myConversations, contactsById])

  const myFlows = Object.values(flows || {}).filter((f: any) => f.bot_id === activeBotId)

  const myMediaFolders = (mediaFolders || []).filter(f => f.bot_id === activeBotId)
  const myMediaItems = (mediaItems || []).filter(m => m.bot_id === activeBotId)

  const hasUrlConversationTarget = () => {
    const pending = getUrlConversationId()
    if (!pending) return false

    if (fetchingUrlConversationRef.current === pending) return true
    return conversations.some(c => c.id === pending && (!c.bot_id || c.bot_id === activeBotId))
  }

  useEffect(() => {
    if (hasUrlConversationTarget()) return
    setActiveConvId(null)
    setShowFollowUpPicker(false)
    setShowMoreDropdown(false)
  }, [activeBotId])

  useEffect(() => {
    if (hasUrlConversationTarget()) return
    if (myConversations.length > 0 && !activeConvId) {
      setActiveConvId(myConversations[0].id)
    }
  }, [myConversations, activeConvId])

  const activeConv = myConversations.find(c => c.id === activeConvId)
  const activeContact = activeConv ? contactsById.get(activeConv.contact_id) || null : null

  const activeMessages = useMemo(
    () => activeConv ? messages.filter(m => m.conversation_id === activeConvId).sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) : [],
    [messages, activeConvId, activeConv]
  )

  useEffect(() => {
    const lastInboundSubject = [...activeMessages].reverse().find(m => m.sender === 'contact' && m.subject)?.subject || ''
    const autoSubject = lastInboundSubject
      ? (/^re:/i.test(lastInboundSubject) ? lastInboundSubject : `Re: ${lastInboundSubject}`)
      : 'Re: tu mensaje'
    setEmailSubject(autoSubject)
    setEmailBody('')
    setEmailAttachments([])
    setEmailUploadError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConvId])

  const AI_FAILURE_PREFIX = '⚠️ [IA]: No se envió ningún mensaje al cliente'
  const WA_UNDELIVERED_PREFIX = '⚠️ WhatsApp no entregó el mensaje'
  const lastAiFailureUnresolved = (() => {
    let failIdx = -1
    for (let i = activeMessages.length - 1; i >= 0; i--) {
      const m = activeMessages[i]
      if (m?.is_internal_note && String(m.content || '').startsWith(AI_FAILURE_PREFIX)) { failIdx = i; break }
    }
    if (failIdx < 0) return false
    let pending = true
    for (const m of activeMessages.slice(failIdx + 1)) {
      if (m?.sender === 'contact') continue
      if (!m?.is_internal_note && (m?.sender === 'bot' || m?.sender === 'operator')) {
        const failed = (m as any)?.status === 'failed' || (m as any)?.payload?.delivery_status === 'failed'
        if (!failed) pending = false
      } else if (m?.is_internal_note && String(m.content || '').startsWith(WA_UNDELIVERED_PREFIX)) {
        pending = true
      }
    }
    return pending
  })()

  const whatsappWindowClosed = (() => {
    if (!activeContact?.whatsapp_id) return false
    for (let i = activeMessages.length - 1; i >= 0; i--) {
      const m = activeMessages[i]
      if (m?.sender === 'contact' && !m?.is_internal_note) return Date.now() - new Date(m.created_at).getTime() > 24 * 60 * 60 * 1000
    }
    return false
  })()

  useEffect(() => {

    if (isPrependingRef.current) {
      isPrependingRef.current = false
      return
    }
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [activeConvId, activeMessages.length])

  useLayoutEffect(() => {
    if (prependScrollAdjustRef.current === null) return
    const el = chatFeedRef.current
    if (el) {
      el.scrollTop += el.scrollHeight - prependScrollAdjustRef.current
    }
    prependScrollAdjustRef.current = null
  }, [activeMessages])

  useEffect(() => {
    setCopilotMessages([])
    setCopilotInput('')
  }, [activeConvId])

  useEffect(() => {
    setHasMoreMessages(true)
    setLoadingOlderMessages(false)
    prependScrollAdjustRef.current = null
    isPrependingRef.current = false
    if (activeConvId) loadConversationMessages(activeConvId)
  }, [activeConvId])

  const loadingOlderRef = useRef(false)
  async function loadOlderPage() {
    if (loadingOlderRef.current || !hasMoreMessages || !activeConvId) return
    const oldest = activeMessages[0]
    if (!oldest) return
    const el = chatFeedRef.current
    loadingOlderRef.current = true
    setLoadingOlderMessages(true)
    isPrependingRef.current = true
    prependScrollAdjustRef.current = el ? el.scrollHeight : null
    try {
      const { fetched, hasMore } = await loadOlderMessages(activeConvId, oldest.created_at)
      setHasMoreMessages(hasMore)

      if (fetched === 0) {
        isPrependingRef.current = false
        prependScrollAdjustRef.current = null
      }
    } finally {
      loadingOlderRef.current = false
      setLoadingOlderMessages(false)
    }
  }

  const [visibleChatDay, setVisibleChatDay] = useState<string | null>(null)
  const updateVisibleChatDay = () => {
    const feed = chatFeedRef.current
    if (!feed) return
    const dividers = Array.from(feed.querySelectorAll<HTMLElement>('[data-day-divider]'))
    if (dividers.length === 0) { setVisibleChatDay(null); return }
    const top = feed.getBoundingClientRect().top + 12
    let label = dividers[0].dataset.dayDivider || null
    for (const d of dividers) {
      if (d.getBoundingClientRect().top <= top) label = d.dataset.dayDivider || label
      else break
    }
    setVisibleChatDay(label)
  }

  useEffect(() => {
    const raf = requestAnimationFrame(updateVisibleChatDay)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConvId, activeMessages.length])

  function handleChatFeedScroll(e: React.UIEvent<HTMLDivElement>) {
    updateVisibleChatDay()
    if (e.currentTarget.scrollTop > 100) return
    void loadOlderPage()
  }

  useEffect(() => {
    copilotEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [copilotMessages, copilotLoading])

  const lastContactMessage = [...activeMessages].reverse().find(m => m.sender === 'contact')
  const hoursSinceLastContactMessage = lastContactMessage
    ? (Date.now() - new Date(lastContactMessage.created_at).getTime()) / (1000 * 60 * 60)
    : null
  const isOutsideWhatsAppWindow = activeConv?.channel_id === 'ch-wa' && hoursSinceLastContactMessage !== null && hoursSinceLastContactMessage >= 24

  const activeBot = bots.find(b => b.id === activeBotId) || bots.find(b => b.status === 'active') || bots[0]

  const [showOtherAudienceTemplates, setShowOtherAudienceTemplates] = useState(false)
  useEffect(() => { setShowOtherAudienceTemplates(false) }, [activeConvId])
  const conversationTemplateAudience: TemplateAudience = (activeContact?.tags || []).includes('Proveedor/Empleado') ? 'asistente' : 'clientes'
  const shownTemplateAudience: TemplateAudience = showOtherAudienceTemplates
    ? (conversationTemplateAudience === 'asistente' ? 'clientes' : 'asistente')
    : conversationTemplateAudience
  const approvedWaTemplatesForAudience = useMemo(() => {
    const derived = assistantTemplateNames(activeBot?.settings)
    return waTemplates.filter((t: any) => t.status === 'APPROVED' && templateAudience(activeBot?.settings, t.name, derived) === shownTemplateAudience)
  }, [waTemplates, activeBot?.settings, shownTemplateAudience])
  function moveTemplateAudience(templateName: string, to: TemplateAudience) {
    if (!activeBot) return
    updateBotSettings(activeBot.id, { templateAudience: { ...(activeBot.settings?.templateAudience || {}), [templateName]: to } })
  }
  const templateAudienceHeader = (
    <div className="flex items-center justify-between gap-2 px-3.5 py-1.5 border-b border-gray-100 text-[10px]">
      <span className="font-bold text-gray-500">{shownTemplateAudience === 'asistente' ? 'Plantillas de asistente' : 'Plantillas de clientes'}</span>
      <button type="button" onClick={() => setShowOtherAudienceTemplates(v => !v)} className="font-semibold text-[#9a7f00] hover:underline">
        {shownTemplateAudience === 'asistente' ? 'Ver las de clientes' : 'Ver las de asistente'}
      </button>
    </div>
  )

  const [providerTemplateCreate, setProviderTemplateCreate] = useState<{ busy: boolean; message?: string; ok?: boolean }>({ busy: false })
  async function createProviderTemplate() {
    if (!activeBot || providerTemplateCreate.busy) return
    setProviderTemplateCreate({ busy: true })
    try {
      const res = await fetch('/api/whatsapp/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: activeBot.id, ...PROVIDER_SERVICE_INQUIRY_TEMPLATE })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo crear la plantilla.')
      setProviderTemplateCreate({ busy: false, ok: true, message: 'Plantilla enviada a Meta para revisión. Suele aprobarse en minutos u horas; después aparece aquí.' })
    } catch (err: any) {
      setProviderTemplateCreate({ busy: false, ok: false, message: err?.message || 'No se pudo crear la plantilla.' })
    }
  }
  const providerTemplateOffer = shownTemplateAudience === 'asistente' && !waTemplates.some((t: any) => t.name === PROVIDER_SERVICE_INQUIRY_TEMPLATE.name) ? (
    <div className="border-t border-gray-100 px-3.5 py-2.5 text-[10px] leading-relaxed text-gray-500">
      <p>¿Le quieres escribir a un proveedor por su nombre, con el servicio y la fecha? Crea la plantilla: "{PROVIDER_SERVICE_INQUIRY_TEMPLATE.bodyText}"</p>
      <button type="button" disabled={providerTemplateCreate.busy} onClick={createProviderTemplate} className="mt-1.5 font-bold text-[#9a7f00] hover:underline disabled:opacity-50">
        {providerTemplateCreate.busy ? 'Creando…' : 'Crear plantilla para proveedores'}
      </button>
      {providerTemplateCreate.message && (
        <p className={`mt-1 font-semibold ${providerTemplateCreate.ok ? 'text-green-600' : 'text-red-500'}`}>{providerTemplateCreate.message}</p>
      )}
    </div>
  ) : null
  const renderTemplateOption = (t: any, onPick: (t: any) => void) => {
    const body = t.components?.find((c: any) => c.type === 'BODY')
    const other: TemplateAudience = shownTemplateAudience === 'asistente' ? 'clientes' : 'asistente'
    return (
      <div key={`${t.name}__${t.language}`} className="flex items-start gap-2 px-3.5 py-2.5 hover:bg-gray-50">
        <button type="button" onClick={() => onPick(t)} className="min-w-0 flex-1 text-left">
          <p className="font-bold text-gray-800">{t.name} <span className="text-gray-400 font-normal">({t.language})</span></p>
          <p className="text-[10px] text-gray-450 truncate">{body?.text || ''}</p>
        </button>
        <button
          type="button"
          onClick={() => moveTemplateAudience(t.name, other)}
          title={other === 'asistente' ? 'Mover a las plantillas de asistente (proveedores y empleados)' : 'Mover a las plantillas de clientes'}
          className="shrink-0 text-[9.5px] font-semibold text-gray-400 hover:text-gray-700"
        >
          {other === 'asistente' ? 'Mover a asistente' : 'Mover a clientes'}
        </button>
      </div>
    )
  }

  const currentAdmin = findAdminForUser(activeBot?.settings, { id: currentUserId, email: currentUserEmail })
  const botAdmins: { id: string; name?: string; email?: string }[] = Array.isArray(activeBot?.settings?.admins) ? activeBot.settings.admins : []
  const assignedAdmins = botAdmins.filter(a => (activeConv?.assigned_admin_ids || []).includes(a.id))
  const canDeleteConversations = hasInboxPermission(currentAdmin, 'inboxCanDeleteConversations', currentUserEmail)
  const canResetConversations = hasInboxPermission(currentAdmin, 'inboxCanResetConversations', currentUserEmail)

  const canCall = Boolean(channels.find(ch => ch.type === 'voice' && ch.bot_id === activeBot?.id) && currentAdmin?.id)

  const handleForwardEmail = async (msgId: string) => {
    const to = forwardEmailTo.trim()
    if (!activeBot || !to || forwardEmailSending) return
    setForwardEmailSending(true)
    setForwardEmailNotice(null)
    try {
      const res = await fetch('/api/inbox/forward-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: activeBot.id, messageId: msgId, to, operatorName: currentAdmin?.name || '' })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'No se pudo reenviar el correo.')
      setForwardEmailNotice({ msgId, ok: true, text: `Reenviado a ${to}.` })
      setForwardEmailMsgId(null)
      setForwardEmailTo('')
    } catch (err: any) {
      setForwardEmailNotice({ msgId, ok: false, text: err?.message || 'No se pudo reenviar el correo.' })
    } finally {
      setForwardEmailSending(false)
    }
  }

  const canReplyInInbox = canAdminReplyInInbox(currentAdmin, currentUserEmail)

  const planAccess = usePlanAccess()

  const canHandoffAnalyze = isInboxActionAllowed(currentAdmin, 'inboxCanHandoffAnalyze', currentUserEmail)
  const canHandoffOnly = isInboxActionAllowed(currentAdmin, 'inboxCanHandoffOnly', currentUserEmail)
  const canHandoffRespond = isInboxActionAllowed(currentAdmin, 'inboxCanHandoffRespond', currentUserEmail)
  const canHandoffAny = canHandoffAnalyze || canHandoffOnly || canHandoffRespond

  useEffect(() => {
    if (!activeBotId) return
    setInboxCounts(null)
    setHasMoreConversations(true)
    fetchInboxConversationCounts(activeBotId, currentAdmin?.id || null).then(setInboxCounts)
  }, [activeBotId, currentAdmin?.id])

  useEffect(() => {
    setHasMoreConversations(true)
  }, [chatMode, channelFilter])
  const savedReplies = activeBot?.settings?.savedReplies?.length ? activeBot.settings.savedReplies : DEFAULT_SAVED_REPLIES
  const sentimentOptions = activeBot?.settings?.sentimentOptions?.length ? activeBot.settings.sentimentOptions : DEFAULT_SENTIMENT_OPTIONS
  const getSentimentIcon = (contact: Contact | undefined) => {
    const value = contact?.variables?.sentimiento
    if (!value) return null
    const match = sentimentOptions.find((o: any) => o.label.toLowerCase() === String(value).toLowerCase())
    return match || null
  }
  const bookingEventTypes = (activeBot?.settings?.bookingEventTypes || []).filter((e: any) => e.active !== false)
  const savedFollowUpCategories = Array.isArray(activeBot?.settings?.followUpCategories) ? activeBot.settings.followUpCategories : []
  const pdfProposalSettings = activeBot?.settings?.pdfProposal || {}
  const pdfProposalFields: PdfProposalField[] = Array.isArray(pdfProposalSettings.fields) ? pdfProposalSettings.fields : []
  const followUpCategories = DEFAULT_FOLLOW_UP_CATEGORIES.map(category => {
    const saved = savedFollowUpCategories.find((item: any) => item?.id === category.id)
    return { ...category, name: saved?.name?.trim() || category.name }
  })

  const getFollowUpCategory = (contact: any): FollowUpCategory | null => {
    if (!(contact?.tags || []).includes('Seguimiento')) return null
    const categoryId = contact?.variables?.seguimiento_tipo || 'yellow'
    return followUpCategories.find(category => category.id === categoryId) || followUpCategories[0]
  }

  const selectedFollowUpCategory = getFollowUpCategory(activeContact)

  function handleSelectFollowUp(categoryId: string) {
    if (!activeContact) return
    const currentTags = activeContact.tags || []
    const nextTags = currentTags.includes('Seguimiento') ? currentTags : [...currentTags, 'Seguimiento']
    updateContactTags(activeContact.id, nextTags)
    updateContactVariables(activeContact.id, 'seguimiento_tipo', categoryId)
    setShowFollowUpPicker(false)
  }

  function handleRemoveFollowUp() {
    if (!activeContact) return
    updateContactTags(activeContact.id, (activeContact.tags || []).filter(tag => tag !== 'Seguimiento'))
    updateContactVariables(activeContact.id, 'seguimiento_tipo', '')
    setShowFollowUpPicker(false)
  }

  async function handleResetActiveConversation() {
    if (!activeConv || !activeContact) return
    if (!canResetConversations) {
      alert('No tienes permiso para reiniciar conversaciones.')
      return
    }

    const confirmed = confirm(`¿Estás seguro de que deseas reiniciar la conversación con ${activeContact.first_name}? Se borrará el historial de mensajes y se limpiarán las variables y etiquetas del contacto.`)
    if (!confirmed) return

    try {
      if (UUID_PATTERN.test(activeConv.id)) {

        await waitForSimSync(activeConv.id)
        const response = await fetch(`/api/inbox/conversations/${activeConv.id}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'reset', botId: activeBot?.id })
        })

        if (response.status === 404) {

          await resetConversation(activeConv.id)
        } else {
          const result = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(result.error || 'No se pudo reiniciar la conversación.')

          useChatbotStore.setState(state => ({
            contacts: state.contacts.map(contact => contact.id === activeContact.id
              ? { ...contact, variables: { contact_date: result.contactDate }, tags: [] }
              : contact),
            messages: state.messages.filter(message => message.conversation_id !== activeConv.id),
            conversations: state.conversations.map(conversation => conversation.id === activeConv.id
              ? {
                  ...conversation,
                  currentNodeId: undefined,
                  status: 'bot',
                  last_message_preview: 'Conversación reiniciada',
                  last_message_at: result.lastMessageAt
                }
              : conversation)
          }))
        }
      } else {
        await resetConversation(activeConv.id)
      }

      setShowMoreDropdown(false)
      alert('Conversación y datos del contacto reiniciados.')
    } catch (error: any) {
      alert(error?.message || 'No se pudo reiniciar la conversación.')
    }
  }

  async function handleDeleteActiveConversation() {
    if (!activeConv || !activeContact) return
    if (!canDeleteConversations) {
      alert('No tienes permiso para eliminar conversaciones.')
      return
    }

    const confirmed = confirm(`¿Estás seguro de que deseas eliminar permanentemente a ${activeContact.first_name} y sus conversaciones?`)
    if (!confirmed) return

    try {
      if (UUID_PATTERN.test(activeConv.id)) {

        await waitForSimSync(activeConv.id)
        const response = await fetch(`/api/inbox/conversations/${activeConv.id}?botId=${encodeURIComponent(activeBot?.id || '')}`, { method: 'DELETE' })

        if (!response.ok && response.status !== 404) {
          const result = await response.json().catch(() => ({}))
          throw new Error(result.error || 'No se pudo eliminar la conversación.')
        }
      }

      useChatbotStore.setState(state => {
        const deletedConversationIds = new Set(
          state.conversations
            .filter(conversation => conversation.contact_id === activeContact.id)
            .map(conversation => conversation.id)
        )
        return {
          contacts: state.contacts.filter(contact => contact.id !== activeContact.id),
          conversations: state.conversations.filter(conversation => conversation.contact_id !== activeContact.id),
          messages: state.messages.filter(message => !deletedConversationIds.has(message.conversation_id))
        }
      })
      setActiveConvId(null)
      setShowMoreDropdown(false)
    } catch (error: any) {
      alert(error?.message || 'No se pudo eliminar la conversación.')
    }
  }

  async function handleCreateNewContact(e: React.FormEvent) {
    e.preventDefault()
    if (newContactChannel === 'email') return handleCreateNewEmailContact(e)
    if (!newContactName.trim() || !newContactPhone.trim() || !activeBotId) return
    setCreatingContact(true)
    setNewContactError('')

    const normalizePhone = (value: string) => {
      let digits = value.replace(/\D/g, '')
      if (digits.startsWith('521') && digits.length === 13) digits = `52${digits.slice(3)}`
      if (digits.length === 10) digits = `52${digits}`
      return digits
    }
    const whatsappId = normalizePhone(newContactPhone)
    if (whatsappId.length < 8 || whatsappId.length > 15) {
      setNewContactError('Escribe un número de WhatsApp válido con código de país.')
      setCreatingContact(false)
      return
    }

    const formattedContactDate = (() => {
      const now = new Date()
      const day = String(now.getDate()).padStart(2, '0')
      const month = String(now.getMonth() + 1).padStart(2, '0')
      const year = now.getFullYear()
      const hours = String(now.getHours()).padStart(2, '0')
      const minutes = String(now.getMinutes()).padStart(2, '0')
      return `${day}/${month}/${year} ${hours}:${minutes}`
    })()

    const tempId = 'temp-' + Math.random().toString(36).substring(2, 7)
    const newContact: Contact = {
      id: tempId,
      first_name: newContactName.trim(),
      last_name: '',
      email: newContactEmail.trim(),
      whatsapp_id: whatsappId,
      tags: newContactType === 'proveedor' ? ['Todo', 'Proveedor/Empleado'] : ['Todo'],
      variables: { contact_date: formattedContactDate, contact_origin: 'Mensaje de Entrada' },
      origin: 'Mensaje de Entrada',
      assigned_admin: 'Sin asignar',
      last_seen: 'hace 1 minuto',
      created_at: new Date().toISOString(),
      channel: 'whatsapp',
      bot_id: activeBotId
    }
    const tempConversationId = `temp-conv-${Math.random().toString(36).substring(2, 9)}`
    const newConversation: Conversation = {
      id: tempConversationId,
      contact_id: tempId,
      channel_id: 'ch-wa',
      bot_id: activeBotId,
      status: newContactType === 'proveedor' && newContactBotEnabled ? 'bot' : 'open',
      last_message_preview: 'Contacto creado para enviar plantilla',
      last_message_at: new Date().toISOString()
    }
    const goToNewConversation = (status: string) => {
      setChatMode(newContactType === 'proveedor' ? 'asistente' : (status === 'open' ? 'humano' : 'bot'))
      setInboxFilter('todo')
      setNewContactName('')
      setNewContactPhone('')
      setNewContactEmail('')
      setNewContactType('cliente')
      setNewContactBotEnabled(false)
      setShowNewContactModal(false)
    }

    if (isDemoMode()) {
      useChatbotStore.setState((state) => ({
        contacts: [...(state.contacts || []), newContact],
        conversations: [...(state.conversations || []), newConversation]
      }))
      setActiveConvId(tempConversationId)
      goToNewConversation(newConversation.status)
      setCreatingContact(false)
      return
    }

    try {
      const response = await fetch('/api/inbox/contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botId: activeBotId,
          name: newContactName.trim(),
          phone: whatsappId,
          email: newContactEmail.trim(),
          contactType: newContactType,
          botEnabled: newContactType === 'proveedor' && newContactBotEnabled
        })
      })
      const data = await response.json()
      if (!response.ok || !data?.contact || !data?.conversation) {
        throw new Error(data?.error || 'No se pudo crear la conversación de WhatsApp.')
      }

      const savedContact: Contact = {
        ...newContact,
        id: data.contact.id,
        first_name: data.contact.first_name || newContact.first_name,
        email: data.contact.email || newContact.email,
        whatsapp_id: data.contact.whatsapp_id || whatsappId,
        tags: data.contact.tags || newContact.tags,
        variables: data.contact.variables || newContact.variables,
        created_at: data.contact.created_at || newContact.created_at
      }
      const savedConversation: Conversation = {
        id: data.conversation.id,
        contact_id: data.contact.id,
        channel_id: 'ch-wa',
        bot_id: activeBotId,
        status: data.conversation.status || 'open',
        last_message_preview: data.conversation.last_message_preview || 'Contacto creado para enviar plantilla',
        last_message_at: data.conversation.last_message_at || new Date().toISOString()
      }

      useChatbotStore.setState((state) => ({
        contacts: [
          ...(state.contacts || []).filter(contact =>
            contact.id !== savedContact.id &&
            !(contact.bot_id === activeBotId && contact.whatsapp_id === savedContact.whatsapp_id)
          ),
          savedContact
        ],
        conversations: [
          ...(state.conversations || []).filter(conversation => conversation.id !== savedConversation.id),
          savedConversation
        ]
      }))

      setActiveConvId(savedConversation.id)
      goToNewConversation(savedConversation.status)
    } catch (err: any) {
      console.error('Exception in handleCreateNewContact:', err)
      setNewContactError(err?.message || 'No se pudo crear el contacto y su conversación.')
    } finally {
      setCreatingContact(false)
    }
  }

  async function handleCreateNewEmailContact(e: React.FormEvent) {
    e.preventDefault()
    if (!newContactName.trim() || !newContactEmail.trim() || !activeBotId) return
    setCreatingContact(true)
    setNewContactError('')

    const cleanEmail = newContactEmail.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setNewContactError('Escribe un correo válido.')
      setCreatingContact(false)
      return
    }

    const tempId = 'temp-' + Math.random().toString(36).substring(2, 7)
    const newContact: Contact = {
      id: tempId,
      first_name: newContactName.trim(),
      last_name: '',
      email: cleanEmail,
      tags: ['Todo'],
      variables: { contact_origin: 'Mensaje de Entrada' },
      origin: 'Mensaje de Entrada',
      assigned_admin: 'Sin asignar',
      created_at: new Date().toISOString(),
      channel: 'email',
      bot_id: activeBotId
    }
    const tempConversationId = `temp-conv-${Math.random().toString(36).substring(2, 9)}`
    const newConversation: Conversation = {
      id: tempConversationId,
      contact_id: tempId,
      channel_id: 'ch-email',
      bot_id: activeBotId,
      status: 'open',
      last_message_preview: 'Contacto creado para enviar un correo',
      last_message_at: new Date().toISOString()
    }

    if (isDemoMode()) {
      useChatbotStore.setState((state) => ({
        contacts: [...(state.contacts || []), newContact],
        conversations: [...(state.conversations || []), newConversation]
      }))
      setActiveConvId(tempConversationId)
      setChatMode('humano')
      setInboxFilter('todo')
      setNewContactName('')
      setNewContactEmail('')
      setShowNewContactModal(false)
      setCreatingContact(false)
      return
    }

    try {
      const response = await fetch('/api/inbox/contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botId: activeBotId,
          name: newContactName.trim(),
          email: cleanEmail,
          channelType: 'email'
        })
      })
      const data = await response.json()
      if (!response.ok || !data?.contact || !data?.conversation) {
        throw new Error(data?.error || 'No se pudo crear la conversación de Email.')
      }

      const savedContact: Contact = {
        ...newContact,
        id: data.contact.id,
        first_name: data.contact.first_name || newContact.first_name,
        email: data.contact.email || newContact.email,
        tags: data.contact.tags || newContact.tags,
        variables: data.contact.variables || newContact.variables,
        created_at: data.contact.created_at || newContact.created_at
      }
      const savedConversation: Conversation = {
        id: data.conversation.id,
        contact_id: data.contact.id,
        channel_id: 'ch-email',
        bot_id: activeBotId,
        status: data.conversation.status || 'open',
        last_message_preview: data.conversation.last_message_preview || 'Contacto creado para enviar un correo',
        last_message_at: data.conversation.last_message_at || new Date().toISOString()
      }

      useChatbotStore.setState((state) => ({
        contacts: [
          ...(state.contacts || []).filter(contact =>
            contact.id !== savedContact.id &&
            !(contact.bot_id === activeBotId && contact.email === savedContact.email)
          ),
          savedContact
        ],
        conversations: [
          ...(state.conversations || []).filter(conversation => conversation.id !== savedConversation.id),
          savedConversation
        ]
      }))

      setActiveConvId(savedConversation.id)
      setChatMode(savedConversation.status === 'open' ? 'humano' : 'bot')
      setInboxFilter('todo')
      setNewContactName('')
      setNewContactEmail('')
      setShowNewContactModal(false)
    } catch (err: any) {
      console.error('Exception in handleCreateNewEmailContact:', err)
      setNewContactError(err?.message || 'No se pudo crear el contacto y su conversación.')
    } finally {
      setCreatingContact(false)
    }
  }

  function handleRenameFollowUp(categoryId: string, name: string) {
    if (!activeBot) return
    const updatedCategories = followUpCategories.map(category => ({
      id: category.id,
      name: category.id === categoryId ? name : category.name
    }))
    updateBotSettings(activeBot.id, { followUpCategories: updatedCategories })
  }

  function handleUpdateSavedReply(id: string, updates: { label?: string; content?: string }) {
    if (!activeBot) return
    const updated = savedReplies.map((r: any) => r.id === id ? { ...r, ...updates } : r)
    updateBotSettings(activeBot.id, { savedReplies: updated })
  }

  function handleDeleteSavedReply(id: string) {
    if (!activeBot) return
    updateBotSettings(activeBot.id, { savedReplies: savedReplies.filter((r: any) => r.id !== id) })
  }

  function handleAddSavedReply() {
    if (!activeBot) return
    const newReply = { id: 'rep-' + Math.random().toString(36).substring(2, 8), label: 'Nueva respuesta', content: '' }
    updateBotSettings(activeBot.id, { savedReplies: [...savedReplies, newReply] })
  }

  const resolveSavedReplyText = (text: string): string => {
    if (!text) return ''
    return text.replace(/{{([^}]+)}}/g, (match, p1) => {
      const raw = String(p1).trim()
      const normalized = raw.toLowerCase().replace(/[\s_-]/g, '')

      const dateMatch = normalized.match(/^(?:today|hoy)([+-]\d+)?$/)
      if (dateMatch) {
        const offsetDays = dateMatch[1] ? parseInt(dateMatch[1], 10) : 0
        const date = new Date()
        date.setDate(date.getDate() + offsetDays)
        return new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Mexico_City' }).format(date)
      }

      const contactVars = activeContact?.variables || {}
      if (contactVars[raw] !== undefined) return String(contactVars[raw])
      const targetKey = Object.keys(contactVars).find(k => k.toLowerCase().replace(/[\s_-]/g, '') === normalized)
      if (targetKey && contactVars[targetKey] !== undefined) return String(contactVars[targetKey])

      if (normalized === 'firstname') return activeContact?.first_name || ''
      if (normalized === 'lastname') return activeContact?.last_name || ''
      if (normalized === 'fullname') return `${activeContact?.first_name || ''} ${activeContact?.last_name || ''}`.trim()
      if (normalized === 'email') return activeContact?.email || ''
      if (normalized === 'phone') return activeContact?.whatsapp_id || ''

      return match
    })
  }

  const insertIntoComposer = (text: string) => {
    setTypedMessage(prev => (prev ? prev + ' ' + text : text))
    setShowComposerMenu(false)
    setComposerSubmenu(null)
  }

  const insertEmoji = (emoji: string) => {
    setTypedMessage(prev => prev + emoji)
  }

  const handleSendBookingLink = () => {
    if (!activeConvId || !activeBot?.id || !bookingLinkEventTypeId) return
    const et = bookingEventTypes.find((e: any) => e.id === bookingLinkEventTypeId)
    if (!et) return
    const contactParam = activeContact?.id ? `?contact=${activeContact.id}` : ''
    const link = `${window.location.origin}/book/${activeBot.id}/${bookingLinkEventTypeId}${contactParam}`
    sendMessage(activeConvId, 'operator', `¡Agenda tu cita aquí! ${link}`)
    setShowComposerMenu(false)
    setComposerSubmenu(null)
    setBookingLinkEventTypeId('')
  }

  const handleSendFlow = (flow: any) => {
    if (!activeConvId) return
    const startNode = flow.nodes.find((n: any) => n.id === flow.startNodeId) || flow.nodes[0]
    const content = startNode?.data?.message || `[Flujo] ${flow.name}`
    sendMessage(activeConvId, 'bot', content)
    setShowComposerMenu(false)
    setComposerSubmenu(null)
  }

  const activeConvMediaChannelType = activeConv?.channel_id === 'ch-wa' ? 'whatsapp'
    : activeConv?.channel_id === 'ch-email' ? 'email'
    : activeConv?.channel_id === 'ch-messenger' ? 'facebook'
    : activeConv?.channel_id === 'ch-ig' ? 'instagram'
    : undefined

  const [draftConvIds, setDraftConvIds] = useState<Set<string>>(new Set())
  const [draftLoadedFor, setDraftLoadedFor] = useState<string | null>(null)
  const [draftNotice, setDraftNotice] = useState<'' | 'saving' | 'saved' | 'error'>('')
  const draftRef = useRef<{
    baselineFor: string | null
    baseline: string
    timer: ReturnType<typeof setTimeout> | null
    pending: { convId: string; payload: any; key: string } | null
    botId: string
    adminName: string
  }>({ baselineFor: null, baseline: '', timer: null, pending: null, botId: '', adminName: '' })
  draftRef.current.botId = activeBot?.id || ''
  draftRef.current.adminName = currentAdmin?.name || ''
  const composerTemplatePending = !!(pendingWaTemplate || pendingSuperassistantTemplate)
  const draftPayload = useMemo(() => activeConvMediaChannelType === 'email'
    ? { channel: 'email', subject: emailSubject, body: emailBody, attachments: emailAttachments.map(a => ({ url: a.url, type: a.type, name: a.name })) }

    : { channel: 'chat', body: composerTemplatePending ? '' : typedMessage },
  [activeConvMediaChannelType, emailSubject, emailBody, emailAttachments, typedMessage, composerTemplatePending])
  const draftKey = useMemo(() => JSON.stringify(draftPayload), [draftPayload])
  const draftIsEmpty = (payload: any) => !String(payload?.body || '').trim() && !(Array.isArray(payload?.attachments) && payload.attachments.length > 0)

  const saveDraftNow = async () => {
    const st = draftRef.current
    if (st.timer) { clearTimeout(st.timer); st.timer = null }
    const pending = st.pending
    if (!pending || !st.botId) return
    st.pending = null
    setDraftNotice('saving')
    try {
      const res = await fetch('/api/inbox/drafts', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: st.botId, conversationId: pending.convId, ...pending.payload, updatedBy: st.adminName })
      })
      if (!res.ok) throw new Error('draft')
      if (st.baselineFor === pending.convId) st.baseline = pending.key
      const empty = draftIsEmpty(pending.payload)
      setDraftConvIds(prev => {
        const next = new Set(prev)
        if (empty) next.delete(pending.convId); else next.add(pending.convId)
        return next
      })
      setDraftNotice(empty ? '' : 'saved')
    } catch {
      setDraftNotice('error')
    }
  }
  const saveDraftNowRef = useRef(saveDraftNow)
  saveDraftNowRef.current = saveDraftNow

  useEffect(() => {
    const st = draftRef.current
    if (!activeConvId || draftLoadedFor !== activeConvId) return
    if (st.baselineFor !== activeConvId) { st.baselineFor = activeConvId; st.baseline = draftKey; return }
    if (draftKey === st.baseline) {
      if (st.timer) { clearTimeout(st.timer); st.timer = null }
      if (st.pending?.convId === activeConvId) st.pending = null
      return
    }
    st.pending = { convId: activeConvId, payload: draftPayload, key: draftKey }
    if (st.timer) clearTimeout(st.timer)
    st.timer = setTimeout(() => { void saveDraftNowRef.current() }, 1200)
  }, [draftKey, draftPayload, draftLoadedFor, activeConvId])

  useEffect(() => {
    void saveDraftNowRef.current()
    setDraftLoadedFor(null)
    setDraftNotice('')
    if (!composerTemplatePending) setTypedMessage('')
    const botId = activeBot?.id
    if (!activeConvId || !botId) return
    const convId = activeConvId
    let cancelled = false
    fetch(`/api/inbox/drafts?botId=${encodeURIComponent(botId)}&conversationId=${encodeURIComponent(convId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return
        const d = data?.draft
        if (!d) return
        if (d.channel === 'email') {
          if (d.subject) setEmailSubject(d.subject)
          setEmailBody(d.body || '')
          setEmailAttachments(Array.isArray(d.attachments) ? d.attachments : [])
        } else if (!composerTemplatePending) {
          setTypedMessage(d.body || '')
        }
        setDraftNotice('saved')
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setDraftLoadedFor(convId) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConvId, activeBot?.id])

  const inlineImagesCheckedRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const botId = activeBot?.id
    if (!activeConvId || !botId || activeConvMediaChannelType !== 'email') return
    if (inlineImagesCheckedRef.current.has(activeConvId)) return
    inlineImagesCheckedRef.current.add(activeConvId)
    const convId = activeConvId
    fetch('/api/inbox/email-inline-images', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ botId, conversationId: convId }) })
      .then(r => (r.ok ? r.json() : null))
      .then((d) => { if (d?.updated > 0) void loadConversationMessages(convId) })
      .catch(() => {})
  }, [activeConvId, activeBot?.id, activeConvMediaChannelType, loadConversationMessages])

  useEffect(() => {
    const botId = activeBot?.id
    if (!botId) return
    let cancelled = false
    const load = () => fetch(`/api/inbox/drafts?botId=${encodeURIComponent(botId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled && Array.isArray(d?.drafts)) setDraftConvIds(new Set(d.drafts.map((x: any) => String(x.conversation_id)))) })
      .catch(() => {})
    load()
    const t = setInterval(load, 120_000)
    return () => { cancelled = true; clearInterval(t) }
  }, [activeBot?.id])

  useEffect(() => {
    const onHide = () => {
      const st = draftRef.current
      if (!st.pending || !st.botId || typeof navigator === 'undefined' || !navigator.sendBeacon) return
      const blob = new Blob([JSON.stringify({ botId: st.botId, conversationId: st.pending.convId, ...st.pending.payload, updatedBy: st.adminName })], { type: 'application/json' })
      navigator.sendBeacon('/api/inbox/drafts', blob)
      st.pending = null
    }
    window.addEventListener('pagehide', onHide)
    return () => window.removeEventListener('pagehide', onHide)
  }, [])

  const forceDraftSave = () => {
    if (!activeConvId) return
    draftRef.current.pending = { convId: activeConvId, payload: draftPayload, key: draftKey }
    void saveDraftNow()
  }
  const discardEmailDraft = () => {
    if (!activeConvId) return
    setEmailBody('')
    setEmailAttachments([])
    draftRef.current.pending = { convId: activeConvId, payload: { channel: 'email', subject: emailSubject, body: '', attachments: [] }, key: '' }
    void saveDraftNow()
  }

  const handleSendMediaItem = (item: { url: string; type?: string; name: string; file_type?: string; security_rules?: any }) => {
    if (!activeConvId) return
    const blockedReason = checkMediaSecurityRules(item, { channelType: activeConvMediaChannelType, contactEmail: activeContact?.email })
    if (blockedReason) { alert(blockedReason); return }

    sendMessage(activeConvId, 'operator', '', [{ url: item.url, type: mediaAttachmentType(item.file_type), name: item.name }])
    setShowComposerMenu(false)
    setComposerSubmenu(null)
    setMediaMenuFolderId(null)
  }

  const handleSendMediaFolder = (folderId: string | 'none') => {
    if (!activeConvId) return
    const items = folderId === 'none' ? myMediaItems.filter(m => !m.folder_id) : myMediaItems.filter(m => m.folder_id === folderId)
    const sendCtx = { channelType: activeConvMediaChannelType, contactEmail: activeContact?.email }
    const blocked = items.filter(item => checkMediaSecurityRules(item, sendCtx))
    const sendable = items.filter(item => !checkMediaSecurityRules(item, sendCtx))
    sendable.forEach(item => sendMessage(activeConvId, 'operator', '', [{ url: item.url, type: mediaAttachmentType(item.file_type), name: item.name }]))
    if (blocked.length > 0) {
      alert(`${blocked.length} elemento(s) de esta carpeta no se enviaron por tener seguridad activada que no se cumple en esta conversación: ${blocked.map(i => i.name).join(', ')}`)
    }
    setShowComposerMenu(false)
    setComposerSubmenu(null)
    setMediaMenuFolderId(null)
  }

  const toggleMediaItemSelected = (itemId: string) => {
    setSelectedMediaItemIds(prev => {
      const next = new Set(prev)
      if (next.has(itemId)) next.delete(itemId)
      else next.add(itemId)
      return next
    })
  }

  const handleSendSelectedMediaItems = () => {
    if (!activeConvId || selectedMediaItemIds.size === 0) return
    const folderItems = mediaMenuFolderId === 'none' ? myMediaItems.filter(m => !m.folder_id) : myMediaItems.filter(m => m.folder_id === mediaMenuFolderId)
    const selectedItems = folderItems.filter(item => selectedMediaItemIds.has(item.id))
    const sendCtx = { channelType: activeConvMediaChannelType, contactEmail: activeContact?.email }
    const blocked = selectedItems.filter(item => checkMediaSecurityRules(item, sendCtx))
    const sendable = selectedItems.filter(item => !checkMediaSecurityRules(item, sendCtx))
    if (sendable.length > 0) {
      sendMessage(activeConvId, 'operator', '', sendable.map(item => ({ url: item.url, type: mediaAttachmentType(item.file_type), name: item.name })))
    }
    if (blocked.length > 0) {
      alert(`${blocked.length} elemento(s) seleccionados no se enviaron por tener seguridad activada que no se cumple en esta conversación: ${blocked.map(i => i.name).join(', ')}`)
    }
    setSelectedMediaItemIds(new Set())
    setShowComposerMenu(false)
    setComposerSubmenu(null)
    setMediaMenuFolderId(null)
  }

  const openPdfProposalMenu = () => {
    const draftRaw = activeContact?.variables?.__pdfProposalDraft
    if (typeof draftRaw === 'string' && draftRaw.trim()) {
      try {
        const draft = JSON.parse(draftRaw)
        setPdfProposalValues(draft.values && typeof draft.values === 'object' ? draft.values : {})
        setPdfProposalItems(Array.isArray(draft.items) ? draft.items : [])
        setPdfProposalDate(typeof draft.date === 'string' && draft.date ? draft.date : todayLocalDateInput())
        setPdfProposalRecipient(typeof draft.recipient === 'string' ? draft.recipient : [activeContact?.first_name, activeContact?.last_name].filter(Boolean).join(' ').trim())
        setPdfProposalError('')
        setComposerSubmenu('pdfProposal')
        setRightPanelTab('herramientas')
        setToolsOpenSection('pdfProposal')
        return
      } catch {
        // Borrador corrupto/ilegible — sigue con el prellenado normal en vez de bloquear.
      }
    }
    const initial: Record<string, string> = {}
    for (const field of pdfProposalFields) {
      const known = activeContact?.variables?.[field.key]
      initial[field.key] = typeof known === 'string' ? known : (known != null ? String(known) : '')
    }
    setPdfProposalValues(initial)
    setPdfProposalItems([])
    setPdfProposalDate(todayLocalDateInput())
    setPdfProposalRecipient([activeContact?.first_name, activeContact?.last_name].filter(Boolean).join(' ').trim())
    setPdfProposalError('')
    setComposerSubmenu('pdfProposal')

    setRightPanelTab('herramientas')
    setToolsOpenSection('pdfProposal')
  }

  const addPdfProposalItem = () => setPdfProposalItems(prev => [...prev, { id: `ppi-${Date.now()}`, description: '', quantity: '', unitPrice: '', amount: '' }])
  const updatePdfProposalItem = (id: string, updates: Partial<{ description: string; quantity: string; unitPrice: string; amount: string; option: string }>) =>
    setPdfProposalItems(prev => prev.map(it => it.id === id ? { ...it, ...updates } : it))
  const removePdfProposalItem = (id: string) => setPdfProposalItems(prev => prev.filter(it => it.id !== id))

  const resolvedPdfProposalItems: PdfProposalItem[] = normalizeProposalItems(pdfProposalItems)
  const pdfProposalItemsTotal = resolvedPdfProposalItems.reduce((sum, it) => sum + it.amount, 0)
  const pdfProposalSummary = summarizeProposalTotals(resolvedPdfProposalItems)

  const IVA_ITEM_LABEL = 'IVA (16%)'

  const handleAddIva = () => {

    const optionNames = Array.from(new Set(pdfProposalItems.filter(it => it.description.trim() !== IVA_ITEM_LABEL).map(it => (it.option || '').trim()).filter(Boolean)))
    if (optionNames.length >= 2) {
      const amountOf = (it: { amount: string; quantity?: string; unitPrice?: string }) => proposalLineAmount(it) ?? 0
      const base = pdfProposalItems.filter(it => it.description.trim() !== IVA_ITEM_LABEL)
      const common = base.filter(it => !(it.option || '').trim()).reduce((sum, it) => sum + amountOf(it), 0)
      const ivaRows = optionNames.map((name, i) => ({
        id: `ppi-iva-${Date.now()}-${i}`,
        description: IVA_ITEM_LABEL,
        quantity: '',
        unitPrice: '',
        option: name,
        amount: String(Math.round((common + base.filter(it => (it.option || '').trim() === name).reduce((sum, it) => sum + amountOf(it), 0)) * 0.16 * 100) / 100)
      }))
      setPdfProposalItems([...base, ...ivaRows])
      return
    }
    const withoutIva = pdfProposalItems.filter(it => it.description.trim() !== IVA_ITEM_LABEL)
    const subtotal = withoutIva.reduce((sum, it) => sum + (proposalLineAmount(it) ?? 0), 0)
    const ivaAmount = Math.round(subtotal * 0.16 * 100) / 100
    const existingIva = pdfProposalItems.find(it => it.description.trim() === IVA_ITEM_LABEL)
    if (existingIva) {
      updatePdfProposalItem(existingIva.id, { amount: String(ivaAmount) })
    } else {
      setPdfProposalItems(prev => [...prev, { id: `ppi-iva-${Date.now()}`, description: IVA_ITEM_LABEL, quantity: '', unitPrice: '', amount: String(ivaAmount) }])
    }
  }

  const [pdfProposalDraftSaved, setPdfProposalDraftSaved] = useState(false)
  const handleSavePdfProposalDraft = () => {
    if (!activeContact) return
    const draft = JSON.stringify({ values: pdfProposalValues, items: pdfProposalItems, date: pdfProposalDate, recipient: pdfProposalRecipient })
    updateContactVariables(activeContact.id, '__pdfProposalDraft', draft)
    setPdfProposalDraftSaved(true)
    setTimeout(() => setPdfProposalDraftSaved(false), 2500)
  }

  const handleGenerateProposalWithAI = async () => {
    if (!activeContact || pdfProposalGenerating || pdfProposalFields.length === 0) return
    setPdfProposalGenerating(true)
    setPdfProposalError('')
    try {
      const mainFlowAction = findMainFlowAiAction()
      const providers = getAvailableProviders(activeBot?.settings)
      if (providers.length === 0) {
        setPdfProposalError('No hay ninguna cuenta de IA conectada. Ve a Ajustes → Integraciones.')
        return
      }
      const provider = mainFlowAction ? resolveActionProvider(mainFlowAction) : providers[0]
      const apiKey = getApiKey(activeBot?.settings, provider)
      if (!apiKey) {
        setPdfProposalError('No hay una llave de API configurada para generar la cotización.')
        return
      }
      const model = mainFlowAction ? resolveActionModel(mainFlowAction, provider) : provider.defaultModel

      const transcript = activeMessages.slice(-40)
        .filter(m => (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && !m.is_internal_note && m.content?.trim())
        .map(m => `${m.sender === 'contact' ? contactDisplayName(activeContact) : (m.sender === 'bot' ? 'Bot' : 'Asesor')}: ${m.content}`)
        .join('\n')

      const fieldsList = pdfProposalFields.map(f => `- "${f.key}": ${f.label}`).join('\n')
      const systemPrompt = `Eres un asistente que arma cotizaciones a partir de una conversación real de WhatsApp entre un cliente y un negocio. Con base ÚNICAMENTE en lo que se dijo en la conversación (nunca inventes datos que no aparecen ahí), responde EXCLUSIVAMENTE con un JSON válido, sin texto adicional antes ni después, con esta forma exacta:
{"recipient": "<opcional>", "values": {"<clave_de_campo>": "<valor>", ...}, "items": [{"description": "<texto>", "quantity": "<opcional>", "unitPrice": "<opcional>", "amount": "<número>", "option": "<opcional>"}, ...]}

"recipient" es el nombre de la persona o empresa A QUIEN SE DIRIGE la cotización, SOLO si el cliente lo pidió explícitamente en la conversación (ej. "dirigida a VOLTRAN S.A. DE C.V."); si no lo pidió, omite esa clave.

Campos disponibles para "values" (usa exactamente estas claves, omite la clave si no hay dato en la conversación):
${fieldsList}

"items" son las partidas/conceptos de la cotización (servicios, productos, paquetes) que se mencionaron en la conversación con su precio — "amount" debe ser el importe total de esa partida como número (sin signos de moneda ni comas). Si no hay suficiente información para armar ninguna partida, usa un arreglo vacío. Si no hay datos para ningún campo, usa un objeto vacío en "values".

"option" — REGLA CLAVE: si el cliente quiere VARIOS SERVICIOS JUNTOS para su evento (ej. DJ + meseros + mobiliario + transportación), son partidas de UNA sola cotización que SÍ se suman: NO uses "option" en ninguna. "option" se usa SOLO cuando el cliente pidió cotizar dos o más paquetes ALTERNATIVOS para elegir uno (ej. "DJ Plata u Oro", "¿cuánto sale con uno y cuánto con el otro?"). Si se combinan (ej. "DJ Plata o DJ Oro, los dos con meseros"), los meseros van sin "option" (se suman a cada opción) y cada DJ va con su "option". Cuando sí son alternativas (ej. "DJ Plata u Oro", "cotízame las dos opciones"), pon en cada partida el nombre de la opción a la que pertenece (ej. "Opción 1 — DJ Plata", "Opción 2 — DJ Oro"). Cada opción tendrá su propio total y NUNCA se suman entre sí. Si un paquete ya incluye la transportación en su precio, no agregues una partida aparte. Las partidas que aplican igual a todas las opciones (ej. una transportación cobrada aparte) van sin "option". Si es una sola cotización, omite "option" en todas.`

      const { text } = await callAIProvider({
        provider,
        apiKey,
        model,
        systemPrompt,
        history: [],
        userMessage: `Conversación con el cliente:\n${transcript || '(sin mensajes)'}`,
        temperature: 0.2,
        maxTokens: 1200
      })

      const jsonMatch = text?.match(/\{[\s\S]*\}/)
      if (!jsonMatch) throw new Error('La IA no devolvió un resultado utilizable. Intenta de nuevo.')
      const parsed = JSON.parse(jsonMatch[0])
      const values: Record<string, string> = {}
      if (parsed.values && typeof parsed.values === 'object') {
        for (const field of pdfProposalFields) {
          const v = parsed.values[field.key]
          if (v !== undefined && v !== null && String(v).trim()) values[field.key] = String(v)
        }
      }
      const items = Array.isArray(parsed.items)
        ? parsed.items
          .filter((it: any) => it && String(it.description || '').trim() && (proposalLineAmount(it) !== null || it.quantity || it.unitPrice))
          .map((it: any, idx: number) => ({
            id: `ppi-ai-${Date.now()}-${idx}`,
            description: String(it.description).trim(),
            quantity: it.quantity != null ? String(it.quantity) : '',
            unitPrice: it.unitPrice != null ? String(it.unitPrice) : '',
            amount: (() => { const a = proposalLineAmount(it); return a !== null ? String(a) : '' })(),
            option: typeof it.option === 'string' ? it.option.trim() : ''
          }))
        : []

      setPdfProposalValues(prev => ({ ...prev, ...values }))
      setPdfProposalItems(items)
      const aiRecipient = typeof parsed.recipient === 'string' ? parsed.recipient.trim() : ''
      const recipientToUse = aiRecipient || pdfProposalRecipient
      if (aiRecipient) setPdfProposalRecipient(aiRecipient)

      const draft = JSON.stringify({ values: { ...pdfProposalValues, ...values }, items, date: pdfProposalDate, recipient: recipientToUse })
      updateContactVariables(activeContact.id, '__pdfProposalDraft', draft)
      setPdfProposalDraftSaved(true)
      setTimeout(() => setPdfProposalDraftSaved(false), 2500)
    } catch (err: any) {
      setPdfProposalError(err?.message || 'No se pudo generar la cotización con IA. Intenta de nuevo.')
    } finally {
      setPdfProposalGenerating(false)
    }
  }

  const handlePreviewPdfProposal = async () => {
    if (!activeBot) return
    setPdfProposalError('')
    setPdfProposalPreviewing(true)
    try {
      const bytes = await generateProposalPdfBytes({
        settings: pdfProposalSettings,
        businessName: activeBot.name || '',
        values: pdfProposalValues,
        items: resolvedPdfProposalItems,
        recipientName: pdfProposalRecipient.trim(),
        date: parseLocalDateInput(pdfProposalDate)
      })
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)
      window.open(url, '_blank')

    } catch (err: any) {
      setPdfProposalError(err?.message || 'No se pudo generar la previsualización. Intenta de nuevo.')
    } finally {
      setPdfProposalPreviewing(false)
    }
  }

  const handleSendPdfProposal = async () => {
    if (!activeConvId || !activeBot) return
    setPdfProposalError('')
    setPdfProposalSending(true)
    try {
      const bytes = await generateProposalPdfBytes({
        settings: pdfProposalSettings,
        businessName: activeBot.name || '',
        values: pdfProposalValues,
        items: resolvedPdfProposalItems,
        recipientName: pdfProposalRecipient.trim(),
        date: parseLocalDateInput(pdfProposalDate)
      })
      const form = new FormData()
      form.append('file', new File([bytes as BlobPart], 'propuesta.pdf', { type: 'application/pdf' }))
      form.append('type', 'document')
      const res = await fetch('/api/upload-media', { method: 'POST', body: form })
      const data = await res.json()
      if (!res.ok || !data.url) throw new Error(data.error || 'No se pudo subir la propuesta.')
      sendMessage(activeConvId, 'operator', '', [{ url: data.url, type: 'document', name: `${(pdfProposalSettings.title || 'Propuesta').trim()}.pdf` }])
      setShowComposerMenu(false)
      setComposerSubmenu(null)
      setPdfProposalValues({})
      setPdfProposalItems([])
      setPdfProposalDate(todayLocalDateInput())
      setPdfProposalRecipient('')

      if (activeContact) updateContactVariables(activeContact.id, '__pdfProposalDraft', '')
    } catch (err: any) {
      setPdfProposalError(err?.message || 'No se pudo generar/enviar la propuesta. Intenta de nuevo.')
    } finally {
      setPdfProposalSending(false)
    }
  }

  const pdfProposalEmailTo = (() => {
    const emailField = pdfProposalFields.find(f =>
      /correo|email|e-mail/i.test(f.label || '') || /^e?mail$/i.test(f.key || '')
    )
    const fromForm = emailField ? String(pdfProposalValues[emailField.key] || '').trim() : ''
    return fromForm || String(activeContact?.email || '').trim()
  })()

  const handleEmailPdfProposal = async () => {
    if (!activeBot || !pdfProposalEmailTo) return
    setPdfProposalError('')
    setPdfProposalEmailSent('')
    setPdfProposalEmailing(true)
    try {
      const bytes = await generateProposalPdfBytes({
        settings: pdfProposalSettings,
        businessName: activeBot.name || '',
        values: pdfProposalValues,
        items: resolvedPdfProposalItems,
        recipientName: pdfProposalRecipient.trim(),
        date: parseLocalDateInput(pdfProposalDate)
      })
      const fileName = `${(pdfProposalSettings.title || 'Propuesta').trim()}.pdf`

      const form = new FormData()
      form.append('file', new File([bytes as BlobPart], 'propuesta.pdf', { type: 'application/pdf' }))
      form.append('type', 'document')
      const uploadRes = await fetch('/api/upload-media', { method: 'POST', body: form })
      const uploadData = await uploadRes.json()
      if (!uploadRes.ok || !uploadData.url) throw new Error(uploadData.error || 'No se pudo subir la propuesta.')

      const res = await fetch('/api/inbox/send-pdf-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botId: activeBot.id,
          conversationId: activeConvId,
          to: pdfProposalEmailTo,
          pdfUrl: uploadData.url,
          fileName
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo enviar el correo.')
      setPdfProposalEmailSent(`Enviada a ${pdfProposalEmailTo} ✓${data.clientNotified ? ' · se le avisó al cliente por WhatsApp' : ''}`)
    } catch (err: any) {
      setPdfProposalError(err?.message || 'No se pudo enviar la propuesta por correo.')
    } finally {
      setPdfProposalEmailing(false)
    }
  }

  const handleUseMyLocation = () => {
    setLocationSendGeoError('')
    if (!navigator.geolocation) {
      setLocationSendGeoError('Este navegador no soporta geolocalización.')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocationSendLat(String(pos.coords.latitude))
        setLocationSendLng(String(pos.coords.longitude))
      },
      () => setLocationSendGeoError('No se pudo obtener tu ubicación — revisa los permisos del navegador.')
    )
  }

  const handleSendLocation = () => {
    if (!activeConvId) return
    const lat = Number(locationSendLat)
    const lng = Number(locationSendLng)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return
    sendMessage(activeConvId, 'operator', locationSendName.trim() || 'Ubicación', [{
      url: `https://www.google.com/maps?q=${lat},${lng}`,
      type: 'location',
      name: locationSendName.trim() || 'Ubicación',
      address: locationSendAddress.trim() || undefined,
      latitude: lat,
      longitude: lng
    }])
    setLocationSendName('')
    setLocationSendAddress('')
    setLocationSendLat('')
    setLocationSendLng('')
    setShowComposerMenu(false)
    setComposerSubmenu(null)
  }

  const apptUpcomingDays = (() => {
    const selectedEventType = bookingEventTypes.find((et: any) => et.id === apptEventTypeId)
    const dayCount = computeBookingDayCount(selectedEventType?.restrictions)
    const days: { key: string, label: string }[] = []
    const today = new Date()
    for (let i = 0; i < dayCount; i++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i)
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      days.push({ key, label: d.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' }) })
    }
    return days
  })()

  const apptSessions: any[] = apptInfo?.sessions || []
  const apptSession = apptSessions.find((s: any) => s.id === apptSessionId) || null
  const apptMissingFields: { key: string, question: string }[] = apptInfo?.missingFields || []
  const apptNeedsSession = apptSessions.length > 0 && !apptSessionId
  const apptFieldsComplete = apptMissingFields.every(f => (apptFieldValues[f.key] || '').trim())

  const resetApptForm = () => {
    setApptEventTypeId('')
    setApptInfo(null)
    setApptSessionId('')
    setApptFieldValues({})
    setApptDate('')
    setApptSlots([])
    setApptSlot('')
  }

  useEffect(() => {
    setApptError('')
    setApptInfo(null)
    setApptSessionId('')
    setApptFieldValues({})
    setApptDate('')
    setApptSlots([])
    setApptSlot('')
    if (!apptEventTypeId || !activeBot?.id) return
    let cancelled = false
    setApptInfoLoading(true)
    const contactParam = activeContact?.id ? `&contactId=${activeContact.id}` : ''
    fetch(`/api/booking/event-type?botId=${activeBot.id}&eventTypeId=${apptEventTypeId}${contactParam}`)
      .then(res => res.json())
      .then(data => {
        if (cancelled) return
        if (data.error) { setApptError(data.error); return }
        setApptInfo(data)
        if (data.resolvedSession) setApptSessionId(data.resolvedSession.id)
      })
      .catch(() => { if (!cancelled) setApptError('No se pudo cargar el calendario.') })
      .finally(() => { if (!cancelled) setApptInfoLoading(false) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apptEventTypeId, activeBot?.id, activeContact?.id])

  const selectApptDate = (day: string) => {
    setApptDate(day)
    setApptSlot('')
    setApptSlots([])
    if (!day || !activeBot?.id || !apptEventTypeId) return
    setApptSlotsLoading(true)
    const durationParam = apptSession?.durationMinutes ? `&sessionDurationMinutes=${apptSession.durationMinutes}` : ''
    fetch(`/api/booking/availability?botId=${activeBot.id}&eventTypeId=${apptEventTypeId}&date=${day}${durationParam}`)
      .then(res => res.json())
      .then(data => setApptSlots(Array.isArray(data.slots) ? data.slots : []))
      .catch(() => setApptSlots([]))
      .finally(() => setApptSlotsLoading(false))
  }

  const handleCreateAppointment = async () => {
    if (!apptEventTypeId || !apptSlot || !activeConvId || !activeBot?.id) return
    if (apptNeedsSession || !apptFieldsComplete) return
    setApptCreating(true)
    setApptError('')
    try {
      const res = await fetch('/api/booking/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botId: activeBot.id,
          eventTypeId: apptEventTypeId,
          contactId: activeContact?.id || undefined,
          startISO: apptSlot,
          eventTypeNameOverride: apptInfo?.eventType?.name,
          sessionName: apptSession?.name,
          sessionDurationMinutes: apptSession?.durationMinutes,
          collectedFields: apptFieldValues
        })
      })
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || 'No se pudo crear la cita.')

      const baseName = apptInfo?.eventType?.name || 'Cita'
      const displayName = apptSession?.name ? `${baseName} (${apptSession.name})` : baseName
      const cuando = new Date(apptSlot).toLocaleString('es-MX', {
        dateStyle: 'long',
        timeStyle: 'short',
        timeZone: apptInfo?.eventType?.timezone || 'America/Mexico_City'
      })
      await addInternalNote(activeConvId, `📅 Cita agendada manualmente: "${displayName}" el ${cuando}.`)
      setShowComposerMenu(false)
      setComposerSubmenu(null)
      resetApptForm()
      setBookingsRefreshKey(k => k + 1)
    } catch (err: any) {
      setApptError(err.message || 'Error al crear la cita.')
    } finally {
      setApptCreating(false)
    }
  }

  useEffect(() => {
    setConfirmCancelBookingId('')
    setReschedulingBookingId('')
    setReschedEventTypeId('')
    setBookingActionError('')
    if (!activeBot?.id || !activeContact?.id) { setContactBookings([]); return }
    let cancelled = false
    setContactBookingsLoading(true)
    fetch(`/api/booking/list?botId=${activeBot.id}&contactId=${activeContact.id}`)
      .then(res => res.json())
      .then(data => { if (!cancelled) setContactBookings(Array.isArray(data.bookings) ? data.bookings : []) })
      .catch(() => { if (!cancelled) setContactBookings([]) })
      .finally(() => { if (!cancelled) setContactBookingsLoading(false) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBot?.id, activeContact?.id, bookingsRefreshKey])

  const bookingTimezone = (eventTypeId: string) =>
    bookingEventTypes.find((e: any) => e.id === eventTypeId)?.timezone || 'America/Mexico_City'

  const formatBookingWhen = (booking: any) =>
    new Date(booking.start_time).toLocaleString('es-MX', {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone: bookingTimezone(booking.event_type_id)
    })

  const openReschedule = (booking: any) => {
    setReschedulingBookingId(booking.id)

    setReschedEventTypeId(booking.event_type_id || '')
    setConfirmCancelBookingId('')
    setBookingActionError('')
    setReschedDate('')
    setReschedSlots([])
  }

  const reschedUpcomingDays = (() => {
    const selectedEventType = bookingEventTypes.find((et: any) => et.id === reschedEventTypeId)
    const dayCount = computeBookingDayCount(selectedEventType?.restrictions)
    const days: { key: string, label: string }[] = []
    const today = new Date()
    for (let i = 0; i < dayCount; i++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i)
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      days.push({ key, label: d.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' }) })
    }
    return days
  })()

  const selectReschedDate = (booking: any, day: string) => {
    setReschedDate(day)
    setReschedSlots([])
    if (!day || !activeBot?.id) return
    setReschedSlotsLoading(true)
    const eventTypeId = reschedEventTypeId || booking.event_type_id
    fetch(`/api/booking/availability?botId=${activeBot.id}&eventTypeId=${eventTypeId}&date=${day}&sessionDurationMinutes=${booking.duration_minutes}`)
      .then(res => res.json())
      .then(data => setReschedSlots(Array.isArray(data.slots) ? data.slots : []))
      .catch(() => setReschedSlots([]))
      .finally(() => setReschedSlotsLoading(false))
  }

  const runBookingAction = async (booking: any, action: 'cancel' | 'reschedule', startISO?: string) => {
    setBookingActionId(booking.id)
    setBookingActionError('')

    const eventTypeId = (action === 'reschedule' && reschedEventTypeId && reschedEventTypeId !== booking.event_type_id)
      ? reschedEventTypeId
      : undefined
    try {
      const res = await fetch('/api/booking/manage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId: booking.id, action, startISO, eventTypeId })
      })
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || 'No se pudo completar la acción.')
      const newEventTypeName = eventTypeId ? bookingEventTypes.find((et: any) => et.id === eventTypeId)?.name : booking.event_type_name
      if (activeConvId) {
        const nota = action === 'cancel'
          ? `📅 Cita cancelada por el asesor: "${booking.event_type_name}" del ${formatBookingWhen(booking)}.`
          : `📅 Cita reagendada por el asesor: "${booking.event_type_name}"${eventTypeId ? ` → "${newEventTypeName}"` : ''} — de ${formatBookingWhen(booking)} a ${formatBookingWhen({ ...booking, start_time: startISO, event_type_id: eventTypeId || booking.event_type_id })}.`
        await addInternalNote(activeConvId, nota)
      }
      setConfirmCancelBookingId('')
      setReschedulingBookingId('')
      setReschedEventTypeId('')
      setReschedDate('')
      setReschedSlots([])
      setBookingsRefreshKey(k => k + 1)
    } catch (err: any) {
      setBookingActionError(err.message || 'Error al procesar la cita.')
    } finally {
      setBookingActionId('')
    }
  }

  const findMainFlowAiAction = (): any | null => {
    const flowId = activeBot?.settings?.fallbackFlow
    const flow = flowId ? flows[flowId] : null
    if (!flow) return null
    for (const node of flow.nodes || []) {
      if (node.type !== 'actionsNode') continue
      const aiAction = (node.data?.actions || []).find((a: any) =>
        a.type === 'aiResponse' || a.type === 'openai' || a.type === 'gemini' || a.type === 'deepseek'
      )
      if (aiAction) return aiAction
    }
    return null
  }

  const resolveComposerTemplate = (text: string, lastUserMsg: string): string => {
    if (!text) return ''
    return text.replace(/\{\{([^}]+)\}\}/g, (_match, rawKey) => {
      const key = String(rawKey).trim()
      const normalized = key.toLowerCase().replace(/[\s_-]/g, '')
      if (['ultimomensaje', 'lastinput', 'textinput', 'userinput', 'mensaje'].includes(normalized)) return lastUserMsg
      const vars = activeContact?.variables || {}
      if (vars[key] !== undefined) return String(vars[key])
      const matchKey = Object.keys(vars).find(k => k.toLowerCase().replace(/[\s_-]/g, '') === normalized)
      return matchKey ? String(vars[matchKey]) : ''
    })
  }

  const handleAiSuggest = async () => {
    if (!activeConvId || aiSuggesting || !activeContact) return
    setAiSuggesting(true)
    try {
      const mainFlowAction = findMainFlowAiAction()
      const providers = getAvailableProviders(activeBot?.settings)
      if (providers.length === 0) return
      const provider = mainFlowAction ? resolveActionProvider(mainFlowAction) : providers[0]
      const apiKey = getApiKey(activeBot?.settings, provider)
      if (!apiKey) return
      const model = mainFlowAction ? resolveActionModel(mainFlowAction, provider) : provider.defaultModel

      const lastContactMsg = [...activeMessages].reverse().find(m => m.sender === 'contact')
      const promptTemplate = mainFlowAction?.prompt || 'Eres un asistente de atención al cliente. Sugiere una respuesta breve, profesional y útil en español para continuar esta conversación de WhatsApp.'
      const systemPrompt = resolveComposerTemplate(promptTemplate, lastContactMsg?.content || '')

      const history = activeMessages.slice(-20)
        .filter(m => (m.sender === 'contact' || m.sender === 'bot' || m.sender === 'operator') && !m.is_internal_note && m.content?.trim())
        .map(m => ({ role: (m.sender === 'operator' || m.sender === 'bot') ? 'assistant' as const : 'user' as const, content: m.content }))
      while (history.length && history[history.length - 1].role === 'user') history.pop()

      const callParams = {
        provider,
        apiKey,
        model,
        systemPrompt,
        history,
        userMessage: lastContactMsg?.content || '(sin mensaje nuevo del cliente — continúa la conversación)',
        temperature: mainFlowAction?.temperature !== undefined ? Number(mainFlowAction.temperature) : 0.7,
        maxTokens: mainFlowAction?.maxTokens !== undefined ? Number(mainFlowAction.maxTokens) : 400
      }

      const prestashopCreds = (activeBot?.settings?.prestashopUrl && activeBot?.settings?.prestashopApiKey)
        ? { baseUrl: String(activeBot.settings.prestashopUrl), apiKey: String(activeBot.settings.prestashopApiKey) }
        : null
      const useSkydropxQuote = (mainFlowAction?.useSkydropxQuote ?? mainFlowAction?.useSkydropx) === true
      const useSkydropxTrack = (mainFlowAction?.useSkydropxTrack ?? mainFlowAction?.useSkydropx) === true
      const skydropxCreds = (activeBot?.settings?.skydropxClientId && activeBot?.settings?.skydropxClientSecret)
        ? { clientId: String(activeBot.settings.skydropxClientId), clientSecret: String(activeBot.settings.skydropxClientSecret) }
        : null
      const skydropxToolSettings: SkydropxToolSettings = {
        originPostalCode: activeBot?.settings?.skydropxOriginPostalCode,
        originAreaLevel1: activeBot?.settings?.skydropxOriginAreaLevel1,
        originAreaLevel2: activeBot?.settings?.skydropxOriginAreaLevel2,
        originAreaLevel3: activeBot?.settings?.skydropxOriginAreaLevel3,
        boxSizes: activeBot?.settings?.skydropxBoxSizes,
        aiPicksBoxSize: activeBot?.settings?.skydropxAiPicksBoxSize,
        enabledCarriers: activeBot?.settings?.skydropxEnabledCarriers
      }
      const usePrestashopTools = !!(mainFlowAction?.usePrestashop && prestashopCreds)
      const useSkydropxTools = !!((useSkydropxQuote || useSkydropxTrack) && skydropxCreds)
      const suggestTools = [
        ...(usePrestashopTools ? PRESTASHOP_TOOL_DEFINITIONS : []),
        ...(usePrestashopTools && activeBot?.settings?.prestashopFields?.product?.bestSellers ? [PRESTASHOP_BESTSELLERS_TOOL_DEFINITION] : []),
        ...(usePrestashopTools && activeBot?.settings?.prestashopFields?.product?.categories ? [PRESTASHOP_CATEGORIES_TOOL_DEFINITION] : []),
        ...(useSkydropxTools ? buildSkydropxToolDefinitions({ useQuote: useSkydropxQuote, useTrack: useSkydropxTrack, settings: skydropxToolSettings }) : [])
      ]
      const executeSuggestTool: AIToolExecutor = async (toolName, toolInput) => {
        if (toolName === 'rastrear_envio_skydropx' || toolName === 'cotizar_envio_skydropx') {
          const res = await fetch('/api/skydropx/tool-call', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ botId: activeBot!.id, clientId: skydropxCreds!.clientId, clientSecret: skydropxCreds!.clientSecret, name: toolName, input: toolInput, toolSettings: skydropxToolSettings })
          })
          const data = await res.json()
          if (!res.ok) return `Error al consultar Skydropx: ${data.error || 'error desconocido'}.`
          return data.result || ''
        }
        const res = await fetch('/api/prestashop/tool-call', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ botId: activeBot!.id, baseUrl: prestashopCreds!.baseUrl, apiKey: prestashopCreds!.apiKey, name: toolName, input: toolInput, fieldsConfig: activeBot?.settings?.prestashopFields })
        })
        const data = await res.json()
        if (!res.ok) return `Error al consultar la tienda: ${data.error || 'error desconocido'}.`
        return data.result || ''
      }

      const { text } = suggestTools.length > 0
        ? await callAIProviderWithTools({ ...callParams, tools: suggestTools, executeTool: executeSuggestTool })
        : await callAIProvider(callParams)
      if (text?.trim()) setTypedMessage(text.trim())
    } catch {
      // Silent fail — leave composer untouched
    } finally {
      setAiSuggesting(false)
    }
  }

  const handleAskCopilot = async () => {
    const question = copilotInput.trim()
    if (!question || copilotLoading || !activeContact) return
    setCopilotInput('')
    const priorMessages = copilotMessages
    setCopilotMessages(prev => [...prev, { role: 'user', content: question }])
    setCopilotLoading(true)
    try {
      const toolConfig = resolveToolProviderModel(activeBot?.settings, 'copiloto')
      if (!toolConfig) {
        setCopilotMessages(prev => [...prev, { role: 'assistant', content: 'No hay ninguna cuenta de IA conectada. Ve a Ajustes → Integraciones y conecta OpenAI, Claude, Gemini o DeepSeek.' }])
        return
      }
      const { provider, apiKey, model } = toolConfig

      let transcriptSource: { sender: string; content: string }[] = activeMessages
      if (!isDemoMode() && activeConvId) {
        try {
          const { supabase } = await import('@/lib/supabase')
          const { data } = await supabase
            .from('messages')
            .select('sender, content, is_internal_note, created_at')
            .eq('conversation_id', activeConvId)
            .order('created_at', { ascending: false })
            .limit(COPILOT_TRANSCRIPT_MAX_MESSAGES)
          if (data && data.length > 0) transcriptSource = data.slice().reverse()
        } catch (e) {
          console.error('Copiloto: no se pudo cargar el historial completo, usando lo ya cargado en memoria', e)
        }
      }
      const transcript = transcriptSource.slice(-COPILOT_TRANSCRIPT_MAX_MESSAGES).map(m =>
        `${m.sender === 'contact' ? contactDisplayName(activeContact) : m.sender === 'bot' ? 'Bot' : 'Asesor'}: ${m.content}`
      ).join('\n')

      const copilotPrompt = activeBot?.settings?.aiSystemPrompt || DEFAULT_COPILOT_PROMPT

      const promptBlocks = activeBot?.settings?.copilotIA?.promptBlocks || []
      let catalogText = ''
      if (promptBlocks.length > 0) {
        const relevantIds = await selectRelevantCopilotBlocks(
          toolConfig,
          `${question}\n\nConversación con el cliente:\n${transcript || '(sin mensajes todavía)'}`,
          priorMessages,
          promptBlocks
        )
        const relevantBlocks = promptBlocks.filter((b: any) => relevantIds.includes(b.id))
        if (relevantBlocks.length > 0) {
          catalogText = '\n\n' + relevantBlocks.map((b: any) => `## ${b.title}\n${b.content}`).join('\n\n')
        }
      }
      const systemPrompt = `${COPILOT_ROLE_GUARD}\n\n${COPILOT_INFORMATIC_TONE}\n\n${copilotPrompt}${catalogText}\n\nConversación real con el cliente ${contactDisplayName(activeContact)} hasta ahora (contexto — el asesor te está hablando a ti, no al cliente):\n${transcript || '(sin mensajes todavía)'}`
      const callParams = {
        provider,
        apiKey,
        model,
        systemPrompt,
        history: priorMessages,
        userMessage: question,
        temperature: 0.5,

        maxTokens: 8000
      }

      const { tools: copilotTools, execute: executeCopilotTool } = buildCopilotBaseTools({
        bot: activeBot,
        logNote: activeConvId ? (content: string) => addInternalNote(activeConvId, content) : undefined
      })

      const { text } = copilotTools.length > 0
        ? await callAIProviderWithTools({ ...callParams, tools: copilotTools, executeTool: executeCopilotTool })
        : await callAIProvider(callParams)
      setCopilotMessages(prev => [...prev, { role: 'assistant', content: text || 'No pude generar una respuesta. Intenta de nuevo.' }])
    } catch (err: any) {
      setCopilotMessages(prev => [...prev, { role: 'assistant', content: `Error al consultar la IA: ${err.message || 'inténtalo de nuevo.'}` }])
    } finally {
      setCopilotLoading(false)
    }
  }

  const handleFileButtonClick = () => fileInputRef.current?.click()

  const MAX_UPLOAD_BYTES = 4 * 1024 * 1024

  const uploadFileOnly = async (file: File): Promise<Attachment | null> => {
    const type = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'document'

    if (type !== 'image') {

      try {
        const { url, error } = await uploadFileDirect(file, type)
        if (url) return { url, type: type as any, name: file.name }
        alert(error || `No se pudo adjuntar "${file.name}". Inténtalo de nuevo.`)
        return null
      } catch (err: any) {
        alert(err?.message || `No se pudo adjuntar "${file.name}". Inténtalo de nuevo.`)
        return null
      }
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      alert(`"${file.name}" pesa ${(file.size / (1024 * 1024)).toFixed(1)} MB — el máximo para adjuntar una imagen directo desde una conversación es 4 MB. Prueba comprimirla o mándala desde Medios.`)
      return null
    }
    try {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('type', type)
      const res = await fetch('/api/upload-media', { method: 'POST', body: formData })
      const data = await res.json()
      if (data.url) {

        return { url: data.url, type: type as any, name: file.name }
      }

      alert(data.error || `No se pudo adjuntar "${file.name}". Inténtalo de nuevo.`)
      return null
    } catch (err: any) {
      alert(err?.message || `No se pudo adjuntar "${file.name}". Inténtalo de nuevo.`)
      return null
    }
  }

  const uploadAndSendFile = async (file: File) => {
    if (!activeConvId) return
    setUploadingFile(true)
    try {
      const attachment = await uploadFileOnly(file)
      if (attachment) {
        sendMessage(activeConvId, 'operator', '', [attachment], undefined, undefined, undefined,
          replyingTo ? { replyTo: { messageId: replyingTo.id, sender: replyingTo.sender, preview: replyingTo.preview, attachmentUrl: replyingTo.attachmentUrl } } : undefined)
        setReplyingTo(null)
      }
    } finally {
      setUploadingFile(false)
    }
  }

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    if (fileInputRef.current) fileInputRef.current.value = ''
    if (files.length === 0 || !activeConvId) return
    setUploadingFile(true)
    try {
      const uploaded = await Promise.all(files.map(file => uploadFileOnly(file)))
      const attachments = uploaded.filter((a): a is Attachment => a !== null)
      if (attachments.length > 0) {
        sendMessage(activeConvId, 'operator', '', attachments, undefined, undefined, undefined,
          replyingTo ? { replyTo: { messageId: replyingTo.id, sender: replyingTo.sender, preview: replyingTo.preview, attachmentUrl: replyingTo.attachmentUrl } } : undefined)
        setReplyingTo(null)
      }
    } finally {
      setUploadingFile(false)
    }
  }

  const handleComposerPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items
    if (!items || !activeConvId) return
    const imageItem = Array.from(items).find(item => item.type.startsWith('image/'))
    if (!imageItem) return
    const file = imageItem.getAsFile()
    if (!file) return
    e.preventDefault()
    uploadAndSendFile(file)
  }

  const requestBotHandoff = () => {
    if (!activeConv) return
    if (activeConv.status === 'bot') {
      changeConversationStatus(activeConv.id, 'open')
      return
    }
    if (!canHandoffAny) {
      alert('No tienes permiso para transferir conversaciones al bot. Pídeselo a un administrador (Ajustes → Administradores).')
      return
    }
    setShowBotHandoffConfirm(true)
  }

  const HANDOFF_SUMMARY_EXCLUDED_CUFS = new Set([
    'analisis_conversacion', 'archivado', 'blocked', 'hora_local', 'contact_date',
    'idioma', 'pais', 'país', 'continente', 'genero', 'género'
  ])

  const confirmBotHandoff = async (analyze: boolean) => {
    if (!activeConv) return
    if (analyze && activeContact) {
      setAnalyzingHandoff(true)
      try {
        const transcript = activeMessages
          .map(m => `${m.sender === 'contact' ? activeContact.first_name : m.sender === 'operator' ? 'Agente' : 'Bot'}: ${m.content}`)
          .join('\n')

        const cufLines = Object.entries(activeContact.variables || {})
          .filter(([key, value]) => !HANDOFF_SUMMARY_EXCLUDED_CUFS.has(key) && !key.startsWith('__') && String(value ?? '').trim())
          .map(([key, value]) => `${key}: ${value}`)
          .join('\n')
        const realKey = activeBot?.settings?.openaiKey
        const isRealKey = realKey && realKey.startsWith('sk-') && !realKey.endsWith('...')
        let summary = ''

        if (isRealKey && (transcript.trim() || cufLines)) {
          const userContent = cufLines
            ? `Campos guardados del contacto (pueden incluir citas agendadas, reservas u otros datos ya confirmados — inclúyelos en el resumen si son relevantes, aunque no se mencionen en el texto de abajo):\n${cufLines}\n\nConversación:\n${transcript}`
            : transcript
          const response = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${realKey}` },
            body: JSON.stringify({
              model: 'gpt-4o-mini',
              messages: [
                { role: 'system', content: 'Analiza esta conversación entre un cliente y un agente humano, junto con los campos ya guardados del contacto (si se incluyen). Resume en 2-3 frases el contexto, lo que el cliente necesita, cualquier compromiso o pendiente, y si ya tiene una cita/reserva agendada (con fecha si está disponible), para que un chatbot pueda dar seguimiento de forma coherente sin ofrecer agendar algo que ya existe. Responde solo con el resumen, en español.' },
                { role: 'user', content: userContent }
              ],
              temperature: 0.5,
              max_tokens: 250
            })
          })
          const data = await response.json()
          summary = data.choices?.[0]?.message?.content?.trim() || ''
        }

        if (!summary) {
          const lastContactMsg = [...activeMessages].reverse().find(m => m.sender === 'contact')
          const base = lastContactMsg
            ? `El cliente mencionó: "${lastContactMsg.content.slice(0, 150)}". Un agente estuvo atendiendo la conversación antes de devolverla al bot.`
            : 'Un agente humano estuvo atendiendo esta conversación antes de devolverla al bot.'

          summary = cufLines ? `${base}\n\nDatos ya guardados del contacto:\n${cufLines}` : base
        }

        updateContactVariables(activeContact.id, 'analisis_conversacion', summary)
      } catch {
        // Silent fail — proceed with handoff regardless
      } finally {
        setAnalyzingHandoff(false)
      }
    }
    changeConversationStatus(activeConv.id, 'bot')
    setShowBotHandoffConfirm(false)
  }

  const handleAnalyzeAndRespond = async () => {
    if (!activeConv || triggeringBotResponse) return
    setTriggeringBotResponse(true)
    try {
      const res = await fetch('/api/inbox/trigger-bot-response', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId: activeConv.id })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        alert(data.error || 'No se pudo contestar el último mensaje.')
        return
      }
      setShowBotHandoffConfirm(false)
    } catch (err: any) {
      alert(err?.message || 'No se pudo contestar el último mensaje.')
    } finally {
      setTriggeringBotResponse(false)
    }
  }

  const countTodo = Math.max(inboxCounts?.total ?? 0, myConversations.length)
  const countMiBandeja = inboxCounts
    ? Math.max(inboxCounts.assignedToMe, myConversations.filter(c => !!currentAdmin && (c.assigned_admin_ids || []).includes(currentAdmin.id)).length)
    : myConversations.filter(c => !!currentAdmin && (c.assigned_admin_ids || []).includes(currentAdmin.id)).length
  const countSinAsignar = inboxCounts
    ? Math.max(inboxCounts.unassigned, myConversations.filter(c => !(c.assigned_admin_ids || []).length).length)
    : myConversations.filter(c => !(c.assigned_admin_ids || []).length).length

  const lastRealSenderByConvId = useMemo(() => {
    const map = new Map<string, { sender: string; createdAt: number }>()

    const dismissedAt = new Map<string, number>()
    for (const m of messages) {
      if (m.is_internal_note) {
        if (String(m.content || '').startsWith(PENDING_DISMISS_PREFIX)) {
          const t = new Date(m.created_at).getTime()
          if (t > (dismissedAt.get(m.conversation_id) || 0)) dismissedAt.set(m.conversation_id, t)
        }
        continue
      }
      const existing = map.get(m.conversation_id)
      const createdAt = new Date(m.created_at).getTime()
      if (!existing || createdAt > existing.createdAt) {
        map.set(m.conversation_id, { sender: m.sender, createdAt })
      }
    }
    for (const [convId, t] of dismissedAt) {
      const last = map.get(convId)
      if (last && last.sender === 'contact' && last.createdAt <= t) map.set(convId, { sender: 'dismissed', createdAt: last.createdAt })
    }
    return map
  }, [messages])

  const countSinResponder = myConversations.filter(c => lastRealSenderByConvId.get(c.id)?.sender === 'contact').length
  const countSeguimiento = myContacts.filter(c => c.tags?.includes('Seguimiento')).length
  const countNoLeido = myContacts.filter(c => c.tags?.includes('No leído')).length
  const countSpam = myContacts.filter(c => c.tags?.includes('Spam')).length

  const inboxFilterOptions: Array<{ id: typeof inboxFilter; label: string; count: number }> = [
    { id: 'todo', label: 'Todo', count: countTodo },
    { id: 'mi_bandeja', label: 'Mi bandeja de entrada', count: countMiBandeja },
    { id: 'sin_asignar', label: 'Sin asignar', count: countSinAsignar },
    { id: 'sin_responder', label: 'Sin responder', count: countSinResponder },
    { id: 'seguimiento', label: 'Seguimiento', count: countSeguimiento },
    { id: 'no_leido', label: 'No leído', count: countNoLeido },
    { id: 'spam', label: 'Spam', count: countSpam }
  ]

  const searchQueryLower = searchQuery.trim().toLowerCase()

  useEffect(() => {
    const q = searchQuery.trim()
    if (!q || !activeBotId) return
    const statusFilter = chatModeStatusFilter(chatMode)
    const timer = setTimeout(() => {
      searchConversations(activeBotId, q, statusFilter)
    }, 400)
    return () => clearTimeout(timer)
  }, [searchQuery, activeBotId, chatMode, searchConversations])

  const [activeChannelTypes, setActiveChannelTypes] = useState<string[]>([])
  useEffect(() => {
    if (!activeBotId || isDemoMode()) { setActiveChannelTypes([]); return }
    const cacheKey = `inboxActiveChannels:${activeBotId}`
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null')
      setActiveChannelTypes(Array.isArray(cached) ? cached.map(String) : [])
    } catch {
      setActiveChannelTypes([])
    }
    let cancelled = false
    ;(async () => {
      try {
        const { supabase } = await import('@/lib/supabase')
        const { data, error } = await supabase.from('channels').select('type, status').eq('bot_id', activeBotId)
        if (cancelled || error) return
        const types = Array.from(new Set((data || [])
          .filter((ch: any) => !ch.status || String(ch.status).toLowerCase() === 'active')
          .map((ch: any) => String(ch.type))))
        setActiveChannelTypes(types)
        try { localStorage.setItem(cacheKey, JSON.stringify(types)) } catch {}
      } catch {
        // Sin red: se queda con lo guardado.
      }
    })()
    return () => { cancelled = true }
  }, [activeBotId])
  const availableChannelFilters = useMemo(
    () => INBOX_CHANNEL_FILTERS.filter(f => f.dbTypes.some(t => activeChannelTypes.includes(t))),
    [activeChannelTypes]
  )

  useEffect(() => {
    if (channelFilter && activeChannelTypes.length > 0 && !availableChannelFilters.some(f => f.token === channelFilter)) setChannelFilter('')
  }, [channelFilter, activeChannelTypes, availableChannelFilters])

  const filteredConvs = useMemo(() => myConversations.filter(c => {
    if (chatMode === 'humano') {

      if (c.status === 'bot') return false
    } else if (chatMode === 'bot') {
      if (c.status !== 'bot') return false
    }

    const contact = contactsById.get(c.contact_id)
    if (channelFilter && inboxChannelToken(c.channel_id, contact) !== channelFilter) return false
    if (!contact) return true

    const isProvider = (contact.tags || []).some((t: string) => ASSISTANT_TAB_TAGS.includes(t))
    if (chatMode === 'asistente') {
      if (!isProvider) return false
    } else if (isProvider) {
      return false
    }

    const isSpam = (contact.tags || []).includes('Spam')
    if (inboxFilter === 'spam') {
      if (!isSpam) return false
    } else if (isSpam) {
      return false
    } else {
      let matchesTab = true
      if (inboxFilter === 'mi_bandeja') matchesTab = !!currentAdmin && (c.assigned_admin_ids || []).includes(currentAdmin.id)
      else if (inboxFilter === 'sin_asignar') matchesTab = !(c.assigned_admin_ids || []).length
      else if (inboxFilter === 'sin_responder') matchesTab = lastRealSenderByConvId.get(c.id)?.sender === 'contact'
      else if (inboxFilter === 'seguimiento') matchesTab = (contact.tags || []).includes('Seguimiento')
      else if (inboxFilter === 'no_leido') matchesTab = (contact.tags || []).includes('No leído')
      if (!matchesTab) return false
    }

    if (searchQueryLower) {

      const haystack = `${contactDisplayName(contact)} ${contact.first_name || ''} ${contact.last_name || ''} ${contact.whatsapp_id || ''}`.toLowerCase()
      const nameMatch = searchQueryLower.split(/\s+/).filter(Boolean).every(w => haystack.includes(w))
      const phoneMatch = (contact.whatsapp_id || '').toLowerCase().includes(searchQueryLower)
      const messageMatch = messages.some(m =>
        m.conversation_id === c.id && !m.is_internal_note && (m.content || '').toLowerCase().includes(searchQueryLower)
      )
      if (!nameMatch && !phoneMatch && !messageMatch) return false
    }

    return true
  }).sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime()),
  [myConversations, chatMode, contactsById, inboxFilter, currentAdmin, searchQueryLower, messages, lastRealSenderByConvId, channelFilter])

  useEffect(() => {
    setVisibleConversationCount(15)
  }, [chatMode, inboxFilter, searchQueryLower, channelFilter])

  const displayedConvs = useMemo(() => filteredConvs.slice(0, visibleConversationCount), [filteredConvs, visibleConversationCount])

  async function loadMoreConversations() {
    if (loadingMoreConversations) return
    if (!hasMoreConversations || !activeBotId) return

    const statusFilter = chatModeStatusFilter(chatMode)

    const relevantConvs = myConversations.filter(c =>
      (!statusFilter || statusFilter.includes(c.status))
      && (!channelFilter || inboxChannelToken(c.channel_id, contactsById.get(c.contact_id)) === channelFilter))
    const oldestLoaded = relevantConvs.reduce<string | null>((oldest, c) => {
      if (!c.last_message_at) return oldest
      if (!oldest || new Date(c.last_message_at).getTime() < new Date(oldest).getTime()) return c.last_message_at
      return oldest
    }, null) || new Date().toISOString()

    setLoadingMoreConversations(true)
    try {
      const channelTypes = channelFilter ? INBOX_CHANNEL_FILTERS.find(f => f.token === channelFilter)?.dbTypes : undefined
      const { hasMore, fetched } = await loadOlderConversations(activeBotId, oldestLoaded, statusFilter, channelTypes)
      setHasMoreConversations(hasMore)
      if (fetched > 0) setVisibleConversationCount(v => v + 15)
    } finally {
      setLoadingMoreConversations(false)
    }
  }

  const autoFillAttemptsRef = useRef(0)
  useEffect(() => {
    autoFillAttemptsRef.current = 0
  }, [chatMode, inboxFilter, activeBotId, channelFilter])
  useEffect(() => {
    if (searchQueryLower) return
    if (loadingMoreConversations || !hasMoreConversations) return

    if (filteredConvs.length >= 15) return

    if (autoFillAttemptsRef.current >= 5) return
    autoFillAttemptsRef.current += 1
    loadMoreConversations()
  }, [filteredConvs.length, loadingMoreConversations, hasMoreConversations, searchQueryLower, chatMode, inboxFilter, activeBotId, channelFilter])

  async function handleConversationListScroll(e: React.UIEvent<HTMLDivElement>) {
    if (loadingMoreConversations) return
    const el = e.currentTarget
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 200
    if (!nearBottom) return

    if (visibleConversationCount < filteredConvs.length) {
      setVisibleConversationCount(v => v + 15)
      return
    }

    await loadMoreConversations()
  }

  const handleSuperassistantFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (superassistantFileInputRef.current) superassistantFileInputRef.current.value = ''
    if (!file) return
    setSuperassistantAttaching(true)
    try {
      const uploaded = await uploadFileOnly(file)
      if (uploaded) setSuperassistantAttachments(prev => prev.some(a => a.url === uploaded.url) ? prev : [...prev, uploaded])
    } finally {
      setSuperassistantAttaching(false)
    }
  }

  const addSuperassistantMediaItems = (items: { url: string; name: string; file_type?: string }[]) => {
    if (items.length === 0) return
    setSuperassistantAttachments(prev => {
      const next = [...prev]
      for (const item of items) {
        if (next.some(a => a.url === item.url)) continue
        next.push({ url: item.url, type: mediaAttachmentType(item.file_type), name: item.name })
      }
      return next
    })
  }

  const superassistantWaCopies = useMemo(() => {
    const hidden = new Set<string>()
    const namesByNote = new Map<string, string[]>()
    const admins: any[] = Array.isArray(activeBot?.settings?.admins) ? activeBot!.settings.admins : []
    const adminNameForPhone = (phone: string) => {
      const tail = phone.replace(/\D/g, '').slice(-10)
      return admins.find(a => tail && String(a.phone || '').replace(/\D/g, '').slice(-10) === tail)?.name || phone
    }
    let lastNoticeId: string | null = null
    for (const m of activeMessages) {
      if (!m.is_internal_note) continue
      if (m.content?.startsWith('🦸 [Superasistente]: Avisando al equipo')) {
        lastNoticeId = m.id
        continue
      }
      const phone = m.payload?.superasistente_admin_phone
      if (!phone) continue
      hidden.add(m.id)
      if (lastNoticeId) {
        const names = namesByNote.get(lastNoticeId) || []
        const name = adminNameForPhone(String(phone))
        if (!names.includes(name)) names.push(name)
        namesByNote.set(lastNoticeId, names)
      }
    }
    return { hidden, namesByNote }
  }, [activeMessages, activeBot?.settings?.admins])

  useEffect(() => { setSuperassistantAdminAnswer('') }, [activeConvId])
  const superassistantCanSend = !!(typedMessage.trim() || (superassistantAttachments.length > 0 && !superassistantEmailTo.trim()) || pendingSuperassistantTemplate)
  const handleSendSuperassistant = async () => {
    if (!superassistantCanSend || !activeConvId || !activeBot?.id || superassistantSending) return
    setSuperassistantSending(true)
    setSuperassistantError('')
    setSuperassistantAdminAnswer('')
    try {
      const res = await fetch('/api/superasistente/respond', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botId: activeBot.id,
          conversationId: activeConvId,
          guidance: typedMessage.trim(),
          adminName: currentAdmin?.name || currentUserEmail || undefined,
          emailTo: superassistantEmailTo.trim() || undefined,
          attachments: superassistantAttachments.length > 0 ? superassistantAttachments : undefined,
          replyToMessageId: replyingTo?.id,
          template: pendingSuperassistantTemplate ? { ...pendingSuperassistantTemplate, renderedText: typedMessage.trim() } : undefined
        })
      })
      const data = await res.json()
      if (!res.ok) {
        setSuperassistantError(data.error || 'No se pudo responder con el Superasistente.')
        return
      }
      if (data.adminAnswer) setSuperassistantAdminAnswer(String(data.adminAnswer))
      setTypedMessage('')
      setSuperassistantEmailTo('')
      setSuperassistantAttachments([])
      setSuperassistantMediaMenuOpen(false)
      setSuperassistantMediaMenuFolderId(null)
      setReplyingTo(null)
      setPendingSuperassistantTemplate(null)
    } catch (err: any) {
      setSuperassistantError(err.message || 'No se pudo responder con el Superasistente.')
    } finally {
      setSuperassistantSending(false)
    }
  }

  const quoterAssistantModeOn = activeBot?.settings?.quoter?.assistantMode === true
  const imageProposalsToolOn = (
    activeBot?.settings?.aiTools?.imageProposalsGenerate === true ||
    activeBot?.settings?.aiTools?.imageProposalsModifyUserImage === true ||
    activeBot?.settings?.aiTools?.imageProposalsUseMediaReference === true ||
    activeBot?.settings?.aiTools?.imageProposalsModifyLastSent === true
  )

  const imageProposalsSearchOn = activeBot?.settings?.aiTools?.imageProposalsSearch === true
  const serperApiKey: string = activeBot?.settings?.serperApiKey || ''
  const [quotingImageUrl, setQuotingImageUrl] = useState<string | null>(null)
  const [quoteImageError, setQuoteImageError] = useState<{ url: string; message: string } | null>(null)

  const handleQuoteImage = async (imageUrl: string) => {
    if (!activeConvId || !activeBot?.id || quotingImageUrl) return

    let addToExisting = false
    const pendingPhotos: string[] = quoterDraft && quoterDraft.status === 'draft'
      ? [quoterDraft.image_url, ...(Array.isArray(quoterDraft.image_urls) ? quoterDraft.image_urls : [])].filter(Boolean)
      : []
    if (pendingPhotos.length > 0 && !pendingPhotos.includes(imageUrl)) {
      addToExisting = window.confirm('Ya hay una cotización pendiente con otra foto.\n\nAceptar: AGREGAR esta foto a esa misma cotización (se cotizan juntas y se guardan las dos fotos).\nCancelar: hacer una cotización NUEVA solo de esta foto (reemplaza la pendiente).')
    }
    setQuotingImageUrl(imageUrl)
    setQuoteImageError(null)
    try {
      const res = await fetch('/api/cotizador/quote-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: activeBot.id, conversationId: activeConvId, imageUrl, addToExisting })
      })
      const data = await res.json()
      if (!res.ok) {
        setQuoteImageError({ url: imageUrl, message: data.error || 'No se pudo cotizar esa foto.' })
        return
      }
      setRightPanelTab('herramientas')
      setToolsOpenSection('cotizador')
      await loadQuoterDraft()
      loadPendingQuoterDrafts(activeBot.id)
    } catch (err: any) {
      setQuoteImageError({ url: imageUrl, message: err.message || 'No se pudo cotizar esa foto.' })
    } finally {
      setQuotingImageUrl(null)
    }
  }

  const [proposalOpenUrl, setProposalOpenUrl] = useState<string | null>(null)
  const [proposalText, setProposalText] = useState('')
  const [proposalGeneratingUrl, setProposalGeneratingUrl] = useState<string | null>(null)
  const [proposalError, setProposalError] = useState<{ url: string; message: string } | null>(null)

  const [proposalReferenceUrl, setProposalReferenceUrl] = useState<string | null>(null)
  const [proposalReferencePickerOpen, setProposalReferencePickerOpen] = useState(false)
  const [proposalUploading, setProposalUploading] = useState(false)
  const proposalReferenceFileInputRef = useRef<HTMLInputElement>(null)

  const conversationImageUrls = useMemo(() => {
    const urls: string[] = []
    const seen = new Set<string>()
    for (const m of activeMessages) {
      const atts = Array.isArray((m as any).attachments) ? (m as any).attachments : []
      for (const a of atts) {
        if (a?.type === 'image' && a?.url && !seen.has(a.url)) {
          seen.add(a.url)
          urls.push(a.url)
        }
      }
    }
    return urls
  }, [activeMessages])

  const toggleImageProposalBox = (imageUrl: string) => {
    setProposalOpenUrl(prev => (prev === imageUrl ? null : imageUrl))
    setProposalText('')
    setProposalError(null)
    setProposalReferenceUrl(null)
    setProposalReferencePickerOpen(false)
  }

  const handleProposalReferenceFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (proposalReferenceFileInputRef.current) proposalReferenceFileInputRef.current.value = ''
    if (!file) return
    setProposalUploading(true)
    try {
      const uploaded = await uploadFileOnly(file)
      if (uploaded) {
        setProposalReferenceUrl(uploaded.url)
        setProposalReferencePickerOpen(false)
      }
    } finally {
      setProposalUploading(false)
    }
  }

  const handleGenerateImageProposal = async (boxUrl: string, referenceImageUrl?: string) => {
    const instructions = proposalText.trim()
    if (!instructions || !activeConvId || !activeBot?.id || proposalGeneratingUrl) return
    setProposalGeneratingUrl(boxUrl)
    setProposalError(null)
    try {
      const res = await fetch('/api/image-proposal/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: activeBot.id, conversationId: activeConvId, imageUrl: boxUrl, instructions, referenceImageUrl })
      })
      const data = await res.json()
      if (!res.ok) {
        setProposalError({ url: boxUrl, message: data.error || 'No se pudo generar la propuesta visual.' })
        return
      }

      setProposalOpenUrl(null)
      setProposalText('')
      setProposalReferenceUrl(null)
      setProposalReferencePickerOpen(false)
      setRightPanelTab('herramientas')
      setToolsOpenSection('imageProposal')
      setImageProposalDrafts(prev => [data.draft, ...prev])
      setPendingImageProposalConvIds(prev => new Set(prev).add(activeConvId))
    } catch (err: any) {
      setProposalError({ url: boxUrl, message: err.message || 'No se pudo generar la propuesta visual.' })
    } finally {
      setProposalGeneratingUrl(null)
    }
  }

  const loadQuoterDraft = async () => {
    if (!activeConvId || !activeBot?.id) { setQuoterDraft(null); return }
    setQuoterDraftLoading(true)
    setQuoterDraftError('')
    try {
      const res = await fetch(`/api/cotizador/draft?botId=${activeBot.id}&conversationId=${activeConvId}`)
      const data = await res.json()
      if (!res.ok) {
        setQuoterDraftError(data.error || 'No se pudo cargar el borrador.')
        return
      }
      setQuoterDraft(data.draft || null)
    } catch (err: any) {
      setQuoterDraftError(err.message || 'No se pudo cargar el borrador.')
    } finally {
      setQuoterDraftLoading(false)
    }
  }

  useEffect(() => {
    if (rightPanelTab !== 'herramientas') return
    loadQuoterDraft()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rightPanelTab, activeConvId])

  const loadPendingQuoterDrafts = async (botId: string) => {
    try {
      const res = await fetch(`/api/cotizador/pending-drafts?botId=${botId}`)
      const data = await res.json()
      if (res.ok) setPendingQuoterDraftConvIds(new Set(data.conversationIds || []))
    } catch {
      // El punto morado es informativo — un sondeo fallido no debe romper nada más del Inbox.
    }
  }

  useEffect(() => {
    if (!activeBotId || activeBot?.settings?.quoter?.assistantMode !== true) {
      setPendingQuoterDraftConvIds(new Set())
      return
    }
    loadPendingQuoterDrafts(activeBotId)
    const interval = setInterval(() => loadPendingQuoterDrafts(activeBotId), 20000)
    return () => clearInterval(interval)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBotId, activeBot?.settings?.quoter?.assistantMode])

  const handleQuoterCorrection = async () => {
    if (!quoterCorrectionInput.trim() || !quoterDraft?.id || !activeBot?.id || quoterCorrecting) return
    setQuoterCorrecting(true)
    setQuoterDraftError('')
    try {
      const res = await fetch('/api/cotizador/draft-correct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botId: activeBot.id,
          draftId: quoterDraft.id,
          correctionText: quoterCorrectionInput.trim(),
          adminName: currentAdmin?.name || currentUserEmail || undefined
        })
      })
      const data = await res.json()
      if (!res.ok) {
        setQuoterDraftError(data.error || 'No se pudo aplicar la corrección.')
        return
      }
      setQuoterDraft(data.draft)
      setQuoterCorrectionInput('')
    } catch (err: any) {
      setQuoterDraftError(err.message || 'No se pudo aplicar la corrección.')
    } finally {
      setQuoterCorrecting(false)
    }
  }

  const [holdingForWindowId, setHoldingForWindowId] = useState<string | null>(null)
  const handleHoldForWindow = async (messageId: string) => {
    if (holdingForWindowId) return
    setHoldingForWindowId(messageId)
    try {
      const res = await fetch('/api/inbox/hold-for-window', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) alert(data.error || 'No se pudo mandar la plantilla.')
    } catch (err: any) {
      alert(err.message || 'No se pudo mandar la plantilla.')
    } finally {
      setHoldingForWindowId(null)
    }
  }

  const handleSendQuoterDraft = async () => {
    if (!quoterDraft?.id || !activeBot?.id || quoterSending) return
    setQuoterSending(true)
    setQuoterDraftError('')
    try {
      const res = await fetch('/api/cotizador/draft-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botId: activeBot.id,
          draftId: quoterDraft.id,
          adminName: currentAdmin?.name || currentUserEmail || undefined
        })
      })
      const data = await res.json()
      if (!res.ok) {
        setQuoterDraftError(data.error || 'No se pudo mandar la cotización.')
        return
      }
      setQuoterDraft(null)

      setPendingQuoterDraftConvIds(prev => {
        const next = new Set(prev)
        next.delete(activeConvId || '')
        return next
      })
    } catch (err: any) {
      setQuoterDraftError(err.message || 'No se pudo mandar la cotización.')
    } finally {
      setQuoterSending(false)
    }
  }

  const loadImageProposalDraft = async () => {
    if (!activeConvId || !activeBot?.id) { setImageProposalDrafts([]); return }
    setImageProposalDraftLoading(true)
    setImageProposalDraftError('')
    try {
      const res = await fetch(`/api/image-proposal/draft?botId=${activeBot.id}&conversationId=${activeConvId}`)
      const data = await res.json()
      if (!res.ok) {
        setImageProposalDraftError(data.error || 'No se pudo cargar el borrador.')
        return
      }
      setImageProposalDrafts(Array.isArray(data.drafts) ? data.drafts : (data.draft ? [data.draft] : []))
    } catch (err: any) {
      setImageProposalDraftError(err.message || 'No se pudo cargar el borrador.')
    } finally {
      setImageProposalDraftLoading(false)
    }
  }

  useEffect(() => {
    if (rightPanelTab !== 'herramientas') return
    loadImageProposalDraft()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rightPanelTab, activeConvId])

  useEffect(() => {
    if (rightPanelTab !== 'herramientas') return
    if (activeConv && pendingQuoterDraftConvIds.has(activeConv.id)) { setToolsOpenSection('cotizador'); return }
    if (activeConv && pendingImageProposalConvIds.has(activeConv.id)) { setToolsOpenSection('imageProposal'); return }
    if (activeConv && pendingPdfProposalConvIds.has(activeConv.id)) { openPdfProposalMenu(); return }
    setToolsOpenSection(prev => prev ?? 'copiloto')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rightPanelTab, activeConvId])

  const loadPendingImageProposalDrafts = async (botId: string) => {
    try {
      const res = await fetch(`/api/image-proposal/pending-drafts?botId=${botId}`)
      const data = await res.json()
      if (res.ok) setPendingImageProposalConvIds(new Set(data.conversationIds || []))
    } catch {
      // El punto es informativo — un sondeo fallido no debe romper nada más del Inbox.
    }
  }

  useEffect(() => {
    if (!activeBotId) { setPendingImageProposalConvIds(new Set()); return }
    loadPendingImageProposalDrafts(activeBotId)
    const interval = setInterval(() => loadPendingImageProposalDrafts(activeBotId), 20000)
    return () => clearInterval(interval)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBotId])

  const handleSendImageProposalDraft = async (draftId: string) => {
    if (!draftId || !activeBot?.id || imageProposalSendingId) return
    setImageProposalSendingId(draftId)
    setImageProposalDraftError('')
    try {
      const res = await fetch('/api/image-proposal/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botId: activeBot.id,
          draftId,
          adminName: currentAdmin?.name || currentUserEmail || undefined
        })
      })
      const data = await res.json()
      if (!res.ok) {
        setImageProposalDraftError(data.error || 'No se pudo mandar la propuesta visual.')
        return
      }

      const remaining = imageProposalDrafts.filter(d => d.id !== draftId)
      setImageProposalDrafts(remaining)
      if (remaining.filter(d => d.status === 'draft').length === 0) {

        setPendingImageProposalConvIds(prev => {
          const next = new Set(prev)
          next.delete(activeConvId || '')
          return next
        })
      }
      await loadImageProposalDraft()
    } catch (err: any) {
      setImageProposalDraftError(err.message || 'No se pudo mandar la propuesta visual.')
    } finally {
      setImageProposalSendingId(null)
    }
  }

  const handleSearchImages = async () => {
    if (!activeBot?.id || !imageSearchQuery.trim() || imageSearchLoading) return
    setImageSearchLoading(true)
    setImageSearchError('')
    setImageSearchResults(null)
    try {
      const res = await fetch('/api/image-search/tool-call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botId: activeBot.id,
          apiKey: serperApiKey,
          consulta: imageSearchQuery.trim(),
          siteFilter: activeBot.settings?.aiTools?.imageProposalsSiteFilter || ''
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Error al buscar imágenes.')
      setImageSearchResults(data.results || [])
    } catch (err: any) {
      setImageSearchError(err.message || 'Error al buscar imágenes.')
    } finally {
      setImageSearchLoading(false)
    }
  }

  const handlePickSearchedImage = async (url: string) => {
    if (!activeBot?.id || !activeConvId || imageSearchPickingUrl) return
    setImageSearchPickingUrl(url)
    setImageProposalDraftError('')
    try {
      const res = await fetch('/api/image-proposal/from-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botId: activeBot.id,
          conversationId: activeConvId,
          imageUrl: url,
          query: imageSearchQuery.trim()
        })
      })
      const data = await res.json()
      if (!res.ok) {
        setImageProposalDraftError(data.error || 'No se pudo guardar el borrador.')
        return
      }
      setImageProposalDrafts(prev => [data.draft, ...prev])
      setImageSearchResults(null)
      setImageSearchQuery('')
      setImageSearchSelectedUrls(new Set())
      setPendingImageProposalConvIds(prev => new Set(prev).add(activeConvId))
    } catch (err: any) {
      setImageProposalDraftError(err.message || 'No se pudo guardar el borrador.')
    } finally {
      setImageSearchPickingUrl(null)
    }
  }

  const toggleSearchedImageSelected = (url: string) => {
    setImageSearchSelectedUrls(prev => {
      const next = new Set(prev)
      if (next.has(url)) next.delete(url)
      else next.add(url)
      return next
    })
  }

  const handleSaveSelectedSearchedImages = async () => {
    if (!activeBot?.id || !activeConvId || imageSearchSelectedUrls.size === 0 || imageSearchSavingSelection) return
    setImageSearchSavingSelection(true)
    setImageProposalDraftError('')
    try {
      const res = await fetch('/api/image-proposal/from-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botId: activeBot.id,
          conversationId: activeConvId,
          imageUrls: Array.from(imageSearchSelectedUrls),
          query: imageSearchQuery.trim()
        })
      })
      const data = await res.json()
      if (!res.ok) {
        setImageProposalDraftError(data.error || 'No se pudieron guardar los borradores.')
        return
      }
      const newDrafts = Array.isArray(data.drafts) ? data.drafts : (data.draft ? [data.draft] : [])
      setImageProposalDrafts(prev => [...newDrafts, ...prev])
      setImageSearchResults(null)
      setImageSearchQuery('')
      setImageSearchSelectedUrls(new Set())
      setPendingImageProposalConvIds(prev => new Set(prev).add(activeConvId))
    } catch (err: any) {
      setImageProposalDraftError(err.message || 'No se pudieron guardar los borradores.')
    } finally {
      setImageSearchSavingSelection(false)
    }
  }

  const handleGenerateImageFromDescription = async () => {
    if (!activeBot?.id || !activeConvId || !imageGenerateDescription.trim() || imageGenerating) return
    setImageGenerating(true)
    setImageGenerateError('')
    try {
      const res = await fetch('/api/image-proposal/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: activeBot.id, conversationId: activeConvId, instructions: imageGenerateDescription.trim() })
      })
      const data = await res.json()
      if (!res.ok) {
        setImageGenerateError(data.error || 'No se pudo generar la imagen.')
        return
      }
      setImageProposalDrafts(prev => [data.draft, ...prev])
      setImageGenerateDescription('')
      setPendingImageProposalConvIds(prev => new Set(prev).add(activeConvId))
    } catch (err: any) {
      setImageGenerateError(err.message || 'No se pudo generar la imagen.')
    } finally {
      setImageGenerating(false)
    }
  }

  function handleSend(e: React.FormEvent) {
    e.preventDefault()
    if (!typedMessage.trim() || !activeConvId) return
    sendMessage(
      activeConvId,
      'operator',
      typedMessage.trim(),
      undefined,
      undefined,
      undefined,
      undefined,
      (pendingWaTemplate || replyingTo) ? {
        ...(pendingWaTemplate ? { whatsappTemplate: pendingWaTemplate } : {}),
        ...(replyingTo ? { replyTo: { messageId: replyingTo.id, sender: replyingTo.sender, preview: replyingTo.preview, attachmentUrl: replyingTo.attachmentUrl } } : {})
      } : undefined
    )
    setTypedMessage('')
    setPendingWaTemplate(null)
    setReplyingTo(null)
  }

  const handleEmailFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    if (emailFileInputRef.current) emailFileInputRef.current.value = ''
    if (files.length === 0) return
    setEmailUploadError('')
    setEmailUploading(true)
    try {
      const uploaded = await Promise.all(files.map(file => uploadFileOnly(file)))
      const attachments = uploaded.filter((a): a is Attachment => a !== null)
      if (attachments.length > 0) setEmailAttachments(prev => [...prev, ...attachments])
      if (attachments.length < files.length) setEmailUploadError('Algún archivo no se pudo adjuntar.')
    } finally {
      setEmailUploading(false)
    }
  }

  const removeEmailAttachment = (url: string) => {
    setEmailAttachments(prev => prev.filter(a => a.url !== url))
  }

  const addEmailMediaItem = (item: { url: string; type?: string; name: string; file_type?: string }) => {
    setEmailAttachments(prev => prev.some(a => a.url === item.url)
      ? prev
      : [...prev, { url: item.url, type: mediaAttachmentType(item.file_type), name: item.name }])
  }

  const handleSendEmail = () => {
    if (!activeConvId || emailSending) return
    if (!emailBody.trim() && emailAttachments.length === 0) return
    setEmailSending(true)
    try {
      sendMessage(
        activeConvId,
        'operator',
        emailBody.trim(),
        emailAttachments.length > 0 ? emailAttachments : undefined,
        undefined,
        undefined,
        undefined,
        { emailSubject: emailSubject.trim() || 'Re: tu mensaje' }
      )
      setEmailBody('')
      setEmailAttachments([])
    } finally {
      setEmailSending(false)
    }
  }

  function handleSimulateClientSend(textToSend: string) {
    if (!textToSend.trim() || !activeConvId) return
    const text = textToSend.trim()
    sendMessage(activeConvId, 'contact', text)
  }

  function handleAddTag() {
    if (!newTag.trim() || !activeContact) return
    const tags = [...(activeContact.tags || [])]
    if (!tags.includes(newTag.trim())) {
      tags.push(newTag.trim())
      updateContactTags(activeContact.id, tags)
    }
    setNewTag('')
    setShowAddTag(false)
  }

  function handleRemoveTag(tagToRemove: string) {
    if (!activeContact) return
    const tags = (activeContact.tags || []).filter(t => t !== tagToRemove)
    updateContactTags(activeContact.id, tags)
  }

  function startSystemEdit(field: 'email' | 'whatsapp_id' | 'first_name' | 'idioma' | 'pais' | 'continente' | 'genero', currentVal: string) {
    setIsSystemEditing(field)
    setSystemValue(currentVal || '')
  }

  function saveSystemEdit() {
    if (!activeContact || !isSystemEditing) return

    if (isSystemEditing === 'first_name' && !systemValue.trim()) return
    updateContactVariables(activeContact.id, isSystemEditing, systemValue)
    if (isSystemEditing === 'email') activeContact.email = systemValue
    if (isSystemEditing === 'whatsapp_id') activeContact.whatsapp_id = systemValue
    if (isSystemEditing === 'first_name') activeContact.first_name = systemValue
    if (activeContact.variables) {
      activeContact.variables[isSystemEditing] = systemValue
    }
    setIsSystemEditing(null)
  }

  function startEditingField(key: string, val: string) {
    setEditingField(key)
    setEditingValue(val)
  }

  function saveEditedField(key: string) {
    if (!activeContact) return
    updateContactVariables(activeContact.id, key, editingValue)
    setEditingField(null)
  }

  function handleAddCuf() {
    if (!newCufKey.trim() || !activeContact) return
    const key = newCufKey.trim()
    updateContactVariables(activeContact.id, key, newCufVal.trim())
    addCuf(key, 'text', 'Creado desde Inbox')
    setNewCufKey('')
    setNewCufVal('')
    setShowAddCuf(false)
  }

  const CONTACT_CHANNEL_TO_BADGE: Record<string, string> = {
    whatsapp: 'ch-wa',
    instagram: 'ch-ig',
    facebook: 'ch-messenger',
    messenger: 'ch-messenger',
    telegram: 'ch-telegram',
    email: 'ch-email'
  }
  const channelBadgeToken = (channelId: string | undefined, contact: Contact | undefined) =>
    channelId || (contact?.channel ? CONTACT_CHANNEL_TO_BADGE[contact.channel] : undefined) || ''

  const getChannelBadge = (channel: string) => {
    switch (channel) {
      case 'ch-ig':
        return (
          <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-gradient-to-tr from-purple-600 via-pink-600 to-yellow-500 border-2 border-white flex items-center justify-center text-white shadow">
            <Instagram size={13} strokeWidth={2.5} />
          </div>
        )
      case 'ch-messenger':
        return (
          <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-blue-600 border-2 border-white flex items-center justify-center text-white shadow">
            <Facebook size={13} strokeWidth={2.5} fill="white" />
          </div>
        )
      case 'ch-wa':
        return (
          <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#25D366] border-2 border-white flex items-center justify-center text-white shadow">
            <WhatsAppIcon size={13} />
          </div>
        )
      case 'ch-telegram':
        return (
          <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-sky-500 border-2 border-white flex items-center justify-center text-white shadow">
            <Send size={13} strokeWidth={2.5} />
          </div>
        )
      case 'ch-email':
        return (
          <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-amber-500 border-2 border-white flex items-center justify-center text-white shadow">
            <Mail size={13} strokeWidth={2.5} />
          </div>
        )
      case 'ch-simulator':

        return (
          <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-slate-500 border-2 border-white flex items-center justify-center text-white shadow">
            <Cloud size={13} strokeWidth={2.5} />
          </div>
        )
      default:
        return (
          <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#3b82f6] border-2 border-white flex items-center justify-center text-white shadow">
            <Globe size={13} strokeWidth={2.5} />
          </div>
        )
    }
  }

  return (
    <div className="flex min-h-dvh overflow-hidden bg-[#f3f3f0] font-sans text-[#252521] antialiased">

      <Header />

      <Sidebar desktopCollapsible />

      {!syncConnectionOk && (
        <div className={`fixed left-0 right-0 top-14 z-40 flex items-center justify-center gap-3 bg-red-600 px-4 py-2 text-xs font-semibold text-white transition-[left] duration-300 ${isSidebarOpen ? 'md:left-[220px]' : ''}`}>
          <span>Se perdió la conexión con el servidor{lastSyncErrorMessage ? ` (${lastSyncErrorMessage})` : ''} — los mensajes nuevos pueden no estar llegando.</span>
          <button type="button" onClick={() => window.location.reload()} className="shrink-0 rounded-lg bg-white/20 px-2.5 py-1 font-bold hover:bg-white/30">
            Recargar página
          </button>
        </div>
      )}

      <main className={`relative z-10 ml-0 mt-14 flex h-[calc(100dvh-56px)] max-w-full flex-1 select-none gap-2 overflow-hidden p-2 transition-[margin-left,max-width] duration-300 md:gap-3 md:p-3 ${isSidebarOpen ? 'md:ml-[220px] md:max-w-[calc(100vw-220px)]' : ''}`}>

        <div className="hidden w-[190px] shrink-0 select-none flex-col overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] xl:flex">
          <div className="border-b border-black/[0.06] px-4 py-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#a09f97]">Espacio de trabajo</p>
            <h2 className="mt-1 text-sm font-semibold tracking-[-0.02em] text-[#24241f]">Bandeja de entrada</h2>
          </div>

          <div className="flex flex-1 flex-col overflow-y-auto p-2.5">
            <div className="space-y-1">
              {inboxFilterOptions.map(item => (
                <button
                  key={item.id}
                  onClick={() => setInboxFilter(item.id as any)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-[11px] font-semibold transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98] ${
                    inboxFilter === item.id
                      ? 'bg-[#1f1f1b] text-white'
                      : 'text-[#696861] hover:bg-[#f5f5f1] hover:text-[#24241f]'
                  }`}
                >
                  <span>{item.label}</span>
                  <span className={`min-w-6 rounded-full px-1.5 py-0.5 text-center text-[9px] font-bold ${inboxFilter === item.id ? 'bg-[#FFD400] text-[#1a1a17]' : 'bg-[#efefeb] text-[#77766f]'}`}>{item.count}</span>
                </button>
              ))}

              <div className="mx-1 mt-4 space-y-1 border-t border-black/[0.06] pt-3">
                <div className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-2 text-[9px] font-bold uppercase tracking-[0.13em] text-[#98978f] hover:bg-[#f6f6f2]">
                  <span>Equipos</span>
                  <ChevronDown size={12} />
                </div>
                <div className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-2 text-[9px] font-bold uppercase tracking-[0.13em] text-[#98978f] hover:bg-[#f6f6f2]">
                  <span>Filtros guardados</span>
                  <ChevronDown size={12} />
                </div>
              </div>
            </div>

            <div id="copiloto-dock-slot" className="mt-auto pt-3" />
          </div>
        </div>

        <div className={`w-full shrink-0 flex-col overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] md:w-[320px] xl:w-[330px] ${inboxView === 'conversations' ? 'flex' : inboxView === 'details' ? 'hidden xl:flex' : 'hidden md:flex'}`}>
          <div className="shrink-0 space-y-3 border-b border-black/[0.06] px-4 py-3.5">

            <div className="md:hidden">
              <select
                value={inboxFilter}
                onChange={(e) => setInboxFilter(e.target.value as any)}
                className="w-full rounded-xl border border-black/10 bg-[#f8f8f5] px-3 py-2 text-xs font-bold text-[#34342f] outline-none focus:border-[#d4af00]"
              >
                <option value="todo">Bandeja: Todo</option>
                <option value="mi_bandeja">Bandeja: Mías</option>
                <option value="sin_asignar">Bandeja: Sin asignar</option>
                <option value="sin_responder">Bandeja: Sin responder</option>
                <option value="seguimiento">Bandeja: Seguimiento</option>
                <option value="no_leido">Bandeja: No leído</option>
              </select>
            </div>

            <div className="flex items-center justify-between">
              <div className="flex rounded-xl bg-[#f1f1ed] p-0.5">
                <button
                  onClick={() => setChatMode('todo')}
                  className={`rounded-[9px] px-3 py-1.5 text-[10px] font-bold transition-[background-color,color,box-shadow] duration-150 ${
                    chatMode === 'todo'
                      ? 'bg-white text-[#292925] shadow-sm'
                      : 'text-[#8e8d85] hover:text-[#4f4f49]'
                  }`}
                >
                  Todo
                </button>
                <button
                  onClick={() => setChatMode('humano')}
                  className={`rounded-[9px] px-3 py-1.5 text-[10px] font-bold transition-[background-color,color,box-shadow] duration-150 ${
                    chatMode === 'humano'
                      ? 'bg-white text-[#292925] shadow-sm'
                      : 'text-[#8e8d85] hover:text-[#4f4f49]'
                  }`}
                >
                  Humano
                </button>
                <button
                  onClick={() => setChatMode('bot')}
                  className={`rounded-[9px] px-3 py-1.5 text-[10px] font-bold transition-[background-color,color,box-shadow] duration-150 ${
                    chatMode === 'bot'
                      ? 'bg-[#FFD400] text-[#1b1b18] shadow-sm'
                      : 'text-[#8e8d85] hover:text-[#4f4f49]'
                  }`}
                >
                  Bot
                </button>
                <button
                  onClick={() => setChatMode('asistente')}
                  title="Conversaciones con proveedores y empleados (tags Proveedor/Empleado o Empleado)"
                  className={`flex items-center gap-1 rounded-[9px] px-3 py-1.5 text-[10px] font-bold transition-[background-color,color,box-shadow] duration-150 ${
                    chatMode === 'asistente'
                      ? 'bg-teal-600 text-white shadow-sm'
                      : 'text-[#8e8d85] hover:text-[#4f4f49]'
                  }`}
                >
                  <LifeBuoy size={11} />
                  Asistente
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title="Buscar"
                  onClick={() => {
                    setShowSearchBar(v => !v)
                    setTimeout(() => searchInputRef.current?.focus(), 0)
                  }}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-[background-color,color,transform] duration-150 active:scale-95 ${
                    showSearchBar ? 'bg-[#FFD400]/20 text-[#8a7300]' : 'text-[#8c8b84] hover:bg-[#f2f2ee] hover:text-[#30302b]'
                  }`}
                >
                  <Search size={14} />
                </button>
                <button
                  type="button"
                  title="Nuevo Contacto"
                  onClick={() => setShowNewContactModal(true)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8c8b84] transition-[background-color,color,transform] duration-150 hover:bg-[#f2f2ee] hover:text-[#30302b] active:scale-95"
                >
                  <UserPlus size={14} />
                </button>
                <div className="relative" ref={filterMenuRef}>
                  <button
                    type="button"
                    title="Filtrar"
                    onClick={() => setShowFilterMenu(v => !v)}
                    className={`flex h-8 w-8 items-center justify-center rounded-lg transition-[background-color,color,transform] duration-150 active:scale-95 ${
                      showFilterMenu || inboxFilter !== 'todo' ? 'bg-[#FFD400]/20 text-[#8a7300]' : 'text-[#8c8b84] hover:bg-[#f2f2ee] hover:text-[#30302b]'
                    }`}
                  >
                    <Filter size={14} />
                  </button>

                  {showFilterMenu && (
                    <div className="nodrag absolute right-0 top-full z-50 mt-1.5 w-56 overflow-hidden rounded-2xl border border-black/10 bg-white py-1.5 text-left shadow-[0_18px_45px_rgba(20,20,16,0.16)]">
                      {inboxFilterOptions.map(item => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setInboxFilter(item.id)
                            setShowFilterMenu(false)
                          }}
                          className={`flex w-full items-center justify-between px-3.5 py-2 text-xs font-medium transition-colors ${
                            inboxFilter === item.id ? 'bg-[#fff7c7] text-[#5b4d00]' : 'text-gray-700 hover:bg-gray-50'
                          }`}
                        >
                          <span>{item.label}</span>
                          <span className={`min-w-6 rounded-full px-1.5 py-0.5 text-center text-[9px] font-bold ${inboxFilter === item.id ? 'bg-[#FFD400] text-[#1a1a17]' : 'bg-[#efefeb] text-[#77766f]'}`}>{item.count}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {showSearchBar && (
              <div className="relative">
                <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#a3a29a]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar por nombre, teléfono o palabra en la conversación…"
                  className="w-full rounded-xl border border-black/10 bg-[#f8f8f5] py-2 pl-8 pr-8 text-xs text-[#34342f] outline-none focus:border-[#d4af00]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-[#a3a29a] hover:bg-black/5 hover:text-[#4f4f49]"
                    title="Limpiar búsqueda"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            )}

            {availableChannelFilters.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setChannelFilter('')}
                  className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition-colors ${!channelFilter ? 'bg-[#292925] text-white' : 'bg-[#f1f1ed] text-[#6f6e67] hover:text-[#30302b]'}`}
                >
                  Todos los canales
                </button>
                {availableChannelFilters.map(f => (
                  <button
                    key={f.token}
                    type="button"
                    onClick={() => setChannelFilter(prev => prev === f.token ? '' : f.token)}
                    className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition-colors ${channelFilter === f.token ? f.activeClass : 'bg-[#f1f1ed] text-[#6f6e67] hover:text-[#30302b]'}`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto bg-white p-2" onScroll={handleConversationListScroll}>
            {filteredConvs.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center gap-2.5 py-12 px-6 text-center select-none">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-black/[0.06] bg-[#f6f6f2]">
                  <MessageSquare size={17} className="text-gray-300" />
                </div>
                <p className="text-gray-400 text-[11px] font-medium max-w-[180px]">
                  {searchQueryLower ? `Sin resultados para "${searchQuery.trim()}".` : 'Sin conversaciones en esta pestaña.'}
                </p>
              </div>
            ) : (
              displayedConvs.map((conv) => {
                const contact = contactsById.get(conv.contact_id)
                if (!contact) return null
                const active = conv.id === activeConvId
                const hasInsta = conv.channel_id === 'ch-ig'
                const followUpCategory = getFollowUpCategory(contact)
                const isUnread = (contact.tags || []).includes('No leído')
                const isUnanswered = lastRealSenderByConvId.get(conv.id)?.sender === 'contact'
                const sentiment = getSentimentIcon(contact)
                const rowAssignedAdmins = (conv.assigned_admin_ids || [])
                  .map(id => botAdmins.find(a => a.id === id))
                  .filter((a): a is { id: string; name?: string; email?: string } => !!a)
                const rowAssignedNames = rowAssignedAdmins.map(a => a.name || a.email || 'Administrador')

                const rowAssignedLabel = rowAssignedNames.join(', ')
                const rowAssignedInitial = rowAssignedNames.length > 0 ? rowAssignedNames[0].trim().charAt(0).toUpperCase() : ''
                const rowAssignedExtraCount = rowAssignedNames.length > 1 ? rowAssignedNames.length - 1 : 0

                return (
                  <div
                    key={conv.id}
                    onClick={() => {
                      setActiveConvId(conv.id);
                      setInboxView('chat');
                      if (isUnread) {
                        updateContactTags(contact.id, (contact.tags || []).filter(t => t !== 'No leído'))
                      }
                    }}
                    className={`mb-1 flex cursor-pointer items-start gap-3 rounded-xl px-3 py-3 transition-[background-color,transform] duration-150 ease-out active:scale-[0.99] ${
                      active
                        ? 'bg-[#fff8cf]'
                        : isUnread
                          ? 'bg-[#eef4ff] hover:bg-[#e2ecff]'
                          : 'hover:bg-[#f6f6f2]'
                    }`}
                  >

                    <div className="relative shrink-0 select-none">
                      <div className={`w-11 h-11 rounded-full p-[2px] ${
                        hasInsta
                          ? 'bg-gradient-to-tr from-purple-600 via-pink-600 to-yellow-500'
                          : 'bg-[#d8d7d0]'
                      }`}>
                        <ContactAvatar
                          contact={contact}
                          className="border border-black/[0.06]"
                          fallbackClassName="bg-[#f0f0ec] text-xs font-extrabold text-[#4c4b45]"
                        />
                      </div>
                      {getChannelBadge(channelBadgeToken(conv.channel_id, contact))}
                      {isUnread && (
                        <span className="absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full bg-[#2563eb] border-2 border-white" />
                      )}
                      {rowAssignedInitial && (
                        <div
                          className="absolute -bottom-1 -left-1 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full border-2 border-white bg-[#6366f1] px-0.5 text-[9px] font-extrabold text-white shadow"
                          title={`Asignado a ${rowAssignedLabel}`}
                        >
                          {rowAssignedInitial}{rowAssignedExtraCount > 0 ? `+${rowAssignedExtraCount}` : ''}
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-1">
                        <h4 className={`flex items-center gap-1 truncate text-xs tracking-[-0.01em] ${isUnread ? 'font-semibold text-[#1a1a17]' : 'font-semibold text-[#292925]'}`}>
                          <span className="truncate">{contactDisplayName(contact)}</span>
                          {isUnanswered && (
                            <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-[#f59e0b] shadow-sm ml-0.5" title="Sin responder — el último mensaje es del cliente" />
                          )}
                          {pendingQuoterDraftConvIds.has(conv.id) && (
                            <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-[#a855f7] shadow-sm ml-0.5" title="Cotización pendiente de revisar" />
                          )}
                          {pendingImageProposalConvIds.has(conv.id) && (
                            <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-fuchsia-500 shadow-sm ml-0.5" title="Propuesta visual pendiente de revisar" />
                          )}
                          {pendingPdfProposalConvIds.has(conv.id) && (
                            <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-indigo-500 shadow-sm ml-0.5" title="Cotización PDF pendiente de revisar" />
                          )}
                          {draftConvIds.has(conv.id) && (
                            <span className="ml-0.5 shrink-0 rounded bg-amber-100 px-1 py-px text-[8.5px] font-bold uppercase tracking-wide text-amber-700" title="Tiene una respuesta guardada como borrador, sin mandar">Borrador</span>
                          )}
                          {sentiment && <span title={sentiment.label} className="shrink-0 text-[11px]">{sentiment.icon}</span>}
                        </h4>
                        <span className={`text-[9px] font-medium ${isUnread ? 'text-[#2563eb]' : 'text-[#a09f97]'}`}>
                          {formatConversationListTimestamp(conv.last_message_at)}
                        </span>
                      </div>
                      <p className={`truncate text-[11px] leading-snug ${isUnread ? 'font-bold text-[#3a3a34]' : 'text-[#77766f]'}`}>{conv.last_message_preview}</p>
                      {(followUpCategory || rowAssignedLabel) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1">
                          {followUpCategory && (
                            <div
                              className="inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold"
                              style={{ color: followUpCategory.color, backgroundColor: `${followUpCategory.color}14` }}
                              title={followUpCategory.name}
                            >
                              <Star size={9} fill={followUpCategory.color} className="shrink-0" />
                              <span className="truncate">{followUpCategory.name}</span>
                            </div>
                          )}
                          {rowAssignedLabel && (
                            <div
                              className="inline-flex max-w-full items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[9px] font-bold text-indigo-600"
                              title={`Asignado a ${rowAssignedLabel}`}
                            >
                              <UserRound size={9} className="shrink-0" />
                              <span className="truncate">{rowAssignedLabel}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })
            )}
            {loadingMoreConversations && (
              <div className="flex items-center justify-center gap-2 py-3 text-[10px] font-semibold text-[#a09f97]">
                <RefreshCw size={11} className="animate-spin" />
                Cargando más conversaciones…
              </div>
            )}
          </div>
        </div>

        <div className={`relative min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] ${inboxView === 'chat' ? 'flex' : inboxView === 'details' ? 'hidden xl:flex' : 'hidden md:flex'}`}>

          {activeConv && activeContact ? (
            <>

              <div className="flex h-[68px] shrink-0 select-none items-center justify-between border-b border-black/[0.06] bg-white px-4 md:px-5">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setInboxView('conversations')}
                    className="p-1 hover:bg-gray-50 rounded-xl text-gray-500 hover:text-gray-900 md:hidden mr-0.5 shrink-0"
                    type="button"
                    title="Regresar a conversaciones"
                  >
                    <ArrowLeft size={16} />
                  </button>

                  <div
                    className="h-9 w-9 shrink-0 cursor-pointer"
                    onClick={() => { setRightPanelTab('detalles'); setInboxView(v => v === 'details' ? 'chat' : 'details') }}
                    title="Ver detalles del contacto"
                  >
                    <ContactAvatar
                      contact={activeContact}
                      className="border border-black/[0.06]"
                      fallbackClassName="bg-[#f0f0ec] text-xs font-extrabold text-[#3e3d38]"
                    />
                  </div>
                  <div>
                    <h3
                      className="mb-1 cursor-pointer text-xs font-extrabold leading-none tracking-[-0.01em] text-[#252521] flex items-center gap-1"
                      onClick={() => { setRightPanelTab('detalles'); setInboxView(v => v === 'details' ? 'chat' : 'details') }}
                      title="Ver detalles del contacto"
                    >
                      <span>{contactDisplayName(activeContact)}</span>
                      {activeConv && lastRealSenderByConvId.get(activeConv.id)?.sender === 'contact' && (
                        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-[#f59e0b] shadow-sm ml-0.5" title="Sin responder — el último mensaje es del cliente" />
                      )}
                      {activeConv && pendingQuoterDraftConvIds.has(activeConv.id) && (
                        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-[#a855f7] shadow-sm ml-0.5" title="Cotización pendiente de revisar" />
                      )}
                      {activeConv && pendingImageProposalConvIds.has(activeConv.id) && (
                        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-fuchsia-500 shadow-sm ml-0.5" title="Propuesta visual pendiente de revisar" />
                      )}
                      {activeConv && pendingPdfProposalConvIds.has(activeConv.id) && (
                        <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-indigo-500 shadow-sm ml-0.5" title="Cotización PDF pendiente de revisar" />
                      )}
                    </h3>
                    <div className="relative" ref={assignPickerRef}>
                      <button
                        type="button"
                        onClick={() => setShowAssignPicker(current => !current)}
                        className="flex items-center gap-1 text-[10px] font-semibold text-[#98978f] hover:text-[#55544e]"
                      >
                        {assignedAdmins.length > 0
                          ? `Asignado: ${assignedAdmins.map(a => a.name || a.email || 'Admin').join(', ')}`
                          : 'Asignar Conversación'}
                        <ChevronDown size={10} />
                      </button>
                      {showAssignPicker && activeConv && (
                        <div className="nodrag absolute left-0 top-full z-50 mt-1.5 w-56 overflow-hidden rounded-2xl border border-black/10 bg-white py-1.5 text-left shadow-[0_18px_45px_rgba(20,20,16,0.16)]">
                          <button
                            type="button"
                            onClick={() => { assignConversation(activeConv.id, []); setShowAssignPicker(false) }}
                            className={`flex w-full items-center gap-2 px-3.5 py-2 text-left text-[11px] font-semibold transition-colors hover:bg-[#f5f5f2] ${!(activeConv.assigned_admin_ids || []).length ? 'text-[#252521]' : 'text-[#77766f]'}`}
                          >
                            Sin asignar
                          </button>
                          {botAdmins.length === 0 ? (
                            <p className="px-3.5 py-2 text-[10px] italic text-[#a09f97]">Agrega administradores en Ajustes → Administradores.</p>
                          ) : (
                            <>
                              <div className="my-1 border-t border-gray-100" />
                              {botAdmins.map(admin => {
                                const currentIds = activeConv.assigned_admin_ids || []
                                const isChecked = currentIds.includes(admin.id)
                                return (
                                  <button
                                    key={admin.id}
                                    type="button"
                                    onClick={() => {

                                      const next = isChecked ? currentIds.filter(id => id !== admin.id) : [...currentIds, admin.id]
                                      assignConversation(activeConv.id, next)
                                    }}
                                    className={`flex w-full items-center gap-2 truncate px-3.5 py-2 text-left text-[11px] font-semibold transition-colors hover:bg-[#f5f5f2] ${isChecked ? 'text-[#252521]' : 'text-[#77766f]'}`}
                                  >
                                    <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${isChecked ? 'border-[#6366f1] bg-[#6366f1]' : 'border-gray-300'}`}>
                                      {isChecked && <Check size={10} className="text-white" strokeWidth={3} />}
                                    </span>
                                    <span className="truncate">{admin.name || admin.email || 'Admin'}</span>
                                    {currentAdmin?.id === admin.id && <span className="shrink-0 text-[9px] font-bold text-[#a09f97]">(tú)</span>}
                                  </button>
                                )
                              })}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">

                  <button
                    onClick={() => { setRightPanelTab('herramientas'); setToolsOpenSection('copiloto'); setInboxView('details') }}
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                      rightPanelTab === 'herramientas' && toolsOpenSection === 'copiloto' && inboxView === 'details'
                        ? 'bg-indigo-50 text-indigo-600'
                        : 'text-gray-400 hover:bg-gray-50 hover:text-indigo-600'
                    }`}
                    type="button"
                    title="Copiloto"
                  >
                    <Sparkles size={14} />
                  </button>

                  <button
                    onClick={() => { setRightPanelTab('detalles'); setInboxView('details') }}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-50 hover:text-gray-700 xl:hidden"
                    type="button"
                    title="Ver detalles"
                  >
                    <Users size={14} />
                  </button>
                  <button
                    onClick={requestBotHandoff}
                    className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-[10px] font-bold transition-[background-color,color,transform] duration-150 active:scale-[0.97] ${
                      activeConv.status === 'bot'
                        ? 'bg-[#FFD400] text-[#1b1b18] hover:bg-[#ebc400]'
                        : 'bg-[#23231f] text-white hover:bg-[#353530]'
                    }`}
                  >
                    {activeConv.status === 'bot' ? 'Pausar Bot' : 'Activar Bot'}
                  </button>

                  {activeContact && (
                    <div className="relative" ref={followUpPickerRef}>
                      <button
                        type="button"
                        onClick={() => {
                          setShowFollowUpPicker(current => !current)
                          setShowMoreDropdown(false)
                        }}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8d8c84] transition-[background-color,color,transform] duration-150 hover:bg-[#f2f2ee] hover:text-[#31312c] active:scale-95"
                        title={selectedFollowUpCategory ? `Seguimiento: ${selectedFollowUpCategory.name}` : 'Marcar como seguimiento'}
                        aria-label={selectedFollowUpCategory ? `Seguimiento: ${selectedFollowUpCategory.name}` : 'Marcar como seguimiento'}
                        aria-expanded={showFollowUpPicker}
                      >
                        <Star
                          size={15}
                          fill={selectedFollowUpCategory?.color || 'none'}
                          style={{ color: selectedFollowUpCategory?.color || '#9CA3AF' }}
                        />
                      </button>

                      {showFollowUpPicker && (
                        <FollowUpPicker
                          categories={followUpCategories}
                          selectedId={selectedFollowUpCategory?.id || null}
                          onSelect={handleSelectFollowUp}
                          onRemove={handleRemoveFollowUp}
                          onRename={handleRenameFollowUp}
                          onClose={() => setShowFollowUpPicker(false)}
                        />
                      )}
                    </div>
                  )}
                  <div className="relative" ref={moreDropdownRef}>
                    <button
                      onClick={() => {
                        setShowMoreDropdown(!showMoreDropdown)
                        setShowFollowUpPicker(false)
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8d8c84] transition-[background-color,color,transform] duration-150 hover:bg-[#f2f2ee] hover:text-[#31312c] active:scale-95"
                    >
                      <MoreVertical size={14} />
                    </button>

                    {showMoreDropdown && activeContact && activeConv && (
                      <div className="nodrag absolute right-0 top-full z-50 mt-1.5 w-60 overflow-hidden rounded-2xl border border-black/10 bg-white py-1.5 text-left shadow-[0_18px_45px_rgba(20,20,16,0.16)]">

                        {canCall && activeContact.whatsapp_id && (
                          <button
                            onClick={() => {
                              requestCall(activeContact.whatsapp_id!)
                              setShowMoreDropdown(false)
                            }}
                            className="w-full px-3.5 py-2 text-xs text-emerald-700 hover:bg-emerald-50 flex items-center gap-2.5 transition-colors font-semibold"
                          >
                            <Phone size={13} className="text-emerald-600" />
                            <span>Llamar</span>
                          </button>
                        )}

                        <button
                          onClick={() => {
                            requestBotHandoff()
                            setShowMoreDropdown(false)
                          }}
                          className="w-full px-3.5 py-2 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2.5 transition-colors font-medium"
                        >
                          <Bot size={13} className="text-gray-400" />
                          <span>
                            {activeConv.status === 'bot' ? 'Transferir conversación a humano' : 'Transferir conversación a bot'}
                          </span>
                        </button>

                        <button
                          onClick={() => {
                            setShowMoreDropdown(false)
                            setShowFollowUpPicker(true)
                          }}
                          className="w-full px-3.5 py-2 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2.5 transition-colors font-medium"
                        >
                          <Star
                            size={13}
                            fill={selectedFollowUpCategory?.color || 'none'}
                            style={{ color: selectedFollowUpCategory?.color || '#9CA3AF' }}
                          />
                          <span>
                            {selectedFollowUpCategory ? `Seguimiento: ${selectedFollowUpCategory.name}` : 'Marcar como Seguimiento'}
                          </span>
                        </button>

                        <button
                          onClick={() => {
                            const currentTags = activeContact.tags || []
                            const isUnread = currentTags.includes('No leído')
                            const nextTags = isUnread
                              ? currentTags.filter(t => t !== 'No leído')
                              : [...currentTags, 'No leído']
                            updateContactTags(activeContact.id, nextTags)
                            setShowMoreDropdown(false)
                          }}
                          className="w-full px-3.5 py-2 text-xs text-gray-750 hover:bg-gray-50 flex items-center gap-2.5 transition-colors font-medium"
                        >
                          <Mail size={13} className="text-gray-400" />
                          <span>
                            {(activeContact.tags || []).includes('No leído') ? 'Marcar como Leído' : 'Marcar como No Leído'}
                          </span>
                        </button>

                        <button
                          onClick={() => {
                            const isArchived = activeContact.variables.archivado === 'Sí'
                            updateContactVariables(activeContact.id, 'archivado', isArchived ? 'No' : 'Sí')
                            setShowMoreDropdown(false)
                          }}
                          className="w-full px-3.5 py-2 text-xs text-gray-705 hover:bg-gray-50 flex items-center gap-2.5 transition-colors font-medium"
                        >
                          <Archive size={13} className="text-gray-400" />
                          <span>
                            {activeContact.variables.archivado === 'Sí' ? 'Desarchivar' : 'Archivar'}
                          </span>
                        </button>

                        <button
                          onClick={() => {
                            const isBlocked = activeContact.variables.blocked === 'Sí'
                            updateContactVariables(activeContact.id, 'blocked', isBlocked ? 'No' : 'Sí')
                            setShowMoreDropdown(false)
                          }}
                          className="w-full px-3.5 py-2 text-xs text-gray-705 hover:bg-gray-50 flex items-center gap-2.5 transition-colors font-medium"
                        >
                          <Ban size={13} className="text-gray-400" />
                          <span>
                            {activeContact.variables.blocked === 'Sí' ? 'Desbloquear contacto' : 'Bloquear contacto'}
                          </span>
                        </button>

                        {canResetConversations && (
                          <button
                            onClick={handleResetActiveConversation}
                            className="flex w-full items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-amber-600 transition-colors hover:bg-amber-50 active:bg-amber-100"
                          >
                            <RefreshCw size={13} className="text-amber-550" />
                            <span>Reiniciar Conversación y Datos</span>
                          </button>
                        )}

                        {canDeleteConversations && (
                          <>
                            <div className="my-1 border-t border-gray-100" />
                            <button
                              onClick={handleDeleteActiveConversation}
                              className="flex w-full items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 active:bg-red-100"
                            >
                              <Trash size={13} className="text-red-500" />
                              <span>Eliminar Contacto y Conversaciones</span>
                            </button>
                          </>
                        )}

                      </div>
                    )}
                  </div>
                </div>
              </div>

              {activeConv.status === 'bot' && (
                <div className="flex shrink-0 select-none items-center gap-2 border-b border-[#eadf9e] bg-[#fff9d9] px-5 py-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#b89a00]" />
                  <Bot size={13} className="text-[#8b7500]" />
                  <span className="text-[9px] font-bold uppercase tracking-[0.13em] text-[#766400]">Automatización activa · El bot responderá automáticamente</span>
                </div>
              )}

              <div ref={chatFeedRef} onScroll={handleChatFeedScroll} className="flex-1 space-y-5 overflow-y-auto bg-[#f6f6f3] px-4 py-6 md:px-7">

                {visibleChatDay && (
                  <div className="pointer-events-none sticky top-0 z-10 -mb-5 flex h-0 justify-end">
                    <span className="mt-1 h-fit rounded-md border border-black/10 bg-white/90 px-1.5 py-0.5 text-[9px] font-bold text-gray-500 shadow-sm">
                      {visibleChatDay}
                    </span>
                  </div>
                )}
                {loadingOlderMessages ? (
                  <div className="flex justify-center py-1">
                    <span className="text-[10px] font-semibold text-gray-400">Cargando mensajes anteriores…</span>
                  </div>
                ) : hasMoreMessages && activeMessages.length > 0 && (
                  <div className="flex justify-center py-1">
                    <button type="button" onClick={() => void loadOlderPage()} className="rounded-full border border-gray-200 bg-white px-3 py-1 text-[10px] font-semibold text-gray-500 hover:bg-gray-50 hover:text-gray-700">
                      Ver mensajes anteriores
                    </button>
                  </div>
                )}
                {activeMessages.length === 0 && (
                  <div className="h-full flex flex-col items-center justify-center gap-3 text-center select-none">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-black/[0.06] bg-white shadow-sm">
                      <MessageSquare size={22} className="text-gray-300" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-gray-500">Aún no hay mensajes</p>
                      <p className="text-[10px] text-gray-400 max-w-[220px]">Los mensajes de esta conversación aparecerán aquí en cuanto lleguen.</p>
                    </div>
                  </div>
                )}
                {(() => {
                  let lastDayKey: string | null = null
                  return activeMessages.map((msg) => {
                  const isContact = msg.sender === 'contact'
                  const isBot = msg.sender === 'bot'
                  const deliveryIsStale = msg.payload?.delivery_status === 'accepted' &&
                    Date.now() - new Date(msg.created_at).getTime() > 5 * 60 * 1000

                  const msgDate = new Date(msg.created_at)
                  const dayKey = `${msgDate.getFullYear()}-${msgDate.getMonth()}-${msgDate.getDate()}`
                  const showDayDivider = dayKey !== lastDayKey
                  lastDayKey = dayKey
                  const dayDivider = showDayDivider ? (
                    <div className="flex justify-center select-none" data-day-divider={formatMessageDayDivider(msg.created_at)}>
                      <span className="rounded-full bg-black/[0.05] px-3 py-1 text-[9px] font-bold uppercase tracking-wider text-gray-500">
                        {formatMessageDayDivider(msg.created_at)}
                      </span>
                    </div>
                  ) : null

                  if (msg.is_internal_note && superassistantWaCopies.hidden.has(msg.id)) {
                    return <Fragment key={msg.id}>{dayDivider}</Fragment>
                  }
                  if (msg.is_internal_note) {
                    const waNotifiedNames = superassistantWaCopies.namesByNote.get(msg.id)
                    return (
                      <Fragment key={msg.id}>
                        {dayDivider}
                        <div className="flex justify-center">
                          <div className="max-w-[85%] rounded-xl border border-dashed border-[#d8b400]/50 bg-[#fffbe6] px-3.5 py-2 text-center">
                            <div className="mb-0.5 text-[8px] font-extrabold uppercase tracking-wider text-[#b08900]">
                              🔒 Nota interna · no enviada al cliente
                            </div>
                            <p className="select-text whitespace-pre-wrap text-[11px] leading-snug text-[#7a6300]">{msg.content}</p>
                            {waNotifiedNames && waNotifiedNames.length > 0 && (
                              <p className="mt-1 text-[10px] font-semibold text-[#9a7d00]">📱 Avisado por WhatsApp a: {waNotifiedNames.join(', ')}</p>
                            )}
                          </div>
                        </div>
                      </Fragment>
                    )
                  }

                  return (
                    <Fragment key={msg.id}>
                    {dayDivider}
                    <div
                      className={`group flex items-center gap-1 ${isContact ? 'justify-start' : 'justify-end'}`}
                    >

                      {!isContact && canReplyInInbox && (
                        <button
                          type="button"
                          onClick={() => handleStartReply(msg)}
                          title="Responder"
                          className="shrink-0 rounded-full p-1.5 text-gray-300 opacity-0 transition-opacity hover:bg-black/5 hover:text-gray-600 group-hover:opacity-100"
                        >
                          <Reply size={13} />
                        </button>
                      )}
                      <div className={`max-w-[78%] rounded-2xl px-4 py-3 text-xs leading-relaxed md:max-w-[68%] ${
                        isContact
                          ? 'rounded-tl-md border border-black/[0.07] bg-white text-[#33332f] shadow-[0_1px_2px_rgba(0,0,0,0.04)]'
                          : isBot
                            ? 'rounded-tr-md bg-[#292925] text-white shadow-[0_4px_14px_rgba(25,25,21,0.12)]'
                            : 'rounded-tr-md bg-[#FFD400] text-[#211f16] shadow-[0_4px_14px_rgba(190,158,0,0.12)]'
                      }`}>
                        {msg.payload?.reply_to && (
                          <div className={`mb-1.5 flex items-center gap-2 rounded-lg border-l-2 px-2 py-1 ${
                            isContact
                              ? 'border-black/20 bg-black/[0.035]'
                              : isBot
                                ? 'border-white/30 bg-white/10'
                                : 'border-black/25 bg-black/10'
                          }`}>
                            <div className="min-w-0 flex-1">
                              <p className={`text-[8.5px] font-extrabold uppercase tracking-wider ${
                                isContact ? 'text-[#9b9a92]' : isBot ? 'text-white/60' : 'text-black/55'
                              }`}>
                                {msg.payload.reply_to.sender === 'contact' ? 'Cliente' : msg.payload.reply_to.sender === 'bot' ? 'Bot 🤖' : 'Operador'}
                              </p>
                              <p className={`truncate text-[10.5px] ${isContact ? 'text-[#6d6c65]' : isBot ? 'text-white/75' : 'text-black/65'}`}>
                                {msg.payload.reply_to.preview}
                              </p>
                            </div>

                            {msg.payload.reply_to.attachment_url && (
                              <img
                                src={msg.payload.reply_to.attachment_url}
                                alt="Foto citada"
                                className="h-9 w-9 shrink-0 rounded object-cover"
                              />
                            )}
                          </div>
                        )}
                        <div className="flex items-center gap-3 mb-1 justify-between select-none">
                          <span className={`text-[8px] font-extrabold uppercase tracking-wider ${
                            isContact ? 'text-[#9b9a92]' : isBot ? 'text-white/55' : 'text-black/50'
                          }`}>
                            {isContact
                              ? 'Cliente'
                              : isBot
                                ? 'Bot 🤖'

                                : (msg.payload?.operator_name || 'Tú (Operador)')}
                          </span>
                          <span className={`text-[8px] ${isContact ? 'text-[#b4b3ac]' : isBot ? 'text-white/40' : 'text-black/40'}`}>
                            {new Date(msg.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        {(() => {

                          if (msg.html_body) {
                            return (
                              <div className="max-w-sm">
                                {msg.subject && (
                                  <p className="mb-1.5 select-text text-[11px] font-extrabold">{msg.subject}</p>
                                )}
                                <iframe
                                  srcDoc={msg.html_body}
                                  sandbox=""
                                  title={msg.subject || 'Correo'}
                                  className="w-full rounded-lg border border-black/10 bg-white"
                                  style={{ minHeight: 100 }}
                                  onLoad={(e) => {
                                    try {
                                      const frame = e.target as HTMLIFrameElement
                                      const doc = frame.contentDocument
                                      if (doc) frame.style.height = `${doc.documentElement.scrollHeight + 16}px`
                                    } catch {}
                                  }}
                                />
                              </div>
                            )
                          }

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

                          if (!isMedia && Array.isArray(msg.attachments) && msg.attachments.length > 0) {
                            isMedia = true
                            attachmentsList = msg.attachments
                            mediaText = msg.content || ''
                          }

                          if (/^\[[^\]]+\]$/.test(mediaText.trim())) {
                            mediaText = ''
                          }

                          if (isMedia && attachmentsList.length > 0) {
                            return (
                              <div className="space-y-3 max-w-xs">
                                {mediaText && <p className="select-text whitespace-pre-line text-[11px] font-semibold mb-1">{mediaText}</p>}

                                <div className="space-y-2">
                                  {attachmentsList.map((att: any, idx: number) => (
                                    <div key={idx} className={`overflow-hidden rounded-xl border p-1 bg-black/5 ${isContact ? 'border-gray-200/50' : 'border-white/10'}`}>
                                      {att.type === 'image' && (
                                        <>
                                          <ChatImage
                                            src={att.url}
                                            alt={att.name || 'Imagen'}
                                            onClick={() => setZoomedImageUrl(att.url)}
                                          />
                                          {(isContact || isBot || msg.sender === 'operator') && quoterAssistantModeOn && (
                                            <button
                                              type="button"
                                              onClick={() => handleQuoteImage(att.url)}
                                              disabled={!!quotingImageUrl}
                                              className="mt-1 flex w-full items-center justify-center gap-1 rounded-lg bg-indigo-50 py-1.5 text-[9.5px] font-bold uppercase tracking-wider text-indigo-700 transition-colors hover:bg-indigo-100 disabled:opacity-50"
                                            >
                                              {quotingImageUrl === att.url ? (
                                                <><Loader2 size={11} className="animate-spin" /> Cotizando…</>
                                              ) : (
                                                <><Calculator size={11} /> Cotizar esta foto</>
                                              )}
                                            </button>
                                          )}
                                          {quoteImageError?.url === att.url && (
                                            <p className="mt-1 text-[9.5px] font-semibold leading-snug text-red-600">{quoteImageError.message}</p>
                                          )}
                                          {(isContact || isBot || msg.sender === 'operator') && imageProposalsToolOn && (
                                            <button
                                              type="button"
                                              onClick={() => toggleImageProposalBox(att.url)}
                                              className={`mt-1 flex w-full items-center justify-center gap-1 rounded-lg py-1.5 text-[9.5px] font-bold uppercase tracking-wider transition-colors ${proposalOpenUrl === att.url ? 'bg-fuchsia-100 text-fuchsia-700' : 'bg-fuchsia-50 text-fuchsia-700 hover:bg-fuchsia-100'}`}
                                            >
                                              <Sparkles size={11} /> Propuesta visual
                                            </button>
                                          )}
                                          {proposalOpenUrl === att.url && (
                                            <div className="mt-1.5 space-y-1.5 rounded-lg border border-fuchsia-150 bg-fuchsia-50/50 p-2">
                                              <p className="text-[9.5px] font-semibold text-fuchsia-800">
                                                Dile a la IA qué hacer con esta foto — genera una versión editada y la deja en la pestaña "Propuesta Visual" para que la revises antes de mandarla.
                                              </p>
                                              <input
                                                ref={proposalReferenceFileInputRef}
                                                type="file"
                                                accept="image/*"
                                                className="hidden"
                                                onChange={handleProposalReferenceFileSelected}
                                              />
                                              {proposalReferenceUrl ? (
                                                <div className="flex items-center gap-1.5 rounded-lg border border-fuchsia-200 bg-white px-1.5 py-1">
                                                  <img src={proposalReferenceUrl} alt="Imagen de referencia" className="h-9 w-9 shrink-0 rounded object-cover" />
                                                  <span className="flex-1 text-[9.5px] font-semibold text-fuchsia-700">Se fusionará con la foto de arriba — describe qué elemento tomar de cada una</span>
                                                  <button type="button" onClick={() => setProposalReferenceUrl(null)} className="shrink-0 text-fuchsia-400 hover:text-red-500">
                                                    <X size={12} />
                                                  </button>
                                                </div>
                                              ) : (
                                                <button
                                                  type="button"
                                                  onClick={() => setProposalReferencePickerOpen(v => !v)}
                                                  className="text-[9.5px] font-bold text-fuchsia-600 underline hover:text-fuchsia-800"
                                                >
                                                  Agregar otra imagen para fusionar elementos
                                                </button>
                                              )}
                                              {proposalReferencePickerOpen && !proposalReferenceUrl && (
                                                <div className="space-y-1.5 rounded-lg border border-fuchsia-150 bg-white p-1.5">
                                                  <button
                                                    type="button"
                                                    onClick={() => proposalReferenceFileInputRef.current?.click()}
                                                    disabled={proposalUploading}
                                                    className="flex w-full items-center justify-center gap-1 rounded-lg border border-fuchsia-200 py-1.5 text-[9.5px] font-bold text-fuchsia-700 hover:bg-fuchsia-50 disabled:opacity-50"
                                                  >
                                                    {proposalUploading ? <><Loader2 size={11} className="animate-spin" /> Subiendo…</> : <><Paperclip size={11} /> Subir imagen de referencia</>}
                                                  </button>
                                                  {conversationImageUrls.length > 0 && (
                                                    <>
                                                      <p className="text-[9px] font-bold uppercase tracking-wide text-fuchsia-400">O elige una foto ya compartida aquí como referencia</p>
                                                      <div className="flex gap-1 overflow-x-auto">
                                                        {conversationImageUrls.map(url => (
                                                          <button
                                                            key={url}
                                                            type="button"
                                                            onClick={() => { setProposalReferenceUrl(url); setProposalReferencePickerOpen(false) }}
                                                            className="shrink-0 overflow-hidden rounded-lg border border-fuchsia-150 hover:border-fuchsia-400"
                                                          >
                                                            <img src={url} alt="Foto de la conversación" className="h-11 w-11 object-cover" />
                                                          </button>
                                                        ))}
                                                      </div>
                                                    </>
                                                  )}
                                                </div>
                                              )}
                                              <textarea
                                                rows={2}
                                                value={proposalText}
                                                onChange={(e) => setProposalText(e.target.value)}
                                                placeholder={proposalReferenceUrl ? 'Ej. "agrega el arco de globos de la segunda foto sobre la mesa de la primera"' : 'Ej. "agrega un arco de globos negro, dorado y terracota sobre la mesa"'}
                                                className="w-full resize-none rounded-lg border border-fuchsia-200 bg-white px-2 py-1.5 text-[10.5px] text-[#33332f] outline-none placeholder:text-[#9a9991] focus:border-fuchsia-400"
                                              />
                                              <div className="flex gap-1.5">
                                                <button
                                                  type="button"
                                                  onClick={() => handleGenerateImageProposal(att.url, proposalReferenceUrl || undefined)}
                                                  disabled={!proposalText.trim() || !!proposalGeneratingUrl}
                                                  className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-fuchsia-600 py-1.5 text-[9.5px] font-bold uppercase tracking-wider text-white transition-colors hover:bg-fuchsia-500 disabled:opacity-40"
                                                >
                                                  {proposalGeneratingUrl === att.url ? (
                                                    <><Loader2 size={11} className="animate-spin" /> Generando…</>
                                                  ) : (
                                                    <><Sparkles size={11} /> Generar propuesta</>
                                                  )}
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => toggleImageProposalBox(att.url)}
                                                  disabled={proposalGeneratingUrl === att.url}
                                                  className="rounded-lg border border-fuchsia-200 px-2 text-fuchsia-500 hover:bg-fuchsia-100 disabled:opacity-40"
                                                >
                                                  <X size={12} />
                                                </button>
                                              </div>
                                            </div>
                                          )}
                                          {proposalError?.url === att.url && (
                                            <p className="mt-1 text-[9.5px] font-semibold leading-snug text-red-600">{proposalError.message}</p>
                                          )}
                                        </>
                                      )}
                                      {att.type === 'video' && (
                                        <video src={att.url} controls className="max-w-full max-h-48 rounded-lg mx-auto" />
                                      )}
                                      {att.type === 'audio' && (
                                        <WhatsAppAudioPlayer src={att.url} variant={isContact ? 'contact' : isBot ? 'bot' : 'operator'} />
                                      )}
                                      {att.type === 'document' && (
                                        <a href={att.url} target="_blank" rel="noopener noreferrer" className={`flex select-none items-center justify-between gap-1.5 rounded-lg p-2 text-[9px] font-bold uppercase transition-[background-color,transform] duration-150 active:scale-[0.98] ${isContact ? 'bg-gray-100 text-gray-800 hover:bg-gray-200' : 'bg-white/10 text-white hover:bg-white/20'}`}>
                                          <span className="truncate pr-2">{att.name || '📄 Descargar Archivo'}</span>
                                          <span className="shrink-0">⬇️</span>
                                        </a>
                                      )}
                                      {att.type === 'location' && (
                                        <a href={att.url} target="_blank" rel="noopener noreferrer" className={`flex select-none flex-col gap-0.5 rounded-lg p-2.5 text-[10px] font-semibold transition-[background-color,transform] duration-150 active:scale-[0.98] ${isContact ? 'bg-gray-100 text-gray-800 hover:bg-gray-200' : 'bg-white/10 text-white hover:bg-white/20'}`}>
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

                          return (
                            <>
                              {msg.subject && (
                                <p className="mb-1 select-text text-[11px] font-extrabold">{msg.subject}</p>
                              )}
                              <p className="select-text whitespace-pre-line text-[11px] font-semibold">{msg.content}</p>
                            </>
                          )
                        })()}
                        {(msg.subject || msg.html_body) && (
                          <div className={`mt-2 border-t pt-1.5 ${isContact ? 'border-black/10' : isBot ? 'border-white/15' : 'border-black/10'}`}>
                            {forwardEmailMsgId === msg.id ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="email"
                                  autoFocus
                                  value={forwardEmailTo}
                                  onChange={(e) => setForwardEmailTo(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') { e.preventDefault(); void handleForwardEmail(msg.id) }
                                    if (e.key === 'Escape') setForwardEmailMsgId(null)
                                  }}
                                  placeholder="correo@ejemplo.com"
                                  className="min-w-0 flex-1 rounded-md border border-black/15 bg-white px-2 py-1 text-[10.5px] text-gray-800 focus:border-black/40 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleForwardEmail(msg.id)}
                                  disabled={forwardEmailSending || !forwardEmailTo.trim()}
                                  className="shrink-0 rounded-md bg-[#151515] px-2 py-1 text-[9.5px] font-bold text-white disabled:opacity-50"
                                >
                                  {forwardEmailSending ? <Loader2 size={11} className="animate-spin" /> : 'Enviar'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setForwardEmailMsgId(null)}
                                  className="shrink-0 text-[9.5px] font-bold text-gray-400 hover:text-gray-600"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => { setForwardEmailMsgId(msg.id); setForwardEmailTo(''); setForwardEmailNotice(null) }}
                                className={`flex items-center gap-1 text-[9.5px] font-bold ${isBot ? 'text-white/60 hover:text-white' : 'text-black/50 hover:text-black'}`}
                              >
                                <Forward size={11} /> Reenviar
                              </button>
                            )}
                            {forwardEmailNotice?.msgId === msg.id && (
                              <p className={`mt-1 text-[9.5px] font-semibold ${forwardEmailNotice.ok ? 'text-emerald-600' : 'text-red-600'}`}>{forwardEmailNotice.text}</p>
                            )}
                          </div>
                        )}
                        {(msg.sender === 'operator' || isBot) && msg.payload?.delivery_status && (
                          <div className={`mt-2 border-t pt-1.5 text-[8px] font-bold ${
                            msg.payload.delivery_status === 'failed'
                              ? 'border-red-500/20 text-red-700'
                              : isBot ? 'border-white/15 text-white/50' : 'border-black/10 text-black/45'
                          }`}>
                            {msg.payload.delivery_status === 'failed'
                              ? `⚠️ No entregado${msg.payload?.delivery_error?.details ? `: ${msg.payload.delivery_error.details}` : ''}`
                              : msg.payload.delivery_status === 'awaiting_window'
                                ? '⏳ Se le manda en cuanto el cliente conteste la plantilla'
                              : msg.payload.delivery_status === 'read'
                                ? '✓✓ Leído'
                                : msg.payload.delivery_status === 'delivered'
                                  ? '✓✓ Entregado'
                                  : msg.payload.delivery_status === 'sent'
                                    ? '✓ Enviado'
                                    : msg.payload.delivery_status === 'accepted'
                                      ? deliveryIsStale ? 'Sin confirmación de Meta' : 'Pendiente de entrega'
                                      : 'Enviando…'}
                            {(msg.sender === 'operator' || isBot) && msg.payload.delivery_status === 'failed' && (
                              <button
                                type="button"
                                onClick={() => retryFailedMessage(msg.id)}
                                className={`ml-2 underline decoration-dotted underline-offset-2 ${isBot ? 'hover:text-red-400' : 'hover:text-red-900'}`}
                              >
                                Reintentar
                              </button>
                            )}
                            {(msg.sender === 'operator' || isBot) && msg.payload.delivery_status === 'failed'
                              && /131047|24 hours|24 horas/i.test(String(msg.payload?.delivery_error?.details || msg.payload?.delivery_error?.code || '')) && (
                              <button
                                type="button"
                                disabled={holdingForWindowId === msg.id}
                                onClick={() => handleHoldForWindow(msg.id)}
                                className={`ml-2 underline decoration-dotted underline-offset-2 ${isBot ? 'hover:text-red-400' : 'hover:text-red-900'}`}
                              >
                                {holdingForWindowId === msg.id ? 'Mandando plantilla…' : 'Mandar con plantilla'}
                              </button>
                            )}
                          </div>
                        )}
                        {isBot && msg.buttons && msg.buttons.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {msg.buttons.map((btn) => (
                              <div
                                key={btn.id}
                                className="w-full text-center bg-white/10 border border-white/20 text-white font-bold text-[10px] py-1.5 rounded-lg"
                              >
                                {btn.label}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      {isContact && canReplyInInbox && (
                        <button
                          type="button"
                          onClick={() => handleStartReply(msg)}
                          title="Responder"
                          className="shrink-0 rounded-full p-1.5 text-gray-300 opacity-0 transition-opacity hover:bg-black/5 hover:text-gray-600 group-hover:opacity-100"
                        >
                          <Reply size={13} />
                        </button>
                      )}
                    </div>
                    </Fragment>
                  )
                  })
                })()}
                <div ref={chatEndRef} />
              </div>

              <div className="border-t border-black/[0.06] bg-white p-3.5 md:p-4">
                {!canReplyInInbox ? (
                  <p className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-center text-[10px] font-semibold text-gray-500">
                    Tu cuenta solo puede ver esta conversación — no tienes permiso para contestar mensajes.
                  </p>
                ) : activeConv.status === 'bot' ? (
                  <div className="flex flex-col gap-2">
                    {lastAiFailureUnresolved ? (
                      <div className="flex flex-col items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5">
                        <p className="text-center text-[10px] font-semibold text-red-700">
                          {whatsappWindowClosed
                            ? 'El bot no le pudo contestar al cliente y ya pasaron más de 24 horas desde su último mensaje: WhatsApp no deja mandar texto libre. Mándale una plantilla (botón "Plantilla") para retomar la conversación.'
                            : 'El bot no le pudo mandar nada al cliente por un error. Revisa la nota interna arriba para más detalle.'}
                        </p>
                        {!whatsappWindowClosed && <button
                          type="button"
                          onClick={handleAnalyzeAndRespond}
                          disabled={triggeringBotResponse}
                          className="rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 px-4 py-1.5 text-[10.5px] font-bold text-white transition-colors"
                        >
                          {triggeringBotResponse ? 'Reintentando…' : '🔄 Reintentar mandar respuesta'}
                        </button>}
                      </div>
                    ) : (
                      <p className="rounded-xl border border-[#e9dda1] bg-[#fff9dd] px-3 py-2.5 text-center text-[10px] font-semibold text-[#7c6800]">
                        El bot está respondiendo automáticamente. Presiona &quot;Pausar Bot&quot; para tomar el control.
                      </p>
                    )}
                    {(activeBot?.settings?.aiTools?.assistantGoal === true || activeBot?.settings?.aiTools?.phoneContext === true) && planAccess.can('superAssistant') && (
                      <div className="flex flex-wrap items-start gap-1.5">
                        {activeBot?.settings?.aiTools?.assistantGoal === true && (
                          <AssistantGoalPanel botId={activeBot.id} conversationId={activeConv.id} adminName={currentAdmin?.name || currentUserEmail || undefined} />
                        )}
                        {activeBot?.settings?.aiTools?.phoneContext === true && (
                          <PhoneContextPanel botId={activeBot.id} conversationId={activeConv.id} adminName={currentAdmin?.name || currentUserEmail || undefined} />
                        )}
                      </div>
                    )}
                    {activeBot?.settings?.aiTools?.superasistente === true && planAccess.can('superAssistant') && (
                      <form
                        onSubmit={(e) => { e.preventDefault(); handleSendSuperassistant() }}
                        className="flex flex-col gap-1.5 rounded-xl border border-teal-150 bg-teal-50/50 p-2.5"
                      >
                        <div className="flex items-center gap-1.5 text-[10px] font-bold text-teal-700">
                          <LifeBuoy size={12} />
                          Superasistente — tu respuesta guía a la IA, no se manda directo al cliente
                        </div>
                        {pendingSuperassistantTemplate && (
                          <div className="flex items-center justify-between rounded-xl border border-[#ead978] bg-[#fff9d9] px-3 py-2 text-[10px] text-[#725f00]">
                            <span className="font-semibold">Plantilla de Meta: {pendingSuperassistantTemplate.name}</span>
                            <button type="button" onClick={() => { setPendingSuperassistantTemplate(null); setTypedMessage('') }} className="font-bold hover:text-black">
                              Quitar
                            </button>
                          </div>
                        )}
                        {replyingTo && (
                          <div className="flex items-center gap-2 rounded-xl border-l-[3px] border-teal-400 bg-white px-3 py-2">
                            <Reply size={13} className="shrink-0 text-teal-400" />
                            <div className="min-w-0 flex-1">
                              <p className="text-[9.5px] font-extrabold text-teal-700">
                                Respondiendo a {replyingTo.sender === 'contact' ? 'Cliente' : replyingTo.sender === 'bot' ? 'Bot 🤖' : 'Tú'}
                              </p>
                              <p className="truncate text-[10.5px] text-[#57564f]">{replyingTo.preview}</p>
                            </div>
                            {replyingTo.attachmentUrl && (
                              <img src={replyingTo.attachmentUrl} alt="Foto citada" className="h-8 w-8 shrink-0 rounded object-cover" />
                            )}
                            <button type="button" onClick={() => setReplyingTo(null)} className="shrink-0 text-teal-400 hover:text-red-500">
                              <X size={13} />
                            </button>
                          </div>
                        )}
                        <div className="flex gap-2">
                          <textarea
                            rows={1}
                            value={typedMessage}
                            readOnly={Boolean(pendingSuperassistantTemplate)}
                            onChange={(e) => setTypedMessage(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault()
                                handleSendSuperassistant()
                              }
                            }}
                            placeholder="Escribe la guía para que la IA redacte su respuesta al cliente..."
                            className="max-h-24 min-h-[38px] flex-1 resize-none rounded-lg border border-teal-200 bg-white px-3 py-2 text-[11px] leading-relaxed text-[#33332f] outline-none placeholder:text-[#9a9991] focus:border-teal-400 focus:shadow-[0_0_0_3px_rgba(13,148,136,0.13)]"
                          />
                          <button
                            type="submit"
                            disabled={!superassistantCanSend || superassistantSending}
                            className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-lg bg-teal-600 text-white shadow-sm transition-colors hover:bg-teal-500 disabled:opacity-30"
                          >
                            <Send size={13} />
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            ref={superassistantFileInputRef}
                            type="file"
                            className="hidden"
                            onChange={handleSuperassistantFileSelected}
                          />
                          <button
                            type="button"
                            onClick={() => superassistantFileInputRef.current?.click()}
                            disabled={superassistantAttaching}
                            title="Adjuntar una imagen o documento nuevo desde el dispositivo. Sin correo, se le manda al cliente en el chat junto con la respuesta; con correo, viaja como adjunto del correo."
                            className="flex shrink-0 items-center gap-1 rounded-lg border border-teal-200 bg-white px-2 py-1 text-[10px] font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50 max-w-[140px]"
                          >
                            <Paperclip size={11} className={superassistantAttaching ? 'animate-pulse' : ''} />
                            <span className="truncate">
                              {superassistantAttaching
                                ? 'Subiendo…'
                                : superassistantAttachments.length === 1
                                  ? superassistantAttachments[0].name
                                  : superassistantAttachments.length > 1
                                    ? `${superassistantAttachments.length} archivos`
                                    : 'Adjuntar'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => { setSuperassistantMediaMenuOpen(v => !v); setSuperassistantMediaMenuFolderId(null) }}
                            title="Adjuntar un archivo que ya se subió antes a Medios"
                            className={`flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold ${superassistantMediaMenuOpen ? 'border-[#c3a200] bg-[#fff9dd] text-[#7c6800]' : 'border-teal-200 bg-white text-teal-700 hover:bg-teal-50'}`}
                          >
                            <ImagesIcon size={11} />
                            Desde Medios
                          </button>
                          <button
                            type="button"
                            onClick={() => setSuperassistantRepliesMenuOpen(v => !v)}
                            title="Insertar una respuesta almacenada como guía para la IA"
                            className={`flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold ${superassistantRepliesMenuOpen ? 'border-[#c3a200] bg-[#fff9dd] text-[#7c6800]' : 'border-teal-200 bg-white text-teal-700 hover:bg-teal-50'}`}
                          >
                            <MessageSquare size={11} />
                            Respuestas
                          </button>
                          <button
                            type="button"
                            onClick={() => setSuperassistantTemplateMenuOpen(v => !v)}
                            title="Mandar una plantilla de WhatsApp ya aprobada por Meta — necesaria si el cliente lleva más de 24h sin escribir"
                            className={`flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold ${superassistantTemplateMenuOpen ? 'border-[#c3a200] bg-[#fff9dd] text-[#7c6800]' : 'border-teal-200 bg-white text-teal-700 hover:bg-teal-50'}`}
                          >
                            <WhatsAppIcon size={11} />
                            Plantilla
                          </button>
                          {superassistantAttachments.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSuperassistantAttachments([])}
                              title="Quitar todos los adjuntos"
                              className="shrink-0 text-teal-400 hover:text-red-500"
                            >
                              <X size={12} />
                            </button>
                          )}
                          <input
                            type="email"
                            value={superassistantEmailTo}
                            onChange={(e) => setSuperassistantEmailTo(e.target.value)}
                            placeholder="Enviar por correo a... (opcional, para documentos sensibles)"
                            className="min-w-0 flex-1 rounded-lg border border-teal-200 bg-white px-2 py-1 text-[10px] text-[#33332f] outline-none placeholder:text-[#9a9991] focus:border-teal-400"
                          />
                        </div>
                        {superassistantMediaMenuOpen && (() => {

                          const saDocuments = myMediaItems.filter(m => m.file_type === 'document')
                          const saImages = myMediaItems.filter(m => m.file_type !== 'document')
                          return (
                            <div className="rounded-xl border border-black/10 bg-white max-h-56 overflow-y-auto text-[11px]">
                              {superassistantMediaMenuFolderId === null ? (
                                <>
                                  <div className="flex items-center justify-between px-3.5 py-2 border-b border-gray-100 sticky top-0 bg-white">
                                    <span className="text-[9.5px] font-bold text-gray-400 uppercase tracking-wide">Elegir de Medios</span>
                                    <button type="button" onClick={() => setSuperassistantMediaMenuOpen(false)} className="text-gray-400 hover:text-gray-700">
                                      <X size={13} />
                                    </button>
                                  </div>
                                  {myMediaFolders.length === 0 && saImages.length === 0 && saDocuments.length === 0 && (
                                    <p className="px-3.5 py-3 text-gray-400 italic">Sin archivos en Medios todavía.</p>
                                  )}
                                  {saDocuments.length > 0 && (
                                    <button type="button" onClick={() => setSuperassistantMediaMenuFolderId('__documents__')} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                      <ShieldCheckIcon size={13} className="text-gray-400" /> Documentos con seguridad
                                      <span className="ml-auto text-[9px] text-gray-400 font-bold">{saDocuments.length}</span>
                                    </button>
                                  )}
                                  {saImages.some(m => !m.folder_id) && (
                                    <button type="button" onClick={() => setSuperassistantMediaMenuFolderId('none')} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                      <FolderIcon size={13} className="text-gray-400" /> Sin carpeta
                                      <span className="ml-auto text-[9px] text-gray-400 font-bold">{saImages.filter(m => !m.folder_id).length}</span>
                                    </button>
                                  )}
                                  {myMediaFolders.map(folder => (
                                    <button key={folder.id} type="button" onClick={() => setSuperassistantMediaMenuFolderId(folder.id)} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                      <FolderIcon size={13} className="text-gray-400" /> {folder.name}
                                      <span className="ml-auto text-[9px] text-gray-400 font-bold">{saImages.filter(m => m.folder_id === folder.id).length}</span>
                                    </button>
                                  ))}
                                </>
                              ) : (
                                <>
                                  <div className="flex items-center justify-between border-b border-gray-100 sticky top-0 bg-white">
                                    <button
                                      type="button"
                                      onClick={() => setSuperassistantMediaMenuFolderId(null)}
                                      className="px-3.5 py-2 text-gray-400 hover:text-gray-700 font-bold"
                                    >
                                      ← Volver
                                    </button>

                                    <button type="button" onClick={() => setSuperassistantMediaMenuOpen(false)} className="px-3.5 py-2 text-gray-400 hover:text-gray-700">
                                      <X size={13} />
                                    </button>
                                  </div>
                                  {(() => {
                                    const folderItems = superassistantMediaMenuFolderId === '__documents__'
                                      ? saDocuments
                                      : superassistantMediaMenuFolderId === 'none'
                                        ? saImages.filter(m => !m.folder_id)
                                        : saImages.filter(m => m.folder_id === superassistantMediaMenuFolderId)
                                    return (
                                      <>

                                        {folderItems.length > 1 && (
                                          <button
                                            type="button"
                                            onClick={() => addSuperassistantMediaItems(folderItems)}
                                            className="w-full text-left px-3.5 py-2 flex items-center gap-2 font-bold text-teal-700 bg-teal-50/60 hover:bg-teal-50 border-b border-gray-100"
                                          >
                                            <Paperclip size={12} /> Adjuntar toda la carpeta ({folderItems.length})
                                          </button>
                                        )}
                                        {folderItems.map(item => {
                                          const alreadyAdded = superassistantAttachments.some(a => a.url === item.url)
                                          return (
                                            <button
                                              key={item.id}
                                              type="button"
                                              onClick={() => addSuperassistantMediaItems([item])}
                                              className={`w-full text-left px-3.5 py-2 flex items-center gap-2.5 hover:bg-gray-50 ${alreadyAdded ? 'bg-teal-50/50' : ''}`}
                                            >
                                              {item.file_type === 'document' ? (
                                                <div className="w-8 h-8 rounded-lg bg-black/5 flex items-center justify-center shrink-0">
                                                  <Paperclip size={13} className="text-gray-400" />
                                                </div>
                                              ) : (
                                                item.file_type === 'video'
                                                ? <video src={`${item.url}#t=0.1`} muted playsInline preload="metadata" className="w-8 h-8 rounded-lg object-cover border border-gray-150 shrink-0" />
                                                : <img src={item.url} alt={item.name} className="w-8 h-8 rounded-lg object-cover border border-gray-150 shrink-0" />
                                              )}
                                              <span className="font-medium truncate flex-1">{item.name}</span>
                                              {alreadyAdded && <span className="shrink-0 text-[9px] font-bold text-teal-600">Adjuntado ✓</span>}
                                            </button>
                                          )
                                        })}
                                      </>
                                    )
                                  })()}
                                </>
                              )}
                            </div>
                          )
                        })()}
                        {superassistantRepliesMenuOpen && (
                          <div className="rounded-xl border border-black/10 bg-white max-h-56 overflow-y-auto text-[11px]">
                            <div className="flex items-center justify-between px-3.5 py-2 border-b border-gray-100 sticky top-0 bg-white">
                              <span className="text-[9.5px] font-bold text-gray-400 uppercase tracking-wide">Insertar respuesta almacenada</span>
                              <button type="button" onClick={() => setSuperassistantRepliesMenuOpen(false)} className="text-gray-400 hover:text-gray-700">
                                <X size={13} />
                              </button>
                            </div>
                            {savedReplies.length === 0 && (
                              <p className="px-3.5 py-3 text-gray-400 italic">Sin respuestas guardadas todavía — créalas desde el composer normal (Modo Humano).</p>
                            )}
                            {savedReplies.map((r: any) => (
                              <button
                                key={r.id}
                                type="button"
                                onClick={() => {
                                  setTypedMessage(prev => (prev ? `${prev} ${resolveSavedReplyText(r.content)}` : resolveSavedReplyText(r.content)))
                                  setSuperassistantRepliesMenuOpen(false)
                                }}
                                className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50"
                              >
                                <p className="font-bold text-gray-800">{r.label}</p>
                                <p className="text-[10px] text-gray-450 truncate">{r.content}</p>
                              </button>
                            ))}
                          </div>
                        )}
                        {superassistantTemplateMenuOpen && (
                          <div className="rounded-xl border border-black/10 bg-white max-h-56 overflow-y-auto text-[11px]">
                            <div className="flex items-center justify-between px-3.5 py-2 border-b border-gray-100 sticky top-0 bg-white">
                              <span className="text-[9.5px] font-bold text-gray-400 uppercase tracking-wide">Mandar plantilla de WhatsApp</span>
                              <button type="button" onClick={() => setSuperassistantTemplateMenuOpen(false)} className="text-gray-400 hover:text-gray-700">
                                <X size={13} />
                              </button>
                            </div>
                            {waTemplatesLoading && <p className="px-3.5 py-3 text-gray-400 italic">Cargando plantillas de Meta...</p>}
                            {waTemplatesError && <p className="px-3.5 py-3 text-red-500 text-[11px] font-semibold">{waTemplatesError}</p>}
                            {templateFill?.target === 'superassistant' ? renderTemplateFillForm('superassistant') : (
                              <>
                                {!waTemplatesLoading && !waTemplatesError && templateAudienceHeader}
                                {!waTemplatesLoading && !waTemplatesError && approvedWaTemplatesForAudience.length === 0 && (
                                  <p className="px-3.5 py-3 text-gray-400 italic">No hay plantillas aprobadas en este grupo.</p>
                                )}
                                {approvedWaTemplatesForAudience.map((t: any) => renderTemplateOption(t, insertSuperassistantTemplate))}
                              </>
                            )}
                          </div>
                        )}
                        {superassistantAttachments.length > 0 && (
                          <div className="space-y-1">
                            <p className="text-[10px] font-medium text-teal-700">
                              {superassistantAttachments.length === 1
                                ? (superassistantEmailTo.trim()
                                  ? `"${superassistantAttachments[0].name}" se mandará como adjunto del correo.`
                                  : `"${superassistantAttachments[0].name}" se le mandará al cliente en el chat, junto con la respuesta que redacte la IA.`)
                                : (superassistantEmailTo.trim()
                                  ? `${superassistantAttachments.length} archivos se mandarán como adjuntos del correo.`
                                  : `${superassistantAttachments.length} archivos se le mandarán al cliente en el chat, junto con la respuesta que redacte la IA.`)}
                              {!superassistantEmailTo.trim() && !typedMessage.trim() && ' Si no escribes nada, se mandan solos, sin texto.'}
                            </p>
                            <div className="flex flex-wrap gap-1">
                              {superassistantAttachments.map(att => (
                                <span key={att.url} className="inline-flex max-w-[160px] items-center gap-1 rounded-md border border-teal-200 bg-white px-1.5 py-0.5 text-[9.5px] font-medium text-teal-700">
                                  <span className="truncate">{att.name}</span>
                                  <button
                                    type="button"
                                    onClick={() => setSuperassistantAttachments(prev => prev.filter(a => a.url !== att.url))}
                                    className="shrink-0 text-teal-400 hover:text-red-500"
                                  >
                                    <X size={9} />
                                  </button>
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        {superassistantError && (
                          <p className="text-[10px] font-semibold text-red-500">{superassistantError}</p>
                        )}
                        {superassistantAdminAnswer && (
                          <div className="flex items-start gap-1.5 rounded-md border border-teal-200 bg-teal-50 px-2 py-1.5 text-[10.5px] text-teal-800 whitespace-pre-wrap">
                            <span className="flex-1">🔎 {superassistantAdminAnswer}</span>
                            <button type="button" onClick={() => setSuperassistantAdminAnswer('')} className="shrink-0 text-teal-400 hover:text-teal-700">
                              <X size={10} />
                            </button>
                          </div>
                        )}
                      </form>
                    )}
                  </div>
                ) : activeConvMediaChannelType === 'email' ? (
                  <div className="space-y-2">
                    <input
                      ref={emailFileInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={handleEmailFileSelected}
                    />
                    <input
                      type="text"
                      value={emailSubject}
                      onChange={(e) => setEmailSubject(e.target.value)}
                      placeholder="Asunto"
                      className="w-full rounded-xl border border-black/10 bg-[#f7f7f4] px-4 py-2.5 text-xs font-bold text-[#33332f] outline-none transition-[border-color,background-color,box-shadow] duration-150 placeholder:text-[#9a9991] placeholder:font-normal focus:border-[#c3a200] focus:bg-white focus:shadow-[0_0_0_3px_rgba(255,212,0,0.13)]"
                    />
                    <textarea
                      value={emailBody}
                      onChange={(e) => setEmailBody(e.target.value)}
                      rows={4}
                      placeholder="Escribe el cuerpo del correo..."
                      className="w-full resize-y rounded-xl border border-black/10 bg-[#f7f7f4] px-4 py-2.5 text-xs leading-relaxed text-[#33332f] outline-none transition-[border-color,background-color,box-shadow] duration-150 placeholder:text-[#9a9991] focus:border-[#c3a200] focus:bg-white focus:shadow-[0_0_0_3px_rgba(255,212,0,0.13)]"
                    />
                    {emailAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {emailAttachments.map((att) => (
                          <div key={att.url} className="flex items-center gap-1.5 rounded-lg border border-black/10 bg-[#f7f7f4] py-1 pl-1 pr-2">
                            {att.type === 'image' ? (
                              <img src={att.url} alt={att.name || 'Adjunto'} className="h-7 w-7 rounded object-cover" />
                            ) : (
                              <div className="flex h-7 w-7 items-center justify-center rounded bg-black/5 text-[#8f8e86]">
                                <Paperclip size={12} />
                              </div>
                            )}
                            <span className="max-w-[120px] truncate text-[10px] font-medium text-[#57564f]">{att.name || 'archivo'}</span>
                            <button type="button" onClick={() => removeEmailAttachment(att.url)} className="text-[#b4b3ac] hover:text-red-500">
                              <X size={12} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    {emailUploadError && (
                      <p className="text-[10px] font-semibold text-red-500">{emailUploadError}</p>
                    )}
                    {emailMediaMenuOpen && (() => {

                      const emailDocuments = myMediaItems.filter(m => m.file_type === 'document')
                      const emailImages = myMediaItems.filter(m => m.file_type !== 'document')
                      return (
                        <div className="rounded-xl border border-black/10 bg-white max-h-56 overflow-y-auto text-[11px]">
                          {emailMediaMenuFolderId === null ? (
                            <>
                              <div className="flex items-center justify-between px-3.5 py-2 border-b border-gray-100 sticky top-0 bg-white">
                                <span className="text-[9.5px] font-bold text-gray-400 uppercase tracking-wide">Elegir de Medios</span>
                                <button type="button" onClick={() => setEmailMediaMenuOpen(false)} className="text-gray-400 hover:text-gray-700">
                                  <X size={13} />
                                </button>
                              </div>
                              {myMediaFolders.length === 0 && emailImages.length === 0 && emailDocuments.length === 0 && (
                                <p className="px-3.5 py-3 text-gray-400 italic">Sin archivos en Medios todavía.</p>
                              )}
                              {emailDocuments.length > 0 && (
                                <button type="button" onClick={() => setEmailMediaMenuFolderId('__documents__')} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                  <ShieldCheckIcon size={13} className="text-gray-400" /> Documentos con seguridad
                                  <span className="ml-auto text-[9px] text-gray-400 font-bold">{emailDocuments.length}</span>
                                </button>
                              )}
                              {emailImages.some(m => !m.folder_id) && (
                                <button type="button" onClick={() => setEmailMediaMenuFolderId('none')} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                  <FolderIcon size={13} className="text-gray-400" /> Sin carpeta
                                  <span className="ml-auto text-[9px] text-gray-400 font-bold">{emailImages.filter(m => !m.folder_id).length}</span>
                                </button>
                              )}
                              {myMediaFolders.map(folder => (
                                <button key={folder.id} type="button" onClick={() => setEmailMediaMenuFolderId(folder.id)} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                  <FolderIcon size={13} className="text-gray-400" /> {folder.name}
                                  <span className="ml-auto text-[9px] text-gray-400 font-bold">{emailImages.filter(m => m.folder_id === folder.id).length}</span>
                                </button>
                              ))}
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => setEmailMediaMenuFolderId(null)}
                                className="w-full text-left px-3.5 py-2 text-gray-400 hover:text-gray-700 font-bold border-b border-gray-100 sticky top-0 bg-white"
                              >
                                ← Volver
                              </button>
                              {(emailMediaMenuFolderId === '__documents__'
                                ? emailDocuments
                                : emailMediaMenuFolderId === 'none'
                                  ? emailImages.filter(m => !m.folder_id)
                                  : emailImages.filter(m => m.folder_id === emailMediaMenuFolderId)
                              ).map(item => {
                                const alreadyAdded = emailAttachments.some(a => a.url === item.url)
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => addEmailMediaItem(item)}
                                    disabled={alreadyAdded}
                                    className="w-full text-left px-3.5 py-2 flex items-center gap-2.5 hover:bg-gray-50 disabled:opacity-40"
                                  >
                                    {item.file_type === 'document' ? (
                                      <div className="w-8 h-8 rounded-lg bg-black/5 flex items-center justify-center shrink-0">
                                        <Paperclip size={13} className="text-gray-400" />
                                      </div>
                                    ) : (
                                      item.file_type === 'video'
                                                ? <video src={`${item.url}#t=0.1`} muted playsInline preload="metadata" className="w-8 h-8 rounded-lg object-cover border border-gray-150 shrink-0" />
                                                : <img src={item.url} alt={item.name} className="w-8 h-8 rounded-lg object-cover border border-gray-150 shrink-0" />
                                    )}
                                    <span className="font-medium truncate flex-1">{item.name}</span>
                                    {alreadyAdded && <span className="text-[9px] font-bold text-green-600 shrink-0">Agregado</span>}
                                  </button>
                                )
                              })}
                            </>
                          )}
                        </div>
                      )
                    })()}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => emailFileInputRef.current?.click()}
                          disabled={emailUploading}
                          title="Adjuntar archivos nuevos desde el dispositivo"
                          className="flex h-9 items-center gap-1.5 rounded-lg border border-black/10 px-3 text-[11px] font-semibold text-[#57564f] transition-colors hover:bg-[#f2f2ee] disabled:opacity-40"
                        >
                          <Paperclip size={14} className={emailUploading ? 'animate-pulse' : ''} />
                          {emailUploading ? 'Subiendo…' : 'Adjuntar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => { setEmailMediaMenuOpen(v => !v); setEmailMediaMenuFolderId(null) }}
                          title="Adjuntar un archivo que ya se subió antes a Medios"
                          className={`flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[11px] font-semibold transition-colors ${emailMediaMenuOpen ? 'border-[#c3a200] bg-[#fff9dd] text-[#7c6800]' : 'border-black/10 text-[#57564f] hover:bg-[#f2f2ee]'}`}
                        >
                          <ImagesIcon size={14} />
                          Desde Medios
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {draftNotice === 'saving' && <span className="text-[10px] font-semibold text-[#8f8e86]">Guardando borrador…</span>}
                        {draftNotice === 'saved' && (emailBody.trim() || emailAttachments.length > 0) && <span className="text-[10px] font-semibold text-emerald-600">Borrador guardado</span>}
                        {draftNotice === 'error' && <span className="text-[10px] font-semibold text-red-600">No se pudo guardar el borrador</span>}
                        {activeConvId && draftConvIds.has(activeConvId) && (
                          <button
                            type="button"
                            onClick={discardEmailDraft}
                            title="Borra el borrador de esta conversación"
                            className="flex h-9 items-center rounded-lg px-2 text-[11px] font-semibold text-[#8f8e86] transition-colors hover:bg-[#f2f2ee] hover:text-[#57564f]"
                          >
                            Descartar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={forceDraftSave}
                          disabled={emailUploading || (!emailBody.trim() && emailAttachments.length === 0)}
                          title="Guarda el correo como borrador para mandarlo después (también se guarda solo mientras escribes)"
                          className="flex h-9 items-center gap-1.5 rounded-lg border border-black/10 px-3 text-[11px] font-semibold text-[#57564f] transition-colors hover:bg-[#f2f2ee] disabled:opacity-30"
                        >
                          Guardar borrador
                        </button>
                        <button
                          type="button"
                          onClick={handleSendEmail}
                          disabled={emailSending || emailUploading || (!emailBody.trim() && emailAttachments.length === 0)}
                          className="flex h-9 items-center gap-1.5 rounded-lg bg-[#FFD400] px-4 text-[11px] font-bold text-[#1f1f1a] shadow-sm transition-[background-color,transform] duration-150 hover:bg-[#ebc400] active:scale-[0.97] disabled:opacity-30"
                        >
                          <Send size={13} />
                          {emailSending ? 'Enviando…' : 'Enviar correo'}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="relative flex items-center gap-1 text-[#8f8e86]">
                      <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleFileSelected} />

                      <button
                        type="button"
                        onClick={() => { setShowComposerMenu(!showComposerMenu); setComposerSubmenu(null) }}
                        title="Opciones"
                        className={`flex h-8 w-8 items-center justify-center rounded-lg transition-[background-color,color,transform] duration-150 hover:bg-[#f2f2ee] hover:text-[#2f2f2a] active:scale-95 ${showComposerMenu ? 'bg-[#fff7c7] text-[#776300]' : ''}`}
                      >
                        <MessageSquare size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={handleAiSuggest}
                        disabled={aiSuggesting}
                        title="Sugerencia de respuesta de IA"
                        className="flex h-8 w-8 items-center justify-center rounded-lg transition-[background-color,color,transform] duration-150 hover:bg-[#fff7c7] hover:text-[#7b6600] active:scale-95 disabled:opacity-40"
                      >
                        <Sparkles size={16} className={aiSuggesting ? 'animate-pulse text-[#9b8100]' : ''} />
                      </button>
                      <button
                        type="button"
                        onClick={handleFileButtonClick}
                        disabled={uploadingFile}
                        title="Adjuntar archivo"
                        className="flex h-8 w-8 items-center justify-center rounded-lg transition-[background-color,color,transform] duration-150 hover:bg-[#f2f2ee] hover:text-[#2f2f2a] active:scale-95 disabled:opacity-40"
                      >
                        <Paperclip size={16} className={uploadingFile ? 'animate-pulse' : ''} />
                      </button>

                      {showComposerMenu && (
                        <>
                          <div className="fixed inset-0 z-20" onClick={() => { setShowComposerMenu(false); setComposerSubmenu(null) }} />
                          <div className="absolute bottom-full left-0 z-30 mb-2 w-64 origin-bottom-left overflow-hidden rounded-2xl border border-black/10 bg-white text-xs text-[#57564f] shadow-[0_18px_45px_rgba(20,20,16,0.16)]">
                            {!composerSubmenu && (
                              <div className="py-1.5">
                                <button onClick={() => setComposerSubmenu('templates')} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                  <MessageSquare size={13} className="text-gray-400" /> Plantilla de Mensaje
                                </button>
                                <button onClick={() => setComposerSubmenu('flows')} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                  <GitBranch size={13} className="text-gray-400" /> Enviar Flujo
                                </button>
                                <button onClick={() => setComposerSubmenu('appointment')} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                  <CalendarPlus size={13} className="text-gray-400" /> Crear cita
                                </button>
                                <button onClick={() => setComposerSubmenu('bookingLink')} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                  <Link2 size={13} className="text-gray-400" /> Enviar enlace de reserva
                                </button>
                                {pdfProposalFields.length > 0 && (
                                  <button onClick={openPdfProposalMenu} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                    <FileText size={13} className="text-gray-400" /> Enviar Propuesta PDF
                                  </button>
                                )}
                                <button onClick={() => setComposerSubmenu('replies')} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                  <MessageSquare size={13} className="text-gray-400" /> Insertar respuesta almacenada
                                </button>
                                <button onClick={() => setComposerSubmenu('location')} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                  <span className="text-gray-400">📍</span> Enviar ubicación
                                </button>
                                <button onClick={() => { setComposerSubmenu('media'); setMediaMenuFolderId(null) }} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                  <ImagesIcon size={13} className="text-gray-400" /> Adjuntar desde Medios
                                </button>
                                <button onClick={() => setComposerSubmenu('emoji')} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                  <span className="text-gray-400">😀</span> Insertar emoji
                                </button>
                              </div>
                            )}

                            {composerSubmenu === 'media' && mediaMenuFolderId === null && (
                              <div className="py-1 max-h-72 overflow-y-auto">
                                <button onClick={() => setComposerSubmenu(null)} className="w-full text-left px-3.5 py-2 text-gray-400 hover:text-gray-700 font-bold border-b border-gray-100 sticky top-0 bg-white">← Volver</button>
                                {myMediaFolders.length === 0 && myMediaItems.filter(m => !m.folder_id).length === 0 && (
                                  <p className="px-3.5 py-3 text-gray-400 italic">Sin imágenes en Medios todavía.</p>
                                )}
                                {myMediaItems.some(m => !m.folder_id) && (
                                  <button onClick={() => setMediaMenuFolderId('none')} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                    <FolderIcon size={13} className="text-gray-400" /> Sin carpeta
                                    <span className="ml-auto text-[9px] text-gray-400 font-bold">{myMediaItems.filter(m => !m.folder_id).length}</span>
                                  </button>
                                )}
                                {myMediaFolders.map(folder => (
                                  <button key={folder.id} onClick={() => setMediaMenuFolderId(folder.id)} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 flex items-center gap-2 font-medium">
                                    <FolderIcon size={13} className="text-gray-400" /> {folder.name}
                                    <span className="ml-auto text-[9px] text-gray-400 font-bold">{myMediaItems.filter(m => m.folder_id === folder.id).length}</span>
                                  </button>
                                ))}
                              </div>
                            )}

                            {composerSubmenu === 'media' && mediaMenuFolderId !== null && (
                              <div className="py-1 max-h-72 overflow-y-auto">
                                <button
                                  onClick={() => { setMediaMenuFolderId(null); setSelectedMediaItemIds(new Set()) }}
                                  className="w-full text-left px-3.5 py-2 text-gray-400 hover:text-gray-700 font-bold border-b border-gray-100 sticky top-0 bg-white"
                                >
                                  ← Volver
                                </button>
                                {selectedMediaItemIds.size > 0 ? (
                                  <button
                                    onClick={handleSendSelectedMediaItems}
                                    className="w-full text-left px-3.5 py-2 text-[10px] font-bold text-white bg-indigo-600 hover:bg-indigo-650 border-b border-gray-100"
                                  >
                                    Enviar {selectedMediaItemIds.size} seleccionada{selectedMediaItemIds.size > 1 ? 's' : ''} junto{selectedMediaItemIds.size > 1 ? 's' : 'a'}
                                  </button>
                                ) : (
                                  <button
                                    onClick={() => handleSendMediaFolder(mediaMenuFolderId)}
                                    className="w-full text-left px-3.5 py-2 text-[10px] font-bold text-indigo-650 hover:bg-gray-50 border-b border-gray-100"
                                  >
                                    Enviar toda la carpeta completa
                                  </button>
                                )}
                                {(mediaMenuFolderId === 'none' ? myMediaItems.filter(m => !m.folder_id) : myMediaItems.filter(m => m.folder_id === mediaMenuFolderId)).map(item => (
                                  <div key={item.id} className="w-full flex items-center gap-2 hover:bg-gray-50 pr-2">
                                    <label className="flex items-center pl-3.5 py-2 cursor-pointer shrink-0" onClick={(e) => e.stopPropagation()}>
                                      <input
                                        type="checkbox"
                                        checked={selectedMediaItemIds.has(item.id)}
                                        onChange={() => toggleMediaItemSelected(item.id)}
                                        className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                                      />
                                    </label>
                                    <button onClick={() => handleSendMediaItem(item)} className="flex-1 min-w-0 text-left py-2 flex items-center gap-2.5" title="Clic para enviar solo esta imagen">
                                      item.file_type === 'video'
                                                ? <video src={`${item.url}#t=0.1`} muted playsInline preload="metadata" className="w-8 h-8 rounded-lg object-cover border border-gray-150 shrink-0" />
                                                : <img src={item.url} alt={item.name} className="w-8 h-8 rounded-lg object-cover border border-gray-150 shrink-0" />
                                      <span className="font-medium truncate">{item.name}</span>
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}

                            {composerSubmenu === 'location' && (
                              <div className="py-1.5 px-3 space-y-1.5">
                                <button onClick={() => setComposerSubmenu(null)} className="w-full text-left py-1 text-gray-400 hover:text-gray-700 font-bold border-b border-gray-100">← Volver</button>
                                <input
                                  type="text"
                                  placeholder="Nombre del lugar"
                                  value={locationSendName}
                                  onChange={(e) => setLocationSendName(e.target.value)}
                                  className="w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] focus:outline-none focus:border-[#c3a200]"
                                />
                                <input
                                  type="text"
                                  placeholder="Dirección (opcional)"
                                  value={locationSendAddress}
                                  onChange={(e) => setLocationSendAddress(e.target.value)}
                                  className="w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] focus:outline-none focus:border-[#c3a200]"
                                />
                                <div className="grid grid-cols-2 gap-1.5">
                                  <input
                                    type="text"
                                    placeholder="Latitud"
                                    value={locationSendLat}
                                    onChange={(e) => setLocationSendLat(e.target.value)}
                                    className="w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] focus:outline-none focus:border-[#c3a200]"
                                  />
                                  <input
                                    type="text"
                                    placeholder="Longitud"
                                    value={locationSendLng}
                                    onChange={(e) => setLocationSendLng(e.target.value)}
                                    className="w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] focus:outline-none focus:border-[#c3a200]"
                                  />
                                </div>
                                <button type="button" onClick={handleUseMyLocation} className="w-full rounded-lg bg-gray-50 hover:bg-gray-100 text-gray-600 font-semibold py-1.5 text-[10px]">
                                  Usar mi ubicación actual
                                </button>
                                {locationSendGeoError && <p className="text-[9px] font-semibold text-red-500">{locationSendGeoError}</p>}
                                <button
                                  type="button"
                                  onClick={handleSendLocation}
                                  disabled={!locationSendLat || !locationSendLng}
                                  className="w-full rounded-lg bg-[#FFD400] hover:bg-[#ebc400] text-[#1f1f1a] font-bold py-1.5 text-[10px] disabled:opacity-40"
                                >
                                  Enviar ubicación
                                </button>
                              </div>
                            )}

                            {composerSubmenu === 'templates' && (
                              <div className="py-1 max-h-72 overflow-y-auto">
                                <button onClick={() => setComposerSubmenu(null)} className="w-full text-left px-3.5 py-2 text-gray-400 hover:text-gray-700 font-bold border-b border-gray-100 sticky top-0 bg-white">← Volver</button>
                                {waTemplatesLoading && <p className="px-3.5 py-3 text-gray-400 italic">Cargando plantillas de Meta...</p>}
                                {waTemplatesError && <p className="px-3.5 py-3 text-red-500 text-[11px] font-semibold">{waTemplatesError}</p>}
                                {templateFill?.target === 'composer' ? renderTemplateFillForm('composer') : (
                                  <>
                                    {!waTemplatesLoading && !waTemplatesError && templateAudienceHeader}
                                    {!waTemplatesLoading && !waTemplatesError && approvedWaTemplatesForAudience.length === 0 && (
                                      <p className="px-3.5 py-3 text-gray-400 italic">No hay plantillas aprobadas en este grupo.</p>
                                    )}
                                    {approvedWaTemplatesForAudience.map((t: any) => renderTemplateOption(t, insertWaTemplate))}
                                    {!waTemplatesLoading && !waTemplatesError && providerTemplateOffer}
                                  </>
                                )}
                              </div>
                            )}

                            {composerSubmenu === 'flows' && (
                              <div className="py-1 max-h-60 overflow-y-auto">
                                <button onClick={() => setComposerSubmenu(null)} className="w-full text-left px-3.5 py-2 text-gray-400 hover:text-gray-700 font-bold border-b border-gray-100 sticky top-0 bg-white">← Volver</button>
                                {myFlows.length === 0 && (
                                  <p className="px-3.5 py-3 text-gray-400 italic">Sin flujos creados.</p>
                                )}
                                {myFlows.map((f: any) => (
                                  <button key={f.id} onClick={() => handleSendFlow(f)} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 font-medium">
                                    {f.name}
                                  </button>
                                ))}
                              </div>
                            )}

                            {composerSubmenu === 'appointment' && (
                              <div className="p-3 space-y-2.5">
                                <button onClick={() => setComposerSubmenu(null)} className="text-gray-400 hover:text-gray-700 font-bold text-[10px]">← Volver</button>
                                <div className="space-y-1">
                                  <label className="text-[9px] uppercase font-bold text-gray-500">Tipo de evento</label>
                                  <select
                                    value={apptEventTypeId}
                                    onChange={(e) => setApptEventTypeId(e.target.value)}
                                    className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none cursor-pointer"
                                  >
                                    <option value="">-- Seleccionar --</option>
                                    {bookingEventTypes.map((et: any) => (
                                      <option key={et.id} value={et.id}>{et.name}</option>
                                    ))}
                                  </select>
                                  {bookingEventTypes.length === 0 && (
                                    <p className="text-[9px] text-gray-400">Crea un tipo de evento en Herramientas → Gestor de reservas.</p>
                                  )}
                                </div>

                                {apptInfoLoading && <p className="text-[9px] text-gray-400">Cargando calendario…</p>}

                                {apptMissingFields.length > 0 && (
                                  <div className="space-y-1.5 border-t border-gray-100 pt-2">
                                    <label className="text-[9px] uppercase font-bold text-gray-500">Datos que faltan</label>
                                    {apptMissingFields.map(f => (
                                      <div key={f.key} className="space-y-0.5">
                                        <p className="text-[9px] text-gray-500">{f.question || f.key}</p>
                                        <input
                                          type="text"
                                          value={apptFieldValues[f.key] || ''}
                                          onChange={(e) => setApptFieldValues(prev => ({ ...prev, [f.key]: e.target.value }))}
                                          placeholder={f.key}
                                          className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none"
                                        />
                                      </div>
                                    ))}
                                  </div>
                                )}

                                {apptSessions.length > 0 && (
                                  <div className="space-y-1 border-t border-gray-100 pt-2">
                                    <label className="text-[9px] uppercase font-bold text-gray-500">Sesión</label>
                                    <select
                                      value={apptSessionId}
                                      onChange={(e) => { setApptSessionId(e.target.value); setApptDate(''); setApptSlots([]); setApptSlot('') }}
                                      className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none cursor-pointer"
                                    >
                                      <option value="">-- Seleccionar --</option>
                                      {apptSessions.map((s: any) => (
                                        <option key={s.id} value={s.id}>{s.name} ({s.durationMinutes} min)</option>
                                      ))}
                                    </select>
                                  </div>
                                )}

                                {apptEventTypeId && !apptInfoLoading && !apptNeedsSession && (
                                  <>
                                    <div className="space-y-1 border-t border-gray-100 pt-2">
                                      <label className="text-[9px] uppercase font-bold text-gray-500">Día</label>
                                      <select
                                        value={apptDate}
                                        onChange={(e) => selectApptDate(e.target.value)}
                                        className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none cursor-pointer"
                                      >
                                        <option value="">-- Seleccionar --</option>
                                        {apptUpcomingDays.map(d => (
                                          <option key={d.key} value={d.key}>{d.label}</option>
                                        ))}
                                      </select>
                                    </div>

                                    {apptDate && (
                                      <div className="space-y-1">
                                        <label className="text-[9px] uppercase font-bold text-gray-500">Horario disponible</label>
                                        {apptSlotsLoading && <p className="text-[9px] text-gray-400">Buscando horarios…</p>}
                                        {!apptSlotsLoading && apptSlots.length === 0 && (
                                          <p className="text-[9px] text-gray-400">Sin horarios disponibles ese día (horario cerrado, cupo lleno u ocupado).</p>
                                        )}
                                        {!apptSlotsLoading && apptSlots.length > 0 && (
                                          <div className="grid grid-cols-3 gap-1 max-h-32 overflow-y-auto">
                                            {apptSlots.map(s => {
                                              const selected = apptSlot === s
                                              return (
                                                <button
                                                  key={s}
                                                  onClick={() => setApptSlot(s)}
                                                  className={`py-1.5 rounded-lg text-[10px] font-bold border transition-colors ${selected ? 'bg-[#FFD400] border-[#FFD400] text-black' : 'bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100'}`}
                                                >
                                                  {new Date(s).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', timeZone: apptInfo?.eventType?.timezone || 'America/Mexico_City' })}
                                                </button>
                                              )
                                            })}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </>
                                )}

                                {apptError && <p className="text-[9px] text-red-500 font-medium">{apptError}</p>}
                                <button
                                  onClick={handleCreateAppointment}
                                  disabled={!apptEventTypeId || !apptSlot || apptNeedsSession || !apptFieldsComplete || apptCreating}
                                  className="w-full py-2 bg-[#FFD400] hover:bg-[#E2B20F] disabled:opacity-40 text-black font-bold text-[11px] rounded-lg transition-colors"
                                >
                                  {apptCreating ? 'Agendando…' : 'Agendar'}
                                </button>
                              </div>
                            )}

                            {composerSubmenu === 'bookingLink' && (
                              <div className="p-3 space-y-2.5">
                                <button onClick={() => { setComposerSubmenu(null); setBookingLinkEventTypeId('') }} className="text-gray-400 hover:text-gray-700 font-bold text-[10px]">← Volver</button>
                                <div className="space-y-1">
                                  <label className="text-[9px] uppercase font-bold text-gray-500">Tipo de evento</label>
                                  <select
                                    value={bookingLinkEventTypeId}
                                    onChange={(e) => setBookingLinkEventTypeId(e.target.value)}
                                    className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none cursor-pointer"
                                  >
                                    <option value="">-- Seleccionar --</option>
                                    {bookingEventTypes.map((et: any) => (
                                      <option key={et.id} value={et.id}>{et.name}</option>
                                    ))}
                                  </select>
                                  {bookingEventTypes.length === 0 && (
                                    <p className="text-[9px] text-gray-400">Crea un tipo de evento en Herramientas → Gestor de reservas.</p>
                                  )}
                                </div>
                                <p className="text-[9px] text-gray-400">El cliente elige su sesión, fecha y horario en un enlace propio. Si faltan nombre o teléfono, se los pide antes de mostrar el calendario (configúralo en Herramientas → Gestor de reservas → Datos a recopilar antes de agendar).</p>
                                <button
                                  onClick={handleSendBookingLink}
                                  disabled={!bookingLinkEventTypeId}
                                  className="w-full py-2 bg-[#FFD400] hover:bg-[#E2B20F] disabled:opacity-40 text-black font-bold text-[11px] rounded-lg transition-colors"
                                >
                                  Enviar enlace
                                </button>
                              </div>
                            )}

                            {composerSubmenu === 'pdfProposal' && (
                              <div className="p-3 space-y-2.5 max-h-80 overflow-y-auto">
                                <button onClick={() => { setComposerSubmenu(null); setPdfProposalError('') }} className="text-gray-400 hover:text-gray-700 font-bold text-[10px]">← Volver</button>
                                <p className="text-[9px] text-gray-400">Revisa o completa los datos antes de mandar — lo que ya se conocía del contacto viene prellenado.</p>
                                <div className="space-y-1">
                                  <label className="text-[9px] uppercase font-bold text-gray-500">Dirigida a (persona o empresa)</label>
                                  <input
                                    type="text"
                                    value={pdfProposalRecipient}
                                    onChange={(e) => setPdfProposalRecipient(e.target.value)}
                                    placeholder="Ej. VOLTRAN S.A. DE C.V."
                                    className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none"
                                  />
                                </div>
                                {pdfProposalFields.map(field => (
                                  <div key={field.key} className="space-y-1">
                                    <label className="text-[9px] uppercase font-bold text-gray-500">{field.label}</label>
                                    <input
                                      type="text"
                                      value={pdfProposalValues[field.key] || ''}
                                      onChange={(e) => setPdfProposalValues(prev => ({ ...prev, [field.key]: e.target.value }))}
                                      className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none"
                                    />
                                  </div>
                                ))}
                                {pdfProposalError && <p className="text-[9.5px] font-semibold text-red-600">{pdfProposalError}</p>}
                                <button
                                  onClick={handleSendPdfProposal}
                                  disabled={pdfProposalSending || Object.values(pdfProposalValues).every(v => !v.trim())}
                                  className="w-full flex items-center justify-center gap-1.5 py-2 bg-[#FFD400] hover:bg-[#E2B20F] disabled:opacity-40 text-black font-bold text-[11px] rounded-lg transition-colors"
                                >
                                  {pdfProposalSending && <Loader2 size={12} className="animate-spin" />}
                                  {pdfProposalSending ? 'Generando...' : 'Generar y enviar PDF'}
                                </button>
                              </div>
                            )}

                            {composerSubmenu === 'replies' && (
                              <div className="py-1 max-h-80 overflow-y-auto">
                                <div className="flex items-center justify-between border-b border-gray-100 sticky top-0 bg-white">
                                  <button onClick={() => { setComposerSubmenu(null); setEditingReplies(false) }} className="text-left px-3.5 py-2 text-gray-400 hover:text-gray-700 font-bold">← Volver</button>
                                  <button
                                    onClick={() => setEditingReplies(v => !v)}
                                    title={editingReplies ? 'Terminar de editar' : 'Editar respuestas'}
                                    className={`mr-2 flex h-6 w-6 items-center justify-center rounded-lg ${editingReplies ? 'bg-[#fff7c7] text-[#776300]' : 'text-gray-400 hover:bg-gray-50 hover:text-gray-700'}`}
                                  >
                                    <Pencil size={12} />
                                  </button>
                                </div>

                                {!editingReplies && savedReplies.map((r: any) => (
                                  <button key={r.id} onClick={() => insertIntoComposer(resolveSavedReplyText(r.content))} className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50">
                                    <p className="font-bold text-gray-800">{r.label}</p>
                                    <p className="text-[10px] text-gray-450 truncate">{r.content}</p>
                                  </button>
                                ))}

                                {editingReplies && (
                                  <div className="p-2.5 space-y-2.5">
                                    <p className="text-[9.5px] text-gray-400 leading-relaxed px-0.5">
                                      Puedes usar campos del contacto como <span className="font-mono">{'{{first_name}}'}</span> o cualquier CUF por su nombre, y fechas relativas como <span className="font-mono">{'{{today+3}}'}</span> (hoy + 3 días) — se calculan al insertar la respuesta.
                                    </p>
                                    {savedReplies.map((r: any) => (
                                      <div key={r.id} className="border border-gray-150 rounded-xl p-2 space-y-1.5">
                                        <div className="flex items-center gap-1.5">
                                          <input
                                            type="text"
                                            value={r.label}
                                            onChange={(e) => handleUpdateSavedReply(r.id, { label: e.target.value })}
                                            placeholder="Nombre"
                                            className="flex-1 min-w-0 border border-gray-200 rounded-lg px-2 py-1 text-[11px] font-bold text-gray-800 focus:outline-none focus:border-indigo-400"
                                          />
                                          <button onClick={() => handleDeleteSavedReply(r.id)} className="shrink-0 text-gray-300 hover:text-red-500 p-1">
                                            <X size={12} />
                                          </button>
                                        </div>
                                        <textarea
                                          value={r.content}
                                          onChange={(e) => handleUpdateSavedReply(r.id, { content: e.target.value })}
                                          placeholder="Texto de la respuesta..."
                                          rows={2}
                                          className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] text-gray-700 resize-none focus:outline-none focus:border-indigo-400"
                                        />
                                      </div>
                                    ))}
                                    <button
                                      onClick={handleAddSavedReply}
                                      className="w-full flex items-center justify-center gap-1.5 border-2 border-dashed border-gray-200 hover:border-indigo-300 rounded-lg py-2 text-[11px] text-gray-400 hover:text-indigo-500 font-semibold transition-colors"
                                    >
                                      <Plus size={12} /> Agregar respuesta
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}

                            {composerSubmenu === 'emoji' && (
                              <div className="py-1 max-h-72 overflow-y-auto">
                                <button onClick={() => setComposerSubmenu(null)} className="w-full text-left px-3.5 py-2 text-gray-400 hover:text-gray-700 font-bold border-b border-gray-100 sticky top-0 bg-white">← Volver</button>
                                <div className="grid grid-cols-8 gap-0.5 p-2">
                                  {[
                                    '😀', '😃', '😄', '😁', '😅', '😂', '🙂', '😊',
                                    '😇', '🙃', '😉', '😍', '🥰', '😘', '😋', '🤗',
                                    '🤔', '😐', '🙄', '😏', '😔', '😢', '😭', '😤',
                                    '😠', '😳', '😱', '😴', '🥳', '😷', '🤒', '🤝',
                                    '👍', '👎', '👏', '🙌', '🙏', '💪', '✌️', '👋',
                                    '❤️', '💛', '💚', '💙', '💜', '🖤', '🤍', '💯',
                                    '🔥', '⭐', '✅', '❌', '⚠️', 'ℹ️', '🎉', '🎊',
                                    '🎂', '🎁', '☕', '🍕', '📦', '🚚', '💰', '📅'
                                  ].map((emoji) => (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={() => insertEmoji(emoji)}
                                      className="flex h-8 w-8 items-center justify-center rounded-lg text-base hover:bg-gray-100 active:scale-90 transition-transform"
                                    >
                                      {emoji}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    {isOutsideWhatsAppWindow && !pendingWaTemplate && (
                      <div className="flex items-center gap-1.5 rounded-xl border border-gray-150 bg-[#f7f7f4] px-3 py-1.5 text-[10px] text-[#77766f]" title="Meta ya no entrega mensajes de texto normal a este contacto — usa &quot;Plantilla de Mensaje&quot; (menú de opciones) para poder escribirle.">
                        <span className="text-[#25d366] shrink-0"><WhatsAppIcon size={11} /></span>
                        <span>Inactivo +24h — usa "Plantilla de Mensaje" para poder escribirle.</span>
                      </div>
                    )}

                    {pendingWaTemplate && (
                      <div className="flex items-center justify-between rounded-xl border border-[#ead978] bg-[#fff9d9] px-3 py-2 text-[10px] text-[#725f00]">
                        <span className="font-semibold">Plantilla de Meta: {pendingWaTemplate.name}</span>
                        <button type="button" onClick={() => { setPendingWaTemplate(null); setTypedMessage('') }} className="font-bold hover:text-black">
                          Quitar
                        </button>
                      </div>
                    )}
                    {replyingTo && (
                      <div className="flex items-center gap-2 rounded-xl border-l-[3px] border-[#FFD400] bg-[#f7f7f4] px-3 py-2">
                        <Reply size={13} className="shrink-0 text-[#b4b3ac]" />
                        <div className="min-w-0 flex-1">
                          <p className="text-[9.5px] font-extrabold text-[#8b7500]">
                            {replyingTo.sender === 'contact' ? 'Cliente' : replyingTo.sender === 'bot' ? 'Bot 🤖' : 'Tú'}
                          </p>
                          <p className="truncate text-[10.5px] text-[#57564f]">{replyingTo.preview}</p>
                        </div>
                        {replyingTo.attachmentUrl && (
                          <img src={replyingTo.attachmentUrl} alt="Foto citada" className="h-8 w-8 shrink-0 rounded object-cover" />
                        )}
                        <button type="button" onClick={() => setReplyingTo(null)} className="shrink-0 text-[#b4b3ac] hover:text-red-500">
                          <X size={13} />
                        </button>
                      </div>
                    )}
                    <form onSubmit={handleSend} className="flex gap-2">
                      <textarea
                        ref={composerTextareaRef}
                        rows={1}
                        value={typedMessage}
                        readOnly={Boolean(pendingWaTemplate)}
                        onChange={(e) => setTypedMessage(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault()
                            handleSend(e)
                          }
                        }}
                        onPaste={handleComposerPaste}
                        placeholder="Escribe tu mensaje como operador humano..."
                        className="max-h-32 min-h-[44px] flex-1 resize-none rounded-xl border border-black/10 bg-[#f7f7f4] px-4 py-2.5 text-xs leading-relaxed text-[#33332f] outline-none transition-[border-color,background-color,box-shadow] duration-150 placeholder:text-[#9a9991] focus:border-[#c3a200] focus:bg-white focus:shadow-[0_0_0_3px_rgba(255,212,0,0.13)]"
                      />
                      <button
                        type="submit"
                        disabled={!typedMessage.trim()}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFD400] text-[#1f1f1a] shadow-sm transition-[background-color,transform] duration-150 hover:bg-[#ebc400] active:scale-[0.96] disabled:opacity-30"
                      >
                        <Send size={14} />
                      </button>
                    </form>
                  </div>
                )}
              </div>

            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 text-center select-none">
              <div className="w-16 h-16 rounded-2xl bg-white border border-gray-150 shadow-sm flex items-center justify-center">
                <Inbox size={26} className="text-gray-300" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-gray-600">Selecciona una conversación</p>
                <p className="text-[11px] text-gray-400 max-w-[260px]">Elige un chat de la lista para ver los mensajes y responder desde aquí.</p>
              </div>
            </div>
          )}
        </div>

        <div className={`w-full shrink-0 flex-col gap-5 overflow-y-auto rounded-2xl border border-black/[0.06] bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] xl:w-[310px] ${inboxView === 'details' ? 'flex' : 'hidden'}`}>
          {activeContact && activeConv ? (
            <>

              <div className="mb-2.5 flex shrink-0 select-none items-center gap-2">
                <button
                  onClick={() => setInboxView('chat')}
                  className="p-1 hover:bg-gray-50 rounded-xl text-gray-500 hover:text-gray-900 transition-colors shrink-0"
                  type="button"
                  title="Cerrar panel"
                >
                  <ArrowLeft size={16} className="xl:hidden" />
                  <X size={16} className="hidden xl:block" />
                </button>
                <span className="text-xs font-bold text-gray-700 xl:hidden">Volver al Chat</span>
                <span className="hidden text-xs font-bold text-gray-700 xl:inline">Cerrar</span>
              </div>

              <div className="mb-1 flex shrink-0 select-none gap-1 rounded-xl bg-[#f5f5f1] p-1">
                <button
                  type="button"
                  onClick={() => setRightPanelTab('detalles')}
                  className={`flex-1 whitespace-nowrap rounded-lg px-1 py-1.5 text-[10px] font-bold transition-colors ${rightPanelTab === 'detalles' ? 'bg-white text-[#292925] shadow-sm' : 'text-[#8d8c84] hover:text-[#55544e]'}`}
                >
                  Detalles
                </button>
                <button
                  type="button"
                  onClick={() => setRightPanelTab('herramientas')}
                  className={`relative flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1 py-1.5 text-[10px] font-bold transition-colors ${rightPanelTab === 'herramientas' ? 'bg-white text-[#292925] shadow-sm' : 'text-[#8d8c84] hover:text-[#55544e]'}`}
                >
                  <Sparkles size={11} className="shrink-0" />
                  Herramientas
                  {activeConv && (pendingQuoterDraftConvIds.has(activeConv.id) || pendingImageProposalConvIds.has(activeConv.id) || pendingPdfProposalConvIds.has(activeConv.id)) && (
                    <span className="absolute -top-0.5 right-1 h-2 w-2 rounded-full bg-[#a855f7] shadow-sm" title="Hay algo pendiente de revisar" />
                  )}
                </button>
              </div>

              {rightPanelTab === 'detalles' && (
              <>

              <div className="flex flex-col items-center border-b border-black/[0.06] pb-5">
                <div className="relative mb-3">
                  <div className="h-16 w-16 rounded-full border border-black/[0.07] bg-[#f0f0ec] p-[3px]">
                    <ContactAvatar
                      contact={activeContact}
                      className="shadow-sm"
                      fallbackClassName="bg-white text-lg font-extrabold text-[#474640]"
                    />
                  </div>
                  {getChannelBadge(channelBadgeToken(activeConv.channel_id, activeContact))}
                </div>
                {isSystemEditing === 'first_name' ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      autoFocus
                      value={systemValue}
                      onChange={(e) => setSystemValue(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') saveSystemEdit() }}
                      placeholder="Nombre del contacto"
                      className="bg-white border border-gray-200 rounded px-2 py-1 text-sm font-extrabold text-[#292925] text-center focus:outline-none focus:border-indigo-500 w-40"
                    />
                    <button onClick={saveSystemEdit} className="text-emerald-500 p-0.5 hover:bg-emerald-50 rounded shrink-0">
                      <Check size={13} />
                    </button>
                  </div>
                ) : (
                  <h3
                    onClick={() => startSystemEdit('first_name', activeContact.first_name || '')}
                    title="Editar nombre"
                    className="cursor-pointer text-sm font-extrabold tracking-[-0.01em] text-[#292925] hover:underline"
                  >
                    {contactDisplayName(activeContact)}
                  </h3>
                )}
                <p className="mt-0.5 text-[10px] font-medium text-[#99988f]">@{contactDisplayName(activeContact).toLowerCase().replace(/\s+/g, '')}</p>
              </div>

              <div>
                <h4 className="mb-2.5 text-[9px] font-bold uppercase tracking-[0.15em] text-[#99988f]">Datos del sistema</h4>
                <div className="space-y-1.5 rounded-xl border border-black/[0.06] bg-[#f7f7f4] p-3 text-[11px] text-[#62615b]">

                  <div className="flex justify-between py-1 border-b border-gray-200/50">
                    <span className="text-gray-400">ID de Contacto</span>
                    <span className="font-mono text-gray-700">{activeContact.whatsapp_id || 'N/A'}</span>
                  </div>

                  <div className="flex justify-between items-center py-1 border-b border-gray-200/50">
                    <span className="text-gray-400">Dirección Email</span>
                    {isSystemEditing === 'email' ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={systemValue}
                          onChange={(e) => setSystemValue(e.target.value)}
                          className="bg-white border border-gray-200 rounded px-1.5 py-0.5 text-[10px] w-28 text-gray-800 focus:outline-none"
                        />
                        <button onClick={saveSystemEdit} className="text-emerald-500 p-0.5 hover:bg-emerald-50 rounded">
                          <Check size={10} />
                        </button>
                      </div>
                    ) : (
                      <span
                        onClick={() => startSystemEdit('email', activeContact.email || '')}
                        className="cursor-pointer font-semibold text-[#756100] hover:underline"
                      >
                        {activeContact.email || '--- Editar ---'}
                      </span>
                    )}
                  </div>

                  <div className="flex justify-between items-center py-1 border-b border-gray-200/50">
                    <span className="text-gray-400">Número de Teléfono</span>
                    {isSystemEditing === 'whatsapp_id' ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={systemValue}
                          onChange={(e) => setSystemValue(e.target.value)}
                          className="bg-white border border-gray-200 rounded px-1.5 py-0.5 text-[10px] w-28 text-gray-800 focus:outline-none"
                        />
                        <button onClick={saveSystemEdit} className="text-emerald-500 p-0.5 hover:bg-emerald-50 rounded">
                          <Check size={10} />
                        </button>
                      </div>
                    ) : (
                      <span
                        onClick={() => startSystemEdit('whatsapp_id', activeContact.whatsapp_id || '')}
                        className="cursor-pointer font-semibold text-[#756100] hover:underline"
                      >
                        {activeContact.whatsapp_id || '--- Editar ---'}
                      </span>
                    )}
                  </div>

                  <div className="flex justify-between py-1 border-b border-gray-200/50">
                    <span className="text-gray-400">Hora Local</span>
                    <span className="text-gray-800 font-bold">{activeContact.variables.hora_local || '11:08'}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-gray-200/50">
                    <span className="text-gray-400">Contact</span>
                    <span className="text-gray-800">{activeContact.variables.contact_date || '25/05/2026 16:21'}</span>
                  </div>

                  <div className="flex justify-between items-center py-1 border-b border-gray-200/50">
                    <span className="text-gray-400">Idioma</span>
                    {isSystemEditing === 'idioma' ? (
                      <div className="flex items-center gap-1.5">
                        <select
                          value={systemValue}
                          onChange={(e) => setSystemValue(e.target.value)}
                          className="bg-white border border-gray-200 rounded px-1 py-0.5 text-[10px] w-28 text-gray-800 focus:outline-none cursor-pointer"
                        >
                          {['Spanish', 'English', 'Portuguese', 'French', 'German'].map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                        <button onClick={saveSystemEdit} className="text-emerald-500 p-0.5 hover:bg-emerald-50 rounded">
                          <Check size={10} />
                        </button>
                      </div>
                    ) : (
                      <span
                        onClick={() => startSystemEdit('idioma', activeContact.variables.idioma || 'Spanish')}
                        className="cursor-pointer font-semibold text-[#756100] hover:underline"
                      >
                        {activeContact.variables.idioma || 'Spanish'}
                      </span>
                    )}
                  </div>

                  <div className="flex justify-between items-center py-1 border-b border-gray-200/50">
                    <span className="text-gray-400">País</span>
                    {isSystemEditing === 'pais' ? (
                      <div className="flex items-center gap-1.5">
                        <select
                          value={systemValue}
                          onChange={(e) => setSystemValue(e.target.value)}
                          className="bg-white border border-gray-200 rounded px-1 py-0.5 text-[10px] w-28 text-gray-800 focus:outline-none cursor-pointer"
                        >
                          {['México', 'España', 'Colombia', 'Argentina', 'Chile', 'Perú', 'Ecuador', 'Venezuela', 'Estados Unidos'].map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                        <button onClick={saveSystemEdit} className="text-emerald-500 p-0.5 hover:bg-emerald-50 rounded">
                          <Check size={10} />
                        </button>
                      </div>
                    ) : (
                      <span
                        onClick={() => startSystemEdit('pais', activeContact.variables.pais || activeContact.variables.país || 'México')}
                        className="cursor-pointer font-semibold text-[#756100] hover:underline"
                      >
                        {activeContact.variables.pais || activeContact.variables.país || 'México'}
                      </span>
                    )}
                  </div>

                  <div className="flex justify-between items-center py-1 border-b border-gray-200/50">
                    <span className="text-gray-400">Continente</span>
                    {isSystemEditing === 'continente' ? (
                      <div className="flex items-center gap-1.5">
                        <select
                          value={systemValue}
                          onChange={(e) => setSystemValue(e.target.value)}
                          className="bg-white border border-gray-200 rounded px-1 py-0.5 text-[10px] w-28 text-gray-800 focus:outline-none cursor-pointer"
                        >
                          {['América', 'Europa', 'Asia', 'África', 'Oceanía'].map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                        <button onClick={saveSystemEdit} className="text-emerald-500 p-0.5 hover:bg-emerald-50 rounded">
                          <Check size={10} />
                        </button>
                      </div>
                    ) : (
                      <span
                        onClick={() => startSystemEdit('continente', activeContact.variables.continente || 'América')}
                        className="cursor-pointer font-semibold text-[#756100] hover:underline"
                      >
                        {activeContact.variables.continente || 'América'}
                      </span>
                    )}
                  </div>

                  <div className="flex justify-between items-center py-1">
                    <span className="text-gray-400">Género</span>
                    {isSystemEditing === 'genero' ? (
                      <div className="flex items-center gap-1.5">
                        <select
                          value={systemValue}
                          onChange={(e) => setSystemValue(e.target.value)}
                          className="bg-white border border-gray-200 rounded px-1 py-0.5 text-[10px] w-28 text-gray-800 focus:outline-none cursor-pointer"
                        >
                          {['Masculino', 'Femenino', 'Otro'].map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                        <button onClick={saveSystemEdit} className="text-emerald-500 p-0.5 hover:bg-emerald-50 rounded">
                          <Check size={10} />
                        </button>
                      </div>
                    ) : (
                      <span
                        onClick={() => startSystemEdit('genero', activeContact.variables.genero || activeContact.variables.género || 'Masculino')}
                        className="cursor-pointer font-semibold text-[#756100] hover:underline"
                      >
                        {activeContact.variables.genero || activeContact.variables.género || 'Masculino'}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center mb-2.5">
                  <h4 className="text-[9px] font-bold uppercase tracking-[0.15em] text-[#99988f]">Citas agendadas</h4>
                  <button
                    onClick={() => setBookingsRefreshKey(k => k + 1)}
                    className="text-[9px] font-extrabold text-[#806a00] outline-none hover:text-[#584900]"
                  >
                    Actualizar
                  </button>
                </div>

                <div className="space-y-2 rounded-xl border border-black/[0.06] bg-[#f7f7f4] p-3.5">
                  {contactBookingsLoading && <p className="text-[10px] text-gray-400 italic text-center py-1">Cargando citas…</p>}

                  {!contactBookingsLoading && contactBookings.length === 0 && (
                    <p className="text-[10px] text-gray-400 italic text-center py-2">Este contacto no tiene citas agendadas.</p>
                  )}

                  {!contactBookingsLoading && contactBookings.map((b: any) => {
                    const isUpcoming = b.status === 'confirmed' && new Date(b.start_time).getTime() > Date.now()
                    const busy = bookingActionId === b.id
                    return (
                      <div key={b.id} className={`rounded-lg border p-2.5 ${isUpcoming ? 'border-black/[0.08] bg-white' : 'border-transparent bg-black/[0.02] opacity-60'}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[11px] font-bold text-gray-800 truncate">{b.event_type_name || 'Cita'}</p>
                            <p className="text-[10px] text-gray-500">{formatBookingWhen(b)}</p>
                          </div>
                          <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[8px] font-extrabold uppercase ${
                            b.status === 'cancelled' ? 'bg-red-50 text-red-500'
                              : isUpcoming ? 'bg-emerald-50 text-emerald-600'
                              : 'bg-gray-100 text-gray-400'
                          }`}>
                            {b.status === 'cancelled' ? 'Cancelada' : isUpcoming ? 'Confirmada' : 'Pasada'}
                          </span>
                        </div>

                        {isUpcoming && confirmCancelBookingId !== b.id && reschedulingBookingId !== b.id && (
                          <div className="mt-2 flex gap-1.5">
                            <button
                              onClick={() => openReschedule(b)}
                              disabled={busy}
                              className="flex-1 rounded-lg border border-gray-200 py-1.5 text-[10px] font-bold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-40"
                            >
                              Reagendar
                            </button>
                            <button
                              onClick={() => { setConfirmCancelBookingId(b.id); setReschedulingBookingId(''); setBookingActionError('') }}
                              disabled={busy}
                              className="flex-1 rounded-lg border border-red-200 py-1.5 text-[10px] font-bold text-red-500 transition-colors hover:bg-red-50 disabled:opacity-40"
                            >
                              Cancelar cita
                            </button>
                          </div>
                        )}

                        {confirmCancelBookingId === b.id && (
                          <div className="mt-2 space-y-1.5">
                            <p className="text-[10px] font-bold text-gray-700">¿Cancelar esta cita?</p>
                            <div className="flex gap-1.5">
                              <button
                                onClick={() => setConfirmCancelBookingId('')}
                                disabled={busy}
                                className="flex-1 rounded-lg border border-gray-200 py-1.5 text-[10px] font-bold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-40"
                              >
                                No, volver
                              </button>
                              <button
                                onClick={() => runBookingAction(b, 'cancel')}
                                disabled={busy}
                                className="flex-1 rounded-lg bg-red-500 py-1.5 text-[10px] font-bold text-white transition-colors hover:bg-red-600 disabled:opacity-40"
                              >
                                {busy ? 'Cancelando…' : 'Sí, cancelar'}
                              </button>
                            </div>
                          </div>
                        )}

                        {reschedulingBookingId === b.id && (
                          <div className="mt-2 space-y-1.5">

                            <select
                              value={reschedEventTypeId}
                              onChange={(e) => { setReschedEventTypeId(e.target.value); setReschedDate(''); setReschedSlots([]) }}
                              className="w-full cursor-pointer rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-[10px] font-bold focus:outline-none"
                            >
                              {bookingEventTypes.map((et: any) => (
                                <option key={et.id} value={et.id}>{et.name}</option>
                              ))}
                            </select>

                            <select
                              value={reschedDate}
                              onChange={(e) => selectReschedDate(b, e.target.value)}
                              className="w-full cursor-pointer rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-[10px] focus:outline-none"
                            >
                              <option value="">-- Elegir día --</option>
                              {reschedUpcomingDays.map(d => (
                                <option key={d.key} value={d.key}>{d.label}</option>
                              ))}
                            </select>

                            {reschedDate && reschedSlotsLoading && <p className="text-[9px] text-gray-400">Buscando horarios…</p>}
                            {reschedDate && !reschedSlotsLoading && reschedSlots.length === 0 && (
                              <p className="text-[9px] text-gray-400">Sin horarios disponibles ese día.</p>
                            )}
                            {reschedDate && !reschedSlotsLoading && reschedSlots.length > 0 && (
                              <div className="grid max-h-28 grid-cols-3 gap-1 overflow-y-auto">
                                {reschedSlots.map(s => (
                                  <button
                                    key={s}
                                    onClick={() => runBookingAction(b, 'reschedule', s)}
                                    disabled={busy}
                                    className="rounded-lg border border-gray-200 bg-white py-1.5 text-[10px] font-bold text-gray-600 transition-colors hover:bg-[#FFD400] hover:border-[#FFD400] hover:text-black disabled:opacity-40"
                                  >
                                    {new Date(s).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', timeZone: bookingTimezone(reschedEventTypeId || b.event_type_id) })}
                                  </button>
                                ))}
                              </div>
                            )}

                            <button
                              onClick={() => { setReschedulingBookingId(''); setReschedEventTypeId(''); setReschedDate(''); setReschedSlots([]) }}
                              disabled={busy}
                              className="w-full rounded-lg border border-gray-200 py-1.5 text-[10px] font-bold text-gray-500 transition-colors hover:bg-gray-50 disabled:opacity-40"
                            >
                              {busy ? 'Reagendando…' : 'Cerrar'}
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })}

                  {bookingActionError && <p className="text-[9px] font-medium text-red-500">{bookingActionError}</p>}
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center mb-2.5">
                  <h4 className="text-[9px] font-bold uppercase tracking-[0.15em] text-[#99988f]">Campos personalizados (CUF)</h4>
                  <button
                    onClick={() => setShowAddCuf(true)}
                    className="flex items-center gap-1 text-[9px] font-extrabold text-[#806a00] outline-none hover:text-[#584900]"
                  >
                    <PlusCircle size={10} />
                    Añadir Campo
                  </button>
                </div>

                <div className="max-h-[220px] space-y-1.5 overflow-y-auto rounded-xl border border-black/[0.06] bg-[#f7f7f4] p-3.5">
                  {Object.keys(activeContact.variables || {}).filter(k => !k.startsWith('__') && k !== 'idioma' && k !== 'hora_local' && k !== 'contact_date' && k !== 'seguimiento_tipo').length === 0 ? (
                    <p className="text-[10px] text-gray-400 italic text-center py-2">Sin campos personalizados asignados.</p>
                  ) : (
                    Object.keys(activeContact.variables)
                      .filter(key => !key.startsWith('__') && key !== 'idioma' && key !== 'hora_local' && key !== 'contact_date' && key !== 'seguimiento_tipo')
                      .map(key => {
                        const val = String(activeContact.variables[key])
                        return (
                          <div key={key} className="flex justify-between items-center text-[11px] py-1.5 border-b border-gray-200/50 last:border-0">
                            <span className="max-w-[100px] truncate font-semibold text-[#776300]">{key}:</span>

                            {editingField === key ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={editingValue}
                                  onChange={(e) => setEditingValue(e.target.value)}
                                  className="bg-white border border-gray-200 rounded px-1.5 py-0.5 text-[10px] w-28 text-gray-800 focus:outline-none"
                                />
                                <button onClick={() => saveEditedField(key)} className="text-emerald-500 p-0.5 hover:bg-emerald-50 rounded">
                                  <Check size={10} />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2 max-w-[150px]">
                                <span
                                  onClick={() => startEditingField(key, val)}
                                  className="text-gray-700 cursor-pointer hover:underline truncate"
                                >
                                  {val}
                                </span>
                                <button
                                  onClick={() => deleteContactVariable(activeContact.id, key)}
                                  className="text-gray-300 hover:text-red-500 p-0.5 transition-colors"
                                >
                                  <Trash size={10} />
                                </button>
                              </div>
                            )}
                          </div>
                        )
                      })
                  )}
                </div>
              </div>

              <div>
                <h4 className="mb-2 text-[9px] font-bold uppercase tracking-[0.15em] text-[#99988f]">Etiquetas</h4>
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {(activeContact.tags || []).length === 0 ? (
                    <span className="text-[10px] text-gray-400 italic">Sin etiquetas asignadas.</span>
                  ) : (
                    (activeContact.tags || []).map(t => (
                      <span key={t} className="flex items-center gap-1 rounded-full border border-[#e4d888] bg-[#fff8cf] px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#796500]">
                        {t}
                        <button onClick={() => handleRemoveTag(t)} className="hover:text-red-500 font-semibold focus:outline-none">
                          <X size={10} />
                        </button>
                      </span>
                    ))
                  )}
                </div>
                {showAddTag ? (
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newTag}
                      onChange={(e) => setNewTag(e.target.value)}
                      placeholder="Nueva etiqueta..."
                      className="flex-1 rounded-xl border border-black/10 bg-[#f7f7f4] px-3 py-1.5 text-xs text-gray-800 outline-none focus:border-[#c3a200]"
                    />
                    <button
                      onClick={handleAddTag}
                      className="rounded-xl bg-[#FFD400] px-3 py-1.5 text-xs font-bold text-[#1f1f1a] transition-[background-color,transform] duration-150 hover:bg-[#ebc400] active:scale-95"
                    >
                      +
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setShowAddTag(true)}
                    className="flex items-center gap-1 text-[9px] font-extrabold text-[#806a00] hover:text-[#584900]"
                  >
                    + Añadir etiqueta
                  </button>
                )}
              </div>

              <div className="mt-auto rounded-xl border border-black/[0.07] bg-[#f5f5f1] p-4">
                <h3 className="mb-1 text-[9px] font-extrabold uppercase tracking-[0.14em] text-[#55544e]">Simulación de conversación</h3>
                <p className="mb-3 text-[9px] font-medium leading-relaxed text-[#85847c]">
                  Simula una respuesta del cliente. El bot procesará las acciones (CUF, etiquetas, etc.) y continuará el flujo en tiempo real.
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={simulatedInput}
                    onChange={(e) => setSimulatedInput(e.target.value)}
                    placeholder="Mensaje de cliente..."
                    className="flex-1 rounded-xl border border-black/10 bg-white px-3 py-2 text-[10px] text-[#34342f] outline-none placeholder:text-[#9a9991] focus:border-[#c3a200]"
                  />
                  <button
                    onClick={() => {
                      if (!simulatedInput.trim()) return
                      handleSimulateClientSend(simulatedInput.trim())
                      setSimulatedInput('')
                    }}
                    className="flex items-center gap-1 rounded-xl bg-[#292925] px-3 py-2 text-[10px] font-bold text-white shadow-sm transition-[background-color,transform] duration-150 hover:bg-[#3b3b35] active:scale-95"
                  >
                    Simular
                  </button>
                </div>
              </div>
              </>
              )}

              {rightPanelTab === 'herramientas' && (
                <div className="flex flex-1 min-h-0 flex-col gap-1.5 overflow-y-auto">

                  {planAccess.can('copilot') && (
                  <div className={`rounded-xl border border-black/[0.06] bg-white overflow-hidden ${toolsOpenSection === 'copiloto' ? 'flex flex-1 min-h-0 flex-col' : 'shrink-0'}`}>
                    <button
                      type="button"
                      onClick={() => setToolsOpenSection(prev => prev === 'copiloto' ? null : 'copiloto')}
                      className="flex w-full shrink-0 items-center gap-1.5 px-3 py-2.5 text-left"
                    >
                      <Sparkles size={12} className="shrink-0 text-indigo-500" />
                      <span className="flex-1 text-[10.5px] font-bold uppercase tracking-wider text-[#292925]">Copiloto</span>
                      <ChevronDown size={14} className={`shrink-0 text-gray-350 transition-transform ${toolsOpenSection === 'copiloto' ? 'rotate-180' : ''}`} />
                    </button>
                    {toolsOpenSection === 'copiloto' && (
                      <div className="flex flex-1 min-h-0 flex-col gap-2 overflow-y-auto border-t border-black/[0.06] px-3 pb-3 pt-2.5">
                        <p className="shrink-0 text-[10px] font-medium leading-relaxed text-[#9a9991]">
                          Pregúntale a la IA qué responderle a {contactDisplayName(activeContact)} — tiene el contexto de esta conversación.
                        </p>
                        {!activeBot?.settings?.copilotIA?.enabled ? (
                          <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-black/10 bg-[#f7f7f4] p-5 text-center">
                            <Sparkles size={18} className="text-gray-300" />
                            <p className="text-[10px] font-medium text-gray-400 max-w-[180px]">
                              El Copiloto está apagado. Actívalo en Centro de IA → Herramientas Cognitivas.
                            </p>
                          </div>
                        ) : (
                          <>
                            <div className="flex-1 min-h-0 space-y-2.5 overflow-y-auto rounded-xl border border-black/[0.06] bg-[#f7f7f4] p-3">
                              {copilotMessages.length === 0 ? (
                                <p className="py-6 text-center text-[10px] font-medium text-gray-400">
                                  Escribe tu duda sobre esta conversación — por ejemplo "¿qué le respondo si pregunta por el precio?"
                                </p>
                              ) : (
                                copilotMessages.map((m, i) => (
                                  <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                    <div className={`select-text max-w-[85%] rounded-xl px-3 py-2 text-[11px] leading-snug whitespace-pre-wrap ${
                                      m.role === 'user'
                                        ? 'bg-[#292925] text-white'
                                        : 'border border-indigo-100 bg-white text-[#34342f]'
                                    }`}>
                                      {renderCopilotText(m.content)}
                                    </div>
                                  </div>
                                ))
                              )}
                              {copilotLoading && (
                                <div className="flex justify-start">
                                  <div className="rounded-xl border border-indigo-100 bg-white px-3 py-2 text-[11px] text-gray-400">
                                    Pensando…
                                  </div>
                                </div>
                              )}
                              <div ref={copilotEndRef} />
                            </div>
                            <div className="flex shrink-0 gap-2">
                              <input
                                type="text"
                                value={copilotInput}
                                onChange={(e) => setCopilotInput(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleAskCopilot() } }}
                                placeholder="Pregúntale al Copiloto…"
                                disabled={copilotLoading}
                                className="flex-1 rounded-xl border border-black/10 bg-white px-3 py-2 text-[11px] text-[#34342f] outline-none placeholder:text-[#9a9991] focus:border-indigo-400 disabled:opacity-60"
                              />
                              <button
                                type="button"
                                onClick={handleAskCopilot}
                                disabled={copilotLoading || !copilotInput.trim()}
                                className="flex items-center justify-center rounded-xl bg-[#292925] px-3 py-2 text-white shadow-sm transition-[background-color,transform] duration-150 hover:bg-[#3b3b35] active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                <Send size={13} />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  )}

                  {activeBot?.settings?.quoter?.assistantMode === true && (
                  <div className={`rounded-xl border border-black/[0.06] bg-white overflow-hidden ${toolsOpenSection === 'cotizador' ? 'flex flex-1 min-h-0 flex-col' : 'shrink-0'}`}>
                    <button
                      type="button"
                      onClick={() => setToolsOpenSection(prev => prev === 'cotizador' ? null : 'cotizador')}
                      className="flex w-full shrink-0 items-center gap-1.5 px-3 py-2.5 text-left"
                    >
                      <Calculator size={12} className="shrink-0 text-indigo-500" />
                      <span className="flex-1 text-[10.5px] font-bold uppercase tracking-wider text-[#292925]">Cotizador</span>
                      {activeConv && pendingQuoterDraftConvIds.has(activeConv.id) && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-[#a855f7] shadow-sm" title="Cotización pendiente de revisar" />
                      )}
                      <ChevronDown size={14} className={`shrink-0 text-gray-350 transition-transform ${toolsOpenSection === 'cotizador' ? 'rotate-180' : ''}`} />
                    </button>
                    {toolsOpenSection === 'cotizador' && (
                    <div className="flex flex-1 min-h-0 flex-col gap-2 overflow-y-auto border-t border-black/[0.06] px-3 pb-3 pt-2.5">
                      <p className="shrink-0 text-[10px] font-medium leading-relaxed text-[#9a9991]">
                        Modo asistente: la IA arma la cotización aquí primero — revísala, corrígela si hace falta y mándala tú con el botón Enviar.
                      </p>

                      {quoterDraftLoading && !quoterDraft ? (
                        <div className="flex flex-1 items-center justify-center">
                          <Loader2 size={16} className="animate-spin text-gray-300" />
                        </div>
                      ) : !quoterDraft ? (
                        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-black/10 bg-[#f7f7f4] p-5 text-center">
                          <Calculator size={18} className="text-gray-300" />
                          <p className="text-[10px] font-medium text-gray-400 max-w-[200px]">
                            Sin cotización pendiente en esta conversación. En cuanto el bot arme una, aparece aquí.
                          </p>
                        </div>
                      ) : (
                        <div className="flex flex-1 min-h-0 flex-col gap-2.5 overflow-y-auto">
                          {quoterDraft.image_url && (
                        <button
                          type="button"
                          onClick={() => setZoomedImageUrl(quoterDraft.image_url)}
                          className="block shrink-0 overflow-hidden rounded-xl border border-black/[0.06]"
                        >
                          <img src={quoterDraft.image_url} alt="Foto que se está cotizando" className="max-h-40 w-full object-cover" />
                        </button>
                      )}
                      {!quoterDraft.image_url && Array.isArray(quoterDraft.image_urls) && quoterDraft.image_urls.length > 0 && (
                        <div className="shrink-0">
                          <p className="mb-1 text-[9px] font-bold uppercase tracking-wider text-[#9a9991]">Fotos de la cotización ({quoterDraft.image_urls.length})</p>
                          <div className="grid grid-cols-3 gap-1.5">
                            {quoterDraft.image_urls.map((u: string, i: number) => (
                              <button
                                key={i}
                                type="button"
                                onClick={() => setZoomedImageUrl(u)}
                                className="block overflow-hidden rounded-lg border border-black/[0.06]"
                              >
                                <img src={u} alt={`Foto ${i + 1}`} className="h-20 w-full object-cover" />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="shrink-0 space-y-1.5 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
                        {(quoterDraft.items || []).map((it: any, i: number) => (
                          <div key={i} className="flex items-start justify-between gap-2 text-[11px] text-[#34342f]">
                            <span className="leading-snug">{it.name} <span className="text-[#9a9991]">x{it.quantity}{it.unit ? ` ${it.unit}${it.quantity === 1 ? '' : 's'}` : ''}</span></span>
                            <span className="shrink-0 font-bold">{quoterDraft.currency}{Number(it.subtotal).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                          </div>
                        ))}
                        {(quoterDraft.not_found || []).length > 0 && (
                          <p className="text-[10px] font-semibold text-amber-700">
                            No cotizado: {quoterDraft.not_found.join(', ')}
                          </p>
                        )}
                        <div className="flex items-center justify-between border-t border-indigo-100 pt-1.5 text-[12px] font-extrabold text-[#292925]">
                          <span>Total</span>
                          <span>{quoterDraft.currency}{Number(quoterDraft.total).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                      </div>

                      {String(quoterDraft.note || '').trim() && (
                        <div className="shrink-0 rounded-xl border border-black/[0.06] bg-[#f7f7f4] p-3">
                          <p className="text-[9px] font-bold uppercase tracking-wider text-[#9a9991]">Detalle de lo cotizado</p>
                          <p className="mt-1 select-text whitespace-pre-wrap text-[11px] leading-snug text-[#34342f]">{quoterDraft.note}</p>
                        </div>
                      )}

                      {(quoterDraft.chat_history || []).length > 0 && (
                        <div className="shrink-0 space-y-2 rounded-xl border border-black/[0.06] bg-[#f7f7f4] p-3">
                          {quoterDraft.chat_history.map((m: any, i: number) => (
                            <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                              <div className={`select-text max-w-[85%] rounded-xl px-3 py-2 text-[11px] leading-snug whitespace-pre-wrap ${
                                m.role === 'user' ? 'bg-[#292925] text-white' : 'border border-indigo-100 bg-white text-[#34342f]'
                              }`}>
                                {m.content}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {(() => {

                        const owner = String(quoterDraft?.locked_by || '').trim()
                        const me = String(currentAdmin?.name || currentUserEmail || '').trim().toLowerCase()
                        const fresh = quoterDraft?.locked_at && Date.now() - new Date(quoterDraft.locked_at).getTime() < 30 * 60 * 1000
                        return owner && fresh && owner.toLowerCase() !== me ? (
                          <p className="shrink-0 text-[10px] font-semibold text-amber-700">🔒 {owner} está modificando esta cotización — mientras tanto solo {owner} la puede cambiar o mandar.</p>
                        ) : null
                      })()}
                      {quoterDraftError && (
                        <p className="shrink-0 text-[10px] font-semibold text-red-600">{quoterDraftError}</p>
                      )}

                      {quoterDraft.status === 'sent' ? (
                        <div className="mt-auto flex shrink-0 flex-col gap-2 pt-1">
                          <div className="flex items-center justify-center gap-1.5 rounded-xl border border-green-200 bg-green-50 px-3 py-2.5 text-[11px] font-bold text-green-700">
                            <Check size={13} />
                            Cotización ya enviada al cliente
                          </div>

                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={quoterCorrectionInput}
                              onChange={(e) => setQuoterCorrectionInput(e.target.value)}
                              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleQuoterCorrection() } }}
                              placeholder="Modifícala aunque ya se envió — ej. &quot;quita el letrero&quot;"
                              disabled={quoterCorrecting || quoterSending}
                              className="flex-1 rounded-xl border border-black/10 bg-white px-3 py-2 text-[11px] text-[#34342f] outline-none placeholder:text-[#9a9991] focus:border-indigo-400 disabled:opacity-60"
                            />
                            <button
                              type="button"
                              onClick={handleQuoterCorrection}
                              disabled={quoterCorrecting || quoterSending || !quoterCorrectionInput.trim()}
                              className="flex items-center justify-center rounded-xl bg-[#292925] px-3 py-2 text-white shadow-sm transition-[background-color,transform] duration-150 hover:bg-[#3b3b35] disabled:opacity-50"
                            >
                              {quoterCorrecting ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                            </button>
                          </div>
                          <p className="text-[9.5px] leading-snug text-[#9a9991]">Al modificarla se reabre y después puedes volver a mandarla al cliente como cotización actualizada.</p>
                        </div>
                      ) : (
                        <div className="mt-auto flex shrink-0 flex-col gap-2 pt-1">
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={quoterCorrectionInput}
                              onChange={(e) => setQuoterCorrectionInput(e.target.value)}
                              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleQuoterCorrection() } }}
                              placeholder="Corrígela aquí — ej. &quot;son 2 guirnaldas no 1&quot;"
                              disabled={quoterCorrecting || quoterSending}
                              className="flex-1 rounded-xl border border-black/10 bg-white px-3 py-2 text-[11px] text-[#34342f] outline-none placeholder:text-[#9a9991] focus:border-indigo-400 disabled:opacity-60"
                            />
                            <button
                              type="button"
                              onClick={handleQuoterCorrection}
                              disabled={quoterCorrecting || quoterSending || !quoterCorrectionInput.trim()}
                              className="flex items-center justify-center rounded-xl bg-[#292925] px-3 py-2 text-white shadow-sm transition-[background-color,transform] duration-150 hover:bg-[#3b3b35] active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              {quoterCorrecting ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={handleSendQuoterDraft}
                            disabled={quoterSending || quoterCorrecting}
                            className="flex items-center justify-center gap-1.5 rounded-xl bg-[#FFD400] px-3 py-2.5 text-[11px] font-bold text-[#0c0c14] shadow-sm transition-all hover:brightness-95 disabled:opacity-50"
                          >
                            {quoterSending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                            {quoterDraft.sent_by ? 'Enviar cotización actualizada al cliente' : 'Enviar cotización al cliente'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                    </div>
                    )}
                  </div>
                  )}

                  <div className={`rounded-xl border border-black/[0.06] bg-white overflow-hidden ${toolsOpenSection === 'imageProposal' ? 'flex flex-1 min-h-0 flex-col' : 'shrink-0'}`}>
                    <button
                      type="button"
                      onClick={() => setToolsOpenSection(prev => prev === 'imageProposal' ? null : 'imageProposal')}
                      className="flex w-full shrink-0 items-center gap-1.5 px-3 py-2.5 text-left"
                    >
                      <Sparkles size={12} className="shrink-0 text-fuchsia-500" />
                      <span className="flex-1 text-[10.5px] font-bold uppercase tracking-wider text-[#292925]">Propuesta Visual</span>
                      {activeConv && pendingImageProposalConvIds.has(activeConv.id) && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-fuchsia-500 shadow-sm" title="Propuesta visual pendiente de revisar" />
                      )}
                      <ChevronDown size={14} className={`shrink-0 text-gray-350 transition-transform ${toolsOpenSection === 'imageProposal' ? 'rotate-180' : ''}`} />
                    </button>
                    {toolsOpenSection === 'imageProposal' && (
                    <div className="flex flex-1 min-h-0 flex-col gap-2 overflow-y-auto border-t border-black/[0.06] px-3 pb-3 pt-2.5">
                      <p className="shrink-0 text-[10px] font-medium leading-relaxed text-[#9a9991]">
                        La IA genera aquí primero la imagen editada — revísala y mándala tú con el botón Enviar.
                      </p>

                      {imageProposalsSearchOn && (
                        <div className="shrink-0 rounded-xl border border-black/[0.06] bg-[#f7f7f4] p-2.5">
                          <p className="mb-1.5 text-[9px] font-bold uppercase tracking-wider text-[#9a9991]">Buscar imágenes</p>
                          {!serperApiKey ? (
                            <p className="text-[10px] text-gray-400">Falta conectar la API key de Serper en Ajustes → Integraciones para buscar imágenes.</p>
                          ) : (
                            <>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={imageSearchQuery}
                                  onChange={(e) => setImageSearchQuery(e.target.value)}
                                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleSearchImages() } }}
                                  placeholder="Ej. decoración salón boda rosa y dorado"
                                  className="flex-1 rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-[11px] text-[#292925] placeholder:text-gray-350 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={handleSearchImages}
                                  disabled={imageSearchLoading || !imageSearchQuery.trim()}
                                  className="shrink-0 rounded-lg bg-fuchsia-600 px-2.5 py-1.5 text-[10.5px] font-bold text-white transition-colors hover:bg-fuchsia-500 disabled:opacity-50"
                                >
                                  {imageSearchLoading ? <Loader2 size={12} className="animate-spin" /> : 'Buscar'}
                                </button>
                              </div>
                              {imageSearchError && <p className="mt-1.5 text-[10px] font-semibold text-red-600">{imageSearchError}</p>}
                              {imageSearchResults && (
                                imageSearchResults.length === 0 ? (
                                  <p className="mt-1.5 text-[10px] italic text-gray-400">Sin resultados para esa búsqueda.</p>
                                ) : (
                                  <>
                                    <p className="mt-2 text-[9.5px] text-gray-400">Clic para dejarla lista de inmediato, o marca varias con el ✓ y guárdalas todas juntas.</p>
                                    <div className="mt-1 grid grid-cols-3 gap-1.5">
                                      {imageSearchResults.map((r, i) => {
                                        const selected = imageSearchSelectedUrls.has(r.url)
                                        return (
                                          <div key={i} className="relative overflow-hidden rounded-lg border border-black/[0.06]">
                                            <button
                                              type="button"
                                              onClick={() => handlePickSearchedImage(r.url)}
                                              disabled={!!imageSearchPickingUrl || imageSearchSavingSelection}
                                              title={r.titulo || r.fuente}
                                              className="block disabled:opacity-50"
                                            >
                                              <img src={r.url} alt={r.titulo || 'Resultado'} className="h-16 w-full object-cover" />
                                              {imageSearchPickingUrl === r.url && (
                                                <span className="absolute inset-0 flex items-center justify-center bg-black/40">
                                                  <Loader2 size={14} className="animate-spin text-white" />
                                                </span>
                                              )}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={(e) => { e.stopPropagation(); toggleSearchedImageSelected(r.url) }}
                                              disabled={!!imageSearchPickingUrl || imageSearchSavingSelection}
                                              title={selected ? 'Quitar de la selección' : 'Marcar para guardar junto con otras'}
                                              className={`absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full border shadow-sm transition-colors ${selected ? 'border-fuchsia-600 bg-fuchsia-600 text-white' : 'border-white/70 bg-black/30 text-transparent hover:bg-black/50'}`}
                                            >
                                              <Check size={12} />
                                            </button>
                                          </div>
                                        )
                                      })}
                                    </div>
                                    {imageSearchSelectedUrls.size > 0 && (
                                      <button
                                        type="button"
                                        onClick={handleSaveSelectedSearchedImages}
                                        disabled={imageSearchSavingSelection}
                                        className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-fuchsia-600 px-3 py-2 text-[11px] font-bold text-white shadow-sm transition-all hover:bg-fuchsia-500 disabled:opacity-50"
                                      >
                                        {imageSearchSavingSelection ? <Loader2 size={13} className="animate-spin" /> : null}
                                        Guardar {imageSearchSelectedUrls.size} como borrador
                                      </button>
                                    )}
                                  </>
                                )
                              )}
                            </>
                          )}
                        </div>
                      )}

                      <div className="shrink-0 rounded-xl border border-black/[0.06] bg-[#f7f7f4] p-2.5">
                        <p className="mb-1.5 text-[9px] font-bold uppercase tracking-wider text-[#9a9991]">Generar con IA</p>
                        <textarea
                          value={imageGenerateDescription}
                          onChange={(e) => setImageGenerateDescription(e.target.value)}
                          placeholder="Describe la imagen a generar — ej. arco de globos negro, dorado y terracota con letrero de neón para fiesta años 90"
                          rows={2}
                          className="w-full resize-none rounded-lg border border-black/[0.08] bg-white px-2.5 py-1.5 text-[11px] text-[#292925] placeholder:text-gray-350 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleGenerateImageFromDescription}
                          disabled={imageGenerating || !imageGenerateDescription.trim()}
                          className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-fuchsia-600 px-2.5 py-1.5 text-[10.5px] font-bold text-white transition-colors hover:bg-fuchsia-500 disabled:opacity-50"
                        >
                          {imageGenerating ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                          {imageGenerating ? 'Generando…' : 'Generar imagen'}
                        </button>
                        {imageGenerateError && <p className="mt-1.5 text-[10px] font-semibold text-red-600">{imageGenerateError}</p>}
                      </div>

                      {imageProposalDraftLoading && imageProposalDrafts.length === 0 ? (
                        <div className="flex flex-1 items-center justify-center">
                          <Loader2 size={16} className="animate-spin text-gray-300" />
                        </div>
                      ) : imageProposalDrafts.length === 0 ? (
                        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-black/10 bg-[#f7f7f4] p-5 text-center">
                          <Sparkles size={18} className="text-gray-300" />
                          <p className="text-[10px] font-medium text-gray-400 max-w-[200px]">
                            Sin propuesta visual pendiente en esta conversación. Usa el botón "Propuesta visual" sobre una foto del chat{imageProposalsSearchOn && serperApiKey ? ', o busca imágenes arriba,' : ''} para generar una.
                          </p>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-3">
                          {imageProposalDraftError && (
                            <p className="shrink-0 text-[10px] font-semibold text-red-600">{imageProposalDraftError}</p>
                          )}
                          {imageProposalDrafts.map(draft => (
                            <div key={draft.id} className="shrink-0 space-y-2.5 rounded-xl border border-black/[0.06] bg-[#fdfdfc] p-2.5">
                              {draft.image_url && (
                                <button
                                  type="button"
                                  onClick={() => setZoomedImageUrl(draft.image_url)}
                                  className="block w-full overflow-hidden rounded-xl border border-black/[0.06]"
                                >
                                  <img src={draft.image_url} alt="Propuesta visual generada" className="max-h-64 w-full object-cover" />
                                </button>
                              )}

                              {draft.source_image_url && (
                                <div>
                                  <p className="text-[9px] font-bold uppercase tracking-wider text-[#9a9991] mb-1">Foto original</p>
                                  <button
                                    type="button"
                                    onClick={() => setZoomedImageUrl(draft.source_image_url)}
                                    className="block overflow-hidden rounded-xl border border-black/[0.06]"
                                  >
                                    <img src={draft.source_image_url} alt="Foto original" className="max-h-28 w-full object-cover" />
                                  </button>
                                </div>
                              )}

                              {String(draft.instructions || '').trim() && (
                                <div className="rounded-xl border border-fuchsia-100 bg-fuchsia-50/40 p-3">
                                  <p className="text-[9px] font-bold uppercase tracking-wider text-fuchsia-700">Indicación usada</p>
                                  <p className="mt-1 select-text whitespace-pre-wrap text-[11px] leading-snug text-[#34342f]">{draft.instructions}</p>
                                </div>
                              )}

                              {draft.status === 'sent' ? (
                                <div className="flex items-center justify-center gap-1.5 rounded-xl border border-green-200 bg-green-50 px-3 py-2.5 text-[11px] font-bold text-green-700">
                                  <Check size={13} />
                                  Propuesta ya enviada al cliente
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleSendImageProposalDraft(draft.id)}
                                  disabled={!!imageProposalSendingId}
                                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-fuchsia-600 px-3 py-2.5 text-[11px] font-bold text-white shadow-sm transition-all hover:bg-fuchsia-500 disabled:opacity-50"
                                >
                                  {imageProposalSendingId === draft.id ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                                  Enviar al cliente
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    )}
                  </div>

                  <div className={`rounded-xl border border-black/[0.06] bg-white overflow-hidden ${toolsOpenSection === 'pdfProposal' ? 'flex flex-1 min-h-0 flex-col' : 'shrink-0'}`}>
                    <button
                      type="button"
                      onClick={() => { if (toolsOpenSection === 'pdfProposal') { setToolsOpenSection(null) } else { openPdfProposalMenu() } }}
                      className="flex w-full shrink-0 items-center gap-1.5 px-3 py-2.5 text-left"
                    >
                      <FileText size={12} className="shrink-0 text-indigo-500" />
                      <span className="flex-1 text-[10.5px] font-bold uppercase tracking-wider text-[#292925]">Cotización PDF</span>
                      {activeConv && pendingPdfProposalConvIds.has(activeConv.id) && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-indigo-500 shadow-sm" title="Cotización PDF pendiente de revisar" />
                      )}
                      <ChevronDown size={14} className={`shrink-0 text-gray-350 transition-transform ${toolsOpenSection === 'pdfProposal' ? 'rotate-180' : ''}`} />
                    </button>
                    {toolsOpenSection === 'pdfProposal' && (
                    <div className="flex flex-1 min-h-0 flex-col gap-2 overflow-y-auto border-t border-black/[0.06] px-3 pb-3 pt-2.5">
                      <p className="shrink-0 text-[10px] font-medium leading-relaxed text-[#9a9991]">
                        Genera y manda la Propuesta PDF de {contactDisplayName(activeContact)} — lo que ya se conocía del contacto viene prellenado.
                      </p>

                      {pdfProposalFields.length > 0 && (
                    <button
                      type="button"
                      onClick={handleGenerateProposalWithAI}
                      disabled={pdfProposalGenerating}
                      className="mb-2.5 flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-[11px] font-semibold text-white shadow-sm transition-[background-color,transform] duration-150 hover:bg-indigo-700 active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      <Sparkles size={13} className={pdfProposalGenerating ? 'animate-pulse' : ''} />
                      {pdfProposalGenerating ? 'Generando con IA…' : 'Generar cotización con IA'}
                    </button>
                  )}

                  {pdfProposalFields.length === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-black/10 bg-[#f7f7f4] p-5 text-center">
                      <FileText size={18} className="text-gray-300" />
                      <p className="text-[10px] font-medium text-gray-400 max-w-[180px]">
                        La Propuesta PDF no está configurada todavía. Actívala en Herramientas → Propuesta PDF.
                      </p>
                    </div>
                  ) : (
                    <div className="flex-1 min-h-0 space-y-2.5 overflow-y-auto rounded-xl border border-black/[0.06] bg-[#f7f7f4] p-3">
                      <div className="space-y-1">
                        <label className="text-[9px] uppercase font-bold text-gray-500">Fecha de la cotización</label>
                        <input
                          type="date"
                          value={pdfProposalDate}
                          onChange={(e) => setPdfProposalDate(e.target.value || todayLocalDateInput())}
                          className="w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[9px] uppercase font-bold text-gray-500">Dirigida a (persona o empresa)</label>
                        <input
                          type="text"
                          value={pdfProposalRecipient}
                          onChange={(e) => setPdfProposalRecipient(e.target.value)}
                          placeholder="Ej. VOLTRAN S.A. DE C.V."
                          className="w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none"
                        />
                      </div>

                      {pdfProposalFields.map(field => (
                        <div key={field.key} className="space-y-1">
                          <label className="text-[9px] uppercase font-bold text-gray-500">{field.label}</label>
                          <input
                            type="text"
                            value={pdfProposalValues[field.key] || ''}
                            onChange={(e) => setPdfProposalValues(prev => ({ ...prev, [field.key]: e.target.value }))}
                            className="w-full bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none"
                          />
                        </div>
                      ))}

                      <div className="pt-1.5 border-t border-gray-200 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[9px] uppercase font-bold text-gray-500">Elementos de la cotización (opcional)</label>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <button
                              type="button"
                              onClick={handleAddIva}
                              disabled={resolvedPdfProposalItems.filter(it => it.description !== IVA_ITEM_LABEL).length === 0}
                              className="flex items-center gap-1 text-[9.5px] font-bold text-indigo-600 hover:text-indigo-700 disabled:opacity-40 disabled:hover:text-indigo-600"
                            >
                              + IVA (16%)
                            </button>
                            <button
                              type="button"
                              onClick={addPdfProposalItem}
                              className="flex items-center gap-1 text-[9.5px] font-bold text-indigo-600 hover:text-indigo-700"
                            >
                              <Plus size={11} /> Agregar
                            </button>
                          </div>
                        </div>
                        {pdfProposalItems.length === 0 && (
                          <p className="text-[9.5px] text-gray-400 italic">Sin elementos — agrega uno para incluir una tabla de precios en el PDF.</p>
                        )}
                        {pdfProposalItems.map(item => (

                          <div key={item.id} className="space-y-1.5 rounded-lg border border-gray-200 bg-gray-50/60 p-1.5">
                            <input
                              type="text"
                              value={item.option || ''}
                              onChange={(e) => updatePdfProposalItem(item.id, { option: e.target.value })}
                              placeholder="Opción (solo si son paquetes alternativos, ej. Opción 1 — DJ Plata)"
                              title="Si el cliente pidió varios paquetes para elegir, pon aquí a qué opción pertenece: cada opción lleva su propio total y no se suman. Déjalo vacío en conceptos comunes (ej. transportación)."
                              className="w-full bg-white border border-gray-200 rounded-lg px-2 py-1 text-[10px] focus:outline-none"
                            />
                            <textarea
                              value={item.description}
                              onChange={(e) => updatePdfProposalItem(item.id, { description: e.target.value })}
                              placeholder="Descripción (ej. Paquete Premium)"
                              rows={Math.min(4, Math.max(1, Math.ceil((item.description || '').length / 38)))}
                              className="w-full resize-none bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] leading-snug focus:outline-none"
                            />
                            <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={item.quantity || ''}
                              onChange={(e) => updatePdfProposalItem(item.id, { quantity: e.target.value })}
                              placeholder="Cant."
                              title="Cantidad (opcional)"
                              className="w-12 shrink-0 bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none"
                            />
                            <input
                              type="text"
                              value={item.unitPrice || ''}
                              onChange={(e) => updatePdfProposalItem(item.id, { unitPrice: e.target.value })}
                              placeholder="P. unit."
                              title="Precio unitario (opcional)"
                              className="w-16 shrink-0 bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none"
                            />
                            <input
                              type="number"
                              min={0}
                              value={item.amount}
                              onChange={(e) => updatePdfProposalItem(item.id, { amount: e.target.value })}
                              placeholder={(() => { const a = !String(item.amount || '').trim() ? proposalLineAmount(item) : null; return a !== null ? `= ${a.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'Total' })()}
                              title="Total del renglón. Si lo dejas vacío, se calcula cantidad × precio unitario."
                              className="min-w-0 flex-1 bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => removePdfProposalItem(item.id)}
                              className="shrink-0 text-gray-300 hover:text-red-500 p-1"
                            >
                              <Trash size={13} />
                            </button>
                            </div>
                          </div>
                        ))}
                        {resolvedPdfProposalItems.length > 0 && (pdfProposalSummary.options.length >= 2
                          ? pdfProposalSummary.options.map(opt => (
                            <p key={opt.option} className="text-right text-[10.5px] font-bold text-gray-700">
                              Total {opt.option}: ${opt.total.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </p>
                          ))
                          : (
                            <p className="text-right text-[10.5px] font-bold text-gray-700">
                              Total: ${pdfProposalItemsTotal.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </p>
                          ))}
                      </div>

                      {pdfProposalError && <p className="text-[9.5px] font-semibold text-red-600">{pdfProposalError}</p>}
                      {pdfProposalEmailSent && <p className="text-[9.5px] font-semibold text-emerald-600">{pdfProposalEmailSent}</p>}
                      <div className="flex items-center justify-between">
                        <button
                          type="button"
                          onClick={handleSavePdfProposalDraft}
                          className="flex items-center gap-1 text-[9.5px] font-bold text-gray-500 hover:text-gray-700"
                        >
                          <Save size={11} />
                          {pdfProposalDraftSaved ? 'Borrador guardado ✓' : 'Guardar borrador'}
                        </button>
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={handlePreviewPdfProposal}
                          disabled={pdfProposalPreviewing}
                          className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-white border border-gray-300 hover:bg-gray-50 disabled:opacity-40 text-gray-700 font-bold text-[11px] rounded-lg transition-colors"
                        >
                          {pdfProposalPreviewing && <Loader2 size={12} className="animate-spin" />}
                          {pdfProposalPreviewing ? 'Generando...' : 'Previsualizar'}
                        </button>
                        <button
                          onClick={handleSendPdfProposal}
                          disabled={pdfProposalSending || (Object.values(pdfProposalValues).every(v => !v.trim()) && resolvedPdfProposalItems.length === 0)}
                          className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-[#FFD400] hover:bg-[#E2B20F] disabled:opacity-40 text-black font-bold text-[11px] rounded-lg transition-colors"
                        >
                          {pdfProposalSending && <Loader2 size={12} className="animate-spin" />}
                          {pdfProposalSending ? 'Generando...' : 'Generar y enviar PDF'}
                        </button>
                      </div>
                      <button
                        onClick={handleEmailPdfProposal}
                        disabled={pdfProposalEmailing || !pdfProposalEmailTo}
                        title={pdfProposalEmailTo
                          ? `Manda la misma propuesta al correo ${pdfProposalEmailTo}`
                          : 'Captura arriba el correo del cliente para poder mandársela por correo.'}
                        className="w-full flex items-center justify-center gap-1.5 py-2 bg-white border border-gray-300 hover:bg-gray-50 disabled:opacity-40 text-gray-700 font-bold text-[11px] rounded-lg transition-colors"
                      >
                        {pdfProposalEmailing ? <Loader2 size={12} className="animate-spin" /> : <Mail size={12} />}
                        {pdfProposalEmailing
                          ? 'Enviando correo...'
                          : pdfProposalEmailTo ? `Enviar por correo a ${pdfProposalEmailTo}` : 'Enviar por correo'}
                      </button>
                    </div>
                  )}
                    </div>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="text-center text-gray-400 italic text-xs py-12 select-none">
              No hay contacto seleccionado.
            </div>
          )}
        </div>

        {showAddCuf && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]">
            <div className="relative w-full max-w-md select-none rounded-2xl border border-black/10 bg-white p-7 text-gray-800 shadow-[0_24px_70px_rgba(0,0,0,0.24)]">
              <h3 className="text-sm font-bold text-gray-900 mb-2">Crear Campo Personalizado (CUF)</h3>
              <p className="text-gray-400 text-[11px] mb-6 leading-relaxed">
                Define un nuevo campo personalizado para almacenar datos específicos del contacto durante la conversación.
              </p>
              <div className="space-y-4">
                <div>
                  <label className="text-[9px] font-bold text-gray-400 mb-1.5 block uppercase tracking-wider">Nombre del Campo</label>
                  <input
                    type="text"
                    value={newCufKey}
                    onChange={(e) => setNewCufKey(e.target.value)}
                    placeholder="Ej: respuesta_chatgpt, ciudad_lead"
                    className="w-full rounded-xl border border-black/10 bg-white px-4 py-2.5 font-mono text-xs text-gray-800 outline-none transition-[border-color,box-shadow] duration-150 focus:border-[#c3a200] focus:shadow-[0_0_0_3px_rgba(255,212,0,0.13)]"
                  />
                </div>
                <div>
                  <label className="text-[9px] font-bold text-gray-400 mb-1.5 block uppercase tracking-wider">Valor Inicial</label>
                  <input
                    type="text"
                    value={newCufVal}
                    onChange={(e) => setNewCufVal(e.target.value)}
                    placeholder="Escribe el valor inicial..."
                    className="w-full rounded-xl border border-black/10 bg-white px-4 py-2.5 text-xs text-gray-800 outline-none transition-[border-color,box-shadow] duration-150 focus:border-[#c3a200] focus:shadow-[0_0_0_3px_rgba(255,212,0,0.13)]"
                  />
                </div>
                <div className="flex gap-3 justify-end pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAddCuf(false)}
                    className="bg-gray-50 border border-gray-200 hover:bg-gray-100 px-4 py-2 rounded-xl text-xs font-semibold text-gray-700 transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleAddCuf}
                    className="rounded-xl bg-[#FFD400] px-5 py-2 text-xs font-bold text-[#1f1f1a] shadow-sm transition-[background-color,transform] duration-150 hover:bg-[#ebc400] active:scale-[0.97]"
                  >
                    Crear Campo
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {zoomedImageUrl && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4 cursor-zoom-out"
            onClick={() => setZoomedImageUrl(null)}
          >
            <button
              type="button"
              onClick={() => setZoomedImageUrl(null)}
              className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
              title="Cerrar"
            >
              <X size={18} />
            </button>
            <img
              src={zoomedImageUrl}
              alt="Imagen ampliada"
              onClick={(e) => e.stopPropagation()}
              className="max-h-[92vh] max-w-[92vw] rounded-lg object-contain shadow-2xl cursor-default"
            />
          </div>
        )}

        {showNewContactModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]">
            <div className="relative w-full max-w-md select-none rounded-2xl border border-black/10 bg-white p-7 text-gray-800 shadow-[0_24px_70px_rgba(0,0,0,0.24)]">
              <h3 className="text-sm font-bold text-gray-900 mb-2">Nuevo Contacto</h3>
              <p className="text-gray-400 text-[11px] mb-4 leading-relaxed">
                {newContactChannel === 'whatsapp'
                  ? 'Crea el contacto y abre una conversación de WhatsApp para enviarle una plantilla.'
                  : 'Crea el contacto y abre una conversación de Email — escribe el primer correo directamente en el Inbox.'}
              </p>
              <div className="mb-5 flex gap-1.5 rounded-xl border border-gray-150 bg-gray-50 p-1">
                <button
                  type="button"
                  onClick={() => { setNewContactChannel('whatsapp'); setNewContactError('') }}
                  className={`flex-1 rounded-lg py-2 text-[11px] font-bold transition-colors ${newContactChannel === 'whatsapp' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                >
                  WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => { setNewContactChannel('email'); setNewContactError('') }}
                  className={`flex-1 rounded-lg py-2 text-[11px] font-bold transition-colors ${newContactChannel === 'email' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                >
                  Email
                </button>
              </div>
              <form onSubmit={handleCreateNewContact} className="space-y-4">
                <div>
                  <label className="text-[9px] font-bold text-gray-400 mb-1.5 block uppercase tracking-wider">Nombre</label>
                  <input
                    type="text"
                    required
                    value={newContactName}
                    onChange={(e) => setNewContactName(e.target.value)}
                    placeholder="Ej: Juan Pérez"
                    className="w-full rounded-xl border border-black/10 bg-white px-4 py-2.5 text-xs text-gray-800 outline-none transition-[border-color,box-shadow] duration-150 focus:border-[#c3a200] focus:shadow-[0_0_0_3px_rgba(255,212,0,0.13)]"
                  />
                </div>
                {newContactChannel === 'whatsapp' ? (
                  <>
                    <div>
                      <label className="text-[9px] font-bold text-gray-400 mb-1.5 block uppercase tracking-wider">¿Es cliente o proveedor?</label>
                      <div className="flex gap-1.5 rounded-xl border border-gray-150 bg-gray-50 p-1">
                        <button
                          type="button"
                          onClick={() => setNewContactType('cliente')}
                          className={`flex-1 rounded-lg py-2 text-[11px] font-bold transition-colors ${newContactType === 'cliente' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                        >
                          Cliente
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewContactType('proveedor')}
                          className={`flex-1 rounded-lg py-2 text-[11px] font-bold transition-colors ${newContactType === 'proveedor' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                        >
                          Proveedor o empleado
                        </button>
                      </div>
                      {newContactType === 'proveedor' && (
                        <label className="mt-2.5 flex cursor-pointer items-start gap-2 text-[11px] leading-snug text-gray-600">
                          <input
                            type="checkbox"
                            checked={newContactBotEnabled}
                            onChange={(e) => setNewContactBotEnabled(e.target.checked)}
                            className="mt-0.5 accent-[#c3a200]"
                          />
                          <span>Que el bot le conteste. Si lo dejas apagado, solo le contestan ustedes. Queda en la pestaña Asistente.</span>
                        </label>
                      )}
                    </div>
                    <div>
                      <label className="text-[9px] font-bold text-gray-400 mb-1.5 block uppercase tracking-wider">Teléfono (WhatsApp)</label>
                      <input
                        type="text"
                        required
                        value={newContactPhone}
                        onChange={(e) => { setNewContactPhone(e.target.value); setNewContactError('') }}
                        placeholder="Ej: +52 1 55 1234 5678"
                        className="w-full rounded-xl border border-black/10 bg-white px-4 py-2.5 text-xs text-gray-800 outline-none transition-[border-color,box-shadow] duration-150 focus:border-[#c3a200] focus:shadow-[0_0_0_3px_rgba(255,212,0,0.13)]"
                      />
                    </div>
                    <div>
                      <label className="text-[9px] font-bold text-gray-400 mb-1.5 block uppercase tracking-wider">Correo Electrónico (opcional)</label>
                      <input
                        type="email"
                        value={newContactEmail}
                        onChange={(e) => setNewContactEmail(e.target.value)}
                        placeholder="Ej: juan@correo.com"
                        className="w-full rounded-xl border border-black/10 bg-white px-4 py-2.5 text-xs text-gray-800 outline-none transition-[border-color,box-shadow] duration-150 focus:border-[#c3a200] focus:shadow-[0_0_0_3px_rgba(255,212,0,0.13)]"
                      />
                    </div>
                  </>
                ) : (
                  <div>
                    <label className="text-[9px] font-bold text-gray-400 mb-1.5 block uppercase tracking-wider">Correo Electrónico</label>
                    <input
                      type="email"
                      required
                      value={newContactEmail}
                      onChange={(e) => { setNewContactEmail(e.target.value); setNewContactError('') }}
                      placeholder="Ej: juan@correo.com"
                      className="w-full rounded-xl border border-black/10 bg-white px-4 py-2.5 text-xs text-gray-800 outline-none transition-[border-color,box-shadow] duration-150 focus:border-[#c3a200] focus:shadow-[0_0_0_3px_rgba(255,212,0,0.13)]"
                    />
                  </div>
                )}
                {newContactError && (
                  <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[10px] font-semibold leading-relaxed text-red-600">
                    {newContactError}
                  </p>
                )}
                <div className="flex gap-3 justify-end pt-2">
                  <button
                    type="button"
                    onClick={() => { setShowNewContactModal(false); setNewContactError('') }}
                    className="bg-gray-50 border border-gray-200 hover:bg-gray-100 px-4 py-2 rounded-xl text-xs font-semibold text-gray-700 transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={creatingContact || !newContactName.trim() || (newContactChannel === 'whatsapp' ? !newContactPhone.trim() : !newContactEmail.trim())}
                    className="rounded-xl bg-[#FFD400] px-5 py-2 text-xs font-bold text-[#1f1f1a] shadow-sm transition-[background-color,transform] duration-150 hover:bg-[#ebc400] active:scale-[0.97] disabled:opacity-50"
                  >
                    {creatingContact ? 'Creando…' : 'Crear Contacto'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {showBotHandoffConfirm && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-[2px] z-[9999] flex items-center justify-center p-4">
            <div className="w-[380px] overflow-hidden rounded-2xl border border-black/10 bg-white text-center font-sans shadow-[0_24px_70px_rgba(0,0,0,0.24)]">
              <div className="px-6 py-6 space-y-2">
                <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-[#fff7c7]">
                  <Bot size={22} className="text-[#8a7200]" />
                </div>
                <h3 className="text-sm font-bold text-gray-800">Transferir conversación al bot</h3>
                <p className="text-xs text-gray-500 leading-relaxed">
                  ¿Quieres que el bot analice toda la conversación que tuvo el agente humano para entender el contexto y darle seguimiento?
                </p>
              </div>
              <div className="flex flex-col gap-2 px-6 pb-6">
                {canHandoffAnalyze && <button
                  onClick={() => confirmBotHandoff(true)}
                  disabled={analyzingHandoff}
                  className="w-full py-2.5 bg-[#FFD400] hover:bg-[#E2B20F] disabled:opacity-50 text-black font-bold text-xs rounded-xl shadow transition-colors"
                >
                  {analyzingHandoff ? 'Analizando conversación…' : 'Sí, analizar y transferir'}
                </button>}
                {canHandoffOnly && <button
                  onClick={() => confirmBotHandoff(false)}
                  disabled={analyzingHandoff || triggeringBotResponse}
                  className="w-full py-2.5 border border-gray-200 hover:bg-gray-50 disabled:opacity-50 text-gray-700 font-semibold text-xs rounded-xl transition-colors"
                >
                  No, solo transferir
                </button>}
                {canHandoffRespond && <button
                  onClick={handleAnalyzeAndRespond}
                  disabled={analyzingHandoff || triggeringBotResponse}
                  className="w-full py-2.5 border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 text-indigo-700 font-semibold text-xs rounded-xl transition-colors"
                >
                  {triggeringBotResponse ? 'Contestando…' : 'Analizar y contestar el último mensaje'}
                </button>}
                <button
                  onClick={() => setShowBotHandoffConfirm(false)}
                  disabled={analyzingHandoff || triggeringBotResponse}
                  className="w-full py-1.5 text-gray-400 hover:text-gray-600 disabled:opacity-50 text-[11px] font-medium transition-colors"
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        )}

      </main>
    </div>
  )
}
