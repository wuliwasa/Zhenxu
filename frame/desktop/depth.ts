
// FFmpeg's alphamerge accepts an 8-bit mask. In the master path both inputs
// to mergeplanes must negotiate the very same pixel type, matrix and range.
// Encode the mask as FULL-range plane zero. Relabel it after scaling to avoid
// turning [0..1023] into [64..940] when FFmpeg auto-negotiates the joint link.
export const masterAlpha='yuva444p10le'
export const masterYUV='yuv444p10le'
export const masterRGB='gbrap16le'
export const masterStamp='setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=limited'
export const stampRgb='setparams=colorspace=gbr:color_primaries=bt709:color_trc=bt709:range=full'
export function addAlpha(color:string,mask:string,deep=false,rgb=false){
 if(!deep)return color+mask+'alphamerge'
 const mark=rgb?stampRgb:masterStamp,format=rgb?masterRGB:masterAlpha
 const a=mask.slice(0,-1)+'Deep]',b=color.slice(0,-1)+'Deep]'
 return [
   color+'format='+format+','+mark+b,
   mask+(rgb?'scale=flags=neighbor:in_range=full:out_range=full:sws_dither=0':'scale=in_range=full:out_range=full,format=gray10le,zscale=rin=full:r=full')+',format='+format+','+mark+a,
   b+a+'mergeplanes=map0p=0:map1p=1:map2p=2:map3s=1:map3p=0:format='+format
 ].join(';')
}
export function plate(w:number,h:number,fps:string,count:number,tag:string,deep=false){
 return `color=c=black@0:s=${w}x${h}:r=${fps},format=rgba,trim=end_frame=${count},setpts=PTS-STARTPTS,scale=out_color_matrix=bt709:out_range=tv,format=${deep?masterAlpha:'yuva444p'},${masterStamp}[${tag}]`
}
export function grayFrom8(deep:boolean){
 // A full-range mask must include both the opaque and transparent endpoints.
 return deep?',scale=in_range=full:out_range=full,format=gray10le':''
}
export const pixPNG=(alpha:boolean,deep=false)=>deep?alpha?'rgba64be':'rgb48be':alpha?'rgba':'rgb24'

/**
 * FFmpeg 9.1's yuv444p10 overlay normalizes RGB weights to 255 on a
 * translucent destination. Use it only for spatial placement and alpha
 * accumulation. The 10-bit colour plane is never multiplied by that weight.
 */
export function placeDeep(filters:string[],pic:string,overlay:string,w:number,h:number,fps:string,count:number,out:string){
 const l=(k:string)=>'['+out+k+']'
 filters.push(plate(w,h,fps,count,out+'Pad',true))
 filters.push(l('Pad')+'split'+l('Bg')+l('Matte'))
 filters.push(l('Bg')+'format=yuv444p10le'+l('Black'))
 filters.push(`[${pic}]split${l('Pixels')}${l('Src')}`)
 filters.push(l('Pixels')+'format=yuv444p10le'+l('Opaque'))
 filters.push(l('Black')+l('Opaque')+'overlay='+overlay+':format=yuv444p10,format=yuv444p10le'+l('Face'))
 filters.push(l('Matte')+l('Src')+'overlay='+overlay+':format=yuv444p10,alphaextract'+l('Alpha'))
 filters.push(addAlpha(l('Face'),l('Alpha'),true)+l(''))
 return out
}
/** Straight source-over.  Ao = As + Ad*(1-As).  Colour weight = As/Ao.
 * Replicate the full-range weights onto luma and both chroma planes, without
 * applying limited-range video scaling to the coverage data.
 */
export function overDeep(filters:string[],under:string,above:string,out:string){
 const l=(k:string)=>'['+out+k+']'
 filters.push(`[${under}]split${l('Ud')}${l('Ua')}`,`[${above}]split${l('Sd')}${l('Sa')}`)
 filters.push(l('Ud')+'format=yuv444p10le,'+masterStamp+l('Bg'),l('Sd')+'format=yuv444p10le,'+masterStamp+l('Fg'))
 filters.push(l('Ua')+'alphaextract'+l('DstA'),l('Sa')+'alphaextract,split'+l('SrcA')+l('Ratio'))
 filters.push(l('DstA')+l('SrcA')+'blend=all_mode=screen:shortest=1,split'+l('Sum')+l('Ao'))
 filters.push(l('Ratio')+l('Sum')+'blend=all_mode=divide:shortest=1,zscale=rin=full:r=full,format=yuv444p10le,'+masterStamp+',mergeplanes=map0p=0:map1p=0:map2p=0:format=yuv444p10le'+l('Weight'))
 filters.push(l('Bg')+l('Fg')+l('Weight')+'maskedmerge=planes=7'+l('Lit'))
 filters.push(addAlpha(l('Lit'),l('Ao'),true)+l(''))
}
