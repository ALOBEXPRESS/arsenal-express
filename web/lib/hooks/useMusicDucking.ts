'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { Asset, AudioClip, NarrationSegment } from '@/types/project'
import type { TimedScene } from '@/lib/timeline'
import type { Tracks } from './useTracks'
import { voiceAssets } from '@/lib/audio/ducking'
import { loadAssetAudio } from '@/lib/audio/loadAssetAudio'

/** Detect speech locally and persist source timestamps with the music clips. */
export function useMusicDucking(projectId: string, subId: string, timeline: TimedScene[], narration: NarrationSegment[], assets: Asset[], clips: AudioClip[], tracks: Tracks) {
  const [analyzing, setAnalyzing] = useState(false)
  const latest = useRef({ timeline, narration, assets, clips, tracks })
  latest.current = { timeline, narration, assets, clips, tracks }
  const byId = new Map(assets.map(a => [a.id, a]))
  const sources = voiceAssets(timeline, narration.map(n => ({ ...n, asset: byId.get(n.asset_id) })))
  const signature = JSON.stringify([projectId, subId, clips.filter(c => c.ducking).map(c => c.id), sources.map(a => a.id)])

  useEffect(() => {
    const snapshot = latest.current
    const enabled = snapshot.clips.filter(c => c.ducking)
    if (!enabled.length) { setAnalyzing(false); return }
    const known = Object.assign({}, ...enabled.map(c => c.ducking_speech || {})) as NonNullable<AudioClip['ducking_speech']>
    const pending = sources.filter(a => !Object.prototype.hasOwnProperty.call(known, a.id))
    const missingCopies = enabled.some(c => sources.some(a => !Object.prototype.hasOwnProperty.call(c.ducking_speech || {}, a.id)))
    if (!pending.length && !missingCopies) { setAnalyzing(false); return }
    let cancelled = false
    const notice = toast.loading('Audio Ducking — detectando falas…')
    setAnalyzing(true)
    const run = async () => {
      try {
        if (pending.length) {
          const { createSpeechIntervalDetector } = await import('@/lib/sync/speech')
          const detect = await createSpeechIntervalDetector(true)
          const context = new OfflineAudioContext(1, 1, 48000)
          for (const asset of pending) {
            if (cancelled) return
            const buffer = await loadAssetAudio(asset, context)
            if (cancelled) return
            known[asset.id] = buffer ? await detect(buffer) : []
          }
        }
        if (cancelled) return
        await snapshot.tracks.saveAudioDucking(known)
        if (!cancelled) toast.success('Audio Ducking ativado', { id: notice })
      } catch (error) {
        if (!cancelled) toast.error('Não foi possível analisar as falas. Desative e ative Audio Ducking para tentar novamente.', { id: notice, description: error instanceof Error ? error.message : undefined })
      } finally {
        if (!cancelled) setAnalyzing(false)
      }
    }
    void run()
    return () => { cancelled = true; toast.dismiss(notice) }
    // Source positions do not invalidate detection: timestamps stay in source seconds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])
  return analyzing
}
