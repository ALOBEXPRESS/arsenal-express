'use client'
import { gsap } from 'gsap'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet'
import { toast } from 'sonner'
import {confirmDialog} from '@/components/ui/confirm'

type Usage={used:number;pending:number;limit:number;maxLimit:number;globalAvailable:number}
const gb=(bytes:number)=>(bytes/1e9).toFixed(2)+' GB'
type StoredFile={id:string;name:string;project:string;bytes:number;provider:string;reason:string;protected:boolean}
export function StorageSummary(){
 const [files,setFiles]=useState<StoredFile[]>([]),[filesLoading,setFilesLoading]=useState(false),[filesError,setFilesError]=useState(''),[search,setSearch]=useState(''),[deleting,setDeleting]=useState<string|null>(null)
 const [provider,setProvider]=useState<'Supabase'|'R2'|null>(null)
 const providerFiles=files.filter(file=>file.provider===provider)
 const filteredFiles=providerFiles.filter(file=>(file.name+' '+file.project).toLocaleLowerCase().includes(search.toLocaleLowerCase()))
 const loadFiles=async()=>{setFilesLoading(true);setFilesError('');try{const r=await fetch('/api/storage/files',{cache:'no-store'});const d=await r.json();if(!r.ok)throw Error(d.error);setFiles(d.files)}catch(e){setFilesError(e instanceof Error?e.message:'Falha ao listar arquivos.')}finally{setFilesLoading(false)}}
 const [usage,setUsage]=useState<Usage|null>(null),[error,setError]=useState(false),[open,setOpen]=useState(false),[limit,setLimit]=useState(''),[saving,setSaving]=useState(false)
 const load=async()=>{const response=await fetch('/api/storage/usage',{cache:'no-store'});const data=await response.json();if(!response.ok)throw new Error(data.error);setUsage(data);setLimit(String(data.limit/1e6));setError(false)}
 useEffect(()=>{void load().catch(()=>setError(true))},[])
 const percent=usage?Math.min(100,usage.used/usage.limit*100):0
 return <section className="mb-6 rounded-xl border border-border bg-surface-1 p-5" aria-label="Armazenamento de mídias">
 <div className="flex items-center justify-between gap-4"><h2 className="font-display font-semibold">Seu armazenamento</h2><Button size="sm" variant="outline" onClick={()=>{setOpen(true);setProvider(null);setSearch('');void loadFiles();void load().catch(()=>setError(true))}}>Gerenciar</Button></div>
 <p className="my-3 text-sm text-muted-foreground">{error?'Não foi possível consultar o armazenamento.':usage?`${gb(usage.used)} de ${gb(usage.limit)} utilizados da sua cota no aplicativo`:'Consultando armazenamento...'}</p>
 <div className="motion-safe:[&>div>div]:transition-[width] motion-safe:[&>div>div]:duration-200"><Progress value={percent} /></div>
 {usage&&<p className="mt-2 text-xs text-muted-foreground">Disponível para novos uploads: {gb(Math.max(0,Math.min(usage.limit-usage.used,usage.globalAvailable)))}.{percent>=85?' Seu armazenamento está próximo do limite.':''}</p>}
 <Sheet open={open} onOpenChange={setOpen}><SheetContent className="w-full overflow-y-auto px-6 py-8 sm:max-w-2xl"><SheetTitle>Gerenciar armazenamento</SheetTitle><SheetDescription className="mt-2">Gerencie sua cota e libere espaço sem acessar a Cloudflare. A capacidade do aplicativo é compartilhada entre as contas e não é o limite de cobrança do R2.</SheetDescription>
 {usage&&<div className="mt-6 space-y-5"><p>Em uso ou reservado: <strong key={usage.used} ref={node=>{if(node && deleting && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) gsap.fromTo(node,{opacity:0.45},{opacity:1,duration:0.22,overwrite:true,clearProps:'opacity'})}}>{gb(usage.used)}</strong></p><p className="text-sm text-muted-foreground">Reservas e exclusões em processamento: {gb(usage.pending)}. O espaço permanece reservado até a expiração dos links de upload.</p><label className="block text-sm">Limite pessoal (MB)<input type="number" min={Math.ceil(usage.used/1e6)} max={usage.maxLimit/1e6} value={limit} onChange={e=>setLimit(e.target.value)} className="mt-2 w-full rounded-md border border-border bg-surface-0 p-2" /></label><Button disabled={saving} onClick={async()=>{setSaving(true);try{const response=await fetch('/api/storage/usage',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({limit:Math.floor(Number(limit)*1e6)})});const data=await response.json();if(!response.ok)throw new Error(data.error);await load();toast.success('Limite atualizado')}catch(e){toast.error(e instanceof Error?e.message:'Não foi possível salvar')}finally{setSaving(false)}}}>{saving?'Salvando...':'Salvar limite'}</Button><p className="text-xs text-muted-foreground">Estes valores controlam uploads do SyncExpress. Não representam a cobrança em GB-mês da Cloudflare nem incluem arquivos antigos do Supabase. Arquivos em uso, favoritos e fixados ficam protegidos contra exclusão por esta tela.</p></div>}
 <div className="mt-8 space-y-4 border-t border-border pt-5">
 <h3 className="font-display text-lg font-semibold">Liberar espaço</h3>
 <p className="text-xs text-muted-foreground">Arquivos maiores aparecem primeiro. A exclusão remove a mídia do armazenamento e não pode ser desfeita. Arquivos das edições precisam ser removidos delas primeiro.</p>
 {!provider?<div className="grid gap-3 sm:grid-cols-2">{([{id:'Supabase',name:'Supabase',logo:'supabase'},{id:'R2',name:'Cloudflare',logo:'cloudflare'}] as const).map(storage=>{
 const items=files.filter(file=>file.provider===storage.id)
 return <button key={storage.id} type="button" onClick={()=>{setProvider(storage.id);setSearch('')}} className="flex items-center gap-4 rounded-xl border border-border bg-surface-0 p-5 text-left transition-colors hover:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"><img src={`/brands/${storage.logo}.svg`} alt="" width="40" height="40" className="h-10 w-10"/><div><span className="block font-semibold">{storage.name}</span><span className="mt-1 block text-xs text-muted-foreground">{filesLoading?'Carregando…':`${items.length} arquivos · ${gb(items.reduce((total,file)=>total+file.bytes,0))}`}</span><span className="mt-2 block text-xs text-primary">Ver arquivos →</span></div></button>
 })}</div>:<>
 <div className="flex items-center justify-between gap-3"><Button size="sm" variant="ghost" onClick={()=>{setProvider(null);setSearch('')}}>← Armazenamentos</Button><div className="flex items-center gap-2 font-semibold"><img src={`/brands/${provider==='R2'?'cloudflare':'supabase'}.svg`} alt="" width="24" height="24"/>{provider==='R2'?'Cloudflare':provider}</div></div>
 <input aria-label="Buscar mídia no armazenamento" placeholder="Buscar arquivo ou projeto…" value={search} onChange={e=>setSearch(e.target.value)} className="w-full rounded-md border border-border bg-surface-0 p-2 text-sm"/>
 </>}
 {filesLoading?<p role="status">Carregando mídias…</p>:filesError?<p role="alert" className="text-destructive">{filesError}</p>:provider&&<>
 {filteredFiles.map(f=><div key={f.id} className="flex items-start justify-between gap-3 rounded-lg border border-border p-3"><div className="min-w-0"><p className="break-words text-sm font-medium">{f.name}</p><p className="mt-1 text-xs text-muted-foreground">{f.project} · {f.provider} · {(f.bytes/1e6).toFixed(2)} MB</p><p className="mt-1 text-xs text-muted-foreground">{f.reason}</p></div><Button size="sm" variant="outline" disabled={f.protected||deleting!==null} onClick={async(event)=>{
 const row=event.currentTarget.parentElement
 if(!await confirmDialog({title:`Excluir “${f.name}”?`,description:'Este arquivo está sem uso nas edições. Ele será removido do armazenamento e da biblioteca. A exclusão não pode ser desfeita.',confirmLabel:'Excluir arquivo',tone:'danger'}))return
 setDeleting(f.id);try{const r=await fetch('/api/storage/files',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:f.id})});const d=await r.json();if(!r.ok)throw Error(d.error);const refreshUsage=load().catch(()=>setError(true))
 if(row?.isConnected&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
   await gsap.to(row,{height:0,opacity:0,paddingBlock:0,marginBlock:0,overflow:'hidden',duration:0.22})
 }
 setFiles(current=>current.filter(file=>file.id!==f.id))
 await refreshUsage
 toast.success('Arquivo excluído.',{description:'Se houver uma reserva de upload ativa, o espaço será liberado após o link expirar.'})}catch(e){toast.error(e instanceof Error?e.message:'Falha ao excluir.')}finally{setDeleting(null)}
 }}>{deleting===f.id?'Excluindo…':'Excluir'}</Button></div>)}
 {!filteredFiles.length&&<p className="text-sm text-muted-foreground">{search?'Nenhum arquivo corresponde à busca.':'Nenhum arquivo neste armazenamento.'}</p>}
 </>}
 </div>
 </SheetContent></Sheet></section>
}
