import {type Project,type Sequence,type Asset,type Transcript,type Track,type Clip,end,clamp,assert,active,uid,seqClone,tc,lengthOf,stepSec,track} from '../core/model'
import {paperTerms,mergeCuts,cutMap,type Range,type Term} from '../core/paper'
import {mixOf} from '../core/sound'
import {spliceAll} from '../core/edit'
import {capLines,speechRows} from '../core/caption'
import {type Goal,instructions,numeric} from './intents'

export type Quote={text:string;take:number;only:boolean;every:boolean}
export type DialogueRequest={quotes:Quote[];fillers:boolean;pause?:{threshold:number;keep:number}}
const clean=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
export function requestForTimeline(prompt:string,mode:string,hasClips:boolean){
 if(!hasClips||!['auto','edit'].includes(mode))return
 if(mode==='auto'&&/重剪|剪成|剪一|生成一|整理成|混剪|剪出|剪辑成|新剪|做成|集锦|长片切片|分成|根据剧本|按剧本/.test(instructions(prompt))&&!/只剪出|选中|本时间线|当前时间线|这句/.test(instructions(prompt)))return
 return parseDialogue(prompt)
}
export function parseDialogue(raw:string):DialogueRequest|undefined{
 const lines:string[]=[]
 const text=instructions(raw.replace(/[“「『"‘']([^”」』"’'\n]+)[”」』"’']/gu,(_,v)=>'⟦'+(lines.push(v)-1)+'⟧'))
 const quotes:Quote[]=[]
 const clauses=text.replaceAll(/\s/g,'').split(/[，,。;；！!\n]/)
 for(const c of clauses){
   if(!c.includes('⟦')||/字幕|标题|片名|加文字|文本|标记|标签|特效|加一行字/.test(c))continue
   if(!/删(?:掉|除|去)?|移除|去掉|剪掉|剪去|只(?:保留|留下?|要)|只剪出|单独截取|提取原话/.test(c))continue
   const only=/只(?:保留|留下?|要)|只剪出|单独截取|提取原话/.test(c)
   const take=Number(numeric(c.replace(/次/g,'处')).match(/第(\d+)处/)?.[1]||0)||(/最后一(?:次|处)|末次/.test(c)?-1:0)
   for(const match of c.matchAll(/⟦(\d+)⟧/g)){
      const v=lines[Number(match[1])]
      if(v&&clean(v))quotes.push({text:v,take,only,every:/所有|每(?:次|处)|全部|都删|都剪/.test(c)})
   }
 }
 const fillers=/(?:去掉|删掉|删除|移除|剪掉|清除|清理|去除)(?:所有|全部|多余的?|口播里的?)?(?:语气词|填充词|嗯啊|口头禅)/.test(text)
 const skip=/(?:缩短|去掉|剪掉|压缩|剪短|压短|清除|去除|删除|精简|收紧|去|删掉)(?:超过|长于|大于)?(?:\s*[\d.]+\s*秒(?:的|以上的?)?)?(?:长|多余的?)?停顿|停顿.{0,10}(?:压到|留|缩到|剪短|缩短|压缩|压成|收紧)/.test(text)
 if(!quotes.length&&!fillers&&!skip)return
 const threshold=clamp(Number(text.match(/(?:超过|长于|大于)?\s*(\d+(?:\.\d+)?)\s*秒(?:的|以上的?)?(?:长)?停顿|停顿(?:超过|长于|大于)\s*(\d+(?:\.\d+)?)\s*秒/)?.find((a,i)=>i&&!!a)??.65),.2,60)
 const keep=clamp(Number(text.match(/(?:留|压到|缩到|缩短到|压成|压缩到)(?:下|至|到|为)?\s*(\d+(?:\.\d+)?)\s*秒/)?.[1]??.18),0,threshold)
 return {quotes,fillers,pause:skip?{threshold,keep}:undefined}
}
export function chooseSpoken(s:Sequence,assets:Asset[],goal:Goal){
 const allowed=new Set(assets.filter(a=>a.audio&&!a.offline&&!a.changed).map(a=>a.id))
 const chosen=new Set(goal.selected)
 const range=goal.range||[0,lengthOf(s)]
 const layers=s.tracks.filter(t=>!t.locked&&!t.muted&&t.type!=='text'&&!(mixOf(t).role==='music'||mixOf(t).role==='foley')).map(t=>{
   const clips=t.clips.filter(c=>(!chosen.size||chosen.has(c.id))&&allowed.has(c.asset!)&&!c.muted&&!c.locked&&!c.freeze&&end(c)>range[0]&&c.start<range[1])
   return {lane:t,clips}
 }).filter(q=>q.clips.length)
 assert(layers.length,'在选区中没有可用的人声片段。请检查静音状态、轨道用途和素材范围。')
 const best=chosen.size?layers:layers.filter(x=>mixOf(x.lane).role==='voice')
 const match=best.length?best:layers
 if(match.length!==1)throw Error('有多条原声轨道，请选中要用作对白依据的片段，或为一条轨道指定「人声」用途。')
 const target=match[0],ids=new Set(target.clips.map(c=>c.asset))
 return {...target,sources:assets.filter(a=>ids.has(a.id))}
}
function hits(terms:Term[],query:string) {
 const key=clean(query),results:Range[]=[]
 if(!key)return results
 let at=0
 while(at<terms.length){
  const clip=terms[at].clip
  let raw=''
  const left=new Map<number,Term>(),right=new Map<number,Term>()
  for(;at<terms.length&&terms[at].clip===clip;at++){
    const t=terms[at],s=clean(t.text)
    if(!s)continue
    left.set(raw.length,t);raw+=s;right.set(raw.length,t)
  }
  for(let i=raw.indexOf(key);i>=0;i=raw.indexOf(key,i+1)){
    const start=left.get(i),stop=right.get(i+key.length)
    if(!start||!stop)continue
    results.push({start:start.start,end:stop.end})
  }
 }
 return results
}
export function dialoguePlan(s:Sequence,request:DialogueRequest,lane:Track,clips:Clip[],docs:Map<string,Transcript>,range?:[number,number]){
 const {terms}=paperTerms(s,{...lane,clips},docs)
 const low=range?.[0]??0,high=range?.[1]??lengthOf(s)
 const selected=terms.filter(x=>x.start>=low&&x.end<=high)
 assert(selected.some(x=>!x.pause),'本机转写在选区内没有识别出原话')
 const scopes=mergeCuts(clips.map(x=>({start:Math.max(x.start,low),end:Math.min(end(x),high)})))
 const keep:Range[]=[],remove:Range[]=[],notes:string[]=[]
 for(const q of request.quotes){
   const found=hits(selected,q.text)
   if(!found.length)throw Error('未能按完整词定位「'+q.text+'」，已保留原时间线。请在「按文字剪辑」中核对实际转写。')
   if(found.length>1&&!q.every&&!q.take)throw Error('「'+q.text+'」出现 '+found.length+' 次，请指定第几次或明确处理所有匹配。')
   const chosen=q.every?found:[found[q.take<0?found.length-1:(q.take||1)-1]]
   assert(chosen.every(Boolean),'原话「'+q.text+'」没有出现指定次数。')
   for(const x of chosen){
     if(q.only)keep.push(x)
     else remove.push(x)
   }
   notes.push((q.only?'保留':'删除')+'「'+q.text.slice(0,80)+'」 · '+chosen.length+' 处 · '+chosen.slice(0,5).map(x=>tc(x.start,s.fps)).join('、'))
 }
 if(keep.length){
   const wanted=mergeCuts(keep)
   for(const scope of scopes){
     let head=scope.start
     for(const q of wanted){
       if(q.end<=head||q.start>=scope.end)continue
       if(q.start>head)remove.push({start:head,end:q.start})
       head=q.end
     }
     if(head<scope.end)remove.push({start:head,end:scope.end})
   }
 }
 let fillers=0,pauses=0
 for(const t of selected){
  if(request.fillers&&t.filler&&t.conf>=.55&&(t.end-t.start)<=s.fps*1.2){remove.push({start:t.start,end:t.end});fillers++}
  if(request.pause&&t.pause&&t.end-t.start>request.pause.threshold*s.fps){
    const left=Math.round(s.fps*request.pause.keep*.5),right=Math.round(s.fps*request.pause.keep)-left
    remove.push({start:t.start+left,end:t.end-right});pauses++
  }
 }
 if(request.fillers)notes.push('处理 '+fillers+' 个独立的短语气词，低置信度的词保留。')
 if(request.pause)notes.push('压短 '+pauses+' 处超过 '+request.pause.threshold+' 秒的停顿，各保留约 '+request.pause.keep+' 秒。')
 const ranges=mergeCuts(remove)
 if(!ranges.length)throw Error('当前选区没有需要裁切的对白或停顿，原时间线保留。')
 const map=cutMap(ranges)
 assert(map.total<lengthOf(s),'本次指令会移除整条时间线，没有执行。')
 const words=terms.filter(t=>!t.pause&&map.at(t.end)>map.at(t.start)).map(t=>({s:map.at(t.start)/s.fps,e:map.at(t.end)/s.fps,t:t.text}))
 return {ranges,notes,scopes,words,map}
}
export function conformDialogue(p:Project,goal:Goal,req:DialogueRequest,lane:Track,clips:Clip[],docs:Map<string,Transcript>,notes:string[]){
 const src=active(p)
 assert(!goal.protect,'按原话裁切会同步改变原声位置。请去掉保留原声不动的要求，或改用文字剪辑手动检查。')
 const plan=dialoguePlan(src,req,lane,clips,docs,goal.range)
 const s=seqClone(src,'对白修订 '+(p.revision+1))
 const selected=new Set(clips.map(c=>c.id)),scope=src.tracks[src.tracks.indexOf(lane)].clips.filter(c=>selected.has(c.id))
 const match=scope.map(c=>({start:plan.map.at(c.start),end:plan.map.at(end(c))}))
 const locked=s.tracks.some(t=>t.locked&&t.clips.length||t.clips.some(c=>c.locked))
 spliceAll(s,plan.ranges)
 const length=lengthOf(s),points=new Set(plan.ranges.map(r=>plan.map.at(r.start)))
 const base=s.tracks[src.tracks.indexOf(lane)]
 for(const c of base.clips)if(!c.locked){
   if(points.has(c.start))c.audioIn=Math.max(c.audioIn??c.fadeIn,Math.min(1,c.len))
   if(points.has(end(c)))c.audioOut=Math.max(c.audioOut??c.fadeOut,Math.min(1,c.len))
 }
 const picked=new Set(base.clips.filter(c=>match.some(r=>r.start<end(c)&&r.end>c.start)).map(c=>c.id))
 const existing=src.tracks.some(t=>t.type==='text'&&!t.locked&&t.clips.some(c=>c.caption&&!c.locked&&scope.some(x=>x.start<end(c)&&end(x)>c.start)))
 if((goal.captions||existing)&&plan.words.length&&!/字幕不动|别动字幕|保留原字幕|不改字幕/.test(goal.prompt)){
    const omit=mergeCuts(match),fits=(a:number,b:number)=>omit.some(x=>x.start<=a&&x.end>=b)
    const captions=track('text','对白修订')
    captions.clips=speechRows(s,capLines(plan.words,s.w>=s.h?23:16)).filter(c=>c.start<length)
    const prev=s.tracks.flatMap(t=>t.type==='text'&&!t.locked?t.clips.filter(c=>c.caption&&!c.locked):[])
    for(const c of captions.clips){
      const stop=omit.find(x=>x.start<=c.start&&x.end>c.start)?.end??length
      c.len=Math.min(c.len,stop-c.start,length-c.start)
      const style=prev.find(x=>x.start<end(c)&&end(x)>c.start)?.style
      if(style)c.style=structuredClone(style)
    }
    for(const t of s.tracks)if(t.type==='text'&&!t.locked)t.clips=t.clips.filter(c=>!c.caption||c.locked||!fits(c.start,end(c)))
    if(captions.clips.length)s.tracks.unshift(captions)
    notes.push('按保留词的时间码重排 '+captions.clips.length+' 条字幕。')
 }
 for(const point of [...points].slice(0,80)){
   if(point<length)s.marks.push({id:uid(),kind:'note',frame:point,text:'对白切点 · '+lane.name.slice(0,80)})
 }
 notes.push(...plan.notes,'以「'+lane.name+'」为依据，同步裁切未锁定轨道 '+plan.ranges.length+' 处，共 '+stepSec(plan.map.total/s.fps)+' 秒。'+(locked?'锁定内容位置不变，请核对同步。':''))
 return {s,picked}
}
