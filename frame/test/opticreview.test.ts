import {setup} from './util'
import {active,mainTrack,type JobSpec,type Clip} from '../core/model'
import {captureLights} from '../desktop/light-check'
import {captureSignal} from '../desktop/signal'
import {reviewOptics} from '../agent/optic-check'
import {audit} from '../core/quality'
import {freshEffect} from '../core/optics'
import {parseGoal,planEdit} from '../agent/cutter'
import {runAgent,orderPreview} from '../agent/director'
import {Job,Jobs} from '../desktop/jobs'
import {Projects} from '../desktop/projects'
import {Media,probe} from '../desktop/media'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import path from 'node:path'
import assert from 'node:assert/strict'
async function test(){
 setup()
 const dir=await makeTemp()
 try{
   const file=path.join(dir,'高光与纹理.mkv')
   await ff(['-f','lavfi','-i',"color=s=640x360:r=30,format=yuv444p10le,geq=lum='if(gt(mod(X,120),54),852,295+mod(Y,390))':cb=512:cr=512",'-frames:v','30','-c:v','ffv1',file])
   const a=await probe(file)
   const repo=new Projects(()=>{}),media=new Media(repo,new Jobs(()=>{}),()=>{})
   await repo.create({name:'自动光效',w:640,h:360,fps:30,dir})
   const p=()=>repo.require(),s=()=>active(p()),clip=()=>mainTrack(s(),'video').clips[0]
   await repo.edit([{op:'import',media:[a]},{op:'add',asset:a.id,start:0,len:30}],'测试片段',1)
   const orig=s()
   const task=()=>new Job('agent','光效自检',()=>{})
   const spec=(prompt:string):JobSpec=>({mode:'auto',prompt,frame:0,selected:[clip().id],ids:[a.id],captions:false,useAI:false,faceCheck:false,export:false})
   const tryFx=async(prompt:string,lock=false)=>{
      const goal=parseGoal(spec(prompt),s()),notes:string[]=[]
      const {s:edited}=await planEdit(p(),goal)
      const c=mainTrack(edited,'video').clips[0]
      c.locked=lock
      const r=audit(p(),edited)
      await reviewOptics(p(),orig,edited,goal,task(),r,notes)
      console.log(prompt,lock,c.optics?.[0].v[0],notes,r.checks.at(-1),r.issues)
      assert(!r.issues.some(x=>x.name.includes('未完成')))
      return {c,r}
   }
   const scene=structuredClone(s())
   mainTrack(scene,'video').clips[0].optics=[freshEffect('leak'),freshEffect('shafts')]
   const points=[24,0,11,11],signal=task().signal
   const before=performance.now()
   const compare=[]
   for(const at of points.slice(0,-1))compare.push((await captureSignal({p:p(),s:scene,at,noCaptions:true},216,signal)).raw)
   const after=performance.now()
   const quick=await captureLights(p(),scene,points,signal,async()=>{})
   console.log('同帧复核 3 张，独立与合并耗时',Math.round(after-before),Math.round(performance.now()-after))
   for(const [i,x] of compare.entries())assert.deepEqual(quick[i].planes,x.planes.subarray(0,x.w*x.h))
   assert.equal(quick[2],quick[3])
   const test=await tryFx('添加体积光，混合100%')
   assert.equal(test.c.optics![0].v[0],100)
   assert(test.r.issues.some(x=>x.name==='光效高亮待复核'))
   const locked=await tryFx('添加体积光',true)
   assert.equal(locked.c.optics![0].v[0],100)
   const job=spec('添加体积光，自己检查，允许返工，交付成片')
   job.export=true
   const preview=orderPreview(p(),job)
   console.log(preview.mode,preview.summary)
   assert.equal(preview.mode,'edit')
   const result=await runAgent(repo,media,job,{maxFrames:3,fast:true,language:'auto'},task())
   console.log(result.notes,result.message)
   assert(clip().optics![0].v[0]<100)
   assert(result.report.checks.some(x=>x.includes('光效同帧抽检')))
   assert.equal(result.report.frames,30)
   assert(result.snapshot&&result.files.length)
   assert.equal(mainTrack(p().sequences.find(x=>x.id===orig.id)!,'video').clips[0].optics,undefined)
   console.log('用户指定强度、上锁保护、自动复修、成片及工程交付均通过')
 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
