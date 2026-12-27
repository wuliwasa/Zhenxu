
import {type Sequence,type Clip,type Asset,type Key,frameAt,fades,atKey,end,dimensions,clamp,assert} from './model'
export type Region={x:number;y:number;w:number;h:number}
export type Sample={x:number;y:number;f:number;confidence:number}
export type AnalysisPath={source:string;revision:number;sequence:string;box:Region;points:Sample[];missed:number;step:number;anchor:number;width:number;height:number}
export type FollowMode='label'|'layer'|'center'|'steady'|'lock'|'mosaic'|'blur'
type Position={x:number;y:number}
const square=(n:number)=>n*n
/** Bidirectional normalized correlation in grey video. No model, network or face database. */
export function solvePath(bytes:Uint8Array,w:number,h:number,frames:number[],anchor:number,box:Region,progress?:(v:number)=>void){
 const n=w*h,source=frames.indexOf(anchor)
 assert(source>=0&&frames.length*n<=bytes.length,'跟踪参考帧不可用')
 const x0=box.x*w,y0=box.y*h
 const rw=clamp(Math.round(box.w*w/2),4,Math.floor(w*.28)),rh=clamp(Math.round(box.h*h/2),4,Math.floor(h*.28))
 const left=rw+1,right=w-rw-2,top=rh+1,bottom=h-rh-2
 const ox=clamp(Math.round(x0),left,right),oy=clamp(Math.round(y0),top,bottom)
 const offsets:number[]=[]
 const stepX=Math.max(1,Math.ceil((2*rw+1)/17)),stepY=Math.max(1,Math.ceil((2*rh+1)/17))
 for(let y=-rh;y<=rh;y+=stepY)for(let x=-rw;x<=rw;x+=stepX)offsets.push(y*w+x)
 const len=offsets.length
 function pattern(i:number,x:number,y:number){
    const m=i*n+Math.round(y)*w+Math.round(x)
    let sum=0,mag=0
    const v=new Float32Array(len)
    for(let j=0;j<len;j++){const a=bytes[m+offsets[j]];sum+=a;mag+=a*a;v[j]=a}
    const amp=Math.sqrt(Math.max(1,mag-sum*sum/len))
    for(let j=0;j<len;j++)v[j]=(v[j]-sum/len)/amp
    return {v,mean:sum/len,dev:amp/Math.sqrt(len)}
 }
 const orig=pattern(source,ox,oy)
 assert(orig.dev>4.5,'选区太平坦，请框住明暗边界、轮廓或图案')
 const rows=new Array<Sample>(frames.length)
 rows[source]={f:anchor,x:box.x,y:box.y,confidence:1}
 let count=0
 for(const direction of [1,-1]){
  let x=ox,y=oy,vx=0,vy=0,lost=0,base=orig
  const radius=Math.min(50,Math.max(16,Math.round(Math.max(w,h)*.083)))
  for(let i=source+direction;i>=0&&i<frames.length;i+=direction){
   const prev=frames[i-direction],prior=frames[i-direction*2]
   const step=i===source+direction?1:clamp((frames[i]-prev)/(prev-prior),.2,3)
   const px=clamp(Math.round(x+step*vx),left,right),py=clamp(Math.round(y+step*vy),top,bottom)
   const r=radius+Math.min(lost,2)*Math.floor(radius/2)
   let best=-3,peak=-3,bx=px,by=py
   const score=(cx:number,cy:number,save=true)=>{
     if(cx<left||cx>right||cy<top||cy>bottom)return -5
     const start=i*n+cy*w+cx
     let s=0,sq=0,prod=0,prevProd=0
     for(let j=0;j<len;j++){
       const value=bytes[start+offsets[j]]
       s+=value;sq+=value*value;prod+=orig.v[j]*value;prevProd+=base.v[j]*value
     }
     const amp=Math.sqrt(Math.max(1,sq-s*s/len))
     if(amp<Math.sqrt(len)*2.1)return -3
     const a=prod/amp,b=prevProd/amp
     const corr=.56*a+.44*b
     const dx=cx-px,dy=cy-py
     const weighted=corr-.064*(dx*dx+dy*dy)/(r*r)-.0006*Math.abs(s/len-base.mean)
     if(save&&weighted>best){best=weighted;peak=corr;bx=cx;by=cy}
     return weighted
   }
   score(px,py)
   if(best<.992){
    for(let dy=-r;dy<=r;dy+=2)for(let dx=-r;dx<=r;dx+=2)score(px+dx,py+dy)
    const cx=bx,cy=by
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)score(cx+dx,cy+dy)
   }
   const sub=(a:number,b:number,c:number)=>clamp((a-c)/(2*(a-2*b+c)||1),-.45,.45)
   const solid=peak>.48&&best>.39&&bx>=left&&bx<=right&&by>=top&&by<=bottom
   if(solid){
     const nx=bx+sub(score(bx-1,by,false),best,score(bx+1,by,false))
     const ny=by+sub(score(bx,by-1,false),best,score(bx,by+1,false))
     vx=clamp(.38*vx+.62*(nx-x),-radius,radius);vy=clamp(.38*vy+.62*(ny-y),-radius,radius)
     x=nx;y=ny
     if(peak>.67)base=pattern(i,x,y)
     lost=0
   }else{vx=vy=0;lost++}
   rows[i]={f:frames[i],x:clamp((x+x0-ox)/w,0,1),y:clamp((y+y0-oy)/h,0,1),confidence:solid?clamp(peak,0,1):0}
   if(++count%5===0)progress?.(count/frames.length)
  }
 }
 return rows
}
export function pointAt(points:Sample[],f:number):Sample{
 let l=0,r=points.length-1
 if(f<=points[0].f)return {...points[0],f}
 if(f>=points[r].f)return {...points[r],f}
 while(l+1<r){const m=(l+r)>>1;if(points[m].f<=f)l=m;else r=m}
 const a=points[l],b=points[r],t=(f-a.f)/(b.f-a.f)
 return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,f,confidence:Math.min(a.confidence,b.confidence)}
}
export function smoothPath(points:Sample[],window:number):Sample[]{
 if(window<.1)return points
 return points.map((p,i)=>{
   let x=0,y=0,sum=0
   const add=(q:Sample)=>{const k=1-Math.abs(q.f-p.f)/window;if(k<=0)return false
    const v=k*(.5+q.confidence*.5);x+=q.x*v;y+=q.y*v;sum+=v;return true}
   for(let j=i;j>=0&&add(points[j]);j--){}
   for(let j=i+1;j<points.length&&add(points[j]);j++){}
   return {...p,x:x/sum,y:y/sum}
 })
}
export function reducePath(rows:Sample[],w:number,h:number,error:number,keep:number[]=[]){
 if(rows.length<=2)return rows
 const important=new Set(keep),out=[0,...rows.map((v,i)=>i>0&&i<rows.length-1&&important.has(v.f)?i:0).filter(Boolean),rows.length-1]
 const work=out.slice(1).map((i,n)=>[out[n],i])
 while(work.length){
   const [lo,hi]=work.pop()!,a=rows[lo],b=rows[hi]
   let best=-1,dist=error*error
   for(let j=lo+1;j<hi;j++){
     const q=rows[j],u=(q.f-a.f)/(b.f-a.f),d=square(w*(q.x-a.x-(b.x-a.x)*u))+square(h*(q.y-a.y-(b.y-a.y)*u))
     if(d>dist){dist=d;best=j}
   }
   if(best>lo){out.push(best);work.push([lo,best],[best,hi])}
 }
 return out.sort((a,b)=>a-b).map(i=>rows[i])
}
export function localPoint(c:Clip,p:Position){
 const u=c.crop,v=(p.x-u.l)/(1-u.l-u.r),q=(p.y-u.t)/(1-u.t-u.b)
 return {x:c.flipX?1-v:v,y:c.flipY?1-q:q}
}
export function projectPoint(s:Sequence,c:Clip,a:Asset,p:Sample,fit?:Clip['fit']){
 const k=atKey(c,p.f),fade=fades(c,p.f),d=dimensions(fit?{...c,fit}:c,a,s.w,s.h)
 const local=localPoint(c,p),rad=k.rotation*Math.PI/180
 const dx=(local.x-.5)*k.scale*fade.zoom*d.w,dy=(local.y-.5)*k.scale*fade.zoom*d.h
 const shiftX=(Math.cos(rad)*dx-Math.sin(rad)*dy)/s.w,shiftY=(Math.sin(rad)*dx+Math.cos(rad)*dy)/s.h
 return {x:k.x+fade.slide+shiftX,y:k.y+shiftY,shiftX,shiftY,w:d.w*k.scale/s.w,h:d.h*k.scale/s.h}
}
/** Change position without overwriting an existing scale, gain, rotation or opacity animation. */
export function followKeys(s:Sequence,src:Clip,a:Asset,dst:Clip,path:AnalysisPath,mode:FollowMode,dx=0,dy=0,soft=.08){
 const steady=mode==='steady',anchor=pointAt(path.points,path.anchor),here=projectPoint(s,src,a,anchor)
 const srcLo=Math.max(0,dst.start-src.start),srcHi=Math.min(src.len-1,end(dst)-1-src.start)
 assert(srcLo<=srcHi,'两个图层没有重叠时间')
 const smoothed=smoothPath(path.points,soft*s.fps)
 const shift=src.start-dst.start
 const fields=[srcLo,srcHi,clamp(path.anchor,srcLo,srcHi),...dst.keys.map(k=>k.f-shift),...src.keys.map(k=>k.f)].filter(f=>f>=srcLo&&f<=srcHi)
 const times=[...new Set([...smoothed.map(v=>v.f).filter(v=>v>srcLo&&v<srcHi),...fields])].sort((a,b)=>a-b)
 const points=times.map(f=>{
   const v=pointAt(smoothed,f),now=projectPoint(s,src,a,v,mode==='center'?'cover':undefined)
   const k=atKey(dst,f+shift)
   let x=now.x+dx,y=now.y+dy
   if(mode==='steady'||mode==='lock'){
     const raw=projectPoint(s,src,a,pointAt(path.points,f))
     const center=steady?now:here
     x=k.x+center.x-raw.x+dx;y=k.y+center.y-raw.y+dy
   }else if(mode==='center'){
     const maxX=Math.max(0,(now.w-1)/2),maxY=Math.max(0,(now.h-1)/2)
     x=.5+clamp(-now.shiftX+dx,-maxX,maxX);y=.5+clamp(-now.shiftY+dy,-maxY,maxY)
   }
   return {f,x:clamp(x,-3,4),y:clamp(y,-3,4),confidence:v.confidence}
 })
 const list=reducePath(points,s.w,s.h,1.65,fields)
 const lanes=unpack(dst)
 for(const k of ['x','y'] as const){
   const kept=lanes[k].filter(p=>p.f<srcLo+shift||p.f>srcHi+shift)
   lanes[k]=[...kept,...list.map(q=>({f:q.f+shift,v:q[k]}))].sort((a,b)=>a.f-b.f)
 }
 const keys=pack(dst,lanes)
 assert(keys.length<=1000,'运动路径过长，请缩短片段后重试')
 return keys
}
import {pack,unpack} from './spline'
