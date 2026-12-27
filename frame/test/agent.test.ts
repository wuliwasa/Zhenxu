
import assert from 'node:assert/strict'
import {sample,root} from './util'
import {Job,Jobs} from '../desktop/jobs'
import {Media} from '../desktop/media'
import {Projects} from '../desktop/projects'
import {active,lengthOf,uid,JobSpec,Project,mainTrack} from '../core/model'
import {runAgent} from '../agent/director'
import {unload} from '../agent/brain'
import {audit} from '../core/quality'
import {cfg} from '../desktop/system'
async function test(){
 const all=await sample(),repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),media=new Media(repo,jobs,()=>{})
 await repo.create({name:'全自动验收 '+uid(),w:960,h:540,fps:25})
 await repo.edit([{op:'import',media:all}], '导入测试素材',1)
 const v=()=>active(repo.require())
 async function go(spec:Partial<JobSpec>,ids:number[],ai=false){
    const job=new Job('agent','测试',e=>{if(e.logs.at(-1)===e.detail)console.log(e.detail)})
    console.time(spec.prompt!)
    const r=await runAgent(repo,media,{prompt:'',mode:'auto',export:false,ids:ids.map(i=>all[i].id),useAI:ai,...spec},{language:'en',maxFrames:6},job)
    console.timeEnd(spec.prompt!)
    console.log(r.message,'时长',lengthOf(v())/v().fps,'日志',r.notes)
    return r
 }
 const r=await go({prompt:'剪成一条 8 秒口播，去长停顿，加字幕，导出',target:0,export:true},[0])
 assert(r.files.length===1);assert(v().name.includes("口播"));assert(lengthOf(v())<=205);assert(v().tracks[0].clips.length>0)
 const old=repo.require().active,c=mainTrack(v(),'video').clips[0]
 await go({prompt:'把选中镜头放大到 120%，静音',mode:'edit',selected:[c.id]},[0])
 assert.notEqual(old,repo.require().active);assert.equal(mainTrack(v(),'video').clips[0].scale,1.2)
 await go({prompt:'剪三条切片',mode:'shorts',count:3,target:2,export:true,captions:false},[1])
 const n=await go({prompt:'混剪成 6 秒，先给我色条再切到动态画面，导出',mode:'mix',target:6,captions:false,export:true},[0,1,2],true)
 assert(n.files.length===1);assert.equal(lengthOf(v()),150);assert(mainTrack(v(),"video").clips.length>=2)
 assert(n.report.checks.some(x=>x.includes('本机视觉模型')))
 console.log('通过',n.files,n.report.checks)
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(unload)
