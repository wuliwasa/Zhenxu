import {clamp,uid,type Clip} from './model'
import {imageMatrix,uncenter} from './steady'
import type {FaceSample} from './sight'
/** After decoding, before crop, stabilisation or mirroring. All distances are source-normalized. */
export type AreaPoint=[f:number,x:number,y:number,w:number,h:number]
export type Area={id:string;name:string;lo:number;hi:number;off?:boolean;keys:AreaPoint[];method?:'track'|'face'}
export type Regions={source?:{hash:string;first:number;step:number};shape:'ellipse'|'rect';feather:number;pad:number;outside:boolean;areas:Area[];review?:number[]}
export const plainRegions=():Regions=>({shape:'ellipse',feather:0,pad:0,outside:false,areas:[]})
export const defaultArea=(len:number,k:AreaPoint=[0,.5,.5,.29,.38],name='区域'):Area=>({id:uid(),name,lo:0,hi:len,keys:[k]})
const within=(x:number,a:number,b:number)=>Number.isFinite(x)&&x>=a&&x<=b
export function validRegions(r:Regions,len:number){
 const ids=new Set<string>()
 let budget=120000
 return r&&(r.source==null||!!r.source&&typeof r.source.hash==='string'&&/^[a-f0-9]{12,64}$/.test(r.source.hash)&&within(r.source.first,-1e9,1e9)&&within(r.source.step,0,1e9))&&['ellipse','rect'].includes(r.shape)&&within(r.feather,0,.2)&&within(r.pad,0,2)&&typeof r.outside==='boolean'&&
  (r.review==null||Array.isArray(r.review)&&r.review.length<=1200&&r.review.every(f=>Number.isInteger(f)&&f>=0&&f<len))&&
  Array.isArray(r.areas)&&r.areas.length<=1200&&r.areas.every(a=>{
    if(!a||typeof a.id!=='string'||!/^[a-zA-Z0-9_-]{1,96}$/.test(a.id)||ids.has(a.id))return false
    ids.add(a.id)
    return typeof a.name==='string'&&a.name.length<=80&&(a.off==null||typeof a.off==='boolean')&&(a.method==null||a.method==='track'||a.method==='face')&&Number.isInteger(a.lo)&&a.lo>=0&&Number.isInteger(a.hi)&&a.hi>a.lo&&a.hi<=len&&Array.isArray(a.keys)&&a.keys.length>0&&(budget-=a.keys.length)>=0&&a.keys.every((k,i)=>
     Array.isArray(k)&&k.length===5&&Number.isInteger(k[0])&&k[0]>=a.lo&&k[0]<a.hi&&(!i||k[0]>a.keys[i-1][0])&&within(k[1],-2,3)&&within(k[2],-2,3)&&within(k[3],.00001,4)&&within(k[4],.00001,4))
  })
}
export function areaPoint(a:Area,f:number):AreaPoint{
 const keys=a.keys
 let l=0,r=keys.length
 while(l<r){const m=(l+r)>>>1;if(keys[m][0]<=f)l=m+1;else r=m}
 const u=keys[Math.max(0,l-1)],v=keys[Math.min(keys.length-1,l)]
 if(u===v||f===u[0])return [f,u[1],u[2],u[3],u[4]]
 const x=(f-u[0])/(v[0]-u[0])
 return [f,u[1]+(v[1]-u[1])*x,u[2]+(v[2]-u[2])*x,u[3]+(v[3]-u[3])*x,u[4]+(v[4]-u[4])*x]
}
export function insertPoint(a:Area,k:AreaPoint){
 const lo=Math.min(a.lo,k[0]),hi=Math.max(a.hi,k[0]+1)
 return {...a,lo,hi,keys:[...a.keys.filter(p=>p[0]!==k[0]),k].sort((x,y)=>x[0]-y[0])}
}
export function boundArea(a:Area,lo:number,hi:number):Area{
 const times=new Set([lo,...a.keys.filter(k=>k[0]>lo&&k[0]<hi-1).map(k=>k[0]),hi-1])
 return {...a,lo,hi,keys:[...times].map(f=>areaPoint(a,f))}
}
function setTimes(areas:Area[],fn:(f:number)=>number){
 return areas.map(a=>{
    const lo=fn(a.lo),hi=fn(a.hi-1)+1
    const map=new Map<number,AreaPoint>()
    for(const k of a.keys){
      const f=fn(k[0])
      map.set(f,[f,k[1],k[2],k[3],k[4]])
    }
    return {...a,lo,hi,keys:[...map.values()]}
 })
}
export function slicedRegions(r:Regions,delta:number,len:number){
 const b=delta+len
 const res=r.areas.filter(a=>a.hi>delta&&a.lo<b).map(a=>boundArea(a,Math.max(delta,a.lo),Math.min(a.hi,b)))
 const review=r.review?.filter(f=>f>=delta&&f<b).map(f=>f-delta)
 return {...r,source:r.source&&{...r.source,first:r.source.first+r.source.step*delta},areas:setTimes(res,f=>f-delta),review}
}
export function remapRegions(r:Regions,scale:number,len:number){
 const fn=(f:number)=>clamp(Math.round(f*scale),0,len-1)
 return {...r,source:r.source&&{...r.source,step:scale>0?r.source.step/scale:0},areas:setTimes(r.areas,fn),review:r.review?.map(fn)}
}
export function projected(c:Clip,point:AreaPoint,fps:number,pad:number):AreaPoint{
 const [f,x,y,w,h]=point
 const m=uncenter(imageMatrix(c,f,fps))
 const [a,b,d,e,h1,k]=m
 const det=a*h1-e*b,rx=x-d,ry=y-k
 const u=c.crop,W=1-u.l-u.r,H=1-u.t-u.b
 const cx=((rx*h1-ry*b)/det-u.l)/W,cy=((ry*a-rx*e)/det-u.t)/H
 const sx=(Math.abs(h1)*w+Math.abs(b)*h)/Math.abs(det)/W
 const sy=(Math.abs(a)*h+Math.abs(e)*w)/Math.abs(det)/H
 return [f,c.flipX?1-cx:cx,c.flipY?1-cy:cy,sx*(1+pad),sy*(1+pad)]
}
export function positions(c:Clip,r:Regions,f:number,fps:number){
 return r.areas.filter(a=>!a.off&&a.lo<=f&&a.hi>f).map(a=>projected(c,areaPoint(a,f),fps,r.pad))
}
const round=(n:number)=>Math.round(n*1e6)/1e6
export function simplify(points:AreaPoint[],tolerance=.035){
 if(points.length<3)return points
 const result=new Set<number>([0,points.length-1])
 const todo=[[0,points.length-1]]
 while(todo.length){
   const [l,r]=todo.pop()!,a=points[l],b=points[r]
   let max=tolerance,index=-1
   for(let i=l+1;i<r;i++){
     const q=points[i],x=(q[0]-a[0])/(b[0]-a[0])
     for(let j=1;j<5;j++){
       const v=Math.abs(q[j]-a[j]-(b[j]-a[j])*x)/(j%2?q[3]:q[4])
       if(v>max){max=v;index=i}
     }
   }
   if(index>0){result.add(index);todo.push([l,index],[index,r])}
 }
 return [...result].sort((x,y)=>x-y).map(i=>points[i])
}
function smooth(raw:AreaPoint[]){
 return raw.map((k,i):AreaPoint=>{
  const l=raw[i-1]||k,r=raw[i+1]||k
  const mean=(j:number)=>.6*k[j]+.2*(l[j]+r[j])
  const x=mean(1),y=mean(2)
  return [k[0],round(x),round(y),round(Math.max(mean(3),k[3]+2*Math.abs(x-k[1]))),round(Math.max(mean(4),k[4]+2*Math.abs(y-k[2])))]
 })
}
/** Match transient rectangles by velocity and scale only. No identity vectors. */
type Trail={points:AreaPoint[];last:AreaPoint}
function cost(t:Trail,k:AreaPoint,step:number){
 const a=t.last,b=t.points.at(-2)||a
 const lead=Math.min(2,(k[0]-a[0])/Math.max(1,a[0]-b[0]))
 const x=a[1]+(a[1]-b[1])*lead,y=a[2]+(a[2]-b[2])*lead
 const w=Math.max(a[3],k[3]),h=Math.max(a[4],k[4])
 const delta=Math.hypot((x-k[1])/w,(y-k[2])/h)
 const scale=Math.abs(Math.log(a[3]/k[3]))+Math.abs(Math.log(a[4]/k[4]))
 return delta+.24*scale+.12*Math.max(0,(k[0]-a[0])/step-1)
}
export function faces(samples:FaceSample[],len:number,fps:number,still=false){
 const trails:Trail[]=[],review=new Set<number>()
 const step=samples.length>1?Math.max(1,samples[1].f-samples[0].f):1
 const maxGap=Math.max(step*2,Math.round(.22*fps))
 let active:Trail[]=[]
 const warn=(f:number)=>{if(review.size<1200)review.add(clamp(f,0,len-1))}
 for(const {f,boxes} of samples){
    const current=boxes.map(([x,y,w,h,score]):AreaPoint=>{
      if(score<.8)warn(f)
      return [f,x+w*.5,y+h*.48,w,h*1.08]
    })
    active=active.filter(t=>f-t.last[0]<=maxGap)
    const choices=active.flatMap(t=>current.map(k=>({t,k,error:cost(t,k,step)}))).filter(x=>x.error<1.06).sort((a,b)=>a.error-b.error)
    const seen=new Set<AreaPoint>()
    for(const {t,k,error} of choices){
       if(t.last[0]===f||seen.has(k))continue
       if(error>.57||t.last[0]+step<f)warn(t.last[0]+step)
       t.points.push(k);t.last=k;seen.add(k)
    }
    for(const k of current)if(!seen.has(k)){
       const t={points:[k],last:k}
       trails.push(t);active.push(t)
       if(trails.length>1200)throw Error('同一片段中有超过 1200 段活动轨迹，请分割片段后分段处理。')
    }
 }
 const margin=Math.max(1,Math.round(.08*fps),Math.ceil(step*.68))
 const areas=trails.map((t,i):Area=>{
    const start=t.points[0][0],stop=t.last[0]
    if(!still){
      if(start>step)warn(start-1)
      if(stop+step<len)warn(stop+1)
    }
    const keys=simplify(smooth(t.points))
    return {id:uid(),name:'人脸区域 '+(i+1),method:'face',lo:still?0:Math.max(0,start-margin),hi:still?len:Math.min(len,stop+margin+1),keys}
 })
 const result:Regions={...plainRegions(),areas,pad:.58,review:[...review].sort((a,b)=>a-b)}
 if(!validRegions(result,len))throw Error('区域轨迹过多或超出片段范围，请缩短片段后复核。')
 return result
}
