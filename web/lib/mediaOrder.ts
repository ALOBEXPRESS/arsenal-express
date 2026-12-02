/** Scene prefixes precede generated IDs, which can also contain digits. */
export function sceneNumber(filename: string): number | undefined {
  const match = filename.match(/^(?:(?:v[ií]deo|video)[ _-]*)?(?:cena|scene)[ _-]*(\d+)(?=[ _.-]|$)/i)
  return match ? Number(match[1]) : undefined
}

/** Equal scene numbers retain the source order, including alternate takes. */
export function compareMediaNames(a: string, b: string): number {
  const left = sceneNumber(a)
  const right = sceneNumber(b)
  if (left !== undefined || right !== undefined) {
    if (left === undefined) return 1
    if (right === undefined) return -1
    return left - right
  }
  return a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' })
}
