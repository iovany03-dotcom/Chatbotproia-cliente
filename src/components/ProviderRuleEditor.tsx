'use client'

import { useState } from 'react'
import { countTemplateVariables, type ProviderContactRule } from '@/lib/providerContactRules'

export interface WaTemplate { name: string; language: string; status: string; category?: string; components?: { type: string; text?: string }[] }
const templateBody = (t: WaTemplate | undefined) => t?.components?.find(c => c.type === 'BODY')?.text || ''

export default function ProviderRuleEditor({ staffName, rule, templates, templatesError, templatesLoading, humanComm, reviewFirst, onCreateTemplate, onSave, onClear }: {
  staffName: string
  humanComm?: boolean
  reviewFirst?: boolean

  onCreateTemplate?: (def: { name: string; bodyText: string; bodyExample: string[] }) => Promise<string>
  rule: ProviderContactRule | undefined
  templates: WaTemplate[]
  templatesError: string
  templatesLoading: boolean
  onSave: (rule: ProviderContactRule) => void
  onClear: () => void
}) {
  const [enabled, setEnabled] = useState(rule?.enabled !== false)
  const [when, setWhen] = useState(rule?.when || '')
  const [message, setMessage] = useState(rule?.message || '')
  const [templateKey, setTemplateKey] = useState(rule?.templateName ? `${rule.templateName}|${rule.templateLanguage || ''}` : '')
  const [params, setParams] = useState<string[]>(rule?.templateParams || [])
  const [error, setError] = useState('')
  const defaultTplName = `consulta_cliente_${staffName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'equipo'}`
  const [tplName, setTplName] = useState(defaultTplName)
  const [tplBody, setTplBody] = useState('Hola, tengo una consulta de un cliente: {{1}}. Responde citando este mensaje.')
  const [tplBusy, setTplBusy] = useState(false)
  const [tplResult, setTplResult] = useState<{ ok: boolean; message: string } | null>(null)

  async function createTemplate() {
    if (!onCreateTemplate || tplBusy) return
    const name = tplName.trim().toLowerCase()
    if (!/^[a-z0-9_]{1,60}$/.test(name)) { setTplResult({ ok: false, message: 'El nombre solo puede tener minúsculas, números y guion bajo.' }); return }
    if (!/\{\{\s*1\s*\}\}/.test(tplBody)) { setTplResult({ ok: false, message: 'El texto debe incluir {{1}} (ahí va la duda del cliente).' }); return }
    setTplBusy(true)
    setTplResult(null)
    try {
      const status = await onCreateTemplate({ name, bodyText: tplBody.trim(), bodyExample: ['¿Tienen canapés para 80 personas y cuánto cuestan?'] })

      setTemplateKey(`${name}|es_MX`)
      setParams(['{{consulta_cliente}}'])
      setTplResult({ ok: true, message: `Plantilla enviada a Meta para revisión (estado: ${status}). Suele tardar minutos u horas. Pulsa "Guardar aviso" para dejarla elegida; en cuanto Meta la apruebe se usa sola.` })
    } catch (err: any) {
      setTplResult({ ok: false, message: err?.message || 'No se pudo crear la plantilla.' })
    }
    setTplBusy(false)
  }

  const selected = templates.find(t => `${t.name}|${t.language}` === templateKey)
  const body = templateBody(selected)
  const varCount = countTemplateVariables(body)

  function pickTemplate(key: string) {
    setTemplateKey(key)
    const t = templates.find(x => `${x.name}|${x.language}` === key)
    const n = countTemplateVariables(templateBody(t))
    setParams(prev => Array.from({ length: n }, (_, i) => prev[i] || (i === 0 ? '{{nombre_cliente}}' : '')))
  }

  function handleSave() {
    if (!when.trim()) { setError('Escribe en qué caso se le contacta.'); return }
    if (!message.trim() && !templateKey) { setError('Escribe un mensaje o elige una plantilla (o las dos).'); return }
    const [templateName, templateLanguage] = templateKey ? templateKey.split('|') : ['', '']
    setError('')
    onSave({
      enabled,
      when: when.trim(),
      message: message.trim(),
      ...(templateName ? { templateName, templateLanguage, templateParams: Array.from({ length: varCount }, (_, i) => (params[i] || '').trim()) } : {})
    })
  }

  return (
    <div className="mt-1 w-full basis-full space-y-3 rounded-xl border border-teal-100 bg-teal-50/40 p-3.5">
      <p className="text-[11px] leading-relaxed text-gray-600">
        Cuando una conversación de un <b>cliente</b> cumpla el caso que escribas, el bot le avisa a <b>{staffName}</b> por WhatsApp.
      </p>
      <label className="flex items-center gap-2 text-[11px] font-semibold text-gray-700">
        <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> Aviso activo
      </label>
      {humanComm && (
        <p className="rounded-lg bg-violet-50 px-3 py-2 text-[11px] leading-relaxed text-violet-800">
          <b>Comunicación humana activa:</b> cuando el cliente tenga una duda de este caso que el bot <b>no sepa responder</b>, se le <b>consulta a {staffName}</b> (una consulta por duda) en vez de mandarle el aviso de abajo (si el bot ya tiene la respuesta, la da él); cuando conteste citando la consulta, el bot le responde al cliente 2 minutos después. Quita la palomita del botón para volver al aviso normal.{reviewFirst && <> <b>Revisar lo que contestó {staffName}</b> está activo: la respuesta no le llega al cliente hasta que un administrador la aprueba (botón "Enviar" en WhatsApp) o la corrige.</>}
        </p>
      )}
      <div>
        <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-gray-500">¿En qué caso se le contacta?</label>
        <textarea
          value={when}
          onChange={e => setWhen(e.target.value)}
          rows={3}
          placeholder='Ej. Cuando el cliente quiera contratar DJ para un evento en Puebla, o pida audio para más de 200 personas.'
          className="w-full resize-y rounded-lg border border-gray-200 bg-white px-3 py-2 text-[11px] text-gray-800 placeholder:text-gray-350 focus:border-teal-500/80 focus:outline-none"
        />
      </div>
      <div>
        <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-gray-500">Mensaje de WhatsApp</label>
        <textarea
          value={message}
          onChange={e => setMessage(e.target.value)}
          rows={3}
          placeholder='Ej. Hola {{nombre_cliente}} pidió información de DJ en Puebla. Último mensaje: "{{ultimo_mensaje}}". Ver chat: {{liga_conversacion}}'
          className="w-full resize-y rounded-lg border border-gray-200 bg-white px-3 py-2 text-[11px] text-gray-800 placeholder:text-gray-350 focus:border-teal-500/80 focus:outline-none"
        />
        <p className="mt-1 text-[10px] leading-relaxed text-gray-400">
          Puedes usar <code>{'{{nombre_cliente}}'}</code>, <code>{'{{ultimo_mensaje}}'}</code> y <code>{'{{liga_conversacion}}'}</code>. Este texto solo llega si esa persona le escribió al bot en las últimas 24 h.
        </p>
      </div>
      <div>
        <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-gray-500">Plantilla de WhatsApp (para llegar fuera de las 24 h)</label>
        <select
          value={templateKey}
          onChange={e => pickTemplate(e.target.value)}
          className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[11px] text-gray-800 focus:border-teal-500/80 focus:outline-none"
        >
          <option value="">{templatesLoading ? 'Cargando plantillas…' : 'Sin plantilla'}</option>
          {templates.map(t => <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>{t.name} ({t.language})</option>)}
          {templateKey && !selected && <option value={templateKey}>{templateKey.split('|')[0]} (no aparece en Meta)</option>}
        </select>
        {templatesError && <p className="mt-1 text-[10px] font-semibold text-red-600">{templatesError}</p>}
        {humanComm && onCreateTemplate && (
          <div className="mt-2 space-y-2 rounded-lg border border-violet-100 bg-violet-50/60 p-2.5">
            <p className="text-[10.5px] font-bold text-violet-800">Crear plantilla para {staffName}</p>
            <p className="text-[10px] leading-relaxed text-violet-700">Para consultarle aunque lleve más de 24 h sin escribirle al bot. {'{{1}}'} es la duda del cliente. Meta la tiene que aprobar.</p>
            <input
              type="text"
              value={tplName}
              onChange={e => setTplName(e.target.value)}
              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[11px] text-gray-800 focus:border-violet-500/80 focus:outline-none"
            />
            <textarea
              value={tplBody}
              onChange={e => setTplBody(e.target.value)}
              rows={2}
              className="w-full resize-y rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[11px] text-gray-800 focus:border-violet-500/80 focus:outline-none"
            />
            <button type="button" onClick={createTemplate} disabled={tplBusy} className="rounded-lg bg-violet-600 px-3 py-1.5 text-[10.5px] font-bold text-white hover:bg-violet-500 disabled:opacity-50">
              {tplBusy ? 'Enviando a Meta…' : 'Crear plantilla'}
            </button>
            {tplResult && <p className={`text-[10px] font-semibold ${tplResult.ok ? 'text-green-700' : 'text-red-600'}`}>{tplResult.message}</p>}
          </div>
        )}
        {selected && (
          <div className="mt-2 space-y-2">
            <p className="whitespace-pre-wrap rounded-lg border border-gray-150 bg-white px-3 py-2 text-[11px] text-gray-600">{body}</p>
            {Array.from({ length: varCount }, (_, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="w-10 shrink-0 text-[10px] font-bold text-gray-500">{`{{${i + 1}}}`}</span>
                <input
                  type="text"
                  value={params[i] || ''}
                  onChange={e => setParams(prev => { const next = [...prev]; next[i] = e.target.value; return next })}
                  placeholder={i === 0 ? '{{nombre_cliente}}' : '{{ultimo_mensaje}}'}
                  className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[11px] text-gray-800 focus:border-teal-500/80 focus:outline-none"
                />
              </div>
            ))}
          </div>
        )}
        <p className="mt-1 text-[10px] leading-relaxed text-gray-400">
          Solo se listan las plantillas ya aprobadas por Meta. Sin plantilla, si esa persona lleva más de 24 h sin escribirle al bot, el aviso no podrá llegar y quedará anotado en la conversación.
        </p>
      </div>
      {error && <p className="text-[10px] font-semibold text-red-600">{error}</p>}
      <div className="flex items-center gap-2">
        <button type="button" onClick={handleSave} className="rounded-lg bg-teal-600 px-3 py-1.5 text-[10.5px] font-bold text-white hover:bg-teal-500">Guardar aviso</button>
        {rule && <button type="button" onClick={onClear} className="rounded-lg bg-red-50 px-3 py-1.5 text-[10.5px] font-bold text-red-600 hover:bg-red-100">Quitar aviso</button>}
      </div>
    </div>
  )
}
