'use client'

import { useCallback, useEffect, useState } from 'react'
import { Target, X, Loader2 } from 'lucide-react'

interface Goal {
  id: string
  goal: string
  context: string | null
  status: 'active' | 'achieved' | 'needs_help' | 'cancelled' | 'stopped'
  max_turns: number
  turns_used: number
  result: string | null
  finished_at: string | null
}

const FINISHED_LABEL: Record<string, string> = {
  achieved: '✅ Objetivo cumplido',
  needs_help: '⚠️ El objetivo necesitó a una persona',
  cancelled: 'Objetivo cancelado',
  stopped: 'Objetivo detenido'
}

export default function AssistantGoalPanel({ botId, conversationId, adminName }: { botId: string; conversationId: string; adminName?: string }) {
  const [goal, setGoal] = useState<Goal | null>(null)
  const [open, setOpen] = useState(false)
  const [goalText, setGoalText] = useState('')
  const [contextText, setContextText] = useState('')
  const [maxTurns, setMaxTurns] = useState(8)
  const [startNow, setStartNow] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/superasistente/goal?botId=${botId}&conversationId=${conversationId}`)
      if (!res.ok) return
      const data = await res.json()
      setGoal(data.goal || null)
    } catch { /* sin red: se reintenta en el siguiente ciclo */ }
  }, [botId, conversationId])

  useEffect(() => {
    setGoal(null)
    setOpen(false)
    setError('')
    load()
    const timer = setInterval(load, 8000)
    return () => clearInterval(timer)
  }, [load])

  async function submit() {
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/superasistente/goal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId, conversationId, goal: goalText, context: contextText, maxTurns, startNow, adminName })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo crear el objetivo.')
      setGoal(data.goal)
      setOpen(false)
      setGoalText('')
      setContextText('')
    } catch (err: any) {
      setError(err.message || 'No se pudo crear el objetivo.')
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    if (!confirm('¿Cancelar el objetivo? Súper Asistente dejará de trabajar en él y el bot normal retomará la conversación.')) return
    setBusy(true)
    try {
      await fetch('/api/superasistente/goal', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId, conversationId, adminName })
      })
      await load()
    } finally {
      setBusy(false)
    }
  }

  if (goal?.status === 'active') {
    return (
      <div className="flex basis-full w-full items-start justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2">
        <div className="min-w-0 text-[10.5px] text-teal-800">
          <p className="flex items-center gap-1 font-bold"><Target size={12} /> Objetivo activo · {goal.turns_used}/{goal.max_turns} mensajes</p>
          <p className="mt-0.5 break-words font-medium">{goal.goal}</p>
        </div>
        <button type="button" onClick={cancel} disabled={busy} className="shrink-0 rounded-lg border border-teal-300 bg-white px-2 py-1 text-[10px] font-bold text-teal-700 hover:bg-teal-100 disabled:opacity-50">
          Cancelar
        </button>
      </div>
    )
  }

  return (
    <div className={`flex flex-col gap-1.5 ${open || (goal && goal.finished_at) ? 'basis-full w-full' : ''}`}>
      {goal && goal.finished_at && (
        <p className="rounded-lg bg-gray-50 px-2.5 py-1.5 text-[10px] text-gray-500">
          <span className="font-bold">{FINISHED_LABEL[goal.status] || 'Objetivo terminado'}:</span> {goal.result || goal.goal}
        </p>
      )}
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="flex items-center justify-center gap-1.5 self-start rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-[10.5px] font-bold text-teal-700 hover:bg-teal-50">
          <Target size={12} /> 🎯 Objetivo
        </button>
      ) : (
        <div className="space-y-2 rounded-xl border border-teal-200 bg-white p-3">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold text-teal-800">Objetivo de asistente</p>
            <button type="button" onClick={() => setOpen(false)} className="text-gray-400 hover:text-gray-700"><X size={14} /></button>
          </div>
          <p className="text-[10px] leading-relaxed text-gray-500">
            Súper Asistente contestará al cliente en esta conversación con un solo fin: lograr esto. Cuando lo logre, o necesite a una persona, te avisa.
          </p>
          <textarea
            value={goalText}
            onChange={(e) => setGoalText(e.target.value)}
            rows={2}
            maxLength={1500}
            placeholder='Objetivo — ej. "Consigue que mande la dirección del evento y a qué hora quiere el montaje"'
            className="w-full resize-none rounded-lg border border-gray-200 px-2.5 py-2 text-xs focus:border-teal-400 focus:outline-none"
          />
          <textarea
            value={contextText}
            onChange={(e) => setContextText(e.target.value)}
            rows={2}
            maxLength={4000}
            placeholder="Contexto (opcional) — lo que debe saber: acuerdos, precios ya hablados, tono, qué NO decir…"
            className="w-full resize-none rounded-lg border border-gray-200 px-2.5 py-2 text-xs focus:border-teal-400 focus:outline-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-[10px] font-semibold text-gray-600">
              Máx. mensajes
              <input type="number" min={1} max={20} value={maxTurns} onChange={(e) => setMaxTurns(Math.min(20, Math.max(1, Number(e.target.value) || 8)))} className="w-14 rounded-md border border-gray-200 px-1.5 py-0.5 text-xs" />
            </label>
            <label className="flex items-center gap-1.5 text-[10px] font-semibold text-gray-600">
              <input type="checkbox" checked={startNow} onChange={(e) => setStartNow(e.target.checked)} className="rounded border-gray-300 text-teal-600" />
              Mandar el primer mensaje ahora
            </label>
          </div>
          {error && <p className="text-[10px] font-semibold text-red-600">{error}</p>}
          <button
            type="button"
            onClick={submit}
            disabled={busy || goalText.trim().length < 5}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50"
          >
            {busy && <Loader2 size={12} className="animate-spin" />} Activar objetivo
          </button>
        </div>
      )}
    </div>
  )
}
