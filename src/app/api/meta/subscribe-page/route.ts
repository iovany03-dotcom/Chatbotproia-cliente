import { NextResponse } from 'next/server'

const SUBSCRIBED_FIELDS = [
  'messages',
  'messaging_postbacks',
  'message_deliveries',
  'messaging_optins',
  'message_reactions'
].join(',')

export async function POST(request: Request) {
  try {
    const { pageId, pageAccessToken } = await request.json()

    if (!/^\d+$/.test(String(pageId || '')) || !pageAccessToken) {
      return NextResponse.json(
        { success: false, error: 'Faltan el ID de la página o el token de Meta.' },
        { status: 400 }
      )
    }

    const response = await fetch(
      `https://graph.facebook.com/v25.0/${encodeURIComponent(String(pageId))}/subscribed_apps?subscribed_fields=${encodeURIComponent(SUBSCRIBED_FIELDS)}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${pageAccessToken}` },
        cache: 'no-store'
      }
    )
    const data = await response.json().catch(() => null)

    if (!response.ok || data?.success !== true) {
      const graphMessage = data?.error?.message || 'Meta no permitió suscribir la página al webhook.'
      console.error('META_SUBSCRIBE: Page subscription failed.', {
        pageId: String(pageId),
        graphCode: data?.error?.code || response.status,
        graphSubcode: data?.error?.error_subcode || null
      })
      return NextResponse.json(
        {
          success: false,
          error: graphMessage,
          requiresMetadataPermission:
            data?.error?.code === 200 || /pages_manage_metadata/i.test(graphMessage)
        },
        { status: 422 }
      )
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('META_SUBSCRIBE: Unexpected error.', {
      error: error instanceof Error ? error.message : 'Unknown error'
    })
    return NextResponse.json(
      { success: false, error: 'No se pudo validar la suscripción con Meta.' },
      { status: 500 }
    )
  }
}
