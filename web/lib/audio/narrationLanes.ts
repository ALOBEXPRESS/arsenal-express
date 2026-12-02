import type { NarrationSegment } from '@/types/project'

export const narrationLane = (segment: NarrationSegment) => Math.max(0, Math.floor(segment.lane || 0))
export const narrationLaneName = (lane: number) => lane ? `Narração ${lane + 1}` : 'Narração'

/** Use the first narration row with no overlap, keeping the exact scene position. */
export function availableNarrationLane(track: NarrationSegment[], start: number, duration: number) {
  let lane = 0
  while (track.some(segment => narrationLane(segment) === lane &&
    segment.start < start + duration - 0.00001 && segment.start + segment.duration > start + 0.00001)) lane++
  return lane
}
