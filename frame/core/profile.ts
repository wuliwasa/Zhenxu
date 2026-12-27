
import {type Match,type RGB} from './grading'
import {type Project,type Clip,clamp} from './model'
import {hasGrade,flat,buildGrade,gradeGrid,sample} from './looks'

export type Palette={points:number[];mean:number;u:number;v:number;spread:number;gray:RGB;confidence:number}
export function profile(frames:Uint8Array[],c:Clip,p:Project):Palette{
 const n=gradeGrid(c),map=hasGrade(c)?buildGrade(c,p,n):null,out=[0,0,0]
 let count=0,r0=0,g0=0,b0=0,wb=0,y0=0,u0=0,v0=0,d0=0,weight=0
 const hist=new Float64Array(512)
 for(const pixels of frames)for(let i=0;i<pixels.length;i+=4){
   if(pixels[i+3]<160)continue
   let r=pixels[i]/255,g=pixels[i+1]/255,b=pixels[i+2]/255
   if(map){sample(map,n,r,g,b,out);r=out[0];g=out[1];b=out[2]}
   const y=.2126*r+.7152*g+.0722*b,u=b-y,v=r-y
   if(y<=.02||y>=.994)continue
   const w=Math.min(1,y/.12,(1-y)/.11)
   count++;weight+=w;hist[Math.round(y*511)]+=w;y0+=w*y
   u0+=u*w;v0+=v*w;d0+=(u*u+v*v)*w
   const gray=Math.max(0,1-Math.hypot(u,v)/.24)**2*Math.min(1,y/.48)**2*w
   r0+=r*gray;g0+=g*gray;b0+=b*gray;wb+=gray
 }
 if(count<50||weight<10)throw Error('画面缺少有效像素，无法测量颜色')
 const mean=y0/weight,u=u0/weight,v=v0/weight,spread=Math.sqrt(Math.max(0,d0/weight-u*u-v*v))
 let area=0,index=0
 const points=[.035,.13,.29,.5,.71,.87,.965].map(q=>{
   while(index<511&&area+hist[index]<q*weight)area+=hist[index++]
   return index/511
 })
 return {points,mean,u,v,spread,gray:[r0/(wb||1),g0/(wb||1),b0/(wb||1)],confidence:wb/weight}
}
export function matchColors(a:Palette,ref:Palette,name:string,amount=.8,protect=true):Match{
 const factor=clamp((ref.spread+.05)/(a.spread+.05),.64,1.55)
 const gain=1+(factor-1)*Math.min(1,a.spread/.12)
 const u=clamp(ref.u-gain*a.u,-.2,.2),v=clamp(ref.v-gain*a.v,-.2,.2)
 return {name:name.slice(0,120),amount:clamp(amount,0,1),protect,from:a.points,to:ref.points,gain,u,v,mean:a.mean,spread:Math.min(a.spread,1)}
}
export function balance(gray:RGB){
 const [r,g,b]=gray
 if(Math.min(r,g,b)<.08)throw Error('取样太暗，请选中偏亮的灰色或白色区域')
 const warmth=clamp((b-r)/(.34*(r+b)),-1,1)
 const red=r*(1+.34*warmth),blue=b*(1-.34*warmth)
 const tint=clamp((g-(red+blue)/2)/(.22*g+.045*r+.04*b),-1,1)
 return {warmth,tint}
}
export function noMatch(c:Clip){
 const {grade:g}=c
 return g?.secondary?.match?{...c,grade:{...g,secondary:{...g.secondary,match:undefined}}}:c
}
export function matchPatch(c:Clip,match?:Match){
 const g=c.grade||flat
 return {grade:{...g,secondary:{...g.secondary,match}}}
}
export function cubeText(c:Clip,p:Project,size=gradeGrid(c)){
 const data=buildGrade(c,p,size)
 const lines=['LUT_3D_SIZE '+size]
 for(let i=0;i<data.length;i+=3)lines.push(data[i].toFixed(7)+' '+data[i+1].toFixed(7)+' '+data[i+2].toFixed(7))
 return lines.join('\n')+'\n'
}
