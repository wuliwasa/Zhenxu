
import {assert,clamp,type Clip} from './model'
import {type Knot,type Roto,type Pose,contour,pt,insertNode,validRoto} from './roto'
import {type Quad,projectPoint} from './pin'
import type {TrackedPlane} from './plane-flow'
export type OutlineSeed={nodes:Knot[];flex:boolean}
export type OutlineTrack={keys:Pose[];lo:number;hi:number;anchor:number;warnings:number[];step:number;samples:number;confidence:number;flex:boolean}

function map(nodes:Knot[],transform:(x:number,y:number)=>number[]){
 return nodes.map(k=>[0,2,4].flatMap(i=>transform(k[i],k[i+1])) as Knot)
}
export function localContour(c:Clip,nodes:Knot[],inverse=false){
 const {l,r,t,b}=c.crop,w=1-l-r,h=1-t-b
 const flipX=(x:number)=>c.flipX?1-x:x,flipY=(y:number)=>c.flipY?1-y:y
 return map(nodes,(x,y)=>inverse?[flipX((x-l)/w),flipY((y-t)/h)]:[l+w*flipX(x),t+h*flipY(y)])
}
/** Approximate the interior of each cubic for feature selection, not for rendering. */
export function polygon(nodes:Knot[]){
 const list:[number,number][]=[]
 const n=nodes.length
 for(let i=0;i<n;i++){
   const a=nodes[i],b=nodes[(i+1)%n]
   list.push([a[0],a[1]])
   if(a[4]===a[0]&&a[5]===a[1]&&b[0]===b[2]&&b[1]===b[3])continue
   for(let j=1;j<7;j++){
     const t=j/7,u=1-t
     const at=(i:number)=>u**3*a[i]+3*u*u*t*a[i+4]+3*u*t*t*b[i+2]+t**3*b[i]
     list.push([at(0),at(1)])
   }
 }
 return list
}
export function contourBounds(nodes:Knot[]){
 const points=polygon(nodes),xs=points.map(p=>p[0]),ys=points.map(p=>p[1])
 const l=clamp(Math.min(...xs),0,1),t=clamp(Math.min(...ys),0,1),r=clamp(Math.max(...xs),0,1),b=clamp(Math.max(...ys),0,1)
 assert(r-l>.04&&b-t>.04,'轮廓范围过小，请扩大并圈住有纹理的区域')
 return [l,t,r,t,r,b,l,b]
}
export function insideCheck(nodes?:Knot[]){
 if(!nodes)return
 const list=polygon(nodes)
 return (x:number,y:number)=>{
   let inside=false
   for(let j=list.length-1,i=0;i<list.length;j=i++){
      const a=list[j],b=list[i]
      if((a[1]>y)!==(b[1]>y)&&x<a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]))inside=!inside
   }
   return inside
 }
}
/** Global affine/projective motion plus optional local displacements from nearby verified tracks.
 * Handles share the correction of their respective anchors, preserving the tangent. */
export function followContour(raw:Knot[],matrix:number[],pairs:{x:number;y:number;u:number;v:number;cost:number}[],w:number,h:number,area:number,flex:boolean){
 const rigid=map(raw,(x,y)=>projectPoint(matrix,x,y))
 if(!flex||pairs.length<8)return rigid
 const r2=clamp(area*w*h*.036,120,2450)
 const residuals=pairs.flatMap(p=>{
    const [x,y]=projectPoint(matrix,p.x,p.y),dx=p.u-x,dy=p.v-y
    const magnitude=Math.hypot(dx*w,dy*h)
    return magnitude<Math.min(9,.38*Math.sqrt(r2))&&p.cost<28?[{x:p.x,y:p.y,dx,dy,weight:1/(1+p.cost/12)/(1+(magnitude/4)**2)}]:[]
 })
 return rigid.map((p,i)=>{
   let sx=0,sy=0,weight=.24
   for(const d of residuals){
     const d2=((d.x-raw[i][0])*w)**2+((d.y-raw[i][1])*h)**2
     if(d2>7*r2)continue
     const value=d.weight*Math.exp(-d2/r2)
     weight+=value;sx+=d.dx*value;sy+=d.dy*value
   }
   return p.map((v,j)=>v+(j%2?sy:sx)/weight) as Knot
 })
}
function decimate(samples:Pose[],anchor:number,w:number,h:number,limit:number){
 const keep=new Set<number>([0,samples.length-1,samples.findIndex(k=>k.f===anchor)])
 const sorted=[...keep].sort((a,b)=>a-b)
 const work=sorted.slice(1).map((b,i)=>[sorted[i],b])
 while(work.length){
    const [i,j]=work.pop()!,a=samples[i],b=samples[j]
    let worst=limit,at=-1
    for(let k=i+1;k<j;k++){
      const x=samples[k],t=(x.f-a.f)/(b.f-a.f)
      for(let ix=0;ix<a.nodes.length;ix++)for(let u=0;u<6;u++){
         const err=Math.abs(x.nodes[ix][u]-a.nodes[ix][u]-(b.nodes[ix][u]-a.nodes[ix][u])*t)*(u%2?h:w)
         if(err>worst){worst=err;at=k}
      }
    }
    if(at>0){keep.add(at);work.push([i,at],[at,j])}
 }
 return [...keep].sort((a,b)=>a-b).map(i=>samples[i])
}
export function buildOutlineTrack(c:Clip,samples:TrackedPlane[],ref:number,step:number,w:number,h:number,flex:boolean,lo:number,hi:number):OutlineTrack{
 const all=samples.map(s=>({f:s.f-c.start,nodes:localContour(c,s.nodes!,true)}))
 const warnings=samples.filter(x=>x.confidence<.5||x.method==='hold').map(t=>t.f-c.start)
 assert(samples.length-warnings.length>=Math.min(2,samples.length),'连续锁定的纹理不足，请重新圈选有清晰细节的区域。')
 let limit=.6,keys=decimate(all,ref,w,h,limit)
 while(keys.length>430&&limit<6){limit*=1.4;keys=decimate(all,ref,w,h,limit)}
 return {lo,hi,anchor:ref,step,samples:all.length,keys,warnings,flex,confidence:samples.reduce((n,s)=>n+s.confidence,0)/samples.length}
}
export function useMovement(m:Roto,result:OutlineTrack,len:number){
 const {lo,hi}=result
 const keys=[...m.keys.filter(k=>k.f<lo||k.f>=hi),...result.keys].sort((a,b)=>a.f-b.f)
 assert(validRoto([{...m,keys}],len),'关键帧较多或部分轮廓超出可编辑范围，请缩短跟踪范围')
 return keys
}
