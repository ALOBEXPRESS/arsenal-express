'use client'
import { pitchPreservedClip } from '@/lib/audio/preservePitch'
import {sceneMixVolume} from '@/lib/narrationMix'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { FileDown, Music, Video, Loader2 } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { CapCutExportSheet } from '@/components/sync/CapCutExportSheet'
import { RenderSheet } from './RenderSheet'
import { audioBufferToWav } from '@/lib/audio/wav'
import { duckingRanges, scheduleMusicGain } from '@/lib/audio/ducking'
import { loadAssetAudio } from '@/lib/audio/loadAssetAudio'
import type { Asset, OutputFormat } from '@/types/project'

interface ExportMenuProps {
  outputFormat?: OutputFormat
  projectTitle: string
  timelines: any[] // TimelineInput with id
  activeSubId: string
  settings: any // SyncSettings
  extraAssets?: Asset[] // Extra assets (GIF, MOV, Lottie, stickers)
  disabled?: boolean
}

export function ExportMenu({ projectTitle, timelines, activeSubId, settings, extraAssets, disabled, outputFormat = 'auto' }: ExportMenuProps) {
  const [capCutOpen, setCapCutOpen] = useState(false)
  const [renderOpen, setRenderOpen] = useState(false)
  const [isExportingAudio, setIsExportingAudio] = useState(false)
  const exportingAudio = useRef(false)

  const handleExportAudio = async () => {
    // Mix narration + audio clips into a single WAV
    if (exportingAudio.current) return
    exportingAudio.current = true
    setIsExportingAudio(true)
    const toastId = toast.loading("Exportando áudio...", { description: "Preparando as faixas da timeline." })
    try {
      const chosen = timelines.find((t) => t.id === activeSubId) || timelines[0]
      if (!chosen) {
        toast.error('Nenhuma timeline encontrada', { id: toastId })
        return
      }

      // Create offline audio context to mix all audio
      const duration = Math.max(...chosen.timeline.map((s: any) => s.start + s.duration), ...(chosen.narration || []).map((s: any) => s.start + s.duration), ...(chosen.audioClips || []).map((s: any) => s.clip.start + s.clip.duration), 0)
      if (duration <= 0) { toast.error("Nenhum áudio disponível para exportar.", { id: toastId }); return }
      const sampleRate = 48000
      const audioCtx = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate)

      let audioCount = 0
      const decoded = new Map<string, AudioBuffer | null>()
      const load = async (asset: Asset | undefined, required = false) => {
        if (!asset) throw new Error('Uma faixa da sequência está sem arquivo de áudio disponível.')
        if (!decoded.has(asset.id)) {
          toast.loading('Exportando áudio...', { id: toastId, description: `Carregando áudio de ${asset.filename}…` })
          decoded.set(asset.id, await loadAssetAudio(asset, audioCtx))
        }
        const buffer = decoded.get(asset.id)!
        if (required && !buffer) throw new Error(`O arquivo "${asset.filename}" não contém uma faixa de áudio.`)
        return buffer
      }
      // Load and schedule narration segments
      for (const narr of chosen.narration || []) {
        try {
          const buffer = (await load(narr.asset, true))!
          const source = audioCtx.createBufferSource()
          source.buffer = buffer
          source.playbackRate.value = narr.speed || 1
          const gain = audioCtx.createGain()
          gain.gain.value = narr.volume ?? 1
          source.connect(gain).connect(audioCtx.destination)
          const offset = narr.in_point || 0
          source.start(narr.start, offset, Math.min(narr.duration * source.playbackRate.value, buffer.duration - offset))
          audioCount++
        } catch (err) {
          throw err
        }
      }

      for (const scene of chosen.timeline || []) {
        if (!scene.videoAsset) continue
        try {
          const buffer = await load(scene.videoAsset)
          if (!buffer) continue // Videos without an audio track are valid.
          const source = audioCtx.createBufferSource()
          source.buffer = buffer
          const prepared = await pitchPreservedClip(audioCtx, buffer, scene.trim || 0, scene.duration, scene.rate || 1)
          source.buffer = prepared.buffer
          const gain = audioCtx.createGain()
          const explicitVolume = scene.scene.metadata?.volume
          const voiceIntervals = scene.scene.metadata?.voice_mute_intervals as { start: number; end: number }[] | undefined
          const narration: {start:number;duration:number;volume?:number}[] = chosen.narration || []
          const points = [scene.start,scene.start+scene.duration,
            ...narration.flatMap(n=>[n.start,n.start+n.duration]),
            ...(voiceIntervals||[]).flatMap(v=>[scene.start+v.start,scene.start+v.end])]
          for (const time of [...new Set(points)].filter(t=>t>=scene.start&&t<=scene.start+scene.duration).sort((a,b)=>a-b)) {
            gain.gain.setValueAtTime(sceneMixVolume(time,scene.start,explicitVolume,narration,voiceIntervals),time)
          }
          source.connect(gain).connect(audioCtx.destination)
          const offset = scene.trim || 0
          if (offset < buffer.duration) { source.start(scene.start, prepared.offset, prepared.duration); audioCount++ }
        } catch (err) { throw err }
      }
      for (const { clip, asset } of chosen.audioClips || []) {
        try {
          const buffer = (await load(asset, true))!
          const source = audioCtx.createBufferSource(); source.buffer = buffer; source.playbackRate.value = clip.speed || 1
          const gain = audioCtx.createGain()
          scheduleMusicGain(gain.gain, clip, duckingRanges(clip, chosen.timeline || [], chosen.narration || []))
          source.connect(gain).connect(audioCtx.destination)
          const offset = clip.in_point || 0
          if (offset < buffer.duration) { source.start(clip.start, offset, Math.min(clip.duration * source.playbackRate.value, buffer.duration - offset)); audioCount++ }
        } catch (err) { throw err }
      }

      if (audioCount === 0) {
        toast.error('Os arquivos desta sequência não contêm faixas de áudio.', { id: toastId })
        return
      }

      // Render the mixed audio
      toast.loading("Exportando áudio...", { id: toastId, description: "Mixando e preparando o arquivo WAV." })
      const renderedBuffer = await audioCtx.startRendering()

      // Convert AudioBuffer to WAV (PCM)
      const wav = audioBufferToWav(renderedBuffer)
      const blob = new Blob([wav], { type: 'audio/wav' })
      const url = URL.createObjectURL(blob)

      // Download
      const a = document.createElement('a')
      a.href = url
      a.download = `${projectTitle.replace(/[^a-z0-9]/gi, '_')}_audio.wav`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      
      // Cleanup
      setTimeout(() => URL.revokeObjectURL(url), 100)

      toast.success('Áudio exportado', { id: toastId, description: 'O download do arquivo WAV foi iniciado.' })
    } catch (err) {
      console.error('Audio export failed:', err)
      toast.error('Erro ao exportar áudio', { id: toastId, description: err instanceof Error ? err.message : 'Erro desconhecido' })
    } finally {
      exportingAudio.current = false
      setIsExportingAudio(false)
    }
  }


  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button disabled={disabled}>
            {isExportingAudio ? <Loader2 className="animate-spin" /> : <FileDown />} {isExportingAudio ? "Exportando áudio..." : "Exportar"}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem onClick={() => setCapCutOpen(true)}>
            <Video className="mr-2 h-4 w-4" />
            Exportar CapCut
            <span className="ml-auto text-xs text-muted-foreground">Editar</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleExportAudio} disabled={isExportingAudio}>
            {isExportingAudio ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Music className="mr-2 h-4 w-4" />
            )}
            {isExportingAudio ? 'Exportando...' : 'Exportar Áudio'}
            <span className="ml-auto text-xs text-muted-foreground">.wav</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setRenderOpen(true)}>
            <Video className="mr-2 h-4 w-4" />
            Renderizar e Exportar
            <span className="ml-auto text-xs text-muted-foreground">.mp4</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <CapCutExportSheet
        open={capCutOpen}
        onOpenChange={setCapCutOpen}
        projectTitle={projectTitle}
        timelines={timelines}
        activeSubId={activeSubId}
        settings={settings}
        defaultFormat={outputFormat}
        extraAssets={extraAssets}
      />

      <RenderSheet
        transitionDuration={settings?.transition?.duration}
        outputFormat={outputFormat}
        open={renderOpen}
        onOpenChange={setRenderOpen}
        projectTitle={projectTitle}
        timelines={timelines}
        activeSubId={activeSubId}
      />
    </>
  )
}
