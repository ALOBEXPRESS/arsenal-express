'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'

type Destination = { id: string; name: string; account: string; bucket: string; legacy: boolean }
type Project = { id: string; title: string; destinationId: string | null }
type Catalog = { destinations: Destination[]; projects: Project[] }
const endpoint = '/api/settings/r2'
const field = 'block mt-1 w-full min-w-0 rounded-md border border-border bg-surface-0 px-3 py-2'

async function catalog(): Promise<Catalog> {
  const response = await fetch(endpoint, { cache: 'no-store' })
  if (!response.ok) throw Error('Não foi possível carregar as contas R2.')
  return response.json()
}

export function R2Settings({ returnTo }: { returnTo: string }) {
  const [data, setData] = useState<Catalog | null>(null)
  const [selectedProject, setSelectedProject] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    let active = true
    catalog().then(next => { if (active) setData(next) })
      .catch(() => { if (active) setMessage('Falha ao carregar. Feche e abra a seção para tentar novamente.') })
    return () => { active = false }
  }, [open])
  const projectId = selectedProject || returnTo.match(/^\/project\/([^/?#]+)/)?.[1]
  const project = data?.projects.find(p => p.id === projectId) || data?.projects[0]
  const legacy = data?.destinations.find(d => d.legacy)

  async function submit(body: Record<string, unknown>, success: string) {
    setBusy(true)
    setMessage('')
    try {
      const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const result = await res.json()
      if (!res.ok) throw Error(result.error)
      setData(await catalog())
      setMessage(success)
      return true
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Falha ao salvar.')
      return false
    } finally { setBusy(false) }
  }

  return <details onToggle={event => setOpen(event.currentTarget.open)} className="rounded-xl border border-border bg-surface-1">
    <summary className="cursor-pointer px-5 py-4 font-display text-lg font-semibold">Cloudflare R2 · Armazenamento</summary>
    <div className="space-y-5 border-t border-border p-5 text-sm">
      {data && <>
        <div className="space-y-2">
          <h2 className="font-semibold">Contas de armazenamento</h2>
          {data.destinations.map(d => <p key={d.id}>{d.name} · {d.bucket}{d.legacy && ' · Mídias antigas'}</p>)}
          {!legacy && <Button variant="outline" disabled={busy} onClick={() => void submit({ action: 'import' }, 'Conta original importada. As mídias antigas continuam nesse bucket.')}>Importar conta original do Heroku</Button>}
        </div>
        <form className="space-y-3" onSubmit={async event => {
          event.preventDefault()
          const form = event.currentTarget
          const fields = Object.fromEntries(new FormData(form))
          if (await submit({ action: 'save', ...fields }, 'Conta testada e salva. Escolha o projeto abaixo para usá-la.')) form.reset()
        }}>
          <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-2 font-semibold">Cadastrar ou atualizar conta</legend>
            <label>Nome da conta<input className={field} name="name" required maxLength={80} /></label>
            <label>Account ID<input className={field} name="account" required pattern="[a-f0-9]{32}" spellCheck={false} /></label>
            <label>Bucket<input className={field} name="bucket" required placeholder="arsenalexpress-2" /></label>
            <label>Access Key ID<input className={field} name="accessKeyId" required autoComplete="off" spellCheck={false} /></label>
            <label>Secret Access Key<input className={field} name="secretAccessKey" type="password" required autoComplete="new-password" /></label>
          </fieldset>
          <p className="text-muted-foreground">Use um token R2 com leitura e gravação de objetos. Para trocar a chave de um bucket, cadastre novamente a mesma conta e bucket.</p>
          <Button disabled={busy}>Testar e salvar conta</Button>
        </form>
        {project && <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 font-semibold">Destino dos novos uploads</legend>
          <label>Projeto<select className={field} value={project.id} onChange={e => setSelectedProject(e.target.value)}>
            {data.projects.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select></label>
          <label>Bucket<select className={field} value={project.destinationId || ''} onChange={e => void submit({
            action: 'select', projectId: project.id, destinationId: e.target.value || null,
          }, 'Destino atualizado para os próximos uploads deste projeto.')}>
            <option value="">Conta original · {legacy?.bucket || 'Heroku'}</option>
            {data.destinations.filter(d => !d.legacy || project.destinationId === d.id).map(d => <option key={d.id} value={d.id}>{d.name} · {d.bucket}</option>)}
          </select></label>
        </fieldset>}
      </>}
      {busy && <p role="status">Salvando…</p>}
      {message && <p role="status">{message}</p>}
    </div>
  </details>
}
