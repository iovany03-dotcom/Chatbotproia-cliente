'use client'

import { useEffect, useRef, useState } from 'react'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { useChatbotStore } from '@/lib/store'
import { Megaphone, Facebook, Instagram, ImagePlus, Sparkles, Loader2, Send, CalendarClock, Save, Trash, RefreshCw, X, ExternalLink, Check, AlertTriangle, Film } from 'lucide-react'

type Media = { url: string; type: 'image' | 'video'; name?: string }
type Post = {
  id: string
  platforms: string[]
  caption: string
  media: Media[]
  status: 'draft' | 'scheduled' | 'publishing' | 'published' | 'partial' | 'failed'
  scheduled_at: string | null
  published_at: string | null
  results: Record<string, { ok: boolean; permalink?: string; error?: string }>
  created_by: string | null
  created_at: string
}

const STATUS_LABEL: Record<Post['status'], { text: string; cls: string }> = {
  draft: { text: 'Borrador', cls: 'bg-gray-100 text-gray-600' },
  scheduled: { text: 'Programada', cls: 'bg-indigo-50 text-indigo-700' },
  publishing: { text: 'Publicando…', cls: 'bg-amber-50 text-amber-700' },
  published: { text: 'Publicada', cls: 'bg-emerald-50 text-emerald-700' },
  partial: { text: 'Publicada en parte', cls: 'bg-amber-50 text-amber-700' },
  failed: { text: 'Falló', cls: 'bg-red-50 text-red-700' }
}

const fmt = (iso: string | null) => iso
  ? new Date(iso).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  : ''

function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export default function PublicacionesPage() {
  const { bots, activeBotId, mediaItems, addMediaItem } = useChatbotStore()
  const activeBot = bots.find(b => b.id === activeBotId) || bots.find(b => b.status === 'active') || bots[0]
  const botId = activeBot?.id

  const [posts, setPosts] = useState<Post[]>([])
  const [connected, setConnected] = useState<{ facebook: { name: string } | null; instagram: { username: string } | null }>({ facebook: null, instagram: null })
  const [loading, setLoading] = useState(false)
  const [listError, setListError] = useState('')

  const [editingId, setEditingId] = useState<string | null>(null)
  const [platforms, setPlatforms] = useState<string[]>([])
  const [caption, setCaption] = useState('')
  const [media, setMedia] = useState<Media[]>([])
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [scheduleAt, setScheduleAt] = useState('')
  const [brief, setBrief] = useState('')
  const [busy, setBusy] = useState<'' | 'publish' | 'schedule' | 'draft' | 'caption' | 'upload'>('')
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const uploadRef = useRef<HTMLInputElement>(null)

  const libraryMedia = mediaItems.filter(m => m.bot_id === botId && (m.file_type === 'video' || !m.file_type || m.file_type === 'image'))

  const load = async () => {
    if (!botId) return
    setLoading(true)
    setListError('')
    try {
      const res = await fetch(`/api/social-posts?botId=${botId}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudieron cargar las publicaciones.')
      setPosts(data.posts || [])
      setConnected(data.connected || { facebook: null, instagram: null })
    } catch (err: any) {
      setListError(err?.message || 'No se pudieron cargar las publicaciones.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    resetEditor()
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botId])

  useEffect(() => {
    if (editingId || platforms.length > 0) return
    const defaults = [connected.facebook ? 'facebook' : '', connected.instagram ? 'instagram' : ''].filter(Boolean)
    setPlatforms(defaults)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected])

  function resetEditor() {
    setEditingId(null)
    setPlatforms([])
    setCaption('')
    setMedia([])
    setScheduleOpen(false)
    setScheduleAt('')
    setBrief('')
  }

  const editPost = (p: Post) => {
    setEditingId(p.id)
    setPlatforms(p.platforms || [])
    setCaption(p.caption || '')
    setMedia(p.media || [])
    setScheduleOpen(p.status === 'scheduled')
    setScheduleAt(p.scheduled_at ? toLocalInputValue(new Date(p.scheduled_at)) : '')
    setNotice(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const togglePlatform = (p: string) =>
    setPlatforms(prev => prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p])

  const toggleMedia = (item: Media) =>
    setMedia(prev => prev.some(m => m.url === item.url) ? prev.filter(m => m.url !== item.url) : prev.length >= 10 ? prev : [...prev, item])

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    if (files.length === 0 || !botId) return
    setBusy('upload')
    setNotice(null)
    try {
      for (const file of files) {
        const form = new FormData()
        form.append('file', file)
        form.append('type', 'image')
        const res = await fetch('/api/upload-media', { method: 'POST', body: form })
        const data = await res.json()
        if (!res.ok || !data.url) throw new Error(data.error || `No se pudo subir ${file.name}.`)
        const name = file.name.replace(/\.[^./]+$/, '')

        await addMediaItem(botId, { folderId: null, name, description: '', url: data.url })
        setMedia(prev => prev.length >= 10 ? prev : [...prev, { url: data.url, type: 'image', name }])
      }
    } catch (err: any) {
      setNotice({ ok: false, text: err?.message || 'No se pudo subir la foto.' })
    } finally {
      setBusy('')
      if (uploadRef.current) uploadRef.current.value = ''
    }
  }

  const writeWithAi = async () => {
    if (!botId) return
    setBusy('caption')
    setNotice(null)
    try {
      const res = await fetch('/api/social-posts/caption', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId, brief, currentCaption: caption, imageUrl: media.find(m => m.type === 'image')?.url })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo redactar.')
      setCaption(data.caption)
    } catch (err: any) {
      setNotice({ ok: false, text: err?.message || 'No se pudo redactar.' })
    } finally {
      setBusy('')
    }
  }

  const save = async (action: 'publish' | 'schedule' | 'draft') => {
    if (!botId) return
    if (action === 'schedule' && !scheduleAt) {
      setScheduleOpen(true)
      setNotice({ ok: false, text: 'Elige la fecha y hora para programarla.' })
      return
    }
    if (action === 'publish' && !window.confirm(`¿Publicar ahora en ${platforms.map(p => p === 'facebook' ? 'Facebook' : 'Instagram').join(' e ')}?`)) return
    setBusy(action)
    setNotice(null)
    const scheduledAt = action === 'schedule' ? new Date(scheduleAt).toISOString() : undefined
    try {
      let res: Response
      if (editingId) {

        res = await fetch('/api/social-posts', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ botId, id: editingId, platforms, caption, media, action: action === 'publish' ? undefined : action, scheduledAt })
        })
        if (res.ok && action === 'publish') {
          res = await fetch('/api/social-posts/publish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ botId, id: editingId })
          })
        }
      } else {
        res = await fetch('/api/social-posts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ botId, platforms, caption, media, action, scheduledAt })
        })
      }
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar.')
      if (action === 'publish') {
        const failed = Object.entries(data.results || {}).filter(([, r]: any) => !r?.ok)
        if (failed.length > 0) {
          setNotice({ ok: false, text: failed.map(([p, r]: any) => `${p === 'facebook' ? 'Facebook' : 'Instagram'}: ${r.error}`).join(' · ') })
        } else {
          setNotice({ ok: true, text: '¡Publicada!' })
          resetEditor()
        }
      } else {
        setNotice({ ok: true, text: action === 'schedule' ? `Programada para el ${fmt(scheduledAt!)}.` : 'Borrador guardado.' })
        resetEditor()
      }
      await load()
    } catch (err: any) {
      setNotice({ ok: false, text: err?.message || 'No se pudo guardar.' })
    } finally {
      setBusy('')
    }
  }

  const retry = async (p: Post) => {
    if (!botId) return
    setPosts(prev => prev.map(x => x.id === p.id ? { ...x, status: 'publishing' } : x))
    try {
      await fetch('/api/social-posts/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId, id: p.id })
      })
    } finally {
      await load()
    }
  }

  const remove = async (p: Post) => {
    if (!botId) return
    const msg = p.status === 'published' || p.status === 'partial'
      ? 'Esto solo la quita de esta lista — lo que ya se publicó sigue en Facebook/Instagram. ¿Continuar?'
      : '¿Borrar esta publicación?'
    if (!window.confirm(msg)) return
    await fetch(`/api/social-posts?botId=${botId}&id=${p.id}`, { method: 'DELETE' })
    if (editingId === p.id) resetEditor()
    await load()
  }

  const nothingConnected = !connected.facebook && !connected.instagram
  const instagramNeedsMedia = platforms.includes('instagram') && media.length === 0

  return (
    <div className="flex min-h-screen bg-[#f8f9fa] font-sans antialiased text-gray-800">
      <Sidebar />
      <Header />

      <main className="ml-0 md:ml-[220px] flex-1 px-4 pb-4 md:px-8 md:pb-8 pt-20 max-w-full md:max-w-[calc(100vw-220px)] relative z-10">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 flex items-center gap-3">
              <Megaphone className="text-pink-600" size={28} />
              Publicaciones
            </h1>
            <p className="text-gray-400 text-xs mt-1.5 font-medium">
              Publica o programa contenido en la página de Facebook y la cuenta de Instagram conectadas en Canales.
            </p>
          </div>
          <button
            onClick={load}
            disabled={loading}
            className="flex items-center gap-2 bg-white border border-gray-200 hover:bg-gray-50 disabled:opacity-50 text-gray-700 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Actualizar
          </button>
        </div>

        {nothingConnected && !loading && (
          <div className="mb-5 flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-[11px] text-amber-800">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            Este negocio no tiene conectada una página de Facebook ni una cuenta de Instagram. Conéctalas en Ajustes → Canales para poder publicar.
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">

          <div className="bg-white border border-gray-150 rounded-2xl p-5 shadow-sm space-y-4 h-fit">
            <div className="flex items-center justify-between">
              <p className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">{editingId ? 'Editar publicación' : 'Nueva publicación'}</p>
              {editingId && (
                <button type="button" onClick={resetEditor} className="text-[10px] font-bold text-gray-400 hover:text-gray-600">Cancelar edición</button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!connected.facebook}
                onClick={() => togglePlatform('facebook')}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[11px] font-bold disabled:opacity-40 ${platforms.includes('facebook') ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-200 bg-white text-gray-600'}`}
                title={connected.facebook ? connected.facebook.name : 'No conectada'}
              >
                <Facebook size={13} /> Facebook{connected.facebook ? ` · ${connected.facebook.name}` : ''}
              </button>
              <button
                type="button"
                disabled={!connected.instagram}
                onClick={() => togglePlatform('instagram')}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[11px] font-bold disabled:opacity-40 ${platforms.includes('instagram') ? 'border-pink-600 bg-pink-600 text-white' : 'border-gray-200 bg-white text-gray-600'}`}
                title={connected.instagram ? `@${connected.instagram.username}` : 'No conectada'}
              >
                <Instagram size={13} /> Instagram{connected.instagram ? ` · @${connected.instagram.username}` : ''}
              </button>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold text-gray-500">Fotos o videos ({media.length}/10)</label>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setPickerOpen(true)} className="flex items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1 text-[10px] font-bold text-gray-700 hover:bg-gray-200">
                    <ImagePlus size={11} /> Desde Medios
                  </button>
                  <button type="button" onClick={() => uploadRef.current?.click()} disabled={busy === 'upload'} className="flex items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1 text-[10px] font-bold text-gray-700 hover:bg-gray-200 disabled:opacity-50">
                    {busy === 'upload' ? <Loader2 size={11} className="animate-spin" /> : <ImagePlus size={11} />} Subir foto
                  </button>
                  <input ref={uploadRef} type="file" accept="image/*" multiple className="hidden" onChange={handleUpload} />
                </div>
              </div>
              {media.length > 0 ? (
                <div className="mt-2 grid grid-cols-4 gap-2">
                  {media.map((m, i) => (
                    <div key={m.url} className="relative overflow-hidden rounded-lg border border-black/10 bg-gray-50 aspect-square">
                      {m.type === 'video'
                        ? <video src={m.url} className="h-full w-full object-cover" muted />
                        : <img src={m.url} alt={m.name || ''} className="h-full w-full object-cover" />}
                      {m.type === 'video' && <Film size={12} className="absolute left-1 top-1 text-white drop-shadow" />}
                      <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[9px] font-bold text-white">{i + 1}</span>
                      <button type="button" onClick={() => toggleMedia(m)} className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white">
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-[10px] text-gray-400">Sin fotos. Instagram siempre necesita al menos una foto o un video; varias se publican como carrusel.</p>
              )}
            </div>

            <div>
              <label className="text-[10px] font-bold text-gray-500">Texto de la publicación</label>
              <textarea
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                rows={7}
                placeholder="Escribe el texto, o pídeselo a la IA abajo."
                className="mt-1 w-full resize-y rounded-xl border border-gray-200 bg-[#f8f9fa] px-3 py-2.5 text-[11.5px] text-gray-800 focus:border-indigo-500 focus:outline-none"
              />
              <div className="mt-2 flex gap-2">
                <input
                  value={brief}
                  onChange={(e) => setBrief(e.target.value)}
                  placeholder='Ej. "decoración de globos para baby shower en tonos pastel, invita a cotizar"'
                  className="min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-3 py-2 text-[11px] focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={writeWithAi}
                  disabled={busy === 'caption'}
                  className="flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-[11px] font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {busy === 'caption' ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} Redactar con IA
                </button>
              </div>
            </div>

            {scheduleOpen && (
              <div>
                <label className="text-[10px] font-bold text-gray-500">Fecha y hora de publicación</label>
                <input
                  type="datetime-local"
                  value={scheduleAt}
                  min={toLocalInputValue(new Date())}
                  onChange={(e) => setScheduleAt(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-[11.5px] focus:border-indigo-500 focus:outline-none"
                />
                <p className="mt-1 text-[9.5px] text-gray-400">Se publica sola en los 5 minutos siguientes a esa hora.</p>
              </div>
            )}

            {instagramNeedsMedia && (
              <p className="text-[10px] font-semibold text-amber-700">Para Instagram agrega al menos una foto o un video.</p>
            )}
            {notice && (
              <p className={`rounded-lg px-3 py-2 text-[10.5px] font-semibold ${notice.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{notice.text}</p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => save('publish')}
                disabled={!!busy || platforms.length === 0 || instagramNeedsMedia}
                className="flex items-center gap-1.5 rounded-xl bg-[#151515] px-4 py-2.5 text-[11px] font-extrabold text-white disabled:opacity-40"
              >
                {busy === 'publish' ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Publicar ahora
              </button>
              <button
                type="button"
                onClick={() => scheduleOpen ? save('schedule') : setScheduleOpen(true)}
                disabled={!!busy || platforms.length === 0 || instagramNeedsMedia}
                className="flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-[11px] font-bold text-indigo-700 disabled:opacity-40"
              >
                {busy === 'schedule' ? <Loader2 size={13} className="animate-spin" /> : <CalendarClock size={13} />} {scheduleOpen ? 'Confirmar programación' : 'Programar'}
              </button>
              <button
                type="button"
                onClick={() => save('draft')}
                disabled={!!busy}
                className="flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-[11px] font-bold text-gray-600 disabled:opacity-40"
              >
                {busy === 'draft' ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Guardar borrador
              </button>
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-[9px] uppercase font-bold text-gray-455 tracking-wider">Historial</p>
            {listError && <p className="text-[11px] text-red-600">{listError}</p>}
            {!loading && posts.length === 0 && !listError && (
              <p className="text-[11px] text-gray-400">Todavía no hay publicaciones.</p>
            )}
            {posts.map(p => {
              const st = STATUS_LABEL[p.status] || STATUS_LABEL.draft
              const editable = p.status === 'draft' || p.status === 'scheduled' || p.status === 'failed'
              return (
                <div key={p.id} className={`rounded-2xl border bg-white p-4 shadow-sm ${editingId === p.id ? 'border-indigo-400' : 'border-gray-150'}`}>
                  <div className="flex items-start gap-3">
                    {p.media?.[0] && (
                      p.media[0].type === 'video'
                        ? <video src={p.media[0].url} className="h-16 w-16 shrink-0 rounded-lg object-cover border border-black/10" muted />
                        : <img src={p.media[0].url} alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover border border-black/10" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-full px-2 py-0.5 text-[9.5px] font-bold ${st.cls}`}>{st.text}</span>
                        {(p.platforms || []).map(pl => (
                          <span key={pl} className="flex items-center gap-0.5 text-[9.5px] font-bold text-gray-500">
                            {pl === 'facebook' ? <Facebook size={10} /> : <Instagram size={10} />}
                            {p.results?.[pl]?.ok ? <Check size={10} className="text-emerald-600" /> : p.results?.[pl]?.error ? <X size={10} className="text-red-600" /> : null}
                          </span>
                        ))}
                        {(p.media?.length || 0) > 1 && <span className="text-[9.5px] text-gray-400">{p.media.length} archivos</span>}
                      </div>
                      <p className="mt-1 line-clamp-3 whitespace-pre-line text-[11px] text-gray-700">{p.caption || <span className="text-gray-400">(sin texto)</span>}</p>
                      <p className="mt-1 text-[9.5px] text-gray-400">
                        {p.status === 'scheduled' ? `Se publica el ${fmt(p.scheduled_at)}` : p.published_at ? `Publicada el ${fmt(p.published_at)}` : `Creada el ${fmt(p.created_at)}`}
                        {p.created_by ? ` · ${p.created_by}` : ''}
                      </p>
                      {Object.entries(p.results || {}).map(([pl, r]) => r?.error ? (
                        <p key={pl} className="mt-1 text-[9.5px] font-semibold text-red-600">{pl === 'facebook' ? 'Facebook' : 'Instagram'}: {r.error}</p>
                      ) : null)}
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {Object.entries(p.results || {}).map(([pl, r]) => r?.ok && r.permalink ? (
                          <a key={pl} href={r.permalink} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[10px] font-bold text-indigo-600 hover:underline">
                            Ver en {pl === 'facebook' ? 'Facebook' : 'Instagram'} <ExternalLink size={10} />
                          </a>
                        ) : null)}
                        {editable && (
                          <button type="button" onClick={() => editPost(p)} className="text-[10px] font-bold text-gray-600 hover:text-gray-900">Editar</button>
                        )}
                        {(p.status === 'failed' || p.status === 'partial') && (
                          <button type="button" onClick={() => retry(p)} className="text-[10px] font-bold text-amber-700 hover:text-amber-900">Reintentar</button>
                        )}
                        {p.status !== 'publishing' && (
                          <button type="button" onClick={() => remove(p)} className="flex items-center gap-0.5 text-[10px] font-bold text-red-500 hover:text-red-700">
                            <Trash size={10} /> Borrar
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </main>

      {pickerOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4" onClick={() => setPickerOpen(false)}>
          <div className="flex max-h-[85vh] w-[min(720px,95vw)] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
              <p className="text-[12px] font-bold text-gray-800">Elige de Medios ({media.length}/10)</p>
              <button type="button" onClick={() => setPickerOpen(false)} className="text-gray-400 hover:text-gray-700"><X size={16} /></button>
            </div>
            <div className="grid flex-1 grid-cols-3 gap-2 overflow-y-auto p-4 sm:grid-cols-5">
              {libraryMedia.length === 0 && <p className="col-span-full text-[11px] text-gray-400">No hay fotos ni videos en Medios.</p>}
              {libraryMedia.map(item => {
                const type: Media['type'] = item.file_type === 'video' ? 'video' : 'image'
                const selected = media.some(m => m.url === item.url)
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleMedia({ url: item.url, type, name: item.name })}
                    className={`relative aspect-square overflow-hidden rounded-lg border-2 ${selected ? 'border-indigo-600' : 'border-transparent'}`}
                    title={item.name}
                  >
                    {type === 'video'
                      ? <video src={item.url} className="h-full w-full object-cover" muted />
                      : <img src={item.url} alt={item.name} className="h-full w-full object-cover" loading="lazy" />}
                    {type === 'video' && <Film size={12} className="absolute left-1 top-1 text-white drop-shadow" />}
                    {selected && <span className="absolute right-1 top-1 rounded-full bg-indigo-600 p-0.5 text-white"><Check size={11} /></span>}
                  </button>
                )
              })}
            </div>
            <div className="border-t border-gray-100 px-4 py-3 text-right">
              <button type="button" onClick={() => setPickerOpen(false)} className="rounded-xl bg-[#151515] px-4 py-2 text-[11px] font-bold text-white">Listo</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
