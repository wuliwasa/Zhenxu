import {type Project,type Track,type Clip,type Asset,active,uid,track,end,assert,mediaBy,atKey,clamp} from './model'
import {scaleInk} from './kinetic'
import {convertSeam} from './seam'
import {rebase} from './envelope'
import {scaleRoto} from './roto'
import {scalePins} from './pin'
import {scaleMask} from './mask'
import type {Op} from './edit'
export type Clipboard={project:string;sequence:string;fps:number;rows:Track[];start:number;count:number}
export function collect(p:Project,ids:string[]):Clipboard|undefined{
 const s=active(p),wanted=new Set(ids)
 const rows:Track[]=[]
 let start=Infinity,count=0
 for(const t of s.tracks){
  const clips=t.clips.filter(c=>wanted.has(c.id))
  if(!clips.length)continue
  for(const c of clips){start=Math.min(start,c.start);count++}
  rows.push(structuredClone({...t,clips}))
 }
 if(count)return {project:p.id,sequence:s.id,fps:s.fps,rows,start,count}
}
type Resize=(c:Clip,ratio:number,forced?:number)=>void
export function convertClip(c:Clip,ratio:number,origin:number,at:number,fps:number,a:Asset|undefined,resize:Resize){
 convertSeam(c,ratio,origin)
 const before=c.start
 const loc=Math.round((before-origin)*ratio),stop=Math.round((end(c)-origin)*ratio)
 c.start=at+loc
 let length=Math.max(1,stop-loc)
 if(a&&a.kind!=='image'&&!c.freeze){
   const usable=Math.max(1,Math.round((a.duration-c.offset)*fps/c.speed))
   // Both boundaries snap to the same frame, allowing at most one final held frame.
   length=Math.min(usable+1,length)
 }
 if(length!==c.len||ratio!==1)resize(c,ratio,length)
}
export function paste(p:Project,payload:Clipboard,at:number,resize:Resize){
 const s=active(p)
 assert(payload.project===p.id&&Number.isInteger(at)&&at>=0&&payload.count<=50000&&payload.fps>=1&&payload.fps<=120&&payload.rows?.length>0,'剪贴板不属于当前工程或内容无效')
 const ids:string[]=[],groups=new Map<string,string>(),by=new Map(p.media.map(a=>[a.id,a]))
 const free=new Set(s.tracks.filter(t=>!t.locked&&!t.clips.length))
 // Reuse empty destination tracks when doing so preserves source layer order.
 let prev=-1
 for(const row of payload.rows){
   let dst=s.tracks.find(t=>t.id===row.id)
   if(dst?.locked)throw Error('目标轨道已锁定，请解锁后粘贴')
   if(!dst){
     const index=s.tracks.findIndex((t,i)=>i>prev&&free.has(t)&&t.type===row.type&&t.name===row.name&&t.db===row.db&&t.muted===row.muted&&t.hidden===row.hidden&&JSON.stringify(t.mix)===JSON.stringify(row.mix))
     if(index>=0){dst=s.tracks[index];prev=index}
     else{
       dst={...track(row.type,row.name),mix:structuredClone(row.mix),db:row.db,hidden:row.hidden,muted:row.muted}
       const where=s.tracks.findIndex((t,i)=>i>prev&&(row.type==='text'||row.type==='video'&&t.type!=='text'))
       prev=where<0?s.tracks.length:where;s.tracks.splice(prev,0,dst)
     }
   }
   free.delete(dst)
   for(const source of row.clips){
     const c=structuredClone(source)
     if(c.asset&&!by.has(c.asset))throw Error('剪贴板中的素材已从工程移除')
     convertClip(c,s.fps/payload.fps,payload.start,at,s.fps,by.get(c.asset!),resize)
     c.id=uid();c.locked=false;delete c.repair
     if(c.group){if(!groups.has(c.group))groups.set(c.group,uid());c.group=groups.get(c.group)}
     dst.clips.push(c);ids.push(c.id)
   }
 }
 assert(ids.length>0&&ids.length===payload.count,'未找到有效的粘贴内容')
 return ids
}
export const copyFields={
 transform:'位置、缩放、旋转与不透明度',
 color:'调色、曲线与 LUT',
 fx:'效果栈、运动模糊、混合与抠像',
 pin:'四角透视与空间投影',
 rig:'分层运镜与纵深',
 bindings:'控制层与循环动画',
 crop:'裁剪和蒙版路径',
 motion:'关键帧动画',
 transitions:'入场与出场',
 sound:'音量、增强与声音渐变',
 title:'文字样式与逐字动画'
}
export type CopyField=keyof typeof copyFields
export function supported(p:Project,c:Clip,k:CopyField){
 const video=c.type==='video',aud=!!mediaBy(p,c.asset)?.audio&&!c.freeze
 if(k==='bindings')return c.type!=='audio'&&!c.adjustment
 if(k==='rig')return video&&!c.adjustment
 return ['fx','pin','crop','color'].includes(k)?video:k==='sound'?aud:k==='title'?c.type==='text':k==='motion'?true:c.type!=='audio'
}
/** Keep target text, source time, locks and clip identity; only transplant the chosen property groups. */
import {renameClock} from './optics'
import {pack,unpack} from './spline'
export function attributes(p:Project,origin:Clip,fps:number,target:Clip,fields:CopyField[]):Op|undefined{
 const values:any={},len=target.len,f=active(p).fps
 const scale=(n:number|undefined)=>n==null?undefined:clamp(Math.round(n*f/fps),0,len)
 const add=(...props:(keyof Clip)[])=>props.forEach(k=>values[k]=origin[k])
 const can=(k:CopyField)=>fields.includes(k)&&supported(p,origin,k)&&supported(p,target,k)
 if(can('transform'))add('x','y','scale','rotation','opacity','flipX','flipY','fit')
 if(can('color'))add('brightness','contrast','saturation','hue','blur','grade')
 if(can('fx')){add('shutter','blend','keyer');values.optics=origin.optics&&renameClock(origin.optics,origin.len,len);values.effects=origin.effects?.map(e=>rebase(e,(len-1)/Math.max(1,origin.len-1),len))}
 if(can('bindings'))values.bindings=origin.bindings?.map(b=>({...b,rate:b.rate*Math.max(1,origin.len-1)/Math.max(1,len-1),control:{...b.control,id:uid()}}))
 if(can('rig'))values.rig=origin.rig&&{...origin.rig,path:{...origin.rig.path,link:uid()},rate:origin.rig.rate*Math.max(1,origin.len-1)/Math.max(1,len-1)}
 if(can('pin'))values.pins=origin.pins&&scalePins(origin.pins,(len-1)/Math.max(1,origin.len-1),len)
 if(can('crop')){add('crop');values.roto=origin.roto&&scaleRoto(origin.roto,(len-1)/Math.max(origin.len-1,1),len);values.mask=scaleMask(origin.mask,(len-1)/Math.max(1,origin.len-1),len)}
 if(can('title')){
    add('style');values.reveal=scale(origin.reveal)
    const ratio=(target.typeTime?.duration||len)/Math.max(1,origin.typeTime?.duration||origin.len)
    values.kinetic=origin.kinetic&&scaleInk(origin.kinetic,ratio)
 }
 if(can('sound')){add('db','voice','denoise');values.audioIn=scale(origin.audioIn??origin.fadeIn);values.audioOut=scale(origin.audioOut??origin.fadeOut)}
 if(can('transitions')){
   add('inFx','outFx');values.fadeIn=scale(origin.fadeIn);values.fadeOut=scale(origin.fadeOut)
   if(target.type==='text'){
     if(!['slide','zoom','wipe','fade','none'].includes(origin.inFx))values.inFx='fade'
     if(!['slide','zoom','wipe','fade','none'].includes(origin.outFx))values.outFx='fade'
   }
   if(!can('sound')&&supported(p,target,'sound')){
     values.audioIn=target.audioIn??target.fadeIn;values.audioOut=target.audioOut??target.fadeOut
   }
 }
 if(can('motion')){
   const ratio=(len-1)/Math.max(origin.len-1,1)
   const incoming=unpack(origin),lanes=unpack(target)
   for(const k of ['x','y','rotation','scale','opacity','db'] as const){
     if(k==='db'?!can('sound'):target.type==='audio')continue
     lanes[k]=[...new Map(incoming[k].map(p=>{
       const f=Math.round(p.f*ratio)
       return [f,{...p,f}]
     })).values()]
   }
   values.keys=pack({...target,...values},lanes)
 }
 if(Object.keys(values).length)return {op:'set',id:target.id,patch:values}
}

