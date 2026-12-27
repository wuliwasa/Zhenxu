import type {Clip} from './model'
export const patterns={
  mist:'柔边擦入',rise:'向上擦入',shutters:'横向百叶',blinds:'纵向百叶',accordion:'交错穿梭',swipe:'斜向光带',
  diamond:'菱形扩张',clock:'时钟扫入',blades:'风车旋转',starburst:'星形绽放',whirl:'螺旋展开',rings:'同心涟漪',
  checkers:'棋盘交替',pixels:'像素拼接',droplets:'圆点阵列',ripple:'起伏波纹',ink:'水墨晕开',smoke:'烟雾散开',sand:'粒子消散',flame:'火焰上升'
}
export type Pattern=keyof typeof patterns
export type Timing='linear'|'ease'|'slowIn'|'slowOut'
export const timings:Record<Timing,string>={linear:'线性',ease:'缓入缓出',slowIn:'加速',slowOut:'减速'}
export type Wipe={reverse:boolean;soft:number;timing:Timing}
export function isPattern(x:string):x is Pattern{return Object.hasOwn(patterns,x)}
export function validWipe(x:Wipe){
 return typeof x?.reverse==='boolean'&&Number.isFinite(x.soft)&&x.soft>=0&&x.soft<=1&&Object.hasOwn(timings,x.timing)
}
export const mapSide=512
export function defaultWipe(key:Pattern):Wipe{
 return {reverse:false,timing:'ease',soft:({mist:.68,ink:.14,smoke:.45,sand:.16,flame:.19,swipe:.13,whirl:.065,ripple:.09} as Partial<Record<Pattern,number>>)[key]??.026}
}
function clamp(x:number){return Math.max(0,Math.min(1,x))}
function frac(x:number){return x-Math.floor(x)}
function rand(x:number,y:number){
 let z=(Math.imul(x,393241)+Math.imul(y,246761)+5851)|0
 z=Math.imul(z^z>>>15,0x7feb352d)
 z=Math.imul(z^z>>>15,0x846ca68b)
 return ((z^z>>>16)>>>0)/4294967296
}
const ease=(n:number)=>n*n*(3-2*n)
function noise(x:number,y:number){
 const i=Math.floor(x),j=Math.floor(y),u=ease(x-i),v=ease(y-j)
 return (rand(i,j)*(1-u)+rand(i+1,j)*u)*(1-v)+(rand(i,j+1)*(1-u)+rand(i+1,j+1)*u)*v
}
function cloud(x:number,y:number){
 let r=0
 for(let i=0,weight=.53;i<6;i++,weight*=.49){
   r+=weight*noise(x,y)
   const t=x
   x=1.72*x+1.04*y+24
   y=1.72*y-1.04*t+16
 }
 return r-.5
}
const {hypot,sin,abs,cos,atan2,PI}=Math
export function field(k:Pattern,x:number,y:number){
 const u=x-.5,v=y-.5
 switch(k){
  case 'mist':return x
  case 'rise':return 1-y
  case 'shutters':return (.5-abs(frac(y*8)-.5))*1.55+.225*x
  case 'blinds':return .74*frac(12*x)+.26*y
  case 'accordion':return Math.floor(y*10)%2?x:1-x
  case 'swipe':return 1-(x+.54*(1-y))/1.54
  case 'diamond':return abs(u)+abs(v)
  case 'clock':return frac(atan2(u,-v)/(2*PI))
  case 'blades':return frac(atan2(u,-v)*3/PI)
  case 'starburst':return hypot(u,v)*(1-.34*cos(5*atan2(u,-v)))*1.089
  case 'whirl':return .52*hypot(u,v)+.62*frac(atan2(u,-v)/PI-2*hypot(u,v))
  case 'rings':return .76*hypot(u,v)+.46*frac(hypot(u,v)*6.5)
  case 'checkers':return ((Math.floor(x*14)+Math.floor(y*8))%2)*.46+.38*frac(y*8)+.16*x
  case 'pixels':return .9*rand(Math.floor(x*24),Math.floor(y*14))+.1*y
  case 'droplets':return .45*x+.13*y+.59*hypot(frac(x*16)-.5,frac(y*9)-.5)
  case 'ripple':return .8*x+.1+.078*sin(13*y+3*x)+.021*sin(26*y-4*x)
  case 'ink':return .017+hypot(u,v)*1.19+.31*cloud(8*x+1,5*y+1)
  case 'smoke':return .74*x+.13+.57*cloud(4*x+2,2.7*y)
  case 'sand':return .56*x+.42*rand(Math.floor(x*148),Math.floor(y*92))
  case 'flame':return .12+.75*(1-y)+.59*cloud(17*x,3*y)
 }
}
const maps=new Map<string,Uint8Array>()
export function revealMap(k:Pattern,size=mapSide){
 const key=k+size
 const hit=maps.get(key)
 if(hit)return hit
 const values=new Uint8Array(size*size)
 for(let j=0;j<size;j++)for(let i=0;i<size;i++)values[i+j*size]=Math.round(255*clamp(field(k,(i+.5)/size,(j+.5)/size)))
 if(maps.size>=45)maps.delete(maps.keys().next().value!)
 maps.set(key,values)
 return values
}
/** Coefficients for alpha=clamp(level*gain+bias), shared by CPU, WebGL and FFmpeg. */
export function weight(t:number,opt:Wipe){
 const amount=clamp(t)
 const v=opt.timing==='ease'?ease(amount):opt.timing==='slowIn'?amount**2:opt.timing==='slowOut'?1-(1-amount)**2:amount
 if(v<=0||v>=1)return {gain:0,bias:v}
 const k=1/Math.max(1/255,opt.soft)
 return {gain:opt.reverse?k:-k,bias:v*(1+k)-(opt.reverse?k:0)}
}
/** Match normalized WebGL linear sampling for thumbnails and regression tests. */
export function sampleField(a:Uint8Array,u:number,v:number,side=mapSide){
 const x=(side-1)*clamp((u*side-.5)/(side-1)),y=(side-1)*clamp((v*side-.5)/(side-1))
 const i=Math.floor(x),j=Math.floor(y),r=x-i,b=y-j,l=i+j*side,h=l+(i<side-1?1:0),stride=j<side-1?side:0
 return (a[l]*(1-r)+a[h]*r)*(1-b)+(a[l+stride]*(1-r)+a[h+stride]*r)*b
}
export function activeWipe(c:Clip,f:number,entry:boolean){
 const style=entry?c.inFx:c.outFx
 if(!isPattern(style))return
 const n=entry?c.fadeIn:c.fadeOut,t=entry?f:c.len-f
 if(n===0||t>=n)return
 const timing=(entry?c.wipeIn:c.wipeOut)||defaultWipe(style)
 return {style,...weight(t/n,timing)}
}
