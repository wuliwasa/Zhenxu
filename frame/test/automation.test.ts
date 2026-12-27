import {sample,base} from './util'
import {makeClip,project,active,lengthOf,mainTrack,uid,gain} from '../core/model'
import {mix0,stereo} from '../core/sound'
import {type Curves,type Node,automate,validAutomation,touchWrite,rebaseAutomation} from '../core/automation'
import {spliceAll,validate,apply} from '../core/edit'
import {Job} from '../desktop/jobs'
import {render} from '../desktop/render'
import {ff,discardTemp,makeTemp} from '../desktop/system'
import {inputArgs} from '../desktop/media'
import path from 'node:path'
import assert from 'node:assert/strict'
async function raw(file:string){
 const {stdout}=await ff([...inputArgs(file),'-vn','-c:a','pcm_f32le','-f','f32le','pipe:1'])
 return new Float32Array(stdout.buffer,stdout.byteOffset,stdout.byteLength/4)
}
async function test(){
 const p=project('自动化',640,360,30),s=active(p);p.media=await sample()
 const d=await makeTemp()
 try{
  const node:Node[]=[{f:0,v:0,mode:'hold'},{f:30,v:-6},{f:60,v:-16,mode:'smooth'},{f:144,v:1},{f:210,v:-60,mode:'hold'},{f:242,v:-3}]
  const pan:Node[]=[{f:0,v:-1},{f:60,v:0,mode:'smooth'},{f:120,v:1,mode:'hold'},{f:214,v:-1}]
  const original:Curves={db:node,pan}
  const a=mainTrack(s,'audio');a.clips=[makeClip(p.media[3],0,s.fps,{len:300})]
  assert(validAutomation(original))
  const part=rebaseAutomation(original,72,117)!
  for(let i=0;i<45;i++)assert(Math.abs(automate(part.db,i)-automate(node,72+i))<1e-8)
  const touch=touchWrite(node,[{f:35,v:3},{f:36,v:2},{f:37,v:1},{f:38,v:0}],'db',300)
  assert(automate(touch,34)===automate(node,34)&&automate(touch,36)===2&&automate(touch,39)===automate(node,39))
  const save=async(range?:[number,number])=>{
    validate(p)
    const r=await render(p,{format:'wav',quality:'master',codec:'cpu',subs:true,qc:true,name:uid(),range},d,new Job('export','自动化',()=>{}))
    return raw(r.file)
  }
  const before=await save()
  a.automation=original
  const next=apply(p,[{op:'sequence',patch:{fps:60}}]).p
  assert.deepEqual(mainTrack(active(next),'audio').automation?.pan?.map(v=>v.f),pan.map(x=>x.f*2))
  const check=(samples:Float32Array,start:number)=>{
   let peak=0,at=0
   for(let i=0;i<samples.length;i+=2){
     const t=start+i/3200
     const [left,right]=stereo(automate(pan,t)),factor=gain(automate(node,t))
     const z=i+3200*start
     const err=Math.max(Math.abs(before[z]*left*factor-samples[i]),Math.abs(before[z+1]*right*factor-samples[i+1]))
     if(err>peak){peak=err;at=t}
   }
   console.log('自动化采样误差',samples.length/2,peak,at)
   assert(peak<.00005)
  }
  check(await save(),0)
  check(await save([45,246]),45)
  const clipped=structuredClone(p)
  const cuts=[{start:4,end:9},{start:15,end:30},{start:71,end:82},{start:93,end:99},{start:203,end:237},{start:251,end:252}]
  spliceAll(active(clipped),cuts)
  const curve=mainTrack(active(clipped),'audio').automation!
  for(let f=0,at=0;f<300;f++){
    if(cuts.some(x=>x.start<=f&&f<x.end))continue
    for(const key of ['db','pan'] as const)for(let j=0;j<10;j++){
      const orig=automate(original[key],f+j/10)
      const actual=automate(curve[key],at+j/10)
      assert(Math.abs(orig-actual)<1e-6,`${key} ${f} · ${at} · ${orig} ${actual}`)
    }
    at++
  }
  const cut=apply(p,[{op:'range',start:61,end:104,ripple:true}]).p
  const c=mainTrack(active(cut),'audio').automation!
  assert(c.db!.some(n=>n.enter!=null))
  const result=await render(cut,{format:'wav',quality:'master',codec:'cpu',subs:true,qc:true,name:uid()},d,new Job('e','试听',()=>{}))
  const actual=await raw(result.file)
  const total=await save()
  let delta=0
  for(let i=0;i<actual.length;i++){
     const k=i<61*3200?i:i+43*3200
     delta=Math.max(delta,Math.abs(total[k]-actual[i]))
  }
  console.log('删段后的包络复核',actual.length/2,delta)
  assert(delta<.0002)
  a.automation={db:Array.from({length:600},(_,i)=>({f:i,v:Math.sin(i*.095)*3}))}
  const heavy=await save()
  assert.equal(heavy.length,before.length)
  console.log('触碰写入、平滑、保持、声像、选区、帧率重映射和 600 个节点通过')
 }finally{await discardTemp(d)}
}
test().catch(e=>{console.error(String(e).slice(-1500));process.exitCode=1})
