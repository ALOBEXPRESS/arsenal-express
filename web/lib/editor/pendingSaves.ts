const saves = new Map<string, Set<(strict?: boolean) => Promise<void>>>()

export function registerEditorSave(projectId: string, save: (strict?: boolean) => Promise<void>) {
  const entries = saves.get(projectId) || new Set()
  entries.add(save)
  saves.set(projectId, entries)
  return () => {
    entries.delete(save)
    if (!entries.size) saves.delete(projectId)
  }
}

/** Every mounted inspector and timeline must finish saving before navigation. */
export async function flushEditorSaves(projectId: string) {
  await Promise.all([...(saves.get(projectId) || [])].map(save => save(true)))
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
