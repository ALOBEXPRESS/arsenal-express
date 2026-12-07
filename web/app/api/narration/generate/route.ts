import { NextResponse } from 'next/server'
import { z } from 'zod'
import { effectiveApiKey } from '@/lib/apiCredentials'
import { narrationVoices } from '@/lib/narrationVoices'
import { createClient } from '@/lib/supabase/server'

export const maxDuration = 60
const input = z.object({ text: z.string().trim().min(1).max(600), voice: z.string().min(1).max(80), account: z.string().regex(/^(google|elevenlabs)(:[A-Za-z0-9_-]{1,40})?$/).default('google') })
const result = z.object({ steps: z.array(z.object({
  type: z.string(), content: z.array(z.object({ type: z.string(), data: z.string().optional() })).optional(),
})) })

export async function POST(request: Request) {
  const fail = (error: string, status: number) => NextResponse.json({ error }, { status })
  if (request.headers.get('origin') !== new URL(request.url).origin) return fail('Origem invÃ¡lida.', 403)
  const client = await createClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) return fail('Entre na sua conta.', 401)
  const { data: access } = await client.rpc('system_access_status')
  if (!access?.allowed) return fail('Acesso nÃ£o autorizado.', 403)
  const parsed = input.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return fail('Confira o texto e a voz selecionada.', 400)
  try {
    const { account, text, voice } = parsed.data
    const key = await effectiveApiKey(user.id, account, !!access.isAdmin)
    if (account.split(':')[0] === 'elevenlabs') {
      if (!key) return fail('Configure sua chave ElevenLabs em Chaves de API.', 428)
      if (!/^[a-zA-Z0-9]{20}$/.test(voice)) return fail('Selecione uma voz ElevenLabs.', 400)
      const audio = await fetch('https://api.elevenlabs.io/v1/text-to-speech/' + voice + '?output_format=mp3_44100_128', {
        method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2' }),
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(55000)]),
      })
      if (!audio.ok) return fail('ElevenLabs recusou a geração. Confira a voz, o saldo e a permissão Text to Speech da conta.', audio.status)
      return new Response(audio.body, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, no-store' } })
    }
    if (!z.enum(narrationVoices).safeParse(voice).success) return fail('Selecione uma voz Gemini.', 400)
    if (!key) return fail('Configure sua chave Google em Chaves de API.', 428)
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(55000)]),
      body: JSON.stringify({
        model: 'gemini-3.8-flash-lite-tts',
        input: [{ type: 'user_input', content: [{ type: 'text', text }] }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice }] },
      }),
    })
    if (!response.ok) {
      if (response.status === 429) return fail('A cota do Gemini foi atingida. Confira os limites da sua chave.', 429)
      if ([400, 401, 403].includes(response.status)) return fail('O Gemini recusou o pedido. Confira a chave e o acesso ao modelo de voz.', 422)
      return fail('O Gemini estÃ¡ indisponÃ­vel. Tente novamente.', 502)
    }
    const output = result.parse(await response.json())
    const audio = output.steps.filter(step => step.type === 'model_output')
      .flatMap(step => step.content ?? []).filter(part => part.type === 'audio').at(-1)?.data
    const bytes = Buffer.from(audio ?? '', 'base64')
    if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE')
      return fail('O Gemini nÃ£o retornou um Ã¡udio WAV vÃ¡lido.', 502)
    if (bytes.length > 4_000_000) return fail('O Ã¡udio desta cena ficou muito longo. Encurte o texto.', 422)
    return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'private, no-store' } })
  } catch {
    return fail('Falha ao gerar a voz. Tente novamente.', 502)
  }
}
