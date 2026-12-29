export function resolveSceneOrder<T extends { id: string }>(scenes: T[], order: string[]): T[] {
  const byId = new Map(scenes.map(scene => [scene.id, scene]))
  if (order.length !== scenes.length || new Set(order).size !== scenes.length ||
      order.some(id => !byId.has(id))) throw new Error('A proposta precisa incluir cada cena exatamente uma vez.')
  return order.map(id => byId.get(id)!)
}

export function speechInCut(
  segments: { start: number; end: number; text: string }[],
  offset: number,
  duration: number,
  rate: number,
) {
  const end = offset + duration * rate
  return segments.filter(segment => segment.end > offset && segment.start < end)
    .map(segment => segment.text.trim()).filter(Boolean).join(' ').slice(0, 2500)
}
