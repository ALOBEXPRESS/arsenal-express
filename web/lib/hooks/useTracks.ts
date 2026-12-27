import { ZERO_ADJUST } from '@/lib/sync/adjust'
import { syncSceneNarration } from '@/lib/audio/syncSceneNarration'
import type { TimedScene } from '@/lib/timeline'
// Lanes of the active subproject (narration, overlays, extra audio, adjustment layers) +
// subproject management. Stored in projects.config.subprojects (no schema change).
// Edits update the React Query cache at once (preview follows live) and are persisted
// with a debounced atomic jsonb merge.
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import { useProject } from './useProjects'
import { patchProjectConfig, toSceneInput } from './useScenes'
import { emptySub, getSubprojects, relayNarration, MAIN_SUB, sceneSub } from '@/lib/subprojects'
import type { AdjustClip, AudioClip, Asset, OverlayClip, Project, ProjectSettings, Scene, Subproject } from '@/types/project'
import type { SyncSettings } from '@/lib/sync/presets'
import { availableNarrationLane } from '@/lib/audio/narrationLanes'
import { registerEditorSave } from '@/lib/editor/pendingSaves'

const supabase = createClient()

export const newClipId = () => crypto.randomUUID()

export function useTracks(projectId: string, subId: string) {
  const { data: project } = useProject(projectId)
  const queryClient = useQueryClient()
  const pending = useRef<Pick<ProjectSettings, 'subprojects' | 'last_adjustment'> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const writeQueue = useRef<Promise<void>>(Promise.resolve())
  const saveError = useRef<unknown>(null)
  const queuedWrites = useRef(0)

  const subprojects = useMemo(() => getSubprojects(project?.settings), [project])
  const sub = subprojects.find((s) => s.id === subId) || subprojects[0]

  const flush = useCallback(async (strict = false) => {
    clearTimeout(timer.current)
    const patch = pending.current
    pending.current = null
    if (patch) {
      queuedWrites.current++
      writeQueue.current = writeQueue.current.then(async () => {
        try {
          await patchProjectConfig(projectId, patch)
          saveError.current = null
        } catch (e) {
          saveError.current = e
          pending.current = { ...patch, ...pending.current }
          toast.error('Não foi possível salvar a timeline', { description: e instanceof Error ? e.message : undefined })
        }
      }).finally(() => { queuedWrites.current-- })
    }
    await writeQueue.current
    if (strict && saveError.current) throw saveError.current
  }, [projectId, queryClient])
  useEffect(() => registerEditorSave(projectId, flush, () => !!pending.current || queuedWrites.current > 0 || !!saveError.current), [projectId, flush])

  useEffect(
    () => () => {
      clearTimeout(timer.current)
      void flush()
    },
    [flush]
  )

  const read = useCallback(
    () => getSubprojects(queryClient.getQueryData<Project>(['project', projectId])?.settings),
    [projectId, queryClient]
  )

  /** Writes the whole subproject list (cache now, DB debounced) */
  const commitList = useCallback(
    (list: Subproject[], immediate = false, lastAdjustment?: ProjectSettings['last_adjustment']) => {
      const patch = { ...pending.current, subprojects: list, ...(lastAdjustment ? { last_adjustment: lastAdjustment } : {}) }
      queryClient.setQueryData<Project>(['project', projectId], (old) =>
        old ? { ...old, settings: { ...old.settings, ...patch } } : old
      )
      pending.current = patch
      clearTimeout(timer.current)
      if (immediate) void flush()
      else timer.current = setTimeout(() => void flush(), 450)
    },
    [projectId, queryClient, flush]
  )

  /** Patch of the active subproject */
  const commit = useCallback(
    (fn: (s: Subproject) => Partial<Subproject>, lastAdjustment?: ProjectSettings['last_adjustment']) => {
      const list = read()
      const id = list.some((s) => s.id === subId) ? subId : list[0].id
      commitList(list.map((s) => (s.id === id ? { ...s, ...fn(s) } : s)), false, lastAdjustment)
    },
    [read, commitList, subId]
  )

  /** Add requested bars without replacing scenes or existing timeline layers. */
  const applyAssemblyBars = useCallback(async (settings: SyncSettings, assets: Asset[], duration: number) => {
    await flush(true)
    if (!settings.overlay_bars.enabled) return
    const favoriteId = settings.overlay_bars.favorite_asset_id
    const favorite = favoriteId ? assets.find(a => a.id === favoriteId && a.type === 'asset' && a.is_favorite && a.kind !== 'audio') : undefined
    if (favoriteId && !favorite) throw new Error('O asset selecionado não foi encontrado na biblioteca.')
    if (!favorite) throw new Error('Selecione um asset favorito para adicionar as barras sem remontar.')
    const list = read()
    const id = list.some(s => s.id === subId) ? subId : list[0].id
    const target = list.find(s => s.id === id)!
    const positions: ('top' | 'bottom')[] = settings.overlay_bars.position === 'both' ? ['top', 'bottom'] : [settings.overlay_bars.position]
    const config = queryClient.getQueryData<Project>(['project', projectId])?.settings
    const oldFavorite = config?.sync?.overlay_bars?.favorite_asset_id
    const isAssemblyBar = (o: OverlayClip) => !!o.assembly_bar || (!!oldFavorite && o.asset_id === oldFavorite && o.start === 0 && o.x === 0 && Math.abs(o.y) === 1.2 && o.volume === 0)
    const canvasHeight = config?.output_format === '16:9' || config?.output_format === '1:1' ? 1080 : 1920
    const barHeight = settings.overlay_bars.height_override ? settings.overlay_bars.height_override / canvasHeight : 0.08
    const added: OverlayClip[] = positions.map(position => ({
      id: crypto.randomUUID(), assembly_bar: position,
      assembly_bar_height: barHeight,
      asset_id: favorite.id,
      kind: /\.(mp4|mov|webm|gif)$/i.test(favorite.filename) ? 'video' : 'image',
      start: 0, duration, scale: 1, x: 0,
      y: position === 'top' ? 1 - barHeight : -1 + barHeight,
      opacity: 1, speed: 1, volume: 0,
    }))
    const next = list.map(s => s.id === id ? { ...s, overlays: [...s.overlays.filter(o => !isAssemblyBar(o)), ...added] } : s)
    commitList(next)
    await flush(true)
  }, [flush, read, subId, projectId, queryClient, commitList])

  const updateOverlay = useCallback((id: string, patch: Partial<OverlayClip>, image: boolean) => {
    const sub = read().find(s => s.id === subId)
    const current = (image ? sub?.image_overlays : sub?.overlays)?.find(o => o.id === id)
    const keys: (keyof OverlayClip)[] = ['crop_position_y', 'assembly_bar_custom_height', 'x', 'y', 'scale', 'opacity', 'brightness', 'contrast', 'saturation', 'blend_mode', 'animation_loop', 'animation_in', 'animation_out', 'animation_duration']
    if (current) {
      const before: Partial<OverlayClip> = {}, after: Partial<OverlayClip> = {}
      for (const key of keys) if (Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== current[key]) { Object.assign(before, { [key]: current[key] }); Object.assign(after, { [key]: patch[key] }) }
      if (Object.keys(after).length) window.dispatchEvent(new CustomEvent('overlay-crop-edit', { detail: { projectId, subId, id, before, after } }))
    }
    commit(s => {
      const overlays = image ? s.image_overlays : s.overlays
      const selected = overlays.find(overlay => overlay.id === id)
      if (!selected) return {}

      const pairedBar = selected.assembly_bar && patch.hidden !== undefined
        ? overlays.find(overlay =>
            overlay.id !== id &&
            overlay.assembly_bar &&
            overlay.assembly_bar !== selected.assembly_bar &&
            overlay.asset_id === selected.asset_id &&
            Math.abs(overlay.start - selected.start) < 0.001 &&
            Math.abs(overlay.duration - selected.duration) < 0.001)
        : undefined

      const updated = overlays.map(overlay => {
        if (overlay.id === id) return { ...overlay, ...patch }
        if (overlay.id === pairedBar?.id) return { ...overlay, hidden: patch.hidden }
        return overlay
      })
      return image ? { image_overlays: updated } : { overlays: updated }
    })
  }, [read, subId, projectId, commit])

  const api = useMemo(
    () => ({
      updateOverlay: (id: string, patch: Partial<OverlayClip>) => updateOverlay(id, patch, false),
      restoreCrop: (id: string, patch: Partial<OverlayClip>) => commit((s) => ({ overlays: s.overlays.map(o => o.id === id ? { ...o, ...patch } : o), image_overlays: s.image_overlays.map(o => o.id === id ? { ...o, ...patch } : o) })),
      splitOverlays: (ids: string[], time: number) => commit(s => ({ overlays: s.overlays.flatMap(o => {
        if (!ids.includes(o.id) || time <= o.start + 0.05 || time >= o.start + o.duration - 0.05) return [o]
        const elapsed = time - o.start
        return [{ ...o, duration: elapsed }, { ...o, id: crypto.randomUUID(), start: time, duration: o.duration - elapsed, ...(o.kind === 'video' ? { in_point: (o.in_point || 0) + elapsed * (o.speed || 1) } : {}) }]
      }) })),
      addOverlay: (clip: OverlayClip) => commit((s) => ({ overlays: [...s.overlays, clip] })),
      removeOverlay: (id: string) => commit((s) => ({ overlays: s.overlays.filter((o) => o.id !== id) })),
      updateImageOverlay: (id: string, patch: Partial<OverlayClip>) => updateOverlay(id, patch, true),
      addImageOverlay: (clip: OverlayClip) => commit((s) => ({ image_overlays: [...s.image_overlays, clip] })),
      removeImageOverlay: (id: string) => commit((s) => ({ image_overlays: s.image_overlays.filter((o) => o.id !== id) })),
      replaceAudioParts: (ids: string[], clips: AudioClip[]) => commit(s => ({ audio_clips: [...s.audio_clips.filter(c => !ids.includes(c.id)), ...clips].sort((a, b) => a.start - b.start) })),
      replaceMusic: (clips: AudioClip[]) => commit(s => ({
        audio_clips: [...s.audio_clips.filter(clip => clip.asset_id.startsWith('sfx:')), ...clips]
          .sort((a, b) => a.start - b.start),
      })),
      updateAudio: (id: string, patch: Partial<AudioClip>) =>
        commit((s) => ({ audio_clips: s.audio_clips.map((a) => (a.id === id ? { ...a, ...patch } : a)) })),
      moveAudioToNarration: (id: string, start: number) => {
        let index: number | undefined
        commit(s => {
          const clip = s.audio_clips.find(item => item.id === id)
          if (!clip || clip.asset_id.startsWith('sfx:')) return {}
          const { asset_id, duration, speed, volume, in_point, muted } = clip
          index = s.narration_track.length
          const lane = availableNarrationLane(s.narration_track, start, duration)
          return {
            audio_clips: s.audio_clips.filter(item => item.id !== id),
            narration_track: [...s.narration_track, { asset_id, start, duration, speed, volume, in_point, muted, lane }],
          }
        })
        return index
      },
      moveNarrationToAudio: (index: number, start: number) => {
        let id: string | undefined
        commit(s => {
          const segment = s.narration_track[index]
          if (!segment) return {}
          id = newClipId()
          const { asset_id, duration, in_point, muted } = segment
          return {
            narration_track: s.narration_track.filter((_, position) => position !== index),
            audio_clips: [...s.audio_clips, {
              id, asset_id, start, duration, in_point, muted,
              speed: segment.speed ?? 1, volume: segment.volume ?? 1,
            }],
          }
        })
        return id
      },
      addAudio: (clip: AudioClip) => commit((s) => ({ audio_clips: [...s.audio_clips, clip] })),
      removeAudio: (id: string) => commit((s) => ({ audio_clips: s.audio_clips.filter((a) => a.id !== id) })),
      updateAdjust: (id: string, patch: Partial<AdjustClip>) => {
        const list = read()
        const active = list.find(sequence => sequence.id === subId) ?? list[0]
        const current = active?.adjustments.find(clip => clip.id === id)
        if (!current) return
        const updated = { ...current, ...patch }
        const { id: _id, start: _start, duration: _duration, ...appearance } = updated
        const changesAppearance = Object.keys(patch).some(key => key !== 'start' && key !== 'duration' && key !== 'id')
        commit(s => ({ adjustments: s.adjustments.map(clip => clip.id === id ? updated : clip) }),
          changesAppearance ? appearance : undefined)
      },
      addAdjust: (bounds: Pick<AdjustClip, 'id' | 'start' | 'duration'>) => {
        const settings = queryClient.getQueryData<Project>(['project', projectId])?.settings
        const previous = read().flatMap(sequence => sequence.adjustments).at(-1)
        const appearance = settings?.last_adjustment ?? previous
        commit(s => ({ adjustments: [...s.adjustments, { ...ZERO_ADJUST, look: null, ...appearance, ...bounds }] }))
      },
      removeAdjust: (id: string) => commit((s) => ({ adjustments: s.adjustments.filter((a) => a.id !== id) })),
      /** Appends a narration file at the end of the subproject's narration */
      replaceNarration: (track: Subproject['narration_track']) => commit(() => ({ narration_track: track })),
      updateNarration: (index: number, patch: Partial<Subproject['narration_track'][number]>) => commit(s => ({ narration_track: s.narration_track.map((n,i) => i===index ? {...n,...patch} : n) })),
      setNarration: (assets: Asset[]) => commit((s) => ({ narration_track: relayNarration(assets.map(asset => ({ asset_id: asset.id, duration: asset.duration || 0 }))) })),
      appendNarration: (asset: Asset) =>
        commit((s) => ({
          narration_track: [...s.narration_track, { asset_id: asset.id, start: s.narration_track.reduce((end,n)=>Math.max(end,n.start+n.duration),0), duration: asset.duration || 0 }],
        })),
      /** Removes narration file #index (the next ones move back to close the gap) */
      removeNarration: (index: number) =>
        commit((s) => {
          const remaining = s.narration_track.filter((_, i) => i !== index)
          return { narration_track: s.narration_track.some(n => n.scene_id) ? remaining : relayNarration(remaining) }
        }),
    }),
    [commit, updateOverlay, read, subId, queryClient, projectId]
  )

  // ---- Subproject management ------------------------------------------------------
  const addSubproject = useCallback(() => {
    const list = read()
    const sub = emptySub(newClipId(), list.length)
    commitList([...list, sub], true)
    return sub
  }, [read, commitList])

  const duplicateSubproject = useCallback(async (sourceId: string) => {
    await flush(true)
    const list = read(), source = list.find(s => s.id === sourceId)
    if (!source) throw new Error('Sequência não encontrada')
    const { data: all, error } = await supabase.from('scenes').select('*').eq('project_id', projectId).order('order_index')
    if (error) throw error
    const id = newClipId()
    const copy = structuredClone(source)
    copy.id = id
    let number = list.length + 1
    while (list.some(s => s.name === `Sequência ${number}`)) number++
    copy.name = `Sequência ${number}`
    for (const clips of [copy.overlays, copy.image_overlays, copy.audio_clips, copy.adjustments]) for (const clip of clips) clip.id = newClipId()
    const start = (all || []).reduce((m, s) => Math.max(m, s.order_index), -1) + 1
    const originals = (all || []).filter(s => sceneSub(s) === sourceId)
    const rows = originals.map((s, i) => ({ ...toSceneInput(s), id: newClipId(), project_id: projectId, order_index: start + i, metadata: { ...(s.metadata || {}), sub: id } }))
    if (rows.length) { const { error } = await supabase.from('scenes').insert(rows); if (error) throw error }
    try { await patchProjectConfig(projectId, { subprojects: [...list, copy] }) }
    catch (error) { if (rows.length) await supabase.from('scenes').delete().eq('project_id', projectId).in('id', rows.map(r => r.id)); throw error }
    queryClient.setQueryData<Project>(['project', projectId], old => old ? { ...old, settings: { ...old.settings, subprojects: [...list, copy] } } : old)
    await queryClient.invalidateQueries({ queryKey: ['scenes', projectId] })
    return copy
  }, [flush, read, projectId, queryClient])

  const renameSubproject = useCallback(
    (id: string, name: string) => commitList(read().map((s) => (s.id === id ? { ...s, name: name.trim() || s.name } : s)), true),
    [read, commitList]
  )

  /** Deletes the subproject and its scenes */
  const removeSubproject = useCallback(
    async (id: string) => {
      const list = read()
      if (list.length <= 1) return
      const scenes = queryClient.getQueryData<Scene[]>(['scenes', projectId]) || []
      const ids = scenes.filter((s) => sceneSub(s) === id).map((s) => s.id)
      if (ids.length) {
        const { error } = await supabase.from('scenes').delete().in('id', ids)
        if (error) throw error
      }
      let next = list.filter((s) => s.id !== id)
      // the first subproject keeps id 'main' so old scenes without metadata.sub stay attached
      if (id === MAIN_SUB && next.length) {
        const promoted = next[0].id
        const moved = scenes.filter((s) => sceneSub(s) === promoted)
        await Promise.all(
          moved.map((s) => supabase.from('scenes').update({ metadata: { ...(s.metadata || {}), sub: MAIN_SUB } }).eq('id', s.id))
        )
        next = [{ ...next[0], id: MAIN_SUB }, ...next.slice(1)]
      }
      commitList(next, true)
      queryClient.invalidateQueries({ queryKey: ['scenes', projectId] })
      return next
    },
    [read, commitList, queryClient, projectId]
  )

  async function saveSequenceEdit(edit: (sequence: Subproject) => Partial<Subproject>) {
      await flush(true)
      const list=read(), next=list.map(s=>s.id===subId?{...s,...edit(s)}:s)
      if(!list.some(s=>s.id===subId))throw new Error('Sequência não encontrada.')
      commitList(next)
      await flush(true)
  }

  const syncNarration = useCallback((timeline: TimedScene[], assets: Asset[]) => {
    const current = read().find(s => s.id === subId)
    if (!current) return
    const next = syncSceneNarration(current.narration_track, timeline, assets)
    if (next.some((segment, index) => segment !== current.narration_track[index])) {
      commit(() => ({ narration_track: next }))
    }
  }, [read, commit, subId])

  return {
    syncNarration,
    flush,
    saveAudioDucking: (speech: NonNullable<AudioClip['ducking_speech']>) => saveSequenceEdit(s => ({
      audio_clips: s.audio_clips.map(c => c.ducking ? { ...c, ducking_speech: { ...c.ducking_speech, ...speech } } : c),
    })),
    addExtractedNarration: async (assetId: string, sceneId: string, start: number, duration: number) => {
      let lane = 0
      let index = 0
      await saveSequenceEdit(s => {
        lane = availableNarrationLane(s.narration_track, start, duration)
        index = s.narration_track.length
        return { narration_track: [...s.narration_track, { asset_id: assetId, scene_id: sceneId, start, duration, lane, volume: 1, speed: 1 }] }
      })
      return { lane, index }
    },
    createVideoSequence: async (name: string) => {
      await flush(true)
      const list = read()
      const sequence = { ...emptySub(newClipId(), list.length), source_settings: sub.source_settings, name: name.replace(/\.[^.]+$/, '') }
      list.push(sequence)
      commitList(list)
      await flush(true)
      return sequence.id
    },
    prepareArchive: async (name: string, index: number) => {
      await flush(true)
      const list = read()
      const activeIndex = Math.max(0, list.findIndex(s => s.id === subId))
      const targetIndex = activeIndex + index
      while (list.length <= targetIndex) {
        list.push({ ...emptySub(newClipId(), list.length), source_settings: sub.source_settings })
      }
      const target = list[targetIndex]
      target.name = name.replace(/\.(zip|rar)$/i, '')
      commitList(list)
      await flush(true)
      return target.id
    },
    saveAutomaticCaptions: (clips: OverlayClip[]) => saveSequenceEdit(s => ({ overlays: [...s.overlays.filter(o => !o.auto_caption), ...clips] })),
    saveGeneratedNarration: (clips: Subproject['narration_track']) => saveSequenceEdit(s => {
      const narration = [...s.narration_track]
      for (const clip of clips) {
        const lane = availableNarrationLane(narration, clip.start, clip.duration)
        narration.push({ ...clip, lane })
      }
      return { narration_track: narration }
    }),
    applyAssemblyBars,
    subprojects,
    sub,
    overlays: sub.overlays,
    imageOverlays: sub.image_overlays,
    audioClips: sub.audio_clips,
    adjustments: sub.adjustments,
    narrationTrack: sub.narration_track,
    ...api,
    addSubproject,
    renameSubproject,
    duplicateSubproject,
    removeSubproject,
  }
}

export type Tracks = ReturnType<typeof useTracks>
