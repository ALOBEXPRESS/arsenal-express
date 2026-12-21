const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { syncSceneNarration: sync } = require('../lib/audio/syncSceneNarration.ts')
const scene = (id, start, duration) => ({ scene: { id }, start, duration })
const clip = () => ({ asset_id: 'voice', scene_id: 'a', start: 1, duration: 4, speed: 1.5, in_point: 2, lane: 1, volume: 0.7, scene_timing: { start: 0, duration: 8 } })

test('scene speed changes preserve narration timing within the scene and source range', () => {
  const original = clip()
  const [result] = sync([original], [scene('a', 0, 4)], [])
  assert.equal(result.start, 1)
  assert.equal(result.duration, 4)
  assert.equal(result.speed, 1.5)
  assert.equal(result.duration * result.speed, original.duration * original.speed)
  assert.equal(result.in_point, 2)
  assert.equal(result.volume, 0.7)
  assert.equal(result.lane, 1)
  assert.deepEqual(sync([result], [scene('a', 0, 8)], [])[0], original)
})

test('preceding scenes shift narration; manual horizontal offset survives subsequent changes', () => {
  const [shifted] = sync([clip()], [scene('a', 10, 8)], [])
  assert.equal(shifted.start, 11)
  const moved = { ...shifted, start: 12 }
  const [result] = sync([moved], [scene('a', 5, 4)], [])
  assert.equal(result.start, 7)
  assert.equal(result.duration, 4)
  assert.equal(sync([result], [scene('a', 5, 4)], [])[0], result)
})

test('legacy generated narration acquires a persistent scene link', () => {
  const old = { asset_id: 'voice', start: 8, duration: 4 }
  const assets = [{ id: 'voice', filename: 'Narração - Cena 2 - Kore.wav' }]
  const [linked] = sync([old], [scene('a', 0, 8), scene('b', 8, 6)], assets)
  assert.equal(linked.scene_id, 'b')
  const [result] = sync([linked], [scene('a', 0, 4), scene('b', 4, 3)], assets)
  assert.equal(result.start, 4)
  assert.equal(result.duration, 4)
  assert.equal(result.speed, undefined)
})

test('independent audio and extracted narration are not retimed automatically', () => {
  const independent = { asset_id: 'music', start: 2, duration: 8 }
  const extracted = { ...independent, scene_id: 'a' }
  assert.deepEqual(sync([independent, extracted], [scene('a', 0, 2)], []), [independent, extracted])
})

test('narration lane uses pointer dragging and commits through the persistent track API', () => {
  const source = fs.readFileSync(path.join(__dirname, '../components/timeline/Timeline.tsx'), 'utf8')
  const narration = source.slice(source.indexOf('{narrationTrack.map((seg, i)'), source.indexOf('{/*', source.indexOf('{narrationTrack.map((seg, i)')))
  assert.match(narration, /<LaneClip/)
  assert.match(narration, /selectionKind="narration"/)
  assert.match(narration, /onCommit=\{patch => tracks.updateNarration\(i, patch\)\}/)
  assert.match(source, /onPointerDown=\{\(e\) => begin\(e, 'move'\)\}/)
})
