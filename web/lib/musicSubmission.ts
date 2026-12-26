/**
 * JSON whitespace keeps Heroku's connection active while the provider
 * acknowledges a submission. The caller reads the final JSON envelope.
 */
export function streamMusicSubmission(
  operation: (signal: AbortSignal) => Promise<Response>,
  requestSignal: AbortSignal,
): Response {
  const controller = new AbortController()
  const signal = AbortSignal.any([requestSignal, controller.signal, AbortSignal.timeout(120000)])
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(stream) {
      stream.enqueue(encoder.encode(' '))
      const heartbeat = setInterval(() => stream.enqueue(encoder.encode(' ')), 10000)
      const cleanup = () => {
        clearInterval(heartbeat)
        signal.removeEventListener('abort', abort)
      }
      const abort = () => { cleanup(); stream.error(signal.reason) }
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) { abort(); return }
      void (async () => {
        try {
          const response = await operation(signal)
          const result = await response.json()
          if (!signal.aborted) {
            stream.enqueue(encoder.encode(JSON.stringify({ ...result, status: response.status })))
            stream.close()
          }
        } catch {
          if (!signal.aborted) {
            stream.enqueue(encoder.encode(JSON.stringify({
              error: 'O MusicAPI não confirmou o envio. Confira o histórico no provedor antes de repetir para evitar cobrança duplicada.',
              status: 504,
            })))
            stream.close()
          }
        } finally { cleanup() }
      })()
    },
    cancel() { controller.abort() },
  })
  return new Response(body, {
    status: 202,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' },
  })
}
