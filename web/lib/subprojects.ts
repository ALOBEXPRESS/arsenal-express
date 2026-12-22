// Subprojects = independent timelines inside one project (exported as CapCut
// "Linha do tempo 01, 02…" of the same CapCut project).
// - Lanes (narration, overlays, extra audio, adjustments) live in projects.config.subprojects
// - Scenes stay in the scenes table and point to their subproject via metadata.sub
// - Projects saved before subprojects existed read as one subproject with id 'main'
import type { NarrationSegment, ProjectSettings, Scene, Subproject } from '@/types/project'

export const MAIN_SUB = 'main'

export const subName = (index: number) => `Sequência ${index + 1}`

export function emptySub(id: string, index: number): Subproject {
  return { id, name: subName(index), narration_track: [], overlays: [], image_overlays: [], audio_clips: [], adjustments: [] }
}

export function getSubprojects(settings?: Partial<ProjectSettings> | null): Subproject[] {
  const list = settings?.subprojects
  if (list && list.length) {
    return list.map((s, i) => ({
      ...s,
      id: s.id || (i === 0 ? MAIN_SUB : `sub-${i}`),
      name: !s.name || /^Subprojeto\s*\d+$/i.test(s.name) ? subName(i) : s.name,
      narration_track: s.narration_track || [],
      overlays: s.overlays || [],
      image_overlays: s.image_overlays || [],
      audio_clips: s.audio_clips || [],
      adjustments: s.adjustments || [],
    }))
  }
  return [
    {
      id: MAIN_SUB,
      name: subName(0),
      narration_track: settings?.narration_track || [],
      overlays: settings?.overlays || [],
      image_overlays: [],
      audio_clips: settings?.audio_clips || [],
      adjustments: [],
    },
  ]
}

export const sceneSub = (scene: Pick<Scene, 'metadata'>) => (scene.metadata?.sub as string | undefined) || MAIN_SUB

/** Scenes of one subproject, in timeline order */
export function scenesOf(scenes: Scene[], subId: string, knownIds?: Set<string>) {
  return scenes
    .filter((s) => {
      const id = sceneSub(s)
      // scenes pointing to a deleted subproject fall back to the first one
      return id === subId || (!!knownIds && !knownIds.has(id) && subId === [...knownIds][0])
    })
    .sort((a, b) => a.order_index - b.order_index)
}

/**
 * Global order after reordering one subproject: the subproject's scenes take the
 * positions they already occupied in the full list (other subprojects stay put).
 */
export function mergeSubOrder(all: Scene[], reorderedSub: Scene[]) {
  const ids = new Set(reorderedSub.map((s) => s.id))
  const sorted = [...all].sort((a, b) => a.order_index - b.order_index)
  let k = 0
  return sorted.map((s) => (ids.has(s.id) ? reorderedSub[k++] : s))
}

/** Global position to insert a new scene at local index `index` of a subproject */
export function globalInsertIndex(all: Scene[], subScenes: Scene[], index: number) {
  const sorted = [...all].sort((a, b) => a.order_index - b.order_index)
  if (subScenes.length === 0) return sorted.length
  if (index >= subScenes.length) return sorted.findIndex((s) => s.id === subScenes[subScenes.length - 1].id) + 1
  return sorted.findIndex((s) => s.id === subScenes[Math.max(0, index)].id)
}

export const narrationEnd = (track: NarrationSegment[]) => track.reduce((m, s) => Math.max(m, s.start + s.duration), 0)

/** Narration segments laid back-to-back (after removing / appending a file) */
export function relayNarration(track: { asset_id: string; duration: number; volume?: number; speed?: number; in_point?: number }[]): NarrationSegment[] {
  let t = 0
  return track.map((s) => {
    const seg = { ...s, asset_id: s.asset_id, start: Math.round(t * 1000) / 1000, duration: s.duration }
    t += s.duration
    return seg
  })
}

/** Total narration across all subprojects (project cards) */
export function totalNarration(settings?: Partial<ProjectSettings> | null) {
  const subs = getSubprojects(settings)
  return {
    files: subs.reduce((n, s) => n + s.narration_track.length, 0),
    seconds: subs.reduce((n, s) => n + s.narration_track.reduce((a, x) => a + x.duration, 0), 0),
  }
}

/** Include referenced media after duplicating or promoting a sequence as well. */
export function sequenceAssetIds(sub: Subproject, scenes: Pick<Scene, 'video_asset_id' | 'image_asset_id' | 'audio_asset_id'>[]): Set<string> {
  const ids = new Set<string>()
  for (const scene of scenes) {
    for (const id of [scene.video_asset_id, scene.image_asset_id, scene.audio_asset_id]) if (id) ids.add(id)
  }
  for (const clip of [...sub.narration_track, ...sub.overlays, ...sub.image_overlays, ...sub.audio_clips]) {
    if (clip.asset_id) ids.add(clip.asset_id)
  }
  return ids
}

type SequenceLibraryAsset = {
  is_favorite?: boolean
  library_user_id?: string | null
  metadata?: Record<string, any> | null
}

export function isPinnedAudio(asset: SequenceLibraryAsset) {
  return !!asset.library_user_id || asset.metadata?.shared_audio === true
}

export function isSharedSequenceMedia(asset: SequenceLibraryAsset) {
  return !!asset.is_favorite || !!asset.library_user_id ||
    asset.metadata?.shared_audio === true || asset.metadata?.shared_image === true
}

export function assetInSequence(
  asset: SequenceLibraryAsset & { id: string },
  sequenceId?: string,
  referenced?: Set<string>
) {
  return isSharedSequenceMedia(asset) || !sequenceId || !asset.metadata?.sequence_id ||
    asset.metadata.sequence_id === sequenceId || !!referenced?.has(asset.id)
}

/** Split narration starting from the active sequence, without rebuilding other episodes. */
export function assemblySequenceTargets(list: Subproject[], activeId: string, count: number, newId: () => string): Subproject[] {
  const active = list.find(s => s.id === activeId) || list[0]
  return Array.from({ length: count }, (_, i) => i === 0 ? active : {
    ...emptySub(newId(), list.length + i - 1),
    source_settings: active.source_settings,
  })
}
