"use client"
import { animateArrival } from '@/lib/editor/arrivalMotion'
import {use,useState} from 'react'
import Link from 'next/link'
import {useRouter} from 'next/navigation'
import {useQueryClient} from '@tanstack/react-query'
import {useProject} from '@/lib/hooks/useProjects'
import {useScenes,patchProjectConfig} from '@/lib/hooks/useScenes'
import {emptySub,getSubprojects,scenesOf,sequenceAssetIds,MAIN_SUB} from '@/lib/subprojects'
import {Button} from '@/components/ui/button'
import {Plus,ArrowLeft,Film,ArrowUpRight,Library,Trash2,TriangleAlert} from 'lucide-react'
import {toast} from 'sonner'
import { ManageProjectAssets } from '@/components/assets/ManageProjectAssets'
import {useAssets} from '@/lib/hooks/useAssets'
import {createClient} from '@/lib/supabase/client'
import {confirmDialog} from '@/components/ui/confirm'
import type {Subproject} from '@/types/project'
export default function SequencesPage({params}:{params:Promise<{id:string}>}){
 const {id}=use(params),router=useRouter(),cache=useQueryClient(),{data:project,isLoading,error}=useProject(id),{data:scenes=[],isLoading:loadingScenes,error:scenesError}=useScenes(id)
 const {data:assets=[],isSuccess:assetsReady}=useAssets(id)
 const assetsById=new Map(assets.map(asset=>[asset.id,asset]))
 const [deleting,setDeleting]=useState<string|null>(null)
 const [name,setName]=useState(''),[busy,setBusy]=useState(false),[query,setQuery]=useState('')
 if(isLoading)return <p className="p-8 text-muted-foreground">Carregando sequências…</p>
 if(error||!project)return <p role="alert">Não foi possível carregar o projeto.</p>
 if(project.settings?.archived_into)return <Link href={`/project/${project.settings.archived_into}/sequences`}>Abrir projeto reorganizado →</Link>
 const sequences=project.settings?.sequence_creation_required?[]:getSubprojects(project.settings)
 const remove=async(sequence:Subproject)=>{
 if(busy||deleting||loadingScenes||scenesError)return
 if(!await confirmDialog({title:`Excluir “${sequence.name}”?`,description:'A sequência, seus cortes, legendas e faixas serão excluídos permanentemente. Os arquivos ficam na biblioteca. Os áudios fixados e os clipes e imagens favoritos continuam disponíveis nas outras sequências.',confirmLabel:'Excluir sequência',tone:'danger'}))return
 setDeleting(sequence.id)
 try{
 const ids=scenesOf(scenes,sequence.id,new Set(sequences.map(s=>s.id))).map(scene=>scene.id)
 if(ids.length){const {error}=await createClient().from('scenes').delete().eq('project_id',id).in('id',ids);if(error)throw error}
 const remaining=sequences.filter(s=>s.id!==sequence.id)
 await patchProjectConfig(id,{subprojects:remaining,sequence_creation_required:!remaining.length,...(!remaining.length?{narration_track:[],overlays:[],audio_clips:[],adjustments:[]}: {})})
 if(localStorage.getItem(`syncexpress.sub.${id}`)===sequence.id)localStorage.removeItem(`syncexpress.sub.${id}`)
 toast.success('Sequência excluída')
 }catch(error){toast.error(error instanceof Error?error.message:'Não foi possível excluir a sequência.')}
 finally{await Promise.all([cache.invalidateQueries({queryKey:['project',id]}),cache.invalidateQueries({queryKey:['scenes',id]}),cache.invalidateQueries({queryKey:['assets',id]}),cache.invalidateQueries({queryKey:['projects']})]);setDeleting(null)}
 }
 const create=async(e:React.FormEvent)=>{
 e.preventDefault();if(busy)return;setBusy(true)
 try{const next=emptySub(sequences.length?crypto.randomUUID():MAIN_SUB,sequences.length);next.name=name.trim()||`Sequência ${sequences.length+1}`
 await patchProjectConfig(id,{sequence_creation_required:false,subprojects:[...sequences,next]})
 await cache.invalidateQueries({queryKey:['project',id]});void cache.invalidateQueries({queryKey:['projects']})
 localStorage.setItem(`syncexpress.sub.${id}`,next.id);router.push(`/project/${id}?sequence=${encodeURIComponent(next.id)}`)
 }catch(e){toast.error(e instanceof Error?e.message:'Não foi possível criar a sequência.')}finally{setBusy(false)}
 }
 return <div className="space-y-8 animate-rise-in">
 <Link className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary" href="/dashboard/sync"><ArrowLeft className="h-4 w-4"/> Todos os projetos</Link>
 <header className="grid gap-6 border-b border-border pb-7 md:grid-cols-[1fr_auto]"><div><p className="eyebrow">Projeto / sequências</p><h1 className="mt-2 font-display text-4xl font-bold">{project.title}</h1>{project.description?.trim()&&<p className="mt-3 max-w-xl whitespace-pre-line text-muted-foreground">{project.description}</p>}</div><div className="self-end rounded-xl border border-border bg-surface-1 px-6 py-4"><span className="font-mono text-3xl text-primary">{String(sequences.length).padStart(2,'0')}</span><p className="mt-1 text-xs text-muted-foreground">sequências neste projeto</p></div></header>
 <div className="flex justify-end"><ManageProjectAssets projectId={id}/></div>
 <form onSubmit={create} className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface-1 p-5"><label className="min-w-48 flex-1 text-sm font-medium">Nova sequência<input ref={node=>animateArrival(node,'sequence-form',id)} maxLength={100} value={name} onChange={e=>setName(e.target.value)} className="mt-2 block w-full rounded-md border border-border bg-surface-0 px-3 py-2" placeholder="Ex.: Episódio 08"/></label><Button disabled={busy||!!deleting}><Plus/>{busy?'Criando…':'Criar sequência'}</Button></form>
 <div className="flex flex-wrap items-center justify-between gap-4"><h2 className="font-display text-xl font-semibold">Suas sequências</h2><input aria-label="Buscar sequência" className="rounded-md border border-border bg-surface-1 px-3 py-2 text-sm" placeholder="Buscar por nome…" value={query} onChange={e=>setQuery(e.target.value)}/></div>
 <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{sequences.filter(s=>s.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())).map((s,i)=>{const sequenceScenes=scenesOf(scenes,s.id,new Set(sequences.map(s=>s.id)));const count=sequenceScenes.length
 const referenced=sequenceAssetIds({
   ...s,
   overlays:s.overlays.filter(overlay=>!overlay.hidden&&overlay.kind!=='text'),
   image_overlays:s.image_overlays.filter(overlay=>!overlay.hidden&&overlay.kind!=='text'),
 },sequenceScenes)
 const unavailableCount=assetsReady&&!loadingScenes&&!scenesError
   ? [...referenced].filter(assetId=>!assetId.startsWith('sfx:')&&!assetsById.get(assetId)?.url).length
   : 0
 const thumbnails=sequenceScenes.map(scene=>assetsById.get(scene.video_asset_id||scene.image_asset_id||'')?.metadata?.thumbnail).filter((thumb):thumb is string=>typeof thumb==='string'&&!!thumb).slice(0,3);return <article key={s.id} className="relative"><Link href={`/project/${id}?sequence=${encodeURIComponent(s.id)}`} className="group block h-full rounded-xl border border-border bg-surface-1 p-5 transition-colors hover:border-primary/60"><div className="mb-7 flex items-center justify-between"><span className="font-mono text-xs text-primary">SEQUÊNCIA {String(i+1).padStart(2,'0')}</span><ArrowUpRight className="mr-8 h-5 w-5 text-muted-foreground group-hover:text-primary"/></div><div className="mb-3 flex h-28 gap-1 overflow-hidden rounded-lg bg-surface-0">{thumbnails.length?thumbnails.map((thumb,j)=><img key={j} src={thumb} alt="" className="h-full min-w-0 flex-1 object-cover"/>):<Film className="m-auto h-6 w-6 text-track-video"/>}</div><h3 className="font-display text-lg font-bold">{s.name}</h3><p className="mt-2 text-xs text-muted-foreground">{count} cenas · {s.narration_track.length} trechos de narração</p>{unavailableCount>0&&<p className="mt-3 inline-flex items-center gap-2 rounded-md bg-amber-500/10 px-2 py-1 text-xs font-medium text-amber-400">
   <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true"/>
   {unavailableCount===1?'1 mídia indisponível':`${unavailableCount} mídias indisponíveis`}
 </p>}<div className="mt-5 flex gap-1" aria-hidden>{Array.from({length:Math.min(12,Math.max(1,count))},(_,j)=><span key={j} className="h-2 flex-1 rounded-sm bg-track-video/60"/>)}</div></Link><button type="button" disabled={!!deleting||busy||loadingScenes||!!scenesError} aria-label={`Excluir sequência ${s.name}`} title="Excluir sequência" onClick={()=>void remove(s)} className="absolute right-4 top-4 rounded-md p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"><Trash2 className="h-4 w-4"/></button></article>})}</div>
 {!sequences.length&&<div className="rounded-xl border border-dashed border-border p-10 text-center"><Film className="mx-auto mb-3 h-8 w-8 text-primary"/><h2 className="font-display text-xl font-bold">Seu projeto está pronto para começar</h2><p className="mt-2 text-muted-foreground">Crie a primeira sequência acima e adicione seus clipes.</p></div>}
 <footer className="flex items-start gap-3 rounded-xl border border-border p-5 text-sm text-muted-foreground"><Library className="h-5 w-5 shrink-0 text-primary"/><p>Áudios fixados, assets extras e mídias favoritas deste projeto ficam disponíveis em todas as sequências dele.</p></footer>
 </div>
}
