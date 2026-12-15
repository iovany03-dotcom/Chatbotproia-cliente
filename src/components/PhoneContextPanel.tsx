'use client'

import { useCallback, useEffect, useState } from 'react'
import { Phone, X, Loader2 } from 'lucide-react'

export default function PhoneContextPanel({ botId, conversationId, adminName }: { botId: string; conversationId: string; adminName?: string }) {
  const [saved, setSaved] = useState('')
  const [savedBy, setSavedBy] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/superasistente/phone-context?botId=${botId}&conversationId=${conversationId}`)
      if (!res.ok) return
      const data = await res.json()
      setSaved(data.context || '')
      setSavedBy(data.meta?.by || null)
    } catch { /* sin red: se reintenta al abrir otra conversación */ }
  }, [botId, conversationId])

  useEffect(() => {
    setSaved('')
    setSavedBy(null)
    setOpen(false)
    setError('')
    load()
  }, [load])

  async function save(next: string) {
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/superasistente/phone-context', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId, conversationId, context: next, adminName })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar el contexto.')
      setSaved(data.context || '')
      setSavedBy(data.meta?.by || null)
      setOpen(false)
    } catch (err: any) {
      setError(err.message || 'No se pudo guardar el contexto.')
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => { setText(saved); setOpen(true) }}
        title={saved ? 'Ya hay contexto de una llamada guardado — el bot se basa en él' : 'Dile al bot lo que hablaste por teléfono con este cliente'}
        className={`flex items-center justify-center gap-1.5 self-start rounded-lg border px-2.5 py-1.5 text-[10.5px] font-bold ${saved ? 'border-teal-500 bg-teal-50 text-teal-800' : 'border-teal-200 bg-white text-teal-700 hover:bg-teal-50'}`}
      >
        <Phone size={12} /> 📞 Contexto telefónico{saved ? ' ✓' : ''}
      </button>
    )
  }

  return (
    <div className="basis-full w-full space-y-2 rounded-xl border border-teal-200 bg-white p-3">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-bold text-teal-800">Contexto telefónico</p>
        <button type="button" onClick={() => setOpen(false)} className="text-gray-400 hover:text-gray-700"><X size={14} /></button>
      </div>
      <p className="text-[10px] leading-relaxed text-gray-500">
        Escribe lo que hablaste con el cliente por teléfono: fecha, lugar, número de personas, servicios, precios acordados, lo que quedó pendiente… El bot se basará en esto para contestarle y no le volverá a pedir esos datos.{savedBy ? ` Guardado por ${savedBy}.` : ''}
      </p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={5}
        maxLength={4000}
        placeholder="Ej. Evento 31 de octubre, 5 pm, en San Ángel, 15 personas. Quiere Rockola Karaoke (sin DJ). Le dije $1,999 + $500 de transporte. Quedó de mandar el comprobante mañana."
        className="w-full resize-y rounded-lg border border-gray-200 px-2.5 py-2 text-xs focus:border-teal-400 focus:outline-none"
      />
      {error && <p className="text-[10px] font-semibold text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => save(text)}
          disabled={busy || text.trim().length < 5}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
        >
          {busy && <Loader2 size={12} className="animate-spin" />} Guardar contexto
        </button>
        {saved && (
          <button
            type="button"
            onClick={() => { if (confirm('¿Borrar el contexto telefónico de esta conversación?')) save('') }}
            disabled={busy}
            className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            Borrar
          </button>
        )}
      </div>
    </div>
  )
}
