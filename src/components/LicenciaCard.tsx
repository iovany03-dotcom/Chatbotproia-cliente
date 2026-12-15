'use client'

import { useCallback, useEffect, useState } from 'react'
import { Key } from 'lucide-react'

// Ajustes → Integraciones → Licencia de ChatbotProIA. Con la licencia activa, WhatsApp, Messenger e Instagram se
// conectan con la app de Meta de ChatbotProIA (Ajustes → Canales), sin crear una app de Meta propia.
// Ver src/lib/licencia.ts.

export type LicenciaInfo = {
  mode: 'app_propia' | 'licencia' | 'ninguno'
  active: boolean
  hubUrl: string
  licenseId: string | null
  buyerName: string | null
  installUrl: string | null
  whatsappSignup: boolean
  keyHint: string | null
  activatedAt: string | null
  hub?: { ok: boolean; status?: string; assets?: { type: string; externalId: string; label: string | null }[]; error?: string }
}

const CHANNEL_LABEL: Record<string, string> = { whatsapp: 'WhatsApp', messenger: 'Messenger', instagram: 'Instagram' }

export default function LicenciaCard({ isSuperAdmin, onChange }: { isSuperAdmin: boolean; onChange?: (info: LicenciaInfo) => void }) {
  const [info, setInfo] = useState<LicenciaInfo | null>(null)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const apply = useCallback((data: LicenciaInfo) => {
    setInfo(data)
    onChange?.(data)
  }, [onChange])

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/licencia?verificar=1')
      const data = await res.json()
      if (res.ok) apply(data)
    } catch {
      // Sin conexión: la tarjeta se queda como estaba.
    }
  }, [apply])
  useEffect(() => { load() }, [load])

  async function activate() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const res = await fetch('/api/licencia', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo activar la licencia.')
      apply(data)
      setKey('')
      setMessage('Licencia activada. Ya puedes conectar WhatsApp, Facebook e Instagram en Ajustes → Canales.')
      load()
    } catch (err: any) {
      setError(err.message || 'No se pudo activar la licencia.')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!confirm('¿Quitar la licencia de este sistema? Los canales conectados con ella dejarán de recibir mensajes.')) return
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/licencia', { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo quitar la licencia.')
      apply(data)
    } catch (err: any) {
      setError(err.message || 'No se pudo quitar la licencia.')
    } finally {
      setBusy(false)
    }
  }

  const suspended = info?.hub?.ok && info.hub.status === 'suspended'

  return (
    <div className="bg-white border border-gray-150 p-5 rounded-2xl shadow hover:border-gray-200 transition-all space-y-3">
      <div className="flex items-center gap-4">
        <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-amber-200 bg-amber-50 text-amber-700 shrink-0">
          <Key size={18} />
        </div>
        <div className="text-left">
          <h4 className="text-xs font-bold text-gray-900">Licencia de ChatbotProIA</h4>
          <p className="text-[11px] text-gray-500 leading-relaxed font-medium mt-0.5">
            Con tu licencia conectas WhatsApp, Facebook Messenger e Instagram con la app de Meta de ChatbotProIA, sin crear una app de Meta propia.
          </p>
        </div>
      </div>

      {info?.mode === 'app_propia' && (
        <p className="text-[11px] text-gray-600 bg-gray-50 border border-gray-150 rounded-xl px-3 py-2">
          Este sistema usa su propia app de Meta (FACEBOOK_APP_SECRET está configurado), así que la licencia no se usa para conectar canales.
        </p>
      )}

      {info?.active ? (
        <div className="space-y-2 pt-2 border-t border-gray-150">
          <p className="text-[11px] text-gray-700">
            <strong className={suspended ? 'text-red-600' : 'text-emerald-700'}>{suspended ? 'Suspendida' : 'Activa'}</strong>
            {info.buyerName ? ` · ${info.buyerName}` : ''}
            {info.keyHint ? ` · clave terminada en ${info.keyHint}` : ''}
          </p>
          {info.hub && !info.hub.ok && <p className="text-[11px] text-amber-700">{info.hub.error}</p>}
          {info.installUrl && typeof window !== 'undefined' && window.location.origin !== info.installUrl && (
            <p className="text-[11px] text-amber-700">Para conectar canales, abre tu panel desde {info.installUrl} (la dirección con la que se activó la licencia).</p>
          )}
          {suspended && <p className="text-[11px] text-red-600">Tu licencia está suspendida: no llegan mensajes de Meta. Contacta a ChatbotProIA.</p>}
          {info.hub?.ok && (
            <div className="text-[11px] text-gray-600">
              {info.hub.assets && info.hub.assets.length > 0
                ? <>Canales recibiendo mensajes: {info.hub.assets.map(a => `${CHANNEL_LABEL[a.type] || a.type} ${a.label || a.externalId}`).join(' · ')}</>
                : 'Todavía no hay canales conectados con la licencia. Conéctalos en Ajustes → Canales.'}
            </div>
          )}
          {isSuperAdmin && (
            <button type="button" onClick={remove} disabled={busy} className="text-[11px] font-bold text-red-600 hover:underline disabled:opacity-50">
              Quitar licencia
            </button>
          )}
        </div>
      ) : info && (
        <div className="space-y-2 pt-2 border-t border-gray-150">
          {isSuperAdmin ? (
            <>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={key}
                  onChange={e => setKey(e.target.value)}
                  placeholder="CPIA-XXXX-XXXX-XXXX-XXXX"
                  className="flex-1 bg-[#f8f9fa] border border-gray-200 rounded-xl px-4 py-2 text-xs text-gray-800 font-mono uppercase focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={activate}
                  disabled={busy || !key.trim()}
                  className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs px-4 py-2 rounded-xl"
                >
                  {busy ? 'Activando…' : 'Activar'}
                </button>
              </div>
              <p className="text-[10px] text-gray-400">La licencia queda amarrada a la dirección de este panel (NEXT_PUBLIC_APP_URL); no sirve en otra instalación.</p>
            </>
          ) : (
            <p className="text-[11px] text-gray-500">Pide al dueño del sistema (super administrador) que active la licencia.</p>
          )}
        </div>
      )}

      {message && <p className="text-[11px] font-semibold text-emerald-700">{message}</p>}
      {error && <p className="text-[11px] font-semibold text-red-600">{error}</p>}
    </div>
  )
}
