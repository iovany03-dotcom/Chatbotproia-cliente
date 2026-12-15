import { NextResponse } from 'next/server'
import webpush from 'web-push'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { VAPID_PUBLIC_KEY } from '@/lib/pushConfig'
import { requireBotAccess } from '@/lib/internalAuth'

export async function POST(request: Request) {
  try {
    const { botId, adminId, deviceEndpoint } = await request.json()
    if (!botId || !adminId) {
      return NextResponse.json({ error: 'Falta botId o adminId.' }, { status: 400 })
    }
    const authError = await requireBotAccess(request, botId)
    if (authError) return authError

    const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY
    if (!vapidPrivateKey || !VAPID_PUBLIC_KEY) {
      return NextResponse.json({ error: 'VAPID_PRIVATE_KEY no está configurada en el servidor.' }, { status: 500 })
    }

    const { data: subs } = await supabaseAdmin.from('push_subscriptions').select('*').eq('admin_id', adminId)
    if (!subs || subs.length === 0) {

      return NextResponse.json({ error: 'Ese administrador todavía no tiene ninguna suscripción push guardada. Debe entrar al panel desde SU PROPIO teléfono, activar "Notificación del navegador" en su perfil y darle Guardar — la suscripción se crea en el dispositivo donde se guarda, no en el que hace la prueba.' }, { status: 404 })
    }

    webpush.setVapidDetails((process.env.VAPID_SUBJECT || 'mailto:admin@example.com'), VAPID_PUBLIC_KEY, vapidPrivateKey)

    const thisDeviceSub = deviceEndpoint
      ? subs.find((s: any) => s.subscription?.endpoint === deviceEndpoint)
      : null
    if (deviceEndpoint && !thisDeviceSub) {
      return NextResponse.json({
        error: `Este dispositivo no está registrado para ese administrador (tiene ${subs.length} dispositivo(s) registrado(s), pero ninguno es este). Activa "Notificación del navegador" aquí y dale Guardar desde ESTE teléfono para registrarlo.`
      }, { status: 404 })
    }
    const targets = thisDeviceSub ? [thisDeviceSub] : subs

    const describeService = (sub: any) => {
      const endpoint = String(sub?.subscription?.endpoint || '')
      if (endpoint.includes('web.push.apple.com')) return 'iPhone/Safari'
      if (endpoint.includes('fcm.googleapis.com')) return 'Chrome/Android'
      if (endpoint.includes('mozilla')) return 'Firefox'
      return 'otro navegador'
    }

    let sent = 0
    const errors: string[] = []
    for (const sub of targets) {
      try {
        await webpush.sendNotification(sub.subscription, JSON.stringify({
          title: 'ChatbotProIA',
          body: '🔔 Notificación de prueba — si la ves, las notificaciones push están funcionando correctamente.',
          url: '/inbox'
        }))
        sent += 1
      } catch (err: any) {
        if (err.statusCode === 404 || err.statusCode === 410) {
          await supabaseAdmin.from('push_subscriptions').delete().eq('id', sub.id)
        }
        errors.push(`${describeService(sub)}: ${err.message || 'error desconocido'}`)
      }
    }

    if (sent === 0) {
      return NextResponse.json({ error: errors[0] || 'No se pudo entregar la notificación de prueba.' }, { status: 500 })
    }

    const detail = thisDeviceSub
      ? `¡Notificación enviada a ESTE dispositivo (${describeService(thisDeviceSub)})! Si no la ves en unos segundos, revisa los permisos de notificaciones del navegador o del teléfono.`
      : errors.length > 0
        ? `Enviada a ${sent} de ${targets.length} dispositivos registrados. Falló en: ${errors.join(' · ')}.`
        : `¡Notificación enviada a los ${sent} dispositivo(s) registrados de este administrador! Revisa tu teléfono.`
    return NextResponse.json({ ok: true, sent, failed: errors.length, detail })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error inesperado al probar la notificación.' }, { status: 500 })
  }
}
