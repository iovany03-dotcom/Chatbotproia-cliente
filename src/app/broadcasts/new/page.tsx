'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore } from '@/lib/store'
import { Radio, ArrowLeft, X, ChevronDown } from 'lucide-react'
import { BroadcastCondition } from '@/types'
import { v4 as uuidv4 } from 'uuid'

interface MetaTemplate {
  name: string
  status: string
  category: string
  language: string
  components: { type: string; text?: string; format?: string }[]
}

function countBodyVariables(tpl: MetaTemplate): number {
  const body = tpl.components?.find(c => c.type === 'BODY')
  if (!body?.text) return 0
  const matches = body.text.match(/\{\{\d+\}\}/g)
  return matches ? new Set(matches).size : 0
}

type BroadcastType = 'template' | 'active_24h'

const BROADCAST_TYPES: Record<BroadcastType, { title: string; description: string }> = {
  template: {
    title: 'Plantilla de Mensaje',
    description: 'Enviar el mensaje de la plantilla de WhatsApp a tus contactos. No se manda a quien te escribió en las últimas 24 horas — esa conversación sigue abierta, así que no necesita una plantilla de reenganche.'
  },
  active_24h: {
    title: 'Contactos activos en 24 horas',
    description: 'Puede contener promociones y solo se enviará a los usuarios que enviaron mensajes a su bot en las últimas 24 horas.'
  }
}

const CONDITION_FIELDS = [
  { value: 'tag', label: 'Etiqueta' },
  { value: 'channel', label: 'Canal' },
  { value: 'email', label: 'Email' },
  { value: 'assigned_admin', label: 'Admin asignado' }
]

const CONDITION_OPERATORS = [
  { value: 'equals', label: 'es igual a' },
  { value: 'not_equals', label: 'no es' },
  { value: 'contains', label: 'contiene' }
]

function WAIcon() {
  return (
    <div className="w-10 h-10 rounded-full bg-[#25D366] flex items-center justify-center shrink-0">
      <svg viewBox="0 0 24 24" className="w-5 h-5 fill-white">
        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
      </svg>
    </div>
  )
}

export default function NewBroadcastPage() {
  const { flows, createBroadcast, activeBotId } = useChatbotStore()
  const router = useRouter()

  const [selectedType, setSelectedType] = useState<BroadcastType | null>(null)
  const [selectedFlowId, setSelectedFlowId] = useState('')
  const [schedule, setSchedule] = useState<'now' | 'later'>('now')
  const [conditions, setConditions] = useState<BroadcastCondition[]>([])
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  const [templates, setTemplates] = useState<MetaTemplate[]>([])
  const [templatesLoading, setTemplatesLoading] = useState(false)
  const [templatesError, setTemplatesError] = useState('')
  const [selectedTemplateKey, setSelectedTemplateKey] = useState('')
  const [templateVariables, setTemplateVariables] = useState<string[]>([])

  const botFlows = Object.values(flows || {}).filter(f => !activeBotId || f.bot_id === activeBotId)
  const approvedTemplates = templates.filter(t => t.status === 'APPROVED')
  const selectedTemplate = approvedTemplates.find(t => `${t.name}__${t.language}` === selectedTemplateKey)

  useEffect(() => {
    if (selectedType !== 'template' || !activeBotId) return
    setTemplatesLoading(true)
    setTemplatesError('')
    fetch(`/api/whatsapp/templates?botId=${activeBotId}`)
      .then(res => res.json())
      .then(data => {
        if (data.error) throw new Error(data.error)
        setTemplates(data.templates || [])
      })
      .catch(err => setTemplatesError(err.message || 'No se pudieron cargar las plantillas de Meta.'))
      .finally(() => setTemplatesLoading(false))
  }, [selectedType, activeBotId])

  useEffect(() => {
    setTemplateVariables(selectedTemplate ? Array(countBodyVariables(selectedTemplate)).fill('') : [])
  }, [selectedTemplateKey])

  function addCondition() {
    setConditions(prev => [...prev, { id: uuidv4(), field: 'tag', operator: 'equals', value: '' }])
  }

  function updateCondition(id: string, updates: Partial<BroadcastCondition>) {
    setConditions(prev => prev.map(c => c.id === id ? { ...c, ...updates } : c))
  }

  function removeCondition(id: string) {
    setConditions(prev => prev.filter(c => c.id !== id))
  }

  function handleSubmit() {
    if (!selectedType) return

    if (selectedType === 'active_24h') {
      if (!selectedFlowId) {
        setError('Por favor selecciona un flujo a enviar.')
        return
      }
      setSending(true)
      createBroadcast('active_24h', selectedFlowId, conditions)
    } else {
      if (!selectedTemplate) {
        setError('Por favor selecciona una plantilla aprobada.')
        return
      }
      if (templateVariables.some(v => !v.trim())) {
        setError('Completa todas las variables de la plantilla antes de enviar.')
        return
      }
      const components = templateVariables.length > 0
        ? [{ type: 'body', parameters: templateVariables.map(v => ({ type: 'text', text: v })) }]
        : undefined
      setSending(true)
      createBroadcast('template', selectedTemplate.name, conditions, { language: selectedTemplate.language, components })
    }

    setTimeout(() => router.push('/broadcasts'), 500)
  }

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Sidebar />
      <Header />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-4 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)] relative z-10">
        <div className="absolute top-0 right-1/4 w-[500px] h-[300px] bg-indigo-50/20 rounded-full blur-[120px] pointer-events-none" />

        <div className="mb-8">
          <button
            onClick={() => router.push('/broadcasts')}
            className="flex items-center gap-2 text-gray-400 hover:text-gray-700 transition-colors text-xs font-semibold uppercase tracking-wider mb-4"
          >
            <ArrowLeft size={14} />
            Volver a la lista
          </button>
          <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 flex items-center gap-3">
            <Radio className="text-indigo-600" size={28} />
            Nueva Retransmisión
          </h1>
          <p className="text-gray-400 text-xs mt-1.5 font-medium">
            Selecciona el tipo de retransmisión y configura el mensaje a enviar.
          </p>
        </div>

        <div className="max-w-2xl">

          {!selectedType && (
            <div className="space-y-4">
              {(Object.keys(BROADCAST_TYPES) as BroadcastType[]).map(type => (
                <div key={type} className="bg-white border border-gray-200 rounded-xl p-4 flex items-center gap-4 shadow-sm">
                  <WAIcon />
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-sm text-gray-900">{BROADCAST_TYPES[type].title}</h3>
                    <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{BROADCAST_TYPES[type].description}</p>
                  </div>
                  <button
                    onClick={() => setSelectedType(type)}
                    className="shrink-0 bg-yellow-400 hover:bg-yellow-300 text-gray-900 font-semibold text-xs px-5 py-2 rounded-lg transition-colors"
                  >
                    Continuar
                  </button>
                </div>
              ))}
            </div>
          )}

          {selectedType && (
            <div className="space-y-4">

              <div className="bg-white border border-gray-200 rounded-xl p-4 flex items-center gap-4 shadow-sm">
                <WAIcon />
                <div className="flex-1 min-w-0">
                  <h3 className="font-semibold text-sm text-gray-900">{BROADCAST_TYPES[selectedType].title}</h3>
                  <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{BROADCAST_TYPES[selectedType].description}</p>
                </div>
                <button
                  onClick={() => { setSelectedType(null); setError('') }}
                  className="text-gray-400 hover:text-gray-700 transition-colors p-1"
                >
                  <X size={18} />
                </button>
              </div>

              {error && (
                <div className="bg-red-50 border border-red-200 text-red-600 p-3 rounded-xl text-xs font-semibold">
                  {error}
                </div>
              )}

              {selectedType === 'active_24h' ? (
                <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
                  <label className="block text-xs text-gray-500 mb-3">Mensaje a enviar</label>
                  <p className="text-[11px] text-gray-400 mb-2 leading-relaxed">
                    Se envía el mensaje de inicio del flujo, como texto normal. Meta solo permite esto con contactos que te escribieron en las últimas 24 horas — por eso esta opción ya viene filtrada así.
                  </p>
                  <div className="relative">
                    <select
                      value={selectedFlowId}
                      onChange={e => { setSelectedFlowId(e.target.value); setError('') }}
                      className="w-full appearance-none bg-white border border-gray-200 rounded-lg px-3 py-2.5 text-sm text-gray-600 focus:outline-none focus:border-indigo-400 transition-colors cursor-pointer"
                    >
                      <option value="">Seleccionar Flujo</option>
                      {botFlows.map(f => (
                        <option key={f.id} value={f.id}>{f.name}</option>
                      ))}
                    </select>
                    <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                  </div>
                </div>
              ) : (
                <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-3">
                  <label className="block text-xs text-gray-500">Plantilla de WhatsApp</label>
                  <p className="text-[11px] text-gray-400 leading-relaxed">
                    Solo se muestran plantillas <span className="font-semibold text-emerald-600">aprobadas</span> por Meta — son las únicas que se pueden enviar a cualquier contacto, sin importar cuándo escribió por última vez.
                  </p>

                  {templatesLoading && <p className="text-xs text-gray-400">Cargando plantillas de Meta...</p>}
                  {templatesError && (
                    <div className="bg-red-50 border border-red-200 text-red-600 p-2.5 rounded-lg text-[11px] font-semibold">
                      {templatesError}
                    </div>
                  )}
                  {!templatesLoading && !templatesError && approvedTemplates.length === 0 && (
                    <div className="bg-yellow-50 border border-yellow-200 text-yellow-700 p-2.5 rounded-lg text-[11px] font-semibold">
                      No hay plantillas aprobadas en Meta Business Manager para este número todavía.
                    </div>
                  )}

                  {approvedTemplates.length > 0 && (
                    <div className="relative">
                      <select
                        value={selectedTemplateKey}
                        onChange={e => { setSelectedTemplateKey(e.target.value); setError('') }}
                        className="w-full appearance-none bg-white border border-gray-200 rounded-lg px-3 py-2.5 text-sm text-gray-600 focus:outline-none focus:border-indigo-400 transition-colors cursor-pointer"
                      >
                        <option value="">Seleccionar plantilla</option>
                        {approvedTemplates.map(t => (
                          <option key={`${t.name}__${t.language}`} value={`${t.name}__${t.language}`}>
                            {t.name} ({t.language})
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                    </div>
                  )}

                  {selectedTemplate && (() => {
                    const body = selectedTemplate.components?.find(c => c.type === 'BODY')
                    return (
                      <>
                        {body?.text && (
                          <div className="bg-gray-50 border border-gray-100 rounded-lg p-2.5 text-[11px] text-gray-600 leading-relaxed whitespace-pre-wrap">
                            {body.text}
                          </div>
                        )}
                        {templateVariables.map((val, i) => (
                          <div key={i} className="space-y-1">
                            <label className="text-[10px] font-semibold text-gray-500">Variable {`{{${i + 1}}}`}</label>
                            <input
                              type="text"
                              value={val}
                              onChange={e => setTemplateVariables(vars => vars.map((v, idx) => idx === i ? e.target.value : v))}
                              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-400"
                            />
                          </div>
                        ))}
                      </>
                    )
                  })()}
                </div>
              )}

              <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
                <label className="block text-xs text-gray-500 mb-3">¿Cuándo enviar este mensaje?</label>
                <div className="relative w-fit">
                  <select
                    value={schedule}
                    onChange={e => setSchedule(e.target.value as 'now' | 'later')}
                    className="appearance-none bg-white border border-gray-200 rounded-lg px-3 py-2 pr-8 text-sm text-gray-700 focus:outline-none focus:border-indigo-400 transition-colors cursor-pointer"
                  >
                    <option value="now">Ahora</option>
                    <option value="later">Programar</option>
                  </select>
                  <ChevronDown size={14} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                </div>
              </div>

              <div>
                <label className="block text-xs text-gray-400 mb-2">Orientación (opcional)</label>
                <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
                  <p className="text-sm text-gray-700 mb-3">
                    Sólo los contactos que coincidan con{' '}
                    <span className="text-blue-500">Todas las condiciones siguientes</span>
                  </p>

                  {conditions.map(cond => (
                    <div key={cond.id} className="flex items-center gap-2 mb-2">
                      <select
                        value={cond.field}
                        onChange={e => updateCondition(cond.id, { field: e.target.value })}
                        className="flex-1 bg-white border border-gray-200 rounded-lg px-2 py-2 text-xs text-gray-700 focus:outline-none focus:border-indigo-400"
                      >
                        {CONDITION_FIELDS.map(f => (
                          <option key={f.value} value={f.value}>{f.label}</option>
                        ))}
                      </select>
                      <select
                        value={cond.operator}
                        onChange={e => updateCondition(cond.id, { operator: e.target.value })}
                        className="flex-1 bg-white border border-gray-200 rounded-lg px-2 py-2 text-xs text-gray-700 focus:outline-none focus:border-indigo-400"
                      >
                        {CONDITION_OPERATORS.map(op => (
                          <option key={op.value} value={op.value}>{op.label}</option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={cond.value}
                        onChange={e => updateCondition(cond.id, { value: e.target.value })}
                        placeholder="Valor"
                        className="flex-1 bg-white border border-gray-200 rounded-lg px-2 py-2 text-xs text-gray-700 focus:outline-none focus:border-indigo-400 placeholder:text-gray-400"
                      />
                      <button
                        onClick={() => removeCondition(cond.id)}
                        className="text-gray-300 hover:text-red-400 transition-colors p-1 shrink-0"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}

                  <button
                    onClick={addCondition}
                    className="w-full border-2 border-dashed border-gray-200 hover:border-indigo-300 rounded-lg py-2.5 text-xs text-gray-400 hover:text-indigo-500 transition-colors font-medium"
                  >
                    + Condición
                  </button>
                </div>
              </div>

              <button
                onClick={handleSubmit}
                disabled={sending}
                className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white py-3 rounded-xl text-sm font-bold shadow-lg shadow-indigo-500/25 disabled:opacity-40 transition-all"
              >
                {sending ? 'Enviando...' : 'Confirmar y Enviar'}
              </button>
            </div>
          )}

        </div>
      </main>
    </div>
  )
}
