import 'server-only'
import { storageAdmin } from './admin'
import { deleteR2Object } from './r2'

export async function cleanupStorage() {
  const admin = storageAdmin()
  const { data, error } = await admin.from('media_storage_reservations').select('id,object_key,destination_id,state,expires_at').in('state', ['pending', 'deleting']).lt('expires_at', new Date().toISOString()).order('expires_at').limit(30)
  if (error) throw error
  for (const row of data || []) {
    // Claim the expired upload before removing its object, so completion cannot race cleanup.
    const claim = await admin.from('media_storage_reservations').update({ state: 'deleting' })
      .eq('id', row.id).eq('state', row.state).eq('expires_at', row.expires_at).select('id').maybeSingle()
    if (claim.error) throw claim.error
    if (!claim.data) continue
    try {
      await deleteR2Object(row.object_key, row.destination_id)
    } catch {
      // Preserve the reservation and retry later without blocking other buckets.
      const { error } = await admin.from('media_storage_reservations')
        .update({ expires_at: new Date(Date.now() + 300_000).toISOString(), state: 'deleting' })
        .eq('id', row.id).eq('state', 'deleting').eq('expires_at', row.expires_at)
      if (error) throw error
      continue
    }
    const { error } = await admin.from('media_storage_reservations').delete().eq('id',row.id).in('state',['pending','deleting'])
    if (error) throw error
  }
}
