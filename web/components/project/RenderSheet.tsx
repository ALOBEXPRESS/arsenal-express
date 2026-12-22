'use client'

import { useState, useMemo, useEffect, useRef } from 'react'
import { ExportPreview } from './ExportPreview'
import { Video, Download, Loader2, AlertCircle } from 'lucide-react'
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Progress } from '@/components/ui/progress'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { renderMp4, type RenderOptions, type RenderInput } from '@/lib/render/mp4'
import type { OutputFormat } from '@/types/project'
import type { TimelineInput } from '@/lib/capcut/draft'

interface RenderSheetProps {
  transitionDuration?: number
  outputFormat?: OutputFormat
  open: boolean
  onOpenChange: (open: boolean) => void
  projectTitle: string
  timelines: (TimelineInput & { id: string })[]
  activeSubId: string
}

type PresetKey = '720p' | '1080p'

const PRESETS: Record<PresetKey, { label: string; width: number; height: number; fps: number }> = {
  '720p': { label: '720p (HD, mais rápido)', width: 1280, height: 720, fps: 30 },
  '1080p': { label: '1080p (Full HD)', width: 1920, height: 1080, fps: 30 },
}

export function RenderSheet({ open, onOpenChange, projectTitle, timelines, activeSubId, transitionDuration, outputFormat = 'auto' }: RenderSheetProps) {
  const chosen = timelines.find((t) => t.id === activeSubId) || timelines[0]

  // Auto-detect format from first scene
  const firstScene = chosen?.timeline[0]
  const firstAsset = firstScene?.videoAsset || firstScene?.imageAsset
  const srcWidth = Number(firstAsset?.metadata?.width) || 1920
  const srcHeight = Number(firstAsset?.metadata?.height) || 1080
  const isVertical = outputFormat === '9:16' || (outputFormat === 'auto' && srcHeight > srcWidth)

  // Auto-select output format based on source orientation
  const autoPreset: PresetKey = '1080p'
  const outputPresets = Object.fromEntries(Object.entries(PRESETS).map(([key, value]) => [key, { ...value, width: outputFormat === '1:1' ? value.height : isVertical ? value.height : value.width, height: outputFormat === '1:1' ? value.height : isVertical ? value.width : value.height }])) as typeof PRESETS

  const [preset, setPreset] = useState<PresetKey>(autoPreset)
  const renderJob = useRef<AbortController | null>(null)
  const [rendering, setRendering] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [resultUrl, setResultUrl] = useState<string | null>(null)
  const [resultFilename, setResultFilename] = useState('')

  const renderInput = useMemo<RenderInput>(() => ({
    transitionDuration,
    adjustments: chosen?.adjustments,
    timeline: chosen?.timeline || [],
    narration: (chosen?.narration || []).map(n=>({...n,asset_id:n.asset.id})),
    audioClips: (chosen?.audioClips || []).map(({clip,asset})=>({...clip,asset})),
    overlays: [...(chosen?.overlays || []).map(({clip,asset})=>({...clip,asset})),...(chosen?.textOverlays || [])],
    duration: Math.max(...(chosen?.timeline || []).map(s=>s.start+s.duration),...(chosen?.narration || []).map(n=>n.start+n.duration),...(chosen?.audioClips || []).map(({clip})=>clip.start+clip.duration),0),
  }),[chosen,transitionDuration])
  useEffect(()=>{setResultUrl(null)},[preset,chosen,outputFormat,open])
  useEffect(()=>()=>{if(resultUrl)URL.revokeObjectURL(resultUrl)},[resultUrl])
  useEffect(() => {
    if (!open) renderJob.current?.abort()
    return () => renderJob.current?.abort()
  }, [open])
  if (!chosen) return null

  const handleRender = async () => {
    if (renderJob.current) return
    const job = new AbortController()
    renderJob.current = job
    // Keep the sequence name attached to this render, including repeat downloads.
    const filename = `${(chosen.name || projectTitle || 'Sequência').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().replace(/[. ]+$/, '') || 'Sequência'}.mp4`
    setRendering(true)
    setProgress(0)
    setError(null)
    setResultUrl(null)

    try {
      const config = outputPresets[preset]

      const options: RenderOptions = {
        width: config.width,
        height: config.height,
        frameRate: config.fps,
        videoCodec: 'avc',
        videoQuality: preset === '1080p' ? 8_000_000 : 4_000_000,
        audioCodec: 'aac',
        audioQuality: 128_000, // 128 kbps
        signal: job.signal,
        onProgress: (p) => { if (!job.signal.aborted) setProgress(Math.floor(p * 100)) },
      }

      const mp4 = await renderMp4(renderInput, options)

      if (job.signal.aborted) return
      // Create download (force cast to BlobPart - mp4 is already Uint8Array from mediabunny)
      const blob = new Blob([mp4 as unknown as BlobPart], { type: 'video/mp4' })
      const url = URL.createObjectURL(blob)
      setResultUrl(url)
      setResultFilename(filename)

      // Auto-download
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.click()
    } catch (err) {
      if (job.signal.aborted) return
      console.error('Render failed:', err)
      setError(err instanceof Error ? err.message : 'Erro desconhecido')
    } finally {
      renderJob.current = null
      setRendering(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto px-6 py-8 sm:max-w-xl">
        {/* Header */}
        <div className="space-y-2">
          <SheetTitle className="flex items-center gap-2 font-display text-xl">
            <Video className="h-5 w-5" />
            Renderizar e Exportar
          </SheetTitle>
          <SheetDescription>
            Gera um arquivo MP4 pronto pra usar, com áudio e efeitos aplicados.
          </SheetDescription>
        </div>

        <div className="mt-8 space-y-6">
          {open && !rendering && <ExportPreview key={activeSubId} input={renderInput} width={outputPresets[preset].width} height={outputPresets[preset].height} resultUrl={resultUrl} />}
          {/* Source format indicator */}
          <div className="rounded-lg border border-border bg-surface-2/50 p-4">
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Formato detectado dos clipes
            </p>
            <p className="font-mono text-lg font-semibold text-foreground">
              {srcWidth}×{srcHeight}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {isVertical ? 'Vertical (9:16)' : 'Horizontal (16:9)'}
            </p>
          </div>

          {/* Output quality selector */}
          <div className="space-y-2">
            <Label htmlFor="quality-select" className="text-sm font-medium">
              Resolução de saída
            </Label>
            <Select value={preset} onValueChange={(v: string) => setPreset(v as PresetKey)} disabled={rendering}>
              <SelectTrigger id="quality-select" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(outputPresets).map(([key, val]) => (
                  <SelectItem key={key} value={key} className="py-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-medium">{val.label}</span>
                      <span className="text-xs text-muted-foreground">
                        {val.width}×{val.height} @ {val.fps}fps
                      </span>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {outputFormat !== 'auto' ? `Proporção do projeto: ${outputFormat}.` : isVertical
                ? 'A orientação vertical dos clipes será mantida.'
                : 'A orientação horizontal dos clipes será mantida.'}
            </p>
          </div>

          {/* Error alert */}
          {error && (
            <Alert className="border-red-500/50 bg-red-950 text-red-100">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription className="text-red-100">{error}</AlertDescription>
            </Alert>
          )}

          {/* Progress indicator */}
          {rendering && (
            <div className="space-y-3 rounded-lg border border-border bg-surface-2/30 p-4">
              <div className="flex items-center justify-between text-sm font-medium">
                <span className="text-foreground">{progress === 100 ? "Processando áudio e finalizando MP4…" : "Renderizando vídeo…"}</span>
                <span className="tabular-nums text-primary">{progress < 100 ? `${progress}%` : null}</span>
              </div>
              <Progress value={progress} />
            </div>
          )}

          {/* Success alert */}
          {resultUrl && (
            <Alert className="border-green-500/50 bg-green-500/10">
              <Download className="h-4 w-4 text-green-500" />
              <AlertDescription className="text-foreground">
                ✓ Vídeo pronto! O download começou automaticamente.{' '}
                <a href={resultUrl} download={resultFilename} className="font-medium underline hover:text-primary">
                  Clique aqui se não iniciou
                </a>
                .
              </AlertDescription>
            </Alert>
          )}

          {rendering && <Button type="button" variant="outline" onClick={() => renderJob.current?.abort()}>Cancelar renderização</Button>}

          {/* Render button */}
          <Button onClick={resultUrl ? () => onOpenChange(false) : handleRender} disabled={rendering} className="h-12 w-full text-base font-medium">
            {rendering ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Renderizando...
              </>
            ) : resultUrl ? 'Fechar' : (
              <>
                <Video className="mr-2 h-4 w-4" />
                Renderizar e Baixar
              </>
            )}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
