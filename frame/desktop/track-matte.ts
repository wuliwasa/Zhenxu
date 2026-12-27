import type {MatteMode} from '../core/model'
import {plate,addAlpha,placeDeep} from './depth'
export const blackPlane=plate
/** Build a full-frame coverage plane, including transparent pixels of the source.
 * One outlet per target clip avoids implicit filter graph fan-out. */
export function coverage(filters:string[],v:string,base:string,mode:MatteMode,uses:number,deep=false){
 const input=(k:string)=>'['+base+k+']'
 if(!uses){filters.push('['+v+']nullsink');return []}
 const outputs=Array.from({length:uses},(_,i)=>base+'Mask'+i)
 if(mode==='luma'||mode==='lumaInv'){
   const rgb=deep?'gbrp16le':'gbrp'
   filters.push(`[${v}]format=${deep?'gbrap16le':'gbrap'},split${input('A')}${input('B')}`)
   filters.push(input('A')+'alphaextract'+input('Alpha'))
   filters.push(input('B')+'format='+rgb+',colorchannelmixer=rr=0.2126:rg=0.7152:rb=0.0722,format='+rgb+',extractplanes=r'+input('Luma'))
   filters.push(input('Alpha')+input('Luma')+'blend=all_mode=multiply:shortest=1'+(deep?',scale=in_range=full:out_range=full,format=gray10le':'')+input('Mask'))
 }else filters.push('['+v+']alphaextract'+input('Mask'))
 const ops=[...(mode.endsWith('Inv')?['lut=y=negval']:[]),uses>1?'split='+uses:'null']
 filters.push(input('Mask')+ops.join(',')+outputs.map(x=>'['+x+']').join(''))
 return outputs
}
export function coverPicture(filters:string[],pic:string,mask:string,overlay:string,w:number,h:number,fps:string,count:number,deep=false){
 const tag=mask+'R'
 if(deep){
    const positioned=placeDeep(filters,pic,overlay,w,h,fps,count,tag+'Position')
    filters.push(`[${positioned}]split[${tag}Pixels][${tag}Original]`)
 }else{
    filters.push(blackPlane(w,h,fps,count,tag+'Pad'))
    filters.push(`[${tag}Pad][${pic}]overlay=${overlay}:format=yuv444,format=yuva444p,split[${tag}Pixels][${tag}Original]`)
 }
 filters.push(`[${tag}Original]alphaextract[${tag}Alpha]`)
 filters.push(`[${tag}Alpha][${mask}]blend=all_mode=multiply:shortest=1[${tag}C]`)
 filters.push(addAlpha(`[${tag}Pixels]`,`[${tag}C]`,deep)+`[${tag}]`)
 return tag
}
