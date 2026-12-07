import type { Asset, NarrationSegment } from '@/types/project'
import type { TimedScene } from '@/lib/timeline'

/** Keep generated speech at its scene-relative position, preserving the source audio range. */
export function syncSceneNarration(track: NarrationSegment[], timeline: TimedScene[], assets: Asset[]): NarrationSegment[] {
  return track.map(segment => {
    // Older generated clips did not store their scene ID. Their generated filename identifies it.
    const match = !segment.scene_id && assets.find(a => a.id === segment.asset_id)?.filename.match(/^Narração - Cena (\d+) - /)
    const scene = segment.scene_id ? timeline.find(t => t.scene.id === segment.scene_id) : match ? timeline[Number(match[1]) - 1] : undefined
    if (!scene || (!segment.scene_timing && !match)) return segment
    const previous = segment.scene_timing
    const timing = { start: scene.start, duration: scene.duration }
    if (!previous) return { ...segment, scene_id: scene.scene.id, scene_timing: timing }
    if (previous.start === timing.start && previous.duration === timing.duration) return segment
    if (!(previous.duration > 0 && timing.duration > 0)) return segment
    const ratio = timing.duration / previous.duration
    return {
      ...segment,
      start: Math.max(0, timing.start + (segment.start - previous.start) * ratio),
      duration: segment.duration * ratio,
      speed: (segment.speed || 1) / ratio,
      scene_timing: timing,
    }
  })
}
