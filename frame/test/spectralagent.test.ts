import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {sample} from './util'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {Media,probe,inputArgs} from '../desktop/media'
import {Projects} from '../desktop/projects'
import {Jobs,Job} from '../desktop/jobs'
import {active,mainTrack,findClip,mediaBy,type JobSpec} from '../core/model'
import {frequencyTask,makeSoundPlan} from '../agent/spectral-command'
import {inspectChange} from '../agent/spectral'
import {runAgent,orderPreview} from '../agent/director'
import {pairedRepair} from '../core/spectral'
import {readSignal} from '../desktop/spectral'
import {validate} from '../core/edit'

async function test(){
 const files=await sample(),dir=await makeTemp()
 try{
   for(const x of ['不要频谱修音，只调画面','标题写“频谱修音，4500 Hz 提高12dB”','关闭降噪','人声轨加上齿音处理器','只检查频谱降噪','混音台旁通齿音','画面降噪，人声增强'])assert(!frequencyTask(x),x)
   assert.throws(()=>frequencyTask('频谱修音，把 3900 到 3800 Hz 降低 9 dB'),/频段/)
   assert.throws(()=>frequencyTask('频谱修音，把 5-8 kHz 提高19 dB'),/增益/)
   assert.throws(()=>frequencyTask('频谱修音，片段内 2 到 1.2秒，降低 12 分贝'),/秒数/)
   assert.throws(()=>frequencyTask('恢复修音前原声，片段内 2 到 3秒'),/整段/)
   const move=frequencyTask('频谱修音，时间线 3 到 4 秒，1.5-2 kHz，提高 3 dB，只处理左声道')!
   console.log('频段',move)
   const mapped=makeSoundPlan(move,{a:4800,b:240000},1.5,2)!.zones[0]
   assert.deepEqual([mapped.a,mapped.b,mapped.lo,mapped.hi,mapped.db,mapped.side],[76800,148800,1500,2000,3,'left'])
   const weak=frequencyTask('消除60Hz电流声，减轻齿音，自动学习底噪')!
   assert.deepEqual(weak.steps.map(x=>x.op),['hum','clean','ess'])
   assert.equal(weak.steps[0].mains,60)
   assert.match(inspectChange({samples:10,rms:.2,peak:.7,over:0,before:{rms:.4,peak:.8,over:0}},weak).issue,/电平/)
   assert.match(inspectChange({samples:10,rms:.2,peak:1.1,over:1,before:{rms:.2,peak:.8,over:0}},weak).issue,/过载/)
   const file=path.join(dir,'测试原声.mov')
   await ff([...inputArgs(files[0].path),...inputArgs(files[3].path),'-map','0:v','-map','1:a','-c:v','copy','-af','pan=stereo|c0=c0|c1=0.5*c0','-c:a','pcm_s24le','-t','8',file])
   const a=await probe(file)
   const repo=new Projects(()=>{}),queue=new Jobs(()=>{}),media=new Media(repo,queue,()=>{})
   await repo.create({name:'修音助手',w:640,h:360,fps:30,dir})
   const p=()=>repo.require(),s=()=>active(p()),video=()=>mainTrack(s(),'video').clips,lanes=()=>s().tracks.filter(t=>t.type==='audio'&&t.clips.length)
   await repo.edit([{op:'import',media:[a,files[3]]},{op:'add',asset:a.id,offset:.25,start:0,len:108,patch:{db:-4}},{op:'add',asset:a.id,offset:4,start:108,len:105}],'添加视频',p().revision)
   const orig=s().id,projectFile=repo.file
   const task=()=>new Job('agent','频谱修音',()=>{})
   const spec=(prompt:string,opts:Partial<JobSpec>={}):JobSpec=>({prompt,mode:'auto',ids:[a.id],selected:[video()[0].id],frame:15,useAI:false,faceCheck:false,captions:false,export:false,...opts})
   const run=(x:JobSpec,j=task())=>runAgent(repo,media,x,{maxFrames:3,fast:true,language:'auto'},j)
   const prec=spec('选中片段频谱修音，只处理左声道，片段内 0.5 到 2.3 秒，4500 到 9000 Hz 降低 12 dB，画面放大到 112%。')
   const plan=orderPreview(p(),prec)
   console.log('预读',plan.summary,plan.notes)
   assert.equal(plan.mode,'edit');assert(plan.notes.join().includes('4500–9000 Hz'))
   assert.equal(orderPreview(p(),spec('只检查频谱修音')).mode,'audit')
   assert.equal(orderPreview(p(),spec('选中片段频谱降噪不要导出',{export:true})).export,false)
   assert.throws(()=>orderPreview(p(),spec('保持原声，频谱修音')),/保护原声/)
   await assert.rejects(()=>run({...prec,ids:[files[3].id]}),/授权/)
   const empty=task();empty.cancel()
   await assert.rejects(()=>run(prec,empty))
   assert.equal(s().id,orig);assert.equal(p().media.length,2)
   const done=await run(prec)
   console.log('局部',done.notes)
   assert.notEqual(s().id,orig);assert.equal(lanes().length,1)
   assert.equal(video()[0].db,-4);assert.equal(video()[0].scale,1.12)
   assert(!video()[0].denoise&&video()[0].muted&&!video()[1].muted)
   const audio=()=>lanes()[0].clips[0],sound=()=>mediaBy(p(),audio().asset)!
   const one=sound()
   assert(one.restored&&one.restored.plan.zones.length===1)
   const zone=one.restored.plan.zones[0]
   assert.deepEqual([zone.a,zone.b,zone.lo,zone.hi,zone.db,zone.side],[36000,122400,4500,9000,-12,'left'])
   const input=await readSignal(a,2,{a:12000,b:12000+one.restored.length})
   const out=await readSignal(one,2,{a:0,b:one.restored.length})
   let changed=0
   for(let i=0;i<out.pcm.length;i++){
     if(input.pcm[i]===out.pcm[i])continue
     changed++
     assert(i%2===0&&i/2+12000>=zone.a&&i/2+12000<zone.b)
   }
   assert(changed>5000)
   await assert.rejects(()=>run(spec('对选中片段减轻齿音')),/授权/)
   const data=await run(spec('选中片段自动学习底噪，减轻齿音，并消除 50 Hz 电流声。',{ids:[a.id,one.id]}))
   console.log('追加处理',data.notes)
   assert.equal(sound().restored?.plan.zones.length,4)
   assert.equal(lanes().length,1);assert.equal(audio().db,-4)
   await repo.open(projectFile,true)
   validate(p());assert.equal(sound().restored?.plan.zones.length,4)
   const all=()=>p().media.map(x=>x.id)
   await run(spec('恢复修音前的原声',{ids:all()}))
   assert.equal(audio().asset,a.id);assert(audio().audioOnly&&audio().offset===.25)
   assert.equal(pairedRepair(p(),s(),video()[0].id),audio().id)
   await run(spec('选中片段频谱降噪，取片段 0.1 到 0.5 秒作为底噪样本',{ids:all()}))
   assert.equal(lanes().length,1);assert.equal(sound().restored?.plan.print?.auto,false)
   assert.deepEqual(sound().restored?.plan.print,{auto:false,a:16800,b:36000})
   await repo.edit([{op:'activate',id:orig}],'原始',p().revision)
   const limited=await run(spec('频谱修音，片段内 0.2 到 2.8 秒，300 到 3000 Hz 降低 8 dB。',{range:[30,60]}))
   const bounded=sound().restored!.plan.zones.at(-1)!
   assert.deepEqual([bounded.a,bounded.b,bounded.db],[60000,108000,-8])
   await repo.edit([{op:'activate',id:orig}],'原始',p().revision)
   await repo.edit([{op:'duplicateSequence'}],'短段复修',p().revision)
   await repo.edit([{op:'trim',id:video()[0].id,start:30,end:32}],'短段复修',p().revision)
   const severe=spec('选中片段频谱降噪。')
   const count=()=>fs.readdir(path.dirname(repo.file)).then(names=>names.filter(v=>v.endsWith('.wav')).length)
   const before=await count(),rev=p().revision
   await assert.rejects(()=>run({...severe,repairs:1}),/整体电平/)
   assert.equal(await count(),before);assert.equal(p().revision,rev)
   const retry=await run(severe)
   assert.equal(retry.notes.filter(t=>t.includes('轮修音返工')).length,2)
   assert.equal(await count(),before+1)
   assert.equal(sound().restored!.plan.zones[0].db,-2.25)
   console.log('强噪声测试',retry.notes)
   await repo.edit([{op:'activate',id:orig}],'原始',p().revision)
   const version=p().media.length
   const pair=await run(spec('全片频谱修音，减轻齿音，横竖各一版。',{selected:[],ratio:'pair'}))
   console.log('成对版本',pair.notes)
   assert.equal(pair.sequences.length,2);assert.equal(p().media.length,version+2)
   for(const id of pair.sequences){
      const take=p().sequences.find(q=>q.id===id)!
      assert.equal(take.tracks.filter(t=>t.type==='audio'&&t.clips.length===2).length,1)
      for(const c of mainTrack(take,'video').clips)assert.notEqual(pairedRepair(p(),take,c.id),c.id)
   }
   await repo.edit([{op:'activate',id:orig}],'原始',p().revision)
   await run(spec('第1个镜头放大到 117%，第2个镜头频谱修音，降低齿音',{selected:[]}))
   assert.equal(video()[0].scale,1.17);assert(!video()[0].muted&&video()[1].muted)
   assert.equal(lanes()[0].clips[0].start,video()[1].start)
   await repo.edit([{op:'activate',id:orig}],'原始',p().revision)
   const render=await run(spec('按顺序剪成 4 秒混剪，频谱降噪，保留画面，导出并复检。',{mode:'mix',target:4,selected:[],export:true}))
   console.log('自动组片',render.message,render.notes)
   assert.equal(render.files.length,1);assert(render.snapshot)
   const movie=await probe(render.files[0]);assert(movie.audio&&movie.duration>3.9&&movie.duration<4.1)
   assert(lanes().some(t=>t.clips.some(c=>mediaBy(p(),c.asset)?.restored)))
   await repo.open(render.snapshot,true);validate(p())
   assert(lanes()[0].clips.some(c=>mediaBy(p(),c.asset)?.restored))
   console.log('区域内变化',changed,'其余采样完全一致；配对、恢复、复检与交付工程通过')
 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
