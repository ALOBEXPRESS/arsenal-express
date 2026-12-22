const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const path = require('node:path')
const output = {}
new Function('exports', ts.transpileModule(fs.readFileSync(path.join(__dirname, '../lib/subprojects.ts'), 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
}).outputText)(output)
const {emptySub, getSubprojects, scenesOf, sequenceAssetIds, assetInSequence, assemblySequenceTargets} = output

test('normalization retains episode-specific settings and stable identifiers', () => {
  const sub = {...emptySub('episode-7', 0), source_settings: {output_format: '9:16', sync: {speed: {value: 1.2}}}}
  assert.deepEqual(getSubprojects({subprojects: [sub]})[0], sub)
  assert.equal(scenesOf([{id: 'scene', metadata: {sub: sub.id}, order_index: 5}], sub.id).length, 1)
})

test('library includes shared favorites and referenced media in a duplicated sequence, excluding other episodes', () => {
  const sub = {...emptySub('duplicate', 0), narration_track: [{asset_id: 'voice'}]}
  const references = sequenceAssetIds(sub, [{video_asset_id: 'video', image_asset_id: 'image'}])
  for (const id of ['voice', 'video', 'image']) {
    assert.equal(assetInSequence({id, metadata: {sequence_id: 'source'}}, sub.id, references), true)
  }
  assert.equal(assetInSequence({id: 'music', library_user_id: 'owner', metadata: {sequence_id: 'source'}}, sub.id, references), true)
  assert.equal(assetInSequence({id: 'unused', metadata: {sequence_id: 'other-episode'}}, sub.id, references), false)
  assert.equal(assetInSequence({id: 'new', metadata: {sequence_id: sub.id}}, sub.id, references), true)
  assert.equal(assetInSequence({id: 'legacy'}, sub.id, references), true)
})

test('splitting multiple narration files rebuilds only the active episode and creates new sequences', () => {
  const list = [emptySub('main', 0), emptySub('episode-2', 1), emptySub('episode-3', 2)]
  list[1].source_settings = {output_format: '9:16'}
  let next = 0
  const targets = assemblySequenceTargets(list, 'episode-2', 3, () => 'new-' + ++next)
  assert.deepEqual(targets.map(s => s.id), ['episode-2', 'new-1', 'new-2'])
  assert.equal(targets[1].name, 'Sequência 4')
  assert.deepEqual(targets[2].source_settings, {output_format: '9:16'})
  assert.deepEqual(list.map(s => s.id), ['main', 'episode-2', 'episode-3'])
})


test('shared media remains visible after its original sequence is deleted', () => {
  const metadata = { sequence_id: 'deleted' }
  for (const asset of [
    { id: 'favorite-video', is_favorite: true, metadata },
    { id: 'favorite-image', is_favorite: true, metadata },
    { id: 'pinned-audio', metadata: { ...metadata, shared_audio: true } },
    { id: 'shared-image', metadata: { ...metadata, shared_image: true } },
  ]) {
    assert.equal(assetInSequence(asset, 'remaining'), true)
    assert.equal(assetInSequence(asset, 'new-sequence'), true)
  }
  assert.equal(assetInSequence({ id: 'unshared', metadata }, 'remaining'), false)
})

test('flushes only pending editor writes for the project being left', async () => {
  const api = {}
  const source = fs.readFileSync(path.join(__dirname, '../lib/editor/pendingSaves.ts'), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  new Function('exports', compiled.outputText)(api)
  let pending = false
  const calls = []
  api.registerEditorSave('project', async () => assert.fail('clean writer flushed'), () => false)
  api.registerEditorSave('other', async () => assert.fail('other project flushed'), () => true)
  api.registerEditorSave('project', async strict => { calls.push(strict); pending = false }, () => pending)
  assert.equal(api.hasPendingEditorSaves('project'), false)
  await api.flushEditorSaves('project')
  assert.deepEqual(calls, [])
  pending = true
  assert.equal(api.hasPendingEditorSaves('project'), true)
  await api.flushEditorSaves('project')
  assert.deepEqual(calls, [true])
  assert.equal(api.hasPendingEditorSaves('project'), false)
})
