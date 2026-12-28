import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { storageAdmin } from '@/lib/storage/admin'

export async function tiktokAccess() {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return null
  const { data: access } = await db.rpc('system_access_status')
  if (!access?.allowed) return null
  if (!access.isAdmin) {
    const { data: permitted } = await db.rpc('has_feature_access', {
      p_user_id: user.id, p_feature: 'tiktok_scheduler',
    })
    if (!permitted) return null
  }
  return { user, isAdmin: !!access.isAdmin, db: storageAdmin() }
}
