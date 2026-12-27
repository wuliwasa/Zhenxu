import assert from 'node:assert/strict'
import {active,audition,uid,mainTrack,lengthOf,type Sequence} from '../core/model'
import {validate} from '../core/edit'
import {impactPresets} from '../core/impact'
import {planEdit,parseGoal} from '../agent/cutter'
import {collectArt} from '../agent/art'
import {flowRequest} from '../agent/flow'
import {directImpact} from '../agent/impact-command'
import {runAgent,orderPreview} from '../agent/director'
import {timeline} from './util'
import {External} from '../desktop/external'
import {Projects} from '../desktop/projects'
import {Jobs,Job} from '../desktop/jobs'
import {Media} from '../desktop/media'

async function test(){
 const p=await timeline(),s=active(p),video=mainTrack(s,'video')
 const effects=(seq:Sequence)=>seq.tracks.flatMap(t=>t.clips).filter(c=>c.adjustment)
 const run=async(prompt:string,frame=0)=>{
   const job={mode:'auto' as const,ids:p.media.map(x=>x.id),selected:[video.clips[1].id],prompt,frame}
   assert.equal(parseGoal(job,s).mode,'edit',prompt)
   assert.equal(collectArt(prompt,s.fps).art.length,0,prompt)
   const next=(await planEdit(p,job)).s
   validate(audition(p,next))
   assert.equal(lengthOf(next),lengthOf(s))
   assert.deepEqual(mainTrack(next,'video').clips.map(c=>[c.asset,c.offset,c.start,c.len,c.muted]),video.clips.map(c=>[c.asset,c.offset,c.start,c.len,c.muted]))
   assert(!effects(s).length)
   return next
 }
 for(const spec of impactPresets){
   const seq=await run('在第 1.5 秒加'+spec.name+'，持续0.7秒，中心在60% 45%')
   assert.equal(effects(seq).length,1,spec.name)
   const [fx]=effects(seq)
   assert.equal(fx.name,spec.name)
   assert.equal(fx.start,45)
   assert.equal(fx.len,21)
   assert.ok(mainTrack(seq,'video').clips.every(c=>!c.optics))
   const selected=await run('给选中的镜头加'+spec.name)
   assert.ok(mainTrack(selected,'video').clips[1].optics?.length,spec.name)
   assert.ok(!mainTrack(selected,'video').clips[0].optics)
 }
 const both=await run('在第1.5秒加一个冲击波，持续0.7秒，中心在60% 45%，强度85%，然后在第3秒加浮空余烬，持续0.8秒')
 const [first,second]=effects(both).sort((a,b)=>a.start-b.start)
 assert.deepEqual(first.optics![0].v.slice(0,5),[85,60,45,100,.7])
 assert.deepEqual([second.start,second.len],[90,24])
 const [span]=effects(await run('第2秒到第3秒加冲击波，中心在左上角'))
 assert.deepEqual([span.start,span.len,span.optics![0].v[1],span.optics![0].v[2]],[60,30,20,20])
 assert.equal(effects(await run('在播放头加重击震屏',60))[0].start,60)
 assert.equal(effects(await run('第20帧，加气流冲击'))[0].start,20)
 assert.equal(effects(await run('在00:00:02:05加冲击波'))[0].start,65)
 assert.equal(effects(await run('在0分2.5秒加Shockwave'))[0].start,75)
 assert.equal(effects(await run('在第1秒生成一个冲击波'))[0].start,30)
 const selected=await run('给选中镜头加冲击波，持续0.55秒')
 assert.equal(mainTrack(selected,'video').clips[1].optics?.[0].v[4],.55)
 assert(!mainTrack(selected,'video').clips[0].optics)
 assert(!effects(selected).length)
 const title=await run('在第1秒加标题「冲击波」')
 assert(!effects(title).length)
 assert.equal(effects(await run('在第1秒加冲击波，不要叠加浮空余烬')).length,1)
 assert.equal(flowRequest({mode:'auto',prompt:'剪成5秒成片，在第1秒加冲击波'})?.after[0].prompt,'在第1秒加冲击波')
 await assert.rejects(run('在第100秒加冲击波'),/时间线/)
 await assert.rejects(run('在第1秒加冲击波，持续45秒'),/时长/)
 await assert.rejects(run('在第1秒加冲击波，中心在188% 10%'),/坐标/)
 const op={op:'impact',kind:'shockwave',start:45,seconds:.7,strength:85,x:60,y:45}
 const next=directImpact(s,op)
 assert.deepEqual(next.patch.optics,first.optics)
 assert.throws(()=>directImpact(s,{...op,kind:'__proto__'}))
 assert.throws(()=>directImpact(s,{...op,patch:{name:'其他名称'}}))
 assert.throws(()=>directImpact(s,{...op,start:1.5}))
 const repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),ext=new External(repo,jobs,()=>{throw Error('不转交本机助手')},()=>{})
 const a=p.media[0]
 const permission={on:true,edit:true,words:true,frames:false,export:false,ids:[a.id],directOnly:true}
 ext.permission=permission
 ext.client='外部 '+uid()
 await repo.create({name:'独立特效层 '+uid(),w:640,h:360,fps:30})
 await repo.edit([{op:'import',media:[a]}],'导入素材',1)
 await repo.edit([{op:'add',asset:a.id,start:0,len:75}],'建立原片',2)
 const initial=repo.require()
 const request={project:initial.id,sequence:initial.active,revision:initial.revision,ops:[op]}
 const go=(cmd:string,args:any=request)=>ext.execute(cmd,args,permission) as Promise<any>
 permission.words=false
 await assert.rejects(go('edit'),/文字/)
 permission.words=true
 permission.ids=[]
 await assert.rejects(go('edit'),/授权/)
 permission.ids=[a.id]
 await assert.rejects(go('edit',{...request,ops:[next]}),/未开放/)
 await assert.rejects(go('edit',{...request,ops:[op,{...op,x:-5}]}),/坐标/)
 assert.equal((await go('simulate')).committed,false)
 assert.equal(initial.revision,repo.require().revision)
 assert.equal(effects(active(repo.require())).length,0)
 const saved=await go('edit')
 assert.equal(saved.revision,initial.revision+1)
 assert.equal(effects(active(repo.require())).length,1)
 assert.deepEqual(effects(active(repo.require()))[0].optics,first.optics)
 await assert.rejects(go('edit'),/版本/)
 await go('undo',{revision:saved.revision})
 assert.equal(effects(active(repo.require())).length,0)
 const pool=new Media(repo,jobs,()=>{})
 const job={mode:'auto' as const,ids:[a.id],useAI:false,captions:false,export:false,faceCheck:false,prompt:'在第 1.5 秒加一个冲击波，持续 0.7 秒，强度 85%，中心在 60% 45%，保留原声'}
 const old=active(repo.require())
 assert.equal(orderPreview(repo.require(),job).mode,'edit')
 await runAgent(repo,pool,job,{language:'auto',maxFrames:4,fast:true},new Job('agent','冲击验证',()=>{}))
 const result=active(repo.require())
 assert.notEqual(result.id,old.id)
 assert.deepEqual(effects(result)[0].optics,first.optics)
 assert.equal(effects(result)[0].start,45)
 assert.equal(effects(result)[0].len,21)
 assert.equal(lengthOf(result),75)
 assert.equal(effects(repo.require().sequences.find(x=>x.id===old.id)!).length,0)
 console.log(impactPresets.length+' 种独立特效、时点、区间、中心、强度、选区、权限、预演、直剪与撤销均通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
