import {active,assert,end,lengthOf,track,type Project,type Word} from './model'
import {mixOf,speaking} from './sound'
import {speechRows,capLines} from './caption'
import {readingIssues,refineReading} from './reading'
import {mapWords} from './paper'
import {isSong} from './direct-review'
import type {Op} from './edit'

// A deterministic operation for the agent. Never invent timings from a script,
// mix subtitles with title cards, or silently replace existing subtitles.
export function dialogueCaptions(p:Project,source:ReadonlyMap<string,readonly Word[]>,item:Op){
 const s=active(p),fps=s.fps
 assert(item.op==='dialogue'&&Object.keys(item).length===1,'dialogue 不需要额外参数，请单独提交')
 assert(!s.tracks.some(t=>t.type==='text'&&!t.hidden&&t.clips.some(c=>c.caption&&!c.hidden)),
   '已有对白字幕。请在原字幕上校正文字和时间，勿再叠一层。')
 const audio=new Set(p.media.filter(a=>a.audio&&!a.changed&&!a.offline&&!isSong(a)).map(a=>a.id))
 const cuts=s.tracks.filter(t=>t.type!=='text'&&!t.muted&&t.db+s.masterDb> -60&&!['music','foley'].includes(mixOf(t).role))
   .flatMap(t=>t.clips.filter(c=>speaking(c)&&c.asset&&audio.has(c.asset))).sort((a,b)=>a.start-b.start)
 const missing=new Set<string>()
 const out=track('text','对白字幕')
 let lastAsset='',priorEnd=-1,lastSource=-1
 let group:Word[]=[]
 function flush(){
   if(!group.length)return
   const phrases=capLines(group,s.w>=s.h?18:13,4.2,true)
   for(const line of phrases)line.e=Math.min(line.e,priorEnd/fps)
   const list=speechRows(s,phrases)
   const prev=out.clips.at(-1),first=list[0]
   if(prev&&first&&end(prev)>first.start){
     assert(end(prev)-first.start<=fps*.18&&prev.start<first.start,'原声同时说话或有叠音，请先明确主对白，分开校准')
     prev.len=first.start-prev.start
     if(prev.cues?.length)prev.cues=prev.cues.filter(q=>q.at<prev.len).map(q=>({...q,end:Math.min(prev.len,q.end)}))
   }
   for(const c of list)out.clips.push(c)
   group=[]
 }
 for(const c of cuts){
   const id=c.asset!,words=source.get(id)
   if(!words?.length){missing.add(id);continue}
   if(lastAsset!==id||priorEnd!==c.start||Math.abs(c.offset-lastSource)>.05)flush()
   const from=c.offset,to=from+c.len*c.speed/fps
   let i=0,j=words.length
   while(i<j){const k=(i+j)>>>1;if(words[k].e<from)i=k+1;else j=k}
   let z=i;while(z<words.length&&words[z].s<to)z++
   const fragment=mapWords(c,words.slice(i,z),fps)
   for(const w of fragment)group.push(w)
   priorEnd=end(c);lastSource=to;lastAsset=id
 }
 flush()
 assert(out.clips.length,'没有可用的原声词时间。先查 zx_search 的 words，核对原声未静音。没有转写时不要照剧本猜时间。')
 const copy={...s,tracks:[out]}
 refineReading(copy,readingIssues(copy,0,lengthOf(s)))
 assert(out.clips.length<=599,'字幕超过单批上限，请按时间范围分批提交 text')
 const ops:Op[]=[{op:'newTrack',type:'text',name:'对白字幕'}]
 for(const c of out.clips)ops.push({op:'text',start:c.start,len:c.len,caption:true,text:c.text,patch:{cues:c.cues}})
 return {ops,summary:{lines:out.clips.length,withoutWords:[...missing].slice(0,20),missingCount:missing.size,
   guide:'按剪后仍发声的原片和词时间生成。核对人名、否定词、断句和画内硬字幕。未转写的素材未补字。'}}
}
