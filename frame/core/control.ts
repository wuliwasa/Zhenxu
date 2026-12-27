
import {type Key,type Clip,type Ease,type Sequence,type Track,atKey,clamp,uid,easing,assert,end} from './model'
/**
 * Controller layers are self-contained transform hierarchies. A common id links
 * the editable definitions within one sequence. Each instance retains its own
 * time mapping, so trimming or duplicating footage never leaves dangling ids.
 * Matrix order is local, inner to outer controllers, camera, then transition.
 */
import {type Program,signals,validProgram,evaluate} from './modulate'
export type Pose={f:number;x:number;y:number;rotation:number;scale:number;opacity:number;ease?:Ease}
export type Oscillation={mode:'noise'|'pulse'|'orbit'|'bounce'|'pendulum';period:number;phase:number;seed:number;decay:number;x:number;y:number;rotation:number;scale:number;opacity:number}
export type Control={program?:Program;id:string;name:string;off?:boolean;px:number;py:number;len:number;poses:Pose[];motion?:Oscillation;repeat?:'cycle'|'ping';curved?:boolean}
export type Binding={control:Control;offset:number;rate:number}
export const channels=['x','y','scale','rotation','opacity'] as const
export const center=(f=0):Pose=>({f,x:0,y:0,scale:1,rotation:0,opacity:1,ease:[0,1]})
export const idle=(len:number,name='控制层 01',px=.5,py=.5):Control=>({id:uid(),name,px,py,len:Math.max(1,len),poses:[center()]})
export const allowed=(c:Clip,t:Track)=>!t.locked&&!c.locked&&!c.adjustment&&c.type!=='audio'
export const allControls=(s:Sequence)=>new Map(s.tracks.flatMap(t=>t.clips.flatMap(c=>c.bindings?.map(b=>[b.control.id,b.control] as const)||[])))
export const join=(c:Clip,control:Control,f0:number,rate=1):Binding=>({control,offset:(c.start-f0)*rate,rate})
export const linked=(c:Clip,id:string)=>c.bindings?.find(b=>b.control.id===id)
export const fromLayer=(bind:Binding,c:Clip)=>c.start-bind.offset/bind.rate
export const atTime=(b:Binding,f:number)=>b.offset+f*b.rate
export const running=(c:Clip)=>!!c.bindings?.some(b=>!b.control.off)
export const moving=(c:Clip)=>!!c.bindings?.some(b=>!b.control.off&&(b.control.poses.length>1||b.control.motion||signals(b.control.program)))
export function validBindings(rows:Binding[]){
 const inRange=(v:number,a:number,b:number)=>Number.isFinite(v)&&v>=a&&v<=b
 const int=(v:number,a=0,b=1e8)=>Number.isSafeInteger(v)&&inRange(v,a,b)
 const seen=new Set<string>()
 return Array.isArray(rows)&&rows.length<=12&&rows.every(b=>{
   if(!b||!inRange(b.offset,-1e10,1e10)||!inRange(b.rate,.000001,1e6))return false
   const q=b.control
   if(!q||!q.id||typeof q.id!=='string'||!/^[-_A-Za-z0-9]{1,96}$/.test(q.id)||seen.has(q.id))return false
   seen.add(q.id)
   if(q.program!=null&&!validProgram(q.program))return false
   if(typeof q.name!=='string'||!q.name.trim()||q.name.length>80||!int(q.len,1)||!inRange(q.px,-2,3)||!inRange(q.py,-2,3)||(q.off!=null&&typeof q.off!=='boolean')||(q.curved!=null&&typeof q.curved!=='boolean')||(q.repeat!=null&&!['cycle','ping'].includes(q.repeat)))return false
   if(!Array.isArray(q.poses)||!q.poses.length||q.poses.length>1000||!q.poses.every((p,i)=>{
      if(!(p&&int(p.f,0,q.len-1)&&(!i||p.f>q.poses[i-1].f)&&inRange(p.x,-3,3)&&inRange(p.y,-3,3)&&inRange(p.scale,.01,12)&&inRange(p.rotation,-3600,3600)&&inRange(p.opacity,0,1)))return false
      return p.ease==null||p.ease==='hold'||Array.isArray(p.ease)&&p.ease.length===2&&p.ease.every(v=>inRange(v,0,1))
   }))return false
   const m=q.motion
   return !m||['noise','pulse','orbit','bounce','pendulum'].includes(m.mode)&&inRange(m.period,1,1e7)&&inRange(m.phase,-360,360)&&inRange(m.decay,0,30)&&int(m.seed,0,999999)&&inRange(m.x,-1,1)&&inRange(m.y,-1,1)&&inRange(m.rotation,-720,720)&&inRange(m.scale,-.95,.95)&&inRange(m.opacity,-1,1)
 })
}
export function fitTime(path:Control,f:number){
 const n=path.len-1
 if(!path.repeat||!n||f<0)return clamp(f,0,n)
 if(path.repeat==='cycle')return f%path.len
 return n-Math.abs(f%(n*2)-n)
}
function sample(idx:number,seed:number){
 let n=(idx|0)^Math.imul(seed+1,0x9e3779b1)
 n=Math.imul(n^(n>>>16),0x45d9f3b)
 n=Math.imul(n^(n>>>16),0x45d9f3b)
 return ((n^(n>>>16))>>>0)/2147483648-1
}
function jitter(t:number,seed:number){
 const n=Math.floor(t),f=t-n
 const a=sample(n,seed),b=sample(n+1,seed)
 return a+(b-a)*f*f*(3-2*f)
}
export function position(control:Control,frame:number,mod=true):Pose{
 const f=fitTime(control,frame)
 const poses=control.poses
 let lo=0,hi=poses.length
 while(lo<hi){const i=(lo+hi)>>>1;if(poses[i].f>f)hi=i;else lo=i+1}
 const a=poses[Math.max(0,lo-1)],b=poses[lo]
 const p={...a,f}
 if(b&&a.f<f){
   const t=easing(a.ease,(f-a.f)/(b.f-a.f))
   for(const key of channels)p[key]+=t*(b[key]-a[key])
   if(control.curved&&poses.length>=3){
     const l=poses[Math.max(0,lo-2)],r=poses[Math.min(poses.length-1,lo+1)]
     for(const k of ['x','y'] as const){
       const u=(b[k]-l[k])*(b.f-a.f)/(b.f-l.f)
       const v=(r[k]-a[k])*(b.f-a.f)/(r.f-a.f)
       p[k]=a[k]+t*(u+t*(3*(b[k]-a[k])-2*u-v+t*(2*(a[k]-b[k])+u+v)))
     }
   }
 }
 const m=control.motion
 if(!mod)return p
 if(!m)return control.program?evaluate(control.program,p,control.len):p
 const t=f/m.period+m.phase/360,phase=t*Math.PI*2,decay=Math.exp(-m.decay*f/Math.max(1,control.len-1))
 const wave=m.mode==='bounce'?Math.abs(Math.sin(phase*.5)):m.mode==='pendulum'?Math.cos(phase):Math.sin(phase)
 const amp=(i:number)=>decay*(m.mode==='noise'?jitter(t,m.seed+17*i):m.mode==='orbit'&&i===1?Math.cos(phase):wave)
 p.x+=m.x*amp(1);p.y+=m.y*amp(2);p.rotation+=m.rotation*amp(3)
 p.scale*=1+m.scale*amp(4)
 p.opacity=clamp(p.opacity+m.opacity*amp(5),0,1)
 return control.program?evaluate(control.program,p,control.len):p
}
export function projectPose(s:Pick<Sequence,'w'|'h'>,k:Key,p:Pose,q:Control):Key{
 const dx=(k.x-q.px)*s.w,dy=(k.y-q.py)*s.h
 const theta=p.rotation*Math.PI/180,cs=Math.cos(theta)*p.scale,sn=Math.sin(theta)*p.scale
 return {...k,x:q.px+p.x+(cs*dx-sn*dy)/s.w,y:q.py+p.y+(sn*dx+cs*dy)/s.h,scale:k.scale*p.scale,rotation:k.rotation+p.rotation,opacity:k.opacity*p.opacity}
}
export function controlledKey(s:Pick<Sequence,'w'|'h'>,c:Clip,f:number,key=atKey(c,f)){
 if(!c.bindings)return key
 for(const b of c.bindings){
   const q=b.control
   if(!q.off)key=projectPose(s,key,position(q,atTime(b,f)),q)
 }
 return key
}
export function localXY(s:Pick<Sequence,'w'|'h'>,c:Clip,f:number,x:number,y:number){
 if(c.bindings)for(let i=c.bindings.length-1;i>=0;i--){
    const b=c.bindings[i],q=b.control
    if(q.off)continue
    const p=position(q,atTime(b,f))
    const dx=(x-q.px-p.x)*s.w,dy=(y-q.py-p.y)*s.h
    const theta=p.rotation*Math.PI/180,co=Math.cos(theta)/p.scale,sn=Math.sin(theta)/p.scale
    x=q.px+(co*dx+sn*dy)/s.w;y=q.py+(co*dy-sn*dx)/s.h
 }
 return {x:clamp(x,-3,4),y:clamp(y,-3,4)}
}
export function markers(c:Clip,lo=0,hi=c.len){
 const points=new Set<number>([lo,hi-1])
 const add=(f:number)=>{
   const at=Math.floor(f)
   for(const x of [at-1,at,Math.ceil(f)])if(x>=lo&&x<hi)points.add(x)
 }
 for(const b of c.bindings||[]){
    const q=b.control
    if(q.off)continue
    const addLocal=(v:number)=>add((v-b.offset)/b.rate)
    const cycle=q.repeat==='cycle'?q.len:Math.max(1,q.len-1)
    const last=atTime(b,hi)
    const first=Math.max(0,Math.floor(atTime(b,lo)/cycle))
    let steps=0
    for(let i=q.repeat?first:0;!i||q.repeat&&i*cycle<=last;i++){
       if(i&&(!q.repeat||q.len===1))break
       const flip=q.repeat==='ping'&&i%2
       addLocal(i*cycle);addLocal(i*cycle+q.len-1)
       for(const p of q.poses){
         addLocal(i*cycle+(flip?q.len-1-p.f:p.f))
         if(++steps>80000)throw Error('控制层循环过密，请缩短范围或先制作复合片段。')
       }
    }
    if(q.motion||signals(q.program)){
      const step=signals(q.program)?1:Math.max(1,Math.floor(q.motion!.period/(4*b.rate)))
      const a=Math.max(lo,Math.floor(-b.offset/b.rate))
      const z=q.repeat?hi:Math.min(hi,Math.ceil((q.len-b.offset)/b.rate))
      for(let i=a;i<z;i+=step){
        points.add(i)
        assert(points.size<=16000,'控制层动画超过当前计算范围，请分段处理。')
      }
    }
 }
 return points
}
export function keyControl(q:Control,point:Pose){
 return {...q,poses:[...q.poses.filter(p=>p.f!==point.f),point].sort((a,b)=>a.f-b.f)}
}
export const modNames={noise:'随机摆动',pulse:'呼吸',orbit:'环绕',bounce:'弹跳',pendulum:'钟摆'}
export function newMod(mode:Oscillation['mode'],fps:number):Oscillation{
 const settings={
   noise:{x:.018,y:.015,rotation:2,period:fps*.26},pulse:{scale:.055,period:fps*1.65},orbit:{x:.085,y:.12,period:fps*2.2},
   bounce:{y:-.095,period:fps*.68},pendulum:{rotation:12,period:fps*1.75}
 }[mode]
 return {mode,seed:4213,phase:0,rotation:0,decay:0,x:0,y:0,scale:0,opacity:0,...settings,period:Math.max(2,Math.round(settings.period))}
}
export const presets=['静止','组合推近','由下入画','折返滑动','翻旋入场','逐渐远离','环形路径','摆动回稳']
export function motionPreset(q:Control,index:number,fps:number){
 const z=q.len-1
 if(!z)return {...q,poses:[center()]}
 const f=(v:number)=>Math.round(z*v)
 const intro=Math.min(z,Math.max(1,Math.round(.6*fps)))
 const rows:Partial<Pose>[][]=[
    [{}],[{},{f:z,scale:1.21}],[{y:.22,opacity:0},{f:intro}],
    [{x:-.22},{f:f(.5),x:.22},{f:z,x:-.22}],[{rotation:-55,scale:.3,opacity:0},{f:Math.round(intro*.75),rotation:6,scale:1.08},{f:intro}],
    [{scale:1.25},{f:z,scale:.86,opacity:.4}],
    [{x:.18},{f:f(.25),y:.21},{f:f(.5),x:-.18},{f:f(.75),y:-.21},{f:z,x:.18}],
    [{rotation:-17},{f:f(.23),rotation:9},{f:f(.48),rotation:-5},{f:f(.72),rotation:2},{f:z}]
 ]
 const poses=Array.from(new Map((rows[index]||rows[0]).map(v=>[v.f||0,{...center(),...v,...(index===6?{ease:undefined}:{})}])).values())
 return {...q,curved:index===6,poses}
}
export function fromKeyPath(c:Clip,name:string):Control{
 const f=atKey(c,0)
 assert(c.keys.length>=2,'图层还没有可提取的运动关键帧。')
 const q=idle(c.len,name,f.x,f.y)
 const poses=[...new Set([0,...c.keys.map(x=>x.f)])].map(t=>{
    const k=atKey(c,t)
    return {f:t,x:k.x-f.x,y:k.y-f.y,rotation:k.rotation-f.rotation,scale:k.scale/f.scale,opacity:1,ease:k.ease}
 })
 return {...q,poses}
}
export function growControl(q:Control,len:number){
 assert(len>=1,'控制层至少一帧')
 const factor=(len-1)/Math.max(1,q.len-1)
 const poses=new Map(q.poses.map(v=>{const f=Math.round(v.f*factor);return [f,{...v,f}] as const}))
 return {...q,len,poses:[...poses.values()]}
}
