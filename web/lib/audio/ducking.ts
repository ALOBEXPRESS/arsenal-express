import type { Asset, AudioClip, NarrationSegment } from '@/types/project'
import type { TimedScene } from '@/lib/timeline'
import { audioFade, audioFadeGain } from '@/lib/audioFade'

export interface SpeechRange { start: number; end: number }
export type NarrationSource = Pick<NarrationSegment, 'start' | 'duration' | 'volume' | 'speed' | 'in_point'> & { asset?: Asset }
export const DUCK_LEVEL = 0.2
const ATTACK = 0.12
const RELEASE = 0.4

export function voiceAssets(timeline: TimedScene[], narration: NarrationSource[]): Asset[] {
  const sources = [...narration.filter(n => (n.volume ?? 1) > 0).map(n => n.asset),
    ...timeline.filter(t => t.scene.metadata?.volume !== 0).map(t => t.videoAsset)]
  return [...new Map(sources.flatMap(a => a ? [[a.id, a] as const] : [])).values()]
}

/** Resolve detection in source seconds against the current timeline on every edit. */
export function duckingRanges(clip: AudioClip, timeline: TimedScene[], narration: NarrationSource[]): SpeechRange[] {
  if (!clip.ducking) return []
  const detected = clip.ducking_speech || {}
  const ranges: SpeechRange[] = []
  const append = (id: string, start: number, duration: number, offset: number, speed: number, muted: SpeechRange[] = []) => {
    for (const speech of detected[id] || []) {
      let parts = [{ start: Math.max(0, (speech.start - offset) / speed), end: Math.min(duration, (speech.end - offset) / speed) }]
      for (const mute of muted) parts = parts.flatMap(p => mute.end <= p.start || mute.start >= p.end ? [p] :
        [{ start: p.start, end: Math.min(p.end, mute.start) }, { start: Math.max(p.start, mute.end), end: p.end }])
      for (const part of parts) if (part.end > part.start) ranges.push({ start: start + part.start, end: start + part.end })
    }
  }
  for (const n of narration) {
    if (!n.asset || (n.volume ?? 1) <= 0 || n.duration <= 0) continue
    if (detected[n.asset.id]?.length) {
      append(n.asset.id, n.start, n.duration, n.in_point || 0, n.speed || 1)
    } else {
      // Use the narration clip bounds until we have speech timestamps.
      ranges.push({ start: n.start, end: n.start + n.duration })
    }
  }
  for (const t of timeline) if (t.videoAsset && t.scene.metadata?.volume !== 0) {
    append(t.videoAsset.id, t.start, t.duration, t.trim, t.rate || 1, t.scene.metadata?.voice_mute_intervals || [])
  }
  const merged: SpeechRange[] = []
  for (const range of ranges.sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1]
    if (last && range.start - last.end <= RELEASE + ATTACK) last.end = Math.max(last.end, range.end)
    else merged.push({ ...range })
  }
  return merged
}

export function musicGain(time: number, clip: AudioClip, speech: SpeechRange[]) {
  let duck = 1
  if (clip.ducking) for (const range of speech) {
    if (time < range.start - ATTACK || time > range.end + RELEASE) continue
    const level = time < range.start
      ? 1 - (1 - DUCK_LEVEL) * (time - range.start + ATTACK) / ATTACK
      : time <= range.end ? DUCK_LEVEL : DUCK_LEVEL + (1 - DUCK_LEVEL) * (time - range.end) / RELEASE
    duck = Math.min(duck, level)
  }
  return Math.max(0, clip.volume ?? 1) * audioFadeGain(time - clip.start, clip.duration, clip.fade_in, clip.fade_out) * duck
}

/** One envelope drives browser playback, WAV/MP4 mixing and CapCut keyframes. */
export function musicAutomation(clip: AudioClip, speech: SpeechRange[]) {
  const end = clip.start + clip.duration
  const fade = audioFade(clip.duration, clip.fade_in, clip.fade_out)
  const times = [clip.start, end, clip.start + fade.fadeIn, end - fade.fadeOut]
  if (clip.ducking) for (const r of speech) {
    if (r.end + RELEASE < clip.start || r.start - ATTACK > end) continue
    times.push(r.start - ATTACK, r.start, r.end, r.end + RELEASE)
  }
  // Fade multiplied by a ramp is curved. Sample those overlaps consistently.
  const sorted = [...new Set(times.filter(t => t >= clip.start && t <= end))].sort((a, b) => a - b)
  const points: number[] = []
  for (let i = 0; i < sorted.length; i++) {
    if (i && clip.ducking && (sorted[i - 1] < clip.start + fade.fadeIn || sorted[i] > end - fade.fadeOut)) {
      for (let t = sorted[i - 1] + 0.025; t < sorted[i]; t += 0.025) points.push(t)
    }
    points.push(sorted[i])
  }
  return points.map(time => ({ time, value: musicGain(time, clip, speech) }))
}

export function scheduleMusicGain(gain: AudioParam, clip: AudioClip, speech: SpeechRange[]) {
  for (const [i, point] of musicAutomation(clip, speech).entries()) {
    if (i === 0) gain.setValueAtTime(point.value, point.time)
    else gain.linearRampToValueAtTime(point.value, point.time)
  }
}
