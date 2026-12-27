import {type Signal,WindowFFT,hertz,energy,section,changeSignal,noiseModel,type Energy,type NoiseModel} from './frequency'
import {type Span,type Spectrum,type Channel} from './spectral'
import {clamp} from './model'
export const listens={before:'原声',after:'修音',diff:'差值'}
export type Listen=keyof typeof listens
export type Heat={pcm:Float32Array;level:Energy;colors:Uint8Array}
export type Sheet=Span&{width:number;height:number;version:number;content:Record<Listen,Heat>;floor?:number}
export type Plot={view:Span;version:number;side:Channel;log:boolean;plan:Spectrum;input?:Signal;source?:Signal|null}
const bytes=(p:number)=>clamp(Math.round(230.0+20*Math.log10(1e-15+p)),0,255)
function heat(input:Signal,view:Span,fft:WindowFFT,w:number,h:number,side:Channel,log:boolean):Heat{
 const {pcm}=section(input,view)
 const pixels=new Uint8Array(w*h)
 const n=fft.half
 const head=new Uint16Array(h),tail=new Uint16Array(h)
 const frac=new Float32Array(h)
 for(let y=0;y<h;y++){
    const a=hertz(1-(y+1)/h,log)/fft.step,b=hertz(1-y/h,log)/fft.step
    head[y]=clamp(Math.floor(a),0,n)
    tail[y]=clamp(Math.floor(b),0,n)
    frac[y]=.5*(a+b)-head[y]
 }
 for(let x=0;x<w;x++){
    const power=fft.read(input,Math.floor(view.a+(x+.5)*(view.b-view.a)/w),side)
    for(let y=0;y<h;y++){
       const k=head[y],end=tail[y]
       let peak=power[k]
       if(k===end&&k<n)peak+=(power[k+1]-peak)*frac[y]
       else for(let i=k+1;i<=end;i++)peak=Math.max(peak,power[i])
       pixels[y*w+x]=bytes(peak)
    }
 }
 return {pcm:pcm.slice(),level:energy(pcm),colors:pixels}
}
export class Plotter{
 private input?:Signal
 private source?:Signal|null
 private profile?:NoiseModel
 private preview?:{key:string;image:Heat}
 render(x:Plot):Sheet{
   const {view,version,side,log,plan}=x
   if(x.input){this.input=x.input;this.preview=undefined}
   if(x.source!==undefined){this.source=x.source;this.profile=undefined}
   const raw=this.input
   if(!raw)throw Error('没有取到原片的声轨')
   const {a,b}=view
   const fft=new WindowFFT(plan.size)
   if(this.source&&plan.print&&(!this.profile||this.profile.size!==plan.size))this.profile=noiseModel(this.source,plan.size,plan.print.auto)
   const width=clamp(Math.ceil((b-a)/fft.hop*1.3),96,1280),height=Math.min(416,fft.bins)
   const key=[a,b,log,side,plan.size].join('/')
   const inspect=(v:Signal)=>heat(v,view,fft,width,height,side,log)
   if(this.preview?.key!==key)this.preview={key,image:inspect(raw)}
   const before=this.preview.image
   const has=plan.zones.some(z=>!z.off&&z.db&&z.b>a&&z.a<b)
   const processed=has?changeSignal(raw,plan,this.profile):raw
   const diff=has?inspect({...raw,pcm:raw.pcm.map((v,i)=>v-processed.pcm[i])}):
   {pcm:new Float32Array(before.pcm.length),level:{rms:0,peak:0,over:0},colors:new Uint8Array(width*height)}
   const after=has?inspect(processed):before
   return {a,b,width,height,version,content:{before,diff,after},floor:plan.print?this.profile?.floor:undefined}
 }
}
