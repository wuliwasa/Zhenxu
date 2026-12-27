import {type Asset,type Clip,type Project,assert,clamp,mediaBy,trueFPS} from './model'
import {type Subject,subjectSize,validSubject,type WeakSpot,checkedFrames} from './subject'
import {checkDeform} from './deform'
import {cameraTime,mediaTime} from './retime'
export type PortraitOptions={subject?:Subject;quality:256|384|512;invert:boolean;feather:number;smooth:number;margin:number}
export type Portrait=PortraitOptions&{source:string;first:number;count:number;fps:number;weak?:WeakSpot[];reference?:number;matte?:boolean}
export const defaultPortrait:PortraitOptions={quality:384,invert:false,feather:.8,smooth:.4,margin:0}
export const validPortraitOptions=(o:PortraitOptions)=>!!o&&(o.subject==null||validSubject(o.subject)&&!(o.subject.treatment?.op==='repair'&&o.invert))&&[256,384,512].includes(o.quality)&&typeof o.invert==='boolean'&&Number.isFinite(o.feather)&&o.feather>=0&&o.feather<=8&&Number.isFinite(o.smooth)&&o.smooth>=0&&o.smooth<=1&&Number.isInteger(o.margin)&&Math.abs(o.margin)<=5
export function portraitPlan(p:Project,c:Clip,fps:number,o:PortraitOptions){
 assert(validPortraitOptions(o),'抠像参数超出范围，移除与修补需关闭反选')
 const a=mediaBy(p,c.asset)
 assert(a&&c.type==='video'&&a.kind!=='audio'&&!c.adjustment,'请选择要处理的视频或图片')
 const source=a.portrait?mediaBy(p,a.portrait.source):a
 assert(source&&!source.compound?.dirty&&!source.offline&&!source.changed,'抠像需要可用原片，复合片段请先更新')
 const first=source.kind==='image'?0:c.offset+(a.portrait?.first||0)
 assert(first>=0&&(source.kind==='image'||first<source.duration+.00001),'取帧范围已超出原片')
 const cadence=clamp(fps/c.speed,1,120)
 const multiple=clamp(Math.ceil((source.fps-.15)/cadence),1,Math.max(1,Math.floor(120/cadence)))
 const rate=trueFPS(cadence*multiple)
 const count=source.kind==='image'||c.freeze?1:Math.max(1,Math.ceil(c.len*c.speed/fps*rate-1e-6))
 const options:Portrait={source:source.id,first,count,fps:rate,quality:o.quality,invert:o.invert,feather:o.feather,smooth:o.smooth,margin:o.margin||0,...(o.subject?{subject:o.subject}:{})}
 if(o.subject)checkedFrames(options)
 return {source,options}
}
export function maskSize(source:Asset,o:PortraitOptions){
 if(o.subject)return subjectSize(source,o.quality)
 const scale=Math.min(o.quality/Math.min(source.w,source.h),1024/Math.max(source.w,source.h))
 const size=(v:number)=>clamp(Math.round(v*scale/32),1,32)*32
 return {w:size(source.w),h:size(source.h)}
}
export function validateDerived(items:Map<string,Asset>){
 for(const a of items.values()){
    checkDeform(a,items)
    const u=a.portrait
    if(u){
      const source=items.get(u.source)
      if(u.subject)checkedFrames(u)
      if(u.matte!=null)assert(typeof u.matte==='boolean'&&u.subject,'需要有效物体选区')
      if(u.reference!=null)assert(Number.isFinite(u.reference)&&u.reference>=0&&u.reference<=1,'参考帧覆盖率无效')
      if(u.weak)assert(Array.isArray(u.weak)&&u.weak.length<=200&&u.weak.every(k=>k&&Number.isInteger(k.f)&&k.f>=0&&Number.isInteger(k.end)&&k.end>k.f&&k.end<=u.count&&['lost','cut','unstable','weak','fill'].includes(k.reason)),'跟踪报告时间无效')
      assert(a.alpha&&source&&!source.portrait&&!a.warp&&!a.compound&&!a.figure&&a.kind===source.kind&&a.kind!=='audio'&&a.w===source.w&&a.h===source.h&&validPortraitOptions(u)&&Number.isInteger(u.count)&&u.count>=1&&u.count<=103680000&&Number.isFinite(u.fps)&&u.fps>=1&&u.fps<=120&&Number.isFinite(u.first)&&u.first>=0&&u.first<=source.duration+.001,'人像素材的原片关联或参数有误')
    }
    let q:Asset|undefined=a
    for(let step=0;q?.portrait||q?.deform||q?.warp;step++){
      assert(step<40,'原片关联过深或循环引用')
      q=items.get((q.portrait||q.deform||q.warp)!.source)
    }
 }
}
export function lens(items:Map<string,Asset>,a:Asset|undefined){
 const chain:Asset[]=[]
 let root=a
 while(root&&(root.portrait||root.deform||root.warp)&&chain.length<40){
   chain.push(root)
   root=items.get((root.portrait||root.deform||root.warp)!.source)
 }
 return {root,
   toSource:(value:number)=>chain.reduce((v,x)=>x.portrait?x.portrait.first+Math.floor(v*x.portrait.fps+.00001)/x.portrait.fps:x.deform?(x.deform.held??(x.deform.first+Math.floor(v*x.deform.fps+.00001)/x.deform.fps)):cameraTime(x,v),value),
   fromSource:(value:number)=>chain.reduceRight((v,x)=>x.portrait?v-x.portrait.first:x.deform?x.deform.held!=null?0:v-x.deform.first:mediaTime(x,v),value)}
}
