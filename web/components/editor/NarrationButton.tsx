'use client'

import { waitForMusicTask, MusicTaskError, type MusicTask } from '@/lib/musicTask'

import { readApiJson } from '@/lib/readApiJson'
import { fitDaydreamPrompt } from '@/lib/musicPrompt'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useUploadAsset } from '@/lib/hooks/useAssets'
import type { Tracks } from '@/lib/hooks/useTracks'
import { captionCues, sequenceCaptionSources } from '@/lib/captions'
import { transcribeAsset } from '@/lib/transcription'
import { narrationVoices } from '@/lib/narrationVoices'
import type { TimedScene } from '@/lib/timeline'
import type { NarrationSegment } from '@/types/project'

async function requireNarrationAudio(response: Response) {
  if (!response.ok) await readApiJson(response, 'Falha ao gerar a voz')
  if (!response.headers.get('content-type')?.startsWith('audio/')) {
    throw Error('O servidor não retornou o áudio da narração. Tente novamente.')
  }
}

type Props = { onGenerated: (id: string) => void; projectId: string; sequenceId: string; tracks: Tracks; timeline: TimedScene[]; sequenceDuration: number }

export function NarrationButton({ onGenerated, projectId, sequenceId, tracks, timeline, sequenceDuration }: Props) {
  const upload = useUploadAsset()
  const [open, setOpen] = useState(false)
  const [account, setAccount] = useState('google')
  const [accounts, setAccounts] = useState<string[]>([])
  const elevenVoices = [{ id: 'JBFqnCBsd6RMkjVDRZzb', name: 'George' }, { id: 'Xb7hH8MSUJpSbSDYk0k2', name: 'Alice' }]
  const eleven = account.split(':')[0] === 'elevenlabs'
  const [voice, setVoice] = useState<string>(narrationVoices[0])
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const job = useRef<AbortController | null>(null)
  const cache = useRef(new Map<string, { assetId: string; duration: number }>())
  const signature = JSON.stringify([timeline.map(t => [t.scene.id, t.start, t.duration, t.trim, t.rate]), tracks.narrationTrack])
  const latest = useRef(signature)
  latest.current = signature
  useEffect(() => () => job.current?.abort(), [])

  function loadAccounts() {
    void fetch('/api/settings/api-keys', { cache: 'no-store' }).then(async response => {
      if (!response.ok) throw Error()
      const data = await response.json()
      setAccounts(data.keys.map((key: {provider: string}) => key.provider).filter((id: string) => id.includes(':')))
    }).catch(() => toast.error('Não foi possível carregar as contas adicionais.'))
  }
  const draftKey = `syncexpress.narrationDraft.${projectId}.${sequenceId}`
  function saveDraft(sceneId: string, text: string) {
    setTexts(previous => {
      const next = { ...previous, [sceneId]: text }
      try { localStorage.setItem(draftKey, JSON.stringify(next)) } catch {}
      return next
    })
  }
  const [finaleOnly, setFinaleOnly] = useState(false)
  function show() {
    setFinaleOnly(false)
    loadAccounts()
    let saved: Record<string, string> = {}
    try {
      const value = JSON.parse(localStorage.getItem(draftKey) || '{}')
      if (value && typeof value === 'object' && !Array.isArray(value)) saved = value
    } catch {}
    setTexts(Object.fromEntries(timeline.map(t => {
      const script = t.scene.narration_text?.trim() || ''
      return [t.scene.id, typeof saved[t.scene.id] === 'string' ? saved[t.scene.id] : (/^cena\s*\d+$/i.test(script) ? '' : script)]
    })))
    setError('')
    setOpen(true)
  }

  const suggestions = useRef(new Map<string, string>())
  const prepared = useRef(new Map<string, Blob>())

  async function suggestFinale(purpose: 'finale' | 'music' = 'finale') {
    if (job.current || !timeline.length) return
    const controller = new AbortController()
    job.current = controller
    const { signal } = controller
    const last = timeline[timeline.length - 1]
    const end = last.start + last.duration
    const sources = sequenceCaptionSources(
      timeline.flatMap(t => t.videoAsset ? [{ assetId: t.videoAsset.id, start: t.start, duration: t.duration, offset: t.trim, rate: t.rate }] : []),
      tracks.narrationTrack.filter(n => (n.volume ?? 1) > 0).map(n => ({ assetId: n.asset_id, start: n.start, duration: n.duration, offset: n.in_point || 0, rate: n.speed || 1 })),
    )
    const captionText = tracks.overlays.filter(o => o.auto_caption && o.start < end && o.text_content?.trim())
      .sort((a,b) => a.start - b.start)
      .map(o => o.text_content!.trim()).join(' ')
    const key = JSON.stringify([purpose, captionText, sources, last.scene.id, purpose === 'music' ? seconds : last.duration])
    setError('')
    try {
      let text = suggestions.current.get(key)
      if (!text) {
        setProgress(captionText ? 'Usando legendas da sequência…' : 'Consultando transcrições das mídias…')
        const cues = []
        const transcripts = new Map<string, Awaited<ReturnType<typeof transcribeAsset>>>()
        for (const source of captionText ? [] : sources) {
          signal.throwIfAborted()
          const transcript = transcripts.get(source.assetId) ?? await transcribeAsset(source.assetId).catch(cause => {
            if (purpose === 'music' && cause instanceof Error && /24\s*MB/i.test(cause.message)) return null
            throw cause
          })
          if (!transcript) break
          transcripts.set(source.assetId, transcript)
          cues.push(...captionCues(transcript.segments, source, end))
        }
        const transcript = captionText || cues.sort((a, b) => a.start - b.start).map(c => c.text).join(' ')
        if (!transcript.trim() && purpose === 'music') {
          const context = timeline.map(item => item.scene.narration_text?.trim()).filter(Boolean).join(' ')
          if (!context || !timeline.some(item => (item.scene.narration_text?.trim().length ?? 0) > 12)) {
            saveMusicPrompt('Trilha instrumental original para novela dramática, sem voz. Piano delicado e cordas suaves, andamento moderado, tensão crescente e final discreto. Deixe espaço para os diálogos.')
            setError('Sugestão geral para novela. Edite a descrição para combinar com as cenas.')
            return
          }
          setProgress('Usando as descrições das cenas…')
        }
        const story = transcript || (purpose === 'music' ? timeline.map(item => item.scene.narration_text).join(' ') : '')
        if (!story.trim()) throw Error('Nenhuma fala encontrada para sugerir o encerramento.')
        setProgress(purpose === 'music' ? 'Sugerindo trilha…' : 'Escrevendo a situação final…')
        const response = await fetch('/api/narration/finale', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose, transcript: story.slice(0, 90000), duration: purpose === 'music' ? seconds : last.duration }), signal })
        const data = await readApiJson(response, 'Não foi possível preparar a sugestão')
        text = String(data.text)
        suggestions.current.set(key, text)
      }
      if (latest.current !== signature) throw Error('A sequência mudou. Gere a sugestão novamente.')
      if (purpose === 'music') {
        saveMusicPrompt(fitDaydreamPrompt(text))
        return
      }
      saveDraft(last.scene.id, text)
      setFinaleOnly(true)
      const audioKey = JSON.stringify([last.scene.id, account, voice, text])
      if (!prepared.current.has(audioKey) && !cache.current.has(audioKey)) {
        setProgress('Preparando a voz…')
        const response = await fetch('/api/narration/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account, voice, text }), signal })
        await requireNarrationAudio(response)
        prepared.current.set(audioKey, await response.blob())
      }
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Falha ao sugerir a situação final.')
    } finally {
      job.current = null
      if (!signal.aborted) setProgress('')
    }
  }

  async function generate() {
    if (job.current) return
    const controller = new AbortController()
    job.current = controller
    const { signal } = controller
    const clips: NarrationSegment[] = []
    const ensureCurrent = () => {
      signal.throwIfAborted()
      if (latest.current !== signature) throw Error('A timeline mudou. Confira os trechos e tente novamente.')
    }
    setError('')
    setOpen(false)
    setProgress('Gerando narração…')
    try {
      for (const [index, scene] of timeline.entries()) {
        if (finaleOnly && index !== timeline.length - 1) continue
        const text = texts[scene.scene.id]?.trim()
        if (!text) continue
        ensureCurrent()
        setProgress(`Gerando cena ${index + 1} de ${timeline.length}…`)
        const key = JSON.stringify([scene.scene.id, account, voice, text])
        let source = cache.current.get(key)
        if (!source) {
          let audio = prepared.current.get(key)
          if (!audio) {
            const response = await fetch('/api/narration/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account, voice, text }), signal })
            await requireNarrationAudio(response)
            audio = await response.blob()
          }
          const file = new File([audio], `Narração - Cena ${index + 1} - ${voice}.${eleven ? 'mp3' : 'wav'}`, { type: audio.type })
          ensureCurrent()
          const asset = await upload.mutateAsync({ project_id: projectId, sequenceId, narration: true, type: 'audio', file, signal })
          const duration = asset.duration_seconds ?? asset.duration
          if (!duration || !Number.isFinite(duration)) throw Error('Não foi possível medir o áudio da cena.')
          source = { duration, assetId: asset.id }
          cache.current.set(key, source)
        }
        const closing = index === timeline.length - 1 && source.duration > scene.duration
        const speed = closing ? 1 : Math.max(1, source.duration / scene.duration)
        const start = closing ? Math.max(0, ...clips.map(c => c.start + c.duration), scene.start + scene.duration - source.duration) : scene.start
        if (speed > 2) throw Error(`O texto da cena ${index + 1} ficou longo para o corte. Encurte a fala e tente novamente.`)
        clips.push({ scene_id: scene.scene.id, scene_timing: { start: scene.start, duration: scene.duration }, asset_id: source.assetId, start, duration: closing ? source.duration : Math.min(source.duration, scene.duration), speed, volume: 1 })
      }
      ensureCurrent()
      if (!clips.length) return
      await tracks.saveGeneratedNarration(clips)
      if (!signal.aborted) {
        onGenerated(`narration:${clips[0].asset_id}:${clips[0].scene_id ?? ''}`)
        toast.success('Narração adicionada à sequência.')
        setOpen(false)
      }
    } catch (cause) {
      if (!signal.aborted) {
        const message = cause instanceof Error ? cause.message : 'Falha ao gerar narração.'
        setError(message)
        toast.error(message)
      }
    } finally {
      job.current = null
      if (!signal.aborted) setProgress('')
    }
  }

  const [musicOpen,setMusicOpen]=useState(false)
  const [replaceMusic, setReplaceMusic] = useState(false)
  const [prompt,setPrompt]=useState('')
  const promptStorageKey = `syncexpress.musicPrompt.${projectId}.${sequenceId}`
  useEffect(() => {
    try { setPrompt(localStorage.getItem(promptStorageKey) ?? '') }
    catch { setPrompt('') }
  }, [promptStorageKey])
  function saveMusicPrompt(value: string) {
    setPrompt(value)
    try { localStorage.setItem(promptStorageKey, value) } catch {}
  }
  const [seconds,setSeconds]=useState(60)
  const [musicAccount,setMusicAccount]=useState('musicapi')
  const musicTaskStorageKey = `syncexpress.musicTask.${projectId}.${sequenceId}`
  const [pendingMusicTask, setPendingMusicTask] = useState<MusicTask | null>(null)
  useEffect(() => {
    try {
      const task = JSON.parse(localStorage.getItem(musicTaskStorageKey) || 'null')
      const valid = task && typeof task.taskId === 'string' && task.taskId.length > 0 && task.taskId.length <= 256 && typeof task.account === 'string' && /^musicapi(?::[A-Za-z0-9_@.+-]{1,128})?$/.test(task.account)
      setPendingMusicTask(valid ? task : null)
      if (valid) setMusicAccount(task.account)
    } catch { setPendingMusicTask(null) }
  }, [musicTaskStorageKey])
  function rememberMusicTask(task: MusicTask | null) {
    setPendingMusicTask(task)
    try {
      if (task) localStorage.setItem(musicTaskStorageKey, JSON.stringify(task))
      else localStorage.removeItem(musicTaskStorageKey)
    } catch {}
  }
  const musicProviders = { elevenlabs: 'ElevenLabs', google: 'Google · Lyria', daydream: 'Daydream', musicapi: 'MusicAPI' }
  const provider = musicAccount.split(':')[0]
  const musicTooLong = provider === 'daydream' && Array.from(prompt.trim()).length > 400
  const providerAccounts = accounts.filter(id => id.startsWith(provider + ':'))
  const fieldStyle = 'mt-1.5 w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-primary'
  async function generateMusic(){
    if(job.current)return
    const controller=new AbortController()
    job.current=controller
    setProgress('Gerando música…')
    try {
      let response: Response
      if (pendingMusicTask) {
        setProgress('Consultando música pendente…')
        response = await waitForMusicTask(pendingMusicTask, controller.signal)
      } else {
        response = await fetch('/api/elevenlabs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'music',prompt:provider === 'daydream' ? fitDaydreamPrompt(prompt) : prompt,seconds:Math.max(3,Math.min(60,Math.round(seconds)||60)),account:musicAccount}),signal:controller.signal})
        if (provider === 'musicapi' && response.status === 202) {
          const result = await response.json()
          if (result.error) throw Error(result.error)
          const { taskId, account } = result
          if (typeof taskId !== 'string' || typeof account !== 'string') throw Error('MusicAPI retornou um pedido inválido. Confira o histórico antes de repetir.')
          const task = { taskId, account }
          rememberMusicTask(task)
          setMusicAccount(account)
          setProgress('Aguardando a música…')
          response = await waitForMusicTask(task, controller.signal)
        }
      }
      if (!response.ok) {
        const details = await response.json().catch(() => null)
        throw Error(details?.error || `O servidor interrompeu o pedido de música (HTTP ${response.status}). Confira o histórico do provedor antes de repetir.`)
      }
      if (!response.headers.get('content-type')?.startsWith('audio/')) throw Error('O servidor respondeu sem um arquivo de áudio. Confira o histórico do provedor.')
      const file=new File([await response.blob()],response.headers.get('Content-Type')?.includes('audio/mp4') ? 'Música instrumental.m4a' : 'Música instrumental.mp3',{type:response.headers.get('Content-Type') || 'audio/mpeg'})
      const asset=await upload.mutateAsync({project_id:projectId,sequenceId,type:'audio',file,signal:controller.signal})
      const length = Number(asset.duration_seconds ?? asset.duration)
      if (!Number.isFinite(length) || length <= 0) throw Error('A música foi salva na biblioteca, mas não foi possível medir sua duração.')
      const end = sequenceDuration > 0 ? sequenceDuration : length
      const clips = Array.from({ length: Math.ceil(end / length) }, (_, index) => ({
        id: crypto.randomUUID(), asset_id: asset.id, start: index * length,
        duration: Math.min(length, end - index * length), volume: 0.2, speed: 1,
      }))
      const clipId = clips[0].id
      controller.signal.throwIfAborted()
      if (replaceMusic) tracks.replaceMusic(clips)
      else tracks.replaceAudioParts([], clips)
      await tracks.flush(true)
      rememberMusicTask(null)
      setMusicOpen(false)
      onGenerated(`audio:${clipId}`)
      toast.success(replaceMusic ? 'Música substituída na faixa Áudio.' : 'Música adicionada à faixa Áudio.')
    } catch (e) {
      if (e instanceof MusicTaskError && e.terminal) rememberMusicTask(null)
      if (!controller.signal.aborted) toast.error(e instanceof Error ? e.message : 'Falha ao gerar música.')
    }
    finally{job.current=null;setProgress('')}
  }
  return <>
    <Button size="sm" variant="outline" disabled={!!progress} onClick={()=>{loadAccounts();setSeconds(Math.max(3, Math.min(60, Math.ceil(sequenceDuration) || 60)));setError('');setReplaceMusic(false);setMusicOpen(true)}}>Adicionar música</Button>
    <Dialog open={musicOpen} onOpenChange={value=>{if(!job.current)setMusicOpen(value)}}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>Adicionar música</DialogTitle><DialogDescription>Crie uma trilha instrumental para esta sequência.</DialogDescription></DialogHeader>
        <div className="grid min-w-0 gap-3 sm:grid-cols-[2fr_3fr]">
          <label className="min-w-0 text-sm">Provedor
            <select className={fieldStyle} value={provider} disabled={!!progress || !!pendingMusicTask} onChange={e=>setMusicAccount(e.target.value)}>
              {Object.entries(musicProviders).map(([id,name])=>{
                const disabled = id !== 'musicapi'
                return <option key={id} value={id} disabled={disabled}>{name}{disabled ? ' · Indisponível' : ''}</option>
              })}
            </select>
          </label>
          <label className="min-w-0 text-sm">Conta
            <select className={fieldStyle} value={musicAccount} disabled={!!progress || !!pendingMusicTask} onChange={e=>setMusicAccount(e.target.value)}>
              <option value={provider}>Padrão</option>
              {providerAccounts.map(id=><option key={id} value={id}>{id.split(':')[1]}</option>)}
            </select>
          </label>
        </div>
        <div>
          <div className="flex items-center justify-between gap-2"><label htmlFor="music-description" className="text-sm">Descrição da música</label>
            <Button size="sm" variant="outline" disabled={!!progress || !timeline.length} onClick={()=>suggestFinale('music')}>Sugerir música</Button>
          </div>
          <textarea id="music-description" className={fieldStyle+' min-h-24 resize-y'} maxLength={2000} value={prompt} onChange={e=>saveMusicPrompt(e.target.value)}/>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={replaceMusic} disabled={!!progress}
            onChange={event => setReplaceMusic(event.target.checked)} className="mt-1 accent-primary" />
          <span>
            Substituir música
            <span className="block text-xs text-muted-foreground">Troca os clipes da faixa Áudio pela nova música.</span>
          </span>
        </label>
        {pendingMusicTask && <p className="text-sm text-muted-foreground">Pedido pendente em {pendingMusicTask.account.split(':')[1] || 'Conta padrão'}. Retome para acompanhar a mesma geração.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap items-end justify-between gap-3 border-t border-border pt-4">
          <label className="text-sm">Duração em segundos
            <input className={fieldStyle+' block max-w-24 font-mono'} type="number" min={3} max={60} value={seconds || ''} onChange={e=>setSeconds(Number(e.target.value))} onBlur={()=>setSeconds(Math.max(3,Math.min(60,Math.round(seconds)||60)))}/>
          </label>
          {provider === 'daydream' && <p className={musicTooLong ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{Array.from(prompt.trim()).length}/400 caracteres{musicTooLong ? ' · A descrição será encurtada automaticamente para o Daydream.' : ''}</p>}
          <p className="text-xs text-muted-foreground">Gere de 3 a 60 segundos. Valores fora desse intervalo serão ajustados. A música será repetida até cobrir a sequência completa.</p>
          <Button disabled={!!progress||(!pendingMusicTask && (!prompt.trim()))} onClick={generateMusic}>{progress || (pendingMusicTask ? 'Retomar música' : 'Gerar e adicionar música')}</Button>
        </div>
      </DialogContent>
    </Dialog>
    <Button size="sm" variant="outline" disabled={!timeline.length || !!progress} onClick={show}>{progress || 'Gerar narração'}</Button>
    <Dialog open={open} onOpenChange={value => { if (!job.current) setOpen(value) }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Gerar narração</DialogTitle><DialogDescription>Escreva a fala de cada cena. Deixe o campo vazio para manter a cena sem narração.</DialogDescription></DialogHeader>
        <label className="grid gap-1 text-sm">Conta de narração
          <select value={account} disabled={!!progress} onChange={e => {
            setAccount(e.target.value)
            setVoice(e.target.value.startsWith('elevenlabs') ? elevenVoices[0].id : narrationVoices[0])
          }}>
            {['google', 'elevenlabs', ...accounts.filter(id => !id.startsWith('daydream:') && !id.startsWith('musicapi:'))].map(id => <option key={id} value={id}>{id.replace(/^google/, 'Gemini').replace(/^elevenlabs/, 'ElevenLabs').replace(':', ' · ')}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">Voz
          <select className="rounded-md border bg-background p-2" value={voice} disabled={!!progress} onChange={e => setVoice(e.target.value)}>
            {eleven ? elevenVoices.map(v => <option key={v.id} value={v.id}>{v.name}</option>) : narrationVoices.map(v => <option key={v}>{v}</option>)}
          </select>
        </label>
        {timeline.map((scene, i) => <label key={scene.scene.id} className="grid gap-1 text-sm">
          Cena {i + 1} · {scene.duration.toFixed(1)} s
          <textarea className="rounded-md border bg-background p-2" rows={2} maxLength={600} disabled={!!progress} value={texts[scene.scene.id] || ''} onChange={e => saveDraft(scene.scene.id, e.target.value)}/>
        </label>)}
        <Button type="button" variant="outline" disabled={!!progress} onClick={()=>suggestFinale()}>Sugerir Narração de Situação Final</Button>
        {tracks.narrationTrack.length > 0 && <p className="text-sm text-muted-foreground">As narrações já na timeline serão mantidas.</p>}
        {finaleOnly && <p className="text-sm">Somente a última cena será gerada. <Button type="button" variant="ghost" disabled={!!progress} onClick={() => setFinaleOnly(false)}>Gerar todas as cenas preenchidas</Button></p>}
        {progress && open && <p role="status">Essa ação pode demorar alguns minutos. Aguarde.</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error} <a className="underline" href="/settings/api-keys" target="_blank" rel="noreferrer">Chaves de API</a></p>}
        <DialogFooter><Button disabled={!!progress || !(finaleOnly ? texts[timeline.at(-1)?.scene.id ?? '']?.trim() : timeline.some(t => texts[t.scene.id]?.trim()))} onClick={generate}>
          {progress || (finaleOnly ? 'Adicionar narração final à timeline' : 'Gerar e adicionar à timeline')}
        </Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>
}
