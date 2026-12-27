/** Deterministic particle histories sampled at arbitrary fractional frames.
 * Coordinates use the same 1080-high right-handed space as the world editor. */
import {assert,clamp} from './model'
import type {Thing,World} from './world'
export const elements3d={dust:'柔光点',glint:'星芒',rain:'光线',crystal:'晶体',shard:'碎片',paper:'彩纸',petal:'花瓣'}
export const zones3d={spot:'一点',box:'长方体',shell:'球面',ring:'圆环',surface:'物体表面'}
export const motion3d={stream:'循环发射',burst:'单次迸发',gather:'汇聚成形',scatter:'解体飘散'}
export const forceSpace={local:'随节点运动',free:'脱离发射器'}
export const travel3d={random:'随机',left:'从左到右',right:'从右到左',up:'从下到上',out:'从中心向外'}
export interface Field3D{
 shape:keyof typeof elements3d;zone:keyof typeof zones3d;mode:keyof typeof motion3d
 order:keyof typeof travel3d;space:keyof typeof forceSpace;source?:string;front:boolean;reveal:boolean
 count:number;seed:number;life:number;stagger:number;offset:number;prefill:boolean
 speed:number;spread:number;radial:number;variance:number;lift:number;wind:number;windZ:number;drag:number
 turbulence:number;frequency:number;swirl:number;spin:number;bounce:boolean;spring:number
 size:number;end:number;diversity:number;stretch:number;glow:number;twinkle:number
 start:string;middle:string;finish:string
}
export type FieldKey={ [K in keyof Field3D]:Field3D[K] extends number?K:never }[keyof Field3D]&string
export const fieldLimits:Record<FieldKey,[number,number]>={
 count:[1,20000],seed:[0,99999999],life:[.05,120],stagger:[0,1],offset:[-60,120],
 speed:[0,16000],spread:[0,180],radial:[0,1],variance:[0,1],lift:[-30000,30000],wind:[-30000,30000],windZ:[-30000,30000],drag:[0,24],
 turbulence:[0,2500],frequency:[0,36],swirl:[-1440,1440],spin:[-4000,4000],spring:[0,1],
 size:[.05,1000],end:[0,20],diversity:[0,1],stretch:[.05,120],glow:[0,8],twinkle:[0,1]
}
export function isSprite(shape:Field3D['shape']){return shape==='dust'||shape==='glint'||shape==='rain'}
export const isFormation=(r:Field3D)=>r.mode==='gather'||r.mode==='scatter'
export function emitter(p:Partial<Field3D>={}):Field3D{
 return {shape:'dust',zone:'box',mode:'stream',space:'local',order:'random',front:true,reveal:false,
  count:980,seed:173,life:6,stagger:.28,offset:0,prefill:true,speed:118,spread:36,radial:0,variance:.33,lift:12,wind:14,windZ:4,drag:.24,
  turbulence:43,frequency:1.45,swirl:0,spin:165,bounce:false,spring:.48,size:10,end:.48,diversity:.67,stretch:1,glow:.65,twinkle:.33,
  start:'#fff1b4',middle:'#ffc55e',finish:'#e86e31',...p}
}
export function supportsSource(q:Thing){return !q.plate&&!['model','empty','particles'].includes(q.kind)}
export function checkFields(w:World){
 let all=0,tri=0
 const controlled=new Set<string>()
 for(const q of w.nodes){
   if(q.kind!=='particles'){assert(!q.field,'普通节点不能携带粒子参数');continue}
   const f=q.field
   assert(f&&Object.hasOwn(zones3d,f.zone)&&Object.hasOwn(elements3d,f.shape)&&Object.hasOwn(motion3d,f.mode)&&Object.hasOwn(forceSpace,f.space)&&Object.hasOwn(travel3d,f.order),'请检查粒子的外观、区域与运动')
   for(const k of Object.keys(fieldLimits) as FieldKey[]){
      const [lo,hi]=fieldLimits[k],v=f[k]
      assert(Number.isFinite(v)&&v>=lo&&v<=hi,'三维粒子参数超出范围 · '+k)
   }
   assert(Number.isInteger(f.seed)&&Number.isInteger(f.count)&&[f.front,f.bounce,f.prefill,f.reveal].every(n=>typeof n==='boolean'),'检查粒子数量、种子或碰撞设置')
   assert([f.start,f.middle,f.finish].every(v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)),'检查粒子颜色')
   if(f.zone==='surface'){
     const t=w.nodes.find(v=>v.id===f.source)
     assert(t&&supportsSource(t),'请选择立体字或基本几何体作为发射表面')
   }
   if(f.reveal){
      const t=w.nodes.find(v=>v.id===f.source)
      assert(f.zone==='surface'&&isFormation(f)&&t,'仅表面的汇聚和解体能自动交接')
      assert(!controlled.has(t.id),'同一物体只能由一组粒子控制交接')
      controlled.add(t.id)
   }
   all+=f.count
   tri+=f.count*({dust:2,rain:2,glint:2,shard:8,crystal:20,petal:48,paper:6})[f.shape]
 }
 assert(all<=48000&&tri<=1000000,'单个场景可同时安排 48,000 粒，实体粒子的网格合计最多 100 万三角形')
}
export const fieldStyles=['浮光微尘','雨夜光丝','银杏飞金','春风花瓣','熔金火星','冰晶爆裂','琉璃轨道','星河汇聚','化作飞灰','萤火林间','庆典彩纸','星点下雪','悬浮碎石','极光星旋'] as const
export function fieldStyle(i:number){
 const build=(size:number[],pose:number[],f:Partial<Field3D>)=>({name:fieldStyles[i],w:size[0],h:size[1],d:size[2],x:pose[0],y:pose[1],z:pose[2],field:emitter(f)})
 const cold={start:'#f6fcff',middle:'#83d9ff',finish:'#6874ec'}
 const pink={start:'#fff9ef',middle:'#ffb5b8',finish:'#b23c51'}
 switch(i){
  case 1:return build([2520,250,1950],[24,910,-130],{...cold,shape:'rain',speed:0,lift:-7240,wind:-1560,windZ:80,drag:.32,variance:.38,life:.9,size:2.3,end:1.26,stretch:61,count:1520,twinkle:.08,turbulence:4,glow:.46})
  case 2:return build([1820,90,1270],[0,700,-20],{shape:'petal',speed:38,spread:155,lift:-250,wind:44,drag:.52,life:5.6,size:39,end:.89,stretch:1.2,count:364,twinkle:.12,turbulence:51,glow:.09,spin:183})
  case 3:return build([2180,80,1660],[300,750,0],{...pink,shape:'petal',speed:30,spread:124,lift:-220,wind:-96,drag:.51,life:5.6,size:26,stretch:1.3,end:1.23,count:510,turbulence:72,frequency:1.2,glow:.06,twinkle:.1,spin:194})
  case 4:return build([184,18,138],[0,-316,0],{shape:'rain',speed:1570,spread:51,variance:.53,life:1.9,size:3.2,end:.28,stretch:9,count:1350,twinkle:.18,lift:-1820,wind:70,turbulence:9,drag:.81,bounce:true,spring:.48,start:'#fffbea',middle:'#ffb321',finish:'#ee3711',glow:1.77})
  case 5:return build([180,180,180],[0,24,0],{...cold,zone:'shell',shape:'shard',speed:1250,spread:170,radial:.93,life:2.6,size:28,end:.27,stretch:1.74,count:680,lift:-530,drag:.69,turbulence:9,glow:.04,spin:610,bounce:true,spring:.55,mode:'burst',stagger:.055,prefill:false})
  case 6:return build([930,68,924],[0,0,-10],{...cold,zone:'ring',shape:'crystal',speed:43,spread:158,life:5.4,size:17,end:1.17,count:684,swirl:74,turbulence:44,lift:0,drag:.68,wind:0,glow:.13})
  case 7:case 8:return build([920,360,164],[0,0,0],{mode:i===7?'gather':'scatter',shape:i===7?'dust':'glint',zone:'surface',order:'left',speed:370,spread:113,lift:147,wind:i===7?-278:280,windZ:52,spin:52,drag:.23,variance:.74,life:2.4,count:9600,size:i===7?9:10,end:.4,stagger:.46,twinkle:.24,glow:.76,turbulence:87,frequency:1.77,swirl:9,start:'#ffedab',middle:'#f2b34d',finish:'#ee6a31'})
  case 9:return build([1860,890,1460],[0,-163,0],{shape:'glint',speed:72,spread:143,life:5.9,size:21,end:.78,count:470,twinkle:.72,wind:-13,turbulence:61,frequency:1.82,glow:1.11,start:'#fff2b2',middle:'#e2f87e',finish:'#71ea9e'})
  case 10:return build([120,220,195],[0,-285,0],{shape:'paper',speed:2050,spread:42,life:4.45,stagger:.13,size:24,end:1.17,stretch:1.65,count:1199,twinkle:.14,lift:-934,drag:1.15,wind:18,turbulence:43,spin:620,glow:.06,start:'#ef4258',middle:'#ffe05f',finish:'#49beed',mode:'burst',prefill:false})
  case 11:return build([2550,230,1910],[54,735,-130],{shape:'dust',speed:32,spread:162,lift:-179,wind:-28,windZ:4,drag:.57,life:6.7,size:9.4,end:.87,stretch:1.1,count:1760,twinkle:.13,turbulence:37,frequency:1.67,glow:.16,start:'#ffffff',middle:'#e7f7ff',finish:'#bcdbff'})
  case 12:return build([1630,860,1350],[0,-22,0],{shape:'shard',speed:108,spread:180,life:12,size:31,end:1.13,count:385,lift:1,drag:.76,wind:0,windZ:0,turbulence:38,spin:37,swirl:12,glow:.01,twinkle:0,start:'#bdc8ce',middle:'#9ca4ac',finish:'#545966'})
  case 13:return build([930,1090,930],[0,-130,0],{...cold,shape:'glint',zone:'ring',speed:186,spread:61,life:5.9,size:14,end:.81,count:3800,twinkle:.38,wind:0,windZ:0,turbulence:28,frequency:2.03,swirl:120,glow:.88})
  default:return build([1940,790,1580],[0,-404,-101],{})
 }
}

const tau=Math.PI*2,rad=Math.PI/180
export function dice(seed:number,index:number){
 let x=(seed+Math.imul(index,0x9e3779b1))|0
 return ()=>{
   x=(x+0x6d2b79f5)|0
   let b=Math.imul(x^x>>>15,x|1)
   b^=b+Math.imul(b^b>>>7,b|61)
   return ((b^b>>>14)>>>0)/4294967296
 }
}
export type Point3={x:number;y:number;z:number}
export type PointOnSurface=Point3&{nx:number;ny:number;nz:number;u:number;v:number}
export type SurfaceSampler=(next:()=>number)=>PointOnSurface
export type Grain=Point3&{vx:number;vy:number;vz:number;rx:number;ry:number;rz:number;spin:number;size:number;duration:number;phase:number;p:number;q:number;r:number;hue:number;intensity:number}
function unit(x:number){return Math.min(1,Math.max(0,x))}
function axis(x:number,y:number,z:number){
 const len=Math.hypot(x,y,z)
 return len>.000001?{x:x/len,y:y/len,z:z/len}:{x:0,y:1,z:0}
}
function zone(f:Field3D,node:Thing,rand:()=>number,sample?:SurfaceSampler):PointOnSurface{
 if(f.zone==='surface'&&sample)return sample(rand)
 const angle=rand()*tau,b=2*rand()-1,c=Math.sqrt(1-b*b)
 let x=0,y=0,z=0
 switch(f.zone){
   case 'box': x=2*rand()-1;y=2*rand()-1;z=2*rand()-1;break
   case 'shell': x=c*Math.sin(angle);y=b;z=c*Math.cos(angle);break
   case 'ring': x=Math.sin(angle);y=b;z=Math.cos(angle);break
 }
 const n=axis(x/node.w,y/node.h,z/node.d)
 return {x:node.w*x*.5,y:node.h*y*.5,z:node.d*z*.5,nx:n.x,ny:n.y,nz:n.z,u:x*.5+.5,v:y*.5+.5}
}
// Material, force and color changes are uniforms or evaluated at sample time.
// Only fields affecting initial conditions should invalidate the particle cache.
export function fieldLayout(f:Field3D){
 return [f.shape,f.count,f.seed,f.zone,f.source,f.front,f.speed,f.radial,f.spread,f.variance,f.size,f.diversity,f.spin,f.order,f.life,f.mode==='stream']
}
export function seedField(q:Thing,sample?:SurfaceSampler):Grain[]{
 const f=q.field!,cos=Math.cos(rad*f.spread),flow=f.mode==='stream'
 return Array.from({length:f.count},(_,i)=>{
   const next=dice(f.seed,i)
   const {x,y,z,nx,ny,nz,u,v}=zone(f,q,next,sample)
   const theta=tau*next(),a=1-(1-cos)*next(),b=Math.sqrt(1-a*a)
   const aim=axis(Math.sin(theta)*b*(1-f.radial)+f.radial*nx,a*(1-f.radial)+f.radial*ny,Math.cos(theta)*b*(1-f.radial)+f.radial*nz)
   const speed=f.speed*(1+f.variance*(2*next()-1))
   const size=f.size*(1+f.diversity*(2*next()-1))
   const phase=f.order==='left'?u:f.order==='right'?1-u:f.order==='up'?v:f.order==='out'?unit(1.5*Math.hypot(u-.5,v-.5)):next()
   return {x,y,z,vx:aim.x*speed,vy:aim.y*speed,vz:aim.z*speed,
     rx:next()*tau,ry:next()*tau,rz:next()*tau,spin:rad*f.spin*(.36+.64*next())*(next()>.5?1:-1),size,
     duration:f.life*(flow?.76+.36*next():1),phase:unit(phase),
     p:next()*tau,q:next()*tau,r:next()*tau,hue:next(),intensity:.55+.45*next()}
 })
}
export const smooth=(t:number)=>{t=unit(t);return t*t*(3-2*t)}
export function handoff(f:Field3D,t:number){
 const u=(t-f.offset)/f.life
 return f.mode==='scatter'?1-smooth(u/.115):f.mode==='gather'?smooth((u-.885)/.115):0
}
export type History3D={age:number;born:number;elapsed:number;fade:number;time:number}
export function ageAt(f:Field3D,g:Grain,t:number,a:History3D){
 t-=f.offset
 const d=g.duration
 if(f.mode==='stream'){
   const cycle=Math.floor(t/d-g.phase)
   if(!f.prefill&&cycle<0||t<0&&f.offset>0)return false
   a.born=(cycle+g.phase)*d+f.offset
   a.elapsed=t-(a.born-f.offset)
   a.age=unit(a.elapsed/d)
   a.fade=smooth(a.age*11)*smooth((1-a.age)*6.8)
 }else{
   const delay=d*g.phase*Math.min(.95,f.stagger)
   const phase=d*(1-Math.min(.95,f.stagger))
   a.born=f.offset+delay
   a.elapsed=f.mode==='gather'?phase-(t-delay):t-delay
   if(f.mode==='burst'&&a.elapsed<0||a.elapsed>=phase)return false
   a.elapsed=Math.max(0,a.elapsed)
   a.age=a.elapsed/phase
   a.fade=smooth((1-a.age)*4.6)*(f.mode==='burst'?smooth(a.age*40):1)
 }
 a.time=t
 return a.fade>.00001
}
/** Integrate a constant acceleration with linear drag in closed form.
 * x(t)=x0+v0*travel+a*gravity. expm1 handles small rates accurately. */
export const travel=(drag:number,t:number)=>drag<.00001?t:-Math.expm1(-drag*t)/drag
export const accel=(drag:number,t:number,dist=travel(drag,t))=>drag<.00001?t*t/2:(t-dist)/drag
export const velocity=(v:number,a:number,drag:number,t:number)=>drag<.00001?v+a*t:v*Math.exp(-drag*t)+a*travel(drag,t)
export function altitude(y:number,vy:number,floor:number,t:number,g:number,k:number,restitution:number){
 let p=Math.max(y,floor),speed=vy
 if(p===floor&&speed<0)speed=-speed*restitution
 for(let i=0;i<7;i++){
   const dist=travel(k,t)
   const endpoint=p+speed*dist+g*accel(k,t,dist)
   if(endpoint>=floor)return endpoint
   let lo=0,hi=t
   for(let j=0;j<19;j++){
     const mid=(lo+hi)*.5,v=travel(k,mid)
     if(p+speed*v+g*accel(k,mid,v)<floor)hi=mid
     else lo=mid
   }
   speed=-velocity(speed,g,k,hi)*restitution
   if(speed<.05)return floor
   p=floor;t-=hi
 }
 return floor
}
export type Start3D=Point3&{vx:number;vy:number;vz:number}
export type Trail=Start3D&{size:number;alpha:number;light:number;spin:number}
/** Caller supplies the frozen launch coordinates when the source moves.
 * Smooth curl vanishes at birth and has an analytic velocity for streaks. */
export function evaluateField(f:Field3D,g:Grain,a:History3D,launch:Start3D,floor:number,out:Trail){
 const t=a.elapsed,u=a.age,k=f.drag,v=travel(k,t),b=accel(k,t,v),w=f.frequency
 const size=Math.max(.0001,g.size*(1+(f.end-1)*u))
 const offset=f.turbulence*Math.min(1,t*2)
 const px=g.p+w*t,py=g.q+w*t*.81,pz=g.r+w*t*1.13
 const dx=Math.cos(px)+.32*Math.cos(py*1.8),dz=Math.sin(pz)+.4*Math.sin(px*1.7)
 const x=launch.x+launch.vx*v+f.wind*b+dx*offset
 const z=launch.z+launch.vz*v+f.windZ*b+dz*offset
 const vx=velocity(launch.vx,f.wind,k,t)+w*offset*(-Math.sin(px)-.46656*Math.sin(py*1.8))+(t<.5?2*f.turbulence*dx:0)
 const vz=velocity(launch.vz,f.windZ,k,t)+w*offset*(1.13*Math.cos(pz)+.68*Math.cos(px*1.7))+(t<.5?2*f.turbulence*dz:0)
 const spin=rad*f.swirl
 if(spin){
   const c=Math.cos(spin*t),s=Math.sin(spin*t)
   out.x=x*c+z*s;out.z=z*c-x*s
   out.vx=vx*c+vz*s+spin*out.z;out.vz=vz*c-vx*s-spin*out.x
 }else{out.x=x;out.z=z;out.vx=vx;out.vz=vz}
 const dy=Math.sin(py)*.62
 const straight=launch.y+launch.vy*v+f.lift*b
 const ground=floor+size*.43
 if(f.bounce){
   out.y=altitude(launch.y,launch.vy,ground,t,f.lift,k,f.spring)
   const next=altitude(launch.y,launch.vy,ground,t+.001,f.lift,k,f.spring)
   out.vy=(next-out.y)*1000
 }else{
   out.y=straight+dy*offset
   out.vy=velocity(launch.vy,f.lift,k,t)+.5022*w*offset*Math.cos(py)+(t<.5?2*f.turbulence*dy:0)
 }
 if(f.mode==='gather'){out.vx*=-1;out.vy*=-1;out.vz*=-1}
 out.size=size
 out.light=g.intensity*(1+f.twinkle*(.72*Math.cos(g.q+8.3*a.time)+.28*Math.sin(g.p+18.6*a.time)))
 out.alpha=a.fade;out.spin=g.spin*t
 return out
}
