import { isAllowedOrigin } from '@/lib/requestOrigin'
import { tiktokAccess } from '@/lib/tiktokAccess'
import { authorizeUpload, readUpload, exactSizeStream, VIDEO_TYPES, MAX_VIDEO_SIZE } from '@/lib/tiktokUpload'

const headers = { 'Cache-Control': 'private, no-store' }
const fail = (error: string, status: number) => Response.json({ error }, { status, headers })

export async function POST(request: Request) {
  if (!isAllowedOrigin(request)) return fail('Origem inválida.', 403)
  const access = await tiktokAccess()
  if (!access) return fail('Acesso negado.', 403)
  const { filename, contentType, size } = await request.json().catch(() => null) ?? {}
  if (typeof filename !== 'string' || !filename.trim() || filename.length > 500 ||
      !VIDEO_TYPES.includes(contentType) || !Number.isSafeInteger(size) || size < 1 || size > MAX_VIDEO_SIZE) {
    return fail('Confira o formato e o tamanho do vídeo.', 400)
  }
  try {
    const response = await fetch('https://api.postzen.dev/v1/media/presign', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + process.env.POSTZEN_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, contentType }),
    })
    if (!response.ok) throw new Error()
    const data = await response.json()
    if (new URL(data.publicUrl).protocol !== 'https:') throw new Error()
    const ticket = authorizeUpload({ url: data.uploadUrl, userId: access.user.id, size, contentType })
    return Response.json({ ticket, publicUrl: data.publicUrl, mediaId: data.mediaId }, { headers })
  } catch {
    return fail('Não foi possível preparar o envio ao PostZen.', 502)
  }
}

export async function PUT(request: Request) {
  if (!isAllowedOrigin(request)) return fail('Origem inválida.', 403)
  const access = await tiktokAccess()
  if (!access) return fail('Acesso negado.', 403)
  const upload = readUpload(request.headers.get('x-upload-ticket') || '', access.user.id)
  if (!upload) return fail('Autorização inválida ou expirada. Selecione o vídeo novamente.', 403)
  const length = request.headers.get('content-length')
  if (!request.body || (length !== null && Number(length) !== upload.size)) return fail('Tamanho incorreto.', 413)
  try {
    const options: RequestInit & { duplex: 'half' } = {
      method: 'PUT', redirect: 'error', duplex: 'half', signal: AbortSignal.any([request.signal, AbortSignal.timeout(600000)]),
      headers: { 'Content-Type': upload.contentType, 'Content-Length': String(upload.size) },
      body: exactSizeStream(request.body, upload.size),
    }
    const response = await fetch(upload.url, options)
    if (!response.ok) throw new Error()
    return Response.json({ success: true }, { headers })
  } catch {
    return fail('Falha ao enviar o vídeo ao PostZen.', 502)
  }
}
