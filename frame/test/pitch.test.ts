import {sample} from './util'
import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as f} from 'node:fs'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs} from '../desktop/media'
import {type Warp,speedPresets} from '../core/retime'
import {warpPCM} from '../desktop/warp-pcm'

// Pitch tracking only on voiced segments with a clear autocorrelation peak.
function voiced(x:Float32Array){
 const list:number[]=[]
 for(let start=0;start+3000<x.length/2;start+=960){
   const corr=(lag:number)=>{
      let a=0,b=0,d=0
      for(let j=start;j<start+2100;j+=8){
        const u=x[j*2],v=x[(j+lag)*2]
        a+=u*u;b+=v*v;d+=u*v
      }
      return a<.008||b<.008?0:d/Math.sqrt(a*b)
   }
   let best=0,offset=-1
   for(let i=150;i<636;i+=3){
     const score=corr(i)*(1-i*.00013)
     if(score>best){best=score;offset=i}
   }
   if(best>.66)list.push(48000/offset)
 }
 list.sort((a,b)=>a-b)
 assert(list.length>15)
 return list[Math.floor(list.length*.5)]
}
async function test(){
 const all=await sample(),a=all[3],dir=await makeTemp()
 const read=async(p:string)=>new Float32Array(Uint8Array.from(await f.readFile(p)).buffer)
 try{
   const source=path.join(dir,'speech.f32')
   await ff([...inputArgs(a.path),'-t','7','-ar','48000','-ac','2','-f','f32le',source])
   const data=await read(source),span=data.length/2/48000,hz=voiced(data)
   console.log('实录语音基频中位数',hz)
   for(const rate of [1.5,.65,.5,1.9,0]){
     const map:Warp={pitch:true,seconds:rate?span/rate:span*.86,span,source:a.id,first:0,fps:30,curve:rate?[[0,rate],[1,rate]]:speedPresets['快慢快'],reverse:false}
     const out=path.join(dir,'out'+rate+'.f32')
     const backwards=path.join(dir,'rev'+rate+'.f32')
     let t=0
     const {samples}=warpPCM(source,out,map,n=>t=n)
     assert.equal(t,1)
     const x=await read(out)
     assert.equal(x.length,samples*2)
     const value=voiced(x)
     console.log(rate||'快慢快',value,(Math.abs(value-hz)/hz*100).toFixed(2)+'%')
     assert(Math.abs(value/hz-1)<.12)
     const rev=warpPCM(source,backwards,{...map,reverse:true},n=>{})
     const y=await read(backwards)
     for(let i=0;i<samples;i++){
       assert(x[i*2]===x[i*2+1]&&x[i*2]===y[(samples-1-i)*2])
       assert(Number.isFinite(x[2*i]))
     }
   }
 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
