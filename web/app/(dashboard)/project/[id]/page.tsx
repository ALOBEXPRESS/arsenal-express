'use client'
import { useQueryClient } from '@tanstack/react-query'

import { markArrival } from '@/lib/editor/arrivalMotion'
import { use, useState, useEffect, useMemo, useCallback, useRef } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, KeyRound, FolderDown, ChevronLeft, ChevronRight, ChevronDown, ChevronUp } from 'lucide-react'
import { toast } from 'sonner'
import { NewProjectModal } from "@/components/projects/NewProjectModal"
import { createClient } from "@/lib/supabase/client"
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuCheckboxItem, DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent, DropdownMenuPortal } from "@/components/ui/dropdown-menu"
import { useProjects, useProject, useSetOutputFormat } from '@/lib/hooks/useProjects'
import {
  useScenes,
  patchProjectConfig,
  useAutoAssemble,
  useSaveSyncSettings,
  useApplyEffects,
  usePatchScene,
  nextOrderIndex,
  type AutoAssembleMode,
} from '@/lib/hooks/useScenes'
import { useAssets } from '@/lib/hooks/useAssets'
import { useNarrationSpeechMute } from '@/lib/hooks/useNarrationSpeechMute'
import { useTracks } from '@/lib/hooks/useTracks'
import { useProjectStore } from '@/lib/stores/projectStore'
import { useSelection } from '@/lib/stores/selection'
import { usePlayhead } from '@/lib/stores/playhead'
import { Button } from '@/components/ui/button'
import { confirmDialog } from '@/components/ui/confirm'
import { AssetLibrary } from '@/components/assets/AssetLibrary'
import { SoundEffectsLibrary } from '@/components/sfx/SoundEffectsLibrary'
import { Timeline } from '@/components/timeline/Timeline'
import { SceneEditor } from '@/components/timeline/SceneEditor'
import { VideoPreview } from '@/components/preview/VideoPreview'
import { Inspector } from '@/components/editor/Inspector'
import { AssemblySheet } from '@/components/sync/AssemblySheet'
import { ExportMenu } from '@/components/project/ExportMenu'
import { LogoMark } from '@/components/brand/Logo'
import { buildTimeline, formatTime, sortByModificationDate } from '@/lib/timeline'
import { withDefaults, type SyncSettings } from '@/lib/sync/presets'
import type { Asset, Scene, Subproject } from '@/types/project'
import { sequenceAssetIds, MAIN_SUB, scenesOf } from '@/lib/subprojects'
import type { TimelineInput } from '@/lib/capcut/draft'
import { cn } from '@/lib/utils'
import { restoreSequenceTabs } from '@/lib/sequenceTabs'
import { flushEditorSaves, hasPendingEditorSaves } from '@/lib/editor/pendingSaves'

interface ProjectPageProps {
  params: Promise<{ id: string }>
}

const ORDER_LABEL: Record<SyncSettings['order']['by'], string> = {
  modified: 'pela data de modificação',
  upload: 'pela ordem de envio',
  name: 'pelo nome do arquivo',
}

export default function ProjectPage({ params }: ProjectPageProps) {
  const { id } = use(params)
  const router = useRouter()
  const { data: projects = [] } = useProjects()
  const [newProject, setNewProject] = useState(false)
  const [dynamicImport, setDynamicImport] = useState(true)
  const [showUpload, setShowUpload] = useState<Asset['type'] | null>(null)
  useEffect(() => { setDynamicImport(localStorage.getItem('editor.dynamicImport') !== 'off') }, [])
  async function afterSave(action: () => void | Promise<void>) {
    const needsSave = hasPendingEditorSaves(id)
    if (needsSave) setSavingNavigation(true)
    try {
      if (needsSave) await flushEditorSaves(id)
      await action()
    } catch {
      toast.error('Não foi possível concluir a ação. Tente novamente.')
    } finally {
      if (needsSave) setSavingNavigation(false)
    }
  }
  const [assemblyEntry, setAssemblyEntry] = useState<{projectId:string; subId:string; restore:(redo:boolean)=>Promise<void>} | null>(null)
  const [openSequenceIds, setOpenSequenceIds] = useState<string[]>([])
  const [tabsProject, setTabsProject] = useState<string | null>(null)
  const [closingEditor, setClosingEditor] = useState(false)
  const [savingNavigation, setSavingNavigation] = useState(false)
  const { data: project, isLoading, error } = useProject(id)
  const { data: scenes, isLoading: scenesLoading } = useScenes(id)
  const { data: assets, isLoading: loadingAssets, refetch: refetchAssets } = useAssets(id)
  const [activeSub, setActiveSubState] = useState<string>(MAIN_SUB)
  useEffect(() => {
    const saved = new URLSearchParams(window.location.search).get('sequence') || localStorage.getItem(`syncexpress.sub.${id}`)
    const activeId = saved || MAIN_SUB
    setActiveSubState(activeId)
    let tabs: string | null = null
    try { tabs = sessionStorage.getItem(`syncexpress.tabs.${id}`) } catch {}
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    setOpenSequenceIds(restoreSequenceTabs(tabs, activeId, navigation?.type === 'reload' || new URLSearchParams(window.location.search).has('resume')))
    setTabsProject(id)
    setClosingEditor(false)
  }, [id])
  useEffect(() => {
    if (tabsProject !== id) return
    try {
      sessionStorage.setItem(`syncexpress.tabs.${id}`, JSON.stringify({ activeId: activeSub, ids: openSequenceIds }))
    } catch {}
  }, [id, tabsProject, activeSub, openSequenceIds])
  const setOutputFormat = useSetOutputFormat()
  const tracks = useTracks(id, activeSub)
  useEffect(()=>{
    if(project?.settings?.archived_into)window.location.replace(`/project/${project.settings.archived_into}?sequence=${encodeURIComponent(project.settings.archived_sequence||'main')}`)
    else if(project?.settings?.sequence_creation_required)window.location.replace(`/project/${id}/sequences`)
  },[project,id])
  const subId = tracks.sub.id // falls back to the first subproject if the saved one is gone
  const setActiveSub = useCallback(
    (sid: string) => {
      setActiveSubState(sid)
      setOpenSequenceIds(ids => ids.includes(sid) ? ids : [...ids, sid])
      const url = new URL(window.location.href)
      url.searchParams.set('sequence', sid)
      window.history.replaceState(null, '', url)
      localStorage.setItem(`syncexpress.sub.${id}`, sid)
    },
    [id]
  )
  const { setCurrentProject, setScenes, setAssets } = useProjectStore()
  const { selection, select } = useSelection()
  const autoAssemble = useAutoAssemble()
  const saveSettings = useSaveSyncSettings()
  const applyEffects = useApplyEffects()
  const patchScene = usePatchScene(id)

  const [showSceneEditor, setShowSceneEditor] = useState(false)
  const [showExport, setShowExport] = useState(false)
  const [showAssembly, setShowAssembly] = useState(false)
  const [sidebarTab, setSidebarTab] = useState<'assets' | 'sfx'>('assets')
  const [previewMedia, setPreviewMedia] = useState<Asset | null>(null)
  const [monitorTab, setMonitorTab] = useState<'sequence' | 'media'>('sequence')
  const [monitorRight,setMonitorRight] = useState(false)
  const queryClient = useQueryClient()
  const [savingMonitorSide, setSavingMonitorSide] = useState(false)
  useEffect(() => {
    if (project) setMonitorRight(project.settings?.monitor_side === 'right')
  }, [id, project?.id, project?.settings?.monitor_side])
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [timelineHeight, setTimelineHeight] = useState(300)
  const [inspectorHeight, setInspectorHeight] = useState(400) // Initial height in pixels
  const [isResizing, setIsResizing] = useState(false)
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false) // New state for Inspector collapse
  const sidebarRef = useRef<HTMLElement>(null)
  const timelineRef = useRef<HTMLDivElement>(null)
  const inspectorRef = useRef<HTMLDivElement>(null)

  const [editingScene, setEditingScene] = useState<Scene | null>(null)
  const [status, setStatus] = useState<string>()

  // Handle inspector resize - MUST be before any conditional returns (Rules of Hooks)
  const handleResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    setIsResizing(true)
    
    const startY = e.clientY
    const startHeight = inspectorHeight
    
    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaY = moveEvent.clientY - startY
      const newHeight = Math.max(200, Math.min(800, startHeight + deltaY))
      setInspectorHeight(newHeight)
    }
    
    const handleMouseUp = () => {
      setIsResizing(false)
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    
    document.body.style.cursor = 'ns-resize'
    document.body.style.userSelect = 'none'
    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
  }, [inspectorHeight])

  const knownSubs = useMemo(() => new Set(tracks.subprojects.map((s) => s.id)), [tracks.subprojects])
  const subScenes = useMemo(() => scenesOf(scenes || [], subId, knownSubs), [scenes, subId, knownSubs])
  const timeline = useMemo(() => buildTimeline(subScenes, assets || []), [subScenes, assets])
  const syncNarration = tracks.syncNarration
  useEffect(() => {
    if (scenes && assets) syncNarration(timeline, assets)
  }, [timeline, assets, scenes, syncNarration])
  const narrationTrack = tracks.narrationTrack
  const narrationIndex = selection?.kind === 'narration' ? Number(selection.id) : -1
  const selectedNarration = narrationTrack[narrationIndex]
  const selectedAudio = selection?.kind === 'audio' ? tracks.audioClips.find(clip => clip.id === selection.id) : undefined
  const selectedAudioControl = selectedNarration ? {
    muted: Boolean(selectedNarration.muted),
    toggle: () => tracks.updateNarration(narrationIndex, { muted: !selectedNarration.muted }),
  } : selectedAudio ? {
    muted: Boolean(selectedAudio.muted),
    toggle: () => tracks.updateAudio(selectedAudio.id, { muted: !selectedAudio.muted }),
  } : undefined
  useNarrationSpeechMute(id, subId, timeline, narrationTrack)
  const syncSettings = useMemo(() => withDefaults(tracks.sub.source_settings?.sync ?? project?.settings?.sync), [project, tracks.sub])
  const assetById = useMemo(() => new Map((assets || []).map((a) => [a.id, a])), [assets])
  const audioCount = useMemo(() => (assets || []).filter((a) => a.type === 'audio').length, [assets])

  // Get current playhead position
  const activeSceneIndex = usePlayhead((s) => s.time)

  // every subproject resolved for the CapCut export (one CapCut timeline each)
  const exportTimelines = useMemo<(TimelineInput & { id: string })[]>(() => {
    // Resolve asset references (normal assets or sfx: pseudo-references)
    const resolveAsset = (assetId: string): Asset | null => {
      // Check if it's a sound effect reference (sfx:effect-id)
      if (assetId.startsWith('sfx:')) {
        const effectId = assetId.substring(4) // remove "sfx:" prefix
        // Create pseudo-asset for SFX
        // Note: The actual path will be determined from manifest when rendering
        // For now, we just mark it as an SFX with the effect ID
        return {
          id: assetId,
          project_id: id,
          type: 'audio',
          kind: 'audio',
          filename: effectId,
          storage_path: assetId, // Keep the sfx:id reference
          url: assetId, // Will be resolved to actual path at render time
          duration: null,
          duration_seconds: null,
          file_size_bytes: null,
          metadata: { isSFX: true, effectId },
          created_at: new Date().toISOString(),
        } as Asset
      }
      // Normal asset lookup
      return assetById.get(assetId) || null
    }

    const resolve = <T extends { asset_id: string }>(list: T[]) =>
      list.flatMap((clip) => {
        const asset = resolveAsset(clip.asset_id)
        return asset ? [{ clip, asset }] : []
      })
    return tracks.subprojects.map((sp: Subproject) => ({
      id: sp.id,
      name: sp.name,
      timeline: buildTimeline(scenesOf(scenes || [], sp.id, knownSubs), assets || []),
      narration: sp.narration_track.filter(segment => !segment.muted)
        .map((seg) => ({ ...seg, asset: assetById.get(seg.asset_id)! }))
        .filter((n) => n.asset),
      overlays: resolve([...sp.overlays, ...sp.image_overlays].filter(overlay => !overlay.hidden)),
      textOverlays: sp.overlays.filter(o => o.kind === 'text' && !o.hidden),
      audioClips: resolve(sp.audio_clips.filter(clip => !clip.muted)),
      adjustments: sp.adjustments,
    }))
  }, [tracks.subprojects, scenes, assets, assetById, knownSubs])
  const thumbs = useMemo<[string | undefined, string | undefined]>(() => {
    const t = timeline.map((i) => i.videoAsset?.metadata?.thumbnail as string | undefined).filter(Boolean)
    const v = (assets || []).filter((a) => a.type === 'video').map((a) => a.metadata?.thumbnail as string | undefined)
    return [t[0] || v[0], t[1] || v[1]]
  }, [timeline, assets])

  useEffect(() => {
    if (project) setCurrentProject(project)
  }, [project, setCurrentProject])
  useEffect(() => {
    if (scenes) setScenes(scenes)
  }, [scenes, setScenes])
  useEffect(() => {
    if (assets) setAssets(assets)
  }, [assets, setAssets])
  // a new project / subproject starts with nothing selected
  useEffect(() => () => select(null), [id, subId, select])

  const seek = usePlayhead((s) => s.requestSeek)

  const applyExisting = async (s: SyncSettings) => {
    if (!subScenes.length) {
      toast.error('Não há cenas neste subprojeto para receber os efeitos.')
      return
    }
    try {
      await tracks.applyAssemblyBars(s, assets || [], timeline.reduce((end, item) => Math.max(end, item.start + item.duration), 0))
      await applyEffects.mutateAsync({ projectId: id, scenes: subScenes, settings: s })
      await saveSettings.mutateAsync({ projectId: id, subId, settings: s })
      toast.success('Opções aplicadas às cenas existentes', { description: 'Barras, animações e transições ativadas foram aplicadas. Cortes e outras camadas foram preservados; ordem, ritmo, velocidade e SFX não foram refeitos.' })
      setShowAssembly(false)
    } catch (e) {
      toast.error('Falha ao aplicar opções', { description: e instanceof Error ? e.message : undefined })
    }
  }

  const runAssemble = async (mode: AutoAssembleMode, settings: SyncSettings = syncSettings) => {
    const s = withDefaults(settings)
    if (!s.media.with_images && !s.media.with_videos) {
      if (mode !== 'scenes_with_audio') { await applyExisting(s); return }
      const narration = sortByModificationDate((assets || []).filter(a => a.type === 'audio' && a.is_narration))
      if (!narration.length) { toast.error('Marque um áudio como narração na biblioteca.'); return }
      if (!timeline.length || narration.some(a => !a.duration || !a.url)) { toast.error('Confira as cenas e os arquivos de narração.'); return }
      const loading = toast.loading('Preparando narração para as cenas existentes...')
      try {
        const totalVideo = timeline.reduce((end, item) => Math.max(end, item.start + item.duration), 0)
        const totalAudio = narration.reduce((sum, a) => sum + (a.duration || 0), 0)
        if (s.replace_voice && Math.abs(totalVideo - totalAudio) > 0.25) throw new Error(`A narração (${totalAudio.toFixed(2)}s) difere das cenas (${totalVideo.toFixed(2)}s). Confira o alinhamento antes de continuar.`)
        let intervals: { start: number; end: number }[] = []
        if (s.replace_voice) {
          const { detectSpeechIntervals } = await import('@/lib/sync/speech')
          const { decodeAudio } = await import('@/lib/sync/rhythm')
          let offset = 0
          for (const asset of narration) {
            const response = await fetch(asset.url!)
            if (!response.ok) throw new Error(`Não foi possível carregar ${asset.filename}`)
            const found = await detectSpeechIntervals(await decodeAudio(await response.blob()))
            intervals.push(...found.map(v => ({ start: v.start + offset, end: v.end + offset })))
            offset += asset.duration || 0
          }
          if (!intervals.length) throw new Error('Nenhuma fala detectada. Nenhuma alteração foi aplicada.')
        }
        for (const item of timeline) {
          const metadata: Record<string, unknown> = { ...(item.scene.metadata || {}), volume: 0 }
          delete metadata.voice_mute_intervals
          patchScene(item.scene.id, { metadata })
        }
        await patchScene.flush(true)
        tracks.setNarration(narration)
        await tracks.flush()
        await saveSettings.mutateAsync({ projectId: id, subId, settings: s })
        toast.success('Narração adicionada às cenas existentes', { id: loading, description: 'Os cortes foram preservados. Confira o sincronismo no visor.' })
        setShowAssembly(false)
      } catch (e) { toast.error('Falha ao juntar com áudio', { id: loading, description: e instanceof Error ? e.message : undefined }) }
      return
    }
    const perAudio = mode === 'scenes_with_audio' && s.narration.split === 'per_audio' && audioCount > 1
    const affected = perAudio ? (scenes || []).length : subScenes.length
    if (affected > 0) {
      const ok = await confirmDialog({
        title: perAudio ? 'Remontar os subprojetos?' : `Substituir as cenas de ${tracks.sub.name}?`,
        description: perAudio
          ? `Cada narração vira um subprojeto e as ${affected} cenas atuais são remontadas. Sobreposições, áudios extras e ajustes continuam onde estão.`
          : `As ${affected} cenas deste subprojeto são remontadas do zero. Os outros subprojetos não mudam.`,
        confirmLabel: 'Remontar',
      })
      if (!ok) return
    }
    window.dispatchEvent(new Event('arsenal:assembly-start'))
    const loading = toast.loading('Montando a timeline…')
    try {
      await flushEditorSaves(id)
      const r = await autoAssemble.mutateAsync({ projectId: id, mode, settings, subId, onStatus: setStatus })
      setAssemblyEntry({projectId:id, subId:r.subs.length > 1 ? r.subs[0].id : subId, restore:r.restore})
      const durs = r.subs.flatMap((x) => x.durations)
      const lines: string[] = []
      if (r.subs.length > 1) {
        for (const x of r.subs) {
          lines.push(
            `${x.name}: ${x.scenes} cenas · narração ${formatTime(x.narration)}${x.uncovered > 0.5 ? ` · ${formatTime(x.uncovered)} sem cenas` : ''}`
          )
        }
      } else if (mode === 'scenes_with_audio' && durs.length) {
        const x = r.subs[0]
        lines.push(
          r.variableRhythm && x.uncovered < 0.5
            ? `Ritmo variável: ${r.pausesFound} pausas detectadas · cenas de ${Math.min(...durs).toFixed(1)}s a ${Math.max(...durs).toFixed(1)}s.`
            : `Narração ${formatTime(x.narration)} · ${x.scenes} cenas.`
        )
      }
      const uncovered = r.subs.filter((x) => x.uncovered > 0.5)
      if (uncovered.length) lines.push('A narração continua na timeline onde ainda não tem cena — arraste os clipes dela pra faixa Mídia.')
      if (s.animation.enabled) lines.push(`Animações: ${s.animation.mode === 'fixo' ? '1 fixa' : `${s.animation.selected.length} em rodízio`} · fluxo ${s.animation.flow}:3.`)
      if (r.heldFrameScenes > 0) lines.push(`${r.heldFrameScenes} cena(s) com clipe mais curto que a fala — adicione mais clipes pra evitar frame congelado.`)
      if (r.skippedDuplicateAudios.length) lines.push(`Áudios idênticos ignorados: ${r.skippedDuplicateAudios.join(', ')}`)
      const title = `${r.totalScenes} cenas organizadas ${ORDER_LABEL[s.order.by]}${s.order.reverse ? ' (invertida)' : ''}${
        r.subs.length > 1 ? ` em ${r.subs.length} sequências` : ''
      }`
      const warn = r.heldFrameScenes > 0 || r.skippedDuplicateAudios.length > 0
      ;(warn ? toast.warning : toast.success)(title, { id: loading, description: lines.join('\n'), duration: 8000 })
      setShowAssembly(false)
      if (r.subs.length > 1) setActiveSub(r.subs[0].id)
      select(null)
      seek(0)
      window.dispatchEvent(new Event('arsenal:assembly-applied'))
    } catch (e) {
      console.error('[Auto Assemble]', e)
      toast.error('Falha ao montar as cenas', {
        id: loading,
        description: e instanceof Error ? e.message : (e as { message?: string })?.message || 'Tente novamente.',
      })
    } finally {
      setStatus(undefined)
    }
  }

  const editingIndex = editingScene ? timeline.findIndex((t) => t.scene.id === editingScene.id) : timeline.length
  const editingStart = editingScene
    ? timeline[editingIndex]?.start ?? 0
    : timeline.length
      ? timeline[timeline.length - 1].start + timeline[timeline.length - 1].duration
      : 0
  const previousThumb = timeline[editingIndex - 1]?.videoAsset?.metadata?.thumbnail as string | undefined

  if (closingEditor || isLoading || project?.settings?.archived_into || project?.settings?.sequence_creation_required) {
    return (
      <div className="fixed inset-0 z-40 flex items-center justify-center bg-surface-0">
        <LogoMark animated className="h-12 w-12" />
      </div>
    )
  }

  if (error || !project) {
    return (
      <div className="fixed inset-0 z-40 flex items-center justify-center bg-surface-0">
        <div className="text-center">
          <h2 className="mb-4 font-display text-2xl font-bold">Projeto não encontrado</h2>
          <Link href="/dashboard/sync">
            <Button>Voltar aos projetos</Button>
          </Link>
        </div>
      </div>
    )
  }

  const busy = autoAssemble.isPending || applyEffects.isPending
  const hasTimeline = exportTimelines.some((t) => t.timeline.length > 0 || t.narration.length > 0 || (t.overlays?.length ?? 0) > 0)

  const closeSequenceTab = (sid: string) => void afterSave(() => {
    const open = tracks.subprojects.filter(s => openSequenceIds.includes(s.id) || s.id === subId)
    const index = open.findIndex(s => s.id === sid)
    const remaining = open.filter(s => s.id !== sid)
    setOpenSequenceIds(remaining.map(s => s.id))
    if (sid !== subId) return
    if (remaining.length) {
      setActiveSub(remaining[Math.min(index, remaining.length - 1)].id)
      seek(0)
    } else {
      setClosingEditor(true)
      router.push(`/project/${id}/sequences`)
    }
  })

  const outputFormat = tracks.sub.source_settings?.output_format || project.settings?.output_format || 'auto'
  const firstMedia = timeline[0]?.videoAsset || timeline[0]?.imageAsset
  const portrait = outputFormat === '9:16'
  const verticalFrame = portrait || (outputFormat === 'auto' &&
    Number(firstMedia?.metadata?.height) > Number(firstMedia?.metadata?.width))
  const mediaBin = (
        <aside
          ref={sidebarRef}
          className="min-h-0 h-full flex-shrink-0 border-r border-border bg-surface-1 flex flex-col overflow-hidden"
          style={{
            flex: portrait ? '1 1 0%' : undefined, minWidth: 0, width: portrait ? 'auto' : sidebarCollapsed ? '0px' : '16rem', // w-64
            transition: 'width 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
          }}
        >
          {/* Tab switcher */}
          <div className="flex border-b border-border bg-surface-0">
            <button
              onClick={() => setSidebarTab('assets')}
              className={cn(
                'flex-1 px-3 py-2 text-[12px] font-medium transition-colors',
                sidebarTab === 'assets'
                  ? 'border-b-2 border-primary bg-surface-1 text-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-surface-1/50'
              )}
            >
              Mídias
            </button>
            <button
              onClick={() => setSidebarTab('sfx')}
              className={cn(
                'flex-1 px-3 py-2 text-[12px] font-medium transition-colors',
                sidebarTab === 'sfx'
                  ? 'border-b-2 border-primary bg-surface-1 text-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-surface-1/50'
              )}
            >
              Efeitos Sonoros
            </button>
          </div>
          
          {/* Tab content */}
          <div className={cn("min-h-0 flex-1", sidebarTab === 'assets' ? "overflow-hidden" : "overflow-y-auto")}>
            {sidebarTab === 'assets' ? (
              <AssetLibrary onInsertScene={sceneId => { select({ kind: 'scene', id: sceneId }); setInspectorCollapsed(false) }} onVideoSequence={async name => {
                const sequence = await tracks.createVideoSequence(name)
                setOpenSequenceIds(ids => ids.includes(sequence) ? ids : [...ids, sequence])
                return sequence
              }} onPreviewMedia={asset => { setPreviewMedia(asset); setMonitorTab(asset ? 'media' : 'sequence') }} dynamicImport={dynamicImport} showUpload={showUpload} setShowUpload={setShowUpload} onArchive={async (name, index) => {
                const sequence = await tracks.prepareArchive(name, index)
                setOpenSequenceIds(ids => ids.includes(sequence) ? ids : [...ids, sequence])
                return sequence
              }} projectId={id} sequenceId={subId} referencedAssetIds={sequenceAssetIds(tracks.sub, subScenes)} onNarrationAsset={asset => tracks.appendNarration(asset)} onReplaceNarration={async asset => { tracks.setNarration([asset]); await tracks.flush(true); seek(0); setMonitorTab('sequence') }} onSelectAsset={(a) => select({ kind: 'asset', id: a.id })} />
            ) : (
              <SoundEffectsLibrary projectId={id} />
            )}
          </div>
        </aside>
  )
  const monitor = (
<div style={portrait ? {flex:'0 0 clamp(18rem, 29%, 34rem)'} : undefined} className="relative flex min-h-0 min-w-0 flex-1 items-center justify-center bg-surface-0 p-2">
              <div className="flex h-full w-full min-h-0 flex-col">
                <div role="tablist" aria-label="Visor" className="flex shrink-0 gap-1 border-b border-border">
                  <button role="tab" aria-selected={monitorTab === 'sequence'} onClick={() => setMonitorTab('sequence')} className={cn('px-3 py-2 text-xs',monitorTab === 'sequence' && 'border-b-2 border-primary text-foreground')}>Sequência</button>
                  {previewMedia && <div className="flex min-w-0 items-center"><button role="tab" aria-selected={monitorTab === 'media'} onClick={() => setMonitorTab('media')} title={previewMedia.filename} className={cn('max-w-40 truncate px-3 py-2 text-xs',monitorTab === 'media' && 'border-b-2 border-primary text-foreground')}>{previewMedia.filename}</button><button type="button" aria-label="Fechar prévia de mídia" className="px-2" onClick={() => {setPreviewMedia(null); setMonitorTab('sequence')}}>×</button></div>}
                </div>
                <div className={cn('min-h-0 flex-1',monitorTab !== 'sequence' && 'hidden')}>
                <VideoPreview
                  loadingMedia={loadingAssets || scenesLoading}
                  onRetryMedia={async () => { await refetchAssets() }}
                  active={monitorTab === 'sequence'}
                  key={subId}
                  scenes={subScenes}
                  assets={assets || []}
                  narrationTrack={narrationTrack}
                  overlays={tracks.overlays}
                  imageOverlays={tracks.imageOverlays}
                  audioClips={tracks.audioClips}
                  adjustments={tracks.adjustments}
                  transitionDuration={syncSettings.transition.duration}
                  format={outputFormat}
                  savingFormat={setOutputFormat.isPending}
                  onFormatChange={format => setOutputFormat.mutate({ id, format, subId }, { onError: () => toast.error('Não foi possível salvar a proporção.') })}
                  onSelectScene={sceneId=>{select({kind:'scene',id:sceneId});setInspectorCollapsed(false)}}
                  selectedAudioControl={selectedAudioControl}
                  selectedOverlayId={selection?.kind === 'overlay' ? selection.id : null}
                  onSelectOverlay={(oid) => select({ kind: 'overlay', id: oid })}
                  onOverlayChange={(overlayId, patch) => {
                    if (tracks.imageOverlays.some(overlay => overlay.id === overlayId)) {
                      tracks.updateImageOverlay(overlayId, patch)
                    } else {
                      tracks.updateOverlay(overlayId, patch)
                    }
                  }}
                  overlayBarHeight={syncSettings.overlay_bars.height_override}
                />
                </div>
                {monitorTab === 'media' && previewMedia && <div className="flex min-h-0 flex-1 items-center justify-center bg-black">
                  {previewMedia.type === 'audio' ? <audio key={previewMedia.id} src={previewMedia.url || undefined} controls autoPlay className="w-full" /> : <video key={previewMedia.id} src={previewMedia.url || undefined} controls autoPlay playsInline className="h-full w-full object-contain" />}
                </div>}
              </div>
            </div>
  )
  return (
    // Full-viewport editor: covers the dashboard header so the timeline is never cut off
    <div className="fixed inset-0 z-40 flex flex-col bg-surface-0">
      <nav aria-label="Comandos do editor" className="flex shrink-0 items-center gap-1 border-b border-border bg-surface-1 px-3 py-1 text-xs [&>button]:rounded [&>button]:px-2 [&>button]:py-1 [&>button:hover]:bg-surface-2">
        <DropdownMenu>
          <DropdownMenuTrigger>Arquivo</DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onSelect={() => void afterSave(() => setNewProject(true))}>Novo</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void afterSave(() => router.push('/dashboard/sync'))}>Abrir Projeto</DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Abrir Projeto Recente</DropdownMenuSubTrigger>
              <DropdownMenuPortal><DropdownMenuSubContent>
                {projects.slice(0, 8).map(recent => <DropdownMenuItem key={recent.id} onSelect={() => void afterSave(() => router.push(`/project/${recent.id}/sequences`))}>{recent.title}</DropdownMenuItem>)}
                {!projects.length && <DropdownMenuItem disabled>Nenhum projeto recente</DropdownMenuItem>}
              </DropdownMenuSubContent></DropdownMenuPortal>
            </DropdownMenuSub>
            <DropdownMenuItem onSelect={() => void afterSave(() => router.push('/dashboard/sync'))}>Fechar Projeto</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void afterSave(() => router.push(`/project/${id}/sequences`))}>Fechar</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void afterSave(() => { toast.success('Edição salva') })}>Salvar (Autosave)</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void afterSave(async () => {
              const { error } = await createClient().auth.signOut()
              if (error) throw error
              router.replace('/login')
            })}>Sair</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger>Importar</DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {([['video', 'Clipe'], ['audio', 'Áudio'], ['image', 'Imagem'], ['asset', 'Assets']] as const).map(([type, label]) => (
              <DropdownMenuItem key={type} onSelect={() => { setSidebarCollapsed(false); setSidebarTab('assets'); setShowUpload(type) }}>Importar {label}</DropdownMenuItem>
            ))}
            <DropdownMenuCheckboxItem checked={dynamicImport} onCheckedChange={enabled => {
              setDynamicImport(enabled)
              localStorage.setItem('editor.dynamicImport', enabled ? 'on' : 'off')
            }}>Ativar importação dinâmica</DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger>Editar</DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {['Desfazer', 'Refazer', 'Cortar', 'Copiar', 'Colar', 'Colar atributos', 'Remover', 'Excluir', 'Selecionar tudo', 'Atalhos de teclado', 'Preferências', 'Limpar'].map(label => (
              <DropdownMenuItem key={label} disabled={['Colar atributos', 'Atalhos de teclado', 'Preferências', 'Limpar'].includes(label)} onSelect={() => window.dispatchEvent(new CustomEvent('editor:edit', { detail: label }))}>{label}</DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </nav>
      <NewProjectModal open={newProject} onOpenChange={setNewProject} />
      {/* Top bar */}
      <header className="flex items-center justify-between gap-4 border-b border-border bg-surface-1 px-3 py-2">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="icon" aria-label="Voltar às sequências" disabled={savingNavigation}
            onClick={() => void afterSave(() => router.push(`/project/${id}/sequences`))}>
            <ArrowLeft />
          </Button>
          <LogoMark className="h-7 w-7" />
          <div className="min-w-0">
            <p className="eyebrow !text-[9px]">SyncExpress</p>
            <h1 className="truncate font-display text-[15px] font-bold leading-tight"><button type="button" disabled={savingNavigation} className="hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" onClick={() => void afterSave(() => router.push(`/project/${id}/sequences`))}>{project.title}</button><span className="mx-2 text-muted-foreground">/</span><span className="text-primary">{tracks.sub.name}</span></h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" disabled={savingNavigation}
            onClick={() => void afterSave(() => window.location.assign('/criadores'))}>
            Criadores
          </Button>
          <Button variant="outline" size="sm" disabled={savingNavigation} onClick={() => void afterSave(() => {
            const returnTo = `/project/${id}?sequence=${encodeURIComponent(subId)}`
            router.push('/settings/api-keys?returnTo=' + encodeURIComponent(returnTo))
          })}><KeyRound />{savingNavigation ? 'Salvando edição…' : 'Chaves de API'}</Button>
          {portrait && <button type="button" className="rounded-md border border-border px-3 py-2 text-xs hover:bg-surface-2" disabled={savingMonitorSide} onClick={async()=>{
            const next = !monitorRight
            setMonitorRight(next)
            setSavingMonitorSide(true)
            try { await patchProjectConfig(id, {monitor_side: next ? 'right' : 'left'}); await queryClient.invalidateQueries({queryKey: ['project', id]}) }
            catch { setMonitorRight(!next); toast.error('Não foi possível salvar a posição do monitor.') }
            finally { setSavingMonitorSide(false) }
          }}>{monitorRight?'Mover monitor para a esquerda':'Mover monitor para a direita'}</button>}
          <ExportMenu
            projectTitle={project.title}
            timelines={exportTimelines}
            activeSubId={subId}
            settings={syncSettings}
            outputFormat={outputFormat}
            extraAssets={assets?.filter((a) => a.type === 'asset')}
            disabled={!hasTimeline}
          />
        </div>
      </header>

      <div className={cn("flex min-h-0 flex-1 overflow-hidden",portrait && monitorRight && "flex-row-reverse")}>
        {/* Collapse toggle button */}
        {!portrait && <button
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          className="absolute left-0 top-1/2 z-50 flex h-12 w-6 -translate-y-1/2 items-center justify-center rounded-r-md border border-l-0 border-border bg-surface-1 text-muted-foreground transition-all hover:bg-surface-2 hover:text-foreground"
          style={{
            left: sidebarCollapsed ? '0px' : 'calc(16rem - 1.5rem)', // w-64 = 16rem
            transition: 'left 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
          }}
          aria-label={sidebarCollapsed ? 'Expandir sidebar' : 'Recolher sidebar'}
        >
          {sidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>}

        {/* Media bin with tabs */}
        {portrait ? monitor : mediaBin}

        {/* Monitor + timeline (min-w-0 keeps the lanes from widening the page) */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden" style={{ transition: 'width 0.4s cubic-bezier(0.4, 0, 0.2, 1)' }}>
          <div className={cn("relative z-10 flex min-h-0 flex-1",portrait && monitorRight && "flex-row-reverse")}>
            {portrait ? mediaBin : monitor}
            {/* Properties with collapse/expand - overlays timeline when expanded */}
            <div className="relative flex flex-col flex-shrink-0 border-l border-border bg-surface-1"
              style={{
                width: !portrait && sidebarCollapsed ? '34rem' : '18rem',
                transition: isResizing ? 'none' : 'width 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
              }}
            >
              {/* Inspector panel that overlays downward when expanded */}
              <aside
                ref={inspectorRef}
                className={cn(
                  "min-h-0 overflow-hidden bg-surface-1",
                  inspectorCollapsed ? "relative z-10" : "absolute top-0 left-0 right-0 z-50 shadow-2xl"
                )}
                style={{ 
                  height: inspectorCollapsed ? `min(${inspectorHeight}px, calc(100% - 2.5rem))` : 'calc(100vh - 64px - 100px)',
                  transition: 'height 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                }}
                aria-label="Propriedades do clipe"
              >
                <Inspector
                  projectId={id}
                  scenes={subScenes}
                  assets={assets || []}
                  narrationTrack={narrationTrack}
                  tracks={tracks}
                  onEditScene={(scene) => {
                    setEditingScene(scene)
                    setShowSceneEditor(true)
                  }}
                />
              </aside>
              
              {/* Collapse/Expand button */}
              <button
                onClick={() => setInspectorCollapsed(!inspectorCollapsed)}
                className={cn(
                  "group relative flex h-10 w-full items-center justify-center border-t border-border bg-surface-2 transition-colors hover:bg-surface-3 shrink-0",
                  "cursor-pointer",
                  inspectorCollapsed ? "mt-0" : "absolute top-[calc(100vh-64px-100px)] left-0 right-0 z-50 shadow-lg"
                )}
                title={inspectorCollapsed ? "Expandir propriedades para baixo" : "Recolher propriedades"}
                aria-label={inspectorCollapsed ? "Expandir propriedades para baixo" : "Recolher propriedades"}
              >
                <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-transparent via-muted-foreground/30 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
                {inspectorCollapsed ? (
                  <ChevronDown className="h-5 w-5 text-muted-foreground transition-colors group-hover:text-foreground" />
                ) : (
                  <ChevronUp className="h-5 w-5 text-muted-foreground transition-colors group-hover:text-foreground" />
                )}
              </button>

              {/* Filler space below Inspector when collapsed */}
              {inspectorCollapsed && <div className="flex-1 bg-surface-0/50"></div>}
            </div>
          </div>

          {/* Timeline - fixed height, Inspector overlays it when expanded */}
          <div role="separator" aria-label="Ajustar altura do visor e da timeline" aria-orientation="horizontal" tabIndex={0} className="group flex h-2 shrink-0 cursor-row-resize items-center justify-center border-y border-border bg-surface-1 hover:bg-primary/20 focus-visible:bg-primary/20" onKeyDown={e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setTimelineHeight(h => Math.max(160, Math.min(window.innerHeight * 0.65, h + (e.key === 'ArrowUp' ? 20 : -20)))) } }} onPointerDown={e => {
            e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId)
            const start = e.clientY, height = timelineHeight, target = e.currentTarget
            const move = (event: PointerEvent) => setTimelineHeight(Math.max(160, Math.min(window.innerHeight * 0.65, height + start - event.clientY)))
            const end = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', end); target.removeEventListener('pointercancel', end) }
            target.addEventListener('pointermove', move); target.addEventListener('pointerup', end); target.addEventListener('pointercancel', end)
          }}><span className="h-1 w-12 rounded bg-muted-foreground/40 group-hover:bg-primary" /></div>
          <div className="flex-shrink-0 border-t border-border" style={{ height: timelineHeight }}>
            <Timeline
              loadingMedia={loadingAssets}
              assemblyEntry={assemblyEntry}
              consumeAssembly={() => setAssemblyEntry(null)}
              projectId={id}
              scenes={subScenes}
              subId={subId}
              subprojects={tracks.subprojects.filter(s => openSequenceIds.includes(s.id) || s.id === subId)}
              activeSub={subId}
              onSelectSub={(sid) => {
                setActiveSub(sid)
                seek(0)
              }}
              onAddSub={() => {
                const sp = tracks.addSubproject()
                setActiveSub(sp.id)
                seek(0)
                toast.success(`${sp.name} criado`, { description: 'Arraste a narração e os clipes dele pra timeline.' })
              }}
              onDuplicateSub={async (sid) => { try { const copy = await tracks.duplicateSubproject(sid); markArrival('tab', copy.id); setActiveSub(copy.id); seek(0); toast.success(`${copy.name} criada`) } catch (error) { toast.error(error instanceof Error ? error.message : 'Falha ao duplicar sequência') } }}
              onRenameSub={tracks.renameSubproject}
              onCloseSub={closeSequenceTab}
              assets={assets || []}
              isLoading={scenesLoading}
              narrationTrack={narrationTrack}
              tracks={tracks}
              activeSceneIndex={activeSceneIndex}
              onSeek={seek}
              fps={project.settings?.fps ?? 30}
              onAddScene={() => {
                setEditingScene(null)
                setShowSceneEditor(true)
              }}
              onEditScene={(scene) => {
                setEditingScene(scene)
                setShowSceneEditor(true)
              }}
              onOpenAssembly={() => setShowAssembly(true)}
              busy={busy}
              status={status}
            />
          </div>
        </div>
      </div>

      <SceneEditor
        frameRatio={outputFormat === '1:1' ? 1 : verticalFrame ? 9 / 16 : 16 / 9}
        open={showSceneEditor}
        onOpenChange={setShowSceneEditor}
        projectId={id}
        scene={editingScene}
        sceneCount={subScenes.length}
        nextOrder={nextOrderIndex(scenes || [])}
        subId={subId}
        sceneIndex={editingIndex}
        sceneStart={editingStart}
        previousThumb={previousThumb}
        defaultParams={syncSettings.animation.params}
      />

      <AssemblySheet
        userId={project.user_id}
        open={showAssembly}
        onOpenChange={setShowAssembly}
        settings={tracks.sub.source_settings?.sync ?? project.settings?.sync}
        thumbs={thumbs}
        hasScenes={timeline.length > 0}
        audioCount={audioCount}
        assets={assets || []}
        busy={busy || saveSettings.isPending}
        status={status}
        onSave={async (s) => {
          await saveSettings.mutateAsync({ projectId: id, subId, settings: s })
          toast.success('Preferências de montagem salvas')
          setShowAssembly(false)
        }}
        onApplyEffects={applyExisting}
        onAssemble={(s) => runAssemble('scenes_with_audio', s)}
        onAssembleScenes={(s) => runAssemble('scenes', s)}
      />
    </div>
  )
}
