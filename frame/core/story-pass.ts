import {end,sorted,type Sequence,type Word,type Clip} from './model'
import {mixOf,speaking} from './sound'
import {intersectClips} from './shot-review'
import type {VoiceFlag} from './voice-review'

export type Flag=VoiceFlag
type TimedWord={frame:number;stop:number;text:string}
type Spoken=TimedWord&{source:string}
export type Cue=Spoken&{parts?:TimedWord[]}
export type StoryRow={id:string;start:number;until:number;asset?:string;from:number;to:number;sample:number;
  speech:Spoken[];captions:string[];risks:string[]}
const round=(n:number)=>Math.round(n*1000)/1000

export function mainPictures(s:Sequence){
 const visible=(c:Clip)=>!c.hidden&&!c.repair&&!c.adjustment&&!!c.asset&&(c.opacity>0||c.keys.some(k=>k.opacity>0))
 const main=s.tracks.findLast(t=>t.type==='video'&&!t.hidden&&t.clips.some(visible))
 return sorted(main?.clips.filter(visible)??[])
}
const append=(line:string,word:string)=>line+(/[a-z0-9]$/i.test(line)&&/^[a-z0-9]/i.test(word)?' ':'')+word
// Spoken words come from the audible source, which need not match a cutaway.
// Keep source timing separate from the on-screen caption text.
export function spokenCues(s:Sequence,words:ReadonlyMap<string,readonly Word[]>){
 const cues:Cue[]=[]
 for(const t of s.tracks){
   if(t.muted||t.db+s.masterDb<=-60||['music','foley'].includes(mixOf(t).role))continue
   for(const c of t.clips){
     if(!c.asset||!speaking(c))continue
     const a=words.get(c.asset)
     if(!a?.length)continue
     const from=c.offset,to=from+c.len*c.speed/s.fps,at=(time:number)=>c.start+Math.round((time-from)*s.fps/c.speed)
     let low=0,high=a.length
     while(low<high){const i=(low+high)>>>1;if((a[i].s+a[i].e)/2<from)low=i+1;else high=i}
     let row:Cue|undefined
     for(let i=low;i<a.length;i++){
       const w=a[i]
       if((w.s+w.e)/2>=to)break
       if(!w.t.trim())continue
       const frame=Math.min(end(c)-1,Math.max(c.start,at(w.s))),stop=Math.min(end(c),Math.max(frame+1,at(w.e)))
       const word={frame,stop,text:w.t.slice(0,100)}
       if(!row||frame-row.stop>s.fps*.55||row.text.length>=38||/[。？！.!?]$/.test(row.text)){
         row={source:c.asset,...word,parts:[word]}
         cues.push(row)
       }else{
         row.parts!.push(word)
         row.text=append(row.text,word.text)
         row.stop=Math.max(row.stop,stop)
       }
     }
   }
 }
 return cues.sort((a,b)=>a.frame-b.frame)
}
// Only report unique, substantial quotes in reversed order. Flashbacks and
// quoted dialogue are valid edits; the original script is never rewritten.
export function orderFlags(brief:string,cues:Cue[]):Flag[]{
 const clean=(s:string)=>s.normalize('NFKC').replace(/[\s\p{P}]/gu,'').toLowerCase()
 const text=clean(brief)
 if(!text||!cues.length)return []
 const flags:Flag[]=[]
 let prev=-1
 for(const cue of cues.slice(0,3000)){
    const line=clean(cue.text)
    if(line.length<6)continue
    const pos=text.indexOf(line)
    if(pos<0||text.indexOf(line,pos+1)>=0)continue
    if(prev>=pos+line.length&&flags.length<10)flags.push({frame:cue.frame,stop:cue.stop,code:'storyOrder',blocking:false,
      message:'这句转写在剧本里早于上一处已匹配台词。核对因果顺序，有意倒叙可保留。'})
    prev=pos
 }
 return flags
}

// The full sentence stays available to orderFlags. A word straddling a cut
// belongs to the shot containing its midpoint, exactly once at an edit.
function speechIn(q:Cue,start:number,until:number):Spoken|undefined{
 if(q.frame>=start&&q.stop<=until)return {frame:q.frame,stop:q.stop,text:q.text,source:q.source}
 let text='',frame=until,stop=start
 for(const w of q.parts??[q]){
   const mid=(w.frame+w.stop)/2
   if(mid<start||mid>=until)continue
   text=append(text,w.text)
   frame=Math.min(frame,Math.max(start,w.frame))
   stop=Math.max(stop,Math.min(until,w.stop))
 }
 if(text)return {frame,stop,text,source:q.source}
}
export function storyRows(s:Sequence,cues:Cue[]=[],flags:Flag[]=[]){
 const shots=mainPictures(s),rows:StoryRow[]=[]
 const idx=new Map<Clip,number>()
 for(const c of shots){
   idx.set(c,rows.length)
   // One sample per shot, additional beats in long takes. Bounded even for a lecture.
   const count=Math.min(5,Math.ceil(c.len/(s.fps*4)))
   const t=(n:number)=>round(c.offset+(c.freeze?0:(n-c.start)*c.speed/s.fps))
   for(let i=0;i<count;i++){
     const start=c.start+Math.floor(c.len*i/count),until=c.start+Math.floor(c.len*(i+1)/count)
     rows.push({id:c.id,asset:c.asset,start,until,from:t(start),to:t(until),sample:Math.floor((start+until-1)/2),speech:[],captions:[],risks:[]})
   }
 }
 const caps=sorted(s.tracks.filter(t=>t.type==='text'&&!t.hidden).flatMap(t=>t.clips.filter(c=>c.caption&&!c.hidden&&c.opacity>0&&c.text)))
 intersectClips(shots,caps,(c,cap)=>{
   for(let i=idx.get(c)!;rows[i]?.id===c.id;i++){
     const r=rows[i]
     if(cap.start<r.until&&end(cap)>r.start&&r.captions.length<10)r.captions.push(cap.text!.slice(0,120))
   }
 })
 let i=0
 for(const row of rows){
   while(i<cues.length&&cues[i].stop<=row.start)i++
   for(let j=i;j<cues.length&&cues[j].frame<row.until&&row.speech.length<10;j++){
     const q=cues[j]
     if(q.stop<=row.start)continue
     const line=speechIn(q,row.start,row.until)
     if(line)row.speech.push(line)
   }
   for(const f of flags){
     if(f.frame<row.start||f.frame>=row.until)continue
     if(!row.risks.length)row.sample=f.frame
     row.risks.push(f.code)
   }
 }
 return rows
}
export function inspected(rows:StoryRow[],frames:Set<number>){
 const at=[...frames].sort((a,b)=>a-b)
 let first=-1,shown=0,i=0
 for(const [n,q] of rows.entries()){
   while(at[i]<q.start)i++
   if(at[i]<q.until)shown++
   else if(first<0)first=n
 }
 return {total:rows.length,shown,first}
}

export function mergeFlags(...lists:Flag[][]){
 const out:Flag[]=[],seen=new Set<string>()
 for(const x of lists.flat().sort((a,b)=>Number(b.blocking)-Number(a.blocking)||a.frame-b.frame)){
   const k=x.frame+':'+x.code
   if(!seen.has(k)){seen.add(k);out.push(x)}
   if(out.length===64)break
 }
 return out
}
export function editorialFlags(flags:Flag[],prompt:string){
 const compare=/(对比|比较|双画面|分屏|左右同看|并排|side.by.side|split.screen)/i.test(prompt)&&!/(?:不|别|禁止|避免|不要|不用|取消|去掉)(?:使用|做|用)?(?:分屏|对比|并排)/.test(prompt)
 // Reviewing the edit or keeping a session recording is not permission to
 // repeat footage in the film. Require an explicit creative replay request.
 const replay=prompt.normalize('NFKC').split(/[，,。！？!?；;\n]/).some(part=>{
   const clause=part.replace(/\s+/g,'')
   if(/不|别|禁止|避免|删|去掉|移除|取消|杜绝|排查|检查|复查|核对|审片|过程|录屏|历史|操作记录/.test(clause)||
      /\b(?:no|not|avoid|remove|delete|check|review|without|never)\b/i.test(part))return false
   return /(?:动作|精彩|高光|进球|绝杀|击中|命中|击杀|投篮|扣篮|射门|出拳|落点|慢镜头)(?:镜头|瞬间|画面|片段)?(?:再|做|加|进行|慢速|慢动作)?(?:重播|回放|重复播放)|(?:回放|重播)(?:这段|这一|这个|关键|精彩|刚才的)?(?:动作|进球|射门|出拳|扣篮)|(?:重复播放|重播|重复动作)(?:一|两|二|[12])(?:遍|次)/.test(clause)||
     /\b(?:(?:instant|slow[ -]?motion|action|highlight) replay|replay (?:the |this )?(?:action|shot|goal|punch|dunk))\b/i.test(part)
 })
 return flags.map(v=>{
   if(compare&&v.code==='split'||replay&&['motionRepeat','replay'].includes(v.code))return {...v,blocking:false}
   return v
 })
}
