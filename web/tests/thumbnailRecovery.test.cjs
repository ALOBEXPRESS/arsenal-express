const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {stripTypeScriptTypes}=require('node:module')
const source=fs.readFileSync(path.join(__dirname,'../lib/hooks/useAssets.ts'),'utf8')
const body=stripTypeScriptTypes(source.slice(source.indexOf('export function useBatchRegenerateThumbnails()'))).replace('export function','function')
function setup(failFirst=false){
 const rows=[{id:'a',kind:'video',filename:'a.mp4',metadata:{}},{id:'b',kind:'image',filename:'b.jpg',metadata:{}}]
 let cached=rows.map(r=>({...r,type:r.kind,url:'signed:'+r.id,metadata:{keep:true}}))
 let resume;const blocked=new Promise(resolve=>{resume=resolve})
 let secondStarted;const second=new Promise(resolve=>{secondStarted=resolve})
 const db={from:()=>({select:()=>({eq:()=>({in:()=>({order:async()=>({data:rows})})})}),update:()=>({eq:async(_,id)=>({error:failFirst&&id==='a'?Error('save failed'):null})})})}
 const cache={setQueriesData:(_,update)=>{cached=update(cached)},invalidateQueries:()=>{}}
 const download=async asset=>{if(asset.id==='b'){secondStarted();await blocked}return asset}
 const hook=new Function('useQueryClient','useMutation','supabase','downloadMedia','generateVideoThumbnail','generateImageThumbnail',body+';return useBatchRegenerateThumbnails')(()=>cache,x=>x,db,download,async()=> 'thumb:a',async()=> 'thumb:b')
 return {run:hook().mutationFn,second,resume,get cached(){return cached}}
}
test('first thumbnail is visible before the next asset finishes and preserves frontend fields',async()=>{
 const s=setup();const running=s.run({projectId:'p'});await s.second
 assert.equal(s.cached[0].metadata.thumbnail,'thumb:a')
 assert.equal(s.cached[1].metadata.thumbnail,undefined)
 assert.equal(s.cached[0].url,'signed:a')
 assert.equal(s.cached[0].filename,'a.mp4')
 assert.equal(s.cached[0].metadata.keep,true)
 s.resume();assert.deepEqual(await running,{fixed:2,total:2,skipped:0})
 assert.equal(s.cached[1].metadata.thumbnail,'thumb:b')
})
test('failed save is not published and remaining thumbnails still appear',async()=>{
 const s=setup(true);const running=s.run({projectId:'p'});await s.second
 assert.equal(s.cached[0].metadata.thumbnail,undefined)
 s.resume();assert.deepEqual(await running,{fixed:1,total:2,skipped:1})
 assert.equal(s.cached[1].metadata.thumbnail,'thumb:b')
})
