'use client'

import { useCallback, useEffect, useState } from 'react'

type Admin = { name?: string; phone?: string }
type GroupRow = { id: string; subject: string; created_at: string | null }

const input = 'min-h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-900'
const button = 'min-h-10 rounded-lg bg-indigo-600 px-3 text-[11px] font-bold text-white disabled:opacity-50'
const ghost = 'min-h-10 rounded-lg border border-gray-200 bg-white px-3 text-[11px] font-bold text-gray-700 disabled:opacity-50'

export default function WhatsAppGroupsPanel({ botId, admins }: { botId: string; admins: Admin[] }) {
  const [open, setOpen] = useState(false)
  const [groups, setGroups] = useState<GroupRow[]>([])
  const [template, setTemplate] = useState<{ name: string; language: string; params: string }>({ name: '', language: 'es', params: '' })
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState('')
  const [approval, setApproval] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<any>(null)
  const [invitePhones, setInvitePhones] = useState<string[]>([])
  const [extraPhone, setExtraPhone] = useState('')
  const [message, setMessage] = useState('')

  const team = admins.filter(a => String(a?.phone || '').replace(/\D/g, '').length >= 10)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const res = await fetch(`/api/whatsapp/groups?botId=${encodeURIComponent(botId)}`, { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'No se pudieron cargar los grupos.')
      setGroups(data.groups || [])
      if (data.inviteTemplate?.name) setTemplate({ name: data.inviteTemplate.name, language: data.inviteTemplate.language || 'es', params: (data.inviteTemplate.params || []).join(' | ') })
    } catch (e: any) { setError(e.message) } finally { setLoading(false) }
  }, [botId])

  const loadDetail = useCallback(async (groupId: string) => {
    setDetail(null); setError('')
    try {
      const res = await fetch(`/api/whatsapp/groups?botId=${encodeURIComponent(botId)}&groupId=${encodeURIComponent(groupId)}`, { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'No se pudo cargar el grupo.')
      setDetail(data)
    } catch (e: any) { setError(e.message) }
  }, [botId])

  useEffect(() => { if (open) load() }, [open, load])
  useEffect(() => { if (selected) loadDetail(selected) }, [selected, loadDetail])

  const act = async (payload: Record<string, unknown>, okText: string) => {
    setBusy(true); setError(''); setNotice('')
    try {
      const res = await fetch('/api/whatsapp/groups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ botId, ...payload }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Meta rechazó la operación.')
      if (Array.isArray(data.results)) {
        const failed = data.results.filter((r: any) => !r.ok)
        setNotice(`${data.results.length - failed.length} invitación(es) enviada(s).`)
        if (failed.length) setError(failed.map((r: any) => `${r.phone}: ${r.error}`).join(' · '))
      } else setNotice(okText)
      return data
    } catch (e: any) { setError(e.message); return null } finally { setBusy(false) }
  }

  const current = groups.find(g => g.id === selected)
  const participants: any[] = Array.isArray(detail?.info?.participants?.data) ? detail.info.participants.data : Array.isArray(detail?.info?.participants) ? detail.info.participants : []

  return (
    <div className="mt-3 rounded-xl border border-gray-150 bg-gray-50 p-3 text-[11px] text-gray-800">
      <button type="button" onClick={() => setOpen(v => !v)} className="flex w-full items-center justify-between font-bold">
        <span>👥 Grupos de WhatsApp</span>
        <span className="text-gray-400">{open ? 'Ocultar' : 'Abrir'}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-4">
          <p className="text-[10px] leading-4 text-gray-500">
            Meta solo permite grupos en números con cuenta oficial (no en Coexistencia), de máximo 8 personas. El bot no puede agregar
            a nadie: se le manda la liga de invitación y la persona entra. El bot no contesta solo en los grupos; lo que escriban
            aparece en el Inbox como conversación del grupo.
          </p>

          <div className="space-y-2 rounded-lg border border-gray-200 bg-white p-3">
            <p className="font-bold">Crear grupo</p>
            <input className={input} maxLength={128} placeholder="Nombre del grupo (ej. Choferes fin de semana)" value={subject} onChange={e => setSubject(e.target.value)} />
            <textarea className={`${input} min-h-16 py-2`} maxLength={2048} placeholder="Descripción (opcional)" value={description} onChange={e => setDescription(e.target.value)} />
            <label className="flex items-center gap-2"><input type="checkbox" checked={approval} onChange={e => setApproval(e.target.checked)} /> Aprobar a quién entra (si no, entra quien tenga la liga)</label>
            <button type="button" className={button} disabled={busy || !subject.trim()} onClick={async () => {
              const r = await act({ action: 'create', subject, description, approvalRequired: approval }, 'Grupo creado. Aparece en la lista en unos segundos.')
              if (r) { setSubject(''); setDescription(''); setTimeout(load, 3000) }
            }}>Crear grupo</button>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-bold">Grupos del número</p>
              <button type="button" className={ghost} disabled={loading} onClick={load}>{loading ? 'Cargando…' : 'Actualizar'}</button>
            </div>
            {groups.length === 0 && !loading && <p className="text-gray-500">Todavía no hay grupos.</p>}
            <div className="flex flex-wrap gap-2">
              {groups.map(g => (
                <button key={g.id} type="button" onClick={() => setSelected(g.id === selected ? null : g.id)}
                  className={`rounded-lg border px-3 py-2 font-bold ${g.id === selected ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-gray-200 bg-white'}`}>
                  {g.subject || 'Sin nombre'}
                </button>
              ))}
            </div>
          </div>

          {selected && current && (
            <div className="space-y-3 rounded-lg border border-indigo-200 bg-white p-3">
              <p className="font-bold">{current.subject}</p>
              {!detail ? <p className="text-gray-400">Cargando…</p> : (
                <>
                  <p>Participantes: {detail.info?.total_participant_count ?? participants.length}/8{detail.info?.suspended ? ' · ⚠️ grupo suspendido por Meta' : ''}</p>
                  {participants.length > 0 && (
                    <ul className="space-y-1">
                      {participants.map((p: any, i: number) => (
                        <li key={p.wa_id || p.user_id || i} className="flex items-center justify-between gap-2">
                          <span>{p.username || p.name || (p.wa_id ? `+${p.wa_id}` : p.user_id)}</span>
                          {p.wa_id && (
                            <button type="button" className="text-red-600 underline" disabled={busy} onClick={async () => {
                              if (!confirm('¿Sacar a esta persona del grupo? Ya no podrá volver a entrar con la liga.')) return
                              if (await act({ action: 'remove', groupId: selected, phones: [p.wa_id] }, 'Participante eliminado.')) loadDetail(selected)
                            }}>Sacar</button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="space-y-1">
                    <p className="font-bold">Liga de invitación</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="break-all text-indigo-700">{detail.inviteLink || '—'}</span>
                      {detail.inviteLink && <button type="button" className={ghost} onClick={() => { navigator.clipboard?.writeText(detail.inviteLink); setNotice('Liga copiada.') }}>Copiar</button>}
                      <button type="button" className={ghost} disabled={busy} onClick={async () => {
                        if (!confirm('¿Cambiar la liga? La anterior deja de funcionar.')) return
                        if (await act({ action: 'reset_link', groupId: selected }, 'Liga nueva generada.')) loadDetail(selected)
                      }}>Cambiar liga</button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="font-bold">Invitar</p>
                    <div className="flex flex-wrap gap-2">
                      {team.map(a => {
                        const ph = String(a.phone).replace(/\D/g, '')
                        const on = invitePhones.includes(ph)
                        return (
                          <button key={ph} type="button" onClick={() => setInvitePhones(on ? invitePhones.filter(x => x !== ph) : [...invitePhones, ph])}
                            className={`rounded-full border px-3 py-1 font-bold ${on ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-gray-200'}`}>
                            {on ? '✓ ' : ''}{a.name || ph}
                          </button>
                        )
                      })}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <input className={`${input} sm:w-56`} inputMode="tel" placeholder="Otro número (ej. 5215512345678)" value={extraPhone} onChange={e => setExtraPhone(e.target.value)} />
                      <button type="button" className={button} disabled={busy || (invitePhones.length === 0 && extraPhone.replace(/\D/g, '').length < 10)} onClick={async () => {
                        const phones = [...invitePhones, ...(extraPhone.replace(/\D/g, '').length >= 10 ? [extraPhone] : [])]
                        if (await act({ action: 'invite', groupId: selected, phones, subject: current.subject }, 'Invitaciones enviadas.')) { setInvitePhones([]); setExtraPhone('') }
                      }}>Mandar invitación</button>
                    </div>
                    <p className="text-[10px] text-gray-500">Si la persona escribió en las últimas 24 h se le manda la liga como mensaje; si no, se usa la plantilla de invitación de abajo.</p>
                  </div>

                  {Array.isArray(detail.joinRequests) && detail.joinRequests.length > 0 && (
                    <div className="space-y-1">
                      <p className="font-bold">Quieren entrar</p>
                      {detail.joinRequests.map((jr: any) => (
                        <div key={jr.join_request_id} className="flex items-center justify-between gap-2">
                          <span>{jr.username || (jr.wa_id ? `+${jr.wa_id}` : jr.user_id)}</span>
                          <span className="flex gap-2">
                            <button type="button" className="font-bold text-emerald-700 underline" disabled={busy} onClick={async () => { if (await act({ action: 'approve', groupId: selected, joinRequestIds: [jr.join_request_id] }, 'Aprobado.')) loadDetail(selected) }}>Aprobar</button>
                            <button type="button" className="font-bold text-red-600 underline" disabled={busy} onClick={async () => { if (await act({ action: 'reject', groupId: selected, joinRequestIds: [jr.join_request_id] }, 'Rechazado.')) loadDetail(selected) }}>Rechazar</button>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2">
                    <p className="font-bold">Escribir en el grupo</p>
                    <textarea className={`${input} min-h-16 py-2`} placeholder="Mensaje para todo el grupo" value={message} onChange={e => setMessage(e.target.value)} />
                    <button type="button" className={button} disabled={busy || !message.trim()} onClick={async () => {
                      if (await act({ action: 'send', groupId: selected, text: message }, 'Mensaje enviado al grupo.')) setMessage('')
                    }}>Enviar al grupo</button>
                  </div>

                  <button type="button" className="font-bold text-red-600 underline" disabled={busy} onClick={async () => {
                    if (!confirm(`¿Eliminar el grupo "${current.subject}"? Se saca a todos los participantes.`)) return
                    if (await act({ action: 'delete', groupId: selected }, 'Grupo eliminado.')) { setSelected(null); setTimeout(load, 2000) }
                  }}>Eliminar grupo</button>
                </>
              )}
            </div>
          )}

          <div className="space-y-2 rounded-lg border border-gray-200 bg-white p-3">
            <p className="font-bold">Plantilla de invitación (para quien no ha escrito en 24 h)</p>
            <p className="text-[10px] text-gray-500">En WhatsApp Manager → Plantillas → Biblioteca, busca "Group invite" (categoría utilidad), créala sin cambiarla y escribe aquí su nombre e idioma cuando Meta la apruebe. Si la plantilla pide textos antes de la liga ({'{{1}}'}, {'{{2}}'}…), escríbelos separados por | ({'{grupo}'} = nombre del grupo).</p>
            <div className="flex flex-wrap gap-2">
              <input className={`${input} sm:w-56`} placeholder="Nombre de la plantilla" value={template.name} onChange={e => setTemplate({ ...template, name: e.target.value })} />
              <input className={`${input} sm:w-24`} placeholder="es" value={template.language} onChange={e => setTemplate({ ...template, language: e.target.value })} />
              <input className={`${input} sm:w-72`} placeholder="Textos antes de la liga: {grupo} | Mi Empresa" value={template.params} onChange={e => setTemplate({ ...template, params: e.target.value })} />
              <button type="button" className={ghost} disabled={busy} onClick={() => act({ action: 'save_template', name: template.name, language: template.language, params: template.params.split('|').map(x => x.trim()).filter(Boolean) }, 'Plantilla guardada.')}>Guardar</button>
            </div>
          </div>

          {notice && <p className="font-bold text-emerald-700">{notice}</p>}
          {error && <p className="font-bold text-red-600">{error}</p>}
        </div>
      )}
    </div>
  )
}
