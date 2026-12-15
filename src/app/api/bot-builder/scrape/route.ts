import { NextResponse } from 'next/server'
import { lookup } from 'dns/promises'
import { isIP } from 'net'
import { requireSignedIn } from '@/lib/internalAuth'

export const dynamic = 'force-dynamic'

function isPrivateOrReservedIp(ip: string): boolean {
  if (ip.includes(':')) {
    const lower = ip.toLowerCase()
    if (lower === '::1') return true
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true
    if (lower.startsWith('::ffff:')) return isPrivateOrReservedIp(lower.slice(7))
    return false
  }
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some(n => Number.isNaN(n))) return false
  const [a, b] = parts
  if (a === 10) return true
  if (a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 0) return true
  return false
}

async function assertPublicHostname(hostname: string): Promise<void> {
  const lower = hostname.toLowerCase()
  if (lower === 'localhost' || lower.endsWith('.localhost') || lower.endsWith('.local')) {
    throw new Error('No se permite acceder a hosts internos.')
  }
  if (isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) throw new Error('No se permite acceder a direcciones IP internas.')
    return
  }
  const resolved = await lookup(hostname, { all: true })
  for (const { address } of resolved) {
    if (isPrivateOrReservedIp(address)) throw new Error('No se permite acceder a direcciones IP internas.')
  }
}

export async function POST(req: Request) {
  try {
    const authError = await requireSignedIn()
    if (authError) return authError

    const { url } = await req.json()
    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'URL inválida.' }, { status: 400 })
    }

    const candidates = buildUrlCandidates(url)
    if (candidates.length === 0) {
      return NextResponse.json({ error: 'URL inválida.' }, { status: 400 })
    }

    let res: Response | null = null
    let resolvedUrl = ''
    let lastStatus: number | null = null

    for (const candidate of candidates) {
      try {
        await assertPublicHostname(new URL(candidate).hostname)
        const attempt = await fetch(candidate, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml',
            'Accept-Language': 'es-MX,es;q=0.9,en;q=0.7'
          },
          redirect: 'follow',
          signal: AbortSignal.timeout(15000)
        })

        if (attempt.ok) {
          res = attempt
          resolvedUrl = candidate
          break
        }

        lastStatus = attempt.status
        await attempt.body?.cancel()
      } catch {
        // Continue with the next equivalent URL variant.
      }
    }

    if (!res) {
      const detail = lastStatus ? ` (status ${lastStatus})` : ''
      return NextResponse.json({
        error: `No se pudo conectar con ese sitio web${detail}. Verifica que la dirección sea pública y esté disponible.`
      }, { status: 502 })
    }

    const contentType = res.headers.get('content-type') || ''
    if (!contentType.includes('text/html')) {
      return NextResponse.json({ error: 'Esa URL no parece ser una página web (HTML).' }, { status: 400 })
    }

    const html = await res.text()
    const text = extractTextFromHtml(html)
    if (!text) {
      return NextResponse.json({ error: 'No se encontró texto legible en esa página.' }, { status: 422 })
    }

    return NextResponse.json({ text: text.slice(0, 15000), resolvedUrl })
  } catch (e) {
    console.error('BOT_BUILDER_SCRAPE: Exception:', e)
    return NextResponse.json({ error: 'No se pudo extraer información de ese sitio.' }, { status: 500 })
  }
}

function buildUrlCandidates(input: string): string[] {
  let parsed: URL
  try {
    const normalized = /^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`
    parsed = new URL(normalized)
  } catch {
    return []
  }

  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) return []

  const candidates: string[] = []
  const add = (candidate: URL) => {
    const value = candidate.toString()
    if (!candidates.includes(value)) candidates.push(value)
  }

  add(new URL(parsed))

  if (parsed.hostname.toLowerCase().startsWith('www.')) {
    const withoutWww = new URL(parsed)
    withoutWww.hostname = withoutWww.hostname.slice(4)
    add(withoutWww)
  }

  const alternateProtocol = parsed.protocol === 'https:' ? 'http:' : 'https:'
  const alternate = new URL(parsed)
  alternate.protocol = alternateProtocol
  add(alternate)

  if (alternate.hostname.toLowerCase().startsWith('www.')) {
    const alternateWithoutWww = new URL(alternate)
    alternateWithoutWww.hostname = alternateWithoutWww.hostname.slice(4)
    add(alternateWithoutWww)
  }

  return candidates
}

function extractTextFromHtml(html: string): string {
  let cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
  return cleaned.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
}
