export function fitDaydreamPrompt(text: string): string {
  const clean = text.replace(/^\s*\**prompt musical\s*:\**\s*/iu, '').replace(/\s+/gu, ' ').trim()
  const chars = Array.from(clean)
  if (chars.length <= 400) return clean
  const prefix = chars.slice(0, 400).join('')
  const sentence = prefix.match(/^.*[.!?](?=\s|$)/u)?.[0]
  return sentence || prefix.replace(/\s+\S*$/u, '').trimEnd()
}
