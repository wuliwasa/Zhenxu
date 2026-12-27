
import assert from 'node:assert/strict'
import {promises as f} from 'node:fs'
import path from 'node:path'
import {sample} from './util'
import {Projects} from '../desktop/projects'
import {Jobs,Job} from '../desktop/jobs'
import {active,uid,lengthOf,mainTrack,type Task} from '../core/model'
import {Media} from '../desktop/media'
import {signoffInfo,decide} from '../desktop/signoff'
import {runAgent} from '../agent/director'
async function test(){
 const repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),media=new Media(repo,jobs,()=>{}),all=await sample()
 await repo.create({name:'成片验收 '+uid(),w:640,h:360,fps:25})
 await repo.edit([{op:'import',media:all}], '导入',1)
 const job=new Job('agent','验收',()=>{})
 const result=await runAgent(repo,media,{prompt:'剪成 4 秒，导出画面，添加字幕',mode:'mix',ids:[all[1].id],useAI:false,export:true,faceCheck:false},{language:'en',maxFrames:3},job)
 const task:Task={...job.state,result,state:'done'}
 const p=repo.require()
 const status=()=>signoffInfo(p,repo.file,task,0)
 assert.equal((await status()).live,true)
 const data=result.report.delivery!
 console.log('验收项目',data.checks,result.snapshot)
 assert(data.checks.some(x=>x.name==='对白字幕'&&x.status==='check'))
 assert(data.checks.some(x=>x.name==='目标时长'&&x.status==='ok'))
 const fresh=new Projects(()=>{});await fresh.open(result.snapshot)
 assert.notEqual(fresh.require().id,p.id)
 assert.deepEqual(active(fresh.require()),JSON.parse(JSON.stringify(active(p))))
 assert(fresh.require().media.every(a=>!a.offline&&!a.changed))
 const params={index:0,frame:37,type:'accepted' as const,text:'画面和声音已看完',reviewer:'小组'}
 await assert.rejects(decide(p,repo.file,task,params,()=>false),/已切换/)
 const signed=await decide(p,repo.file,task,params,()=>true)
 assert.equal((await status()).decisions.length,1)
 assert.equal(signed.videoSha,data.videoSha)
 assert((await f.readFile(signed.sheet,'utf8')).includes(data.videoSha!))
 const returned=await decide(p,repo.file,task,{...params,type:'changes',text:'请在此处加标记'},()=>true)
 assert((await status()).decisions[0].type==='changes')
 mainTrack(active(p),'video').clips[0].scale=2
 assert.equal((await status()).live,false)
 await f.appendFile(result.snapshot,' ')
 await assert.rejects(decide(p,repo.file,task,params,()=>true),/副本已被编辑/)
 await f.appendFile(result.files[0],Buffer.from([0]))
 await assert.rejects(decide(p,repo.file,task,params,()=>true),/成片与交付时不同/)
 assert(!(await status()).available)
 console.log('成片、工程分离、重开、验收和退回、变更阻止通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
