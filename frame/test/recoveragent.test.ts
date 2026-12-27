import assert from 'node:assert/strict'
import {setup} from './util'
import {w,h,fixture,count,fps} from './subject-fixture'
import {active,uid,mediaBy,mainTrack} from '../core/model'
import {Projects} from '../desktop/projects'
import {Media} from '../desktop/media'
import {Job,Jobs} from '../desktop/jobs'
import {runAgent} from '../agent/director'
import {audit} from '../core/quality'
import {validate} from '../core/edit'
async function run(){
 setup()
 const a=await fixture()
 const repo=new Projects(()=>{}),queue=new Jobs(()=>{}),m=new Media(repo,queue,()=>{})
 const p=()=>repo.require(),s=()=>active(p()),clip=()=>mainTrack(s(),'video').clips[0]
 await repo.create({name:'自动恢复 '+uid(),w,h,fps})
 await repo.edit([{op:'import',media:[a]},{op:'add',asset:a.id,start:0,len:count}],'原片',p().revision)
 const original=s()
 const edit=(prompt:string,exporting=false,repairs=1)=>runAgent(repo,m,{prompt,mode:'auto',ids:p().media.map(a=>a.id),selected:[clip().id],useAI:false,faceCheck:false,export:exporting,repairs},{language:'auto',maxFrames:3},new Job('agent','局部修订',()=>{}))
 const q='物体抠像，片段帧15，保留点(172,120)，自动校正，快速。'
 const first=await edit(q)
 const asset=mediaBy(p(),clip().asset)!
 const k=asset.portrait!.subject!.anchors.find(k=>k.automatic)!
 console.log(first.notes,k)
 assert(k?.activeRange)
 assert.deepEqual(k.activeRange,[57/fps,count/fps])
 assert.equal(asset.portrait?.subject?.recover,1)
 const external=audit(p()).issues.find(x=>x.name==='自动找回了物体')
 assert.equal(external?.f,Math.round(k.time*fps))
 assert.deepEqual(p().sequences[0],original)
 assert(asset.portrait!.weak?.length)
 const rev=p().revision,old=p().media.length
 await assert.rejects(edit('沿用选区，对目标打码后导出。',true),/打码存在跟踪不稳/)
 assert.equal(p().revision,rev)
 assert.equal(old,p().media.length)
 await repo.edit([{op:'activate',id:original.id}],'复查首版',p().revision)
 await edit(q,false,0)
 assert(!mediaBy(p(),clip().asset)!.portrait?.subject?.anchors.some(z=>z.automatic))
 assert.equal(mediaBy(p(),clip().asset)!.portrait?.subject?.recover,undefined)
 await repo.edit([{op:'activate',id:p().sequences[1].id}],'复查修订版本',p().revision)
 assert.equal(clip().asset,asset.id)
 await repo.edit([{op:'split',id:clip().id,frame:35}],'切开',p().revision)
 const row=audit(p()).issues.find(x=>x.name==='自动找回了物体')
 assert.equal(row?.f,external?.f)
 assert.equal(row?.clip,mainTrack(s(),'video').clips[1].id)
 validate(p())
 console.log('助手自动补点、仅检查、原版保留、失跟时停止打码交付、分割后复查位置通过')
}
run().catch(e=>{console.error(e);process.exitCode=1})
