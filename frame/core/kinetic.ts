import {clamp,type Clip} from './model'
import {openFamily} from './fonts'
import {plates,type Plate} from './nameplate-art'

export const timingLabels={enter:'入场',leave:'出场',wave:'循环摆动',pulse:'依次脉冲',spoken:'跟对白',manual:'关键帧'}
export const unitLabels={letter:'逐字',word:'逐词',line:'逐行',all:'整体'}
export const orderLabels={forward:'顺序',reverse:'逆序',middle:'从中间',edges:'从两侧',shuffle:'随机'}
export const rampLabels={soft:'缓入缓出',easeOut:'减速',linear:'匀速',back:'回弹',spring:'弹簧',hold:'跳切'}
export const textureLabels={flat:'原字色',gradient:'渐变',shine:'流光',outline:'镂空'}
export type Driver=keyof typeof timingLabels
export type Indexing=keyof typeof unitLabels
export type Order=keyof typeof orderLabels
export type Ramp=keyof typeof rampLabels
export type InkType=keyof typeof textureLabels
export type WeightKey={at:number;value:number;ease:Ramp}

export type KineticLayer={
 off?:boolean;driver:Driver;unit:Indexing;order:Order;ramp:Ramp
 start:number;length:number;delay:number;seed:number;range:[number,number];times?:WeightKey[]
 amount:number;opacity:number;dx:number;dy:number;sx:number;sy:number;turn:number;skew:number;pitch:number;yaw:number
 tracking:number;blur:number;mix:number;color:string;origin:[number,number]
}
export type Kinetic={
 version:1;off?:boolean;stack:KineticLayer[];plate?:Plate
 line:number;paint:InkType;top:string;bottom:string;angle:number;cycle:number;rim:string;glow:number;shadow:number
 depth:number;side:string;direction:number
}
export const emptyInk=():Kinetic=>({
 version:1,stack:[],line:1.32,paint:'flat',top:'#fff4ce',bottom:'#e29152',angle:90,cycle:48,rim:'#ffaf51',glow:0,shadow:0,depth:0,side:'#763d27',direction:55
})
export const newLayer=(part:Partial<KineticLayer>={}):KineticLayer=>({
 driver:'enter',unit:'letter',order:'forward',ramp:'easeOut',start:0,length:13,delay:16,seed:7,range:[0,100],
 amount:100,opacity:100,dx:0,dy:0,sx:100,sy:100,turn:0,skew:0,pitch:0,yaw:0,tracking:0,blur:0,mix:0,color:'#ffce64',origin:[50,50],...part
})
export const usesKinetic=(c:Clip)=>!!c.kinetic&&!c.kinetic.off
// Static built-in fonts use the same outlines in the viewer and the encoder.
// This avoids platform font substitution, without adding animation to a clip.
export const usesOutlines=(c:Clip)=>usesKinetic(c)||!!openFamily(c.style?.font)
const span=(v:number,lo:number,hi:number)=>Number.isFinite(v)&&v>=lo&&v<=hi
const frame=(v:number,min=0)=>Number.isInteger(v)&&v>=min&&v<=1e9
const colors=(s:string)=>typeof s==='string'&&/^#[a-f0-9]{6}$/i.test(s)
const pair=(arr:number[],lo:number,hi:number)=>Array.isArray(arr)&&arr.length===2&&span(arr[0],lo,hi)&&span(arr[1],lo,hi)
function validLayer(x:KineticLayer){
 if(!x||x.off!=null&&typeof x.off!=='boolean'||!Object.hasOwn(timingLabels,x.driver)||!Object.hasOwn(unitLabels,x.unit)||!Object.hasOwn(orderLabels,x.order)||!Object.hasOwn(rampLabels,x.ramp))return false
 if(!frame(x.start,-1e9)||!frame(x.length,1)||!frame(x.delay)||!frame(x.seed)||!pair(x.range,0,100)||x.range[0]>=x.range[1]||!pair(x.origin,-200,300))return false
 if(!span(x.amount,0,200)||!span(x.opacity,0,100)||!span(x.dx,-25,25)||!span(x.dy,-25,25)||!span(x.sx,-500,600)||!span(x.sy,-500,600))return false
 if(!span(x.turn,-2880,2880)||!span(x.skew,-80,80)||!span(x.pitch,-1080,1080)||!span(x.yaw,-1080,1080)||!span(x.tracking,-2,8)||!span(x.blur,0,1)||!span(x.mix,0,100)||!colors(x.color))return false
 if(x.times!=null&&(!Array.isArray(x.times)||x.times.length>256||!x.times.every((k,i)=>k&&frame(k.at)&&span(k.value,-200,200)&&Object.hasOwn(rampLabels,k.ease)&&(!i||x.times![i-1].at<k.at))))return false
 return x.driver!=='manual'||!!x.times?.length
}
export function validKinetic(k:Kinetic){
 return !!k&&k.version===1&&(k.plate==null||plates.includes(k.plate))&&(k.off==null||typeof k.off==='boolean')&&Array.isArray(k.stack)&&k.stack.length<=6&&k.stack.every(validLayer)&&span(k.line,.5,3)&&
   Object.hasOwn(textureLabels,k.paint)&&colors(k.top)&&colors(k.bottom)&&span(k.angle,-360,360)&&frame(k.cycle,1)&&colors(k.rim)&&span(k.glow,0,1)&&span(k.shadow,0,1)&&
   span(k.depth,0,.7)&&colors(k.side)&&span(k.direction,-360,360)
}
export function scaleInk(k:Kinetic,ratio:number){
 const f=(v:number)=>Math.round(v*ratio),len=(v:number)=>Math.max(1,f(v))
 return {...k,cycle:len(k.cycle),stack:k.stack.map(a=>{
    const times=a.times&&Array.from(new Map(a.times.map(v=>[f(v.at),{...v,at:f(v.at)}])).values())
    return {...a,start:f(a.start),length:len(a.length),delay:f(a.delay),...(times?{times}:{})}
 })}
}
export function easeInk(ease:Ramp,r:number){
 const t=clamp(r,0,1)
 if(t<=0||t>=1)return t
 switch(ease){
  case 'soft':return t*t*(3-2*t)
  case 'easeOut':return 1-(1-t)**3
  case 'back':return 1+2.70158*(t-1)**3+1.70158*(t-1)**2
  case 'spring':return 1-Math.exp(-6.5*t)*(Math.cos(13*t)+.5*Math.sin(13*t))
  case 'hold':return 0
  default:return t
 }
}
export function levelAt(keys:WeightKey[],frame:number){
 if(!keys.length)return 0
 let i=0,end=keys.length
 while(i<end){const mid=(i+end)>>1;if(keys[mid].at<=frame)i=mid+1;else end=mid}
 if(i===0)return keys[0].value
 const left=keys[i-1],right=keys[i]
 return right?left.value+(right.value-left.value)*easeInk(left.ease,(frame-left.at)/(right.at-left.at)):left.value
}
export function stagger(index:number,count:number,order:Order,seed:number){
 if(count<=1)return 0
 if(order==='shuffle'){
    let n=Math.imul(index+317,0x85ebca6b)^Math.imul(seed+73,0xc2b2ae35)
    n=Math.imul(n^(n>>>16),0x45d9f3b)
    return ((n^(n>>>16))>>>0)/4294967295
 }
 const t=index/(count-1)
 const edge=Math.abs(index*2-count+1)
 const center=count===2?0:(edge-(count%2===0?1:0))/(count-1-(count%2===0?1:0))
 return order==='reverse'?1-t:order==='middle'?center:order==='edges'?count===2?0:1-center:t
}
/** Return zero at rest. Preserve the unclipped title clock so a slice will
 * render exactly the same glyphs as the original at the corresponding frame. */
export function weight(a:KineticLayer,f:number,n:number,index:number,count:number,cue?:[number,number]){
 if(a.off||count<1||!a.amount)return 0
 const lo=Math.floor(a.range[0]*count/100),hi=Math.ceil(a.range[1]*count/100)
 if(index<lo||index>=hi)return 0
 const order=stagger(index-lo,hi-lo,a.order,a.seed)
 const delay=order*a.delay
 const t=f-a.start-delay
 const u=t/a.length
 let q=0
 switch(a.driver){
    case 'enter':q=1-easeInk(a.ramp,u);break
    case 'leave':q=easeInk(a.ramp,1-(n-1-f-a.start-(hi-lo<=1?0:a.delay-delay))/a.length);break
    case 'pulse':q=u<0||u>1?0:easeInk(a.ramp,1-Math.abs(2*u-1));break
    case 'wave':q=f<a.start?0:Math.sin(Math.PI*2*u);break
    case 'spoken':{
       if(!cue)return 0
       const d=f-a.start-cue[0],span=Math.max(1,cue[1]-cue[0])
       const onset=Math.min(a.length*.33,span*.45)
       q=d<0||d>=span?0:easeInk(a.ramp,Math.min(1,(d+1)/Math.max(1,onset),(span-d)/Math.min(a.length,Math.max(1,.5*span))))
       break
    }
    case 'manual':q=levelAt(a.times||[],t)*.01;break
 }
 return q*a.amount*.01
}

/** A newly created title often starts at zero opacity. Present a readable
 * moment after the cut without changing the title timing or the edit. */
export function titlePoster(c:Clip){
 const duration=c.typeTime?.duration||c.len,offset=c.typeTime?.offset||0
 const limit=(driver:Driver)=>Math.max(0,...(c.kinetic?.stack||[]).filter(a=>!a.off&&a.driver===driver).map(a=>a.start+a.length+(a.unit==='all'?0:a.delay)))
 const begin=clamp(Math.max(limit('enter'),c.reveal||0,c.fadeIn)-offset,0,c.len-1)
 const stop=clamp(Math.min(duration-1-limit('leave'),duration-1-c.fadeOut)-offset,0,c.len-1)
 return c.start+Math.round((begin+stop)/2)
}
