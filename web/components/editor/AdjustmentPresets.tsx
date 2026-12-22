'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { createClient } from '@/lib/supabase/client'
import type { AdjustClip } from '@/types/project'

type Settings = Omit<AdjustClip, 'id'>
type Preset = { id: string; name: string; settings: Settings }
const storageKey = 'arsenal-express:adjustment-presets:v1'

const accountKeyPrefix = 'arsenal_adjustment_preset_'

function validPresets(data: unknown): Preset[] {
  if (!Array.isArray(data)) return []
  return data.filter(preset => typeof preset?.id === 'string' &&
    typeof preset.name === 'string' && preset.settings &&
    Number.isFinite(preset.settings.start) && preset.settings.start >= 0 &&
    Number.isFinite(preset.settings.duration) && preset.settings.duration > 0)
}

function accountPresets(metadata: Record<string, unknown>): Preset[] {
  return validPresets(Object.entries(metadata)
    .filter(([key]) => key.startsWith(accountKeyPrefix))
    .map(([, value]) => value))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
}

export function AdjustmentPresets({ clip, onLoad }: {
  clip: AdjustClip
  onLoad: (settings: Settings) => void
}) {
  const [presets, setPresets] = useState<Preset[]>([])
  const [selected, setSelected] = useState('')
  const [name, setName] = useState('')

  const [localPresets, setLocalPresets] = useState<Preset[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [readFailed, setReadFailed] = useState(false)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setReadFailed(false)
    try { setLocalPresets(validPresets(JSON.parse(localStorage.getItem(storageKey) ?? '[]'))) }
    catch { setLocalPresets([]) }

    async function loadAccount() {
      try {
        const { data, error } = await createClient().auth.getUser()
        if (error || !data.user) throw new Error('Account unavailable')
        if (active) setPresets(accountPresets(data.user.user_metadata))
      } catch {
        if (active) setReadFailed(true)
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadAccount()
    return () => { active = false }
  }, [refresh])

  async function storeOnAccount(items: Preset[]) {
    setSaving(true)
    try {
      // Each preset uses its own metadata key so adding one does not replace the list.
      const metadata = Object.fromEntries(items.map(item => [accountKeyPrefix + item.id, item]))
      const { data, error } = await createClient().auth.updateUser({ data: metadata })
      if (error || !data.user) throw new Error('Account update failed')
      setPresets(accountPresets(data.user.user_metadata))
      return true
    } catch {
      toast.error('Não foi possível salvar na conta. Tente novamente.')
      return false
    } finally {
      setSaving(false)
    }
  }

  async function save() {
    const label = name.trim()
    if (!label || saving || loading || readFailed) return

    const { id: _clipId, ...settings } = clip
    const preset = { id: crypto.randomUUID(), name: label, settings }
    if (!await storeOnAccount([preset])) return
    setSelected(preset.id)
    setName('')
    toast.success('Predefinição salva na sua conta.')
  }

  const pendingImport = localPresets.filter(item => !presets.some(preset => preset.id === item.id))
  async function importLocal() {
    if (saving || loading || readFailed || !pendingImport.length) return
    if (await storeOnAccount(pendingImport)) toast.success('Predefinições do navegador copiadas para sua conta.')
  }

  const preset = presets.find(item => item.id === selected)
  function load() {
    if (!preset) return
    // Clear optional effects when they were absent in the saved layer.
    const { start, duration, look, brightness, contrast, saturation, temperature, fade, vignette,
      filter_intensity, scene_filter, gradient } = preset.settings
    onLoad({ start, duration, look, brightness, contrast, saturation, temperature, fade, vignette,
      filter_intensity, scene_filter, gradient })
    toast.success('Predefinição carregada.')
  }

  const fieldStyle = 'w-full rounded border border-border bg-surface-0 p-2 text-xs'
  return (
    <div className="space-y-3">
      <label className="block space-y-1 text-xs">
        <span>Predefinições salvas</span>
        <select className={fieldStyle} disabled={loading || readFailed || saving} value={preset?.id ?? ''} onChange={event => setSelected(event.target.value)}>
          <option value="">{presets.length ? 'Escolha uma predefinição' : 'Nenhuma predefinição salva'}</option>
          {presets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <Button type="button" variant="outline" size="sm" className="w-full" onClick={load} disabled={!preset || loading || readFailed || saving}>
        Carregar predefinição
      </Button>
      <label className="block space-y-1 text-xs">
        <span>Nome da nova predefinição</span>
        <input className={fieldStyle} value={name} maxLength={80} onChange={event => setName(event.target.value)} />
      </label>
      <Button type="button" variant="outline" size="sm" className="w-full" onClick={save} disabled={!name.trim() || loading || readFailed || saving}>
        Salvar predefinição
      </Button>
      {loading && <p role="status" className="text-xs text-muted-foreground">Carregando da sua conta…</p>}
      {readFailed && (
        <div className="space-y-2">
          <p role="alert" className="text-xs text-muted-foreground">Não foi possível carregar as predefinições da conta.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setRefresh(value => value + 1)}>Tentar novamente</Button>
        </div>
      )}
      {pendingImport.length > 0 && !loading && !readFailed && (
        <Button type="button" variant="outline" size="sm" className="w-full" onClick={importLocal} disabled={saving}>
          Importar do navegador ({pendingImport.length})
        </Button>
      )}
      <p className="text-xs text-muted-foreground">Salva na sua conta. Ao carregar, o início e a duração também são aplicados.</p>
    </div>
  )
}
