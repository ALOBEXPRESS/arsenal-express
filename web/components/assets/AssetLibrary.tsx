'use client'

import { MAX_MEDIA_UPLOAD_BY_TYPE, MIB } from '@/lib/storage/uploadLimits'
import { gsap } from 'gsap'
import { ContextMenu } from 'radix-ui'
import type { PointerEvent } from 'react'
import { loadAssetAudio } from '@/lib/audio/loadAssetAudio'
import { audioBufferToWav, concatenateAudioBuffers } from '@/lib/audio/wav'
import { usePlayhead } from '@/lib/stores/playhead'
import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { AudioLines, Clapperboard, Image as ImageIcon, Upload, Package, X, Trash2, Search } from 'lucide-react'
import { useAssets, useUploadAsset, useDeleteAsset, useBatchRegenerateThumbnails } from '@/lib/hooks/useAssets'
import { AssetCard } from './AssetCard'
import { AssetUpload } from './AssetUpload'
import type { Asset, AssetType } from '@/types/project'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { buildTimeline, sortByModificationDate } from '@/lib/timeline'
import { cn } from '@/lib/utils'
import { confirmDialog } from '@/components/ui/confirm'
import { isNarrationFilename } from '@/lib/narrationFilename'
import { toast } from 'sonner'
import { assetInSequence, isPinnedAudio, isSharedSequenceMedia } from '@/lib/subprojects'
import { useDeleteEmptyScenes, useInsertScene, useScenes } from '@/lib/hooks/useScenes'
import { useQueryClient } from '@tanstack/react-query'
import { scenesOf } from '@/lib/subprojects'
import type { Scene } from '@/types/project'

interface AssetLibraryProps {
  onPreviewMedia?: (asset: Asset | null) => void
  dynamicImport: boolean
  showUpload: AssetType | null
  setShowUpload: (type: AssetType | null) => void
  sequenceId?: string
  referencedAssetIds?: Set<string>
  projectId: string
  onReplaceNarration?: (asset: Asset) => Promise<void>
  onNarrationAsset?: (asset: Asset) => void
  onInsertScene?: (sceneId: string) => void
  onSelectAsset?: (asset: Asset) => void
  onArchive?: (name: string, index: number) => Promise<string>
  onVideoSequence?: (name: string) => Promise<string>
}

const mediaMenuItem = 'cursor-pointer rounded px-3 py-2 text-sm outline-none focus:bg-surface-3 data-[disabled]:opacity-50'

const UPLOAD_COPY: Record<AssetType, { title: string; text: string }> = {
  video: { title: 'Clipes de vídeo', text: 'Selecione vários de uma vez. A ordem na timeline segue a data de modificação.' },
  audio: { title: 'Áudio', text: 'Arquivos com nome iniciado por ElevenLabs entram automaticamente na faixa Narração. Para outros áudios, você pode marcar a opção manualmente.' },
  image: { title: 'Imagens', text: 'Fotos ou artes pra cenas estáticas (com animação de câmera).' },
  asset: { title: 'Assets Extras', text: 'Biblioteca deste projeto, disponível em todas as sequências. Favorite uma imagem, GIF ou vídeo para usar nas barras de overlay.' },
}

export function AssetLibrary({ onPreviewMedia, dynamicImport, showUpload, setShowUpload, projectId, sequenceId, referencedAssetIds, onInsertScene, onSelectAsset, onNarrationAsset, onReplaceNarration, onArchive, onVideoSequence }: AssetLibraryProps) {
  const [fileDrag,setFileDrag]=useState(false)
  const [importing,setImporting]=useState(false)
  const dropController=useRef<AbortController|null>(null)
  useEffect(()=>()=>dropController.current?.abort(),[projectId,sequenceId])
  const cache = useQueryClient()
  const insertScene = useInsertScene(true)
  const insertMediaScene = useInsertScene()
  const audioExporting = useRef(false)
  const deleteEmptyScenes = useDeleteEmptyScenes()
  const { data: scenes = [] } = useScenes(projectId)
  const emptyScenes = (sequenceId ? scenesOf(scenes, sequenceId) : scenes)
    .filter(scene => !scene.video_asset_id && !scene.image_asset_id)
  const [deletingProjectMedia, setDeletingProjectMedia] = useState(false)
  const { data: assets, isLoading } = useAssets(projectId)
  const uploadAsset = useUploadAsset()
  const deleteAsset = useDeleteAsset()
  const repairThumbnails = useBatchRegenerateThumbnails()
  const [selected, setSelected] = useState<string[]>([])
  const [selectionMode, setSelectionMode] = useState(false)
  useEffect(() => { setSelected([]); setSelectionMode(false) }, [projectId, sequenceId])
  const toggle = (id: string) => setSelected(previous => previous.includes(id) ? previous.filter(x => x !== id) : [...previous, id])
  const dragStart = useRef<{ pointerId: number; x: number; y: number } | null>(null)
  const [selectionBox, setSelectionBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null)

  const beginSelection = (event: PointerEvent<HTMLDivElement>) => {
    if (!(event.ctrlKey || event.metaKey) || event.button !== 0) return
    if (event.target instanceof Element && event.target.closest('button,input,a')) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragStart.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
  }

  const moveSelection = (event: PointerEvent<HTMLDivElement>, finished = false) => {
    const start = dragStart.current
    if (!start || start.pointerId !== event.pointerId) return
    const left = Math.min(start.x, event.clientX)
    const top = Math.min(start.y, event.clientY)
    const right = Math.max(start.x, event.clientX)
    const bottom = Math.max(start.y, event.clientY)
    if (!finished) {
      setSelectionBox({ left, top, width: right - left, height: bottom - top })
      return
    }
    const ids = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-library-id]')].flatMap(card => {
      const rect = card.getBoundingClientRect()
      const intersects = rect.right >= left && rect.left <= right && rect.bottom >= top && rect.top <= bottom
      return intersects && card.dataset.libraryId ? [card.dataset.libraryId] : []
    })
    if (ids.length) {
      setSelectionMode(true)
      setSelected(previous => [...new Set([...previous, ...ids])])
    }
    dragStart.current = null
    setSelectionBox(null)
  }

  const exportClipAudio = async (targets: Asset[], batch = false) => {
    if (audioExporting.current || !targets.length) return
    audioExporting.current = true
    const notice = toast.loading('Extraindo áudio…')
    try {
      const context = new OfflineAudioContext(2, 1, 48000)
      const clips: AudioBuffer[] = []
      const failures: string[] = []
      for (const asset of targets) {
        try {
          const audio = await loadAssetAudio(asset, context)
          if (!audio) throw new Error('Este clipe não contém uma faixa de áudio.')
          clips.push(audio)
        } catch (error) {
          if (!batch) throw error
          failures.push(asset.filename)
        }
      }
      const exported = clips.length
      if (!exported) throw new Error('Nenhuma mídia selecionada tem áudio disponível para exportação.')
      const audio = exported === 1 ? clips[0] : concatenateAudioBuffers(context, clips)
      const wav = audioBufferToWav(audio)
      const url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }))
      const link = document.createElement('a')
      link.href = url
      link.download = batch ? 'audios-selecionados.wav' : targets[0].filename.replace(/\.[^.]+$/, '') + '.wav'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      if (failures.length) {
        toast.warning(`${exported} áudio(s) exportado(s), ${failures.length} indisponível(is)`, { id: notice, description: failures.join(', ') })
      } else {
        toast.success(batch ? `${exported} áudio(s) exportado(s)` : 'Áudio exportado', { id: notice })
      }
    } catch (error) {
      toast.error('Erro ao exportar áudio', { id: notice, description: error instanceof Error ? error.message : undefined })
    } finally {
      audioExporting.current = false
    }
  }

  const insertFirstVideo = async (asset: Asset) => {
    if (!sequenceId) return
    const current = cache.getQueryData<Scene[]>(['scenes', projectId])
    if (!current || scenesOf(current, sequenceId).length) return
    const duration = asset.duration ?? asset.duration_seconds
    if (!duration || !Number.isFinite(duration) || duration <= 0) {
      toast.info('Clipe salvo. Confira a duração antes de inseri-lo na timeline.')
      return
    }
    try {
      await insertScene.mutateAsync({
        projectId, scenes: [], index: 0,
        input: {
          narration_text: '', media_type: 'video_clip', video_asset_id: asset.id,
          audio_duration: duration, animation_type: 'none', transition_in: 'cut',
          metadata: { sub: sequenceId, video_filename: asset.filename, clip_duration: duration },
        },
      })
    } catch {
      toast.error('Clipe salvo na biblioteca. Arraste-o para Mídia para criar a cena.')
    }
  }

  const fitClipIntoTimeline = async (asset: Asset) => {
    if (!sequenceId || insertMediaScene.isPending) return
    const sequenceScenes = scenesOf(scenes, sequenceId)
    const timeline = buildTimeline(sequenceScenes, assets || [])
    const playhead = usePlayhead.getState()
    const next = timeline.findIndex(item => item.start >= playhead.time - 0.001)
    const index = next < 0 ? sequenceScenes.length : next
    try {
      const scene = await insertMediaScene.mutateAsync({
        projectId,
        scenes: sequenceScenes,
        index,
        input: {
          narration_text: `Cena ${index + 1}`,
          media_type: 'video_clip',
          video_asset_id: asset.id,
          audio_duration: Math.round((asset.duration || 3) * 1000) / 1000,
          animation_type: 'none',
          transition_in: 'cut',
          generated_in_flow: false,
          metadata: { sub: sequenceId, video_filename: asset.filename, clip_duration: asset.duration },
        },
      })
      onPreviewMedia?.(null)
      onInsertScene?.(scene.id)
      toast.success('Clipe encaixado na timeline')
    } catch (error) {
      toast.error('Não foi possível encaixar o clipe', { description: error instanceof Error ? error.message : undefined })
    }
  }

  const [search, setSearch] = useState('')
  useEffect(() => setSearch(''), [projectId, sequenceId])
  const [activeTab, setActiveTab] = useState<AssetType | 'all'>('all')
  const [previewId, setPreviewId] = useState<string | null>(null)
  const previewAsset = assets?.find((asset) => asset.id === previewId && (asset.type === 'video' || asset.type === 'audio'))
  const previewPanel = useRef<HTMLDivElement>(null)
  const libraryScroll = useRef<HTMLDivElement>(null)
  const libraryGrid = useRef<HTMLDivElement>(null)
  const previewVisible = Boolean(previewAsset)
  const visibleId = previewAsset?.id
  useLayoutEffect(() => {
    const panel = previewPanel.current
    if (!previewVisible || !panel || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const animation = gsap.fromTo(panel, { height: 0 }, { height: 'auto', duration: 0.18, ease: 'power2.out', clearProps: 'height' })
    return () => { animation.kill() }
  }, [previewVisible])
  useLayoutEffect(() => {
    const grid = libraryGrid.current
    const player = previewPanel.current?.querySelector('video, audio')
    const scroll = libraryScroll.current
    if (!visibleId || !grid || !player || !scroll) return
    const card = grid.querySelector<HTMLElement>(`[data-library-id="${CSS.escape(visibleId)}"]`)
    const keepVisible = () => {
      if (!card || !scroll.clientHeight) return
      const bounds = scroll.getBoundingClientRect()
      const rect = card.getBoundingClientRect()
      if (rect.top < bounds.top) scroll.scrollTop += rect.top - bounds.top
      else if (rect.bottom > bounds.bottom) scroll.scrollTop += Math.min(rect.bottom - bounds.bottom, rect.top - bounds.top)
    }
    keepVisible()
    const observer = new ResizeObserver(keepVisible)
    observer.observe(scroll)
    observer.observe(grid)
    const animation = matchMedia('(prefers-reduced-motion: reduce)').matches ? null :
      gsap.fromTo(player, { opacity: 0.4 }, { opacity: 1, duration: 0.15, clearProps: 'opacity' })
    return () => { observer.disconnect(); animation?.kill() }
  }, [visibleId])


  const visibleAssets = (assets || []).filter(a => assetInSequence(a, sequenceId, referencedAssetIds))
  const projectAssets = visibleAssets.filter(a => a.type !== 'asset' && !isSharedSequenceMedia(a))
  const byDate = sortByModificationDate(visibleAssets)
  const audio = byDate.filter(asset => asset.type === 'audio')
  const orderedAudio = [
    ...audio.filter(asset => !isPinnedAudio(asset)),
    ...audio.filter(isPinnedAudio),
  ]
  let audioIndex = 0
  const sorted = byDate.map(asset => asset.type === 'audio' ? orderedAudio[audioIndex++] : asset)
  const normalizeSearch = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[_-]+/g, ' ')
  const searchTerms = normalizeSearch(search).trim().split(/\s+/).filter(Boolean)
  const filtered = sorted.filter(asset => (activeTab === 'all' || asset.type === activeTab) && searchTerms.every(term => normalizeSearch(asset.filename).includes(term)))
  const selectedAudioMedia = sorted.filter(asset => selected.includes(asset.id) && (asset.type === 'video' || asset.type === 'audio'))
  const favoriteLayout = useRef<{ id: string; before: boolean; filter: string; positions: Map<HTMLElement, DOMRect> } | null>(null)
  const filterKey = JSON.stringify([projectId, sequenceId, activeTab, search])
  function captureFavoriteLayout(asset: Asset) {
    const grid = libraryGrid.current
    if (!grid || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const positions = new Map<HTMLElement, DOMRect>()
    for (const card of grid.querySelectorAll<HTMLElement>('[data-library-id]')) {
      positions.set(card, card.getBoundingClientRect())
    }
    favoriteLayout.current = {id: asset.id, before: !!asset.is_favorite, filter: filterKey, positions}
  }
  useLayoutEffect(() => {
    const snapshot = favoriteLayout.current
    if (!snapshot) return
    favoriteLayout.current = null
    if (snapshot.filter !== filterKey || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const updated = assets?.find(asset => asset.id === snapshot.id)
    if (updated && !!updated.is_favorite === snapshot.before) return
    for (const [card, previous] of snapshot.positions) {
      if (!card.isConnected) continue
      const next = card.getBoundingClientRect()
      const x = previous.left - next.left
      const y = previous.top - next.top
      if (x || y) gsap.fromTo(card, {x, y}, {x:0, y:0, duration:0.18, ease:'power2.out', overwrite:'auto', clearProps:'transform'})
    }
  }, [assets, filterKey])
  const count = (t: AssetType) => sorted.filter((a) => a.type === t).length

  const tabs: { id: AssetType | 'all'; label: string; n: number }[] = [
    { id: 'all', label: 'Tudo', n: sorted.length },
    { id: 'video', label: 'Clipes', n: count('video') },
    { id: 'audio', label: 'Áudio', n: count('audio') },
    { id: 'image', label: 'Imagens', n: count('image') },
    { id: 'asset', label: 'Assets', n: count('asset') },
  ]

  const uploads: { type: AssetType; label: string; icon: React.ReactNode }[] = [
    { type: 'video', label: 'Clipes', icon: <Clapperboard className="h-4 w-4" /> },
    { type: 'audio', label: 'Áudio', icon: <AudioLines className="h-4 w-4" /> },
    { type: 'image', label: 'Imagem', icon: <ImageIcon className="h-4 w-4" /> },
    { type: 'asset', label: 'Assets', icon: <Package className="h-4 w-4" /> },
  ]

  const importDroppedFiles=async(files:File[])=>{
    if(dropController.current&&!dropController.current.signal.aborted){toast.info('Aguarde a importação atual terminar.');return}
    const controller=new AbortController();dropController.current=controller;setImporting(true)
    const types:Record<string,[AssetType,string]>={mp4:['video','video/mp4'],webm:['video','video/webm'],mov:['video','video/quicktime'],m4v:['video','video/mp4'],mp3:['audio','audio/mpeg'],wav:['audio','audio/wav'],m4a:['audio','audio/mp4'],aac:['audio','audio/aac'],ogg:['audio','audio/ogg'],flac:['audio','audio/flac'],jpg:['image','image/jpeg'],jpeg:['image','image/jpeg'],png:['image','image/png'],webp:['image','image/webp'],gif:['image','image/gif'],avif:['image','image/avif']}
    const toastId=toast.loading('Importando mídias…');let imported=0
    try{
      for(const original of files){
        if(controller.signal.aborted)return
        const inferred=types[original.name.split('.').pop()?.toLowerCase()||'']
        const type:AssetType|undefined=original.type.startsWith('video/')?'video':original.type.startsWith('audio/')?'audio':original.type.startsWith('image/')?'image':inferred?.[0]
        if(!type){toast.error(`Formato não suportado: ${original.name}`);continue}
        if (original.size > MAX_MEDIA_UPLOAD_BY_TYPE[type]) {
          toast.error(`${original.name} excede ${MAX_MEDIA_UPLOAD_BY_TYPE[type] / MIB} MB.`)
          continue
        }
        const file=original.type?original:new File([original],original.name,{type:inferred?.[1]||'',lastModified:original.lastModified})
        toast.loading(`Importando ${imported+1}/${files.length}: ${file.name}`,{id:toastId})
        try{
          const asset=await uploadAsset.mutateAsync({project_id:projectId,type,file,signal:controller.signal,sequenceId})
          if(controller.signal.aborted)return
          imported++
          if (type === 'video') await insertFirstVideo(asset)
          if(type==='audio'&&isNarrationFilename(file.name)){
            const duration=asset.duration??(asset as Asset&{duration_seconds?:number}).duration_seconds
            if(duration&&duration>0)onNarrationAsset?.({...asset,type:'audio',duration,is_narration:true})
          }
        }catch(error){if(controller.signal.aborted)return;toast.error(`Falha ao importar ${file.name}`,{description:error instanceof Error?error.message:undefined})}
      }
      if(!controller.signal.aborted){setActiveTab('all');if(imported)toast.success(`${imported} mídia(s) importada(s)`);else toast.dismiss(toastId)}
    }finally{toast.dismiss(toastId);if(dropController.current===controller){dropController.current=null;if(!controller.signal.aborted)setImporting(false)}}
  }
  return (
    <div ref={libraryScroll} className={cn('relative h-full min-h-0 overflow-y-auto',fileDrag&&'ring-2 ring-inset ring-brand-cyan')} onDragOver={event=>{if(!Array.from(event.dataTransfer.types).includes('Files'))return;event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect='copy';setFileDrag(true)}} onDragLeave={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setFileDrag(false)}} onDrop={event=>{if(!Array.from(event.dataTransfer.types).includes('Files'))return;event.preventDefault();event.stopPropagation();setFileDrag(false);void importDroppedFiles(Array.from(event.dataTransfer.files))}}>
      {fileDrag&&<div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-surface-0/90 p-5 text-center text-sm font-medium text-brand-cyan">Solte vídeos, áudios ou imagens para importar</div>}
      {importing&&<p role="status" className="border-b border-border px-3 py-2 text-xs text-primary">Importando mídias…</p>}
      <div className="space-y-2 border-b border-border px-3 py-2">
        {dynamicImport && <div className="grid grid-cols-4 gap-1.5">
          {uploads.map((u) => (
            <button
              key={u.type}
              type="button"
              onClick={() => setShowUpload(u.type)}
              className="flex cursor-pointer flex-wrap items-center justify-center gap-1 rounded-lg border border-dashed border-border px-1 py-1.5 text-[11px] text-muted-foreground transition-colors duration-200 hover:border-primary/60 hover:bg-primary/5 hover:text-foreground"
            >
              <span className="flex items-center gap-1">
                <Upload className="h-3 w-3" aria-hidden />
                {u.icon}
              </span>
              {u.label}
            </button>
          ))}
        </div>}

        <div className="flex items-center gap-4">
        <button type="button" disabled={(!projectAssets.length && !emptyScenes.length) || deletingProjectMedia || deleteAsset.isPending} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-destructive disabled:opacity-50" onClick={async () => {
          const ok = await confirmDialog({ title: projectAssets.length ? `Excluir todas as ${projectAssets.length} mídias?` : 'Remover as cenas sem mídia?',
            description: 'Os arquivos serão removidos da biblioteca. As cenas sem vídeo ou imagem desta sequência também serão removidas da timeline. Esta ação não pode ser desfeita.', confirmLabel: 'Excluir todas', tone: 'danger' })
          if (!ok) return
          setDeletingProjectMedia(true)
          let removed = 0
          try {
            let failure: unknown
            try { for (const asset of projectAssets) { await deleteAsset.mutateAsync(asset); removed++ } }
            catch (error) { failure = error }
            await deleteEmptyScenes.mutateAsync({ projectId, subId: sequenceId })
            if (failure) throw failure
            setPreviewId(null)
            setSelected([])
            toast.success('Mídias e cenas vazias removidas')
          }
          catch (error) { toast.error(`Não foi possível excluir todas. ${removed} mídia(s) removida(s).`, { description: error instanceof Error ? error.message : undefined }) }
          finally { setDeletingProjectMedia(false) }
        }}><Trash2 className="h-3.5 w-3.5" /> Excluir</button>
        <button type="button" aria-pressed={selectionMode} className={cn('text-xs', selectionMode ? 'text-primary' : 'text-muted-foreground hover:text-foreground')} onClick={() => { setSelectionMode(value => !value); setSelected([]) }}>{selectionMode ? 'Cancelar seleção' : 'Selecionar'}</button>
        </div>

        {(assets || []).some(asset => asset.project_id === projectId && (asset.type === 'video' || asset.type === 'image') && !asset.metadata?.thumbnail) && <button type="button" disabled={repairThumbnails.isPending} className="text-left text-xs text-primary disabled:opacity-50" onClick={async () => {
          const id = toast.loading('Gerando miniaturas ausentes…')
          try {
            const result = await repairThumbnails.mutateAsync({ projectId, onProgress: (current, total) => toast.loading(`Gerando miniatura ${current} de ${total}…`, { id }) })
            if (result.skipped) toast.warning(`${result.fixed} miniatura(s) recuperada(s); ${result.skipped} não puderam ser geradas.`, { id })
            else toast.success(`${result.fixed} miniatura(s) recuperada(s).`, { id })
          } catch (error) { toast.error('Não foi possível recuperar as miniaturas.', { id, description: error instanceof Error ? error.message : undefined }) }
        }}>{repairThumbnails.isPending ? 'Gerando miniaturas…' : 'Recuperar miniaturas ausentes'}</button>}

        {selectionMode && <div className="flex flex-wrap items-center gap-2 text-xs">
          <button type="button" onClick={() => setSelected(filtered.map(a => a.id))} disabled={!filtered.length}>Selecionar tudo</button>
          {selectedAudioMedia.length > 0 && <button type="button" className="text-primary"
            onClick={() => void exportClipAudio(selectedAudioMedia, true)}>Exportar áudio selecionados</button>}
          {selected.length > 0 && <><button type="button" onClick={() => setSelected([])}>Limpar seleção</button><button type="button" disabled={deleteAsset.isPending} className="text-destructive" onClick={async () => {
            const targets = sorted.filter(a => selected.includes(a.id))
            if (!targets.length) return
            if (!await confirmDialog({ title: `Excluir ${targets.length} mídias selecionadas?`, description: 'Os arquivos serão removidos. Assets Extras são compartilhados entre sequências: excluí-los afeta as edições que os utilizam.', confirmLabel: 'Excluir selecionadas', tone: 'danger' })) return
            const removed: string[] = []
            try { for (const asset of targets) { await deleteAsset.mutateAsync(asset); removed.push(asset.id) } toast.success(`${removed.length} mídias excluídas`) }
            catch (error) { toast.error(error instanceof Error ? error.message : 'Falha ao excluir mídias') }
            finally { setSelected(previous => previous.filter(id => !removed.includes(id))); if (previewId && removed.includes(previewId)) setPreviewId(null) }
          }}>Excluir selecionadas ({selected.length})</button></>}
        </div>}
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <input type="search" value={search} onChange={event => setSearch(event.target.value)} aria-label="Buscar mídia pelo nome da cena" placeholder="Buscar pelo nome da cena…" className="h-9 w-full rounded-lg border border-border bg-surface-0 pl-9 pr-9 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" />
          {search && <button type="button" onClick={() => setSearch('')} aria-label="Limpar busca" className="absolute right-2 top-2 rounded p-0.5 text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>}
        </div>
        <div className="flex gap-1 rounded-lg bg-surface-0 p-1" role="tablist" aria-label="Filtrar mídias">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={activeTab === t.id}
              onClick={() => setActiveTab(t.id)}
              className={cn(
                'flex-1 cursor-pointer rounded-md px-1 py-1 text-[11px] transition-colors duration-200 min-w-0',
                activeTab === t.id ? 'bg-surface-3 text-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <span className="block truncate">{t.label} <span className="font-mono text-[10px] opacity-70">{t.n}</span></span>
            </button>
          ))}
        </div>
      </div>

      <Dialog open={!!showUpload} onOpenChange={(o: boolean) => !o && setShowUpload(null)}>
        {showUpload && (
          <DialogContent className="w-[min(92vw,460px)]">
            <DialogHeader>
              <p className="eyebrow flex items-center gap-2">
                <span className="tally" aria-hidden /> Upload
              </p>
              <DialogTitle className="font-display text-xl">{UPLOAD_COPY[showUpload].title}</DialogTitle>
              <DialogDescription>{UPLOAD_COPY[showUpload].text}</DialogDescription>
            </DialogHeader>
            <div className="mt-4">
              <AssetUpload
                key={`${sequenceId}:${showUpload}`}
                allowNarrationReplacement={!!onReplaceNarration && !!sequenceId}
                projectId={projectId}
                type={showUpload}
                onArchive={onArchive}
                onBatchEnd={() => {
                  void cache.invalidateQueries({ queryKey: ['assets', projectId] })
                  void cache.invalidateQueries({ queryKey: ['scenes', projectId] })
                }}
                onVideoSequence={onVideoSequence}
                onUpload={async (file, mediaType, signal, archiveSequence, replaceNarration) => {
                  const asset = await uploadAsset.mutateAsync({ project_id: projectId, type: mediaType, file, signal, narration: replaceNarration || undefined, deferRefresh: !!archiveSequence || showUpload === 'image', sequenceId: archiveSequence || sequenceId })
                  if (!archiveSequence && mediaType === 'video') await insertFirstVideo(asset)
                  if (archiveSequence && mediaType === 'video') {
                    const scenes = scenesOf(cache.getQueryData<Scene[]>(['scenes', projectId]) || [], archiveSequence)
                    await insertScene.mutateAsync({ projectId, scenes, index: scenes.length, input: {
                      narration_text: '', media_type: 'video_clip', video_asset_id: asset.id,
                      audio_duration: asset.duration_seconds || asset.duration || 6.6,
                      metadata: { sub: archiveSequence },
                    } })

                  }
                  if (replaceNarration && mediaType === 'audio' && onReplaceNarration) {
                    signal?.throwIfAborted()
                    const duration = asset.duration ?? asset.duration_seconds
                    if (!duration || !Number.isFinite(duration) || duration <= 0) {
                      throw new Error('Não foi possível ler a duração do áudio. A narração anterior foi preservada.')
                    }
                    await onReplaceNarration({ ...asset, type: 'audio', duration, is_narration: true })
                  } else if (showUpload === 'audio' && isNarrationFilename(file.name)) {
                    const duration = asset.duration ?? (asset as Asset & { duration_seconds?: number }).duration_seconds
                    if (duration && duration > 0) { onNarrationAsset?.({...asset,type:'audio',duration,is_narration:true}); toast.success('Narração ElevenLabs adicionada à timeline.') }
                    else toast.info('Narração identificada, mas não foi possível ler a duração. Confira o arquivo antes de adicioná-lo à timeline.')
                  }
                }}
                onComplete={() => setShowUpload(null)}
              />
            </div>
          </DialogContent>
        )}
      </Dialog>

      {previewAsset && (
        <div ref={previewPanel} className="shrink-0 overflow-hidden"><section className="shrink-0 border-b border-border bg-surface-1 p-3" aria-label="Prévia da mídia">
          <div className="mb-2 flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="eyebrow">Prévia da mídia</p>
              <p className="truncate text-xs text-foreground" title={previewAsset.filename}>{previewAsset.filename}</p>
            </div>
            <button type="button" onClick={() => setPreviewId(null)} className="rounded p-1 text-muted-foreground hover:bg-white/10 hover:text-foreground" aria-label="Fechar prévia da mídia"><X className="h-4 w-4" /></button>
          </div>
          {previewAsset.type === 'audio' ? <audio key={previewAsset.id} src={previewAsset.url} controls autoPlay preload="metadata" className="w-full" aria-label={`Prévia de ${previewAsset.filename}`} /> : <video key={previewAsset.id} src={previewAsset.url} controls autoPlay playsInline preload="metadata" className="h-48 w-full rounded-md bg-black object-contain" aria-label={`Prévia de ${previewAsset.filename}`}>
            Seu navegador não consegue reproduzir este vídeo.
          </video>}
        </section></div>
      )}

      <div ref={libraryGrid} className="p-3">
        {isLoading ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="aspect-[4/3] animate-pulse rounded-lg bg-surface-2" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border py-10 text-center text-[13px] text-muted-foreground">
            {search.trim() ? 'Nenhuma mídia encontrada para essa busca.' : 'Nada aqui ainda.'}
            <br />
            {search.trim() ? 'Tente outro nome ou outra categoria.' : 'Suba clipes e a narração acima.'}
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2"
            onPointerDown={beginSelection}
            onDragStartCapture={event => { if (dragStart.current) event.preventDefault() }}
            onPointerMove={event => moveSelection(event)}
            onPointerUp={event => moveSelection(event, true)}
            onLostPointerCapture={() => { dragStart.current = null; setSelectionBox(null) }}>
            {selectionBox && <div aria-hidden="true" className="pointer-events-none fixed z-40 border border-brand-cyan bg-brand-cyan/15" style={selectionBox} />}
            {filtered.map((asset) => (
              <ContextMenu.Root key={asset.id}>
              <ContextMenu.Trigger asChild disabled={asset.type !== 'video'}>
              <div data-library-id={asset.id} className={cn('relative rounded-lg', selected.includes(asset.id) && 'ring-2 ring-brand-cyan')} onClickCapture={e => { if (selectionMode && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); e.stopPropagation(); toggle(asset.id) } }}>
              {selectionMode && <input type="checkbox" aria-label={`Selecionar ${asset.filename}`} checked={selected.includes(asset.id)} onClick={e => e.stopPropagation()} onChange={() => toggle(asset.id)} className="absolute right-2 top-10 z-20 h-4 w-4 accent-primary" />}
              <AssetCard asset={asset} onFavoriteStart={() => captureFavoriteLayout(asset)} onPreview={(a) => (onPreviewMedia ? onPreviewMedia(a) : setPreviewId(a.id))} onDelete={(a) => { if (a.id === previewId) setPreviewId(null); onPreviewMedia?.(null); deleteAsset.mutate(a) }} onSelect={(a) => { if (a.type === 'video' || a.type === 'image') { if (onPreviewMedia) onPreviewMedia(a); else setPreviewId(a.id) }; onSelectAsset?.(a) }} />
              </div>
              </ContextMenu.Trigger>
              {asset.type === 'video' && <ContextMenu.Portal>
                <ContextMenu.Content className="z-50 min-w-48 rounded-lg border border-border bg-surface-1 p-1 shadow-xl">
                  <ContextMenu.Item className={mediaMenuItem} onSelect={() => void exportClipAudio([asset])}>Exportar áudio</ContextMenu.Item>
                  {selectedAudioMedia.length > 0 && <ContextMenu.Item className={mediaMenuItem}
                    onSelect={() => void exportClipAudio(selectedAudioMedia, true)}>Exportar áudio selecionados</ContextMenu.Item>}
                  <ContextMenu.Item className={mediaMenuItem} onSelect={() => {
                    setSelectionMode(true)
                    setSelected(previous => previous.includes(asset.id) ? previous : [...previous, asset.id])
                    onSelectAsset?.(asset)
                  }}>Selecionar</ContextMenu.Item>
                  <ContextMenu.Item className={mediaMenuItem} disabled={!sequenceId || insertMediaScene.isPending}
                    onSelect={() => void fitClipIntoTimeline(asset)}>Encaixar na timeline</ContextMenu.Item>
                </ContextMenu.Content>
              </ContextMenu.Portal>}
              </ContextMenu.Root>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
