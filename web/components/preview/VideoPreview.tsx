'use client'
import {sceneFilterCss} from '@/lib/sceneFilters'
import { activeCinemaEffects, drawCinemaFrame } from '@/lib/cinemaEffects'
import {sceneEffectsBackground} from '@/lib/sceneEffects'

import { toast } from 'sonner'
import { isConfirmOpen } from '@/components/ui/confirm'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { sceneMixVolume } from '@/lib/narrationMix'
import { duckingRanges, musicGain } from '@/lib/audio/ducking'
import type { Scene, Asset, NarrationSegment, OverlayClip, AudioClip, AdjustClip, OutputFormat } from '@/types/project'
import { barLayout } from '@/lib/sync/barLayout'
import { Play, Pause, Mic, Clock, Info, Camera, Repeat2, Square, StepBack, StepForward, SkipBack, SkipForward, Brackets, LogIn, LogOut, Maximize2, Eye, EyeOff, Loader2 } from 'lucide-react'
import {
  buildTimeline,
  totalDuration,
  sceneAt,
  narrationAt,
  sceneProps, frameHold, motionTime, sourceTimeAt,
  formatTime,
  formatTimecode,
  TRANSITION_DURATION,
  type TimedScene,
} from '@/lib/timeline'
import { normalizeTransition } from '@/lib/sync/presets'
import { clipPose, poseToTransform, transitionStyle } from '@/lib/sync/visual'
import { usePlayhead } from '@/lib/stores/playhead'
import { adjustmentsAt, adjustStyle } from '@/lib/sync/adjust'
import { cn } from '@/lib/utils'
import { useSFXManifest } from '@/hooks/useSFXManifest'

interface VideoPreviewProps {
  loadingMedia?: boolean
  onRetryMedia?: () => Promise<void>
  active?: boolean
  scenes: Scene[]
  assets: Asset[]
  narrationTrack?: NarrationSegment[]
  overlays?: OverlayClip[]
  imageOverlays?: OverlayClip[]
  audioClips?: AudioClip[]
  /** adjustment layers (filters) applied over the main track + overlays */
  adjustments?: AdjustClip[]
  /** Change `nonce` to request a seek to `time` (e.g. clicking a scene card) */
  seekRequest?: { time: number; nonce: number }
  onSelectScene?: (id: string) => void
  onSceneChange?: (index: number) => void
  transitionDuration?: number
  /** Output frame; "auto" follows the clips */
  format?: string
  onFormatChange?: (format: OutputFormat) => void
  savingFormat?: boolean
  selectedAudioControl?: { muted: boolean; toggle: () => void }
  selectedOverlayId?: string | null
  onSelectOverlay?: (id: string) => void
  /** Overlay moved by dragging it on the monitor (committed on pointer up) */
  onOverlayChange?: (id: string, patch: Partial<OverlayClip>) => void
  /** Manual bar height (0 = auto) */
  overlayBarHeight?: number
}

// Clip audio is kept low under narration (config.yaml -> audio.clipes.volume_db: -18)
export const CLIP_VOLUME_UNDER_NARRATION = 0.125
const DRIFT_TOLERANCE = 0.3
const HARD_SEEK = 0.35

function safePlay(el: HTMLMediaElement) {
  if (!el.paused) return
  el.play().catch((err: DOMException) => {
    // AbortError = play() interrupted by pause()/src change; harmless during scrubbing
    if (err?.name !== 'AbortError' && err?.name !== 'NotAllowedError') {
      console.warn('[Preview] play() failed:', err)
    }
  })
}

function hasTransition(item?: TimedScene) {
  return !!item && item.index > 0 && normalizeTransition(item.scene.transition_in) !== 'cut'
}

/**
 * Keeps a media element on the master clock.
 * local = position inside the source; end = last playable second.
 */
function syncMedia(el: HTMLMediaElement, local: number, rate: number, playing: boolean | null, active: boolean, end = Infinity, start = 0) {
  if (!active || local < start) {
    if (!el.paused) el.pause()
    if (el.readyState > 0 && Math.abs(el.currentTime - start) > 0.001 && local < start) el.currentTime = start
    return
  }
  if (local >= end) {
    // source shorter than the slot: hold the last frame
    if (!el.paused) el.pause()
    if (Number.isFinite(end) && Math.abs(el.currentTime - end) > 0.1 && el.readyState > 0) el.currentTime = end
    return
  }
  // Buffering is a hold, not a user seek. Do not repeatedly rewind a decoding frame.
  if (playing === null) { if (!el.paused) el.pause(); return }
  if (el.readyState > 0 && !el.seeking) {
    const drift = local - el.currentTime
    if (!playing) {
      if (el.playbackRate !== rate) el.playbackRate = rate
      if (Math.abs(drift) > 0.04) el.currentTime = local
    } else if (Math.abs(drift) > HARD_SEEK * Math.max(1, rate)) {
      el.playbackRate = rate
      el.currentTime = local
    } else if (el.playbackRate !== rate) {
      el.playbackRate = rate
    }
  }
  if (playing) safePlay(el)
  else if (!el.paused) el.pause()
}

export function VideoPreview({
  loadingMedia = false,
  onRetryMedia,
  active = true,
  scenes,
  assets,
  narrationTrack: allNarration = [],
  overlays: allOverlays = [],
  imageOverlays: allImageOverlays = [],
  audioClips: extraAudioClips = [],
  adjustments = [],
  seekRequest,
  onSceneChange,
  onSelectScene,
  transitionDuration = TRANSITION_DURATION,
  format = 'auto',
  onFormatChange,
  savingFormat,
  selectedAudioControl,
  selectedOverlayId,
  onSelectOverlay,
  onOverlayChange,
  overlayBarHeight = 0,
}: VideoPreviewProps) {
  const overlays = useMemo(() => allOverlays.filter(overlay => !overlay.hidden), [allOverlays])
  const imageOverlays = useMemo(() => allImageOverlays.filter(overlay => !overlay.hidden), [allImageOverlays])
  const selectedOverlay = allOverlays.find(overlay => overlay.id === selectedOverlayId)
    ?? allImageOverlays.find(overlay => overlay.id === selectedOverlayId)
  const narrationTrack = useMemo(() => allNarration.filter(segment => !segment.muted), [allNarration])
  const primaryNarration = useMemo(() => narrationTrack.filter(n => !n.lane), [narrationTrack])
  const audioClips = useMemo<AudioClip[]>(() => [...extraAudioClips, ...allNarration.flatMap((n, index) => n.lane ? [{
    id: `narration-layer-${index}`, asset_id: n.asset_id, start: n.start, duration: n.duration,
    volume: n.volume ?? 1, speed: n.speed || 1, in_point: n.in_point || 0, muted: n.muted,
  }] : [])], [extraAudioClips, allNarration])
  const TRANSITION = transitionDuration
  const { data: sfxManifest } = useSFXManifest()
  const publishTime = usePlayhead((s) => s.setTime)
  const timeline = useMemo(() => buildTimeline(scenes, assets), [scenes, assets])
  const assetById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets])
  const duckingSpeech = useMemo(() => {
    const narration = narrationTrack.map(n => ({ ...n, asset: assetById.get(n.asset_id) }))
    return new Map(audioClips.map(clip => [clip.id, duckingRanges(clip, timeline, narration)]))
  }, [audioClips, timeline, narrationTrack, assetById])
  const total = useMemo(
    () =>
      Math.max(
        totalDuration(timeline),
        ...overlays.map((o) => o.start + o.duration),
        ...imageOverlays.map((o) => o.start + o.duration),
        ...audioClips.map((a) => a.start + a.duration),
        ...allNarration.map((n) => n.start + n.duration),
        ...extraAudioClips.map(clip => clip.start + clip.duration),
        0
      ),
    [timeline, overlays, imageOverlays, audioClips, allNarration, extraAudioClips]
  )

  const sceneEnd = totalDuration(timeline)
  const [isPlaying, setIsPlaying] = useState(false)
  const [framePending, setFramePending] = useState(false)
  const [mediaFailure, setMediaFailure] = useState(false)
  const [retryingMedia, setRetryingMedia] = useState(false)
  const [mediaRevision, setMediaRevision] = useState(0)
  const [isBuffering, setIsBuffering] = useState(false)
  const bufferingRef = useRef(false)
  const [bufferedRanges, setBufferedRanges] = useState<{ start: number; end: number }[]>([])
  const [time, setTime] = useState(0)
  const [showTimecode, setShowTimecode] = useState(true)
  const [showDetails, setShowDetails] = useState(true)
  const [zoomLevel, setZoomLevel] = useState(0) // zero fits the available monitor

  const [previewQuality, setPreviewQuality] = useState<'original' | 'half' | 'quarter' | '360' | '720'>('original')
  const [proxyUrls, setProxyUrls] = useState<Record<string, string>>({})
  const [proxyStatus, setProxyStatus] = useState('')
  useEffect(() => {
    if (previewQuality === 'original') { setProxyUrls({}); return }
    let cancelled = false
    let conversion: { cancel: () => Promise<void> } | undefined
    const urls: string[] = []
    setProxyUrls({})
    const videos = Array.from(new Map(timeline.filter(t => t.videoAsset?.url).map(t => [t.videoAsset!.id, t.videoAsset!])).values())
    const run = async () => {
      try {
        const { Input, UrlSource, ALL_FORMATS, Output, Mp4OutputFormat, BufferTarget, Conversion } = await import('mediabunny')
        for (let i = 0; i < videos.length && !cancelled; i++) {
          const asset = videos[i]
          setProxyStatus(`Preparando preview ${i + 1}/${videos.length}`)
          const input = new Input({ source: new UrlSource(asset.url!), formats: ALL_FORMATS })
          try {
            const target = new BufferTarget()
            const output = new Output({ format: new Mp4OutputFormat(), target })
            const track = await input.getPrimaryVideoTrack()
            const height = previewQuality === 'half' || previewQuality === 'quarter'
              ? Math.max(2, 2 * Math.round((track?.displayHeight || 1080) / (previewQuality === 'half' ? 4 : 8)))
              : Number(previewQuality)
            const task = await Conversion.init({ input, output, tracks: 'primary', video: { height, codec: 'avc', forceTranscode: true }, showWarnings: false })
            conversion = task
            if (!task.isValid || task.discardedTracks.length) throw new Error('Formato de mídia não suportado')
            await task.execute()
            if (cancelled) break
            if (!target.buffer) throw new Error('Conversão sem resultado')
            const url = URL.createObjectURL(new Blob([target.buffer], { type: 'video/mp4' }))
            urls.push(url)
            setProxyUrls(prev => ({ ...prev, [asset.id]: url }))
          } finally { input.dispose(); conversion = undefined }
        }
        if (!cancelled) setProxyStatus('')
      } catch {
        if (!cancelled) { setProxyStatus('Não foi possível gerar o preview. Usando original.'); setPreviewQuality('original') }
      }
    }
    void run()
    return () => { cancelled = true; if (conversion) void conversion.cancel(); urls.forEach(url => URL.revokeObjectURL(url)) }
  }, [previewQuality, timeline])

  const hasContent = timeline.length > 0 || overlays.length > 0 || narrationTrack.length > 0
  // Fallback for assets uploaded before width/height were stored: read the loaded <video>
  const [probedVertical, setProbedVertical] = useState(false)
  const [sceneMediaSizes, setSceneMediaSizes] = useState<Record<string, { width: number; height: number }>>({})
  const rememberSceneSize = (id: string, width: number, height: number) => {
    if (width <= 0 || height <= 0) return
    setSceneMediaSizes(previous => previous[id]?.width === width && previous[id]?.height === height
      ? previous : { ...previous, [id]: { width, height } })
  }

  // Output frame: explicit format, else follow the clips (first clip vertical → 9:16)
  const aspect = useMemo(() => {
    if (format === '9:16') return { w: 9, h: 16 }
    if (format === '16:9') return { w: 16, h: 9 }
    if (format === '1:1') return { w: 1, h: 1 }
    const first = timeline[0]?.videoAsset || timeline[0]?.imageAsset
    const w = Number(first?.metadata?.width)
    const h = Number(first?.metadata?.height)
    const vertical = w && h ? h > w : probedVertical
    return vertical ? { w: 9, h: 16 } : { w: 16, h: 9 }
  }, [format, timeline, probedVertical])

  const fullscreenRef = useRef<HTMLDivElement>(null)
  const monitorRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = monitorRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [hasContent])
  const stage = useMemo(() => {
    if (!box.w || !box.h) return { w: 0, h: 0 }
    const s = Math.min(box.w / aspect.w, box.h / aspect.h)
    return { w: Math.floor(aspect.w * s), h: Math.floor(aspect.h * s) }
  }, [box, aspect])

  const outputWidth = aspect.w > aspect.h ? 1920 : 1080
  const outputHeight = Math.round(outputWidth * aspect.h / aspect.w)
  const [marks, setMarks] = useState<{start?:number; end?:number}>({})
  const [loop, setLoop] = useState(false)
  const [savingFrame, setSavingFrame] = useState(false)
  const start = Math.min(marks.start ?? 0, total)
  const end = Math.min(marks.end ?? total, total)
  const loopRange = loop && end > start
  const clockRef = useRef(0)
  const playingRef = useRef(false)
  const hostRefs = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)]
  const audioRef = useRef<HTMLAudioElement>(null)
  const overlayEls = useRef(new Map<string, HTMLDivElement>())
  const audioEls = useRef(new Map<string, HTMLAudioElement>())

  // natural size of overlay media → fitted box ("contain" in the canvas, like CapCut scale 1)
  const [natural, setNatural] = useState<Record<string, { w: number; h: number }>>({})

  // ---- Derived render state -------------------------------------------------
  const currentIndex = timeline.length ? sceneAt(timeline, time) : 0
  const current = timeline[currentIndex]
  const sinceStart = current ? time - current.start : 0
  const inTransition = hasTransition(current) && sinceStart < TRANSITION
  const progress = inTransition ? Math.min(1, sinceStart / TRANSITION) : 1

  // Two layers (A/B) so the next clip is preloaded and can crossfade in
  const slotScene: (number | null)[] = [null, null]
  if (current) {
    const slot = currentIndex % 2
    slotScene[slot] = currentIndex
    const other = inTransition ? currentIndex - 1 : currentIndex + 1
    slotScene[1 - slot] = other >= 0 && other < timeline.length ? other : null
  }

  // ---- Media + motion sync (runs every animation frame) ----------------------
  const sync = useCallback(
    (t: number, playing: boolean | null) => {
      const idx = timeline.length ? sceneAt(timeline, t) : 0
      const cur = timeline[idx]
      const transitioning = hasTransition(cur) && t - (cur?.start ?? 0) < TRANSITION
      const narrationActive = narrationTrack.length > 0
      const cinemaLayers = adjustmentsAt(adjustments, t).map(layer => ({
        effects: layer.cinema_effects, time: t - layer.start, duration: layer.duration,
      }))

      hostRefs.forEach((ref) => {
        const host = ref.current
        if (!host) return
        const k = host.dataset.scene === undefined || host.dataset.scene === '' ? -1 : Number(host.dataset.scene)
        const item = timeline[k]
        if (!item) {
          host.style.transform = ''
          return
        }
        // Clip animation: pose computed from the master clock and written straight to the
        // compositor-friendly transform (no React render, no WAAPI restart at the cut)
        const since = t - item.start
        const props = sceneProps(item.scene)
        const hold = frameHold(item.scene, item.duration)
        const sceneTime = Math.min(since, Math.max(0, item.duration - 0.000001))
        const pose = clipPose(item.scene.animation_type, motionTime(item, sceneTime), item.duration - (hold?.duration ?? 0), props)
        host.style.transform = poseToTransform(pose)

        const el = host.querySelector('video')
        const image = el ? null : host.querySelector('img')
        const effects = activeCinemaEffects([
          { effects: item.scene.metadata?.cinema_effects, time: sceneTime, duration: item.duration },
          ...cinemaLayers,
        ])
        const canvas = host.parentElement?.querySelector<HTMLCanvasElement>('[data-cinema-frame]')
        const media = el || image
        const width = el?.videoWidth || image?.naturalWidth || 0
        const height = el?.videoHeight || image?.naturalHeight || 0
        const ready = el ? el.readyState >= 2 : image?.complete
        const inFrame = k === idx || (transitioning && k === idx - 1)
        const context = inFrame && effects.length && ready && width && height ? canvas?.getContext('2d') : null
        if (context && canvas && media) {
          drawCinemaFrame(context, media, width, height, canvas.width, canvas.height, pose,
            sceneFilterCss(item.scene.metadata, canvas.height), effects)
        }
        if (canvas) canvas.hidden = !context
        host.style.opacity = context ? '0' : ''

        if (!el) return
        const voiceIntervals = item.scene.metadata?.voice_mute_intervals as { start: number; end: number }[] | undefined
        el.volume = sceneMixVolume(t,item.start,props.volume,narrationTrack,voiceIntervals)
        const clipDur = item.videoAsset?.duration || (Number.isFinite(el.duration) ? el.duration : 0)
        const visible = t < sceneEnd && (k === idx || (transitioning && k === idx - 1))
        // item.trim = part of the clip removed by the cut tool (source starts later)
        if (visible && hold && since >= hold.start && since < hold.start + hold.duration) {
          el.pause()
          const target = sourceTimeAt(item, since)
          if (el.readyState > 0 && !el.seeking && Math.abs(el.currentTime - target) > 0.001) el.currentTime = target
          return
        }
        syncMedia(el, sourceTimeAt(item, since), item.rate, playing, visible, Math.min(clipDur > 0 ? clipDur : Infinity, Number(item.scene.metadata?.trim_end) || Infinity, sourceTimeAt(item, item.duration)) - 0.001, item.trim)
      })

      // Overlays: visibility per frame + video sync (text bars)
      for (const o of overlays) {
        const host = overlayEls.current.get(o.id)
        if (!host) continue
        const active = t >= o.start && t < o.start + o.duration
        host.style.visibility = active ? 'visible' : 'hidden'
        const v = host.querySelector('video')
        if (v) {
          const a = assetById.get(o.asset_id)
          v.volume = Math.min(1, Math.max(0, o.volume ?? 1))
          const end = a?.duration ? a.duration - 0.05 : Infinity
          syncMedia(v, (o.in_point || 0) + (t - o.start) * (o.speed || 1), o.speed || 1, playing, active, end)
        }
      }

      // Image overlays: visibility per frame + video sync
      for (const o of imageOverlays) {
        const host = overlayEls.current.get(o.id)
        if (!host) continue
        const active = t >= o.start && t < o.start + o.duration
        host.style.visibility = active ? 'visible' : 'hidden'
        const v = host.querySelector('video')
        if (v) {
          const a = assetById.get(o.asset_id)
          v.volume = Math.min(1, Math.max(0, o.volume ?? 1))
          const end = a?.duration ? a.duration - 0.05 : Infinity
          syncMedia(v, (o.in_point || 0) + (t - o.start) * (o.speed || 1), o.speed || 1, playing, active, end)
        }
      }

      // Extra audio lane (music / SFX)
      for (const c of audioClips) {
        const el = audioEls.current.get(c.id)
        if (!el) continue
        
        // Get duration from asset or SFX manifest
        let duration: number | undefined
        if (c.asset_id.startsWith('sfx:')) {
          const effectId = c.asset_id.substring(4)
          const effect = sfxManifest?.effects.find((e) => e.id === effectId)
          duration = effect?.duration
        } else {
          const a = assetById.get(c.asset_id)
          duration = a?.duration ?? undefined
        }
        
        const active = !c.muted && t >= c.start && t < c.start + c.duration
        el.volume = Math.min(1, musicGain(t, c, duckingSpeech.get(c.id) || []))
        const end = duration ? duration - 0.02 : Infinity
        if (!active) {
          if (!el.paused) el.pause()
          continue
        }
        syncMedia(el, (c.in_point || 0) + (t - c.start) * (c.speed || 1), c.speed || 1, playing, true, end)
      }

      // Narration: N files played back-to-back on one continuous track
      const audio = audioRef.current
      if (audio) {
        const seg = narrationAt(primaryNarration, t)
        const url = seg ? assetById.get(seg.asset_id)?.url : undefined
        if (!seg || !url) {
          if (!audio.paused) audio.pause()
        } else {
          if (audio.dataset.asset !== seg.asset_id) {
            audio.dataset.asset = seg.asset_id
            audio.src = url
          }
          audio.volume = Math.min(1, Math.max(0, seg.volume ?? 1))
          audio.playbackRate = seg.speed || 1
          const local = (seg.in_point || 0) + (t - seg.start) * (seg.speed || 1)
          const tolerance = playing ? DRIFT_TOLERANCE : 0.04
          if (playing !== null && !audio.seeking && Math.abs(audio.currentTime - local) > tolerance && audio.readyState > 0) audio.currentTime = local
          if (playing) safePlay(audio)
          else if (!audio.paused) audio.pause()
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [timeline, narrationTrack, primaryNarration, overlays, audioClips, duckingSpeech, assetById, TRANSITION, sceneEnd, adjustments]
  )

  // Master clock
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    let lastUi = 0
    let lastIdx = -1
    let lastBufferUi = 0
    let pendingSince: number | null = null
    let pendingKey = ''
    let timedOut = false
    const tick = (now: number) => {
      const dt = (now - last) / 1000
      last = now
      const currentTime = clockRef.current
      const activeIndex = timeline.length ? sceneAt(timeline, currentTime) : -1
      const activeItem = timeline[activeIndex]
      const activeHost = hostRefs.find(ref => Number(ref.current?.dataset.scene ?? -1) === activeIndex)?.current
      const video = activeHost?.querySelector('video')
      const sourceTime = activeItem ? sourceTimeAt(activeItem, currentTime - activeItem.start) : 0
      const sourceEnd = activeItem ? Math.min(activeItem.videoAsset?.duration || Infinity, Number(activeItem.scene.metadata?.trim_end) || Infinity) : Infinity
      const needsVideo = !!activeItem?.videoAsset && currentTime < sceneEnd && sourceTime < sourceEnd - 0.02
      const still = activeHost?.querySelector('img')
      const pendingFrame = needsVideo ? !video || video.readyState < 2 : !!still && !still.complete
      const narration = narrationAt(primaryNarration, currentTime)
      const waitingForPlayback = playingRef.current && (
        (needsVideo && (!video || video.readyState < 3 || video.seeking)) ||
        (!!narration && (!audioRef.current || audioRef.current.dataset.asset !== narration.asset_id || audioRef.current.readyState < 3 || audioRef.current.seeking))
      )
      const audio = audioRef.current
      const unavailable = (needsVideo && (!!video?.error || !activeItem?.videoAsset?.url)) ||
        (!!still && still.complete && still.naturalWidth === 0) ||
        (playingRef.current && !!narration && audio?.dataset.asset === narration.asset_id && !!audio.error)
      const key = `${activeIndex}:${video?.currentSrc || still?.src || ''}:${narration?.asset_id || ''}`
      if (key !== pendingKey) {
        pendingKey = key
        pendingSince = null
        timedOut = false
      }
      if (pendingFrame || waitingForPlayback) pendingSince ??= now
      else pendingSince = null

      if (pendingSince !== null && now - pendingSince >= 15000) timedOut = true
      const failed = unavailable || timedOut
      setMediaFailure(failed)
      setFramePending(!failed && pendingFrame)
      const waiting = !failed && waitingForPlayback
      if (failed && playingRef.current) {
        playingRef.current = false
        setIsPlaying(false)
      }
      if (bufferingRef.current !== waiting) { bufferingRef.current = waiting; setIsBuffering(waiting) }
      if (now - lastBufferUi > 250) {
        lastBufferUi = now
        const ranges: { start: number; end: number }[] = []
        for (const ref of hostRefs) {
          const item = timeline[Number(ref.current?.dataset.scene ?? -1)]
          const media = ref.current?.querySelector('video')
          if (!item || !media) continue
          for (let i = 0; i < media.buffered.length; i++) {
            const start = Math.max(item.start, item.start + (media.buffered.start(i) - item.trim) / item.rate)
            const end = Math.min(item.start + item.duration, item.start + (media.buffered.end(i) - item.trim) / item.rate)
            if (end > start) ranges.push({ start, end })
          }
        }
        setBufferedRanges(previous => JSON.stringify(previous) === JSON.stringify(ranges) ? previous : ranges)
      }
      if (playingRef.current && !waiting) {
        let next = clockRef.current + dt
        // Smooth clock (rAF) gently pulled toward the narration. audio.currentTime only updates
        // in coarse steps, so snapping to it made animations move in jerks.
        const audio = audioRef.current
        const seg = narrationAt(primaryNarration, clockRef.current)
        if (audio && seg && !audio.paused && audio.readyState >= 3 && audio.dataset.asset === seg.asset_id) {
          const err = seg.start + (audio.currentTime - (seg.in_point || 0)) / (seg.speed || 1) - next
          if (Math.abs(err) > 0.08 && Math.abs(err) < 0.5) next += err * 0.05
        }
        clockRef.current = Math.min(total, Math.max(clockRef.current, next))
        if (loopRange && clockRef.current >= end) {
          clockRef.current = start
        } else if (clockRef.current >= total) {
          playingRef.current = false
          setIsPlaying(false)
        }
        // React re-render budget: ~15fps for slate/timecode/playhead; every frame only around
        // a cut (layer swap + transition opacity).
        const t = clockRef.current
        const idx = timeline.length ? sceneAt(timeline, t) : 0
        const item = timeline[idx]
        const nearCut =
          idx !== lastIdx ||
          (!!item && hasTransition(item) && t - item.start < TRANSITION + 0.05) ||
          (!!timeline[idx + 1] && timeline[idx + 1].start - t < 0.05)
        if (nearCut || now - lastUi > 66 || !playingRef.current) {
          lastUi = now
          lastIdx = idx
          setTime(t)
          publishTime(t)
        }
      }
      sync(clockRef.current, waiting && playingRef.current ? null : playingRef.current)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [sync, total, primaryNarration, publishTime, timeline, TRANSITION, loopRange, start, end, mediaRevision])

  // Pause everything on unmount
  useEffect(() => {
    const hosts = hostRefs.map((r) => r.current)
    const audio = audioRef.current
    const extra = audioEls.current
    const layers = overlayEls.current
    return () => {
      hosts.forEach((h) => h?.querySelector('video')?.pause())
      audio?.pause()
      extra.forEach((a) => a.pause())
      layers.forEach((l) => l.querySelector('video')?.pause())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const seek = useCallback(
    (t: number) => {
      clockRef.current = Math.max(0, Math.min(total, t))
      setTime(clockRef.current)
      publishTime(clockRef.current)
    },
    [total, publishTime]
  )

  useEffect(() => {
    if (seekRequest) seek(seekRequest.time)
  }, [seekRequest, seek])

  // Seeks requested through the shared playhead store (timeline scrubbing)
  useEffect(
    () =>
      usePlayhead.subscribe((s, prev) => {
        if (s.seekReq && s.seekReq !== prev.seekReq) seek(s.seekReq.t)
      }),
    [seek]
  )

  // Keep clock inside bounds when timeline changes
  useEffect(() => {
    if (clockRef.current > total) seek(total)
  }, [total, seek])

  useEffect(() => {
    onSceneChange?.(currentIndex)
  }, [currentIndex, onSceneChange])

  const togglePlay = useCallback(() => {
    if (playingRef.current) {
      playingRef.current = false
      setIsPlaying(false)
      return
    }
    if (loopRange && (clockRef.current < start || clockRef.current >= end)) seek(start)
    else if (clockRef.current >= total) seek(0)
    playingRef.current = true
    setIsPlaying(true)
  }, [total, seek, loopRange, start, end])

  function stop() {
    playingRef.current = false
    setIsPlaying(false)
  }
  function step(direction: number) {
    stop()
    const frame = Math.floor(clockRef.current * 30 + 1e-7)
    seek((frame + direction) / 30 + 1e-9)
  }
  function mark(isStart: boolean) {
    const t = clockRef.current
    setMarks(isStart ? {start:t, end:end > t ? marks.end : undefined}
      : {start:start < t ? marks.start : undefined, end:t})
  }
  async function exportFrame() {
    stop()
    const t = Math.min(clockRef.current, Math.max(0,total - 0.001))
    setSavingFrame(true)
    try {
      const {createExportPreview} = await import('@/lib/render/mp4')
      const renderer = createExportPreview()
      try {
        const canvas = document.createElement('canvas')
        await renderer.draw({timeline, duration:total, narration:[], audioClips:[],
          overlays:[...overlays,...imageOverlays].map(o=>({...o,asset:assets.find(a=>a.id===o.asset_id)}))},
          canvas,t,outputWidth,outputHeight,new AbortController().signal)
        const blob = await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b ? resolve(b) : reject(new Error()),'image/png'))
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = 'quadro-' + formatTimecode(t).replaceAll(':','-') + '.png'
        link.click()
        window.setTimeout(()=>URL.revokeObjectURL(url),1000)
      } finally {renderer.dispose()}
    } catch {toast.error('Não foi possível exportar o quadro atual.')}
    finally {setSavingFrame(false)}
  }

  useEffect(() => {
    if (!active) {
      playingRef.current = false
      setIsPlaying(false)
    }
  }, [active])

  // Space bar toggles playback (ignored while typing in inputs / using sliders)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!active || isConfirmOpen() || e.defaultPrevented || (e.target as HTMLElement)?.closest('[role="dialog"], [role="alertdialog"]')) return
      const el = e.target as HTMLElement
      const tag = el?.tagName
      if (e.code !== 'Space' || tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.getAttribute?.('role') === 'slider') return
      if (tag === 'BUTTON') return // let buttons handle their own Space
      e.preventDefault()
      togglePlay()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [togglePlay, active])

  // ---- Overlay drag on the monitor -------------------------------------------
  const dragRef = useRef<{ id: string; px: number; py: number; x: number; y: number; moved: boolean } | null>(null)
  const fitted = (o: OverlayClip) => {
    const n = natural[o.id]
    const a = assetById.get(o.asset_id)
    const w = n?.w || Number(a?.metadata?.width) || 1
    const h = n?.h || Number(a?.metadata?.height) || 1
    const s = Math.min(stage.w / w, stage.h / h)
    return { w: w * s, h: h * s }
  }
  const overlayTransform = (o: { x: number; y: number; scale: number }) =>
    `translate3d(${((o.x * stage.w) / 2).toFixed(2)}px, ${((-o.y * stage.h) / 2).toFixed(2)}px, 0) scale(${o.scale.toFixed(4)})`
  
  const loopPose = (o: OverlayClip) => {
    const cycle = Math.max(0.5, o.animation_duration ?? 2)
    const phase = ((Math.max(0, time - o.start) % cycle) / cycle)
    const wave = phase < 0.5 ? phase * 2 : (1 - phase) * 2
    return { x: o.x + ((o.animation_loop === 'horizontal' || o.animation_loop === 'diagonal') ? 0.08 * wave : 0), y: o.y + ((o.animation_loop === 'vertical' || o.animation_loop === 'diagonal') ? 0.08 * wave : 0), scale: o.scale * (o.animation_loop === 'pulse' ? 1 + 0.1 * wave : o.animation_loop === 'zoom-out' ? 1 - 0.1 * wave : 1) }
  }
  const overlayFilter = (o: OverlayClip) => {
    const filters: string[] = []
    if (o.brightness && o.brightness !== 0) filters.push(`brightness(${100 + o.brightness}%)`)
    if (o.contrast && o.contrast !== 0) filters.push(`contrast(${100 + o.contrast}%)`)
    if (o.saturation && o.saturation !== 0) filters.push(`saturate(${100 + o.saturation}%)`)
    return filters.length > 0 ? filters.join(' ') : undefined
  }
  
  const overlayMixBlendMode = (o: OverlayClip): React.CSSProperties['mixBlendMode'] => {
    const mode = o.blend_mode || 'normal'
    // CSS mix-blend-mode values
    const validModes: React.CSSProperties['mixBlendMode'][] = [
      'normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 
      'color-dodge', 'color-burn', 'hard-light', 'soft-light', 
      'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'
    ]
    return validModes.includes(mode as any) ? (mode as React.CSSProperties['mixBlendMode']) : 'normal'
  }

  if (!hasContent && !loadingMedia) {
    return (
      <div className="grain flex h-full w-full items-center justify-center rounded-xl border border-dashed border-border bg-surface-1">
        <div className="text-center">
          <span className="tally mb-4" aria-hidden />
          <p className="font-display text-lg font-bold">Monitor vazio</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Suba clipes + narração e clique em <span className="text-primary">Juntar com áudio</span>
            <br />
            ou arraste mídias da biblioteca pra timeline
          </p>
        </div>
      </div>
    )
  }

  const look = adjustStyle(adjustmentsAt(adjustments, time), stage.h)
  // narration (or other lanes) continue after the last scene → empty frame, not a frozen clip
  const beyond = timeline.length > 0 && time >= sceneEnd - 1e-3 && total > sceneEnd + 0.05
  const narrationSeg = narrationAt(primaryNarration, time)
  const narrationName = narrationSeg ? assetById.get(narrationSeg.asset_id)?.filename : undefined
  const transitionType = inTransition ? normalizeTransition(current?.scene.transition_in) : 'cut'
  const fx = transitionStyle(transitionType, progress)

  return (
    <div ref={fullscreenRef} className="flex h-full w-full flex-col bg-surface-0 fullscreen:p-4">
      {/* Monitor */}
      <div
        ref={monitorRef}
        className="group relative min-h-0 flex-1 cursor-pointer overflow-hidden rounded-xl border border-border"
        onClick={e=>{
          const box=e.currentTarget.getBoundingClientRect()
          const distance=Math.hypot(e.clientX-(box.left+box.width/2),e.clientY-(box.top+box.height/2))
          if(distance<=56)togglePlay()
          else {const item=timeline[sceneAt(timeline,clockRef.current)];if(item&&clockRef.current<item.start+item.duration)onSelectScene?.(item.scene.id)}
        }}
      >
        {mediaFailure && !retryingMedia ? (
          <div className="absolute inset-0 z-40 grid place-items-center pointer-events-none">
            <div className="pointer-events-auto rounded-md bg-black/90 p-3 text-center text-xs text-white" onClick={event => event.stopPropagation()}>
              <p role="status">Não foi possível carregar a mídia desta cena.</p>
              <button type="button" className="mt-2 underline" onClick={async () => {
                setRetryingMedia(true)
                try {
                  await onRetryMedia?.()
                  setMediaRevision(revision => revision + 1)
                } finally {
                  setRetryingMedia(false)
                }
              }}>Tentar novamente</button>
            </div>
          </div>
        ) : (loadingMedia || framePending || isBuffering || retryingMedia) && <div role="status" className="pointer-events-none absolute inset-0 z-40 grid place-items-center"><span className="flex items-center gap-2 rounded-md bg-black/80 px-3 py-2 text-xs text-white"><Loader2 className="h-4 w-4 text-brand-cyan motion-safe:animate-spin" />Carregando mídia…</span></div>}
        {/* Stage = the actual output frame (9:16, 16:9…). Clips fill it (cover) and animations
            zoom INSIDE it — same framing the CapCut export uses. */}
        <div
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-hidden bg-surface-0 shadow-[0_0_0_1px_hsl(var(--border))] transition-transform duration-200"
          style={{ 
            width: stage.w, 
            height: stage.h,
            transform: `translate(-50%, -50%) scale(${zoomLevel ? zoomLevel * outputWidth / Math.max(1,stage.w) : 1})`,
          }}
          data-stage={`${aspect.w}:${aspect.h}`}
        >
          {/* everything below the adjustment layer (main track + overlays) is filtered */}
          <div className="absolute inset-0" style={{ filter: look.filter }} data-adjusted={look.filter ? '' : undefined}>
          {[0, 1].map((slot) => {
            const k = slotScene[slot]
            const item = k !== null ? timeline[k] : undefined
            const isCurrent = k === currentIndex
            const opacity = !item || beyond ? 0 : isCurrent ? fx.incoming : inTransition ? 1 : 0
            const extra = !inTransition ? 1 : isCurrent ? fx.inScale : fx.outScale
            const still = item && !item.videoAsset ? item.imageAsset : undefined
            // Size the entire source to cover the frame. The stage clips only after transforms.
            const asset = still || item?.videoAsset
            const source = asset ? sceneMediaSizes[asset.id] : undefined
            const width = source?.width || Number(asset?.metadata?.width)
            const height = source?.height || Number(asset?.metadata?.height)
            const cover = width > 0 && height > 0 ? Math.max(stage.w / width, stage.h / height) : 0
            const mediaStyle = {
              width: cover ? width * cover : '100%',
              height: cover ? height * cover : '100%',
              maxWidth: 'none',
              maxHeight: 'none',
            }
            return (
              // layer: opacity + transition scale (only during the short transition window)
              <div
                key={`${slot}:${mediaRevision}`}
                className="absolute inset-0"
                style={{ opacity, zIndex: isCurrent ? 2 : 1, transform: extra !== 1 ? `scale(${extra.toFixed(4)})` : undefined }}
              >
                {/* host: clip animation written every frame by the master clock */}
                <div ref={hostRefs[slot]} data-scene={k ?? ''} data-anim-host className="absolute inset-0 will-change-transform" style={{filter:sceneFilterCss(item?.scene.metadata,stage.h)}}>
                  {still ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={still.url} alt={still.filename}
                      onLoad={event => rememberSceneSize(still.id, event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)}
                      className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 object-cover"
                      style={mediaStyle} />
                  ) : (
                    <video
                      key={`${item?.scene.id}:${item?.trim}:${item?.duration}:${item?.rate}`}
                      src={(item?.videoAsset && proxyUrls[item.videoAsset.id]) || item?.videoAsset?.url || undefined}
                      poster={item?.trim ? undefined : item?.videoAsset?.metadata?.thumbnail as string | undefined}
                      preload="auto"
                      playsInline
                      onLoadedMetadata={(e) => {
                        const v = e.currentTarget
                        if (item) v.currentTime = item.trim + Math.max(0, Math.min(item.duration, clockRef.current - item.start)) * item.rate
                        if (item?.videoAsset) rememberSceneSize(item.videoAsset.id, v.videoWidth, v.videoHeight)
                        if (v.videoWidth && v.videoHeight) setProbedVertical(v.videoHeight > v.videoWidth)
                      }}
                      className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 object-cover"
                      style={mediaStyle}
                    />
                  )}
                </div>
                <canvas data-cinema-frame hidden aria-hidden="true" width={Math.max(1, Math.round(stage.w))} height={Math.max(1, Math.round(stage.h))}
                  className="pointer-events-none absolute inset-0 h-full w-full" />
                <div aria-hidden className="pointer-events-none absolute inset-0" style={{background:sceneEffectsBackground(item?.scene.metadata)}}/>
              </div>
            )
          })}

          {/* Flash overlay for flash transitions */}
          {fx.flash > 0 && (
            <div
              className="pointer-events-none absolute inset-0"
              style={{ zIndex: 4, opacity: fx.flash, background: transitionType === 'flash_branco' ? '#fff' : '#000' }}
            />
          )}

          {/* Overlay layers (Sobreposição) — text bars on top */}
          {overlays.map((o, i) => {
            // Text overlay bars (no asset needed)
            if (o.kind === 'text' && o.auto_caption) return <div key={o.id} ref={el=>{if(el)overlayEls.current.set(o.id,el);else overlayEls.current.delete(o.id)}} className="absolute left-[5%] w-[90%] cursor-pointer text-center" style={{top:`${50-o.y*50}%`,left:`${5+o.x*50}%`,zIndex:100+i,opacity:o.opacity,visibility:time>=o.start&&time<o.start+o.duration?'visible':'hidden',fontSize:Math.max(10,stage.h*(o.text_style?.font_size??48)/1920),fontFamily:o.text_style?.font_family||'Arial',fontWeight:o.text_style?.font_weight||'bold',color:o.text_style?.color||'#fff',textShadow:'none',WebkitTextStroke:o.text_style?.border_enabled?`${(o.text_style.border_width??1)*Math.max(.5,stage.h/1920)}px ${o.text_style.border_color||'#000000'}`:'0px',paintOrder:'stroke fill'}} onClick={e=>{if((e.target as HTMLElement).closest('[data-caption-text]')){e.stopPropagation();onSelectOverlay?.(o.id)}}}><span data-caption-text className="rounded px-2 py-1" style={{boxDecorationBreak:'clone',backgroundColor:o.text_style?.background_opacity===0?'transparent':'rgba(0,0,0,0.65)'}}>{o.text_content}</span></div>
            if (o.kind === 'text') {
              const barHeight = overlayBarHeight > 0 
                ? overlayBarHeight 
                : Math.max(40, Math.min(80, stage.h * 0.08)) // 8% of video height, min 40px, max 80px
              const maxFontSize = Math.max(12, Math.min(24, barHeight * 0.35)) // 35% of bar height, smaller ratio
              const actualFontSize = o.text_style?.font_size ? Math.min(o.text_style.font_size, maxFontSize) : maxFontSize
              const selected = o.id === selectedOverlayId
              // Better responsive padding: vertical based on bar height, horizontal based on width
              const verticalPadding = Math.max(8, barHeight * 0.15)
              const horizontalPadding = Math.max(20, stage.w * 0.04) // 4% of width, min 20px
              
              return (
                <div
                  key={o.id}
                  ref={(el) => {
                    if (el) overlayEls.current.set(o.id, el)
                    else overlayEls.current.delete(o.id)
                  }}
                  data-overlay={o.id}
                  className="absolute cursor-pointer"
                  style={{
                    zIndex: 10 + i,
                    width: stage.w,
                    height: barHeight,
                    left: o.x * stage.w / 2,
                    top: o.text_style?.manual_position ? stage.h / 2 - o.y * stage.h / 2 - barHeight / 2 : o.y < 0 ? 0 : stage.h - barHeight,
                    opacity: o.opacity,
                    visibility: time >= o.start && time < o.start + o.duration ? 'visible' : 'hidden',
                    backgroundColor: o.text_style?.background_opacity===0?'transparent':`${o.text_style?.background_color || '#000000'}${Math.round((o.text_style?.background_opacity??1)*255).toString(16).padStart(2,'0')}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: o.text_style?.alignment || 'center',
                    padding: `${verticalPadding}px ${horizontalPadding}px`,
                    overflow: 'hidden',
                  }}
                  onClick={(e) => {
                    if((e.target as HTMLElement).closest('[data-text-content]')){e.stopPropagation();onSelectOverlay?.(o.id)}
                  }}
                >
                  <span data-text-content
                    style={{
                      fontFamily: o.text_style?.font_family || 'Arial',
                      fontSize: `${actualFontSize}px`,
                      WebkitTextStroke: o.text_style?.border_enabled ? `${o.text_style.border_width??1}px ${o.text_style.border_color||'#000000'}` : '0px',
                      paintOrder: 'stroke fill',
                      textShadow: 'none',
                      fontWeight: o.text_style?.font_weight || 'bold',
                      color: o.text_style?.color || '#FFFFFF',
                      textAlign: o.text_style?.alignment || 'center',
                      width: 'fit-content',
                      maxWidth: '100%',
                      lineHeight: '1.3',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      wordBreak: 'break-word',
                    }}
                  >
                    {o.text_content || 'TEXTO'}
                  </span>

                </div>
              )
            }
            
            const a = assetById.get(o.asset_id)
            if (!a) return null
            const f = fitted(o)
            const dimensions = natural[o.id]
            const bar = o.assembly_bar && o.assembly_bar_height ? barLayout({ canvasWidth: stage.w, canvasHeight: stage.h, mediaWidth: dimensions?.w || Number(a.metadata?.width) || 1, mediaHeight: dimensions?.h || Number(a.metadata?.height) || 1, position: o.assembly_bar, customHeight: o.assembly_bar_custom_height, storedHeight: o.assembly_bar_height, storedY: o.y, auto: overlayBarHeight === 0 }) : null
            const selected = o.id === selectedOverlayId
            return (
              <div
                key={o.id}
                ref={(el) => {
                  if (el) overlayEls.current.set(o.id, el)
                  else overlayEls.current.delete(o.id)
                }}
                data-overlay={o.id}
                className={cn('absolute touch-none', bar && 'overflow-hidden', onOverlayChange && 'cursor-move')}
                style={{
                  zIndex: 10 + i,
                  width: o.assembly_bar && o.assembly_bar_height ? stage.w : f.w,
                  height: bar ? stage.h * bar.height : f.h,
                  left: o.assembly_bar && o.assembly_bar_height ? 0 : (stage.w - f.w) / 2,
                  top: bar ? (stage.h - stage.h * bar.height) / 2 : (stage.h - f.h) / 2,
                  opacity: o.opacity,
                  transform: overlayTransform({ ...loopPose(o), y: (bar?.y ?? o.y) + (loopPose(o).y - o.y) }),
                  visibility: time >= o.start && time < o.start + o.duration ? 'visible' : 'hidden',
                  filter: overlayFilter(o),
                  mixBlendMode: overlayMixBlendMode(o),
                }}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  onSelectOverlay?.(o.id)
                  if (!onOverlayChange) return
                  e.currentTarget.setPointerCapture(e.pointerId)
                  dragRef.current = { id: o.id, px: e.clientX, py: e.clientY, x: o.x, y: o.y, moved: false }
                }}
                onPointerMove={(e) => {
                  const d = dragRef.current
                  if (!d || d.id !== o.id || !stage.w) return
                  const nx = d.x + ((e.clientX - d.px) * 2) / stage.w
                  const ny = d.y - ((e.clientY - d.py) * 2) / stage.h
                  d.moved = true
                  e.currentTarget.style.transform = overlayTransform({ x: nx, y: ny + (bar ? bar.y - o.y : 0), scale: o.scale })
                  e.currentTarget.dataset.nx = String(nx)
                  e.currentTarget.dataset.ny = String(ny)
                }}
                onPointerUp={(e) => {
                  const d = dragRef.current
                  dragRef.current = null
                  if (!d?.moved) return
                  const round = (v: number) => Math.round(v * 1000) / 1000
                  onOverlayChange?.(o.id, { x: round(Number(e.currentTarget.dataset.nx)), y: round(Number(e.currentTarget.dataset.ny)) })
                }}
              >
                {a.type === 'video' ? (
                  <video
                    src={a.url || undefined}
                    preload="auto"
                    playsInline
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget
                      if (v.videoWidth) setNatural((p) => ({ ...p, [o.id]: { w: v.videoWidth, h: v.videoHeight } }))
                    }}
                    style={bar ? { objectPosition: `center ${(o.crop_position_y ?? 0) * 100}%` } : undefined}
                    className={cn("pointer-events-none h-full w-full", bar ? "object-cover object-top" : "object-contain")}
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={a.url}
                    alt={a.filename}
                    draggable={false}
                    onLoad={(e) => {
                      const img = e.currentTarget
                      if (img.naturalWidth) setNatural((p) => ({ ...p, [o.id]: { w: img.naturalWidth, h: img.naturalHeight } }))
                    }}
                    style={bar ? { objectPosition: `center ${(o.crop_position_y ?? 0) * 100}%` } : undefined}
                    className={cn("pointer-events-none h-full w-full select-none", bar ? "object-cover object-top" : "object-contain")}
                  />
                )}
                {selected && <span className="pointer-events-none absolute inset-0 outline outline-2 outline-offset-0 outline-brand-cyan" aria-hidden />}
              </div>
            )
          })}

          {/* Image overlay layers (on top of text bars) */}
          {imageOverlays.map((o, i) => {
            const a = assetById.get(o.asset_id)
            if (!a) return null
            const f = fitted(o)
            const selected = o.id === selectedOverlayId
            return (
              <div
                key={o.id}
                ref={(el) => {
                  if (el) overlayEls.current.set(o.id, el)
                  else overlayEls.current.delete(o.id)
                }}
                data-overlay={o.id}
                className={cn('absolute touch-none', onOverlayChange && 'cursor-move')}
                style={{
                  zIndex: 20 + i,
                  width: f.w,
                  height: f.h,
                  left: (stage.w - f.w) / 2,
                  top: (stage.h - f.h) / 2,
                  opacity: o.opacity,
                  transform: overlayTransform(loopPose(o)),
                  visibility: time >= o.start && time < o.start + o.duration ? 'visible' : 'hidden',
                  filter: overlayFilter(o),
                  mixBlendMode: overlayMixBlendMode(o),
                }}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  onSelectOverlay?.(o.id)
                  if (!onOverlayChange) return
                  e.currentTarget.setPointerCapture(e.pointerId)
                  dragRef.current = { id: o.id, px: e.clientX, py: e.clientY, x: o.x, y: o.y, moved: false }
                }}
                onPointerMove={(e) => {
                  const d = dragRef.current
                  if (!d || d.id !== o.id || !stage.w) return
                  const nx = d.x + ((e.clientX - d.px) * 2) / stage.w
                  const ny = d.y - ((e.clientY - d.py) * 2) / stage.h
                  d.moved = true
                  e.currentTarget.style.transform = overlayTransform({ x: nx, y: ny, scale: o.scale })
                  e.currentTarget.dataset.nx = String(nx)
                  e.currentTarget.dataset.ny = String(ny)
                }}
                onPointerUp={(e) => {
                  const d = dragRef.current
                  dragRef.current = null
                  if (!d?.moved) return
                  const round = (v: number) => Math.round(v * 1000) / 1000
                  onOverlayChange?.(o.id, { x: round(Number(e.currentTarget.dataset.nx)), y: round(Number(e.currentTarget.dataset.ny)) })
                }}
              >
                {a.type === 'video' ? (
                  <video
                    src={a.url || undefined}
                    preload="auto"
                    playsInline
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget
                      if (v.videoWidth) setNatural((p) => ({ ...p, [o.id]: { w: v.videoWidth, h: v.videoHeight } }))
                    }}
                    className="pointer-events-none h-full w-full object-contain"
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={a.url}
                    alt={a.filename}
                    draggable={false}
                    onLoad={(e) => {
                      const img = e.currentTarget
                      if (img.naturalWidth) setNatural((p) => ({ ...p, [o.id]: { w: img.naturalWidth, h: img.naturalHeight } }))
                    }}
                    className="pointer-events-none h-full w-full select-none object-contain"
                  />
                )}
                {selected && <span className="pointer-events-none absolute inset-0 outline outline-2 outline-offset-0 outline-brand-cyan" aria-hidden />}
              </div>
            )
          })}
          </div>

          {/* adjustment layer: temperature tint + vignette */}
          {look.tint && (
            <div
              className="pointer-events-none absolute inset-0 mix-blend-overlay"
              style={{ zIndex: 60, background: `rgb(${look.tint.color})`, opacity: look.tint.opacity }}
              aria-hidden
            />
          )}
          {look.gradient && <div aria-hidden className="pointer-events-none absolute inset-0" style={{ zIndex: 62, background: look.gradient }} />}
          {look.vignette > 0 && (
            <div
              className="pointer-events-none absolute inset-0"
              style={{ zIndex: 61, background: `radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,${(0.85 * look.vignette).toFixed(3)}) 100%)` }}
              aria-hidden
            />
          )}
          {(!timeline.length || beyond) && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-[13px] text-muted-foreground">
              Narração sem cenas aqui — arraste clipes da biblioteca pra faixa Mídia
            </div>
          )}
        </div>

        <audio key={mediaRevision} ref={audioRef} preload="auto" className="hidden" />
        {audioClips.map((c) => {
          // Check if it's a SFX pseudo-asset
          let audioUrl: string | undefined
          if (c.asset_id.startsWith('sfx:')) {
            const effectId = c.asset_id.substring(4) // Remove "sfx:" prefix
            const effect = sfxManifest?.effects.find((e) => e.id === effectId)
            audioUrl = effect ? effect.path : undefined
          } else {
            const a = assetById.get(c.asset_id)
            audioUrl = a?.url
          }
          
          return (
            <audio
              key={c.id}
              ref={(el) => {
                if (el) audioEls.current.set(c.id, el)
                else audioEls.current.delete(c.id)
              }}
              src={audioUrl}
              muted={c.muted}
              preload="auto"
              className="hidden"
            />
          )
        })}

        {/* Slate overlay */}
        <div
          className={cn(
            'absolute left-3 top-3 z-30 transition-opacity duration-300',
            isPlaying ? 'opacity-0 hover:opacity-100 pointer-events-none hover:pointer-events-auto' : 'opacity-100'
          )}
        >
          {selectedAudioControl && (
            <button type="button"
              className="mb-2 rounded-lg border border-white/10 bg-black/75 p-2 text-white hover:bg-black"
              aria-label={selectedAudioControl.muted ? 'Reativar áudio selecionado' : 'Silenciar áudio selecionado'}
              title={selectedAudioControl.muted ? 'Reativar áudio selecionado' : 'Silenciar áudio selecionado'}
              onClick={event => {
                event.stopPropagation()
                selectedAudioControl.toggle()
              }}>
              {selectedAudioControl.muted ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          )}
          {selectedOverlay && onOverlayChange && (
            <button type="button"
              className="mb-2 rounded-lg border border-white/10 bg-black/75 p-2 text-white hover:bg-black"
              aria-label={selectedOverlay.hidden ? 'Mostrar overlay selecionado' : 'Ocultar overlay selecionado'}
              title={selectedOverlay.hidden ? 'Mostrar overlay selecionado' : 'Ocultar overlay selecionado'}
              onClick={event => {
                event.stopPropagation()
                onOverlayChange(selectedOverlay.id, { hidden: !selectedOverlay.hidden })
              }}>
              {selectedOverlay.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          )}
          {showDetails ? (
            <div className="max-w-[210px] rounded-lg border border-white/10 bg-black/75 p-2.5 shadow-lg backdrop-blur-md">
              <div className="flex items-center justify-between gap-1.5">
                <p className="eyebrow !text-primary truncate">
                  {timeline.length === 0 || beyond
                    ? 'Sem cena'
                    : `Cena ${String(currentIndex + 1).padStart(2, '0')} / ${String(timeline.length).padStart(2, '0')}`}
                </p>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setShowDetails(false)
                  }}
                  title="Recolher informações"
                  aria-label="Recolher informações da cena"
                  className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
                >
                  <EyeOff className="h-3.5 w-3.5" />
                </button>
              </div>
              <p
                className="mt-1 truncate text-xs font-medium text-foreground/90"
                title={(current?.videoAsset || current?.imageAsset)?.filename}
              >
                {(current?.videoAsset || current?.imageAsset)?.filename || 'Sem mídia'}
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                {formatTime(Math.max(0, sinceStart))} / {formatTime(current?.duration ?? 0)}
                {current && current.rate !== 1 && ` · ${current.rate.toFixed(2)}x`}
              </p>
              {narrationName && (
                <p className="mt-1 flex items-center gap-1 truncate text-[10px] text-track-audio" title={narrationName}>
                  <Mic className="h-2.5 w-2.5 shrink-0" aria-hidden />
                  <span className="truncate">{narrationName}</span>
                </p>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                setShowDetails(true)
              }}
              title="Expandir informações da cena"
              aria-label="Expandir informações da cena"
              className="flex items-center gap-1.5 rounded-md border border-white/10 bg-black/75 px-2 py-1 text-[11px] font-medium text-muted-foreground shadow-md backdrop-blur-md transition-colors hover:bg-black/90 hover:text-foreground"
            >
              <Info className="h-3 w-3 text-primary" />
              <span>
                {timeline.length === 0 || beyond
                  ? 'Sem cena'
                  : `Cena ${String(currentIndex + 1).padStart(2, '0')}`}
              </span>
            </button>
          )}
        </div>

        {/* Timecode */}
        <div
          className={cn(
            'pointer-events-none absolute right-3 top-3 z-30 rounded-md bg-black/65 px-2 py-1 font-mono text-xs tabular-nums text-brand-cyan backdrop-blur-md transition-opacity duration-300',
            isPlaying ? 'opacity-30 hover:opacity-100' : 'opacity-100'
          )}
        >
          {formatTimecode(time)}
        </div>

        <button
          onClick={(e) => {
            e.stopPropagation()
            togglePlay()
          }}
          aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
          className="absolute left-1/2 top-1/2 z-30 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus-visible:opacity-100"
        >
          {isPlaying ? <Pause className="h-5 w-5" fill="currentColor" /> : <Play className="ml-0.5 h-5 w-5" fill="currentColor" />}
        </button>
      </div>

      <div className={`mt-2 grid grid-cols-1 items-center gap-2 rounded-lg border border-border bg-surface-1 px-2 py-1.5 ${format === '9:16' ? 'grid-cols-2' : 'lg:grid-cols-[1fr_auto_1fr]'}`} role="group" aria-label="Monitor de Programa">
        <div className="flex items-center gap-1 text-xs">
          <select aria-label="Zoom do monitor" title="Zoom do monitor" className="rounded bg-surface-2 p-1" value={zoomLevel} onChange={e=>setZoomLevel(Number(e.target.value))}>
            {[0,.25,.5,1,1.5,2].map(z=><option key={z} value={z}>{z ? z*100+'%' : 'Ajustar'}</option>)}
          </select>
          <select aria-label="Resolução de reprodução" title="Resolução de reprodução" className="rounded bg-surface-2 p-1" value={previewQuality} onChange={e=>{setProxyStatus('');setPreviewQuality(e.target.value as typeof previewQuality)}}>
            <option value="original">Completa</option><option value="half">1/2</option><option value="quarter">1/4</option><option value="360">360p</option><option value="720">720p</option>
          </select>
        </div>
        <div className={cn("flex flex-wrap items-center justify-center gap-0.5", format === '9:16' && "col-span-2 row-start-2")}>
          {([
            ['Marcar entrada',LogIn,()=>mark(true)],['Marcar saída',LogOut,()=>mark(false)],
            ['Ir para entrada',Brackets,()=>seek(start)],['Voltar um quadro',StepBack,()=>step(-1)],
            ['Parar',Square,stop],[isPlaying?'Pausar':'Reproduzir',isPlaying?Pause:Play,togglePlay],
            ['Avançar um quadro',StepForward,()=>step(1)],['Reproduzir em loop',Repeat2,()=>setLoop(v=>!v)],
            ['Exportar quadro PNG',Camera,exportFrame],
            ['Próximo corte',SkipForward,()=>seek(timeline.find(v=>v.start>clockRef.current+0.00001)?.start ?? total)],
            ['Corte anterior',SkipBack,()=>seek([...timeline].reverse().find(v=>v.start<clockRef.current-0.00001)?.start ?? 0)],
          ] as const).map(([label,Icon,action])=><button key={Icon===Pause ? 'Reproduzir' : label} type="button" title={label} aria-label={label}
            disabled={Icon===Camera && savingFrame} aria-pressed={Icon===Repeat2 ? loop : undefined}
            className={cn('grid h-8 w-8 place-items-center rounded text-muted-foreground hover:bg-surface-2 hover:text-foreground focus-visible:outline-primary disabled:opacity-40',
              (Icon===Play || Icon===Pause || (Icon===Repeat2 && loop)) && 'bg-primary/15 text-primary')}
            onClick={()=>void action()}><Icon size={16} aria-hidden /></button>)}
        </div>
        <div className="flex items-center justify-end">
        {onFormatChange && <label className="mr-2 text-xs text-muted-foreground">Proporção <select aria-label="Proporção do projeto" disabled={savingFormat} className="ml-1 rounded bg-surface-2 p-1" value={format} onChange={e => onFormatChange(e.target.value as OutputFormat)}><option value="auto">Original</option><option value="16:9">16:9 · Horizontal</option><option value="9:16">9:16 · Vertical</option><option value="1:1">1:1 · Quadrado</option></select></label>}
        <button type="button" aria-label="Tela cheia" title="Tela cheia" className="rounded p-1.5 hover:bg-white/10" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void fullscreenRef.current?.requestFullscreen() }}><Maximize2 className="h-4 w-4" /></button>
      </div>

      </div>
      {proxyStatus && <p role="status" className="text-xs text-muted-foreground">{proxyStatus}</p>}
      {isBuffering && <div role="status" aria-live="polite" className="mt-2 flex items-center justify-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Carregando vídeo…</div>}
      {/* Scrubber with scene markers (click or drag) */}
      <div className="mt-3 px-1">
        <div
          role="slider"
          aria-label="Posição na timeline"
          aria-valuemin={0}
          aria-valuemax={Math.round(total)}
          aria-valuenow={Math.round(time)}
          tabIndex={0}
          className="group relative h-2 cursor-pointer touch-none rounded-full bg-surface-3"
          onPointerDown={(e) => {
            const el = e.currentTarget
            el.setPointerCapture(e.pointerId)
            const at = (x: number) => {
              const rect = el.getBoundingClientRect()
              seek(Math.max(0, Math.min(1, (x - rect.left) / rect.width)) * total)
            }
            at(e.clientX)
            const move = (ev: PointerEvent) => at(ev.clientX)
            const up = () => {
              el.removeEventListener('pointermove', move)
              el.removeEventListener('pointerup', up)
              el.removeEventListener('pointercancel', up)
            }
            el.addEventListener('pointermove', move)
            el.addEventListener('pointerup', up)
            el.addEventListener('pointercancel', up)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') seek(time + 1)
            if (e.key === 'ArrowLeft') seek(time - 1)
          }}
        >
          {bufferedRanges.map((range, i) => <div key={i} aria-hidden className="absolute h-full rounded-full bg-white/25" style={{ left: `${total ? range.start / total * 100 : 0}%`, width: `${total ? (range.end - range.start) / total * 100 : 0}%` }} />)}
          <div className="absolute h-full rounded-full bg-gradient-to-r from-brand-pink to-brand-orange" style={{ width: `${total ? (time / total) * 100 : 0}%` }} />
          {(marks.start !== undefined || marks.end !== undefined) && total > 0 && <div aria-hidden className="pointer-events-none absolute inset-y-0 border-x-2 border-brand-cyan bg-brand-cyan/25" style={{left:start/total*100+'%',width:(end-start)/total*100+'%'}} />}
          {timeline.slice(1).map((item) => (
            <div key={item.scene.id} className="absolute top-0 h-full w-px bg-background/80" style={{ left: `${(item.start / total) * 100}%` }} />
          ))}
          <div
            className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-background opacity-0 transition-opacity group-hover:opacity-100"
            style={{ left: `${total ? (time / total) * 100 : 0}%` }}
          />
        </div>
        <div className="mt-1.5 flex justify-between font-mono text-[11px] tabular-nums text-muted-foreground">
          <span>{formatTime(time)}</span>
          <span>{formatTime(total)}</span>
        </div>
      </div>
    </div>
  )
}
