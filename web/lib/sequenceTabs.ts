/** Restore the editor tabs only when refreshing the same active sequence. */
export function restoreSequenceTabs(saved: string | null, activeId: string, reload: boolean): string[] {
  if (!reload || !saved) return [activeId]
  try {
    const state = JSON.parse(saved)
    if (state.activeId !== activeId || !Array.isArray(state.ids)) return [activeId]
    return [...new Set<string>([...state.ids.filter((id: unknown): id is string => typeof id === 'string'), activeId])]
  } catch {
    return [activeId]
  }
}
