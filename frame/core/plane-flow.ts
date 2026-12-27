import {type Quad,homography,projectPoint,validPins,inverseForGL} from './pin'
import {assert,clamp} from './model'
import {followContour,insideCheck,type OutlineSeed} from './outline-flow'
import type {Knot} from './roto'
type Pt=[number,number]
type Frame={w:number;h:number;data:Uint8Array}
type Match={x:number;y:number;u:number;v:number;cost:number}
export type TrackedPlane={nodes?:Knot[];f:number;q:Quad;confidence:number;used:number;method:'reference'|'perspective'|'affine'|'hold'}
const sq=(x:number)=>x*x
function pyramid(first:Frame){
 const levels=[first]
 while(levels.length<4){
  const src=levels.at(-1)!,W=src.w,H=src.h,V=src.data
  const w=W>>1,h=H>>1
  if(Math.min(w,h)<26)break
  const data=new Uint8Array(w*h)
  for(let i=0;i<h;i++)for(let j=0;j<w;j++){
    const x=j*2,y=i*2,k=y*W+x,l=k-(x?1:0),r=k+1,t=y?W:0
    data[i*w+j]=(V[l-t]+2*V[k-t]+V[r-t]+2*(V[l]+2*V[k]+V[r])+V[l+W]+2*V[k+W]+V[r+W]+8)>>4
  }
  levels.push({w,h,data})
 }
 return levels
}
function sample(a:Frame,x:number,y:number){
 const ix=x|0,iy=y|0,j=iy*a.w+ix,dx=x-ix,dy=y-iy,b=a.data
 return (1-dy)*(b[j]*(1-dx)+b[j+1]*dx)+dy*(b[j+a.w]*(1-dx)+b[j+a.w+1]*dx)
}
/** Pyramidal inverse-compositional Lucas-Kanade flow with local DC offset rejection. */
function follow(src:Frame[],to:Frame[],x:number,y:number,vx:number,vy:number,depth=3){
 const dx=new Float32Array(81),dy=new Float32Array(81),ref=new Float32Array(81)
 let err=0
 for(let level=Math.min(src.length-1,depth);level>=0;level--){
   const scale=1<<level,a=src[level],b=to[level],cx=x/scale,cy=y/scale
   let tx=cx+vx/scale,ty=cy+vy/scale
   const ok=(x:number,y:number)=>x>=5&&x<a.w-6&&y>=5&&y<a.h-6
   if(!ok(cx,cy)||!ok(tx,ty)){if(!level)return;continue}
   let xx=0,yy=0,xy=0,n=0,X=0,Y=0,intensity=0
   for(let i=-4;i<=4;i++)for(let j=-4;j<=4;j++,n++){
     const px=cx+j,py=cy+i
     const gx=(sample(a,px+1,py)-sample(a,px-1,py))*.5,gy=(sample(a,px,py+1)-sample(a,px,py-1))*.5
     dx[n]=gx;dy[n]=gy;ref[n]=sample(a,px,py)
     xx+=gx*gx;yy+=gy*gy;xy+=gx*gy;X+=gx;Y+=gy;intensity+=ref[n]
   }
   const det=xx*yy-xy*xy
   if(det<.0003*sq(xx+yy)||xx+yy<180){if(!level)return;continue}
   for(let it=0;it<10;it++){
     let a=0,c=0,d=0,r=0,k=0
     for(let i=-4;i<=4;i++)for(let j=-4;j<=4;j++,k++){
        const diff=ref[k]-sample(b,tx+j,ty+i)
        a+=dx[k]*diff;c+=dy[k]*diff;d+=diff;r+=diff*diff
     }
     a-=X*d/n;c-=Y*d/n;err=Math.sqrt(Math.max(0,r/n-sq(d/n)))
     const du=clamp((a*yy-c*xy)/det,-3,3),dv=clamp((c*xx-a*xy)/det,-3,3)
     if(!ok(tx+du,ty+dv))break
     tx+=du;ty+=dv
     if(du*du+dv*dv<.0004)break
   }
   vx=(tx-cx)*scale;vy=(ty-cy)*scale
 }
 if(!Number.isFinite(err)||err>40)return
 return {x:x+vx,y:y+vy,err}
}
function features(a:Frame,q:Quad,nodes?:Knot[]){
 const inside=insideCheck(nodes)
 const {w,h,data}=a,inv=inverseForGL(q)
 const bucket:{x:number;y:number;score:number}[][]=Array.from({length:36},()=>[])
 const xs=q.filter((_,i)=>!(i%2)),ys=q.filter((_,i)=>i%2)
 const startX=Math.max(6,Math.floor(w*Math.min(...xs))-4),startY=Math.max(6,Math.floor(h*Math.min(...ys))-4)
 const stopX=Math.min(w-6,Math.ceil(w*Math.max(...xs))+4),stopY=Math.min(h-6,Math.ceil(h*Math.max(...ys))+4)
 const step=(stopY-startY)*(stopX-startX)>85000?3:2
 for(let y=startY;y<stopY;y+=step)for(let x=startX;x<stopX;x+=step){
   const den=inv[2]*x/w+inv[5]*y/h+inv[8]
   const u=(inv[0]*x/w+inv[3]*y/h+inv[6])/den,v=(inv[1]*x/w+inv[4]*y/h+inv[7])/den
   if(u<-.015||u>1.015||v<-.015||v>1.015||inside&&!inside(x/w,y/h))continue
   let xx=0,yy=0,xy=0
   for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){
     const k=w*(y+i)+x+j,dx=data[k+1]-data[k-1],dy=data[k+w]-data[k-w]
     xx+=dx*dx;xy+=dx*dy;yy+=dy*dy
   }
   const score=(xx+yy-Math.sqrt(sq(xx-yy)+4*xy*xy))/2
   if(score<650)continue
   const set=bucket[clamp(Math.floor(v*6),0,5)*6+clamp(Math.floor(u*6),0,5)]
   if(set.length>6&&score<=set.at(-1)!.score)continue
   set.push({x,y,score});set.sort((a,b)=>b.score-a.score);if(set.length>7)set.pop()
 }
 const points:Pt[]=[]
 for(let j=0;j<7;j++)for(const group of bucket){
  const z=group[j]
  if(!z||points.some(([x,y])=>sq(x-z.x)+sq(y-z.y)<49))continue
  points.push([z.x,z.y])
  if(points.length>=85)return points
 }
 return points
}
function fit(matches:Match[],perspective:boolean){
 const size=perspective?8:6
 const a=Array.from({length:size},()=>new Float64Array(size+1))
 const add=(v:number[],b:number)=>{
   for(let i=0;i<size;i++){
     if(!v[i])continue
     for(let j=i;j<size;j++)a[i][j]+=v[i]*v[j]
     a[i][size]+=v[i]*b
   }
 }
 for(const {x,y,u,v} of matches){
   add([x,y,1,0,0,0,-x*u,-y*u],u)
   add([0,0,0,x,y,1,-x*v,-y*v],v)
 }
 for(let i=0;i<size;i++)for(let j=0;j<i;j++)a[i][j]=a[j][i]
 for(let i=0;i<size;i++){
   let k=i
   for(let j=i+1;j<size;j++)if(Math.abs(a[j][i])>Math.abs(a[k][i]))k=j
   if(Math.abs(a[k][i])<1e-10)return
   const row=a[k];a[k]=a[i];a[i]=row
   const d=row[i]
   for(let j=i;j<=size;j++)row[j]/=d
   for(let j=0;j<size;j++)if(j!==i){
     const r=a[j],d=r[i]
     for(let k=i;k<=size;k++)r[k]-=row[k]*d
   }
 }
 const H=a.map(row=>row[size])
 if(!perspective)H.push(0,0)
 H.push(1);return H
}
const offset=(m:number[],p:Match,w:number,h:number)=>{
 const k=m[6]*p.x+m[7]*p.y+1
 return sq(((m[0]*p.x+m[1]*p.y+m[2])/k-p.u)*w)+sq(((m[3]*p.x+m[4]*p.y+m[5])/k-p.v)*h)
}
function model(matches:Match[],w:number,h:number,perspective:boolean){
 const size=perspective?4:3
 if(matches.length<size+2)return
 let candidate:number[]|undefined,total=-1,seed=7919
 const rand=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296}
 for(let i=0;i<70;i++){
   const subset=new Set<Match>()
   while(subset.size<size)subset.add(matches[Math.floor(rand()*matches.length)])
   const H=fit(i?[...subset]:matches,perspective)
   if(!H)continue
   let score=0
   for(const p of matches)score+=Math.max(0,1-offset(H,p,w,h)/4)
   if(score>total){total=score;candidate=H;if(total>matches.length*.97)break}
 }
 if(!candidate)return
 let used=matches
 for(const threshold of [6,3.3,2.8]){
   const H=candidate
   used=matches.filter(p=>offset(H!,p,w,h)<threshold)
   if(used.length<size+2||used.length<matches.length*.42)return
   candidate=fit(used,perspective)
   if(!candidate)return
 }
 const H=candidate
 const score=matches.reduce((s,p)=>s+Math.max(0,1-offset(H,p,w,h)/4),0)
 const cost=used.reduce((s,p)=>s+p.cost,0)/used.length
 return {matrix:H,used,score,cost,perspective}
}
const warp=(m:number[],q:Quad)=>[0,2,4,6].flatMap(i=>projectPoint(m,q[i],q[i+1]))
const area=(q:Quad)=>Math.abs((q[4]-q[0])*(q[7]-q[3])-(q[5]-q[1])*(q[6]-q[2]))/2
function stable(q:Quad,old:Quad){
 const scale=area(q)/area(old)
 if(scale<.58||scale>1.65||q.some((v,i)=>v<-.03||v>1.03||Math.abs(v-old[i])>.22))return false
 return validPins([{f:0,q:old},{f:1,q:q.map(v=>clamp(v,0,1))}],2)
}
export function flowPlane(bytes:Uint8Array,w:number,h:number,frames:number[],anchor:number,quad:Quad,progress?:(v:number)=>void,shape?:OutlineSeed){
 const n=w*h,ref=frames.indexOf(anchor)
 assert(ref>=0&&frames.length>1&&n*frames.length<=bytes.length&&w>=64&&h>=64,'平面采样帧不可用')
 assert(validPins([{f:0,q:quad}],1)&&area(quad)*w*h>2100,'请将四角放在足够大的同一平面上')
 const read=(i:number)=>pyramid({w,h,data:bytes.subarray(i*n,(i+1)*n)})
 const refP=read(ref),refPts=features(refP[0],quad,shape?.nodes)
 assert(refPts.length>=7,'参考面纹理较少，请纳入印刷文字、图案或明显角点，并避开反光和遮挡')
 const result=new Array<TrackedPlane>(frames.length)
 result[ref]={nodes:shape?.nodes,f:anchor,q:quad,used:refPts.length,confidence:1,method:'reference'}
 let done=1
 for(const dir of [1,-1]){
   let outline=shape?.nodes,priorOutline=outline
   let reference=refP,points=refPts,patch=quad,old=quad,failed=0,previous=quad,age=0
   for(let i=ref+dir;i>=0&&i<frames.length;i+=dir){
     const target=read(i),pairs:Match[]=[]
     const focus=old.map((x,j)=>x+clamp((x-previous[j])*.83,-.06,.06))
     const to=homography(validPins([{q:focus,f:0}],1)?focus:old)
     const inv=inverseForGL(patch)
     for(const [x,y] of points){
       const u=x/w,v=y/h,den=inv[2]*u+inv[5]*v+inv[8]
       const [a,b]=projectPoint(to,(inv[0]*u+inv[3]*v+inv[6])/den,(inv[1]*u+inv[4]*v+inv[7])/den)
       const flow=follow(reference,target,x,y,a*w-x,b*h-y)
       if(!flow)continue
       const back=follow(target,reference,flow.x,flow.y,x-flow.x,y-flow.y,1)
       if(!back||Math.hypot(back.x-x,back.y-y)>1.3)continue
       pairs.push({x:u,y:v,u:flow.x/w,v:flow.y/h,cost:flow.err})
     }
     const affine=model(pairs,w,h,false),projective=model(pairs,w,h,true)
     const prefer=projective&&projective.used.length>=9&&(!affine||projective.score>affine.score+Math.max(.28,.008*pairs.length))
     const models=prefer?[projective,affine]:[affine,projective]
     let solved:TrackedPlane|undefined
     for(const candidate of models){
       if(!candidate)continue
       const q=warp(candidate.matrix,patch)
       if(!stable(q,old))continue
       const local=candidate.used.map(p=>{
         const den=inv[2]*p.x+inv[5]*p.y+inv[8]
         return [(inv[0]*p.x+inv[3]*p.y+inv[6])/den,(inv[1]*p.x+inv[4]*p.y+inv[7])/den]
       })
       const span=(j:number)=>Math.max(...local.map(p=>p[j]))-Math.min(...local.map(p=>p[j]))
       const coverage=span(0)*span(1)
       if(coverage<.05||candidate.perspective&&coverage<.21)continue
       const strength=(candidate.used.length/points.length)**.6*Math.min(1,coverage*2.6)*Math.min(1,candidate.used.length/13)*Math.max(.34,1-candidate.cost/65)
       const nodes=outline?followContour(outline,candidate.matrix,pairs,w,h,area(patch),!!shape?.flex):undefined
       if(nodes?.some(k=>k.some(t=>!Number.isFinite(t)||Math.abs(t)>6)))continue
       solved={nodes,f:frames[i],q:q.map(x=>clamp(x,0,1)),used:candidate.used.length,confidence:clamp(strength,0,1),method:candidate.perspective?'perspective':'affine'}
       break
     }
     previous=old
     if(solved){
       result[i]=solved;old=solved.q;priorOutline=solved.nodes;age++;failed=0
       if(age>23||solved.used<points.length*.55||old.some((v,j)=>Math.abs(v-patch[j])>.095)){
        const updated=features(target[0],old,solved.nodes)
        if(updated.length>7){reference=target;points=updated;patch=old;outline=solved.nodes;age=0}
       }
     }else{
       failed++
       result[i]={f:frames[i],q:old,nodes:priorOutline,confidence:0,used:0,method:'hold'}
     }
     if(++done%3===0)progress?.(done/frames.length)
     if(failed>=6){
       for(let j=i+dir;j>=0&&j<frames.length;j+=dir){
          result[j]={f:frames[j],q:old,nodes:priorOutline,confidence:0,used:0,method:'hold'};done++
       }
       break
     }
   }
 }
 return result
}
