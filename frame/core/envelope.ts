import {type Ease,clamp,easing,sliceEase} from './model'
import {validRegions,slicedRegions,remapRegions} from './regions'
import type {Effect} from './looks'
export type Level={f:number;v:number;ease?:Ease}
const unit=(v:any)=>Number.isFinite(v)&&v>=0&&v<=1
export function validEnvelope(e:Effect,len:number){
 const k=e.keys
 return (e.regions==null||validRegions(e.regions,len))&&(e.mix==null||unit(e.mix))&&(!k||Array.isArray(k)&&k.length<=1000&&k.every((q,i)=>Number.isInteger(q.f)&&q.f>=0&&q.f<len&&(!i||q.f>k[i-1].f)&&unit(q.v)&&
 (q.ease==null||q.ease==='hold'||Array.isArray(q.ease)&&q.ease.length===2&&q.ease.every(unit))))
}
export function level(e:Effect,f:number){
 const k=e.keys
 if(!k?.length)return e.mix??1
 if(f<=k[0].f)return k[0].v
 if(f>=k.at(-1)!.f)return k.at(-1)!.v
 let l=0,r=k.length-1
 while(l+1<r){const m=(l+r)>>1;if(k[m].f<=f)l=m;else r=m}
 const a=k[l],b=k[r]
 return a.v+(b.v-a.v)*easing(a.ease,(f-a.f)/(b.f-a.f))
}
export function sliced(e:Effect,delta:number,len:number):Effect{
 if(e.regions)e={...e,regions:slicedRegions(e.regions,delta,len)}
 const k=e.keys
 if(!k?.length)return e
 const stop=delta+len-1
 const ranges=[delta,...k.filter(p=>p.f>delta&&p.f<stop).map(p=>p.f),...(stop>delta?[stop]:[])]
 return {...e,keys:ranges.map((f,i)=>{
   const q:Level={f:f-delta,v:level(e,f)},r=k.findIndex(x=>x.f>f)
   if(r>0&&i<ranges.length-1){
     const a=k[r-1],b=k[r]
     if(a.ease)q.ease=sliceEase(a.ease,(f-a.f)/(b.f-a.f),(ranges[i+1]-a.f)/(b.f-a.f))
   }
   return q
 })}
}
export function rebase(e:Effect,ratio:number,len:number):Effect{
 if(e.regions)e={...e,regions:remapRegions(e.regions,ratio,len)}
 if(!e.keys?.length)return e
 const points=new Map<number,Level>()
 for(const k of e.keys){
   const f=clamp(Math.round(k.f*ratio),0,len-1)
   points.set(f,{...k,f})
 }
 return {...e,keys:[...points.values()]}
}
export function withLevel(e:Effect,f:number,v:number,remove=false):Effect{
 const k=e.keys||[],old=k.find(z=>z.f===f)
 if(remove&&k.length===1)return {...e,keys:undefined,mix:v}
 const keys=k.filter(x=>x.f!==f).map(x=>({...x}))
 if(!remove){
   const a=keys.findLast(x=>x.f<f),b=keys.find(x=>x.f>f)
   let ease=old?.ease
   if(!old&&a?.ease&&b){
    const t=(f-a.f)/(b.f-a.f)
    ease=sliceEase(a.ease,t,1)
    a.ease=sliceEase(a.ease,0,t)
   }
   keys.push({f,v,ease});keys.sort((a,b)=>a.f-b.f)
 }
 return {...e,keys}
}
