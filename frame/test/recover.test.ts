import assert from 'node:assert/strict'
import path from 'node:path'
import {setup} from './util'
import {fixture,w,h,fps,count,circle} from './subject-fixture'
import {ff,discardTemp,makeTemp} from '../desktop/system'
import {infer} from '../desktop/portrait'
import {defaultPortrait,type Portrait} from '../core/portrait'
import {validSubject,type Seed} from '../core/subject'
async function run(){
 setup()
 const a=await fixture()
 const seed:Seed={time:.5,points:[[(circle(15)[0]+.5)/w,(circle(15)[1]+.5)/h,1]],strokes:[]}
 const run=async(start:number,total:number,config:1|2|undefined,hide=false)=>{
  const dir=await makeTemp()
  const c=new AbortController()
  const o:Portrait={...defaultPortrait,source:a.id,fps,first:start/fps,count:total,quality:256,subject:{mode:'adaptive',anchors:hide?[seed,{time:47/fps,points:[],strokes:[],empty:true}]:[seed],recover:config}}
  try{
   let last=''
   const stats=await infer(dir,a,o,{signal:c.signal,check:()=>{},update:(_,label='')=>{const short=label.split(' · ')[0];if(last!==short&&/轮|复跟|参考帧|复核/.test(short))console.log(label);last=short}})
   const {stdout:mask}=await ff(['-i',path.join(dir,'mask.nut'),'-pix_fmt','gray','-f','rawvideo','-threads','1','pipe:1'])
   console.log('自动补点',o.subject?.anchors.map(k=>[Math.round(k.time*fps),k.automatic]),stats.found,stats.weak)
   assert(mask.length===w*h*total&&validSubject(o.subject!))
   return {stats,mask,keys:o.subject!.anchors}
  }finally{await discardTemp(dir)}
 }
 const plain=await run(0,count,undefined)
 const fixed=await run(0,count,1)
 assert(fixed.keys.some(k=>k.automatic))
 assert.equal(plain.keys.length,1)
 assert(plain.mask.subarray(0,57*w*h).equals(fixed.mask.subarray(0,57*w*h)),'提前的正确帧被覆盖')
 assert(fixed.stats.found>=plain.stats.found+12)
 const point=(z:Buffer,f:number)=>{const [x,y]=circle(f);return z[(f*h+y)*w+x]}
 assert(point(fixed.mask,75)>200&&point(plain.mask,75)<20)
 let total=0
 for(let t=58;t<67;t++){const frame=fixed.mask.subarray(w*h*t,w*h*(t+1));total+=frame.filter(v=>v>128).length}
 assert(total===0)
 const hide=await run(0,count,2,true)
 assert(!hide.keys.some(k=>k.automatic)&&point(hide.mask,75)<5)
 const missing=await run(4,63,1)
 assert.equal(missing.keys.length,1)
 console.log('开关控制、找到后复跟对照、空镜不猜、隐藏保持、偏移正确')
}
run().catch(e=>{console.error(e);process.exitCode=1})
