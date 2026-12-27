/** Waveform-similarity overlap-add with one displacement for the stereo pair.
 * The target time is integrated from the original curve every hop so rounding
 * or choosing a nearby pitch cycle cannot accumulate into long-form drift. */
import fs from 'node:fs'
import {clamp} from '../core/model'
import {type Warp,area} from '../core/retime'

function similarity(a:Float32Array,b:Float32Array,i:number,step:number){
 let corr=0,left=0,right=0
 for(let j=0;j<a.length;j+=2*step){
   const l=a[j],r=a[j+1],x=b[i*2+j],y=b[i*2+j+1]
   left+=l*l+r*r;right+=x*x+y*y;corr+=l*x+r*y
 }
 return left<1e-10||right<1e-10?0:corr/Math.sqrt(left*right)
}
function match(last:Float32Array,buf:Float32Array,centre:number,max:number,radius:number){
 const dist=Math.max(1,radius)
 const score=(x:number,stride:number)=>similarity(last,buf,x,stride)-.065*((x-centre)/dist)**2
 let best=centre,bestScore=score(centre,4)
 if(bestScore>.999998)return centre
 for(let i=0;i<=max;i+=4){
   const value=score(i,4)
   if(value>bestScore){best=i;bestScore=value}
 }
 const mid=best
 bestScore=score(best,1)
 for(let i=Math.max(0,mid-5);i<=Math.min(mid+5,max);i++){
   const value=score(i,1)
   if(value>bestScore){best=i;bestScore=value}
 }
 return best
}
export function stretchPCM(input:string,output:string,w:Warp,progress:(n:number)=>void){
 const samples=Math.round(w.seconds*48000),available=Math.floor(fs.statSync(input).size/8)
 if(available===0)throw Error('未找到可变速的原声')
 const block=clamp(Math.floor(Math.min(samples,available)/4),16,960)
 const radius=Math.round(block*.62)
 const source=fs.openSync(input,'r')
 const dest=fs.openSync(output,'wx')
 const span=Math.min(w.span*48000,available),base=area(w.curve)
 const at=(i:number)=>area(w.curve,clamp(i/samples,0,1))*span/base
 const window=Float64Array.from({length:block},(_,i)=>.5-.5*Math.cos(Math.PI*(i+.5)/block))
 let tail:Float32Array|undefined
 try{
   const data=new Float32Array(4*(block+radius))
   const out=new Float32Array(block*2)
   for(let i=0;i<samples;i+=block){
     const count=Math.min(block,samples-i)
     const desired=i===0?0:Math.round(at(i+count/2)-count/2)
     const room=Math.max(0,available-Math.min(2*block,samples-i))
     const center=clamp(desired,0,room)
     const lo=Math.max(0,center-radius),hi=Math.min(room,center+radius)
     const rows=Math.min(available-lo,hi-lo+2*block)
     data.fill(0)
     const len=fs.readSync(source,data,0,rows*8,lo*8)
     if(len!==rows*8)throw Error('原声音频不完整')
     const p=tail?match(tail,data,center-lo,hi-lo,radius):0
     for(let t=0;t<count;t++){
       const k=2*(p+t),pos=(w.reverse?count-1-t:t)*2,r=window[t]
       out[pos]=tail?tail[t*2]*(1-r)+data[k]*r:data[k]
       out[pos+1]=tail?tail[t*2+1]*(1-r)+data[k+1]*r:data[k+1]
     }
     tail=data.slice(2*(p+block),2*(p+2*block))
     const offset=w.reverse?samples-i-count:i
     if(fs.writeSync(dest,out,0,count*8,offset*8)!==count*8)throw Error('写入变速声音不完整')
     if(i%(block*12)===0||i+count===samples)progress((i+count)/samples)
   }
 }finally{fs.closeSync(source);fs.closeSync(dest)}
 return {samples}
}
