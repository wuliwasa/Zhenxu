/**
 * Evaluate invariant mattes once at layer resolution. For keyframed opacity
 * evaluate a single 2x2 coverage tile per frame. Keep luma and chroma untouched.
 */
import {addAlpha} from './depth'
const axis=(fps:string)=>fps.split('/').reverse().join('/')
export function repeatFrame(count:number,fps:string){
 return 'trim=end_frame=1,tpad=stop_mode=clone:stop='+(count-1)+',settb='+axis(fps)+',setpts=N'
}
export function coveragePass(label:string,mask:string,expression:string,w:number,h:number,fps:string,count:number,deep=false){
 const l=(part:string)=>'[am'+label+part+']'
 const filters=[
    'split'+l('rgb')+l('cov'),
    l('cov')+'alphaextract,scale=in_range=full:out_range=full,format=gray16le'+l('a')
 ]
 const constant=(v:string)=>`geq=lum='round(65535*(${v}))':i=nearest`
 if(mask)filters.push(`color=black:s=${w}x${h}:r=${fps},format=gray16le,trim=end_frame=1,${constant(mask)},${repeatFrame(count,fps)}`+l('mask'))
 if(expression)filters.push(`color=black:s=2x2:r=${fps},format=gray16le,trim=end_frame=${count},${constant(expression)},scale=${w}:${h}:flags=neighbor:in_range=full:out_range=full,format=gray16le,settb=${axis(fps)},setpts=N`+l('key'))
 // A zero background with maskedmerge computes a rounded 16-bit product,
 // including exactly 65535 for two opaque inputs. Quantize only at the end.
 const stack=!!(mask&&expression)
 const zero=`color=black:s=${w}x${h}:r=${fps},format=gray16le,trim=end_frame=1,lut=y=0,${repeatFrame(count,fps)}`
 const merge='maskedmerge=planes=1'
 filters.push(zero+(stack?',split'+l('empty')+l('zero'):l('zero')))
 if(stack)filters.push(l('empty')+l('mask')+l('key')+merge+l('matte'))
 const matte=l(stack?'matte':mask?'mask':'key')
 const final=deep?'':",lut=y='floor(val/257)*256',scale=flags=neighbor:sws_dither=0:in_range=full:out_range=full,format=gray"
 filters.push(l('zero')+l('a')+matte+merge+final+l('out'),addAlpha(l('rgb'),l('out'),deep))
 return filters.join(';')
}
export function spatialPass(label:string,expr:string,when='',deep=false){
 const l=(part:string)=>'[sm'+label+part+']'
 return ['split'+l('rgb')+l('cov'),l('cov')+`alphaextract,geq=lum='lum(X,Y)*(${expr})':i=nearest`+(when?`:enable='${when}'`:'')+l('a'),addAlpha(l('rgb'),l('a'),deep)].join(';')
}
