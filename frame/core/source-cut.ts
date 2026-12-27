import {type Asset,type Project,type Clip,type Sequence,type Track,active,assert,clamp,frameAt,end,findClip,lengthOf,mediaBy,isCovering} from './model'
import type {Op} from './edit'
export type Take={name:string;start:number;end:number}
export type Edges={in?:number;out?:number}
export type Mux='link'|'picture'|'sound'|'split'
export const routes:Record<Mux,string>={link:'音画',picture:'只取画面',sound:'只取声音',split:'音画分轨'}
export const cuts={insert:'插入',overwrite:'覆盖',append:'追加',replace:'替换',sync:'对帧替换'}
export type Cut=keyof typeof cuts
export type Conform='in'|'out'|'fit'
export const conformNames:Record<Conform,string>={in:'按素材入点',out:'按素材出点',fit:'变速适配'}
export type Transfer={
 source:string;cursor:number;pick:Edges;program:Edges;head:number;mode:Cut;route:Mux;video:string;audio:string;conform:Conform;label?:string
}
export function logged(a:Asset){
 const list=a.selects
 return list==null||Array.isArray(list)&&list.length<=5000&&list.every(x=>x&&typeof x.name==='string'&&x.name.trim().length>0&&x.name.length<=150&&Number.isFinite(x.start)&&x.start>=0&&x.start<x.end&&Number.isFinite(x.end)&&x.end<=(a.kind==='image'?86400:a.duration)+.001)
}
export const duration=(a:Asset)=>a.kind==='image'?4:a.duration
export const sourceRate=(a:Asset,s:Sequence)=>a.kind==='video'&&a.fps>=1&&a.fps<=240?a.fps:s.fps
export function visible(p:Project,head:number,track?:string){
 const s=active(p)
 const layers=track?s.tracks.filter(t=>t.id===track):s.tracks.filter(t=>t.type!=='text'&&!t.hidden)
 for(const t of layers){
   const c=t.clips.findLast(x=>x.asset&&!x.hidden&&isCovering(x,head))
   if(c){
     const a=mediaBy(p,c.asset)
     if(a)return {track:t,clip:c,asset:a,t:a.kind==='image'?0:clamp(frameAt(c,head,s.fps),0,a.duration)}
   }
 }
}
export function matches(p:Project,a:Asset,t:number,until?:number){
 const s=active(p),events:{track:Track;clip:Clip;frame:number}[]=[]
 for(const track of s.tracks){
   for(const c of track.clips){
     if(c.asset!==a.id)continue
     const rel=(t-c.offset)*s.fps/c.speed
     if(c.freeze&&Math.abs(t-c.offset)>.5/sourceRate(a,s))continue
     const index=Math.max(0,Math.ceil(rel-1e-5))
     if(!c.freeze&&a.kind!=='image'&&(index>=c.len||frameAt(c,c.start+index,s.fps)>=(until??t+1/sourceRate(a,s))-.000002))continue
     events.push({clip:c,track,frame:c.start+(c.freeze||a.kind==='image'?0:index)})
   }
 }
 return events.sort((a,b)=>a.frame-b.frame)
}
export function suggestRoute(a:Asset,prev?:Mux):Mux{
 return a.kind==='audio'?'sound':a.kind==='image'||!a.audio?'picture':prev||'link'
}
/** Source edges are seconds, timeline edges are frames. End points are exclusive.
 * The source out alone backtimes an edit. Two pairs of marks use explicit conform.
 * Neither the active sequence marks nor the source bin changes on a failed edit. */
export function transfer(p:Project,spec:Transfer){
 const s=active(p),a=mediaBy(p,spec.source),mode=spec.mode
 assert(a&&!a.changed&&!a.offline,'请先选择已连接的素材。')
 const ops:Op[]=[],video=spec.route!=='sound',audio=spec.route!=='picture'
 assert(!video||a.kind!=='audio','音频素材只能送到音频轨。')
 assert(!audio||a.audio,'这份素材没有声音，请选择画面模式。')
 const target=(type:'audio'|'video')=>{
   const t=s.tracks.find(t=>t.type===type&&t.id===spec[type])
   assert(t,'请指定可用的'+(type==='video'?'视频':'音频')+'轨。')
   assert(!t.locked,'「'+t.name+'」已锁定。')
   return t
 }
 const main=target(video?'video':'audio'),separate=spec.route==='split'?target('audio'):undefined
 const durationSec=duration(a),fps=s.fps
 const srcIn=spec.pick.in??0,srcOut=spec.pick.out??durationSec
 assert(srcIn>=0&&srcOut>srcIn&&srcOut<=durationSec+.0001,'素材的出入点不完整。')
 const marked=mode!=='append'&&mode!=='replace'&&mode!=='sync'
 const from=marked?spec.program.in:undefined,to=marked?spec.program.out:undefined
 assert(from==null||Number.isInteger(from)&&from>=0,'请核对节目入点')
 assert(to==null||Number.isInteger(to)&&to>0,'请核对节目出点')
 const takeLength=Math.max(1,Math.round((srcOut-srcIn)*fps))
 const two=from!=null&&to!=null
 let start=mode==='append'?lengthOf(s):from??(to!=null?to-takeLength:spec.head)
 let len=two?to-from:takeLength,speed=1,offset=srcIn
 assert(len>0,'节目入点必须早于出点。')
 const fitBoth=!!(two&&spec.pick.in!=null&&spec.pick.out!=null&&len!==takeLength)
 let targetId:string|undefined
 if(mode==='replace'||mode==='sync'){
   assert(!separate,'替换单个片段时请改用音画、画面或声音。')
   const hit=visible(p,spec.head,main.id)
   assert(hit,'请把节目播放头停到所选轨道中的一个片段上。')
   const c=hit.clip
   assert(!c.locked,'该片段已锁定。')
   assert(!c.freeze,'请先解除定格，或用覆盖编辑替换该区间。')
   start=c.start;len=c.len;speed=c.speed;targetId=c.id
   if(a.kind!=='image')offset=mode==='sync'?spec.cursor-(spec.head-start)*speed/fps:spec.conform==='out'||spec.pick.out!=null&&spec.pick.in==null?srcOut-len*speed/fps:srcIn
 }else if(two&&a.kind!=='image'){
    const back=spec.pick.out!=null&&(spec.pick.in==null||spec.conform==='out')
    if(fitBoth&&spec.conform==='fit')speed=(srcOut-srcIn)*fps/len
    else if(back)offset=srcOut-len/fps
 }
 if(a.kind==='image')offset=0
 assert(Number.isInteger(start)&&start>=0,'按节目出点向前计算时超出开头，请缩短素材选段。')
 assert(speed>=.1&&speed<=8,'适配速度超出 0.1 至 8 倍，请调整任一组出入点。')
 if(a.kind!=='image'){
   assert(offset>=-.5/fps&&offset<durationSec,'源片前方余量不足，请向后移动源片播放头或出点。')
   offset=Math.max(0,offset)
   assert(len<=Math.max(1,Math.round((durationSec-offset)*fps/speed)),'源片剩余长度不足。请调整出入点或选择变速适配。')
 }
 const impact=[main,...separate?[separate]:[]]
 const overlaps=impact.flatMap(t=>t.clips.filter(c=>c.start<start+len&&end(c)>start))
 if(mode==='overwrite')assert(!overlaps.some(c=>c.locked),'覆盖范围存在锁定片段。')
 if(mode==='insert'){
   for(const t of s.tracks)if(!t.locked){
     const fixed=t.clips.filter(c=>c.locked&&end(c)>start)
     if(!fixed.length)continue
     if(impact.includes(t))assert(!fixed.some(c=>c.start<start+len),'插入位置存在锁定片段。')
     for(const old of t.clips)if(!old.locked&&end(old)>start){
       const lo=Math.max(old.start,start)+len,hi=end(old)+len
       assert(!fixed.some(c=>c.start<hi&&end(c)>lo),'插入会挤到「'+t.name+'」的锁定片段，请先锁定整轨或更换剪点。')
     }
   }
 }
 const name=spec.label?.trim().slice(0,150)
 if(targetId){
   ops.push({op:'replace',asset:a.id,id:targetId,offset})
   if(!audio||name)ops.push({op:'set',id:targetId,patch:{...(!audio?{muted:true}:{}),...(name?{name}:{})}})
 }else{
   const base={op:'add',asset:a.id,start,len,offset,speed}
   ops.push({...base,track:main.id,mode,patch:{...((!audio||separate)?{muted:true}:{}),...(name?{name}:{})}})
   if(separate)ops.push({...base,track:separate.id,mode:mode==='insert'?'append':mode,patch:name?{name}:{},pairWithLast:true})
 }
 if(marked&&(s.in!=null||s.out!=null))ops.push({op:'sequence',patch:{in:undefined,out:undefined}})
 return {ops,start,len,offset,speed,stop:start+len,main,fitBoth,overlaps:mode==='overwrite'?overlaps.length:0,targetId}
}
