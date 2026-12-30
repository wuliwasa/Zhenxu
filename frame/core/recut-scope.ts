import {active,assert,end,isCovering,lengthOf,type Project,type Clip,type Track,type Asset} from './model'

/** Editorial ranges always use [in, out) integer sequence frames. They never set project in/out. */
export type Band=[number,number]
export const recutPrompt=(text:string)=>/(?:这[一几]?段|这几秒|选区|选中(?:的)?(?:部分|片段|镜头|画面|范围)|框选|局部).{0,12}(?:再剪|改剪|重剪|重新剪|剪一下|剪得|剪一版)|(?:重剪|重新剪|改剪|再剪|只改).{0,12}(?:这[一几]?段|这几秒|选区|选中|框选|局部)/.test(text)
export type RecutScope={project:string;revision:number;sequence:string;range:Band;ids:string[]}
export type Remark={from:number;to:number;frame:number;text:string}
export type RecutRequest=RecutScope & {prompt:string;variant:number;source?:string;comments?:Remark[]}
export function visualNotes(p:Project,notes?:Remark[]){
 if(!notes?.some(n=>/画面|挡脸|遮挡|换镜|动作|镜头|补镜|景别|切点|运镜|特写|细节|近景|分屏/.test(n.text)))return []
 return p.media.filter(a=>a.kind==='video'&&canReplace(a)&&!a.compound&&!a.art&&!a.world&&!a.figure&&!a.layer).map(a=>a.id)
}
// Bind the note when the viewer presses the button, before playback moves again.
export function remarkAt(p:Project,frame:number,band?:Band):Remark{
 const s=active(p),n=lengthOf(s)
 assert(n>0,'请先在时间线上添加片段。')
 const f=Math.max(0,Math.min(n-1,frame))
 if(band&&band[0]>=0&&band[0]<band[1]&&band[1]<=n)
   return {from:band[0],to:band[1],frame:f>=band[0]&&f<band[1]?f:band[0],text:''}
 const v=s.tracks.filter(t=>t.type==='video'&&!t.hidden).flatMap(t=>t.clips.filter(c=>!c.hidden&&!c.adjustment&&c.asset&&isCovering(c,f)))[0]
 const radius=Math.max(1,Math.round(s.fps*2))
 return {from:Math.max(v?.start??0,f-radius),to:Math.min(v?end(v):n,f+radius),frame:f,text:''}
}
export function validateComments(q:RecutRequest,changes:{from:number;to:number}[]){
 const list=q.comments
 if(list===undefined)return
 assert(Array.isArray(list)&&list.length>0&&list.length<=32&&list.every(c=>c&&
   [c.from,c.to,c.frame].every(Number.isSafeInteger)&&q.range[0]<=c.from&&c.from<=c.frame&&c.frame<c.to&&c.to<=q.range[1]&&
   typeof c.text==='string'&&c.text.trim()&&c.text.length<=240),'修改意见或范围无效，请重新标记。')
 assert(changes.every(d=>list.some(c=>d.from>=c.from&&d.to<=c.to)),'改动超出单条意见范围。两处标记之间的内容不可修改。')
}
export type Target={track:Track;clip:Clip;a?:Asset;lo:number;hi:number}
export const musicLane=(t:Track,c:Clip)=>t.type==='audio'&&!t.muted&&!c.muted&&!c.voice&&/(配乐|背景音[乐樂]|音乐|乐曲|BGM|music|score|soundtrack)/i.test(t.name+' '+c.name)
export const canReplace=(a:Asset)=>a.kind!=='audio'&&!a.reference&&!a.changed&&!a.offline&&a.duration>=0

export function initialScope(p:Project,focus:string[],band:Band|undefined,frame:number){
 const s=active(p),ids=new Set(focus),clips=s.tracks.flatMap(t=>t.clips.filter(c=>ids.has(c.id)))
 let reason='框选范围',range:Band|undefined=band
 if(!range&&clips.length){
   range=clips.reduce<Band>((r,c)=>[Math.min(r[0],c.start),Math.max(r[1],end(c))],[Infinity,0])
   reason='所选片段'
 }
 if(!range&&s.in!=null&&s.out!=null&&s.in<s.out&&s.in<lengthOf(s)){
   range=[s.in,Math.min(s.out,lengthOf(s))];reason='入点到出点'
 }
 if(!range){
   const pictures=s.tracks.filter(t=>t.type==='video'&&!t.hidden&&!t.locked).flatMap(t=>t.clips.filter(c=>!c.hidden&&!c.locked&&c.asset&&!c.adjustment))
   const here=pictures.find(c=>isCovering(c,frame))
   if(here){range=[here.start,end(here)];reason='播放头所在镜头'}
   else{
     const stop=lengthOf(s),lo=Math.min(Math.max(0,frame),Math.max(0,stop-Math.round(4*s.fps)))
     range=[lo,Math.min(stop,lo+Math.round(4*s.fps))];reason='播放头附近'
   }
 }
 return {reason,project:p.id,revision:p.revision,sequence:s.id,range,ids:clips.map(c=>c.id)}
}

export function targets(p:Project,q:RecutScope):Target[]{
 const s=active(p)
 assert(q&&q.project===p.id&&q.revision===p.revision&&q.sequence===p.active,'工程或时间线已更改，请重新选择要剪的范围。')
 assert(Array.isArray(q.range)&&q.range.length===2&&q.range.every(Number.isSafeInteger),'请用帧指定重剪范围。')
 const [from,to]=q.range
 assert(from>=0&&from<to&&to<=lengthOf(s),'请在时间线内选择要重剪的范围。')
 assert(Array.isArray(q.ids)&&q.ids.every(k=>typeof k==='string')&&new Set(q.ids).size===q.ids.length,'片段选择已失效，请重新选择。')
 const comments=(q as RecutRequest).comments
 if(comments!==undefined)validateComments(q as RecutRequest,[])
 const filter=new Set(q.ids),assets=new Map(p.media.map(a=>[a.id,a])),list:Target[]=[]
 let found=0
 const matte=new Set(s.tracks.map(t=>t.matte?.source))
 for(const t of s.tracks)for(const c of t.clips){
   if(filter.size&&!filter.has(c.id))continue
   found++
   const lo=Math.max(from,c.start),hi=Math.min(to,end(c))
   if(comments&&!comments.some(m=>m.from<hi&&m.to>lo))continue
   if(hi<=lo||t.locked||c.locked||t.hidden||c.hidden||matte.has(t.id)||t.matte||t.cam!=null)continue
   const a=c.asset?assets.get(c.asset):undefined
   if(c.asset&&(!a||a.changed||a.offline))continue
   list.push({track:t,clip:c,a,lo,hi})
 }
 assert(!filter.size||found===filter.size,'所选片段已变化，请重新选择。')
 return list.sort((a,b)=>a.lo-b.lo)
}
export function checkRequest(p:Project,q:RecutRequest){
 const list=targets(p,q)
 assert(list.length,'选区没有可修改的片段。请避开空白、锁定、隐藏、离线和遮罩轨道。')
 assert(typeof q.prompt==='string'&&q.prompt.length<=500&&Number.isSafeInteger(q.variant)&&q.variant>=0&&q.variant<10000,'重剪要求过长或版本编号无效。')
 if(q.source!=null)assert(p.media.some(a=>a.id===q.source&&canReplace(a)),'请选择工程中可用的替换画面。')
 return list
}
