import assert from 'node:assert/strict'
import {promises as fs} from 'node:fs'
import path from 'node:path'
import {active,mainTrack,type JobSpec,mediaBy} from '../core/model'
import {validate} from '../core/edit'
import {audit} from '../core/quality'
import {meshAction,applyMeshPlan} from '../agent/mesh-command'
import {meshPlan} from '../core/deform'
import {Projects} from '../desktop/projects'
import {Media,probe,inputArgs} from '../desktop/media'
import {Job,Jobs} from '../desktop/jobs'
import {runAgent,orderPreview} from '../agent/director'
import {ff,makeTemp,discardTemp,exists} from '../desktop/system'
import {sample} from './util'
async function test(){
 const files=await sample(),dir=await makeTemp()
 const file=path.join(dir,'变形测试.png')
 await ff([...inputArgs(files[2].path),'-vf','scale=480:270','-frames:v','1',file])
 const a=await probe(file)
 const repo=new Projects(()=>{}),media=new Media(repo,new Jobs(()=>{}),()=>{})
 await repo.create({name:'网格自动化',w:640,h:360,fps:30,dir})
 const p=()=>repo.require(),s=()=>active(p()),v=()=>mainTrack(s(),'video').clips
 await repo.edit([{op:'import',media:[a]},{op:'add',asset:a.id,start:0,len:45},{op:'add',asset:a.id,start:45,len:14}],'原片',1)
 const source=s(),q=v()[0]
 const job=()=>new Job('agent','助手',()=>{})
 const spec=(prompt:string,data:Partial<JobSpec>={}):JobSpec=>({prompt,ids:p().media.map(a=>a.id),mode:'auto',selected:[v()[0].id],frame:0,useAI:false,faceCheck:false,captions:false,export:false,...data})
 const run=(text:string,extra:Partial<JobSpec>={},j=job())=>runAgent(repo,media,spec(text,extra),{maxFrames:3,fast:true,language:'auto'},j)
 for(const t of ['标题写“网格变形”','不要网格变形，只调整颜色','只检查网格变形','不要给选中片段做木偶动画','字幕内容为「网格动画，向右移动 4%」'])assert.equal(meshAction(t),undefined,t)
 const phrase='给选中片段网格变形，固定点 (30%,75%)，控制点 (50%,30%)，影响半径 12%，片段帧 18 移到 (56%,36%)，旋转 12 度，缩放 108%，片段帧 36 回原位。'
 const request=meshAction(phrase)!
 console.log('意图分离',request)
 assert(!request.clean.includes('旋转')&&!request.clean.includes('108%'))
 const {options}=meshPlan(p(),q,30)
 const result=applyMeshPlan(request,options,q,a,30)
 assert.deepEqual(result.mesh.pins[1].keys.map(k=>[k.time,k.turn,k.scale]),[[0,0,1],[.6,12,1.08],[1.2,0,1]])
 const test=(v:string)=>applyMeshPlan(meshAction(v)!,options,q,a,30)
 assert.deepEqual(test('木偶摆动，幅度 3%，循环 2 次').mesh.pins.map(v=>v.keys.length),[1,1,9])
 assert.throws(()=>test('网格变形，控制点(1%,1000%)，末帧向右移 3%'),/画面/)
 assert.throws(()=>test('网格变形，控制点(20%,20%)，片段帧 45 右移 3%'),/超出范围/)
 assert.throws(()=>test('网格动画，控制点(20%,20%)，片段帧 12，缩放到 2900%'),/网格/)
 assert.throws(()=>test('网格变形，控制点坐标(1) 缩放到 100%'),/控制点|网格/)
 const preview=orderPreview(p(),spec(phrase))
 assert.equal(preview.mode,'edit');assert.equal(preview.summary[0],'网格变形')
 assert.equal(orderPreview(p(),spec('只检查网格变形')).mode,'audit')
 const start=p().revision
 await assert.rejects(run(phrase,{selected:v().map(c=>c.id)}),/超出范围/)
 assert.equal(p().revision,start)
 const output=path.join(path.dirname(repo.file),'网格动画')
 if(await exists(output))assert.equal((await fs.readdir(output)).length,0)
 const deliver=await run(phrase,{export:true})
 const out=()=>mediaBy(p(),v()[0].asset)!
 console.log('片段姿势与交付',deliver.notes,deliver.files)
 assert.equal(deliver.files.length,1);assert(await exists(deliver.files[0]))
 assert.equal(v()[0].scale,q.scale);assert.equal(v()[0].rotation,q.rotation)
 assert.equal(out().deform?.source,a.id)
 assert.equal(out().deform?.mesh.pins[1].keys[1].turn,12)
 assert.deepEqual(p().sequences.find(x=>x.id===source.id),source)
 const before=p().revision
 await assert.rejects(run('调整网格变形，控制点2，片段帧 18，旋转 7 度',{ids:[out().id]}),/授权/)
 await assert.rejects(run('调整网格变形，控制点1，片段帧 18，旋转 7 度'),/锁定/)
 assert.equal(p().revision,before)
 await run('调整网格变形，控制点2，片段帧 18，旋转 7 度')
 assert.equal(out().deform?.mesh.pins[1].keys[1].turn,7);assert.equal(out().deform?.mesh.pins[1].keys[1].x,.56)
 await run('撤下选中的网格变形')
 assert.equal(v()[0].asset,a.id)
 const big='网格变形，固定点(30%,50%)，控制点(50%,50%)，末帧向右移 18%'
 const rev=p().revision
 await assert.rejects(run(big,{repairs:0}),/翻折/)
 await assert.rejects(run(big+'，网格长边 22 格'),/翻折/)
 assert.equal(p().revision,rev)
 const repaired=await run(big,{repairs:2})
 console.log('自动返工',repaired.notes)
 assert.equal(out().deform?.mesh.cols,8)
 assert(Math.abs(out().deform!.mesh.pins[1].keys.at(-1)!.x-.68)<1e-6)
 assert.equal(out().deform?.report?.flipped,0)
 assert(repaired.notes.some(x=>x.includes('自动返工 2 次')))
 await run('撤下网格动画')
 await run(big+'，允许翻折')
 const report=audit(p())
 assert(report.issues.some(t=>t.panel==='deform'))
 console.log('已保留翻折',report.issues.filter(x=>x.panel==='deform'))
 validate(p())
}
test().catch(e=>{console.error(e);process.exitCode=1})
