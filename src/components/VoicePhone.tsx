'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { usePathname } from 'next/navigation'
import { useChatbotStore } from '@/lib/store'
import { findAdminForUser } from '@/lib/adminPermissions'
import { Phone, PhoneOff, Mic, MicOff, PhoneCall } from 'lucide-react'

type CallState = 'idle' | 'ringing-in' | 'ringing-out' | 'connected'

const TOKEN_REFRESH_MS = 50 * 60 * 1000

export default function VoicePhone() {
  const activeBotId = useChatbotStore(s => s.activeBotId)
  const bots = useChatbotStore(s => s.bots)
  const channels = useChatbotStore(s => s.channels)
  const contacts = useChatbotStore(s => s.contacts)
  const currentUserEmail = useChatbotStore(s => s.currentUserEmail)
  const currentUserId = useChatbotStore(s => s.currentUserId)
  const pendingCallNumber = useChatbotStore(s => s.pendingCallNumber)
  const clearPendingCall = useChatbotStore(s => s.clearPendingCall)

  const pathname = usePathname()

  const [headerEl, setHeaderEl] = useState<HTMLElement | null>(null)
  useEffect(() => {
    let tries = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const find = () => {
      const el = document.getElementById('voice-header-slot')
      if (el || tries++ >= 20) { setHeaderEl(el); return }
      timer = setTimeout(find, 150)
    }
    find()
    return () => { if (timer) clearTimeout(timer) }
  }, [pathname])
  const hideLauncher = !headerEl && (pathname?.startsWith('/inbox') ?? false)

  const activeBot = bots.find(b => b.id === activeBotId) || bots.find(b => b.status === 'active') || bots[0]

  const deviceRef = useRef<any>(null)
  const activeCallRef = useRef<any>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const [registered, setRegistered] = useState(false)
  const [callState, setCallState] = useState<CallState>('idle')

  const [voiceChannelBotIds, setVoiceChannelBotIds] = useState<string[]>([])
  const botIdsKey = bots.map(b => b.id).sort().join(',')
  useEffect(() => {
    if (!currentUserEmail && !currentUserId) return
    let cancelled = false
    const load = async () => {
      try {
        const { supabase } = await import('@/lib/supabase')
        const { data, error } = await supabase.from('channels').select('bot_id').eq('type', 'voice')
        if (cancelled || error || !data) return
        const ids = Array.from(new Set(data.map((r: any) => String(r.bot_id)).filter(Boolean))).sort()
        setVoiceChannelBotIds(prev => (prev.join(',') === ids.join(',') ? prev : ids))
      } catch {}
    }
    load()
    const interval = setInterval(load, 5 * 60 * 1000)
    return () => { cancelled = true; clearInterval(interval) }
  }, [currentUserEmail, currentUserId, botIdsKey])

  const lastAdminIdByBot = useRef<Record<string, string>>({})
  const adminIdFor = (b: any): string | null => {
    const found = findAdminForUser(b?.settings, { id: currentUserId, email: currentUserEmail })?.id
    if (found) { lastAdminIdByBot.current[b.id] = found; return found }
    if (!Array.isArray(b?.settings?.admins)) return lastAdminIdByBot.current[b?.id] || null
    return null
  }
  const softphoneBotIds = bots
    .filter(b => (voiceChannelBotIds.includes(b.id) || channels.some(ch => ch.type === 'voice' && ch.bot_id === b.id)) && adminIdFor(b))
    .map(b => b.id)
  const softphoneBotIdsKey = softphoneBotIds.join(',')
  const activeBotHasSoftphone = Boolean(activeBot?.id && softphoneBotIds.includes(activeBot.id))
  const [voiceBotId, setVoiceBotId] = useState<string | null>(null)
  useEffect(() => {
    if (callState !== 'idle') return
    const next = activeBotHasSoftphone && activeBot ? activeBot.id
      : voiceBotId && softphoneBotIds.includes(voiceBotId) ? voiceBotId
      : softphoneBotIds[0] || null
    if (next !== voiceBotId) setVoiceBotId(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBotHasSoftphone, activeBot?.id, callState, voiceBotId, softphoneBotIdsKey])

  const voiceBot = bots.find(b => b.id === voiceBotId) || null
  const myAdminId = voiceBot ? adminIdFor(voiceBot) : null
  const enabled = Boolean(voiceBot && myAdminId)
  const [incomingFrom, setIncomingFrom] = useState('')
  const [dialNumber, setDialNumber] = useState('')
  const [showDialer, setShowDialer] = useState(false)
  const [muted, setMuted] = useState(false)
  const [callSeconds, setCallSeconds] = useState(0)

  const stopTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = null
  }
  const startTimer = () => {
    setCallSeconds(0)
    timerRef.current = setInterval(() => setCallSeconds(s => s + 1), 1000)
  }
  const resetCall = () => {
    stopTimer()
    activeCallRef.current = null
    setCallState('idle')
    setMuted(false)
    setIncomingFrom('')
  }
  const wireCallEvents = (call: any) => {
    call.on('accept', () => { setCallState('connected'); startTimer() })
    call.on('disconnect', resetCall)
    call.on('cancel', resetCall)
    call.on('reject', resetCall)
  }

  useEffect(() => {
    if (!enabled || !voiceBot) return
    let destroyed = false
    let device: any = null

    ;(async () => {
      try {
        const { Device } = await import('@twilio/voice-sdk')
        const res = await fetch(`/api/twilio/token?botId=${voiceBot.id}`)
        const data = await res.json()
        if (!res.ok) { console.error('VoicePhone: no se pudo obtener el token:', data.error); return }
        if (destroyed) return

        device = new Device(data.token, {})
        deviceRef.current = device
        device.on('registered', () => setRegistered(true))
        device.on('unregistered', () => setRegistered(false))
        device.on('error', (err: any) => console.error('VoicePhone: error del Device:', err?.message || err))
        device.on('incoming', (call: any) => {

          if (activeCallRef.current) { try { call.ignore() } catch {} return }
          activeCallRef.current = call
          setIncomingFrom(call.parameters?.From || '')
          setCallState('ringing-in')
          wireCallEvents(call)
        })
        await device.register()
      } catch (err) {
        console.error('VoicePhone: error inicializando el softphone:', err)
      }
    })()

    return () => {
      destroyed = true
      try { device?.destroy() } catch {}
      deviceRef.current = null
      setRegistered(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, voiceBot?.id])

  useEffect(() => {
    if (!enabled || !voiceBot) return
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/twilio/token?botId=${voiceBot.id}`)
        const data = await res.json()
        if (res.ok && deviceRef.current) deviceRef.current.updateToken(data.token)
      } catch {}
    }, TOKEN_REFRESH_MS)
    return () => clearInterval(interval)
  }, [enabled, voiceBot?.id])

  const handleAnswer = () => activeCallRef.current?.accept()
  const handleDecline = () => { activeCallRef.current?.reject(); resetCall() }
  const handleHangup = () => { activeCallRef.current?.disconnect(); resetCall() }
  const toggleMute = () => {
    const call = activeCallRef.current
    if (!call) return
    const next = !muted
    call.mute(next)
    setMuted(next)
  }
  const dial = async (to: string) => {
    if (!to || !voiceBot || !deviceRef.current) return
    try {
      const call = await deviceRef.current.connect({ params: { To: to, botId: voiceBot.id } })
      activeCallRef.current = call
      setCallState('ringing-out')
      wireCallEvents(call)
      setShowDialer(false)
    } catch (err) {
      console.error('VoicePhone: error al marcar:', err)
    }
  }
  const handleDial = () => dial(dialNumber.trim())

  useEffect(() => {
    if (!pendingCallNumber) return
    if (!enabled || !registered || callState !== 'idle') {
      console.warn('VoicePhone: no se pudo marcar desde la Bandeja de Entrada — el softphone no está listo.')
      clearPendingCall()
      return
    }
    void dial(pendingCallNumber)
    clearPendingCall()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingCallNumber])

  if (!enabled) return null

  const matchedContact = (() => {
    const digits = (incomingFrom || dialNumber).replace(/\D/g, '')
    if (digits.length < 8) return null
    const last10 = digits.slice(-10)
    return contacts.find(c => c.bot_id === voiceBot!.id && c.whatsapp_id?.replace(/\D/g, '').endsWith(last10))
  })()
  const displayName = matchedContact ? `${matchedContact.first_name} ${matchedContact.last_name || ''}`.trim() : (incomingFrom || dialNumber)
  const formatSeconds = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

  return (
    <>
    <div className={headerEl
      ? 'fixed right-2 top-16 z-[100] flex flex-col items-end gap-2 sm:right-4'
      : 'fixed bottom-24 right-4 z-[100] flex flex-col items-end gap-2 sm:bottom-5'}>
      {callState === 'ringing-in' && (
        <div className="w-72 rounded-2xl border border-emerald-200 bg-white shadow-2xl p-4 animate-scale-in">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 mb-1">Llamada entrante 📞</p>
          <p className="text-sm font-bold text-gray-900">{displayName}</p>
          {matchedContact && <p className="text-xs text-gray-400">{incomingFrom}</p>}
          <div className="flex gap-2 mt-3">
            <button onClick={handleDecline} className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 py-2 text-xs font-bold text-red-600">
              <PhoneOff size={14} /> Rechazar
            </button>
            <button onClick={handleAnswer} className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2 text-xs font-bold text-white">
              <Phone size={14} /> Contestar
            </button>
          </div>
        </div>
      )}

      {(callState === 'connected' || callState === 'ringing-out') && (
        <div className="w-72 rounded-2xl border border-gray-200 bg-white shadow-2xl p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">
            {callState === 'ringing-out' ? 'Marcando…' : `En llamada · ${formatSeconds(callSeconds)}`}
          </p>
          <p className="text-sm font-bold text-gray-900">{displayName}</p>
          <div className="flex gap-2 mt-3">
            <button
              onClick={toggleMute}
              className={`flex-1 flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold ${muted ? 'border-gray-800 bg-gray-800 text-white' : 'border-gray-200 bg-gray-50 text-gray-700'}`}
            >
              {muted ? <MicOff size={14} /> : <Mic size={14} />} {muted ? 'Activar mic' : 'Silenciar'}
            </button>
            <button onClick={handleHangup} className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-red-500 py-2 text-xs font-bold text-white">
              <PhoneOff size={14} /> Colgar
            </button>
          </div>
        </div>
      )}

      {callState === 'idle' && showDialer && !hideLauncher && (
        <div className="w-72 rounded-2xl border border-gray-200 bg-white shadow-2xl p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-2">Marcar número</p>
          <input
            type="tel"
            value={dialNumber}
            onChange={(e) => setDialNumber(e.target.value)}
            placeholder="+525512345678"
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm mb-2 focus:outline-none focus:border-emerald-400"
          />
          <button
            onClick={handleDial}
            disabled={!dialNumber.trim()}
            className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 disabled:opacity-50 py-2 text-xs font-bold text-white"
          >
            <PhoneCall size={14} /> Llamar
          </button>
        </div>
      )}

      {!hideLauncher && !headerEl && <button
        type="button"
        onClick={() => { if (callState === 'idle') setShowDialer(v => !v) }}
        className={`flex h-14 w-14 items-center justify-center rounded-full shadow-2xl transition-colors ${registered ? 'bg-emerald-500' : 'bg-gray-400'} text-white`}
        title={registered ? 'Softphone conectado' : 'Conectando softphone…'}
      >
        <Phone size={22} />
      </button>}
    </div>

    {headerEl && createPortal(
      <button
        type="button"
        onClick={() => { if (callState === 'idle') setShowDialer(v => !v) }}
        className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-all ${
          showDialer || callState !== 'idle'
            ? 'border-gray-900 bg-gray-900 text-white'
            : `border-gray-150 bg-gray-50 hover:bg-gray-100 hover:border-gray-300 ${registered ? 'text-gray-900' : 'text-gray-400'}`
        }`}
        title={registered ? 'Llamadas — softphone conectado' : 'Llamadas — conectando softphone…'}
      >
        <Phone size={15} />
      </button>,
      headerEl
    )}
    </>
  )
}
