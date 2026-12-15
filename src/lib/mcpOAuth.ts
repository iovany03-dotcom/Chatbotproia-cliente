import crypto from 'crypto'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { isSuperAdminEmail } from '@/lib/authConfig'
import { findAdminForUser } from '@/lib/adminPermissions'

const ACCESS_TOKEN_TTL_SECONDS = 60 * 60
const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30
const CODE_TTL_SECONDS = 60 * 10
export const OAUTH_SCOPE = 'mcp'

function secret(): string {
  const base = process.env.MCP_OAUTH_SECRET || process.env.INTERNAL_API_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  if (!base) throw new Error('No hay un secreto de servidor configurado para firmar tokens OAuth.')
  return `mcp-oauth-v1|${base}`
}

const b64url = (buf: Buffer | string) => Buffer.from(buf).toString('base64url')

function hmac(data: string): string {
  return crypto.createHmac('sha256', secret()).update(data).digest('base64url')
}

export function signValue(payload: Record<string, any>): string {
  const body = b64url(JSON.stringify(payload))
  return `${body}.${hmac(body)}`
}

export function verifyValue<T = any>(value: string | null | undefined, type: string): (T & { t: string; exp?: number }) | null {
  if (!value || typeof value !== 'string') return null
  const [body, sig] = value.split('.')
  if (!body || !sig) return null
  const expected = hmac(body)
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8'))
    if (payload?.t !== type) return null
    if (typeof payload.exp === 'number' && payload.exp < Math.floor(Date.now() / 1000)) return null
    return payload
  } catch {
    return null
  }
}

const now = () => Math.floor(Date.now() / 1000)

export function tokenFingerprint(chatbotToken: string): string {
  return crypto.createHash('sha256').update(`fp|${chatbotToken}`).digest('hex').slice(0, 16)
}

export function requestOrigin(request: Request): string {
  const url = new URL(request.url)
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || url.host
  const proto = request.headers.get('x-forwarded-proto') || url.protocol.replace(':', '') || 'https'
  return `${proto}://${host}`
}

export type McpProfile = '' | 'auditoria'
export const AUDIT_MCP_PATH = '/api/mcp/auditoria'
export function profileFromResource(resource: string | null | undefined, scope?: string | null): McpProfile {
  const r = String(resource || '')
  if (/\/api\/mcp\/auditoria\/?$/.test(r.split('?')[0])) return 'auditoria'
  if (String(scope || '').split(/\s+/).includes('auditoria')) return 'auditoria'
  return ''
}

export function protectedResourceMetadata(origin: string, profile: McpProfile = '') {
  return {
    resource: `${origin}${profile === 'auditoria' ? AUDIT_MCP_PATH : '/api/mcp'}`,
    authorization_servers: [origin],
    scopes_supported: profile === 'auditoria' ? [OAUTH_SCOPE, 'auditoria'] : [OAUTH_SCOPE],
    bearer_methods_supported: ['header'],
    resource_name: profile === 'auditoria' ? 'ChatbotProIA — Auditoría de cotizaciones' : 'ChatbotProIA'
  }
}

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/api/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [OAUTH_SCOPE, 'auditoria']
  }
}

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, MCP-Protocol-Version'
}

export function isAllowedRedirectUri(uri: string): boolean {
  try {
    const u = new URL(uri)
    if (u.protocol === 'https:') return true
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true
    return false
  } catch {
    return false
  }
}

export function issueClientId(redirectUris: string[], clientName: string): string {
  return signValue({ t: 'cid', ru: redirectUris, n: clientName.slice(0, 80) })
}

export function readClientId(clientId: string | null | undefined) {
  return verifyValue<{ ru: string[]; n: string }>(clientId, 'cid')
}

const pfClaim = (pf?: McpProfile) => (pf ? { pf } : {})

export function issueAuthCode(opts: { botId: string; fp: string; clientId: string; redirectUri: string; codeChallenge: string; profile?: McpProfile }): string {
  return signValue({ t: 'code', b: opts.botId, fp: opts.fp, c: opts.clientId, ru: opts.redirectUri, cc: opts.codeChallenge, ...pfClaim(opts.profile), exp: now() + CODE_TTL_SECONDS })
}

export function issueUserAuthCode(opts: { userId: string; email: string | null; botIds: string[]; clientId: string; redirectUri: string; codeChallenge: string; profile?: McpProfile }): string {
  return signValue({ t: 'code', m: 'user', u: opts.userId, e: opts.email || '', bs: opts.botIds, c: opts.clientId, ru: opts.redirectUri, cc: opts.codeChallenge, ...pfClaim(opts.profile), exp: now() + CODE_TTL_SECONDS })
}

export function issueCsrf(userId: string, clientId: string, redirectUri: string): string {
  return signValue({ t: 'csrf', u: userId, c: clientId, ru: redirectUri, exp: now() + 60 * 15 })
}
export function checkCsrf(value: string | null, userId: string, clientId: string, redirectUri: string): boolean {
  const p = verifyValue<{ u: string; c: string; ru: string }>(value, 'csrf')
  return !!p && p.u === userId && p.c === clientId && p.ru === redirectUri
}

export function pkceMatches(codeVerifier: string, codeChallenge: string): boolean {
  const computed = crypto.createHash('sha256').update(codeVerifier).digest('base64url')
  const a = Buffer.from(computed)
  const b = Buffer.from(codeChallenge)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

export function issueTokens(botId: string, fp: string, profile?: McpProfile) {
  const accessToken = signValue({ t: 'at', b: botId, fp, ...pfClaim(profile), exp: now() + ACCESS_TOKEN_TTL_SECONDS })
  const refreshToken = signValue({ t: 'rt', b: botId, fp, ...pfClaim(profile), exp: now() + REFRESH_TOKEN_TTL_SECONDS })
  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    refresh_token: refreshToken,
    scope: profile === 'auditoria' ? `${OAUTH_SCOPE} auditoria` : OAUTH_SCOPE
  }
}

export function issueUserTokens(userId: string, email: string, botIds: string[], profile?: McpProfile) {
  const accessToken = signValue({ t: 'at', m: 'user', u: userId, e: email, bs: botIds, ...pfClaim(profile), exp: now() + ACCESS_TOKEN_TTL_SECONDS })
  const refreshToken = signValue({ t: 'rt', m: 'user', u: userId, e: email, bs: botIds, ...pfClaim(profile), exp: now() + REFRESH_TOKEN_TTL_SECONDS })
  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    refresh_token: refreshToken,
    scope: profile === 'auditoria' ? `${OAUTH_SCOPE} auditoria` : OAUTH_SCOPE
  }
}

export type McpBotRef = { id: string; name: string }

export async function listBotsForUser(email: string | null): Promise<(McpBotRef & { member: boolean })[]> {
  const { data } = await supabaseAdmin.from('bots').select('id, name, admins:settings->admins')
  const superAdmin = isSuperAdminEmail(email)
  const out: (McpBotRef & { member: boolean })[] = []
  for (const b of (data || []) as any[]) {
    const member = !!findAdminForUser({ admins: b.admins }, { email })
    if (member || superAdmin) out.push({ id: b.id, name: b.name || 'Sin nombre', member })
  }
  return out.sort((a, b) => Number(b.member) - Number(a.member) || a.name.localeCompare(b.name))
}

export async function loadBotsForUser(email: string | null, botIds: string[]): Promise<McpBotRef[]> {
  if (!botIds?.length) return []
  const allowed = new Set((await listBotsForUser(email)).map(b => b.id))
  const { data } = await supabaseAdmin.from('bots').select('id, name').in('id', botIds)
  return ((data || []) as McpBotRef[]).filter(b => allowed.has(b.id))
}

export async function loadFullBot(botId: string): Promise<{ id: string; name: string; settings: any } | null> {
  const { data } = await supabaseAdmin.from('bots').select('id, name, settings').eq('id', botId).maybeSingle()
  return data || null
}

export async function loadBotForFingerprint(botId: string, fp: string): Promise<{ id: string; name: string; settings: any } | null> {
  const { data } = await supabaseAdmin.from('bots').select('id, name, settings').eq('id', botId).maybeSingle()
  const current = String(data?.settings?.chatbotToken || '')
  if (!data || !current || tokenFingerprint(current) !== fp) return null
  return data
}

export async function resolveBotsByAccessToken(token: string | null): Promise<McpBotRef[] | null> {
  return (await resolveAccessToken(token))?.bots || null
}

export async function resolveAccessToken(token: string | null): Promise<{ bots: McpBotRef[]; profile: McpProfile } | null> {
  const payload = verifyValue<{ m?: string; b?: string; fp?: string; e?: string; bs?: string[]; pf?: string }>(token, 'at')
  if (!payload) return null
  const profile: McpProfile = payload.pf === 'auditoria' ? 'auditoria' : ''
  if (payload.m === 'user') {
    const bots = await loadBotsForUser(payload.e || null, Array.isArray(payload.bs) ? payload.bs : [])
    return bots.length > 0 ? { bots, profile } : null
  }
  const bot = await loadBotForFingerprint(String(payload.b), String(payload.fp))
  return bot ? { bots: [{ id: bot.id, name: bot.name }], profile } : null
}
