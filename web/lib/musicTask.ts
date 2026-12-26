export type MusicTask = { taskId: string; account: string }

export class MusicTaskError extends Error {
  constructor(message: string, public terminal = false) {
    super(message)
    this.name = 'MusicTaskError'
  }
}

export async function waitForMusicTask(
  task: MusicTask,
  signal: AbortSignal,
  options: { intervalMs?: number; timeoutMs?: number } = {},
): Promise<Response> {
  const deadline = Date.now() + (options.timeoutMs ?? 300000)
  const interval = options.intervalMs ?? 3000
  while (!signal.aborted && Date.now() < deadline) {
    await new Promise<void>((resolve, reject) => {
      const finish = () => { signal.removeEventListener('abort', abort); resolve() }
      const timer = setTimeout(finish, interval)
      const abort = () => { clearTimeout(timer); reject(signal.reason) }
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) abort()
    })
    let response: Response
    try {
      response = await fetch('/api/elevenlabs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'music-status', ...task }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
      })
    } catch (cause) {
      if (signal.aborted) throw cause
      if (cause instanceof Error && ['TypeError', 'TimeoutError', 'AbortError'].includes(cause.name)) continue
      throw cause
    }
    if ([202, 429, 502, 503, 504].includes(response.status)) {
      await response.body?.cancel()
      continue
    }
    if (!response.ok) {
      const details = await response.json().catch(() => null)
      throw new MusicTaskError(details?.error || 'Não foi possível consultar a música.', response.headers.get('X-Music-Task-State') === 'failed')
    }
    return response
  }
  signal.throwIfAborted()
  throw new MusicTaskError('A música continua pendente. Clique em Retomar música para consultar o mesmo pedido.')
}
