import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { isSuperAdminEmail } from '@/lib/authConfig'
import { adminMatchesUser } from '@/lib/adminPermissions'

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname

  let response = NextResponse.next({ request: { headers: request.headers } })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return request.cookies.get(name)?.value
        },
        set(name: string, value: string, options: any) {
          request.cookies.set({ name, value, ...options })
          response = NextResponse.next({ request: { headers: request.headers } })
          response.cookies.set({ name, value, ...options })
        },
        remove(name: string, options: any) {
          request.cookies.set({ name, value: '', ...options })
          response = NextResponse.next({ request: { headers: request.headers } })
          response.cookies.set({ name, value: '', ...options })
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    const url = request.nextUrl.clone()
    url.pathname = '/auth'
    url.searchParams.set('next', request.nextUrl.pathname)
    return NextResponse.redirect(url)
  }

  const email = (user.email || '').trim().toLowerCase()

  if (request.nextUrl.pathname === '/onboarding') {
    return response
  }

  if (request.nextUrl.pathname.startsWith('/super-admin') && !isSuperAdminEmail(email)) {
    const url = request.nextUrl.clone()
    url.pathname = '/dashboard'
    url.search = ''
    return NextResponse.redirect(url)
  }

  const { data: botRows, error: accessError } = await supabase
    .from('bots')
    .select('admins:settings->admins')

  if (accessError) {
    console.error('AUTHORIZATION_CHECK_FAILED:', accessError.message)
    const url = request.nextUrl.clone()
    url.pathname = '/unauthorized'
    url.search = ''
    url.searchParams.set('reason', 'verification')
    return NextResponse.redirect(url)
  }

  const hasBotAccess = (botRows || []).some((row: any) => {
    const admins = Array.isArray(row?.admins) ? row.admins : []
    return admins.some((admin: any) => adminMatchesUser(admin, { id: user.id, email: user.email }))
  })

  if (!hasBotAccess) {
    const url = request.nextUrl.clone()
    url.pathname = '/unauthorized'
    url.search = ''
    return NextResponse.redirect(url)
  }

  return response
}

export const config = {
  matcher: [

    '/((?!auth|unauthorized|api|book|booking|subir-medios|s/|privacy|terms|data-deletion|_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|manifest.json|icons/|.well-known/).*)',
  ],
}
