import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { gsap } from 'gsap'
import { Film } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import type { Asset, Scene } from '@/types/project'

function LoadingCover() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!ref.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const pulse = gsap.to(ref.current, { opacity: 0.35, duration: 0.8, repeat: -1, yoyo: true })
    return () => { pulse.kill() }
  }, [])
  return <div ref={ref} role="status" aria-label="Carregando capa" className="absolute inset-0 bg-track-video/25"/>
}

function CoverTile({ thumbnail, asset, loading }: { thumbnail?: string, asset?: Asset, loading: boolean }) {
  const [failed, setFailed] = useState('')
  const [ready, setReady] = useState('')
  const [brokenMedia, setBrokenMedia] = useState('')
  const image = thumbnail && thumbnail !== failed ? thumbnail : asset?.type === 'image' && asset.url !== brokenMedia ? asset.url : ''
  const video = !image && asset?.type === 'video' && asset.url !== brokenMedia ? asset.url : ''
  const src = image || video
  return <div className="relative flex h-full min-w-0 flex-1 items-center justify-center">
    {image ? <img src={image} alt="" decoding="async" className="h-full w-full object-cover" onLoad={() => setReady(image)} onError={() => image === thumbnail ? setFailed(image) : setBrokenMedia(image)}/> :
      video ? <video src={video + '#t=0.1'} muted playsInline preload="metadata" className="h-full w-full object-cover" onLoadedData={() => setReady(video)} onError={() => setBrokenMedia(video)}/> :
      <Film className="h-6 w-6 text-track-video"/>}
    {(src ? ready !== src : loading) && <LoadingCover/>}
  </div>
}

export function SequenceCover({ scenes, assets, pending, scenesPending }: { scenes: Scene[], assets: Map<string, Asset>, pending: boolean, scenesPending: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect() }
    }, { rootMargin: '180px' })
    if (ref.current) observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  const ids = Array.from(new Set(scenes.map(s => s.media_type === 'still_image' ? s.image_asset_id || s.video_asset_id : s.video_asset_id || s.image_asset_id).filter((id): id is string => !!id))).slice(0, 3)
  const { data } = useQuery({
    queryKey: ['sequence-cover', ids],
    enabled: visible && ids.length > 0 && pending,
    staleTime: 300000,
    queryFn: async ({ signal }) => {
      const result = await createClient().from('assets').select('id,thumbnail:metadata->>thumbnail').in('id', ids).abortSignal(signal)
      if (result.error) throw result.error
      return Object.fromEntries(result.data.map(row => [row.id, row.thumbnail]))
    },
  })
  return <div ref={ref} className="relative mb-3 flex h-28 gap-1 overflow-hidden rounded-lg bg-surface-0">
    {visible && ids.length ? ids.map(id => <CoverTile key={id} asset={assets.get(id)} thumbnail={assets.get(id)?.metadata?.thumbnail || data?.[id]} loading={pending}/>) :
      visible && !scenesPending ? <Film className="m-auto h-6 w-6 text-track-video"/> : visible ? <LoadingCover/> : null}
  </div>
}
