'use client'

import { useCallback, useEffect, useState } from 'react'

type NumberStatus = {
  displayPhoneNumber: string | null
  verifiedName: string | null
  codeVerificationStatus: string | null
  platformType: string | null
  status: string | null
  registered: boolean
}

export default function WhatsAppNumberStatus({ botId }: { botId: string }) {
  const [info, setInfo] = useState<NumberStatus | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [code, setCode] = useState('')
  const [pin, setPin] = useState('')
  const [codeSent, setCodeSent] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`/api/whatsapp/number?botId=${encodeURIComponent(botId)}`, { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'No se pudo consultar el número.')
      setInfo(data)
    } catch (e: any) {
      setError(e.message || 'No se pudo consultar el número.')
    } finally {
      setLoading(false)
    }
  }, [botId])

  useEffect(() => { load() }, [load])

  const act = async (action: string, extra: Record<string, string>, okText: string) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const res = await fetch('/api/whatsapp/number', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId, action, ...extra })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Meta rechazó la operación.')
      setNotice(okText)
      if (action === 'request_code') setCodeSent(true)
      await load()
    } catch (e: any) {
      setError(e.message || 'Meta rechazó la operación.')
    } finally {
      setBusy(false)
    }
  }

  if (loading && !info) {
    return <p className="mt-3 text-[10px] font-semibold text-gray-400">Revisando el número en Meta…</p>
  }
  if (!info) {
    return error ? <p className="mt-3 text-[10px] font-semibold text-red-600">{error}</p> : null
  }

  const verified = info.codeVerificationStatus === 'VERIFIED' || info.codeVerificationStatus === 'EXPIRED'
  const label = `${info.verifiedName || 'Número'}${info.displayPhoneNumber ? ` · ${info.displayPhoneNumber}` : ''}`

  if (info.registered) {
    return (
      <p className="mt-3 text-[10px] font-semibold text-emerald-700">
        ✅ {label} — registrado en la API de WhatsApp{info.status === 'CONNECTED' ? ' y conectado' : ` (estado: ${info.status || 'desconocido'})`}.
      </p>
    )
  }

  const input = 'min-h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-900 sm:w-40'
  const button = 'min-h-10 rounded-lg bg-indigo-600 px-3 text-[11px] font-bold text-white disabled:opacity-50'

  return (
    <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[11px] text-amber-900">
      <p className="font-bold">⚠️ {label}: este número todavía no está registrado en la API de WhatsApp.</p>
      <p className="mt-1">Mientras no se registre, Meta no deja mandar mensajes ni entrega los que llegan.</p>
      <p className="mt-2 rounded-lg border border-red-200 bg-red-50 p-2 font-bold text-red-700">
        ¿Este número también lo usas en la app de WhatsApp Business del celular? Entonces NO lo registres aquí:
        da clic en &quot;Cambiar&quot; → &quot;Conectar con Coexistencia&quot; y escanea el código QR con el celular.
        Registrarlo con PIN lo saca de la app del celular.
      </p>

      {!verified && (
        <div className="mt-3 space-y-2">
          <p className="font-bold">Paso 1 · Verifica el número</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} className={button} onClick={() => act('request_code', { method: 'SMS' }, 'Código enviado por SMS.')}>Mandar código por SMS</button>
            <button type="button" disabled={busy} className={button} onClick={() => act('request_code', { method: 'VOICE' }, 'Te van a llamar con el código.')}>Mandar código por llamada</button>
          </div>
          {codeSent && (
            <div className="flex flex-wrap gap-2">
              <input className={input} inputMode="numeric" maxLength={6} placeholder="Código de 6 dígitos" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
              <button type="button" disabled={busy || code.length !== 6} className={button} onClick={() => act('verify_code', { code }, 'Número verificado.')}>Verificar</button>
            </div>
          )}
        </div>
      )}

      <div className="mt-3 space-y-2">
        <p className="font-bold">{verified ? 'Registra el número' : 'Paso 2 · Registra el número'}</p>
        <p>Escribe un PIN de 6 dígitos. Si el número ya tiene verificación en dos pasos en WhatsApp Manager, usa ese mismo PIN; si no, el que escribas queda como su PIN.</p>
        <div className="flex flex-wrap gap-2">
          <input className={input} inputMode="numeric" maxLength={6} placeholder="PIN de 6 dígitos" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} />
          <button type="button" disabled={busy || pin.length !== 6} className={button} onClick={() => {
            if (!confirm('Registrar el número con PIN lo deja SOLO en la API: si lo usas en la app de WhatsApp Business del celular, dejará de funcionar ahí. En ese caso cancela y conéctalo con Coexistencia (código QR). ¿Registrar de todos modos?')) return
            act('register', { pin }, 'Número registrado.')
          }}>Registrar número</button>
          <button type="button" disabled={busy || loading} className="min-h-10 rounded-lg border border-amber-300 px-3 text-[11px] font-bold" onClick={load}>Actualizar estado</button>
        </div>
      </div>

      {notice && <p className="mt-2 font-bold text-emerald-700">{notice}</p>}
      {error && <p className="mt-2 font-bold text-red-600">{error}</p>}
    </div>
  )
}
