
/** Right-handed stage. One design unit is one pixel on a 1080-high
 * canvas at z=0, 1800 units from a 40 mm lens (24 mm vertical gate). */
import {type Plate,validPlate} from './plates'
import {type Field3D,checkFields} from './field3d'
import {uid,assert,easing,clamp,type Ease} from './model'
export const solids={text:'立体字',model:'导入模型',particles:'三维粒子',brick:'圆角方块',sphere:'球体',tube:'圆柱',cone:'圆锥',torus:'圆环',knot:'环结',crystal:'多面体',plane:'平面',empty:'空节点'}
export type Kind3D=keyof typeof solids
export interface FontRequest{text:string;family:string;bold:boolean;italic:boolean}
export interface Contours{family:string;lines:number[][][]}
export interface Caption3D extends FontRequest{size:number;leading:number;bevel:number;align:'center'|'left'|'right';paths?:Contours}
export interface ModelRef{kind:'glb'|'obj';key:string;name:string;bytes:number;clip:number;rate:number;loop:boolean;offset:number;paint:boolean}
export type NodeKey={f:number;ease?:Ease;x:number;y:number;z:number;rx:number;ry:number;rz:number;scale:number;opacity:number}
export type CameraKey={f:number;ease?:Ease;x:number;y:number;z:number;yaw:number;pitch:number;roll:number;distance:number;lens:number;focus:number;iris:number}
export type LightKey={f:number;ease?:Ease;x:number;y:number;z:number;tx:number;ty:number;tz:number;intensity:number;angle:number}
export type WorldKey=NodeKey|CameraKey|LightKey
export interface Surface3D{front:string;edge:string;metal:number;rough:number;clear:number;glow:number;wire:boolean}
export interface Thing{
 id:string;kind:Kind3D;name:string;parent?:string;locked?:boolean;off?:boolean;first:number;last:number
 w:number;h:number;d:number;round:number;cast:boolean;receive:boolean;material:Surface3D
 field?:Field3D;plate?:Plate;text?:Caption3D;file?:ModelRef;keys:NodeKey[]
}
export const lightTypes={direction:'平行光',spot:'聚光灯',bulb:'点光源'}
export type Light3D={id:string;name:string;kind:keyof typeof lightTypes;color:string;off?:boolean;shadow:boolean;keys:LightKey[]}
export interface World{
 name:string;w:number;h:number;fps:number;frames:number
 bg:string;transparent:boolean;ambient:number;exposure:number;studio:number
 ground:'off'|'shadow'|'solid';floor:number;floorColor:string
 nodes:Thing[];camera:CameraKey[];lights:Light3D[]
 samples:number;shutter:number
}
export type Resources=Map<string,Uint8Array>
export type ModelStamp={key:string;hash:string;size:number}
export type ThreeRecord={world:World;models:ModelStamp[]}
export const titleKey=(q:FontRequest)=>JSON.stringify([q.text,q.family,q.bold,q.italic])
export const modelLimit=128*1024*1024, totalLimit=216*1024*1024
export const lensKeys=['x','y','z','yaw','pitch','roll','distance','lens','focus','iris'] as const
export const poseKeys=['x','y','z','rx','ry','rz','scale','opacity'] as const
export const lampKeys=['x','y','z','tx','ty','tz','intensity','angle'] as const
export function atPose<T extends WorldKey>(keys:T[],f:number):T{
 let lo=0,hi=keys.length
 while(lo<hi){const mid=(lo+hi)>>>1;if(keys[mid].f>f)hi=mid;else lo=mid+1}
 const a=keys[Math.max(0,lo-1)],b=keys[lo]
 if(!lo||!b||f===a.f)return {...a,f}
 const t=easing(a.ease,(f-a.f)/(b.f-a.f))
 const out:any={...a,f}
 for(const k of Object.keys(a))if(k!=='f'&&typeof (a as any)[k]==='number')out[k]=(a as any)[k]+((b as any)[k]-(a as any)[k])*t
 return out
}
export function key3d<T extends WorldKey>(keys:T[],pose:T){return [...keys.filter(k=>k.f!==pose.f),pose].sort((a,b)=>a.f-b.f)}
export function rescaleWorld(src:World,total:number){
 const next=structuredClone(src)
 const n=next.frames
 total=Math.round(clamp(total,1,18000))
 const tick=(k:number)=>Math.round(k*(total-1)/Math.max(1,n-1))
 const group=<T extends WorldKey>(ks:T[])=>total===1?[{...ks[0],f:0}]:[...new Map(ks.map(v=>[tick(v.f),{...v,f:tick(v.f)}])).values()]
 for(const q of next.nodes){q.first=tick(q.first);q.last=tick(q.last);q.keys=group(q.keys);if(q.field&&(q.field.mode!=='stream')){q.field={...q.field,life:clamp(q.field.life*total/n,.05,120),offset:clamp(q.field.offset*total/n,-60,120)}}}
 for(const q of next.lights)q.keys=group(q.keys)
 next.camera=group(next.camera)
 next.frames=total
 return next
}
export function validPaths(v:Contours|undefined,expected:number){
 return !!v&&typeof v.family==='string'&&v.family.length<=160&&Array.isArray(v.lines)&&v.lines.length===expected&&v.lines.some(s=>s.length)&&v.lines.every(s=>Array.isArray(s)&&s.length<=1800&&s.every(r=>Array.isArray(r)&&r.length>=6&&r.length%2===0&&r.length<=48000&&r.every(t=>Number.isSafeInteger(t)&&Math.abs(t)<2e6)))
}

export const worldLimits={x:[-50000,50000],y:[-50000,50000],z:[-50000,50000],rx:[-36000,36000],ry:[-36000,36000],rz:[-36000,36000],scale:[.001,50],opacity:[0,1],yaw:[-36000,36000],pitch:[-89.9,89.9],roll:[-36000,36000],distance:[15,80000],lens:[8,320],focus:[0,80000],iris:[0,200],tx:[-50000,50000],ty:[-50000,50000],tz:[-50000,50000],angle:[2,89],intensity:[0,60]} as const
type Param=keyof typeof worldLimits
export function checkWorld(d:World,ready=false){
 const ok=(n:number,a:number,b:number)=>Number.isFinite(n)&&a<=n&&n<=b
 const int=(n:number,a:number,b:number)=>Number.isSafeInteger(n)&&n>=a&&n<=b
 const color=(k:any)=>typeof k==='string'&&/^#[0-9a-f]{6}$/i.test(k)
 const label=(k:unknown,n=120)=>typeof k==='string'&&!!k.trim()&&k.length<=n
 const id=(k:unknown)=>typeof k==='string'&&/^[a-z0-9_-]{1,64}$/i.test(k)
 const flag=(v:unknown)=>v===true||v===false
 assert(d&&label(d.name)&&int(d.w,64,4096)&&int(d.h,64,4096)&&d.w*d.h<=4096*2400&&int(d.frames,1,18000)&&ok(d.fps,1,120),'三维画布、时长或帧率超出范围')
 assert(color(d.bg)&&color(d.floorColor)&&flag(d.transparent)&&['off','solid','shadow'].includes(d.ground)&&ok(d.floor,-50000,50000)&&ok(d.exposure,.01,10)&&ok(d.ambient,0,10)&&ok(d.studio,0,10)&&[1,2,4,8,16,32].includes(d.samples)&&ok(d.shutter,0,720),'检查三维环境、曝光和采样')
 const curve=(rows:WorldKey[],props:readonly Param[])=>{
   assert(Array.isArray(rows)&&rows.length>=1&&rows.length<=512,'关键帧个数超出范围')
   let last=-1
   for(const k of rows){
     assert(k&&typeof k==='object'&&int(k.f,last+1,d.frames-1),'关键帧需要按时间升序排列')
     assert(k.ease===undefined||k.ease==='hold'||Array.isArray(k.ease)&&k.ease.length===2&&k.ease.every(x=>ok(x,-4,4)),'关键帧缓动数据无法使用')
     for(const p of props){const [lo,hi]=worldLimits[p];assert(ok((k as any)[p],lo,hi),'关键帧参数超出范围 · '+p)}
     last=k.f
   }
 }
 curve(d.camera,lensKeys)
 assert(Array.isArray(d.nodes)&&d.nodes.length<=36&&d.nodes.length>=1&&Array.isArray(d.lights)&&d.lights.length<=8,'请保留 1 至 36 个节点，灯光最多 8 盏')
 const used=new Set<string>()
 for(const item of [...d.nodes,...d.lights]){
   assert(item&&id(item.id)&&!used.has(item.id)&&label(item.name)&&(!('off' in item)||item.off===undefined||flag(item.off)),'三维节点名称或编号有误')
   used.add(item.id)
 }
 assert(d.nodes.filter(q=>q.plate).length<=8&&d.nodes.every(validPlate),'单个场景最多放入 8 层三维影像，请检查参数与来源')
 const library=new Map<string,ModelRef>()
 let points=0,count=0
 for(const q of d.nodes){
   assert(Object.hasOwn(solids,q.kind)&&int(q.first,0,d.frames-1)&&int(q.last,q.first,d.frames-1)&&[q.w,q.h,q.d].every(n=>ok(n,.05,18000))&&ok(q.round,0,9000)&&flag(q.cast)&&flag(q.receive)&&(q.locked===undefined||flag(q.locked)),'三维尺寸或可见时段不正确')
   const a=q.material
   assert(a&&color(a.front)&&color(a.edge)&&ok(a.metal,0,1)&&ok(a.rough,.015,1)&&ok(a.clear,0,1)&&ok(a.glow,0,8)&&flag(a.wire),'三维材质参数超出范围')
   curve(q.keys,poseKeys)
   let u=q
   const parents=new Set<string>([q.id])
   while(u.parent){
     const par=d.nodes.find(k=>k.id===u.parent)
     assert(par&&!parents.has(par.id)&&parents.size<=12,'父节点不存在、形成循环或层级过深')
     parents.add(par.id)
     u=par
   }
   if(q.kind==='text'){
     const t=q.text
     assert(t&&label(t.text,180)&&label(t.family,128)&&ok(t.size,1,6000)&&ok(t.leading,.25,5)&&ok(t.bevel,0,96)&&flag(t.bold)&&flag(t.italic)&&['left','center','right'].includes(t.align),'请输入有效的文字、字号和字体')
     const rows=t.text.split('\n').length
     assert(rows<=12,'每层立体字最多 12 行')
     if(t.paths||ready){
       assert(validPaths(t.paths,rows),'文字轮廓不可用，请核对文字和字体')
       for(const s of t.paths!.lines)for(const r of s){count++;points+=r.length/2}
     }
   }
   if(q.kind==='model'){
     const a=q.file
     assert(a&&id(a.key)&&['glb','obj'].includes(a.kind)&&label(a.name,220)&&int(a.bytes,1,modelLimit)&&int(a.clip,-1,512)&&ok(a.rate,-20,20)&&ok(a.offset,-7200,7200)&&flag(a.loop)&&flag(a.paint),'请重新选择三维模型，单个模型最大 128 MB')
     const old=library.get(a.key)
     assert(!old||old.bytes===a.bytes&&old.kind===a.kind,'相同编号的三维模型必须使用同一文件')
     library.set(a.key,a)
   }
 }
 checkFields(d)
 assert(points<=72000&&count<=2400,'文字轮廓过于复杂，请分成多次合成')
 assert([...library.values()].reduce((v,f)=>v+f.bytes,0)<=totalLimit,'每个三维合成使用的模型合计最多 216 MB')
 for(const t of d.lights){
   assert(color(t.color)&&Object.hasOwn(lightTypes,t.kind)&&flag(t.shadow),'检查灯光类型和颜色')
   curve(t.keys,lampKeys)
 }
 assert(d.lights.filter(t=>t.shadow&&!t.off).length<=3,'请同时保留最多 3 盏投影灯')
 return [...library.values()]
}
export function validThree(a:ThreeRecord){
 try{
    const files=checkWorld(a.world,true)
    return Array.isArray(a.models)&&a.models.length===files.length&&files.every(ref=>a.models.some(m=>m.key===ref.key&&m.size===ref.bytes&&/^[0-9a-f]{64}$/.test(m.hash)))
 }catch{return false}
}
export function worldLabel(k:WorldKey){
 const f=(n:number)=>String(Math.round(100*n)/100)
 return ('lens'in k?'镜头 '+f(k.lens)+' mm':'scale'in k?'缩放 '+f(k.scale*100)+'%':'强度 '+f(k.intensity))+' · '+f(k.x)+', '+f(k.y)+', '+f(k.z)
}

export type WorldAudit={frame:number;coverage:number;edges:number;box:number[];brightness:number}
export type WorldResult={checks:WorldAudit[];solidChecks?:WorldAudit[];triangles:number;samples:number;ms:number}

export function worldSize(w:number,h:number,quality=0){
 const k=Math.min(quality?quality/Math.min(w,h):1,4096/Math.max(w,h),Math.sqrt(4096*2400/(w*h)))
 return {w:Math.max(64,2*Math.floor(w*k/2)),h:Math.max(64,2*Math.floor(h*k/2))}
}
export const cameraId=':camera'
export function row3d(d:World,id:string){
 const n=d.nodes.find(t=>t.id===id)
 const light=d.lights.find(t=>t.id===id)
 const keys:WorldKey[]=n?.keys||light?.keys||d.camera
 return {n,light,keys,cam:id===cameraId}
}
export function change3d(d:World,id:string,keys:WorldKey[]):World{
 if(id===cameraId)return {...d,camera:keys as CameraKey[]}
 if(d.nodes.some(q=>q.id===id))return {...d,nodes:d.nodes.map(q=>q.id===id&&!q.locked?{...q,keys:keys as NodeKey[]}:q)}
 return {...d,lights:d.lights.map(v=>v.id===id?{...v,keys:keys as LightKey[]}:v)}
}
export function move3d(d:World,id:string,frame:number,to:number){
 const {keys}=row3d(d,id),k=keys.find(v=>v.f===frame)
 if(!k||frame===to||keys.some(v=>v.f===to)||to<0||to>=d.frames)return d
 return change3d(d,id,key3d(keys.filter(v=>v!==k),{...k,f:to}))
}
export function patch3d(d:World,id:string,frame:number,change:Partial<WorldKey>){
 const {keys}=row3d(d,id)
 const key={...atPose(keys,frame),...change} as WorldKey
 return change3d(d,id,key3d(keys,key))
}
export function parents(d:World,id:string){
 const set=new Set([id])
 for(let i=0;i<d.nodes.length;i++){
   const size=set.size
   for(const q of d.nodes)if(q.parent&&set.has(q.parent))set.add(q.id)
   if(set.size===size)break
 }
 return d.nodes.filter(q=>!set.has(q.id))
}

/** Translate an entire animation curve while keeping its existing knots. */
export function shift3d(d:World,id:string,frame:number,patch:Partial<WorldKey>){
 const {keys}=row3d(d,id),base=atPose(keys,frame)
 const next=keys.map(key=>{
   const p={...key}
   for(const name of Object.keys(patch)){
      if(!Object.hasOwn(worldLimits,name)||!Object.hasOwn(base,name))continue
      const param=name as keyof typeof worldLimits
      const [lo,hi]=worldLimits[param],at=(base as any)[name] as number,value=(patch as any)[name],raw=(p as any)[name] as number
      const v=name==='scale'&&at>.0001?raw*value/at:raw+value-at
      ;(p as any)[name]=clamp(Math.round(v*1000000)/1000000,lo,hi)
   }
   return p
 })
 return change3d(d,id,next)
}
