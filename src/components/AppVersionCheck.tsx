'use client'

import { useEffect, useState } from 'react'

const BUILD = process.env.NEXT_PUBLIC_APP_BUILD || ''
const CHECK_EVERY_MS = 5 * 60 * 1000
const AUTO_RELOAD_AFTER_HIDDEN_MS = 60 * 1000

async function fetchDeployedVersion(): Promise<string> {
  try {
    const res = await fetch('/api/version', { cache: 'no-store' })
    if (!res.ok) return ''
    const data = await res.json()
    return typeof data?.version === 'string' ? data.version : ''
  } catch {
    return ''
  }
}

export default function AppVersionCheck() {
  const [outdated, setOutdated] = useState(false)

  useEffect(() => {
    if (!BUILD) return
    let hiddenAt = 0
    const check = async (fromBackground: boolean) => {
      const deployed = await fetchDeployedVersion()
      if (!deployed || deployed === BUILD) return
      if (fromBackground) {
        window.location.reload()
        return
      }
      setOutdated(true)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      const wasAway = hiddenAt > 0 && Date.now() - hiddenAt > AUTO_RELOAD_AFTER_HIDDEN_MS
      hiddenAt = 0
      void check(wasAway)
    }
    document.addEventListener('visibilitychange', onVisibility)
    const interval = setInterval(() => { if (document.visibilityState === 'visible') void check(false) }, CHECK_EVERY_MS)
    void check(false)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      clearInterval(interval)
    }
  }, [])

  if (!outdated) return null
  return (
    <div className="fixed bottom-4 left-1/2 z-[300] flex -translate-x-1/2 items-center gap-3 rounded-xl bg-gray-900 px-4 py-2.5 text-xs font-semibold text-white shadow-2xl">
      <span>Hay una versión nueva del panel</span>
      <button onClick={() => window.location.reload()} className="rounded-lg bg-yellow-400 px-3 py-1 text-[11px] font-bold text-gray-900">
        Actualizar
      </button>
    </div>
  )
}
