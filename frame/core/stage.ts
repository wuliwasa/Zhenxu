/** A portable, data-only motion graphics composition. Authored in design
 * units (short side 1080) and integer frames. No script or external references. */
import {assert,clamp,easing,sliceEase,type Ease} from './model'
import type {ShapeKey} from './morph'
import {type Lettering,validLettering} from './path-type'
export const glyphs={ellipse:'椭圆',rect:'矩形',poly:'多边形',star:'星形',line:'直线',path:'自由曲线'}
export const grains={soft:'柔光',disk:'圆点',glint:'闪星',spark:'火花',line:'雨线',paper:'彩纸',leaf:'叶片',snow:'雪晶',ring:'圆环',mist:'光斑'}
export const emitters={point:'点',box:'矩形区域',line:'直线',circle:'椭圆环'}
export const composites={'source-over':'正常',lighter:'相加',screen:'滤色',multiply:'正片叠底','destination-out':'擦除','source-atop':'保留底层轮廓'}
export type Pose={f:number;x:number;y:number;rot:number;scale:number;alpha:number;start:number;end:number;offset:number;ease?:Ease}
export const poseFields=['x','y','rot','scale','alpha','start','end','offset'] as const
export type Swatch=[string,...string[]]
export type Common={name:string;hidden:boolean;locked:boolean;mix:keyof typeof composites;first:number;len:number;keys:Pose[];colors:Swatch;w:number;h:number}
export type Knot={x:number;y:number;ax:number;ay:number;bx:number;by:number}
export type Vector=Common&{
 type:'shape';glyph:keyof typeof glyphs;closed:boolean;knots:Knot[];morph?:ShapeKey[];lettering?:Lettering;sides:number;inner:number;round:number
 fill:number;angle:number;stroke:string;weight:number;dash:number;gap:number;join:'miter'|'round'|'bevel'
 copies:number;dx:number;dy:number;dr:number;ds:number;da:number;delay:number;cx:number;cy:number
}
export type Emitter=Common&{
 type:'emitter';seed:number;area:keyof typeof emitters;grain:keyof typeof grains
 count:number;burst:boolean;warm:boolean;life:number;vary:number;speed:number;scatter:number;heading:number;arc:number
 gx:number;gy:number;drag:number;noise:number;frequency:number;spin:number;size:number;final:number;spread:number;shimmer:number;trail:number
 fadeIn:number;fadeOut:number;glow:number;depth:number;shift:boolean;floor:number;bounce:number
}
export type Element=Vector|Emitter
export type Program={version:1;name:string;w:number;h:number;fps:number;frames:number;layers:Element[]}
export const stageSize=(d:{w:number;h:number})=>({w:1080*d.w/Math.min(d.w,d.h),h:1080*d.h/Math.min(d.w,d.h)})
export const pose=(f=0,patch:Partial<Pose>={}):Pose=>({x:.5,y:.5,rot:0,alpha:1,scale:1,start:0,end:1,offset:0,...patch,f})
export function sample(keys:Pose[],f:number):Pose{
 if(keys.length<=1||f<=keys[0].f)return keys[0]
 const last=keys.at(-1)!
 if(f>=last.f)return last
 let lo=0,hi=keys.length-1
 while(hi-lo>1){const i=lo+hi>>1;if(keys[i].f>f)hi=i;else lo=i}
 const a=keys[lo],b=keys[hi]
 if(a.f===f)return a
 const t=(f-a.f)/(b.f-a.f),w=easing(a.ease,t)
 const k=pose(f)
 for(const prop of poseFields)k[prop]=a[prop]+(b[prop]-a[prop])*w
 if(a.ease)k.ease=sliceEase(a.ease,t,1)
 return k
}
export function keyOn(row:Element,f:number,patch:Partial<Pose>={}){
 f=clamp(Math.round(f),0,row.len-1)
 const points=row.keys.map(k=>({...k}))
 const key={...sample(points,f),...patch,f}
 const i=points.findIndex(k=>k.f>=f)
 if(i<0)points.push(key)
 else if(points[i].f===f)points[i]=key
 else{
   if(i>0){
     const prev=points[i-1]
     if(prev.ease)prev.ease=sliceEase(prev.ease,0,(f-prev.f)/(points[i].f-prev.f))
   }
   points.splice(i,0,key)
 }
 return points
}
const common=(len:number):Common=>({name:'图层',hidden:false,locked:false,first:0,len,mix:'source-over',keys:[pose()],colors:['#71ffcf','#399cfc'],w:580,h:360})
export function knot(x:number,y:number,bx=0,by=0):Knot{return {x,y,ax:-bx,ay:-by,bx,by}}
export function vector(len:number,glyph:Vector['glyph']='path',patch:Partial<Vector>={}):Vector{
 return {...common(len),name:glyphs[glyph],type:'shape',glyph,closed:false,knots:[knot(.02,.77,.12,0),knot(.32,.36,.07,-.3),knot(.65,.62,.13,-.1),knot(.99,.02,.1,0)],
  sides:5,inner:.47,round:40,fill:0,angle:0,stroke:'#ffdf8d',weight:11,dash:0,gap:0,join:'round',
  copies:1,dx:0,dy:0,dr:0,ds:1,da:1,delay:0,cx:0,cy:0,...patch}
}
export function emitter(len:number,grain:Emitter['grain']='soft',patch:Partial<Emitter>={}):Emitter{
 return {...common(len),type:'emitter',name:grains[grain],seed:3582,area:'box',grain,w:2100,h:1800,colors:['#fff2c6','#ffc56d','#ed9d56'],
    count:78,burst:false,warm:true,life:4.5,vary:.3,speed:94,scatter:.48,heading:-90,arc:34,gx:0,gy:0,drag:.1,
    noise:38,frequency:.36,spin:0,size:8,final:.46,spread:.55,shimmer:.53,trail:0,fadeIn:.16,fadeOut:.34,glow:.65,
    depth:.42,shift:false,floor:1,bounce:0,...patch}
}
export function retimeLayer(row:Element,len:number){
 const factor=(len-1)/Math.max(1,row.len-1)
 const byFrame=new Map(row.keys.map(k=>{const f=Math.round(k.f*factor);return [f,{...k,f}]}))
 const result:Element={...row,len,keys:[...byFrame.values()]}
 if(row.type==='shape'&&row.morph&&result.type==='shape'){
   const morph=[...new Map(row.morph.map(k=>{const f=Math.round(k.f*factor);return [f,{...k,f}]})).values()]
   return {...result,morph,knots:morph[0]?.knots||row.knots}
 }
 return result
}
export function stretch(d:Program,frames:number){
 const factor=frames/d.frames
 return {...d,frames,layers:d.layers.map(layer=>{
    const first=clamp(Math.round(layer.first*factor),0,frames-1)
    return {...retimeLayer(layer,clamp(Math.round(layer.len*factor),1,frames-first)),first}
 })}
}
const between=(x:any,l:number,h:number)=>Number.isFinite(x)&&x>=l&&x<=h
const integer=(x:any,l:number,h:number)=>Number.isInteger(x)&&between(x,l,h)
const color=(t:any)=>typeof t==='string'&&/^#[a-fA-F0-9]{6}$/.test(t)
const label=(t:any)=>typeof t==='string'&&t.length<=90&&!/[\\/\x00-\x1f]/.test(t)
const fields=(x:any,limits:Record<string,number[]>)=>Object.entries(limits).every(([k,[lo,hi]])=>between(x[k],lo,hi))
const validEase=(e:Ease|undefined)=>e==null||e==='hold'||Array.isArray(e)&&e.length===2&&e.every(x=>between(x,0,1))
const validKnot=(q:Knot)=>!!q&&fields(q,{x:[-5,6],y:[-5,6],ax:[-5,5],ay:[-5,5],bx:[-5,5],by:[-5,5]})
const keyLimits={x:[-4,5],y:[-4,5],rot:[-36000,36000],scale:[0,20],alpha:[0,1],start:[0,1],end:[0,1],offset:[-100,100]}
export function validStage(d:Program){
 if(!d||!label(d.name)||d.version!==1||!integer(d.w,2,8192)||!integer(d.h,2,8192)||d.w*d.h>18000000||!between(d.fps,1,240)||!integer(d.frames,1,21600)||!Array.isArray(d.layers)||!integer(d.layers.length,1,32))return false
 let total=0,overdraw=0,vertices=0,glyphCount=0
 for(const a of d.layers){
   if(!a||!label(a.name)||typeof a.hidden!=='boolean'||typeof a.locked!=='boolean'||typeof a.mix!=='string'||!Object.hasOwn(composites,a.mix)||
     !integer(a.first,0,d.frames-1)||!integer(a.len,1,d.frames-a.first)||!between(a.w,0,12000)||!between(a.h,0,12000)||
     !Array.isArray(a.colors)||!integer(a.colors.length,1,8)||!a.colors.every(color)||!Array.isArray(a.keys)||!integer(a.keys.length,1,800)||
     !a.keys.every((k,i)=>k&&integer(k.f,0,a.len-1)&&(!i||a.keys[i-1].f<k.f)&&fields(k,keyLimits)&&validEase(k.ease)))return false
   if(a.type==='emitter'){
     if(!Object.hasOwn(emitters,a.area)||!Object.hasOwn(grains,a.grain)||typeof a.area!=='string'||typeof a.grain!=='string'||!integer(a.seed,0,2147483647)||
       !integer(a.count,1,4000)||![a.burst,a.warm,a.shift].every(v=>typeof v==='boolean')||!fields(a,{
        life:[.01,60],vary:[0,.95],speed:[0,8000],scatter:[0,1],heading:[-720,720],arc:[0,360],gx:[-8000,8000],gy:[-8000,8000],drag:[0,18],
        noise:[0,3000],frequency:[0,30],spin:[-7200,7200],size:[.1,1800],final:[0,15],spread:[0,1],shimmer:[0,1],trail:[0,5],
        fadeIn:[0,1],fadeOut:[0,1],glow:[0,1],depth:[0,1],floor:[0,2],bounce:[0,1]
       }))return false
     const count=a.burst?a.count:Math.min(a.count*a.life*(1+a.vary),8000)
     total+=count
     const size=a.size*Math.max(1,a.final)*a.keys.reduce((max,k)=>Math.max(k.scale,max),.1)*(1+4*a.glow)
     overdraw+=count*size*size
   }else if(a.type==='shape'){
     if(typeof a.glyph!=='string'||!Object.hasOwn(glyphs,a.glyph)||!color(a.stroke)||!['round','miter','bevel'].includes(a.join)||
       !integer(a.sides,3,96)||!integer(a.copies,1,160)||!integer(a.delay,-3600,3600)||typeof a.closed!=='boolean'||!Array.isArray(a.knots)||
       !integer(a.knots.length,2,128)||!a.knots.every(validKnot)||
       !fields(a,{inner:[0,1],round:[0,5000],fill:[0,1],angle:[-720,720],weight:[0,2000],dash:[0,2000],gap:[0,2000],dx:[-8000,8000],dy:[-8000,8000],dr:[-3600,3600],ds:[0,4],da:[0,1],cx:[-8000,8000],cy:[-8000,8000]}))return false
     if(a.morph!==undefined){
       const keys=a.morph
       if(!Array.isArray(keys)||!integer(keys.length,1,256)||!keys.every((k,i)=>k&&integer(k.f,0,a.len-1)&&(!i||k.f>keys[i-1].f)&&validEase(k.ease)&&Array.isArray(k.knots)&&k.knots.length===a.knots.length&&k.knots.every(validKnot)))return false
       vertices+=a.knots.length*keys.length
     }
     if(a.lettering!==undefined){
       if(!validLettering(a.lettering))return false
       glyphCount+=a.lettering.text.length*a.copies
     }
     total+=a.copies*(a.glyph==='path'?a.knots.length:2)
   }else return false
 }
 return vertices<=64000&&glyphCount<=4000&&total<=45000&&overdraw<=550e6
}
export function stageDimensions(w:number,h:number,quality:number){
 const k=Math.min(1,quality>0?quality/Math.min(w,h):1,8192/Math.max(w,h),Math.sqrt(18000000/(w*h)))
 return {w:Math.max(2,Math.floor(w*k/2)*2),h:Math.max(2,Math.floor(h*k/2)*2)}
}
