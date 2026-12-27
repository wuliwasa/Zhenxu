
import assert from 'node:assert/strict'
import {sample} from './util'
import {Projects} from '../desktop/projects'
import {Jobs,Job} from '../desktop/jobs'
import {active,uid,type JobSpec,mainTrack} from '../core/model'
import {Media,probe} from '../desktop/media'
import {runAgent,orderPreview} from '../agent/director'
import {deliveryPlan} from '../agent/movie'
import {readOptions} from '../agent/delegate'
import {planEdit} from '../agent/cutter'
import {pointAt} from '../core/spatial'
import {mix0} from '../core/sound'
async function check(){
 const repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),media=new Media(repo,jobs,()=>{}),all=await sample()
 const make=(prompt:string):JobSpec=>({prompt,mode:'auto',ids:[],useAI:false,faceCheck:false})
 for(const phrase of ['片头标题“导出 5.1 声道”','不要环绕声混音，交付立体声','剪成 5.1 秒','把原片 5.1 声道转为立体声','导出5.1秒','原声不改，保留立体声'])assert(!deliveryPlan(make(phrase)).surround,phrase)
 for(const phrase of ['交付 5.1 MOV','音效从左前移到右后方','导出5.1环绕声','对白送到中置','给我 5.1 总混'])assert(deliveryPlan(make(phrase)).surround,phrase)
 assert.throws(()=>readOptions({surround:5},11))
 assert(readOptions({surround:true},15).surround)
 await repo.create({name:'空间混音 '+uid(),w:640,h:360,fps:25})
 const id=mainTrack(active(repo.require()),'audio').id
 await repo.edit([{op:'import',media:all},{op:'add',asset:all[0].id,start:0,len:50},{op:'add',asset:all[3].id,track:id,start:5,len:45},{op:'track',id,patch:{mix:{...mix0,role:'foley'}}}], '导入',1)
 const p=repo.require()
 const spec=make('对白放中置，音效从左前移到右后方，导出 5.1 ProRes 422 HQ 母版，内嵌多音轨，另附审片版，另存总混 WAV。')
 const plan=orderPreview(p,spec)
 console.log('解析',plan)
 assert.equal(plan.mode,'edit');assert.equal(plan.delivery?.surround,true)
 const orig=structuredClone(p),locked=structuredClone(p)
 mainTrack(active(locked),'audio').locked=true
 await assert.rejects(planEdit(locked,spec),/锁定/)
 await assert.rejects(planEdit(p,make('保持原声，音效从左前移到右后方')),/保护原声/)
 const job=new Job('agent','5.1 总混',()=>{})
 const result=await runAgent(repo,media,spec,{language:'en',maxFrames:3},job)
 const s=active(repo.require()),r=result.report
 console.log(s.tracks.map(t=>[t.name,t.spatial]),r.checks,r.issues)
 assert.deepEqual(orig,p)
 assert.equal(repo.require().sequences.length,2)
 assert.equal(mainTrack(s,'video').spatial?.mode,'FC')
 const effect=mainTrack(s,'audio').spatial!
 assert.deepEqual(pointAt(effect,5),{x:-1,y:0})
 assert.deepEqual(pointAt(effect,49),{x:1,y:1})
 assert.equal(r.moviePlan?.surround,true)
 assert.equal(r.delivery?.checks.find(x=>x.name==='环绕声交付')?.status,'ok')
 assert.deepEqual((await probe(result.file)).streams?.map(x=>x.channels),[6,2,2])
 assert.equal((await probe(r.attachments!.find(x=>x.role==='wavMix')!.file)).streams?.[0].channels,6)
 assert.equal((await probe(r.attachments!.find(x=>x.role==='reviewCopy')!.file)).streams?.[0].channels,2)
 console.log('按角色定向、声源移动、保护原音、锁轨与 5.1 总混、审片立体声、WAV 交付通过')
}
check().catch(e=>{console.error(e);process.exitCode=1})
