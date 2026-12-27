/** A plate points to an immutable project asset. Each sample is addressed
 * on the source clock, independent of preview speed or camera supersampling. */
import {type Asset,assert,clamp} from './model'
import type {World,Thing} from './world'
export const plateShapes={sheet:'画屏',sphere:'球面',box:'立方体'}
export const plateModes={hold:'末尾停住',repeat:'循环播放',hide:'末尾隐藏',still:'定格取帧'}
export const plateFits={contain:'完整保留',crop:'铺满裁切',stretch:'拉伸适配'}
export type Plate={
 source:string;start:number;speed:number;play:keyof typeof plateModes
 shape:keyof typeof plateShapes;fit:keyof typeof plateFits
 bend:number;relief:number;lit:boolean;double:boolean;alpha:number
 anchorX:number;anchorY:number;flip:boolean;quality:number
}
export type PlateQuery={id:string;source:string;at:number;rate:number;edge:number}
export type PlateFrame={id:string;source:string;w:number;h:number;bytes:Uint8Array}
export function validPlate(q:Thing){
 const a=q.plate
 if(!a)return true
 return q.kind==='plane'&&typeof a.source==='string'&&/^[a-z0-9_-]{1,80}$/i.test(a.source)&&Object.hasOwn(plateShapes,a.shape)&&Object.hasOwn(plateModes,a.play)&&Object.hasOwn(plateFits,a.fit)
   &&typeof a.lit==='boolean'&&typeof a.double==='boolean'&&typeof a.flip==='boolean'&&[720,1280,1920,2560,4096].includes(a.quality)
   &&[a.anchorX,a.anchorY,a.alpha].every(n=>Number.isFinite(n)&&n>=0&&n<=1)
   &&Number.isFinite(a.start)&&a.start>=0&&a.start<=604800&&Number.isFinite(a.speed)&&a.speed>=.1&&a.speed<=8
   &&Number.isFinite(a.bend)&&Math.abs(a.bend)<=360&&Number.isFinite(a.relief)&&Math.abs(a.relief)<=1800
}
export const plateEligible=(a?:Asset):a is Asset=>!!a&&(a.kind==='image'||a.kind==='video'&&a.duration>0)&&a.w>0&&a.h>0&&!a.world&&!a.art&&!a.compound&&!a.reference
export const plateReady=(a?:Asset):a is Asset=>plateEligible(a)&&!a.offline&&!a.changed
export function plateSources(w?:World){
 return w?[...new Set(w.nodes.flatMap(q=>q.plate?[q.plate.source]:[]))]:[]
}
export const usesPlate=(asset:Asset,source:string)=>!!asset.world?.world.nodes.some(q=>q.plate?.source===source)
export function plateAt(a:Asset,p:Plate,delta:number,fps:number){
 if(a.kind==='image')return 0
 const freeze=p.play==='still'
 const at=p.start+(freeze?0:Math.max(0,delta)*p.speed/fps)
 if(p.play==='repeat'){
   const period=a.duration-p.start
   if(period<=0)return null
   const v=at-p.start
   return p.start+Math.max(0,v-Math.floor((v+1e-8)/period)*period)
 }
 if(at>=a.duration-.0000001&&p.play==='hide')return null
 return clamp(at,0,Math.max(0,a.duration-.000005))
}
export function plateSize(a:Asset,edge:number){
 const k=Math.min(1,edge/Math.max(a.w,a.h))
 return {w:Math.max(1,Math.round(a.w*k)),h:Math.max(1,Math.round(a.h*k))}
}
export function validateQueries(items:PlateQuery[],assets:Map<string,Asset>){
 assert(Array.isArray(items)&&items.length<=8,'同一合成最多 8 层三维影像')
 let pixels=0
 const seen=new Set<string>()
 for(const q of items){
    assert(q&&typeof q.id==='string'&&/^[a-z0-9_-]{1,80}$/i.test(q.id)&&!seen.has(q.id)&&Number.isInteger(q.edge)&&q.edge>=64&&q.edge<=4096&&Number.isFinite(q.at)&&q.at>=0&&Number.isFinite(q.rate)&&q.rate>=.12&&q.rate<=1201,'画屏帧参数有误')
    seen.add(q.id)
    const a=assets.get(q.source)
    assert(plateReady(a),'画屏素材已离线、已变更或不支持，请重新链接')
    assert(q.at===0||a.kind==='video'&&q.at<a.duration,'画屏时间超出素材范围')
    const {w,h}=plateSize(a,q.edge)
    pixels+=w*h
 }
 assert(pixels<=16777216,'同帧贴图超过 1,677 万像素，请降低个别图层的取样上限')
}
export function plateQueries(d:World,f:number,assets:Map<string,Asset>,maxEdge=4096){
 const rows:PlateQuery[]=[]
 for(const n of d.nodes){
    const p=n.plate
    if(!p||n.off||f<n.first||f>n.last)continue
    const a=assets.get(p.source)
    assert(plateReady(a),'请确认「'+n.name+'」的来源仍在工程中且不是仅作参考的素材')
    assert(a.kind==='image'||p.start<a.duration,'「'+n.name+'」的起点超出了视频时长')
    const at=plateAt(a,p,f-n.first,d.fps)
    if(at===null)continue
    rows.push({id:n.id,source:p.source,at,rate:d.fps/p.speed,edge:Math.min(p.quality,maxEdge)})
 }
 validateQueries(rows,assets)
 return rows
}
export function uvRect(p:Plate,width:number,height:number,w:number,h:number){
 const aspect=width/height,ratio=w/h
 let x=0,y=0,u=1,v=1
 if(p.shape==='sheet'&&p.fit==='contain'){
   if(ratio>aspect)w=h*aspect
   else h=w/aspect
 }else if(p.fit==='crop'){
   u=Math.min(1,ratio/aspect);v=Math.min(1,aspect/ratio)
   x=(1-u)*p.anchorX;y=(1-v)*(1-p.anchorY)
 }
 return {w,h,x:p.flip?x+u:x,y,u:p.flip?-u:u,v}
}
export function curvePoint(bend:number,w:number,x:number,z=0){
 const theta=bend*Math.PI/180
 if(Math.abs(theta)<1e-5)return {x,z}
 const r=w/theta,rad=x/r
 return {x:(r-z)*Math.sin(rad),z:r-(r-z)*Math.cos(rad)}
}
