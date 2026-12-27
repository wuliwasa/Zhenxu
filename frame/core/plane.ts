import {type Sequence,type Clip,type Asset,atKey,dimensions,end,fades,clamp,assert} from './model'
import {type Pin,type Quad,homography,inverseForGL,validPins,projectPoint,quadAt} from './pin'
import type {TrackedPlane} from './plane-flow'
/** Map the normalized pre-rotation plane to and from raw source coordinates.
 * The tracking target is in raw media pixels, independent of the monitor proxy size. */
function placement(s:Sequence,c:Clip,a:Asset,frame:number){
 const f=frame-c.start,k=atKey(c,f),fade=fades(c,f),d=dimensions(c,a,s.w,s.h),r=k.rotation*Math.PI/180
 const co=Math.cos(r),sn=Math.sin(r),w=d.w*k.scale*fade.zoom,h=d.h*k.scale*fade.zoom
 const cx=s.w*(k.x+fade.slide),cy=s.h*k.y
 const toScreen=(x:number,y:number)=>[cx+co*(x-.5)*w-sn*(y-.5)*h,cy+sn*(x-.5)*w+co*(y-.5)*h]
 const fromScreen=(x:number,y:number)=>[.5+(co*(x-cx)+sn*(y-cy))/w,.5+(-sn*(x-cx)+co*(y-cy))/h]
 return {toScreen,fromScreen}
}
const corners=(q:Quad,fn:(x:number,y:number)=>number[],flip=false)=>(flip?[2,0,6,4]:[0,2,4,6]).flatMap(i=>fn(q[i],q[i+1]))
export function trackingReference(s:Sequence,front:Clip,a:Asset,back:Clip,b:Asset,frame:number,q:Quad){
 const fg=placement(s,front,a,frame),bg=placement(s,back,b,frame),crop=back.crop
 const inv=back.pins?inverseForGL(quadAt(back.pins,frame-back.start)):undefined
 const transform=(x:number,y:number)=>{
   const [u,v]=fg.toScreen(x,y)
   let [i,j]=bg.fromScreen(u,v)
   if(inv){
     const d=inv[2]*i+inv[5]*j+inv[8]
     const p=(inv[0]*i+inv[3]*j+inv[6])/d
     j=(inv[1]*i+inv[4]*j+inv[7])/d;i=p
   }
   return [crop.l+(back.flipX?1-i:i)*(1-crop.l-crop.r),crop.t+(back.flipY?1-j:j)*(1-crop.t-crop.b)]
 }
 const result=corners(q,transform,back.flipX!==back.flipY)
 assert(result.every(x=>Number.isFinite(x)&&x>=-.002&&x<=1.002),'请把四角移到所选下层素材的画面内。可先把上层画面适配方式设为拉伸。')
 return result.map(x=>clamp(x,0,1))
}
export function trackingOutput(s:Sequence,front:Clip,a:Asset,back:Clip,b:Asset,frame:number,q:Quad){
 const fg=placement(s,front,a,frame),bg=placement(s,back,b,frame),crop=back.crop
 const m=back.pins?homography(quadAt(back.pins,frame-back.start)):undefined
 const transform=(x:number,y:number)=>{
   let i=(x-crop.l)/(1-crop.l-crop.r),j=(y-crop.t)/(1-crop.t-crop.b)
   if(back.flipX)i=1-i
   if(back.flipY)j=1-j
   if(m)[i,j]=projectPoint(m,i,j)
   const [u,v]=bg.toScreen(i,j)
   return fg.fromScreen(u,v)
 }
 return corners(q,transform,back.flipX!==back.flipY)
}
export function thinPins(rows:Pin[],w:number,h:number,tolerance:number,anchor:number){
 if(rows.length<=2)return rows
 const priority=new Set([0,rows.length-1])
 const reference=rows.findIndex(r=>r.f===anchor)
 if(reference>0)priority.add(reference)
 const init=[...priority].sort((a,b)=>a-b)
 const pairs=init.slice(1).map((r,i)=>[init[i],r])
 while(pairs.length){
   const [lo,hi]=pairs.pop()!
   if(hi-lo<=1)continue
   const l=rows[lo],r=rows[hi]
   let max=tolerance* tolerance,index=-1
   for(let j=lo+1;j<hi;j++){
     const m=rows[j],delta=(m.f-l.f)/(r.f-l.f)
     for(let i=0;i<8;i+=2){
       const dx=w*(m.q[i]-l.q[i]-(r.q[i]-l.q[i])*delta)
       const dy=h*(m.q[i+1]-l.q[i+1]-(r.q[i+1]-l.q[i+1])*delta)
       const err=dx*dx+dy*dy
       if(err>max){max=err;index=j}
     }
   }
   if(index<0&&!validPins([l,r],r.f+1))index=(lo+hi)>>>1
   if(index<0)continue
   priority.add(index);pairs.push([lo,index],[index,hi])
 }
 return [...priority].sort((a,b)=>a-b).map(i=>rows[i])
}
export type PlaneResult={keys:Pin[];revision:number;sequence:string;source:string;target:string;lo:number;hi:number;anchor:number;missed:number[];truncated:number;count:number;step:number;mean:number;projective:number}
export function bakePlane(s:Sequence,front:Clip,a:Asset,back:Clip,b:Asset,samples:TrackedPlane[],anchor:number,revision:number,step:number):PlaneResult{
 const lo=Math.max(front.start,back.start),hi=Math.min(end(front),end(back))
 const missed:number[]=[],rows:Pin[]=[]
 let clipped=0
 for(const sample of samples){
    const xy=trackingOutput(s,front,a,back,b,sample.f,sample.q),q=xy.map(t=>clamp(t,0,1))
    const truncated=xy.some(x=>x<-.002||x>1.002)
    if(truncated)clipped++
    const f=sample.f-front.start
    const pin={q,f}
    const valid=validPins(rows.length?[rows.at(-1)!,pin]:[pin],front.len)
    if(!valid||truncated||sample.confidence<.48)missed.push(f)
    if(valid)rows.push(pin)
 }
 assert(rows.length>=2&&rows.some(k=>k.f===anchor-front.start),'跟踪轨迹超出图层，请适当放大上层画面')
 assert(samples.filter(x=>x.method!=='hold').length>=Math.min(3,samples.length),'未能持续锁定平面。请增加区域内的纹理，或从其他帧开始。')
 const d=dimensions(front,a,s.w,s.h)
 const keys=thinPins(rows,d.w,d.h,Math.max(.65,Math.min(s.w,s.h)/1300),anchor-front.start)
 return {keys,revision,sequence:s.id,source:back.id,target:front.id,lo:lo-front.start,hi:hi-front.start,anchor:anchor-front.start,missed,truncated:clipped,count:samples.length,step,mean:samples.reduce((a,b)=>a+b.confidence,0)/samples.length,projective:samples.filter(x=>x.method==='perspective').length}
}
export function commitPlane(c:Clip,pins:Pin[],result:PlaneResult){
 assert(c.id===result.target,'跟踪对象已改变')
 const merged=[...pins.filter(k=>k.f<result.lo||k.f>=result.hi),...result.keys].sort((a,b)=>a.f-b.f)
 assert(validPins(merged,c.len),'跟踪结果与原有角点衔接时发生交叉，请调整两端关键帧。')
 return merged
}
