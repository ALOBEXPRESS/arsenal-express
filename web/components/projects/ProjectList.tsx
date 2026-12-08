'use client'

import { gsap } from 'gsap'
import { useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useProjects, useDeleteProject } from '@/lib/hooks/useProjects'
import { ProjectCard } from './ProjectCard'
import { Button } from '@/components/ui/button'

export function ProjectList() {
  const { data: projects, isLoading, error } = useProjects()
  const grid = useRef<HTMLDivElement>(null)
  const empty = useRef<HTMLDivElement>(null)
  const positions = useRef<Map<string, DOMRect> | null>(null)
  const deleteProject = useDeleteProject(async id => {
    if (!grid.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const cards = Array.from(grid.current.querySelectorAll<HTMLElement>('[data-project-id]'))
    const removed = cards.find(card => card.dataset.projectId === id)
    if (!removed) return
    await gsap.to(removed, {opacity:0, scale:0.96, duration:0.16})
    positions.current = new Map(cards.map(card => [card.dataset.projectId!, card.getBoundingClientRect()]))
  })
  useLayoutEffect(() => {
    const before = positions.current
    if (!before) return
    positions.current = null
    if (empty.current) gsap.from(empty.current, {opacity:0, duration:0.2, clearProps:'opacity'})
    grid.current?.querySelectorAll<HTMLElement>('[data-project-id]').forEach(card => {
      const old = before.get(card.dataset.projectId!)
      if (!old) return
      const next = card.getBoundingClientRect()
      gsap.fromTo(card, {x:old.left-next.left, y:old.top-next.top}, {x:0,y:0,duration:0.22,clearProps:'transform'})
    })
  }, [projects])
  const [search,setSearch]=useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const handleDelete = async (id: string) => {
    setDeletingId(id)
    try {
      await deleteProject.mutateAsync(id)
    } catch (error) {
      console.error('Failed to delete project:', error)
      toast.error('Falha ao excluir o projeto', { description: 'Tente novamente.' })
    } finally {
      setDeletingId(null)
    }
  }

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {[...Array(6)].map((_, i) => (
          <div
            key={i}
            className="aspect-[16/11] rounded-xl bg-surface-1 animate-pulse"
          />
        ))}
      </div>
    )
  }

  if (error) {
    return (
      <div className="text-center py-12">
        <p className="text-destructive">Não foi possível carregar os projetos</p>
        <Button
          variant="outline"
          onClick={() => window.location.reload()}
          className="mt-4"
        >
          Tentar de novo
        </Button>
      </div>
    )
  }

  if (!projects || projects.length === 0) {
    return (
      <div ref={empty} className="grain rounded-xl border border-dashed border-border bg-surface-1 py-16 text-center">
        <span className="tally" aria-hidden />
        <h3 className="mt-4 font-display text-xl font-bold">Nenhum projeto ainda</h3>
        <p className="mt-1 text-muted-foreground">Crie o primeiro e suba seus clipes + narração.</p>
      </div>
    )
  }

  return (
    <div><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted-foreground">{projects.length} projetos · Escolha uma coleção para abrir suas sequências</p><input aria-label="Buscar projeto" placeholder="Buscar projeto…" value={search} onChange={e=>setSearch(e.target.value)} className="rounded-md border border-border bg-surface-1 px-3 py-2 text-sm"/></div>
    <div ref={grid} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {projects.filter(p=>p.title.toLocaleLowerCase().includes(search.toLocaleLowerCase())).map((project) => (
        <ProjectCard
          key={project.id}
          project={project}
          onDelete={deletingId !== null ? undefined : handleDelete}
        />
      ))}
    </div></div>
  )
}
