import { GetObjectCommand, PutObjectCommand, NoSuchKey } from '@aws-sdk/client-s3'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { client, resolveDestination, signR2Read } from '@/lib/storage/r2'
import { prepareCreatorUpload, completeCreatorUpload, deleteCreatorFile } from '@/lib/storage/creatorFiles'

const fileId = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('youtubeProfile'), id: z.string().regex(/^[\p{L}\p{M}\p{N}._-]{1,30}$/u) }),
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
  z.object({ action: z.literal('complete'), id: fileId }),
  z.object({ action: z.literal('upload'), id: fileId, size: z.number().int().positive().max(1024 ** 3),
    type: z.string().regex(/^(image|video)\/[a-z0-9.+-]+$/i) }),
])

async function instagramEmbed(username: string) {
  try {
    const response = await fetch('https://www.instagram.com/' + username + '/embed/', {
      redirect: 'error', signal: AbortSignal.timeout(5000), cache: 'no-store',
    })
    if (!response.ok) return Response.json({})
    const html = await response.text()
    const match = html.match(/"\{\\"context\\":(?:[^"\\]|\\.)*"/)
    if (!match) return Response.json({})
    const { context } = JSON.parse(JSON.parse(match[0]))
    if (context?.username?.toLowerCase() !== username.toLowerCase()) return Response.json({})
    return Response.json({
      displayName: context.full_name,
      followers: context.followers_count,
      posts: context.posts_count,
      following: context.following_count ?? context.follows_count,
      bio: context.biography,
      bioLink: context.external_url ?? context.bio_links?.[0]?.url,
      category: context.category_name,
      photo: /^https:\/\/[\w.-]+\.(cdninstagram\.com|fbcdn\.net)\//i.test(context.profile_pic_url)
        ? context.profile_pic_url : null,
    })
  } catch {
    return Response.json({})
  }
}

function readInstagramUser(html: string, username: string): Record<string, unknown> | undefined {
  for (const script of html.matchAll(/<script\b[^>]*\btype=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let root: unknown
    try { root = JSON.parse(script[1]) } catch { continue }
    const pending = [root]
    while (pending.length) {
      const node = pending.pop()
      if (!node || typeof node !== 'object') continue
      const fields = node as Record<string, unknown>
      if (typeof fields.username === 'string' && fields.username.toLowerCase() === username.toLowerCase() &&
          ('follower_count' in fields || 'edge_followed_by' in fields || 'category_name' in fields)) return fields
      for (const child of Object.values(fields)) if (child && typeof child === 'object') pending.push(child)
    }
  }
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || request.headers.get('x-panel-user') !== user.id) return new Response(null, { status: 401 })
  const parsed = command.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return new Response(null, { status: 400 })
  const input = parsed.data
  if (input.action === 'youtubeProfile') {
    try {
      const response = await fetch('https://www.youtube.com/@' + encodeURIComponent(input.id) + '?hl=en', {
        signal: AbortSignal.timeout(8000), headers: { 'Accept-Language': 'en' },
      })
      if (!response.ok) throw new Error('Channel unavailable')
      const html = await response.text()
      const initial = html.match(/var ytInitialData\s*=\s*([\s\S]*?);\s*<\/script>/)
      const data = initial && JSON.parse(initial[1])
      const channel = data?.metadata?.channelMetadataRenderer
      if (!channel?.title) throw new Error('Missing channel metadata')
      const header = JSON.stringify(data.header || {})
      function count(label: string) {
        const match = header.match(new RegExp('([\\d,.]+)\\s*([KMB]?)\\s+' + label + '\\b', 'i'))
        if (!match) return null
        const multiplier: Record<string, number> = { K: 1000, M: 1000000, B: 1000000000 }
        return Math.round(Number(match[1].replace(/,/g, '')) * (multiplier[match[2].toUpperCase()] || 1))
      }
      return Response.json({ displayName: channel.title, bio: channel.description, photo: channel.avatar?.thumbnails?.[0]?.url,
        followers: count('subscribers?'), posts: count('videos?') })
    } catch {
      return Response.json({ error: 'Não foi possível consultar este canal do YouTube.' }, { status: 502 })
    }
  }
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
      const options = { redirect: 'manual', signal: AbortSignal.timeout(8000), cache: 'no-store' } as const
      let response = await fetch(url, options)
      for (let hop = 0; !instagram && hop < 3 && response.status >= 300 && response.status < 400; hop++) {
        const location = response.headers.get('location')
        if (!location) return Response.json({})
        const target = new URL(location, response.url)
        if (!['https://www.facebook.com', 'https://facebook.com', 'https://m.facebook.com'].includes(target.origin)
          || target.username || target.password || /^\/(login|checkpoint|recover)([/.]|$)/i.test(target.pathname)) return Response.json({})
        await response.body?.cancel()
        response = await fetch(target, options)
      }
      if (!response.ok) return instagram ? instagramEmbed(input.id) : Response.json({})
      const html = await response.text()
      const metadata = new Map<string, string>()
      for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
        const attributes = new Map(Array.from(tag[0].matchAll(/([\w:-]+)\s*=\s*(["'])([\s\S]*?)\2/g), match => [match[1], match[3]]))
        const property = attributes.get('property') || attributes.get('name')
        const value = attributes.get('content')
        if (property && value) {
          const decoded = value.replace(/&#(x[0-9a-f]+|\d+);/gi, (entity, code: string) => {
            const point = code.toLowerCase().startsWith('x') ? parseInt(code.slice(1), 16) : Number(code)
            return point <= 0x10ffff ? String.fromCodePoint(point) : entity
          }).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
          metadata.set(property, decoded)
        }
      }
      const profile = instagram ? readInstagramUser(html, input.id) : undefined
      const name = metadata.get('og:title')?.replace(/\s*\|\s*Facebook$/i, '').trim()
      if (!profile && (!name || /^(facebook|log in|entrar)$/i.test(name))) return instagram ? instagramEmbed(input.id) : Response.json({})
      const desc = (instagram && metadata.get('description')) || metadata.get('og:description') || ''
      const count = (pattern: RegExp) => {
        const match = desc.match(pattern)
        return match ? match[1] : null
      }
      const picture = [profile?.profile_pic_url_hd, profile?.profile_pic_url, metadata.get('og:image')].find((value): value is string => typeof value === 'string' && value.length > 0)
      if (instagram) {
        const title = name?.match(/^(.+?)\s*\(@([\w.]+)\)/)
        if (!profile && title?.[2].toLowerCase() !== input.id.toLowerCase()) return instagram ? instagramEmbed(input.id) : Response.json({})
        const bio = (typeof profile?.biography === 'string' ? profile.biography : undefined)
          || desc.match(/:\s*["“]([\s\S]+)["”]\s*$/)?.[1]
        const links = Array.isArray(profile?.bio_links) ? profile.bio_links : []
        const bioLink = [profile?.external_url, ...links.map(link => link?.url), bio?.match(/https?:\/\/[^\s<>"“”]+/i)?.[0]]
          .find(value => typeof value === 'string' && /^https?:\/\//i.test(value))
        const result = {
          displayName: (typeof profile?.full_name === 'string' ? profile.full_name : title?.[1])?.slice(0, 200),
          photo: picture && /^https:\/\/[^/]+\.(cdninstagram\.com|fbcdn\.net)\//i.test(picture) ? picture : null,
          followers: profile?.follower_count ?? (profile?.edge_followed_by as { count?: number } | undefined)?.count ?? count(/([\d.,]+(?:\s*(?:mil|mi|[km]))?)\s+(?:seguidores|followers)\b/i),
          following: count(/seguindo\s+([\d.,]+)/i) ?? profile?.following_count ?? (profile?.edge_follow as { count?: number } | undefined)?.count ?? count(/([\d.,]+(?:\s*(?:mil|mi|[km]))?)\s+(?:seguindo|following)\b/i),
          posts: count(/([\d.,]+(?:\s*(?:mil|mi|[km]))?)\s+(?:publicações|posts)\b/i),
          bio: bio?.slice(0, 2000),
          bioLink,
          category: [profile?.category_name, profile?.category, metadata.get('profile:category')].find((value): value is string => typeof value === 'string' && value.trim().length > 0)?.slice(0, 160),
        }
        if (result.followers != null && result.photo) return Response.json(result)
        const extra = await (await instagramEmbed(input.id)).json()
        return Response.json({ ...extra, ...Object.fromEntries(Object.entries(result).filter(([, value]) => value != null && value !== "")) })
      }
      return Response.json({
        displayName: name?.slice(0, 200),
        facebookPhoto: picture && /^https:\/\/[^/]+\.fbcdn\.net\//i.test(picture) ? picture : null,
        followers: count(/([\d.,]+(?:\s*(?:mil|mi|[km]))?)\s+(?:seguidores|followers)\b/i),
        following: count(/(?:seguindo|following)\s+([\d.,]+(?:\s*(?:mil|mi|[km]))?)/i),
        category: metadata.get('profile:category')?.slice(0, 160)
          || desc.match(/(?:falando sobre isso|talking about this)\.\s*([^.!?\n]{2,100})\.?$/i)?.[1]?.trim(),
      })
    } catch {
      return instagram ? instagramEmbed(input.id) : Response.json({})
    }
  }
  const prefix = 'creator-panel/' + user.id + '/'
  try {
    const { s3, bucket } = client(await resolveDestination(null))
    const index = { Bucket: bucket, Key: prefix + 'index.json' }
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
    if (input.action === 'upload') return await prepareCreatorUpload(user.id, input.id, input.type, input.size)
    if (input.action === 'complete') return await completeCreatorUpload(user.id, key)
    return await deleteCreatorFile(user.id, key)
  } catch (error) {
    if (input.action === 'load' && error instanceof NoSuchKey) return Response.json({
      version: null, data: { creators: [], videos: [], settings: [] },
    })
    const conflict = error instanceof Error && error.name === 'PreconditionFailed'
    return new Response(null, { status: conflict ? 409 : 502 })
  }
}
