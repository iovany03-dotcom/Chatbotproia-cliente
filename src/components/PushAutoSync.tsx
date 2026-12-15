'use client'

import { useEffect, useState } from 'react'
import { Bell, X } from 'lucide-react'
import { VAPID_PUBLIC_KEY } from '@/lib/pushConfig'

const DISMISS_KEY = 'push_prompt_dismissed_at'
const SYNC_KEY = 'push_synced_at'
const SYNC_EVERY_MS = 10 * 60 * 1000

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const out = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i++) out[i] = rawData.charCodeAt(i)
  return out
}

function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

async function syncThisDevice(): Promise<void> {
  if (!VAPID_PUBLIC_KEY) return
  const registration = (await navigator.serviceWorker.getRegistration('/')) || (await navigator.serviceWorker.register('/sw.js'))
  await navigator.serviceWorker.ready
  const desiredKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
  let subscription = await registration.pushManager.getSubscription()
  if (subscription) {

    const existing = subscription.options?.applicationServerKey ? new Uint8Array(subscription.options.applicationServerKey) : null
    const matches = !!existing && existing.length === desiredKey.length && existing.every((b, i) => b === desiredKey[i])
    if (!matches) {
      await subscription.unsubscribe()
      subscription = null
    }
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: desiredKey as BufferSource })
  }
  await fetch('/api/notifications/push-sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: subscription.toJSON() })
  })
}

export default function PushAutoSync() {
  const [showPrompt, setShowPrompt] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
    const onMessage = (event: MessageEvent) => {
      const data = event.data
      if (data?.type === 'open-url' && typeof data.url === 'string' && data.url.startsWith('/')) {
        window.location.href = data.url
      }
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [])

  useEffect(() => {
    if (!pushSupported()) return
    let cancelled = false

    const run = async () => {
      try {
        if (Notification.permission === 'granted') {
          const last = Number(localStorage.getItem(SYNC_KEY) || 0)
          if (Date.now() - last < SYNC_EVERY_MS) return
          await syncThisDevice()
          localStorage.setItem(SYNC_KEY, String(Date.now()))
        } else if (Notification.permission === 'default') {
          const dismissedAt = Number(localStorage.getItem(DISMISS_KEY) || 0)
          if (Date.now() - dismissedAt < 3 * 24 * 60 * 60 * 1000) return
          const res = await fetch('/api/notifications/push-sync')
          const data = await res.json().catch(() => ({}))
          if (!cancelled && data?.signedIn && data?.browserEnabled) setShowPrompt(true)
        }
      } catch {
        // Nunca debe romper la página: si algo falla, lo reintenta la próxima vez.
      }
    }

    run()
    const onVisible = () => { if (document.visibilityState === 'visible') run() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { cancelled = true; document.removeEventListener('visibilitychange', onVisible) }
  }, [])

  if (!showPrompt) return null

  const activate = async () => {
    setBusy(true)
    try {
      const permission = await Notification.requestPermission()
      if (permission === 'granted') {
        await syncThisDevice()
        localStorage.setItem(SYNC_KEY, String(Date.now()))
      }
      setShowPrompt(false)
    } catch {
      setShowPrompt(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed bottom-4 left-1/2 z-[60] flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 items-center gap-3 rounded-2xl border border-black/10 bg-white px-4 py-3 shadow-xl dark:border-white/10 dark:bg-[#1c1c1a]">
      <Bell className="h-5 w-5 shrink-0 text-[#b89a00]" aria-hidden="true" />
      <p className="flex-1 text-xs font-semibold text-gray-700 dark:text-gray-200">Activa las notificaciones en este dispositivo para enterarte de los avisos.</p>
      <button
        type="button"
        onClick={activate}
        disabled={busy}
        className="shrink-0 rounded-xl bg-[#FFD400] px-3 py-1.5 text-xs font-extrabold text-[#151515] disabled:opacity-60"
      >
        {busy ? '…' : 'Activar'}
      </button>
      <button
        type="button"
        aria-label="Cerrar"
        onClick={() => { try { localStorage.setItem(DISMISS_KEY, String(Date.now())) } catch {} ; setShowPrompt(false) }}
        className="shrink-0 text-gray-400 hover:text-gray-600"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
