import { useQuery } from '@tanstack/react-query'
import type { Asset } from '@/types/project'
import { capture } from './videoThumbnail'

export function useSceneThumbnail(asset: Asset | undefined, time: number, enabled = true) {
  const frame = useQuery({
    queryKey: ['scene-thumbnail', asset?.id, time, asset?.url],
    enabled: enabled && asset?.type === 'video' && !!asset.url,
    staleTime: Infinity,
    retry: 1,
    queryFn: async () => {
      const image = await capture(asset!.url!, false, time)
      if (!image) throw Error('Quadro indisponível')
      return image
    },
  })
  return frame.data || asset?.metadata?.thumbnail || (asset?.type === 'image' ? asset.url : undefined)
}
