import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { storageAdmin } from '@/lib/storage/admin'
import { signR2Batch } from '@/lib/storage/r2'
import { isAllowedOrigin } from '@/lib/requestOrigin'

export async function POST(request: Request) {
  const fail = (status: number) => Response.json({ error: 'Não foi possível obter os links de mídia.' }, { status })
  if (!isAllowedOrigin(request)) return fail(403)
  const input = z.array(z.string().uuid()).min(1).max(120).safeParse(await request.json().catch(() => null))
  if (!input.success) return fail(400)
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return fail(401)
  try {
    const { data: assets, error } = await db.from('assets')
      .select('id,project_id,library_user_id').in('id', input.data).eq('metadata->>storage_provider', 'r2')
    if (error) return fail(503)
    const projects = [...new Set(assets.map(a => a.project_id).filter(Boolean))]
    const owned = new Set<string>()
    if (projects.length) {
      const result = await db.from('projects').select('id').eq('user_id', user.id).in('id', projects)
      if (result.error) return fail(503)
      result.data.forEach(p => owned.add(p.id))
    }
    const ids = assets.filter(a => owned.has(a.project_id) || a.library_user_id === user.id).map(a => a.id)
    const headers = { 'Cache-Control': 'private, no-store' }
    if (!ids.length) return Response.json({}, { headers })
    // Only the server-owned reservation determines the bucket and object key.
    const reservations = await storageAdmin().from('media_storage_reservations')
      .select('asset_id,object_key,destination_id').eq('user_id', user.id).eq('state', 'complete').in('asset_id', ids)
    if (reservations.error) return fail(503)
    return Response.json(await signR2Batch(reservations.data), { headers })
  } catch { return fail(503) }
}
