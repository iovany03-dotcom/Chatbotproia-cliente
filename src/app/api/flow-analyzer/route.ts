import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireBotAccess } from '@/lib/internalAuth'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    const { botId, flowName, flowSummary, staticFindingsCount } = await req.json()
    if (!botId || typeof botId !== 'string') {
      return NextResponse.json({ error: 'Falta el bot activo.' }, { status: 400 })
    }
    if (!flowSummary || typeof flowSummary !== 'string') {
      return NextResponse.json({ error: 'Falta el resumen del flujo.' }, { status: 400 })
    }
    const authError = await requireBotAccess(req, botId)
    if (authError) return authError

    const { data: botRow } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).single()
    const openaiKey = botRow?.settings?.openaiKey
    const isRealKey = openaiKey && openaiKey.startsWith('sk-') && !openaiKey.endsWith('...')

    if (!isRealKey) {
      return NextResponse.json({ findings: [], summary: '', hasKey: false })
    }

    const systemPrompt = `Eres un revisor experto de chatbots conversacionales (WhatsApp/Messenger/Instagram). Te dan la estructura de un flujo (nodos y hacia dónde va cada uno) y cuántos problemas ya detectó un análisis automático. Tu trabajo es encontrar SOLO problemas que ese análisis automático NO puede ver: redacción confusa o poco profesional, mensajes que no responden lo que el paso anterior hace esperar, pasos redundantes, tono inconsistente, casos de uso obvios sin cubrir (ej. el usuario dice "no" y no hay a dónde ir). NO repitas problemas estructurales genéricos (nodos sin conectar, variables vacías) — de eso ya se encarga el análisis automático. Si el flujo se ve bien, dilo — no inventes problemas para tener algo que reportar. Responde ÚNICAMENTE con un objeto JSON: {"findings": [{"severity": "warning"|"suggestion", "title": "...", "description": "..."}], "summary": "1-2 frases con tu veredicto general del flujo"}. Máximo 5 findings, en español.`

    const userPrompt = `Flujo: "${flowName}"\nEl análisis automático ya encontró ${staticFindingsCount || 0} problema(s) estructurales.\n\nEstructura del flujo:\n${flowSummary}`

    const openaiRes = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${openaiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-4.1-mini',
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.3
      })
    })

    if (!openaiRes.ok) {
      const errText = await openaiRes.text()
      console.error('FLOW_ANALYZER: OpenAI error:', errText)
      return NextResponse.json({ findings: [], summary: '', hasKey: true, error: 'No se pudo completar el análisis con IA.' })
    }

    const data = await openaiRes.json()
    const raw = data.choices?.[0]?.message?.content || '{}'
    let parsed: { findings?: any[]; summary?: string } = {}
    try { parsed = JSON.parse(raw) } catch { /* leave parsed empty, degrade gracefully */ }

    const findings = Array.isArray(parsed.findings)
      ? parsed.findings
          .filter(f => f && f.title)
          .slice(0, 5)
          .map((f, i) => ({
            id: `ai-${i}`,
            severity: f.severity === 'warning' ? 'warning' : 'suggestion',
            title: String(f.title).slice(0, 200),
            description: String(f.description || '').slice(0, 500)
          }))
      : []

    return NextResponse.json({ findings, summary: parsed.summary || '', hasKey: true })
  } catch (e) {
    console.error('FLOW_ANALYZER: Exception:', e)
    return NextResponse.json({ error: 'Error interno.' }, { status: 500 })
  }
}
