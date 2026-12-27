import {type Asset,type Sequence,type Clip,type Ease,type Key,type Project,clamp,end,atKey,assert,dimensions,uid,easing} from './model'
import {controlledKey,markers,running,localXY} from './control'
import {type Pin,type Quad,flat,quadAt,validPins} from './pin'

/** Distances are relative to a layer at the editorial plane. Truck X/Y use fractions of the canvas width/height. */
export type Pose={f:number;x:number;y:number;z:number;yaw:number;pitch:number;roll:number;lens:number;ease?:Ease}
export type Path={length:number;poses:Pose[];link:string}
export type LayerRig={distance:number;enlarge:number;soft:number;rate:number;offset:number;off?:boolean;path:Path}
export const params=['x','y','z','yaw','pitch','roll','lens'] as const
export const limits={x:[-.75,.75],y:[-.75,.75],z:[-.64,.38],yaw:[-20,20],pitch:[-20,20],roll:[-90,90],lens:[.45,2.8]}
export function validRig(r:LayerRig){
 if(!r||typeof r!=='object')return false
 const ok=(v:number,[lo,hi]:number[])=>Number.isFinite(v)&&v>=lo&&v<=hi
 const p=r.path
 return ok(r.distance,[-.45,3])&&ok(r.enlarge,[.1,4])&&ok(r.soft,[0,50])&&ok(r.rate,[.00001,1e5])&&ok(r.offset,[-1e9,1e9])&&(r.off==null||typeof r.off==='boolean')&&p&&typeof p.link==='string'&&/^[a-zA-Z0-9_-]{1,96}$/.test(p.link)&&Number.isSafeInteger(p.length)&&p.length>0&&p.length<=1e8&&Array.isArray(p.poses)&&p.poses.length>0&&p.poses.length<=320&&p.poses.every((v,i)=>{
    if(!v||!Number.isSafeInteger(v.f)||v.f<0||v.f>=p.length||i&&v.f<=p.poses[i-1].f)return false
    if(v.ease!=null&&v.ease!=='hold'&&(!Array.isArray(v.ease)||v.ease.length!==2||!v.ease.every(x=>ok(x,[0,1]))))return false
    return params.every(n=>ok(v[n],limits[n]))
 })
}
export function center(f=0):Pose{return {f,x:0,y:0,z:0,yaw:0,pitch:0,roll:0,lens:1,ease:[0,1]}}
export function poseAt(poses:Pose[],f:number):Pose{
 if(!poses.length)return center(f)
 if(f<=poses[0].f)return {...poses[0],f}
 let l=0,r=poses.length
 while(l<r){const i=(l+r)>>>1;if(poses[i].f>f)r=i;else l=i+1}
 const prev=poses[l-1],next=poses[l]
 if(!next||prev.f===f)return {...prev,f}
 const t=easing(prev.ease,(f-prev.f)/(next.f-prev.f))
 const out={...prev,f}
 for(const k of params)out[k]+=t*(next[k]-prev[k])
 return out
}
export function withPose(poses:Pose[],point:Pose){
 return [...poses.filter(v=>v.f!==point.f),point].sort((a,b)=>a.f-b.f)
}
export const moves=[
 ['静止机位',{},{}],
 ['向前推进',{},{z:.17}],
 ['平移穿行',{x:-.075,z:.085},{x:.095,z:.105}],
 ['绕主体右移',{x:-.108,yaw:3.62,z:.15},{x:.108,yaw:-3.62,z:.15}],
 ['升起俯看',{y:.05,z:.13},{y:-.085,pitch:-2.35,z:.16}],
 ['滑动变焦',{z:.21,lens:.79},{z:-.16,lens:1.16}],
 ['缓慢后拉',{z:.18},{}],
 ['斜向靠近',{x:-.03,y:.025,roll:2,z:.07},{x:.05,y:-.05,roll:-2.5,z:.21}]
] as const
export function presetPath(length:number,index:number,link=uid()):Path{
 const [name,a,b]=moves[index]||moves[0]
 return {link,length,poses:length>1&&index!==0?[{...center(),...a},{...center(length-1),...b}]:[center()]}
}
export function startingDepth(index:number,count:number){
 if(count<2)return 0
 const n=index/(count-1)
 return +(-.23+.88*n).toFixed(3)
}
export type Frame={k:Key;q?:Quad}
const rad=Math.PI/180
const round=(x:number)=>Math.round(x*1e9)/1e9
/** The source transform is evaluated first. The camera is a separate parent transform and never changes the source keyframes. */
export function rigFrame(s:Pick<Sequence,'w'|'h'>,c:Clip,a:Asset,f:number,rig=c.rig):Frame{
 const key=controlledKey(s,c,f),pins=c.pins?.length?quadAt(c.pins,f):undefined
 if(!rig||rig.off)return {k:key,q:pins}
 const p=poseAt(rig.path.poses,rig.offset+f*rig.rate)
 const near=1+rig.distance,zoom=p.lens*near/(near-p.z)
 const co=Math.cos(p.roll*rad),sn=Math.sin(p.roll*rad)
 const {w,h}=s,wh=Math.max(w,h),dist=1.72
 const x=((key.x-.5)*near-p.x)*w/wh,y=((key.y-.5)*near-p.y)*h/wh
 const k={...key,rotation:key.rotation-p.roll}
 // Preserve the original raster without resampling for pure pan, dolly, roll and lens changes.
 if(!p.yaw&&!p.pitch){
    k.scale=key.scale*zoom*rig.enlarge
    k.x=.5+(x*co+y*sn)*wh/w*p.lens/(near-p.z)
    k.y=.5+(-x*sn+y*co)*wh/h*p.lens/(near-p.z)
    return {k,q:pins}
 }
 const d=dimensions(c,a,w,h),sx=d.w*key.scale*near*rig.enlarge/wh,sy=d.h*key.scale*near*rig.enlarge/wh
 const yaw=p.yaw*rad,pitch=p.pitch*rad
 const ay=Math.cos(yaw),by=Math.sin(yaw),ax=Math.cos(pitch),bx=Math.sin(pitch)
 const rz=key.rotation*rad,rot=k.rotation*rad
 const cb=Math.cos(rz),sb=Math.sin(rz),cr=Math.cos(rot),sr=Math.sin(rot)
 const src=pins||flat()
 const xy:number[]=[],xs:number[]=[],ys:number[]=[]
 for(let i=0;i<8;i+=2){
   const ox=(src[i]-.5)*sx,oy=(src[i+1]-.5)*sy
   const u=x+ox*cb-oy*sb,v=y+ox*sb+oy*cb,z=(near-p.z)*dist
   const tx=ay*u-by*z,tz=by*u+ay*z
   const ty=ax*v+bx*tz,depth=-bx*v+ax*tz
   assert(depth>.11,'镜头距离图层过近。请减小推进量、倾角或近景大小。')
   const factor=dist*p.lens*wh/depth
   const X=(tx*co+ty*sn)*factor,Y=(ty*co-tx*sn)*factor
   const localX=cr*X+sr*Y,localY=-sr*X+cr*Y
   xs.push(localX);ys.push(localY);xy.push(localX,localY)
 }
 const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys)
 const cx=(left+right)/2,cy=(top+bottom)/2
 k.x=.5+(cr*cx-sr*cy)/w;k.y=.5+(sr*cx+cr*cy)/h
 k.scale=Math.max((right-left)/d.w,(bottom-top)/d.h)
 const q=xy.map((v,i)=>clamp(round(.5+(i%2?(v-cy)/d.h:(v-cx)/d.w)/k.scale),0,1))
 return {k,q}
}
export function lensView(c:Clip,frame:Frame){
 return {...c,blur:Math.min(50,c.blur+(c.rig&&!c.rig.off?c.rig.soft:0)),pins:frame.q?[{f:0,q:frame.q}]:undefined}
}
/** Approximate perspective only where the reprojection error across the interval stays below a fraction of a pixel. */
export function bakeRig(s:Sequence,c:Clip,a:Asset,lo=0,hi=c.len,accuracy=.35):Clip{
 const r=c.rig
 if((!r||r.off)&&!running(c))return {...c,rig:undefined,bindings:undefined}
 const bounded=(f:number)=>clamp(Math.round(f),lo,hi-1)
 const mandatory=markers(c,lo,hi)
 for(const k of [...c.keys,...c.pins||[]]){
    mandatory.add(bounded(k.f))
    mandatory.add(bounded(k.f-1))
 }
 if(r&&!r.off)for(const k of r.path.poses){
   const f=(k.f-r.offset)/r.rate
   mandatory.add(bounded(Math.floor(f)));mandatory.add(bounded(Math.ceil(f)))
   mandatory.add(bounded(Math.ceil(f)-1))
 }
 const cache=new Map<number,Frame>()
 const d=dimensions(c,a,s.w,s.h),quad=flat()
 const sample=(f:number)=>{
    let v=cache.get(f)
    if(!v){
       v=rigFrame(s,c,a,f)
       assert(v.k.scale>.002&&Math.max(d.w,d.h)*v.k.scale<=16384&&Math.abs(v.k.x)<60&&Math.abs(v.k.y)<60,'镜头投影过大。请减小图层、倾角、镜头倍率或推进量。')
       cache.set(f,v)
    }
    return v
 }
 const error=(l:Frame,h:Frame,m:Frame,t:number)=>{
    const diff=(a:number,b:number,c:number)=>Math.abs(a+(b-a)*t-c)
    const x=diff(l.k.x,h.k.x,m.k.x)*s.w,y=diff(l.k.y,h.k.y,m.k.y)*s.h
    const maxDim=Math.max(d.w,d.h)
    const turn=diff(l.k.rotation,h.k.rotation,m.k.rotation)*rad*maxDim*m.k.scale
    const z=diff(l.k.scale,h.k.scale,m.k.scale)*maxDim
    const alpha=diff(l.k.opacity,h.k.opacity,m.k.opacity)*256
    const sound=diff(l.k.db,h.k.db,m.k.db)*40
    const q=Math.max(...(m.q||quad).map((v,i)=>diff((l.q||quad)[i],(h.q||quad)[i],v)))*maxDim*m.k.scale
    return Math.max(x,y,turn*.6,z*.6,alpha,q,sound)
 }
 const seeds=[...mandatory].sort((a,b)=>a-b)
 const stack=seeds.slice(1).map((x,i)=>[seeds[i],x])
 while(stack.length){
   const [l,h]=stack.pop()!
   if(h<=l+1)continue
   const a=sample(l),b=sample(h)
   for(const at of [.5,.25,.75]){
     const mid=Math.round(l+(h-l)*at)
     if(mid<=l||mid>=h)continue
     if(error(a,b,sample(mid),(mid-l)/(h-l))>accuracy){
       const split=(h+l)>>>1
       mandatory.add(split);stack.push([l,split],[split,h])
       if(mandatory.size>16000)throw Error('镜头动画密度过高，请分段渲染。')
       break
     }
   }
 }
 const data=[...mandatory].sort((a,b)=>a-b).map(sample)
 const keys=data.map(({k})=>({...k,ease:undefined,arcs:undefined,anchors:undefined}))
 const pins:Pin[]|undefined=data.some(z=>z.q)?data.map(x=>({f:x.k.f,q:x.q||flat()})):undefined
 const first=keys[0]
 return {...c,rig:undefined,bindings:undefined,keys,pins,x:first.x,y:first.y,db:first.db,scale:first.scale,rotation:first.rotation,opacity:first.opacity,blur:Math.min(50,c.blur+(r&&!r.off?r.soft:0))}
}
export function bakeSequence(p:Project,s:Sequence,lo:number,hi:number){
 if(!s.tracks.some(t=>t.type==='video'&&t.clips.some(c=>c.rig||running(c))))return s
 const lookup=new Map(p.media.map(a=>[a.id,a]))
 return {...s,tracks:s.tracks.map(t=>t.type==='video'?{...t,clips:t.clips.map(c=>{
    const a=lookup.get(c.asset||'')
    if(!c.rig&&!running(c)||!a||end(c)<=lo||c.start>=hi)return c
    // Use the same tessellation and pre-scale for a single checked frame and a whole export.
    return bakeRig(s,c,a)
 })}:t)}
}

export function rigEligible(t:Sequence['tracks'][0],c:Clip){
 return t.type==='video'&&!t.locked&&!t.hidden&&!!c.asset&&!c.hidden&&!c.locked&&!c.adjustment&&!c.repair
}
export function rigLayers(s:Sequence,anchor:Clip,at:number,selected:string[]){
 const link=anchor.rig?.path.link
 const focus=new Set(selected)
 const options=s.tracks.flatMap(t=>t.clips.filter(c=>rigEligible(t,c)&&(
   c===anchor||focus.has(c.id)||link&&c.rig?.path.link===link||at>=c.start&&at<end(c)
 )).map(c=>({t,c})))
 return options
}
/** A geometric coverage check, independent of transparency within the source image. */
export function margins(s:Sequence,c:Clip,a:Asset,r:LayerRig){
 const d=dimensions(c,a,s.w,s.h)
 const check=(f:number)=>{
    let frame:Frame
    try{frame=rigFrame(s,c,a,f,r)}catch{return false}
    const {k}=frame,q=frame.q||flat(),cr=Math.cos(k.rotation*rad),sr=Math.sin(k.rotation*rad)
    for(const [X,Y] of [[0,0],[1,0],[1,1],[0,1]]){
      const x=(X-k.x)*s.w,y=(Y-k.y)*s.h
      const u=.5+(x*cr+y*sr)/(d.w*k.scale),v=.5+(y*cr-x*sr)/(d.h*k.scale)
      for(let i=0;i<8;i+=2){
         const j=(i+2)%8
         if((q[j]-q[i])*(v-q[i+1])-(q[j+1]-q[i+1])*(u-q[i])<-.0001)return false
      }
    }
    return true
 }
 const points=new Set([0,c.len-1,...r.path.poses.map(k=>clamp(Math.round((k.f-r.offset)/r.rate),0,c.len-1)),...c.keys.map(k=>k.f)])
 const step=Math.ceil(c.len/96)
 for(let f=0;f<c.len;f+=step)points.add(f)
 return [...points].every(check)
}
export function fillAmount(s:Sequence,c:Clip,a:Asset,rig:LayerRig){
 const fits=(enlarge:number)=>margins(s,c,a,{...rig,enlarge,off:false})
 let lo=1,hi=1.1
 if(fits(lo))return lo
 for(;!fits(hi);){
   if(hi>=4)return
   lo=hi;hi=Math.min(4,hi*1.2)
 }
 for(let i=0;i<9;i++){
   const x=(hi+lo)/2
   if(fits(x))hi=x
   else lo=x
 }
 return Math.min(4,Math.ceil(hi*100+.5)/100)
}
export function asKeyframes(s:Sequence,c:Clip,a:Asset){
 const layer=bakeRig(s,c,a)
 const {keys,pins,scale,x,y,opacity,rotation,blur}=layer
 assert(keys.length<=1000&&(!pins||validPins(pins,c.len)),'镜头细节过多，请先分割片段，或保留分层镜头参数。')
 assert(keys.every(k=>k.x>=-3&&k.x<=4&&k.y>=-3&&k.y<=4&&k.scale>=.02&&k.scale<=12),'镜头投影超出普通关键帧范围，请保留分层镜头。')
 return {keys,pins,scale,x,y,opacity,rotation,blur,rig:undefined,bindings:undefined}
}

/** Solve a screen-space drag in local layer coordinates by inverting the active camera's 2x2 Jacobian. */
export function moveInView(s:Pick<Sequence,'w'|'h'>,c:Clip,a:Asset,f:number,x:number,y:number){
 const pos=atKey(c,f),base={...c,...pos,keys:[]}
 if(!c.rig||c.rig.off)return localXY(s,c,f,x,y)
 const sample=(u:number,v:number)=>rigFrame(s,{...base,x:u,y:v},a,f).k
 let u=pos.x,v=pos.y
 try{
    for(let step=0;step<5;step++){
      const k=sample(u,v),dx=x-k.x,dy=y-k.y
      if(Math.abs(dx)+Math.abs(dy)<1e-6)break
      const h=.0001,U=sample(u+h,v),V=sample(u,v+h)
      const A=(U.x-k.x)/h,B=(V.x-k.x)/h,C=(U.y-k.y)/h,D=(V.y-k.y)/h
      const det=A*D-B*C
      if(Math.abs(det)<1e-6)break
      const nextX=clamp(u+(dx*D-dy*B)/det,-3,4),nextY=clamp(v+(dy*A-dx*C)/det,-3,4)
      sample(nextX,nextY);u=nextX;v=nextY
    }
 }catch{}
 return {x:u,y:v}
}
