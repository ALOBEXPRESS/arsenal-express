'use client'

import Link from 'next/link'
import {gsap} from 'gsap'
import {useState,useRef} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {createClient} from '@/lib/supabase/client'
import {patchProjectConfig} from '@/lib/hooks/useScenes'
import {Dialog,DialogContent,DialogHeader,DialogTitle} from '@/components/ui/dialog'
import {Button} from '@/components/ui/button'
import {toast} from 'sonner'
import { Trash2, Layers, Pencil } from 'lucide-react'
import type { Project } from '@/types/project'
import { formatTime } from '@/lib/timeline'
import { confirmDialog } from '@/components/ui/confirm'
import { getSubprojects, totalNarration } from '@/lib/subprojects'

interface ProjectCardProps {
  project: Project
  onDelete?: (id: string) => void
}

/** Deterministic uneven "cut" widths from the project id — every card gets its own rhythm */
function rhythm(id: string, n = 9) {
  const vals = Array.from({ length: n }, (_, i) => 2 + (id.charCodeAt(i % id.length) % 7))
  const sum = vals.reduce((a, b) => a + b, 0)
  return vals.map((v) => (v / sum) * 100)
}

export function ProjectCard({ project, onDelete }: ProjectCardProps) {
  const artwork = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const cache=useQueryClient()
  const [editing,setEditing]=useState(false)
  const [title,setTitle]=useState(project.title)
  const [cover,setCover]=useState<string|null>(project.settings?.cover_image||null)
  const [saving,setSaving]=useState(false)
  const [reading,setReading]=useState(false)
  const readCover=async(file:File)=>{
    if(!file.type.startsWith('image/')||file.size>15*1024*1024){toast.error('Escolha uma imagem de até 15 MB.');return}
    setReading(true)
    const url=URL.createObjectURL(file)
    try{
      const image=new Image();image.src=url;await image.decode()
      const canvas=document.createElement('canvas');const ratio=Math.min(1,960/image.width,960/image.height)
      canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio))
      const context=canvas.getContext('2d');if(!context)throw Error('Não foi possível preparar a capa.')
      context.drawImage(image,0,0,canvas.width,canvas.height);setCover(canvas.toDataURL('image/webp',0.8))
    }catch{toast.error('Não foi possível abrir essa imagem. Escolha outro arquivo.')}finally{URL.revokeObjectURL(url);setReading(false)}
  }
  const save=async(event:React.FormEvent)=>{
    event.preventDefault();if(!title.trim()||saving||reading)return;setSaving(true)
    try{
      const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const changedCover = cover !== (project.settings?.cover_image || null)
      const previous = motion && changedCover ? artwork.current?.cloneNode(true) as HTMLElement : null
      const changedTitle = title.trim() !== project.title
      const {error}=await createClient().from('projects').update({name:title.trim()}).eq('id',project.id);if(error)throw error
      await patchProjectConfig(project.id,{cover_image:cover})
      await Promise.all([cache.invalidateQueries({queryKey:['projects']}),cache.invalidateQueries({queryKey:['project',project.id]})])
      setEditing(false)
      if (previous && artwork.current) {
        previous.classList.remove('relative')
        previous.classList.add('absolute','inset-0','pointer-events-none')
        previous.setAttribute('aria-hidden','true')
        artwork.current.appendChild(previous)
        gsap.to(previous,{opacity:0,duration:0.25,onComplete:()=>previous.remove()})
      } else if (motion && changedTitle && heading.current) {
        gsap.fromTo(heading.current,{color:'hsl(var(--primary))'},{color:getComputedStyle(heading.current).color,duration:0.5,clearProps:'color'})
      }
      toast.success('Projeto atualizado')
    }catch{toast.error('Não foi possível salvar o projeto. Tente novamente.')}finally{setSaving(false)}
  }
  const date = new Date(project.updated_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })
  const { seconds: narrationTotal } = totalNarration(project.settings)

  return (
    <div data-project-id={project.id} className="group relative overflow-hidden rounded-xl border border-border bg-surface-1 transition-colors duration-200 hover:border-primary/50">
      <Link href={`/project/${project.id}/sequences`} className="block cursor-pointer">
        <div ref={artwork} className="grain relative aspect-[16/8] overflow-hidden bg-surface-0 p-4">
          {project.settings?.cover_image?<img src={project.settings.cover_image} alt={`Capa de ${project.title}`} className="absolute inset-0 h-full w-full object-cover"/>:<><div className="ruler absolute inset-x-4 top-3 h-3 [--major:48px]" aria-hidden />
          <div className="absolute inset-x-4 top-9 flex h-10 gap-[3px]" aria-hidden>
            {rhythm(project.id).map((w, i) => (
              <span
                key={i}
                className="rounded bg-track-video/70 transition-colors group-hover:bg-track-video"
                style={{ width: `${w}%` }}
              />
            ))}
          </div>
          <div className="absolute inset-x-4 top-[88px] h-5 rounded bg-track-audio/50" aria-hidden />
          <span className="absolute bottom-3 right-4 font-mono text-[11px] tabular-nums text-muted-foreground">
            {narrationTotal > 0 ? formatTime(narrationTotal) : '--:--'}
          </span></>}
        </div>

        <div className="border-t border-border p-4">
          <div className="flex items-start justify-between gap-3">
            <h3 ref={heading} className="line-clamp-2 font-display text-lg font-bold leading-tight transition-colors group-hover:text-primary">
              {project.title}
            </h3>

          </div>
          {project.description && <p className="mt-1.5 line-clamp-2 text-sm text-muted-foreground">{project.description}</p>}
          <div className="mt-3 flex items-center justify-between font-mono text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1">
              <Layers className="h-3 w-3" aria-hidden /> {project.settings?.sequence_creation_required ? 0 : getSubprojects(project.settings).length} sequências
            </span>
            <span>{date}</span>
          </div>
        </div>
      </Link>

      <button type="button" onClick={()=>{setTitle(project.title);setCover(project.settings?.cover_image||null);setEditing(true)}} className="absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-0/90 px-2.5 py-1.5 text-xs backdrop-blur hover:text-primary" aria-label={`Editar ${project.title}`}><Pencil className="h-3.5 w-3.5"/>Editar</button>
      <Dialog open={editing} onOpenChange={open=>{if(!saving&&!reading)setEditing(open)}}><DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>Editar projeto</DialogTitle></DialogHeader><form onSubmit={save} className="space-y-4">
        <label className="block space-y-2 text-sm">Nome do projeto<input required maxLength={150} disabled={saving} value={title} onChange={event=>setTitle(event.target.value)} className="block w-full rounded-md border border-border bg-input px-3 py-2"/></label>
        <label className="block space-y-2 text-sm">Imagem de capa<input type="file" accept="image/*" disabled={saving||reading} onChange={event=>{const file=event.target.files?.[0];if(file)void readCover(file);event.target.value=''}} className="block w-full text-xs"/></label>
        <p className="text-xs text-muted-foreground">Até 15 MB. A imagem será ajustada para o card.</p>
        {cover&&<div className="space-y-2"><img src={cover} alt="Prévia da capa" className="aspect-[16/8] w-full rounded-lg object-cover"/><button type="button" disabled={saving||reading} onClick={()=>setCover(null)} className="text-xs text-muted-foreground hover:text-destructive">Remover capa</button></div>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" disabled={saving||reading} onClick={()=>setEditing(false)}>Cancelar</Button><Button type="submit" disabled={saving||reading||!title.trim()}>{reading?'Preparando capa…':saving?'Salvando…':'Salvar'}</Button></div>
      </form></DialogContent></Dialog>
      {onDelete && (
        <button
          onClick={async (e) => {
            e.preventDefault()
            const ok = await confirmDialog({
              title: `Excluir “${project.title}”?`,
              description: 'O projeto, as cenas e as mídias enviadas serão apagados. Isso não pode ser desfeito.',
              confirmLabel: 'Excluir projeto',
              tone: 'danger',
            })
            if (ok) onDelete(project.id)
          }}
          className="absolute right-2 top-2 cursor-pointer rounded-md bg-surface-0/80 p-2 text-muted-foreground opacity-0 backdrop-blur transition-opacity hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
          aria-label={`Excluir ${project.title}`}
        >
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}
