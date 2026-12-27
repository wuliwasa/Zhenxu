import {type Project,type Clip,type Asset,assert,mediaBy,clamp,trueFPS} from './model'
import {createMesh,type Lattice,validMesh} from './mesh'
import {contains} from './mesh-solver'
export type MeshRisk={f:number;end:number;mask:number}
export type MeshCheck={ranges?:MeshRisk[];flipped:number;compressed:number;outside:number;miss:number;worst:number;first?:number}
export type Deform={source:string;mesh:Lattice;first:number;fps:number;count:number;held?:number;report?:MeshCheck}
export type MeshRequest={project:string;revision:number;clip:string;mesh:Lattice;reset?:boolean}
export function poseTime(o:Deform,frame:number,fps:number,speed:number){
 return o.first+Math.max(0,frame)*speed/fps
}
export const meshFrame=(o:Deform,time:number,fps:number,speed:number)=>Math.round((time-o.first)*fps/speed)
export function sourceFrame(o:Deform,time:number){return o.held??time}
export function inspectMesh(mesh:Lattice,empty=false){
 assert(validMesh(mesh,empty),'网格或控制点参数不正确，每个片段最多 64 个点、3,200 个姿势。请保留至少一个网格单元。')
 for(const pin of mesh.pins)assert(contains(mesh,pin.x,pin.y),'「'+pin.name+'」原位没有网格，请用橡皮恢复网格或先删除这个点。')
}
export function meshPlan(p:Project,c:Clip,fps:number,mesh?:Lattice){
 const a=mediaBy(p,c.asset)
 assert(a&&c.type==='video'&&a.kind!=='audio'&&!c.adjustment,'请选择画面、定格或图片')
 const prior=c.freeze?undefined:a.deform
 const source=prior?mediaBy(p,prior.source):a
 assert(source&&source.kind!=='audio'&&!source.compound?.dirty&&!source.offline&&!source.changed,'网格变形需要可用原片，复合片段请先更新')
 const held=c.freeze?c.offset:prior?.held
 const first=prior?prior.first+c.offset:held!=null||source.kind==='image'?0:c.offset
 assert(first>=0&&(source.kind==='image'||(held??first)<source.duration+.00001),'取帧范围超出原片')
 assert(source.w*source.h<=40000000&&Math.max(source.w,source.h)<=16384,'网格支持单边不超过 16,384 且总像素不超过 4,000 万的画面')
 const cadence=clamp(fps/c.speed,1,120)
 const multiple=held!=null||source.kind==='image'?1:clamp(Math.ceil((source.fps-.15)/cadence),1,Math.max(1,Math.floor(120/cadence)))
 const rate=trueFPS(cadence*multiple),count=Math.max(1,Math.ceil(c.len*c.speed/fps*rate-1e-6))
 assert(count<=4000000,'单次变形超过 400 万帧，请先分割片段')
 const matrix=mesh||prior?.mesh||createMesh(source.w/source.h)
 if(mesh)inspectMesh(mesh)
 const o:Deform={source:source.id,mesh:matrix,first,count,fps:rate,...(held!=null?{held}:{})}
 return {source,options:o,prior}
}
export function checkDeform(a:Asset,items:Map<string,Asset>){
 const o=a.deform
 if(!o)return
 const {mesh,first,count,fps,held,report}=o
 const source=items.get(o.source)
 assert(source&&source.kind!=='audio'&&a.kind==='video'&&a.w===source.w&&a.h===source.h&&a.alpha&&!a.warp&&!a.compound&&!a.portrait&&!a.figure&&!a.art&&!a.restored&&!a.sequenceInfo&&a.audio===(held==null&&source.audio),'变形副本或关联的原片有误')
 assert(Number.isInteger(count)&&count>0&&count<=4000000&&fps>=1&&fps<=120&&Number.isFinite(fps)&&Number.isFinite(first)&&first>=0&&first<=1e7,'网格动画的时长或帧率无效')
 assert(held==null?source.kind==='image'||first<source.duration+.001:source.kind==='video'&&Number.isFinite(held)&&held>=0&&held<source.duration+.001,'网格关联时间超出原片')
 assert(Math.abs(a.duration-count/fps)<.01,'网格动画时长不匹配')
 if(report?.ranges)assert(Array.isArray(report.ranges)&&report.ranges.length<=200&&report.ranges.every(x=>x&&Number.isInteger(x.f)&&x.f>=0&&Number.isInteger(x.end)&&x.end>x.f&&x.end<=count&&Number.isInteger(x.mask)&&x.mask>0&&x.mask<=15),'网格检查范围无效')
 if(report)assert([report.flipped,report.compressed,report.outside,report.first??0].every(v=>Number.isInteger(v)&&v>=0&&v<=count)&&Number.isInteger(report.worst)&&report.worst>=0&&report.worst<=mesh.cols*mesh.rows*2&&Number.isFinite(report.miss)&&report.miss>=0,'变形质检记录无效')
 inspectMesh(mesh)
}
export function deformBytes(a:Asset,o:Deform){
 const channels=a.streams?.reduce((n,s)=>n+s.channels,0)||2
 const audio=o.held==null&&a.audio?o.count/o.fps*48000*3.05*channels:0
 const map=(o.count+1)*(o.mesh.cols+1)*(o.mesh.rows+1)*8+24+o.mesh.cells.length*12
 return Math.ceil(map+o.count*a.w*a.h*(a.kind==='image'||o.held!=null?2.2:3.8)+audio)
}
export function meshReport(o:Deform){
 const r=o.report
 if(!r)return ''
 const q=[r.flipped?'翻折 '+r.flipped+' 帧':'',r.compressed?'局部挤压 '+r.compressed+' 帧':'',r.outside?'越界 '+r.outside+' 帧':'',r.miss>1?'控制点最大偏差 '+r.miss.toFixed(1)+' 像素':''].filter(Boolean)
 return q.length?q.join('，')+(r.first!=null?'。首个提示在副本第 '+r.first+' 帧':''):''
}
