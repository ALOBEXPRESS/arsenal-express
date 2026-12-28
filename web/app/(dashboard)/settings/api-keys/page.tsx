'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, KeyRound, Eye, EyeOff } from 'lucide-react'
import { R2Settings } from '@/components/R2Settings'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { confirmDialog } from '@/components/ui/confirm'
import { toast } from 'sonner'
import { editorReturnPath } from '@/lib/editor/pendingSaves'

type Provider = string
type KeyStatus = { provider: Provider; last_four: string; updated_at: string | null; source: 'personal' | 'server' }
const emptyValues = (): Record<Provider, string> => ({ openai: '', google: '' })
const baseProviders = [
  { id: 'openai' as const, title: 'OpenAI · ChatGPT', description: 'Transcrição das falas e geração automática de legendas com Whisper.', url: 'https://platform.openai.com/api-keys' },
  { id: 'elevenlabs' as const, title: 'ElevenLabs', description: 'Vozes para narrar as cenas.', url: 'https://elevenlabs.io/app/settings/api-keys' },
  { id: 'musicapi' as const, title: 'MusicAPI', description: 'Geração de música instrumental com Producer.', url: 'https://musicapi.ai/dashboard' },
  { id: 'daydream' as const, title: 'Daydream', description: 'Música instrumental. Consulte o limite, o uso e as gerações restantes da sua conta.', url: 'https://app.daydream.live/dashboard/api-keys' },
  { id: 'google' as const, title: 'Google · Gemini e Lyria', description: 'Use sua chave da API Gemini para gerar narração e criar músicas com o Google Lyria.', url: 'https://aistudio.google.com/api-keys' },
]

export default function ApiKeysPage() {
  const [isAdmin, setIsAdmin] = useState(false)
  const [keys, setKeys] = useState<KeyStatus[]>([])
  const [newAccountKey, setNewAccountKey] = useState('')
  const [accountName, setAccountName] = useState('')
  const [accountProvider, setAccountProvider] = useState('google')
  const extraIds = [...new Set(keys.map(k => k.provider).filter(id => id.includes(':')))]
  const providers = [...baseProviders, ...extraIds.map(id => {
    const base = baseProviders.find(p => p.id === id.split(':')[0])!
    return { ...base, id, title: base.title + ' · ' + id.split(':')[1] }
  })]
  const [usage,setUsage]=useState<Record<string,string>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [values, setValues] = useState(emptyValues)
  const [revealed, setRevealed] = useState(emptyValues)
  const [editing, setEditing] = useState<Record<Provider, boolean>>({ openai: false, google: false })
  const [busy, setBusy] = useState<Provider | null>(null)
  const [challenge, setChallenge] = useState<Provider | null>(null)
  const [password, setPassword] = useState('')
  const [revealError, setRevealError] = useState('')
  const [revealing, setRevealing] = useState(false)
  const revealJob = useRef<AbortController | null>(null)
  const [returnTo, setReturnTo] = useState('/dashboard')

  async function load() {
    const response = await fetch('/api/settings/api-keys', { cache: 'no-store' })
    const data = await response.json()
    if (!response.ok) throw Error(data.error || 'Não foi possível carregar as configurações.')
    setIsAdmin(data.isAdmin === true)
    setKeys(data.keys)
    setError('')
  }

  useEffect(() => {
    setReturnTo(editorReturnPath(new URLSearchParams(window.location.search).get('returnTo')))
    void load().catch(e => setError(e.message)).finally(() => setLoading(false))
    const hide = () => {
      if (document.hidden) { setRevealed(emptyValues()); closeChallenge() }
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      revealJob.current?.abort()
      document.removeEventListener('visibilitychange', hide)
    }
  }, [])

  // Full keys exist only while explicitly revealed, and are hidden again after one minute.
  useEffect(() => {
    if (!Object.values(revealed).some(Boolean)) return
    const timer = setTimeout(() => setRevealed(emptyValues()), 60000)
    return () => clearTimeout(timer)
  }, [revealed])

  function closeChallenge() {
    revealJob.current?.abort()
    revealJob.current = null
    setChallenge(null)
    setPassword('')
    setRevealError('')
    setRevealing(false)
  }

  async function reveal() {
    if (!challenge || revealJob.current) return
    const selected = challenge
    const job = new AbortController()
    revealJob.current = job
    setRevealing(true)
    setRevealError('')
    try {
      const response = await fetch('/api/settings/api-keys', {
        method: 'POST', cache: 'no-store', signal: job.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: selected, password }),
      })
      const data = await response.json()
      if (!response.ok) throw Error(data.error || 'Não foi possível revelar a chave.')
      if (job.signal.aborted) return
      setRevealed(old => ({ ...old, [selected]: data.key }))
      closeChallenge()
    } catch (cause) {
      if (!job.signal.aborted) setRevealError(cause instanceof Error ? cause.message : 'Não foi possível revelar a chave.')
    } finally {
      if (revealJob.current === job) {
        revealJob.current = null
        setRevealing(false)
        setPassword('')
      }
    }
  }

  async function save(provider: Provider, remove = false) {
    if (remove && !await confirmDialog({ title: 'Remover esta chave?', description: 'A chave pessoal será apagada do Arsenal Express. Isso não revoga a chave no provedor.', confirmLabel: 'Remover chave', tone: 'danger' })) return
    setBusy(provider)
    setRevealed(emptyValues())
    try {
      const response = await fetch('/api/settings/api-keys', {
        method: remove ? 'DELETE' : 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, ...(!remove ? { key: values[provider].trim() } : {}) }),
      })
      const data = await response.json()
      if (!response.ok) throw Error(data.error)
      setValues(old => ({ ...old, [provider]: '' }))
      setEditing(old => ({ ...old, [provider]: false }))
      await load()
      toast.success(remove ? 'Chave pessoal removida.' : 'Chave salva com segurança.')
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Não foi possível salvar a chave.')
    } finally { setBusy(null) }
  }

  return <div className="mx-auto max-w-3xl space-y-6">
    <Link href={returnTo} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary"><ArrowLeft className="h-4 w-4" />{returnTo.startsWith('/project/') ? 'Voltar à edição' : 'Voltar aos projetos'}</Link>
    <header><p className="eyebrow">Configurações da conta</p><h1 className="mt-2 font-display text-3xl font-bold">Suas chaves de API</h1><p className="mt-3 text-muted-foreground">Gerencie as chaves usadas pelos serviços de inteligência artificial nos seus projetos.</p></header>
    {error && <div role="alert" className="rounded-lg border border-destructive p-4 text-sm"><p>{error}</p><Button variant="outline" className="mt-3" onClick={() => { setLoading(true); void load().catch(e => setError(e.message)).finally(() => setLoading(false)) }}>Tentar novamente</Button></div>}
    <form className="flex flex-wrap items-center gap-2" onSubmit={async event => {
      event.preventDefault()
      const provider = accountProvider + ':' + accountName.trim()
      if (!/^(google|elevenlabs|daydream|musicapi):[A-Za-z0-9_@.+-]{1,128}$/.test(provider)) { toast.error('Informe um nome de conta válido.'); return }
      if (keys.some(k => k.provider === provider)) { toast.error('Esta conta já existe.'); return }
      if (busy !== null) return
      setBusy(provider)
      try {
        const response = await fetch('/api/settings/api-keys', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider, key: newAccountKey.trim() }),
        })
        const data = await response.json()
        if (!response.ok) throw Error(data.error || 'Não foi possível adicionar a conta.')
        setNewAccountKey('')
        setAccountName('')
        await load()
        const group = document.getElementById('service-' + accountProvider) as HTMLDetailsElement | null
        if (group) group.open = true
        toast.success('Conta adicionada com a chave salva.')
      } catch (cause) {
        toast.error(cause instanceof Error ? cause.message : 'Não foi possível adicionar a conta.')
      } finally { setBusy(null) }
    }}>
      <select aria-label="Provedor da nova conta" value={accountProvider} disabled={busy !== null} onChange={e => setAccountProvider(e.target.value)}><option value="google">Google · Gemini e Lyria</option><option value="elevenlabs">ElevenLabs</option><option value="daydream">Daydream</option><option value="musicapi">MusicAPI</option></select>
      <input required maxLength={128} placeholder="Nome da conta" aria-label="Nome da conta" value={accountName} disabled={busy !== null} onChange={e => setAccountName(e.target.value)} />
      <input required type="password" autoComplete="new-password" minLength={20} maxLength={1024} placeholder="Chave de API da nova conta" aria-label="Chave de API da nova conta" value={newAccountKey} disabled={busy !== null} onChange={e => setNewAccountKey(e.target.value)} />
      <Button type="submit" variant="outline" disabled={loading || busy !== null || !!error || newAccountKey.trim().length < 20}>Adicionar conta</Button>
    </form>
    {isAdmin && <R2Settings returnTo={returnTo} />}
    {baseProviders.map(service => (
      <details key={service.id} id={'service-' + service.id} className="rounded-xl border border-border bg-surface-1">
        <summary className="cursor-pointer rounded-xl px-5 py-4 font-display text-lg font-semibold focus-visible:outline-primary">{service.title}</summary>
        <div className="divide-y divide-border border-t border-border">
        {providers.filter(provider => provider.id.split(':')[0] === service.id).map(provider => {
      const saved = keys.find(key => key.provider === provider.id)
      return <section key={provider.id} className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 font-display text-xl font-semibold"><KeyRound className="h-5 w-5 text-primary" />{provider.id.split(':')[1] || 'Conta padrão'}</h2><span className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground">{loading ? 'Carregando…' : error ? 'Status indisponível' : saved ? 'Chave configurada' : 'Não configurada'}</span></div>
        <p className="text-sm text-muted-foreground">{provider.description}</p>
        {saved && /^(elevenlabs|daydream|musicapi)(:|$)/.test(provider.id) && <div><Button variant="outline" onClick={async()=>{
          try {
            const r=await fetch('/api/elevenlabs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'usage',account:provider.id})})
            const d=await r.json()
            if(!r.ok)throw Error(d.error)
            setUsage(old=>({...old,[provider.id]:provider.id.startsWith('musicapi') ? d.remaining+' créditos disponíveis' : provider.id.startsWith('daydream') ? d.used+' de '+d.limit+' gerações usadas · '+d.remaining+' restantes' : d.used.toLocaleString('pt-BR')+' de '+d.limit.toLocaleString('pt-BR')+' créditos usados'}))
          }catch(e){toast.error(e instanceof Error?e.message:'Falha ao consultar créditos.')}
        }}>Consultar créditos</Button> {usage[provider.id]}</div>}
        {saved && <>
          <p className="text-xs text-muted-foreground">{saved.source === 'server' ? 'Chave do servidor em uso pela sua conta de administrador.' : 'Chave pessoal em uso.'}{saved.updated_at ? ' Atualizada em ' + new Date(saved.updated_at).toLocaleDateString('pt-BR') + '.' : ''}</p>
          <label htmlFor={'configured-' + provider.id} className="block text-sm font-medium">Chave em uso</label>
          <div className="flex gap-2"><input id={'configured-' + provider.id} type="text" readOnly autoComplete="off" spellCheck={false} value={revealed[provider.id] || '••••••••••••' + saved.last_four} className="min-w-0 flex-1 rounded-md border border-border bg-surface-0 px-3 py-2 font-mono text-sm" />
            {saved.source === "personal" && <Button type="button" variant="outline" size="icon" disabled={busy !== null || !!error} aria-label={revealed[provider.id] ? 'Ocultar chave ' + provider.title : 'Revelar chave ' + provider.title} onClick={() => {
              if (revealed[provider.id]) setRevealed(old => ({ ...old, [provider.id]: '' }))
              else { setChallenge(provider.id); setPassword(''); setRevealError('') }
            }}>{revealed[provider.id] ? <EyeOff /> : <Eye />}</Button>}</div>
          {!editing[provider.id] && <Button type="button" variant="outline" onClick={() => setEditing(old => ({ ...old, [provider.id]: true }))}>Usar outra chave</Button>}
        </>}
        {(!saved || editing[provider.id]) && <form onSubmit={event => { event.preventDefault(); void save(provider.id) }} className="space-y-3">
          <label htmlFor={'key-' + provider.id} className="block text-sm font-medium">{saved ? 'Nova chave pessoal' : 'Chave de API'}</label>
          <input id={'key-' + provider.id} type="password" autoComplete="new-password" autoCapitalize="none" spellCheck={false} maxLength={1024} value={values[provider.id] || ''} onChange={e => setValues(old => ({ ...old, [provider.id]: e.target.value }))} placeholder="Cole sua chave aqui" disabled={loading || busy !== null || !!error} className="w-full rounded-md border border-border bg-surface-0 px-3 py-2 text-sm" />
          <div className="flex flex-wrap items-center gap-3"><Button type="submit" disabled={loading || busy !== null || (values[provider.id] || '').trim().length < 20 || !!error}>{busy === provider.id ? 'Salvando…' : 'Salvar chave'}</Button>{saved && <Button type="button" variant="ghost" onClick={() => { setEditing(old => ({ ...old, [provider.id]: false })); setValues(old => ({ ...old, [provider.id]: '' })) }}>Cancelar</Button>}</div>
        </form>}
        <div className="flex flex-wrap items-center gap-3">{saved?.source === 'personal' && <Button type="button" variant="ghost" disabled={busy !== null || !!error} onClick={() => void save(provider.id, true)}>Remover chave pessoal</Button>}<a className="text-sm text-primary underline underline-offset-4" href={provider.url} target="_blank" rel="noopener noreferrer">Obter chave no provedor</a></div>
      </section>
        })}
        </div>
      </details>
    ))}
    <p className="rounded-lg border border-border p-4 text-sm text-muted-foreground">Uma chave pessoal tem prioridade sobre a chave do servidor. Para revelar uma chave pessoal, confirme a senha da sua conta. Ela volta a ficar oculta após um minuto ou ao sair desta aba.</p>
    <Dialog open={challenge !== null} onOpenChange={open => { if (!open) closeChallenge() }}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>Confirme sua senha</DialogTitle><DialogDescription>Digite a senha da sua conta para revelar a chave {providers.find(p => p.id === challenge)?.title}.</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={event => { event.preventDefault(); void reveal() }}>
          <label className="block text-sm">Senha da conta<input type="password" autoComplete="current-password" required maxLength={1024} value={password} onChange={e => setPassword(e.target.value)} disabled={revealing} className="mt-2 block w-full rounded-md border border-border bg-surface-0 px-3 py-2" /></label>
          {revealError && <p role="alert" className="text-sm text-destructive">{revealError}</p>}
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={closeChallenge}>Cancelar</Button><Button type="submit" disabled={revealing || !password}>{revealing ? 'Confirmando…' : 'Revelar chave'}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  </div>
}
