
import {promises as fs} from 'node:fs'
import path from 'node:path'
import type {Mask,FramePosition} from '../core/model'
import {maskOffset} from '../core/mask'
import {exists,shortHash} from './system'
import {processTask} from './tracking'
import {addAlpha,grayFrom8} from './depth'
const n=(v:number)=>String(+v.toFixed(6))
export function maskExpression(m:Mask,key:'x'|'y',f:string,base:number,length:number){
 const p=m.path||[]
 if(!p.length)return n(m[key])
 const at=base+length
 const list=[maskOffset(p,base),...p.filter(x=>x.f>base&&x.f<at),maskOffset(p,at)]
 let expr=n(m[key]+list.at(-1)![key])
 for(let j=list.length-2;j>=0;j--){
   const a=list[j],b=list[j+1],delta=b[key]-a[key]
   const v=delta?`(${n(m[key]+a[key])}+${n(delta/(b.f-a.f))}*(${f}-${a.f}))`:n(m[key]+a[key])
   expr=`if(lt(${f},${b.f}),${v},${expr})`
 }
 return expr
}
/** Rasterize the local matte once, then move it at the composition rate. */
export async function matteGraph(m:Mask,width:number,height:number,fps:string,count:number,base:number,dir:string,k:number,full=false,deep=false){
 const mag=Math.min(1,1280/Math.max(width,height))
 const w=Math.max(8,Math.round(width*mag/2)*2),h=Math.max(8,Math.round(height*mag/2)*2)
 const mw=Math.max(2,Math.round(w*m.w/2)*2),mh=Math.max(2,Math.round(h*m.h/2)*2)
 const settings={shape:m.shape,points:m.points,feather:m.feather}
 const key='mask-'+shortHash(JSON.stringify([mw,mh,settings]))+'.pgm',file=path.join(dir,key)
 if(!await exists(file)){
   const raw=await processTask<Uint8Array>({mode:'matte',mask:settings,w:mw,h:mh})
   await fs.writeFile(file,Buffer.concat([Buffer.from(`P5\n${mw} ${mh}\n255\n`),raw]))
 }
 const name=(v:string)=>'[z'+k+v+']'
 const f=`(t*(${fps})+${base})`
 const x=maskExpression(m,'x',f,base,count),y=maskExpression(m,'y',f,base,count)
 return [`split${name('rgba')}${name('coverage')}`,
  `${name('coverage')}alphaextract${name('alpha')}`,
  `${name('rgba')}format=${deep?'yuv444p10le':full?'yuv444p':'yuv420p'}${name('opaque')}`,
  `color=black:s=${w}x${h}:r=${fps},format=yuv444p,trim=end_frame=${count},setpts=PTS-STARTPTS${name('bg')}`,
  `movie=filename=${key}:dec_threads=1,format=gray,scale=in_range=full:out_range=tv,format=yuv444p,setsar=1,setpts=PTS-STARTPTS${name('patch')}`,
  `${name('bg')}${name('patch')}overlay=x='round((${x})*main_w-overlay_w/2)':y='round((${y})*main_h-overlay_h/2)':format=yuv444:eval=frame:repeatlast=1,scale=${width}:${height}:flags=bilinear:in_range=tv:out_range=full,format=gray${m.inverse?',negate':''}${grayFrom8(deep)}${name('mask')}`,
  `${name('alpha')}${name('mask')}blend=all_mode=multiply:shortest=1${name('product')}`,
  addAlpha(name('opaque'),name('product'),deep)
 ].join(';')
}
