
import {type Clip,type Asset,dimensions,clamp} from '../core/model'
import {curved,extrema} from '../core/curve-math'
import {exposure,motionOn} from '../core/shutter'

import {placeDeep} from './depth'
const v=(n:number)=>String(+n.toFixed(9))
export type Sweep=ReturnType<typeof sweep>
/** One prefiltered source frame feeds all temporal transform samples. The integration
 * window is bounded within the clip, and cannot reach another shot or audio stream. */
export function sweep(c:Clip,a:Asset,w:number,h:number,base:number,count:number,rate:number,time:number){
 if(!motionOn(c))return
 const z=c.shutter!,n=z.samples
 const {begin,step}=exposure(z)
 const tick=(index:string)=>`clip(${base}+floor(${index}/${n})+(${v(begin)})+mod(${index},${n})*${v(step)},0,${c.len-1})`
 const speed=rate*n
 const fps=speed+'/'+time
 const frames=count*n
 const dim=dimensions(c,a,w,h)
 const keys=c.keys.length?c.keys:[{...c,f:0}]
 const radius=(keys.some(k=>k.rotation)||curved(keys,'rotation'))?Math.hypot(dim.w,dim.h):0,scale=extrema(keys,'scale').hi
 const rx=(radius||dim.w)*scale*.5+6,ry=(radius||dim.h)*scale*.5+6
 const xs=Object.values(extrema(keys,'x')).map(n=>w*n),ys=Object.values(extrema(keys,'y')).map(n=>h*n)
 const left=(c.inFx==='slide'&&c.fadeIn?0:clamp(2*Math.floor((Math.min(...xs)-rx)/2),0,w-2))
 const right=(c.outFx==='slide'&&c.fadeOut?w:clamp(2*Math.ceil((Math.max(...xs)+rx)/2),left+2,w))
 const top=clamp(2*Math.floor((Math.min(...ys)-ry)/2),0,h-2)
 const bottom=clamp(2*Math.ceil((Math.max(...ys)+ry)/2),top+2,h)
 const tw=right-left,th=bottom-top
 return {n,frames,fps,rate,time,left,top,tw,th,tick,
   expand:['tpad=stop_mode=clone:stop=1',`fps=${fps}:round=near:start_time=0`,`trim=end_frame=${frames}`,'setpts=N']}
}
export function expose(filters:string[],z:NonNullable<Sweep>,pic:string,x:string,y:string,w:number,h:number,at:number,deep=false){
 const {fps,frames,n,time,rate,left,top,tw,th}=z
 const overlay=`x='round((${x})*${w}-${left}-overlay_w/2)':y='round((${y})*${h}-${top}-overlay_h/2)':eval=frame:eof_action=pass:repeatlast=0`
 const weights=Array(n).fill('1').join(' ')
 const mode=!deep&&tw*th*n>56e6?'gbrap':'gbrap16le'
 let source=`[${pic}Air][${pic}]overlay=${overlay}:format=rgb,`
 if(deep)source='['+placeDeep(filters,pic,overlay,tw,th,fps,frames,pic+'Sweep')+']'
 else filters.push(`color=c=black@0:s=${tw}x${th}:r=${fps},format=rgba,trim=end_frame=${frames},setpts=N[${pic}Air]`)
 // Premultiplication keeps the color of partially covered pixels; the sum never includes
 // the background. Select exactly one integrated exposure per set of transform samples.
 filters.push(`${source}format=${mode},premultiply=inplace=1:planes=7,tmix=frames=${n}:weights='${weights}',select='eq(mod(n+1,${n}),0)',unpremultiply=inplace=1:planes=7,format=${deep?'gbrap16le':'gbrap'},scale=out_color_matrix=bt709:out_range=tv,format=${deep?'yuva444p10le':'yuva444p'},setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=limited,settb=${time}/${rate},setpts=N+${at}[${pic}Exposure]`)
 return {pic:pic+'Exposure',overlay:`x=${left}:y=${top}:eof_action=pass:repeatlast=0:enable='between(n,${at},${at+frames/n-1})'`}
}
