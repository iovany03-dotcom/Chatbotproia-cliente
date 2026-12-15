import { randomUUID } from 'crypto'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { adminMatchesUser } from '@/lib/adminPermissions'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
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
          cookieStore.set({ name, value, ...options })
        },
        remove(name: string, options: any) {
          cookieStore.set({ name, value: '', ...options })
        }
      }
    }
  )

  const { data: { user }, error: userError } = await supabase.auth.getUser()

  if (userError || !user?.id) {
    return NextResponse.json({ error: 'Debes iniciar sesión antes de crear un bot.' }, { status: 401 })
  }

  let body: any
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'La solicitud no es válida.' }, { status: 400 })
  }

  const name = String(body?.name || '').replace(/\s+/g, ' ').trim()
  if (name.length < 2 || name.length > 80) {
    return NextResponse.json({ error: 'El nombre debe tener entre 2 y 80 caracteres.' }, { status: 400 })
  }

  const email = (user.email || '').trim().toLowerCase()

  try {
    const { data: botRows, error: lookupError } = await supabaseAdmin.from('bots').select('id,settings')
    if (lookupError) throw lookupError

    const existingBot = (botRows || []).find((bot: any) => {
      const admins = Array.isArray(bot?.settings?.admins) ? bot.settings.admins : []
      return admins.some((admin: any) => adminMatchesUser(admin, { id: user.id, email: user.email }))
    })

    if (existingBot) {
      return NextResponse.json(
        { error: 'Esta cuenta ya tiene un bot registrado.', code: 'ALREADY_REGISTERED', botId: existingBot.id },
        { status: 409 }
      )
    }

    const botId = randomUUID()
    const flowId = randomUUID()
    const ownerName =
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      (email ? email.split('@')[0] : 'Administrador Principal')
    const adminId = `adm-${user.id.replace(/-/g, '').slice(0, 12)}`

    const { error: botError } = await supabaseAdmin.from('bots').insert({
      id: botId,
      name,
      status: 'active',
      settings: {
        onboardingCompleted: true,

        admins: [{ id: adminId, name: ownerName, userId: user.id, email, role: 'Owner' }]
      }
    })
    if (botError) throw botError

    const welcomeNodeId = 'node-welcome'
    const { error: flowError } = await supabaseAdmin.from('flows').insert({
      id: flowId,
      bot_id: botId,
      nodes: [
        {
          id: welcomeNodeId,
          type: 'messageNode',
          position: { x: 250, y: 150 },
          data: {
            nodeName: 'Mensaje de Bienvenida',
            message: '¡Hola! Bienvenido a nuestro servicio automático. ¿Cómo te llamas?',
            quickReplies: []
          }
        },
        {
          id: '__metadata__',
          type: 'metadata',
          data: {
            name: 'Flujo Principal de Bienvenida',
            startNodeId: welcomeNodeId,
            folderId: ''
          }
        }
      ],
      edges: []
    })

    if (flowError) {
      await supabaseAdmin.from('bots').delete().eq('id', botId)
      throw flowError
    }

    return NextResponse.json({ botId, flowId }, { status: 201 })
  } catch (error: any) {
    console.error('ONBOARDING_CREATE_BOT_FAILED:', error?.message || error)
    return NextResponse.json({ error: 'No pudimos crear tu bot. Inténtalo de nuevo.' }, { status: 500 })
  }
}
