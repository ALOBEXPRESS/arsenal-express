'use client'

import { useState } from 'react'
import { Library, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { useAssets, useDeleteAsset } from '@/lib/hooks/useAssets'
import { assetInProject } from '@/lib/projectMedia'

export function ManageProjectAssets({ projectId }: { projectId: string }) {
  const { data = [], isPending, isError, refetch } = useAssets(projectId)
  const deletion = useDeleteAsset(projectId)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const assets = data.filter(asset =>
    assetInProject(asset, projectId) &&
    (asset.is_favorite || (asset.type === 'audio' && (asset.library_user_id || asset.metadata?.shared_audio === true)))
  )
  const selected = assets.find(asset => asset.id === selectedId)

  async function remove() {
    if (!selected || deletion.isPending) return
    try {
      await deletion.mutateAsync(selected)
      setSelectedId(null)
      toast.success('Mídia excluída.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível excluir a mídia.')
    }
  }

  return (
    <Dialog onOpenChange={open => { if (!open) setSelectedId(null) }}>
      <DialogTrigger asChild>
        <Button variant="outline"><Library />Gerenciar Assets</Button>
      </DialogTrigger>
      <DialogContent className="w-[calc(100%-2rem)] max-w-xl">
        <DialogTitle>Gerenciar Assets</DialogTitle>
        <DialogDescription>Favoritos e áudios fixados disponíveis nas sequências deste projeto.</DialogDescription>
        {isPending ? <p role="status">Carregando mídias…</p> : isError ? (
          <div className="space-y-2">
            <p role="alert">Não foi possível carregar as mídias.</p>
            <Button variant="outline" onClick={() => void refetch()}>Tentar novamente</Button>
          </div>
        ) : assets.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum favorito ou áudio fixado neste projeto.</p> : (
          <ul className="max-h-[45vh] divide-y divide-border overflow-y-auto">
            {assets.map(asset => (
              <li key={asset.id} className="flex items-center justify-between gap-3 py-2 pr-1">
                <div className="min-w-0">
                  <p className="break-words text-sm">{asset.filename}</p>
                  <p className="text-xs text-muted-foreground">{asset.is_favorite ? 'Favorito' : 'Áudio fixado'}</p>
                </div>
                <Button variant="ghost" size="sm" disabled={deletion.isPending}
                  aria-label={`Excluir ${asset.filename}`} onClick={() => setSelectedId(asset.id)}>
                  <Trash2 />Excluir
                </Button>
              </li>
            ))}
          </ul>
        )}
        {selected && (
          <div className="space-y-3 rounded-lg border border-destructive/40 p-3">
            <p className="break-words text-sm">Excluir permanentemente “{selected.filename}” da biblioteca?</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" disabled={deletion.isPending} onClick={() => setSelectedId(null)}>Manter</Button>
              <Button variant="destructive" disabled={deletion.isPending} onClick={() => void remove()}>
                {deletion.isPending ? 'Excluindo…' : 'Confirmar exclusão'}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
