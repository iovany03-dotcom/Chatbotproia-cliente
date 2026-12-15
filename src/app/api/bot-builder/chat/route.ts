import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { DEFAULT_BOT_BUILDER_SYSTEM_PROMPT, BOT_BUILDER_SAVE_INSTRUCTIONS, BOT_BUILDER_FINAL_PROMPT_START, BOT_BUILDER_FINAL_PROMPT_END } from '@/lib/botBuilderPrompt'
import { requireBotAccess } from '@/lib/internalAuth'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    const { botId, messages } = await req.json()
    if (!botId || typeof botId !== 'string') {
      return NextResponse.json({ error: 'Falta el bot activo.' }, { status: 400 })
    }
    if (!Array.isArray(messages)) {
      return NextResponse.json({ error: 'messages debe ser un arreglo.' }, { status: 400 })
    }
    const authError = await requireBotAccess(req, botId)
    if (authError) return authError

    const { data: botRow } = await supabaseAdmin.from('bots').select('settings').eq('id', botId).single()
    const settings = botRow?.settings || {}
    const openaiKey = settings.openaiKey
    const systemPrompt = (settings.botBuilderSystemPrompt || DEFAULT_BOT_BUILDER_SYSTEM_PROMPT) + BOT_BUILDER_SAVE_INSTRUCTIONS

    if (!openaiKey) {
      return NextResponse.json({ error: 'Este bot no tiene una clave de OpenAI configurada en Ajustes.' }, { status: 400 })
    }

    const openaiRes = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${openaiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-4.1-mini',
        messages: [{ role: 'system', content: systemPrompt }, ...messages],
        temperature: 0.6
      })
    })

    if (!openaiRes.ok) {
      const errText = await openaiRes.text()
      console.error('BOT_BUILDER_CHAT: OpenAI error:', errText)
      return NextResponse.json({ error: 'No se pudo generar la respuesta. Intenta de nuevo.' }, { status: 502 })
    }

    const data = await openaiRes.json()
    const rawReply: string = data.choices?.[0]?.message?.content || ''

    let finalPrompt: string | null = null
    const start = rawReply.indexOf(BOT_BUILDER_FINAL_PROMPT_START)
    if (start >= 0) {
      const from = start + BOT_BUILDER_FINAL_PROMPT_START.length
      const end = rawReply.indexOf(BOT_BUILDER_FINAL_PROMPT_END, from)
      const candidate = (end >= 0 ? rawReply.slice(from, end) : rawReply.slice(from)).trim()

      if (candidate.length >= 200 && candidate.includes('###')) finalPrompt = candidate
    }
    const reply = rawReply
      .split(BOT_BUILDER_FINAL_PROMPT_START).join('')
      .split(BOT_BUILDER_FINAL_PROMPT_END).join('')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
    return NextResponse.json({ reply, finalPrompt })
  } catch (e) {
    console.error('BOT_BUILDER_CHAT: Exception:', e)
    return NextResponse.json({ error: 'Error interno.' }, { status: 500 })
  }
}
