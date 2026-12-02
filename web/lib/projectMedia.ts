import type { Asset } from '@/types/project'

/** Older shared files retain their original project in the storage key. */
export function assetInProject(
  asset: Pick<Asset, 'id' | 'project_id' | 'storage_path' | 'metadata'>,
  projectId: string,
  referenced: Set<string> = new Set()
) {
  if (asset.project_id === projectId || referenced.has(asset.id)) return true
  if (asset.project_id) return false
  const origin = asset.metadata?.library_project_id
  if (origin) return origin === projectId
  const parts = asset.storage_path.split('/')
  return parts[asset.metadata?.storage_provider === 'r2' ? 1 : 0] === projectId
}
