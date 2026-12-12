import { GetObjectCommand, PutObjectCommand, NoSuchKey } from '@aws-sdk/client-s3'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { client, signR2Read, signR2Upload, deleteR2Object } from '@/lib/storage/r2'

const fileId = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('load') }),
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
