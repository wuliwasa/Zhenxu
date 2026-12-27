
import {clamp,easing,sliceEase,type Ease} from './model'
import type {Vector,Knot} from './stage'

export type ShapeKey={f:number;knots:Knot[];ease?:Ease}
type Geometry=Pick<Vector,'knots'|'morph'>
const blend=(a:number,b:number,t:number)=>a+(b-a)*t
function mix(a:Knot,b:Knot,t:number):Knot{
 return {x:blend(a.x,b.x,t),y:blend(a.y,b.y,t),ax:blend(a.ax,b.ax,t),ay:blend(a.ay,b.ay,t),bx:blend(a.bx,b.bx,t),by:blend(a.by,b.by,t)}
}
/** Geometry uses layer-local frames. Shape animation and transform keys are independent. */
export function shapeAt(v:Geometry,f:number):ShapeKey{
 const list=v.morph
 if(!list?.length)return {f,knots:v.knots}
 if(f<=list[0].f)return {...list[0],f}
 if(f>=list.at(-1)!.f)return {...list.at(-1)!,f}
 let lo=0,hi=list.length-1
 while(hi>lo+1){
   const m=(lo+hi)>>1
   if(f<list[m].f)hi=m;else lo=m
 }
 const a=list[lo],b=list[hi]
 if(a.f===f)return a
 const t=(f-a.f)/(b.f-a.f),k=easing(a.ease,t)
 return {f,knots:a.knots.map((q,i)=>mix(q,b.knots[i],k)),ease:sliceEase(a.ease,t,1)}
}
export function setShapeKey(v:Vector,f:number,patch:Partial<Omit<ShapeKey,'f'>>={}):Geometry{
 f=clamp(Math.round(f),0,v.len-1)
 const keys=v.morph?.slice()||[]
 const key={...shapeAt(v,f),...patch,f}
 const i=keys.findIndex(q=>q.f>=f)
 if(i<0)keys.push(key)
 else if(keys[i].f===f)keys[i]=key
 else{
   if(i>0){
     const p=keys[i-1]
     if(p.ease)keys[i-1]={...p,ease:sliceEase(p.ease,0,(f-p.f)/(keys[i].f-p.f))}
   }
   keys.splice(i,0,key)
 }
 return {knots:keys[0].knots,morph:keys}
}
export function removeShapeKey(v:Vector,f:number):Geometry{
 const keys=v.morph?.filter(k=>k.f!==f)
 return keys?.length?{knots:keys[0].knots,morph:keys}:{knots:shapeAt(v,f).knots,morph:undefined}
}
export function moveShapeKey(v:Vector,from:number,to:number):Geometry{
 const f=clamp(Math.round(to),0,v.len-1),keys=v.morph
 if(!keys||keys.some(k=>k.f===f))return v
 const morph=keys.map(k=>k.f===from?{...k,f}:k).sort((a,b)=>a.f-b.f)
 return {knots:morph[0].knots,morph}
}
export function shapeChange(v:Vector,f:number,i:number,patch:Partial<Knot>):Geometry{
 const knots=shapeAt(v,f).knots.map((k,j)=>i===j?{...k,...patch}:k)
 return v.morph?.length?setShapeKey(v,f,{knots}):{knots}
}
/** A topology edit is applied to every shape key. The same point index
 * always describes the same material point, including on the closing span. */
function topology(v:Geometry,edit:(k:Knot[])=>Knot[]):Geometry{
 const morph=v.morph?.map(k=>({...k,knots:edit(k.knots)}))
 return {knots:morph?.[0]?.knots||edit(v.knots),morph}
}
export function appendVertex(v:Vector,f:number,x:number,y:number){
 if(v.knots.length>=128)return v
 const anchor=shapeAt(v,f).knots.at(-1)!
 return topology(v,knots=>{
   const p=knots.at(-1)!
   return [...knots,{x:clamp(p.x+x-anchor.x,-5,6),y:clamp(p.y+y-anchor.y,-5,6),ax:0,ay:0,bx:0,by:0}]
 })
}
export function deleteVertex(v:Vector,i:number){
 return v.knots.length<=2?v:topology(v,knots=>knots.filter((_,j)=>j!==i))
}
export function reverseVertices(v:Vector){
 return topology(v,knots=>{
    const out=knots.map(k=>({x:k.x,y:k.y,ax:k.bx,ay:k.by,bx:k.ax,by:k.ay})).reverse()
    if(v.closed)out.unshift(out.pop()!)
    return out
 })
}
export function splitVertex(v:Vector,i:number,u:number){
 if(v.knots.length>=128||i<0||i>=v.knots.length-(v.closed?0:1))return v
 const t=clamp(u,.0001,.9999)
 return topology(v,knots=>{
   const copy=knots.slice(),j=(i+1)%copy.length,a=knots[i],b=knots[j]
   const divide=(x:number,out:number,y:number,into:number)=>{
     const p=x+out,q=y+into
     const l=blend(blend(x,p,t),blend(p,q,t),t),r=blend(blend(p,q,t),blend(q,y,t),t),c=blend(l,r,t)
     return [c,l-c,r-c]
   }
   const [x,ax,bx]=divide(a.x,a.bx,b.x,b.ax),[y,ay,by]=divide(a.y,a.by,b.y,b.ay)
   copy[i]={...a,bx:t*a.bx,by:t*a.by}
   copy[j]={...b,ax:(1-t)*b.ax,ay:(1-t)*b.ay}
   copy.splice(i+1,0,{x,y,ax,ay,bx,by})
   return copy
 })
}
export function pathPoint(a:Knot,b:Knot,t:number){
 const p=1-t,l=3*t*p*p,r=3*p*t*t
 return {x:(p*p*p+l)*a.x+l*a.bx+r*b.ax+(r+t*t*t)*b.x,y:(p*p*p+l)*a.y+l*a.by+r*b.ay+(r+t*t*t)*b.y}
}
export function nearestSpan(v:Vector,f:number,x:number,y:number){
 const knots=shapeAt(v,f).knots,n=knots.length
 let distance=Infinity,i=0,t=0
 const metric=(j:number,u:number)=>{
   const p=pathPoint(knots[j],knots[(j+1)%n],u)
   return Math.hypot((p.x-x)*v.w,(p.y-y)*v.h)
 }
 const samples=64
 for(let j=0;j<n-(v.closed?0:1);j++){
   for(let k=0;k<=samples;k++){
     const d=metric(j,k/samples)
     if(d<distance){distance=d;i=j;t=k/samples}
   }
 }
 let left=Math.max(0,t-1/samples),right=Math.min(1,t+1/samples)
 for(let k=0;k<28;k++){
    const u=(2*left+right)/3,q=(left+2*right)/3
    if(metric(i,u)<metric(i,q))right=q;else left=u
 }
 t=(left+right)/2
 return {i,t,distance:metric(i,t)}
}
export function svgCurve(v:Vector,knots:Knot[]){
 const xy=(p:Knot,x=0,y=0)=>((p.x+x-.5)*v.w)+' '+((p.y+y-.5)*v.h)
 let d='M'+xy(knots[0])
 for(let j=0;j<knots.length-(v.closed?0:1);j++){
   const a=knots[j],b=knots[(j+1)%knots.length]
   d+=' C'+xy(a,a.bx,a.by)+' '+xy(b,b.ax,b.ay)+' '+xy(b)
 }
 return d+(v.closed?' Z':'')
}

/** Convert primitive controls to editable cubic knots, retaining position and dimensions. */
export function bezierOutline(v:Vector):Partial<Vector>{
 const p=(x:number,y:number,bx=0,by=0,ax=-bx,ay=-by)=>({x,y,bx,by,ax,ay})
 const c=4*(Math.SQRT2-1)/3
 let knots:Knot[]=[]
 switch(v.glyph){
   case 'path':return {}
   case 'line':knots=[p(0,.5),p(1,.5)];break
   case 'ellipse':knots=[p(.5,0,c/2,0),p(1,.5,0,c/2),p(.5,1,-c/2,0),p(0,.5,0,-c/2)];break
   case 'rect':{
     const radius=Math.min(v.w*.5,v.h*.5,v.round)
     if(!radius)knots=[p(1,0),p(1,1),p(0,1),p(0,0)]
     else{
       const u=radius/v.w,t=radius/v.h
       knots=[p(1-u,0,u*c,0,0,0),p(1,t,0,0,0,-t*c),
         p(1,1-t,0,t*c,0,0),p(1-u,1,0,0,u*c,0),
         p(u,1,-u*c,0,0,0),p(0,1-t,0,0,0,t*c),
         p(0,t,0,-t*c,0,0),p(u,0,0,0,-u*c,0)]
     }
     break
   }
   case 'star':case 'poly':{
     const n=v.sides*(v.glyph==='star'?2:1)
     if(n>128)return {}
     for(let i=0;i<n;i++){
        const theta=2*Math.PI*i/n,r=.5*(v.glyph==='star'&&i%2?v.inner:1)
        knots.push(p(.5+r*Math.sin(theta),.5-r*Math.cos(theta)))
     }
     break
   }
 }
 return {glyph:'path',closed:v.glyph!=='line',knots,morph:undefined}
}
