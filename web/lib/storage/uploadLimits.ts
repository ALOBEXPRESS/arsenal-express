import type { AssetType } from '@/types/project'

export const MIB = 1024 * 1024
export const MAX_MEDIA_UPLOAD = 250 * MIB
export const MAX_MEDIA_UPLOAD_BY_TYPE: Record<AssetType, number> = {
  video: MAX_MEDIA_UPLOAD,
  audio: MAX_MEDIA_UPLOAD,
  image: 10 * MIB,
  asset: MAX_MEDIA_UPLOAD,
}
