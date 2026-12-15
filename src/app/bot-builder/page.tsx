'use client'

import { useState, useEffect, useRef } from 'react'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore } from '@/lib/store'
import { Bot, Send, Globe, Copy, Check, RefreshCw, Loader2, AlertCircle } from 'lucide-react'
import { isDemoMode } from '@/lib/demoMode'

type ChatMsg = { role: 'user' | 'assistant'; content: string }

export default function BotBuilderPage() {
  const { bots, activeBotId, updateBotSettings } = useChatbotStore()
  const activeBot = bots.find(b => b.id === activeBotId) || bots.find(b => b.status === 'active') || bots[0]

  const [messages, setMessages] = useState<ChatMsg[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [websiteUrl, setWebsiteUrl] = useState('')
  const [scraping, setScraping] = useState(false)
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null)
  const [savedNotice, setSavedNotice] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const startedForBotId = useRef<string | null>(null)

  const latestRequestBotId = useRef<string | null>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, loading])

  useEffect(() => {
    if (!activeBot) return
    if (startedForBotId.current === activeBot.id) return
    startedForBotId.current = activeBot.id
    setMessages([])
    setError('')
    setSavedNotice('')
    callChat([])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBot?.id])

  async function callChat(nextMessages: ChatMsg[]) {
    if (!activeBot) return
    const requestBotId = activeBot.id
    latestRequestBotId.current = requestBotId
    setLoading(true)
    setError('')

    if (isDemoMode()) {
      const userReplies = nextMessages.filter(message => message.role === 'user')
      const lastReply = userReplies[userReplies.length - 1]?.content || ''
      const demoReplies = [
        'Hola, estoy listo para ayudarte a construir tu bot. Para empezar, cuéntame: ¿qué hace tu negocio y qué objetivo principal debe cumplir el asistente?',
        'Perfecto. ¿Cuáles son los servicios o productos más importantes que debe conocer y qué preguntas hacen tus clientes con mayor frecuencia?',
        'Muy bien. Ahora dime el tono que prefieres para las respuestas y en qué casos el bot debe transferir la conversación a una persona.',
        'Ya tengo una buena base. Puedes seguir agregando políticas, horarios, precios o restricciones. Con esta información el bot puede crear una atención clara, útil y alineada con tu negocio.'
      ]
      const replyIndex = Math.min(userReplies.length, demoReplies.length - 1)
      window.setTimeout(() => {
        if (latestRequestBotId.current !== requestBotId) return
        setMessages([...nextMessages, {
          role: 'assistant',
          content: lastReply.startsWith('Aquí está la información extraída')
            ? 'Listo, incorporé la información del sitio al contexto temporal. Ahora cuéntame qué acción principal quieres que realice el bot con esos visitantes.'
            : demoReplies[replyIndex]
        }])
        setLoading(false)
      }, 450)
      return
    }

    try {
      const res = await fetch('/api/bot-builder/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: requestBotId, messages: nextMessages })
      })
      const data = await res.json()
      if (latestRequestBotId.current !== requestBotId) return
      if (!res.ok) {
        setError(data.error || 'No se pudo generar la respuesta.')
        setLoading(false)
        return
      }
      setMessages([...nextMessages, { role: 'assistant', content: data.reply }])
      if (typeof data.finalPrompt === 'string' && data.finalPrompt.trim()) {
        await saveFinalPromptToAgent(requestBotId, data.finalPrompt.trim())
      }
    } catch (e) {
      if (latestRequestBotId.current !== requestBotId) return
      setError('No se pudo conectar con el servidor.')
    }
    if (latestRequestBotId.current === requestBotId) setLoading(false)
  }

  async function saveFinalPromptToAgent(botId: string, prompt: string) {
    const bot = useChatbotStore.getState().bots.find(b => b.id === botId)
    if (!bot) return
    const settings: any = bot.settings || {}
    const agents: any[] = Array.isArray(settings.aiAgentsList) ? [...settings.aiAgentsList] : []
    let idx = agents.findIndex(a => a.isDefault)
    if (idx < 0) idx = agents.length > 0 ? 0 : -1
    const now = 'Hoy'
    if (idx < 0) {
      agents.push({
        id: 'agent-default',
        name: 'Agente Predeterminado',
        provider: 'openai',
        model: settings.aiModel || 'gpt-4.1-mini',
        systemPrompt: prompt,
        temperature: settings.aiTemperature !== undefined ? Number(settings.aiTemperature) : 0.4,
        knowledgeBase: settings.knowledgeBase || '',
        specialty: '',
        isDefault: true,
        modified: now
      })
      idx = agents.length - 1
    } else {
      agents[idx] = { ...agents[idx], systemPrompt: prompt, modified: now }
    }
    const target = agents[idx]
    const previous = String(settings.aiSystemPrompt || '').trim()
    const update: Record<string, any> = { aiAgentsList: agents }
    if (target.isDefault) {
      update.aiSystemPrompt = prompt
      update.aiModel = target.model
      update.aiTemperature = target.temperature
      update.knowledgeBase = target.knowledgeBase
    }
    if (previous && previous !== prompt) update.aiSystemPromptAnterior = previous
    const ok = await updateBotSettings(botId, update)
    if (useChatbotStore.getState().activeBotId !== botId) return
    setSavedNotice(ok === false
      ? 'No se pudo guardar el prompt en el Agente de IA. Cópialo y pégalo manualmente en Centro de IA → Agentes de IA.'
      : `Prompt guardado en tu Agente de IA (“${target.name}”). Puedes ajustarlo en Centro de IA → Agentes de IA.`)
  }

  function handleSend(e: React.FormEvent) {
    e.preventDefault()
    const text = input.trim()
    if (!text || loading) return
    const next = [...messages, { role: 'user' as const, content: text }]
    setMessages(next)
    setInput('')
    callChat(next)
  }

  async function handleScrapeWebsite() {
    if (!websiteUrl.trim() || scraping || loading || !activeBot) return
    const requestBotId = activeBot.id
    setScraping(true)
    setError('')

    if (isDemoMode()) {
      const next = [...messages, {
        role: 'user' as const,
        content: `Aquí está la información extraída de mi sitio web (${websiteUrl.trim()}):\n\nNombre del negocio, descripción general, servicios, medios de contacto y preguntas frecuentes detectadas para esta demostración.`
      }]
      setMessages(next)
      setScraping(false)
      callChat(next)
      return
    }

    try {
      const res = await fetch('/api/bot-builder/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: websiteUrl.trim() })
      })
      const data = await res.json()
      setScraping(false)
      if (activeBot?.id !== requestBotId) return
      if (!res.ok) {
        setError(data.error || 'No se pudo extraer información de ese sitio.')
        return
      }
      const next = [...messages, {
        role: 'user' as const,
        content: `Aquí está la información extraída de mi sitio web (${websiteUrl.trim()}):\n\n${data.text}`
      }]
      setMessages(next)
      callChat(next)
    } catch (e) {
      setScraping(false)
      setError('No se pudo extraer información de ese sitio.')
    }
  }

  function handleReset() {
    setMessages([])
    setError('')
    setSavedNotice('')
    callChat([])
  }

  function handleCopy(text: string, idx: number) {
    navigator.clipboard.writeText(text).catch(() => {})
    setCopiedIndex(idx)
    setTimeout(() => setCopiedIndex(null), 2000)
  }

  if (!activeBot) {
    return (
      <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
        <Sidebar />
        <Header />
        <main className="ml-0 md:ml-[220px] flex-1 p-8 pt-20">
          <p className="text-xs text-gray-400">Crea o selecciona un bot para usar el Constructor de Bot.</p>
        </main>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Sidebar />
      <Header />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-4 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)] relative z-10">
        <div className="select-none h-[calc(100dvh-104px)] flex flex-col gap-5">
          <div className="flex items-center justify-between shrink-0">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-gray-900">Constructor de Bot</h1>
              <p className="text-gray-400 text-[10px] mt-1 font-medium">
                Cuéntale al asistente sobre tu negocio como si estuvieras capacitando a un empleado nuevo. Cuenta activa: <strong className="text-gray-600">{activeBot.name}</strong>
              </p>
            </div>
            <button
              onClick={handleReset}
              className="flex items-center gap-1.5 text-[10px] font-bold text-gray-500 hover:text-gray-800 bg-white border border-gray-200 rounded-xl px-3 py-2 transition-colors shrink-0"
            >
              <RefreshCw size={12} /> Reiniciar
            </button>
          </div>

          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-5">

            <div className="bg-white border border-gray-150 rounded-2xl p-4 space-y-4 h-fit">
              <div className="space-y-2">
                <p className="text-[10px] font-bold uppercase text-gray-500">Sitio Web (opcional)</p>
                <p className="text-[9px] text-gray-450 leading-relaxed">
                  Si tienes un sitio web, pega la URL aquí para extraer su contenido como contexto para el asistente.
                </p>
                <input
                  type="text"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  placeholder="https://tuempresa.com"
                  className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs text-gray-800 focus:outline-none"
                />
                <button
                  onClick={handleScrapeWebsite}
                  disabled={!websiteUrl.trim() || scraping || loading}
                  className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-bold rounded-xl text-[10px] transition-colors flex items-center justify-center gap-1.5"
                >
                  {scraping ? <Loader2 size={12} className="animate-spin" /> : <Globe size={12} />}
                  {scraping ? 'Extrayendo...' : 'Extraer Información'}
                </button>
              </div>

              <div className="pt-3 border-t border-gray-100 space-y-1.5">
                <p className="text-[10px] font-bold uppercase text-gray-500">Cómo funciona</p>
                <p className="text-[9px] text-gray-450 leading-relaxed">
                  Responde las preguntas del chat con la información de tu negocio. Al final, el asistente generará el prompt completo y lo guardará automáticamente en tu Agente de IA (Centro de IA → Agentes de IA).
                </p>
              </div>

              {savedNotice && (
                <div className="flex items-start gap-2 bg-green-50 border border-green-100 rounded-xl p-2.5 text-[9px] text-green-700 font-medium">
                  <Check size={12} className="shrink-0 mt-0.5" />
                  {savedNotice}
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2 bg-red-50 border border-red-100 rounded-xl p-2.5 text-[9px] text-red-600 font-medium">
                  <AlertCircle size={12} className="shrink-0 mt-0.5" />
                  {error}
                </div>
              )}
            </div>

            <div className="bg-white border border-gray-150 rounded-2xl flex flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
                {messages.length === 0 && loading && (
                  <div className="h-full flex items-center justify-center flex-col text-center p-6 space-y-2">
                    <Bot size={24} className="text-gray-300 animate-bounce" />
                    <p className="text-[10px] text-gray-400 italic">Preparando la primera pregunta...</p>
                  </div>
                )}
                {messages.map((msg, idx) => {
                  const isBot = msg.role === 'assistant'
                  return (
                    <div key={idx} className={`flex items-start gap-2.5 max-w-[85%] ${isBot ? '' : 'ml-auto flex-row-reverse'}`}>
                      {isBot && (
                        <div className="w-6 h-6 rounded-full bg-indigo-655/10 border border-indigo-500/20 flex items-center justify-center shrink-0 text-indigo-650">
                          <Bot size={11} />
                        </div>
                      )}
                      <div className="space-y-1 min-w-0">
                        <div className={`rounded-2xl p-3 text-xs leading-relaxed whitespace-pre-wrap ${
                          isBot
                            ? 'bg-gray-50 border border-gray-200 text-gray-800'
                            : 'bg-indigo-600 text-white rounded-tr-none'
                        }`}>
                          {msg.content}
                        </div>
                        {isBot && (
                          <button
                            onClick={() => handleCopy(msg.content, idx)}
                            className="text-[9px] font-bold text-gray-400 hover:text-indigo-600 flex items-center gap-1 transition-colors"
                          >
                            {copiedIndex === idx ? <Check size={10} /> : <Copy size={10} />}
                            {copiedIndex === idx ? 'Copiado' : 'Copiar'}
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
                {loading && messages.length > 0 && (
                  <div className="flex items-center gap-2.5">
                    <div className="w-6 h-6 rounded-full bg-indigo-655/10 border border-indigo-500/20 flex items-center justify-center shrink-0 text-indigo-650">
                      <Bot size={11} />
                    </div>
                    <div className="bg-gray-50 border border-gray-200 rounded-2xl p-3">
                      <Loader2 size={12} className="animate-spin text-gray-400" />
                    </div>
                  </div>
                )}
                <div ref={endRef} />
              </div>

              <form onSubmit={handleSend} className="p-3 border-t border-gray-200 bg-white flex gap-2 items-center shrink-0">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Escribe tu respuesta..."
                  disabled={loading}
                  className="flex-1 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500/80 transition-colors disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={loading || !input.trim()}
                  className="w-9 h-9 rounded-xl bg-indigo-600 hover:bg-indigo-500 flex items-center justify-center text-white shrink-0 shadow-lg shadow-indigo-600/20 transition-all active:scale-95 disabled:opacity-50"
                >
                  <Send size={13} />
                </button>
              </form>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
