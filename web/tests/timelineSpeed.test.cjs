const {test}=require('node:test'),assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs')
function loadSource(name) {
  const source = fs.readFileSync(require('node:path').join(__dirname, '../lib', name + '.ts'), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  const result = {}
  new Function('exports', 'require', js.outputText)(result, loadSource)
  return result
}
const api = loadSource('timeline')
const asset={id:'v',duration:8}
const scene=(metadata={},duration=8)=>({id:'s',video_asset_id:'v',audio_duration:duration,metadata})
test('accelerated scenes end with source and next scene begins immediately',()=>{const t=api.buildTimeline([scene({speed:1.2}),scene({speed:1.2})],[asset]);assert.equal(t[0].duration,8/1.2);assert.equal(t[1].start,8/1.2);assert.equal(t[0].duration*t[0].rate,8)})
test('source trim and trim_end constrain accelerated scene duration',()=>{const [t]=api.buildTimeline([scene({speed:2,trim:1,trim_end:7})],[asset]);assert.equal(t.duration,3);assert.equal(t.trim+t.duration*t.rate,7)})
test('shorter manual cuts remain intact; automatic timing stays unchanged',()=>{assert.equal(api.buildTimeline([scene({speed:1.2},2)],[asset])[0].duration,2);assert.equal(api.buildTimeline([scene({},10)],[asset])[0].duration,10)})

test('slow motion retains the entire trimmed range and the freeze stays on its source frame', () => {
  let clip = scene({ trim: 1, trim_end: 7 }, 6)
  const timed = () => api.buildTimeline([clip], [asset])[0]
  function apply(patch) {
    clip = { ...clip, ...patch, metadata: { ...clip.metadata, ...patch.metadata } }
  }
  apply(api.freezePatch(timed(), 2))
  for (const speed of [0.25, 0.5, 0.75, 1]) {
    apply(api.speedPatch(timed(), speed))
    const item = timed()
    assert.equal(item.duration, 6 / speed + 2)
    assert.equal(api.sourceTimeAt(item, 2 / speed + 1), 3)
    assert.ok(Math.abs(api.sourceTimeAt(item, item.duration) - 7) < 0.00001)
  }
  apply(api.freezePatch(timed(), 0, 0))
  assert.equal(timed().duration, 6)
  assert.equal(api.sourceTimeAt(timed(), 3), 4)
})
