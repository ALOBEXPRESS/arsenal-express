import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { Stretch } from '@soundtouchjs/core'
const module = { exports: {} }
new Function('exports', 'require', ts.transpileModule(readFileSync(new URL('../lib/audio/preservePitch.ts', import.meta.url), 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(module.exports, () => ({Stretch}))
const {stretchStereo,pitchPreservedClip} = module.exports
const sr=24000, seconds=2, frequency=440
const samples=new Float32Array(sr*seconds*2)
for(let i=0;i<sr*seconds;i++){samples[2*i]=.5*Math.sin(2*Math.PI*frequency*i/sr);samples[2*i+1]=samples[2*i]*.5}
for(const rate of [.5,1,1.15,1.5,2]){
 const output=await stretchStereo(samples,sr,rate)
 assert.equal(output.length,Math.round(sr*seconds/rate)*2)
 let crossings=0;const from=Math.round(sr*.15),to=output.length/2-Math.round(sr*.15)
 for(let i=from+1;i<to;i++){if(output[2*(i-1)]<=0&&output[2*i]>0)crossings++;assert.ok(Number.isFinite(output[2*i]));assert.ok(Math.abs(output[2*i+1]-.5*output[2*i])<1e-6)}
 const measured=crossings/((to-from)/sr)
 assert.ok(Math.abs(measured-frequency)<8,`${rate}x: ${measured} Hz`)
 const tail=output.slice(-Math.round(sr*.08)*2);assert.ok(tail.some(v=>Math.abs(v)>.1),`${rate}x: missing audio tail`)
 console.log(`PASS ${rate}x: ${(output.length/2/sr).toFixed(3)}s, ${measured.toFixed(1)} Hz`)
}
const buffer={sampleRate:sr,length:sr*seconds,duration:seconds,numberOfChannels:2,getChannelData:channel=>Float32Array.from({length:sr*seconds},(_,i)=>samples[2*i+channel])}
const context={createBuffer:(channels,length,sampleRate)=>{const data=Array.from({length:channels},()=>new Float32Array(length));return{length,sampleRate,duration:length/sampleRate,getChannelData:i=>data[i]}}}
const trimmed=await pitchPreservedClip(context,buffer,.5,.6,1.5)
assert.equal(trimmed.offset,0);assert.ok(Math.abs(trimmed.duration-.6)<1/sr)
const passthrough=await pitchPreservedClip(context,buffer,.5,.6,1)
assert.equal(passthrough.buffer,buffer);assert.equal(passthrough.offset,.5)
console.log('PASS trimmed audio and normal-speed passthrough')
