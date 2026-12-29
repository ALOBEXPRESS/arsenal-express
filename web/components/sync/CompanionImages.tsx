'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { frameInCut } from '@/components/editor/OrganizeScenesButton'
import { compareMediaNames } from "@/lib/mediaOrder"
import { fullNarration, mapPhotos, type Match } from '@/lib/companionImages'
import { assetInSequence } from '@/lib/subprojects'
import { totalDuration, type TimedScene } from '@/lib/timeline'
import { transcribeAsset } from '@/lib/transcription'
import { loadR2Urls } from '@/lib/storage/loadR2Urls'
import { readApiJson } from '@/lib/readApiJson'
import { createClient } from '@/lib/supabase/client'
import type { Asset, NarrationSegment } from '@/types/project'

async function photo(asset: Asset, url?: string): Promise<string> {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = asset.metadata?.thumbnail || url || asset.url
  await img.decode()
  const canvas = document.createElement('canvas')
  const ratio = Math.min(1, 256 / Math.max(img.width, img.height))
  canvas.width = Math.max(1, Math.round(img.width * ratio))
  canvas.height = Math.max(1, Math.round(img.height * ratio))
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.65)
}

type Pair = Match & { asset: Asset; frame: string; chosen: boolean }

export function CompanionImages({ projectId, subId, timeline, narration, assets, busy }: {
  projectId: string; subId: string; timeline: TimedScene[]; narration: NarrationSegment[]; assets: Asset[]; busy: boolean
}) {
  const cache = useQueryClient()
  const [progress, setProgress] = useState('')
  const [motion, setMotion] = useState('zoom_suave')
  const [count, setCount] = useState(5)
  const [excluded, setExcluded] = useState<string[]>([])
  const [plan, setPlan] = useState<{ signature: string; pairs: Pair[] }>()
  const voice = fullNarration(narration, assets, totalDuration(timeline))
  const photos = assets.filter(a => a.project_id === projectId && a.type === 'image' && assetInSequence(a, subId)).sort((a,b) => compareMediaNames(a.filename,b.filename))
  const selected = photos.filter(a => !excluded.includes(a.id))
  const videos = timeline.filter(t => t.videoAsset)
  const max = Math.max(0, Math.min(30, videos.length - 1, selected.length))
  const limit = Math.min(max, count)
  const snapshot = timeline.map(t => [t.scene.id, t.scene.updated_at, t.scene.video_asset_id])
  const signature = JSON.stringify([snapshot, narration, selected.map(a => a.id), limit])
  const pairs = plan?.signature === signature ? plan.pairs : []
  const chosen = pairs.filter(p => p.chosen)

  async function analyze() {
    if (!voice || !limit) return
    setPlan(undefined)
    setProgress('Preparando imagens…')
    try {
      const urls = await loadR2Urls([...selected, ...videos.map(v => v.videoAsset!)]
        .filter(a => a.metadata?.storage_provider === 'r2').map(a => a.id))
      const images: string[] = []
      for (const a of selected) images.push(await photo(a, urls.get(a.id)))
      const frames: { id: string; frame: string }[] = []
      for (const item of videos) {
        setProgress('Lendo vídeo ' + (frames.length + 1) + ' de ' + videos.length + '…')
        const frame = await frameInCut(item, urls.get(item.videoAsset!.id)) || item.videoAsset?.metadata?.thumbnail
        if (!frame) throw Error('Quadro indisponível na cena ' + (item.index + 1))
        frames.push({ id: item.scene.id, frame })
      }
      setProgress('Lendo a narração…')
      await transcribeAsset(voice.asset_id)
      const controller = new AbortController()
      async function request(body: Record<string, unknown>) {
        const response = await fetch('/api/scenes/companion', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
          body: JSON.stringify({ projectId, subId, audioId: voice!.asset_id, ...body }),
        })
        return readApiJson(response, 'Falha ao comparar imagens')
      }
      try {
        const descriptions = await mapPhotos(images, async (photo, i) => {
          setProgress('1/3 · Descrevendo foto ' + (i+1) + '/' + images.length)
          return (await request({ stage: 'describe', photo })).description as string
        })
        setProgress('2/3 · Cruzando fotos e narração…')
        const { matches }: { matches: Match[] } = await request({ stage: 'match', frames, descriptions, limit })
        const checked = await mapPhotos(matches, async (m, i) => {
          setProgress('3/3 · Conferindo troca ' + (i+1) + '/' + matches.length)
          const sceneId = timeline[m.scene - 1].scene.id
          const frame = frames.find(f => f.id === sceneId)!.frame
          const review = await request({ stage: 'verify', sceneId, frame, photo: images[m.image - 1] })
          return { ...m, chosen: review.approved, reason: review.reason, asset: selected[m.image - 1], frame }
        })
        const pairs = checked.filter(p => p.chosen).sort((a,b) => a.scene - b.scene)
        setPlan({ signature, pairs })
        if (!pairs.length) toast.info('Nenhuma troca passou pela revisão visual.')
      } finally { controller.abort() }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao analisar cenas.')
    } finally { setProgress('') }
  }

  async function apply() {
    if (!voice || !chosen.length) return
    setProgress('Aplicando imagens…')
    try {
      const { error } = await createClient().rpc('apply_companion_images', {
        p_project: projectId, p_sub: subId, p_track: narration, p_snapshot: snapshot, p_motion: motion,
        p_changes: chosen.map(p => ({
          scene_id: timeline[p.scene - 1].scene.id, image_id: p.asset.id, duration: timeline[p.scene - 1].duration,
        })),
      })
      if (error) throw Error(error.message)
      setPlan(undefined)
      await cache.invalidateQueries({ queryKey: ['scenes', projectId] })
      toast.success('Imagens aplicadas na faixa Mídia. Os vídeos continuam na biblioteca.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Falha ao aplicar imagens.')
    } finally { setProgress('') }
  }

  return <section className="space-y-3 rounded-xl border border-border bg-surface-2/60 p-4 text-[13px]">
    <h3 className="font-semibold">Imagens de acompanhamento</h3>
    <p className="text-xs text-muted-foreground">{!voice
      ? 'Somente leitura. Adicione um áudio audível na faixa Narração, do início ao fim da sequência.'
      : !photos.length ? 'Importe fotos ou um ZIP em Mídias → Imagem.'
      : videos.length < 2 ? 'São necessários dois vídeos para manter pelo menos um na montagem.'
      : 'A OpenAI descreve cada foto, compara com a narração e revisa cada troca. São várias chamadas pagas. Revise antes de aplicar.'}</p>
    <fieldset disabled={!voice || busy || !!progress} className="min-w-0 space-y-3 disabled:opacity-60">
      {!!photos.length && <details open>
        <summary className="cursor-pointer">Fotos selecionadas ({selected.length}/{photos.length})</summary>
        <button className="my-2 underline" type="button" onClick={() => setExcluded(selected.length ? photos.map(a => a.id) : [])}>
          {selected.length ? 'Desmarcar todas' : 'Selecionar todas'}
        </button>
        <div className="grid max-h-48 grid-cols-4 gap-2 overflow-y-auto">
          {photos.map((a,i) => <label key={a.id} className="relative cursor-pointer" title={a.filename}>
            <img loading="lazy" className="h-20 w-full rounded object-cover" src={a.metadata?.thumbnail || a.url} alt={a.filename}/>
            <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 text-xs text-white">{i+1}</span>
            <input className="absolute left-1 top-1" type="checkbox" aria-label={a.filename} checked={!excluded.includes(a.id)}
              onChange={e => setExcluded(e.target.checked ? excluded.filter(id => id !== a.id) : [...excluded, a.id])}/>
          </label>)}
        </div>
      </details>}
      {max > 0 && <div className="grid grid-cols-2 gap-3">
        <label>Máximo de trocas
          <select className="mt-1 block w-full rounded border bg-background p-2" value={limit} onChange={e => setCount(Number(e.target.value))}>
            {Array.from({ length: max }, (_,i) => <option key={i}>{i+1}</option>)}
          </select>
        </label>
        <label>Movimento
          <select className="mt-1 block w-full rounded border bg-background p-2" value={motion} onChange={e => setMotion(e.target.value)}>
            <option value="zoom_suave">Zoom suave</option><option value="zoom_out">Afastamento</option>
            <option value="pan">Panorâmica</option><option value="none">Sem movimento</option>
          </select>
        </label>
      </div>}
      {max > 0 && (selected.length > 60 || videos.length > 60 ? <p>Use até 60 fotos e 60 vídeos por análise.</p> :
        <Button type="button" variant="outline" disabled={!limit} onClick={analyze}>{progress || 'Sugerir trocas com IA'}</Button>)}
      {!!pairs.length && <>
        <p>Prévia · Cada foto ocupa o tempo exato do vídeo na faixa Mídia.</p>
        {pairs.map(p => <label key={p.scene} className="flex items-center gap-2 border-t pt-2">
          <input type="checkbox" checked={p.chosen} onChange={() => setPlan({ signature, pairs: pairs.map(q => q === p ? {...q, chosen: !q.chosen} : q) })}/>
          <img className="h-16 w-12 object-contain" src={p.frame} alt="Vídeo"/>→
          <img className="h-16 w-12 object-contain" src={p.asset.metadata?.thumbnail || p.asset.url} alt={p.asset.filename}/>
          <span className="text-xs"><strong>Cena {p.scene} · Foto {photos.findIndex(a => a.id === p.asset.id) + 1} · {timeline[p.scene-1].duration.toFixed(2)} s</strong><br/>{p.reason}</span>
        </label>)}
        <Button type="button" disabled={!chosen.length} onClick={apply}>Aplicar selecionadas ({chosen.length})</Button>
      </>}
    </fieldset>
  </section>
}
