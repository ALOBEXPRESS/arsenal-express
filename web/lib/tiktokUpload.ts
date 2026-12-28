import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'

export const MAX_VIDEO_SIZE = 4 * 1024 ** 3
export const VIDEO_TYPES = ['video/mp4', 'video/mpeg', 'video/quicktime', 'video/x-msvideo', 'video/webm', 'video/x-m4v']

type Upload = { url: string; userId: string; size: number; contentType: string; expires: number }

function signature(payload: string) {
  const key = process.env.POSTZEN_API_KEY
  if (!key) throw new Error('PostZen indisponível')
  return createHmac('sha256', key).update('tiktok-upload:v1:').update(payload).digest()
}

// Only the URL returned by PostZen for this session may be used by the proxy.
export function authorizeUpload(input: Omit<Upload, 'expires'>) {
  const url = new URL(input.url)
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('Destino inválido')
  const payload = Buffer.from(JSON.stringify({ ...input, expires: Date.now() + 300_000 })).toString('base64url')
  return payload + '.' + signature(payload).toString('base64url')
}

export function readUpload(ticket: string, userId: string): Upload | null {
  if (!ticket || ticket.length > 12000) return null
  const [payload, mac, extra] = ticket.split('.')
  if (!mac || extra !== undefined) return null
  const supplied = Buffer.from(mac, 'base64url')
  const expected = signature(payload)
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null
  const upload: Upload = JSON.parse(Buffer.from(payload, 'base64url').toString())
  return upload.userId === userId && upload.expires > Date.now() ? upload : null
}

export function exactSizeStream(body: ReadableStream<Uint8Array>, size: number) {
  let received = 0
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength
      if (received > size) throw new Error('Tamanho excedido')
      controller.enqueue(chunk)
    },
    flush() {
      if (received !== size) throw new Error('Arquivo incompleto')
    },
  }))
}
