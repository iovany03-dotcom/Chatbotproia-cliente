import { NextResponse } from 'next/server'
import { readClientId, issueAuthCode, issueUserAuthCode, issueCsrf, checkCsrf, listBotsForUser, requestOrigin, tokenFingerprint, profileFromResource, type McpProfile } from '@/lib/mcpOAuth'
import { resolveMcpBotByToken } from '@/lib/mcpServer'
import { getSignedInUser } from '@/lib/serverAuth'

export const dynamic = 'force-dynamic'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

function page(body: string, status = 200) {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Conectar ChatbotProIA</title>
<style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f6f6f3;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px;color:#292925}
.card{background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:18px;padding:28px;max-width:460px;width:100%;box-shadow:0 1px 3px rgba(0,0,0,.05)}
h1{font-size:18px;margin:0 0 8px}p{font-size:13.5px;line-height:1.5;color:#55544e;margin:0 0 14px}
label.f{font-size:12px;font-weight:700;display:block;margin:14px 0 6px}
input[type=password]{width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid rgba(0,0,0,.15);border-radius:10px;font-size:14px}
.biz{display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid rgba(0,0,0,.1);border-radius:10px;margin-bottom:8px;font-size:14px;cursor:pointer}
.biz input{width:17px;height:17px}.grp{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#8d8c84;margin:14px 0 6px}
button{margin-top:16px;width:100%;padding:12px;border:0;border-radius:10px;background:#292925;color:#fff;font-weight:700;font-size:14px;cursor:pointer}
.err{background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;border-radius:10px;padding:10px 12px;font-size:13px;margin-bottom:12px}
small{display:block;color:#8d8c84;font-size:12px;margin-top:10px}a{color:#55544e}</style></head><body><div class="card">${body}</div></body></html>`
  return new NextResponse(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' } })
}

type AuthParams = { clientId: string; redirectUri: string; codeChallenge: string; state: string; clientName: string; resource: string; scope: string; profile: McpProfile }

function readParams(get: (k: string) => string | null): { p?: AuthParams; error?: string } {
  const client = readClientId(get('client_id'))
  const redirectUri = get('redirect_uri') || ''
  if (!client) return { error: 'El cliente no está registrado o su registro no es válido.' }
  if (!client.ru.includes(redirectUri)) return { error: 'La dirección de regreso (redirect_uri) no coincide con la registrada.' }
  if (get('response_type') !== 'code') return { error: 'Solo se soporta response_type=code.' }
  const codeChallenge = get('code_challenge') || ''
  if (!codeChallenge || (get('code_challenge_method') || 'S256') !== 'S256') return { error: 'Se requiere PKCE (code_challenge con método S256).' }

  const resource = get('resource') || ''
  const scope = get('scope') || ''
  return { p: { clientId: get('client_id') as string, redirectUri, codeChallenge, state: get('state') || '', clientName: client.n || 'Un cliente MCP', resource, scope, profile: profileFromResource(resource, scope) } }
}

const hidden = (p: AuthParams) =>
  `<input type="hidden" name="client_id" value="${esc(p.clientId)}"><input type="hidden" name="redirect_uri" value="${esc(p.redirectUri)}">` +
  `<input type="hidden" name="response_type" value="code"><input type="hidden" name="code_challenge" value="${esc(p.codeChallenge)}"><input type="hidden" name="code_challenge_method" value="S256"><input type="hidden" name="state" value="${esc(p.state)}">` +
  `<input type="hidden" name="resource" value="${esc(p.resource)}"><input type="hidden" name="scope" value="${esc(p.scope)}">`

const hostOf = (uri: string) => { try { return new URL(uri).host } catch { return uri } }

const AUDIT_SCOPE_TEXT = 'SOLO auditar cotizaciones: consultar conversaciones y cotizaciones, modificar borradores, guardar resultados y pedirle aprobaciones a tus asesores por WhatsApp. NO podrá mandarle nada a los clientes ni aprobar productos (eso solo lo hace un asesor).'

function tokenForm(p: AuthParams, error?: string) {
  return page(`<h1>Conectar ${esc(p.clientName)} con ChatbotProIA</h1>
<p><b>${esc(p.clientName)}</b> (${esc(hostOf(p.redirectUri))}) quiere conectarse a un negocio tuyo para ${p.profile === 'auditoria' ? AUDIT_SCOPE_TEXT : 'consultar conversaciones, contactos y estadísticas, y también responder a clientes y cambiar el prompt.'}</p>
${error ? `<div class="err">${esc(error)}</div>` : ''}
<form method="POST"><input type="hidden" name="mode" value="token">${hidden(p)}
<label class="f" for="token">Token del negocio</label>
<input id="token" name="token" type="password" autocomplete="off" required placeholder="Pega aquí el token">
<small>Lo encuentras en Ajustes → Integraciones → API. Esta opción conecta solo ESE negocio.</small>
<button type="submit">Autorizar</button></form>`, error ? 400 : 200)
}

async function businessForm(p: AuthParams, user: { id: string; email: string | null }, error?: string) {
  const bots = await listBotsForUser(user.email)
  const csrf = issueCsrf(user.id, p.clientId, p.redirectUri)
  const member = bots.filter(b => b.member)
  const others = bots.filter(b => !b.member)
  const row = (b: { id: string; name: string }, checked: boolean) =>
    `<label class="biz"><input type="checkbox" name="negocio" value="${esc(b.id)}"${checked ? ' checked' : ''}><span>${esc(b.name)}</span></label>`
  const back = new URL('http://x/api/oauth/authorize')
  back.searchParams.set('response_type', 'code'); back.searchParams.set('client_id', p.clientId); back.searchParams.set('redirect_uri', p.redirectUri)
  back.searchParams.set('code_challenge', p.codeChallenge); back.searchParams.set('code_challenge_method', 'S256'); back.searchParams.set('state', p.state); back.searchParams.set('mode', 'token')
  if (p.resource) back.searchParams.set('resource', p.resource)
  if (p.scope) back.searchParams.set('scope', p.scope)
  return page(`<h1>Conectar ${esc(p.clientName)} con ChatbotProIA</h1>
<p><b>${esc(p.clientName)}</b> (${esc(hostOf(p.redirectUri))}) quiere conectarse como <b>${esc(user.email || 'tu cuenta')}</b> a los negocios que elijas: podrá ${p.profile === 'auditoria' ? AUDIT_SCOPE_TEXT : 'consultar conversaciones, contactos y estadísticas, responder a clientes y cambiar el prompt.'}</p>
${error ? `<div class="err">${esc(error)}</div>` : ''}
${bots.length === 0 ? '<div class="err">Tu cuenta no administra ningún negocio.</div>' : `<form method="POST"><input type="hidden" name="mode" value="session"><input type="hidden" name="csrf" value="${esc(csrf)}">${hidden(p)}
<div class="grp">Tus negocios</div>${member.map(b => row(b, true)).join('')}
${others.length ? `<div class="grp">Otros negocios (acceso de super administrador)</div>${others.map(b => row(b, false)).join('')}` : ''}
<button type="submit">Autorizar los negocios marcados</button></form>`}
<small>Conectas con la sesión de ${esc(user.email || 'tu cuenta')}, sin pegar ningún token. ¿Prefieres usar el token de un solo negocio? <a href="${esc(back.pathname + back.search)}">Usar token</a></small>`, error ? 400 : 200)
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const sp = url.searchParams
  const parsed = readParams(k => sp.get(k))
  if (!parsed.p) return page(`<h1>No se pudo continuar</h1><div class="err">${esc(parsed.error || 'Solicitud inválida.')}</div><p>Vuelve a intentar la conexión desde ChatGPT.</p>`, 400)
  if (sp.get('mode') === 'token') return tokenForm(parsed.p)

  const user = await getSignedInUser()
  if (!user) {

    const login = new URL('/auth', requestOrigin(request))
    login.searchParams.set('next', `${url.pathname}${url.search}`)
    return NextResponse.redirect(login.toString(), 302)
  }
  return businessForm(parsed.p, user)
}

export async function POST(request: Request) {
  const data = await request.formData()
  const get = (k: string) => { const v = data.get(k); return typeof v === 'string' ? v : null }
  const parsed = readParams(get)
  if (!parsed.p) return page(`<h1>No se pudo continuar</h1><div class="err">${esc(parsed.error || 'Solicitud inválida.')}</div>`, 400)
  const p = parsed.p
  const target = new URL(p.redirectUri)
  const finish = (code: string) => {
    target.searchParams.set('code', code)
    if (p.state) target.searchParams.set('state', p.state)
    return NextResponse.redirect(target.toString(), 303)
  }

  if (get('mode') === 'token') {
    const token = (get('token') || '').trim()
    const bot = await resolveMcpBotByToken(token)
    if (!bot) return tokenForm(p, 'Ese token no es válido. Cópialo de nuevo desde Ajustes → Integraciones → API.')
    return finish(issueAuthCode({ botId: bot.id, fp: tokenFingerprint(token), clientId: p.clientId, redirectUri: p.redirectUri, codeChallenge: p.codeChallenge, profile: p.profile }))
  }

  const user = await getSignedInUser()
  if (!user) return page('<h1>Tu sesión caducó</h1><p>Vuelve a intentar la conexión desde ChatGPT para iniciar sesión otra vez.</p>', 401)
  if (!checkCsrf(get('csrf'), user.id, p.clientId, p.redirectUri)) {
    return page('<h1>No se pudo continuar</h1><div class="err">El formulario caducó o no es válido.</div><p>Vuelve a intentar la conexión desde ChatGPT.</p>', 400)
  }
  const allowed = new Set((await listBotsForUser(user.email)).map(b => b.id))
  const chosen = Array.from(new Set(data.getAll('negocio').map(String))).filter(id => allowed.has(id))
  if (chosen.length === 0) return businessForm(p, user, 'Marca al menos un negocio para conectar.')
  return finish(issueUserAuthCode({ userId: user.id, email: user.email, botIds: chosen, clientId: p.clientId, redirectUri: p.redirectUri, codeChallenge: p.codeChallenge, profile: p.profile }))
}
