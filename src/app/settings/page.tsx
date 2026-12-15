'use client'

import { renameAdminInSettings, removeAdminFromSettings } from '@/lib/adminRename'
import { useEffect, useState, useRef } from 'react'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore } from '@/lib/store'
import { supabase } from '@/lib/supabase'
import { VAPID_PUBLIC_KEY } from '@/lib/pushConfig'
import { isSuperAdminEmail } from '@/lib/authConfig'
import { hasInboxPermission } from '@/lib/adminPermissions'
import { normalizePrestashopFieldsConfig } from '@/lib/prestashop'
import { WhatsAppIcon } from '@/components/ChannelIcons'
import { PlanLocked } from '@/components/PlanGate'
import { usePlanAccess } from '@/lib/usePlanAccess'
import WhatsAppNumberStatus from '@/components/WhatsAppNumberStatus'
import WhatsAppGroupsPanel from '@/components/WhatsAppGroupsPanel'
import LicenciaCard, { LicenciaInfo } from '@/components/LicenciaCard'
import {
  Settings,
  Save,
  Shield,
  Key,
  Eye,
  HelpCircle,
  Code,
  Palette,
  MessageSquare,
  Database,
  Trash2,
  Plus,
  Globe,
  Clock,
  Smartphone,
  Activity,
  Users,
  Sparkles,
  Link,
  Lock,
  Bot as BotIcon,
  Facebook,
  Instagram,
  Send,
  Phone,
  X,
  Calendar,
  FileSpreadsheet,
  CreditCard,
  Store,
  Truck,
  Github,
  Cpu,
  MoreVertical,
  FileText,
  Loader2,
  Search,
  Mail,
  Bell
} from 'lucide-react'

function ToggleRow({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (val: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`flex items-start gap-3 py-2 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <span className="relative inline-flex items-center shrink-0 mt-0.5">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="sr-only peer"
        />
        <div className="w-9 h-5 bg-gray-200 rounded-full peer peer-focus:ring-0 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#FFD400]"></div>
      </span>
      <span className="text-xs text-gray-700 leading-snug">{label}</span>
    </label>
  )
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i)
  return outputArray
}

async function enableBrowserPushNotifications(botId: string, adminId: string): Promise<void> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Este navegador no soporta notificaciones push.')
  }
  if (!VAPID_PUBLIC_KEY) {
    throw new Error('Las notificaciones del navegador no están configuradas en esta instalación (falta NEXT_PUBLIC_VAPID_PUBLIC_KEY).')
  }
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    throw new Error('Permiso de notificaciones denegado. Actívalo en la configuración del navegador.')
  }
  const registration = await navigator.serviceWorker.register('/sw.js')
  await navigator.serviceWorker.ready
  const desiredKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
  let subscription = await registration.pushManager.getSubscription()
  if (subscription) {

    const existingKeyBuffer = subscription.options?.applicationServerKey
    const existingKey = existingKeyBuffer ? new Uint8Array(existingKeyBuffer) : null
    const keyMatches = !!existingKey && existingKey.length === desiredKey.length && existingKey.every((b, i) => b === desiredKey[i])
    if (!keyMatches) {
      await subscription.unsubscribe()
      subscription = null
    }
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: desiredKey as BufferSource
    })
  }
  const res = await fetch('/api/notifications/push-subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ botId, adminId, subscription: subscription.toJSON() })
  })
  if (!res.ok) throw new Error('No se pudo guardar la suscripción en el servidor.')
}

const TIMEZONES = [
  { value: 'Etc/GMT+12 (GMT-12:00)', label: 'Etc/GMT+12 (GMT-12:00)' },
  { value: 'Pacific/Midway (GMT-11:00)', label: 'Pacific/Midway (GMT-11:00)' },
  { value: 'Pacific/Honolulu (GMT-10:00)', label: 'Pacific/Honolulu (GMT-10:00)' },
  { value: 'America/Anchorage (GMT-09:00)', label: 'America/Anchorage (GMT-09:00)' },
  { value: 'America/Los_Angeles (GMT-08:00)', label: 'America/Los_Angeles (GMT-08:00)' },
  { value: 'America/Denver (GMT-07:00)', label: 'America/Denver (GMT-07:00)' },
  { value: 'America/Mexico_City (GMT-06:00)', label: 'America/Mexico_City (GMT-06:00)' },
  { value: 'America/Bogota (GMT-05:00)', label: 'America/Bogota (GMT-05:00)' },
  { value: 'America/New_York (GMT-05:00)', label: 'America/New_York (GMT-05:00)' },
  { value: 'America/Caracas (GMT-04:00)', label: 'America/Caracas (GMT-04:00)' },
  { value: 'America/Santiago (GMT-04:00)', label: 'America/Santiago (GMT-04:00)' },
  { value: 'America/Halifax (GMT-04:00)', label: 'America/Halifax (GMT-04:00)' },
  { value: 'America/St_Johns (GMT-03:30)', label: 'America/St_Johns (GMT-03:30)' },
  { value: 'America/Argentina/Buenos_Aires (GMT-03:00)', label: 'America/Argentina/Buenos_Aires (GMT-03:00)' },
  { value: 'America/Sao_Paulo (GMT-03:00)', label: 'America/Sao_Paulo (GMT-03:00)' },
  { value: 'America/Noronha (GMT-02:00)', label: 'America/Noronha (GMT-02:00)' },
  { value: 'Atlantic/Azores (GMT-01:00)', label: 'Atlantic/Azores (GMT-01:00)' },
  { value: 'Europe/London (GMT+00:00)', label: 'Europe/London (GMT+00:00)' },
  { value: 'Africa/Abidjan (GMT+00:00)', label: 'Africa/Abidjan (GMT+00:00)' },
  { value: 'Europe/Madrid (GMT+01:00)', label: 'Europe/Madrid (GMT+01:00)' },
  { value: 'Europe/Paris (GMT+01:00)', label: 'Europe/Paris (GMT+01:00)' },
  { value: 'Europe/Berlin (GMT+01:00)', label: 'Europe/Berlin (GMT+01:00)' },
  { value: 'Africa/Lagos (GMT+01:00)', label: 'Africa/Lagos (GMT+01:00)' },
  { value: 'Europe/Athens (GMT+02:00)', label: 'Europe/Athens (GMT+02:00)' },
  { value: 'Africa/Cairo (GMT+02:00)', label: 'Africa/Cairo (GMT+02:00)' },
  { value: 'Africa/Johannesburg (GMT+02:00)', label: 'Africa/Johannesburg (GMT+02:00)' },
  { value: 'Europe/Moscow (GMT+03:00)', label: 'Europe/Moscow (GMT+03:00)' },
  { value: 'Asia/Riyadh (GMT+03:00)', label: 'Asia/Riyadh (GMT+03:00)' },
  { value: 'Africa/Nairobi (GMT+03:00)', label: 'Africa/Nairobi (GMT+03:00)' },
  { value: 'Asia/Tehran (GMT+03:30)', label: 'Asia/Tehran (GMT+03:30)' },
  { value: 'Asia/Dubai (GMT+04:00)', label: 'Asia/Dubai (GMT+04:00)' },
  { value: 'Asia/Kabul (GMT+04:30)', label: 'Asia/Kabul (GMT+04:30)' },
  { value: 'Asia/Karachi (GMT+05:00)', label: 'Asia/Karachi (GMT+05:00)' },
  { value: 'Asia/Kolkata (GMT+05:30)', label: 'Asia/Kolkata (GMT+05:30)' },
  { value: 'Asia/Kathmandu (GMT+05:45)', label: 'Asia/Kathmandu (GMT+05:45)' },
  { value: 'Asia/Dhaka (GMT+06:00)', label: 'Asia/Dhaka (GMT+06:00)' },
  { value: 'Asia/Yangon (GMT+06:30)', label: 'Asia/Yangon (GMT+06:30)' },
  { value: 'Asia/Bangkok (GMT+07:00)', label: 'Asia/Bangkok (GMT+07:00)' },
  { value: 'Asia/Jakarta (GMT+07:00)', label: 'Asia/Jakarta (GMT+07:00)' },
  { value: 'Asia/Singapore (GMT+08:00)', label: 'Asia/Singapore (GMT+08:00)' },
  { value: 'Asia/Shanghai (GMT+08:00)', label: 'Asia/Shanghai (GMT+08:00)' },
  { value: 'Asia/Tokyo (GMT+09:00)', label: 'Asia/Tokyo (GMT+09:00)' },
  { value: 'Asia/Seoul (GMT+09:00)', label: 'Asia/Seoul (GMT+09:00)' },
  { value: 'Australia/Adelaide (GMT+09:30)', label: 'Australia/Adelaide (GMT+09:30)' },
  { value: 'Australia/Sydney (GMT+10:00)', label: 'Australia/Sydney (GMT+10:00)' },
  { value: 'Asia/Vladivostok (GMT+10:00)', label: 'Asia/Vladivostok (GMT+10:00)' },
  { value: 'Pacific/Guadalcanal (GMT+11:00)', label: 'Pacific/Guadalcanal (GMT+11:00)' },
  { value: 'Pacific/Auckland (GMT+12:00)', label: 'Pacific/Auckland (GMT+12:00)' },
  { value: 'Pacific/Fiji (GMT+12:00)', label: 'Pacific/Fiji (GMT+12:00)' },
  { value: 'Pacific/Tongatapu (GMT+13:00)', label: 'Pacific/Tongatapu (GMT+13:00)' },
  { value: 'Pacific/Kiritimati (GMT+14:00)', label: 'Pacific/Kiritimati (GMT+14:00)' }
]

export default function SettingsPage() {
  const planAccess = usePlanAccess()
  const { bots, activeBotId, channels, updateBotSettings, initMockData, refreshFromServer, cufs: cufsRaw, addCuf, deleteCuf, flows } = useChatbotStore()

  const cufs = (cufsRaw || []).filter(c => !c.bot_id || c.bot_id === activeBotId)
  const [activeTab, setActiveTab] = useState<'general' | 'canales' | 'integraciones' | 'administradores' | 'cufs' | 'api'>('general')

  const activeBot = bots.find(b => b.id === activeBotId) || bots.find(b => b.status === 'active') || bots[0]
  const activeBotFlows = Object.values(flows || {}).filter(flow => flow.bot_id === activeBot?.id)

  const [fallbackFlow, setFallbackFlow] = useState('')

  const [emailFallbackFlow, setEmailFallbackFlow] = useState('')
  const [responseDelay, setResponseDelay] = useState('Ninguno')

  const [aiRetryEnabled, setAiRetryEnabled] = useState(false)
  const [aiRetryMinutes, setAiRetryMinutes] = useState(5)
  const [country, setCountry] = useState('Mexico')
  const [timeZone, setTimeZone] = useState('America/Mexico_City (GMT-06:00)')
  const [brandColor, setBrandColor] = useState('#14b8a6')
  const [devMode, setDevMode] = useState(false)

  const [newCufKey, setNewCufKey] = useState('')
  const [newCufType, setNewCufType] = useState<'text' | 'number' | 'date' | 'datetime' | 'boolean' | 'long_text' | 'select'>('text')
  const [newCufDesc, setNewCufDesc] = useState('')

  const [chatbotToken, setChatbotToken] = useState('cpt_live_9d28e7c6d5b4a3a2b1c0')
  const [openaiKey, setOpenaiKey] = useState('sk-proj-7a98b7c6d5e4...')
  const [geminiKey, setGeminiKey] = useState('AIzaSyA8b7c6d5e4...')
  const [claudeKey, setClaudeKey] = useState('sk-ant-api03-9d8c7b...')
  const [xaiKey, setXaiKey] = useState('xai-8b7c6d5e4f3g...')
  const [deepseekKey, setDeepseekKey] = useState('ds-7b6c5d4e3f2g...')
  const [fbPixelId, setFbPixelId] = useState('987654321098765')

  const [showKeyOpenAI, setShowKeyOpenAI] = useState(false)
  const [showKeyGemini, setShowKeyGemini] = useState(false)
  const [showKeyClaude, setShowKeyClaude] = useState(false)
  const [showKeyXAI, setShowKeyXAI] = useState(false)
  const [showKeyDeepseek, setShowKeyDeepseek] = useState(false)
  const [showToken, setShowToken] = useState(false)
  const [apiBaseUrl, setApiBaseUrl] = useState('http://localhost:3000/api')

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setApiBaseUrl(`${window.location.origin}/api`)
      setMcpServerUrl(`${window.location.origin}/api/mcp`)
    }
  }, [])

  const [activeChannels, setActiveChannels] = useState<Record<string, boolean>>({
    messenger: true,
    whatsapp: true,
    instagram: true,
    webchat: true,
    sms: false,
    voice: false,
    telegram: false,
    email: false
  })

  const [configuringChannel, setConfiguringChannel] = useState<'whatsapp' | 'messenger' | 'instagram' | null>(null)
  const [showFacebookModal, setShowFacebookModal] = useState(false)
  const [facebookLoginStep, setFacebookLoginStep] = useState<'login' | 'loading' | 'select_page' | 'success' | 'manual_config' | 'manual_whatsapp_config'>('login')
  const [selectedFacebookPage, setSelectedFacebookPage] = useState<string | null>(null)
  const [connectedFacebookPageName, setConnectedFacebookPageName] = useState<string | null>(null)
  const [connectedFacebookPageId, setConnectedFacebookPageId] = useState<string>('')
  const [connectedFacebookPageToken, setConnectedFacebookPageToken] = useState<string>('')
  const [connectedWhatsAppPhoneNumber, setConnectedWhatsAppPhoneNumber] = useState<string | null>(null)
  const [connectedInstagramProfileName, setConnectedInstagramProfileName] = useState<string | null>(null)
  const [instagramConnectionError, setInstagramConnectionError] = useState('')
  const [cacheRefreshing, setCacheRefreshing] = useState(false)
  const [showTemplatesModal, setShowTemplatesModal] = useState(false)
  const [templatesList, setTemplatesList] = useState<any[]>([])
  const [templatesLoading, setTemplatesLoading] = useState(false)
  const [templatesError, setTemplatesError] = useState('')
  const [connectedTelegramBotUsername, setConnectedTelegramBotUsername] = useState<string | null>(null)
  const [showTelegramModal, setShowTelegramModal] = useState(false)
  const [telegramTab, setTelegramTab] = useState<'new' | 'existing'>('new')
  const [telegramTokenInput, setTelegramTokenInput] = useState('')
  const [telegramConnecting, setTelegramConnecting] = useState(false)
  const [telegramError, setTelegramError] = useState('')
  const [connectedEmailAddress, setConnectedEmailAddress] = useState<string | null>(null)
  const [emailAiRepliesEnabled, setEmailAiRepliesEnabled] = useState(true)
  const [showEmailModal, setShowEmailModal] = useState(false)
  const [emailFormAddress, setEmailFormAddress] = useState('')
  const [emailFormPassword, setEmailFormPassword] = useState('')
  const [emailFormImapHost, setEmailFormImapHost] = useState('')
  const [emailFormImapPort, setEmailFormImapPort] = useState('993')
  const [emailFormSmtpHost, setEmailFormSmtpHost] = useState('')
  const [emailFormSmtpPort, setEmailFormSmtpPort] = useState('587')
  const [emailConnecting, setEmailConnecting] = useState(false)
  const [emailError, setEmailError] = useState('')
  const [connectedVoicePhoneNumber, setConnectedVoicePhoneNumber] = useState<string | null>(null)
  const [showVoiceModal, setShowVoiceModal] = useState(false)
  const [voiceFormAccountSid, setVoiceFormAccountSid] = useState('')
  const [voiceFormAuthToken, setVoiceFormAuthToken] = useState('')
  const [voiceFormPhoneNumber, setVoiceFormPhoneNumber] = useState('')
  const [voiceConnecting, setVoiceConnecting] = useState(false)
  const [voiceError, setVoiceError] = useState('')
  const [isMetaConnected, setIsMetaConnected] = useState(false)
  const [metaCreds, setMetaCreds] = useState({
    appId: '',
    accessToken: '',
    phoneId: '',
    wabaId: '',
    pageId: '',
    instagramId: ''
  })
  const [metaAssetsList, setMetaAssetsList] = useState<any[]>([])
  const [selectedMetaAsset, setSelectedMetaAsset] = useState<any>(null)
  const [metaAppId, setMetaAppId] = useState('')
  const [whatsappMetaAppId, setWhatsappMetaAppId] = useState('')
  const [pageSearchQuery, setPageSearchQuery] = useState('')
  const [useWhatsAppManualConfig, setUseWhatsAppManualConfig] = useState(false)
  const [manualWhatsAppWabaId, setManualWhatsAppWabaId] = useState('')
  const [manualWhatsAppAccessToken, setManualWhatsAppAccessToken] = useState('')
  const [manualWhatsAppPhoneNum, setManualWhatsAppPhoneNum] = useState('')
  const [manualWhatsAppPhoneId, setManualWhatsAppPhoneId] = useState('')

  const [whatsappCoexistenceConfigId, setWhatsappCoexistenceConfigId] = useState('')
  const [coexistenceConnecting, setCoexistenceConnecting] = useState(false)

  const [showAutomationModal, setShowAutomationModal] = useState(false)
  const [selectedAutomationType, setSelectedAutomationType] = useState<'fb_comments' | 'ig_comments' | 'ig_stories' | null>(null)

  const [trackingType, setTrackingType] = useState<'all' | 'specific'>('all')
  const [specificPostId, setSpecificPostId] = useState('Publicación de Lanzamiento')
  const [privateReplyType, setPrivateReplyType] = useState<'text' | 'flow' | 'none'>('text')
  const [privateReplyText, setPrivateReplyText] = useState('')
  const [privateReplyFlowId, setPrivateReplyFlowId] = useState('')
  const [publicReplyType, setPublicReplyType] = useState<'text' | 'flow' | 'none'>('none')
  const [publicReplyText, setPublicReplyText] = useState('')
  const [publicReplyFlowId, setPublicReplyFlowId] = useState('')
  const [replyToType, setReplyToType] = useState<'all' | 'equal' | 'contain'>('all')
  const [replyToKeywords, setReplyToKeywords] = useState('')

  const [showMoreOptions, setShowMoreOptions] = useState(false)
  const [excludeKeywords, setExcludeKeywords] = useState<string[]>([])
  const [newExcludeKeyword, setNewExcludeKeyword] = useState('')
  const [hideCommentsWithKeywords, setHideCommentsWithKeywords] = useState(false)
  const [onlyNewContacts, setOnlyNewContacts] = useState(false)
  const [onlyOncePerUser, setOnlyOncePerUser] = useState(false)
  const [likeComment, setLikeComment] = useState(false)
  const [replyAlreadyCommented, setReplyAlreadyCommented] = useState(true)
  const [noReplyToReplies, setNoReplyToReplies] = useState(true)
  const [trackTags, setTrackTags] = useState(false)
  const [replyDelay, setReplyDelay] = useState('Inmediatamente')

  const handleOpenAutomationModal = (type: 'fb_comments' | 'ig_comments' | 'ig_stories') => {
    setSelectedAutomationType(type)
    const settings = activeBot?.settings || {}
    const prefix = type === 'fb_comments' ? 'fb_' : type === 'ig_comments' ? 'ig_' : 'igs_'

    setTrackingType(settings[prefix + 'trackingType'] || 'all')
    setSpecificPostId(settings[prefix + 'specificPostId'] || 'Publicación de Lanzamiento')
    setPrivateReplyType(settings[prefix + 'privateReplyType'] || 'text')
    setPrivateReplyText(settings[prefix + 'privateReplyText'] || '¡Hola! Te hemos enviado toda la información detallada por mensaje privado. 📩')
    setPrivateReplyFlowId(settings[prefix + 'privateReplyFlowId'] || '')

    setPublicReplyType(settings[prefix + 'publicReplyType'] || 'none')
    setPublicReplyText(settings[prefix + 'publicReplyText'] || '¡Hola! Muchas gracias por tu comentario. Te hemos respondido por mensaje privado.')
    setPublicReplyFlowId(settings[prefix + 'publicReplyFlowId'] || '')

    setReplyToType(settings[prefix + 'replyToType'] || 'all')
    setReplyToKeywords(settings[prefix + 'replyToKeywords'] || 'info')

    setShowMoreOptions(false)
    setExcludeKeywords(settings[prefix + 'excludeKeywords'] || [])
    setNewExcludeKeyword('')
    setHideCommentsWithKeywords(settings[prefix + 'hideCommentsWithKeywords'] || false)
    setOnlyNewContacts(settings[prefix + 'onlyNewContacts'] || false)
    setOnlyOncePerUser(settings[prefix + 'onlyOncePerUser'] || false)
    setLikeComment(settings[prefix + 'likeComment'] || false)
    setReplyAlreadyCommented(settings[prefix + 'replyAlreadyCommented'] !== undefined ? settings[prefix + 'replyAlreadyCommented'] : true)
    setNoReplyToReplies(settings[prefix + 'noReplyToReplies'] !== undefined ? settings[prefix + 'noReplyToReplies'] : true)
    setTrackTags(settings[prefix + 'trackTags'] || false)
    setReplyDelay(settings[prefix + 'replyDelay'] || 'Inmediatamente')

    setShowAutomationModal(true)
  }

  const handleSaveAutomationSettings = () => {
    if (!activeBot) return
    const prefix = selectedAutomationType === 'fb_comments' ? 'fb_' : selectedAutomationType === 'ig_comments' ? 'ig_' : 'igs_'

    const settingsUpdate: any = {
      [prefix + 'trackingType']: trackingType,
      [prefix + 'specificPostId']: specificPostId,
      [prefix + 'privateReplyType']: privateReplyType,
      [prefix + 'privateReplyText']: privateReplyText,
      [prefix + 'privateReplyFlowId']: privateReplyFlowId,
      [prefix + 'publicReplyType']: publicReplyType,
      [prefix + 'publicReplyText']: publicReplyText,
      [prefix + 'publicReplyFlowId']: publicReplyFlowId,
      [prefix + 'replyToType']: replyToType,
      [prefix + 'replyToKeywords']: replyToKeywords,
      [prefix + 'excludeKeywords']: excludeKeywords,
      [prefix + 'hideCommentsWithKeywords']: hideCommentsWithKeywords,
      [prefix + 'onlyNewContacts']: onlyNewContacts,
      [prefix + 'onlyOncePerUser']: onlyOncePerUser,
      [prefix + 'likeComment']: likeComment,
      [prefix + 'replyAlreadyCommented']: replyAlreadyCommented,
      [prefix + 'noReplyToReplies']: noReplyToReplies,
      [prefix + 'trackTags']: trackTags,
      [prefix + 'replyDelay']: replyDelay
    }

    updateBotSettings(activeBot.id, settingsUpdate)
    setShowAutomationModal(false)
  }

  const [googleSheetsId, setGoogleSheetsId] = useState('')
  const [googleSheetsTabName, setGoogleSheetsTabName] = useState('Contactos')
  const [googleSheetsList, setGoogleSheetsList] = useState<{ id: string; name: string; url: string }[]>([])
  const [showAddSheetModal, setShowAddSheetModal] = useState(false)
  const [newSheetName, setNewSheetName] = useState('')
  const [newSheetUrl, setNewSheetUrl] = useState('')
  const [activeSheetMenuId, setActiveSheetMenuId] = useState<string | null>(null)
  const [googleCalendarId, setGoogleCalendarId] = useState('')
  const [paypalClientId, setPaypalClientId] = useState('')
  const [paypalSecret, setPaypalSecret] = useState('')
  const [stripePublishableKey, setStripePublishableKey] = useState('')
  const [stripeSecretKey, setStripeSecretKey] = useState('')

  const [prestashopUrl, setPrestashopUrl] = useState('')
  const [prestashopApiKey, setPrestashopApiKey] = useState('')
  const [prestashopTestStatus, setPrestashopTestStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle')
  const [prestashopTestMessage, setPrestashopTestMessage] = useState('')

  const [prestashopProductFields, setPrestashopProductFields] = useState<Record<string, boolean>>({
    price: true, stock: true, reference: true, description: true,
    manufacturer: false, weight: false, condition: false, availableForOrder: false, link: false, shortenLink: false, bestSellers: false, categories: false
  })

  const [prestashopCustomPrompt, setPrestashopCustomPrompt] = useState('')
  const [prestashopOrderFields, setPrestashopOrderFields] = useState<Record<string, boolean>>({
    status: true, total: true, date: true, items: true,
    payment: false, shipping: false, discount: false, note: false
  })

  const [googleSearchApiKey, setGoogleSearchApiKey] = useState('')
  const [googleSearchTestStatus, setGoogleSearchTestStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle')
  const [googleSearchTestMessage, setGoogleSearchTestMessage] = useState('')

  const [skydropxClientId, setSkydropxClientId] = useState('')
  const [skydropxClientSecret, setSkydropxClientSecret] = useState('')
  const [skydropxTestStatus, setSkydropxTestStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle')
  const [skydropxTestMessage, setSkydropxTestMessage] = useState('')

  const [skydropxOriginPostalCode, setSkydropxOriginPostalCode] = useState('')

  const [skydropxOriginAreaLevel1, setSkydropxOriginAreaLevel1] = useState('')
  const [skydropxOriginAreaLevel2, setSkydropxOriginAreaLevel2] = useState('')
  const [skydropxOriginAreaLevel3, setSkydropxOriginAreaLevel3] = useState('')

  const [skydropxBoxSizes, setSkydropxBoxSizes] = useState<{ id: string; name: string; weightKg: number; heightCm: number; widthCm: number; lengthCm: number }[]>([])
  const [skydropxAiPicksBoxSize, setSkydropxAiPicksBoxSize] = useState(true)

  const [skydropxAvailableCarriers, setSkydropxAvailableCarriers] = useState<string[]>([])
  const [skydropxEnabledCarriers, setSkydropxEnabledCarriers] = useState<string[]>([])
  const [skydropxCarriersStatus, setSkydropxCarriersStatus] = useState<'idle' | 'loading' | 'error'>('idle')
  const [skydropxCarriersError, setSkydropxCarriersError] = useState('')
  const [newBoxName, setNewBoxName] = useState('')
  const [newBoxWeight, setNewBoxWeight] = useState('')
  const [newBoxHeight, setNewBoxHeight] = useState('')
  const [newBoxWidth, setNewBoxWidth] = useState('')
  const [newBoxLength, setNewBoxLength] = useState('')

  const [githubToken, setGithubToken] = useState('')
  const [githubRepo, setGithubRepo] = useState('')
  const [githubBranch, setGithubBranch] = useState('main')

  const [mcpServerUrl, setMcpServerUrl] = useState('http://localhost:3000/api/mcp')

  const [sheetsConnections, setSheetsConnections] = useState<{ id: string; email: string; connected_at: string }[]>([])
  const [sheetsConnectionsLoading, setSheetsConnectionsLoading] = useState(false)
  const [sheetsBanner, setSheetsBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const [showKeyGoogleSheets, setShowKeyGoogleSheets] = useState(false)
  const [showKeyGoogleCalendar, setShowKeyGoogleCalendar] = useState(false)
  const [showKeyPaypal, setShowKeyPaypal] = useState(false)
  const [showKeyStripe, setShowKeyStripe] = useState(false)
  const [showKeyPrestashop, setShowKeyPrestashop] = useState(false)
  const [showKeyGoogleSearch, setShowKeyGoogleSearch] = useState(false)
  const [showKeySkydropx, setShowKeySkydropx] = useState(false)
  const [showKeyGithub, setShowKeyGithub] = useState(false)
  const [showKeyMcp, setShowKeyMcp] = useState(false)

  const fetchSheetsConnections = async () => {
    if (!activeBot) return
    setSheetsConnectionsLoading(true)
    try {
      const res = await fetch(`/api/google-sheets/connections?botId=${activeBot.id}`)
      const data = await res.json()
      setSheetsConnections(data.connections || [])
    } catch {
      // ignore — table shows empty state
    }
    setSheetsConnectionsLoading(false)
  }

  useEffect(() => {
    if (showKeyGoogleSheets && activeBot) fetchSheetsConnections()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showKeyGoogleSheets, activeBot?.id])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const connected = params.get('sheets_connected')
    const error = params.get('sheets_error')
    if (connected) {
      setActiveTab('integraciones')
      setShowKeyGoogleSheets(true)
      setSheetsBanner({ type: 'success', text: 'Cuenta de Google Sheets conectada con éxito.' })
      window.history.replaceState({}, '', '/settings')
    } else if (error) {
      setActiveTab('integraciones')
      setShowKeyGoogleSheets(true)
      setSheetsBanner({ type: 'error', text: decodeURIComponent(error) })
      window.history.replaceState({}, '', '/settings')
    }
  }, [])

  const handleDisconnectSheets = async (id: string) => {
    if (!confirm('¿Desconectar esta cuenta de Google Sheets?')) return
    await fetch(`/api/google-sheets/connections?id=${id}`, { method: 'DELETE' })
    fetchSheetsConnections()
  }

  const fetchMetaAssets = async (userAccessToken: string) => {
    try {
      if (configuringChannel === 'messenger') {
        const res = await fetch(`https://graph.facebook.com/v18.0/me/accounts?access_token=${userAccessToken}`)
        const data = await res.json()
        if (data.data) {
          const pages = data.data.map((page: any) => ({
            id: page.id,
            name: page.name,
            category: page.category || 'Página de Facebook',
            accessToken: page.access_token
          }))
          setMetaAssetsList(pages)
          setFacebookLoginStep('select_page')
        } else {
          throw new Error(data.error?.message || 'Error cargando páginas')
        }
      } else if (configuringChannel === 'whatsapp') {

        const wabaFields = 'id,name,phone_numbers{id,display_phone_number}'

        const fetchBusinessWabas = async (edge: 'owned_whatsapp_business_accounts' | 'client_whatsapp_business_accounts') => {
          const r = await fetch(`https://graph.facebook.com/v21.0/me/businesses?fields=${encodeURIComponent(`name,${edge}{${wabaFields}}`)}&access_token=${encodeURIComponent(userAccessToken)}`)
          const d = await r.json()
          if (!d.data) {
            const err = d.error
            const detail = err ? `${err.message}${err.error_subcode ? ` (subcode ${err.error_subcode})` : ''}${err.code ? ` [code ${err.code}]` : ''}${err.fbtrace_id ? ` [trace ${err.fbtrace_id}]` : ''}` : null
            throw new Error(detail || 'Error cargando cuentas de WhatsApp')
          }
          const numbers: any[] = []
          d.data.forEach((business: any) => {
            const wabas = business[edge]?.data || []
            wabas.forEach((waba: any) => {
              (waba.phone_numbers?.data || []).forEach((num: any) => {
                numbers.push({
                  id: num.id,
                  name: waba.name,
                  details: `${num.display_phone_number} (WABA ID: ${waba.id})`,
                  wabaId: waba.id,
                  phoneId: num.id,
                  accessToken: userAccessToken
                })
              })
            })
          })
          return numbers
        }

        let numbers = await fetchBusinessWabas('owned_whatsapp_business_accounts')
        if (numbers.length === 0) {
          try {
            numbers = await fetchBusinessWabas('client_whatsapp_business_accounts')
          } catch {
            // Si el respaldo también falla, se queda con la lista vacía del intento
            // principal — el mensaje de "sin números" de abajo es más claro que un error
            // de un edge secundario que quizás ni aplique para esta cuenta.
          }
        }
        setMetaAssetsList(numbers)
        setFacebookLoginStep('select_page')
      } else if (configuringChannel === 'instagram') {
        const fields = 'id,name,access_token,picture{url},instagram_business_account{id,username,name,profile_picture_url}'
        const res = await fetch(`https://graph.facebook.com/v25.0/me/accounts?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(userAccessToken)}`)
        const data = await res.json()
        if (data.data) {
          const igAccounts: any[] = []
          data.data.forEach((page: any) => {
            if (page.instagram_business_account) {
              const ig = page.instagram_business_account
              igAccounts.push({
                id: ig.id,
                name: ig.name || (ig.username ? `@${ig.username}` : page.name),
                username: ig.username || '',
                category: `Página vinculada: ${page.name}`,
                profilePicture: ig.profile_picture_url || page.picture?.data?.url || '',
                accessToken: page.access_token,
                pageId: page.id
              })
            }
          })
          setMetaAssetsList(igAccounts)
          if (igAccounts.length === 0) {
            setInstagramConnectionError('No se encontraron cuentas profesionales de Instagram vinculadas a las páginas que administras en Facebook.')
          }
          setFacebookLoginStep('select_page')
        } else {
          throw new Error(data.error?.message || 'Error cargando cuentas de Instagram')
        }
      }
    } catch (err: any) {
      console.error('Error fetching Meta assets:', err)
      alert('Error consultando la API de Meta: ' + err.message + '\nVuelve a intentarlo.')
      setFacebookLoginStep('login')
    }
  }

  // Licencia de ChatbotProIA (src/lib/licencia.ts): sin app de Meta propia, la conexión se hace en una ventana de
  // ChatbotProIA y el permiso de Meta llega a este servidor con un ticket de un solo uso.
  const [licencia, setLicencia] = useState<LicenciaInfo | null>(null)
  useEffect(() => {
    fetch('/api/licencia')
      .then(res => (res.ok ? res.json() : null))
      .then(data => { if (data) setLicencia(data) })
      .catch(() => {})
  }, [])

  const openHubConnect = (tipo: string): Promise<any | null> => new Promise((resolve, reject) => {
    if (!licencia?.licenseId || !licencia.hubUrl) {
      reject(new Error('Activa tu licencia de ChatbotProIA en Ajustes → Integraciones.'))
      return
    }
    const nonce = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const hubOrigin = new URL(licencia.hubUrl).origin
    const url = `${licencia.hubUrl}/hub/conectar?${new URLSearchParams({ licencia: licencia.licenseId, origen: window.location.origin, tipo, nonce })}`
    const popup = window.open(url, 'chatbotproia-meta', 'width=620,height=760')
    if (!popup) {
      reject(new Error('Tu navegador bloqueó la ventana de conexión. Permite las ventanas emergentes para este sitio y vuelve a intentarlo.'))
      return
    }
    let settled = false
    let watcher = 0
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      window.removeEventListener('message', onMessage)
      window.clearInterval(watcher)
      fn()
    }
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== hubOrigin) return
      const data = event.data
      if (!data || data.type !== 'chatbotproia-hub' || data.nonce !== nonce) return
      if (data.cancelled || !data.ticket) {
        finish(() => resolve(null))
        return
      }
      finish(() => {
        fetch('/api/licencia/ticket', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ticket: data.ticket, botId: activeBot?.id })
        })
          .then(async res => {
            const json = await res.json().catch(() => ({}))
            if (!res.ok || !json.payload) throw new Error(json.error || 'No se pudo recibir el permiso de Meta. Vuelve a intentarlo.')
            resolve(json.payload)
          })
          .catch(reject)
      })
    }
    window.addEventListener('message', onMessage)
    watcher = window.setInterval(() => {
      if (popup.closed) window.setTimeout(() => finish(() => resolve(null)), 1500)
    }, 1000)
  })

  const saveHubWhatsApp = async (result: any) => {
    setSavedMessage('Sincronizando WhatsApp con el servidor...')
    const payload = {
      connectedWhatsAppPhoneNumber: String(result.phoneNumber || '').replace(/\D/g, '') || 'whatsapp',
      connectedWhatsAppPhoneId: String(result.phoneId || ''),
      connectedWhatsAppWabaId: String(result.wabaId || ''),
      connectedWhatsAppToken: String(result.accessToken || '')
    }
    const success = await updateBotSettings(activeBot.id, payload)
    setSavedMessage(success
      ? (result.coexistence
        ? 'WhatsApp (Coexistencia) conectado con éxito. Si el teléfono ya terminó de escanear el código QR, los mensajes deberían empezar a llegar en unos minutos.'
        : 'WhatsApp conectado con éxito.')
      : '⚠️ Guardado local, pero falló la sincronización con el servidor. Verifica si tu base de datos de Supabase está pausada.')
    setTimeout(() => setSavedMessage(''), 8000)
    if (result.pin) {
      alert(`Tu número quedó registrado en la API de WhatsApp.\n\nGuarda este PIN de verificación en dos pasos: ${result.pin}\n\nLo vas a necesitar si algún día cambias tu número de proveedor.`)
    }
    if (result.registerError) {
      alert(`WhatsApp quedó conectado, pero Meta no terminó de registrar el número: ${result.registerError}`)
    }
    setActiveChannels({ ...activeChannels, whatsapp: true })
    setShowFacebookModal(false)
    setFacebookLoginStep('login')
  }

  // Se llama directo desde el clic: window.open tiene que ocurrir antes de cualquier await para que el navegador
  // no bloquee la ventana.
  const handleHubMetaLogin = (tipo: string) => {
    setFacebookLoginStep('loading')
    if (tipo === 'whatsapp_coexistencia') setCoexistenceConnecting(true)
    openHubConnect(tipo)
      .then(async result => {
        if (!result) {
          setFacebookLoginStep('login')
          return
        }
        if (result.kind === 'whatsapp_signup') {
          await saveHubWhatsApp(result)
          return
        }
        if (!result.accessToken) throw new Error('Meta no devolvió el permiso. Vuelve a intentarlo.')
        await fetchMetaAssets(result.accessToken)
      })
      .catch((err: any) => {
        alert(err?.message || 'No se pudo completar la conexión con Meta.')
        setFacebookLoginStep('login')
      })
      .finally(() => setCoexistenceConnecting(false))
  }

  const handleMetaLogin = () => {
    if (licencia?.mode === 'licencia') {
      if (configuringChannel) handleHubMetaLogin(configuringChannel)
      return
    }
    if (licencia?.mode === 'ninguno') {
      alert('Para conectar con Meta, activa tu licencia de ChatbotProIA en Ajustes → Integraciones (o configura tu propia app de Meta, como explica INSTALL.md).')
      return
    }
    setFacebookLoginStep('loading')

    if (!(window as any).FB) {
      console.warn('El SDK de Facebook no se ha cargado.')
      alert('No se pudo cargar el SDK de Facebook. Verifica tu conexión a internet y vuelve a intentarlo.')
      setFacebookLoginStep('login')
      return
    }

    const currentAppId = (configuringChannel === 'whatsapp' ? whatsappMetaAppId : metaAppId) || process.env.NEXT_PUBLIC_FACEBOOK_APP_ID || ''
    try {
      (window as any).FB.init({
        appId: currentAppId,
        cookie: true,
        xfbml: true,
        version: 'v25.0'
      })
      console.log('Facebook SDK re-initialized with App ID:', currentAppId)
    } catch (e) {
      console.error('Error re-initializing Facebook SDK:', e)
    }

    const scopes = configuringChannel === 'messenger'
      ? [
          'pages_messaging',
          'pages_manage_metadata',
          'pages_show_list',
          'pages_utility_messaging',
          'business_management'
        ].join(',')
      : configuringChannel === 'instagram'
        ? [
            'pages_show_list',
            'pages_read_engagement',
            'pages_manage_metadata',
            'pages_messaging',

            'instagram_basic',
            'instagram_manage_messages',
            'business_management'
          ].join(',')
      : [
          'whatsapp_business_management',
          'whatsapp_business_messaging',
          'business_management'
        ].join(',')

    const doFbLogin = () => {
      try {

        (window as any).FB.login((response: any) => {
          if (response.authResponse) {
            void (async () => {
              const shortLivedToken = response.authResponse.accessToken
              console.log('Usuario autenticado con éxito. Token obtenido.')

              let tokenForAssets = shortLivedToken
              try {

                const exchRes = await fetch('/api/meta/exchange-token', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ userToken: shortLivedToken, channel: configuringChannel, botId: activeBot?.id })
                })
                const exchData = await exchRes.json()
                if (exchData.accessToken) tokenForAssets = exchData.accessToken
                if (!exchData.exchanged) console.warn('META: token no intercambiado a larga duración (falta FACEBOOK_APP_SECRET) — la conexión seguirá caducando.')
              } catch (e) {
                console.error('META: error intercambiando token a larga duración:', e)
              }
              fetchMetaAssets(tokenForAssets)
            })()
          } else {
            console.warn('El usuario canceló el inicio de sesión o no autorizó la aplicación.')
            setFacebookLoginStep('login')
          }
        }, { scope: scopes, auth_type: 'rerequest' })
      } catch (e: any) {
        console.error('Error al abrir el popup de Facebook login:', e)

        alert(`No se pudo abrir la ventana de conexión con Facebook.\n\nSi tu navegador no bloqueó ninguna ventana emergente, intenta de nuevo — a veces el SDK de Facebook tarda un instante en prepararse justo después de cargar la página.\n\nDetalle técnico: ${e?.message || e}`)
        setFacebookLoginStep('login')
      }
    }

    window.setTimeout(doFbLogin, 80)
  }

  const subscribePageWebhook = async (pageId: string, pageAccessToken: string) => {
    if (!pageId || !pageAccessToken) {
      return { success: false, error: 'Meta no devolvió el ID o el token de la página.' }
    }
    try {
      const res = await fetch('/api/meta/subscribe-page', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pageId, pageAccessToken })
      })
      const data = await res.json()
      if (!res.ok || !data.success) return { success: false, error: data.error || 'Meta rechazó la suscripción.' }
      return { success: true, error: '' }
    } catch (e) {
      console.error('Error suscribiendo la página al webhook:', e)
      return { success: false, error: 'No se pudo validar la suscripción con Meta.' }
    }
  }

  const handleWhatsAppManualConnect = async () => {
    if (!manualWhatsAppWabaId.trim() || !manualWhatsAppAccessToken.trim()) {
      alert('Por favor, rellena todos los campos para conectar manualmente.')
      return
    }

    setFacebookLoginStep('loading')

    try {
      const res = await fetch(`https://graph.facebook.com/v19.0/${manualWhatsAppWabaId.trim()}/phone_numbers?access_token=${manualWhatsAppAccessToken.trim()}`)
      const resData = await res.json()

      if (resData.data && resData.data.length > 0) {
        const firstNum = resData.data[0]
        const rawPhone = firstNum.display_phone_number || ''
        const phoneNum = rawPhone.replace(/\D/g, '') || 'whatsapp_manual'
        const phoneId = firstNum.id || ''

        setSavedMessage('Sincronizando WhatsApp con el servidor...')

        const payload = {
          connectedWhatsAppPhoneNumber: phoneNum,
          connectedWhatsAppPhoneId: phoneId,
          connectedWhatsAppWabaId: manualWhatsAppWabaId.trim(),
          connectedWhatsAppToken: manualWhatsAppAccessToken.trim()
        }

        const success = await updateBotSettings(activeBot.id, payload)
        if (success) {
          setSavedMessage('WhatsApp conectado y configurado con éxito.')
        } else {
          setSavedMessage('⚠️ Guardado local, pero falló la sincronización con Supabase. Verifica si tu base de datos de Supabase está pausada.')
        }

        setTimeout(() => setSavedMessage(''), 6000)
        setActiveChannels({ ...activeChannels, whatsapp: true })
        setShowFacebookModal(false)
        setFacebookLoginStep('login')
        setUseWhatsAppManualConfig(false)
        setManualWhatsAppWabaId('')
        setManualWhatsAppAccessToken('')
      } else {
        const errMsg = resData.error?.message || 'No se encontraron números de teléfono asociados a este WABA.'
        throw new Error(errMsg)
      }
    } catch (err: any) {
      console.error('Error in manual WhatsApp query:', err)
      const proceedManual = window.confirm(
        `Error al consultar Meta: ${err.message || err}\n\n¿Deseas ingresar los datos del teléfono manualmente (Número y Phone ID)?`
      )
      if (proceedManual) {
        setFacebookLoginStep('manual_whatsapp_config')
      } else {
        setFacebookLoginStep('login')
      }
    }
  }

  const handleWhatsAppManualFallbackConnect = async () => {
    if (!manualWhatsAppWabaId.trim() || !manualWhatsAppAccessToken.trim() || !manualWhatsAppPhoneNum.trim() || !manualWhatsAppPhoneId.trim()) {
      alert('Por favor, rellena todos los campos.')
      return
    }

    setSavedMessage('Sincronizando WhatsApp con el servidor...')

    const payload = {
      connectedWhatsAppPhoneNumber: manualWhatsAppPhoneNum.trim().replace(/\D/g, ''),
      connectedWhatsAppPhoneId: manualWhatsAppPhoneId.trim(),
      connectedWhatsAppWabaId: manualWhatsAppWabaId.trim(),
      connectedWhatsAppToken: manualWhatsAppAccessToken.trim()
    }

    const success = await updateBotSettings(activeBot.id, payload)
    if (success) {
      setSavedMessage('WhatsApp conectado manualmente con éxito.')
    } else {
      setSavedMessage('⚠️ Guardado local, pero falló la sincronización con Supabase. Verifica si tu base de datos de Supabase está pausada.')
    }

    setTimeout(() => setSavedMessage(''), 6000)
    setActiveChannels({ ...activeChannels, whatsapp: true })
    setShowFacebookModal(false)
    setFacebookLoginStep('login')
    setUseWhatsAppManualConfig(false)
    setManualWhatsAppWabaId('')
    setManualWhatsAppAccessToken('')
    setManualWhatsAppPhoneNum('')
    setManualWhatsAppPhoneId('')
  }

  const handleWhatsAppCoexistenceLogin = () => {
    if (licencia?.mode === 'licencia') {
      handleHubMetaLogin('whatsapp_coexistencia')
      return
    }
    if (!(window as any).FB) {
      alert('No se pudo cargar el SDK de Facebook. Verifica tu conexión a internet y vuelve a intentarlo.')
      return
    }
    if (!whatsappCoexistenceConfigId.trim()) return

    const currentAppId = whatsappMetaAppId || process.env.NEXT_PUBLIC_FACEBOOK_APP_ID || ''
    try {
      (window as any).FB.init({ appId: currentAppId, cookie: true, xfbml: true, version: 'v25.0' })
    } catch (e) {
      console.error('Error re-initializing Facebook SDK:', e)
    }

    setCoexistenceConnecting(true)
    setFacebookLoginStep('loading')

    let signupData: { wabaId?: string; phoneId?: string } = {}
    let signupOutcome: 'pending' | 'finished' | 'cancelled' | 'error' = 'pending'
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== 'https://www.facebook.com' && event.origin !== 'https://web.facebook.com') return
      try {
        const parsed = typeof event.data === 'string' ? JSON.parse(event.data) : event.data
        if (parsed?.type !== 'WA_EMBEDDED_SIGNUP') return
        if (parsed.event === 'FINISH' || parsed.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' || parsed.event === 'FINISH_ONLY_WABA') {
          signupOutcome = 'finished'
          signupData = { wabaId: parsed.data?.waba_id, phoneId: parsed.data?.phone_number_id }
        } else if (parsed.event === 'CANCEL') {
          signupOutcome = 'cancelled'
        } else if (parsed.event === 'ERROR') {
          signupOutcome = 'error'
        }
      } catch {
        // Mensajes de otros orígenes/formas que no son JSON del Embedded Signup — se ignoran.
      }
    }
    window.addEventListener('message', onMessage)

    const cleanup = () => window.removeEventListener('message', onMessage)

    try {
      (window as any).FB.login((response: any) => {
        void (async () => {
          try {
            const code = response?.authResponse?.code
            if (!code) {
              cleanup()
              setCoexistenceConnecting(false)
              setFacebookLoginStep('login')
              if (signupOutcome !== 'cancelled') {
                alert('No se completó la conexión con Meta. Vuelve a intentarlo.')
              }
              return
            }

            for (let i = 0; i < 20 && !signupData.wabaId; i++) {
              await new Promise(r => setTimeout(r, 250))
            }
            cleanup()

            if (signupOutcome === 'cancelled') {
              setCoexistenceConnecting(false)
              setFacebookLoginStep('login')
              return
            }
            if (!signupData.wabaId || !signupData.phoneId) {
              throw new Error('Meta no envió el WABA ID o el Phone Number ID del número vinculado. Vuelve a intentarlo y asegúrate de completar el escaneo del código QR en la app de WhatsApp Business antes de cerrar la ventana.')
            }

            const exchRes = await fetch('/api/meta/exchange-code', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ code, botId: activeBot.id })
            })
            const exchData = await exchRes.json()
            if (!exchRes.ok || !exchData.accessToken) {
              throw new Error(exchData.error || 'No se pudo canjear el código de autorización con Meta.')
            }

            const phoneRes = await fetch(`https://graph.facebook.com/v25.0/${encodeURIComponent(signupData.phoneId)}?fields=display_phone_number&access_token=${encodeURIComponent(exchData.accessToken)}`)
            const phoneData = await phoneRes.json()
            const phoneNum = (phoneData.display_phone_number || '').replace(/\D/g, '') || 'whatsapp_coexistencia'

            const payload = {
              connectedWhatsAppPhoneNumber: phoneNum,
              connectedWhatsAppPhoneId: signupData.phoneId,
              connectedWhatsAppWabaId: signupData.wabaId,
              connectedWhatsAppToken: exchData.accessToken
            }
            const success = await updateBotSettings(activeBot.id, payload)
            setSavedMessage(success
              ? 'WhatsApp (Coexistencia) conectado con éxito. Si el teléfono ya terminó de escanear el código QR, los mensajes deberían empezar a llegar en unos minutos.'
              : '⚠️ Guardado local, pero falló la sincronización con Supabase. Verifica si tu base de datos de Supabase está pausada.')
            setTimeout(() => setSavedMessage(''), 8000)
            setActiveChannels({ ...activeChannels, whatsapp: true })
            setShowFacebookModal(false)
            setFacebookLoginStep('login')
          } catch (err: any) {
            console.error('Error conectando WhatsApp por Coexistencia:', err)
            alert(err.message || 'No se pudo completar la conexión por Coexistencia.')
            setFacebookLoginStep('login')
          } finally {
            setCoexistenceConnecting(false)
          }
        })()
      }, {
        config_id: whatsappCoexistenceConfigId.trim(),
        response_type: 'code',
        override_default_response_type: true,
        extras: {
          setup: {},
          featureType: 'whatsapp_business_app_onboarding',
          sessionInfoVersion: '3'
        }
      })
    } catch (e: any) {
      cleanup()
      setCoexistenceConnecting(false)
      setFacebookLoginStep('login')
      alert(`No se pudo abrir la ventana de conexión con Meta.\n\nDetalle técnico: ${e?.message || e}`)
    }
  }

  const [admins, setAdmins] = useState<any[]>([])
  const [newAdminName, setNewAdminName] = useState('')
  const [newAdminEmail, setNewAdminEmail] = useState('')
  const [newAdminRole, setNewAdminRole] = useState('Agent')
  const [editingAdminDraft, setEditingAdminDraft] = useState<any | null>(null)
  const [savingAdminSettings, setSavingAdminSettings] = useState(false)
  const [adminSettingsError, setAdminSettingsError] = useState('')
  const [checkingTelegramLink, setCheckingTelegramLink] = useState(false)
  const [testingPush, setTestingPush] = useState(false)
  const [testPushResult, setTestPushResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [currentUserEmail, setCurrentUserEmail] = useState<string | null>(null)

  const [savedMessage, setSavedMessage] = useState('')

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setCurrentUserEmail(data.user?.email || null))
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const connected = params.get('instagram_connected') === '1'
    const error = params.get('instagram_error')
    if (!connected && !error && params.get('tab') !== 'canales') return

    setActiveTab('canales')
    if (connected) {
      setInstagramConnectionError('')
      setSavedMessage('Instagram se conectó y quedó suscrito para recibir mensajes.')
      void refreshFromServer()
    } else if (error) {
      const message = `No se pudo conectar Instagram: ${error}`
      setInstagramConnectionError(message)
      setSavedMessage(`⚠️ ${message}`)
    }

    const cleanUrl = new URL(window.location.href)
    cleanUrl.searchParams.delete('instagram_connected')
    cleanUrl.searchParams.delete('instagram_error')
    cleanUrl.searchParams.delete('tab')
    window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search)
    const timeout = window.setTimeout(() => setSavedMessage(''), 8000)
    return () => window.clearTimeout(timeout)
  }, [refreshFromServer])

  useEffect(() => {
    initMockData()

    const appId = process.env.NEXT_PUBLIC_FACEBOOK_APP_ID || ''
    if (document.getElementById('facebook-jssdk')) return

    const js = document.createElement('script')
    js.id = 'facebook-jssdk'
    js.src = 'https://connect.facebook.net/es_LA/sdk.js'

    ;(window as any).fbAsyncInit = function() {
      ;(window as any).FB.init({
        appId: appId,
        cookie: true,
        xfbml: true,
        version: 'v25.0'
      })
      console.log('Facebook SDK initialized with appId:', appId)
    }

    document.body.appendChild(js)
  }, [])

  useEffect(() => {
    const activeBotFlowsList = Object.values(flows || {}).filter(flow => flow.bot_id === activeBot?.id)
    if (activeBot && activeBot.settings) {
      const settings = activeBot.settings
      if (settings.fallbackFlow && activeBotFlowsList.some(f => f.id === settings.fallbackFlow)) {
        setFallbackFlow(settings.fallbackFlow)
      } else if (activeBotFlowsList.length > 0) {
        setFallbackFlow(activeBotFlowsList[0].id)
      } else {
        setFallbackFlow('')
      }
      setEmailFallbackFlow(settings.emailFallbackFlow && activeBotFlowsList.some(f => f.id === settings.emailFallbackFlow) ? settings.emailFallbackFlow : '')
      setResponseDelay(settings.responseDelay || '0')
      setAiRetryEnabled(settings.aiRetryEnabled === true)
      setAiRetryMinutes(Number(settings.aiRetryMinutes) > 0 ? Number(settings.aiRetryMinutes) : 5)
      setCountry(settings.country || 'MX')
      setTimeZone(settings.timeZone || 'America/Mexico_City (GMT-06:00)')
      setBrandColor(settings.brandColor || '#6366f1')
      setDevMode(settings.devMode !== undefined ? settings.devMode : false)

      setOpenaiKey(settings.openaiKey || '')
      setGeminiKey(settings.geminiKey || '')
      setClaudeKey(settings.claudeKey || '')
      setXaiKey(settings.xaiKey || '')
      setDeepseekKey(settings.deepseekKey || '')
      setFbPixelId(settings.fbPixelId || '')
      setChatbotToken(settings.chatbotToken || '')

      setConnectedFacebookPageName(settings.connectedFacebookPageName || null)
      setConnectedFacebookPageId(settings.connectedFacebookPageId || '')
      setConnectedFacebookPageToken(settings.connectedFacebookPageToken || '')
      setConnectedWhatsAppPhoneNumber(settings.connectedWhatsAppPhoneNumber || null)
      setConnectedInstagramProfileName(settings.connectedInstagramProfileName || null)
      setConnectedTelegramBotUsername(settings.connectedTelegramBotUsername || null)
      setConnectedEmailAddress(settings.connectedEmailAddress || null)
      setEmailAiRepliesEnabled(settings.emailAiRepliesEnabled !== false)
      setConnectedVoicePhoneNumber(settings.connectedVoicePhoneNumber || null)
      setActiveChannels(settings.activeChannels || {
        messenger: false,
        whatsapp: false,
        instagram: false,
        webchat: true,
        sms: false,
        voice: false,
        telegram: false,
        email: false
      })
      setMetaAppId(settings.metaAppId || '')
      setWhatsappMetaAppId(settings.whatsappMetaAppId || '')
      setWhatsappCoexistenceConfigId(settings.whatsappCoexistenceConfigId || '')

      setGoogleSheetsId(settings.googleSheetsId || '')
      setGoogleSheetsTabName(settings.googleSheetsTabName || 'Contactos')

      let sheets = settings.googleSheetsList || []
      if (sheets.length === 0 && settings.googleSheetsId) {
        sheets = [{
          id: 'default-sheet',
          name: 'Default Sheet',
          url: `https://docs.google.com/spreadsheets/d/${settings.googleSheetsId}`
        }]
      }
      setGoogleSheetsList(sheets)
      setGoogleCalendarId(settings.googleCalendarId || '')
      setPrestashopUrl(settings.prestashopUrl || '')
      setPrestashopApiKey(settings.prestashopApiKey || '')
      setPrestashopCustomPrompt(settings.prestashopCustomPrompt || '')
      setGoogleSearchApiKey(settings.serperApiKey || '')
      setSkydropxClientId(settings.skydropxClientId || '')
      setSkydropxClientSecret(settings.skydropxClientSecret || '')
      setSkydropxOriginPostalCode(settings.skydropxOriginPostalCode || '')
      setSkydropxOriginAreaLevel1(settings.skydropxOriginAreaLevel1 || '')
      setSkydropxOriginAreaLevel2(settings.skydropxOriginAreaLevel2 || '')
      setSkydropxOriginAreaLevel3(settings.skydropxOriginAreaLevel3 || '')
      setSkydropxBoxSizes(Array.isArray(settings.skydropxBoxSizes) ? settings.skydropxBoxSizes : [])
      setSkydropxAiPicksBoxSize(settings.skydropxAiPicksBoxSize !== false)
      setSkydropxEnabledCarriers(Array.isArray(settings.skydropxEnabledCarriers) ? settings.skydropxEnabledCarriers : [])

      const normalizedFields = normalizePrestashopFieldsConfig(settings.prestashopFields)
      setPrestashopProductFields(prev => ({ ...prev, ...normalizedFields.product }))
      setPrestashopOrderFields(prev => ({ ...prev, ...normalizedFields.order }))
      setPaypalClientId(settings.paypalClientId || '')
      setPaypalSecret(settings.paypalSecret || '')
      setStripePublishableKey(settings.stripePublishableKey || '')
      setStripeSecretKey(settings.stripeSecretKey || '')
      setGithubToken(settings.githubToken || '')
      setGithubRepo(settings.githubRepo || '')
      setGithubBranch(settings.githubBranch || 'main')

      if (settings.admins && Array.isArray(settings.admins)) {
        const filtered = settings.admins.filter(
          (a: any) => a.email !== 'ventas@chatbotpro.ia' && a.email !== 'tech@chatbotpro.ia'
        )
        setAdmins(filtered)
      } else {
        setAdmins([
          { id: 'adm-1', name: 'Administrador Principal', email: 'admin@chatbotpro.ia', role: 'Owner' }
        ])
      }
    } else {
      setFallbackFlow(activeBotFlowsList.length > 0 ? activeBotFlowsList[0].id : '')
      setEmailFallbackFlow('')
      setResponseDelay('0')
      setCountry('MX')
      setTimeZone('America/Mexico_City (GMT-06:00)')
      setBrandColor('#6366f1')
      setDevMode(false)
      setOpenaiKey('')
      setGeminiKey('')
      setClaudeKey('')
      setXaiKey('')
      setDeepseekKey('')
      setFbPixelId('')
      setChatbotToken('')
      setConnectedFacebookPageName(null)
      setConnectedFacebookPageId('')
      setConnectedFacebookPageToken('')
      setConnectedWhatsAppPhoneNumber(null)
      setConnectedInstagramProfileName(null)
      setConnectedTelegramBotUsername(null)
      setConnectedEmailAddress(null)
      setConnectedVoicePhoneNumber(null)
      setActiveChannels({
        messenger: false,
        whatsapp: false,
        instagram: false,
        webchat: true,
        sms: false,
        voice: false,
        telegram: false,
        email: false
      })
      setMetaAppId('')
      setWhatsappMetaAppId('')

      setGoogleSheetsId('')
      setGoogleSheetsTabName('Contactos')
      setGoogleSheetsList([])
      setGoogleCalendarId('')
      setPaypalClientId('')
      setPaypalSecret('')
      setStripePublishableKey('')
      setStripeSecretKey('')
      setGithubToken('')
      setGithubRepo('')
      setGithubBranch('main')

      setAdmins([
        { id: 'adm-1', name: 'Administrador Principal', email: 'admin@chatbotpro.ia', role: 'Owner' }
      ])
    }

  }, [activeBot?.id])

  const handleTestPrestashopConnection = async () => {
    if (!activeBot || !prestashopUrl.trim() || !prestashopApiKey.trim()) {
      setPrestashopTestStatus('error')
      setPrestashopTestMessage('Ingresa la URL de la tienda y la clave API antes de probar.')
      return
    }
    setPrestashopTestStatus('testing')
    setPrestashopTestMessage('')
    try {
      const res = await fetch('/api/prestashop/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: activeBot.id, baseUrl: prestashopUrl.trim(), apiKey: prestashopApiKey.trim() })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo conectar con la tienda.')
      setPrestashopTestStatus('success')
      setPrestashopTestMessage('¡Conexión exitosa! Ya puedes usar "Buscar Pedido" y "Buscar Producto" en tus flujos.')
    } catch (err: any) {
      setPrestashopTestStatus('error')
      setPrestashopTestMessage(err.message || 'No se pudo conectar con la tienda.')
    }
  }

  const handleTestGoogleSearchConnection = async () => {
    if (!activeBot || !googleSearchApiKey.trim()) {
      setGoogleSearchTestStatus('error')
      setGoogleSearchTestMessage('Ingresa la API key de Serper antes de probar.')
      return
    }
    setGoogleSearchTestStatus('testing')
    setGoogleSearchTestMessage('')
    try {
      const res = await fetch('/api/image-search/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: activeBot.id, apiKey: googleSearchApiKey.trim() })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo conectar con Serper.')
      setGoogleSearchTestStatus('success')
      setGoogleSearchTestMessage('¡Conexión exitosa! Ya puedes activar "Propuestas Visuales" en Centro de IA → Herramientas.')
    } catch (err: any) {
      setGoogleSearchTestStatus('error')
      setGoogleSearchTestMessage(err.message || 'No se pudo conectar con Serper.')
    }
  }

  const handleTestSkydropxConnection = async () => {
    if (!activeBot || !skydropxClientId.trim() || !skydropxClientSecret.trim()) {
      setSkydropxTestStatus('error')
      setSkydropxTestMessage('Ingresa el Client ID y el Client Secret antes de probar.')
      return
    }
    setSkydropxTestStatus('testing')
    setSkydropxTestMessage('')
    try {
      const res = await fetch('/api/skydropx/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: activeBot.id, clientId: skydropxClientId.trim(), clientSecret: skydropxClientSecret.trim() })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo conectar con Skydropx.')
      setSkydropxTestStatus('success')
      setSkydropxTestMessage('¡Conexión exitosa! Ya puedes usar "Conectar con Skydropx" en tus flujos.')
    } catch (err: any) {
      setSkydropxTestStatus('error')
      setSkydropxTestMessage(err.message || 'No se pudo conectar con Skydropx.')
    }
  }

  const handleAddBoxSize = () => {
    if (!newBoxName.trim() || !newBoxWeight || !newBoxHeight || !newBoxWidth || !newBoxLength) return
    const updatedList = [...skydropxBoxSizes, {
      id: 'box-' + Date.now(),
      name: newBoxName.trim(),
      weightKg: Number(newBoxWeight),
      heightCm: Number(newBoxHeight),
      widthCm: Number(newBoxWidth),
      lengthCm: Number(newBoxLength)
    }]
    setSkydropxBoxSizes(updatedList)
    if (activeBot) updateBotSettings(activeBot.id, { ...activeBot.settings, skydropxBoxSizes: updatedList })
    setNewBoxName('')
    setNewBoxWeight('')
    setNewBoxHeight('')
    setNewBoxWidth('')
    setNewBoxLength('')
  }

  const handleRemoveBoxSize = (id: string) => {
    const updatedList = skydropxBoxSizes.filter(b => b.id !== id)
    setSkydropxBoxSizes(updatedList)
    if (activeBot) updateBotSettings(activeBot.id, { ...activeBot.settings, skydropxBoxSizes: updatedList })
  }

  const handleLoadSkydropxCarriers = async () => {
    if (!activeBot || !skydropxClientId.trim() || !skydropxClientSecret.trim()) {
      setSkydropxCarriersStatus('error')
      setSkydropxCarriersError('Ingresa el Client ID y el Client Secret antes de cargar paqueterías.')
      return
    }
    if (!skydropxOriginPostalCode.trim() || !skydropxOriginAreaLevel1.trim() || !skydropxOriginAreaLevel2.trim() || !skydropxOriginAreaLevel3.trim()) {
      setSkydropxCarriersStatus('error')
      setSkydropxCarriersError('Completa primero el punto de partida (código postal, estado, municipio y colonia).')
      return
    }
    setSkydropxCarriersStatus('loading')
    setSkydropxCarriersError('')
    try {
      const res = await fetch('/api/skydropx/list-carriers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botId: activeBot.id,
          clientId: skydropxClientId.trim(),
          clientSecret: skydropxClientSecret.trim(),
          origin: {
            postalCode: skydropxOriginPostalCode.trim(),
            areaLevel1: skydropxOriginAreaLevel1.trim(),
            areaLevel2: skydropxOriginAreaLevel2.trim(),
            areaLevel3: skydropxOriginAreaLevel3.trim()
          }
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudieron cargar las paqueterías.')
      setSkydropxAvailableCarriers(data.carriers || [])

      if (skydropxEnabledCarriers.length === 0) {
        const allEnabled = data.carriers || []
        setSkydropxEnabledCarriers(allEnabled)
        updateBotSettings(activeBot.id, { ...activeBot.settings, skydropxEnabledCarriers: allEnabled })
      }
      setSkydropxCarriersStatus('idle')
    } catch (err: any) {
      setSkydropxCarriersStatus('error')
      setSkydropxCarriersError(err.message || 'No se pudieron cargar las paqueterías.')
    }
  }

  const handleToggleSkydropxCarrier = (carrier: string) => {
    const updated = skydropxEnabledCarriers.includes(carrier)
      ? skydropxEnabledCarriers.filter(c => c !== carrier)
      : [...skydropxEnabledCarriers, carrier]
    setSkydropxEnabledCarriers(updated)
    if (activeBot) updateBotSettings(activeBot.id, { ...activeBot.settings, skydropxEnabledCarriers: updated })
  }

  const handleAddSheet = () => {
    if (!newSheetName.trim() || !newSheetUrl.trim()) return
    const id = 'sheet-' + Date.now()
    const updatedList = [...googleSheetsList, { id, name: newSheetName.trim(), url: newSheetUrl.trim() }]
    setGoogleSheetsList(updatedList)

    if (activeBot) {
      updateBotSettings(activeBot.id, {
        ...activeBot.settings,
        googleSheetsList: updatedList
      })
    }

    setNewSheetName('')
    setNewSheetUrl('')
    setShowAddSheetModal(false)
  }

  const handleDeleteSheet = (id: string) => {
    const updatedList = googleSheetsList.filter(s => s.id !== id)
    setGoogleSheetsList(updatedList)

    if (activeBot) {
      updateBotSettings(activeBot.id, {
        ...activeBot.settings,
        googleSheetsList: updatedList
      })
    }
  }

  function handleGenerateToken() {
    const randomPart = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID().replace(/-/g, '')
      : Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
    setChatbotToken(`cpt_live_${randomPart}`)
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!activeBot) return

    setSavedMessage('Sincronizando con el servidor...')

    let activeSystemPrompt = activeBot.settings?.aiSystemPrompt || ''
    if (fallbackFlow && flows[fallbackFlow]) {
      const flowObj = flows[fallbackFlow]
      const nodes = flowObj.nodes || []

      const extractedPrompt = (() => {

        const aiNode = nodes.find(n => n.type === 'aiNode')
        if (aiNode && aiNode.data?.prompt) return aiNode.data.prompt

        for (const actionsNode of nodes.filter(n => n.type === 'actionsNode')) {
          const aiAction = (actionsNode.data?.actions || []).find((a: any) =>
            a.type === 'aiResponse' || a.type === 'openai' || a.type === 'gemini' || a.type === 'deepseek'
          )
          if (aiAction && aiAction.prompt) return aiAction.prompt
        }

        const messageNode = nodes.find(n => n.type === 'messageNode')
        if (messageNode && messageNode.data?.message) {
          return `Actúa según el siguiente mensaje de bienvenida: "${messageNode.data.message}"`
        }
        return null
      })()

      if (extractedPrompt) {
        activeSystemPrompt = extractedPrompt
      }
    }

    const success = await updateBotSettings(activeBot.id, {

      fallbackFlow,
      emailFallbackFlow,
      aiSystemPrompt: activeSystemPrompt,
      responseDelay,
      aiRetryEnabled,
      aiRetryMinutes,
      country,
      timeZone,
      brandColor,
      devMode,
      openaiKey,
      geminiKey,
      claudeKey,
      xaiKey,
      deepseekKey,
      fbPixelId,
      chatbotToken,
      connectedFacebookPageName,
      connectedFacebookPageId,
      connectedFacebookPageToken,
      connectedWhatsAppPhoneNumber,
      connectedInstagramProfileName,
      activeChannels,
      metaAppId,
      googleSheetsId,
      googleSheetsTabName,
      googleSheetsList,
      googleCalendarId,
      prestashopUrl,
      prestashopApiKey,
      prestashopFields: { product: prestashopProductFields, order: prestashopOrderFields },
      prestashopCustomPrompt,
      serperApiKey: googleSearchApiKey,
      skydropxClientId,
      skydropxClientSecret,
      skydropxOriginPostalCode,
      skydropxOriginAreaLevel1,
      skydropxOriginAreaLevel2,
      skydropxOriginAreaLevel3,
      skydropxBoxSizes,
      skydropxAiPicksBoxSize,
      skydropxEnabledCarriers,
      paypalClientId,
      paypalSecret,
      stripePublishableKey,
      stripeSecretKey,
      githubToken,
      githubRepo,
      githubBranch,
      admins
    })

    if (success) {
      setSavedMessage('Configuración guardada y sincronizada exitosamente.')
      setTimeout(() => setSavedMessage(''), 4000)
    } else {
      setSavedMessage('⚠️ Guardado local, pero falló la sincronización con Supabase. Verifica si tu base de datos de Supabase está pausada.')
      setTimeout(() => setSavedMessage(''), 10000)
    }
  }

  async function handleCheckTelegramLink() {
    if (!activeBot || !editingAdminDraft) return
    setCheckingTelegramLink(true)
    try {
      const res = await fetch(`/api/admins/telegram-status?botId=${activeBot.id}&adminId=${editingAdminDraft.id}`)
      const data = await res.json()
      if (data.linked && data.telegramChatId) {
        setEditingAdminDraft((d: any) => ({ ...d, telegramChatId: data.telegramChatId }))
      }
    } catch (err) {
      console.error('Error checking Telegram link status:', err)
    } finally {
      setCheckingTelegramLink(false)
    }
  }

  async function handleTestPushNotification() {
    if (!activeBot || !editingAdminDraft) return
    setTestingPush(true)
    setTestPushResult(null)
    try {

      let deviceEndpoint: string | undefined
      try {
        if ('serviceWorker' in navigator && 'PushManager' in window) {
          const registration = await navigator.serviceWorker.getRegistration('/sw.js')
          const existing = await registration?.pushManager.getSubscription()
          deviceEndpoint = existing?.endpoint || undefined
        }
      } catch {
        // Sin permiso o sin service worker: se prueba igual contra todo lo guardado.
      }
      const res = await fetch('/api/notifications/test-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: activeBot.id, adminId: editingAdminDraft.id, deviceEndpoint })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo enviar la notificación de prueba.')
      setTestPushResult({ ok: true, text: data.detail || '¡Notificación enviada! Revisa tu teléfono.' })
    } catch (err: any) {
      setTestPushResult({ ok: false, text: err.message || 'No se pudo enviar la notificación de prueba.' })
    } finally {
      setTestingPush(false)
    }
  }

  function handleAddAdmin(e: React.FormEvent) {
    e.preventDefault()
    if (!newAdminName.trim() || !newAdminEmail.trim()) return
    if (planAccess.userLimit !== null && admins.length >= planAccess.userLimit) {
      setSavedMessage(`Tu paquete incluye ${planAccess.userLimit} ${planAccess.userLimit === 1 ? 'usuario' : 'usuarios'}. Cambia de paquete en Planes para añadir más.`)
      return
    }
    const canManageConversationsByDefault = newAdminRole === 'Owner' || newAdminRole === 'Admin'
    const newAdmin = {
      id: 'adm-' + Math.random().toString(36).substring(2, 7),
      name: newAdminName,
      email: newAdminEmail,
      role: newAdminRole,
      inboxCanDeleteConversations: canManageConversationsByDefault,
      inboxCanResetConversations: canManageConversationsByDefault
    }
    const updatedAdmins = [...admins, newAdmin]
    setAdmins(updatedAdmins)
    setNewAdminName('')
    setNewAdminEmail('')
    setSavedMessage('Administrador añadido correctamente.')
    if (activeBot) {
      updateBotSettings(activeBot.id, { admins: updatedAdmins })
    }
    setTimeout(() => setSavedMessage(''), 3000)
  }

  function handleDeleteAdmin(id: string) {
    if (admins.length <= 1) {
      alert('Debe haber al menos un administrador en el sistema.')
      return
    }
    const removed = admins.find(a => a.id === id)
    const updatedAdmins = admins.filter(a => a.id !== id)
    setAdmins(updatedAdmins)
    setSavedMessage('Administrador eliminado correctamente.')
    if (activeBot) {

      const stillUsed = removed && updatedAdmins.some(a => String(a.name || '').trim() === String(removed.name || '').trim())
      const cleanupPatch = removed && !stillUsed ? removeAdminFromSettings(activeBot.settings, removed.name) : {}
      updateBotSettings(activeBot.id, { admins: updatedAdmins, ...cleanupPatch })
    }
    setTimeout(() => setSavedMessage(''), 3000)
  }

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Sidebar />
      <Header />

      <main className="relative z-10 ml-0 min-w-0 max-w-full flex-1 overflow-x-hidden px-4 pb-4 pt-20 md:ml-[220px] md:max-w-[calc(100vw-220px)] md:px-8 md:pb-8">

        <div className="absolute top-0 right-1/4 w-[500px] h-[300px] bg-indigo-50/20 rounded-full blur-[120px] pointer-events-none" />

        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight bg-gradient-to-r text-gray-900 flex items-center gap-3">
              <Settings className="text-indigo-650" size={28} />
              Ajustes del Sistema
            </h1>
            <p className="text-gray-400 text-xs mt-1.5 font-medium">
              Configura tus flujos de respaldo, activa canales de comunicación, conecta modelos de IA y define variables de usuario.
            </p>
          </div>
          {savedMessage && (
            <div className={`px-4 py-2 rounded-xl text-xs font-semibold animate-pulse border transition-all max-w-md ${
              savedMessage.startsWith('⚠️')
                ? 'bg-amber-50/70 border-amber-250 text-amber-800 shadow-sm border-amber-200'
                : 'bg-emerald-50/50 border-emerald-100 text-emerald-600'
            }`}>
              {savedMessage}
            </div>
          )}
        </div>

        <div className="-mx-4 mb-6 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:mx-0 md:mb-8 md:px-0">
          <div className="flex min-w-max gap-4 border-b border-gray-150 md:gap-6">
          {[
            { key: 'general', label: 'General' },
            { key: 'canales', label: 'Canales' },
            { key: 'integraciones', label: 'Integraciones' },
            { key: 'administradores', label: 'Administradores' },
            { key: 'cufs', label: 'Campos Personalizados (CUF)' },
            { key: 'api', label: 'API' }
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key as any)}
              className={`min-h-11 shrink-0 border-b-2 px-1 pb-3 pt-1 text-[11px] font-bold uppercase tracking-wider transition-all md:pb-4 md:text-xs ${
                activeTab === tab.key
                  ? 'border-indigo-500 text-indigo-650'
                  : 'border-transparent text-gray-400 hover:text-gray-600'
              }`}
            >
              {tab.label}
            </button>
          ))}
          </div>
        </div>

        <form onSubmit={handleSave} className="min-w-0 space-y-8">

          {activeTab === 'general' && (
            <div className="max-w-4xl space-y-6">

              <div className="bg-white border border-gray-150 p-6 rounded-2xl flex items-center justify-between shadow-lg gap-6">
                <div className="w-[30%] shrink-0">
                  <h3 className="text-xs font-bold text-gray-900 mb-1">Flujo principal</h3>
                </div>
                <div className="flex-1 max-w-[240px]">
                  <select
                    value={fallbackFlow}
                    onChange={(e) => setFallbackFlow(e.target.value)}
                    className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 cursor-pointer"
                  >
                    {activeBotFlows.map(f => (
                      <option key={f.id} value={f.id}>
                        🟢 {f.name}
                      </option>
                    ))}
                    {activeBotFlows.length === 0 && (
                      <option value="">No hay flujos creados</option>
                    )}
                  </select>
                </div>
                <div className="flex-[2]">
                  <p className="text-xs text-gray-450 leading-relaxed font-medium">
                    El flujo principal que el chatbot utilizará para contestar y procesar los mensajes recibidos en los canales conectados.
                  </p>
                </div>
              </div>

              <div className="bg-white border border-gray-150 p-6 rounded-2xl flex items-center justify-between shadow-lg gap-6">
                <div className="w-[30%] shrink-0">
                  <h3 className="text-xs font-bold text-gray-900 mb-1">Flujo de Email</h3>
                </div>
                <div className="flex-1 max-w-[240px]">
                  <select
                    value={emailFallbackFlow}
                    onChange={(e) => setEmailFallbackFlow(e.target.value)}
                    className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 cursor-pointer"
                  >
                    <option value="">(Usar el Flujo principal)</option>
                    {activeBotFlows.map(f => (
                      <option key={f.id} value={f.id}>
                        🟢 {f.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex-[2]">
                  <p className="text-xs text-gray-450 leading-relaxed font-medium">
                    Opcional: un flujo distinto solo para correos entrantes del canal Email. Déjalo en blanco para usar el mismo Flujo principal.
                  </p>
                </div>
              </div>

              <div className="bg-white border border-gray-150 p-6 rounded-2xl flex items-center justify-between shadow-lg gap-6">
                <div className="w-[30%] shrink-0">
                  <h3 className="text-xs font-bold text-gray-900 mb-1">Retraso de respuesta del bot</h3>
                </div>
                <div className="flex-1 max-w-[240px]">
                  <select
                    value={responseDelay}
                    onChange={(e) => setResponseDelay(e.target.value)}
                    className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 cursor-pointer"
                  >
                    <option value="Ninguno">Ninguno</option>
                    <option value="1 segundo">1 segundo</option>
                    <option value="2 segundos">2 segundos</option>
                    <option value="3 segundos">3 segundos</option>
                    <option value="5 segundos">5 segundos</option>
                    <option value="10 segundos">10 segundos</option>
                    <option value="15 segundos">15 segundos</option>
                    <option value="20 segundos">20 segundos</option>
                    <option value="25 segundos">25 segundos</option>
                    <option value="30 segundos">30 segundos</option>
                    <option value="1 minuto">1 minuto</option>
                    <option value="2 minutos">2 minutos</option>
                    <option value="3 minutos">3 minutos</option>
                    <option value="5 minutos">5 minutos</option>
                  </select>
                </div>
                <div className="flex-[2]">
                  <p className="text-xs text-gray-450 leading-relaxed font-medium">
                    Define cuánto tiempo espera el bot antes de responder después del último mensaje del usuario. Si el usuario envía otro mensaje, el temporizador se reinicia y los mensajes se agrupan en una sola respuesta.
                  </p>
                </div>
              </div>

              <div className="bg-white border border-gray-150 p-6 rounded-2xl flex items-center justify-between shadow-lg gap-6">
                <div className="w-[30%] shrink-0">
                  <h3 className="text-xs font-bold text-gray-900 mb-1">Reintentar automáticamente</h3>
                </div>
                <div className="flex-1 max-w-[240px] flex items-center gap-3">
                  <label className="relative inline-flex items-center cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={aiRetryEnabled}
                      onChange={(e) => setAiRetryEnabled(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                  </label>
                  {aiRetryEnabled && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={1}
                        value={aiRetryMinutes}
                        onChange={(e) => setAiRetryMinutes(Math.max(1, parseInt(e.target.value, 10) || 1))}
                        className="w-16 bg-[#f8f9fa] border border-gray-200 rounded-xl px-2 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80"
                      />
                      <span className="text-[10.5px] text-gray-450 font-semibold whitespace-nowrap">min</span>
                    </div>
                  )}
                </div>
                <div className="flex-[2]">
                  <p className="text-xs text-gray-450 leading-relaxed font-medium">
                    Si el bot no le pudo mandar nada al cliente por un error (ej. la IA se quedó sin respuesta, un límite de la cuenta de IA), lo reintenta solo pasados estos minutos en vez de esperar a que el cliente vuelva a escribir, y vuelve a intentar cada vez el mismo tiempo mientras siga fallando. Solo en las conversaciones que fallaron; se detiene si un asesor toma la conversación o si pasan 24 horas desde el último mensaje del cliente.
                  </p>
                </div>
              </div>

              <div className="bg-white border border-gray-150 p-6 rounded-2xl flex items-center justify-between shadow-lg gap-6">
                <div className="w-[30%] shrink-0">
                  <h3 className="text-xs font-bold text-gray-900 mb-1">País</h3>
                </div>
                <div className="flex-1 max-w-[240px]">
                  <select
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 cursor-pointer"
                  >
                    <option value="Mexico">Mexico</option>
                    <option value="España">España</option>
                    <option value="Colombia">Colombia</option>
                    <option value="Argentina">Argentina</option>
                    <option value="Chile">Chile</option>
                    <option value="Estados Unidos">Estados Unidos</option>
                  </select>
                </div>
                <div className="flex-[2]">
                  <p className="text-xs text-gray-450 leading-relaxed font-medium">
                    El país donde viven la mayoría de tus contactos. El bot agrega automáticamente el código de país a un número de teléfono compartido por tus contactos para convertirlo en un contacto válido de WhatsApp o SMS.
                  </p>
                </div>
              </div>

              <div className="bg-white border border-gray-150 p-6 rounded-2xl flex items-center justify-between shadow-lg gap-6">
                <div className="w-[30%] shrink-0">
                  <h3 className="text-xs font-bold text-gray-900 mb-1">Zona horaria de la cuenta</h3>
                </div>
                <div className="flex-1 max-w-[240px]">
                  <select
                    value={timeZone}
                    onChange={(e) => setTimeZone(e.target.value)}
                    className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 cursor-pointer"
                  >
                    {TIMEZONES.map((tz) => (
                      <option key={tz.value} value={tz.value}>
                        {tz.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex-[2]">
                  <p className="text-xs text-gray-450 leading-relaxed font-medium">
                    A los contactos se les asigna esta zona horaria cuando la zona horaria del contacto es desconocida
                  </p>
                </div>
              </div>

              <div className="bg-white border border-gray-150 p-6 rounded-2xl flex items-center justify-between shadow-lg gap-6">
                <div className="w-[30%] shrink-0">
                  <h3 className="text-xs font-bold text-gray-900 mb-1">Color de Marca</h3>
                </div>
                <div className="flex-1 max-w-[240px] flex items-center gap-3">
                  <input
                    type="color"
                    value={brandColor}
                    onChange={(e) => setBrandColor(e.target.value)}
                    className="w-10 h-10 bg-transparent border-0 cursor-pointer outline-none rounded-xl"
                  />
                  <input
                    type="text"
                    value={brandColor}
                    onChange={(e) => setBrandColor(e.target.value)}
                    className="flex-1 bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none font-mono"
                  />
                </div>
                <div className="flex-[2]">
                  <p className="text-xs text-gray-450 leading-relaxed font-medium">
                    Este color se utiliza en los botones para que coincida con su marca en la página de destino, los correos electrónicos y el webchat
                  </p>
                </div>
              </div>

              <div className="bg-white border border-gray-150 p-6 rounded-2xl flex items-center justify-between shadow-lg gap-6">
                <div className="w-[30%] shrink-0">
                  <h3 className="text-xs font-bold text-gray-900 mb-1">Modo Desarrollo</h3>
                </div>
                <div className="flex-1 max-w-[240px]">
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={devMode}
                      onChange={(e) => setDevMode(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-gray-200 rounded-full peer peer-focus:ring-0 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                  </label>
                </div>
                <div className="flex-[2]">
                  <p className="text-xs text-gray-450 leading-relaxed font-medium">
                    Tu bot funcionará sólo para los administradores de bots. Activa esta opción si estás construyendo tu bot y no quieres que los que no son administradores usen el bot
                  </p>
                </div>
              </div>

              <div className="bg-white border border-gray-150 p-6 rounded-2xl flex items-center justify-between shadow-lg gap-6">
                <div className="w-[30%] shrink-0">
                  <h3 className="text-xs font-bold text-gray-900 mb-1">Actualizar Datos</h3>
                </div>
                <div className="flex-1 max-w-[240px]">
                  <button
                    type="button"
                    disabled={cacheRefreshing}
                    onClick={async () => {
                      if (!confirm('¿Estás seguro de que deseas actualizar los datos? Se traerá todo de nuevo desde el servidor sin perder tus conversaciones ni mensajes.')) return
                      setCacheRefreshing(true)
                      try {
                        await refreshFromServer()
                      } finally {
                        setCacheRefreshing(false)
                      }
                    }}
                    className="bg-[#d97706] hover:bg-amber-650 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold text-xs px-6 py-2.5 rounded-xl shadow transition-colors block text-center w-full"
                  >
                    {cacheRefreshing ? 'Actualizando…' : 'Actualizar Datos'}
                  </button>
                </div>
                <div className="flex-[2]">
                  <p className="text-xs text-gray-450 leading-relaxed font-medium">
                    Vuelve a traer bots, flujos, contactos, conversaciones y mensajes directamente desde el servidor — sin borrar nada local primero, así que tus conversaciones no desaparecen mientras se actualiza.
                  </p>
                </div>
              </div>

              <div className="bg-white border border-gray-150 p-6 rounded-2xl flex items-center justify-between shadow-lg gap-6">
                <div className="w-[30%] shrink-0">
                  <h3 className="text-xs font-bold text-gray-900 mb-1">Borrar Cuenta</h3>
                </div>
                <div className="flex-1 max-w-[240px]">
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm('¿Está seguro de que desea eliminar la cuenta y todos los datos asociados? Esta acción no se puede deshacer.')) {
                        alert('Su cuenta se programó para ser borrada en 24 horas.')
                      }
                    }}
                    className="bg-[#dc2626] hover:bg-red-500 text-white font-bold text-xs px-6 py-2.5 rounded-xl shadow transition-colors block text-center"
                  >
                    Eliminar
                  </button>
                </div>
                <div className="flex-[2]">
                  <p className="text-xs text-gray-450 leading-relaxed font-medium">
                    Todos sus datos asociados a este chatbot serán borrados en 24 horas
                  </p>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-2.5 rounded-xl text-xs font-bold shadow-lg shadow-indigo-500/20 transition-all"
                >
                  <Save size={14} />
                  Guardar Cambios
                </button>
              </div>

              <div className="pt-8 border-t border-gray-150 flex flex-col items-center gap-4 text-xs font-medium select-none">
                <div className="flex gap-6 text-indigo-650">
                  <button type="button" onClick={() => {
                    const name = prompt('Ingresa el nuevo nombre de la cuenta:')
                    if (name) alert(`Cuenta renombrada a: ${name}`)
                  }} className="hover:underline">
                    Renombrar cuenta
                  </button>
                  <button type="button" onClick={() => alert('Función para cambiar logotipo de cuenta en construcción.')} className="hover:underline">
                    Cambiar logotipo de cuenta
                  </button>
                </div>
                <div className="flex flex-col items-center gap-1.5 text-gray-450 text-[11px] font-mono">
                  <span>ID de cuenta: {activeBot?.id || '—'}</span>
                </div>
              </div>

            </div>
          )}

          {activeTab === 'canales' && (
            <div className="w-full max-w-4xl space-y-4 overflow-hidden">
              <h2 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-gray-500 sm:text-xs">Canales de Chat Disponibles</h2>

              {[
                { key: 'messenger', label: 'Facebook Messenger', icon: Facebook, color: 'text-blue-600 bg-blue-50 border-blue-100', desc: 'Envía y recibe mensajes automatizados en tus páginas comerciales de Facebook.' },
                { key: 'whatsapp', label: 'WhatsApp', icon: WhatsAppIcon, color: 'text-emerald-600 bg-emerald-50 border-emerald-100', desc: 'Conéctate mediante WhatsApp Cloud API oficial para automatizar respuestas masivas.' },
                { key: 'instagram', label: 'Instagram', icon: Instagram, color: 'text-pink-600 bg-pink-50 border-pink-100', desc: 'Responde a DMs de Instagram y menciones en historias de forma inteligente.' },
                { key: 'telegram', label: 'Telegram', icon: Send, color: 'text-sky-600 bg-sky-50 border-sky-100', desc: 'Vincula bots de Telegram creados vía BotFather con tus flujos visuales.' },
                { key: 'email', label: 'Email', icon: Mail, color: 'text-amber-600 bg-amber-50 border-amber-100', desc: 'Conecta una cuenta de correo (IMAP/SMTP) para recibir y responder correos automáticamente.' },
                { key: 'voice', label: 'Llamadas (Twilio)', icon: Phone, color: 'text-red-600 bg-red-50 border-red-100', desc: 'Conmutador telefónico: un número de negocio que hace sonar a todos tus administradores a la vez, con llamadas salientes, grabación e historial.' }
              ].map((channel) => {
                const Icon = channel.icon
                const hasRequiredConnection = channel.key === 'messenger'
                  ? Boolean(connectedFacebookPageName)
                  : channel.key === 'whatsapp'
                    ? Boolean(connectedWhatsAppPhoneNumber)
                    : channel.key === 'instagram'
                      ? Boolean(connectedInstagramProfileName)
                      : channel.key === 'telegram'
                        ? Boolean(connectedTelegramBotUsername)
                        : channel.key === 'email'
                          ? Boolean(connectedEmailAddress)
                          : channel.key === 'voice'
                            ? Boolean(connectedVoicePhoneNumber)
                            : true
                const isEnabled = Boolean(activeChannels[channel.key] && hasRequiredConnection)

                return (
                  <div key={channel.key} className="flex min-w-0 flex-col gap-4 sm:flex-wrap rounded-2xl border border-gray-150 bg-white p-4 shadow transition-colors hover:border-gray-200 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:p-5">
                    <div className="flex min-w-0 items-start gap-3 sm:items-center sm:gap-4">
                      <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${channel.color}`}>
                        <Icon size={18} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="text-sm font-bold text-gray-900 sm:text-xs">{channel.label}</h4>
                        <p className="mt-1 max-w-xl text-xs font-medium leading-5 text-gray-600 sm:mt-0.5 sm:text-[11px] sm:leading-relaxed sm:text-gray-450">{channel.desc}</p>
                        {channel.key === 'messenger' && connectedFacebookPageName && (
                          <div className="mt-2 flex max-w-full items-start gap-1.5 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-1.5 text-[10px] font-semibold leading-4 text-emerald-700 sm:w-max sm:items-center sm:py-1">
                            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500 sm:mt-0" />
                            <span className="min-w-0 break-words">Página vinculada: <strong>{connectedFacebookPageName}</strong></span>
                          </div>
                        )}
                        {channel.key === 'whatsapp' && connectedWhatsAppPhoneNumber && (
                          <div className="mt-2 flex max-w-full items-start gap-1.5 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-1.5 text-[10px] font-semibold leading-4 text-emerald-700 sm:w-max sm:items-center sm:py-1">
                            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500 sm:mt-0" />
                            <span className="min-w-0 break-words">Número vinculado: <strong>{connectedWhatsAppPhoneNumber}</strong></span>
                          </div>
                        )}
                        {channel.key === 'instagram' && connectedInstagramProfileName && (
                          <div className="mt-2 flex max-w-full items-start gap-1.5 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-1.5 text-[10px] font-semibold leading-4 text-emerald-700 sm:w-max sm:items-center sm:py-1">
                            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500 sm:mt-0" />
                            <span className="min-w-0 break-words">Cuenta vinculada: <strong>{connectedInstagramProfileName}</strong></span>
                          </div>
                        )}
                        {channel.key === 'instagram' && instagramConnectionError && !connectedInstagramProfileName && (
                          <div className="mt-2 max-w-xl rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-[10px] font-semibold leading-4 text-red-700">
                            {instagramConnectionError}
                          </div>
                        )}
                        {channel.key === 'telegram' && connectedTelegramBotUsername && (
                          <div className="mt-2 flex max-w-full items-start gap-1.5 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-1.5 text-[10px] font-semibold leading-4 text-emerald-700 sm:w-max sm:items-center sm:py-1">
                            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500 sm:mt-0" />
                            <span className="min-w-0 break-words">Bot vinculado: <strong>@{connectedTelegramBotUsername}</strong></span>
                          </div>
                        )}
                        {channel.key === 'email' && connectedEmailAddress && (
                          <div className="mt-2 flex max-w-full items-start gap-1.5 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-1.5 text-[10px] font-semibold leading-4 text-emerald-700 sm:w-max sm:items-center sm:py-1">
                            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500 sm:mt-0" />
                            <span className="min-w-0 break-words">Correo vinculado: <strong>{connectedEmailAddress}</strong></span>
                          </div>
                        )}
                        {channel.key === 'email' && connectedEmailAddress && (
                          <div className="mt-2 max-w-xl rounded-lg border border-gray-150 bg-gray-50 px-2.5 py-2">
                            <ToggleRow
                              label="Responder correos automáticamente con IA"
                              checked={emailAiRepliesEnabled}
                              onChange={(v) => {
                                setEmailAiRepliesEnabled(v)
                                updateBotSettings(activeBot.id, { emailAiRepliesEnabled: v })
                              }}
                            />
                            <p className="mt-1 text-[10px] leading-4 text-gray-450">
                              {emailAiRepliesEnabled
                                ? 'El bot contesta los correos nuevos automáticamente (salvo los que detecte como spam).'
                                : 'Los correos nuevos se guardan y aparecen en el Inbox, pero el bot no contesta — tiene que responder un humano.'}
                            </p>
                          </div>
                        )}
                        {channel.key === 'email' && emailError && !connectedEmailAddress && (
                          <div className="mt-2 max-w-xl rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-[10px] font-semibold leading-4 text-red-700">
                            {emailError}
                          </div>
                        )}
                        {channel.key === 'voice' && connectedVoicePhoneNumber && (
                          <div className="mt-2 flex max-w-full items-start gap-1.5 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-1.5 text-[10px] font-semibold leading-4 text-emerald-700 sm:w-max sm:items-center sm:py-1">
                            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500 sm:mt-0" />
                            <span className="min-w-0 break-words">Número vinculado: <strong>{connectedVoicePhoneNumber}</strong></span>
                          </div>
                        )}
                        {channel.key === 'voice' && voiceError && !connectedVoicePhoneNumber && (
                          <div className="mt-2 max-w-xl rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-[10px] font-semibold leading-4 text-red-700">
                            {voiceError}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex min-w-0 flex-col gap-3 border-t border-gray-100 pt-3 sm:shrink-0 sm:flex-row sm:items-center sm:gap-4 sm:border-0 sm:pt-0">
                      {['messenger', 'whatsapp', 'instagram', 'telegram', 'email', 'voice'].includes(channel.key) && (
                        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              if (channel.key === 'instagram') setInstagramConnectionError('')
                              if (channel.key === 'telegram') {
                                setTelegramTab('new')
                                setTelegramTokenInput('')
                                setTelegramError('')
                                setShowTelegramModal(true)
                                return
                              }
                              if (channel.key === 'email') {
                                setEmailFormAddress(connectedEmailAddress || '')
                                setEmailFormPassword('')
                                setEmailError('')
                                setShowEmailModal(true)
                                return
                              }
                              if (channel.key === 'voice') {
                                setVoiceFormAccountSid('')
                                setVoiceFormAuthToken('')
                                setVoiceFormPhoneNumber(connectedVoicePhoneNumber || '')
                                setVoiceError('')
                                setShowVoiceModal(true)
                                return
                              }
                              setConfiguringChannel(channel.key as any)
                              setFacebookLoginStep('login')
                              setSelectedFacebookPage(null)
                              setShowFacebookModal(true)
                            }}
                            className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl border border-gray-150 bg-gray-50 px-3 text-[11px] font-bold text-gray-700 transition-colors hover:border-gray-200 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 sm:min-h-0 sm:flex-none sm:py-1.5 sm:text-[10px]"
                          >
                            <Settings size={11} />
                            {((channel.key === 'messenger' && connectedFacebookPageName) ||
                              (channel.key === 'whatsapp' && connectedWhatsAppPhoneNumber) ||
                              (channel.key === 'instagram' && connectedInstagramProfileName) ||
                              (channel.key === 'telegram' && connectedTelegramBotUsername) ||
                              (channel.key === 'email' && connectedEmailAddress) ||
                              (channel.key === 'voice' && connectedVoicePhoneNumber))
                              ? 'Cambiar' : 'Configurar'}
                          </button>
                          {channel.key === 'whatsapp' && connectedWhatsAppPhoneNumber && (
                            <button
                              type="button"
                              onClick={async () => {
                                setShowTemplatesModal(true)
                                setTemplatesLoading(true)
                                setTemplatesError('')
                                try {
                                  const res = await fetch(`/api/whatsapp/templates?botId=${activeBot.id}`)
                                  const data = await res.json()
                                  if (!res.ok) throw new Error(data.error || 'No se pudieron obtener las plantillas.')
                                  setTemplatesList(data.templates || [])
                                } catch (err: any) {
                                  setTemplatesError(err.message || 'No se pudieron obtener las plantillas.')
                                } finally {
                                  setTemplatesLoading(false)
                                }
                              }}
                              className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl border border-gray-150 bg-gray-50 px-3 text-[11px] font-bold text-gray-700 transition-colors hover:border-gray-200 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 sm:min-h-0 sm:flex-none sm:py-1.5 sm:text-[10px]"
                            >
                              <FileText size={11} />
                              Plantillas
                            </button>
                          )}
                          {((channel.key === 'messenger' && connectedFacebookPageName) ||
                            (channel.key === 'whatsapp' && connectedWhatsAppPhoneNumber) ||
                            (channel.key === 'instagram' && connectedInstagramProfileName) ||
                            (channel.key === 'telegram' && connectedTelegramBotUsername) ||
                            (channel.key === 'email' && connectedEmailAddress) ||
                            (channel.key === 'voice' && connectedVoicePhoneNumber)) && (
                            <button
                              type="button"
                              onClick={() => {
                                if (confirm(`¿Estás seguro de que deseas desconectar el canal ${channel.label}?`)) {
                                  if (channel.key === 'messenger') {
                                    setConnectedFacebookPageName(null)
                                    setConnectedFacebookPageId('')
                                    setConnectedFacebookPageToken('')
                                    updateBotSettings(activeBot.id, {
                                      connectedFacebookPageName: null,
                                      connectedFacebookPageId: '',
                                      connectedFacebookPageToken: ''
                                    })
                                  } else if (channel.key === 'whatsapp') {
                                    setConnectedWhatsAppPhoneNumber(null)
                                    updateBotSettings(activeBot.id, {
                                      connectedWhatsAppPhoneNumber: null,
                                      connectedWhatsAppPhoneId: '',
                                      connectedWhatsAppWabaId: '',
                                      connectedWhatsAppToken: ''
                                    })
                                  } else if (channel.key === 'instagram') {
                                    setConnectedInstagramProfileName(null)
                                    updateBotSettings(activeBot.id, {
                                      connectedInstagramProfileName: null,
                                      connectedInstagramUsername: '',
                                      connectedInstagramProfilePicture: '',
                                      connectedInstagramId: '',
                                      connectedInstagramPageId: '',
                                      connectedInstagramToken: '',
                                      instagramAuthMode: '',
                                      instagramTokenExpiresAt: null
                                    })
                                  } else if (channel.key === 'telegram') {
                                    setConnectedTelegramBotUsername(null)
                                    updateBotSettings(activeBot.id, {
                                      connectedTelegramBotUsername: null,
                                      connectedTelegramBotId: '',
                                      connectedTelegramToken: ''
                                    })
                                  } else if (channel.key === 'email') {
                                    setConnectedEmailAddress(null)
                                    updateBotSettings(activeBot.id, { connectedEmailAddress: null })
                                  } else if (channel.key === 'voice') {
                                    setConnectedVoicePhoneNumber(null)
                                    updateBotSettings(activeBot.id, { connectedVoicePhoneNumber: null })
                                  }
                                  setSavedMessage('Canal desconectado.')
                                  setTimeout(() => setSavedMessage(''), 3000)
                                }
                              }}
                              className="min-h-11 flex-1 rounded-xl border border-red-200 bg-red-50 px-3 text-[11px] font-bold text-red-600 transition-colors hover:border-red-300 hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/30 sm:min-h-0 sm:flex-none sm:py-1.5 sm:text-[10px]"
                            >
                              Desconectar
                            </button>
                          )}
                        </div>
                      )}
                      <div className="flex min-h-11 items-center justify-between gap-3 rounded-xl bg-gray-50 px-3 sm:min-h-0 sm:justify-end sm:bg-transparent sm:px-0">
                        <span className={`rounded-full border px-2 py-1 text-[9px] font-bold ${
                          isEnabled ? 'border-indigo-500/30 bg-indigo-500/20 text-indigo-650' : 'border-gray-150 bg-gray-100 text-gray-500'
                        }`}>
                          {isEnabled ? 'Activo' : 'Desactivado'}
                        </span>
                        <label className="relative inline-flex h-11 min-w-11 cursor-pointer items-center justify-end sm:h-auto sm:min-w-0" aria-label={`${isEnabled ? 'Desactivar' : 'Activar'} ${channel.label}`}>
                          <input
                            type="checkbox"
                            checked={isEnabled}
                            disabled={!hasRequiredConnection}
                            onChange={(e) => {
                              if (!hasRequiredConnection) {
                                if (channel.key === 'instagram') {
                                  setInstagramConnectionError('Conecta primero una cuenta profesional de Instagram antes de activar el canal.')
                                }
                                return
                              }
                              const updated = { ...activeChannels, [channel.key]: e.target.checked }
                              setActiveChannels(updated)
                              if (activeBot) {
                                updateBotSettings(activeBot.id, { ...activeBot.settings, activeChannels: updated })
                              }
                            }}
                            className="peer sr-only"
                          />
                          <div className="w-9 h-5 bg-gray-200 rounded-full peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-500/40 peer-focus-visible:ring-offset-2 peer-checked:after:translate-x-full peer-checked:after:border-white peer-disabled:cursor-not-allowed peer-disabled:opacity-50 after:content-[''] after:absolute after:top-[14px] sm:after:top-[2px] after:left-[10px] sm:after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600"></div>
                        </label>
                      </div>
                    </div>
                    {channel.key === 'whatsapp' && connectedWhatsAppPhoneNumber && activeBot?.id && (
                      <div className="w-full sm:basis-full">
                        <WhatsAppNumberStatus botId={activeBot.id} />
                        <WhatsAppGroupsPanel botId={activeBot.id} admins={Array.isArray(activeBot.settings?.admins) ? activeBot.settings.admins : []} />
                      </div>
                    )}
                  </div>
                )
              })}

              <div className="flex justify-end pt-2 sm:pt-4">
                <button
                  type="submit"
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 text-xs font-bold text-white shadow-lg shadow-indigo-500/20 transition-colors hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 focus-visible:ring-offset-2 sm:w-auto"
                >
                  <Save size={14} />
                  Guardar Canales Activos
                </button>
              </div>

              <div className="pt-8 border-t border-gray-150">
                <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-5 font-semibold">
                  Automatizaciones Especiales de Canales
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

                  <div
                    onClick={() => handleOpenAutomationModal('fb_comments')}
                    className="bg-white border border-gray-150 p-6 rounded-3xl shadow-lg hover:border-gray-200 transition-all cursor-pointer flex flex-col items-center text-center justify-between min-h-[220px] group hover:shadow-2xl hover:shadow-indigo-500/5 hover:-translate-y-0.5 relative"
                  >
                    <div className="flex flex-col items-center">
                      <div className="w-14 h-14 bg-[#FFD400] rounded-full flex items-center justify-center shadow-md mb-4 shrink-0 transition-transform group-hover:scale-105">
                        <Facebook className="text-gray-900" size={24} fill="currentColor" />
                      </div>
                      <h4 className="text-xs font-bold text-gray-900 mb-2">Automatizaciones de Comentarios de Facebook</h4>
                      <p className="text-[10px] text-gray-455 leading-relaxed font-semibold">
                        Obtenga más clientes y cree su lista de Messenger más rápido respondiendo automáticamente a los comentarios de Facebook.
                      </p>
                    </div>
                    <div className="w-full flex justify-end mt-4">
                      <span className="text-gray-300 group-hover:text-indigo-600 transition-colors font-bold text-sm">→</span>
                    </div>
                  </div>

                  <div
                    onClick={() => handleOpenAutomationModal('ig_comments')}
                    className="bg-white border border-gray-150 p-6 rounded-3xl shadow-lg hover:border-gray-200 transition-all cursor-pointer flex flex-col items-center text-center justify-between min-h-[220px] group hover:shadow-2xl hover:shadow-indigo-500/5 hover:-translate-y-0.5 relative"
                  >
                    <div className="flex flex-col items-center">
                      <div className="w-14 h-14 bg-[#FFD400] rounded-full flex items-center justify-center shadow-md mb-4 shrink-0 transition-transform group-hover:scale-105">
                        <Instagram className="text-gray-900" size={24} />
                      </div>
                      <h4 className="text-xs font-bold text-gray-900 mb-2">Automatizaciones de Comentarios de Instagram</h4>
                      <p className="text-[10px] text-gray-455 leading-relaxed font-semibold">
                        Obtenga más clientes y cree su lista de Instagram más rápido respondiendo automáticamente a los comentarios de Instagram.
                      </p>
                    </div>
                    <div className="w-full flex justify-end mt-4">
                      <span className="text-gray-300 group-hover:text-indigo-600 transition-colors font-bold text-sm">→</span>
                    </div>
                  </div>

                  <div
                    onClick={() => handleOpenAutomationModal('ig_stories')}
                    className="bg-white border border-gray-150 p-6 rounded-3xl shadow-lg hover:border-gray-200 transition-all cursor-pointer flex flex-col items-center text-center justify-between min-h-[220px] group hover:shadow-2xl hover:shadow-indigo-500/5 hover:-translate-y-0.5 relative"
                  >
                    <div className="flex flex-col items-center">
                      <div className="w-14 h-14 bg-[#FFD400] rounded-full flex items-center justify-center shadow-md mb-4 shrink-0 transition-transform group-hover:scale-105">
                        <Instagram className="text-gray-900" size={24} />
                      </div>
                      <h4 className="text-xs font-bold text-gray-900 mb-2">Automatizaciones de Historias de Instagram</h4>
                      <p className="text-[10px] text-gray-455 leading-relaxed font-semibold">
                        Construya relaciones más sólidas con sus seguidores respondiendo automáticamente a las personas que respondieron a sus historias.
                      </p>
                    </div>
                    <div className="w-full flex justify-end mt-4">
                      <span className="text-gray-300 group-hover:text-indigo-600 transition-colors font-bold text-sm">→</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'integraciones' && (
            <div className="max-w-4xl space-y-4">
              <h2 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2 font-semibold">Conectar Servicios e Inteligencia Artificial</h2>

              <LicenciaCard isSuperAdmin={isSuperAdminEmail(currentUserEmail)} onChange={setLicencia} />

              {planAccess.can('api') ? (
              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-gray-200 bg-[#f8f9fa] text-gray-650 shrink-0">
                      <Code size={18} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-gray-900">ChatbotProIA Token de acceso a la API</h4>
                      <p className="text-[11px] text-gray-450 leading-relaxed font-medium mt-0.5">Permite realizar integraciones personalizadas por HTTP enviando y recibiendo webhooks.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowToken(!showToken)}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    {showToken ? 'Ocultar' : 'Configurar'}
                  </button>
                </div>
                {showToken && (
                  <div className="pt-2 border-t border-gray-150 space-y-2">
                    {chatbotToken ? (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          readOnly
                          value={chatbotToken}
                          className="flex-1 bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(chatbotToken)
                            alert('Token de API copiado al portapapeles.')
                          }}
                          className="bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold text-xs px-4 rounded-xl border border-gray-200 transition-colors"
                        >
                          Copiar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm('Esto reemplaza el token actual — cualquier integración que ya lo use dejará de funcionar hasta que la actualices con el nuevo. ¿Continuar?')) {
                              handleGenerateToken()
                            }
                          }}
                          className="bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold text-xs px-4 rounded-xl border border-gray-200 transition-colors shrink-0"
                        >
                          Regenerar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleGenerateToken}
                        className="bg-indigo-650 hover:bg-indigo-700 text-white font-bold text-xs px-4 py-2 rounded-xl transition-colors"
                      >
                        Generar Token de Acceso
                      </button>
                    )}
                    <p className="text-[10px] text-gray-450 font-medium">Recuerda hacer clic en "Guardar Cambios" para que el token quede activo.</p>
                  </div>
                )}
              </div>
              ) : (
                <PlanLocked feature="api" compact />
              )}

              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-purple-200 bg-purple-50 text-purple-600 shrink-0">
                      <Sparkles size={18} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-gray-900">OpenAI ChatGPT</h4>
                      <p className="text-[11px] text-gray-455 leading-relaxed font-medium mt-0.5">Conecta modelos inteligentes GPT-4o y GPT-4o-mini a tu bloque de Respuesta IA.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowKeyOpenAI(!showKeyOpenAI)}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    {showKeyOpenAI ? 'Ocultar' : 'Configurar'}
                  </button>
                </div>
                {showKeyOpenAI && (
                  <div className="pt-2 border-t border-gray-150 space-y-2">
                    <label className="text-[9px] uppercase font-bold text-gray-450 tracking-wider">OpenAI API Key</label>
                    <input
                      type="password"
                      value={openaiKey}
                      onChange={(e) => setOpenaiKey(e.target.value)}
                      placeholder="sk-proj-..."
                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-blue-200 bg-blue-50 text-blue-600 shrink-0">
                      <Sparkles size={18} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-gray-900">Google Gemini</h4>
                      <p className="text-[11px] text-gray-450 leading-relaxed font-medium mt-0.5">Conecta Gemini 1.5 Pro y Flash para interactuar cognitivamente.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowKeyGemini(!showKeyGemini)}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    {showKeyGemini ? 'Ocultar' : 'Configurar'}
                  </button>
                </div>
                {showKeyGemini && (
                  <div className="pt-2 border-t border-gray-150 space-y-2">
                    <label className="text-[9px] uppercase font-bold text-gray-450 tracking-wider">Gemini API Key</label>
                    <input
                      type="password"
                      value={geminiKey}
                      onChange={(e) => setGeminiKey(e.target.value)}
                      placeholder="AIzaSy..."
                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-yellow-200 bg-yellow-50 text-yellow-600 shrink-0">
                      <Sparkles size={18} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-gray-900">Claude AI</h4>
                      <p className="text-[11px] text-gray-455 leading-relaxed font-medium mt-0.5">Integra modelos Anthropic Claude 3.5 Sonnet para razonamientos de código y complejos.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowKeyClaude(!showKeyClaude)}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    {showKeyClaude ? 'Ocultar' : 'Configurar'}
                  </button>
                </div>
                {showKeyClaude && (
                  <div className="pt-2 border-t border-gray-150 space-y-2">
                    <label className="text-[9px] uppercase font-bold text-gray-450 tracking-wider">Anthropic Claude API Key</label>
                    <input
                      type="password"
                      value={claudeKey}
                      onChange={(e) => setClaudeKey(e.target.value)}
                      placeholder="sk-ant-..."
                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-gray-200 bg-[#f8f9fa] text-gray-650 shrink-0">
                      <Sparkles size={18} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-gray-900">xAI</h4>
                      <p className="text-[11px] text-gray-450 leading-relaxed font-medium mt-0.5">Conecta modelos Grok de xAI para consultas integradas en tiempo real.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowKeyXAI(!showKeyXAI)}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    {showKeyXAI ? 'Ocultar' : 'Configurar'}
                  </button>
                </div>
                {showKeyXAI && (
                  <div className="pt-2 border-t border-gray-150 space-y-2">
                    <label className="text-[9px] uppercase font-bold text-gray-450 tracking-wider">xAI API Key</label>
                    <input
                      type="password"
                      value={xaiKey}
                      onChange={(e) => setXaiKey(e.target.value)}
                      placeholder="xai-..."
                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-sky-200 bg-sky-50 text-sky-600 shrink-0">
                      <Sparkles size={18} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-gray-900">DeepSeek</h4>
                      <p className="text-[11px] text-gray-450 leading-relaxed font-medium mt-0.5">Integra modelos de razonamiento profundo DeepSeek-R1 y DeepSeek-Chat.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowKeyDeepseek(!showKeyDeepseek)}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    {showKeyDeepseek ? 'Ocultar' : 'Configurar'}
                  </button>
                </div>
                {showKeyDeepseek && (
                  <div className="pt-2 border-t border-gray-150 space-y-2">
                    <label className="text-[9px] uppercase font-bold text-gray-450 tracking-wider">DeepSeek API Key</label>
                    <input
                      type="password"
                      value={deepseekKey}
                      onChange={(e) => setDeepseekKey(e.target.value)}
                      placeholder="ds-..."
                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-blue-200 bg-blue-50 text-blue-600 shrink-0">
                      <Activity size={18} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-gray-900">Seguimiento de Conversiones de Facebook</h4>
                      <p className="text-[11px] text-gray-455 leading-relaxed font-medium mt-0.5">Envía conversiones de leads e interacciones directamente a tu Meta Pixel.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const pixel = prompt('Ingresa tu Facebook Pixel ID:', fbPixelId)
                      if (pixel !== null) {
                        setFbPixelId(pixel)
                        alert('Pixel ID guardado correctamente.')
                      }
                    }}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    Configurar
                  </button>
                </div>
              </div>

              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-emerald-200 bg-emerald-50 text-emerald-600 shrink-0">
                      <FileSpreadsheet size={18} />
                    </div>
                    <div className="text-left">
                      <h4 className="text-xs font-bold text-gray-900">Google Sheets</h4>
                      <p className="text-[11px] text-gray-455 leading-relaxed font-medium mt-0.5">Exporta automáticamente los datos del contacto y respuestas del chatbot a tus hojas de cálculo.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowKeyGoogleSheets(!showKeyGoogleSheets)}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    {showKeyGoogleSheets ? 'Ocultar' : 'Configurar'}
                  </button>
                </div>
                {showKeyGoogleSheets && (
                  <div className="pt-3 border-t border-gray-150 space-y-4 text-left">

                    {sheetsBanner && (
                      <div className={`p-3 rounded-xl text-[10px] font-semibold ${sheetsBanner.type === 'success' ? 'bg-emerald-50 border border-emerald-100 text-emerald-800' : 'bg-red-50 border border-red-100 text-red-700'}`}>
                        {sheetsBanner.text}
                      </div>
                    )}
                    <div className="space-y-2">
                      <p className="text-xs font-bold text-gray-800">Cuenta de Google vinculada a este bot</p>
                      <div className="border border-gray-150 rounded-xl overflow-hidden">
                        <table className="w-full text-[10px]">
                          <thead>
                            <tr className="bg-[#f8f9fa] text-gray-500 uppercase">
                              <th className="text-left font-bold px-2.5 py-2">Email</th>
                              <th className="text-right font-bold px-2.5 py-2">Conectado</th>
                            </tr>
                          </thead>
                          <tbody>
                            {sheetsConnectionsLoading && (
                              <tr><td colSpan={2} className="text-center py-3 text-gray-400">Cargando…</td></tr>
                            )}
                            {!sheetsConnectionsLoading && sheetsConnections.length === 0 && (
                              <tr><td colSpan={2} className="text-center py-3 text-gray-400 italic">Sin cuenta conectada — Sheets usa la cuenta de servicio compartida por defecto.</td></tr>
                            )}
                            {sheetsConnections.map((c) => (
                              <tr key={c.id} className="border-t border-gray-100 group">
                                <td className="px-2.5 py-2 text-gray-700 font-medium">{c.email}</td>
                                <td className="px-2.5 py-2 text-right">
                                  <button
                                    onClick={() => handleDisconnectSheets(c.id)}
                                    className="text-red-400 hover:text-red-600 font-bold opacity-0 group-hover:opacity-100 transition-opacity"
                                  >
                                    Desconectar
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <a
                        href={`/api/google-sheets/connect?botId=${activeBot?.id || ''}`}
                        className="w-full block text-center py-2 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
                      >
                        {sheetsConnections.length > 0 ? 'Vincular otra cuenta de Google' : 'Vincular cuenta de Google'}
                      </a>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center gap-1 text-[11px] text-gray-400 font-semibold select-none">
                        <span>Ajustes</span><span>/</span>
                        <span>Integraciones</span><span>/</span>
                        <span className="text-gray-300">...</span>
                      </div>
                      <div className="flex justify-between items-center select-none pt-0.5">
                        <h3 className="text-xl font-bold text-gray-800 tracking-tight">Hoja de cálculo</h3>
                        <button
                          type="button"
                          onClick={() => setShowAddSheetModal(true)}
                          className="bg-[#FFD400] hover:bg-[#E2B20F] text-black font-bold text-xs px-6 py-2.5 rounded-xl transition-all shadow-sm"
                        >
                          Crear Nuevo
                        </button>
                      </div>
                    </div>

                    <div className="overflow-hidden border border-gray-150 rounded-2xl bg-white shadow-sm">
                      <table className="min-w-full divide-y divide-gray-150 text-xs">
                        <thead className="bg-white text-[11px] font-bold text-gray-900 border-b border-gray-100">
                          <tr>
                            <th className="px-5 py-4 font-bold text-center w-1/3">Nombre</th>
                            <th className="px-5 py-4 font-bold text-center">link</th>
                            <th className="px-5 py-4 w-12"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-150 bg-white">
                          {googleSheetsList.length === 0 ? (
                            <tr>
                              <td colSpan={3} className="px-5 py-12 text-center text-gray-400 italic">No hay hojas de cálculo agregadas aún.</td>
                            </tr>
                          ) : (
                            googleSheetsList.map((sheet) => (
                              <tr key={sheet.id} className="hover:bg-gray-50/50">
                                <td className="px-5 py-4 font-bold text-gray-900 text-center uppercase tracking-wide">{sheet.name}</td>
                                <td className="px-5 py-4 text-gray-500 font-mono break-all max-w-[360px] text-center">
                                  <a href={sheet.url} target="_blank" rel="noopener noreferrer" className="hover:underline text-gray-500 font-medium">
                                    {sheet.url}
                                  </a>
                                </td>
                                <td className="px-5 py-4 text-center relative">
                                  <div className="relative inline-block text-left">
                                    <button
                                      type="button"
                                      onClick={() => setActiveSheetMenuId(activeSheetMenuId === sheet.id ? null : sheet.id)}
                                      className="text-gray-400 hover:text-gray-600 transition-colors p-1"
                                    >
                                      <MoreVertical size={16} />
                                    </button>
                                    {activeSheetMenuId === sheet.id && (
                                      <>
                                        <div className="fixed inset-0 z-10" onClick={() => setActiveSheetMenuId(null)} />
                                        <div className="absolute right-0 mt-1 w-28 bg-white border border-gray-150 rounded-xl shadow-lg z-20 py-1 text-left">
                                          <button
                                            type="button"
                                            onClick={() => { handleDeleteSheet(sheet.id); setActiveSheetMenuId(null) }}
                                            className="w-full text-left px-3 py-2 text-xs font-semibold text-red-500 hover:bg-red-50 transition-colors flex items-center gap-1.5"
                                          >
                                            <Trash2 size={12} />
                                            Eliminar
                                          </button>
                                        </div>
                                      </>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    {showAddSheetModal && (
                      <div className="fixed inset-0 bg-black/60 backdrop-blur-[2px] z-[9999] flex items-center justify-center p-4">
                        <div className="bg-white rounded-2xl w-[460px] flex flex-col shadow-2xl text-gray-800 border border-gray-200 overflow-hidden font-sans">
                          <div className="flex justify-between items-center px-6 py-5 border-b border-gray-100 shrink-0">
                            <span className="w-5" />
                            <h3 className="text-sm font-bold text-gray-700 mx-auto">Añadir Nuevo</h3>
                            <button type="button" onClick={() => setShowAddSheetModal(false)} className="text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-lg hover:bg-gray-100">
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" /></svg>
                            </button>
                          </div>
                          <div className="px-6 py-5 space-y-4 text-xs text-left">
                            <div className="space-y-1">
                              <label className="text-xs font-semibold text-gray-700 block">Nombre</label>
                              <input type="text" value={newSheetName} onChange={(e) => setNewSheetName(e.target.value)} placeholder="Ej: MAYORISTAS" className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-[#FFC915]" />
                            </div>
                            <div className="space-y-1">
                              <label className="text-xs font-semibold text-gray-700 block">Hoja de cálculo Enlace</label>
                              <input type="text" value={newSheetUrl} onChange={(e) => setNewSheetUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/..." className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-[#FFC915]" />
                            </div>
                          </div>
                          <div className="flex justify-between items-center px-6 py-4 border-t border-gray-100 bg-gray-50 shrink-0">
                            <button type="button" onClick={() => setShowAddSheetModal(false)} className="px-5 py-2.5 border border-gray-300 rounded-xl text-xs font-semibold text-gray-700 bg-white hover:bg-gray-50 transition-colors">Cancelar</button>
                            <button type="button" onClick={handleAddSheet} className="px-6 py-2.5 bg-[#FFC915] hover:bg-[#E2B20F] text-black font-bold text-xs rounded-xl shadow transition-colors">Continuar</button>
                          </div>
                        </div>
                      </div>
                    )}

                  </div>
                )}
              </div>

              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-amber-200 bg-amber-50 text-amber-600 shrink-0">
                      <Store size={18} />
                    </div>
                    <div className="text-left">
                      <h4 className="text-xs font-bold text-gray-900">PrestaShop</h4>
                      <p className="text-[11px] text-gray-455 leading-relaxed font-medium mt-0.5">Permite al bot consultar el estado real de un pedido y el stock/precio de productos de tu tienda en flujos, con las acciones "Buscar Pedido" y "Buscar Producto".</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowKeyPrestashop(!showKeyPrestashop)}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    {showKeyPrestashop ? 'Ocultar' : 'Configurar'}
                  </button>
                </div>
                {showKeyPrestashop && (
                  <div className="pt-2 border-t border-gray-150 space-y-3">
                    <div className="bg-amber-50/60 border border-amber-150 rounded-xl p-3 space-y-2">
                      <p className="text-[9px] uppercase font-bold text-amber-700 tracking-wider">Acceso que tendrá la IA (solo lectura)</p>
                      <div>
                        <p className="text-[10.5px] font-bold text-gray-650 mb-1">Pedidos — qué puede consultar y mencionar:</p>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                          <label className="flex items-center gap-1.5 text-[10.5px] text-gray-500 select-none">
                            <input type="checkbox" checked disabled className="rounded border-gray-300" />
                            Referencia del pedido
                          </label>
                          {[
                            { key: 'status', label: 'Estado' },
                            { key: 'total', label: 'Total pagado' },
                            { key: 'date', label: 'Fecha' },
                            { key: 'items', label: 'Artículos' },
                            { key: 'payment', label: 'Método de pago' },
                            { key: 'shipping', label: 'Costo de envío' },
                            { key: 'discount', label: 'Descuento aplicado' },
                            { key: 'note', label: 'Nota del pedido' }
                          ].map(f => (
                            <label key={f.key} className="flex items-center gap-1.5 text-[10.5px] text-gray-700 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={prestashopOrderFields[f.key] ?? false}
                                onChange={(e) => setPrestashopOrderFields(prev => ({ ...prev, [f.key]: e.target.checked }))}
                                className="rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                              />
                              {f.label}
                            </label>
                          ))}
                        </div>
                      </div>
                      <div className="pt-1 border-t border-amber-150/60">
                        <p className="text-[10.5px] font-bold text-gray-650 mb-1">Productos — qué puede consultar y mencionar:</p>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                          <label className="flex items-center gap-1.5 text-[10.5px] text-gray-500 select-none">
                            <input type="checkbox" checked disabled className="rounded border-gray-300" />
                            Nombre del producto
                          </label>
                          {[
                            { key: 'price', label: 'Precio' },
                            { key: 'stock', label: 'Existencias (stock)' },
                            { key: 'reference', label: 'Referencia / SKU' },
                            { key: 'description', label: 'Descripción corta' },
                            { key: 'manufacturer', label: 'Marca / Fabricante' },
                            { key: 'weight', label: 'Peso' },
                            { key: 'condition', label: 'Condición (nuevo/usado)' },
                            { key: 'availableForOrder', label: 'Disponible para pedido' },
                            { key: 'link', label: 'Enlace del producto' },
                            { key: 'bestSellers', label: 'Productos más vendidos' },
                            { key: 'categories', label: 'Categorías' }
                          ].map(f => (
                            <label key={f.key} className="flex items-center gap-1.5 text-[10.5px] text-gray-700 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={prestashopProductFields[f.key] ?? false}
                                onChange={(e) => setPrestashopProductFields(prev => ({ ...prev, [f.key]: e.target.checked }))}
                                className="rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                              />
                              {f.label}
                            </label>
                          ))}
                        </div>
                        <label className={`mt-1.5 flex items-center gap-1.5 pl-1 text-[10px] select-none ${prestashopProductFields.link ? 'text-gray-700 cursor-pointer' : 'text-gray-350 cursor-not-allowed'}`}>
                          <input
                            type="checkbox"
                            checked={prestashopProductFields.shortenLink ?? false}
                            disabled={!prestashopProductFields.link}
                            onChange={(e) => setPrestashopProductFields(prev => ({ ...prev, shortenLink: e.target.checked }))}
                            className="rounded border-gray-300 text-amber-600 focus:ring-amber-500 disabled:opacity-40"
                          />
                          Acortar el enlace (tinyurl.com)
                        </label>
                      </div>
                      <p className="text-[10px] text-gray-455 leading-relaxed pt-1 border-t border-amber-150/60">No puede crear, modificar ni cancelar pedidos, ni cambiar precios o stock — solo consulta información existente.</p>
                    </div>
                    <div>
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Prompt especial (líneas guía antes de responder con PrestaShop)</label>
                      <textarea
                        value={prestashopCustomPrompt}
                        onChange={(e) => setPrestashopCustomPrompt(e.target.value)}
                        placeholder='Ej. "Si hay poco stock (menos de 5), menciónalo para generar urgencia. Siempre da el precio con IVA incluido."'
                        rows={3}
                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 focus:outline-none resize-y"
                      />
                      <p className="text-[9.5px] text-gray-455 mt-1">Se aplica en cualquier flujo cuya acción "Respuesta con IA" tenga marcada la casilla de PrestaShop — no hace falta repetirlo en cada uno.</p>
                    </div>
                    <div>
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">URL de la tienda</label>
                      <input
                        type="text"
                        value={prestashopUrl}
                        onChange={(e) => { setPrestashopUrl(e.target.value); setPrestashopTestStatus('idle') }}
                        placeholder="https://mitienda.com"
                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Clave API (Webservice)</label>
                      <input
                        type="password"
                        value={prestashopApiKey}
                        onChange={(e) => { setPrestashopApiKey(e.target.value); setPrestashopTestStatus('idle') }}
                        placeholder="Clave generada en Parámetros avanzados → Webservice"
                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={handleTestPrestashopConnection}
                        disabled={prestashopTestStatus === 'testing'}
                        className="bg-white hover:bg-gray-50 text-gray-700 font-bold text-[10px] uppercase tracking-wider px-4 py-2 rounded-lg border border-gray-300 shadow-sm transition-all disabled:opacity-50"
                      >
                        {prestashopTestStatus === 'testing' ? 'Probando…' : 'Probar conexión'}
                      </button>
                      {prestashopTestStatus === 'success' && (
                        <span className="text-[10px] font-semibold text-emerald-600">{prestashopTestMessage}</span>
                      )}
                      {prestashopTestStatus === 'error' && (
                        <span className="text-[10px] font-semibold text-red-500">{prestashopTestMessage}</span>
                      )}
                    </div>
                    <p className="text-[10px] text-gray-400 leading-relaxed">
                      La clave se genera en tu panel de PrestaShop: Parámetros avanzados → Webservice → Añadir una nueva clave (con permisos de lectura sobre "orders" y "products"). Recuerda guardar con el botón "Guardar Integraciones" al final de la página.
                    </p>
                  </div>
                )}
              </div>

              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-rose-200 bg-rose-50 text-rose-600 shrink-0">
                      <Search size={18} />
                    </div>
                    <div className="text-left">
                      <h4 className="text-xs font-bold text-gray-900">Búsqueda de Imágenes (Serper)</h4>
                      <p className="text-[11px] text-gray-455 leading-relaxed font-medium mt-0.5">Credencial para que "Propuestas Visuales" (Centro de IA → Herramientas) busque imágenes reales en internet, opcionalmente limitado a Pinterest.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowKeyGoogleSearch(!showKeyGoogleSearch)}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    {showKeyGoogleSearch ? 'Ocultar' : 'Configurar'}
                  </button>
                </div>
                {showKeyGoogleSearch && (
                  <div className="pt-2 border-t border-gray-150 space-y-3">
                    <div className="bg-rose-50/60 border border-rose-150 rounded-xl p-3 space-y-1">
                      <p className="text-[10.5px] text-gray-650 leading-relaxed">Necesitas una cuenta gratis en <span className="font-bold">serper.dev</span> (2,500 búsquedas gratis, sin tarjeta) — copia tu API Key de su panel. Busca en Google Imágenes real; aquí se agrega el filtro a Pinterest si lo activas más abajo.</p>
                      <p className="text-[10px] text-gray-455 leading-relaxed">Serper cobra por búsqueda más allá de la cuota gratis. Las imágenes encontradas son de terceros — revisa los derechos antes de reenviarlas a un cliente como propuesta propia.</p>
                    </div>
                    <div>
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">API Key de Serper</label>
                      <input
                        type="password"
                        value={googleSearchApiKey}
                        onChange={(e) => { setGoogleSearchApiKey(e.target.value); setGoogleSearchTestStatus('idle') }}
                        placeholder="a1b2c3d4..."
                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={handleTestGoogleSearchConnection}
                        disabled={googleSearchTestStatus === 'testing'}
                        className="bg-white hover:bg-gray-50 text-gray-700 font-bold text-[10px] uppercase tracking-wider px-4 py-2 rounded-lg border border-gray-300 shadow-sm transition-all disabled:opacity-50"
                      >
                        {googleSearchTestStatus === 'testing' ? 'Probando…' : 'Probar conexión'}
                      </button>
                      {googleSearchTestStatus === 'success' && (
                        <span className="text-[10px] font-semibold text-emerald-600">{googleSearchTestMessage}</span>
                      )}
                      {googleSearchTestStatus === 'error' && (
                        <span className="text-[10px] font-semibold text-red-500">{googleSearchTestMessage}</span>
                      )}
                    </div>
                    <p className="text-[10px] text-gray-400 leading-relaxed">
                      Recuerda guardar con el botón "Guardar Integraciones" al final de la página.
                    </p>
                  </div>
                )}
              </div>

              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-sky-200 bg-sky-50 text-sky-600 shrink-0">
                      <Truck size={18} />
                    </div>
                    <div className="text-left">
                      <h4 className="text-xs font-bold text-gray-900">Skydropx</h4>
                      <p className="text-[11px] text-gray-455 leading-relaxed font-medium mt-0.5">Permite al bot cotizar y rastrear envíos reales en tus flujos, con las acciones "Cotizar Envío" y "Rastrear Envío".</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowKeySkydropx(!showKeySkydropx)}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    {showKeySkydropx ? 'Ocultar' : 'Configurar'}
                  </button>
                </div>
                {showKeySkydropx && (
                  <div className="pt-2 border-t border-gray-150 space-y-3">
                    <p className="text-[10px] text-gray-455 leading-relaxed bg-sky-50/60 border border-sky-150 rounded-xl p-3">Cotizar es una consulta de tarifas sin costo (confirmado con la documentación de Skydropx). El bot puede cotizar y rastrear envíos existentes — nunca puede comprar, generar guías ni cancelar envíos.</p>
                    <div>
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Client ID</label>
                      <input
                        type="text"
                        value={skydropxClientId}
                        onChange={(e) => { setSkydropxClientId(e.target.value); setSkydropxTestStatus('idle') }}
                        placeholder="Client ID de Skydropx"
                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Client Secret</label>
                      <input
                        type="password"
                        value={skydropxClientSecret}
                        onChange={(e) => { setSkydropxClientSecret(e.target.value); setSkydropxTestStatus('idle') }}
                        placeholder="Client Secret de Skydropx"
                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={handleTestSkydropxConnection}
                        disabled={skydropxTestStatus === 'testing'}
                        className="bg-white hover:bg-gray-50 text-gray-700 font-bold text-[10px] uppercase tracking-wider px-4 py-2 rounded-lg border border-gray-300 shadow-sm transition-all disabled:opacity-50"
                      >
                        {skydropxTestStatus === 'testing' ? 'Probando…' : 'Probar conexión'}
                      </button>
                      {skydropxTestStatus === 'success' && (
                        <span className="text-[10px] font-semibold text-emerald-600">{skydropxTestMessage}</span>
                      )}
                      {skydropxTestStatus === 'error' && (
                        <span className="text-[10px] font-semibold text-red-500">{skydropxTestMessage}</span>
                      )}
                    </div>
                    <p className="text-[10px] text-gray-400 leading-relaxed">
                      El Client ID y Client Secret se generan en tu panel de Skydropx: Conexiones → API.
                    </p>

                    <div className="pt-2 border-t border-gray-150 space-y-2">
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Punto de partida (dirección de origen)</label>
                      <p className="text-[10px] text-gray-400 leading-relaxed">Dirección de la sucursal/bodega desde donde se envía — Skydropx exige los 4 datos para cotizar. El bot siempre cotiza desde aquí, nunca se lo pregunta al cliente.</p>
                      <div className="grid grid-cols-2 gap-2">
                        <input type="text" value={skydropxOriginPostalCode} onChange={(e) => setSkydropxOriginPostalCode(e.target.value)} placeholder="Código postal (ej. 03300)" className="bg-[#f8f9fa] border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 focus:outline-none" />
                        <input type="text" value={skydropxOriginAreaLevel1} onChange={(e) => setSkydropxOriginAreaLevel1(e.target.value)} placeholder="Estado (ej. Ciudad de México)" className="bg-[#f8f9fa] border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 focus:outline-none" />
                        <input type="text" value={skydropxOriginAreaLevel2} onChange={(e) => setSkydropxOriginAreaLevel2(e.target.value)} placeholder="Municipio/Alcaldía (ej. Benito Juárez)" className="bg-[#f8f9fa] border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 focus:outline-none" />
                        <input type="text" value={skydropxOriginAreaLevel3} onChange={(e) => setSkydropxOriginAreaLevel3(e.target.value)} placeholder="Colonia (ej. Portales Norte)" className="bg-[#f8f9fa] border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 focus:outline-none" />
                      </div>
                    </div>

                    <div className="pt-2 border-t border-gray-150 space-y-2">
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Tamaños de caja disponibles</label>
                      {skydropxBoxSizes.length === 0 ? (
                        <p className="text-[10.5px] text-gray-400 italic">Sin tamaños de caja configurados.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {skydropxBoxSizes.map(box => (
                            <div key={box.id} className="flex items-center justify-between bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2">
                              <span className="text-[11px] text-gray-700 font-semibold">
                                {box.name} — {box.weightKg}kg, {box.heightCm}×{box.widthCm}×{box.lengthCm}cm
                              </span>
                              <button type="button" onClick={() => handleRemoveBoxSize(box.id)} className="text-red-500 hover:text-red-600">
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="grid grid-cols-5 gap-1.5">
                        <input type="text" value={newBoxName} onChange={(e) => setNewBoxName(e.target.value)} placeholder="Nombre (ej. Chica)" className="col-span-2 bg-[#f8f9fa] border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] text-gray-800 focus:outline-none" />
                        <input type="number" value={newBoxWeight} onChange={(e) => setNewBoxWeight(e.target.value)} placeholder="Kg" className="bg-[#f8f9fa] border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] text-gray-800 focus:outline-none" />
                        <input type="number" value={newBoxHeight} onChange={(e) => setNewBoxHeight(e.target.value)} placeholder="Alto cm" className="bg-[#f8f9fa] border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] text-gray-800 focus:outline-none" />
                        <input type="number" value={newBoxWidth} onChange={(e) => setNewBoxWidth(e.target.value)} placeholder="Ancho cm" className="bg-[#f8f9fa] border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] text-gray-800 focus:outline-none" />
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        <input type="number" value={newBoxLength} onChange={(e) => setNewBoxLength(e.target.value)} placeholder="Largo cm" className="col-span-2 bg-[#f8f9fa] border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] text-gray-800 focus:outline-none" />
                        <button type="button" onClick={handleAddBoxSize} className="col-span-3 bg-sky-50 text-sky-600 border border-sky-200 rounded-lg text-[11px] font-bold hover:bg-sky-100">+ Agregar caja</button>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-gray-150">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={skydropxAiPicksBoxSize}
                          onChange={(e) => setSkydropxAiPicksBoxSize(e.target.checked)}
                          className="rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                        />
                        <span className="text-[11px] font-semibold text-gray-700">Que la IA determine el tamaño de caja</span>
                      </label>
                      <p className="text-[10px] text-gray-400 leading-relaxed mt-1 pl-6">
                        Activado: la IA elige sola la caja más adecuada según lo que el cliente esté enviando. Desactivado: la IA le muestra las opciones de caja al cliente y le pide que elija una antes de cotizar.
                      </p>
                    </div>

                    <div className="pt-2 border-t border-gray-150 space-y-2">
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Paqueterías disponibles</label>
                      <p className="text-[10px] text-gray-400 leading-relaxed">Skydropx no tiene un listado directo — esto corre una cotización real de prueba (gratis) para ver qué paqueterías responden en tu cuenta. Solo se le ofrecerán al cliente las que dejes marcadas.</p>
                      <button
                        type="button"
                        onClick={handleLoadSkydropxCarriers}
                        disabled={skydropxCarriersStatus === 'loading'}
                        className="bg-white hover:bg-gray-50 text-gray-700 font-bold text-[10px] uppercase tracking-wider px-4 py-2 rounded-lg border border-gray-300 shadow-sm transition-all disabled:opacity-50"
                      >
                        {skydropxCarriersStatus === 'loading' ? 'Cargando…' : 'Cargar paqueterías'}
                      </button>
                      {skydropxCarriersStatus === 'error' && (
                        <p className="text-[10px] font-semibold text-red-500">{skydropxCarriersError}</p>
                      )}
                      {(skydropxAvailableCarriers.length > 0 || skydropxEnabledCarriers.length > 0) && (
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-1">
                          {Array.from(new Set([...skydropxAvailableCarriers, ...skydropxEnabledCarriers])).sort().map(carrier => (
                            <label key={carrier} className="flex items-center gap-1.5 text-[10.5px] text-gray-700 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={skydropxEnabledCarriers.includes(carrier)}
                                onChange={() => handleToggleSkydropxCarrier(carrier)}
                                className="rounded border-gray-300 text-sky-600 focus:ring-sky-500"
                              />
                              {carrier}
                            </label>
                          ))}
                        </div>
                      )}
                    </div>

                    <p className="text-[10px] text-gray-400 leading-relaxed">
                      Recuerda guardar con el botón "Guardar Integraciones" al final de la página.
                    </p>
                  </div>
                )}
              </div>

              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-blue-200 bg-blue-50 text-blue-600 shrink-0">
                      <Calendar size={18} />
                    </div>
                    <div className="text-left">
                      <h4 className="text-xs font-bold text-gray-900">Google Calendar</h4>
                      <p className="text-[11px] text-gray-455 leading-relaxed font-medium mt-0.5">Permite al chatbot agendar citas, reservar horarios y crear eventos de calendario automáticamente.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowKeyGoogleCalendar(!showKeyGoogleCalendar)}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    {showKeyGoogleCalendar ? 'Ocultar' : 'Configurar'}
                  </button>
                </div>
                {showKeyGoogleCalendar && (
                  <div className="pt-2 border-t border-gray-150 space-y-3 text-left">
                    <div className="flex flex-col items-center justify-center p-4 bg-gray-50 rounded-xl border border-gray-200 border-dashed space-y-2 text-center">
                      <p className="text-[10px] text-gray-500 font-semibold">
                        La conexión de Google Calendar se administra desde <strong>Herramientas → Gestor de reservas</strong>, donde puedes vincular la cuenta y crear tus tipos de evento.
                      </p>
                      <a
                        href="/tools"
                        className="inline-flex items-center gap-1.5 bg-white hover:bg-gray-50 text-indigo-650 font-bold text-xs px-4 py-2 rounded-xl border border-gray-300 shadow-sm transition-all"
                      >
                        Ir a Herramientas
                      </a>
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-sky-200 bg-sky-50 text-sky-600 shrink-0">
                      <CreditCard size={18} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-gray-900">PayPal</h4>
                      <p className="text-[11px] text-gray-455 leading-relaxed font-medium mt-0.5">Genera enlaces de pago y cobra de forma segura directamente desde el flujo del chat.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowKeyPaypal(!showKeyPaypal)}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    {showKeyPaypal ? 'Ocultar' : 'Configurar'}
                  </button>
                </div>
                {showKeyPaypal && (
                  <div className="pt-2 border-t border-gray-150 space-y-3">
                    <div>
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">PayPal Client ID</label>
                      <input
                        type="text"
                        value={paypalClientId}
                        onChange={(e) => setPaypalClientId(e.target.value)}
                        placeholder="PayPal Client ID"
                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">PayPal Client Secret</label>
                      <input
                        type="password"
                        value={paypalSecret}
                        onChange={(e) => setPaypalSecret(e.target.value)}
                        placeholder="PayPal Secret Key"
                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-indigo-200 bg-indigo-50 text-indigo-600 shrink-0">
                      <CreditCard size={18} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-gray-900">Stripe</h4>
                      <p className="text-[11px] text-gray-455 leading-relaxed font-medium mt-0.5">Acepta pagos con tarjetas de débito/crédito, Apple Pay y Google Pay dentro del flujo de la conversación.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowKeyStripe(!showKeyStripe)}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    {showKeyStripe ? 'Ocultar' : 'Configurar'}
                  </button>
                </div>
                {showKeyStripe && (
                  <div className="pt-2 border-t border-gray-150 space-y-3">
                    <div>
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Stripe Publishable Key</label>
                      <input
                        type="text"
                        value={stripePublishableKey}
                        onChange={(e) => setStripePublishableKey(e.target.value)}
                        placeholder="pk_live_..."
                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Stripe Secret Key</label>
                      <input
                        type="password"
                        value={stripeSecretKey}
                        onChange={(e) => setStripeSecretKey(e.target.value)}
                        placeholder="sk_live_..."
                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-gray-900 bg-gray-50 text-gray-950 shrink-0">
                      <Github size={18} />
                    </div>
                    <div className="text-left">
                      <h4 className="text-xs font-bold text-gray-900">GitHub Integration</h4>
                      <p className="text-[11px] text-gray-455 leading-relaxed font-medium mt-0.5">Sincroniza y respalda automáticamente los flujos y datos de tu bot directamente con un repositorio de GitHub.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowKeyGithub(!showKeyGithub)}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    {showKeyGithub ? 'Ocultar' : 'Configurar'}
                  </button>
                </div>
                {showKeyGithub && (
                  <div className="pt-2 border-t border-gray-150 space-y-3">
                    <div className="text-left">
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">GitHub Personal Access Token (PAT)</label>
                      <input
                        type="password"
                        value={githubToken}
                        onChange={(e) => setGithubToken(e.target.value)}
                        placeholder="ghp_..."
                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                      />
                    </div>
                    <div className="text-left">
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Repositorio (usuario/repositorio)</label>
                      <input
                        type="text"
                        value={githubRepo}
                        onChange={(e) => setGithubRepo(e.target.value)}
                        placeholder="Ej: mi-usuario/mi-repositorio-chatbot"
                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                      />
                    </div>
                    <div className="text-left">
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Rama (Branch)</label>
                      <input
                        type="text"
                        value={githubBranch}
                        onChange={(e) => setGithubBranch(e.target.value)}
                        placeholder="Ej: main"
                        className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-indigo-200 bg-indigo-50 text-indigo-650 shrink-0">
                      <Cpu size={18} />
                    </div>
                    <div className="text-left">
                      <h4 className="text-xs font-bold text-gray-900">Conector MCP (ChatGPT / Claude)</h4>
                      <p className="text-[11px] text-gray-455 leading-relaxed font-medium mt-0.5">Conecta este bot como un conector de ChatGPT o Claude: consulta conversaciones, responde clientes, ajusta el prompt y prende/apaga funciones desde el chat.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowKeyMcp(!showKeyMcp)}
                    className="text-indigo-650 hover:text-indigo-600 font-bold text-[10px] uppercase tracking-wider px-3 py-1.5 rounded-lg bg-indigo-50/50 border border-indigo-500/20"
                  >
                    {showKeyMcp ? 'Ocultar' : 'Configurar'}
                  </button>
                </div>
                {showKeyMcp && (
                  <div className="pt-2 border-t border-gray-150 space-y-3">
                    <div className="text-left">
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">URL del conector (misma para cualquier plataforma)</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          readOnly
                          value={mcpServerUrl}
                          className="flex-1 bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => { navigator.clipboard.writeText(mcpServerUrl); alert('URL del conector copiada.') }}
                          className="bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold text-xs px-4 rounded-xl border border-gray-200 transition-colors shrink-0"
                        >
                          Copiar
                        </button>
                      </div>
                    </div>

                    <div className="text-left">
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">URL del conector de auditoría de cotizaciones (para tareas programadas)</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          readOnly
                          value={mcpServerUrl.replace(/\/api\/mcp$/, '/api/mcp/auditoria')}
                          className="flex-1 bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => { navigator.clipboard.writeText(mcpServerUrl.replace(/\/api\/mcp$/, '/api/mcp/auditoria')); alert('URL del conector de auditoría copiada.') }}
                          className="bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold text-xs px-4 rounded-xl border border-gray-200 transition-colors shrink-0"
                        >
                          Copiar
                        </button>
                      </div>
                      <p className="mt-1 text-[10px] text-gray-400">Agrégalo como un conector APARTE en ChatGPT. Solo puede consultar, corregir borradores de cotización, guardar su auditoría y pedirles aprobación a los asesores por WhatsApp — nunca le manda nada al cliente ni aprueba productos. Úsalo para las tareas programadas.</p>
                    </div>
                    <div className="text-left">
                      <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Token de autenticación</label>
                      {chatbotToken ? (
                        <div className="flex gap-2">
                          <input
                            type={showToken ? 'text' : 'password'}
                            readOnly
                            value={chatbotToken}
                            className="flex-1 bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => { navigator.clipboard.writeText(chatbotToken); alert('Token copiado.') }}
                            className="bg-indigo-50 hover:bg-indigo-100/80 text-indigo-650 font-bold text-xs px-4 rounded-xl border border-indigo-200 transition-colors shrink-0"
                          >
                            Copiar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={handleGenerateToken}
                          className="bg-indigo-650 hover:bg-indigo-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl transition-colors"
                        >
                          Generar Token de Acceso
                        </button>
                      )}
                      <p className="mt-1 text-[10px] text-gray-400">Es el mismo token de la pestaña "API" — es lo que identifica a ESTE bot. Recuerda "Guardar Cambios" si acabas de generarlo.</p>
                    </div>
                    <div className="bg-amber-50/40 border border-amber-100 text-amber-800 p-4 rounded-2xl text-[11px] font-medium leading-relaxed space-y-1.5">
                      <p>💡 <strong>En Claude.ai:</strong> Configuración → Conectores → Agregar conector personalizado → pega la URL. Si pide autenticación, usa el token de arriba.</p>
                      <p>💡 <strong>En ChatGPT:</strong> Configuración → Conectores → Crear conector → pega la URL y el token como credencial.</p>
                      <p>💡 <strong>Auditoría de cotizaciones en ChatGPT:</strong> crea un segundo conector con la URL de auditoría y elige SOLO ese en la tarea programada.</p>
                      <p>⚠️ Quien tenga este token puede ver tus conversaciones y responder a tus clientes reales desde ese conector — trátalo como una contraseña.</p>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end pt-4">
                <button
                  type="submit"
                  className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-2.5 rounded-xl text-xs font-bold shadow-lg shadow-indigo-500/20 transition-all"
                >
                  <Save size={14} />
                  Guardar Integraciones
                </button>
              </div>
            </div>
          )}

          {activeTab === 'administradores' && (
            <div className="max-w-4xl space-y-6">

              <div className="bg-white border border-gray-150 p-8 rounded-3xl space-y-6 shadow-xl">
                <div className="flex items-center gap-3 border-b border-gray-150 pb-4">
                  <Users size={18} className="text-indigo-650" />
                  <h2 className="text-sm font-bold text-gray-900 uppercase tracking-wide">Añadir Nuevo Administrador</h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-gray-405 tracking-wider block mb-2 font-semibold">Nombre Completo</label>
                    <input
                      type="text"
                      value={newAdminName}
                      onChange={(e) => setNewAdminName(e.target.value)}
                      placeholder="Ej: Juan Pérez"
                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2.5 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 transition-all"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-gray-405 tracking-wider block mb-2 font-semibold">Correo Electrónico</label>
                    <input
                      type="email"
                      value={newAdminEmail}
                      onChange={(e) => setNewAdminEmail(e.target.value)}
                      placeholder="correo@chatbotpro.ia"
                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2.5 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 transition-all font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-gray-405 tracking-wider block mb-2 font-semibold">Rol del Usuario</label>
                    <select
                      value={newAdminRole}
                      onChange={(e) => setNewAdminRole(e.target.value)}
                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2.5 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 cursor-pointer"
                    >
                      <option className="bg-white" value="Agent">Agente de Soporte (Agent)</option>
                      <option className="bg-white" value="Admin">Administrador (Admin)</option>
                      <option className="bg-white" value="Owner">Propietario (Owner)</option>
                    </select>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleAddAdmin}
                    className="flex items-center gap-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white px-6 py-2.5 rounded-xl text-xs font-bold shadow-lg shadow-indigo-500/20 transition-all"
                  >
                    <Plus size={14} />
                    Añadir Administrador
                  </button>
                </div>
              </div>

              <div className="bg-white border border-gray-150 p-8 rounded-3xl space-y-6 shadow-xl">
                <div className="flex justify-between items-center border-b border-gray-150 pb-4">
                  <h2 className="text-sm font-bold text-gray-900 uppercase tracking-wide">Administradores Registrados</h2>
                  <span className="text-[10px] bg-gray-100 px-2.5 py-1 rounded-full text-gray-500 font-bold">{admins.length} Usuarios</span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-gray-650">
                    <thead>
                      <tr className="border-b border-gray-150 text-[9px] uppercase tracking-wider text-gray-400 font-bold">
                        <th className="py-3 px-4">Nombre</th>
                        <th className="py-3 px-4">Email</th>
                        <th className="py-3 px-4">Rol</th>
                        <th className="py-3 px-4 text-right">Acción</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 font-medium">
                      {admins.map((adm) => (
                        <tr key={adm.id} className="hover:bg-gray-50/50 transition-colors">
                          <td className="py-3 px-4 text-gray-800 font-bold">{adm.name}</td>
                          <td className="py-3 px-4 font-mono text-[11px] text-gray-500">{adm.email}</td>
                          <td className="py-3 px-4">
                            <span className={`text-[9px] font-extrabold px-2 py-0.5 rounded border ${
                              adm.role === 'Owner'
                                ? 'bg-yellow-50 text-yellow-600 border-yellow-100'
                                : adm.role === 'Admin'
                                  ? 'bg-blue-50 text-blue-600 border-blue-100'
                                  : 'bg-gray-100 text-gray-450 border-gray-150'
                            }`}>
                              {adm.role}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setAdminSettingsError('')
                                  setTestPushResult(null)
                                  setEditingAdminDraft({
                                    notificationEmail: adm.email || '',
                                    isSuperAdmin: false,
                                    inboxAutoAssign: false,
                                    inboxIncludeSenderName: false,
                                    inboxHideOtherCalls: false,
                                    notifyOnAdminMention: true,
                                    notifyOnLiveChat: true,
                                    telegramChatId: '',
                                    ...adm,
                                    inboxCanDeleteConversations: hasInboxPermission(adm, 'inboxCanDeleteConversations', adm.email),
                                    inboxCanResetConversations: hasInboxPermission(adm, 'inboxCanResetConversations', adm.email),
                                    notifyChannels: { email: false, telegram: false, browser: false, ...(adm.notifyChannels || {}) }
                                  })
                                }}
                                className="text-gray-400 hover:text-indigo-600 p-1.5 hover:bg-indigo-500/10 rounded-lg transition-all"
                                title="Configurar notificaciones"
                              >
                                <Settings size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteAdmin(adm.id)}
                                className="text-gray-400 hover:text-red-400 p-1.5 hover:bg-red-500/10 rounded-lg transition-all"
                                title="Remover permisos"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

            </div>
          )}

          {activeTab === 'cufs' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">

              <div className="bg-white border border-gray-150 p-8 rounded-3xl space-y-6 shadow-xl">
                <div className="flex items-center gap-3 border-b border-gray-150 pb-4">
                  <Database size={18} className="text-indigo-650" />
                  <h2 className="text-sm font-bold text-gray-900 uppercase tracking-wide">Crear Campo Personalizado</h2>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="text-[10px] uppercase font-bold text-gray-405 tracking-wider block mb-2">Clave / Nombre de Variable</label>
                    <input
                      type="text"
                      value={newCufKey}
                      onChange={(e) => setNewCufKey(e.target.value)}
                      placeholder="Ej: respuesta_chatgpt, ciudad_lead"
                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-3 text-xs text-gray-800 placeholder:text-gray-400 focus:outline-none focus:border-indigo-500/80 transition-all font-mono"
                    />
                    <span className="text-[9px] text-gray-450 mt-1 block">Minúsculas, sin espacios (se autoconvertirán a guiones bajos).</span>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase font-bold text-gray-405 tracking-wider block mb-2">Tipo de Dato</label>
                    <div className="bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-3 flex items-center justify-between">
                      <select
                        value={newCufType}
                        onChange={(e) => setNewCufType(e.target.value as any)}
                        className="bg-transparent text-xs text-gray-800 focus:outline-none w-full cursor-pointer"
                      >
                        <option className="bg-white" value="text">Texto</option>
                        <option className="bg-white" value="number">Número</option>
                        <option className="bg-white" value="date">Fecha</option>
                        <option className="bg-white" value="datetime">Fecha y Hora</option>
                        <option className="bg-white" value="boolean">Verdadero/Falso</option>
                        <option className="bg-white" value="long_text">Texto largo</option>
                        <option className="bg-white" value="select">Selección única</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase font-bold text-gray-405 tracking-wider block mb-2">Descripción (Opcional)</label>
                    <textarea
                      value={newCufDesc}
                      onChange={(e) => setNewCufDesc(e.target.value)}
                      rows={3}
                      placeholder="Explica qué guardará esta variable..."
                      className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-3 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 transition-all resize-none font-sans"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!newCufKey.trim()) return
                    addCuf(newCufKey.trim(), newCufType, newCufDesc.trim())
                    setNewCufKey('')
                    setNewCufDesc('')
                  }}
                  className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white px-6 py-3 rounded-xl text-xs font-bold shadow-lg shadow-indigo-500/20 transition-all"
                >
                  <Plus size={14} />
                  Registrar Campo (CUF)
                </button>
              </div>

              <div className="lg:col-span-2 bg-white border border-gray-150 p-8 rounded-3xl space-y-6 shadow-xl">
                <div className="flex items-center justify-between border-b border-gray-150 pb-4">
                  <div className="flex items-center gap-3">
                    <Database size={18} className="text-purple-650" />
                    <h2 className="text-sm font-bold text-gray-900 uppercase tracking-wide">Campos Registrados en el Sistema</h2>
                  </div>
                  <span className="text-[10px] bg-gray-100 px-2.5 py-1 rounded-full text-gray-500 font-bold">{cufs ? cufs.length : 0} Campos</span>
                </div>

                <div className="space-y-3.5 max-h-[480px] overflow-y-auto pr-1">
                  {(!cufs || cufs.length === 0) ? (
                    <div className="text-center py-12 text-gray-400 text-xs italic">
                      No hay campos personalizados creados. Usa el panel de la izquierda para registrar uno.
                    </div>
                  ) : (
                    cufs.map((cuf) => {
                      const badgeStyles: Record<string, string> = {
                        text: 'bg-blue-50 text-blue-600 border-blue-100',
                        number: 'bg-purple-55 bg-purple-50 text-purple-600 border-purple-100',
                        date: 'bg-emerald-50 text-emerald-600 border-emerald-100',
                        datetime: 'bg-emerald-50 text-emerald-600 border-emerald-100',
                        boolean: 'bg-pink-50 text-pink-600 border-pink-100',
                        long_text: 'bg-sky-50 text-sky-600 border-sky-100',
                        select: 'bg-orange-50 text-orange-600 border-orange-100'
                      }
                      const badgeLabels: Record<string, string> = {
                        text: 'TEXT',
                        number: 'NUMBER',
                        date: 'DATE',
                        datetime: 'DATETIME',
                        boolean: 'BOOLEAN',
                        long_text: 'LONG TEXT',
                        select: 'SELECT'
                      }

                      return (
                        <div key={cuf.key} className="flex items-center justify-between p-4 bg-gray-50/50 border border-gray-150 rounded-2xl hover:border-gray-200 hover:bg-gray-50 transition-all">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-bold text-indigo-600">{`{{${cuf.key}}}`}</span>
                              <span className={`text-[8px] font-extrabold px-1.5 py-0.5 rounded border ${badgeStyles[cuf.type] || badgeStyles.text}`}>
                                {badgeLabels[cuf.type] || 'TEXT'}
                              </span>
                            </div>
                            {cuf.description && (
                              <p className="text-[11px] text-gray-450 leading-relaxed font-medium">{cuf.description}</p>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => deleteCuf(cuf.key)}
                            className="text-gray-450 hover:text-red-400 p-2 hover:bg-red-500/10 rounded-xl transition-all duration-150"
                            title="Eliminar campo"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'api' && (!planAccess.can('api') ? <PlanLocked feature="api" compact /> : (
            <div className="max-w-4xl space-y-6">

              <div className="bg-white border border-gray-150 p-8 rounded-3xl shadow-xl flex flex-col md:flex-row md:items-center md:justify-between gap-6 relative overflow-hidden">
                <div className="absolute -right-10 -bottom-10 w-40 h-40 bg-indigo-50/40 rounded-full blur-2xl pointer-events-none" />
                <div className="space-y-2 max-w-xl">
                  <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                    <Code className="text-indigo-650" size={20} />
                    Documentación de la API del Sistema
                  </h3>
                  <p className="text-xs text-gray-450 leading-relaxed font-medium">
                    Accede a la especificación interactiva de Swagger para probar los endpoints y consultar las estructuras JSON completas de las respuestas.
                  </p>
                </div>
                <a
                  href="/api-docs"
                  className="shrink-0 flex items-center justify-center gap-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white px-6 py-3 rounded-xl text-xs font-bold shadow-lg shadow-indigo-500/20 transition-all text-center"
                >
                  <Globe size={14} />
                  Ver documentación API
                </a>
              </div>

              <div className="bg-white border border-gray-150 p-8 rounded-3xl shadow-xl space-y-6">
                <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider font-semibold border-b border-gray-150 pb-3">
                  Credenciales de Conexión Local
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

                  <div className="space-y-2">
                    <label className="text-[10px] uppercase font-bold text-gray-405 tracking-wider block font-semibold">URL Base de la API</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        readOnly
                        value={apiBaseUrl}
                        className="flex-1 bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2.5 text-xs text-gray-800 font-mono focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(apiBaseUrl)
                          alert('URL Base de API copiada al portapapeles.')
                        }}
                        className="bg-gray-55 bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold text-xs px-4 rounded-xl border border-gray-200 transition-colors shrink-0"
                      >
                        Copiar
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-[10px] uppercase font-bold text-gray-405 tracking-wider block font-semibold">Token de Acceso (X-ACCESS-TOKEN)</label>
                    {chatbotToken ? (
                      <div className="flex gap-2">
                        <input
                          type={showToken ? "text" : "password"}
                          readOnly
                          value={chatbotToken}
                          className="flex-1 bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2.5 text-xs text-gray-850 font-mono focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowToken(!showToken)}
                          className="bg-gray-55 bg-gray-50 hover:bg-gray-100 text-gray-650 font-bold text-[10px] px-3 rounded-xl border border-gray-200 transition-colors"
                        >
                          {showToken ? 'Ocultar' : 'Mostrar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(chatbotToken)
                            alert('Token de API copiado al portapapeles.')
                          }}
                          className="bg-indigo-50 hover:bg-indigo-100/80 text-indigo-650 font-bold text-xs px-4 rounded-xl border border-indigo-200 transition-colors shrink-0"
                        >
                          Copiar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm('Esto reemplaza el token actual — cualquier integración que ya lo use dejará de funcionar hasta que la actualices con el nuevo. ¿Continuar?')) {
                              handleGenerateToken()
                            }
                          }}
                          className="bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold text-[10px] px-3 rounded-xl border border-gray-200 transition-colors shrink-0"
                        >
                          Regenerar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleGenerateToken}
                        className="bg-indigo-650 hover:bg-indigo-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl transition-colors"
                      >
                        Generar Token de Acceso
                      </button>
                    )}
                  </div>
                </div>

                <div className="bg-amber-50/40 border border-amber-100 text-amber-800 p-4 rounded-2xl text-[11px] font-medium leading-relaxed font-semibold">
                  💡 <strong>Instrucciones de uso:</strong> Incluye el token de acceso en tus encabezados HTTP como <code className="bg-amber-100/50 px-1 py-0.5 rounded font-mono">X-ACCESS-TOKEN: cpt_live_...</code> al enviar solicitudes a los endpoints de la API local. Recuerda hacer clic en "Guardar Cambios" para que un token nuevo quede activo.
                </div>
              </div>

              <div className="bg-white border border-gray-150 p-8 rounded-3xl shadow-xl space-y-6">
                <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider font-semibold border-b border-gray-150 pb-3">
                  Endpoints Disponibles en la API Local
                </h3>

                <div className="space-y-6">

                  <div className="space-y-3">
                    <h4 className="text-xs font-bold text-indigo-650 uppercase tracking-wider flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                      Cuentas y Negocio (Accounts)
                    </h4>
                    <div className="overflow-hidden border border-gray-100 rounded-2xl divide-y divide-gray-100">
                      {[
                        { method: 'GET', path: '/accounts/me', desc: 'Obtiene detalles del negocio y cantidad total de contactos.' },
                        { method: 'GET', path: '/accounts/admins', desc: 'Obtiene el listado de administradores con permisos de acceso.' },
                        { method: 'GET', path: '/accounts/teams', desc: 'Obtiene los equipos configurados en el chatbot.' },
                        { method: 'GET', path: '/accounts/flows', desc: 'Obtiene todos los flujos visuales del chatbot.' },
                        { method: 'GET', path: '/accounts/tags', desc: 'Obtiene todas las etiquetas creadas.' },
                        { method: 'POST', path: '/accounts/tags', desc: 'Crea una nueva etiqueta enviando el nombre.' },
                        { method: 'DELETE', path: '/accounts/tags/{tag_id}', desc: 'Elimina una etiqueta del negocio.' }
                      ].map((ep, i) => (
                        <div key={i} className="p-3.5 bg-gray-55 bg-gray-50/20 hover:bg-gray-50/60 transition-colors flex items-center justify-between text-xs gap-4 font-medium">
                          <div className="flex items-center gap-3 w-1/3 shrink-0">
                            <span className={`px-2 py-0.5 rounded font-extrabold text-[9px] ${ep.method === 'GET' ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : ep.method === 'POST' ? 'bg-blue-50 text-blue-600 border border-blue-100' : 'bg-red-50 text-red-600 border border-red-100'}`}>
                              {ep.method}
                            </span>
                            <span className="font-mono text-gray-800 text-[11px]">{ep.path}</span>
                          </div>
                          <p className="flex-1 text-gray-450 text-[11px] text-right">{ep.desc}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <h4 className="text-xs font-bold text-indigo-650 uppercase tracking-wider flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                      Gestión de Contactos (CRM)
                    </h4>
                    <div className="overflow-hidden border border-gray-100 rounded-2xl divide-y divide-gray-100">
                      {[
                        { method: 'POST', path: '/contacts', desc: 'Crea un contacto, aplica etiquetas y define variables.' },
                        { method: 'GET', path: '/contacts/{contact_id}', desc: 'Obtiene información de un contacto por ID.' },
                        { method: 'GET', path: '/contacts/find_by_custom_field', desc: 'Busca contactos usando variables (email, teléfono, etc.).' },
                        { method: 'POST', path: '/contacts/{contact_id}/tags/{tag_id}', desc: 'Asigna una etiqueta a un contacto.' },
                        { method: 'DELETE', path: '/contacts/{contact_id}/tags/{tag_id}', desc: 'Remueve una etiqueta de un contacto.' },
                        { method: 'POST', path: '/contacts/{contact_id}/custom_fields/{cuf_id}', desc: 'Define el valor de una variable (CUF) para el contacto.' },
                        { method: 'POST', path: '/contacts/{contact_id}/send/text', desc: 'Envía un mensaje de texto al contacto en un canal.' }
                      ].map((ep, i) => (
                        <div key={i} className="p-3.5 bg-gray-55 bg-gray-50/20 hover:bg-gray-50/60 transition-colors flex items-center justify-between text-xs gap-4 font-medium">
                          <div className="flex items-center gap-3 w-1/3 shrink-0">
                            <span className={`px-2 py-0.5 rounded font-extrabold text-[9px] ${ep.method === 'GET' ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : ep.method === 'POST' ? 'bg-blue-50 text-blue-600 border border-blue-100' : 'bg-red-50 text-red-600 border border-red-100'}`}>
                              {ep.method}
                            </span>
                            <span className="font-mono text-gray-800 text-[11px]">{ep.path}</span>
                          </div>
                          <p className="flex-1 text-gray-450 text-[11px] text-right">{ep.desc}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </form>

        {showTemplatesModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm select-none p-4">
            <div className="w-full max-w-xl max-h-[85vh] bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col font-sans animate-scale-in">
              <div className="px-6 py-4 border-b border-gray-150 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <FileText size={16} className="text-emerald-600" />
                  <h3 className="text-sm font-bold text-gray-900">Plantillas de Mensajes de WhatsApp</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTemplatesModal(false)}
                  className="w-7 h-7 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-400 hover:text-gray-700 transition-all"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                {templatesLoading && (
                  <div className="flex items-center justify-center gap-2 py-10 text-gray-400 text-xs font-semibold">
                    <Loader2 size={16} className="animate-spin" />
                    Cargando plantillas desde Meta...
                  </div>
                )}

                {!templatesLoading && templatesError && (
                  <div className="bg-red-50 border border-red-100 text-red-600 text-[11px] font-semibold rounded-xl p-4">
                    {templatesError}
                  </div>
                )}

                {!templatesLoading && !templatesError && templatesList.length === 0 && (
                  <div className="text-center text-gray-400 text-xs font-semibold py-10">
                    Este WhatsApp Business Account no tiene plantillas configuradas todavía. Créalas desde Meta Business Manager.
                  </div>
                )}

                {!templatesLoading && !templatesError && templatesList.map((tpl: any) => {
                  const bodyComponent = (tpl.components || []).find((c: any) => c.type === 'BODY')
                  const statusColor = tpl.status === 'APPROVED' ? 'text-emerald-600 bg-emerald-50 border-emerald-100'
                    : tpl.status === 'REJECTED' ? 'text-red-500 bg-red-50 border-red-100'
                    : 'text-amber-600 bg-amber-50 border-amber-100'
                  return (
                    <div key={tpl.name + tpl.language} className="border border-gray-150 rounded-xl p-4 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-gray-900">{tpl.name}</span>
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${statusColor}`}>
                          {tpl.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[9px] text-gray-400 font-semibold uppercase tracking-wide">
                        <span>{tpl.category}</span>
                        <span>·</span>
                        <span>{tpl.language}</span>
                      </div>
                      {bodyComponent?.text && (
                        <p className="text-[11px] text-gray-600 leading-relaxed whitespace-pre-wrap bg-gray-50 border border-gray-100 rounded-lg p-2.5 mt-1.5">
                          {bodyComponent.text}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}

        {editingAdminDraft && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm select-none p-4">
            <div className="w-full max-w-sm max-h-[90vh] bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col animate-scale-in">
              <div className="px-5 py-4 border-b border-gray-150 flex items-center justify-between shrink-0">
                <h3 className="text-sm font-bold text-gray-900">Asesor {editingAdminDraft.name}</h3>
                <button
                  type="button"
                  onClick={() => setEditingAdminDraft(null)}
                  className="w-7 h-7 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-400 hover:text-gray-700 transition-all"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-800 block">Nombre</label>
                  <input
                    type="text"
                    value={editingAdminDraft.name || ''}
                    onChange={(e) => setEditingAdminDraft((d: any) => ({ ...d, name: e.target.value }))}
                    placeholder="Ej: Juan Pérez"
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80"
                  />
                  <p className="text-[10px] text-gray-400 leading-relaxed">
                    Es el nombre que se ve en "Administradores Registrados" y al asignar conversaciones en la Bandeja de Entrada.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-800 block">Correo electrónico (inicio de sesión)</label>
                  <input
                    type="email"
                    value={editingAdminDraft.email || ''}
                    onChange={(e) => setEditingAdminDraft((d: any) => ({ ...d, email: e.target.value.trim().toLowerCase() }))}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80"
                  />
                  <p className="text-[10px] text-gray-400 leading-relaxed">
                    Con este correo el administrador inicia sesión y aparece en "Administradores Registrados". Si está mal escrito, corrígelo aquí — cambiarlo solo en "Correo para notificación" (abajo) no lo arregla.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-gray-800 block">Correo electrónico para notificación</label>
                  <input
                    type="email"
                    value={editingAdminDraft.notificationEmail || ''}
                    onChange={(e) => setEditingAdminDraft((d: any) => ({ ...d, notificationEmail: e.target.value }))}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80"
                  />
                </div>

                <div>
                  <h4 className="text-[10px] uppercase font-bold text-gray-400 tracking-wider mb-1">Bandeja de Entrada</h4>
                  <ToggleRow
                    label="Asignar contactos automáticamente cuando el administrador responda."
                    checked={!!editingAdminDraft.inboxAutoAssign}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, inboxAutoAssign: v }))}
                  />
                  <ToggleRow
                    label="Incluir el nombre del remitente en las respuestas del administrador"
                    checked={!!editingAdminDraft.inboxIncludeSenderName}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, inboxIncludeSenderName: v }))}
                  />
                  <ToggleRow
                    label="Ocultar las llamadas entrantes de otros administradores"
                    checked={!!editingAdminDraft.inboxHideOtherCalls}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, inboxHideOtherCalls: v }))}
                  />
                  <div className="my-2 border-t border-gray-100" />
                  <ToggleRow
                    label="Puede eliminar conversaciones"
                    checked={!!editingAdminDraft.inboxCanDeleteConversations}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, inboxCanDeleteConversations: v }))}
                  />
                  <ToggleRow
                    label="Puede reiniciar conversaciones"
                    checked={!!editingAdminDraft.inboxCanResetConversations}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, inboxCanResetConversations: v }))}
                  />
                  <ToggleRow
                    label='Puede quitar pendientes del Copiloto (botón "Quitar")'
                    checked={editingAdminDraft.isSuperAdmin === true || editingAdminDraft.canDismissPending === true}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, canDismissPending: v }))}
                  />
                  <ToggleRow
                    label="Puede contestar mensajes (si se desactiva, solo puede ver las conversaciones)"
                    checked={editingAdminDraft.inboxCanReply !== false}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, inboxCanReply: v }))}
                  />
                  <p className="mt-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">Al transferir una conversación al bot</p>
                  <ToggleRow
                    label='Puede usar "Sí, analizar y transferir"'
                    checked={editingAdminDraft.inboxCanHandoffAnalyze !== false}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, inboxCanHandoffAnalyze: v }))}
                  />
                  <ToggleRow
                    label='Puede usar "No, solo transferir"'
                    checked={editingAdminDraft.inboxCanHandoffOnly !== false}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, inboxCanHandoffOnly: v }))}
                  />
                  <ToggleRow
                    label='Puede usar "Analizar y contestar el último mensaje"'
                    checked={editingAdminDraft.inboxCanHandoffRespond !== false}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, inboxCanHandoffRespond: v }))}
                  />
                  <div className="my-2 border-t border-gray-100" />
                  <ToggleRow
                    label="Puede acceder al Simulador de Chat"
                    checked={!!editingAdminDraft.canAccessSimulator}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, canAccessSimulator: v }))}
                  />
                </div>

                <div>
                  <h4 className="text-[10px] uppercase font-bold text-gray-400 tracking-wider mb-1">Horario de Llamadas (Twilio)</h4>
                  <p className="text-[10px] text-gray-400 leading-relaxed pl-0.5 mb-2">
                    Solo aplica al canal de Llamadas. El softphone de este administrador timbrará únicamente dentro de los días/horas marcados aquí — un día sin marcar significa que ese día no le suena. Si NINGÚN día está marcado, se trata como "sin restricción" y le suena en cualquier momento (igual que antes de esta función).
                  </p>
                  <ToggleRow
                    label="También hacer sonar mi celular"
                    checked={!!editingAdminDraft.callForwardToPhone}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, callForwardToPhone: v }))}
                  />
                  <p className="text-[10px] text-gray-400 leading-relaxed pl-0.5 mb-2">
                    En el celular, la app no puede sonar como llamada si está cerrada o en segundo plano (solo llega la notificación). Activa esto para que la llamada entrante también marque al número de teléfono de este administrador (campo "Teléfono" de arriba). Al contestar, una voz pide presionar 1 para aceptar, así el buzón de voz no se queda con la llamada.
                  </p>
                  {([
                    ['mon', 'Lunes'], ['tue', 'Martes'], ['wed', 'Miércoles'], ['thu', 'Jueves'],
                    ['fri', 'Viernes'], ['sat', 'Sábado'], ['sun', 'Domingo']
                  ] as const).map(([key, label]) => {
                    const schedule = editingAdminDraft.callSchedule || {}
                    const shift = schedule[key]
                    const active = Boolean(shift)
                    return (
                      <div key={key} className="flex items-center gap-2 py-1">
                        <label className="flex items-center gap-2 w-24 shrink-0 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={(e) => {
                              const nextSchedule = { ...schedule }
                              if (e.target.checked) {
                                nextSchedule[key] = { start: shift?.start || '10:00', end: shift?.end || '19:00' }
                              } else {
                                delete nextSchedule[key]
                              }
                              setEditingAdminDraft((d: any) => ({ ...d, callSchedule: nextSchedule }))
                            }}
                            className="accent-[#FFD400] w-3.5 h-3.5 rounded cursor-pointer"
                          />
                          <span className="text-[11px] font-semibold text-gray-700">{label}</span>
                        </label>
                        <input
                          type="time"
                          disabled={!active}
                          value={shift?.start || '10:00'}
                          onChange={(e) => {
                            const nextSchedule = { ...schedule, [key]: { ...schedule[key], start: e.target.value } }
                            setEditingAdminDraft((d: any) => ({ ...d, callSchedule: nextSchedule }))
                          }}
                          className="border border-gray-200 rounded-lg px-2 py-1 text-[11px] text-gray-800 disabled:bg-gray-50 disabled:text-gray-300 focus:outline-none focus:border-indigo-500/80"
                        />
                        <span className="text-[10px] text-gray-400">a</span>
                        <input
                          type="time"
                          disabled={!active}
                          value={shift?.end || '19:00'}
                          onChange={(e) => {
                            const nextSchedule = { ...schedule, [key]: { ...schedule[key], end: e.target.value } }
                            setEditingAdminDraft((d: any) => ({ ...d, callSchedule: nextSchedule }))
                          }}
                          className="border border-gray-200 rounded-lg px-2 py-1 text-[11px] text-gray-800 disabled:bg-gray-50 disabled:text-gray-300 focus:outline-none focus:border-indigo-500/80"
                        />
                      </div>
                    )
                  })}
                </div>

                <div>
                  <h4 className="text-[10px] uppercase font-bold text-gray-400 tracking-wider mb-1">Evaluación de Desempeño</h4>
                  <ToggleRow
                    label="Avisarme si este asesor lleva más de 1 hora sin responder"
                    checked={!!editingAdminDraft.performanceMonitoringEnabled}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, performanceMonitoringEnabled: v }))}
                  />
                  <p className="text-[10px] text-gray-400 leading-relaxed pl-0.5">
                    Cuando esté activo, si una conversación asignada a este asesor tiene un mensaje del cliente esperando hace más de 1 hora sin que él la conteste, se notifica a los administradores configurados en "Avisar de conversaciones sin respuesta" (Centro de IA → Herramientas). Se puede desactivar en cualquier momento desde aquí.
                  </p>
                </div>

                <div>
                  <h4 className="text-[10px] uppercase font-bold text-gray-400 tracking-wider mb-1">Tipo de Notificación</h4>
                  <ToggleRow
                    label="Notificar a admins."
                    checked={editingAdminDraft.notifyOnAdminMention !== false}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, notifyOnAdminMention: v }))}
                  />
                  <ToggleRow
                    label="Mensaje nuevo en una conversación asignada a mí"
                    checked={editingAdminDraft.notifyOnLiveChat !== false}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, notifyOnLiveChat: v }))}
                  />
                  <p className="text-[10px] text-gray-400 leading-relaxed pl-0.5">
                    Requiere tener activada "Notificación del navegador" abajo — es el canal por el que llega este aviso.
                  </p>
                </div>

                <div>
                  <h4 className="text-[10px] uppercase font-bold text-gray-400 tracking-wider mb-1">Canales de Notificación</h4>
                  <ToggleRow
                    label="Email"
                    checked={!!editingAdminDraft.notifyChannels?.email}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, notifyChannels: { ...d.notifyChannels, email: v } }))}
                  />
                  <ToggleRow
                    label="Telegram"
                    checked={!!editingAdminDraft.notifyChannels?.telegram}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, notifyChannels: { ...d.notifyChannels, telegram: v } }))}
                  />
                  {editingAdminDraft.notifyChannels?.telegram && (
                    <div className="mt-1 mb-1.5 space-y-2">
                      {editingAdminDraft.telegramChatId ? (
                        <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-100 rounded-lg px-3 py-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                          <span className="text-[11px] font-bold text-emerald-700">Telegram vinculado</span>
                        </div>
                      ) : activeBot?.settings?.connectedTelegramBotUsername ? (
                        <div className="flex items-center gap-3 bg-sky-50 border border-sky-100 rounded-xl p-3">
                          <img
                            src={`https://api.qrserver.com/v1/create-qr-code/?size=110x110&data=${encodeURIComponent(`https://t.me/${activeBot.settings.connectedTelegramBotUsername}?start=notify_${editingAdminDraft.id}`)}`}
                            alt="Código QR para vincular Telegram"
                            className="w-20 h-20 rounded-lg border border-white shadow-sm shrink-0 bg-white"
                          />
                          <div className="flex-1 min-w-0 space-y-1">
                            <p className="text-[10px] font-semibold text-gray-700 leading-relaxed">Escanea este código con la cámara de tu teléfono, o abre el enlace desde donde tengas Telegram.</p>
                            <a
                              href={`https://t.me/${activeBot.settings.connectedTelegramBotUsername}?start=notify_${editingAdminDraft.id}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[10px] text-sky-650 font-bold hover:underline block"
                            >
                              Abrir en Telegram →
                            </a>
                            <button
                              type="button"
                              onClick={handleCheckTelegramLink}
                              disabled={checkingTelegramLink}
                              className="text-[10px] text-gray-500 hover:text-gray-700 font-bold disabled:opacity-50"
                            >
                              {checkingTelegramLink ? 'Verificando...' : 'Ya lo escaneé — verificar'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[10px] text-amber-600 font-semibold bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                          Conecta primero un bot de Telegram en Ajustes → Canales para poder vincular por código QR.
                        </p>
                      )}
                      <input
                        type="text"
                        value={editingAdminDraft.telegramChatId || ''}
                        onChange={(e) => setEditingAdminDraft((d: any) => ({ ...d, telegramChatId: e.target.value }))}
                        placeholder="...o pega el Chat ID manualmente"
                        className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-[11px] text-gray-800 font-mono focus:outline-none focus:border-indigo-500/80"
                      />
                    </div>
                  )}
                  <ToggleRow
                    label="WhatsApp"
                    checked={!!editingAdminDraft.notifyChannels?.whatsapp}
                    onChange={(v) => setEditingAdminDraft((d: any) => ({ ...d, notifyChannels: { ...d.notifyChannels, whatsapp: v } }))}
                  />
                  {editingAdminDraft.notifyChannels?.whatsapp && (
                    <div className="mt-1 mb-1.5 space-y-2">
                      <input
                        type="text"
                        value={editingAdminDraft.phone || ''}
                        onChange={(e) => setEditingAdminDraft((d: any) => ({ ...d, phone: e.target.value }))}
                        placeholder="Tu número de WhatsApp, con código de país (ej. 5215512345678)"
                        className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-[11px] text-gray-800 font-mono focus:outline-none focus:border-indigo-500/80"
                      />
                      <p className="text-[10px] text-gray-400 leading-relaxed">
                        Te llegan por WhatsApp, desde el número del bot: las preguntas de Superasistente (respondes citando el mensaje), las cotizaciones en borrador y los avisos de las reglas de "Notificar Administrador". Si no le has escrito al bot en 24 horas, se usa la plantilla aprobada que elijas en Súper Asistente → Plantillas de WhatsApp.</p>
                    </div>
                  )}
                  <ToggleRow
                    label="Notificación del navegador"
                    checked={!!editingAdminDraft.notifyChannels?.browser}
                    onChange={(v) => { setEditingAdminDraft((d: any) => ({ ...d, notifyChannels: { ...d.notifyChannels, browser: v } })); setTestPushResult(null) }}
                  />
                  {editingAdminDraft.notifyChannels?.browser && (
                    <div className="mt-1 mb-1.5 space-y-2">
                      <button
                        type="button"
                        onClick={handleTestPushNotification}
                        disabled={testingPush}
                        className="w-full flex items-center justify-center gap-1.5 border border-gray-200 hover:bg-gray-50 disabled:opacity-50 text-gray-700 font-bold text-[11px] py-2 rounded-lg transition-colors"
                      >
                        <Bell className="w-3.5 h-3.5" />
                        {testingPush ? 'Enviando...' : 'Probar notificación'}
                      </button>
                      {testPushResult && (
                        <p className={`text-[10px] font-semibold rounded-lg px-3 py-2 ${testPushResult.ok ? 'text-emerald-700 bg-emerald-50 border border-emerald-100' : 'text-red-600 bg-red-50 border border-red-100'}`}>
                          {testPushResult.text}
                        </p>
                      )}
                      <p className="text-[10px] text-gray-400 leading-relaxed">
                        En iPhone, las notificaciones push solo llegan si abriste la app desde el ícono en tu pantalla de inicio (Compartir → Agregar a pantalla de inicio en Safari), no desde una pestaña normal del navegador.
                      </p>
                    </div>
                  )}
                </div>

                {adminSettingsError && (
                  <p className="text-[11px] text-red-500 font-semibold">{adminSettingsError}</p>
                )}
              </div>

              <div className="px-5 py-4 border-t border-gray-150 flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => { setEditingAdminDraft(null); setAdminSettingsError('') }}
                  className="flex-1 bg-[#E4E6EB] hover:bg-[#D8DADF] text-[#050505] font-bold text-xs py-2.5 rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={savingAdminSettings}
                  onClick={async () => {
                    if (!activeBot) return
                    setSavingAdminSettings(true)
                    setAdminSettingsError('')
                    try {

                      const trimmedName = String(editingAdminDraft.name || '').trim()
                      if (!trimmedName) {
                        setAdminSettingsError('Escribe el nombre del administrador.')
                        setSavingAdminSettings(false)
                        return
                      }
                      const originalAdmin = admins.find(a => a.id === editingAdminDraft.id)
                      const browserJustEnabled = editingAdminDraft.notifyChannels?.browser && !originalAdmin?.notifyChannels?.browser
                      const isEditingOwnProfile = !!currentUserEmail && !!editingAdminDraft.email &&
                        currentUserEmail.trim().toLowerCase() === String(editingAdminDraft.email).trim().toLowerCase()
                      if (browserJustEnabled) {

                        if (!isEditingOwnProfile) {
                          setAdminSettingsError(`Las notificaciones del navegador solo se pueden activar iniciando sesión con la cuenta de "${trimmedName}", desde su propio teléfono — no se pueden activar por ella/él. Pide que entre a su cuenta y lo active ella/él misma.`)
                          setSavingAdminSettings(false)
                          return
                        }
                        await enableBrowserPushNotifications(activeBot.id, editingAdminDraft.id)
                      } else if (editingAdminDraft.notifyChannels?.browser === true && isEditingOwnProfile) {

                        try {
                          await enableBrowserPushNotifications(activeBot.id, editingAdminDraft.id)
                        } catch (err: any) {
                          setAdminSettingsError(err?.message || 'No se pudo (re)activar la suscripción de notificaciones push.')
                          setSavingAdminSettings(false)
                          return
                        }
                      }
                      let finalDraft = {
                        ...editingAdminDraft,
                        name: trimmedName,
                        isSuperAdmin: isSuperAdminEmail(editingAdminDraft.email),

                        phone: editingAdminDraft.phone ? String(editingAdminDraft.phone).replace(/\D/g, '') : editingAdminDraft.phone
                      }

                      if (editingAdminDraft.notifyChannels?.telegram) {
                        const userEditedManually = editingAdminDraft.telegramChatId !== (originalAdmin?.telegramChatId || '')
                        if (!userEditedManually) {
                          try {
                            const statusRes = await fetch(`/api/admins/telegram-status?botId=${activeBot.id}&adminId=${editingAdminDraft.id}`)
                            const statusData = await statusRes.json()
                            if (statusData.linked && statusData.telegramChatId) {
                              finalDraft = { ...finalDraft, telegramChatId: statusData.telegramChatId }
                            }
                          } catch (err) {
                            console.error('Error refreshing Telegram link status before save:', err)
                          }
                        }
                      }
                      const updatedAdmins = admins.map(a => a.id === finalDraft.id ? finalDraft : a)
                      setAdmins(updatedAdmins)

                      const renamePatch = originalAdmin && String(originalAdmin.name || '').trim() !== trimmedName
                        ? renameAdminInSettings(activeBot.settings, originalAdmin.name, trimmedName)
                        : {}
                      await updateBotSettings(activeBot.id, { admins: updatedAdmins, ...renamePatch })
                      setEditingAdminDraft(null)
                      setSavedMessage('Permisos y notificaciones del administrador actualizados.')
                      setTimeout(() => setSavedMessage(''), 4000)
                    } catch (err: any) {
                      setAdminSettingsError(err.message || 'No se pudo guardar la configuración.')
                    } finally {
                      setSavingAdminSettings(false)
                    }
                  }}
                  className="flex-1 bg-[#FFD400] hover:bg-[#E2B20F] disabled:opacity-50 text-gray-900 font-bold text-xs py-2.5 rounded-lg transition-colors"
                >
                  {savingAdminSettings ? 'Guardando...' : 'Guardar'}
                </button>
              </div>
            </div>
          </div>
        )}

        {showTelegramModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm select-none p-4">
            <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden animate-scale-in relative">
              <button
                type="button"
                onClick={() => setShowTelegramModal(false)}
                className="absolute top-4 right-4 w-7 h-7 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-400 hover:text-gray-700 transition-all"
              >
                <X size={14} />
              </button>

              <div className="p-8 flex flex-col items-center text-center">
                <div className="w-12 h-12 rounded-full bg-sky-500 flex items-center justify-center text-white shadow-lg shadow-sky-500/30 mb-3">
                  <Send size={20} />
                </div>
                <h3 className="text-xl font-bold text-gray-900 mb-6">Telegram</h3>

                <div className="w-full flex border-b border-gray-150 mb-5">
                  <button
                    type="button"
                    onClick={() => { setTelegramTab('new'); setTelegramError('') }}
                    className={`flex-1 pb-2.5 text-xs font-semibold transition-colors border-b-2 -mb-px ${
                      telegramTab === 'new' ? 'text-indigo-600 border-indigo-600' : 'text-gray-400 border-transparent hover:text-gray-600'
                    }`}
                  >
                    Crear Nuevo Bot
                  </button>
                  <button
                    type="button"
                    onClick={() => { setTelegramTab('existing'); setTelegramError('') }}
                    className={`flex-1 pb-2.5 text-xs font-semibold transition-colors border-b-2 -mb-px ${
                      telegramTab === 'existing' ? 'text-indigo-600 border-indigo-600' : 'text-gray-400 border-transparent hover:text-gray-600'
                    }`}
                  >
                    Conectar Bot Existente
                  </button>
                </div>

                <div className="w-full space-y-3.5 text-left mb-5">
                  {telegramTab === 'new' ? (
                    <>
                      <div className="flex items-start gap-3">
                        <span className="shrink-0 w-5 h-5 rounded-full bg-gray-400 text-white text-[10px] font-bold flex items-center justify-center mt-0.5">1</span>
                        <p className="text-xs text-gray-700 leading-relaxed">Abre <strong>@BotFather</strong> en Telegram.</p>
                      </div>
                      <div className="flex items-start gap-3">
                        <span className="shrink-0 w-5 h-5 rounded-full bg-gray-400 text-white text-[10px] font-bold flex items-center justify-center mt-0.5">2</span>
                        <p className="text-xs text-gray-700 leading-relaxed">Envía <strong>/newbot</strong> y sigue las instrucciones.</p>
                      </div>
                      <div className="flex items-start gap-3">
                        <span className="shrink-0 w-5 h-5 rounded-full bg-gray-400 text-white text-[10px] font-bold flex items-center justify-center mt-0.5">3</span>
                        <p className="text-xs text-gray-700 leading-relaxed">Después de crear el bot, recibirá el token de la API del bot. Copie el token de la API y péguelo a continuación.</p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-start gap-3">
                        <span className="shrink-0 w-5 h-5 rounded-full bg-gray-400 text-white text-[10px] font-bold flex items-center justify-center mt-0.5">1</span>
                        <p className="text-xs text-gray-700 leading-relaxed">Abre <strong>@BotFather</strong> en Telegram.</p>
                      </div>
                      <div className="flex items-start gap-3">
                        <span className="shrink-0 w-5 h-5 rounded-full bg-gray-400 text-white text-[10px] font-bold flex items-center justify-center mt-0.5">2</span>
                        <p className="text-xs text-gray-700 leading-relaxed">Envía <strong>/mybots</strong> y elige el bot al que quieres conectarte.</p>
                      </div>
                      <div className="flex items-start gap-3">
                        <span className="shrink-0 w-5 h-5 rounded-full bg-gray-400 text-white text-[10px] font-bold flex items-center justify-center mt-0.5">3</span>
                        <p className="text-xs text-gray-700 leading-relaxed">Copie el token de la API del bot y péguelo a continuación.</p>
                      </div>
                    </>
                  )}
                </div>

                <div className="w-full text-left mb-1.5">
                  <label className="text-xs font-semibold text-gray-800 mb-1.5 block">Bot Token</label>
                  <input
                    type="text"
                    value={telegramTokenInput}
                    onChange={(e) => setTelegramTokenInput(e.target.value)}
                    placeholder="123456789:AAExampleTokenFromBotFather"
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 font-mono focus:outline-none focus:border-indigo-500/80"
                  />
                </div>

                {telegramError && (
                  <p className="w-full text-left text-[11px] text-red-500 font-semibold mb-2">{telegramError}</p>
                )}

                <button
                  type="button"
                  disabled={telegramConnecting || !telegramTokenInput.trim()}
                  onClick={async () => {
                    if (!activeBot) return
                    setTelegramConnecting(true)
                    setTelegramError('')
                    try {
                      const res = await fetch('/api/telegram/connect', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ botId: activeBot.id, token: telegramTokenInput.trim() })
                      })
                      const data = await res.json()
                      if (!res.ok) throw new Error(data.error || 'No se pudo conectar el bot.')

                      setConnectedTelegramBotUsername(data.username)
                      await updateBotSettings(activeBot.id, {
                        connectedTelegramToken: telegramTokenInput.trim(),
                        connectedTelegramBotId: data.id,
                        connectedTelegramBotUsername: data.username
                      })
                      setShowTelegramModal(false)
                      setTelegramTokenInput('')
                      setSavedMessage(`Bot de Telegram @${data.username} conectado exitosamente.`)
                      setTimeout(() => setSavedMessage(''), 4000)
                    } catch (err: any) {
                      setTelegramError(err.message || 'No se pudo conectar el bot.')
                    } finally {
                      setTelegramConnecting(false)
                    }
                  }}
                  className="w-full bg-[#54A9EB] hover:bg-[#4494d6] disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm py-3 rounded-xl transition-all"
                >
                  {telegramConnecting ? 'Conectando...' : 'Continuar'}
                </button>
              </div>
            </div>
          </div>
        )}

        {showEmailModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm select-none p-4">
            <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden animate-scale-in relative max-h-[90vh] overflow-y-auto">
              <button
                type="button"
                onClick={() => setShowEmailModal(false)}
                className="absolute top-4 right-4 w-7 h-7 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-400 hover:text-gray-700 transition-all"
              >
                <X size={14} />
              </button>

              <div className="p-8 flex flex-col items-center text-center">
                <div className="w-12 h-12 rounded-full bg-amber-500 flex items-center justify-center text-white shadow-lg shadow-amber-500/30 mb-3">
                  <Mail size={20} />
                </div>
                <h3 className="text-xl font-bold text-gray-900 mb-2">Conectar Email</h3>
                <p className="text-xs text-gray-500 leading-relaxed mb-5">
                  Usa el correo y una contraseña de aplicación (no la contraseña normal de la cuenta, si tu proveedor la exige) más los servidores IMAP/SMTP de tu proveedor.
                </p>

                <div className="w-full space-y-3.5 text-left mb-2">
                  <div>
                    <label className="text-xs font-semibold text-gray-800 mb-1.5 block">Correo</label>
                    <input
                      type="email"
                      value={emailFormAddress}
                      onChange={(e) => setEmailFormAddress(e.target.value)}
                      placeholder="soporte@tuempresa.com"
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-800 mb-1.5 block">Contraseña</label>
                    <input
                      type="password"
                      value={emailFormPassword}
                      onChange={(e) => setEmailFormPassword(e.target.value)}
                      placeholder="Contraseña de aplicación"
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-xs font-semibold text-gray-800 mb-1.5 block">Servidor IMAP</label>
                      <input
                        type="text"
                        value={emailFormImapHost}
                        onChange={(e) => setEmailFormImapHost(e.target.value)}
                        placeholder="imap.tuproveedor.com"
                        className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 font-mono focus:outline-none focus:border-indigo-500/80"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-800 mb-1.5 block">Puerto IMAP</label>
                      <input
                        type="text"
                        value={emailFormImapPort}
                        onChange={(e) => setEmailFormImapPort(e.target.value)}
                        placeholder="993"
                        className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 font-mono focus:outline-none focus:border-indigo-500/80"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-xs font-semibold text-gray-800 mb-1.5 block">Servidor SMTP</label>
                      <input
                        type="text"
                        value={emailFormSmtpHost}
                        onChange={(e) => setEmailFormSmtpHost(e.target.value)}
                        placeholder="smtp.tuproveedor.com"
                        className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 font-mono focus:outline-none focus:border-indigo-500/80"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-800 mb-1.5 block">Puerto SMTP</label>
                      <input
                        type="text"
                        value={emailFormSmtpPort}
                        onChange={(e) => setEmailFormSmtpPort(e.target.value)}
                        placeholder="587"
                        className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 font-mono focus:outline-none focus:border-indigo-500/80"
                      />
                    </div>
                  </div>
                </div>

                {emailError && (
                  <p className="w-full text-left text-[11px] text-red-500 font-semibold mb-2 mt-1">{emailError}</p>
                )}

                <button
                  type="button"
                  disabled={emailConnecting || !emailFormAddress.trim() || !emailFormPassword.trim() || !emailFormImapHost.trim() || !emailFormSmtpHost.trim()}
                  onClick={async () => {
                    if (!activeBot) return
                    setEmailConnecting(true)
                    setEmailError('')
                    try {
                      const res = await fetch('/api/email/connect', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          botId: activeBot.id,
                          email: emailFormAddress.trim(),
                          password: emailFormPassword,
                          imapHost: emailFormImapHost.trim(),
                          imapPort: emailFormImapPort,
                          smtpHost: emailFormSmtpHost.trim(),
                          smtpPort: emailFormSmtpPort
                        })
                      })
                      const data = await res.json()
                      if (!res.ok) throw new Error(data.error || 'No se pudo conectar el correo.')

                      setConnectedEmailAddress(data.email)
                      await updateBotSettings(activeBot.id, { connectedEmailAddress: data.email })
                      setShowEmailModal(false)
                      setEmailFormPassword('')
                      setSavedMessage(`Correo ${data.email} conectado exitosamente.`)
                      setTimeout(() => setSavedMessage(''), 4000)
                    } catch (err: any) {
                      setEmailError(err.message || 'No se pudo conectar el correo.')
                    } finally {
                      setEmailConnecting(false)
                    }
                  }}
                  className="w-full mt-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm py-3 rounded-xl transition-all"
                >
                  {emailConnecting ? 'Verificando conexión...' : 'Conectar'}
                </button>
              </div>
            </div>
          </div>
        )}

        {showVoiceModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm select-none p-4">
            <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden animate-scale-in relative max-h-[90vh] overflow-y-auto">
              <button
                type="button"
                onClick={() => setShowVoiceModal(false)}
                className="absolute top-4 right-4 w-7 h-7 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-400 hover:text-gray-700 transition-all"
              >
                <X size={14} />
              </button>

              <div className="p-8 flex flex-col items-center text-center">
                <div className="w-12 h-12 rounded-full bg-red-600 flex items-center justify-center text-white shadow-lg shadow-red-600/30 mb-3">
                  <Phone size={20} />
                </div>
                <h3 className="text-xl font-bold text-gray-900 mb-2">Conectar Llamadas (Twilio)</h3>
                <p className="text-xs text-gray-500 leading-relaxed mb-5">
                  Usa el Account SID, el Auth Token y el número de teléfono (en formato internacional, ej. +525512345678) de tu cuenta de Twilio. Configuraremos automáticamente los webhooks de voz sobre ese número.
                </p>

                <div className="w-full space-y-3.5 text-left mb-2">
                  <div>
                    <label className="text-xs font-semibold text-gray-800 mb-1.5 block">Account SID</label>
                    <input
                      type="text"
                      value={voiceFormAccountSid}
                      onChange={(e) => setVoiceFormAccountSid(e.target.value)}
                      placeholder="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 font-mono focus:outline-none focus:border-indigo-500/80"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-800 mb-1.5 block">Auth Token</label>
                    <input
                      type="password"
                      value={voiceFormAuthToken}
                      onChange={(e) => setVoiceFormAuthToken(e.target.value)}
                      placeholder="Auth Token de Twilio"
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 font-mono focus:outline-none focus:border-indigo-500/80"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-800 mb-1.5 block">Número de teléfono</label>
                    <input
                      type="tel"
                      value={voiceFormPhoneNumber}
                      onChange={(e) => setVoiceFormPhoneNumber(e.target.value)}
                      placeholder="+525512345678"
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 font-mono focus:outline-none focus:border-indigo-500/80"
                    />
                  </div>
                </div>

                {voiceError && (
                  <p className="w-full text-left text-[11px] text-red-500 font-semibold mb-2 mt-1">{voiceError}</p>
                )}

                <button
                  type="button"
                  disabled={voiceConnecting || !voiceFormAccountSid.trim() || !voiceFormAuthToken.trim() || !voiceFormPhoneNumber.trim()}
                  onClick={async () => {
                    if (!activeBot) return
                    setVoiceConnecting(true)
                    setVoiceError('')
                    try {
                      const res = await fetch('/api/twilio/connect', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          botId: activeBot.id,
                          accountSid: voiceFormAccountSid.trim(),
                          authToken: voiceFormAuthToken,
                          phoneNumber: voiceFormPhoneNumber.trim()
                        })
                      })
                      const data = await res.json()
                      if (!res.ok) throw new Error(data.error || 'No se pudo conectar Twilio.')

                      setConnectedVoicePhoneNumber(data.phoneNumber)
                      await updateBotSettings(activeBot.id, { connectedVoicePhoneNumber: data.phoneNumber })
                      setShowVoiceModal(false)
                      setVoiceFormAuthToken('')
                      setSavedMessage(`Número ${data.phoneNumber} conectado exitosamente.`)
                      setTimeout(() => setSavedMessage(''), 4000)
                    } catch (err: any) {
                      setVoiceError(err.message || 'No se pudo conectar Twilio.')
                    } finally {
                      setVoiceConnecting(false)
                    }
                  }}
                  className="w-full mt-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm py-3 rounded-xl transition-all"
                >
                  {voiceConnecting ? 'Verificando conexión...' : 'Conectar'}
                </button>
              </div>
            </div>
          </div>
        )}

        {showFacebookModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm select-none">

            <div className="w-full max-w-2xl bg-[#F0F2F5] rounded-2xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col font-sans text-gray-800 animate-scale-in">

              <div className="bg-white border-b border-gray-200 px-6 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-[#1877F2] font-black text-xl tracking-tight select-none">facebook</span>
                </div>
                <div className="flex items-center gap-4">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-full bg-indigo-650 text-white font-bold text-[10px] flex items-center justify-center">
                      GA
                    </div>
                    <span className="text-xs font-bold text-gray-700">Gio</span>
                  </div>
                  <span className="text-xs font-semibold text-gray-500 hover:underline cursor-pointer">Inicio</span>
                </div>
              </div>

              <div className="flex-1 p-8 flex items-center justify-center min-h-[480px]">
                <div className="w-full max-w-md bg-white border border-gray-200 rounded-xl shadow-lg p-8 flex flex-col items-center justify-between min-h-[400px]">

                  {facebookLoginStep === 'login' && (
                    <div className="flex flex-col items-center w-full">

                      <div className="flex items-center gap-4 mb-8">
                        <div className="w-10 h-10 rounded-full bg-blue-50 border border-blue-100 flex items-center justify-center shadow-sm">
                          <svg className="w-6 h-6 text-[#0064E0]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                            <path d="M16.5 7.5c-1.8 0-3.3 1.1-4.5 2.8-1.2-1.7-2.7-2.8-4.5-2.8C4.5 7.5 2 9.8 2 13c0 3 2.5 5 5.5 5 1.8 0 3.3-1.1 4.5-2.8 1.2 1.7 2.7 2.8 4.5 2.8 3 0 5.5-2 5.5-5 0-3.2-2.5-5.5-5.5-5.5z" />
                          </svg>
                        </div>
                        <svg className="w-5 h-5 text-gray-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                        </svg>
                        <div className="w-10 h-10 rounded-xl bg-indigo-650 flex items-center justify-center text-white font-extrabold text-sm shadow-md border border-indigo-500/10">
                          CP
                        </div>
                        <div className="relative w-10 h-10 ml-2">
                          <div className="w-10 h-10 rounded-full bg-indigo-500 text-white font-bold text-xs flex items-center justify-center border-2 border-white shadow-md">
                            GA
                          </div>
                          <div className="absolute -bottom-1 -right-1 bg-[#1877F2] text-white p-0.5 rounded-full border border-white shadow">
                            <Facebook size={9} fill="currentColor" />
                          </div>
                        </div>
                      </div>

                      <h3 className="text-gray-900 font-extrabold text-sm text-center tracking-tight leading-snug max-w-xs mb-2 select-text">
                        {configuringChannel === 'whatsapp' ? 'Vincular WhatsApp Business con ChatbotProIA' :
                         configuringChannel === 'instagram' ? 'Vincular Instagram con ChatbotProIA' :
                         'Vincular Facebook Messenger con ChatbotProIA'}
                      </h3>

                      {!(configuringChannel === 'whatsapp' && useWhatsAppManualConfig) ? (
                        <>
                          <p className="text-gray-550 text-xs text-center font-medium leading-relaxed mb-6 select-text">
                            Permitirá que ChatbotProIA acceda a tus mensajes y automatice respuestas.
                          </p>

                          <div className="bg-gray-50 border border-gray-150 rounded-xl p-4 w-full text-left text-xs mb-6 space-y-2 select-text">
                            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Permisos solicitados:</span>
                            {configuringChannel === 'whatsapp' ? (
                              <>
                                <div className="flex items-center gap-2 text-gray-600 font-medium">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                  <span>Administrar tu cuenta de WhatsApp Business</span>
                                </div>
                                <div className="flex items-center gap-2 text-gray-600 font-medium">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                  <span>Enviar y recibir mensajes de WhatsApp Cloud API</span>
                                </div>
                              </>
                            ) : configuringChannel === 'instagram' ? (
                              <>
                                <div className="mb-3 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-[10px] font-semibold leading-4 text-blue-700">
                                  Inicia sesión con Facebook. En el siguiente paso podrás elegir una de las cuentas profesionales de Instagram vinculadas a las páginas que administras.
                                </div>
                                <div className="flex items-center gap-2 text-gray-600 font-medium">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                  <span>Acceder a tus mensajes de Instagram DM</span>
                                </div>
                                <div className="flex items-center gap-2 text-gray-600 font-medium">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                  <span>Ver información básica de tus cuentas vinculadas</span>
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="flex items-center gap-2 text-gray-600 font-medium">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                  <span>Enviar mensajes desde tus páginas comerciales</span>
                                </div>
                                <div className="flex items-center gap-2 text-gray-600 font-medium">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                  <span>Administrar páginas y ver estadísticas de chats</span>
                                </div>
                              </>
                            )}
                          </div>

                          <div className="w-full mb-6 text-left">
                            {(configuringChannel === 'whatsapp' ? whatsappMetaAppId : metaAppId) ? (
                              <div className="bg-blue-50/50 border border-blue-100/50 rounded-xl p-3 text-xs text-blue-700 font-medium">
                                <span className="font-bold block text-[10px] text-blue-800 uppercase tracking-wider mb-0.5">App ID Configurado:</span>
                                <code className="font-mono bg-blue-100/50 px-1 py-0.5 rounded text-[11px] font-bold">{configuringChannel === 'whatsapp' ? whatsappMetaAppId : metaAppId}</code>
                              </div>
                            ) : (
                              <div className="bg-red-50 border border-red-100 rounded-xl p-3 text-xs text-red-700 font-medium">
                                ⚠️ <strong className="font-bold">Error:</strong> No se ha configurado el App ID para {configuringChannel === 'whatsapp' ? 'WhatsApp' : 'Facebook'} en el panel de Super Administrador.
                              </div>
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="w-full space-y-4 mb-6 text-left">
                          <div className="space-y-1.5">
                            <label className="text-xs font-bold text-gray-700 block">ID de cuenta comercial de WhatsApp (WABA)</label>
                            <input
                              type="text"
                              value={manualWhatsAppWabaId}
                              onChange={(e) => setManualWhatsAppWabaId(e.target.value)}
                              placeholder="Ej: 10482938491"
                              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <label className="text-xs font-bold text-gray-700 block">Access Token</label>
                            <textarea
                              rows={4}
                              value={manualWhatsAppAccessToken}
                              onChange={(e) => setManualWhatsAppAccessToken(e.target.value)}
                              placeholder="Pega el token de acceso de usuario del sistema (System User Access Token)"
                              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-yellow-500 font-mono resize-none"
                            />
                          </div>
                        </div>
                      )}

                      {configuringChannel === 'whatsapp' && (
                        <div className="w-full flex flex-col gap-2.5 mb-6 text-left select-none">
                          <label className="flex items-center gap-2.5 text-xs font-bold text-gray-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={true}
                              onChange={() => setUseWhatsAppManualConfig(prev => !prev)}
                              className="accent-[#FFD400] w-4 h-4 rounded cursor-pointer"
                            />
                            <span className="text-gray-750">Conecte una cuenta comercial de WhatsApp existente.</span>
                          </label>
                          <label className="flex items-center gap-2.5 text-xs font-bold text-gray-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={useWhatsAppManualConfig}
                              onChange={(e) => setUseWhatsAppManualConfig(e.target.checked)}
                              className="accent-[#FFD400] w-4 h-4 rounded cursor-pointer"
                            />
                            <span className="text-gray-750">Conexión manual mediante el token de acceso de usuario del sistema.</span>
                          </label>
                        </div>
                      )}

                      <div className="w-full flex gap-3 select-none">
                        <button
                          type="button"
                          onClick={() => {
                            setShowFacebookModal(false)
                            setConfiguringChannel(null)
                            setFacebookLoginStep('login')
                            setUseWhatsAppManualConfig(false)
                          }}
                          className="flex-1 bg-[#E4E6EB] hover:bg-[#D8DADF] text-[#050505] font-bold text-xs py-2.5 px-4 rounded-lg transition-colors border border-transparent active:scale-98"
                        >
                          Cancelar
                        </button>
                        {configuringChannel === 'whatsapp' ? (
                          <button
                            type="button"
                            onClick={useWhatsAppManualConfig ? handleWhatsAppManualConnect : handleMetaLogin}
                            className="flex-1 bg-[#FFD400] hover:bg-[#E2B20F] text-gray-900 font-bold text-xs py-2.5 px-4 rounded-lg transition-colors border border-transparent shadow active:scale-98"
                          >
                            Continuar
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleMetaLogin}
                            className="flex-1 bg-[#1877F2] hover:bg-[#166FE5] disabled:opacity-50 disabled:hover:bg-[#1877F2] text-white font-bold text-xs py-2.5 px-4 rounded-lg transition-colors border border-transparent shadow shadow-blue-500/10 active:scale-98"
                          >
                            Continuar con Facebook
                          </button>
                        )}
                      </div>

                      {configuringChannel === 'messenger' && (
                        <button
                          type="button"
                          onClick={() => setFacebookLoginStep('manual_config')}
                          className="text-xs text-indigo-650 hover:underline font-bold mt-6 block text-center"
                        >
                          Conectar usando el ID de la página de Facebook
                        </button>
                      )}

                      {configuringChannel === 'whatsapp' && (licencia?.mode === 'licencia' ? licencia.whatsappSignup : whatsappCoexistenceConfigId) && (
                        <button
                          type="button"
                          disabled={coexistenceConnecting}
                          onClick={handleWhatsAppCoexistenceLogin}
                          className="w-full mt-6 text-xs text-center text-emerald-700 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 border border-emerald-100 font-bold py-2.5 px-4 rounded-lg transition-colors"
                        >
                          {coexistenceConnecting ? 'Conectando…' : '¿Este número ya está activo en la app de WhatsApp Business? Conectar con Coexistencia'}
                        </button>
                      )}
                    </div>
                  )}

                  {facebookLoginStep === 'manual_config' && (
                    <div className="flex flex-col w-full h-full text-left font-sans">
                      <div className="flex items-center justify-between border-b border-gray-150 pb-3 mb-4">
                        <div>
                          <h4 className="text-xs font-bold text-gray-900">Configurar Página Manualmente</h4>
                          <p className="text-[10px] text-gray-400 font-medium leading-relaxed mt-0.5">
                            Ingresa el ID y token de tu página comercial de Facebook.
                          </p>
                        </div>
                      </div>

                      <div className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-medium">
                          <div>
                            <label className="text-[9px] uppercase font-bold text-gray-400 block mb-1">Nombre de la Página</label>
                            <input
                              type="text"
                              value={connectedFacebookPageName || ''}
                              onChange={(e) => setConnectedFacebookPageName(e.target.value)}
                              placeholder="Ej: ChatbotProIA Page"
                              className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none focus:bg-white"
                            />
                          </div>
                          <div>
                            <label className="text-[9px] uppercase font-bold text-gray-400 block mb-1">ID de la Página (Page ID)</label>
                            <input
                              type="text"
                              value={connectedFacebookPageId || ''}
                              onChange={(e) => setConnectedFacebookPageId(e.target.value)}
                              placeholder="Ej: 10482938491"
                              className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-850 font-mono focus:outline-none focus:bg-white"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[9px] uppercase font-bold text-gray-400 block">Page Access Token</label>
                          <textarea
                            rows={3}
                            value={connectedFacebookPageToken || ''}
                            onChange={(e) => setConnectedFacebookPageToken(e.target.value)}
                            placeholder="Pega el Page Access Token generado en Meta for Developers"
                            className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-850 font-mono focus:outline-none focus:bg-white resize-none"
                          />
                        </div>

                        <div className="w-full flex gap-3 pt-4 select-none">
                          <button
                            type="button"
                            onClick={() => setFacebookLoginStep('login')}
                            className="flex-1 bg-[#E4E6EB] hover:bg-[#D8DADF] text-[#050505] font-bold text-xs py-2.5 px-4 rounded-lg transition-colors border border-transparent active:scale-98"
                          >
                            Volver
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (!connectedFacebookPageName || !connectedFacebookPageId || !connectedFacebookPageToken) {
                                alert('Por favor, rellena todos los campos para conectar la página manualmente.')
                                return
                              }
                              setSavedMessage('Sincronizando página manual con el servidor...')
                              updateBotSettings(activeBot.id, {
                                connectedFacebookPageName,
                                connectedFacebookPageId,
                                connectedFacebookPageToken
                              }).then(success => {
                                if (success) {
                                  setSavedMessage('Página configurada manualmente y sincronizada con éxito.')
                                } else {
                                  setSavedMessage('⚠️ Guardado local, pero falló la sincronización con Supabase. Verifica si tu base de datos de Supabase está pausada.')
                                }
                                setTimeout(() => setSavedMessage(''), 6000)
                              })
                              setActiveChannels({ ...activeChannels, messenger: true })
                              setShowFacebookModal(false)
                              setFacebookLoginStep('login')
                            }}
                            className="flex-1 bg-[#1877F2] hover:bg-[#166FE5] text-white font-bold text-xs py-2.5 px-4 rounded-lg transition-colors border border-transparent shadow shadow-blue-500/10 active:scale-98"
                          >
                            Conectar Página
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {facebookLoginStep === 'manual_whatsapp_config' && (
                    <div className="flex flex-col w-full h-full text-left font-sans">
                      <div className="flex items-center justify-between border-b border-gray-150 pb-3 mb-4">
                        <div>
                          <h4 className="text-xs font-bold text-gray-900">Ingresar Datos de WhatsApp Manualmente</h4>
                          <p className="text-[10px] text-gray-400 font-medium leading-relaxed mt-0.5">
                            Ingresa los IDs y el token permanente de tu cuenta de WhatsApp Business.
                          </p>
                        </div>
                      </div>

                      <div className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-medium">
                          <div>
                            <label className="text-[9px] uppercase font-bold text-gray-400 block mb-1">Número de Teléfono (Phone Number)</label>
                            <input
                              type="text"
                              value={manualWhatsAppPhoneNum}
                              onChange={(e) => setManualWhatsAppPhoneNum(e.target.value)}
                              placeholder="Ej: 5215512345678"
                              className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none focus:bg-white"
                            />
                          </div>
                          <div>
                            <label className="text-[9px] uppercase font-bold text-gray-400 block mb-1">ID de Número de Teléfono (Phone ID)</label>
                            <input
                              type="text"
                              value={manualWhatsAppPhoneId}
                              onChange={(e) => setManualWhatsAppPhoneId(e.target.value)}
                              placeholder="Ej: 10482938491"
                              className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-850 font-mono focus:outline-none focus:bg-white"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-medium">
                          <div>
                            <label className="text-[9px] uppercase font-bold text-gray-400 block mb-1">WABA ID (ID de Cuenta Comercial)</label>
                            <input
                              type="text"
                              value={manualWhatsAppWabaId}
                              onChange={(e) => setManualWhatsAppWabaId(e.target.value)}
                              placeholder="Ej: 20482938492"
                              className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-850 font-mono focus:outline-none focus:bg-white"
                            />
                          </div>
                          <div>

                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[9px] uppercase font-bold text-gray-400 block">Access Token</label>
                          <textarea
                            rows={3}
                            value={manualWhatsAppAccessToken}
                            onChange={(e) => setManualWhatsAppAccessToken(e.target.value)}
                            placeholder="Pega el token permanente generado en Meta for Developers"
                            className="w-full bg-gray-55 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs text-gray-850 font-mono focus:outline-none focus:bg-white resize-none"
                          />
                        </div>

                        <div className="w-full flex gap-3 pt-4 select-none">
                          <button
                            type="button"
                            onClick={() => setFacebookLoginStep('login')}
                            className="flex-1 bg-[#E4E6EB] hover:bg-[#D8DADF] text-[#050505] font-bold text-xs py-2.5 px-4 rounded-lg transition-colors border border-transparent active:scale-98"
                          >
                            Volver
                          </button>
                          <button
                            type="button"
                            onClick={handleWhatsAppManualFallbackConnect}
                            className="flex-1 bg-[#FFD400] hover:bg-[#E2B20F] text-gray-900 font-bold text-xs py-2.5 px-4 rounded-lg transition-colors border border-transparent shadow active:scale-98"
                          >
                            Conectar WhatsApp
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {facebookLoginStep === 'loading' && (
                    <div className="flex flex-col items-center justify-center flex-1 py-12 w-full">
                      <div className="w-12 h-12 rounded-full border-4 border-[#1877F2]/10 border-t-[#1877F2] animate-spin mb-6" />
                      <h4 className="text-gray-800 font-extrabold text-sm text-center mb-1">
                        {configuringChannel === 'whatsapp' ? 'Cargando tus números de WhatsApp Business...' :
                         configuringChannel === 'instagram' ? 'Cargando tus cuentas de Instagram Professional...' :
                         'Cargando tus páginas comerciales de Facebook...'}
                      </h4>
                      <p className="text-gray-400 text-[10px] font-medium text-center max-w-xs leading-relaxed">
                        Consultando de forma segura tus cuentas a través de Meta Graph API.
                      </p>
                    </div>
                  )}

                  {facebookLoginStep === 'select_page' && (
                    <div className="flex flex-col w-full h-full text-left font-sans">
                      <div className="flex items-center justify-between border-b border-gray-150 pb-3 mb-4">
                        <div>
                          <h4 className="text-xs font-bold text-gray-900">
                            {configuringChannel === 'whatsapp' ? 'Seleccionar Número de WhatsApp' :
                             configuringChannel === 'instagram' ? 'Seleccionar Perfil de Instagram' :
                             'Seleccionar Página de Facebook'}
                          </h4>
                          <p className="text-[10px] text-gray-400 font-medium leading-relaxed mt-0.5">
                            {configuringChannel === 'whatsapp' ? 'Elige el número de teléfono verificado para tu chatbot.' :
                             configuringChannel === 'instagram' ? 'Elige la cuenta comercial que automatizará los DMs.' :
                             'Elige la Fanpage que responderá en Messenger.'}
                          </p>
                        </div>
                      </div>

                      {(configuringChannel === 'messenger' || configuringChannel === 'instagram') && (
                        <div className="mb-4">
                          <input
                            type="text"
                            placeholder={configuringChannel === 'instagram' ? 'Buscar cuenta de Instagram...' : 'Buscar página...'}
                            value={pageSearchQuery}
                            onChange={(e) => setPageSearchQuery(e.target.value)}
                            className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2.5 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 focus:bg-white transition-all font-medium"
                          />
                        </div>
                      )}

                      <div className="space-y-2.5 max-h-[220px] overflow-y-auto pr-1">
                        {metaAssetsList
                          .filter(asset => {
                            if (configuringChannel !== 'messenger' && configuringChannel !== 'instagram') return true
                            const displayName = asset.name || asset.username || ''
                            return displayName.toLowerCase().includes(pageSearchQuery.toLowerCase())
                          })
                          .map((asset) => {
                            const initials = asset.name ? asset.name.substring(0, 2).toUpperCase() : 'AS'
                            const displayName = asset.name || asset.username || 'Recurso de Meta'
                            const displayCategory = asset.details || asset.category || 'Categoría no disponible'

                            const isConnected = configuringChannel === 'messenger'
                              ? connectedFacebookPageId === asset.id
                              : configuringChannel === 'instagram'
                                ? activeBot?.settings?.connectedInstagramId === asset.id
                                : false

                            return (
                              <div key={asset.id} className="bg-[#f8f9fa] border border-gray-150 p-3 rounded-xl flex items-center justify-between gap-4 hover:border-gray-200 transition-colors animate-fade-in">
                                <div className="flex items-center gap-3">
                                  <div className={`w-8 h-8 overflow-hidden rounded-full flex items-center justify-center shrink-0 ${
                                    configuringChannel === 'whatsapp' ? 'bg-emerald-50 border border-emerald-100 text-emerald-600' :
                                    configuringChannel === 'instagram' ? 'bg-pink-50 border border-pink-100 text-pink-650' :
                                    'bg-blue-50 border border-blue-100 text-blue-600 font-bold text-[10px]'
                                  }`}>
                                    {configuringChannel === 'whatsapp' ? <Phone size={14} /> :
                                     configuringChannel === 'instagram' && asset.profilePicture ? <img src={asset.profilePicture} alt="" className="h-full w-full object-cover" /> :
                                     configuringChannel === 'instagram' ? <Instagram size={14} /> :
                                     initials}
                                  </div>
                                  <div className="min-w-0">
                                    <h5 className="text-[11px] font-bold text-gray-800 truncate max-w-[200px]">{displayName}</h5>
                                    <p className="text-[9px] text-gray-400 font-semibold">{displayCategory}</p>
                                  </div>
                                </div>

                                {isConnected ? (
                                  <button
                                    type="button"
                                    disabled
                                    className="bg-[#14b8a6] text-white font-extrabold text-[10px] py-1.5 px-4 rounded-xl cursor-default opacity-80"
                                  >
                                    Conectado
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedFacebookPage(displayName)
                                      setSelectedMetaAsset(asset)
                                      setFacebookLoginStep('success')
                                    }}
                                    className="bg-[#14b8a6]/10 hover:bg-[#14b8a6] text-[#14b8a6] hover:text-white font-extrabold text-[10px] py-1.5 px-4 rounded-xl transition-all border border-[#14b8a6]/20 active:scale-95"
                                  >
                                    Conectar
                                  </button>
                                )}
                              </div>
                            )
                          })}
                        {metaAssetsList.filter(asset => {
                          if (configuringChannel !== 'messenger' && configuringChannel !== 'instagram') return true
                          const displayName = asset.name || asset.username || ''
                          return displayName.toLowerCase().includes(pageSearchQuery.toLowerCase())
                        }).length === 0 && (
                          <div className="text-center py-8 text-gray-400 text-xs italic">
                            No se encontraron recursos comerciales. Asegúrate de tener permisos en Meta Business Suite.
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col items-center justify-center mt-6 w-full gap-3 select-none">
                        <button
                          type="button"
                          onClick={() => {
                            setFacebookLoginStep('login')
                            setPageSearchQuery('')
                          }}
                          className="text-[#1877F2] hover:underline text-[10px] font-bold text-center"
                        >
                          Atrás
                        </button>

                        {configuringChannel === 'messenger' && (
                          <button
                            type="button"
                            onClick={() => {
                              setFacebookLoginStep('manual_config')
                              setPageSearchQuery('')
                            }}
                            className="text-xs text-indigo-650 hover:underline font-bold"
                          >
                            Conectar usando el ID de la página de Facebook
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {facebookLoginStep === 'success' && (
                    <div className="flex flex-col items-center justify-center w-full flex-1 py-4 text-center">
                      <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600 mb-4 shadow-sm animate-bounce">
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                        </svg>
                      </div>
                      <h4 className="text-gray-900 font-extrabold text-sm mb-2">Cuenta seleccionada</h4>
                      <p className="text-gray-550 text-xs max-w-xs font-medium leading-relaxed mb-8 select-text">
                        Antes de finalizar, validaremos con Meta todos los permisos de: <strong className="text-indigo-650 font-bold">{selectedFacebookPage}</strong>.
                      </p>

                      <button
                        type="button"
                        onClick={async () => {
                          if (!selectedFacebookPage || !configuringChannel) return

                          setSavedMessage('Validando permisos con Meta...')
                          if (configuringChannel === 'messenger' || configuringChannel === 'instagram') {
                            const pageId = configuringChannel === 'instagram'
                              ? (selectedMetaAsset?.pageId || '')
                              : (selectedMetaAsset?.id || '')
                            const subscription = await subscribePageWebhook(pageId, selectedMetaAsset?.accessToken || '')
                            if (!subscription.success) {
                              const errorMessage = `Meta no concedió el permiso necesario para recibir mensajes. Vuelve a iniciar sesión y acepta todos los permisos. Detalle: ${subscription.error}`
                              if (configuringChannel === 'instagram') setInstagramConnectionError(errorMessage)
                              setSavedMessage(errorMessage)
                              alert(errorMessage)
                              setFacebookLoginStep('login')
                              return
                            }
                          }

                          const payload: any = {}
                          if (configuringChannel === 'messenger') {
                            setConnectedFacebookPageName(selectedFacebookPage)
                            setConnectedFacebookPageId(selectedMetaAsset?.id || '')
                            setConnectedFacebookPageToken(selectedMetaAsset?.accessToken || '')
                            payload.connectedFacebookPageName = selectedFacebookPage
                            payload.connectedFacebookPageId = selectedMetaAsset?.id || ''
                            payload.connectedFacebookPageToken = selectedMetaAsset?.accessToken || ''
                          } else if (configuringChannel === 'whatsapp') {
                            setConnectedWhatsAppPhoneNumber(selectedFacebookPage)
                            payload.connectedWhatsAppPhoneNumber = selectedFacebookPage
                            payload.connectedWhatsAppPhoneId = selectedMetaAsset?.phoneId || ''
                            payload.connectedWhatsAppWabaId = selectedMetaAsset?.wabaId || ''
                            payload.connectedWhatsAppToken = selectedMetaAsset?.accessToken || ''
                          } else if (configuringChannel === 'instagram') {
                            setConnectedInstagramProfileName(selectedFacebookPage)
                            payload.connectedInstagramProfileName = selectedFacebookPage
                            payload.connectedInstagramUsername = String(selectedMetaAsset?.username || '').replace(/^@/, '')
                            payload.connectedInstagramProfilePicture = selectedMetaAsset?.profilePicture || ''
                            payload.connectedInstagramId = selectedMetaAsset?.id || ''
                            payload.connectedInstagramPageId = selectedMetaAsset?.pageId || ''
                            payload.connectedInstagramToken = selectedMetaAsset?.accessToken || ''
                            payload.instagramAuthMode = 'facebook_login'
                            payload.instagramTokenExpiresAt = null
                          }

                          const updatedActiveChannels = { ...activeChannels, [configuringChannel]: true }
                          payload.activeChannels = updatedActiveChannels

                          const success = await updateBotSettings(activeBot.id, payload)
                          if (!success) {
                            setSavedMessage('⚠️ Meta autorizó el canal, pero falló la sincronización con el servidor.')
                            setTimeout(() => setSavedMessage(''), 6000)
                            return
                          }

                          setSavedMessage('Canal configurado y sincronizado con éxito.')
                          if (configuringChannel === 'instagram') setInstagramConnectionError('')
                          setActiveChannels(updatedActiveChannels)
                          setShowFacebookModal(false)
                          setConfiguringChannel(null)
                          setFacebookLoginStep('login')
                          setPageSearchQuery('')
                          setTimeout(() => setSavedMessage(''), 6000)
                        }}
                        className="w-full bg-[#1877F2] hover:bg-[#166FE5] text-white font-bold text-xs py-2.5 px-4 rounded-lg transition-colors border border-transparent shadow shadow-blue-500/10 active:scale-98"
                      >
                        Finalizar Configuración
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {showAutomationModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm overflow-y-auto p-4 select-none">
            <div className="w-full max-w-2xl bg-white border border-gray-150 rounded-3xl shadow-2xl overflow-hidden flex flex-col font-sans text-gray-800 animate-scale-in my-8 max-h-[90vh]">

              <div className="bg-white border-b border-gray-150 px-6 py-4 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-[#FFD400] flex items-center justify-center shadow-sm">
                    {selectedAutomationType === 'fb_comments' ? (
                      <Facebook className="text-gray-900" size={16} fill="currentColor" />
                    ) : (
                      <Instagram className="text-gray-900" size={16} />
                    )}
                  </div>
                  <h3 className="text-xs font-bold text-gray-900">
                    {selectedAutomationType === 'fb_comments' && 'Configuración de Automatización de Comentarios (Facebook)'}
                    {selectedAutomationType === 'ig_comments' && 'Configuración de Automatización de Comentarios (Instagram)'}
                    {selectedAutomationType === 'ig_stories' && 'Configuración de Automatización de Historias (Instagram)'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAutomationModal(false)}
                  className="text-gray-400 hover:text-gray-600 transition-colors"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-6 space-y-6 overflow-y-auto flex-1 text-left">

                <div className="space-y-2.5 bg-[#f8f9fa] border border-gray-150 p-5 rounded-2xl">
                  <span className="text-[10px] font-extrabold text-gray-450 uppercase tracking-wider block">
                    Seguimiento de comentarios sobre
                  </span>
                  <div className="flex items-center gap-6">
                    <label onClick={() => setTrackingType('all')} className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-gray-700 select-none">
                      <input type="radio" checked={trackingType === 'all'} onChange={() => {}} className="accent-indigo-650" />
                      Todas las Publicaciones
                    </label>
                    <label onClick={() => setTrackingType('specific')} className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-gray-700 select-none">
                      <input type="radio" checked={trackingType === 'specific'} onChange={() => {}} className="accent-indigo-650" />
                      Publicación Específica
                    </label>
                  </div>
                  {trackingType === 'specific' && (
                    <div className="mt-2.5 animate-scale-in">
                      <select
                        value={specificPostId}
                        onChange={(e) => setSpecificPostId(e.target.value)}
                        className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-800 focus:outline-none cursor-pointer"
                      >
                        <option value="Publicación de Lanzamiento">Lanzamiento Oficial (Último post)</option>
                        <option value="Anuncio de Verano">Campaña de Anuncios de Verano</option>
                        <option value="Anuncio de Navidad">Oferta Especial de Temporada</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="space-y-2.5 bg-[#f8f9fa] border border-gray-150 p-5 rounded-2xl">
                  <span className="text-[10px] font-extrabold text-gray-455 uppercase tracking-wider block">
                    Respuesta privada con
                  </span>
                  <div className="flex items-center gap-6 mb-2">
                    <label onClick={() => setPrivateReplyType('text')} className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-gray-700 select-none">
                      <input type="radio" checked={privateReplyType === 'text'} onChange={() => {}} className="accent-indigo-650" />
                      Texto
                    </label>
                    <label onClick={() => setPrivateReplyType('flow')} className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-gray-700 select-none">
                      <input type="radio" checked={privateReplyType === 'flow'} onChange={() => {}} className="accent-indigo-650" />
                      Flujo
                    </label>
                    <label onClick={() => setPrivateReplyType('none')} className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-gray-700 select-none">
                      <input type="radio" checked={privateReplyType === 'none'} onChange={() => {}} className="accent-indigo-650" />
                      Ninguno
                    </label>
                  </div>

                  {privateReplyType === 'text' && (
                    <textarea
                      rows={3}
                      value={privateReplyText}
                      placeholder="Mensaje..."
                      onChange={(e) => setPrivateReplyText(e.target.value)}
                      className="w-full bg-white border border-gray-200 rounded-xl p-3 text-xs text-gray-800 focus:outline-none resize-none font-sans font-semibold"
                    />
                  )}
                  {privateReplyType === 'flow' && (
                    <select
                      value={privateReplyFlowId}
                      onChange={(e) => setPrivateReplyFlowId(e.target.value)}
                      className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-semibold text-gray-800 focus:outline-none cursor-pointer"
                    >
                      <option value="">Seleccionar un flujo visual...</option>
                      {activeBotFlows.map(flow => (
                        <option key={flow.id} value={flow.id}>{flow.name}</option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="space-y-2.5 bg-[#f8f9fa] border border-gray-150 p-5 rounded-2xl">
                  <span className="text-[10px] font-extrabold text-gray-455 uppercase tracking-wider block">
                    Respuesta pública al comentario
                  </span>
                  <div className="flex items-center gap-6 mb-2">
                    <label onClick={() => setPublicReplyType('text')} className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-gray-700 select-none">
                      <input type="radio" checked={publicReplyType === 'text'} onChange={() => {}} className="accent-indigo-650" />
                      Texto
                    </label>
                    <label onClick={() => setPublicReplyType('flow')} className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-gray-700 select-none">
                      <input type="radio" checked={publicReplyType === 'flow'} onChange={() => {}} className="accent-indigo-650" />
                      Flujo
                    </label>
                    <label onClick={() => setPublicReplyType('none')} className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-gray-700 select-none">
                      <input type="radio" checked={publicReplyType === 'none'} onChange={() => {}} className="accent-indigo-650" />
                      Ninguno
                    </label>
                  </div>

                  {publicReplyType === 'text' && (
                    <textarea
                      rows={2}
                      value={publicReplyText}
                      placeholder="Mensaje de respuesta pública..."
                      onChange={(e) => setPublicReplyText(e.target.value)}
                      className="w-full bg-white border border-gray-200 rounded-xl p-3 text-xs text-gray-800 focus:outline-none resize-none font-sans font-semibold"
                    />
                  )}
                  {publicReplyType === 'flow' && (
                    <select
                      value={publicReplyFlowId}
                      onChange={(e) => setPublicReplyFlowId(e.target.value)}
                      className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-semibold text-gray-800 focus:outline-none cursor-pointer"
                    >
                      <option value="">Seleccionar un flujo visual...</option>
                      {activeBotFlows.map(flow => (
                        <option key={flow.id} value={flow.id}>{flow.name}</option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="space-y-2.5 bg-[#f8f9fa] border border-gray-150 p-5 rounded-2xl">
                  <span className="text-[10px] font-extrabold text-gray-455 uppercase tracking-wider block">
                    Responder A
                  </span>
                  <div className="flex flex-col md:flex-row md:items-center gap-4 mb-2">
                    <label onClick={() => setReplyToType('all')} className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-gray-700 select-none">
                      <input type="radio" checked={replyToType === 'all'} onChange={() => {}} className="accent-indigo-650" />
                      Todos los comentarios
                    </label>
                    <label onClick={() => setReplyToType('equal')} className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-gray-700 select-none">
                      <input type="radio" checked={replyToType === 'equal'} onChange={() => {}} className="accent-indigo-650" />
                      Comentarios iguales a
                    </label>
                    <label onClick={() => setReplyToType('contain')} className="flex items-center gap-2 cursor-pointer text-[11px] font-bold text-gray-700 select-none">
                      <input type="radio" checked={replyToType === 'contain'} onChange={() => {}} className="accent-indigo-650" />
                      Comentarios que contienen
                    </label>
                  </div>

                  {replyToType !== 'all' && (
                    <input
                      type="text"
                      value={replyToKeywords}
                      placeholder="Ej. precio, info, quiero..."
                      onChange={(e) => setReplyToKeywords(e.target.value)}
                      className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none font-semibold animate-scale-in"
                    />
                  )}
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setShowMoreOptions(!showMoreOptions)}
                    className="text-[11px] font-black text-[#FFD400] hover:text-[#e5be00] flex items-center gap-1.5 tracking-wide transition-all uppercase"
                  >
                    <span>{showMoreOptions ? '▼ Ocultar Opciones' : '▶ Más Opciones'}</span>
                  </button>

                  {showMoreOptions && (
                    <div className="mt-4 space-y-4 border-t border-gray-150 pt-4 animate-scale-in">

                      <div className="bg-[#f8f9fa] border border-gray-150 p-4 rounded-2xl space-y-2">
                        <label className="text-[10px] font-extrabold text-gray-455 uppercase tracking-wider block">
                          Excluir comentarios con estas palabras clave (Opcional)
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            placeholder="Ej. spam, estafa..."
                            value={newExcludeKeyword}
                            onChange={(e) => setNewExcludeKeyword(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                if (newExcludeKeyword.trim()) {
                                  setExcludeKeywords([...excludeKeywords, newExcludeKeyword.trim()])
                                  setNewExcludeKeyword('')
                                }
                              }
                            }}
                            className="flex-1 bg-white border border-gray-200 rounded-xl px-3 py-1.5 text-xs text-gray-800 focus:outline-none font-semibold"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (newExcludeKeyword.trim()) {
                                setExcludeKeywords([...excludeKeywords, newExcludeKeyword.trim()])
                                setNewExcludeKeyword('')
                              }
                            }}
                            className="bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 px-4 py-1.5 rounded-xl text-xs font-bold transition-all border border-gray-300"
                          >
                            + Añadir
                          </button>
                        </div>
                        {excludeKeywords.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-2">
                            {excludeKeywords.map((kw, i) => (
                              <span key={i} className="flex items-center gap-1 text-[10px] bg-red-50 text-red-600 font-bold border border-red-150 rounded-lg px-2 py-0.5 animate-scale-in">
                                {kw}
                                <button
                                  type="button"
                                  onClick={() => setExcludeKeywords(excludeKeywords.filter((_, idx) => idx !== i))}
                                  className="text-red-400 hover:text-red-600 font-extrabold text-[9px]"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="bg-[#f8f9fa] border border-gray-150 p-4 rounded-2xl space-y-1.5">

                        <div className="flex items-center justify-between py-2 border-b border-gray-150 last:border-0">
                          <span className="text-[10.5px] text-gray-700 font-bold">Ocultar comentarios con estas palabras clave</span>
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={hideCommentsWithKeywords}
                              onChange={(e) => setHideCommentsWithKeywords(e.target.checked)}
                              className="sr-only peer"
                            />
                            <div className="w-8 h-4.5 bg-gray-200 rounded-full peer peer-focus:ring-0 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                          </label>
                        </div>

                        <div className="flex items-center justify-between py-2 border-b border-gray-150 last:border-0">
                          <span className="text-[10.5px] text-gray-700 font-bold">Responder sólo a los nuevos contactos</span>
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={onlyNewContacts}
                              onChange={(e) => setOnlyNewContacts(e.target.checked)}
                              className="sr-only peer"
                            />
                            <div className="w-8 h-4.5 bg-gray-200 rounded-full peer peer-focus:ring-0 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                          </label>
                        </div>

                        <div className="flex items-center justify-between py-2 border-b border-gray-150 last:border-0">
                          <span className="text-[10.5px] text-gray-700 font-bold">Responder solo una vez a cada usuario en un post</span>
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={onlyOncePerUser}
                              onChange={(e) => setOnlyOncePerUser(e.target.checked)}
                              className="sr-only peer"
                            />
                            <div className="w-8 h-4.5 bg-gray-200 rounded-full peer peer-focus:ring-0 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                          </label>
                        </div>

                        <div className="flex items-center justify-between py-2 border-b border-gray-150 last:border-0">
                          <span className="text-[10.5px] text-gray-700 font-bold">Me gusta el comentario del usuario</span>
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={likeComment}
                              onChange={(e) => setLikeComment(e.target.checked)}
                              className="sr-only peer"
                            />
                            <div className="w-8 h-4.5 bg-gray-200 rounded-full peer peer-focus:ring-0 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                          </label>
                        </div>

                        <div className="flex items-center justify-between py-2 border-b border-gray-150 last:border-0">
                          <span className="text-[10.5px] text-gray-700 font-bold">Responder a los usuarios que ya han comentado en otros posts</span>
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={replyAlreadyCommented}
                              onChange={(e) => setReplyAlreadyCommented(e.target.checked)}
                              className="sr-only peer"
                            />
                            <div className="w-8 h-4.5 bg-gray-200 rounded-full peer peer-focus:ring-0 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                          </label>
                        </div>

                        <div className="flex items-center justify-between py-2 border-b border-gray-150 last:border-0">
                          <span className="text-[10.5px] text-gray-700 font-bold">No responder a las respuestas de los comentarios</span>
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={noReplyToReplies}
                              onChange={(e) => setNoReplyToReplies(e.target.checked)}
                              className="sr-only peer"
                            />
                            <div className="w-8 h-4.5 bg-gray-200 rounded-full peer peer-focus:ring-0 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                          </label>
                        </div>

                        <div className="flex items-center justify-between py-2 border-b border-gray-150 last:border-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10.5px] text-gray-700 font-bold">Rastrear si un usuario etiqueta a otros usuarios</span>
                            <span className="text-[9px] text-gray-400 cursor-help" title="Detecta menciones como @amigo en los comentarios">ⓘ</span>
                          </div>
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={trackTags}
                              onChange={(e) => setTrackTags(e.target.checked)}
                              className="sr-only peer"
                            />
                            <div className="w-8 h-4.5 bg-gray-200 rounded-full peer peer-focus:ring-0 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-[#FFD400]"></div>
                          </label>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2.5 bg-[#f8f9fa] border border-gray-150 p-5 rounded-2xl">
                  <span className="text-[10px] font-extrabold text-gray-455 uppercase tracking-wider block">
                    Responder Después
                  </span>
                  <select
                    value={replyDelay}
                    onChange={(e) => setReplyDelay(e.target.value)}
                    className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2.5 text-xs font-semibold text-gray-800 focus:outline-none cursor-pointer"
                  >
                    <option value="Inmediatamente">Inmediatamente</option>
                    <option value="1 minuto">1 minuto</option>
                    <option value="5 minutos">5 minutos</option>
                    <option value="10 minutos">10 minutos</option>
                    <option value="30 minutos">30 minutos</option>
                    <option value="1 hora">1 hora</option>
                  </select>
                </div>

              </div>

              <div className="bg-gray-50 border-t border-gray-150 px-6 py-4 flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowAutomationModal(false)}
                  className="bg-white border border-gray-200 hover:bg-gray-55 text-gray-700 px-5 py-2.5 rounded-xl text-xs font-bold transition-all border border-gray-300"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveAutomationSettings}
                  className="bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-2.5 rounded-xl text-xs font-bold shadow-lg shadow-indigo-500/20 transition-all"
                >
                  Guardar Configuración
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
