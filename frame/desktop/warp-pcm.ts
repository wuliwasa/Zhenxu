
import fs from 'node:fs'
import {stretchPCM} from './stretch'
import {type Warp,area,speedAt} from '../core/retime'
import {clamp} from '../core/model'
const hz=48000,N=40,H=N/2,phases=512
/** Windowed-sinc resampling on a worker, with a smaller passband during acceleration. */
function kernel(cut:number){
 const table=new Float32Array(N*phases)
 for(let f=0;f<phases;f++){
  let weight=0
  for(let j=0;j<N;j++){
   const x=j-H+1-f/phases,k=Math.PI*x*cut
   const v=(k?Math.sin(k)/k:1)*(.42+.5*Math.cos(Math.PI*x/H)+.08*Math.cos(2*Math.PI*x/H))
   table[f*N+j]=v;weight+=v
  }
  for(let j=0;j<N;j++)table[f*N+j]/=weight
 }
 return table
}
export function warpPCM(input:string,output:string,w:Warp,progress:(n:number)=>void){
 if(w.pitch&&!w.curve.every(x=>x[1]===1))return stretchPCM(input,output,w,progress)
 const samples=Math.round(w.seconds*hz),available=Math.floor(fs.statSync(input).size/8)
 if(available===0)throw Error('没有读到原片的声音，请检查片段的声音范围')
 const src=fs.openSync(input,'r')
 const dst=fs.openSync(output,'wx')
 const tables=new Map<number,Float32Array>()
 const base=area(w.curve),ratio=w.span*hz/base
 // Sample centres are mirrored so that a 1x reverse is a literal sample reversal.
 const at=(i:number)=>area(w.curve,(w.reverse?samples-i-.5:i+.5)/samples)*ratio-.5
 try{
  for(let i=0;i<samples;i+=16384){
   const count=Math.min(16384,samples-i),a=at(i),b=at(i+count-1)
   const lo=Math.floor(Math.min(a,b))-H,hi=Math.ceil(Math.max(a,b))+H+2
   const data=new Float32Array((hi-lo)*2)
   const start=Math.max(0,lo),end=Math.min(available,hi)
   if(start<end)fs.readSync(src,data,(start-lo)*8,(end-start)*8,start*8)
   const out=new Float32Array(count*2)
   for(let t=0;t<count;t++){
    const p=at(i+t),q=Math.floor(p),frac=p-q
    const v=speedAt(w.curve,(w.reverse?samples-(i+t)-.5:i+t+.5)/samples)*ratio/samples
    if(v<=1.000001&&(frac<1e-6||frac>1-1e-6)){
     const pos=(Math.round(p)-lo)*2
     out[t*2]=data[pos];out[t*2+1]=data[pos+1];continue
    }
    const cut=clamp(Math.floor(60/v),1,64)
    if(!tables.has(cut))tables.set(cut,kernel(cut/64))
    const k=tables.get(cut)!,startK=Math.floor(frac*phases)*N
    let l=0,r=0
    const index=(q-lo-H+1)*2
    for(let j=0;j<N;j++){l+=data[index+2*j]*k[startK+j];r+=data[index+2*j+1]*k[startK+j]}
    out[t*2]=l;out[t*2+1]=r
   }
   fs.writeSync(dst,out)
   progress((i+count)/samples)
  }
 }finally{fs.closeSync(src);fs.closeSync(dst)}
 return {samples}
}
