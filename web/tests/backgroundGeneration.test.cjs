const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {stripTypeScriptTypes}=require('node:module')
const source=fs.readFileSync(path.join(__dirname,'../lib/hooks/useTracks.ts'),'utf8')
const start=source.indexOf('  async function saveSequenceEdit(')
const end=source.indexOf('  const syncNarration',start)
const body=stripTypeScriptTypes(source.slice(start,end))
const gate=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}}

test('captions, generated narration and ducking preserve audio edits made during pending saves',async()=>{
 let state={id:'main',audio_clips:[],narration_track:[],overlays:[{id:'manual'}]}
 const blocked=gate(), entered=gate()
 let first=true
 const flush=async()=>{if(first){first=false;entered.resolve();await blocked.promise}}
 const read=()=>[state]
 const commitList=list=>{state=list[0]}
 const save=new Function('flush','read','commitList','subId',body+';return saveSequenceEdit')(flush,read,commitList,'main')
 const captions=save(s=>({overlays:[...s.overlays.filter(o=>!o.auto_caption),{id:'caption',auto_caption:true}]}))
 await entered.promise
 state={...state,audio_clips:[{id:'music',start:3,volume:0.8,ducking:true}]}
 await save(s=>({narration_track:[{asset_id:'voice',start:0,duration:5}]}))
 await save(s=>({audio_clips:s.audio_clips.map(c=>({...c,ducking_speech:{voice:[{start:0,end:3}]}}))}))
 blocked.resolve();await captions
 assert.equal(state.audio_clips[0].id,'music')
 assert.equal(state.audio_clips[0].ducking,true)
 assert.equal(state.audio_clips[0].volume,0.8)
 assert.deepEqual(state.audio_clips[0].ducking_speech.voice,[{start:0,end:3}])
 assert.equal(state.narration_track[0].asset_id,'voice')
 assert.deepEqual(state.overlays.map(o=>o.id),['manual','caption'])
})

test('ducking save respects audio removed or disabled while detection was running',async()=>{
 let state={id:'main',audio_clips:[{id:'keep',ducking:false}]}
 const save=new Function('flush','read','commitList','subId',body+';return saveSequenceEdit')(async()=>{},()=>[state],list=>{state=list[0]},'main')
 await save(s=>({audio_clips:s.audio_clips.map(c=>c.ducking?{...c,ducking_speech:{voice:[]}}:c)}))
 assert.deepEqual(state.audio_clips,[{id:'keep',ducking:false}])
})
