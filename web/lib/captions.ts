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
export function captionCues(segments:TranscriptSegment[],source:CaptionSource,end:number,words?:{start:number;end:number;word:string}[]){
 // Use precise timings only when they cover the complete segment transcript.
 const timedWords=words?.filter(word=>word.end>word.start && word.word.trim())
 const tokens=(text:string)=>text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? ''
 const segmentText=segments.map(segment=>segment.text).join(' ')
 if(timedWords?.length && (!segmentText.trim() || tokens(timedWords.map(word=>word.word).join(' '))===tokens(segmentText))){
  const visible=timedWords.filter(word=>word.end>word.start && word.end>source.offset && word.start<source.offset+source.duration*source.rate && word.word.trim())
  const result:{start:number;duration:number;text:string}[]=[]
  for(let i=0;i<visible.length;i+=7){
   const group=visible.slice(i,i+7)
   const start=Math.max(source.start,source.start+(group[0].start-source.offset)/source.rate)
   const stop=Math.min(end,source.start+source.duration,source.start+(group[group.length-1].end-source.offset)/source.rate)
   if(stop>start)result.push({start,duration:stop-start,text:group.map(w=>w.word.trim()).join(' ')})
  }
  return result
 }

 return segments.flatMap(segment=>{
 const words=segment.text.trim().split(/\s+/).filter(Boolean),cues:{start:number;duration:number;text:string}[]=[]
 if(segment.end<=segment.start||!words.length||source.rate<=0)return cues
 for(let i=0;i<words.length;i+=7){
 const from=segment.start+(segment.end-segment.start)*i/words.length,to=segment.start+(segment.end-segment.start)*Math.min(i+7,words.length)/words.length
 const start=Math.max(source.start,source.start+(from-source.offset)/source.rate),stop=Math.min(end,source.start+source.duration,source.start+(to-source.offset)/source.rate)
 if(stop>start)cues.push({start,duration:stop-start,text:words.slice(i,i+7).join(' ')})
 }return cues
 })
}
export function captionOverlay(cue:{start:number;duration:number;text:string}):OverlayClip{
 return {id:crypto.randomUUID(),auto_caption:true,asset_id:'',kind:'text',start:cue.start,duration:cue.duration,text_content:cue.text,x:0,y:-0.6,scale:1,opacity:1,speed:1,volume:0,text_style:{font_family:'Arial',font_size:48,font_weight:'bold',color:'#FFFFFF',alignment:'center',background_color:'#000000',background_opacity:0.65}}
}
