'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore } from '@/lib/store'
import { ArrowLeft, FileText, Info, Download, Loader2, Upload, X } from 'lucide-react'
import { generateProposalPdfBytes, type PdfProposalField } from '@/lib/pdfProposalTools'

export default function PropuestaPdfPage() {
  const router = useRouter()
  const { bots, activeBotId, updateBotSettings, cufs: cufsRaw } = useChatbotStore()
  const activeBot = bots.find(b => b.id === activeBotId) || bots.find(b => b.status === 'active') || bots[0]

  const proposal = activeBot?.settings?.pdfProposal || {}
  const fields: PdfProposalField[] = Array.isArray(proposal.fields) ? proposal.fields : []
  const fieldKeys = useMemo(() => new Set(fields.map((f: PdfProposalField) => f.key)), [fields])

  const availableCufs = useMemo(
    () => (cufsRaw || []).filter(c => !c.bot_id || c.bot_id === activeBotId),
    [cufsRaw, activeBotId]
  )

  const saveProposal = (patch: Record<string, any>) => {
    if (!activeBot) return
    updateBotSettings(activeBot.id, { ...activeBot.settings, pdfProposal: { ...proposal, ...patch } })
  }

  const toggleField = (key: string) => {
    if (fieldKeys.has(key)) {
      saveProposal({ fields: fields.filter((f: PdfProposalField) => f.key !== key) })
    } else {
      const cuf = availableCufs.find(c => c.key === key)
      const label = cuf?.description?.trim()
        ? cuf.description.trim().split(/[.,]/)[0].trim()
        : key
      saveProposal({ fields: [...fields, { key, label }] })
    }
  }

  const updateFieldLabel = (key: string, label: string) => {
    saveProposal({ fields: fields.map((f: PdfProposalField) => f.key === key ? { ...f, label } : f) })
  }

  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState('')

  const [logoUploading, setLogoUploading] = useState(false)
  const [logoError, setLogoError] = useState('')
  const handleLogoSelected = async (file: File | undefined) => {
    if (!file) return
    setLogoError('')
    setLogoUploading(true)
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('type', 'image')
      const res = await fetch('/api/upload-media', { method: 'POST', body: form })
      const data = await res.json()
      if (!res.ok || !data.url) throw new Error(data.error || 'No se pudo subir el logo.')
      saveProposal({ logoUrl: data.url })
    } catch (err: any) {
      setLogoError(err?.message || 'No se pudo subir el logo. Intenta de nuevo.')
    } finally {
      setLogoUploading(false)
    }
  }

  const handlePreview = async () => {
    setPreviewError('')
    setPreviewLoading(true)
    try {

      const sampleValues: Record<string, string> = {}
      for (const f of fields) sampleValues[f.key] = `(ejemplo de ${f.label.toLowerCase()})`
      const bytes = await generateProposalPdfBytes({
        settings: proposal,
        businessName: activeBot?.name || '',
        values: sampleValues
      })

      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)
      window.open(url, '_blank')
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (err: any) {
      setPreviewError('No se pudo generar la vista previa. Intenta de nuevo.')
    } finally {
      setPreviewLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Sidebar />
      <Header />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-10 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)]">
        <div className="max-w-3xl space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => router.push('/tools')}
                className="flex items-center gap-1.5 text-[10px] font-bold text-gray-400 hover:text-gray-700 transition-colors mb-2"
              >
                <ArrowLeft size={12} /> Volver a Herramientas
              </button>
              <h1 className="text-2xl font-extrabold tracking-tight text-gray-900 flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-full bg-[#FFD400] flex items-center justify-center shadow-sm">
                  <FileText size={17} className="text-[#0c0c14]" strokeWidth={2.5} />
                </span>
                Propuesta PDF
              </h1>
              <p className="text-gray-400 text-[10.5px] mt-1.5 font-medium leading-relaxed max-w-2xl">
                Diseña la plantilla una vez. Un asesor o la propia IA la llenan con los datos de cada conversación y la mandan como PDF real.
              </p>
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer select-none bg-white border border-gray-150 rounded-2xl px-4 py-3 shadow-sm shrink-0">
              <span className="text-[11px] font-bold text-gray-900">{proposal.enabled === true ? 'Activo' : 'Inactivo'}</span>
              <span className="relative inline-flex items-center">
                <input
                  type="checkbox"
                  checked={proposal.enabled === true}
                  onChange={(e) => saveProposal({ enabled: e.target.checked })}
                  className="sr-only peer"
                />
                <span className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-[#FFD400] after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full"></span>
              </span>
            </label>
          </div>

          {proposal.enabled === true && fields.length === 0 && (
            <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-150 rounded-2xl p-4">
              <Info size={14} className="text-amber-600 shrink-0 mt-0.5" />
              <p className="text-[10.5px] text-amber-800 leading-relaxed">
                Activaste la Propuesta PDF pero todavía no elegiste ningún campo — sin campos, la plantilla no tiene nada que rellenar. Selecciona al menos uno abajo.
              </p>
            </div>
          )}

          <div className="bg-white border border-gray-150 rounded-2xl p-5 shadow-sm space-y-4">
            <div>
              <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Título del documento</label>
              <input
                type="text"
                value={String(proposal.title || '')}
                onChange={(e) => saveProposal({ title: e.target.value })}
                placeholder="Propuesta de Servicio"
                className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500 mt-1"
              />
            </div>
            <div>
              <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Texto de introducción</label>
              <textarea
                value={String(proposal.introText || '')}
                onChange={(e) => saveProposal({ introText: e.target.value })}
                rows={3}
                placeholder={'Ej. "Gracias por tu interés — a continuación el resumen de lo platicado para tu evento."'}
                className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2.5 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500 mt-1 resize-y"
              />
            </div>
            <div>
              <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Texto de cierre / condiciones (opcional)</label>
              <textarea
                value={String(proposal.closingText || '')}
                onChange={(e) => saveProposal({ closingText: e.target.value })}
                rows={3}
                placeholder={'Ej. "Esta propuesta es válida por 15 días. El precio final se confirma al momento de la reserva."'}
                className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2.5 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500 mt-1 resize-y"
              />
            </div>
            <div>
              <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Logo (opcional)</label>
              <p className="text-[10px] text-gray-400 mt-0.5 mb-1.5">Se imprime centrado, arriba del nombre del negocio.</p>
              <div className="flex items-center gap-3">
                {proposal.logoUrl && (
                  <div className="relative shrink-0">
                    <img src={proposal.logoUrl} alt="Logo" className="h-12 w-auto max-w-[140px] rounded-lg border border-gray-150 object-contain bg-white p-1" />
                    <button
                      type="button"
                      onClick={() => saveProposal({ logoUrl: '' })}
                      className="absolute -top-1.5 -right-1.5 bg-white border border-gray-200 rounded-full p-0.5 text-gray-400 hover:text-red-500 shadow-sm"
                    >
                      <X size={11} />
                    </button>
                  </div>
                )}
                <label className="flex items-center gap-1.5 cursor-pointer bg-[#f8f9fa] border border-gray-200 hover:border-gray-300 rounded-xl px-3 py-2 text-[10.5px] font-bold text-gray-700 transition-colors">
                  {logoUploading ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                  {logoUploading ? 'Subiendo...' : proposal.logoUrl ? 'Cambiar logo' : 'Subir logo'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={logoUploading}
                    onChange={(e) => handleLogoSelected(e.target.files?.[0])}
                  />
                </label>
                {logoError && <span className="text-[10px] font-semibold text-red-600">{logoError}</span>}
              </div>
            </div>
          </div>

          <div className="bg-white border border-gray-150 rounded-2xl p-5 shadow-sm space-y-4">
            <div>
              <h2 className="text-xs font-extrabold text-gray-900 uppercase tracking-wider">Membrete del negocio</h2>
              <p className="text-[10px] text-gray-400 mt-0.5">Domicilio y teléfono — se imprimen centrados debajo del logo, junto con el nombre del negocio. Déjalos vacíos si no aplica.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Domicilio</label>
                <input
                  type="text"
                  value={String(proposal.businessAddress || '')}
                  onChange={(e) => saveProposal({ businessAddress: e.target.value })}
                  placeholder="Ej. Rumania 613-C Colonia Portales Norte Benito Juárez CDMX"
                  className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500 mt-1"
                />
              </div>
              <div>
                <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Teléfono</label>
                <input
                  type="text"
                  value={String(proposal.businessPhone || '')}
                  onChange={(e) => saveProposal({ businessPhone: e.target.value })}
                  placeholder="Ej. 5512345678"
                  className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-800 focus:outline-none focus:border-indigo-500 mt-1"
                />
              </div>
            </div>
            <div>
              <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Cláusulas / condiciones legales (opcional)</label>
              <p className="text-[10px] text-gray-400 mt-0.5 mb-1">Texto legal largo — se imprime completo al final de la propuesta, bajo el encabezado "CLÁUSULAS". Puedes pegar aquí tu contrato tal cual, con saltos de línea dobles entre párrafos.</p>
              <textarea
                value={String(proposal.clausesText || '')}
                onChange={(e) => saveProposal({ clausesText: e.target.value })}
                rows={6}
                placeholder={'Ej. "PRIMERA. Obligaciones del CLIENTE. ..."'}
                className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2.5 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500 mt-1 resize-y font-mono"
              />
            </div>
            <div>
              <label className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Datos bancarios para reservación (opcional)</label>
              <p className="text-[10px] text-gray-400 mt-0.5 mb-1">Se imprime en negritas y centrado al final del documento. Una línea por dato (cuenta, banco, CLABE, etc.).</p>
              <textarea
                value={String(proposal.bankInfoText || '')}
                onChange={(e) => saveProposal({ bankInfoText: e.target.value })}
                rows={4}
                placeholder={'Ej.\nCuenta para reservaciones\nBancomer\nNúmero de cuenta: 0119109331\nCuenta CLABE: 012180001191093312'}
                className="w-full bg-[#f8f9fa] border border-gray-200 rounded-xl px-3 py-2.5 text-[11px] text-gray-800 focus:outline-none focus:border-indigo-500 mt-1 resize-y font-mono"
              />
            </div>
          </div>

          <div className="bg-white border border-gray-150 rounded-2xl p-5 shadow-sm space-y-4">
            <div>
              <h2 className="text-xs font-extrabold text-gray-900 uppercase tracking-wider">Envío por correo con IA (en pruebas)</h2>
              <p className="text-[10px] text-gray-400 mt-0.5">
                Dos pasos independientes para que la IA pueda mandar la cotización formal por correo — actívalos por separado para ir probando cómo se comporta.
              </p>
            </div>
            <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
              <span className="text-[11px] font-semibold text-gray-800">
                Hacer propuesta formal y guardar
                <span className="block text-[10px] font-normal text-gray-400 mt-0.5">La IA genera la propuesta con los datos del chat y la guarda — todavía no manda nada al cliente.</span>
              </span>
              <span className="relative inline-flex items-center shrink-0">
                <input
                  type="checkbox"
                  checked={proposal.saveFormalEnabled === true}
                  onChange={(e) => saveProposal({ saveFormalEnabled: e.target.checked })}
                  className="sr-only peer"
                />
                <span className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-[#FFD400] after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full"></span>
              </span>
            </label>
            <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
              <span className="text-[11px] font-semibold text-gray-800">
                Enviar la propuesta por correo
                <span className="block text-[10px] font-normal text-gray-400 mt-0.5">Toma la propuesta ya guardada y la manda al correo que dé el cliente.</span>
              </span>
              <span className="relative inline-flex items-center shrink-0">
                <input
                  type="checkbox"
                  checked={proposal.emailFormalEnabled === true}
                  onChange={(e) => saveProposal({ emailFormalEnabled: e.target.checked })}
                  className="sr-only peer"
                />
                <span className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-[#FFD400] after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full"></span>
              </span>
            </label>
          </div>

          <div className="bg-white border border-gray-150 rounded-2xl p-5 shadow-sm space-y-3">
            <div>
              <h2 className="text-xs font-extrabold text-gray-900 uppercase tracking-wider">Datos de cliente/evento a incluir</h2>
              <p className="text-[10px] text-gray-400 mt-0.5">
                De tus Campos Personalizados (Ajustes → Campos Personalizados). Marca los que quieras en el documento — puedes cambiar la etiqueta con la que aparecen.
              </p>
            </div>
            {availableCufs.length === 0 ? (
              <p className="text-[11px] text-gray-400">No hay Campos Personalizados todavía. Agrégalos en Ajustes → Campos Personalizados.</p>
            ) : (
              <div className="space-y-2">
                {availableCufs.map(cuf => {
                  const selected = fields.find((f: PdfProposalField) => f.key === cuf.key)
                  return (
                    <div key={cuf.key} className={`flex items-center gap-3 rounded-xl border px-3 py-2 transition-colors ${selected ? 'border-indigo-200 bg-indigo-50/40' : 'border-gray-150'}`}>
                      <label className="flex items-center gap-2 cursor-pointer select-none shrink-0">
                        <input
                          type="checkbox"
                          checked={!!selected}
                          onChange={() => toggleField(cuf.key)}
                          className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="text-[11px] font-mono text-gray-500">{cuf.key}</span>
                      </label>
                      {selected && (
                        <input
                          type="text"
                          value={selected.label}
                          onChange={(e) => updateFieldLabel(cuf.key, e.target.value)}
                          placeholder="Etiqueta en el PDF"
                          className="flex-1 min-w-0 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-[10.5px] text-gray-800 focus:outline-none focus:border-indigo-500"
                        />
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handlePreview}
              disabled={previewLoading || fields.length === 0}
              className="flex items-center gap-1.5 bg-white border border-gray-150 hover:border-gray-300 disabled:opacity-50 text-gray-700 font-bold text-[10.5px] px-3.5 py-3 rounded-2xl shadow-sm transition-all"
            >
              {previewLoading ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
              Ver vista previa con datos de ejemplo
            </button>
            {previewError && <span className="text-[10.5px] font-semibold text-red-600">{previewError}</span>}
          </div>

          <div className="flex items-start gap-2.5 bg-indigo-50 border border-indigo-100 rounded-2xl p-4">
            <Info size={14} className="text-indigo-650 shrink-0 mt-0.5" />
            <p className="text-[10.5px] text-gray-650 leading-relaxed">
              Un campo que no tenga valor en una conversación real simplemente no aparece en el PDF de esa vez — nunca se inventa ni se deja en blanco visible.
            </p>
          </div>
        </div>
      </main>
    </div>
  )
}
