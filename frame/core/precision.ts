import {type Clip,type Track,type Project,active,end,mediaBy,findClip,assert} from './model'
import type {Op} from './edit'
export const precisionNames={
 rollLeft:'滚动前切点',rollRight:'滚动后切点',slip:'滑移内容',slide:'滑动位置',head:'修剪片头',tail:'修剪片尾',rippleHead:'波纹片头',rippleTail:'波纹片尾'
}
export type TrimMode=keyof typeof precisionNames
export type Bounds={lo:number;hi:number;note:string;why?:string}
const almost=1e-6
const bound=1000000
type Context={clip:Clip;track:Track;prev?:Clip;next?:Clip;tandem:Clip[];modes:Record<TrimMode,Bounds>}
export function trimContext(p:Project,id:string):Context{
 const s=active(p),hit=findClip(s,id)
 assert(hit,'请选择时间线片段')
 const {c:clip,track}=hit
 assert(!track.locked&&!clip.locked,'请先解锁片段和轨道')
 const prev=track.clips.filter(c=>end(c)<=clip.start).sort((a,b)=>end(b)-end(a))[0]
 const next=track.clips.find(c=>c.start>=end(clip))
 const overlaps=track.clips.some(c=>c!==clip&&c.start<end(clip)&&end(c)>clip.start)
 const head=prev?clip.start-end(prev):clip.start
 const tail=next?next.start-end(clip):bound
 const handles=(c?:Clip)=>{
   if(!c)return [0,0]
   const a=mediaBy(p,c.asset)
   return !a||a.kind==='image'||c.freeze?[bound,bound]:[Math.max(0,Math.floor(c.offset*s.fps/c.speed+almost)),Math.max(0,Math.floor((a.duration-c.offset)*s.fps/c.speed+almost)-c.len)]
 }
 const before=handles(prev)[1],after=handles(next)[0]
 const [left,right]=handles(clip),n=clip.len-1
 const prevN=(prev?.len||1)-1,nextN=(next?.len||1)-1
 const wrap=overlaps?'片段与同轨内容重叠，请先分离转场或重叠部分。':''
 const l=wrap||(!prev||head?'需要紧邻的前一段。':prev.locked?'前一段已锁定。':'')
 const r=wrap||(!next||tail?'需要紧邻的后一段。':next.locked?'后一段已锁定。':'')
 const remaining=track.clips.filter(c=>c.start>=end(clip))
 const lock=remaining.find(c=>c.locked)
 const tandem=remaining.slice(0,lock?remaining.indexOf(lock):undefined)
 const room=lock?Math.max(0,lock.start-tandem.reduce((n,c)=>Math.max(n,end(c)),end(clip))):bound
 const src=mediaBy(p,clip.asset)
 const range=(lo:number,hi:number,note:string,why=''):Bounds=>({lo:Math.max(-bound,lo)||0,hi:Math.min(bound,hi)||0,note,why:why||(!lo&&!hi?'此方向没有可用原片余量或空隙。':undefined)})
 const ripple='本轨后方 '+tandem.length+' 段跟随移动'+(lock?'，止于锁定项':'')+'。其余轨道、标记和轨道自动化位置保留。'
 const modes:Record<TrimMode,Bounds>={
   rollLeft:range(-Math.min(left,prevN),Math.min(before,n),'前一段补齐或让出画面，两段总时长不变。',l),
   rollRight:range(-Math.min(n,after),Math.min(right,nextN),'后一段补齐或让出画面，两段总时长不变。',r),
   slip:range(-left,right,'仅改变片段取用的原片区间，位置、时长和相邻镜头保持不变。',!src||src.kind==='image'||clip.freeze?'请选择视频或声音。':''),
   slide:range(-Math.min(prevN,after),Math.min(before,nextN),'整体移动本段，在前后镜头上调整两个切点，保留本段原片区间。',l||r),
   head:range(-Math.min(left,head),n,'向右缩短片头会留空，向左延长到已有余量范围。'),
   tail:range(-n,Math.min(tail,right),'向左缩短片尾会留空，向右延长到已有余量范围。'),
   rippleHead:range(-Math.min(left,room),n,'调整原片入点，时间线起点不变。'+ripple,wrap),
   rippleTail:range(-n,Math.min(right,room),'调整原片出点。'+ripple,wrap)
 }
 return {clip,track,prev,next,tandem,modes}
}
export function preciseTrim(p:Project,ctx:Context,mode:TrimMode,delta:number){
 const {clip:c,prev:l,next:r,modes,tandem}=ctx
 const b=modes[mode]
 assert(b&&Number.isInteger(delta)&&(!delta||!b.why&&delta>=b.lo&&delta<=b.hi),b?.why||'超出修剪范围')
 const ops:Op[]=[]
 const trim=(x:Clip,start=x.start,stop=end(x))=>ops.push({op:'trim',id:x.id,start,end:stop})
 const shift=(list:Clip[],n:number)=>{
   for(let i=0;i<list.length;i+=500)ops.push({op:'move',ids:list.slice(i,i+500).map(x=>x.id),delta:n})
 }
 if(delta)switch(mode){
   case 'head':trim(c,c.start+delta);break
   case 'tail':trim(c,c.start,end(c)+delta);break
   case 'rollLeft':trim(l!,l!.start,c.start+delta);trim(c,c.start+delta);break
   case 'rollRight':trim(c,c.start,end(c)+delta);trim(r!,r!.start+delta);break
   case 'slip':ops.push({op:'slip',id:c.id,offset:Math.max(0,c.offset+delta*c.speed/active(p).fps)});break
   case 'slide':trim(l!,l!.start,c.start+delta);trim(r!,r!.start+delta);shift([c],delta);break
   case 'rippleHead':{
     if(delta>0)trim(c,c.start+delta)
     shift([c,...tandem],-delta)
     if(delta<0)trim(c,c.start,end(c)-delta)
     break
   }
   case 'rippleTail':trim(c,c.start,end(c)+delta);shift(tandem,delta);break
 }
 return ops
}
export function defaultTrim(ctx:Context,f:number){
 const left=Math.abs(f-ctx.clip.start)<Math.abs(f-end(ctx.clip))
 const candidates:TrimMode[]=left?['rollLeft','rollRight','slip','head','tail']:['rollRight','rollLeft','slip','tail','head']
 return candidates.find(x=>!ctx.modes[x].why)||'head'
}
export function paired(p:Project,ctx:Context){
 const c=ctx.clip
 if(!c.group)return []
 const list=active(p).tracks.flatMap(t=>t.clips.filter(a=>a!==c&&a.group===c.group).map(a=>({t,a})))
 if(!list.length||list.some(({t,a})=>t===ctx.track||a.locked||t.locked||a.start!==c.start||a.len!==c.len)||new Set(list.map(({t})=>t)).size!==list.length)return []
 return list.map(({a})=>trimContext(p,a.id))
}
export function commonBounds(all:Context[],mode:TrimMode):Bounds{
 const first=all[0].modes[mode]
 if(all.length===1)return first
 const lo=Math.max(...all.map(c=>c.modes[mode].lo)),hi=Math.min(...all.map(c=>c.modes[mode].hi))
 const bad=all.find(c=>c.modes[mode].why)
 return {...first,lo,hi,why:bad?bad.track.name+' · '+bad.modes[mode].why:!lo&&!hi?'关联轨道没有共同可用余量。':undefined}
}
