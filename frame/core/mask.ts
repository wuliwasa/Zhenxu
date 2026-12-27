
import {type Clip,type Mask,type FramePosition,clamp} from './model'
export const defaultPolygon:PolyPoint[]=[[.13,.06],[.88,.09],[.95,.81],[.44,.96],[.08,.69]]
export type PolyPoint=[number,number]
export function maskOffset(keys:FramePosition[],f:number):FramePosition{
 if(f<=keys[0].f)return {...keys[0],f}
 let l=0,r=keys.length-1
 if(f>=keys[r].f)return {...keys[r],f}
 while(l+1<r){const k=(l+r)>>1;if(keys[k].f<=f)l=k;else r=k}
 const a=keys[l],b=keys[r],u=(f-a.f)/(b.f-a.f)
 return {f,x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u}
}
export function maskAt(m:Mask,f:number){
 if(!m.path?.length)return m
 const k=maskOffset(m.path,f)
 return {...m,x:m.x+k.x,y:m.y+k.y}
}
export function sliceMask(m:Mask,delta:number,len:number){
 if(!m.path?.length)return m
 const out=[maskOffset(m.path,delta),...m.path.filter(k=>k.f>delta&&k.f<delta+len-1)]
 if(len>1)out.push(maskOffset(m.path,delta+len-1))
 return {...m,path:out.map(k=>({...k,f:k.f-delta}))}
}
export function scaleMask(m:Mask,ratio:number,len:number){
 if(!m.path?.length)return m
 const map=new Map<number,FramePosition>()
 for(const q of m.path){
   const f=clamp(Math.round(q.f*ratio),0,len-1)
   map.set(f,{f,x:q.x,y:q.y})
 }
 return {...m,path:[...map.values()]}
}
export function validMaskPath(m:Mask,len:number){
 const point=(v:number)=>Number.isFinite(v)&&v>=0&&v<=1
 return typeof m.inverse==='boolean'&&(m.shape!=='poly'||Array.isArray(m.points)&&m.points.length>=3&&m.points.length<=48&&m.points.every(q=>Array.isArray(q)&&q.length===2&&q.every(point)))&&
 (!m.path||Array.isArray(m.path)&&m.path.length<=1024&&m.path.every((k,i)=>Number.isInteger(k.f)&&k.f>=0&&k.f<len&&(!i||k.f>m.path![i-1].f)&&[k.x,k.y].every(v=>Number.isFinite(v)&&Math.abs(v)<=3)))
}
export function polyCoverage(points:PolyPoint[],x:number,y:number,feather:number){
 let min=2,inside=false
 for(let i=0,j=points.length-1;i<points.length;j=i++){
  const a=points[i],b=points[j]
  const ux=b[0]-a[0],uy=b[1]-a[1],px=x-a[0],py=y-a[1]
  if((a[1]>y)!==(b[1]>y)&&px<ux*py/uy)inside=!inside
  if(feather){
    const t=clamp((px*ux+py*uy)/(ux*ux+uy*uy||1),0,1),dx=px-t*ux,dy=py-t*uy
    min=Math.min(min,dx*dx+dy*dy)
  }
 }
 return inside?feather?clamp(2*Math.sqrt(min)/feather,0,1):1:0
}
export function matte(m:Mask,w:number,h:number){
 const data=new Uint8Array(w*h)
 const soft=m.feather||0
 for(let j=0;j<h;j++){
   const y=(j+.5)/h,v=Math.abs(y*2-1)
   for(let i=0;i<w;i++){
     const x=(i+.5)/w,u=Math.abs(x*2-1)
     let alpha=0
     if(m.shape==='poly')alpha=polyCoverage(m.points!,x,y,soft)
     else{
       const d=m.shape==='ellipse'?Math.sqrt(u*u+v*v):Math.max(u,v)
       alpha=soft?clamp((1-d)/soft,0,1):Number(d<=1)
     }
     data[j*w+i]=Math.round(255*alpha)
   }
 }
 return data
}
