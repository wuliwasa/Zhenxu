import assert from 'node:assert/strict'
import {promises as f} from 'node:fs'
import path from 'node:path'
import {sample} from './util'
import {active,findClip,mediaBy} from '../core/model'
import {VoiceWriter} from '../desktop/voice'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs} from '../desktop/media'
import {Projects} from '../desktop/projects'
async function test(){
 const src=(await sample())[3]
 const dir=await makeTemp()
 try{
   const repo=new Projects(()=>{})
   await repo.create({name:'配音测试',w:640,h:360,fps:30,dir})
   const v=new VoiceWriter(repo),s=active(repo.require())
   const opts={start:32,duration:90,name:'第三段',sequence:s.id,shift:50,mutePrior:true}
   const raw=async(file:string)=>(await ff([...inputArgs(file),'-t','4','-ar','48000','-ac','1','-f','s24le','pipe:1'])).stdout
   const data=await raw(src.path)
   for(let i=0;i<2;i++){
     const {token}=await v.begin(opts)
     await assert.rejects(v.begin(opts),/已经|时间线/)
     await assert.rejects(v.push(token,1,new ArrayBuffer(120)),/连续/)
     let idx=0
     for(let offset=0;offset<data.length;offset+=12288){
       const b=data.subarray(offset,offset+12288)
       const r=await v.push(token,idx++,Uint8Array.from(b).buffer)
       if(r.samples>110000)assert((await f.readFile(v.file!)).readUInt32LE(40)>0)
       if(r.full)break
     }
     const saved=await v.finish(token)
     if(!saved?.id)throw Error(JSON.stringify(saved))
     assert.equal(saved.samples,144000)
     const hit=findClip(active(repo.require()),saved.id)!
     assert.equal(hit.c.start,32);assert.equal(hit.c.len,90)
     assert.equal(hit.track.mix?.role,'voice')
     const out=await raw(saved.file)
     assert.equal(Buffer.compare(out,data.subarray(2400*3,(2400+144000)*3)),0)
   }
   const takes=active(repo.require()).tracks.filter(t=>t.name==='配音 · 第三段')
   assert.equal(takes.length,2)
   assert(takes[0].muted&&!takes[1].muted)
   const {token}=await v.begin({...opts,shift:0,duration:180})
   await v.push(token,0,Uint8Array.from(data.subarray(0,12001*3)).buffer)
   const last=await v.finish(undefined,true)
   assert(last?.file)
   const wav=await f.readFile(last.file)
   assert.equal(wav.length,wav.readUInt32LE(4)+8);assert.equal(wav.readUInt32LE(40),12001*3)
   assert.equal(wav.at(-1),0)
   console.log('实录写入流 · 24 位逐采样一致，开始时间、补偿、截取、波形头、乱序保护和多条保留通过')
 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
