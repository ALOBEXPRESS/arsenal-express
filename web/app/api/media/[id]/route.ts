import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { storageAdmin } from '@/lib/storage/admin'
import { deleteR2Object } from '@/lib/storage/r2'

import { assetInProject } from '@/lib/projectMedia'
import { ownedFiles } from '@/lib/storage/ownedFiles'

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
  const { id } = await params
  const { data: asset } = await supabase.from('assets').select('id, project_id, library_user_id, storage_path, metadata').eq('id', id).single()
  if (!asset) return NextResponse.json({ error: 'Mídia não encontrada' }, { status: 404 })
  const { data: project } = await supabase.from('projects').select('id').eq('id', asset.project_id).eq('user_id', user.id).single()
  if (asset.library_user_id !== user.id && !project) return NextResponse.json({ error: 'Mídia não encontrada' }, { status: 404 })
  try {
    const projectId = new URL(request.url).searchParams.get('projectId')
    if (projectId !== null) {
      if (!assetInProject(asset, projectId)) {
        return NextResponse.json({ error: 'Mídia não encontrada neste projeto.' }, { status: 404 })
      }
      const file = (await ownedFiles(supabase)).find(file => file.id === id)
      if (!file) return NextResponse.json({ error: 'Mídia não encontrada.' }, { status: 404 })
      if (file.inUse) {
        return NextResponse.json({ error: 'Remova a mídia das sequências que a utilizam antes de excluir.' }, { status: 409 })
      }
    }
    if (asset.metadata?.storage_provider === 'r2') {
      const admin=storageAdmin()
      const {data:reservation}=await admin.from('media_storage_reservations').select('id,object_key,destination_id,expires_at').eq('asset_id',id).eq('user_id',user.id).single()
      if(!reservation) throw new Error('Mídia sem reserva autorizada')
      await deleteR2Object(reservation.object_key, reservation.destination_id)
      const {error}=await admin.from('media_storage_reservations').update({state:'deleting'}).eq('id',reservation.id)
      if(error) throw error
    }
    else {
      const { error } = await supabase.storage.from('media').remove([asset.storage_path])
      if (error) throw error
    }
    const { error } = await supabase.from('assets').delete().eq('id', id)
    if (error) throw error
    return NextResponse.json({ ok: true })
  } catch { return NextResponse.json({ error: 'Não foi possível remover a mídia.' }, { status: 503 }) }
}
