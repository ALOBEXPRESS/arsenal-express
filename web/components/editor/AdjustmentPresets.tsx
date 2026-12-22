'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import type { AdjustClip } from '@/types/project'

type Settings = Omit<AdjustClip, 'id'>
type Preset = { id: string; name: string; settings: Settings }
const storageKey = 'arsenal-express:adjustment-presets:v1'

function readPresets(): Preset[] {
  const data: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
  if (!Array.isArray(data)) return []
  return data.filter(preset => typeof preset?.id === 'string' &&
    typeof preset.name === 'string' && preset.settings &&
    Number.isFinite(preset.settings.start) && preset.settings.start >= 0 &&
    Number.isFinite(preset.settings.duration) && preset.settings.duration > 0)
}

export function AdjustmentPresets({ clip, onLoad }: {
  clip: AdjustClip
  onLoad: (settings: Settings) => void
}) {
  const [presets, setPresets] = useState<Preset[]>([])
  const [selected, setSelected] = useState('')
  const [name, setName] = useState('')

  useEffect(() => {
    const refresh = () => {
      try { setPresets(readPresets()) }
      catch { setPresets([]) }
    }
    refresh()
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])

  function save() {
    const label = name.trim()
    if (!label) return
    try {
      const { id: _clipId, ...settings } = clip
      const preset = { id: crypto.randomUUID(), name: label, settings }
      const next = [...readPresets(), preset]
      localStorage.setItem(storageKey, JSON.stringify(next))
      setPresets(next)
      setSelected(preset.id)
      setName('')
      toast.success('Predefinição salva.')
    } catch {
      toast.error('Não foi possível salvar a predefinição neste navegador.')
    }
  }

  const preset = presets.find(item => item.id === selected)
  function load() {
    if (!preset) return
    // Clear optional effects when they were absent in the saved layer.
    onLoad({ filter_intensity: undefined, scene_filter: undefined, gradient: undefined, ...preset.settings })
    toast.success('Predefinição carregada.')
  }

  const fieldStyle = 'w-full rounded border border-border bg-surface-0 p-2 text-xs'
  return (
    <div className="space-y-3">
      <label className="block space-y-1 text-xs">
        <span>Predefinições salvas</span>
        <select className={fieldStyle} value={preset?.id ?? ''} onChange={event => setSelected(event.target.value)}>
          <option value="">{presets.length ? 'Escolha uma predefinição' : 'Nenhuma predefinição salva'}</option>
          {presets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <Button type="button" variant="outline" size="sm" className="w-full" onClick={load} disabled={!preset}>
        Carregar predefinição
      </Button>
      <label className="block space-y-1 text-xs">
        <span>Nome da nova predefinição</span>
        <input className={fieldStyle} value={name} maxLength={80} onChange={event => setName(event.target.value)} />
      </label>
      <Button type="button" variant="outline" size="sm" className="w-full" onClick={save} disabled={!name.trim()}>
        Salvar predefinição
      </Button>
      <p className="text-xs text-muted-foreground">Salva neste navegador. Ao carregar, o início e a duração também são aplicados.</p>
    </div>
  )
}
