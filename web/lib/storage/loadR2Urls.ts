export async function loadR2Urls(ids: string[], signal?: AbortSignal) {
  const urls = new Map<string, string>()
  const queue = [...new Set(ids)]
  async function worker() {
    while (queue.length) {
      let batch = queue.splice(0, 120)
      for (let attempt = 0; attempt < 3 && batch.length; attempt++) {
        signal?.throwIfAborted()
        try {
          const timeout = AbortSignal.timeout(20000)
          const response = await fetch('/api/media/urls', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(batch), signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
          })
          if (response.ok) {
            const result = await response.json()
            for (const id of batch) if (typeof result[id] === 'string' && result[id]) urls.set(id, result[id])
            batch = batch.filter(id => !urls.has(id))
          } else if ([400, 401, 403].includes(response.status)) break
        } catch { signal?.throwIfAborted() }
        if (batch.length && attempt < 2) await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)))
      }
    }
  }
  await Promise.all([worker(), worker(), worker()])
  return urls
}
