const assert = require('node:assert/strict')
const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const ts = require('typescript')

const api = {}
const { outputText } = ts.transpileModule(readFileSync('lib/sceneOrder.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
})
new Function('exports', outputText)(api)

test('reorders and restores all 19 episode slots without altering scene data', () => {
  const scenes = Array.from({ length: 19 }, (_, i) => ({ id: String(i + 1), metadata: { trim: i / 10 } }))
  const proposal = [16,17,12,5,10,9,11,4,2,13,15,6,14,8,7,1,19,18,3].map(String)
  const arranged = api.resolveSceneOrder(scenes, proposal)
  assert.deepEqual(arranged.map(scene => scene.id), proposal)
  assert.equal(arranged[0], scenes[15])
  assert.deepEqual(api.resolveSceneOrder(arranged, scenes.map(scene => scene.id)), scenes)
  assert.throws(() => api.resolveSceneOrder(scenes, [...proposal.slice(1), proposal[1]]))
  assert.throws(() => api.resolveSceneOrder(scenes, [...proposal.slice(1), 'unknown']))
})

test('includes speech overlapping the source cut, respecting playback speed', () => {
  const segments = [
    { start: 0, end: 2, text: 'Antes' },
    { start: 2, end: 5, text: 'Fala do personagem' },
    { start: 5, end: 7, text: 'Resposta' },
    { start: 8, end: 9, text: 'Depois' },
  ]
  assert.equal(api.speechInCut(segments, 2, 3, 2), 'Fala do personagem Resposta')
})
