import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { adminMatchesUser } from '@/lib/adminPermissions'
import OnboardingForm from './OnboardingForm'

export const dynamic = 'force-dynamic'

export default async function OnboardingPage() {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return cookieStore.get(name)?.value
        },
        set(name: string, value: string, options: any) {
          try {
            cookieStore.set({ name, value, ...options })
          } catch {}
        },
        remove(name: string, options: any) {
          try {
            cookieStore.set({ name, value: '', ...options })
          } catch {}
        }
      }
    }
  )

  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.id) redirect('/auth?next=/onboarding')

  const email = (user.email || '').trim().toLowerCase()
  const { data: bots } = await supabase.from('bots').select('id,settings')
  const existingBot = (bots || []).find((bot: any) => {
    const admins = Array.isArray(bot?.settings?.admins) ? bot.settings.admins : []
    return admins.some((admin: any) => adminMatchesUser(admin, { id: user.id, email: user.email }))
  })

  if (existingBot) redirect(`/dashboard?acc=${encodeURIComponent(existingBot.id)}`)

  const displayName = user.user_metadata?.full_name || user.user_metadata?.name || (email ? email.split('@')[0] : 'nuevo administrador')
  return <OnboardingForm displayName={displayName} email={email || 'Cuenta de Facebook vinculada'} />
}
