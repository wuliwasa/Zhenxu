/** Camera registration from four corners of a rigid rectangle.
 * Coordinate convention matches setLens. Local plane X right, Y up, Z out.
 * The focal length refers to a vertical gate of 24 mm, not sensor width. */
import {assert,clamp} from './model'
import {homography,quadAt,validPins,type Pin,type Quad} from './pin'
import {atPose,type CameraKey,lensKeys,worldLimits} from './world'
export type MatchSettings={w:number;h:number;len:number;aspect:number;lens:number;height:number;soft:number}
type V=number[]
type Pose={x:V;y:V;t:V}
const rad=Math.PI/180
const mul=(a:V,v:number)=>[a[0]*v,a[1]*v,a[2]*v]
const add=(a:V,b:V)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]]
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const norm=(v:V)=>Math.sqrt(dot(v,v))
const unit=(v:V)=>mul(v,1/Math.max(1e-12,norm(v)))
const cross=(a:V,b:V)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const rot=(p:V,v:V)=>{
 const r=norm(v)
 if(r<1e-14)return p
 const u=mul(v,1/r),c=Math.cos(r)
 return add(add(mul(p,c),mul(cross(u,p),Math.sin(r))),mul(u,(1-c)*dot(u,p)))
}
const layout=(a:number)=>[[-a/2,.5],[a/2,.5],[a/2,-.5],[-a/2,-.5]]
function seed(q:Quad,aspect:number):Pose{
 const [a,b,c,d,e,f,g,h]=homography(q)
 const A=[a/aspect,d/aspect,-g/aspect],B=[-b,-e,h],D=2/(norm(A)+norm(B))
 // Symmetric orthogonalization in the plane limits sensitivity to noisy narrow edges.
 const z=unit(cross(A,B)),x=unit(add(A,cross(B,z))),y=cross(z,x)
 const t=mul([c+.5*(a+b),f+.5*(d+e),-1-.5*(g+h)],D)
 return {x,y,t}
}
function project(p:Pose,rect:number[][]){
 const r:number[]=[]
 for(const [u,v] of rect){
   const d=-p.t[2]-p.x[2]*u-p.y[2]*v
   if(d<.003)return []
   r.push((p.x[0]*u+p.y[0]*v+p.t[0])/d,(p.x[1]*u+p.y[1]*v+p.t[1])/d)
 }
 return r
}
function step(p:Pose,v:number[]):Pose{
 return {x:rot(p.x,v),y:rot(p.y,v),t:[p.t[0]+v[3],p.t[1]+v[4],p.t[2]+v[5]]}
}
function solve(a:number[][]){
 const n=a.length
 for(let i=0;i<n;i++){
   let r=i
   for(let j=i+1;j<n;j++)if(Math.abs(a[j][i])>Math.abs(a[r][i]))r=j
   const pivot=a[r][i]
   if(Math.abs(pivot)<1e-20)return
   const row=a[r];a[r]=a[i];a[i]=row
   for(let k=i;k<=n;k++)row[k]/=pivot
   for(let j=0;j<n;j++)if(j!==i){
     const u=a[j][i]
     for(let k=i;k<=n;k++)a[j][k]-=u*row[k]
   }
 }
 return a.map(row=>row[n])
}
const cost=(u:Quad,q:Quad)=>u.length===8?u.reduce((v,x,i)=>v+(x-q[i])**2,0):Infinity
/** Damped reprojection least squares. Normalize distances by the plane height. */
function refine(start:Pose,rect:number[][],q:Quad){
 let p=start,y=project(p,rect),loss=cost(y,q),lambda=.001
 for(let i=0;i<18&&loss>1e-19&&Number.isFinite(loss);i++){
   const J:number[][]=[]
   for(let j=0;j<6;j++){
     const d=[0,0,0,0,0,0],eps=j<3?1e-6:1e-6*Math.max(1,Math.abs(p.t[2]))
     d[j]=eps
     const b=project(step(p,d),rect)
     if(!b.length)return {p,loss}
     J.push(b.map((v,n)=>(v-y[n])/eps))
   }
   const A=J.map((a,m)=>[...J.map((b,n)=>a.reduce((v,x,i)=>v+x*b[i],0)*(m===n?1+lambda:1)),a.reduce((v,x,i)=>v+x*(q[i]-y[i]),0)])
   const d=solve(A)
   if(!d)break
   const c=step(p,d),z=project(c,rect),err=cost(z,q)
   if(err<loss&&cross(c.x,c.y)[2]>.002){
     const improvement=loss-err
     p=c;y=z;loss=err;lambda=Math.max(1e-9,lambda/4)
     if(improvement<1e-17)break
   }else if((lambda*=10)>1e7)break
 }
 return {p,loss}
}
const continueAngle=(x:number,prev?:number)=>prev==null?x:x+360*Math.round((prev-x)/360)
function toKey({x,y,t}:Pose,o:MatchSettings,f:number,last?:CameraKey):CameraKey{
 const z=cross(x,y),target=(v:V)=>-(v[0]*t[0]+v[1]*t[1])*o.height
 const k:CameraKey={f,x:target(x),y:target(y),z:target(z),distance:-t[2]*o.height,lens:o.lens,iris:0,focus:0,
  yaw:continueAngle(Math.atan2(x[2],z[2])/rad,last?.yaw),pitch:Math.asin(clamp(y[2],-1,1))/rad,
  roll:continueAngle(Math.atan2(y[0],y[1])/rad,last?.roll)}
 assert(z[2]>.002&&lensKeys.every(name=>{const [lo,hi]=worldLimits[name];return k[name]>=lo&&k[name]<=hi}), '第 '+(f+1)+' 帧超出相机范围，请调整四角、焦距或平面高度。')
 return k
}
/** Projection back to the sequence, including off-axis parallax, in normalized screen space. */
export function matchProject(k:CameraKey,o:MatchSettings){
 const yaw=k.yaw*rad,p=k.pitch*rad,r=k.roll*rad,sy=Math.sin(yaw),cy=Math.cos(yaw),sn=Math.sin(p),co=Math.cos(p)
 const bx=[cy,0,-sy],by=[-sy*sn,co,-cy*sn],back=[sy*co,sn,cy*co]
 const x=add(mul(bx,Math.cos(r)),mul(by,Math.sin(r))),y=add(mul(bx,-Math.sin(r)),mul(by,Math.cos(r)))
 const pt=(u:number,v:number,z=0)=>{
   const b=[(u-.5)*o.aspect*o.height-k.x,(.5-v)*o.height-k.y,z*o.height-k.z]
   const den=k.distance-dot(back,b)
   if(den<=.75)return [NaN,NaN]
   const f=k.lens/(24*den)
   return [.5+dot(x,b)*f*o.h/o.w,.5-dot(y,b)*f]
 }
 const q=[...pt(0,0),...pt(1,0),...pt(1,1),...pt(0,1)]
 return {pt,q}
}
export type MatchStats={camera:CameraKey[];mean:number;max:number;worst:number;count:number;extra:number;rows:{f:number;error:number}[]}
function delta(a:Quad,b:Quad,o:MatchSettings){
 let err=0
 for(let i=0;i<a.length;i+=2)err=Math.max(err,((a[i]-b[i])*o.w)**2+((a[i+1]-b[i+1])*o.h)**2)
 return Number.isFinite(err)?Math.sqrt(err):1e10
}
/** Keep parallax above the rectangle as well as the four contact points when thinning the track. */
function samples(k:CameraKey,o:MatchSettings){
 const {pt,q}=matchProject(k,o),v=pt(.5,.5,.22)
 return v.every(Number.isFinite)?q.concat(v):q
}
function compress(all:CameraKey[],o:MatchSettings){
 if(all.length<=2)return all
 const keep=new Set([0,all.length-1]),pending:{l:number;r:number;index:number;loss:number}[]=[]
 const points=all.map(k=>samples(k,o))
 const gap=(l:number,r:number)=>{
   if(r<=l+1)return
   let index=-1,loss=.22
   for(let j=l+1;j<r;j++){
     const a=points[j],b=samples(atPose([all[l],all[r]],all[j].f),o)
     const value=a.length===b.length?delta(a,b,o):1e10
     if(value>loss){index=j;loss=value}
   }
   if(index>=0)pending.push({l,r,index,loss})
 }
 gap(0,all.length-1)
 while(pending.length&&keep.size<512){
   let peak=0
   for(let j=1;j<pending.length;j++)if(pending[j].loss>pending[peak].loss)peak=j
   const [{l,r,index}]=pending.splice(peak,1)
   keep.add(index);gap(l,index);gap(index,r)
 }
 return [...keep].sort((x,y)=>x-y).map(i=>all[i])
}
function softened(pins:Pin[],f:number,o:MatchSettings){
 const q=quadAt(pins,f)
 if(!o.soft)return q
 // Linear extrapolation at clip ends avoids reducing the velocity to half on a straight pan.
 const span=o.soft,mid=q.slice()
 let count=1
 for(let j=1;j<=Math.min(span,o.len-1);j++){
   const a=quadAt(pins,Math.max(f-j,0)),b=quadAt(pins,Math.min(f+j,o.len-1)),weight=(span+1-j)/(span+1)
   const head=quadAt(pins,Math.max(0,j-f)),tail=quadAt(pins,Math.max(0,2*(o.len-1)-f-j))
   for(let k=0;k<8;k++)mid[k]+=weight*((f-j<0?2*a[k]-head[k]:a[k])+(f+j>=o.len?2*b[k]-tail[k]:b[k]))
   count+=2*weight
 }
 return mid.map(x=>x/count)
}
export function matchPlane(pins:Pin[],o:MatchSettings):MatchStats{
 const {w,h,lens,aspect,len,height,soft}=o
 assert(Number.isInteger(w)&&Number.isInteger(h)&&w>=32&&h>=32&&w<=16384&&h<=16384&&Number.isInteger(len)&&len>=1&&len<=18000,'请选用 1 到 18000 帧的镜头')
 assert(lens>=8&&lens<=320&&aspect>=.1&&aspect<=10&&height>=50&&height<=5000&&Number.isInteger(soft)&&soft>=0&&soft<=12,'请检查平面比例、焦距、高度和稳定范围')
 assert(validPins(pins,len),'角点重叠、越界或翻面，请重新标记')
 const times=new Set<number>([0,len-1,...pins.map(k=>k.f)])
 const stride=Math.ceil(len/1024)
 if(pins.length>1)for(let f=0;f<len;f+=stride)times.add(f)
 const all:CameraKey[]=[],rect=layout(aspect),focal=h*lens/24
 let previous:Pose|undefined
 for(const f of [...times].sort((x,y)=>x-y)){
   const q=softened(pins,f,o).map((v,i)=>(i%2?h*(.5-v):w*(v-.5))/focal)
   let {p,loss}=refine(seed(q,aspect),rect,q)
   // A nearly frontal plane can admit a second local minimum. Prefer temporal
   // continuity only when the estimated fitting costs are subpixel-equivalent.
   if(previous&&loss>1e-16){
     const prior=refine({...previous,t:p.t},rect,q)
     if(prior.loss<loss||prior.loss<loss+(.24/focal)**2&&dot(prior.p.x,previous.x)+dot(prior.p.y,previous.y)>dot(p.x,previous.x)+dot(p.y,previous.y)){
       p=prior.p;loss=prior.loss
     }
   }
   assert(Number.isFinite(loss),'第 '+(f+1)+' 帧没有可用的相机位置，请检查四角。')
   all.push(toKey(p,o,f,all.at(-1)))
   previous=p
 }
 const camera=compress(all,o)
 let max=0,worst=0,sum=0,extra=0
 const rows=all.map(k=>{
    const value=atPose(camera,k.f),q=matchProject(value,o).q,error=delta(quadAt(pins,k.f),q,o)
    extra=Math.max(extra,delta(matchProject(k,o).q,q,o))
    if(error>max){max=error;worst=k.f}
    sum+=error
    return {f:k.f,error}
 })
 assert(max<1e9,'有角点落在相机背后，请检查倾角与平面大小。')
 return {camera,rows,count:rows.length,mean:sum/rows.length,max,worst,extra}
}
