
import {type Clip,type Sequence,type Track,type Transcript,type Word,clamp,assert,end,uid,sorted} from './model'
import {capLines,cells} from './caption'
export interface Term{idx:number;clip:string;asset:string;start:number;end:number;text:string;conf:number;lo:number;hi:number;pause:boolean;filler:boolean}
export type Range={start:number;end:number}
export function mapWords(c:Clip,words:Word[],fps:number):Word[]{
 const from=c.offset,to=from+c.len/fps*c.speed
 const map=(v:number)=>c.start/fps+(clamp(v,from,to)-from)/c.speed
 return words.filter(w=>(w.s+w.e)*.5>=from&&(w.s+w.e)*.5<to).map(w=>({...w,s:map(w.s),e:map(w.e)}))
}
const filler=/^(嗯+|呃+|唔+|额+|啊+|[eu]rm+|uh+|um+|hmm+|ah+)$/i
export function paperTerms(s:Sequence,t:Track,docs:Map<string,Transcript>){
 const terms:Term[]=[],rows:Term[][]=[]
 let row:Term[]=[],width=0
 function flush(){
  if(row.length)rows.push(row)
  row=[];width=0
 }
 for(const c of sorted([...t.clips])){
  if(c.muted||!c.asset||!docs.has(c.asset)||c.freeze||c.locked)continue
  const list=mapWords(c,docs.get(c.asset)!.words,s.fps)
  let pos=c.start
  function push(start:number,stop:number,w?:Word){
    const pause=!w
    if(stop<=start||pause&&stop-start<s.fps*.17)return
    const text=w?.t||''
    if(width+cells(text)>34||row.length&&(stop-row[0].start)/s.fps>11||row.length>=32)flush()
    const orig=(f:number)=>c.offset+(f-c.start)*c.speed/s.fps
    const term={idx:terms.length,clip:c.id,asset:c.asset!,start,end:stop,lo:orig(start),hi:orig(stop),pause,text,conf:w?.confidence??1,filler:filler.test(text.trim().replace(/[,.!?。？！、，…]+$/g,''))}
    terms.push(term);row.push(term);width+=pause?3:cells(text)
    if(/[。？！?!]$/.test(text)||text.endsWith('.')&&width>15||pause&&stop-start>=s.fps*.8)flush()
  }
  if(list.length){
    for(const w of list){
      const a=clamp(Math.round(w.s*s.fps),c.start,end(c)-1)
      const b=clamp(Math.round(w.e*s.fps),a+1,end(c))
      if(a>pos)push(pos,a)
      push(a,b,w);pos=Math.max(b,pos)
    }
    if(pos<end(c))push(pos,end(c))
  }
  flush()
 }
 return {terms,rows}
}
export function mergeCuts(ranges:Range[]){
 const sorted=[...ranges].sort((a,b)=>a.start-b.start)
 const out:Range[]=[]
 for(const x of sorted){
  if(x.end<=x.start)continue
  const last=out.at(-1)
  if(last&&last.end>=x.start)last.end=Math.max(last.end,x.end)
  else out.push({...x})
 }
 return out
}
/** Project a frame to the edited sequence in logarithmic time. Assumes disjoint ordered ranges. */
export function cutMap(ranges:Range[]){
 const prefix:number[]=[0]
 ranges.forEach((x,i)=>prefix.push(prefix[i]+x.end-x.start))
 const index=(frame:number)=>{
   let l=0,r=ranges.length
   while(l<r){const mid=(l+r)>>>1;if(ranges[mid].end<=frame)l=mid+1;else r=mid}
   return l
 }
 function at(frame:number){
   const i=index(frame),r=ranges[i]
   return frame-prefix[i]-(r?Math.max(0,frame-r.start):0)
 }
 return {at,index,total:prefix.at(-1)!}
}
export function paperPlan(s:Sequence,terms:Term[],removed:Set<number>,pauses:boolean,threshold:number,keep:number,changes:Map<number,string>){
 const raw:Range[]=[]
 const bounds=new Map(s.tracks.flatMap(t=>t.clips.map(c=>[c.id,[c.start,end(c)]] as const)))
 for(const t of terms){
  const [first,last]=bounds.get(t.clip)??[t.start,t.end]
  if(removed.has(t.idx)){
    const start=terms[t.idx-1]?.clip!==t.clip&&t.start-first<s.fps*.17?first:t.start
    const stop=terms[t.idx+1]?.clip!==t.clip&&last-t.end<s.fps*.17?last:t.end
    raw.push({start,end:stop})
  }
  else if(pauses&&t.pause&&t.end-t.start>threshold*s.fps){
    const total=Math.round(keep*s.fps)
    const head=t.start===first?0:t.end===last?total:Math.ceil(total/2)
    raw.push({start:t.start+head,end:t.end-(total-head)})
  }
 }
 const ranges=mergeCuts(raw),map=cutMap(ranges)
 const words:Word[]=[]
 for(const t of terms){
  if(t.pause||removed.has(t.idx))continue
  const start=map.at(t.start),stop=map.at(t.end)
  if(stop>start)words.push({s:start/s.fps,e:stop/s.fps,t:changes.get(t.idx)??t.text})
 }
 const captions=capLines(words,s.w>=s.h?23:16,4.5,true)
 return {ranges,total:map.total,captions,words}
}
