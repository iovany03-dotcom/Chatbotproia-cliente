export function zonedTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
  const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0))
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  })
  const parts = fmt.formatToParts(utcGuess).reduce((acc: Record<string, string>, p) => {
    if (p.type !== 'literal') acc[p.type] = p.value
    return acc
  }, {})
  const asIfUtc = Date.UTC(
    parseInt(parts.year, 10),
    parseInt(parts.month, 10) - 1,
    parseInt(parts.day, 10),
    parts.hour === '24' ? 0 : parseInt(parts.hour, 10),
    parseInt(parts.minute, 10),
    parseInt(parts.second, 10)
  )
  const diff = utcGuess.getTime() - asIfUtc
  return new Date(utcGuess.getTime() + diff)
}

export function zonedWeekdayKey(date: Date, timeZone: string): string {
  const keys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(date).toLowerCase()
  const map: Record<string, string> = { sun: 'sun', mon: 'mon', tue: 'tue', wed: 'wed', thu: 'thu', fri: 'fri', sat: 'sat' }
  return map[weekday.slice(0, 3)] || keys[date.getUTCDay()]
}

export function zonedToday(timeZone: string): { year: number, month: number, day: number } {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const parts = fmt.formatToParts(new Date()).reduce((acc: Record<string, string>, p) => {
    if (p.type !== 'literal') acc[p.type] = p.value
    return acc
  }, {})
  return { year: parseInt(parts.year, 10), month: parseInt(parts.month, 10), day: parseInt(parts.day, 10) }
}

export function zonedMinutesOfDay(date: Date, timeZone: string): number {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone, hour12: false, hour: '2-digit', minute: '2-digit' })
  const parts = fmt.formatToParts(date).reduce((acc: Record<string, string>, p) => {
    if (p.type !== 'literal') acc[p.type] = p.value
    return acc
  }, {})
  const hour = parts.hour === '24' ? 0 : parseInt(parts.hour, 10)
  return hour * 60 + parseInt(parts.minute, 10)
}

export type CallShift = { start: string; end: string }
export type CallSchedule = Partial<Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', CallShift>>

export function isAdminOnShift(callSchedule: CallSchedule | null | undefined, timeZone: string, now: Date = new Date()): boolean {
  if (!callSchedule || Object.keys(callSchedule).length === 0) return true
  const dayKey = zonedWeekdayKey(now, timeZone) as keyof CallSchedule
  const shift = callSchedule[dayKey]
  if (!shift?.start || !shift?.end) return false
  const [startH, startM] = shift.start.split(':').map(Number)
  const [endH, endM] = shift.end.split(':').map(Number)
  if ([startH, startM, endH, endM].some(n => Number.isNaN(n))) return false
  const nowMinutes = zonedMinutesOfDay(now, timeZone)
  return nowMinutes >= (startH * 60 + startM) && nowMinutes < (endH * 60 + endM)
}

export function parseIanaTimeZone(raw: string | null | undefined, fallback = 'America/Mexico_City'): string {
  const match = String(raw || '').match(/^[A-Za-z_]+\/[A-Za-z_]+/)
  return match ? match[0] : fallback
}

export function formatNowForAIPrompt(timeZone: string = 'America/Mexico_City'): string {
  const now = new Date()
  const fmt = new Intl.DateTimeFormat('es-MX', {
    timeZone,
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true
  })
  return `${fmt.format(now)} (zona horaria ${timeZone})`
}
