import assert from 'node:assert/strict'
import {sample} from './util'
import {ff} from '../desktop/system'
import {audioPage} from '../desktop/preview-pcm'
import {pageSize} from '../core/preview'

async function test(){
 const media=await sample()
 for(const a of [media[0],media[3]]){
   const {stdout}=await ff(['-i',a.path,'-map','0:a:0','-vn','-af','aresample=48000:async=1:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo','-ar','48000','-ac','2','-f','f32le','pipe:1'])
   const expected=new Float32Array(stdout.buffer,stdout.byteOffset,stdout.length/4)
   for(let k=0;k<Math.ceil(a.duration/4);k++){
      const buf=await audioPage(a,k)
      let err=0,level=0,peak=0,count=0
      for(let i=0;i<pageSize;i++){
        for(let ch=0;ch<2;ch++){
           const sample=expected[(k*pageSize+i)*2+ch]??0
           const delta=Math.abs(sample-buf[i+ch*pageSize])
           level+=sample*sample;err+=delta*delta;peak=Math.max(peak,delta)
           if(delta>1e-5)count++
        }
      }
      console.log(a.name,k,Math.sqrt(err/Math.max(level,.000001)),peak,count)
      assert(err<Math.max(level*.0001,1e-6))
   }
   await assert.rejects(audioPage(a,9999))
   await assert.rejects(audioPage({...a,changed:true},0))
 }
}
void test()
