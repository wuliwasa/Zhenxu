
import fs from 'node:fs'
import {type Rack,StereoRack,validRack} from '../core/rack'
import {assert} from '../core/model'
export function insertPCM(file:string,config:Rack,notify:(value:number)=>void){
 assert(validRack(config),'音频效果参数错误')
 const rack=new StereoRack(config)
 const fd=fs.openSync(file,'r+')
 const left=new Float32Array(32768),right=new Float32Array(32768)
 const data=new Float32Array(65536),bytes=new Uint8Array(data.buffer)
 let pos=0,blocks=0,peak=0
 try{
   const size=fs.fstatSync(fd).size
   assert(size%8===0,'音频缓冲区不完整')
   while(pos<size){
      const total=Math.min(size-pos,bytes.length)
      for(let i=0;i<total;){
        const count=fs.readSync(fd,bytes,i,total-i,pos+i)
        assert(count>0,'音频效果读取中断')
        i+=count
      }
      for(let j=0;j<total/8;j++){left[j]=data[j*2];right[j]=data[j*2+1]}
      rack.run(left,right,total/8)
      for(let j=0;j<total/8;j++){data[j*2]=left[j];data[j*2+1]=right[j];peak=Math.max(peak,Math.abs(left[j]),Math.abs(right[j]))}
      for(let i=0;i<total;){
        const count=fs.writeSync(fd,bytes,i,total-i,pos+i)
        assert(count>0,'音频效果写入中断')
        i+=count
      }
      pos+=total
      if(++blocks%12===0||pos===size)notify(pos/size)
   }
   return {peak,samples:pos/8}
 }finally{fs.closeSync(fd)}
}
