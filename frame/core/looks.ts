
import {secondaryProcessor,validSecondary,type Secondary} from './grading'
import {validKeyer,type Keyer} from './keyer'
export {type Keyer,greenKey} from './keyer'
import {validEnvelope,type Level} from './envelope'
import {clamp,assert,Clip,Project} from './model'

export type Point=[number,number]
export type Channel='master'|'red'|'green'|'blue'
export type Curve=Point[]
export type ColorCube={name:string;size:number;data:string}
export type Grade={
  exposure:number;warmth:number;tint:number;shadows:number;highlights:number;blacks:number;whites:number;
  fade:number;vibrance:number;gamma:number;curves:Partial<Record<Channel,Curve>>;lut?:string;amount:number;secondary?:Secondary
}
export const flat:Grade={exposure:0,warmth:0,tint:0,shadows:0,highlights:0,blacks:0,whites:0,fade:0,vibrance:0,gamma:1,curves:{},amount:1}
export const gradeLimits={exposure:[-5,5],warmth:[-1,1],tint:[-1,1],shadows:[-1,1],highlights:[-1,1],blacks:[-1,1],whites:[-1,1],fade:[0,1],vibrance:[-1,1],gamma:[.25,4],amount:[0,1]}
export const straight:Curve=[[0,0],[1,1]]
export function validGrade(g:Grade,luts?:Project['luts']){
 return !g||typeof g==='object'&&Object.entries(gradeLimits).every(([k,[lo,hi]])=>{const v=(g as any)[k];return Number.isFinite(v)&&v>=lo&&v<=hi})&&
    g.curves&&typeof g.curves==='object'&&Object.entries(g.curves).every(([key,cc])=>['master','red','green','blue'].includes(key)&&Array.isArray(cc)&&cc.length>=2&&cc.length<=18&&cc[0][0]===0&&cc.at(-1)![0]===1&&cc.every((xy,i)=>Array.isArray(xy)&&xy.length===2&&xy.every(x=>Number.isFinite(x)&&x>=0&&x<=1)&&(!i||xy[0]>cc[i-1][0])))&&
   validSecondary(g.secondary)&&(!g.lut||!!luts&&Object.hasOwn(luts,g.lut))
}
export type Look={name:string;correction:Partial<Grade>;basic?:Partial<Pick<Clip,'saturation'|'contrast'|'brightness'|'hue'>>}
const sCurve:Curve=[[0,.01],[.24,.18],[.7,.77],[1,.98]]
export const looks:Look[]=[
 {name:'原片',correction:{}},
 {name:'清透',correction:{exposure:.12,shadows:.24,whites:.12,vibrance:.38,warmth:-.045},basic:{contrast:1.06}},
 {name:'晴日',correction:{warmth:.23,highlights:-.15,blacks:-.08,gamma:1.12,curves:{blue:[[0,.08],[.75,.7],[1,.96]]}},basic:{saturation:1.08}},
 {name:'青橙',correction:{curves:{red:[[0,0],[.2,.09],[.74,.83],[1,1]],green:[[0,.03],[.2,.25],[.9,.91],[1,.99]],blue:[[0,.1],[.28,.36],[.75,.59],[1,.93]]},vibrance:.15},basic:{saturation:.88,contrast:1.08}},
 {name:'冷雾',correction:{warmth:-.21,shadows:.22,fade:.13,highlights:-.12},basic:{saturation:.78}},
 {name:'胶片',correction:{fade:.18,warmth:.13,curves:{master:sCurve,blue:[[0,.05],[.7,.62],[1,.85]]},tint:.07},basic:{saturation:.78}},
 {name:'褪色',correction:{fade:.36,warmth:.17,blacks:.15,whites:-.24,highlights:-.1},basic:{saturation:.7}},
 {name:'夜街',correction:{warmth:-.24,tint:.19,exposure:-.35,vibrance:.8,curves:{master:sCurve}},basic:{contrast:1.05}},
 {name:'薄荷',correction:{warmth:-.09,tint:-.19,shadows:.13,fade:.08,exposure:.18},basic:{saturation:.85}},
 {name:'落日',correction:{warmth:.42,tint:.18,blacks:-.13,highlights:.08,vibrance:.34},basic:{contrast:1.14}},
 {name:'深海',correction:{warmth:-.33,tint:-.1,curves:{master:sCurve},gamma:.87},basic:{saturation:.7}},
 {name:'银盐',correction:{curves:{master:sCurve},fade:.03},basic:{saturation:0,contrast:1.13}},
 {name:'旧相纸',correction:{fade:.19,curves:{blue:[[0,0],[.5,.35],[1,.74]],green:[[0,.02],[1,.94]],red:[[0,.06],[.45,.54],[1,1]]}},basic:{saturation:.08}},
 {name:'墨色',correction:{blacks:-.21,highlights:.31,gamma:1.1},basic:{saturation:0,contrast:1.41}},
 {name:'日系柔光',correction:{exposure:.22,gamma:1.25,tint:.065,whites:-.2,blacks:.15},basic:{saturation:.8}},
 {name:'负片',correction:{curves:{master:[[0,1],[1,0]]}}}
]
export const applyLook=(look:Look)=>({brightness:1,hue:0,saturation:1,contrast:1,...look.basic,grade:{...flat,...look.correction}})
export const fxNames={
  mosaic:'像素化',sharpen:'锐化',fringe:'色散',grain:'胶片颗粒',vignette:'暗角',lens:'镜头畸变',scan:'扫描线',emboss:'浮雕',mirror:'镜像拼合',poster:'色阶分离',glow:'柔光晕染',negative:'反相',frost:'散焦模糊',cover:'黑色遮挡'
}
export type EffectKind=keyof typeof fxNames
export type Effect={regions?:import('./regions').Regions;kind:EffectKind;amount:number;off?:boolean;mix?:number;keys?:Level[]}
export const blendNames={normal:'正常',screen:'滤色',multiply:'正片叠底',addition:'线性减淡',lighten:'变亮',darken:'变暗',difference:'差值',overlay:'叠加',softlight:'柔光',hardlight:'强光'}
export type Blend=keyof typeof blendNames
export const composite:Record<Blend,GlobalCompositeOperation>={normal:'source-over',screen:'screen',multiply:'multiply',addition:'lighter',lighten:'lighten',darken:'darken',difference:'difference',overlay:'overlay',softlight:'soft-light',hardlight:'hard-light'}
export function validEffects(c:Clip){
 const u=c.keyer,k=c.effects
 return (!c.blend||Object.hasOwn(blendNames,c.blend))&&
  (!u||validKeyer(u))&&
  (!k||Array.isArray(k)&&k.length<=12&&k.every(f=>Object.hasOwn(fxNames,f.kind)&&Number.isFinite(f.amount)&&f.amount>=0&&f.amount<=1&&validEnvelope(f,c.len)&&(f.off==null||typeof f.off==='boolean')))
}
export const hasGrade=(c:Clip)=>!!(c.grade||c.brightness!==1||c.contrast!==1||c.saturation!==1||c.hue)
export const gradeId=(c:PreviewGrade)=>JSON.stringify([c[previewKey],c.grade,c.brightness,c.contrast,c.saturation,c.hue])
const unit=(x:number)=>clamp(x,0,1)
export function curveAt(curve:Curve|undefined,x:number){
  if(!curve)return x
  for(let i=1;i<curve.length;i++)if(x<=curve[i][0]){
    const [l,a]=curve[i-1],[r,b]=curve[i]
    return a+(b-a)*(x-l)/(r-l)
  }
  return curve.at(-1)![1]
}
export function sample(table:Float32Array,n:number,r:number,g:number,b:number,out:number[]){
 const x=unit(r)*(n-1),y=unit(g)*(n-1),z=unit(b)*(n-1),l=Math.min(n-2,x|0),m=Math.min(n-2,y|0),h=Math.min(n-2,z|0)
 const u=x-l,v=y-m,w=z-h,stride=n*3,page=n*stride
 const k=(l+m*n+h*n*n)*3
 for(let c=0;c<3;c++){
   const i=k+c,j=i+page
   const v0=(table[i]*(1-u)+table[i+3]*u)*(1-v)+(table[i+stride]*(1-u)+table[i+stride+3]*u)*v
   const v1=(table[j]*(1-u)+table[j+3]*u)*(1-v)+(table[j+stride]*(1-u)+table[j+stride+3]*u)*v
   out[c]=v0*(1-w)+v1*w
 }
 return out
}
export const GRID=17
export const gradeGrid=(c:Clip)=>c.grade?.secondary||c.grade?.lut?33:GRID
// Only a live editor draft can show the key instead of the graded picture.
export const previewKey=Symbol('qualifier-view')
export type PreviewGrade=Clip&{[previewKey]?:number}
function table(fn:(r:number,g:number,b:number)=>number[],size:number){
 const values=new Float32Array(size**3*3)
 let i=0
 for(let b=0;b<size;b++)for(let g=0;g<size;g++)for(let r=0;r<size;r++){
   const c=fn(r/(size-1),g/(size-1),b/(size-1))
   values[i++]=unit(c[0]);values[i++]=unit(c[1]);values[i++]=unit(c[2])
 }
 return values
}
export function parseCube(name:string,raw:string):ColorCube{
 const lower=[0,0,0],upper=[1,1,1]
 let n=0,i=0,a:Float32Array|undefined
 for(const line of raw.split(/\r?\n/)){
   const s=line.replace(/#.*/,'').trim();if(!s||/^TITLE\b/i.test(s))continue
   const [first,...tail]=s.split(/\s+/)
   if(first==='LUT_3D_SIZE'){
     n=Number(tail[0]);assert(!a&&Number.isInteger(n)&&n>=2&&n<=129,'支持 2 至 129 阶的 3D CUBE 调色表')
     a=new Float32Array(3*n*n*n)
   }else if(first==='DOMAIN_MIN'||first==='DOMAIN_MAX'){
     const cols=tail.map(Number)
     assert(cols.length===3&&cols.every(Number.isFinite),'调色表颜色范围无效')
     const row=first.endsWith('MIN')?lower:upper
     cols.forEach((x,i)=>row[i]=x)
   }else{
     const rgb=[first,...tail].map(Number)
     if(!a||rgb.length!==3||i+3>a.length||!rgb.every(Number.isFinite))throw Error('无法读取该 3D CUBE，请检查文件类型和内容')
     for(const value of rgb)a[i++]=value
   }
 }
 if(!a||i!==a.length||!upper.every((x,i)=>x>lower[i]))throw Error('调色表数据不完整或范围无效')
 const size=Math.min(33,n),out=[0,0,0]
 const src=a
 const values=table((r,g,b)=>sample(src,n,(r-lower[0])/(upper[0]-lower[0]),(g-lower[1])/(upper[1]-lower[1]),(b-lower[2])/(upper[2]-lower[2]),out),size)
 const bytes=new Uint16Array(values.length)
 for(let i=0;i<bytes.length;i++)bytes[i]=Math.round(values[i]*65535)
 return {name:name.slice(0,100),size,data:Buffer.from(bytes.buffer).toString('base64')}
}
export function buildGrade(c:PreviewGrade,p:Project,n=gradeGrid(c)){
 const grade=c.grade||flat,m=grade.curves
 const user=grade.lut&&p.luts?.[grade.lut]
 let data:Float32Array|undefined
 if(user){
   const str=atob(user.data)
   data=new Float32Array(str.length/2)
   for(let i=0;i<data.length;i++)data[i]=(str.charCodeAt(i*2)+(str.charCodeAt(i*2+1)<<8))/65535
 }
 const hue=c.hue*Math.PI/180,hcos=Math.cos(hue),hsin=Math.sin(hue)
 const ev=2**grade.exposure*c.brightness
 const red=ev*(1+.34*grade.warmth+.09*grade.tint),green=ev*(1-.22*grade.tint),blue=ev*(1-.34*grade.warmth+.08*grade.tint)
 const second=secondaryProcessor(grade.secondary,c[previewKey])
 const a=c[previewKey]==null?grade.amount:1,out=[0,0,0],dst=[0,0,0]
 const finish=(x:number,ch:Channel)=>{const val=unit((x-.5)*c.contrast+.5)
   const cr=curveAt(m.master,Math.pow(val,1/grade.gamma))
   return curveAt(m[ch],cr)*(1-grade.fade*.55)+.32*grade.fade
 }
 return table((r,g,b)=>{
   const R=r*red,G=g*green,B=b*blue
   const y=.2126*R+.7152*G+.0722*B,l=unit(y),s=1-l
   const lift=(grade.shadows*s+grade.highlights*l)*l*s*1.85+grade.blacks*s**4*.4+grade.whites*l**4*.4
   const sat=c.saturation*(1+grade.vibrance*(1-unit(Math.max(R,G,B)-Math.min(R,G,B))))
   const u=(B-y)/1.8556,v=(R-y)/1.5748,rr=1.5748*(v*hcos+u*hsin),bb=1.8556*(u*hcos-v*hsin)
   const newR=finish(y+lift+rr*sat,'red'),newB=finish(y+lift+bb*sat,'blue'),newG=finish(y+lift-(.2126*rr+.0722*bb)/.7152*sat,'green')
   if(user&&data)sample(data,user.size,newR,newG,newB,dst)
   else{dst[0]=newR;dst[1]=newG;dst[2]=newB}
   second?.(dst,r,g,b)
   out[0]=r+(dst[0]-r)*a;out[1]=g+(dst[1]-g)*a;out[2]=b+(dst[2]-b)*a
   return out
 },n)
}
