
import {promises as f} from 'node:fs'
import path from 'node:path'
import {Clip,Project,clamp} from '../core/model'
import {areaGraph} from './regions'
import {keyFilter} from './keyer'
import {processTask} from './tracking'
import {cubeText} from '../core/profile'
import {level} from '../core/envelope'
import {hasGrade,buildGrade,gradeId,gradeGrid,type Effect} from '../core/looks'
import {exists,shortHash} from './system'
import {addAlpha,masterStamp,plate,placeDeep,overDeep} from './depth'
const n=(v:number)=>String(+v.toFixed(7))
export async function renderGrade(p:Project,c:Clip,dir:string){
 const id=shortHash(gradeId(c)),file='grade-'+id+'.cube',target=path.join(dir,file)
 if(!await exists(target)){
   const size=gradeGrid(c)
   const table=size>17?await processTask<string>({mode:'grade',clip:c,luts:c.grade?.lut?{[c.grade.lut]:p.luts?.[c.grade.lut]}:{},n:size}):cubeText(c,p,size)
   await f.writeFile(target,table)
 }
 return file
}
/** A tiny per-frame matte carries the interpolation, avoiding per-pixel evaluation of a cubic. */
function amountExpr(e:Effect,base:number,count:number){
 const keys=e.keys
 if(!keys?.length||count<=1)return n(level(e,base))
 let text=n(level(e,base+count-1))
 for(let i=keys.length-2;i>=0;i--){
   const a=keys[i],b=keys[i+1]
   if(b.f<=base||a.f>base+count-1)continue
   const v=`(max(0,N+${base-a.f})/${b.f-a.f})`
   const ease=a.ease==='hold'?'0':a.ease?`(${v}*(${n(3*a.ease[0])}+${v}*(${n(3*a.ease[1]-6*a.ease[0])}+${v}*${n(1+3*a.ease[0]-3*a.ease[1])})))`:v
   text=`if(lt(N,${b.f-base}),${n(a.v)}+${n(b.v-a.v)}*${ease},${text})`
 }
 return text
}
export async function lookFilters(p:Project,c:Clip,dir:string,h:number,pixelW:number,pixelH:number,tag:string,base:number,count:number,fps:string,deep=false){
 const pixels=deep?'gbrap16le':'gbrap'
 const fx:string[]=[]
 const grade=hasGrade(c),effects=c.effects?.filter(e=>!e.off&&e.amount>0)||[]
 if(c.keyer?.enabled){
    fx.push(await keyFilter(c.keyer,dir,h,tag,deep))
 }
 if(grade||effects.length)fx.push('format='+pixels)
 if(grade)fx.push('lut3d=file='+await renderGrade(p,c,dir)+':interp=trilinear')
 for(const [i,e] of effects.entries()){
  const a=e.amount,lab=tag+'x'+i,start=fx.length,weight=amountExpr(e,base,count)
  if(weight==='0')continue
  switch(e.kind){
   case 'cover':fx.push('lutrgb='+['r','g','b'].map(x=>x+'=val*'+n(1-a)).join(':'));break
   case 'frost':fx.push('gblur=sigma='+n(Math.max(.1,a*48*h/1080))+':planes=7:steps=3');break
   case 'sharpen':fx.push((deep?'scale=out_color_matrix=bt709:out_range=tv,format=yuva444p10le,'+masterStamp+',':'')+'unsharp=5:5:'+n(2.5*a)+(deep?',format='+pixels:''));break
   case 'mosaic':{
     const size=Math.min(Math.max(2,Math.round((2+62*a)*h/1080)),Math.max(1,Math.min(pixelH,pixelW)))
     fx.push('pixelize=w='+size+':h='+size+':mode=avg');break
   }
   case 'fringe':{
     const x=Math.min(255,Math.max(1,Math.round(a*40*h/1080)))
     fx.push('rgbashift=rh='+x+':bh=-'+x+':edge=smear');break
   }
   case 'grain':fx.push(`noise=c0s=${Math.round(a*36)}:c1s=${Math.round(a*36)}:c2s=${Math.round(a*36)}:allf=t+u:all_seed=423`);break
   case 'vignette':{
     const v=`pow(max(0,cos(hypot(X-W/2,Y-H/2)/hypot(W/2,H/2)*${n(a*1.45)})),4)`
     fx.push(deep?darken(lab,v,pixelW,pixelH,fps,count):'vignette=angle='+n(a*1.45)+':dither=0');break
   }
   case 'lens':fx.push('lenscorrection=k1='+n(a*.65)+':k2=0:i=bilinear:fc=black@0');break
   case 'scan':{
    const step=Math.max(3,Math.round(6*h/1080))
    fx.push(deep?darken(lab,`if(eq(mod(Y,${step}),0)+eq(X,0),${n(1-a)},1)`,pixelW,pixelH,fps,count):`drawgrid=width=0:height=${step}:thickness=1:color=black@${n(a)}`);break
   }
   case 'glow':{
    fx.push(`split=2[${lab}base][${lab}blur];[${lab}blur]gblur=sigma=${n(18*h/1080)}:planes=7[${lab}soft];[${lab}base][${lab}soft]blend=all_mode=screen:all_opacity=${n(a*.72)}:c3_mode=normal`)
    break
   }
   case 'mirror':{
     const expr=`if(gte(X,W*${n(1-a*.5)}),max(0,2*W*${n(1-a*.5)}-1-X),X)`
     fx.push('geq='+['r','g','b','alpha'].map(k=>`${k==='alpha'?'a':k}='${k}(${expr},Y)'`).join(':')+':interpolation=nearest');break
   }
   case 'emboss':{
     fx.push(`split=2[${lab}base][${lab}edge];[${lab}edge]convolution=0m='-2 -1 0 -1 1 1 0 1 2':1m='-2 -1 0 -1 1 1 0 1 2':2m='-2 -1 0 -1 1 1 0 1 2'[${lab}relief];[${lab}base][${lab}relief]blend=all_mode=normal:all_opacity=${n(1-a)}`)
     break
   }
   case 'poster':case 'negative':{
     const colors=Math.max(1,Math.round(30*(1-a))+1)
     const v=e.kind==='negative'?`val*${n(1-a)}+(maxval-val)*${n(a)}`:`round(val/maxval*${colors})*maxval/${colors}`
     fx.push('lutrgb='+['r','g','b'].map(k=>k+"='"+v+"'").join(':'));break
   }
  }
  if(e.regions){
      const filter=fx.splice(start).join(',')
      const mask=await areaGraph(e.regions,c,pixelW,pixelH,fps,base,count,dir,deep)
      fx.push(`split=2[${lab}Ra][${lab}Ri];[${lab}Ri]${filter},format=${pixels}[${lab}Rb];${mask}[${lab}Rm];[${lab}Ra][${lab}Rb][${lab}Rm]maskedmerge=planes=7`)
  }
  if(weight!=='1'){
    const filter=fx.splice(start).join(',')
    const src=`split=2[${lab}A][${lab}in];[${lab}in]${filter},format=${pixels}[${lab}B]`
    if(!weight.includes('if')){
      fx.push(`${src};[${lab}B][${lab}A]blend=all_mode=normal:all_opacity=${weight}:shortest=1`)
    }else{
      const pixel=`'round(${deep?65535:255}*(${weight}))'`
      const mask=`color=black:s=2x2:r=${fps},format=${pixels},trim=end_frame=${count},geq=r=${pixel}:g=${pixel}:b=${pixel}:a=${pixel},scale=${pixelW}:${pixelH}:flags=neighbor,format=${pixels}[${lab}M]`
      fx.push(`${src};${mask};[${lab}A][${lab}B][${lab}M]maskedmerge=planes=15`)
    }
  }
 }
 return fx
}

/** Blend the two full RGB frames first and use the foreground alpha as coverage.
 * Outside the layer the original background is preserved, including with non-linear blend modes. */
export function compositeLayer(v:string,pic:string,out:string,c:Clip,overlay:string,w:number,h:number,fps:string,count:number,filters:string[],full=false,alpha=false,deep=false){
 const mode=c.blend||'normal'
 if(mode==='normal'&&deep&&alpha){
   const placed=placeDeep(filters,pic,overlay,w,h,fps,count,out+'Position')
   return overDeep(filters,v,placed,out)
 }
 if(mode==='normal'){filters.push(`[${v}][${pic}]overlay=${overlay}${deep?':format=yuv444p10':full?':format=yuv444':''}[${out}]`);return}
 if(deep)return masterBlend(v,pic,out,mode,overlay,w,h,fps,count,filters,alpha)
 const L=(id:string)=>'['+out+id+']'
 filters.push(`color=c=black@0:s=${w}x${h}:r=${fps},format=rgba,trim=end_frame=${count},setpts=PTS-STARTPTS${L('pad')}`)
 filters.push(`${L('pad')}[${pic}]overlay=${overlay}:format=rgb,format=rgba,split${L('face')}${L('coverage')}`)
 if(alpha){
   // With a translucent backdrop: interpolate the straight source colour and the blend
   // result by the background alpha before the final source-over composition.
   filters.push(`${L('coverage')}alphaextract${L('opacity')}`)
   filters.push(`[${v}]format=rgba,split=3${L('matte')}${L('under')}${L('dest')}`)
   filters.push(`${L('matte')}alphaextract,format=gbrp${L('baseAlpha')}`)
   filters.push(`${L('face')}format=gbrp,split${L('source')}${L('color')}`)
   filters.push(`${L('under')}format=gbrp${L('primary')}`)
   filters.push(`${L('primary')}${L('source')}blend=all_mode=${mode}:shortest=1${L('blended')}`)
   filters.push(`${L('color')}${L('blended')}${L('baseAlpha')}maskedmerge,format=rgb24${L('lit')}`)
   filters.push(`${L('lit')}${L('opacity')}alphamerge${L('placed')}`)
   filters.push(`${L('dest')}${L('placed')}overlay=format=rgb,scale=out_color_matrix=bt709:out_range=tv,format=yuva444p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=limited[${out}]`)
   return
 }
 filters.push(`${L('coverage')}alphaextract,format=gbrp${L('mask')}`)
 filters.push(`[${v}]format=gbrp,split${L('bg')}${L('remain')}`)
 filters.push(`${L('face')}format=gbrp${L('fg')}`)
 filters.push(`${L('bg')}${L('fg')}blend=all_mode=${mode}:shortest=1${L('mixed')}`)
 filters.push(`${L('remain')}${L('mixed')}${L('mask')}maskedmerge,scale=out_color_matrix=bt709:out_range=tv,format=${full?'yuv444p':'yuv420p'},setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=limited[${out}]`)
}

// The vignette and line patterns do not depend on the incoming colours.
// Build one 16-bit light field for the frame size and reuse it at every PTS.
function darken(tag:string,expr:string,w:number,h:number,fps:string,count:number){
 return `null[${tag}Prior];color=black:s=${w}x${h}:r=${fps},format=gray16le,trim=end_frame=1,geq=lum='round(65535*(${expr}))':i=nearest,format=gbrap16le[${tag}Falloff];[${tag}Prior][${tag}Falloff]blend=all_mode=multiply:c3_mode=normal:repeatlast=1`
}
function masterBlend(v:string,pic:string,out:string,mode:string,overlay:string,w:number,h:number,fps:string,count:number,filters:string[],alpha:boolean){
 const L=(k:string)=>'['+out+k+']'
 const convert='scale=out_color_matrix=bt709:out_range=tv,format='+(alpha?'yuva444p10le':'yuv444p10le')+','+masterStamp
 const positioned=placeDeep(filters,pic,overlay,w,h,fps,count,out+'Position')
 filters.push(`[${positioned}]split${L('face')}${L('coverage')}`)
 const stamp=`[${out}]`
 if(alpha){
   filters.push(L('coverage')+'alphaextract'+L('opacity'))
   filters.push(`[${v}]split=3${L('matte')}${L('under')}${L('dest')}`)
   filters.push(L('matte')+'alphaextract,format=gbrp16le'+L('baseAlpha'))
   filters.push(L('face')+'format=gbrp16le,split'+L('source')+L('color'))
   filters.push(L('under')+'format=gbrp16le'+L('primary'))
   filters.push(L('primary')+L('source')+'blend=all_mode='+mode+':shortest=1'+L('blended'))
   filters.push(L('color')+L('blended')+L('baseAlpha')+'maskedmerge,'+convert+L('lit'))
   filters.push(addAlpha(L('lit'),L('opacity'),true)+L('placed'))
   overDeep(filters,out+'dest',out+'placed',out)
 }else{
   filters.push(L('coverage')+'alphaextract,format=gbrp16le'+L('mask'))
   filters.push(`[${v}]format=gbrp16le,split${L('bg')}${L('remain')}`)
   filters.push(L('face')+'format=gbrp16le'+L('fg'))
   filters.push(L('bg')+L('fg')+'blend=all_mode='+mode+':shortest=1'+L('mixed'))
   filters.push(L('remain')+L('mixed')+L('mask')+'maskedmerge,'+convert+stamp)
 }
}
