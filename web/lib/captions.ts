import type {OverlayClip} from '@/types/project'
export interface TranscriptSegment{start:number;end:number;text:string}
export interface CaptionSource{assetId:string;start:number;duration:number;offset:number;rate:number}
/** Narration takes priority only where it exists; other scenes keep their own speech. */
export function sequenceCaptionSources(videos:CaptionSource[],narration:CaptionSource[]):CaptionSource[]{
 const uncovered=videos.flatMap(video=>{
   let ranges=[{start:video.start,end:video.start+video.duration}]
   for(const voice of narration){
     const end=voice.start+voice.duration
     ranges=ranges.flatMap(range=>{
       if(end<=range.start||voice.start>=range.end)return [range]
       const parts=[]
       if(voice.start>range.start)parts.push({start:range.start,end:voice.start})
       if(end<range.end)parts.push({start:end,end:range.end})
       return parts
     })
   }
   return ranges.filter(range=>range.end>range.start).map(range=>({...video,start:range.start,duration:range.end-range.start,offset:video.offset+(range.start-video.start)*video.rate}))
 })
 return [...narration,...uncovered].sort((a,b)=>a.start-b.start)
}
type TimedWord = {start:number;end:number;word:string}
const normalize = (text:string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
const sentenceEnd = /[.!?…]["'»”’)]*$/u

export function captionCues(segments:TranscriptSegment[],source:CaptionSource,end:number,words:TimedWord[]=[]){
 const cues:{start:number;duration:number;text:string}[]=[]
 if(source.rate<=0)return cues
 const timed=words.filter(w=>w.end>w.start && w.word.trim())
 const aligned:TimedWord[]=[]
 let cursor=0
 for(const segment of segments){
  if(segment.end<=segment.start)continue
  const text=segment.text.trim().split(/\s+/).filter(Boolean)
  let pending=0, anchor=segment.start
  function fill(until:number,stop:number){
   const count=until-pending
   for(let j=0;j<count;j++)aligned.push({word:text[pending+j],start:anchor+(stop-anchor)*j/count,end:anchor+(stop-anchor)*(j+1)/count})
  }
  while(cursor<timed.length && timed[cursor].end<=segment.start-0.1)cursor++
  for(let i=0;i<text.length;i++){
   let match=cursor
   while(match<timed.length && match<cursor+8 && timed[match].start<segment.end && normalize(timed[match].word)!==normalize(text[i]))match++
   const w=timed[match]
   if(!w || match>=cursor+8 || w.start>=segment.end || w.end<=segment.start || normalize(w.word)!==normalize(text[i]))continue
   fill(i,Math.max(anchor,w.start))
   aligned.push({...w,word:text[i]})
   cursor=match+1
   pending=i+1
   anchor=w.end
  }
  fill(text.length,Math.max(anchor,segment.end))
 }
 const speech=aligned.length?aligned:timed.map(w=>({...w}))
 const last=speech[speech.length-1]
 if(last && /[\p{L}\p{N}]$/u.test(last.word))last.word+='.'
 let group:TimedWord[]=[]
 function flush(){
  if(!group.length)return
  const start=Math.max(source.start,source.start+(group[0].start-source.offset)/source.rate)
  const stop=Math.min(end,source.start+source.duration,source.start+(group[group.length-1].end-source.offset)/source.rate)
  if(stop>start)cues.push({start,duration:stop-start,text:group.map(w=>w.word.trim()).join(' ')})
  group=[]
 }
 for(const w of speech){
  if(w.end<=source.offset || w.start>=source.offset+source.duration*source.rate)continue
  if(group.length && (w.start-group[group.length-1].end>=0.55 || group.length>=7))flush()
  group.push(w)
  if(sentenceEnd.test(w.word))flush()
 }
 flush()
 return cues
}
export function captionOverlay(cue:{start:number;duration:number;text:string}):OverlayClip{
 return {id:crypto.randomUUID(),auto_caption:true,asset_id:'',kind:'text',start:cue.start,duration:cue.duration,text_content:cue.text,x:0,y:-0.6,scale:1,opacity:1,speed:1,volume:0,text_style:{font_family:'Arial',font_size:48,font_weight:'bold',color:'#FFFFFF',alignment:'center',background_color:'#000000',background_opacity:0.65}}
}
