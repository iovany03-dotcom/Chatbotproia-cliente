const isRecipientKey = (key: string) => /recipients$/i.test(key)

function renameIn(value: any, oldName: string, newName: string | null, underRecipientKey: boolean): any {
  if (Array.isArray(value)) {
    if (underRecipientKey && value.every(v => typeof v === 'string')) {
      if (newName === null) return value.filter((v: string) => v.trim() !== oldName)
      const mapped = value.map((v: string) => (v.trim() === oldName ? newName : v))

      return mapped.filter((v: string, i: number) => mapped.indexOf(v) === i)
    }
    return value.map(v => renameIn(v, oldName, newName, false))
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {}
    for (const [k, v] of Object.entries(value)) out[k] = renameIn(v, oldName, newName, isRecipientKey(k))
    return out
  }
  return value
}

export function renameAdminInSettings(settings: Record<string, any> | undefined, oldName: string, newName: string): Record<string, any> {
  const from = String(oldName || '').trim()
  const to = String(newName || '').trim()
  if (!settings || !from || !to || from === to) return {}
  const patch: Record<string, any> = {}
  for (const [key, value] of Object.entries(settings)) {
    if (key === 'admins') continue
    const next = renameIn(value, from, to, isRecipientKey(key))
    if (JSON.stringify(next) !== JSON.stringify(value)) patch[key] = next
  }
  return patch
}

export function removeAdminFromSettings(settings: Record<string, any> | undefined, name: string): Record<string, any> {
  const from = String(name || '').trim()
  if (!settings || !from) return {}
  const patch: Record<string, any> = {}
  for (const [key, value] of Object.entries(settings)) {
    if (key === 'admins') continue
    const next = renameIn(value, from, null, isRecipientKey(key))
    if (JSON.stringify(next) !== JSON.stringify(value)) patch[key] = next
  }
  return patch
}

export function existingAdminNames(settings: Record<string, any> | undefined, names: string[]): string[] {
  const current = new Set((Array.isArray(settings?.admins) ? settings!.admins : []).map((a: any) => String(a?.name || '').trim()))
  return names.map(n => String(n || '').trim()).filter(n => n && current.has(n))
}
