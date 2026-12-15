export function countTemplatePlaceholders(body: string): number {
  const nums = Array.from(String(body || '').matchAll(/\{\{\s*(\d+)\s*\}\}/g)).map(m => Number(m[1]))
  return nums.length ? Math.max(...nums) : 0
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function extractTemplateParams(body: string, rendered: string): string[] | null {
  const total = countTemplatePlaceholders(body)
  if (total === 0) return []
  const parts = String(body).trim().split(/(\{\{\s*\d+\s*\}\})/)
  const groupOf = new Map<number, number>()
  let groupCount = 0
  let pattern = '^'
  for (const part of parts) {
    const ph = part.match(/^\{\{\s*(\d+)\s*\}\}$/)
    if (!ph) { pattern += escapeRegex(part); continue }
    const n = Number(ph[1])
    if (groupOf.has(n)) { pattern += `\\${groupOf.get(n)}`; continue }
    groupCount += 1
    groupOf.set(n, groupCount)
    pattern += '([\\s\\S]*?)'
  }
  pattern += '$'
  let match: RegExpMatchArray | null = null
  try { match = String(rendered).trim().match(new RegExp(pattern)) } catch { return null }
  if (!match) return null
  const params: string[] = []
  for (let n = 1; n <= total; n++) {
    const g = groupOf.get(n)
    if (!g) return null
    const value = match[g]
    if (value === undefined || !value.trim()) return null
    params.push(value)
  }
  return params
}

export async function fetchTemplateBody(opts: { wabaId: string; token: string; name: string; language: string }): Promise<string | null> {
  try {
    const res = await fetch(
      `https://graph.facebook.com/v18.0/${opts.wabaId}/message_templates?name=${encodeURIComponent(opts.name)}&fields=name,language,components&access_token=${opts.token}`
    )
    const data = await res.json()
    const tpl = (data?.data || []).find((t: any) => t.name === opts.name && t.language === opts.language)
    const body = (tpl?.components || []).find((c: any) => c.type === 'BODY')?.text
    return typeof body === 'string' ? body : null
  } catch {
    return null
  }
}
