'use client'
import { CINEMA_EFFECTS, type CinemaEffect } from '@/lib/cinemaEffects'
import type { GradientEffect } from '@/lib/sceneEffects'
import {SCENE_FILTERS} from '@/lib/sceneFilters'


// Right-hand properties panel (CapCut-style): edits the clip selected on the timeline.
// Every change shows up in the preview immediately and is exported to CapCut.
import { createContext, useContext, useMemo, useRef, useLayoutEffect, useState } from 'react'
import { gsap } from 'gsap'
import { usePlayhead } from '@/lib/stores/playhead'
import { buildScenePropertyEdits, type ScenePropertyEdit } from '@/lib/editor/sceneEdits'
import {
  Snowflake,
  Clapperboard,
  Image as ImageIcon,
  Music,
  Trash2,
  Eye,
  EyeOff,
  Crosshair,
  Maximize,
  MousePointerClick,
  Pencil,
  Sparkles,
  Ban,
  Scissors,
  SlidersVertical,
  Mic,
  RotateCcw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AdjustmentPresets } from './AdjustmentPresets'
import { PropSlider, NumberField, AnimationParamsControls } from './PropControls'
import { usePatchScene } from '@/lib/hooks/useScenes'
import type { Tracks } from '@/lib/hooks/useTracks'
import { useSelection } from '@/lib/stores/selection'
import { freezePatch, speedPatch, frameHold, buildTimeline, sceneProps, clipRate, formatClock } from '@/lib/timeline'
import {
  ANIMATIONS,
  TRANSITIONS,
  normalizeAnimation,
  normalizeTransition,
  type AnimationId,
  type TransitionId,
} from '@/lib/sync/presets'

import type { Asset, NarrationSegment, Scene } from '@/types/project'
import { cn } from '@/lib/utils'
import { ADJUST_FIELDS, LOOKS, LOOK_BY_ID, ZERO_ADJUST, adjustStyle, matchesLook } from '@/lib/sync/adjust'

interface InspectorProps {
  projectId: string
  scenes: Scene[]
  assets: Asset[]
  narrationTrack: NarrationSegment[]
  tracks: Tracks
  onEditScene: (scene: Scene) => void
}

const pct = (v: number) => `${Math.round(v * 100)}%`
const times = (v: number) => `${v.toFixed(2)}×`

function Header({ icon, eyebrow, title, onDelete, hidden, onToggleVisibility, visibilityTarget = 'overlay' }: { icon: React.ReactNode; eyebrow: string; title: string; onDelete?: () => void; hidden?: boolean; onToggleVisibility?: () => void; visibilityTarget?: string }) {
  return (
    <div className="flex items-start gap-2.5 border-b border-border px-4 py-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-2 text-primary" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="eyebrow truncate !text-[9px] !tracking-[0.12em]" title={eyebrow}>
          {eyebrow}
        </p>
        <h2 className="truncate font-display text-[14px] font-bold leading-tight" title={title}>
          {title}
        </h2>
      </div>
      {onToggleVisibility && (
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8"
          onClick={onToggleVisibility} aria-label={hidden ? `Mostrar ${visibilityTarget}` : `Ocultar ${visibilityTarget}`}
          title={hidden ? `Mostrar ${visibilityTarget}` : `Ocultar ${visibilityTarget}`}>
          {hidden ? <EyeOff /> : <Eye />}
        </Button>
      )}
      {onDelete && (
        <Button variant="ghost" size="icon" className="h-8 w-8 hover:text-destructive" onClick={onDelete} aria-label="Excluir da timeline">
          <Trash2 />
        </Button>
      )}
    </div>
  )
}

const GroupContext = createContext<{active: string | null; setActive: (title: string | null) => void}>({active: 'Vídeo', setActive: () => {}})

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const {active, setActive} = useContext(GroupContext)
  const open = active === title
  const panel = useRef<HTMLDivElement>(null)
  const previous = useRef(open)
  useLayoutEffect(() => {
    const el = panel.current
    if (!el) return
    const target = open ? 'auto' : 0
    if (previous.current === open || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.set(el, {height:target})
    } else {
      gsap.to(el, {height:target, duration:0.16, ease:'power2.out', overwrite:true})
    }
    previous.current = open
    return () => { gsap.killTweensOf(el) }
  }, [open])
  return (
    <section className="rounded-xl border border-border bg-surface-1/50">
      <h3><button type="button" aria-expanded={open} onClick={()=>setActive(open ? null : title)} className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-primary">
        <span className="eyebrow">{title}</span>
        <span aria-hidden="true" className={open ? 'rotate-180 transition-transform motion-reduce:transition-none' : 'transition-transform motion-reduce:transition-none'}>⌄</span>
      </button></h3>
      <div ref={panel} aria-hidden={!open} className="overflow-hidden" inert={!open}>
        <div className="space-y-3 border-t border-border px-3 pb-4 pt-3">{children}</div>
      </div>
    </section>
  )
}

function Chip({ selected, onClick, children, title }: { selected: boolean; onClick: () => void; children: React.ReactNode; title?: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onClick}
      title={title}
      className={cn(
        'flex cursor-pointer items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-[11.5px] font-medium transition-colors duration-150',
        selected ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-surface-2 text-muted-foreground hover:border-foreground/25 hover:text-foreground'
      )}
    >
      {children}
    </button>
  )
}

export function Inspector(props: InspectorProps) {
  const items = useSelection(s => s.selectedItems)
  const [active, setActive] = useState<string | null>('Vídeo')
  if (items.length <= 1) return <GroupContext.Provider value={{active, setActive}}><InspectorSingle {...props} /></GroupContext.Provider>
  return <GroupContext.Provider value={{active, setActive}}><div className="h-full overflow-y-auto"><div className="p-3 text-sm font-semibold">{items.length} itens selecionados</div>{items.map(item => <div key={`${item.kind}:${item.id}`} className="h-[400px] border-t border-border"><InspectorSingle {...props} overrideSelection={item} /></div>)}</div></GroupContext.Provider>
}

function InspectorSingle({ projectId, scenes, assets, narrationTrack, tracks, onEditScene, overrideSelection }: InspectorProps & { overrideSelection?: NonNullable<import('@/lib/stores/selection').Selection> }) {
  const { selection: rawSelection, select, allScenes, selectedItems } = useSelection()
  const patchScene = usePatchScene(projectId)
  const timeline = useMemo(() => buildTimeline(scenes, assets), [scenes, assets])
  const applyChanges = (edits: ScenePropertyEdit[]) => {
    if (!edits.length) return
    window.dispatchEvent(new CustomEvent('scene-properties-edit', { detail: { projectId, subId: tracks.sub.id, edits } }))
    for (const edit of edits) patchScene(edit.id, edit.after)
  }
  const changeSpeed = (ids: string[], speed: number | null) => {
    const targets = new Set(ids)
    applyChanges(timeline.filter(item => item.videoAsset && targets.has(item.scene.id)).flatMap(item =>
      buildScenePropertyEdits([item.scene], [item.scene.id], speedPatch(item, speed))))
  }
  const assetById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets])

  // selection from another subproject (or deleted) → show the empty state
  const selection = (() => {
    const sel = overrideSelection || rawSelection
    if (!sel) return null
    const ok =
      sel.kind === 'scene'
        ? timeline.some((t) => t.scene.id === sel.id)
        : sel.kind === 'overlay'
          ? tracks.overlays.some((o) => o.id === sel.id)
          : sel.kind === 'audio'
            ? tracks.audioClips.some((c) => c.id === sel.id)
            : sel.kind === 'adjust'
              ? tracks.adjustments.some((c) => c.id === sel.id)
            : sel.kind === 'asset'
              ? assetById.has(sel.id)
              : !!narrationTrack[Number(sel.id)]
    return ok ? sel : null
  })()

  // ---- Nothing selected --------------------------------------------------------
  if (!selection) {
    return (
      <div className="flex h-full flex-col">
        <Header icon={<MousePointerClick className="h-4 w-4" />} eyebrow="Propriedades" title="Nada selecionado" />
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-[12.5px] leading-relaxed text-muted-foreground">
            <p>Clique num clipe da timeline pra editar velocidade, animação, escala, posição, opacidade e volume.</p>
            <ul className="space-y-2">
              <li>
                <b className="text-foreground">Arraste da biblioteca</b> → faixa Mídia insere cena, Sobrepor cria camada, Áudio adiciona música/SFX.
              </li>
              <li>
                <b className="text-foreground">Ajuste</b> (+ no topo da timeline) põe um filtro sobre os vídeos.
              </li>
              <li>
                <b className="text-foreground">Arraste a agulha</b> ou a régua pra navegar.
              </li>
              <li>
                <b className="text-foreground">Arraste uma cena</b> pra reordenar · duplo clique abre o editor.
              </li>
              <li>
                <kbd className="rounded border border-border bg-surface-2 px-1 font-mono text-[10px]">Espaço</kbd> play/pause ·{' '}
                <kbd className="rounded border border-border bg-surface-2 px-1 font-mono text-[10px]">Del</kbd> exclui o selecionado
              </li>
            </ul>
          </div>
      </div>
    )
  }

  // ---- Asset (bulk edit all scenes using this asset) -------------------------
  if (selection.kind === 'asset') {
    const asset = assetById.get(selection.id)
    if (!asset) return null
    const affectedScenes = timeline.filter((t) => 
      t.videoAsset?.id === asset.id || t.imageAsset?.id === asset.id
    )
    if (affectedScenes.length === 0) {
      return (
        <div className="flex h-full flex-col">
          <Header 
            icon={asset.type === 'video' ? <Clapperboard className="h-4 w-4" /> : <ImageIcon className="h-4 w-4" />} 
            eyebrow="Asset" 
            title={asset.filename} 
          />
          <div className="p-4 text-[12.5px] text-muted-foreground">
            Este asset não é usado em nenhuma cena desta linha do tempo.
          </div>
        </div>
      )
    }
    
    const isVideo = asset.type === 'video'
    const setAssetSpeed = (speed: number | null) => changeSpeed(affectedScenes.map(item => item.scene.id), speed)
    const firstScene = affectedScenes[0].scene
    const firstProps = sceneProps(firstScene)
    const defaultVolume = 1
    
    // Bulk update all affected scenes
    const setBulk = (patch: Record<string, unknown>) => {
      affectedScenes.forEach(({ scene }) => {
        patchScene(scene.id, { metadata: { ...(scene.metadata || {}), ...patch } })
      })
    }
    
    return (
      <div className="flex h-full flex-col">
        <Header
          icon={isVideo ? <Clapperboard className="h-4 w-4" /> : <ImageIcon className="h-4 w-4" />}
          eyebrow={`Asset · ${affectedScenes.length} cena(s)`}
          title={asset.filename}
        />
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-4">
          <p className="text-[12px] text-muted-foreground">
            Ajustes aplicados a todas as {affectedScenes.length} cena(s) que usam este asset.
          </p>
          
          {isVideo && (
            <Group title="Vídeo">
              <SlowMotionControls speed={firstProps.speed ?? 1} onChange={setAssetSpeed} />
              <PropSlider
                label="Velocidade"
                value={firstProps.speed ?? 1}
                min={0.25}
                max={4}
                step={0.05}
                format={(v) => `${times(v)}`}
                onChange={(v) => setAssetSpeed(Math.round(v * 100) / 100)}
                onReset={() => setAssetSpeed(null)}
                hint={`Aplica a todas as ${affectedScenes.length} cenas com este vídeo`}
              />
              <PropSlider
                label="Volume do clipe"
                value={firstProps.volume ?? defaultVolume}
                min={0}
                max={1}
                step={0.01}
                format={pct}
                onChange={(v) => setBulk({ volume: Math.round(v * 100) / 100 })}
                onReset={() => setBulk({ volume: null })}
                hint={`Aplica a todas as ${affectedScenes.length} cenas`}
              />
            </Group>
          )}

          <Group title="Transformar">
            <PropSlider
              label="Escala (Zoom)"
              value={firstProps.scale ?? 1}
              min={0.5}
              max={3}
              step={0.01}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => setBulk({ scale: Math.round(v * 100) / 100 })}
              onReset={() => setBulk({ scale: null })}
              hint={`Zoom aplicado em todas as ${affectedScenes.length} cenas`}
            />
            <PropSlider
              label="Posição X"
              value={firstProps.x ?? 0}
              min={-1}
              max={1}
              step={0.01}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => setBulk({ x: Math.round(v * 100) / 100 })}
              onReset={() => setBulk({ x: null })}
              hint="Mover horizontal: -100% (esquerda) a +100% (direita)"
            />
            <PropSlider
              label="Posição Y"
              value={firstProps.y ?? 0}
              min={-1}
              max={1}
              step={0.01}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => setBulk({ y: Math.round(v * 100) / 100 })}
              onReset={() => setBulk({ y: null })}
              hint="Mover vertical: -100% (baixo) a +100% (cima)"
            />
            <PropSlider
              label="Rotação"
              value={firstProps.rotation ?? 0}
              min={-180}
              max={180}
              step={1}
              format={(v) => `${v}°`}
              onChange={(v) => setBulk({ rotation: v })}
              onReset={() => setBulk({ rotation: null })}
              hint="Girar o vídeo em graus"
            />
          </Group>
        </div>
      </div>
    )
  }

  // ---- Scene (main track) --------------------------------------------------------
  if (selection.kind === 'scene') {
    const item = timeline.find((t) => t.scene.id === selection.id)
    if (!item) return null
    const scene = item.scene
    const props = sceneProps(scene)
    const media = item.videoAsset || item.imageAsset
    const isVideo = !!item.videoAsset
    const animation = normalizeAnimation(scene.animation_type)
    const transition = normalizeTransition(scene.transition_in)
    const autoRate = clipRate(item.videoAsset?.duration, item.duration)
    const selectedSceneIds = selectedItems.filter(item => item.kind === 'scene').map(item => item.id)
    const targetIds = allScenes ? timeline.map(t => t.scene.id) : selectedSceneIds.includes(scene.id) ? selectedSceneIds : [scene.id]
    const editScene = (_id: string, patch: Partial<Scene>) => {
      const edits = buildScenePropertyEdits(timeline.map(t => t.scene), targetIds, patch)
      applyChanges(edits)
    }
    const setMeta = (patch: Record<string, unknown>) => editScene(scene.id, { metadata: patch })
    const hold = frameHold(scene, item.duration)
    const setHold = (seconds: number) => {
      const patch = freezePatch(item, usePlayhead.getState().time, seconds)
      applyChanges(buildScenePropertyEdits([scene], [scene.id], patch))
    }
    const consumed = (item.duration - (hold?.duration ?? 0)) * item.rate
    const clipLen = item.videoAsset?.duration || 0
    const defaultVolume = 1

    return (
      <div className="flex h-full flex-col">
          <Header
            icon={isVideo ? <Clapperboard className="h-4 w-4" /> : <ImageIcon className="h-4 w-4" />}
            eyebrow={targetIds.length > 1 ? `${targetIds.length} cenas selecionadas` : `Cena ${String(item.index + 1).padStart(2, '0')} · ${formatClock(item.start)} → ${formatClock(item.start + item.duration)}`}
            title={media?.filename || scene.narration_text}
          />
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-4">
          {isVideo && (
            <Group title="Vídeo">
              <button type="button" aria-pressed={!!hold} onClick={() => {
                  if (hold) setHold(0)
                  else window.dispatchEvent(new CustomEvent('editor:freeze-frame', {
                    detail: { projectId, subId: tracks.sub.id, sceneId: scene.id, time: usePlayhead.getState().time },
                  }))
                }}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-border px-2 py-2 text-xs hover:bg-surface-3 aria-pressed:border-primary aria-pressed:text-primary">
                <Snowflake className="h-4 w-4" /> {hold ? 'Descongelar quadro' : 'Congelar quadro'}
              </button>
              {hold && <PropSlider label="Duração do congelamento" value={hold.duration} min={0.1} max={15} step={0.1}
                format={v => v.toFixed(1) + ' s'} onChange={setHold} onReset={() => setHold(2)} />}
              <SlowMotionControls speed={props.speed ?? 1} onChange={speed => changeSpeed(targetIds, speed)} />
              <PropSlider
                label="Velocidade"
                value={item.rate}
                min={0.25}
                max={4}
                step={0.05}
                format={(v) => `${times(v)}${item.manualSpeed ? '' : ' (auto)'}`}
                onChange={(v) => changeSpeed(targetIds, Math.round(v * 100) / 100)}
                onReset={item.manualSpeed ? () => changeSpeed(targetIds, null) : undefined}
                hint={
                  clipLen && consumed > clipLen + 0.05
                    ? `Usa ${consumed.toFixed(1)}s de um clipe de ${clipLen.toFixed(1)}s — o último frame é segurado.`
                    : item.manualSpeed
                      ? `Cena com ${item.duration.toFixed(1)}s, limitada ao fim do vídeo nesta velocidade.`
                      : `Automático: ${times(autoRate)} — desacelera clipes um pouco curtos.`
                }
              />
              <PropSlider
                label="Volume do clipe"
                value={props.volume ?? defaultVolume}
                min={0}
                max={1}
                step={0.01}
                format={pct}
                onChange={(v) => setMeta({ volume: Math.round(v * 100) / 100 })}
                onReset={props.volume !== undefined ? () => setMeta({ volume: null }) : undefined}
                hint={props.volume === undefined && narrationTrack.length ? 'Áudio original silenciado nos trechos com narração.' : scene.metadata?.speech_mute_analysis ? 'Falas silenciadas automaticamente; ambiente preservado nas pausas.' : undefined}
              />
            </Group>
          )}

          <Group title="Transições">
            {item.index > 0 ? (
              <div role="radiogroup" aria-label="Transição de entrada" className="grid grid-cols-2 gap-1.5">
                <Chip selected={transition === 'cut'} onClick={() => editScene(scene.id, { transition_in: 'cut' })}>
                  <Scissors className="h-3 w-3" aria-hidden /> Corte seco
                </Chip>
                {TRANSITIONS.map((t) => (
                  <Chip
                    key={t.id}
                    selected={transition === t.id}
                    title={t.hint}
                    onClick={() => editScene(scene.id, { transition_in: t.id as TransitionId })}
                  >
                    {t.label}
                  </Chip>
                ))}
              </div>
            ) : <p className="text-xs text-muted-foreground">A transição de entrada se aplica a partir da segunda cena.</p>}
          </Group>

          <Group title="Transformar">
            <PropSlider
              label="Escala (Zoom)"
              value={props.scale ?? 1}
              min={0.5}
              max={3}
              step={0.01}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => setMeta({ scale: Math.round(v * 100) / 100 })}
              onReset={props.scale !== undefined ? () => setMeta({ scale: null }) : undefined}
              hint="Zoom in (>100%) ou zoom out (<100%)"
            />
            <PropSlider
              label="Posição X"
              value={props.x ?? 0}
              min={-1}
              max={1}
              step={0.01}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => setMeta({ x: Math.round(v * 100) / 100 })}
              onReset={props.x !== undefined ? () => setMeta({ x: null }) : undefined}
              hint="Mover horizontal: -100% (esquerda) a +100% (direita)"
            />
            <PropSlider
              label="Posição Y"
              value={props.y ?? 0}
              min={-1}
              max={1}
              step={0.01}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => setMeta({ y: Math.round(v * 100) / 100 })}
              onReset={props.y !== undefined ? () => setMeta({ y: null }) : undefined}
              hint="Mover vertical: -100% (baixo) a +100% (cima)"
            />
            <PropSlider
              label="Rotação"
              value={props.rotation ?? 0}
              min={-180}
              max={180}
              step={1}
              format={(v) => `${v}°`}
              onChange={(v) => setMeta({ rotation: v })}
              onReset={props.rotation !== undefined ? () => setMeta({ rotation: null }) : undefined}
              hint="Girar o vídeo em graus"
            />
          </Group>

          <Group title="Filtros">
            <div className="grid grid-cols-2 gap-2">{SCENE_FILTERS.map(filter=><button type="button" key={filter.id} title={filter.description} aria-pressed={(scene.metadata?.scene_filter?.id||'none')===filter.id} onClick={()=>setMeta({scene_filter:{id:filter.id,intensity:scene.metadata?.scene_filter?.intensity??1}})} className={`rounded-md border px-2 py-2 text-xs transition-colors ${(scene.metadata?.scene_filter?.id||'none')===filter.id?'border-primary bg-primary/10 text-primary':'border-border bg-surface-0 text-muted-foreground hover:text-foreground'}`}>{filter.name}</button>)}</div>
            {scene.metadata?.scene_filter?.id&&scene.metadata.scene_filter.id!=='none'&&<PropSlider label="Intensidade do filtro" value={scene.metadata.scene_filter.intensity??1} min={0} max={1} step={.01} format={pct} onChange={v=>setMeta({scene_filter:{...scene.metadata.scene_filter,intensity:v}})}/>}
          </Group>
          <Group title="Efeitos"><CinemaControls effects={scene.metadata?.cinema_effects} onChange={effects => setMeta({ cinema_effects: effects })} /></Group>
          <Group title="Degradê"><GradientControls gradient={scene.metadata?.gradient} gradients={scene.metadata?.gradients} onChange={setMeta} /></Group>
          <Group title="Vinheta">
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!!scene.metadata?.vignette?.enabled} onChange={e=>setMeta({vignette:{...scene.metadata?.vignette,enabled:e.target.checked}})}/>Escurecer bordas</label>
            {scene.metadata?.vignette?.enabled&&<div className="space-y-3">
              <PropSlider label="Intensidade" value={scene.metadata?.vignette?.intensity??.5} min={0} max={1} step={.01} format={pct} onChange={v=>setMeta({vignette:{...scene.metadata?.vignette,intensity:v}})}/>
              <PropSlider label="Área central preservada" value={scene.metadata?.vignette?.softness??.5} min={0} max={1} step={.01} format={pct} onChange={v=>setMeta({vignette:{...scene.metadata?.vignette,softness:v}})}/>
            </div>}
          </Group>
          <Group title="Animação">
            <div role="radiogroup" aria-label="Animação do clipe" className="grid grid-cols-2 gap-1.5">
              <Chip selected={animation === 'none'} onClick={() => editScene(scene.id, { animation_type: 'none' })}>
                <Ban className="h-3 w-3" aria-hidden /> Nenhuma
              </Chip>
              {ANIMATIONS.map((a) => (
                <Chip
                  key={a.id}
                  selected={animation === a.id}
                  title={a.hint}
                  onClick={() => editScene(scene.id, { animation_type: a.id as AnimationId })}
                >
                  <Sparkles className="h-3 w-3" aria-hidden /> {a.label}
                </Chip>
              ))}
            </div>
            <AnimationParamsControls value={props.anim} disabled={animation === 'none'} onChange={(anim) => setMeta({ anim })} />
          </Group>



          <Button variant="outline" className="w-full" onClick={() => onEditScene(scene)}>
            <Pencil /> Editor completo da cena
          </Button>
        </div>
      </div>
    )
  }

  // ---- Overlay (image / video / text layer) ---------------------------------------------
  if (selection.kind === 'overlay') {
    // Check if it's in text overlays or image overlays
    const o = tracks.overlays.find((x) => x.id === selection.id) || tracks.imageOverlays.find((x) => x.id === selection.id)
    if (!o) return null
    const a = assetById.get(o.asset_id)
    const isImageOverlay = tracks.imageOverlays.some((x) => x.id === selection.id)
    
    // Detect grouped overlays (same asset, same duration, same scale, different Y)
    const targetList = isImageOverlay ? tracks.imageOverlays : tracks.overlays
    const groupedOverlay = targetList.find(
      (x) => 
        x.id !== o.id && 
        x.asset_id === o.asset_id && 
        Math.abs(x.duration - o.duration) < 0.01 &&
        Math.abs(x.scale - o.scale) < 0.01 &&
        x.start === o.start &&
        x.x === o.x
    )
    
    const set = (patch: Partial<typeof o>) => {
      // Update primary overlay
      if (isImageOverlay) tracks.updateImageOverlay(o.id, patch)
      else tracks.updateOverlay(o.id, patch)
      

    }
    
    const remove = () => {
      if (isImageOverlay) {
        tracks.removeImageOverlay(o.id)
        if (groupedOverlay) tracks.removeImageOverlay(groupedOverlay.id)
      } else {
        tracks.removeOverlay(o.id)
        if (groupedOverlay) tracks.removeOverlay(groupedOverlay.id)
      }
      select(null)
    }
    const maxDur = o.kind === 'video' && a?.duration ? a.duration / (o.speed || 1) : undefined
    return (
      <div className="flex h-full flex-col">
        <Header
          icon={o.kind === 'text' ? <ImageIcon className="h-4 w-4" /> : o.kind === 'video' ? <Clapperboard className="h-4 w-4" /> : <ImageIcon className="h-4 w-4" />}
          eyebrow={`${isImageOverlay ? 'Overlay' : 'Sobrepor'} · ${formatClock(o.start)} → ${formatClock(o.start + o.duration)}`}
          hidden={o.hidden}
          onToggleVisibility={() => set({ hidden: !o.hidden })}
          title={o.kind === 'text' ? (o.auto_caption ? 'Legenda' : 'Barra de texto') : (a?.filename || 'Mídia removida')}
          onDelete={remove}
        />
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-4">
          {o.kind !== 'text' && <Group title="Predefinições">
            <div className="flex flex-col gap-2">
              <button type="button" className="rounded border border-border p-2 text-xs" onClick={() => {
                const { opacity, x, y, scale, brightness, contrast, saturation, blend_mode, animation_loop, animation_duration, start, duration } = o
                try {
                  localStorage.setItem('arsenal.overlayPreset.v1', JSON.stringify({
                    opacity, x, y, scale, brightness, contrast, saturation, blend_mode, animation_loop, animation_duration, start, duration,
                  }))
                  window.alert('Predefinição salva neste navegador.')
                } catch {
                  window.alert('Não foi possível salvar a predefinição.')
                }
              }}>Salvar predefinição</button>
              <button type="button" className="rounded border border-border p-2 text-xs" onClick={() => {
                try {
                  const saved = localStorage.getItem('arsenal.overlayPreset.v1')
                  if (!saved) return window.alert('Salve uma predefinição primeiro.')
                  const { opacity, x, y, scale, brightness, contrast, saturation, blend_mode, animation_loop, animation_duration, start, duration } = JSON.parse(saved)
                  if (![opacity, x, y, scale, start, duration].every(Number.isFinite) || start < 0 || duration <= 0) throw new Error()
                  set({
                    opacity, x, y, scale, brightness, contrast, saturation, blend_mode, animation_loop, animation_duration,
                    start, duration: maxDur ? Math.min(duration, maxDur) : duration,
                  })
                } catch {
                  window.alert('Não foi possível carregar a predefinição.')
                }
              }}>Carregar predefinição</button>
            </div>
          </Group>}
          {o.kind === 'text' ? (
            <>
              <Group title="Conteúdo">
                <div className="space-y-2">
                  <label className="text-[11px] font-medium text-foreground/85">Texto</label>
                  <textarea
                    value={o.text_content || ''}
                    onChange={(e) => set({ text_content: e.target.value })}
                    className="w-full rounded-md border border-border bg-surface-0 px-2 py-1.5 text-[12px] text-foreground focus:border-primary focus:outline-none resize-none"
                    rows={3}
                    placeholder="Digite o texto aqui..."
                  />
                </div>
              </Group>

              <Group title="Posição do texto">
                <PropSlider label="Posição X" value={o.x || 0} min={-1} max={1} step={0.01} format={pct} onChange={v => set({x:v,y:o.auto_caption||o.text_style?.manual_position?o.y:(o.y<0?0.85:-0.85),text_style:{...o.text_style,manual_position:true}})} />
                <PropSlider label="Posição Y" value={o.auto_caption||o.text_style?.manual_position?o.y:(o.y<0?0.85:-0.85)} min={-1} max={1} step={0.01} format={pct} onChange={v => set({y:v,text_style:{...o.text_style,manual_position:true}})} />
                <Button size="sm" variant="outline" onClick={()=>set({x:0,y:0,text_style:{...o.text_style,manual_position:true}})}>Centralizar texto</Button>
              </Group>
              <Group title="Estilo de texto">
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-foreground/85">Fonte</label>
                    <select
                      value={o.text_style?.font_family || 'Arial'}
                      onChange={(e) => set({ text_style: { ...o.text_style, font_family: e.target.value } })}
                      className="w-full rounded-md border border-border bg-surface-0 px-2 py-1 text-[12px] text-foreground focus:border-primary focus:outline-none"
                    >
                      <option value="Arial">Arial</option>
                      <option value="Helvetica">Helvetica</option>
                      <option value="Times New Roman">Times New Roman</option>
                      <option value="Courier New">Courier New</option>
                      <option value="Georgia">Georgia</option>
                      <option value="Verdana">Verdana</option>
                      <option value="Impact">Impact</option>
                    </select>
                  </div>

                  <PropSlider 
                    label="Tamanho" 
                    value={o.text_style?.font_size || 16} 
                    min={10} 
                    max={48} 
                    step={1} 
                    format={(v) => `${v}px`}
                    onChange={(v) => set({ text_style: { ...o.text_style, font_size: v } })}
                  />

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-foreground/85">Peso</label>
                    <select
                      value={o.text_style?.font_weight || 'bold'}
                      onChange={(e) => set({ text_style: { ...o.text_style, font_weight: e.target.value as any } })}
                      className="w-full rounded-md border border-border bg-surface-0 px-2 py-1 text-[12px] text-foreground focus:border-primary focus:outline-none"
                    >
                      <option value="normal">Normal</option>
                      <option value="bold">Negrito</option>
                      <option value="bolder">Extra Negrito</option>
                      <option value="lighter">Leve</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-foreground/85">Alinhamento</label>
                    <select
                      value={o.text_style?.alignment || 'center'}
                      onChange={(e) => set({ text_style: { ...o.text_style, alignment: e.target.value as any } })}
                      className="w-full rounded-md border border-border bg-surface-0 px-2 py-1 text-[12px] text-foreground focus:border-primary focus:outline-none"
                    >
                      <option value="left">Esquerda</option>
                      <option value="center">Centro</option>
                      <option value="right">Direita</option>
                    </select>
                  </div>

                  <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!o.text_style?.border_enabled} onChange={e=>set({text_style:{...o.text_style,border_enabled:!e.target.checked}})}/>Sem borda</label>
                  {o.text_style?.border_enabled&&<div className="space-y-2 rounded-md border border-border p-2">
                    <label className="block text-xs">Cor da borda<input type="color" value={o.text_style?.border_color||'#000000'} onChange={e=>set({text_style:{...o.text_style,border_color:e.target.value}})} className="mt-1 h-8 w-full rounded border border-border"/></label>
                    <PropSlider label="Espessura da borda" value={o.text_style?.border_width??1} min={.5} max={6} step={.5} format={v=>`${v}px`} onChange={v=>set({text_style:{...o.text_style,border_width:v}})}/>
                  </div>}
                  <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={o.text_style?.background_opacity===0} onChange={e=>set({text_style:{...o.text_style,background_opacity:e.target.checked?0:1}})} />Sem Fundo</label>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-foreground/85">Cor do texto</label>
                      <input
                        type="color"
                        value={o.text_style?.color || '#FFFFFF'}
                        onChange={(e) => set({ text_style: { ...o.text_style, color: e.target.value } })}
                        className="h-8 w-full rounded-md border border-border bg-surface-0 cursor-pointer"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-foreground/85">Cor de fundo</label>
                      <input
                        type="color"
                        value={o.text_style?.background_color || '#000000'}
                        onChange={(e) => set({ text_style: { ...o.text_style, background_color: e.target.value } })}
                        className="h-8 w-full rounded-md border border-border bg-surface-0 cursor-pointer"
                      />
                    </div>
                  </div>

                  <PropSlider 
                    label="Espaçamento interno" 
                    value={o.text_style?.padding || 20} 
                    min={8} 
                    max={60} 
                    step={2} 
                    format={(v) => `${v}px`}
                    onChange={(v) => set({ text_style: { ...o.text_style, padding: v } })}
                  />
                </div>
              </Group>

              <Group title="Aparência">
                <PropSlider label="Opacidade" value={o.opacity} min={0} max={1} step={0.01} format={pct} onChange={(v) => set({ opacity: v })} onReset={o.opacity !== 1 ? () => set({ opacity: 1 }) : undefined} />
              </Group>
            </>
          ) : (
            <>
              <Group title="Transformar">
                {o.assembly_bar && <PropSlider label="Altura da faixa" value={o.assembly_bar_custom_height ?? o.assembly_bar_height ?? 0.08} min={0.01} max={0.5} step={0.005} format={pct} onChange={(v) => set({ assembly_bar_custom_height: v })} onReset={() => set({ assembly_bar_custom_height: undefined })} />}
                {o.assembly_bar && <PropSlider label="Enquadramento da imagem" value={o.crop_position_y ?? 0} min={0} max={1} step={0.01} format={pct} onChange={(v) => set({ crop_position_y: v })} onReset={() => set({ crop_position_y: 0 })} />}
                <PropSlider label="Escala" value={o.scale} min={0.05} max={3} step={0.01} format={pct} onChange={(v) => set({ scale: v })} onReset={o.scale !== 1 ? () => set({ scale: 1 }) : undefined} />
                <PropSlider label="Posição X" value={o.x} min={-1.5} max={1.5} step={0.005} format={(v) => (v * 50).toFixed(1) + '%'} onChange={(v) => set({ x: v })} onReset={o.x ? () => set({ x: 0 }) : undefined} />
                <PropSlider label="Posição Y" value={o.y} min={-1.5} max={1.5} step={0.005} format={(v) => (v * 50).toFixed(1) + '%'} onChange={(v) => set({ y: v })} onReset={o.y ? () => set({ y: 0 }) : undefined} />
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" size="sm" onClick={() => set({ x: 0, y: 0 })}>
                    <Crosshair /> Centralizar
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => set({ x: 0, y: 0, scale: 1 })}>
                    <Maximize /> Encaixar
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">Dica: arraste a camada direto no monitor pra posicionar.</p>
              </Group>

              <Group title="Aparência">
                <PropSlider label="Opacidade" value={o.opacity} min={0} max={1} step={0.01} format={pct} onChange={(v) => set({ opacity: v })} onReset={o.opacity !== 1 ? () => set({ opacity: 1 }) : undefined} />
                
                <PropSlider 
                  label="Brilho" 
                  value={o.brightness ?? 0} 
                  min={-100} 
                  max={100} 
                  step={1} 
                  format={(v) => `${v > 0 ? '+' : ''}${v}%`}
                  onChange={(v) => set({ brightness: v })} 
                  onReset={o.brightness !== undefined ? () => set({ brightness: undefined }) : undefined}
                  hint="Ajusta o brilho da imagem/vídeo"
                />
                
                <PropSlider 
                  label="Contraste" 
                  value={o.contrast ?? 0} 
                  min={-100} 
                  max={100} 
                  step={1} 
                  format={(v) => `${v > 0 ? '+' : ''}${v}%`}
                  onChange={(v) => set({ contrast: v })} 
                  onReset={o.contrast !== undefined ? () => set({ contrast: undefined }) : undefined}
                  hint="Ajusta o contraste da imagem/vídeo"
                />
                
                <PropSlider 
                  label="Saturação" 
                  value={o.saturation ?? 0} 
                  min={-100} 
                  max={100} 
                  step={1} 
                  format={(v) => `${v > 0 ? '+' : ''}${v}%`}
                  onChange={(v) => set({ saturation: v })} 
                  onReset={o.saturation !== undefined ? () => set({ saturation: undefined }) : undefined}
                  hint="Ajusta a saturação das cores"
                />
                
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-foreground/85">Modo de Mesclagem</label>
                  <select
                    value={o.blend_mode || 'normal'}
                    onChange={(e) => set({ blend_mode: e.target.value as any })}
                    className="w-full rounded-md border border-border bg-surface-0 px-2 py-1 text-[12px] text-foreground focus:border-primary focus:outline-none"
                  >
                    <option value="normal">Normal</option>
                    <option value="multiply">Multiply (Escurecer)</option>
                    <option value="screen">Screen (Clarear)</option>
                    <option value="overlay">Overlay</option>
                    <option value="soft-light">Soft Light</option>
                    <option value="hard-light">Hard Light</option>
                    <option value="darken">Darken (Mais escuro)</option>
                    <option value="lighten">Lighten (Mais claro)</option>
                  </select>
                  <p className="text-[11px] text-muted-foreground">
                    {o.blend_mode === 'multiply' && "Escurece o vídeo de fundo"}
                    {o.blend_mode === 'darken' && "Mantém apenas as partes mais escuras"}
                    {o.blend_mode === 'screen' && "Clareia o vídeo de fundo"}
                    {(o.blend_mode === 'normal' || !o.blend_mode) && "Mesclagem padrão"}
                  </p>
                </div>
              </Group>

              {o.kind === 'video' && (
                <Group title="Vídeo">
                  <div className="space-y-2">
                    <label className="text-[11px] font-medium text-foreground/85">Asset Favorito</label>
                    <select
                      value={o.asset_id}
                      onChange={(e) => set({ asset_id: e.target.value })}
                      className="w-full rounded-md border border-border bg-surface-0 px-2 py-1.5 text-[12px] text-foreground focus:border-primary focus:outline-none"
                    >
                      {(() => {
                        // Include both type='video' and type='asset' that are actually videos
                        const favorited = assets.filter(a => {
                          const isVideo = a.type === 'video' || (a.type === 'asset' && a.kind === 'video')
                          return isVideo && a.is_favorite
                        })
                        console.log('[Inspector] Favorited videos:', favorited.map(v => ({
                          id: v.id,
                          filename: v.filename,
                          type: v.type,
                          kind: v.kind,
                          is_favorite: v.is_favorite
                        })))
                        return favorited.map((asset) => (
                          <option key={asset.id} value={asset.id}>
                            {asset.filename}
                          </option>
                        ))
                      })()}
                    </select>
                    <p className="text-[11px] text-muted-foreground">
                      Escolha outro vídeo favorito para esta overlay
                    </p>
                  </div>
                  <PropSlider 
                    label="Volume" 
                    value={o.volume} 
                    min={0} 
                    max={2} 
                    step={0.05} 
                    format={pct} 
                    onChange={(v) => set({ volume: v })} 
                    onReset={o.volume !== 0 ? () => set({ volume: 0 }) : undefined}
                    hint={o.volume === 0 ? "Silenciado (padrão para overlays)" : o.volume > 1 ? "Amplificado" : "Normal"}
                  />
                  <PropSlider 
                    label="Velocidade" 
                    value={o.speed} 
                    min={0.25} 
                    max={4} 
                    step={0.05} 
                    format={times} 
                    onChange={(v) => set({ speed: v })} 
                    onReset={o.speed !== 1 ? () => set({ speed: 1 }) : undefined}
                    hint={maxDur ? `Duração máxima: ${maxDur.toFixed(1)}s` : undefined}
                  />
                </Group>
              )}
            </>
          )}

          <Group title="Animação contínua">
            <select aria-label="Animação contínua" value={o.animation_loop || 'none'} onChange={e => set({ animation_loop: e.target.value as typeof o.animation_loop })} className="w-full rounded-md border border-border bg-surface-0 px-2 py-1 text-[12px] text-foreground">
              <option value="none">Nenhuma</option><option value="pulse">Pulsar</option><option value="horizontal">Movimento horizontal</option><option value="vertical">Movimento vertical</option><option value="diagonal">Movimento diagonal</option><option value="zoom-out">Zoom para fora</option>
            </select>
            {o.animation_loop && o.animation_loop !== 'none' && <PropSlider label="Velocidade (duração do ciclo)" value={o.animation_duration ?? 2} min={0.5} max={10} step={0.1} format={v => `${v.toFixed(1)}s`} onChange={v => set({ animation_duration: v })} hint="Menos segundos deixam a animação mais rápida." />}
          </Group>

          {o.kind === 'video' && (
            <Group title="Vídeo">
              <PropSlider
                label="Velocidade"
                value={o.speed}
                min={0.25}
                max={4}
                step={0.05}
                format={times}
                onChange={(v) => {
                  const speed = Math.round(v * 100) / 100
                  const max = a?.duration ? a.duration / speed : undefined
                  set({ speed, ...(max && o.duration > max ? { duration: Math.round(max * 1000) / 1000 } : {}) })
                }}
                onReset={o.speed !== 1 ? () => set({ speed: 1 }) : undefined}
              />
              <PropSlider label="Volume" value={o.volume} min={0} max={1} step={0.01} format={pct} onChange={(v) => set({ volume: v })} />
            </Group>
          )}

          <Group title="Tempo">
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="Início" value={o.start} onChange={(v) => set({ start: v })} />
              <NumberField label="Duração" value={o.duration} min={0.2} onChange={(v) => set({ duration: maxDur ? Math.min(v, maxDur) : v })} />
            </div>
          </Group>
        </div>
      </div>
    )
  }

  // ---- Adjustment layer (filter) -----------------------------------------------------
  if (selection.kind === 'adjust') {
    const a = tracks.adjustments.find((x) => x.id === selection.id)
    if (!a) return null
    const set = (patch: Partial<typeof a>) => tracks.updateAdjust(a.id, patch)
    const look = a.look ? LOOK_BY_ID.get(a.look) : undefined
    const isLook = matchesLook(a)
    const frame =
      (timeline.find((t) => a.start >= t.start && a.start < t.start + t.duration) || timeline[0])?.videoAsset?.metadata?.thumbnail as
        | string
        | undefined
    return (
      <div className="flex h-full flex-col">
        <Header
          icon={<SlidersVertical className="h-4 w-4" />}
          eyebrow={`Ajuste · ${formatClock(a.start)} → ${formatClock(a.start + a.duration)}`}
          title={isLook && look ? look.label : 'Ajuste personalizado'}
          onDelete={() => {
            tracks.removeAdjust(a.id)
            select(null)
          }}
        />
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-4">
          <Group title="Efeitos"><CinemaControls effects={a.cinema_effects} onChange={effects => set({ cinema_effects: effects })} /></Group>
          <Group title="Predefinições">
            <AdjustmentPresets key={a.id} clip={a} onLoad={set} />
          </Group>
          <Group title="Filtro">
            <div role="radiogroup" aria-label="Filtro da camada de ajuste" className="grid grid-cols-3 gap-1.5">
              <button type="button" role="radio"
                aria-checked={!a.look && ADJUST_FIELDS.every(field => a[field.key] === 0)}
                className="group overflow-hidden rounded-md border border-border text-left hover:border-foreground/30 aria-checked:border-primary aria-checked:text-primary"
                onClick={() => set({ ...ZERO_ADJUST, look: null, filter_intensity: 1 })}>
                <span className="relative block aspect-[4/3] overflow-hidden bg-surface-3">
                  {frame && <img src={frame} alt="" className="absolute inset-0 h-full w-full object-cover" />}
                </span>
                <span className="block px-1.5 py-1 text-[10.5px] font-medium">Sem efeito</span>
              </button>
              {LOOKS.map((l) => {
                const selected = a.look === l.id && isLook
                const css = adjustStyle([{ ...a, ...l.values, look: l.id }])
                return (
                  <button
                    key={l.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    title={l.hint}
                    onClick={() => set({ look: l.id, ...l.values })}
                    className={cn(
                      'group cursor-pointer overflow-hidden rounded-md border text-left transition-colors duration-150',
                      selected ? 'border-primary' : 'border-border hover:border-foreground/30'
                    )}
                  >
                    <span className="relative block aspect-[4/3] overflow-hidden bg-surface-3">
                      {frame ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={frame} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ filter: css.filter }} />
                      ) : (
                        <span className="absolute inset-0 bg-gradient-to-br from-brand-pink/60 via-violet-600/50 to-brand-cyan/60" style={{ filter: css.filter }} />
                      )}
                      {css.tint && (
                        <span className="absolute inset-0 mix-blend-overlay" style={{ background: `rgb(${css.tint.color})`, opacity: css.tint.opacity }} />
                      )}
                      {css.vignette > 0 && (
                        <span
                          className="absolute inset-0"
                          style={{ background: `radial-gradient(ellipse at center, transparent 40%, rgba(0,0,0,${0.85 * css.vignette}) 100%)` }}
                        />
                      )}
                      {l.capcutFilter && (
                        <span className="absolute right-1 top-1 rounded bg-black/70 px-1 font-mono text-[8px] uppercase tracking-wider text-brand-cyan">
                          CapCut
                        </span>
                      )}
                    </span>
                    <span className={cn('block truncate px-1.5 py-1 text-[10.5px] font-medium', selected ? 'text-primary' : 'text-muted-foreground')}>
                      {l.label}
                    </span>
                  </button>
                )
              })}
            </div>
            {look?.capcutFilter && isLook && (
              <>
                <PropSlider
                  label="Força do filtro (CapCut)"
                  value={a.filter_intensity ?? 1}
                  min={0}
                  max={1}
                  step={0.01}
                  format={pct}
                  onChange={(v) => set({ filter_intensity: v })}
                />
                <p className="text-[11px] leading-snug text-muted-foreground">
                  Filtro original do CapCut — no preview aparece uma aproximação; no CapCut sai o filtro de verdade.
                </p>
              </>
            )}
          </Group>

          <Group title="Filtros de cena">
            <div className="grid grid-cols-2 gap-2">{SCENE_FILTERS.map(filter=><button type="button" key={filter.id} title={filter.description} aria-pressed={(a.scene_filter?.id||'none')===filter.id} onClick={()=>set({scene_filter:{id:filter.id,intensity:a.scene_filter?.intensity??1}})} className={`rounded-md border px-2 py-2 text-xs transition-colors ${(a.scene_filter?.id||'none')===filter.id?'border-primary bg-primary/10 text-primary':'border-border bg-surface-0 text-muted-foreground hover:text-foreground'}`}>{filter.name}</button>)}</div>
            {a.scene_filter?.id&&a.scene_filter.id!=='none'&&<PropSlider label="Intensidade do filtro" value={a.scene_filter.intensity??1} min={0} max={1} step={.01} format={pct} onChange={v=>set({scene_filter:{id:a.scene_filter?.id ?? 'none',intensity:v}})}/>}
          </Group>
          <Group title="Degradê"><GradientControls gradient={a.gradient} gradients={a.gradients} onChange={set} /></Group>

          <Group title="Ajustes">
            {ADJUST_FIELDS.map((f) => (
              <PropSlider
                key={f.key}
                label={f.label}
                value={a[f.key]}
                min={f.min}
                max={f.max}
                step={0.01}
                format={(v) => `${v > 0 && f.min < 0 ? '+' : ''}${Math.round(v * 100)}`}
                onChange={(v) => set({ [f.key]: Math.round(v * 100) / 100 } as Partial<typeof a>)}
                onReset={a[f.key] !== 0 ? () => set({ [f.key]: 0 } as Partial<typeof a>) : undefined}
              />
            ))}
            <Button variant="outline" size="sm" className="w-full" onClick={() => set({ ...ZERO_ADJUST, look: null, filter_intensity: 1, scene_filter: { id: 'none', intensity: 1 }, gradients: [], gradient: { enabled: false }, cinema_effects: [] })}>
              <RotateCcw /> Limpar todos os ajustes e efeitos
            </Button>
            <p className="text-[11px] leading-snug text-muted-foreground">
              Vale pra tudo que está abaixo (vídeo e sobreposições). No CapCut vira uma camada “Ajuste” com os mesmos valores.
            </p>
          </Group>

          <Group title="Tempo">
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="Início" value={a.start} onChange={(v) => set({ start: v })} />
              <NumberField label="Duração" value={a.duration} min={0.2} onChange={(v) => set({ duration: v })} />
            </div>
            {timeline.length > 0 && (
              <Button variant="outline" size="sm" className="mt-2 w-full"
                onClick={() => set({ start: 0, duration: Math.max(...timeline.map(item => item.start + item.duration)) })}>
                Cobrir toda a sequência
              </Button>
            )}
          </Group>
        </div>
      </div>
    )
  }

  // ---- Narration file -----------------------------------------------------------------
  if (selection.kind === 'narration') {
    const i = Number(selection.id)
    const seg = narrationTrack[i]
    if (!seg) return null
    const a = assetById.get(seg.asset_id)
    const covered = timeline.filter((t) => t.start < seg.start + seg.duration && t.start + t.duration > seg.start).length
    return (
      <div className="flex h-full flex-col">
          <Header
            icon={<Mic className="h-4 w-4" />}
            eyebrow={`Narração ${i + 1} · ${formatClock(seg.start)} → ${formatClock(seg.start + seg.duration)}`}
            title={a?.filename || 'Áudio removido'}
            hidden={seg.muted}
            visibilityTarget="narração"
            onToggleVisibility={() => tracks.updateNarration(i, { muted: !seg.muted })}
          />
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 text-[12.5px] leading-relaxed text-muted-foreground">
            <p>
              {covered > 0
                ? `${covered} cena(s) por cima deste trecho.`
                : 'Nenhuma cena neste trecho ainda — arraste clipes da biblioteca pra faixa Mídia.'}
            </p>
            <PropSlider label="Volume deste trecho" value={seg.volume ?? 1} min={0} max={2} step={0.01} format={pct} onChange={volume=>tracks.updateNarration(i,{volume})} />
            <p>Use Ctrl+B com a agulha dentro da narração para dividir e ajustar o volume de cada trecho.</p>
            <Button
              variant="outline"
              className="w-full hover:border-destructive/60 hover:text-destructive"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('editor:edit', { detail: 'Excluir' }))
              }}
            >
              <Trash2 /> Tirar da narração
            </Button>
          </div>
      </div>
    )
  }

  // ---- Extra audio ------------------------------------------------------------------
  const c = tracks.audioClips.find((x) => x.id === selection.id)
  if (!c) return null
  const a = assetById.get(c.asset_id)
  const set = (patch: Partial<typeof c>) => tracks.updateAudio(c.id, patch)
  const maxDur = a?.duration ? a.duration / (c.speed || 1) : undefined
  return (
    <div className="flex h-full flex-col">
        <Header
          icon={<Music className="h-4 w-4" />}
          eyebrow={`Áudio · ${formatClock(c.start)} → ${formatClock(c.start + c.duration)}`}
          title={a?.filename || 'Áudio removido'}
          hidden={c.muted}
          visibilityTarget="áudio"
          onToggleVisibility={() => set({ muted: !c.muted })}
          onDelete={() => {
            window.dispatchEvent(new CustomEvent('editor:edit', { detail: 'Excluir' }))
          }}
        />
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-4">
          <Group title="Áudio">
            <PropSlider label="Fade in (s)" value={c.fade_in ?? 0} min={0} max={c.duration} step={0.1} format={v=>`${v.toFixed(1)} s`} onChange={fade_in=>set({fade_in})} />
            <PropSlider label="Fade out (s)" value={c.fade_out ?? 0} min={0} max={c.duration} step={0.1} format={v=>`${v.toFixed(1)} s`} onChange={fade_out=>set({fade_out})} />
            <PropSlider
              label="Volume"
              value={c.volume}
              min={0}
              max={2}
              step={0.01}
              format={pct}
              onChange={(v) => set({ volume: v })}
              onReset={c.volume !== 1 ? () => set({ volume: 1 }) : undefined}
              hint={c.volume > 1 ? 'Acima de 100% vale no CapCut; o preview toca no máximo a 100%.' : undefined}
            />
            <PropSlider
              label="Velocidade"
              value={c.speed}
              min={0.25}
              max={4}
              step={0.05}
              format={times}
              onChange={(v) => {
                const speed = Math.round(v * 100) / 100
                const max = a?.duration ? a.duration / speed : undefined
                set({ speed, ...(max && c.duration > max ? { duration: Math.round(max * 1000) / 1000 } : {}) })
              }}
              onReset={c.speed !== 1 ? () => set({ speed: 1 }) : undefined}
            />
          </Group>
          <Group title="Tempo">
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="Início" value={c.start} onChange={(v) => set({ start: v })} />
              <NumberField label="Duração" value={c.duration} min={0.2} onChange={(v) => set({ duration: maxDur ? Math.min(v, maxDur) : v })} />
            </div>
          </Group>
        </div>
      </div>
    )
  }

/** Explicit slow-motion presets share the existing preview/export speed property. */
function SlowMotionControls({ speed, onChange }: { speed: number; onChange: (speed: number) => void }) {
  const active = speed < 1
  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <button type="button" role="switch" aria-checked={active} aria-label="Câmera lenta"
        onClick={() => onChange(active ? 1 : 0.5)}
        className="flex w-full items-center justify-between gap-2 text-left text-xs font-medium">
        <span>Câmera lenta</span>
        <span className={cn('rounded-full px-2 py-1', active ? 'bg-primary text-primary-foreground' : 'bg-surface-3 text-muted-foreground')}>
          {active ? 'Ativada' : 'Desativada'}
        </span>
      </button>
      <div className="flex gap-1" role="group" aria-label="Velocidade da câmera lenta">
        {[0.25, 0.5, 0.75].map(rate => (
          <button key={rate} type="button" aria-pressed={Math.abs(speed - rate) < 0.001}
            onClick={() => onChange(rate)}
            className={cn('flex-1 rounded-md border px-2 py-1.5 text-xs transition-colors', Math.abs(speed - rate) < 0.001 ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-surface-3')}>
            {rate.toFixed(2)}×
          </button>
        ))}
      </div>
      <p className="text-[10px] text-muted-foreground">A duração da cena acompanha a velocidade. A narração mantém o ritmo original.</p>
    </div>
  )
}

function GradientControls({ gradient, gradients = [], onChange }: {
  gradient?: GradientEffect
  gradients?: GradientEffect[]
  onChange: (patch: { gradient?: GradientEffect; gradients?: GradientEffect[] }) => void
}) {
  function update(index: number, value: GradientEffect) {
    if (index === 0) onChange({ gradient: value })
    else onChange({ gradients: gradients.map((item, i) => i === index - 1 ? value : item) })
  }

  return <div className="space-y-3">
    {[gradient ?? {}, ...gradients].map((item, index) => (
      <div key={index} className="space-y-3 rounded-md border border-border p-2">
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={!!item.enabled} onChange={e => update(index, { ...item, enabled: e.target.checked })} />
          {index === 0 ? 'Ativar degradê' : 'Degradê ' + (index + 1)}
        </label>
        {item.enabled && <>
          <PropSlider label="Intensidade" value={item.intensity ?? .6} min={0} max={1} step={.01} format={pct} onChange={v => update(index, { ...item, intensity: v })} />
          <label className="block text-xs">Direção<select className="mt-1 w-full rounded border border-border bg-surface-0 p-1.5" value={item.direction ?? 'bottom'} onChange={e => update(index, { ...item, direction: e.target.value })}>
            <option value="bottom">Para baixo</option><option value="top">Para cima</option><option value="left">Para a esquerda</option><option value="right">Para a direita</option>
          </select></label>
          <PropSlider label="Posição inicial" value={item.start ?? 0} min={0} max={.99} step={.01} format={pct} onChange={v => update(index, { ...item, start: v })} />
          <label className="block text-xs">Cor<input type="color" className="mt-1 h-8 w-full rounded border border-border" value={item.color ?? '#000000'} onChange={e => update(index, { ...item, color: e.target.value })} /></label>
        </>}
        {index > 0 && <button type="button" className="text-xs text-muted-foreground underline" onClick={() => onChange({ gradients: gradients.filter((_, i) => i !== index - 1) })}>Remover degradê {index + 1}</button>}
      </div>
    ))}
    <button type="button" className="rounded-md border border-border px-2 py-1.5 text-xs" onClick={() => onChange({ gradients: [...gradients, { enabled: true, direction: (gradients.at(-1)?.direction ?? gradient?.direction ?? 'bottom') === 'top' ? 'bottom' : 'top', start: .5 }] })}>Adicionar degradê</button>
  </div>
}

function CinemaControls({ effects = [], onChange }: { effects?: CinemaEffect[]; onChange: (effects: CinemaEffect[]) => void }) {
  const update = (id: CinemaEffect['id'], patch: Partial<CinemaEffect>) =>
    onChange(effects.map(effect => effect.id === id ? { ...effect, ...patch } : effect))

  return <div className="space-y-4">
    {effects.length > 0 && <Button type="button" variant="outline" size="sm" onClick={() => onChange([])}>Remover todos os efeitos</Button>}
    {[...new Set(CINEMA_EFFECTS.map(preset => preset.collection))].map(collection => (
      <div key={collection} className="space-y-2">
        <p className="text-xs font-semibold text-muted-foreground">{collection}</p>
        {CINEMA_EFFECTS.filter(preset => preset.collection === collection).map(preset => {
          const effect = effects.find(item => item.id === preset.id)
          return <div key={preset.id} className="space-y-2 rounded-lg border border-border p-2">
            <div className="flex items-center justify-between gap-2">
              <button type="button" className="text-left text-xs font-medium" aria-pressed={!!effect}
                onClick={() => onChange(effect ? effects.filter(item => item.id !== preset.id)
                  : [...effects, { id: preset.id, intensity: .55 }])}>
                {effect ? '−' : '+'} {preset.name}
              </button>
              {effect && <Button type="button" variant="ghost" size="icon" className="h-7 w-7"
                aria-label={`${effect.hidden ? 'Mostrar' : 'Ocultar'} ${preset.name}`}
                onClick={() => update(effect.id, { hidden: !effect.hidden })}>
                {effect.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>}
            </div>
            {effect && <div className="space-y-2">
              <PropSlider label="Intensidade" value={effect.intensity} min={0} max={1} step={.01} format={pct} onChange={intensity => update(effect.id, { intensity })} />
              <PropSlider label="Entrada (s)" value={effect.fadeIn ?? 0} min={0} max={3} step={.1} format={v => v.toFixed(1)} onChange={fadeIn => update(effect.id, { fadeIn })} />
              <PropSlider label="Saída (s)" value={effect.fadeOut ?? 0} min={0} max={3} step={.1} format={v => v.toFixed(1)} onChange={fadeOut => update(effect.id, { fadeOut })} />
              {effect.id === 'focus' && <>
                <PropSlider label="Foco inicial (X)" value={effect.focusFrom ?? .25} min={0} max={1} step={.01} format={pct} onChange={focusFrom => update(effect.id, { focusFrom })} />
                <PropSlider label="Foco final (X)" value={effect.focusTo ?? .75} min={0} max={1} step={.01} format={pct} onChange={focusTo => update(effect.id, { focusTo })} />
              </>}
            </div>}
          </div>
        })}
      </div>
    ))}
  </div>
}
