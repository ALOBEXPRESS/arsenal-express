import { randomUUID } from 'node:crypto'
import { tiktokAccess } from '@/lib/tiktokAccess'
import { isAllowedOrigin } from '@/lib/requestOrigin'
import { VIDEO_TYPES } from '@/lib/tiktokUpload'

const limit = 500 * 1024 ** 2
const headers = { 'Cache-Control': 'private, no-store' }

export async function POST(request: Request) {
  if (!isAllowedOrigin(request)) return Response.json({ error: 'Origem inválida.' }, { status: 403 })
  const access = await tiktokAccess()
  if (!access) return Response.json({ error: 'Acesso negado.' }, { status: 403 })
  const length = Number(request.headers.get('content-length'))
  if (!Number.isSafeInteger(length) || length <= 0 || length > limit + 65536) {
    return Response.json({ error: 'Tamanho inválido.' }, { status: 413 })
  }
  try {
    const file = (await request.formData()).get('file')
    if (!(file instanceof File) || !VIDEO_TYPES.includes(file.type) || !file.size || file.size > limit) {
      return Response.json({ error: 'Vídeo inválido.' }, { status: 400 })
    }
    const bucket = access.db.storage.from('tiktok-videos')
    const path = access.user.id + '/' + randomUUID()
    const { error } = await bucket.upload(path, file, { contentType: file.type, upsert: false })
    if (error) throw error
    const signed = await bucket.createSignedUrl(path, 900)
    if (signed.error || !signed.data) {
      await bucket.remove([path])
      throw new Error()
    }
    return Response.json({ url: signed.data.signedUrl, path, size: file.size, type: file.type }, { headers })
  } catch {
    return Response.json({ error: 'Falha ao enviar o vídeo.' }, { status: 502 })
  }
}

export async function GET() {
  return Response.json({ service: 'TikTok Video Upload', status: 'online', maxSize: '500MB', allowedTypes: ['MP4', 'MOV', 'AVI', 'WEBM'] })
}
