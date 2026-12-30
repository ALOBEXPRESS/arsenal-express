'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { TimedScene } from '@/lib/timeline'
import type { Tracks } from '@/lib/hooks/useTracks'
import type { Scene } from '@/types/project'
import { readApiJson } from '@/lib/readApiJson'
import { resolveSceneOrder, speechInCut } from '@/lib/sceneOrder'
import { loadR2Urls } from '@/lib/storage/loadR2Urls'
import { transcribeAsset } from '@/lib/transcription'

type Proposal = { order: string[]; summary: string; uncertain: string[] }
type Evidence = { id: string; name: string; speech: string; frame?: string }
const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((id, index) => id === b[index])

export async function frameInCut(item: TimedScene, source?: string): Promise<string | undefined> {
  if (!source && !item.videoAsset?.url) return undefined
  const video = document.createElement('video')
  video.crossOrigin = 'anonymous'
  video.muted = true
  video.preload = 'auto'
  return new Promise(resolve => {
    let settled = false
    const finish = (frame?: string) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      video.onloadeddata = video.onseeked = video.onerror = null
      video.removeAttribute('src')
      video.load()
      resolve(frame)
    }
    const capture = () => {
      try {
        const canvas = document.createElement('canvas')
        const ratio = Math.min(1, 256 / Math.max(video.videoWidth, video.videoHeight))
        canvas.width = Math.max(1, Math.round(video.videoWidth * ratio))
        canvas.height = Math.max(1, Math.round(video.videoHeight * ratio))
        canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
        const frame = canvas.toDataURL('image/jpeg', 0.65)
        finish(frame.startsWith('data:image/jpeg;base64,') && frame.length <= 48000 ? frame : undefined)
      } catch { finish() }
    }
    const timer = setTimeout(() => finish(), 12000)
    video.onerror = () => finish()
    video.onseeked = capture
    video.onloadeddata = () => {
      const at = Math.max(0, Math.min(video.duration - 0.05, item.trim + item.duration * item.rate / 2))
      if (Math.abs(at - video.currentTime) < 0.05) capture()
      else video.currentTime = at
    }
    video.src = source || item.videoAsset!.url
  })
}

function ProposalPlayer({ items, start, onClose }: { items: TimedScene[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(start)
  const [failure, setFailure] = useState(false)
  const item = items[index]
  const finish = () => index + 1 < items.length ? setIndex(index + 1) : onClose()
  useEffect(() => {
    if (!item?.imageAsset || failure) return
    const timer = window.setTimeout(() => index + 1 < items.length ? setIndex(index + 1) : onClose(), item.duration * 1000)
    return () => window.clearTimeout(timer)
  }, [index, item, items.length, failure, onClose])
  if (!item) return null
  return <div className="space-y-2">
    <div className="flex items-center justify-between">Prévia · Cena {index + 1} de {items.length}
      <Button variant="outline" size="sm" onClick={onClose}>Parar prévia</Button></div>
    {failure ? <p role="alert">Não foi possível reproduzir a mídia desta cena.</p> : item.imageAsset
      ? <img src={item.imageAsset.url} alt={'Cena ' + (index + 1)} className="h-52 w-full object-contain" onError={() => setFailure(true)} />
      : <video key={item.scene.id} src={item.videoAsset?.url} autoPlay controls playsInline className="h-52 w-full bg-black"
          onLoadedMetadata={event => { event.currentTarget.currentTime = item.trim; event.currentTarget.playbackRate = item.rate }}
          onTimeUpdate={event => { if (event.currentTarget.currentTime >= item.trim + item.duration * item.rate) finish() }}
          onEnded={finish} onError={() => setFailure(true)} />}
  </div>
}


export function OrganizeScenesButton({ timeline, tracks, disabled, onReorder }: {
  timeline: TimedScene[]
  tracks: Tracks
  disabled: boolean
  onReorder: (scenes: Scene[]) => Promise<unknown>
}) {
  const [open, setOpen] = useState(false)
  const [progress, setProgress] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [playing, setPlaying] = useState<number | null>(null)
  const [preview, setPreview] = useState<{ plan: Proposal; evidence: Evidence[]; signature: string; failed: number }>()
  const [undo, setUndo] = useState<{ before: string[]; after: string[] }>()
  const running = useRef(false)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const scenes = timeline.map(item => item.scene)
  const order = scenes.map(scene => scene.id)
  const signature = JSON.stringify([timeline.map(t => [t.scene.id, t.videoAsset?.id, t.imageAsset?.id, t.start, t.duration, t.trim, t.rate]), tracks.narrationTrack])
  const current = useRef(signature)
  current.current = signature
  const stale = preview?.signature !== signature

  async function analyze() {
    if (running.current) return
    running.current = true
    setPreview(undefined)
    setError('')
    setProgress('Preparando cenas…')
    const cache = new Map<string, ReturnType<typeof transcribeAsset>>()
    let failed = 0
    async function speech(id: string, offset: number, duration: number, rate: number) {
      if (!cache.has(id)) cache.set(id, transcribeAsset(id))
      try {
        return speechInCut((await cache.get(id)!).segments, offset, duration, rate)
      } catch {
        failed++
        return ''
      }
    }
    try {
      // Avoid reusing video responses cached without a CORS Origin by the timeline.
      const fresh = await loadR2Urls(timeline.flatMap(t => t.videoAsset?.metadata?.storage_provider === 'r2' ? [t.videoAsset.id] : []))
      const evidence: Evidence[] = []
      for (let index = 0; index < timeline.length; index++) {
        if (!live.current || current.current !== signature) throw new Error('A sequência mudou. Gere outra proposta.')
        const item = timeline[index]
        setProgress(`Analisando cena ${index + 1}/${timeline.length}…`)
        const [spoken, frame] = await Promise.all([
          item.videoAsset ? speech(item.videoAsset.id, item.trim, item.duration, item.rate) : '',
          frameInCut(item, fresh.get(item.videoAsset?.id || '')),
        ])
        evidence.push({
          id: item.scene.id,
          name: (item.videoAsset?.filename || item.imageAsset?.filename || `Cena ${index + 1}`).slice(0, 300),
          speech: spoken || item.scene.narration_text?.slice(0, 2500) || '',
          frame,
        })
      }
      const narration: string[] = []
      for (const track of [...tracks.narrationTrack].sort((a, b) => a.start - b.start)) {
        if (!live.current || current.current !== signature) throw new Error('A sequência mudou. Gere outra proposta.')
        if ((track.volume ?? 1) > 0) narration.push(await speech(track.asset_id, track.in_point || 0, track.duration, track.speed || 1))
      }
      if (!live.current || current.current !== signature) throw new Error('A sequência mudou. Gere outra proposta.')
      if (!evidence.some(scene => scene.speech || scene.frame) && !narration.some(Boolean)) {
        throw new Error('As mídias não forneceram falas ou quadros. Confira se os clipes carregam e se a chave OpenAI está ativa.')
      }
      setProgress('Montando a proposta…')
      const response = await fetch('/api/scenes/organize', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenes: evidence, narration: narration.join('\n').slice(0, 10000) }),
      })
      const plan: Proposal = await readApiJson(response, 'Falha ao organizar cenas.')
      resolveSceneOrder(evidence, plan.order)
      if (current.current !== signature) throw new Error('A sequência mudou. Gere outra proposta.')
      if (live.current) setPreview({ plan, evidence, signature, failed })
    } catch (cause) {
      if (live.current) setError(cause instanceof Error ? cause.message : 'Falha ao analisar as cenas.')
    } finally {
      running.current = false
      if (live.current) setProgress('')
    }
  }

  function move(index: number, delta: number) {
    setPlaying(null)
    setPreview(previous => {
      if (!previous) return previous
      const order = [...previous.plan.order]
      const target = index + delta
      if (target < 0 || target >= order.length) return previous
      const [id] = order.splice(index, 1)
      order.splice(target, 0, id)
      return { ...previous, plan: { ...previous.plan, order } }
    })
  }

  async function apply(next: string[], restoring = false) {
    if (running.current || disabled || saving) return
    running.current = true
    setSaving(true)
    try {
      await onReorder(resolveSceneOrder(scenes, next))
      if (!live.current) return
      setUndo(restoring ? undefined : { before: order, after: next })
      setPreview(undefined)
      setOpen(false)
      toast.success(restoring ? 'Ordem anterior restaurada.' : 'Ordem das cenas aplicada.')
    } catch {
      toast.error('Não foi possível salvar a ordem das cenas.')
    } finally {
      running.current = false
      if (live.current) setSaving(false)
    }
  }

  return <>
    <Button variant="outline" size="sm" disabled={disabled || order.length < 2 || order.length > 60}
      onClick={() => { setPlaying(null); setOpen(true); if (!preview || stale) void analyze() }}>
      Organizar Cenas (IA)
    </Button>
    {undo && sameOrder(order, undo.after) && <Button variant="ghost" size="sm" disabled={disabled || saving}
      onClick={() => void apply(undo.before, true)}>Desfazer organização</Button>}
    <Dialog open={open} onOpenChange={value => { setOpen(value); setPlaying(null) }}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Organizar Cenas (IA)</DialogTitle>
          <DialogDescription>Revise a proposta antes de mudar a sequência. Faixas de áudio e sobreposições ficam nas posições atuais. Confira a sincronia depois de aplicar.</DialogDescription>
        </DialogHeader>
        {progress && <p role="status">{progress}</p>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {preview && <>
          <p className="text-sm">Justificativa da IA · {preview.plan.summary}</p>
          {preview.failed > 0 && <p className="text-muted-foreground">Houve {preview.failed} trechos sem transcrição disponível. Confira os encaixes pela imagem.</p>}
          {stale && <p role="alert">A sequência mudou. Gere outra proposta antes de aplicar.</p>}
          {playing !== null && !stale && <ProposalPlayer key={playing} items={preview.plan.order.flatMap(id => timeline.filter(t => t.scene.id === id))} start={playing} onClose={() => setPlaying(null)} />}
          <Button variant="outline" disabled={stale} onClick={() => setPlaying(0)}>Reproduzir proposta</Button>
          <ol className="max-h-[45vh] space-y-2 overflow-y-auto">
            {resolveSceneOrder(preview.evidence, preview.plan.order).map((item, index) => (
              <li key={item.id} className="flex items-center gap-3 rounded border border-border p-2">
                <Button variant="outline" size="sm" disabled={stale} aria-label={"Reproduzir cena " + (index + 1)} onClick={() => setPlaying(index)}>▶</Button>
                {item.frame && <img src={item.frame} alt="" className="h-12 w-16 shrink-0 rounded object-cover" />}
                <div className="min-w-0 flex-1">
                  <p className="break-all text-sm">{index + 1}. {item.name}</p>
                  <p className="text-xs text-muted-foreground">Cena original {preview.evidence.indexOf(item) + 1}
                    {preview.plan.uncertain.includes(item.id) && ' · Posição incerta'}</p>
                  {item.speech && <p className="line-clamp-2 text-xs">{item.speech}</p>}
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button variant="outline" size="sm" aria-label={'Subir cena ' + (index + 1)} disabled={saving || stale || index === 0} onClick={() => move(index, -1)}>↑</Button>
                  <Button variant="outline" size="sm" aria-label={'Descer cena ' + (index + 1)} disabled={saving || stale || index === order.length - 1} onClick={() => move(index, 1)}>↓</Button>
                </div>
              </li>
            ))}
          </ol>
        </>}
        <div className="flex justify-end gap-2">
          {(error || stale) && <Button variant="outline" disabled={!!progress || saving} onClick={() => void analyze()}>Gerar nova proposta</Button>}
          <Button variant="outline" onClick={() => setOpen(false)}>Fechar</Button>
          {preview && <Button disabled={disabled || saving || stale || sameOrder(order, preview.plan.order)}
            onClick={() => void apply(preview.plan.order)}>Aplicar ordem</Button>}
        </div>
      </DialogContent>
    </Dialog>
  </>
}
