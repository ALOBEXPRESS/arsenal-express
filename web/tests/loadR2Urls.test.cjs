const { test } = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const code = ts.transpileModule(require('fs').readFileSync('lib/storage/loadR2Urls.ts','utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText
function loader(fetch) {
  const api = {}
  new Function('exports','fetch',code)(api, fetch)
  return api.loadR2Urls
}

test('643 clips use six batches with at most three in flight', async () => {
  let active = 0, peak = 0, calls = 0
  const load = loader(async (_, {body}) => {
    calls++
    peak = Math.max(peak, ++active)
    await new Promise(resolve => setImmediate(resolve))
    active--
    return Response.json(Object.fromEntries(JSON.parse(body).map(id => [id, 'url-'+id])))
  })
  const result = await load(Array.from({length:643},(_,i)=>String(i)))
  assert.equal(calls,6)
  assert.equal(peak,3)
  assert.equal(result.size,643)
  assert.equal(result.get('642'),'url-642')
})

test('retry a temporary error and only missing links after partial success', async () => {
  const calls = []
  const load = loader(async (_, {body}) => {
    calls.push(JSON.parse(body))
    if (calls.length === 1) return new Response(null,{status:503})
    return Response.json(calls.length === 2 ? {a:'one'} : {b:'two'})
  })
  assert.equal((await load(['a','b','a'])).size,2)
  assert.deepEqual(calls,[['a','b'],['a','b'],['b']])
})
