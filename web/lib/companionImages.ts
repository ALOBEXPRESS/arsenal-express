import type { Asset, NarrationSegment } from '@/types/project'

export function fullNarration(track: NarrationSegment[], assets: Asset[], duration: number) {
  return track.find(segment => {
    const asset = assets.find(a => a.id === segment.asset_id && (a.kind ?? a.type) === 'audio')
    const speed = segment.speed ?? 1
    const offset = segment.in_point ?? 0
    return duration > 0 && asset && !segment.muted && (segment.volume ?? 1) > 0 &&
      segment.start === 0 && speed > 0 && offset >= 0 && segment.duration + 0.001 >= duration &&
      (asset.duration_seconds ?? asset.duration ?? 0) + 0.001 >= offset + duration * speed
  })
}

export type Match = { scene: number; image: number; reason: string }

export function validMatches(matches: Match[], candidates: number[], images: number, limit: number) {
  return matches.length <= limit && new Set(matches.map(m => m.image)).size === matches.length &&
    new Set(matches.map(m => m.scene)).size === matches.length &&
    matches.every(m => candidates.includes(m.scene) && m.image >= 1 && m.image <= images)
}
