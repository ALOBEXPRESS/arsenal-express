'use client'

import { useSceneThumbnail } from '@/lib/media/useSceneThumbnail'
import { animateArrival } from '@/lib/editor/arrivalMotion'
import { revealThumbnail } from '@/lib/editor/recoveredThumbnail'
import { gsap } from 'gsap'
import * as ToolIcons from './toolIcons'
import { buildScenePropertyEdits, mergeScenePropertyEdits, type ScenePropertyEdit } from '@/lib/editor/sceneEdits'

import { OrganizeScenesButton } from '@/components/editor/OrganizeScenesButton'
import { CaptionButton } from '@/components/editor/CaptionButton'
import { NarrationButton } from '@/components/editor/NarrationButton'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { ContextMenu } from 'radix-ui'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Clapperboard,
  Snowflake,
  Mic,
  Pencil,
  Trash2,
  Plus,
  Wand2,
  Film,
  Loader2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Sparkles,
  Layers,
  Music,
  Gauge,
  SlidersVertical,
  X,
  Scissors,
  Undo2,
  Redo2,
  Type,
  Image as ImageIcon,
  Magnet,
} from 'lucide-react'
import { toast } from 'sonner'
import { toSceneInput, useDeleteScene, useReorderScenes, useInsertScene, useSplitScene, useUndoSplitScene, usePatchScene } from '@/lib/hooks/useScenes'
import { newClipId, type Tracks } from '@/lib/hooks/useTracks'
import { useSFXManifest } from '@/hooks/useSFXManifest'
import { Button } from '@/components/ui/button'
import { confirmDialog, isConfirmOpen } from '@/components/ui/confirm'
import { sourceTimeAt, sliceHold, frameHold, motionTime, buildTimeline, totalDuration, formatTime, formatTimecode, formatClock, type TimedScene } from '@/lib/timeline'
import { normalizeAnimation, normalizeTransition, ANIMATION_BY_ID, TRANSITION_BY_ID } from '@/lib/sync/presets'
import { usePlayhead } from '@/lib/stores/playhead'
import { useDragAsset, ASSET_MIME } from '@/lib/stores/drag'
import { useSelection } from '@/lib/stores/selection'
import type { AdjustClip, Asset, AudioClip, NarrationSegment, OverlayClip, Scene, Subproject } from '@/types/project'
import { splitAudioClip } from '@/lib/sync/splitAudio'
import { relayNarration } from '@/lib/subprojects'
import { splitSceneData } from '@/lib/sync/splitScene'
import { LOOK_BY_ID, matchesLook } from '@/lib/sync/adjust'
import { cn } from '@/lib/utils'
import { useUploadAsset } from '@/lib/hooks/useAssets'
import { mediaUrl } from '@/lib/storage/media'
import { extractSceneAudio } from '@/lib/audio/extractSceneAudio'
import { narrationLane, narrationLaneName } from '@/lib/audio/narrationLanes'
import { useMusicDucking } from '@/lib/hooks/useMusicDucking'

interface TimelineProps {
  loadingMedia?: boolean
  projectId: string
  scenes: Scene[]
  assets: Asset[]
  isLoading?: boolean
  narrationTrack: NarrationSegment[]
  tracks: Tracks
  activeSceneIndex?: number
  onSeek: (time: number) => void
  fps?: number
  onAddScene?: () => void
  onEditScene?: (scene: Scene) => void
  consumeAssembly: () => void
  assemblyEntry?: {projectId:string; subId:string; restore:(redo:boolean)=>Promise<void>} | null
  onOpenAssembly?: () => void
  busy: boolean
  status?: string
  subprojects: Subproject[]
  activeSub: string
  onSelectSub: (id: string) => void
  onDuplicateSub: (id: string) => void
  onAddSub: () => void
  onRenameSub: (id: string, name: string) => void
  onCloseSub: (id: string) => void
  /** metadata.sub for scenes created on this timeline */
  subId: string
}

const editTools = [
  ['select','Seleção','MousePointer2'], ['ripple','Ripple · ajustar duração','ArrowRightToLine'],
  ['track','Selecionar faixa a partir da cena','ListEnd'], ['rate','Esticar velocidade','Timer'],
  ['roll','Rolagem · mover corte','Columns2'], ['razor','Lâmina · cortar no clique','Scissors'],
  ['slip','Slip · deslocar conteúdo','MoveHorizontal'], ['slide','Slide · deslizar cena','ArrowLeftRight'],
  ['pen','Caneta · definir volume no clipe','PenTool'], ['hand','Mão · mover visualização','Hand'],
  ['zoom','Zoom · Shift para diminuir','ZoomIn'],
] as const
type EditTool = typeof editTools[number][0]

type Lane = 'main' | 'overlay' | 'audio' | 'sfx' | 'adjust' | 'narration'

const GUTTER = 108
const MIN_PPS = 4
const MAX_PPS = 160
const SNAP_PX = 7
const IMAGE_DEFAULT_S = 5
const SCENE_MIME = 'application/x-syncexpress-scene'

function SequenceTimecode() {
  const time = usePlayhead(state => state.time)
  return <span title="Posição do playhead · minutos, segundos e quadros" className="font-mono text-xs font-semibold tabular-nums text-brand-cyan">{formatTimecode(time)}</span>
}

function rulerStep(pps: number) {
  // seconds between labels so labels are >= ~70px apart
  for (const s of [1, 2, 5, 10, 15, 30, 60, 120]) if (s * pps >= 70) return s
  return 300
}

/** Playhead subscribes to the store on its own so lanes don't re-render every frame */
function Playhead({
  pps,
  scroller,
  onGrab,
  headOnly = false,
}: {
  pps: number
  scroller: React.RefObject<HTMLDivElement | null>
  onGrab: (e: React.PointerEvent) => void
  headOnly?: boolean
}) {
  const time = usePlayhead((s) => s.time)
  const x = time * pps
  useEffect(() => {
    const el = scroller.current
    if (!el || headOnly) return
    const left = el.scrollLeft
    const right = left + el.clientWidth - GUTTER
    if (x < left || x > right - 40) el.scrollLeft = Math.max(0, x - 80)
  }, [x, scroller, headOnly])
  return (
    <div className="absolute bottom-0 top-0 z-30 w-0 pointer-events-none" style={{ left: x }}>
      {/* Line with glow effect */}
      {!headOnly && <div 
        onPointerDown={onGrab}
        className="pointer-events-auto cursor-ew-resize absolute -left-0.5 bottom-0 top-0 w-0.5 bg-gradient-to-b from-brand-cyan via-brand-cyan to-brand-cyan/60 shadow-[0_0_12px_rgba(34,211,238,0.6)]" 
        aria-hidden 
      />
      }
      {/* Draggable head stays inside the sticky ruler. */}
      {headOnly && <span
        role="slider"
        aria-label="Agulha da timeline (arraste)"
        aria-valuenow={Math.round(time)}
        tabIndex={-1}
        onPointerDown={onGrab}
        className="absolute -left-2.5 -top-1 h-5 w-5 cursor-ew-resize touch-none rounded-md bg-gradient-to-br from-brand-cyan to-cyan-600 shadow-lg shadow-brand-cyan/40 pointer-events-auto transition-transform hover:scale-110 active:scale-95 flex items-center justify-center"
      >
        <div className="h-2 w-2 rounded-sm bg-white/90" />
      </span>}
    </div>
  )
}

function Waveform({ seed, width, className }: { seed: string; width: number; className?: string }) {
  const bars = Math.max(4, Math.min(600, Math.floor(width / 4)))
  const h = (i: number) => 22 + Math.abs(Math.sin(i * 0.61 + seed.charCodeAt(i % seed.length)) * Math.cos(i * 0.17)) * 70
  return (
    <div className="pointer-events-none absolute inset-x-1 inset-y-1.5 flex items-center gap-[2px] overflow-hidden" aria-hidden>
      {Array.from({ length: bars }, (_, i) => (
        <span key={i} className={cn('w-[2px] shrink-0 rounded-full', className)} style={{ height: `${h(i).toFixed(2)}%` }} />
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main-track scene block (HTML5 drag = reorder)
// ---------------------------------------------------------------------------

interface ClipBlockProps {
  loadingMedia?: boolean
  item: TimedScene
  snapTo?: number[]
  pps: number
  active: boolean
  selected: boolean
  dragging: boolean
  /** clientX of the click (moves the playhead there) */
  onSelect: (clientX?: number) => void
  onEdit: () => void
  onDelete: () => void
  onReplaceImage: () => void
  onFreeze: (time: number) => void
  onExportAudio: () => void
  exportingAudio: boolean
  onDragStart: (e: React.DragEvent) => void
  onDragEnd: () => void
  onTrim: (newDuration: number, newTrim: number, edge: 'start' | 'end') => void
}

function ClipBlock({ loadingMedia, item, snapTo = [], pps, active, selected, dragging, onSelect, onEdit, onDelete, onReplaceImage, onFreeze, onExportAudio, exportingAudio, onDragStart, onDragEnd, onTrim }: ClipBlockProps) {
  const media: Asset | undefined = item.videoAsset || item.imageAsset
  function paintStrip(event: React.SyntheticEvent<HTMLVideoElement>) {
    const video = event.currentTarget
    const canvas = video.nextElementSibling as HTMLCanvasElement
    if (!video.videoWidth || !canvas.clientWidth || !canvas.clientHeight) return
    canvas.width = canvas.clientWidth
    canvas.height = canvas.clientHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const frameWidth = Math.max(1, Math.round(canvas.height * video.videoWidth / video.videoHeight))
    const tileWidth = Math.min(canvas.width, frameWidth)
    const sourceWidth = video.videoWidth * tileWidth / frameWidth
    for (let x = 0; x < canvas.width; x += tileWidth) {
      ctx.drawImage(video, (video.videoWidth - sourceWidth) / 2, 0, sourceWidth, video.videoHeight,
        x, 0, tileWidth, canvas.height)
    }
  }
  const thumb = useSceneThumbnail(media, item.trim + Math.min(1, item.duration * item.rate / 2), item.trim > 0 || !media?.metadata?.thumbnail || (media.duration ?? 0) > item.duration + 1)
  
  const [loaded, setLoaded] = useState<{url:string; ok:boolean} | null>(null)
  useEffect(() => {
    if (!thumb) return
    const image = new Image()
    image.onload = () => setLoaded({url:thumb, ok:true})
    image.onerror = () => setLoaded({url:thumb, ok:false})
    image.src = thumb
    return () => { image.onload = null; image.onerror = null }
  }, [thumb])
  const menuTime = useRef(item.start)
  const hold = frameHold(item.scene, item.duration)
  const width = Math.max(item.duration * pps, 6)
  const anim = ANIMATION_BY_ID.get(normalizeAnimation(item.scene.animation_type) as never)
  const name = media?.filename.replace(/\.[^.]+$/, '') || item.scene.narration_text
  const compact = width < 90
  const narrow = width < 36
  const imageScene = !!item.scene.image_asset_id && !item.scene.video_asset_id
  const [draft, setDraft] = useState<{ duration: number; trim: number; offset: number } | null>(null)
  const d = draft?.duration ?? item.duration

  const beginTrim = (e: React.PointerEvent, edge: 'start' | 'end') => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    const x0 = e.clientX
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    let latest = { duration: item.duration, trim: item.trim, offset: 0 }
    const snap = (time: number, min: number, max: number) => {
      let best = Math.max(min, Math.min(max, time)), distance = SNAP_PX / pps
      for (const point of snapTo) if (point >= min && point <= max && Math.abs(point - time) < distance) { best = point; distance = Math.abs(point - time) }
      return best
    }
    const move = (ev: PointerEvent) => {
      const dt = (ev.clientX - x0) / pps
      
      if (edge === 'end') {
        const rate = item.rate || 1
        const sourceDuration = media?.duration
        const max = !imageScene && sourceDuration && item.videoAsset ? Math.max(0.2, (sourceDuration - item.trim) / rate + (hold?.duration ?? 0)) : Infinity
        const end = snap(item.start + item.duration + dt, item.start + 0.2, item.start + max)
        latest = { duration: end - item.start, trim: item.trim, offset: 0 }
      } else {
        const rate = item.rate || 1
        const start = snap(item.start + dt, imageScene ? item.start - 3600 : item.start - item.trim / rate, item.start + item.duration - 0.2)
        const delta = start - item.start
        latest = { trim: imageScene ? item.trim : Math.max(0, item.trim + motionTime(item, delta) * rate), duration: item.duration - delta, offset: delta }
      }
      setDraft(latest)
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      setDraft(null)
      if (latest.duration !== item.duration || latest.trim !== item.trim) {
        onTrim(latest.duration, latest.trim, edge)
      }
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  return (
    <ContextMenu.Root><ContextMenu.Trigger asChild><div
      role="button"
      tabIndex={0}
      data-scene-media={item.scene.video_asset_id || item.scene.image_asset_id || item.scene.id} data-clip data-selection-kind="scene" data-selection-id={item.scene.id}
      onContextMenuCapture={event => {
        const cursor = usePlayhead.getState().time
        const local = (event.clientX - event.currentTarget.getBoundingClientRect().left) / pps
        menuTime.current = cursor >= item.start && cursor < item.start + item.duration ? cursor : item.start + local
      }}
      aria-label={`Cena ${item.index + 1}: ${name}, ${item.duration.toFixed(1)} segundos`}
      aria-pressed={selected}
      draggable
      onClick={(e) => {
        e.stopPropagation()
        e.currentTarget.focus({ preventScroll: true })
        onSelect(e.clientX)
      }}
      onDoubleClick={onEdit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onEdit()
        if (e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      title={`${media?.filename ?? ''} · ${item.duration.toFixed(2)}s · arraste pra reordenar · duplo clique pra editar`}
      className={cn(
        'group relative cursor-pointer overflow-hidden rounded-lg shadow-lg',
        draft ? 'transition-none' : 'transition-all duration-200',
        selected 
          ? 'z-10 ring-2 ring-brand-cyan ring-offset-2 ring-offset-neutral-900' 
          : active 
            ? 'z-10 ring-2 ring-violet-500 ring-offset-1 ring-offset-neutral-900' 
            : 'hover:ring-1 hover:ring-white/30 hover:shadow-xl',
        dragging && 'opacity-50 scale-95'
      )}
      style={{ 
        position: 'absolute',
        bottom: 4,
        top: 4,
        // During a left-edge drag, move the left edge with the pointer while
        // leaving the right edge in place. The timeline closes the gap on commit.
        left: (item.start + (draft?.offset ?? 0)) * pps + 2,
        width: Math.max(2, d * pps - 4),
        minWidth: 2
      }}
    >
      {/* Background with gradient overlay */}
      {(loadingMedia || (!!item.scene.image_asset_id && !item.imageAsset) || (thumb && loaded?.url !== thumb)) ? (
        <div className="absolute inset-0 grid place-items-center bg-surface-2"><Loader2 aria-label="Carregando miniatura" className="h-5 w-5 text-brand-cyan motion-safe:animate-spin" /></div>
      ) : thumb && loaded?.ok ? (
        <>
          <div
            ref={el => revealThumbnail(el, media?.id)}
            className="absolute inset-0 bg-left bg-repeat-x"
            style={{ 
              backgroundImage: `url(${thumb})`,
              backgroundSize: 'auto 100%',
              filter: 'brightness(0.85) contrast(1.1)'
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent" />
        </>
      ) : item.videoAsset?.url ? (
        <div key={item.videoAsset.url + ':' + item.trim} className="pointer-events-none absolute inset-0 overflow-hidden">
          <video
            src={item.videoAsset.url.split('#')[0] + '#t=' + Math.max(0.001, item.trim)}
            className="absolute inset-0 h-full w-full object-cover"
            preload="metadata" muted playsInline aria-hidden="true"
            onLoadedData={paintStrip} onSeeked={paintStrip}
          />
          <canvas aria-hidden="true" className="absolute inset-0 h-full w-full" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent" />
        </div>
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-violet-900/30 via-blue-900/20 to-purple-900/30">
          <div className="absolute inset-0 flex items-center justify-center opacity-40">
            {media?.type === 'video' ? (
              <Film className="h-12 w-12 text-white" strokeWidth={1.5} aria-hidden />
            ) : (
              <ImageIcon className="h-12 w-12 text-white" strokeWidth={1.5} aria-hidden />
            )}
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/50" />
          <div 
            className="absolute inset-0 opacity-20" 
            style={{
              backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 10px, rgba(255,255,255,.03) 10px, rgba(255,255,255,.03) 20px)'
            }}
          />
        </div>
      )}

      {/* Content overlay */}
      <div className="relative flex h-full flex-col justify-between p-2 text-shadow">
        {/* Top badges */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-xs font-bold backdrop-blur-sm',
              active 
                ? 'bg-violet-500/90 text-white shadow-lg shadow-violet-500/50' 
                : 'bg-black/70 text-white/95'
            )}
          >
            {String(item.index + 1).padStart(2, '0')}
          </span>
          {!compact && anim && (
            <span 
              className="inline-flex items-center gap-1 rounded-md bg-black/60 backdrop-blur-sm px-1.5 py-0.5 text-[10px] text-cyan-300"
              title={`Animação: ${anim.label}`}
            >
              <Sparkles className="h-3 w-3" aria-hidden /> 
              <span className="hidden sm:inline">{anim.label}</span>
            </span>
          )}
          {!compact && item.manualSpeed && (
            <span 
              className="inline-flex items-center gap-1 rounded-md bg-black/60 backdrop-blur-sm px-1.5 py-0.5 font-mono text-[10px] text-amber-300"
              title="Velocidade manual"
            >
              <Gauge className="h-3 w-3" aria-hidden /> {item.rate.toFixed(2)}×
            </span>
          )}
        </div>

        {/* Bottom info */}
        {!compact && (
          <div className="space-y-0.5">
            <p className="truncate text-xs font-semibold text-white drop-shadow-lg">
              {name}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-white/80">
              {item.duration.toFixed(1)}s
              {!item.manualSpeed && item.rate < 1 && (
                <span className="ml-1 text-white/60">· {item.rate.toFixed(2)}×</span>
              )}
            </p>
          </div>
        )}
      </div>

      {/* Action buttons */}
      {!narrow && <div className={cn('absolute z-20 bottom-2 flex gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100', compact ? 'right-0.5' : 'right-2')}>
        {!compact && <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onEdit()
          }}
          className="rounded-md bg-black/80 backdrop-blur-sm p-1.5 text-white transition-colors hover:bg-violet-600 hover:shadow-lg"
          aria-label={`Editar cena ${item.index + 1}`}
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onDelete()
          }}
          className="rounded-md bg-black/80 backdrop-blur-sm p-1.5 text-white transition-colors hover:bg-red-600 hover:shadow-lg"
          aria-label={`Excluir cena ${item.index + 1}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>}

      {hold && <span className="pointer-events-none absolute inset-y-0 overflow-hidden border-x border-brand-cyan bg-brand-cyan/20"
        style={{ left: hold.start * pps, width: hold.duration * pps }}>
        <Snowflake className="mx-auto mt-1 h-4 w-4 text-white" />
      </span>}
      {/* Trim handles with visual indicators */}
      <span
        style={{ width: Math.max(1, Math.min(12, (d * pps - 2) / 3)) }}
        className="absolute inset-y-0 left-0 z-20 touch-none cursor-ew-resize bg-gradient-to-r from-brand-cyan/0 via-brand-cyan/20 to-transparent opacity-0 transition-opacity hover:opacity-100 active:opacity-100 group-hover:opacity-60"
        aria-label="Arraste para cortar início"
        onPointerDown={(e) => beginTrim(e, 'start')}
      >
        <div className="absolute left-1 top-1/2 h-8 w-0.5 -translate-y-1/2 rounded-full bg-brand-cyan shadow-lg shadow-brand-cyan/50" />
      </span>
      <span
        style={{ width: Math.max(1, Math.min(12, (d * pps - 2) / 3)) }}
        className="absolute inset-y-0 right-0 z-20 touch-none cursor-ew-resize bg-gradient-to-l from-brand-cyan/0 via-brand-cyan/20 to-transparent opacity-0 transition-opacity hover:opacity-100 active:opacity-100 group-hover:opacity-60"
        aria-label="Arraste para cortar fim"
        onPointerDown={(e) => beginTrim(e, 'end')}
      >
        <div className="absolute right-1 top-1/2 h-8 w-0.5 -translate-y-1/2 rounded-full bg-brand-cyan shadow-lg shadow-brand-cyan/50" />
      </span>
    </div></ContextMenu.Trigger><ContextMenu.Portal>
      <ContextMenu.Content className="z-50 min-w-48 rounded-lg border border-border bg-surface-1 p-1 shadow-xl">
        <ContextMenu.Item className="cursor-pointer rounded px-3 py-2 text-sm focus:bg-surface-3" onSelect={onReplaceImage}>Trocar por Imagem</ContextMenu.Item>
        {item.videoAsset && <ContextMenu.Item
          className="flex cursor-pointer items-center gap-2 rounded px-3 py-2 text-sm outline-none focus:bg-surface-3"
          onSelect={() => onFreeze(menuTime.current)}>
          <Snowflake className="h-4 w-4" aria-hidden />Congelar quadro
        </ContextMenu.Item>}
        <ContextMenu.Item disabled={!item.videoAsset || exportingAudio}
          className="flex cursor-pointer items-center gap-2 rounded px-3 py-2 text-sm outline-none focus:bg-surface-3 data-[disabled]:opacity-50"
          onSelect={onExportAudio}><Mic className="h-4 w-4" aria-hidden />{exportingAudio ? 'Exportando áudio…' : 'Exportar Áudio'}</ContextMenu.Item>
        <ContextMenu.Item className="flex cursor-pointer items-center gap-2 rounded px-3 py-2 text-sm text-destructive outline-none focus:bg-surface-3"
          onSelect={onDelete}><Trash2 className="h-4 w-4" aria-hidden />Excluir</ContextMenu.Item>
      </ContextMenu.Content>
    </ContextMenu.Portal></ContextMenu.Root>
  )
}

// ---------------------------------------------------------------------------
// Free-position clip (overlay / audio lanes): drag to move, right edge to trim
// ---------------------------------------------------------------------------

interface LaneClipProps {
  highlightId?: string
  ducking?: { enabled: boolean; analyzing: boolean; toggle: () => void }
  id: string
  start: number
  duration: number
  pps: number
  selected: boolean
  /** longest the clip can be (source length / speed); undefined = unlimited (images) */
  maxDuration?: number
  boundaryEnd?: number
  snapTo: number[]
  onSnap?: (time: number | null) => void
  label: string
  meta: string
  tone: 'overlay' | 'audio' | 'adjust'
  inactive?: boolean
  selectionKind?: 'narration'
  thumb?: string
  onSelect: () => void
  onCommit: (patch: { start: number; duration: number }) => void
  onTransfer?: (lane: string, start: number) => boolean
}

function flashSceneEdge(clip: HTMLElement, edge: 'left' | 'right' | 'range', delay = 0) {
  const mark = document.createElement('span')
  mark.setAttribute('aria-hidden', 'true')
  const position = edge === 'range' ? 'inset-0 border-2 border-primary rounded-[inherit]' :
    edge === 'left' ? 'inset-y-0 left-0 w-1 bg-white' : 'inset-y-0 right-0 w-1 bg-white'
  mark.className = 'absolute z-20 pointer-events-none ' + position
  clip.appendChild(mark)
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  gsap.fromTo(mark, {opacity: 0}, {opacity: 1, delay: reduced ? 0 : delay, duration: reduced ? 0 : 0.04,
    onComplete: () => { gsap.to(mark, {opacity: 0, duration: reduced ? 0 : 0.16,
      delay: reduced ? 0.2 : 0, onComplete: () => mark.remove()}) }})
}

function highlightTimelineClip(clip: HTMLElement) {
      const ring = document.createElement('span')
      ring.className = 'pointer-events-none absolute inset-0 z-20 rounded-[inherit] border-2 border-white/90'
      ring.setAttribute('aria-hidden', 'true')
      clip.appendChild(ring)
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      gsap.to(ring, { opacity: 0, duration: reduced ? 0 : 0.4, delay: reduced ? 0.4 : 0,
        onComplete: () => ring.remove() })
}

function LaneClip({ highlightId, id, start, duration, pps, selected, maxDuration, boundaryEnd, snapTo, onSnap, label, meta, tone, thumb, onSelect, onCommit, ducking, selectionKind, inactive = false, onTransfer }: LaneClipProps) {
  const [draft, setDraft] = useState<{ start: number; duration: number } | null>(null)
  const s = draft?.start ?? start
  const d = draft?.duration ?? duration

  const snap = (t: number) => {
    let best = t
    let dist = SNAP_PX / pps
    for (const p of snapTo) {
      if (Math.abs(p - t) < dist) {
        dist = Math.abs(p - t)
        best = p
      }
    }
    return best
  }

  const begin = (e: React.PointerEvent, mode: 'move' | 'trim') => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    const el = e.currentTarget as HTMLElement
    el.focus({ preventScroll: true })
    onSelect()
    const x0 = e.clientX
    el.setPointerCapture(e.pointerId)
    let latest = { start, duration }
    const move = (ev: PointerEvent) => {
      const dt = (ev.clientX - x0) / pps
      if (mode === 'move') {
        let ns = Math.max(0, Math.min(boundaryEnd != null ? Math.max(0, boundaryEnd - duration) : Infinity, start + dt))
        const snappedStart = snap(ns)
        const snappedEnd = snap(ns + duration)
        if (snappedStart !== ns) ns = snappedStart
        else if (snappedEnd !== ns + duration) ns = Math.max(0, snappedEnd - duration)
        ns = Math.max(0, Math.min(boundaryEnd != null ? Math.max(0, boundaryEnd - duration) : Infinity, ns))
        latest = { start: ns, duration }
      } else {
        let nd = Math.max(0.2, snap(start + duration + dt) - start)
        if (maxDuration) nd = Math.min(nd, maxDuration)
        if (boundaryEnd != null) nd = Math.min(nd, Math.max(0.2, boundaryEnd - start))
        latest = { start, duration: nd }
      }
      setDraft(latest)
      if (onSnap) {
        const edges = mode === 'trim' ? [latest.start + latest.duration] : [latest.start, latest.start + latest.duration]
        onSnap?.(snapTo.find(point => edges.some(edge => Math.abs(point - edge) < 0.000001)) ?? null)
      }
    }
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      setDraft(null)
      onSnap?.(null)
      if (ev.type === 'pointercancel') return
      if (mode === 'move' && onTransfer) {
        const lane = document.elementFromPoint(ev.clientX, ev.clientY)
          ?.closest<HTMLElement>('[data-audio-lane]')?.dataset.audioLane
        if (lane && onTransfer(lane, latest.start)) return
      }
      if (latest.start !== start || latest.duration !== duration) onCommit(latest)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  const width = Math.max(d * pps, 8)
  const block = (
    <div
      data-highlight-id={highlightId} data-clip data-selection-kind={selectionKind ?? (tone === "audio" ? "audio" : tone === "adjust" ? "adjust" : "overlay")} data-selection-id={id}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${label}, ${formatClock(s)} a ${formatClock(s + d)}`}
      onPointerDown={(e) => begin(e, 'move')}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
        // keyboard nudge: ← → move 0.1s (Shift = 1s), Alt+← → trim the end
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          const delta = (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 : 0.1)
          if (e.altKey) {
            let nd = Math.max(0.2, duration + delta)
            if (maxDuration) nd = Math.min(nd, maxDuration)
            if (boundaryEnd != null) nd = Math.min(nd, Math.max(0.2, boundaryEnd - start))
            onCommit({ start, duration: Math.round(nd * 1000) / 1000 })
          } else {
            onCommit({ start: Math.round(Math.max(0, Math.min(boundaryEnd != null ? Math.max(0, boundaryEnd - duration) : Infinity, start + delta)) * 1000) / 1000, duration })
          }
        }
      }}
      title={`${label}${inactive ? (tone === 'audio' ? ' · Silenciado' : ' · Oculto') : ''} · ${d.toFixed(2)}s · arraste pra mover, puxe a borda direita pra cortar (setas: ajuste fino)`}
      className={cn(
        'group relative cursor-grab touch-none overflow-hidden shadow-md active:cursor-grabbing active:shadow-xl',
        tone === 'audio' ? 'rounded-sm transition-colors' : 'rounded-lg transition-all duration-150',
        tone === 'overlay'
          ? 'bg-gradient-to-br from-violet-500/40 via-purple-500/30 to-violet-600/40 border border-violet-400/50'
          : tone === 'adjust'
            ? 'bg-gradient-to-r from-brand-cyan/30 via-violet-500/25 to-brand-pink/30 border border-brand-cyan/60'
            : 'bg-gradient-to-br from-emerald-500/30 via-green-500/25 to-teal-500/30 border border-emerald-400/50',
        inactive && 'opacity-55 grayscale',
        selected && (inactive ? 'z-10 ring-2 ring-inset ring-white/60' : 'z-10 ring-2 ring-inset ring-brand-cyan'),
        draft && 'z-20 shadow-2xl'
      )}
      style={{ 
        position: 'absolute',
        top: 4,
        bottom: 4,
        left: s * pps + (tone === 'audio' ? 0 : 2),
        width: tone === 'audio' ? d * pps : width - 4,
        minWidth: tone === 'audio' ? 1 : 4
      }}
      data-id={id}
    >
      {/* Background thumbnail or pattern */}
      {thumb ? (
        <>
          <div
            className="absolute inset-0 opacity-60 bg-left bg-repeat-x"
            style={{ backgroundImage: `url(${thumb})`, backgroundSize: 'auto 100%', filter: 'brightness(0.8)' }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/40" />
        </>
      ) : tone === 'audio' ? (
        <Waveform seed={id} width={width} className="bg-emerald-400/70" />
      ) : (
        <div 
          className="absolute inset-0 opacity-30" 
          style={{
            backgroundImage: tone === 'overlay'
              ? 'repeating-linear-gradient(45deg, transparent, transparent 8px, rgba(139, 92, 246, 0.15) 8px, rgba(139, 92, 246, 0.15) 16px)'
              : 'repeating-linear-gradient(-45deg, transparent, transparent 8px, rgba(16, 185, 129, 0.15) 8px, rgba(16, 185, 129, 0.15) 16px)'
          }}
        />
      )}

      {/* Content */}
      <div className="relative flex items-center h-full px-2">
        <span className="truncate font-mono text-[10px] font-semibold text-white drop-shadow-lg">
          {label}
        </span>
        {meta && (
          <span className="ml-1.5 font-mono text-[9px] text-white/70 drop-shadow">
            {meta}
          </span>
        )}
      </div>

      {/* Trim handle with visual indicator */}
      <span
        onPointerDown={(e) => begin(e, 'trim')}
        className="absolute inset-y-0 right-0 w-3 cursor-ew-resize bg-gradient-to-l from-white/0 via-white/10 to-transparent opacity-0 transition-opacity hover:opacity-100 active:opacity-100 group-hover:opacity-60"
        aria-hidden
      >
        <div className="absolute right-0.5 top-1/2 h-6 w-0.5 -translate-y-1/2 rounded-full bg-white/80 shadow-lg" />
      </span>
    </div>
  )
  if (!ducking) return block
  return <ContextMenu.Root><ContextMenu.Trigger asChild>{block}</ContextMenu.Trigger>
    <ContextMenu.Portal><ContextMenu.Content className="z-50 min-w-48 rounded-lg border border-border bg-surface-1 p-1 shadow-xl">
      <ContextMenu.CheckboxItem checked={ducking.enabled}
        onCheckedChange={ducking.toggle}
        className="flex cursor-pointer items-center gap-2 rounded px-3 py-2 text-sm outline-none focus:bg-surface-3 data-[disabled]:opacity-50">
        <ContextMenu.ItemIndicator>✓</ContextMenu.ItemIndicator>
        {ducking.analyzing ? 'Detectando falas…' : 'Audio Ducking'}
      </ContextMenu.CheckboxItem>
    </ContextMenu.Content></ContextMenu.Portal>
  </ContextMenu.Root>
}

// ---------------------------------------------------------------------------

export function Timeline({
  loadingMedia,
  projectId,
  scenes,
  assets,
  isLoading,
  narrationTrack,
  tracks,
  activeSceneIndex,
  onSeek,
  fps = 30,
  onAddScene,
  onEditScene,
  consumeAssembly,
  assemblyEntry,
  onOpenAssembly,
  busy,
  status,
  subprojects,
  activeSub,
  onSelectSub,
  onAddSub,
  onDuplicateSub,
  onRenameSub,
  onCloseSub,
  subId,
}: TimelineProps) {
  const deleteScene = useDeleteScene()
  const reorderScenes = useReorderScenes()
  const insertScene = useInsertScene()
  const splitScene = useSplitScene()
  const undoSplit = useUndoSplitScene()
  const [replaceId, setReplaceId] = useState('')
  const [photoId, setPhotoId] = useState('')
  const [movement, setMovement] = useState('zoom_suave')
  const [savingPhoto, setSavingPhoto] = useState(false)
  const projectPhotos = assets.filter(a => a.type === 'image')
  const patchScene = usePatchScene(projectId)
  const uploadAsset = useUploadAsset()
  const audioExportJob = useRef<AbortController | null>(null)
  const [exportingAudio, setExportingAudio] = useState(false)
  useEffect(() => {
    setExportingAudio(false)
    return () => { audioExportJob.current?.abort() }
  }, [projectId, subId])
  const dragAsset = useDragAsset((s) => s.asset)
  const { selection, select, allScenes, selectAllScenes, selectedItems, append } = useSelection()
  const { data: sfxManifest } = useSFXManifest()
  const [draggedScene, setDraggedScene] = useState<number | null>(null)
  const [dropHint, setDropHint] = useState<{ lane: Lane; time: number } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [trackScale, setTrackScale] = useState<number | null>(1)
  const [viewportHeight, setViewportHeight] = useState(400)
  const [pps, setPps] = useState<number | null>(null) // null = fit
  // Always open a project/sequence in fit mode. Manual zoom lasts for this visit.
  useEffect(() => { setPps(null) }, [projectId, activeSub])
  const [tool,setTool] = useState<EditTool>('select')
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let speed = 0
    let frame = 0
    let overTracks = false
    function stop() {
      cancelAnimationFrame(frame)
      frame = 0
      speed = 0
      overTracks = false
    }
    function scroll() {
      const el = scroller.current
      if (!el || !speed) return stop()
      el.scrollTop += speed
      frame = requestAnimationFrame(scroll)
    }
    function drag(event: DragEvent) {
      const el = scroller.current
      if (!el || !event.dataTransfer?.types.includes(ASSET_MIME) || !(event.target instanceof Node) || !el.contains(event.target)) return stop()
      overTracks = true
      const bounds = el.getBoundingClientRect()
      const edge = Math.min(36, bounds.height / 3)
      const y = event.clientY - bounds.top
      speed = Math.round(y < edge ? -8 * (1 - y / edge) : y > bounds.height - edge ? 8 * (1 - (bounds.height - y) / edge) : 0)
      if (speed && !frame) frame = requestAnimationFrame(scroll)
    }
    function wheel(event: WheelEvent) {
      const el = scroller.current
      if (!overTracks || !el || !event.deltaY || event.ctrlKey) return
      event.preventDefault()
      el.scrollTop += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientHeight : 1)
    }
    function leave(event: DragEvent) {
      if (!event.relatedTarget) stop()
    }
    document.addEventListener('dragover', drag, true)
    document.addEventListener('dragleave', leave, true)
    document.addEventListener('wheel', wheel, {capture:true, passive:false})
    document.addEventListener('drop', stop, true)
    document.addEventListener('dragend', stop, true)
    return () => {
      stop()
      document.removeEventListener('dragover', drag, true)
      document.removeEventListener('dragleave', leave, true)
      document.removeEventListener('wheel', wheel, true)
      document.removeEventListener('drop', stop, true)
      document.removeEventListener('dragend', stop, true)
    }
  }, [])
  const revealedSequence = useRef('')
  useEffect(()=>{
    if(isLoading || !scenes.length) return
    const key=projectId+':'+activeSub
    if(revealedSequence.current===key)return
    const frame=requestAnimationFrame(()=>{
      const container=scroller.current, lane=container?.querySelector<HTMLElement>('[data-main-lane]')
      if(container && lane){container.scrollLeft=0;container.scrollTop+=lane.getBoundingClientRect().top-container.getBoundingClientRect().top-28;revealedSequence.current=key}
    })
    return ()=>cancelAnimationFrame(frame)
  },[projectId,activeSub,isLoading,scenes.length])
  const content = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState(800)
  const [magnetEnabled, setMagnetEnabled] = useState(true)
  const [audioSnapGuide, setAudioSnapGuide] = useState<number | null>(null)

  // Undo/Redo history for cuts
  const [cutHistory, setCutHistory] = useState<Array<{ restoreAssembly?: (redo:boolean)=>Promise<void>; sceneId: string; beforeDuration: number; afterDuration: number; beforeTrim: number; afterTrim: number; narrationEdit?: { before: NarrationSegment[]; after: NarrationSegment[] }; removedAudio?: AudioClip; audioSplit?: { original: AudioClip; parts: [AudioClip, AudioClip] }; split?: { original: Scene; right: Scene; rate: number }; sceneEdit?: { before: Partial<Scene>; after: Partial<Scene> }; sceneEdits?: ScenePropertyEdit[]; crop?: { id: string; before: Partial<OverlayClip>; after: Partial<OverlayClip> }; deletion?: { scene: Scene; index: number; previousId?: string; nextId?: string } }>>([])
  const [cutHistoryIndex, setCutHistoryIndex] = useState(-1)
  useEffect(() => {
    setCutHistory([])
    setCutHistoryIndex(-1)
  }, [projectId, subId])

  const consumedAssembly = useRef<typeof assemblyEntry>(null)
  const restoringAssembly = useRef(false)
  useEffect(() => {
    if (!assemblyEntry) { consumedAssembly.current = null; return }
    if (consumedAssembly.current === assemblyEntry || assemblyEntry.projectId !== projectId || assemblyEntry.subId !== subId) return
    consumedAssembly.current = assemblyEntry
    const history = historyRef.current
    const next = history.history.slice(0, history.index + 1)
    next.push({ sceneId:'', beforeDuration:0, afterDuration:0, beforeTrim:0, afterTrim:0, restoreAssembly:assemblyEntry.restore })
    setCutHistory(next)
    setCutHistoryIndex(next.length - 1)
    consumeAssembly()
  }, [consumeAssembly, assemblyEntry, projectId, subId])
  // Discard the session history after 30 minutes without a history change.
  useEffect(() => {
    if (!cutHistory.some(entry => entry.restoreAssembly)) return
    const timer = window.setTimeout(() => {
      setCutHistory([])
      setCutHistoryIndex(-1)
    }, 30 * 60 * 1000)
    return () => window.clearTimeout(timer)
  }, [cutHistory, cutHistoryIndex])

  const historyRef = useRef({ history: cutHistory, index: cutHistoryIndex })
  historyRef.current = { history: cutHistory, index: cutHistoryIndex }
  const overlayGesture = useRef(false)
  const gestureStart = useRef(0)
  useEffect(() => {
    const start = () => { overlayGesture.current = true; gestureStart.current = historyRef.current.index + 1 }
    const end = () => { overlayGesture.current = false }
    const record = (event: Event) => {
      const d = (event as CustomEvent).detail
      if (d.projectId !== projectId || d.subId !== subId) return
      const entry = { sceneId: '', beforeDuration: 0, afterDuration: 0, beforeTrim: 0, afterTrim: 0, crop: { id: d.id, before: d.before, after: d.after } }
      const next = historyRef.current.history.slice(0, historyRef.current.index + 1)
      const match = overlayGesture.current ? next.findIndex((item, i) => i >= gestureStart.current && item.crop && item.crop.id === d.id && Object.keys(item.crop.after).join() === Object.keys(d.after).join()) : -1
      const previous = next[match]
      if (match >= 0 && previous?.crop) {
        next[match] = { ...previous, crop: { ...previous.crop, after: d.after } }
      } else next.push(entry)
      historyRef.current = { history: next, index: next.length - 1 }
      setCutHistory(next)
      setCutHistoryIndex(next.length - 1)
    }
    const sceneRecord = (event: Event) => {
      const d = (event as CustomEvent).detail
      if (d.projectId !== projectId || d.subId !== subId) return
      const next = historyRef.current.history.slice(0, historyRef.current.index + 1)
      const match = overlayGesture.current ? next.findIndex((item, i) => i >= gestureStart.current && item.sceneId === d.id && item.sceneEdit && Object.keys(item.sceneEdit.after).join() === Object.keys(d.after).join()) : -1
      if (match >= 0 && next[match].sceneEdit) next[match] = { ...next[match], sceneEdit: { before: next[match].sceneEdit!.before, after: d.after } }
      else next.push({ sceneId: d.id, beforeDuration: 0, afterDuration: 0, beforeTrim: 0, afterTrim: 0, sceneEdit: { before: d.before, after: d.after } })
      historyRef.current = { history: next, index: next.length - 1 }; setCutHistory(next); setCutHistoryIndex(next.length - 1)
    }
    const batchRecord = (event: Event) => {
      const d = (event as CustomEvent<{ projectId: string; subId: string; edits: ScenePropertyEdit[] }>).detail
      if (d.projectId !== projectId || d.subId !== subId || !d.edits.length) return
      const next = historyRef.current.history.slice(0, historyRef.current.index + 1)
      const last = next[next.length - 1]
      if (overlayGesture.current && next.length - 1 >= gestureStart.current && last?.sceneEdits) {
        next[next.length - 1] = { ...last, sceneEdits: mergeScenePropertyEdits(last.sceneEdits, d.edits) }
      } else next.push({ sceneId: '', beforeDuration: 0, afterDuration: 0, beforeTrim: 0, afterTrim: 0, sceneEdits: d.edits })
      historyRef.current = { history: next, index: next.length - 1 }
      setCutHistory(next)
      setCutHistoryIndex(next.length - 1)
    }
    window.addEventListener('scene-properties-edit', batchRecord)
    window.addEventListener('scene-property-edit', sceneRecord)
    window.addEventListener('overlay-edit-start', start)
    window.addEventListener('overlay-edit-end', end)
    window.addEventListener('overlay-crop-edit', record)
    return () => { window.removeEventListener('scene-properties-edit', batchRecord); window.removeEventListener('scene-property-edit', sceneRecord); window.removeEventListener('overlay-edit-start', start); window.removeEventListener('overlay-edit-end', end); window.removeEventListener('overlay-crop-edit', record) }
  }, [projectId, subId, cutHistory, cutHistoryIndex])

  const timeline = useMemo(() => buildTimeline(scenes, assets), [scenes, assets])
  const analyzingDucking = useMusicDucking(projectId, subId, timeline, narrationTrack, assets, tracks.audioClips, tracks)
  const narrationLanes = useMemo(() => [...new Set([0, ...narrationTrack.map(narrationLane)])].sort((a, b) => b - a), [narrationTrack])
  const liveAudioExport = useRef({ projectId, subId, timeline })
  liveAudioExport.current = { projectId, subId, timeline }
  const exportSceneAudio = async (item: TimedScene) => {
    if (audioExportJob.current && !audioExportJob.current.signal.aborted) return
    const job = new AbortController()
    audioExportJob.current = job
    setExportingAudio(true)
    const notice = toast.loading('Extraindo áudio da cena…')
    const ensureCurrent = () => {
      job.signal.throwIfAborted()
      const live = liveAudioExport.current
      const current = live.timeline.find(t => t.scene.id === item.scene.id)
      if (live.projectId !== projectId || live.subId !== subId || !current ||
        current.start !== item.start || current.duration !== item.duration || current.trim !== item.trim ||
        current.rate !== item.rate || current.videoAsset?.id !== item.videoAsset?.id) {
        throw new Error('A cena mudou durante a extração. Confira a timeline e tente novamente.')
      }
    }
    try {
      const file = await extractSceneAudio(item)
      ensureCurrent()
      const asset = await uploadAsset.mutateAsync({ project_id: projectId, sequenceId: subId, type: 'audio', narration: true, file, signal: job.signal })
      ensureCurrent()
      const metadata = liveAudioExport.current.timeline.find(t => t.scene.id === item.scene.id)!.scene.metadata
      patchScene(item.scene.id, { metadata: { ...metadata, volume: 0, audio_extracted: true } })
      await patchScene.flush(true)
      let placed: { lane: number; index: number }
      try { placed = await tracks.addExtractedNarration(asset.id, item.scene.id, item.start, item.duration) }
      catch (error) {
        patchScene(item.scene.id, { metadata })
        await patchScene.flush(true)
        throw error
      }
      select({ kind: 'narration', id: String(placed.index) })
      toast.success(`Áudio adicionado em ${narrationLaneName(placed.lane)}`, { id: notice })
    } catch (error) {
      if (!job.signal.aborted) toast.error(error instanceof Error ? error.message : 'Não foi possível extrair o áudio.', { id: notice })
      else toast.dismiss(notice)
    } finally {
      if (audioExportJob.current === job) {
        audioExportJob.current = null
        setExportingAudio(false)
      }
    }
  }
  useEffect(() => {
    if (allScenes || selectedItems.length > 1 || selection?.kind !== 'scene' || activeSceneIndex === undefined) return
    const current = timeline.find(item => activeSceneIndex >= item.start && activeSceneIndex < item.start + item.duration)
    if (current && current.scene.id !== selection.id) select({ kind: 'scene', id: current.scene.id })
  }, [activeSceneIndex, timeline, selection, select, allScenes, selectedItems])
  const assetById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets])
  
  // Map SFX IDs to names from manifest
  const sfxById = useMemo(() => {
    const map = new Map<string, string>()
    if (sfxManifest?.effects) {
      sfxManifest.effects.forEach((sfx) => map.set(sfx.id, sfx.name))
    }
    return map
  }, [sfxManifest])
  
  const { overlays, imageOverlays, audioClips, adjustments } = tracks
  
  // Separate audio clips into regular audio and SFX
  const regularAudioClips = useMemo(() => audioClips.filter((c) => !c.asset_id.startsWith('sfx:')), [audioClips])
  const sfxClips = useMemo(() => audioClips.filter((c) => c.asset_id.startsWith('sfx:')), [audioClips])
  
  const sceneEnd = totalDuration(timeline)
  const narrationEndT = narrationTrack.reduce((a, s) => Math.max(a, s.start + s.duration), 0)
  const total = Math.max(
    sceneEnd,
    narrationEndT,
    ...overlays.map((o) => o.start + o.duration),
    ...imageOverlays.map((o) => o.start + o.duration),
    ...regularAudioClips.map((c) => c.start + c.duration),
    ...sfxClips.map((c) => c.start + c.duration),
    ...adjustments.map((c) => c.start + c.duration),
    0
  )

  const revealGeneratedClip = (id: string) => {
    window.setTimeout(() => {
      const clip = scroller.current?.querySelector<HTMLElement>(`[data-highlight-id="${CSS.escape(id)}"]`)
      if (!clip) return
      clip.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'})
      highlightTimelineClip(clip)
    }, 200)
  }
  const previousItems = useRef<{ sequence: string; counts: Map<string, number> } | null>(null)
  useLayoutEffect(() => {
    const root = scroller.current
    if (isLoading || !root) {
      previousItems.current = null
      return
    }
    const sequence = projectId + ':' + subId
    const previous = previousItems.current
    const counts = new Map<string, number>()
    for (const clip of root.querySelectorAll<HTMLElement>('[data-highlight-id]')) {
      const id = clip.dataset.highlightId!
      const count = (counts.get(id) ?? 0) + 1
      counts.set(id, count)
      if (previous?.sequence !== sequence || count <= (previous.counts.get(id) ?? 0)) continue
      highlightTimelineClip(clip)
    }
    previousItems.current = { sequence, counts }
  }, [projectId, subId, isLoading, adjustments, overlays, narrationTrack, regularAudioClips])
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = () => { setViewport(el.clientWidth - GUTTER - 24); setViewportHeight(el.clientHeight) }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const fitPps = total > 0 ? Math.max(0.001, Math.max(1, viewport - 16) / total) : 24
  const baseTrackHeight = 480 + (narrationLanes.length - 1) * 36
  const fitTrackScale = Math.max(0.05, (viewportHeight - 30) / (baseTrackHeight - 28))
  const laneScale = Math.max(0.75, trackScale ?? Math.min(1, fitTrackScale))
  const scale = pps ?? fitPps
  const fitMotion = useRef<gsap.core.Tween | null>(null)
  const stopFit = useCallback(() => {
    fitMotion.current?.kill()
    fitMotion.current = null
  }, [])
  useLayoutEffect(() => stopFit, [projectId, activeSub, stopFit])
  const resizeTracks = (factor: number) => {
    stopFit()
    setTrackScale(Math.max(0.75, Math.min(3, laneScale * factor)))
  }
  const fitAllTracks = () => {
    stopFit()
    const el = scroller.current
    const finish = () => {
      setPps(null)
      setTrackScale(null)
      if (el) el.scrollTo(0, 0)
      fitMotion.current = null
    }
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) { finish(); return }
    const frame = {pps:scale, height:laneScale, left:el.scrollLeft, top:el.scrollTop}
    fitMotion.current = gsap.to(frame, {
      pps:fitPps, height:Math.max(0.75, Math.min(1, fitTrackScale)), left:0, top:0,
      duration:0.22, ease:'power2.out',
      onUpdate: () => {
        setPps(frame.pps)
        setTrackScale(frame.height)
        el.scrollTo(frame.left, frame.top)
      },
      onComplete:finish,
    })
  }
  const contentWidth = pps === null ? viewport + 24 : Math.max(viewport + 24, (total + 10) * scale + 40)
  const [scrollOffset, setScrollOffset] = useState(0)
  const visibleWidth = Math.max(1, viewport + 24)
  const overviewWidth = Math.max(contentWidth, visibleWidth)
  const overviewDrag = useRef<{x:number; left:number; span:number; width:number; scale:number; resize:boolean} | null>(null)
  const step = rulerStep(scale)
  const zoom = (factor: number) => { stopFit(); setPps(Math.min(MAX_PPS, Math.max(MIN_PPS, scale * factor))) }

  const timeAt = useCallback(
    (clientX: number) => {
      const rect = content.current?.getBoundingClientRect()
      return rect ? Math.max(0, (clientX - rect.left) / scale) : 0
    },
    [scale]
  )

  // ---- Scrubbing: drag on the ruler, the empty lane area or the playhead itself --------
  const startScrub = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      const max = Math.max(total, 0)
      const go = (x: number) => onSeek(Math.min(max, timeAt(x)))
      go(e.clientX)
      const move = (ev: PointerEvent) => go(ev.clientX)
      const up = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', up)
        document.body.style.cursor = ''
      }
      document.body.style.cursor = 'ew-resize'
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', up)
    },
    [onSeek, timeAt, total]
  )

  const snapPoints = useMemo(() => {
    const pts = [0, ...timeline.flatMap(t => [t.start, t.start + t.duration]), totalDuration(timeline)]
    overlays.forEach((o) => pts.push(o.start, o.start + o.duration))
    regularAudioClips.forEach((c) => pts.push(c.start, c.start + c.duration))
    sfxClips.forEach((c) => pts.push(c.start, c.start + c.duration))
    adjustments.forEach((c) => pts.push(c.start, c.start + c.duration))
    narrationTrack.forEach((n) => pts.push(n.start, n.start + n.duration))
    return pts
  }, [timeline, overlays, regularAudioClips, sfxClips, adjustments, narrationTrack])
  const snapWithPlayhead = () => magnetEnabled ? [...snapPoints, usePlayhead.getState().time] : []

  // ---- Delete -------------------------------------------------------------------------
  const removeScene = useCallback(
    async (scene: Scene, index: number) => {
      try {
        await patchScene.flush(true)
        await deleteScene.mutateAsync(scene)
        const next = cutHistory.slice(0, cutHistoryIndex + 1)
        next.push({ sceneId: scene.id, beforeDuration: scene.audio_duration || 0, afterDuration: 0, beforeTrim: 0, afterTrim: 0, deletion: { scene, index, previousId: scenes[index - 1]?.id, nextId: scenes[index + 1]?.id } })
        setCutHistory(next)
        setCutHistoryIndex(next.length - 1)
        if (selection?.id === scene.id) select(null)
        toast.success('Cena excluída', { description: 'Ctrl+Z para restaurar' })
      } catch (e) { toast.error('Falha ao excluir a cena', { description: e instanceof Error ? e.message : undefined }) }
    },
    [deleteScene, selection, select, scenes, cutHistory, cutHistoryIndex, patchScene]
  )

  const removeSelected = useCallback(() => {
    if (!selection) return
    const selectedSceneIds = new Set(selectedItems.filter(item => item.kind === 'scene').map(item => item.id))
    const chosen = allScenes ? timeline : timeline.filter(item => selectedSceneIds.has(item.scene.id))
    if (chosen.length > 1) {
      void (async () => {
        if (chosen.length === timeline.length) {
          const ok = await confirmDialog({ title: `Excluir todas as ${chosen.length} cenas?`, description: 'As demais faixas serão preservadas.', confirmLabel: 'Excluir todas', tone: 'danger' })
          if (!ok) return
        }
        const next = cutHistory.slice(0, cutHistoryIndex + 1)
        let removed = 0
        try {
          await patchScene.flush(true)
          for (const item of [...chosen].reverse()) {
            await deleteScene.mutateAsync(item.scene)
            const index = scenes.findIndex(scene => scene.id === item.scene.id)
            next.push({ sceneId: item.scene.id, beforeDuration: item.scene.audio_duration || 0, afterDuration: 0, beforeTrim: 0, afterTrim: 0, deletion: { scene: item.scene, index, previousId: scenes[index - 1]?.id, nextId: scenes[index + 1]?.id } })
            removed++
          }
          toast.success(`${removed} cenas excluídas`, { description: 'Use Ctrl+Z para restaurar as cenas.' })
        } catch (e) { toast.error(`Não foi possível concluir a exclusão. ${removed} cena(s) excluída(s).`, { description: e instanceof Error ? e.message : undefined }) }
        if (removed) { setCutHistory(next); setCutHistoryIndex(next.length - 1); select(null) }
      })()
      return
    }
    if (selection.kind === 'overlay') tracks.removeOverlay(selection.id)
    else if (selection.kind === 'audio') {
      const clip = tracks.audioClips.find(c => c.id === selection.id)
      if (!clip) return
      tracks.removeAudio(clip.id)
      const history = cutHistory.slice(0, cutHistoryIndex + 1)
      history.push({ sceneId: clip.id, beforeDuration: clip.duration, afterDuration: 0, beforeTrim: 0, afterTrim: 0, removedAudio: clip })
      setCutHistory(history)
      setCutHistoryIndex(history.length - 1)
    }
    else if (selection.kind === 'adjust') tracks.removeAdjust(selection.id)
    else if (selection.kind === 'narration') {
      const index = Number(selection.id)
      const segment = narrationTrack[index]
      if (!segment) return
      const remaining = narrationTrack.filter((_, i) => i !== index)
      const after = narrationTrack.some(n => n.scene_id) ? remaining : relayNarration(remaining)
      tracks.replaceNarration(after)
      const history = cutHistory.slice(0, cutHistoryIndex + 1)
      history.push({ sceneId: 'narration', beforeDuration: segment.duration, afterDuration: 0, beforeTrim: 0, afterTrim: 0,
        narrationEdit: { before: narrationTrack, after } })
      setCutHistory(history)
      setCutHistoryIndex(history.length - 1)
      select(null)
      return
    } else {
      const item = timeline.find((t) => t.scene.id === selection.id)
      if (item) void removeScene(item.scene, item.index)
      return
    }
    select(null)
  }, [selection, tracks, timeline, removeScene, select, narrationTrack, assetById, selectedItems, allScenes, scenes, cutHistory, cutHistoryIndex, patchScene, deleteScene])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isConfirmOpen() || e.defaultPrevented || (e.target as HTMLElement)?.closest('[role="dialog"], [role="alertdialog"]')) return
      const el = e.target as HTMLElement
      if (el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA' || el?.isContentEditable) return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!selection) return
        e.preventDefault()
        removeSelected()
      }
      if (e.key === 'Escape') select(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selection, removeSelected, select])

  // ---- Drop handling ------------------------------------------------------------------
  const insertIndexAt = (t: number) => {
    const i = timeline.findIndex((item) => t < item.start + item.duration / 2)
    return i === -1 ? timeline.length : i
  }
  const boundaryTime = (index: number) =>
    index < timeline.length ? timeline[index].start : totalDuration(timeline)

  const audioDropTime = (time: number, assetId?: string) => {
    const ends = regularAudioClips.filter(clip => clip.asset_id === assetId).map(clip => clip.start + clip.duration)
    const nearEnd = ends.find(end => Math.abs(time - end) * scale <= 10)
    return magnetEnabled && nearEnd !== undefined ? nearEnd : time
  }
  const addAudioClip = (asset: Asset, start: number) => {
    const clip: AudioClip = {
      id: newClipId(),
      asset_id: asset.id,
      start: Math.round(start * 1000) / 1000,
      duration: Math.min(asset.duration || 5, sceneEnd > start ? sceneEnd - start : Infinity),
      volume: 0.3,
      speed: 1,
    }
    tracks.addAudio(clip)
    select({ kind: 'audio', id: clip.id })
    toast.success('Áudio adicionado', { description: `${asset.filename} em ${formatClock(start)}` })
  }

  const addOverlay = (asset: Asset, start: number) => {
    const clip: OverlayClip = {
      id: newClipId(),
      asset_id: asset.id,
      kind: asset.type === 'video' ? 'video' : 'image',
      start: Math.round(start * 1000) / 1000,
      duration: asset.type === 'video' ? asset.duration || 5 : IMAGE_DEFAULT_S,
      scale: 0.5,
      x: 0,
      y: 0,
      opacity: 1,
      speed: 1,
      volume: 0,
    }
    tracks.addOverlay(clip)
    select({ kind: 'overlay', id: clip.id })
    toast.success('Sobreposição adicionada', { description: 'Ajuste escala, posição e opacidade no painel à direita.' })
  }

  const addAdjust = () => {
    const at = 0
    const end = sceneEnd || total || 5
    const clip = {
      id: newClipId(),
      start: Math.round(at * 1000) / 1000,
      duration: Math.round(Math.max(0.2, end - at) * 1000) / 1000,
    }
    tracks.addAdjust(clip)
    select({ kind: 'adjust', id: clip.id })
    toast.success('Camada de ajuste adicionada')
  }

  const addTextOverlay = () => {
    const at = Math.min(usePlayhead.getState().time, Math.max(0, total - 0.5))
    const end = sceneEnd > at + 1 ? sceneEnd : at + 3
    const clip: OverlayClip = {
      id: newClipId(),
      kind: 'text',
      asset_id: '',
      start: Math.round(at * 1000) / 1000,
      duration: Math.round(Math.max(0.2, end - at) * 1000) / 1000,
      opacity: 1,
      x: 0,
      y: -1.2, // bottom (CapCut units)
      scale: 1,
      speed: 1,
      volume: 1,
      text_content: 'Novo texto',
      text_style: {
        font_family: 'Arial',
        font_size: 24,
        font_weight: 'bold',
        color: '#FFFFFF',
        alignment: 'center',
        background_color: '#000000',
        background_opacity: 0.8,
        padding: 12,
      },
    }
    tracks.addOverlay(clip)
    select({ kind: 'overlay', id: clip.id })
    toast.success('Camada de texto adicionada', { description: 'Edite o texto no painel à direita.' })
  }

  const appendNarration = (asset: Asset) => {
    if (!asset.duration) {
      toast.error('Áudio sem duração', { description: 'Remova e faça upload novamente.' })
      return
    }
    tracks.appendNarration(asset)
    toast.success('Narração adicionada', { description: `${asset.filename} no fim da narração deste subprojeto.` })
  }

  const addSceneAt = (asset: Asset, index: number) => {
    const isImage = asset.type === 'image'
    const duration = isImage ? IMAGE_DEFAULT_S : asset.duration || IMAGE_DEFAULT_S
    insertScene.mutate(
      {
        projectId,
        scenes,
        index,
        input: {
          narration_text: `Cena ${index + 1}`,
          media_type: isImage ? 'still_image' : 'video_clip',
          video_asset_id: isImage ? undefined : asset.id,
          image_asset_id: isImage ? asset.id : undefined,
          audio_duration: Math.round(duration * 1000) / 1000,
          animation_type: 'none',
          transition_in: 'cut',
          generated_in_flow: false,
          metadata: { sub: subId, video_filename: asset.filename, clip_duration: asset.duration },
        },
      },
      {
        onSuccess: (scene) => {
          select({ kind: 'scene', id: scene.id })
          toast.success(`Cena inserida na posição ${index + 1}`, { description: asset.filename })
        },
        onError: (e) => toast.error('Não foi possível inserir a cena', { description: e.message }),
      }
    )
  }

  const laneDragOver = (lane: Lane) => (e: React.DragEvent) => {
    const types = e.dataTransfer.types
    const isScene = types.includes(SCENE_MIME)
    const isAsset = types.includes(ASSET_MIME)
    if (!isScene && !isAsset) return
    if (isScene && lane !== 'main') return
    if (lane === 'adjust') return
    e.preventDefault()
    e.dataTransfer.dropEffect = isScene ? 'move' : 'copy'
    const t = timeAt(e.clientX)
    const isAudio = dragAsset?.type === 'audio'
    const effectiveLane: Lane = isAsset && isAudio ? (lane === 'narration' ? 'narration' : 'audio') : lane === 'narration' ? 'main' : lane
    const target =
      effectiveLane === 'narration' ? narrationEndT : isAsset && isAudio ? audioDropTime(t, dragAsset?.id) : isScene || effectiveLane === 'main' ? boundaryTime(insertIndexAt(t)) : t
    if (dropHint?.lane !== effectiveLane || Math.abs((dropHint?.time ?? -1) - target) > 1e-3) setDropHint({ lane: effectiveLane, time: target })
  }

  const laneDrop = (lane: Lane) => (e: React.DragEvent) => {
    e.preventDefault()
    setDropHint(null)
    const t = timeAt(e.clientX)

    // Scene reorder
    const fromScene = e.dataTransfer.getData(SCENE_MIME)
    if (fromScene !== '') {
      const from = Number(fromScene)
      let to = insertIndexAt(t)
      if (from < to) to -= 1
      setDraggedScene(null)
      if (Number.isNaN(from) || from === to) return
      const next = [...scenes]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      reorderScenes.mutate(
        { projectId, scenes: next },
        { onError: (err) => toast.error('Falha ao reordenar', { description: err.message }) }
      )
      return
    }

    // Media from the library
    const asset = assetById.get(e.dataTransfer.getData(ASSET_MIME)) || dragAsset
    if (!asset) return
    if (asset.type === 'audio') return lane === 'narration' ? appendNarration(asset) : addAudioClip(asset, audioDropTime(t, asset.id))
    if (lane === 'audio') {
      toast.info('Essa faixa é só de áudio', { description: 'Solte vídeos e imagens na faixa Mídia ou Sobreposição.' })
      return
    }
    if (lane === 'overlay') return addOverlay(asset, t * scale <= 8 ? 0 : t)
    addSceneAt(asset, insertIndexAt(t))
  }

  const laneDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropHint(null)
  }

  const isSelected = (kind: 'scene' | 'overlay' | 'audio' | 'adjust' | 'narration', id: string) =>
    selectedItems.some(item => item.kind === kind && item.id === id)
  const accepting = (lane: Lane) => {
    if (!dragAsset) return false
    if (dragAsset.type === 'audio') return lane === 'audio' || lane === 'narration' || lane === 'sfx'
    return lane === 'main' || lane === 'overlay'
  }
  const laneClass = (lane: Lane) =>
    cn('relative rounded-md transition-colors', accepting(lane) && 'bg-primary/[0.06] outline outline-1 outline-dashed outline-primary/40')

  const sourceMax = (assetId: string, speed: number, inPoint = 0) => {
    const a = assetById.get(assetId)
    return a?.type === 'image' || !a?.duration ? undefined : Math.max(0.2, (a.duration - inPoint) / (speed || 1))
  }

  // ---- Split scene at playhead ----------------------------------------------------
  const selectedSceneAtPlayhead = useMemo(() => {
    if (activeSceneIndex === undefined) return null
    // Find the scene under the playhead
    const scene = timeline.find((t) => activeSceneIndex >= t.start && activeSceneIndex < t.start + t.duration)
    return scene?.scene ?? null
  }, [timeline, activeSceneIndex])

  const splitAt = useCallback(async (activeSceneIndex: number | undefined, clicked?: TimedScene) => {
    if (splitScene.isPending) return
    console.log('[Cut] Starting cut at playhead:', activeSceneIndex)
    
    if (activeSceneIndex === undefined) {
      console.log('[Cut] No playhead position')
      return
    }
    
    if (!clicked && selection?.kind === 'narration') {
      const index = Number(selection.id), original = narrationTrack[index]
      if (!original) return
      const parts = splitAudioClip({...original,id:'narration',volume:original.volume ?? 1,speed:original.speed || 1},activeSceneIndex,'right')
      if (!parts) { toast.info('Posicione a agulha dentro da narração para dividir.'); return }
      const after = narrationTrack.flatMap((n,i)=>i===index ? parts.map(({id,...part})=>part) : [n])
      tracks.replaceNarration(after)
      const history = cutHistory.slice(0,cutHistoryIndex+1)
      history.push({sceneId:'narration',beforeDuration:original.duration,afterDuration:parts[0].duration,beforeTrim:0,afterTrim:0,narrationEdit:{before:narrationTrack,after}})
      setCutHistory(history);setCutHistoryIndex(history.length-1);select({kind:'narration',id:String(index+1)});return
    }
    if (!clicked && selection?.kind === 'audio') {
      const original = audioClips.find(c => c.id === selection.id)
      const parts = original && splitAudioClip(original, activeSceneIndex, crypto.randomUUID())
      if (!original || !parts) { toast.info('Posicione a agulha dentro do áudio para dividir.'); return }
      tracks.replaceAudioParts([original.id], parts)
      const nextHistory = cutHistory.slice(0, cutHistoryIndex + 1)
      nextHistory.push({ sceneId: original.id, beforeDuration: original.duration, afterDuration: parts[0].duration, beforeTrim: original.in_point || 0, afterTrim: original.in_point || 0, audioSplit: { original, parts } })
      setCutHistory(nextHistory)
      setCutHistoryIndex(nextHistory.length - 1)
      select({ kind: 'audio', id: parts[1].id })
      return
    }
    if (!clicked && selection?.kind === 'overlay') {
      const selected = overlays.find(o => o.id === selection.id)
      if (!selected || activeSceneIndex <= selected.start + 0.05 || activeSceneIndex >= selected.start + selected.duration - 0.05) { toast.info('Posicione a agulha dentro da overlay para dividir.'); return }
      const pair = selected.assembly_bar && overlays.find(o => o.id !== selected.id && o.assembly_bar && o.assembly_bar !== selected.assembly_bar && o.asset_id === selected.asset_id && Math.abs(o.start - selected.start) < 0.001 && Math.abs(o.duration - selected.duration) < 0.001)
      tracks.splitOverlays([selected.id, ...(pair ? [pair.id] : [])], activeSceneIndex)
      return
    }
    const scene = clicked?.scene ?? selectedSceneAtPlayhead
    console.log('[Cut] Selected scene:', scene)
    
    if (!scene) {
      toast.info('Nenhuma cena no playhead', { description: 'Posicione o playhead sobre uma cena de imagem ou vídeo para cortar.' })
      return
    }
    
    const timedScene = timeline.find((t) => t.scene.id === scene.id)
    if (!timedScene) return

    const splitPoint = activeSceneIndex - timedScene.start
    console.log('[Cut] Split point:', splitPoint, 'Scene duration:', timedScene.duration)
    
    if (splitPoint <= 0.1) {
      toast.info('Posição muito próxima do início', { description: 'Mova a linha de tempo para um ponto dentro da cena.' })
      return
    }
    
    if (splitPoint >= timedScene.duration - 0.1) {
      toast.info('Posição muito próxima do fim', { description: 'A cena já termina aqui.' })
      return
    }

    try {
      console.log('[Cut] Cutting scene', scene.id, 'at', splitPoint, 'seconds')
      
      const sourceEnd = Math.min(timedScene.videoAsset?.duration || Infinity, Number(scene.metadata?.trim_end) || Infinity)
      if (timedScene.scene.video_asset_id && timedScene.trim + motionTime(timedScene, splitPoint) * timedScene.rate >= sourceEnd) {
        toast.info('Não é possível dividir após o fim do vídeo original.')
        return
      }
      await patchScene.flush(true)
      const right = await splitScene.mutateAsync({ projectId, scenes, scene, index: timedScene.index, point: splitPoint, duration: timedScene.duration, trim: timedScene.trim, rate: timedScene.rate })
      const nextHistory = cutHistory.slice(0, cutHistoryIndex + 1)
      nextHistory.push({ sceneId: scene.id, beforeDuration: timedScene.duration, afterDuration: splitPoint, beforeTrim: timedScene.trim, afterTrim: timedScene.trim, split: { original: scene, right, rate: timedScene.rate } })
      setCutHistory(nextHistory)
      setCutHistoryIndex(nextHistory.length - 1)
      requestAnimationFrame(() => {
        for (const node of scroller.current?.querySelectorAll<HTMLElement>('[data-scene-media]') ?? []) {
          if (node.dataset.selectionId === scene.id) flashSceneEdge(node, 'right')
          if (node.dataset.selectionId === right.id) flashSceneEdge(node, 'left')
        }
      })
      toast.success('Cena dividida', { description: 'As duas partes foram mantidas. Selecione a fatia que deseja excluir.' })
      select({ kind: 'scene', id: right.id })
    } catch (err) {
      console.error('[Cut] Failed:', err)
      toast.error('Falha ao cortar', { description: err instanceof Error ? err.message : 'Erro desconhecido' })
    }
  }, [selectedSceneAtPlayhead, timeline, activeSceneIndex, projectId, scenes, select, patchScene, splitScene, cutHistory, cutHistoryIndex, selection, overlays, tracks, audioClips, narrationTrack])
  const handleSplitAtPlayhead = useCallback(() => splitAt(activeSceneIndex), [splitAt, activeSceneIndex])


  // Undo last cut
  // Capture the settled positions before a structural edit. Assembly may replace scene IDs.
  const motionSnapshot = useRef(new Map<string, { left: number; width: number }[]>())
  const captureSceneLayout = useCallback(() => {
    const positions = new Map<string, { left: number; width: number }[]>()
    for (const el of scroller.current?.querySelectorAll<HTMLElement>('[data-scene-media]') ?? []) {
      const key = el.dataset.sceneMedia!
      const group = positions.get(key) ?? []
      group.push({ left: el.offsetLeft, width: el.offsetWidth })
      positions.set(key, group)
    }
    motionSnapshot.current = positions
  }, [])
  const revealSceneLayout = useCallback(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    for (const el of scroller.current?.querySelectorAll<HTMLElement>('[data-scene-media]') ?? []) {
      const previous = motionSnapshot.current.get(el.dataset.sceneMedia!)?.shift()
      gsap.fromTo(el, {
        x: previous ? previous.left - el.offsetLeft : 0,
        scaleX: previous && el.offsetWidth ? previous.width / el.offsetWidth : 1,
        opacity: previous ? 0.8 : 0.35, transformOrigin: 'left center',
      }, { x: 0, scaleX: 1, opacity: 1, duration: 0.2, ease: 'power2.out',
        overwrite: 'auto', clearProps: 'transform,transformOrigin,opacity' })
    }
    motionSnapshot.current.clear()
  }, [])
  useEffect(() => {
    let frame = 0
    const begin = () => captureSceneLayout()
    const finish = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(revealSceneLayout) }
    window.addEventListener('arsenal:assembly-start', begin)
    window.addEventListener('arsenal:assembly-applied', finish)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('arsenal:assembly-start', begin)
      window.removeEventListener('arsenal:assembly-applied', finish)
    }
  }, [captureSceneLayout, revealSceneLayout])
  const handleUndo = useCallback(async () => {
    if (splitScene.isPending || undoSplit.isPending || deleteScene.isPending || insertScene.isPending) return
    if (cutHistoryIndex < 0) {
      toast.info('Nada para desfazer')
      return
    }

    captureSceneLayout()
    const entry = cutHistory[cutHistoryIndex]
    if (entry.restoreAssembly) {
      if (restoringAssembly.current) return
      restoringAssembly.current = true
      try {
        captureSceneLayout()
        await tracks.flush()
        await patchScene.flush(true)
        await entry.restoreAssembly(false)
        setCutHistoryIndex(cutHistoryIndex - 1)
        select(null)
        requestAnimationFrame(revealSceneLayout)
      } catch (error) { toast.error(error instanceof Error ? error.message : 'Falha ao restaurar a montagem.') }
      finally { restoringAssembly.current = false }
      return
    }
    if (entry.narrationEdit) { tracks.replaceNarration(entry.narrationEdit.before); select(null); setCutHistoryIndex(cutHistoryIndex-1); return }
    if (entry.removedAudio) { tracks.replaceAudioParts([entry.removedAudio.id], [entry.removedAudio]); setCutHistoryIndex(cutHistoryIndex - 1); return }
    if (entry.audioSplit) { tracks.replaceAudioParts(entry.audioSplit.parts.map(c => c.id), [entry.audioSplit.original]); select({kind:'audio',id:entry.audioSplit.original.id}); setCutHistoryIndex(cutHistoryIndex - 1); return }
    if (entry.sceneEdits) { for (const edit of entry.sceneEdits) patchScene(edit.id, edit.before); setCutHistoryIndex(cutHistoryIndex - 1); return }
    if (entry.sceneEdit) { patchScene(entry.sceneId, entry.sceneEdit.before); setCutHistoryIndex(cutHistoryIndex - 1); return }
    if (entry.crop) { tracks.restoreCrop(entry.crop.id, entry.crop.before); setCutHistoryIndex(cutHistoryIndex - 1); return }
    if (entry.deletion) {
      const { scene: saved, previousId, nextId, index } = entry.deletion
      if (scenes.some(s => s.id === saved.id)) { toast.error('A cena já existe na timeline.'); return }
      const before = nextId ? scenes.findIndex(s => s.id === nextId) : -1
      const after = previousId ? scenes.findIndex(s => s.id === previousId) : -1
      const insertAt = before >= 0 ? before : after >= 0 ? after + 1 : Math.min(index, scenes.length)
      try {
        await insertScene.mutateAsync({ projectId, scenes, index: insertAt, input: {
          id: saved.id, narration_text: saved.narration_text, media_type: saved.media_type,
          ...(saved.section_index != null ? { section_index: saved.section_index } : {}),
          ...(saved.image_prompt != null ? { image_prompt: saved.image_prompt } : {}),
          ...(saved.video_prompt != null ? { video_prompt: saved.video_prompt } : {}),
          ...(saved.image_asset_id ? { image_asset_id: saved.image_asset_id } : {}),
          ...(saved.video_asset_id ? { video_asset_id: saved.video_asset_id } : {}),
          ...(saved.audio_asset_id ? { audio_asset_id: saved.audio_asset_id } : {}),
          ...(saved.audio_start != null ? { audio_start: saved.audio_start } : {}),
          ...(saved.audio_duration != null ? { audio_duration: saved.audio_duration } : {}),
          ...(saved.animation_type ? { animation_type: saved.animation_type } : {}),
          ...(saved.transition_in ? { transition_in: saved.transition_in } : {}),
          generated_in_flow: saved.generated_in_flow, metadata: saved.metadata,
        } })
        setCutHistoryIndex(cutHistoryIndex - 1)
        requestAnimationFrame(revealSceneLayout)
        toast.success('Cena restaurada')
      } catch (error) { toast.error('Falha ao restaurar cena', { description: error instanceof Error ? error.message : undefined }) }
      return
    }
    if (entry.split) {
      try {
        const tail = scenes.find(s => s.id === entry.split!.right.id)
        if (!tail) throw new Error('A segunda fatia não existe mais; não é seguro desfazer automaticamente.')
        const sameValue = (a: unknown, b: unknown) => {
          const normalize = (value: unknown): string => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y))) : v) ?? ''
          return normalize(a) === normalize(b)
        }
        const expected = splitSceneData(entry.split.original, entry.afterDuration, entry.beforeDuration, entry.beforeTrim, entry.split.rate)
        if (!sameValue(tail.metadata, expected.right.metadata) || tail.animation_type !== entry.split.right.animation_type || tail.video_asset_id !== entry.split.right.video_asset_id || tail.transition_in !== entry.split.right.transition_in) throw new Error('A segunda fatia foi editada; não é seguro removê-la automaticamente.')
        const expectedTrim = entry.beforeTrim + entry.afterDuration * entry.split.rate
        if (Math.abs((tail.audio_duration || 0) - (entry.beforeDuration - entry.afterDuration)) > 0.001 || Math.abs(Number(tail.metadata?.trim) - expectedTrim) > 0.001) throw new Error('A segunda fatia foi editada; não é seguro removê-la automaticamente.')
        const left = scenes.find(s => s.id === entry.sceneId)
        if (!left || Math.abs((left.audio_duration || 0) - entry.afterDuration) > 0.001 || !sameValue(left.metadata, expected.left.metadata)) throw new Error('A cena foi alterada depois da divisão; não é seguro desfazer automaticamente.')
        await patchScene.flush(true)
        await undoSplit.mutateAsync({ projectId, original: entry.split.original, rightId: entry.split.right.id })
        setCutHistoryIndex(cutHistoryIndex - 1)
        select({ kind: 'scene', id: entry.sceneId })
        requestAnimationFrame(revealSceneLayout)
        toast.success('Divisão desfeita')
      } catch (error) { toast.error('Falha ao desfazer', { description: error instanceof Error ? error.message : undefined }) }
      return
    }
    const scene = scenes.find((s) => s.id === entry.sceneId)
    if (!scene) {
      toast.error('Cena não encontrada')
      return
    }

    console.log('[Undo] Restoring scene', entry.sceneId, 'to duration', entry.beforeDuration)
    patchScene(entry.sceneId, {
      audio_duration: entry.beforeDuration,
      metadata: { ...scene.metadata, trim: entry.beforeTrim },
    })

    setCutHistoryIndex(cutHistoryIndex - 1)
    requestAnimationFrame(revealSceneLayout)
    toast.success('Corte desfeito', { description: 'Ctrl+Y para refazer' })
  }, [captureSceneLayout, revealSceneLayout, cutHistory, cutHistoryIndex, scenes, patchScene, undoSplit, splitScene.isPending, projectId, select, insertScene, deleteScene.isPending, tracks])

  // Redo last undone cut
  const handleRedo = useCallback(async () => {
    if (splitScene.isPending || undoSplit.isPending || deleteScene.isPending || insertScene.isPending) return
    if (cutHistoryIndex >= cutHistory.length - 1) {
      toast.info('Nada para refazer')
      return
    }

    const nextIndex = cutHistoryIndex + 1
    const entry = cutHistory[nextIndex]
    if (entry.restoreAssembly) {
      if (restoringAssembly.current) return
      restoringAssembly.current = true
      try {
        captureSceneLayout()
        await tracks.flush()
        await patchScene.flush(true)
        await entry.restoreAssembly(true)
        setCutHistoryIndex(nextIndex)
        select(null)
        requestAnimationFrame(revealSceneLayout)
      } catch (error) { toast.error(error instanceof Error ? error.message : 'Falha ao restaurar a montagem.') }
      finally { restoringAssembly.current = false }
      return
    }
    if (entry.narrationEdit) { tracks.replaceNarration(entry.narrationEdit.after); select(null); setCutHistoryIndex(nextIndex); return }
    if (entry.removedAudio) { tracks.removeAudio(entry.removedAudio.id); select(null); setCutHistoryIndex(nextIndex); return }
    if (entry.audioSplit) { tracks.replaceAudioParts([entry.audioSplit.original.id], entry.audioSplit.parts); select({kind:'audio',id:entry.audioSplit.parts[1].id}); setCutHistoryIndex(nextIndex); return }
    if (entry.sceneEdits) { for (const edit of entry.sceneEdits) patchScene(edit.id, edit.after); setCutHistoryIndex(nextIndex); return }
    if (entry.sceneEdit) { patchScene(entry.sceneId, entry.sceneEdit.after); setCutHistoryIndex(nextIndex); return }
    if (entry.crop) { tracks.restoreCrop(entry.crop.id, entry.crop.after); setCutHistoryIndex(nextIndex); return }
    if (entry.deletion) {
      const current = scenes.find(s => s.id === entry.sceneId)
      if (!current) { toast.error('Cena não encontrada'); return }
      const saved = entry.deletion.scene
      const normalize = (value: unknown) => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v)
      if (current.audio_duration !== saved.audio_duration || current.video_asset_id !== saved.video_asset_id || normalize(current.metadata) !== normalize(saved.metadata)) { toast.error('A cena foi alterada após a restauração; exclua-a novamente se desejar.'); return }
      try {
        await patchScene.flush(true)
        await deleteScene.mutateAsync(current)
        setCutHistoryIndex(nextIndex)
        if (selection?.kind === 'scene' && selection.id === current.id) select(null)
        toast.success('Exclusão refeita')
      } catch (error) { toast.error('Falha ao refazer exclusão', { description: error instanceof Error ? error.message : undefined }) }
      return
    }
    if (entry.split) {
      const index = scenes.findIndex(s => s.id === entry.sceneId)
      if (index < 0) { toast.error('Cena não encontrada'); return }
      try {
        await patchScene.flush(true)
        const right = await splitScene.mutateAsync({ projectId, scenes, scene: scenes[index], index, point: entry.afterDuration, duration: entry.beforeDuration, trim: entry.beforeTrim, rate: entry.split.rate })
        setCutHistory(history => history.map((item, i) => i === nextIndex && item.split ? { ...item, split: { ...item.split, right } } : item))
        setCutHistoryIndex(nextIndex)
        select({ kind: 'scene', id: right.id })
        toast.success('Divisão refeita')
      } catch (error) { toast.error('Falha ao refazer', { description: error instanceof Error ? error.message : undefined }) }
      return
    }
    const scene = scenes.find((s) => s.id === entry.sceneId)
    if (!scene) {
      toast.error('Cena não encontrada')
      return
    }

    console.log('[Redo] Re-applying cut to scene', entry.sceneId, 'duration', entry.afterDuration)
    patchScene(entry.sceneId, {
      audio_duration: entry.afterDuration,
      metadata: { ...scene.metadata, trim: entry.afterTrim },
    })

    setCutHistoryIndex(nextIndex)
    toast.success('Corte refeito', { description: 'Ctrl+Z para desfazer' })
  }, [cutHistory, cutHistoryIndex, scenes, patchScene, splitScene, undoSplit.isPending, projectId, select, deleteScene, selection, insertScene.isPending, tracks])

  const sceneClipboard = useRef<{ projectId: string; scene: Scene } | null>(null)
  const audioClipboard = useRef<{ projectId: string; clip: AudioClip } | null>(null)
  const copyAudio = useCallback(() => {
    const clip = selection?.kind === 'audio' && audioClips.find(c => c.id === selection.id)
    if (!clip) return false
    sceneClipboard.current = null
    audioClipboard.current = { projectId, clip: structuredClone(clip) }
    toast.success('Áudio copiado')
    return true
  }, [audioClips, selection, projectId])
  const pasteAudio = useCallback(() => {
    const copied = audioClipboard.current
    if (!copied || copied.projectId !== projectId) return false
    const anchor = selection?.kind === 'audio' && audioClips.find(c => c.id === selection.id)
    const start = Math.max(usePlayhead.getState().time, anchor ? anchor.start + anchor.duration : 0)
    const clip = { ...copied.clip, id: newClipId(), start }
    tracks.addAudio(clip)
    select({ kind: 'audio', id: clip.id })
    toast.success('Áudio duplicado')
    return true
  }, [projectId, audioClips, selection, tracks, select])
  const pastingScene = useRef(false)
  const pasteScene = useCallback(async () => {
    const copied = sceneClipboard.current
    if (!copied || copied.projectId !== projectId || pastingScene.current || busy || insertScene.isPending) return
    pastingScene.current = true
    try {
      await patchScene.flush(true)
      const selectedIndex = selection?.kind === 'scene' ? scenes.findIndex(scene => scene.id === selection.id) : -1
      const index = selectedIndex >= 0 ? selectedIndex + 1 : scenes.length
      const input = toSceneInput(copied.scene)
      const created = await insertScene.mutateAsync({ projectId, scenes, index, input: {
        ...input,
        image_asset_id: input.image_asset_id ?? undefined,
        video_asset_id: input.video_asset_id ?? undefined,
        audio_asset_id: input.audio_asset_id ?? undefined,
        audio_start: input.audio_start ?? undefined,
        audio_duration: input.audio_duration ?? undefined,
        animation_type: input.animation_type ?? undefined,
        transition_in: input.transition_in ?? undefined,
        ...(copied.scene.section_index != null ? { section_index: copied.scene.section_index } : {}),
        ...(copied.scene.image_prompt != null ? { image_prompt: copied.scene.image_prompt } : {}),
        ...(copied.scene.video_prompt != null ? { video_prompt: copied.scene.video_prompt } : {}),
        metadata: { ...input.metadata, sub: subId },
      } })
      select({ kind: 'scene', id: created.id })
      toast.success('Cena duplicada')
    } catch (error) {
      toast.error('Não foi possível colar a cena', { description: error instanceof Error ? error.message : undefined })
    } finally { pastingScene.current = false }
  }, [projectId, busy, insertScene, patchScene, selection, scenes, subId, select])

  const freezing = useRef(false)
  const freezeScene = useCallback(async (item: TimedScene, time: number) => {
    if (freezing.current || !item.videoAsset) return
    if (frameHold(item.scene, item.duration)) { toast.info('Remova o congelamento anterior antes de criar uma nova cena.'); return }
    freezing.current = true
    const loadingToast = toast.loading('Criando quadro congelado…')
    let right: Scene | undefined
    let uploaded = false
    try {
      await patchScene.flush(true)
      const response = await fetch(await mediaUrl(item.videoAsset))
      if (!response.ok) throw new Error('Não foi possível carregar o vídeo.')
      const url = URL.createObjectURL(await response.blob())
      let file: File
      try {
        const video = document.createElement('video')
        video.preload = 'auto'
        video.muted = true
        video.src = url
        await new Promise<void>((resolve, reject) => {
          video.onloadeddata = () => resolve()
          video.onerror = () => reject(new Error('Não foi possível abrir o vídeo.'))
        })
        const point = Math.max(0, Math.min(item.duration, time - item.start))
        const target = Math.max(0, Math.min(sourceTimeAt(item, point), video.duration - 0.001))
        if (Math.abs(video.currentTime - target) > 0.001) {
          await new Promise<void>((resolve, reject) => {
            video.onseeked = () => resolve()
            video.onerror = () => reject(new Error('Não foi possível acessar o quadro.'))
            video.currentTime = target
          })
        }
        const canvas = document.createElement('canvas')
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
        const context = canvas.getContext('2d')
        if (!context || !canvas.width || !canvas.height) throw new Error('Não foi possível capturar o quadro.')
        context.drawImage(video, 0, 0)
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
        if (!blob) throw new Error('Não foi possível criar a imagem do quadro.')
        file = new File([blob], 'Quadro congelado.png', { type: 'image/png' })
      } finally {
        URL.revokeObjectURL(url)
      }
      const asset = await uploadAsset.mutateAsync({ project_id: projectId, sequenceId: subId, type: 'image', file })
      uploaded = true
      const point = Math.max(0, Math.min(item.duration, time - item.start))
      const middle = point > 0.001 && point < item.duration - 0.001
      if (middle) {
        right = await splitScene.mutateAsync({ projectId, scenes, scene: item.scene, index: item.index, point, duration: item.duration, trim: item.trim, rate: item.rate })
      }
      const updated = right ? [...scenes.slice(0, item.index + 1), right, ...scenes.slice(item.index + 1)] : scenes
      const position = middle || point >= item.duration - 0.001 ? item.index + 1 : item.index
      const metadata: Record<string, unknown> = { ...item.scene.metadata, sub: subId, freeze_frame: null, volume: 0 }
      delete metadata.trim
      delete metadata.trim_end
      delete metadata.speed
      const created = await insertScene.mutateAsync({
        projectId, scenes: updated, index: position,
        input: { narration_text: 'Quadro congelado', media_type: 'still_image', image_asset_id: asset.id,
          audio_duration: 2, animation_type: 'none', transition_in: 'cut', generated_in_flow: false, metadata },
      })
      select({ kind: 'scene', id: created.id })
      onSeek(item.start + (middle ? point : position === item.index ? 0 : item.duration))
      toast.success('Quadro congelado adicionado como nova cena.')
    } catch (error) {
      if (right) {
        try { await undoSplit.mutateAsync({ projectId, original: item.scene, rightId: right.id }) }
        catch { toast.error('Não foi possível restaurar a divisão. Confira as cenas na timeline.') }
      }
      toast.error('Não foi possível congelar o quadro.', {
        description: (error instanceof Error ? error.message : 'Tente novamente.') + (uploaded ? ' A imagem capturada ficou na biblioteca.' : ''),
      })
    } finally {
      toast.dismiss(loadingToast)
      freezing.current = false
    }
  }, [projectId, subId, scenes, patchScene, uploadAsset, splitScene, undoSplit, insertScene, select, onSeek])

  useEffect(() => {
    const handle = (event: Event) => {
      const detail = (event as CustomEvent<{projectId: string; subId: string; sceneId: string; time: number}>).detail
      if (detail.projectId !== projectId || detail.subId !== subId) return
      const item = timeline.find(scene => scene.scene.id === detail.sceneId)
      if (item) void freezeScene(item, detail.time)
    }
    window.addEventListener('editor:freeze-frame', handle)
    return () => window.removeEventListener('editor:freeze-frame', handle)
  }, [projectId, subId, timeline, freezeScene])

  // Keyboard shortcuts for undo/redo and split
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isConfirmOpen() || e.defaultPrevented || (e.target as HTMLElement)?.closest('[role="dialog"], [role="alertdialog"]')) return
      const target = e.target as HTMLElement | null
      const key = e.key.toLowerCase()
      const historyShortcut = (e.ctrlKey || e.metaKey) && (key === "z" || key === "y")
      if (!historyShortcut && target?.closest('input:not([type=range]), textarea, select, [contenteditable="true"], [role="textbox"]')) return
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !target?.closest('input, select, textarea, [role="slider"], [contenteditable="true"]')) {
        const time = usePlayhead.getState().time
        if (key === 'arrowright' || key === 'arrowleft') {
          e.preventDefault()
          const rate = Number.isFinite(fps) && fps > 0 ? fps : 30
          const frame = Math.round(time * rate) + (key === 'arrowright' ? 1 : -1)
          onSeek(Math.min(total, Math.max(0, frame / rate)))
          return
        }
        if (key === 'pageup' || key === 'pagedown') {
          e.preventDefault()
          const destination = key === 'pageup' ? [...timeline].reverse().find(item => item.start < time - 0.001) : timeline.find(item => item.start > time + 0.001)
          if (destination) onSeek(destination.start)
          return
        }
      }
      if ((e.ctrlKey || e.metaKey) && ((key === 'c' && copyAudio()) || (key === 'v' && pasteAudio()))) {
        e.preventDefault()
        return
      }
      if ((e.ctrlKey || e.metaKey) && key === 'c' && selection?.kind === 'scene') {
        const scene = scenes.find(item => item.id === selection.id)
        if (scene) { e.preventDefault(); audioClipboard.current = null; sceneClipboard.current = { projectId, scene: structuredClone(scene) }; toast.success('Cena copiada') }
        return
      }
      if ((e.ctrlKey || e.metaKey) && key === 'v' && sceneClipboard.current?.projectId === projectId) {
        e.preventDefault(); void pasteScene(); return
      }
      if ((e.ctrlKey || e.metaKey) && key === 'a' && timeline.length) { e.preventDefault(); selectAllScenes(timeline[0].scene.id); return }
      // Undo: Ctrl+Z
      if ((e.ctrlKey || e.metaKey) && key === 'z' && !e.shiftKey) {
        e.preventDefault()
        handleUndo()
      }
      // Redo: Ctrl+Y or Ctrl+Shift+Z
      else if (((e.ctrlKey || e.metaKey) && key === 'y') || ((e.ctrlKey || e.metaKey) && e.shiftKey && key === 'z')) {
        e.preventDefault()
        handleRedo()
      }
      else if (key === 'e' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const scene = selection?.kind === 'scene' ? scenes.find(s => s.id === selection.id) : undefined
        if (scene) { e.preventDefault(); onEditScene?.(scene) }
      }
      // Cut: Ctrl+B or S
      else if ((e.ctrlKey || e.metaKey) && key === 'b') {
        e.preventDefault()
        handleSplitAtPlayhead()
      } else if (key === 's' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        handleSplitAtPlayhead()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleSplitAtPlayhead, handleUndo, handleRedo, fps, onSeek, timeline, total, selection, scenes, onEditScene, selectAllScenes, projectId, copyAudio, pasteAudio, pasteScene])

  useEffect(() => {
    function edit(event: Event) {
      if (busy) return
      switch ((event as CustomEvent<string>).detail) {
        case 'Desfazer': void handleUndo(); break
        case 'Refazer': void handleRedo(); break
        case 'Cortar': void handleSplitAtPlayhead(); break
        case 'Copiar': {
          if (copyAudio()) break
          const scene = selection?.kind === 'scene' && scenes.find(item => item.id === selection.id)
          if (scene) {
            audioClipboard.current = null; sceneClipboard.current = { projectId, scene: structuredClone(scene) }
            toast.success('Cena copiada')
          }
          break
        }
        case 'Colar': if (!pasteAudio() && sceneClipboard.current?.projectId === projectId) void pasteScene(); break
        case 'Selecionar tudo': if (timeline.length) selectAllScenes(timeline[0].scene.id); break
        case 'Remover':
        case 'Excluir': removeSelected(); break
      }
    }
    window.addEventListener('editor:edit', edit)
    return () => window.removeEventListener('editor:edit', edit)
  }, [busy, handleUndo, handleRedo, handleSplitAtPlayhead, selection, scenes, projectId, copyAudio, pasteAudio, pasteScene, timeline, selectAllScenes, removeSelected])

  const replaceItem = timeline.find(t => t.scene.id === replaceId)
  return (
    <div className="flex h-full flex-col bg-surface-1">
      <Dialog open={!!replaceItem} onOpenChange={open => { if (!open && !savingPhoto) setReplaceId('') }}>
        <DialogContent className="max-w-2xl" onKeyDown={e => e.stopPropagation()}>
          <DialogTitle>Trocar por Imagem</DialogTitle>
          <DialogDescription>Cena {(replaceItem?.index ?? 0) + 1} · {replaceItem?.duration.toFixed(2)} s</DialogDescription>
          <div className="grid max-h-[48vh] grid-cols-3 gap-2 overflow-y-auto">
            {projectPhotos.map(a => <button type="button" key={a.id} aria-pressed={photoId === a.id} onClick={() => setPhotoId(a.id)}
              className="min-w-0 rounded border p-1 text-left aria-pressed:border-primary">
              <img className="h-24 w-full object-contain" loading="lazy" src={a.metadata?.thumbnail || a.url} alt=""/>
              <span className="block truncate text-xs" title={a.filename}>{a.filename}</span>
            </button>)}
          </div>
          {!projectPhotos.length && <p>Importe uma imagem na biblioteca deste projeto.</p>}
          <label>Movimento <select className="rounded bg-background p-2" value={movement} onChange={e => setMovement(e.target.value)}>
            <option value="zoom_suave">Zoom suave</option><option value="zoom_out">Afastamento</option>
            <option value="pan">Panorâmica</option><option value="none">Sem movimento</option>
          </select></label>
          <Button disabled={savingPhoto || !photoId} onClick={async () => {
            const photo = projectPhotos.find(a => a.id === photoId)
            if (!photo || !replaceItem) return
            setSavingPhoto(true)
            try {
              const metadata = { ...replaceItem.scene.metadata }
              for (const key of ['trim','trim_end','freeze_frame','speed','playback_rate','clip_duration','anim','in_point']) delete metadata[key]
              patchScene(replaceId, { metadata: { ...metadata, video_filename: photo.filename }, media_type: 'still_image',
                image_asset_id: photo.id, video_asset_id: null, audio_duration: replaceItem.duration, animation_type: movement })
              await patchScene.flush(true)
              setReplaceId('')
              toast.success('Imagem aplicada à cena')
            } catch { /* The save hook reports the error and retains the pending edit. */ }
            finally { setSavingPhoto(false) }
          }}>{savingPhoto ? 'Aplicando…' : 'Aplicar imagem'}</Button>
        </DialogContent>
      </Dialog>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex min-w-0 items-center gap-3">
          <h2 className="sr-only">Timeline</h2>
          <div role="tablist" aria-label="Sequências" className="flex min-w-0 items-center gap-1 overflow-x-auto rounded-lg border border-border bg-surface-0 p-0.5">
            {subprojects.map((sp) => {
              const active = sp.id === activeSub
              const dur = Math.max(
                sp.narration_track.reduce((a, n) => Math.max(a, n.start + n.duration), 0),
                active ? total : 0
              )
              return (
                <ContextMenu.Root key={sp.id}><ContextMenu.Trigger asChild><div ref={node => animateArrival(node, 'tab', sp.id)} className="group/tab relative flex shrink-0 items-center">
                  {renaming === sp.id ? (
                    <input
                      autoFocus
                      defaultValue={sp.name}
                      aria-label="Nome da sequência"
                      className="h-7 w-36 rounded-md border border-primary bg-surface-1 px-2 font-display text-[13px] font-bold outline-none"
                      onBlur={(e) => {
                        onRenameSub(sp.id, e.currentTarget.value)
                        setRenaming(null)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                        if (e.key === 'Escape') setRenaming(null)
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => onSelectSub(sp.id)}
                      onDoubleClick={() => setRenaming(sp.id)}
                      title="Duplo clique pra renomear"
                      className={cn(
                        'flex h-7 cursor-pointer items-center gap-2 rounded-md px-2.5 transition-colors duration-150',
                        'pr-6',
                        active ? 'bg-surface-3 text-foreground shadow-[inset_0_-2px_0_hsl(var(--primary))]' : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'
                      )}
                    >
                      <span className="font-display text-[13px] font-bold">{sp.name}</span>
                      <span className="font-mono text-[10px] tabular-nums opacity-80">{formatTime(dur)}</span>
                    </button>
                  )}
                  {renaming !== sp.id && (
                    <button
                      type="button"
                      onClick={() => onCloseSub(sp.id)}
                      aria-label={`Fechar aba ${sp.name}`}
                      title="Fechar aba (a sequência continua salva no projeto)"
                      className="absolute right-1 flex h-4 w-4 cursor-pointer items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-surface-3 hover:text-foreground focus-visible:opacity-100 group-hover/tab:opacity-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div></ContextMenu.Trigger><ContextMenu.Portal><ContextMenu.Content className="z-50 min-w-48 rounded-lg border border-border bg-surface-1 p-1 shadow-xl"><ContextMenu.Item className="cursor-pointer rounded px-3 py-2 text-sm outline-none focus:bg-surface-3" onSelect={() => onDuplicateSub(sp.id)}>Dividir projeto — duplicar sequência</ContextMenu.Item></ContextMenu.Content></ContextMenu.Portal></ContextMenu.Root>
              )
            })}
            <button
              type="button"
              onClick={onAddSub}
              aria-label="Nova sequência"
              title="Nova sequência (vira outra linha do tempo no CapCut)"
              className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
            {timeline.length} cenas · {formatTime(total)}
          </span>
          {busy && status && (
            <span className="flex items-center gap-1.5 font-mono text-[11px] text-primary" role="status">
              <Loader2 className="h-3 w-3 animate-spin" /> {status}
            </span>
          )}
        </div>
        <div role="toolbar" aria-label="Ferramentas da timeline" className="flex max-w-full min-w-0 flex-nowrap items-center gap-1 overflow-x-auto whitespace-nowrap [&>*]:shrink-0 [&_button]:h-7 [&_button]:px-2 [&_button]:text-[11px] [&_button_svg]:h-3.5 [&_button_svg]:w-3.5 [&_button[aria-label]]:min-w-7">
          <div className="flex items-center rounded-md border border-border" role="group" aria-label="Histórico de cortes">
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={handleUndo} disabled={busy || splitScene.isPending || undoSplit.isPending || deleteScene.isPending || insertScene.isPending || cutHistoryIndex < 0} aria-label="Desfazer edição" title="Desfazer edição (Ctrl+Z)"><Undo2 /></Button>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={handleRedo} disabled={busy || splitScene.isPending || undoSplit.isPending || deleteScene.isPending || insertScene.isPending || cutHistoryIndex >= cutHistory.length - 1} aria-label="Refazer edição" title="Refazer edição (Ctrl+Y ou Ctrl+Shift+Z)"><Redo2 /></Button>
          </div>
          <Button variant={magnetEnabled ? "secondary" : "ghost"} size="icon" className="h-8 w-8" aria-label="Ímã da timeline" aria-pressed={magnetEnabled} title={magnetEnabled ? "Desativar ímã" : "Ativar ímã"} onClick={() => setMagnetEnabled(v => !v)}><Magnet /></Button>
          <div className="mr-1 flex items-center rounded-md border border-border" role="group" aria-label="Zoom da timeline">
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => zoom(1 / 1.5)} aria-label="Diminuir zoom">
              <ZoomOut />
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => { stopFit(); setPps(null) }} aria-label="Ajustar à largura">
              <Maximize2 />
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => zoom(1.5)} aria-label="Aumentar zoom">
              <ZoomIn />
            </Button>
          </div>
          <div className="mr-1 flex items-center rounded-md border border-border" role="group" aria-label="Altura das faixas">
            <span className="px-2 text-[11px] text-muted-foreground">Altura</span>
            <Button variant="ghost" size="icon" onClick={() => resizeTracks(1 / 1.25)} aria-label="Diminuir altura de todas as faixas" title="Diminuir altura das faixas">−</Button>
            <Button variant="ghost" size="icon" onClick={() => resizeTracks(1.25)} aria-label="Aumentar altura de todas as faixas" title="Aumentar altura das faixas">+</Button>
            <Button variant="ghost" size="sm" onClick={fitAllTracks} title="Encaixar todas as faixas e toda a duração no espaço disponível">Ajustar tudo</Button>
          </div>
          <Button size="sm" variant={allScenes ? "secondary" : "ghost"} onClick={() => { if (timeline.length) selectAllScenes(timeline[0].scene.id) }} disabled={!timeline.length} title="Selecionar todas as cenas (Ctrl+A)">Selecionar todas</Button>
          {selection?.kind === 'scene' && <Button size="sm" variant="ghost" onClick={() => { const scene = scenes.find(s => s.id === selection.id); if (scene) onEditScene?.(scene) }} aria-label="Editar cena selecionada" title="Editar cena selecionada"><Pencil /> Editar cena</Button>}
          <CaptionButton key={`${projectId}:${subId}`} tracks={tracks} timeline={timeline} />
          <OrganizeScenesButton key={`organize:${projectId}:${subId}`} tracks={tracks} timeline={timeline} disabled={busy || reorderScenes.isPending} onReorder={next => reorderScenes.mutateAsync({ projectId, scenes: next })} />
          <NarrationButton onGenerated={revealGeneratedClip} key={`voice:${projectId}:${subId}`} projectId={projectId} sequenceId={subId} tracks={tracks} timeline={timeline} sequenceDuration={total} />
          <Button size="sm" onClick={onOpenAssembly} disabled={busy}>
            <Wand2 /> Juntar
          </Button>
          <Button 
            size="sm" 
            variant="outline" 
            onClick={handleSplitAtPlayhead} 
            disabled={busy || splitScene.isPending || (!selectedSceneAtPlayhead && selection?.kind !== 'overlay' && selection?.kind !== 'audio' && selection?.kind !== 'narration')}
            title="Cortar clipe na posição atual (Ctrl+B)"
          >
            <Scissors /> Cortar
          </Button>
          <Button size="icon" variant="outline" className="h-8 w-8" onClick={onAddScene} aria-label="Adicionar cena manualmente">
            <Plus />
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
      <div role="toolbar" aria-label="Ferramentas da timeline" aria-orientation="vertical" className="flex w-10 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-border bg-surface-1 py-1">
        {editTools.map(([id,label,icon])=>{
          const Icon=ToolIcons[icon]
          return <button type="button" key={id} title={label} aria-label={label} aria-pressed={tool===id} onClick={()=>setTool(id)}
            className={tool===id?'rounded bg-brand-cyan/15 p-1.5 text-brand-cyan':'rounded p-1.5 text-muted-foreground hover:bg-surface-2 hover:text-foreground'}><Icon size={16}/></button>
        })}
      </div>
      {/* Lanes */}
      <div ref={scroller} onScroll={event=>setScrollOffset(event.currentTarget.scrollLeft)} className="relative min-h-0 flex-1 overflow-x-auto overflow-y-auto">
        {isLoading ? (
          <div className="flex gap-2 p-4">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-16 w-32 animate-pulse rounded-md bg-surface-2" />
            ))}
          </div>
        ) : (
          <div className="relative flex h-full" style={{ width: contentWidth + GUTTER, minHeight: 28 + (baseTrackHeight - 28) * laneScale, ['--lane-scale' as string]: laneScale }}>
            {/* Sticky lane labels */}
            <div className="sticky left-0 z-40 flex self-stretch shrink-0 flex-col border-r border-border/80 bg-gradient-to-br from-neutral-900 via-neutral-950 to-black text-[11px] text-muted-foreground shadow-lg" style={{ width: GUTTER }}>
              <div className="sticky top-0 z-50 flex h-7 shrink-0 items-center justify-center border-b border-border/50 bg-neutral-950"><SequenceTimecode /></div>
              <div className="mt-[calc(6px*var(--lane-scale))] flex h-[calc(28px*var(--lane-scale))] shrink-0 items-center gap-1.5 pl-2.5 pr-1 transition-colors hover:bg-white/5">
                <SlidersVertical className="h-3.5 w-3.5 text-brand-cyan" aria-hidden /> 
                <span className="font-medium">Ajuste</span>
                <button
                  type="button"
                  onClick={addAdjust}
                  aria-label="Adicionar camada de ajuste"
                  title="Adicionar camada de ajuste (filtro) no ponto da agulha"
                  className="ml-auto flex h-5 w-5 cursor-pointer items-center justify-center rounded-md border border-border/60 text-muted-foreground transition-all hover:border-brand-cyan/60 hover:bg-brand-cyan/10 hover:text-brand-cyan"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
              <div className="mt-[calc(6px*var(--lane-scale))] flex h-[calc(36px*var(--lane-scale))] shrink-0 items-center gap-1.5 px-2.5 transition-colors hover:bg-white/5">
                <Type className="h-3.5 w-3.5 text-amber-400" aria-hidden /> 
                <span className="font-medium">Texto</span>
                <button
                  type="button"
                  onClick={addTextOverlay}
                  aria-label="Adicionar camada de texto"
                  title="Adicionar camada de texto no ponto da agulha"
                  className="ml-auto flex h-5 w-5 cursor-pointer items-center justify-center rounded-md border border-border/60 text-muted-foreground transition-all hover:border-amber-400/60 hover:bg-amber-400/10 hover:text-amber-400"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
              <div className="mt-[calc(6px*var(--lane-scale))] flex h-[calc(36px*var(--lane-scale))] shrink-0 items-center gap-1.5 px-2.5 transition-colors hover:bg-white/5">
                <Layers className="h-3.5 w-3.5 text-violet-400" aria-hidden /> 
                <span className="font-medium">Sobrepor</span>
              </div>
              <div className="mt-[calc(6px*var(--lane-scale))] flex h-[calc(36px*var(--lane-scale))] shrink-0 items-center gap-1.5 px-2.5 transition-colors hover:bg-white/5">
                <Layers className="h-3.5 w-3.5 text-blue-400" aria-hidden /> 
                <span className="font-medium">Overlays</span>
              </div>
              <div className="my-[calc(8px*var(--lane-scale))] flex min-h-[calc(100px*var(--lane-scale))] flex-1 items-center gap-1.5 px-2.5 transition-colors hover:bg-white/5">
                <span className="rounded bg-surface-2 px-1 font-mono text-[10px] text-blue-300">V1</span>
                <span className="font-semibold">Mídia</span>
              </div>
              {narrationLanes.map((lane,index) => <div key={lane} className="flex h-[calc(36px*var(--lane-scale))] shrink-0 items-center gap-1.5 px-2.5 transition-colors hover:bg-white/5">
                <span className="rounded bg-surface-2 px-1 font-mono text-[10px] text-emerald-300">A{index+1}</span>
                <span className="font-medium">{narrationLaneName(lane)}</span>
              </div>)}
              <div className="mt-[calc(6px*var(--lane-scale))] flex h-[calc(36px*var(--lane-scale))] shrink-0 items-center gap-1.5 px-2.5 transition-colors hover:bg-white/5">
                <span className="rounded bg-surface-2 px-1 font-mono text-[10px] text-emerald-300">A{narrationLanes.length+1}</span>
                <span className="font-medium">Áudio</span>
              </div>
              <div className="mb-[calc(6px*var(--lane-scale))] mt-[calc(6px*var(--lane-scale))] flex h-[calc(36px*var(--lane-scale))] shrink-0 items-center gap-1.5 px-2.5 transition-colors hover:bg-white/5">
                <span className="rounded bg-surface-2 px-1 font-mono text-[10px] text-emerald-300">A{narrationLanes.length+2}</span>
                <span className="font-medium">SFX</span>
              </div>
            </div>

            <div className="relative h-full flex-1 px-3">
              <div
                ref={content}
                className="relative flex h-full flex-col"
                style={{ width: contentWidth - 24 }}
                onClickCapture={(e) => { if (tool!=='select' || e.ctrlKey || (e.shiftKey && (e.target as HTMLElement).closest('[data-selection-kind="scene"]'))) { e.preventDefault(); e.stopPropagation() } }}
                onPointerDownCapture={(e) => {
                  const sceneElement = (e.target as HTMLElement).closest<HTMLElement>('[data-selection-kind="scene"]')
                  if (tool !== 'select' && e.button === 0) {
                    const root = e.currentTarget
                    const item = timeline.find(t=>t.scene.id===sceneElement?.dataset.selectionId)
                    if (!item && tool!=='hand' && tool!=='zoom') return
                    e.preventDefault()
                    e.stopPropagation()
                    const x = e.clientX, y = e.clientY
                    if (tool==='zoom') { zoom(e.shiftKey?0.8:1.25); return }
                    if (tool==='razor' && item) { void splitAt(timeAt(x),item); return }
                    if (tool==='track' && item) {
                      const items=timeline.slice(item.index).map(t=>({kind:'scene' as const,id:t.scene.id}))
                      useSelection.setState({selection:items[0],selectedItems:items,allScenes:false})
                      return
                    }
                    const el=scroller.current!
                    const left=el.scrollLeft, top=el.scrollTop
                    const bounds=sceneElement?.getBoundingClientRect()
                    root.setPointerCapture(e.pointerId)
                    const move=(ev:PointerEvent)=>{
                      if(tool==='hand') el.scrollTo(left+x-ev.clientX,top+y-ev.clientY)
                    }
                    const cleanup=()=>{
                      root.removeEventListener('pointermove',move)
                      root.removeEventListener('pointerup',finish)
                      root.removeEventListener('lostpointercapture',cleanup)
                    }
                    const finish=(ev:PointerEvent)=>{
                      cleanup()
                      if(!item || tool==='hand') return
                      const delta=(ev.clientX-x)/scale
                      if(tool!=='pen' && Math.abs(ev.clientX-x)<2) return
                      const edits:ScenePropertyEdit[]=[]
                      const propose=(t:TimedScene,duration:number,trim:number,rate=t.rate)=>{
                        const hold = frameHold(t.scene, t.duration)
                        const remaining = sliceHold(hold, 0, duration)
                        const end = trim + (duration - (remaining?.duration ?? 0)) * rate
                        if(duration<0.1 || trim<0 || rate<=0 || end>(t.videoAsset?.duration || Infinity)+0.001) return false
                        edits.push({id:t.scene.id,before:{audio_duration:t.scene.audio_duration,metadata:t.scene.metadata},
                          after:{audio_duration:duration,metadata:{...t.scene.metadata,trim,trim_end:end,speed:rate,...(hold ? {freeze_frame:remaining} : {})}}})
                        return true
                      }
                      const prev=timeline[item.index-1], next=timeline[item.index+1]
                      let valid=true
                      if(tool==='pen' && bounds) {
                        const volume=Math.max(0,Math.min(1,(bounds.bottom-ev.clientY)/bounds.height))
                        edits.push({id:item.scene.id,before:{metadata:item.scene.metadata},after:{metadata:{...item.scene.metadata,volume}}})
                      } else if(tool==='ripple') valid=propose(item,item.duration+delta,item.trim)
                      else if(tool==='rate') valid=propose(item,item.duration+delta,item.trim,item.rate*item.duration/(item.duration+delta))
                      else if(tool==='slip') valid=propose(item,item.duration,item.trim+delta*item.rate)
                      else if(tool==='roll') valid=!!next && propose(item,item.duration+delta,item.trim) && propose(next,next.duration-delta,next.trim+delta*next.rate)
                      else if(tool==='slide') valid=!!prev && !!next && propose(prev,prev.duration+delta,prev.trim) && propose(next,next.duration-delta,next.trim+delta*next.rate)
                      if(!valid) {toast.info('O movimento ultrapassa os limites das cenas ou da mídia.');return}
                      for(const edit of edits) patchScene(edit.id,edit.after)
                      window.dispatchEvent(new CustomEvent('scene-properties-edit',{detail:{projectId,subId,edits}}))
                    }
                    root.addEventListener('pointermove',move)
                    root.addEventListener('pointerup',finish)
                    root.addEventListener('lostpointercapture',cleanup)
                    return
                  }
                  if (e.shiftKey && e.button === 0 && sceneElement) {
                    const end = timeline.findIndex(t => t.scene.id === sceneElement.dataset.selectionId)
                    if (end < 0) return
                    e.preventDefault()
                    e.stopPropagation()
                    const selectedIndex = selection?.kind === 'scene' ? timeline.findIndex(t => t.scene.id === selection.id) : -1
                    const anchor = selectedIndex >= 0 ? selectedIndex : end
                    const items = timeline.slice(Math.min(anchor, end), Math.max(anchor, end) + 1)
                      .map(t => ({ kind: 'scene' as const, id: t.scene.id }))
                    useSelection.setState({ selection: { kind: 'scene', id: timeline[anchor].scene.id }, selectedItems: items, allScenes: false })
                    const ordered = anchor <= end ? items : [...items].reverse()
                    const order = new Map(ordered.map((item, index) => [item.id, index]))
                    for (const node of scroller.current?.querySelectorAll<HTMLElement>('[data-scene-media]') ?? []) {
                      const index = order.get(node.dataset.selectionId ?? '')
                      if (index !== undefined) flashSceneEdge(node, 'range', 0.16 * index / Math.max(1, ordered.length - 1))
                    }
                    if (anchor === end) onSeek?.(timeline[end].start)
                    return
                  }
                  if (!e.ctrlKey || e.button !== 0) return
                  e.preventDefault(); e.stopPropagation()
                  const startX = e.clientX, startY = e.clientY
                  const root = e.currentTarget
                  const origin = (e.target as HTMLElement).closest<HTMLElement>('[data-selection-kind]')
                  const move = (ev: PointerEvent) => {
                    const left = Math.min(startX, ev.clientX), right = Math.max(startX, ev.clientX), top = Math.min(startY, ev.clientY), bottom = Math.max(startY, ev.clientY)
                    const items = Array.from(root.querySelectorAll<HTMLElement>('[data-selection-kind]')).filter(el => { const r = el.getBoundingClientRect(); return r.right >= left && r.left <= right && r.bottom >= top && r.top <= bottom }).map(el => ({ kind: el.dataset.selectionKind as 'scene' | 'overlay' | 'audio' | 'adjust' | 'narration', id: el.dataset.selectionId! }))
                    append(items)
                  }
                  const up = (ev: PointerEvent) => { if (Math.abs(ev.clientX-startX) < 3 && Math.abs(ev.clientY-startY) < 3 && origin?.dataset.selectionKind && origin.dataset.selectionId) append([{ kind: origin.dataset.selectionKind as 'scene' | 'overlay' | 'audio' | 'adjust' | 'narration', id: origin.dataset.selectionId }]); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
                  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
                }}
                onPointerDown={(e) => {
                  // empty lane area → scrub + clear selection
                  const target = e.target as HTMLElement
                  if (target.closest('[data-clip]')) return
                  if (!target.closest('.ruler')) select(null) // ruler scrubs but keeps the selection
                  startScrub(e)
                }}
              >
                {/* Ruler (click or drag to scrub) */}
                <div
                  className="ruler sticky top-0 z-50 h-7 shrink-0 cursor-ew-resize touch-none border-b border-border/50 bg-gradient-to-b from-neutral-900 to-neutral-950"
                  style={{ ['--major' as string]: `${step * scale}px` } as React.CSSProperties}
                  aria-label="Régua de tempo — clique ou arraste para posicionar"
                >
                  {/* Tick marks */}
                  <div className="absolute inset-x-0 bottom-0 h-2 opacity-40">
                    {Array.from({ length: Math.floor((contentWidth - 24) / scale) + 1 }, (_, i) => {
                      const isMajor = i % step === 0
                      return (
                        <div
                          key={i}
                          className={cn(
                            'absolute bottom-0 w-px',
                            isMajor ? 'h-2 bg-white/40' : 'h-1 bg-white/20'
                          )}
                          style={{ left: i * scale }}
                        />
                      )
                    })}
                  </div>
                  {/* Time labels */}
                  {Array.from({ length: Math.floor((contentWidth - 24) / scale / step) + 1 }, (_, i) => (
                    <span 
                      key={i} 
                      className="pointer-events-none absolute top-1 font-mono text-[10px] font-medium tabular-nums text-white/70 drop-shadow-sm" 
                      style={{ left: i * step * scale + 4 }}
                    >
                      {formatTime(i * step)}
                    </span>
                  ))}
                  <Playhead pps={scale} scroller={scroller} onGrab={startScrub} headOnly />
                </div>

                {/* Adjustment lane (filters over everything below) */}
                <div className="relative mt-[calc(6px*var(--lane-scale))] h-[calc(28px*var(--lane-scale))] shrink-0 rounded-lg bg-neutral-950/40 border border-white/5" onDoubleClick={(e) => {
                  if (!(e.target as HTMLElement).closest('[data-clip]')) addAdjust()
                }}>
                  {adjustments.length === 0 && (
                    <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground/50 italic">
                      Camada de ajuste: clique em + (ou duplo clique aqui) pra pôr um filtro sobre os vídeos
                    </span>
                  )}
                  {adjustments.map((a) => {
                    const look = a.look ? LOOK_BY_ID.get(a.look) : undefined
                    return (
                      <LaneClip
                        highlightId={`adjust:${a.id}`}
                        key={a.id}
                        id={a.id}
                        start={a.start}
                        duration={a.duration}
                        pps={scale}
                        tone="adjust"
                        label={matchesLook(a) && look ? look.label : 'Ajuste personalizado'}
                        meta={look?.capcutFilter ? 'filtro CapCut' : ''}
                        selected={isSelected('adjust', a.id)}
                        snapTo={snapWithPlayhead()}
                        onSnap={setAudioSnapGuide}
                        onSelect={() => select({ kind: 'adjust', id: a.id })}
                        onCommit={(p) => tracks.updateAdjust(a.id, p)}
                      />
                    )
                  })}
                </div>

                {/* Text overlay lane (text bars from assembly) */}
                <div
                  className={cn(laneClass('overlay'), 'relative mt-[calc(6px*var(--lane-scale))] h-[calc(36px*var(--lane-scale))] shrink-0 overflow-hidden rounded-lg bg-neutral-950/40 border border-white/5')}
                  onDragOver={laneDragOver('overlay')}
                  onDragLeave={laneDragLeave}
                  onDrop={laneDrop('overlay')}
                >
                  {overlays.filter(o => o.kind === 'text').length === 0 && !dragAsset && (
                    <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground/50 italic">
                      Barras de texto aparecem aqui
                    </span>
                  )}
                  {overlays.filter(o => o.kind === 'text').map((o) => {
                    return (
                      <LaneClip
                        highlightId={`text:${o.id}`}
                        key={o.id}
                        id={o.id}
                        inactive={o.hidden}
                        start={o.start}
                        duration={o.duration}
                        pps={scale}
                        tone="overlay"
                        thumb={undefined}
                        label={o.text_content || 'Texto'}
                        meta=""
                        selected={isSelected('overlay', o.id) || !!(o.assembly_bar && selection?.kind === 'overlay' && overlays.some(x => x.id === selection.id && x.assembly_bar && x.asset_id === o.asset_id && Math.abs(x.start - o.start) < 0.001 && Math.abs(x.duration - o.duration) < 0.001))}
                        maxDuration={undefined}
                        snapTo={snapWithPlayhead()}
                        onSnap={setAudioSnapGuide}
                        onSelect={() => select({ kind: 'overlay', id: o.id })}
                        onCommit={(p) => tracks.updateOverlay(o.id, p)}
                      />
                    )
                  })}
                  {dropHint?.lane === 'overlay' && <DropMarker x={dropHint.time * scale} />}
                </div>

                {/* Sobrepor lane (from assembly - imageOverlays) */}
                <div
                  className={cn(laneClass('overlay'), 'relative mt-[calc(6px*var(--lane-scale))] h-[calc(36px*var(--lane-scale))] shrink-0 overflow-hidden rounded-lg bg-neutral-950/40 border border-white/5')}
                  onDragOver={laneDragOver('overlay')}
                  onDragLeave={laneDragLeave}
                  onDrop={laneDrop('overlay')}
                >
                  {imageOverlays.length === 0 && !dragAsset && (
                    <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground/50 italic">
                      Imagens da montagem aparecem aqui
                    </span>
                  )}
                  {imageOverlays.map((o) => {
                    const a = assetById.get(o.asset_id)
                    return (
                      <LaneClip
                        key={o.id}
                        id={o.id}
                        inactive={o.hidden}
                        start={o.start}
                        duration={o.duration}
                        pps={scale}
                        tone="overlay"
                        thumb={(a?.metadata?.thumbnail as string | undefined) || (a?.type === 'image' ? a.url : undefined)}
                        label={a?.filename.replace(/\.[^.]+$/, '') || 'mídia removida'}
                        meta={`${Math.round(o.opacity * 100)}% · ${o.scale.toFixed(2)}×`}
                        selected={isSelected('overlay', o.id)}
                        maxDuration={o.kind === 'video' ? sourceMax(o.asset_id, o.speed) : undefined}
                        boundaryEnd={sceneEnd > 0 ? sceneEnd : undefined}
                        snapTo={magnetEnabled ? timeline.flatMap(t => [t.start, t.start + t.duration]) : []}
                        onSelect={() => select({ kind: 'overlay', id: o.id })}
                        onCommit={(p) => tracks.updateImageOverlay(o.id, p)}
                      />
                    )
                  })}
                  {dropHint?.lane === 'overlay' && <DropMarker x={dropHint.time * scale} />}
                </div>

                {/* Overlays lane (manual - user dragged) */}
                <div
                  className={cn(laneClass('overlay'), 'relative mt-[calc(6px*var(--lane-scale))] h-[calc(36px*var(--lane-scale))] shrink-0 overflow-hidden rounded-lg bg-neutral-950/40 border border-white/5')}
                  onDragOver={laneDragOver('overlay')}
                  onDragLeave={laneDragLeave}
                  onDrop={laneDrop('overlay')}
                >
                  {overlays.filter(o => o.kind !== 'text').length === 0 && !dragAsset && (
                    <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground/50 italic">
                      Arraste uma imagem ou vídeo aqui pra sobrepor manualmente
                    </span>
                  )}
                  {overlays.filter(o => o.kind !== 'text' && !(o.assembly_bar === 'bottom' && overlays.some(x => x.assembly_bar === 'top' && x.asset_id === o.asset_id && Math.abs(x.start - o.start) < 0.001 && Math.abs(x.duration - o.duration) < 0.001))).map((o) => {
                    const a = assetById.get(o.asset_id)
                    return (
                      <LaneClip
                        key={o.id}
                        id={o.id}
                        inactive={o.hidden}
                        start={o.start}
                        duration={o.duration}
                        pps={scale}
                        tone="overlay"
                        thumb={(a?.metadata?.thumbnail as string | undefined) || (a?.type === 'image' ? a.url : undefined)}
                        label={a?.filename.replace(/\.[^.]+$/, '') || 'mídia removida'}
                        meta={`${Math.round(o.opacity * 100)}% · ${o.scale.toFixed(2)}×`}
                        selected={isSelected('overlay', o.id)}
                        maxDuration={o.kind === 'video' ? sourceMax(o.asset_id, o.speed) : undefined}
                        snapTo={snapWithPlayhead()}
                        onSnap={setAudioSnapGuide}
                        onSelect={() => select({ kind: 'overlay', id: o.id })}
                        onCommit={(p) => {
                          const pair = o.assembly_bar && overlays.find(x => x.id !== o.id && x.assembly_bar && x.assembly_bar !== o.assembly_bar && x.asset_id === o.asset_id && Math.abs(x.start - o.start) < 0.001 && Math.abs(x.duration - o.duration) < 0.001)
                          tracks.updateOverlay(o.id, p)
                          if (pair) tracks.updateOverlay(pair.id, p)
                        }}
                      />
                    )
                  })}
                  {dropHint?.lane === 'overlay' && <DropMarker x={dropHint.time * scale} />}
                </div>

                {/* Main (video) lane */}
                <div
                  data-main-lane
                  className={cn(laneClass('main'), 'relative my-[calc(8px*var(--lane-scale))] flex-1 min-h-[calc(100px*var(--lane-scale))] rounded-lg bg-gradient-to-b from-neutral-900/50 to-neutral-950/30 border border-white/10 shadow-inner')}
                  onDragOver={laneDragOver('main')}
                  onDragLeave={laneDragLeave}
                  onDrop={laneDrop('main')}
                >
                  {timeline.length === 0 && (
                    <div className="pointer-events-none absolute inset-y-0 left-0 z-10 flex items-center text-[13px] text-muted-foreground" style={{ width: Math.min(viewport, contentWidth - 24) }}>
                      {narrationTrack.length > 0 ? (
                        <span className="mx-auto px-4 text-center">
                          Narração pronta — arraste os clipes dela pra cá ou clique em <span className="text-violet-400 font-semibold">Juntar → Juntar com áudio</span>
                        </span>
                      ) : (
                        <span className="mx-auto rounded-lg border-2 border-dashed border-white/20 bg-black/20 backdrop-blur-sm px-6 py-4 text-center">
                          Clique em <span className="text-violet-400 font-semibold">Juntar → Juntar com áudio</span> ou arraste clipes da biblioteca pra cá
                        </span>
                      )}
                    </div>
                  )}
                  {timeline.map((item) => (
                    <ClipBlock
                      key={item.scene.id}
                      loadingMedia={loadingMedia}
                      item={item}
                      snapTo={magnetEnabled ? [usePlayhead.getState().time, ...timeline.flatMap(t => [t.start, t.start + t.duration])] : []}
                      pps={scale}
                      active={activeSceneIndex !== undefined && activeSceneIndex >= item.start && activeSceneIndex < item.start + item.duration}
                      selected={allScenes || isSelected('scene', item.scene.id)}
                      dragging={draggedScene === item.index}
                      onSelect={(clientX) => {
                        select({ kind: 'scene', id: item.scene.id })
                        const cursor = usePlayhead.getState().time
                        if (cursor < item.start || cursor >= item.start + item.duration) {
                          onSeek(clientX !== undefined ? timeAt(clientX) : item.start)
                        }
                      }}
                      onEdit={() => onEditScene?.(item.scene)}
                      onDelete={() => void removeScene(item.scene, item.index)}
                      exportingAudio={exportingAudio}
                      onReplaceImage={() => { setPhotoId(item.scene.image_asset_id || ''); setMovement('zoom_suave'); setReplaceId(item.scene.id) }}
                      onFreeze={time => void freezeScene(item, time)}
                      onExportAudio={() => void exportSceneAudio(item)}
                      onDragStart={(e) => {
                        setDraggedScene(item.index)
                        e.dataTransfer.setData(SCENE_MIME, String(item.index))
                        e.dataTransfer.effectAllowed = 'move'
                      }}
                      onDragEnd={() => {
                        setDraggedScene(null)
                        setDropHint(null)
                      }}
                      onTrim={(newDuration, newTrim, edge) => {
                        const hold = frameHold(item.scene, item.duration)
                        if (hold) {
                          const from = edge === 'end' ? 0 : item.duration - newDuration
                          const remaining = sliceHold(hold, from, from + newDuration)
                          const end = newTrim + (newDuration - (remaining?.duration ?? 0)) * item.rate
                          const edits = buildScenePropertyEdits([item.scene], [item.scene.id], {
                            audio_duration: newDuration,
                            metadata: { trim: newTrim, trim_end: end, freeze_frame: remaining },
                          })
                          window.dispatchEvent(new CustomEvent('scene-properties-edit', { detail: { projectId, subId, edits } }))
                          for (const edit of edits) patchScene(edit.id, edit.after)
                          return
                        }
                        const nextHistory = cutHistory.slice(0, cutHistoryIndex + 1)
                        nextHistory.push({ sceneId: item.scene.id, beforeDuration: item.duration, afterDuration: newDuration, beforeTrim: item.trim, afterTrim: newTrim })
                        setCutHistory(nextHistory)
                        setCutHistoryIndex(nextHistory.length - 1)
                        const oldEnd = Number(item.scene.metadata?.trim_end)
                        const extendedEnd = Number.isFinite(oldEnd) && oldEnd > 0 ? Math.max(oldEnd, newTrim + newDuration * (item.rate || 1)) : undefined
                        const patch: Partial<Scene> = { audio_duration: newDuration, metadata: { ...item.scene.metadata, trim: newTrim, ...(extendedEnd ? { trim_end: extendedEnd } : {}) } }
                        patchScene(item.scene.id, patch)
                        toast.success('Cena cortada', { description: `${newDuration.toFixed(2)}s` })
                      }}
                    />
                  ))}
                  {/* transition markers */}
                  {timeline.slice(1).map((item) => {
                    const tr = normalizeTransition(item.scene.transition_in)
                    if (tr === 'cut') return null
                    return (
                      <span
                        key={`tr-${item.scene.id}`}
                        className="pointer-events-none absolute top-1/2 z-20 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] border border-surface-0 bg-express"
                        style={{ left: item.start * scale - 1 }}
                        title={`Transição: ${TRANSITION_BY_ID.get(tr as never)?.label}`}
                        aria-hidden
                      />
                    )
                  })}
                  {timeline.length > 0 && narrationEndT > sceneEnd + 0.5 && (
                    <div
                      className="pointer-events-none absolute inset-y-0 flex items-center justify-center overflow-hidden rounded-md border border-dashed border-primary/40 bg-primary/[0.04] px-2 text-center text-[11px] text-muted-foreground"
                      style={{ left: sceneEnd * scale + 2, width: (narrationEndT - sceneEnd) * scale - 4 }}
                    >
                      <span className="truncate">
                        {formatTime(narrationEndT - sceneEnd)} de narração sem cenas — arraste clipes aqui
                      </span>
                    </div>
                  )}
                  {timeline.length === 0 && narrationTrack.length > 0 && (
                    <div
                      className="pointer-events-none absolute inset-y-0 left-0 flex items-center justify-center rounded-md border border-dashed border-primary/40 bg-primary/[0.04] text-[12px] text-muted-foreground"
                      style={{ width: narrationEndT * scale }}
                    />
                  )}
                  {dropHint?.lane === 'main' && <DropMarker x={dropHint.time * scale} strong />}
                </div>

                {/* Narration lane (drop an audio to append it) */}
                {narrationLanes.map(lane => <div key={lane}
                  aria-label={narrationLaneName(lane)}
                  data-audio-lane="narration"
                  className={cn(laneClass('narration'), 'relative h-[calc(36px*var(--lane-scale))] shrink-0 rounded-lg bg-neutral-950/40 border border-white/5')}
                  onDragOver={lane === 0 ? laneDragOver('narration') : undefined}
                  onDragLeave={laneDragLeave}
                  onDrop={lane === 0 ? laneDrop('narration') : undefined}
                >
                  {lane === 0 && narrationTrack.length === 0 && !dragAsset && (
                    <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground/50 italic">
                      Arraste a narração deste subprojeto aqui
                    </span>
                  )}
                  {narrationTrack.map((seg, i) => {
                    if (narrationLane(seg) !== lane) return null
                    const a = assetById.get(seg.asset_id)
                    return (
                      <LaneClip
                        key={i}
                        id={String(i)}
                        inactive={seg.muted}
                        highlightId={`narration:${seg.asset_id}:${seg.scene_id ?? ""}`}
                        selectionKind="narration"
                        start={seg.start}
                        duration={seg.duration}
                        pps={scale}
                        selected={isSelected('narration', String(i))}
                        snapTo={snapWithPlayhead().filter(t => t !== seg.start && t !== seg.start + seg.duration)}
                        onSnap={setAudioSnapGuide}
                        maxDuration={sourceMax(seg.asset_id, seg.speed || 1, seg.in_point)}
                        label={a?.filename || 'Narração'}
                        meta={formatTime(seg.duration)}
                        tone="audio"
                        onSelect={() => select({ kind: 'narration', id: String(i) })}
                        onCommit={patch => tracks.updateNarration(i, patch)}
                        onTransfer={(lane, start) => {
                          if (lane !== 'audio') return false
                          const id = tracks.moveNarrationToAudio(i, start)
                          if (id) select({ kind: 'audio', id })
                          return Boolean(id)
                        }}
                      />
                    )
                  })}
                  {lane === 0 && dropHint?.lane === 'narration' && <DropMarker x={dropHint.time * scale} />}
                </div>)}

                {/* Extra audio lane */}
                <div
                  className={cn(laneClass('audio'), 'relative mt-[calc(6px*var(--lane-scale))] h-[calc(36px*var(--lane-scale))] shrink-0 rounded-lg bg-neutral-950/40 border border-white/5')}
                  data-audio-lane="audio"
                  onDragOver={laneDragOver('audio')}
                  onDragLeave={laneDragLeave}
                  onDrop={laneDrop('audio')}
                >
                  {regularAudioClips.length === 0 && !dragAsset && (
                    <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground/50 italic">
                      Arraste música ou efeito sonoro aqui
                    </span>
                  )}
                  {regularAudioClips.map((c) => {
                    const a = assetById.get(c.asset_id)
                    return (
                      <LaneClip
                        highlightId={`audio:${c.id}`}
                        key={c.id}
                        id={c.id}
                        inactive={c.muted}
                        start={c.start}
                        duration={c.duration}
                        pps={scale}
                        tone="audio"
                        label={a?.filename || 'áudio removido'}
                        meta={`${Math.round(c.volume * 100)}%${c.ducking ? ' · Ducking' : ''}${c.speed !== 1 ? ` · ${c.speed.toFixed(2)}×` : ''}`}
                        ducking={{ enabled: !!c.ducking, analyzing: analyzingDucking, toggle: () => tracks.updateAudio(c.id, { ducking: !c.ducking }) }}
                        selected={isSelected('audio', c.id)}
                        maxDuration={sourceMax(c.asset_id, c.speed, c.in_point)}
                        snapTo={snapWithPlayhead()}
                        onSnap={setAudioSnapGuide}
                        onSelect={() => select({ kind: 'audio', id: c.id })}
                        onCommit={(p) => tracks.updateAudio(c.id, p)}
                        onTransfer={(lane, start) => {
                          if (lane !== 'narration') return false
                          const index = tracks.moveAudioToNarration(c.id, start)
                          if (index === undefined) return false
                          select({ kind: 'narration', id: String(index) })
                          return true
                        }}
                      />
                    )
                  })}
                  {dropHint?.lane === 'audio' && <DropMarker x={dropHint.time * scale} />}
                </div>

                {/* SFX lane (sound effects) */}
                <div
                  className={cn(laneClass('sfx'), 'relative mb-[calc(6px*var(--lane-scale))] mt-[calc(6px*var(--lane-scale))] h-[calc(36px*var(--lane-scale))] shrink-0 rounded-lg bg-neutral-950/40 border border-white/5')}
                  onDragOver={laneDragOver('sfx')}
                  onDragLeave={laneDragLeave}
                  onDrop={laneDrop('sfx')}
                >
                  {sfxClips.length === 0 && !dragAsset && (
                    <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground/50 italic">
                      Efeitos sonoros adicionados aparecem aqui
                    </span>
                  )}
                  {sfxClips.map((c) => {
                    // Extract effect ID from sfx:effect-id reference
                    const effectId = c.asset_id.startsWith('sfx:') ? c.asset_id.substring(4) : c.asset_id
                    const sfxName = sfxById.get(effectId) || effectId
                    return (
                      <LaneClip
                        key={c.id}
                        id={c.id}
                        inactive={c.muted}
                        start={c.start}
                        duration={c.duration}
                        pps={scale}
                        tone="audio"
                        label={sfxName}
                        meta={`${Math.round(c.volume * 100)}%`}
                        selected={isSelected('audio', c.id)}
                        maxDuration={sourceMax(c.asset_id, c.speed, c.in_point)}
                        snapTo={snapWithPlayhead()}
                        onSnap={setAudioSnapGuide}
                        onSelect={() => select({ kind: 'audio', id: c.id })}
                        onCommit={(p) => tracks.updateAudio(c.id, p)}
                      />
                    )
                  })}
                  {dropHint?.lane === 'sfx' && <DropMarker x={dropHint.time * scale} />}
                </div>

                {audioSnapGuide !== null && magnetEnabled && (
                  <div aria-hidden className="pointer-events-none absolute inset-y-0 z-40 w-px bg-blue-400 shadow-[0_0_8px_#60a5fa]" style={{ left: audioSnapGuide * scale }}>
                    <Magnet className="absolute -left-2 top-0 h-4 w-4 rounded-sm bg-blue-500 p-0.5 text-white" />
                  </div>
                )}
                <Playhead pps={scale} scroller={scroller} onGrab={startScrub} />
              </div>
            </div>
          </div>
        )}
      </div>
      </div>
      <div className="flex h-7 shrink-0 items-center border-t border-border bg-surface-1 pr-3 pl-10">
        <span className="shrink-0 pl-3 text-[10px] text-muted-foreground" style={{width:GUTTER}}>Navegação</span>
        <div className="relative h-4 flex-1 touch-none rounded bg-surface-0"
          onPointerDown={event=>{
            if (event.button !== 0 || !scroller.current) return
            stopFit()
            const rect = event.currentTarget.getBoundingClientRect()
            const target = event.target as HTMLElement
            if (!target.closest('button')) scroller.current.scrollLeft = (event.clientX-rect.left)/rect.width*overviewWidth-visibleWidth/2
            overviewDrag.current = {x:event.clientX,left:scroller.current.scrollLeft,span:overviewWidth,width:rect.width,scale,resize:!!target.closest('[data-resize]')}
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={event=>{
            const drag = overviewDrag.current
            if (!drag || !scroller.current) return
            const delta = (event.clientX-drag.x)*drag.span/drag.width
            if (drag.resize) {
              const next = Math.max(Math.min(fitPps,MAX_PPS), Math.min(MAX_PPS, drag.scale*visibleWidth/Math.max(1,visibleWidth+delta)))
              setPps(next)
              scroller.current.scrollLeft = drag.left*next/drag.scale
            } else scroller.current.scrollLeft = drag.left+delta
          }}
          onLostPointerCapture={()=>{overviewDrag.current=null}}>
          <div className="absolute inset-y-0 flex rounded border border-brand-cyan/50 bg-brand-cyan/15" style={{left:Math.min(scrollOffset,overviewWidth-visibleWidth)/overviewWidth*100+'%',width:visibleWidth/overviewWidth*100+'%'}}>
            <button type="button" title="Mover a janela da timeline" aria-label="Mover a janela da timeline" className="min-w-0 flex-1 touch-none cursor-grab rounded-l focus-visible:outline-primary"
              onKeyDown={event=>{if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();event.stopPropagation();scroller.current?.scrollBy({left:(event.key==='ArrowLeft'?-1:1)*visibleWidth/4})}}}/>
            <button type="button" data-resize title="Ajustar zoom · arraste ou use as setas" aria-label="Ajustar zoom da janela" className="w-3 max-w-full touch-none cursor-ew-resize rounded-r border-l border-brand-cyan/60 bg-brand-cyan/30 focus-visible:outline-primary"
              onKeyDown={event=>{if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();event.stopPropagation();zoom(event.key==='ArrowLeft'?1.25:0.8)}}}/>
          </div>
        </div>
      </div>
    </div>
  )
}

function DropMarker({ x, strong }: { x: number; strong?: boolean }) {
  return (
    <span
      className={cn('pointer-events-none absolute -bottom-0.5 -top-0.5 z-30 w-[3px] -translate-x-1/2 rounded-full bg-primary', strong && 'shadow-[0_0_12px_hsl(var(--primary))]')}
      style={{ left: x }}
      aria-hidden
    />
  )
}
