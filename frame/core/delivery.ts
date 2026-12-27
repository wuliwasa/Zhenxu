
import {type OutputSettings,assert} from './model'

export const movies={
 h264:'MP4 · H.264',hevc:'MP4 · HEVC',main10:'MP4 · HEVC Main 10',
 prores:'MOV · ProRes 422 HQ',prores4444:'MOV · ProRes 4444',alpha:'MOV · 4444 透明',webm:'WebM · VP9'
}
export const captionsOut={standard:'烧录并另存 SRT',sidecar:'单独 SRT',burn:'只烧录',clean:'不含对白字幕'}
export const edges=[0,360,540,720,1080,1440,2160]
export type Movie=keyof typeof movies
export type SubtitlePolicy=keyof typeof captionsOut
export type DeliveryInput={surround?:boolean;movie?:Movie;shortEdge?:number;subtitlePolicy?:SubtitlePolicy;wavTracks?:boolean;reviewCopy?:boolean;cleanCopy?:boolean;embeddedTracks?:boolean;wavMix?:boolean}
export type PackagePlan=Required<DeliveryInput>
export type Attached={role:'wavTracks'|'wavMix'|'reviewCopy'|'cleanCopy'|'srt';label:string;file:string;sha?:string;size?:number}
export function validDelivery(x:DeliveryInput){
 assert(x&&(!x.movie||Object.hasOwn(movies,x.movie))&&(!x.subtitlePolicy||Object.hasOwn(captionsOut,x.subtitlePolicy))&&edges.includes(x.shortEdge??0),'成片格式、尺寸或字幕设置不正确')
 for(const v of [x.surround,x.wavTracks,x.reviewCopy,x.cleanCopy,x.embeddedTracks,x.wavMix])assert(v==null||typeof v==='boolean','请检查所选交付内容')
 if(x.embeddedTracks&&x.movie==='webm')throw Error('多音轨内嵌请用 MP4 或 MOV。WebM 可另交 WAV 分轨。')
}
export function outputFor(input:DeliveryInput,normalize?:number):OutputSettings{
 validDelivery(input)
 const {movie='h264',shortEdge,embeddedTracks,subtitlePolicy='standard'}=input
 const pro=['prores','prores4444','alpha'].includes(movie)
 return {
   surround:!!input.surround,format:pro?'mov':movie==='webm'?'webm':'mp4',
   codec:movie==='prores'?'prores':pro?'prores4444':movie==='main10'||movie==='hevc'?'hevc':'auto',
   quality:pro||movie==='main10'?'master':'high',deep:pro||movie==='main10',mux:!!embeddedTracks,
   alpha:movie==='alpha',height:shortEdge||undefined,normalize,subs:['standard','burn'].includes(subtitlePolicy),
   sidecar:['standard','sidecar'].includes(subtitlePolicy),qc:true
 }
}
export function deliveryLabels(x:DeliveryInput){
 return [movies[x.movie||'h264'],x.shortEdge?'短边 '+x.shortEdge+'p':'',x.subtitlePolicy&&x.subtitlePolicy!=='standard'?captionsOut[x.subtitlePolicy]:'',
   x.surround?'5.1 总混':'',x.embeddedTracks?'内嵌多音轨':'',x.reviewCopy?'另交审片版':'',x.cleanCopy?'另交净版':'',x.wavMix?'WAV 总混':'',x.wavTracks?'WAV 分轨':''].filter(Boolean)
}
