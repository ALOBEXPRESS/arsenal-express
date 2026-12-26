const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
function load(file, imports = {}) {
  const exports = {}
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new Function('require', 'exports', source)(id => imports[id] || require(id), exports)
  return exports
}
const { waitForMusicTask, MusicTaskError } = load('lib/musicTask.ts')
const { streamMusicSubmission } = load('lib/musicSubmission.ts')
const task = { taskId: 'existing-task', account: 'musicapi:account@example.com' }
test('slow status requests keep polling the same task without submitting a generation', async () => {
  const previous = global.fetch
  const calls = []
  const replies = [new DOMException('slow', 'TimeoutError'), new Response('{}', { status: 504 }), new Response('{}', { status: 202 }), new Response('audio', { headers: { 'Content-Type': 'audio/mpeg' } })]
  global.fetch = async (url, options) => {
    calls.push(JSON.parse(options.body))
    const reply = replies.shift()
    if (reply instanceof Error) throw reply
    return reply
  }
  try {
    const response = await waitForMusicTask(task, new AbortController().signal, { intervalMs: 0, timeoutMs: 1000 })
    assert.equal(await response.text(), 'audio')
    assert.equal(calls.length, 4)
    for (const call of calls) assert.deepEqual(call, { action: 'music-status', ...task })
  } finally { global.fetch = previous }
})
test('provider-confirmed failures are terminal, while polling expiry can resume', async () => {
  const previous = global.fetch
  global.fetch = async () => new Response(JSON.stringify({ error: 'Provider failed' }), { status: 422, headers: { 'X-Music-Task-State': 'failed' } })
  try {
    await assert.rejects(waitForMusicTask(task, new AbortController().signal, { intervalMs: 0 }), e => e instanceof MusicTaskError && e.terminal)
    await assert.rejects(waitForMusicTask(task, new AbortController().signal, { timeoutMs: 0 }), e => e instanceof MusicTaskError && !e.terminal)
  } finally { global.fetch = previous }
})
test('submission returns its task as streamed JSON and submits only once', async () => {
  let count = 0
  const response = streamMusicSubmission(async () => {
    count++
    return Response.json(task, { status: 202 })
  }, new AbortController().signal)
  assert.equal(response.status, 202)
  assert.deepEqual(await response.json(), { ...task, status: 202 })
  assert.equal(count, 1)
})
test('uncertain submissions report an error without retrying generation', async () => {
  let count = 0
  const response = streamMusicSubmission(async () => { count++; throw new DOMException('slow', 'TimeoutError') }, new AbortController().signal)
  const result = await response.json()
  assert.equal(result.status, 504)
  assert.match(result.error, /antes de repetir/)
  assert.equal(count, 1)
})
const routeImports = {
  '@/lib/requestOrigin': { isAllowedOrigin: () => true },
  '@/lib/musicPrompt': { fitDaydreamPrompt: s => s },
  '@/lib/elevenlabsAccounts': {},
  '@/lib/supabase/server': { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'user', email: 'test@example.com' } } }) }, rpc: async () => ({ data: { allowed: true } }) }) },
  '@/lib/storage/admin': {},
  '@/lib/apiCredentials': { effectiveApiKey: async () => 'fake-key' },
  '@/lib/musicSubmission': { streamMusicSubmission },
}
const { POST } = load('app/api/elevenlabs/route.ts', routeImports)
function request() {
  return new Request('http://localhost/api/elevenlabs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'music-status', ...task }) })
}
test('route treats status and audio download timeouts as pending', async () => {
  const previous = global.fetch
  const quiet = console.error
  console.error = () => {}
  try {
    global.fetch = async () => { throw new DOMException('slow', 'TimeoutError') }
    assert.equal((await POST(request())).status, 202)
    let count = 0
    global.fetch = async () => {
      if (++count === 1) return Response.json({ data: [{ state: 'completed', audio_url: 'https://files.musicapi.ai/test.mp3' }] })
      return { ok: true, arrayBuffer: async () => { throw new DOMException('slow', 'TimeoutError') } }
    }
    assert.equal((await POST(request())).status, 202)
  } finally { global.fetch = previous; console.error = quiet }
})
test('route labels a confirmed failure and streams a completed download', async () => {
  const previous = global.fetch
  try {
    global.fetch = async () => Response.json({ data: [{ state: 'failed' }] })
    const failed = await POST(request())
    assert.equal(failed.status, 422)
    assert.equal(failed.headers.get('X-Music-Task-State'), 'failed')
    let count = 0
    global.fetch = async () => ++count === 1
      ? Response.json({ data: [{ state: 'completed', audio_url: 'https://files.musicapi.ai/test.mp3' }] })
      : new Response('audio', { headers: { 'Content-Type': 'audio/mpeg' } })
    const ready = await POST(request())
    assert.equal(ready.status, 200)
    assert.equal(await ready.text(), 'audio')
  } finally { global.fetch = previous }
})

