import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {sample} from './util'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {Media,probe,inputArgs} from '../desktop/media'
import {Projects} from '../desktop/projects'
import {Jobs,Job} from '../desktop/jobs'
import {active,mainTrack,mediaBy,type JobSpec} from '../core/model'
import {pairedStems} from '../core/isolation'
import {stemTask} from '../agent/isolation-command'
import {reviewSplit} from '../agent/isolation'
import {runAgent,orderPreview} from '../agent/director'
import {validate} from '../core/edit'
async function test(){
   for(const q of ['不要人声分离，只调画面','片头写「对白降噪」','请别做精细降噪','只检查人声分离','音频分离','分离音频','频谱修音，降低底噪','保留人声和音乐','把人声轨调低8分贝','人声增强'])assert(!stemTask(q),q)
   for(const [q,method,levels] of [
     ['第 2 段做精细对白降噪','high',[0,-18]],
     ['给选中段做对白降噪，环境声降低十二分贝','clean',[0,-12]],
     ['把第一个镜头的人声和背景分开，背景调低 12 分贝。','voice',[0,-12]],
     ['分离人声，把背景调低12 dB','voice',[0,-12]],
     ['把人声和背景分开，背景静音','voice',[0,-60]],
     ['提取人声','voice',[0,-60]],['去掉人声只留伴奏','voice',[-60,0]],
     ['四轨分离，鼓调小 -5 dB，贝斯提高 2dB，其余声音静音','bands',[0,-5,2,-60]],
     ['分成四个声部，伴奏降低 8 dB','bands',[0,-8,-8,-8]],
     ['全片对白降噪，标题写「人声分离」','clean',[0,-18]]
   ] as const){
     const x=stemTask(q)
     assert(x,q)
     assert.equal(x.method,method,q);assert.deepEqual(x.levels,levels,q)
   }
   assert.throws(()=>stemTask('分离人声，背景提高16分贝'),/声部增益/)
   assert.throws(()=>stemTask('提取人声，只留伴奏'),/不能同时/)
   assert(stemTask('切回分轨前的原声')!.original)
   const row=(rms:number)=>({peak:.9,rms,over:0})
   const stat={samples:30000,error:1e-8,levels:[row(.002),row(.3),row(.3)],checks:[{...row(.04),gain:[0,-18]},{...row(.1),gain:[0,-10]},{...row(.19),gain:[0,-4]}]}
   assert.equal(reviewSplit(stat,stemTask('人声降噪')!,2).tries,2)
   assert.equal(reviewSplit(stat,stemTask('人声降噪')!,0).tries,0)
   assert.equal(reviewSplit(stat,stemTask('人声降噪，环境声降低18分贝')!,2).tries,0)
   const files=await sample(),dir=await makeTemp()
   try{
     const file=path.join(dir,'原片.mov')
     await ff([...inputArgs(files[0].path),...inputArgs(files[3].path),'-map','0:v','-map','1:a','-c:v','copy','-af','pan=stereo|c0=c0|c1=0.5*c0','-c:a','pcm_s24le','-t','7',file])
     const a=await probe(file)
     const repo=new Projects(()=>{}),queue=new Jobs(()=>{}),media=new Media(repo,queue,()=>{})
     await repo.create({name:'声部助手',w:640,h:360,fps:30,dir})
     const p=()=>repo.require(),s=()=>active(p()),clips=()=>mainTrack(s(),'video').clips,audios=()=>s().tracks.filter(t=>t.type==='audio'&&t.clips.length)
     await repo.edit([{op:'import',media:[a,files[3]]},{op:'add',asset:a.id,offset:.25,start:0,len:70,patch:{db:-3}},{op:'add',asset:a.id,offset:3,start:70,len:86}],'片段',1)
     const orig=s().id
     const task=()=>new Job('agent','分轨助手',()=>{})
     const spec=(prompt:string,opts:Partial<JobSpec>={}):JobSpec=>({prompt,mode:'auto',ids:[a.id],selected:[clips()[0].id],frame:15,useAI:false,faceCheck:false,captions:false,export:false,...opts})
     const run=(x:JobSpec,j=task())=>runAgent(repo,media,x,{maxFrames:3,fast:true,language:'auto'},j)
     const trial=spec('对选中片段分离人声，背景调低12分贝，画面放大到115%。')
     const plan=orderPreview(p(),trial)
     console.log('计划',plan.summary,plan.notes)
     assert.equal(plan.mode,'edit')
     assert.equal(orderPreview(p(),spec('只检查人声分离')).mode,'audit')
     assert.throws(()=>orderPreview(p(),spec('保持原声，分离人声')),/保护原声/)
     assert.throws(()=>orderPreview(p(),spec('保持原声，调色 → 四轨分离')),/原声保护/)
     await assert.rejects(()=>run({...trial,ids:[files[3].id]}),/授权/)
     const z=task();z.cancel()
     await assert.rejects(()=>run(trial,z))
     assert.equal(s().id,orig);assert.equal(p().media.length,2)
     const done=await run(trial)
     console.log('完成',done.notes)
     assert.notEqual(s().id,orig);assert.equal(audios().length,2)
     assert.equal(clips()[0].scale,1.15);assert.equal(clips()[0].db,-3)
     assert(clips()[0].muted&&!clips()[1].muted)
     assert.equal(audios()[1].db,-12)
     assert(pairedStems(p(),clips()[0].id))
     validate(p())
     const all=()=>p().media.map(x=>x.id)
     await assert.rejects(()=>run(spec('选中片段切回分轨前的原声')),/授权/)
     await run(spec('选中片段切回分轨前的原声',{ids:all()}))
     assert(!clips()[0].muted&&audios().every(t=>t.clips[0].muted))
     await run(spec('选中片段启用分轨版',{ids:all()}))
     assert(clips()[0].muted&&audios().every(t=>!t.clips[0].muted))
     await repo.edit([{op:'activate',id:orig}],'原始',p().revision)
     const count=async()=>(await fs.readdir(path.dirname(repo.file))).filter(n=>n.endsWith('.wav')).length
     const prev=await count(),rev=p().revision
     await assert.rejects(()=>run(spec('第一个镜头做对白降噪 → 第99个镜头变成黑白')))
     assert.equal(await count(),prev);assert.equal(p().revision,rev)
     const double=await run(spec('全片对白降噪，横竖各一版',{selected:[]}))
     assert.equal(audios().length,2);assert.equal(audios()[0].clips.length,2)
     console.log('全片',double.notes)
     assert.equal(await count(),prev+4)
     await repo.edit([{op:'activate',id:orig}],'原始',p().revision)
     const edited=await run(spec('按顺序剪成4秒混剪 → 全片四轨分离，鼓调低6分贝，贝斯静音 → 导出并复检',{target:4,selected:[],export:true}))
     assert.equal(edited.files.length,1);assert(edited.snapshot)
     const movie=await probe(edited.files[0])
     assert(movie.audio&&movie.duration>3.9&&movie.duration<4.1)
     await repo.open(edited.snapshot,true);validate(p())
     assert.equal(audios().length,4)
     assert.equal(audios()[1].db,-6);assert(audios()[2].muted)
     assert(audios().every(t=>t.clips.every(c=>mediaBy(p(),c.asset)?.separated)))
     console.log('人声分离、指定增益、自动复核、重混、保护、横竖复用、失败回滚、四轨交付通过')
   }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
