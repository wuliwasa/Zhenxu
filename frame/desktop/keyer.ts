
import {promises as f} from 'node:fs'
import path from 'node:path'
import {type Keyer,keyId,keyEdges} from '../core/keyer'
import {exists,shortHash} from './system'
import {processTask} from './tracking'
import {addAlpha} from './depth'
export async function keyFilter(k:Keyer,dir:string,h:number,tag:string,deep=false){
 const hash='key'+shortHash(keyId(k)),gray=hash+'.cube',paint=hash+'-clr.cube'
 const cleanup=!!k.spill&&!k.invert&&k.space!=='luma'
 if(!await exists(path.join(dir,gray))||cleanup&&!await exists(path.join(dir,paint))){
   const res=await processTask<{matte:string;color:string}>({mode:'key',k})
   await f.writeFile(path.join(dir,gray),res.matte)
   if(res.color)await f.writeFile(path.join(dir,paint),res.color)
 }
 const {radius,blur}=keyEdges(k,h)
 const edge:string[]=Array.from({length:Math.abs(radius)},()=>radius<0?'erosion':'dilation')
 if(blur>.16)edge.push('gblur=sigma='+blur.toFixed(4))
 const label=(s:string)=>'['+tag+'ck'+s+']'
 const base=deep?'format=gbrp16le':'format=gbrp',rgba=deep?'format=gbrap16le':'format=gbrap'
 const matte=[base,'lut3d=file='+gray+':interp=trilinear',base,'extractplanes=r',...edge]
 const color=cleanup?base+',lut3d=file='+paint+':interp=trilinear,'+base:base
 return [
   rgba+',split=3'+label('src')+label('opacity')+label('key'),
   label('key')+matte.join(',')+label('matte'),
   label('opacity')+'alphaextract'+label('old'),
   label('matte')+label('old')+'blend=all_mode=multiply:shortest=1'+label('new'),
   label('src')+color+label('paint'),
   addAlpha(label('paint'),label('new'),deep,true)+','+rgba
 ].join(';')
}
