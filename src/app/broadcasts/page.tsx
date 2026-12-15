'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore } from '@/lib/store'
import { Radio, Plus, Search, Users, CheckCircle2, RefreshCw, Clock, ArrowRight } from 'lucide-react'

export default function BroadcastsPage() {
  const { broadcasts, initMockData } = useChatbotStore()
  const [searchTerm, setSearchTerm] = useState('')
  const router = useRouter()

  useEffect(() => {
    initMockData()
  }, [])

  const filteredBroadcasts = broadcasts.filter(b =>
    b.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    b.tag.toLowerCase().includes(searchTerm.toLowerCase())
  ).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

  const STATUS_STYLE: Record<string, string> = {
    completed: 'bg-emerald-50/50 text-emerald-600 border-emerald-100',
    sending: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
    pending: 'bg-yellow-50/50 text-yellow-600 border-yellow-100',
    failed: 'bg-red-500/10 text-red-400 border-red-500/20'
  }

  const STATUS_LABEL: Record<string, string> = {
    completed: 'Enviado',
    sending: 'Enviando...',
    pending: 'Pendiente',
    failed: 'Fallido'
  }

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Sidebar />
      <Header />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-4 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)] relative z-10">

        <div className="absolute top-0 right-1/4 w-[500px] h-[300px] bg-indigo-50/20 rounded-full blur-[120px] pointer-events-none" />

        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight bg-gradient-to-r text-gray-900 flex items-center gap-3">
              <Radio className="text-indigo-650" size={28} />
              Envíos Masivos (Broadcasts)
            </h1>
            <p className="text-gray-400 text-xs mt-1.5 font-medium">
              Envía mensajes masivos e inicia flujos automatizados a segmentos de clientes por etiquetas.
            </p>
          </div>
          <button
            onClick={() => router.push('/broadcasts/new')}
            className="flex items-center gap-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white px-5 py-2.5 rounded-xl text-sm font-semibold shadow-lg shadow-indigo-500/20 hover:shadow-indigo-500/30 transition-all duration-200"
          >
            <Plus size={16} strokeWidth={2.5} />
            Nueva Campaña
          </button>
        </div>

        <div className="relative mb-6">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar campaña por nombre o segmento..."
            className="w-full bg-white border border-gray-150 rounded-xl pl-11 pr-4 py-2.5 text-xs text-gray-800 placeholder:text-gray-400 focus:outline-none focus:border-indigo-500/80 transition-all"
          />
        </div>

        <div className="bg-white border border-gray-150 rounded-2xl overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-gray-150 bg-gray-50/50 text-gray-400 font-bold uppercase tracking-wider text-[10px]">
                  <th className="py-4 px-6">Nombre de Campaña</th>
                  <th className="py-4 px-6">Segmento (Tag)</th>
                  <th className="py-4 px-6">Mensaje</th>
                  <th className="py-4 px-6 text-center">Progreso / Alcance</th>
                  <th className="py-4 px-6">Fecha</th>
                  <th className="py-4 px-6">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredBroadcasts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-gray-300">
                      No se encontraron campañas de envío masivo.
                    </td>
                  </tr>
                ) : (
                  filteredBroadcasts.map((b) => (
                    <tr key={b.id} className="hover:bg-gray-50/50 transition-all">
                      <td className="py-4 px-6 font-semibold text-gray-900">
                        {b.name}
                      </td>
                      <td className="py-4 px-6">
                        <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50/50 border border-indigo-500/20 px-2 py-0.5 rounded-full uppercase tracking-wider">
                          {b.tag === 'all' ? 'Todos los contactos' : b.tag}
                        </span>
                      </td>
                      <td className="py-4 px-6 text-gray-700 max-w-xs truncate">
                        {b.message}
                      </td>
                      <td className="py-4 px-6 text-center">
                        <div className="flex flex-col items-center gap-1">
                          <span className="font-bold text-gray-700">
                            {b.sent_count} / {b.total_contacts}
                            {!!b.failed_count && <span className="text-red-500 font-semibold"> ({b.failed_count} fallidos)</span>}
                          </span>
                          <div className="w-24 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                b.status === 'completed' ? 'bg-emerald-500' : 'bg-indigo-500'
                              }`}
                              style={{ width: `${b.total_contacts > 0 ? (b.sent_count / b.total_contacts) * 100 : 0}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-6 text-gray-500 font-medium">
                        {new Date(b.created_at).toLocaleDateString('es-MX', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </td>
                      <td className="py-4 px-6">
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border flex items-center gap-1.5 w-fit ${STATUS_STYLE[b.status]}`}>
                          {b.status === 'sending' && <RefreshCw size={10} className="animate-spin" />}
                          {b.status === 'completed' && <CheckCircle2 size={10} />}
                          {b.status === 'pending' && <Clock size={10} />}
                          {STATUS_LABEL[b.status]}
                        </span>
                        {b.status === 'failed' && b.error && (
                          <p className="text-[10px] text-red-500 mt-1 max-w-[180px] leading-snug">{b.error}</p>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-8 bg-gradient-to-tr from-indigo-950/20 to-purple-950/20 border border-indigo-500/10 rounded-2xl p-6 relative overflow-hidden flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-indigo-50/50 border border-indigo-500/25 flex items-center justify-center text-indigo-650 shrink-0">
            <Users size={20} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-gray-700 mb-1">¿Cómo funciona la segmentación?</h3>
            <p className="text-xs text-gray-500 leading-relaxed max-w-2xl">
              Cuando programas un broadcast, el sistema busca en la lista de contactos aquellos que tengan asignada la etiqueta elegida. Inicia un chat enviando el mensaje y, si el bot está configurado en esa conversación, puede seguir interactuando de forma automática.
            </p>
          </div>
        </div>
      </main>
    </div>
  )
}
