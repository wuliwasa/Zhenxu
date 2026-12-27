
import assert from 'node:assert/strict'
import {sample} from './util'
import {uid,active,end,mainTrack,lengthOf,makeClip,type Sequence,type Clip} from '../core/model'
import {Projects} from '../desktop/projects'
import {Jobs,Job} from '../desktop/jobs'
import {Media,probe} from '../desktop/media'
import {runAgent} from '../agent/director'
import {requestInserts} from '../agent/inserts'
import {parseGoal} from '../agent/intents'
import {validate} from '../core/edit'
async function test(){
 const repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),media=new Media(repo,jobs,()=>{})
 const all=await sample()
 await repo.create({name:'插镜 '+uid(),w:640,h:360,fps:25})
 await repo.edit([{op:'import',media:all}], '导入',1)
 const s=()=>active(repo.require())
 const go=async(prompt:string,ids:number[],output=false,range?:[number,number])=>{
   const r=await runAgent(repo,media,{mode:'auto',ids:ids.map(i=>all[i].id),prompt,range,export:output,useAI:false,faceCheck:false},{language:'en',maxFrames:6},new Job('agent','补镜',()=>{}))
   console.log(prompt,r.notes)
   validate(repo.require())
   if(output){
     const probeFile=await probe(r.files[0])
     assert(probeFile.audio)
   }
   const t=s().tracks.find(t=>t.name==='口播补镜')
   assert(t?.clips.length&&t.clips.every(c=>c.muted&&c.fit==='cover'))
   return t.clips
 }
 assert(!requestInserts('不要插入空镜。'))
 const initial=await go('剪成一条口播，穿插空镜，每个 2.5 秒，加字幕。',[0,1],true)
 assert(initial[0].asset===all[1].id)
 assert(lengthOf(s())>=7*s().fps)
 const before=structuredClone(s()),last=mainTrack(before,'video').clips
 function body(s:Sequence){return s.tracks.map(t=>t.clips.map(({id,...c})=>c))}
 const prev=body(before),inserted=await go('给当前口播讲到“country”时插入空镜，每个 1.4 秒，原声不动。',[2],true)
 assert.equal(inserted.length,1)
 assert(inserted[0].note?.includes('country'))
 assert.equal(inserted[0].asset,all[2].id)
 assert.equal(lengthOf(s()),lengthOf(before))
 const edited=body(s())
 edited.splice(s().tracks.findIndex(t=>t.name==='口播补镜'),1)
 assert.deepEqual(edited,prev)
 const old=repo.require().revision
 await assert.rejects(go('说到“unavailable phrase”时加入空镜，每个 2 秒',[4]),/没有找到/)
 assert.equal(repo.require().revision,old)
 const limited=await go('在当前时间线穿插空镜，每个 1 秒',[4],false,[16,60])
 assert(limited.every(c=>c.start>=16&&end(c)<=60))
 console.log('自动建讲话底片、精确原话补镜、静音叠加、限制入出点、原样重放通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
