import {type Asset,type Clip,clamp} from './model'
// Integrated image motion: centre offsets as fractions of frame width/height,
// radians, log scale, inlier score and cut flag.
export type MotionSample=[number,number,number,number,number,number]
export type CameraTrack={background?:boolean;hash:string;first:number;rate:number;aspect:number;rows:MotionSample[]}
export type Smoothing={mode:'natural'|'fixed'|'xy';amount:number;radius:number;zoom:number;off?:boolean}
export type Steady=Smoothing&{path:CameraTrack}
export const steadyRequest=/防抖|稳像|稳定画面|画面稳定|稳定(?:一下|这段|这个|选中|手持|拍摄的|晃动的|的|拍摄)*(?:画面|镜头|视频)|去(?:掉|除)?(?:手持|镜头|画面)?抖动/
export const steadyDefault:Smoothing={mode:'natural',amount:.9,radius:.48,zoom:1.17}
export const steadyModes={natural:'保留运镜',fixed:'固定机位',xy:'仅平移'}
export type Affine=[number,number,number,number,number,number]
export const unity:Affine=[1,0,0,0,1,0]
export const maxTrackFrames=54000
const between=(v:number,a:number,b:number)=>Number.isFinite(v)&&v>=a&&v<=b
export function validTrack(p:CameraTrack,hash?:string,earliest=0){
 return !!p&&(p.background==null||typeof p.background==='boolean')&&(!hash||p.hash===hash)&&typeof p.hash==='string'&&/^[a-f0-9]{12,64}$/.test(p.hash)&&between(p.first,earliest,864000)&&between(p.rate,.1,500)&&between(p.aspect,.02,50)&&Array.isArray(p.rows)&&p.rows.length>=2&&p.rows.length<=maxTrackFrames&&p.rows.every(r=>Array.isArray(r)&&r.length===6&&r.every(x=>between(x,-1000,1000))&&between(r[4],0,1)&&(r[5]===0||r[5]===1))
}
export function validSteady(f:Steady,a?:Asset){
 return !!a&&a.kind==='video'&&!!f&&Object.hasOwn(steadyModes,f.mode)&&between(f.amount,0,1)&&between(f.radius,.05,3)&&between(f.zoom,1,2)&&(f.off==null||typeof f.off==='boolean')&&validTrack(f.path,a.sample,-(a.portrait?.first||0)-1e-6)
}
export function activeStabilizer(c:Clip){return !!c.steady&&!c.steady.off&&c.steady.amount>0}
export function covers(f:Steady,c:Clip,fps:number){
 const z=f.path
 return (c.offset-z.first)*z.rate>=-.51&&(c.offset+(c.freeze?0:(c.len-1)*c.speed/fps)-z.first)*z.rate<=z.rows.length-.49
}
function mean(src:Float64Array,span:number){
 // Three linear-time box filters approximate a Gaussian. Reflection with
 // linear extrapolation preserves intentional motion all the way to a cut.
 const radius=Math.max(0,Math.min(src.length-1,Math.round(span)))
 if(!radius)return src
 let a=src,b:Float64Array=new Float64Array(src.length)
 const n=a.length
 const sample=(i:number)=>i<0?2*a[0]-a[-i]:i>=n?2*a[n-1]-a[2*n-2-i]:a[i]
 for(let pass=0;pass<3;pass++){
    let sum=0
    for(let j=-radius;j<=radius;j++)sum+=sample(j)
    for(let i=0;i<n;i++){
      b[i]=sum/(radius*2+1)
      if(i<n-1)sum+=sample(i+radius+1)-sample(i-radius)
    }
    if(!pass){a=b;b=new Float64Array(n)}
    else {const temp=a;a=b;b=temp}
 }
 return a
}
function project(m:Affine,x:number,y:number){
 return [m[0]*x+m[1]*y+m[2],m[3]*x+m[4]*y+m[5]]
}
const mix=(a:Affine,b:Affine,t:number):Affine=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t,a[3]+(b[3]-a[3])*t,a[4]+(b[4]-a[4])*t,a[5]+(b[5]-a[5])*t]
function needed(a:Affine){
 const x=Math.max(.000001,1-2*Math.abs(a[2])),y=Math.max(.000001,1-2*Math.abs(a[5]))
 return Math.max(1,(Math.abs(a[0])+Math.abs(a[1]))/x,(Math.abs(a[3])+Math.abs(a[4]))/y)
}
function build(z:Steady){
 const {path:p,mode,amount,radius}=z,ar=p.aspect,n=p.rows.length
 const maps:Affine[]=[],weaks:number[]=[],breaks:number[]=[]
 const response=new Float32Array(n)
 let reduced=0,peak=1
 for(let lo=0;lo<n;){
   let hi=lo+1
   while(hi<n&&!p.rows[hi][5])hi++
   if(lo>0)breaks.push(lo)
   const q=p.rows.slice(lo,hi)
   const sm=[0,1,2,3].map(k=>{
     const data=Float64Array.from(q,v=>v[k])
     if(mode==='fixed'){
       let total=0
       for(const x of data)total+=x
       return data.fill(total/data.length)
     }
     return mean(data,radius*.535*p.rate)
   })
   const cap=z.zoom
   let zoom=1
   const weight=new Float64Array(q.length)
   for(let i=0;i<q.length;i++){
     const [x,y,r,l,quality]=q[i]
     if(i&&quality<.25)weaks.push(lo+i)
     const theta=mode==='xy'?0:clamp(r-sm[2][i],-.6,.6)
     const a=mode==='xy'?1:Math.exp(clamp(l-sm[3][i],-.25,.25)),u=Math.cos(theta)*a,v=Math.sin(theta)*a
     const tx=x-u*sm[0][i]+v/ar*sm[1][i],ty=y-v*ar*sm[0][i]-u*sm[1][i]
     const raw:Affine=[u,-v/ar,tx,v*ar,u,ty]
     let strength=amount
     const full=needed(mix(unity,raw,amount))
     if(full>cap){
       let min=0,max=amount
       for(let t=0;t<14;t++){
         const k=(min+max)/2
         if(needed(mix(unity,raw,k))>cap)max=k;else min=k
       }
       strength=min;reduced++
     }
     maps.push(raw);weight[i]=strength
     zoom=Math.max(zoom,Math.min(full,cap))
   }
   // Ramp limiting in over neighboring frames instead of pulsing on peaks.
   const step=.2*Math.min(1,25/p.rate)
   for(let i=1;i<q.length;i++)weight[i]=Math.min(weight[i],weight[i-1]+step)
   for(let i=q.length-2;i>=0;i--)weight[i]=Math.min(weight[i],weight[i+1]+step)
   if(zoom>1.00001)zoom=Math.min(cap,zoom*1.0015)
   peak=Math.max(peak,zoom)
   for(let i=0;i<q.length;i++){
     const m=mix(unity,maps[lo+i],weight[i])
     response[lo+i]=weight[i]
     m[0]/=zoom;m[1]/=zoom;m[3]/=zoom;m[4]/=zoom
     maps[lo+i]=m
   }
   lo=hi
 }
 return {maps,peak,reduced,breaks,weaks,response}
}
const cache=new WeakMap<CameraTrack,Map<string,ReturnType<typeof build>>>()
export function motionMap(z:Steady){
 let saved=cache.get(z.path)
 if(!saved){saved=new Map();cache.set(z.path,saved)}
 const key=[z.amount,z.radius,z.zoom,z.mode].join('|')
 let m=saved.get(key)
 if(!m){
   m=build(z)
   if(saved.size>2)saved.delete(saved.keys().next().value!)
   saved.set(key,m)
 }
 return m
}
export function frameIndex(c:Clip,f:number,fps:number){
 const p=c.steady!.path
 return clamp((c.offset+(c.freeze?0:f*c.speed/fps)-p.first)*p.rate,0,p.rows.length-1)
}
export function imageMatrix(c:Clip,f:number,fps:number):Affine{
 if(!activeStabilizer(c))return unity
 const z=c.steady!,idx=frameIndex(c,f,fps)
 const {maps}=motionMap(z)
 const i=Math.floor(idx)
 if(idx===i||i>=maps.length-1||z.path.rows[i+1][5])return maps[i]
 return mix(maps[i],maps[i+1],idx-i)
}
export function uncenter(m:Affine):Affine{
 return [m[0],m[1],m[2]+.5-.5*(m[0]+m[1]),m[3],m[4],m[5]+.5-.5*(m[3]+m[4])]
}
export function corners(m:Affine){
 const v=uncenter(m)
 return [...project(v,0,0),...project(v,1,0),...project(v,0,1),...project(v,1,1)]
}
export function sampler(m:Affine){
 const [a,b,c,d,e,f]=uncenter(m)
 return [a,d,0,b,e,0,c,f,1]
}
