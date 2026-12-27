
import {clamp,easing,sliceEase,type Ease,type Clip,type FramePosition} from './model'
import {maskOffset} from './mask'

/** Anchor and two absolute tangent handles. Topology is shared across all poses. */
export type Knot=[number,number,number,number,number,number]
export type Pose={f:number;nodes:Knot[];ease?:Ease}
export type Roto={name:string;mode:'add'|'cut'|'in'|'xor';off?:boolean;inverse?:boolean;opacity:number;feather:number;keys:Pose[]}
export const operations={add:'相加',cut:'减去',in:'相交',xor:'排除'}
export const dot=(x:number,y:number):Knot=>[x,y,x,y,x,y]
export const cubic=(x:number,y:number,dx:number,dy:number):Knot=>[x,y,x-dx,y-dy,x+dx,y+dy]
export function circle(x=.5,y=.5,a=.29,b=.34){
 const k=.5522847498307936
 return [cubic(x,y-b,a*k,0),cubic(x+a,y,0,b*k),cubic(x,y+b,-a*k,0),cubic(x-a,y,0,-b*k)]
}
export function rectangle(x=.5,y=.5,a=.3,b=.28){
 return [dot(x-a,y-b),dot(x+a,y-b),dot(x+a,y+b),dot(x-a,y+b)]
}
export function layer(name:string,nodes:Knot[],mode:Roto['mode']='add',f=0):Roto{
 return {name,mode,opacity:1,feather:0,keys:[{f,nodes}]}
}
export function validRoto(list:Roto[],len:number){
 const valid=(x:number,a=0,b=1)=>Number.isFinite(x)&&x>=a&&x<=b
 return Array.isArray(list)&&list.length<=8&&list.every(item=>item&&typeof item.name==='string'&&item.name.length<=65&&Object.hasOwn(operations,item.mode)&&[item.off,item.inverse].every(x=>x==null||typeof x==='boolean')&&valid(item.opacity)&&valid(item.feather,0,.2)&&Array.isArray(item.keys)&&item.keys.length>0&&item.keys.length<=480&&item.keys.every((k,i)=>{
   if(!k||!Number.isInteger(k.f)||k.f<0||k.f>=len||i&&item.keys[i-1].f>=k.f)return false
   if(k.ease!=null&&k.ease!=='hold'&&(!Array.isArray(k.ease)||k.ease.length!==2||k.ease.some(x=>!valid(x))))return false
   return Array.isArray(k.nodes)&&k.nodes.length>=3&&k.nodes.length<=96&&k.nodes.length===item.keys[0].nodes.length&&k.nodes.every(x=>Array.isArray(x)&&x.length===6&&x.every(a=>valid(a,-4,5)))
 }))
}
export const isShape=(c:Clip)=>!!c.roto?.some(r=>!r.off)
export function leftOf(keys:Pose[],f:number){
 let a=0,b=keys.length
 while(a<b){const m=(a+b)>>>1;if(keys[m].f<=f)a=m+1;else b=m}
 return a-1
}
export function contour(keys:Pose[],f:number){
 const i=leftOf(keys,f)
 if(i<=-1)return keys[0].nodes
 const l=keys[i],r=keys[i+1]
 if(!r||l.f===f||l.ease==='hold')return l.nodes
 const k=easing(l.ease,(f-l.f)/(r.f-l.f))
 return l.nodes.map((a,i)=>a.map((v,j)=>v+(r.nodes[i][j]-v)*k) as Knot)
}
function restrict(keys:Pose[],frames:number[]){
 return frames.map((f,j)=>{
    const i=leftOf(keys,f),l=keys[i],r=keys[i+1]
    const ease=l&&r&&j+1<frames.length?sliceEase(l.ease,(f-l.f)/(r.f-l.f),(frames[j+1]-l.f)/(r.f-l.f)):undefined
    return {f,nodes:contour(keys,f),...(ease?{ease}:{})}
 })
}
export function setContour(keys:Pose[],f:number,nodes=contour(keys,f)){
 if(keys.some(k=>k.f===f))return keys.map(k=>k.f===f?{...k,nodes}:k)
 const times=[...keys.map(k=>k.f),f].sort((a,b)=>a-b)
 return restrict(keys,times).map(k=>k.f===f?{...k,nodes}:k)
}
export function cropRoto(stack:Roto[],delta:number,len:number){
 const stop=delta+len-1
 return stack.map(m=>{
   if(m.keys.length===1)return {...m,keys:[{...m.keys[0],f:clamp(m.keys[0].f-delta,0,len-1)}]}
   const range=[...new Set([delta,...m.keys.map(k=>k.f).filter(f=>f>delta&&f<stop),stop])]
   return {...m,keys:restrict(m.keys,range).map(k=>({...k,f:k.f-delta}))}
 })
}
export function scaleRoto(stack:Roto[],ratio:number,len:number){
 return stack.map(m=>{
   const mapped=new Map<number,Pose>()
   for(const k of m.keys){const f=clamp(Math.round(k.f*ratio),0,len-1);mapped.set(f,{...k,f})}
   return {...m,keys:[...mapped.values()]}
 })
}
export type Point=[number,number]
export const pt=(k:Knot,j=0):Point=>[k[j],k[j+1]]
export const moveKnot=(k:Knot,dx:number,dy:number)=>k.map((v,i)=>v+(i%2?dy:dx)) as Knot
const lerp=(a:Point,b:Point,t:number):Point=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]
/** Insert a control point without changing the curve in any keyframe. */
export function insertNode(nodes:Knot[],i:number,t=.5){
 const next=(i+1)%nodes.length,a=nodes[i],b=nodes[next]
 const p=lerp(pt(a),pt(a,4),t),q=lerp(pt(a,4),pt(b,2),t),r=lerp(pt(b,2),pt(b),t)
 const l=lerp(p,q,t),h=lerp(q,r,t),c=lerp(l,h,t)
 const out=nodes.slice()
 out[i]=[...pt(a),...pt(a,2),...p];out[next]=[...pt(b),...r,...pt(b,4)]
 out.splice(i+1,0,[...c,...l,...h])
 return out
}
export function fromMask(c:Clip,withTrack:boolean){
 const m=c.mask
 let nodes:Knot[]
 if(m.shape==='ellipse')nodes=circle(m.x,m.y,m.w/2,m.h/2)
 else if(m.shape==='poly'&&m.points)nodes=m.points.map(([x,y])=>dot(m.x+(x-.5)*m.w,m.y+(y-.5)*m.h))
 else nodes=rectangle(m.x,m.y,m.w/2,m.h/2)
 const row=layer('原蒙版',nodes)
 row.inverse=m.inverse;row.feather=clamp((m.feather||0)*Math.min(m.w,m.h)*.2,0,.2)
 if(m.path?.length&&withTrack){
    if(m.path.length>480)throw Error('跟踪帧较多，请分段后再转换')
    row.keys=m.path.map(x=>({f:x.f,nodes:nodes.map(k=>moveKnot(k,x.x,x.y))}))
 }
 return row
}
export function svgPath(nodes:Knot[],w=1000,h=1000){
 if(!nodes.length)return ''
 const pair=(k:Knot,i=0)=>(k[i]*w).toFixed(4)+' '+(k[i+1]*h).toFixed(4)
 const parts=['M'+pair(nodes[0])]
 for(let i=0;i<nodes.length;i++){
   const a=nodes[i],b=nodes[(i+1)%nodes.length]
   parts.push('C'+pair(a,4)+' '+pair(b,2)+' '+pair(b))
 }
 return parts.join('')+'Z'
}
