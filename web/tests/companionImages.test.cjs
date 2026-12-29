const assert = require('node:assert/strict')
const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const ts = require('typescript')
const JSZip = require('jszip')

require.extensions['.ts'] = (m, file) => m._compile(ts.transpileModule(readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
}).outputText, file)
const { fullNarration, validMatches } = require('../lib/companionImages.ts')
const { extractMediaArchive } = require('../lib/archive.ts')

test('requires one audible, continuous narration with sufficient source audio', () => {
  const voice = { asset_id: 'voice', start: 0, duration: 117.16 }
  const files = [{ id: 'voice', kind: 'audio', duration_seconds: 117.16 }]
  assert.equal(fullNarration([voice], files, 117.12724), voice)
  for (const patch of [{ start: 1 }, { muted: true }, { volume: 0 }, { duration: 116 }, { in_point: 1 }, { speed: 2 }]) {
    assert.equal(fullNarration([{...voice,...patch}], files, 117.12724), undefined)
  }
  assert.equal(fullNarration([], files, 117), undefined)
  assert.equal(fullNarration([voice], [], 117), undefined)
})

test('suggestions must reference distinct, eligible scenes and photos within limit', () => {
  const a = { scene: 2, image: 25 }
  const b = { scene: 19, image: 1 }
  const valid = (pairs, limit=2) => validMatches(pairs, [2,19], 25, limit)
  assert.ok(valid([a,b]))
  assert.ok(!valid([a,b],1))
  for (const patch of [{scene: 1}, {image: 26}, {scene: 2}, {image: 25}])
    assert.ok(!valid([a,{...b,...patch}]))
})

test('image mode reads nested JPEG files without importing video or creating a video archive', async () => {
  const zip = new JSZip()
  zip.file('pasta/clip.mp4', 'video')
  for (let i=1; i<=25; i++) zip.file('pasta/cena'+i+'.JPG', 'foto')
  const file = new File([await zip.generateAsync({ type: 'uint8array' })], 'novela.zip')
  const images = await extractMediaArchive(file, true)
  assert.equal(images.length, 25)
  assert.ok(images.every(f => f.type === 'image/jpeg'))
  assert.equal((await extractMediaArchive(file)).length, 26)
})

test('keeps each photo linked to its own description when responses arrive out of order', async () => {
  const { mapPhotos } = require('../lib/companionImages.ts')
  const photos = Array.from({length: 25}, (_,i) => i + 1)
  let running = 0
  const descriptions = await mapPhotos(photos, async (photo, index) => {
    assert.ok(++running <= 3)
    await new Promise(resolve => setTimeout(resolve, index === 0 ? 35 : 1))
    running--
    return 'photo ' + photo
  })
  assert.deepEqual(descriptions, photos.map(id => 'photo ' + id))
  assert.deepEqual(await mapPhotos([], () => assert.fail()), [])
})
