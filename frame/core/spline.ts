import {type Axis,type Arc,props,handlesAt,limit,section,value} from './curve-math'
import {type Clip,type Key,clamp,newKey,atKey,sliceEase} from './model'

export type Knot={f:number;v:number;arc?:Arc}
export type Lanes=Record<Axis,Knot[]>
export const axes:Record<Axis,[string,number,string,string]>={
 x:['水平位置',100,'%','#66dcd8'],y:['垂直位置',100,'%','#ff9f80'],scale:['缩放',100,'%','#92b7ff'],rotation:['旋转',1,'°','#d2a4ff'],opacity:['透明度',100,'%','#eacd70'],db:['音量',1,'dB','#8ad67e']
}
export function idx(points:Knot[],f:number){
 let i=0,r=points.length
 while(i<r){const m=(i+r)>>>1;if(points[m].f>f)r=m;else i=m+1}
 return i-1
}
export function controls(k:Axis,a:Knot,b:Knot):Arc{
 const w=a.arc
 if(!w)return [(b.v-a.v)/3,(a.v-b.v)/3]
 if(w==='hold')return w
 return [limit(k,a.v+w[0])-a.v,limit(k,b.v+w[1])-b.v]
}
const same=(a:number,b:number)=>Math.abs(a-b)<1e-8
function compact(a:number,b:number,w:Arc){
 return w!=='hold'&&same(w[0],(b-a)/3)&&same(w[1],(a-b)/3)?undefined:w
}
export function sample(l:Knot[],k:Axis,f:number,dflt:number){
 if(!l.length)return dflt
 const i=idx(l,f)
 if(i<0)return l[0].v
 const a=l[i],b=l[i+1]
 if(!b||f===a.f)return a.v
 return limit(k,value(a.v,b.v,controls(k,a,b),(f-a.f)/(b.f-a.f)))
}
/** Restrict an authored cubic to a union time span, preserving speed at both ends. */
function span(l:Knot[],k:Axis,f:number,g:number):Arc|undefined{
 const i=idx(l,f),a=l[i],b=l[i+1]
 if(!a||!b||!a.arc)return
 return section(a.v,b.v,controls(k,a,b),(f-a.f)/(b.f-a.f),(g-a.f)/(b.f-a.f))
}
export function pack(c:Clip,lanes:Lanes):Key[]{
 const fs=[...new Set(props.flatMap(k=>lanes[k].map(p=>p.f)))].sort((a,b)=>a-b)
 if(fs.length>1000)throw Error('这个片段的动画已超过 1000 个不同帧位，请精简或先分割片段。')
 if(fs.some(f=>!Number.isInteger(f)||f<0||f>=c.len))throw Error('关键帧超出片段范围。')
 return fs.map((f,i)=>{
   const key:Key={...newKey(c,f),anchors:[]}
   for(const k of props){
     const pts=lanes[k],j=idx(pts,f)
     if(pts[j]?.f===f)key.anchors!.push(k)
     key[k]=sample(pts,k,f,c[k])
     if(i+1<fs.length){
       const part=span(pts,k,f,fs[i+1])
       if(part)(key.arcs??={})[k]=part
     }
   }
   return key
 })
}
/** Reassemble independent curves from union keys. After trimming, rate conversion,
 * or foreign changes that invalidate a tangent, preserve the exact reduced pieces. */
function decode(c:Clip,k:Axis,all:boolean):Knot[]{
 const p=c.keys,indices:number[]=[]
 for(let i=0;i<p.length;i++)if(all||!p[i].anchors||p[i].anchors!.includes(k))indices.push(i)
 const l=indices.map((i,j):Knot=>{
   const q=p[i],n=indices[j+1],end=p[n]
   const a:Knot={f:q.f,v:q[k]}
   if(!end)return a
   const b=handlesAt(q,p[i+1],k),d=handlesAt(p[n-1],end,k)
   const w:Arc=b==='hold'||d==='hold'?'hold':[b[0]*(end.f-q.f)/(p[i+1].f-q.f),d[1]*(end.f-q.f)/(end.f-p[n-1].f)]
   a.arc=compact(q[k],end[k],w)
   return a
 })
 if(all||indices.length===p.length)return l
 for(let i=0;i<p.length;i++){
   const a=p[i],b=p[i+1]
   if(!same(sample(l,k,a.f,c[k]),a[k]))return decode(c,k,true) as Knot[]
   if(!b)continue
   const actual=handlesAt(a,b,k),expect=span(l,k,a.f,b.f)??[(b[k]-a[k])/3,(a[k]-b[k])/3]
   if(actual==='hold'||expect==='hold'){
     if(actual!==expect)return decode(c,k,true) as Knot[]
   }else if(!same(actual[0],expect[0])||!same(actual[1],expect[1]))return decode(c,k,true) as Knot[]
 }
 return l
}
export function unpack(c:Clip){
 return Object.fromEntries(props.map(k=>[k,decode(c,k,false)])) as Lanes
}
export function put(pts:Knot[],k:Axis,f:number,v:number){
 const a=idx(pts,f),l=pts[a],r=pts[a+1]
 const p={f,v:limit(k,v)}
 const next=pts.slice()
 if(l?.f===f)next[a]={...l,...p}
 else if(l&&r){
   const q=span(pts,k,f,r.f)
   next[a]={...l,arc:span(pts,k,l.f,f)}
   next.splice(a+1,0,{...p,arc:q})
 }else next.splice(a+1,0,p)
 return next
}
export function moveKnots(pts:Knot[],k:Axis,fs:number[],df:number,dv:number,len:number){
 const on=new Set(fs)
 let lo=0,hi=len
 for(let i=0;i<pts.length;i++){
   const p=pts[i]
   if(!on.has(p.f))continue
   if(!on.has(pts[i-1]?.f))lo=Math.min(lo,p.f-(pts[i-1]?.f??-1)-1)
   if(!on.has(pts[i+1]?.f))hi=Math.min(hi,(pts[i+1]?.f??len)-p.f-1)
 }
 const delta=clamp(Math.round(df),-lo,hi)
 return {pts:pts.map(p=>on.has(p.f)?{...p,f:p.f+delta,v:limit(k,p.v+dv)}:p),fs:fs.map(f=>f+delta),delta}
}
export const shapeNames={linear:'线性',smooth:'缓入缓出',slow:'缓入',quick:'缓出',flow:'平滑衔接',spring:'回弹',back:'预备',hold:'保持'}
export function shape(pts:Knot[],k:Axis,fs:number[],preset:keyof typeof shapeNames){
 const active=new Set(fs)
 const slope=(i:number)=>{
  const a=pts[i-1],b=pts[i],c=pts[i+1]
  if(!a||!c||Math.sign(c.v-b.v)!==Math.sign(b.v-a.v))return 0
  const d=(c.v-b.v)/(c.f-b.f),e=(b.v-a.v)/(b.f-a.f)
  return d&&e?2*d*e/(d+e):0
 }
 return pts.map((a,i)=>{
   const b=pts[i+1]
   if(!b||fs.length&&!active.has(a.f)&&!(preset==='flow'&&active.has(b.f)))return a
   const d=b.v-a.v,h=(b.f-a.f)/3
   const w:Arc|undefined=preset==='hold'?'hold':preset==='linear'?undefined:preset==='smooth'?[0,0]:preset==='slow'?[0,-d*2/3]:preset==='quick'?[d*2/3,0]:preset==='spring'?[d*.55,d*.4]:preset==='back'?[-d*.4,-d*.55]:[slope(i)*h,-slope(i+1)*h]
   return {...a,arc:w?controls(k,{...a,arc:w},b):undefined}
 })
}
export function reverseKnots(pts:Knot[],len:number){
 const out:Knot[]=[]
 // A held interval changes value immediately after the reversed endpoint.
 for(let i=pts.length-1;i>=0;i--){
   const a=pts[i],p=pts[i-1],f=len-1-a.f,w=p?.arc
   out.push({v:a.v,f,arc:w==='hold'?w:w?[w[1],w[0]]:undefined})
   if(w==='hold'&&a.f>p.f+1&&!same(a.v,p.v))out.push({v:p.v,f:f+1,arc:'hold'})
 }
 return out
}
export function insertKey(c:Clip,f:number,patch:Partial<Key>={}){
 const edit=props.filter(k=>patch[k]!=null)
 if(c.keys.some(k=>k.anchors)&&!Object.hasOwn(patch,'ease')){
   const lanes=unpack(c)
   for(const k of edit.length?edit:props)lanes[k]=put(lanes[k],k,f,patch[k]??sample(lanes[k],k,f,c[k]))
   return pack(c,lanes)
 }
 const point={...atKey(c,f),...patch,f},keys=c.keys.slice()
 if(Object.hasOwn(patch,'ease')){delete point.arcs;delete point.anchors}
 const i=keys.findLastIndex(k=>k.f<=f),prev=keys[i],next=keys[i+1]
 if(prev?.f===f)keys[i]=point
 else{
   if(prev&&next){
     const t=(f-prev.f)/(next.f-prev.f)
     const replacement={...prev}
     if(prev.ease)replacement.ease=sliceEase(prev.ease,0,t)
     if(prev.arcs){
       replacement.arcs={}
       for(const k of props)if(prev.arcs[k])replacement.arcs[k]=section(prev[k],next[k],handlesAt(prev,next,k),0,t)
     }
     keys[i]=replacement
   }
   keys.splice(i+1,0,point)
 }
 return keys
}
