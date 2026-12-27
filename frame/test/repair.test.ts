
import {sample,root} from './util'
import {Job} from '../desktop/jobs'
import {Projects} from '../desktop/projects'
import {active,makeClip,mainTrack,project,seqClone,uid,lengthOf} from '../core/model'
import {freshEffect,lensAt} from '../core/optics'
import {deliver} from '../agent/repair'
import path from 'node:path'
import assert from 'node:assert/strict'
import {ff} from '../desktop/system'
import {inputArgs} from '../desktop/media'
import {PictureScan} from '../desktop/scan'
async function test(){
 const all=await sample()
 const repo=new Projects(()=>{})
 await repo.create({name:'返工测试 '+uid(),w:640,h:360,fps:30})
 await repo.edit([{op:'import',media:all},{op:'add',asset:all[5].id,start:0},{op:'add',asset:all[3].id,start:0,len:240}], '测试',1)
 const dir=path.join(root,'修复测试导出')
 const go=async(mark:string)=>{
   const p=repo.require(),s=active(p),logs:string[]=[]
   const r=await deliver(repo,p,s,p.revision,{prompt:'剪片',mode:'mix',ids:[]},dir,new Job('agent','测试',()=>{}),()=>{},logs,true)
   console.log(mark,logs,r.report.issues,r.file)
   return r
 }
 const light=freshEffect('bleach')
 light.keys={0:[{f:0,v:1},{f:210,v:3}]}
 const v=mainTrack(active(repo.require()),'video').clips[0]
 await repo.edit([{op:'set',id:v.id,patch:{optics:[light]}}],'原画面带特效动画',repo.require().revision)
 const r=await go('自动修复');assert.equal(r.improved,1);assert.equal(r.report.frames,240)
 assert.equal(r.report.issues.filter(x=>x.name==='疑似黑闪').length,0);assert.equal(r.report.issues.filter(x=>x.name==='黑画面').length,1)
 assert.equal(active(repo.require()).id,r.sequence.id)
 const frame=r.sequence.tracks.flatMap(t=>t.clips).find(c=>c.repair==='flash')
 assert(frame?.optics)
 assert.equal(frame.optics[0].at,frame.start-1)
 assert.equal(lensAt(frame.optics[0],0,0),lensAt(light,0,frame.start-1))
 await repo.restore('undo');assert.equal(repo.require().sequences.length,1)
 const p=repo.require()
 await repo.edit([{op:'marker',frame:90,text:'故意闪黑',kind:'ok'}],'保留',p.revision)
 const protectedTest=await go('保护标记')
 assert.equal(protectedTest.improved,0)
 const pcm=async(file:string)=>(await ff([...inputArgs(file),'-vn','-f','s16le','pipe:1'])).stdout
 assert.deepEqual(await pcm(r.file),await pcm(protectedTest.file))
 const seq=mainTrack(active(repo.require()),'video'),id=seq.clips[0].id
 await repo.edit([{op:'unmark',id:active(repo.require()).marks[0].id},{op:'lock',id,value:true}],'锁定',repo.require().revision)
 assert.equal((await go('保护锁定')).improved,0)
 await repo.edit([{op:'lock',id,value:false},{op:'delete',id},{op:'add',asset:all[2].id,start:0,len:120},{op:'add',asset:all[2].id,start:121,len:119}],'一帧空隙',repo.require().revision)
 const gap=await go('补一帧空隙');assert.equal(gap.improved,1);assert.equal(gap.report.issues.length,0)
 const pic=new PictureScan(active(repo.require()),0)
 for(const v of [35,37,255,37,34,0,39,154,39])pic.write(Buffer.alloc(96*54,v))
 console.log('检测孤立白闪、黑闪和突变',pic.finish().map(x=>x.name))
 assert.equal(pic.issues.length,3)
 console.log('返工验收通过，音频逐样本一致')
}
test().catch(e=>{console.error(e);process.exitCode=1})
