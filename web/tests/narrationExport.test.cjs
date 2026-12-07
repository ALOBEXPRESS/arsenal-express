const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {stripTypeScriptTypes}=require('node:module')
const source=fs.readFileSync(path.join(__dirname,'../lib/render/mp4.ts'),'utf8')
const start=source.indexOf('  for (const narration of input.narration as any[])')
const end=source.indexOf('  // Load audio from scenes',start)
const body=stripTypeScriptTypes(source.slice(start,end))
for(const speed of [1,1.7696969696969698,0.75])test(`narration export preserves pitch and schedules corrected duration at ${speed}x`,async()=>{
 const decoded={duration:11.68}, corrected={duration:6.6}
 const calls=[]
 const clip={asset:{id:'voice'},start:55.91353632465377,duration:6.6,speed,volume:0.7,in_point:0.2}
 const audioCtx={destination:{},createBufferSource:()=>{const s={playbackRate:{value:1},connect:()=>{},start:(...args)=>calls.push({args,buffer:s.buffer,rate:s.playbackRate.value})};return s},createGain:()=>({gain:{value:1},connect:()=>{}})}
 const prepare=async(context,buffer,offset,duration,rate)=>{
  assert.equal(context,audioCtx);assert.equal(buffer,decoded);assert.equal(offset,0.2);assert.equal(duration,6.6);assert.equal(rate,speed)
  return {buffer:corrected,offset:0,duration:6.6}
 }
 const run=new Function('input','audioCtx','load','pitchPreservedClip','return (async()=>{'+body+'})()')
 await run({narration:[clip]},audioCtx,async()=>decoded,prepare)
 assert.deepEqual(calls,[{args:[clip.start,0,6.6],buffer:corrected,rate:1}])
})
