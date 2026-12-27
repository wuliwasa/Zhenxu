/** Cubics use two handle offsets relative to their respective endpoints.
 * An equal-valued pair may have nonzero handles and overshoot in between. */
import type {Key} from './model'
export const props=['x','y','scale','rotation','opacity','db'] as const
export type Axis=typeof props[number]
export type Arc='hold'|[number,number]
export type Channels=Partial<Record<Axis,Arc>>
export const bounds:Record<Axis,[number,number]>={x:[-3,4],y:[-3,4],scale:[.02,12],rotation:[-3600,3600],opacity:[0,1],db:[-60,18]}
export function limit(k:Axis,v:number){
 const [lo,hi]=bounds[k]
 return Math.max(lo,Math.min(hi,v))
}
export function validChannels(k:Key){
 const a=k.arcs,m=k.anchors
 return (a==null||typeof a==='object'&&!Array.isArray(a)&&Object.keys(a).every(name=>{
   const pair=a[name as Axis]
   return Object.hasOwn(bounds,name)&&(pair==='hold'||Array.isArray(pair)&&pair.length===2&&pair.every(v=>Number.isFinite(v)&&Math.abs(v)<=15000))
 }))&&(m==null||Array.isArray(m)&&m.length<=props.length&&m.every(x=>props.includes(x)))
}
export function handlesAt(l:Key,r:Key,k:Axis):Arc{
 const s=l.arcs?.[k],a=l[k],b=r[k]
 if(s==='hold')return 'hold'
 if(s)return [limit(k,a+s[0])-a,limit(k,b+s[1])-b]
 if(l.ease==='hold')return 'hold'
 return l.ease?[(b-a)*l.ease[0],(a-b)*(1-l.ease[1])]:[(b-a)/3,(a-b)/3]
}
export function value(a:number,b:number,arc:Arc,t:number){
 if(t<=0)return a
 if(t>=1)return b
 if(arc==='hold')return a
 const u=1-t
 return (u*u*a+3*t*u*(a+arc[0]))*u+(3*t*u*(b+arc[1])+t*t*b)*t
}
export function derivative(a:number,b:number,arc:Arc,t:number){
 if(arc==='hold')return 0
 const u=1-t
 return 3*(u*u*arc[0]+2*t*u*(b+arc[1]-a-arc[0])-t*t*arc[1])
}
export function section(a:number,b:number,arc:Arc,start:number,stop:number):Arc{
 if(arc==='hold'||start===0&&stop===1)return arc
 const k=(stop-start)/3
 return [k*derivative(a,b,arc,start),-k*derivative(a,b,arc,stop)]
}
export function slicedChannels(l:Key,r:Key,start:number,stop:number){
 if(!l.arcs)return
 const part:Channels={}
 for(const k of props)if(l.arcs[k])part[k]=section(l[k],r[k],handlesAt(l,r,k),start,stop)
 return part
}
export function curved(keys:Key[],axis:Axis){
 for(let i=0;i<keys.length-1;i++){
   const v=keys[i].arcs?.[axis]
   if(v&&v!=='hold'&&(v[0]||v[1]))return true
 }
 return false
}
export function extrema(keys:Key[],axis:Axis){
 let lo=keys[0][axis],hi=lo
 for(let i=0;i<keys.length;i++){
   const k=keys[i],next=keys[i+1]
   lo=Math.min(lo,k[axis]);hi=Math.max(hi,k[axis])
   if(!k.arcs?.[axis]||!next)continue
   const a=handlesAt(k,next,axis)
   if(a!=='hold'){
     lo=Math.min(lo,k[axis]+a[0],next[axis]+a[1])
     hi=Math.max(hi,k[axis]+a[0],next[axis]+a[1])
   }
 }
 return {lo,hi}
}
/** Cubic coefficients for a Horner polynomial. */
export function poly(a:number,b:number,q:Arc){
 if(q==='hold')return [a,0,0,0]
 return [a,3*q[0],3*(b-a+q[1]-2*q[0]),2*(a-b)+3*(q[0]-q[1])]
}
