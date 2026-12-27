
import path from 'node:path'
import assert from 'node:assert/strict'
import {sample} from './util'
import {project,active,makeClip} from '../core/model'
import {mix0,speakRanges,ducking,validActivity} from '../core/sound'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {render} from '../desktop/render'
import {probe,inputArgs} from '../desktop/media'
import {analyseDialogue,fromLevels} from '../desktop/dialogue'
import {apply,validate} from '../core/edit'
import {Job} from '../desktop/jobs'
const job=()=>new Job('mix','复核',()=>{})
async function test(){
 const p=project('分句避让',640,360,30),s=active(p),[,,,mic,bed]=s.tracks
 const media=await sample(),d=await makeTemp()
 try{
   const file=path.join(d,'有停顿的声音.wav'),a=media[3]
   await ff([...inputArgs(a.path),'-t','10','-af',"volume='if(between(t,3,6.1),0,1)':eval=frame",'-c:a','pcm_s24le',file])
   const take=await probe(file)
   p.media=[take,a]
   mic.clips=[makeClip(take,0,30,{len:300})];mic.mix={...mix0,role:'voice',pan:-1}
   bed.clips=[makeClip(a,0,30,{len:300})];bed.mix={...mix0,role:'music',duck:10,pan:1}
   validate(p)
   const plain=speakRanges(p,s)
   assert.deepEqual(plain,[[0,300]])
   const m=await analyseDialogue(p,s,mic,job(),()=>{},false)
   mic.dialogue=m
   validate(p)
   const spans=speakRanges(p,s)
   console.log('人声触发区间',spans)
   assert(spans.length>=2)
   assert.equal(ducking(bed.mix,135,s,spans),1)
   const energy=fromLevels([...Array(100).fill(-16),...Array(100).fill(-85),...Array(100).fill(-30)],0,6)
   assert.equal(energy.length,2)
   const get=async()=>{
     const r=await render(p,{format:'wav',codec:'auto',quality:'master',subs:false,qc:false,stemId:bed.id},d,job())
     const {stdout}=await ff([...inputArgs(r.file),'-c:a','pcm_f32le','-f','f32le','pipe:1'])
     return new Float32Array(stdout.buffer,stdout.byteOffset,stdout.byteLength/4)
   }
   const attenuated=await get()
   bed.mix.duck=0
   const full=await get()
   bed.mix.duck=10
   let delta=0,pos=0
   for(let i=1;i<full.length;i+=2){
     const frame=(i-1)/3200
     const diff=Math.abs(full[i]*ducking(bed.mix,frame,s,spans)-attenuated[i])
     if(diff>delta){delta=diff;pos=frame}
   }
   console.log('分句避让试听曲线与输出 · 峰值差',delta,'帧',pos)
   assert(delta<.00008)
   const remap=apply(p,[{op:'range',start:90,end:120,ripple:true}]).p
   const mapped=speakRanges(remap,active(remap))
   assert.equal(ducking(bed.mix,105,active(remap),mapped),1)
   assert(Math.abs(mapped.at(-1)![1]-(spans.at(-1)![1]-30))<1e-5)
   const c=mic.clips[0];c.len=150;c.speed=2
   assert.deepEqual(speakRanges(p,s),spans.map(([x,y])=>[x/2,y/2]))
   assert(!validActivity([{...m[0],timing:[[4,3]]}]))
   m[0].key='changed'
   assert.deepEqual(speakRanges(p,s),[[0,150]])
   mic.muted=true
   assert.deepEqual(speakRanges(p,s),[])
   console.log('对白触发、间歇恢复、切段重映射、变速、失效保护、静音通过')
 }finally{await discardTemp(d)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
