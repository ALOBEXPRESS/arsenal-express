const saves = new Map<string, Set<{
  save: (strict?: boolean) => Promise<void>
  hasPending: () => boolean
}>>()

export function registerEditorSave(projectId: string, save: (strict?: boolean) => Promise<void>, hasPending: () => boolean) {
  const entry = { save, hasPending }
  const entries = saves.get(projectId) || new Set()
  entries.add(entry)
  saves.set(projectId, entries)
  return () => {
    entries.delete(entry)
    if (!entries.size) saves.delete(projectId)
  }
}

export function hasPendingEditorSaves(projectId: string) {
  return [...(saves.get(projectId) || [])].some(entry => entry.hasPending())
}

/** Every mounted inspector and timeline must finish saving before navigation. */
export async function flushEditorSaves(projectId: string) {
  await Promise.all([...(saves.get(projectId) || [])].filter(entry => entry.hasPending()).map(entry => entry.save(true)))
}

export function editorReturnPath(value: string | null) {
  if (!value?.startsWith('/project/')) return '/dashboard'
  try {
    const url = new URL(value, 'https://editor.local')
    if (!/^\/project\/[a-f0-9-]{36}$/i.test(url.pathname)) return '/dashboard'
    const sequence = url.searchParams.get('sequence')
    return url.pathname + (sequence ? '?sequence=' + encodeURIComponent(sequence) + '&resume=1' : '?resume=1')
  } catch { return '/dashboard' }
}
