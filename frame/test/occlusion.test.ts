import assert from 'node:assert/strict'
import path from 'node:path'
import {setup} from './util'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
import {Job} from '../desktop/jobs'
import {prepareWarp} from '../desktop/retime'
import {project,makeClip} from '../core/model'
import {type Interpolation,makeWarp} from '../core/retime'
async function main(){
 setup()
 const w=492,h=248,n=23
 const dir=await makeTemp()
 const run=async(file:string)=> (await ff([...inputArgs(file),'-an','-fps_mode','passthrough','-c:v','rawvideo','-pix_fmt','bgr24','-threads','1','-f','rawvideo','pipe:1'],{max:1024**2*60})).stdout
 try{
   const fp=path.join(dir,'source.mkv'),truth=path.join(dir,'truth.mkv')
   for(const [rate,file] of [[12,fp],[48,truth]] as const){
     // A textured field moves behind an opaque pole. Use exact 4x frame rate to measure interpolation error.
     await ff(['-f','lavfi','-i','color=c=0x102333:s=492x248:d=2:r='+rate+',format=rgb24,drawgrid=x=9:y=15:w=31:h=21:t=2:color=0x426278','-f','lavfi','-i','color=c=0xef5111:s=104x80:d=2:r='+rate+',format=rgb24,drawbox=x=7:y=9:w=32:h=51:color=white:t=4,drawbox=x=38:y=15:w=42:h=15:color=black:t=fill,drawgrid=x=4:y=2:w=11:h=29:t=2:color=0xcf211e','-filter_complex',"[0][1]overlay=x='9+192*t':y='42+48*t':format=rgb,drawbox=x=232:y=0:w=26:h=248:color=0x72aef8:t=fill,drawbox=x=238:y=0:w=6:h=248:color=0xa8cdfe:t=fill,format=bgr0",'-an','-c:v','ffv1','-threads','3',file])
   }
   const p=project('遮挡',w,h,48),a=await probe(fp)
   p.media=[a]
   const c=makeClip(a,0,48,{len:96})
   const ref=await run(truth)
   const errors:Record<string,number>={}
   for(const method of ['hold','blend','flowFast','flow'] as Interpolation[]){
     const {source,warp}=makeWarp(p,c,48,{method,curve:[[0,1],[1,1]],reverse:false,ripple:true})
     const out=await prepareWarp(source,warp,await makeTemp(dir),new Job('warp','遮挡',()=>{}))
     const data=await run(out)
     let error=0,overlap=0,nonzero=0,occluded=0,count=0
     for(let i=1;i<n*4;i++){
       if(i%4===0)continue
       const x0=9+4*i,y0=42+i
       for(let y=y0-10;y<y0+90;y++)for(let x=x0-18;x<x0+122;x++){
          if(x<0||x>=w)continue
          const j=3*((i*h+y)*w+x)
          const red=ref[j+2]>150&&ref[j]<100
          const result=data[j+2]>150&&data[j]<100
          if(red&&result)overlap++
          if(red||result)nonzero++
          const distance=(Math.abs(ref[j+2]-data[j+2])+Math.abs(ref[j+1]-data[j+1])+Math.abs(ref[j]-data[j]))/3
          error+=distance;count++
          if(x>=232&&x<258)occluded+=distance
       }
     }
     errors[method]=error/count
     errors[method+'Occluder']=occluded
     console.log(method,'主体附近绝对平均误差',errors[method].toFixed(2),'前景 IoU',(overlap/nonzero).toFixed(4),'遮挡位置总误差',Math.round(occluded))
   }
   assert(errors.flowOccluder<1000&&errors.flowFastOccluder<1000)
   assert(errors.flow<errors.blend*.76&&errors.flow<errors.hold*.66)
 }finally{await discardTemp(dir)}
}
main().catch(e=>{console.error(e);process.exitCode=1})
