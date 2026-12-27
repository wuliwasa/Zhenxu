/**
 * Scalar motion expressions. Small, pure arithmetic language with an explicit
 * grammar, no object access, loops, persistence, user-defined code or globals.
 * Every property reads the same snapshot prior to expression evaluation.
 */
import type {Pose} from './control'
import {clamp} from './model'
export const axes={x:'水平位移',y:'垂直位移',scale:'缩放',rotation:'旋转',opacity:'不透明度'}
export type Axis=keyof typeof axes
export type Band='mix'|'low'|'mid'|'high'|'custom'
export type Filter={band:Band;low:number;high:number;channel:'avg'|'left'|'right'}
export type Level={floor:number;ceil:number;attack:number;release:number}
export type Trace=Filter&{name:string;start:number;data:string;rate:number}
export type Program={off?:boolean;rate:number;signal?:Trace;response?:Level;lines:Partial<Record<Axis,string>>}
export const normal:Level={floor:-52,ceil:-14,attack:12,release:145}
export const bands:Record<Band,[string,number,number]>={mix:['全频',0,24000],low:['低频 · 35–180 Hz',35,180],mid:['人声 · 180–4000 Hz',180,4000],high:['高频 · 4–16 kHz',4000,16000],custom:['自定义频段',60,300]}
export const initial:Filter={band:'mix',low:0,high:24000,channel:'avg'}
export const limit=16000
export const signals=(a:Program|undefined)=>!!a&&!a.off&&Object.values(a.lines).some(v=>v?.trim())
export function validFilter(v:Filter){
 return !!v&&Object.hasOwn(bands,v.band)&&['avg','left','right'].includes(v.channel)&&Number.isSafeInteger(v.low)&&Number.isSafeInteger(v.high)&&v.low>=0&&v.high<=24000&&v.low+5<=v.high
}
type Env={base:Pose;value:number;u:number;t:number;rate:number;length:number;audio:Float32Array|undefined;index:number}
type Fn=(ctx:Env)=>number
const safe=(x:number)=>Number.isFinite(x)?clamp(x,-1e8,1e8):0
const frac=(x:number)=>x-Math.floor(x)
function hash(n:number,seed:number){
 let v=Math.imul((n|0)^Math.imul(seed|0,0x45d9f3b),0x9e3779b1)
 v=Math.imul(v^(v>>>16),0x85ebca6b)
 v=Math.imul(v^(v>>>13),0xc2b2ae35)
 return ((v^(v>>>16))>>>0)/2147483648-1
}
function noise(t:number,seed:number){
 const i=Math.floor(t),u=frac(t),v=u*u*(3-2*u)
 return hash(i,seed)*(1-v)+hash(i+1,seed)*v
}
export function energy(arr:Float32Array|undefined,i:number){
 if(!arr?.length)return 0
 const a=clamp(i,0,arr.length-1),k=Math.floor(a)
 return arr[k]+(arr[Math.min(k+1,arr.length-1)]-arr[k])*(a-k)
}
const vars:Record<string,Fn>={
 value:e=>e.value,frame:e=>e.base.f,f:e=>e.base.f,time:e=>e.t,t:e=>e.t,fps:e=>e.rate,u:e=>e.u,duration:e=>e.length/e.rate,
 x:e=>e.base.x,y:e=>e.base.y,scale:e=>e.base.scale,rotation:e=>e.base.rotation,opacity:e=>e.base.opacity,
 amp:e=>energy(e.audio,e.index),pi:()=>Math.PI,tau:()=>2*Math.PI
}
const unit=(v:number)=>clamp(v,0,1)
const smooth=(v:number)=>v*v*(3-2*v)
const step=(l:number,h:number,x:number)=>h===l?Number(x>=h):unit((x-l)/(h-l))
const functions:Record<string,[number,number,(args:number[],e:Env)=>number]>={
 sin:[1,1,([v])=>Math.sin(v)],cos:[1,1,([v])=>Math.cos(v)],tan:[1,1,([v])=>Math.tan(v)],
 abs:[1,1,([v])=>Math.abs(v)],sqrt:[1,1,([v])=>Math.sqrt(Math.max(0,v))],exp:[1,1,([v])=>Math.exp(v)],
 floor:[1,1,([v])=>Math.floor(v)],ceil:[1,1,([v])=>Math.ceil(v)],round:[1,1,([v])=>Math.round(v)],
 frac:[1,1,([v])=>frac(v)],sign:[1,1,([v])=>Math.sign(v)],rad:[1,1,([d])=>d*Math.PI/180],
 pow:[2,2,([a,b])=>Math.pow(a,b)],atan2:[2,2,([a,b])=>Math.atan2(a,b)],
 min:[2,8,v=>Math.min(...v)],max:[2,8,v=>Math.max(...v)],
 clamp:[3,3,([v,l,h])=>clamp(v,Math.min(l,h),Math.max(l,h))],
 lerp:[3,3,([a,b,u])=>a+(b-a)*u],smooth:[1,1,([u])=>smooth(unit(u))],
 linear:[5,5,([v,l,h,a,b])=>a+(b-a)*step(l,h,v)],ease:[5,5,([v,l,h,a,b])=>a+(b-a)*smooth(step(l,h,v))],
 noise:[1,2,([t,seed=1])=>noise(t,seed)],wiggle:[2,3,([freq,amount,seed=1],e)=>e.value+amount*noise(freq*e.t,seed)],
 sample:[1,1,([delta],e)=>energy(e.audio,e.index+delta)],choose:[3,3,([v,a,b])=>v?a:b]
}
const ops:Record<string,[number,(a:number,b:number)=>number]>={
 '<':[1,(a,b)=>Number(a<b)],'>':[1,(a,b)=>Number(a>b)],'==':[1,(a,b)=>Number(a===b)],'!=':[1,(a,b)=>Number(a!==b)],'<=':[1,(a,b)=>Number(a<=b)],'>=':[1,(a,b)=>Number(a>=b)],
 '+':[2,(a,b)=>a+b],'-':[2,(a,b)=>a-b],'*':[3,(a,b)=>a*b],'/':[3,(a,b)=>b?a/b:0],'%':[3,(a,b)=>b?a%b:0],'^':[4,(a,b)=>Math.pow(a,b)]
}
const parsed=new Map<string,Fn>()
export function expression(text:string):Fn{
 if(typeof text!=='string'||!text.trim()||text.length>256)throw Error('表达式需包含 1 至 256 个字符')
 const saved=parsed.get(text)
 if(saved)return saved
 let i=0,count=0
 const error=(what:string):never=>{throw Error('第 '+(i+1)+' 个字符，'+what)}
 const skip=()=>{while(i<text.length&&/\s/.test(text[i]))i++}
 const take=(token:string)=>{skip();if(!text.startsWith(token,i))return false;i+=token.length;return true}
 const need=(token:string)=>{if(!take(token))error('缺少 '+token)}
 function primary(depth:number):Fn{
   if(depth>24||++count>100)error('公式嵌套过深或计算量过大')
   if(take('(')){const x=parse(1,depth+1);need(')');return x}
   if(take('-')){const x=parse(4,depth+1);return e=>-x(e)}
   if(take('+'))return parse(4,depth+1)
   skip()
   const num=/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(text.slice(i))
   if(num){
      const n=Number(num[0]);if(!Number.isFinite(n)||n>1e8)error('数字过大')
      i+=num[0].length;return ()=>n
   }
   const token=/^[a-zA-Z_][a-zA-Z_0-9]*/.exec(text.slice(i))?.[0]||error('需要数字、函数或变量')
   const name=token.toLowerCase()
   if(!Object.hasOwn(functions,name)&&!Object.hasOwn(vars,name))error('找不到变量或函数 '+token)
   i+=token.length
   if(Object.hasOwn(vars,name))return vars[name]
   const [min,max,fn]=functions[name]
   const args:Fn[]=[]
   need('(')
   if(!take(')')){
     do{args.push(parse(1,depth+1))}while(take(','))
     need(')')
   }
   if(args.length<min||args.length>max)error(name+' 需要 '+min+(min===max?'':' 至 '+max)+' 个参数')
   return ctx=>safe(fn(args.map(x=>x(ctx)),ctx))
 }
 function parse(min:number,depth:number):Fn{
   let left=primary(depth)
   while(true){
     skip()
     const sym=/^(?:<=|>=|==|!=|[+\-*/%^<>])/.exec(text.slice(i))?.[0]
     if(!sym||ops[sym][0]<min)return left
     const [priority,op]=ops[sym]
     i+=sym.length
     const x=left,y=parse(priority+(sym==='^'?0:1),depth+1)
     left=e=>safe(op(x(e),y(e)))
   }
 }
 const result=parse(1,0)
 skip();if(i!==text.length)error('无法识别 '+text.slice(i,i+7))
 if(parsed.size>=384)parsed.delete(parsed.keys().next().value!)
 parsed.set(text,result)
 return result
}
export function validProgram(prog:Program){
 if(!prog||!Number.isFinite(prog.rate)||prog.rate<.01||prog.rate>100000||prog.off!=null&&typeof prog.off!=='boolean')return false
 const {signal,response,lines}=prog
 if(signal){
   if(!validFilter(signal)||!Number.isFinite(signal.rate)||signal.rate<=0||signal.rate>120||typeof signal.name!=='string'||signal.name.length>128||!Number.isSafeInteger(signal.start)||Math.abs(signal.start)>1e8||typeof signal.data!=='string'||signal.data.length>limit*2||!/^([0-9a-f]{2})+$/.test(signal.data))return false
 }
 if(response&&(![response.floor,response.ceil,response.attack,response.release].every(Number.isFinite)||response.floor< -96||response.ceil>0||response.ceil-response.floor<1||response.attack<0||response.release<0||response.attack>5000||response.release>5000))return false
 if(!lines||typeof lines!=='object'||Array.isArray(lines)||Object.keys(lines).length>5)return false
 try{for(const [k,line] of Object.entries(lines)){if(!Object.hasOwn(axes,k))return false;expression(line)}}catch{return false}
 return true
}
export const toDb=(n:number)=>n*96/255-96
export const toHex=(db:number)=>clamp(Math.round((db+96)*255/96),0,255).toString(16).padStart(2,'0')
const envelopes=new WeakMap<Program,Float32Array>()
export function levels(p:Program){
 if(!p.signal)return
 const prior=envelopes.get(p);if(prior)return prior
 const {floor,ceil,attack,release}=p.response||normal
 const coefficient=(ms:number)=>ms?1-Math.exp(-1000/(p.signal!.rate*ms)):1
 const up=coefficient(attack),down=coefficient(release)
 const {data}=p.signal,arr=new Float32Array(data.length/2)
 let level=0
 for(let i=0;i<arr.length;i++){
   const v=unit((toDb(parseInt(data.slice(i*2,i*2+2),16))-floor)/(ceil-floor))
   level+=(v-level)*(v>=level?up:down)
   arr[i]=level
 }
 envelopes.set(p,arr);return arr
}
export function evaluate(p:Program,k:Pose,len:number):Pose{
 if(!signals(p))return k
 const audio=levels(p),u=k.f/Math.max(1,len-1)
 const env:Env={base:k,value:0,u,t:k.f/p.rate,rate:p.rate,length:len,audio,index:u*((audio?.length||1)-1)}
 const out={...k}
 for(const [prop,line] of Object.entries(p.lines)){
   const axis=prop as Axis
   env.value=k[axis]
   const v=safe(expression(line)(env))
   out[axis]=axis==='opacity'?unit(v):axis==='scale'?clamp(v,.01,12):axis==='rotation'?clamp(v,-3600,3600):clamp(v,-3,3)
 }
 return out
}
export type Preset={axis:Axis;name:string;formula:string;audio?:boolean}
export const formulas:Preset[]=[
 {name:'声音 · 重音放大',axis:'scale',formula:'value * (1 + 0.12 * amp)',audio:true},
 {name:'声音 · 跟随上跳',axis:'y',formula:'value - 0.08 * amp',audio:true},
 {name:'声音 · 左右倾斜',axis:'rotation',formula:'value + sin(t * tau * 1.5) * amp * 15',audio:true},
 {name:'声音 · 明暗呼吸',axis:'opacity',formula:'value * (0.35 + 0.65 * amp)',audio:true},
 {name:'声音 · 提前两帧',axis:'scale',formula:'value + 0.18 * sample(2)',audio:true},
 {name:'惯性弹入',axis:'scale',formula:'value * (1 - cos(18*t) * exp(-5*t))'},
 {name:'轻微手持',axis:'x',formula:'wiggle(3, 0.018, 17)'},
 {name:'抛物线',axis:'y',formula:'value - 0.4 * 4*u*(1-u)'},
 {name:'持续旋转',axis:'rotation',formula:'value + 90 * time'},
 {name:'阶梯滑动',axis:'x',formula:'value + floor(u*5) * 0.08'},
 {name:'指数推近',axis:'scale',formula:'value * pow(1.45, u)'},
 {name:'前十帧淡入',axis:'opacity',formula:'value * ease(f, 0, 9, 0, 1)'}
]
