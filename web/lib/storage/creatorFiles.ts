import 'server-only'
import { ListObjectsV2Command } from '@aws-sdk/client-s3'
import { storageAdmin } from './admin'
import { client, resolveDestination, signR2Upload, statR2Object, deleteR2Object } from './r2'
import { cleanupStorage } from './cleanup'

async function inventory(prefix: string) {
  const { s3, bucket } = client(await resolveDestination(null))
  const files: { id: string; size: number }[] = []
  let token: string | undefined
  try {
    do {
      const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }))
      for (const item of page.Contents ?? []) {
        if (item.Key && item.Size) files.push({ id: item.Key.slice(prefix.length), size: item.Size })
      }
      token = page.NextContinuationToken
      if (page.IsTruncated && !token) throw new Error('Inventário incompleto')
    } while (token)
    return files
  } finally {
    s3.destroy()
  }
}

export async function prepareCreatorUpload(userId: string, id: string, type: string, size: number) {
  const db = storageAdmin()
  const prefix = 'creator-panel/' + userId + '/files/'
  await cleanupStorage()
  const { data, error } = await db.from('creator_storage_inventory').select('user_id').eq('user_id', userId).maybeSingle()
  if (error) throw error
  const existing = data ? null : await inventory(prefix)
  const result = await db.rpc('reserve_creator_storage', {
    p_user_id: userId, p_file_id: id, p_size_bytes: size, p_existing: existing,
  })
  if (result.error) {
    if (result.error.message.includes('Limite')) return Response.json({ error: 'Limite de armazenamento atingido.' }, { status: 413 })
    if (result.error.code === '23505') return Response.json({ error: 'Arquivo já reservado.' }, { status: 409 })
    throw result.error
  }
  return Response.json({ url: await signR2Upload(prefix + id, type, size) })
}

export async function completeCreatorUpload(userId: string, key: string) {
  const db = storageAdmin()
  const { data, error } = await db.from('media_storage_reservations').select('id,size_bytes,state,expires_at')
    .eq('object_key', key).eq('user_id', userId).single()
  if (error || data.state === 'deleting') return new Response(null, { status: 409 })
  if (data.state === 'complete') return Response.json({ ok: true })
  const object = await statR2Object(key)
  if (object.ContentLength !== data.size_bytes) return new Response(null, { status: 409 })
  const updated = await db.from('media_storage_reservations').update({ state: 'complete' })
    .eq('id', data.id).eq('state', 'pending').gt('expires_at', new Date().toISOString()).select('id').single()
  if (updated.error) return new Response(null, { status: 409 })
  return Response.json({ ok: true })
}

export async function deleteCreatorFile(userId: string, key: string) {
  const db = storageAdmin()
  const { data, error } = await db.from('media_storage_reservations').update({ state: 'deleting' })
    .eq('object_key', key).eq('user_id', userId).select('id,expires_at').maybeSingle()
  if (error) throw error
  await deleteR2Object(key)
  // A signed PUT can still be replayed. Keep the quota until the URL expires.
  if (data && Date.parse(data.expires_at) <= Date.now()) {
    const removed = await db.from('media_storage_reservations').delete().eq('id', data.id).eq('state', 'deleting')
    if (removed.error) throw removed.error
  }
  return Response.json({ ok: true })
}
