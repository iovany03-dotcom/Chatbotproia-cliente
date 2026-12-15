const PROMISE_REGEXES: RegExp[] = [
  /\b(un|unos) (momento|momentito|minuto|minutito|segundito|segundo|ratito|rato|tantito)s?\b/,
  /\bdame (un|unos) (momento|momentito|minuto|minutito|rato|segundo)s?\b/,
  /\b(ahorita|ahora mismo|en seguida|enseguida|al rato|mas tarde|en un rato|manana|mañana)\b.*\b(te|le|les|lo|la|los|las|me)\b/,
  /\b(te|le|les) (lo |la |los |las )?(mando|mandamos|envio|enviamos|paso|pasamos|cotizo|cotizamos|confirmo|confirmamos|aviso|avisamos|comparto|compartimos|marco|llamo|escribo|hablo|doy|damos|busco|consigo|checo|reviso|valido|verifico|consulto)\b/,
  /\b(lo|la|los|las) (reviso|checo|valido|verifico|consulto|confirmo|busco|mando|envio|paso|cotizo)\b/,
  /\b(voy a|vamos a) (revisar|checar|validar|verificar|consultar|cotizar|mandar|enviar|buscar|confirmar|preguntar|pasar)\b/,
  /\bdejame (revisar|checar|ver|validar|verificar|consultar|buscar|confirmar|preguntar)\b/,
  /\bpermiteme\b/,
  /\bespera(me)?( un| unos)? (momento|momentito|minuto|minutito|tantito|segundo)?s?\b.*\b(te|le)\b/
]

const MAX_PROMISE_LENGTH = 220

function normalize(text: string): string {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()
}

export function isPromiseMessage(text: string, hasAttachments = false): boolean {
  if (hasAttachments) return false
  const raw = String(text || '').trim()
  if (!raw || raw.startsWith('{')) return false
  if (raw.length > MAX_PROMISE_LENGTH) return false
  const t = normalize(raw)
  return PROMISE_REGEXES.some(re => re.test(t))
}
