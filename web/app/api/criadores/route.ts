import { GetObjectCommand, PutObjectCommand, NoSuchKey } from '@aws-sdk/client-s3'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { client, signR2Read, signR2Upload, deleteR2Object } from '@/lib/storage/r2'

const fileId = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('load') }),
  z.object({ action: z.literal('tiktokProfile'), id: z.string().regex(/^[a-z0-9_.]{1,40}$/i) }),
  z.object({ action: z.literal('instagramProfile'), id: z.string().regex(/^[a-z0-9_][a-z0-9_.]{0,29}$/i) }),
  z.object({ action: z.literal('facebookProfile'), id: z.string().regex(/^[a-z0-9.]{1,100}$/i) }),
  z.object({ action: z.literal('save'), version: z.string().nullable(), data: z.object({
    creators: z.array(z.record(z.unknown())),
    videos: z.array(z.record(z.unknown())),
    settings: z.array(z.record(z.unknown())),
  }) }),
  z.object({ action: z.literal('read'), id: fileId }),
  z.object({ action: z.literal('delete'), id: fileId }),
  z.object({ action: z.literal('upload'), id: fileId, size: z.number().int().positive().max(1024 ** 3),
    type: z.string().regex(/^(image|video)\/[a-z0-9.+-]+$/i) }),
])

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || request.headers.get('x-panel-user') !== user.id) return new Response(null, { status: 401 })
  const parsed = command.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return new Response(null, { status: 400 })
  const input = parsed.data
  if (input.action === 'tiktokProfile') {
    try {
      const response = await fetch('https://www.tiktok.com/@' + encodeURIComponent(input.id), {
        redirect: 'error', signal: AbortSignal.timeout(6000), cache: 'no-store',
      })
      if (!response.ok) return Response.json({})
      const html = await response.text()
      const embedded = html.match(/<script\b[^>]*\bid=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i)
      const detail = embedded && JSON.parse(embedded[1]).__DEFAULT_SCOPE__?.['webapp.user-detail']?.userInfo
      if (detail?.user?.uniqueId?.toLowerCase() !== input.id.toLowerCase()) return Response.json({})
      const stats = detail.statsV2 || detail.stats
      return Response.json({
        displayName: detail.user.nickname,
        bio: detail.user.signature,
        followers: stats?.followerCount,
        following: stats?.followingCount,
        likes: stats?.heartCount ?? stats?.heart,
      })
    } catch {
      return Response.json({})
    }
  }
  if (input.action === 'facebookProfile' || input.action === 'instagramProfile') {
    const instagram = input.action === 'instagramProfile'
    const url = new URL(instagram ? 'https://www.instagram.com' : 'https://www.facebook.com')
    if (instagram) {
      url.pathname = '/' + input.id + '/'
    } else if (/^\d+$/.test(input.id)) {
      url.pathname = '/profile.php'
      url.searchParams.set('id', input.id)
    } else {
      url.pathname = '/' + input.id
    }
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000), cache: 'no-store' })
      if (!response.ok) return Response.json({})
      const html = await response.text()
      const metadata = new Map<string, string>()
      for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
        const attributes = new Map(Array.from(tag[0].matchAll(/([\w:-]+)=["']([^"']*)["']/g), match => [match[1], match[2]]))
        const property = attributes.get('property')
        const value = attributes.get('content')
        if (property && value) metadata.set(property, value.replace(/&amp;/g, '&').replace(/&#(\d{1,6});/g, (entity, digits) => Number(digits) <= 0x10ffff ? String.fromCodePoint(Number(digits)) : entity))
      }
      const name = metadata.get('og:title')?.replace(/\s*\|\s*Facebook$/i, '').trim()
      if (!name || /^(facebook|log in|entrar)$/i.test(name)) return Response.json({})
      const desc = metadata.get('og:description') || ''
      const count = (pattern: RegExp) => {
        const match = desc.match(pattern)
        return match ? match[1] : null
      }
      const picture = metadata.get('og:image')
      if (instagram) {
        const title = name.match(/^(.+?)\s*\(@([\w.]+)\)/)
        if (title?.[2].toLowerCase() !== input.id.toLowerCase()) return Response.json({})
        return Response.json({
          displayName: title[1].slice(0, 200),
          photo: picture && /^https:\/\/[^/]+\.(cdninstagram\.com|fbcdn\.net)\//i.test(picture) ? picture : null,
          followers: count(/([\d.,]+(?:\s*(?:mil|mi|[km]))?)\s+(?:seguidores|followers)\b/i),
          following: count(/([\d.,]+(?:\s*(?:mil|mi|[km]))?)\s+(?:seguindo|following)\b/i),
          posts: count(/([\d.,]+(?:\s*(?:mil|mi|[km]))?)\s+(?:publicações|posts)\b/i),
          bio: desc.match(/:\s*["“]([\s\S]+)["”]\s*$/)?.[1].slice(0, 2000),
          category: metadata.get('profile:category')?.slice(0, 160),
        })
      }
      return Response.json({
        displayName: name.slice(0, 200),
        facebookPhoto: picture && /^https:\/\/[^/]+\.fbcdn\.net\//i.test(picture) ? picture : null,
        followers: count(/([\d.,]+(?:\s*(?:mil|mi|[km]))?)\s+(?:seguidores|followers)\b/i),
        following: count(/(?:seguindo|following)\s+([\d.,]+(?:\s*(?:mil|mi|[km]))?)/i),
        category: metadata.get('profile:category')?.slice(0, 160),
      })
    } catch {
      return Response.json({})
    }
  }
  const prefix = 'creator-panel/' + user.id + '/'
  const { s3, bucket } = client()
  const index = { Bucket: bucket, Key: prefix + 'index.json' }
  try {
    if (input.action === 'load' || input.action === 'save') {
      const rpc = await supabase.rpc('creator_panel_state', input.action === 'save'
        ? { expected: input.version, payload: input.data }
        : {})
      // Keep existing accounts operational while the schema is being deployed.
      if (rpc.error && rpc.error.code !== 'PGRST202') throw rpc.error
      if (!rpc.error) {
        if (rpc.data?.conflict) return new Response(null, { status: 409 })
        if (rpc.data) return Response.json(rpc.data)

        // Import the previous index on first access, including an empty account.
        let data = { creators: [], videos: [], settings: [] }
        try {
          const previous = await s3.send(new GetObjectCommand(index))
          data = JSON.parse(await previous.Body!.transformToString())
        } catch (error) {
          if (!(error instanceof NoSuchKey)) throw error
        }
        const imported = await supabase.rpc('creator_panel_state', { expected: null, payload: data })
        if (imported.error) throw imported.error
        if (!imported.data.conflict) return Response.json({ version: imported.data.version, data })
        const latest = await supabase.rpc('creator_panel_state')
        if (latest.error) throw latest.error
        return Response.json(latest.data)
      }
    }
    if (input.action === 'load') {
      const result = await s3.send(new GetObjectCommand(index))
      return Response.json({ version: result.ETag, data: JSON.parse(await result.Body!.transformToString()) })
    }
    if (input.action === 'save') {
      const result = await s3.send(new PutObjectCommand({
        ...index, ContentType: 'application/json', Body: JSON.stringify(input.data),
        ...(input.version === null ? { IfNoneMatch: '*' } : { IfMatch: input.version }),
      }))
      return Response.json({ version: result.ETag })
    }
    const key = prefix + 'files/' + input.id
    if (input.action === 'read') return Response.json({ url: await signR2Read(key) })
    if (input.action === 'upload') return Response.json({ url: await signR2Upload(key, input.type, input.size) })
    await deleteR2Object(key)
    return Response.json({ ok: true })
  } catch (error) {
    if (input.action === 'load' && error instanceof NoSuchKey) return Response.json({
      version: null, data: { creators: [], videos: [], settings: [] },
    })
    const conflict = error instanceof Error && error.name === 'PreconditionFailed'
    return new Response(null, { status: conflict ? 409 : 502 })
  }
}
