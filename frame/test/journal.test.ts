import assert from 'node:assert/strict'
import {promises as fs} from 'node:fs'
import {active,uid,mainTrack,lengthOf} from '../core/model'
import {apply} from '../core/edit'
import {recLabel,atSameTime} from '../core/journal'
import {Job,Jobs} from '../desktop/jobs'
import {Journal} from '../desktop/journal'
import {TimelineRecord,readScene,bindScene} from '../desktop/record'
import {recordFile,readRecord,stillFile,storeFolder} from '../desktop/journal-files'
import {Projects} from '../desktop/projects'
import {External} from '../desktop/external'
import {Media} from '../desktop/media'
import {runAgent} from '../agent/director'
import {sample,root} from './util'

async function run(){
 const assets=(await sample()).slice(0,4)
 const repo=new Projects(()=>{}),jobs=new Jobs(()=>{})
 const permission={on:true,directOnly:true,edit:true,words:true,frames:true,export:true,ids:assets.map(a=>a.id)}
 const ext=new External(repo,jobs,()=>{throw Error('不应转交本机助手')},()=>{})
 ext.permission=permission
 ext.client='外部 '+uid()
 const changed:string[]=[]
 const options={record:true,stills:true}
 const lib=repo.journal=new Journal(repo,{read:()=>options,notify:id=>changed.push(id)})
 await repo.create({name:'过程回放 '+uid(),w:640,h:360,fps:30})
 await repo.edit([{op:'import',media:assets}],'导入素材',1)
 const file=repo.file,project=repo.require().id
 const base=()=>({revision:repo.require().revision,project,sequence:repo.require().active})
 const go=(cmd:string,args:any={})=>ext.execute(cmd,args,permission) as Promise<any>
 assert.equal((await go('status')).preferred,'direct')
 await assert.rejects(go('agent',{prompt:'剪辑',revision:base().revision}),/直接剪辑/)
 await assert.rejects(go('plan',{prompt:'自审',revision:base().revision}),/直接剪辑/)
 const ops=[
   {op:'add',asset:assets[0].id,start:0,len:42,offset:.1},
   {op:'add',asset:assets[1].id,start:42,len:48},
   {op:'text',start:1,len:40,text:'校对台 A',caption:true},
   {op:'add',asset:assets[3].id,start:0,len:60,patch:{db:-10}}
 ]
 const grid=await go('contact',{samples:[{asset:assets[0].id,seconds:.1},{asset:assets[1].id,seconds:.3},{asset:assets[2].id}]})
 assert.equal(grid.preview.mimeType,'image/jpeg');assert.equal(grid.samples[1].seconds,.3)
 assert(!JSON.stringify(grid.samples).includes(assets[0].name))
 await assert.rejects(go('contact',{samples:[{asset:uid()}]}),/授权/)
 await assert.rejects(go('contact',{samples:Array(13).fill({asset:assets[0].id})}),/12/)
 permission.frames=false
 await assert.rejects(go('contact',{samples:[{asset:assets[0].id}]}),/画面/)
 await assert.rejects(go('simulate',{...base(),ops,frame:0}),/画面/)
 permission.frames=true
 permission.words=false
 await assert.rejects(go('transcribe',{ids:[assets[0].id]}),/文字/)
 await assert.rejects(go('note',{...base(),text:'检查'}),/文字/)
 permission.words=true
 const pre=await go('simulate',{...base(),ops,reason:'拟组接'})
 assert.equal(pre.committed,false)
 assert.equal((await lib.detail(pre.record)).card.state,'preview')
 assert.equal(lengthOf(active(repo.require())),0)
 const save=await go('edit',{...base(),reason:'接上第二个镜头，加入字幕和环境音',ops})
 assert.equal(save.revision,3)
 const page=await go('screen',{...base(),limit:1,pictures:false})
 assert.equal(page.next,1);assert.equal(page.shots[0].lines[0].text,'校对台 A');assert(!page.preview)
 const seam=await go('screen',{...base(),center:42})
 assert.equal(seam.preview.mimeType,'image/jpeg');assert.deepEqual(seam.samples,[38,39,40,41,42,43,44,45,46])
 assert.equal(seam.shots.length,2);assert.equal(repo.require().revision,3)
 await assert.rejects(go('screen',{...base(),revision:1}),/版本/)
 permission.frames=false
 await assert.rejects(go('screen',base()),/授权/)
 permission.frames=true;permission.words=false
 await assert.rejects(go('screen',base()),/授权/)
 permission.words=true
 const previous=permission.ids;permission.ids=[assets[0].id]
 await assert.rejects(go('screen',base()),/授权/)
 permission.ids=previous
 const log=await lib.detail(save.record)
 assert.equal(log.steps.length,5);assert.equal(log.card.source,'direct')
 assert.equal(log.card.after,save.revision);assert.equal(log.steps.at(-1)?.revision,save.revision)
 assert.deepEqual(log.steps.map(x=>x.clips),[0,1,2,3,4])
 assert.deepEqual(log.steps.map(x=>x.previous),[-1,0,1,2,3])
 assert.equal(atSameTime(60,60,log.steps[1]),30)
 assert(log.steps[2].frame>=42)
 const a=await lib.show(save.record,2)
 assert.equal(a.scene&&mainTrack(a.scene,'video').clips.length,2)
 assert.equal(a.scene&&mainTrack(a.scene,'text').clips.length,0)
 assert(a.tracks.some(t=>t.clips.some(c=>c.changed)))
 console.log('时间线步骤',log.steps.map(q=>q.title),'已对照',a.changes)
 const sample1=await lib.picture(save.record,1,18)
 const sample2=await lib.picture(save.record,3,18)
 assert(sample1?.url?.startsWith('data:image/jpeg;base64,')&&sample2?.url!==sample1?.url)
 assert((await lib.picture(save.record,0,0))?.empty)
 await lib.drainPictures()
 const populated=await lib.detail(save.record)
 assert(populated.steps.slice(1).every(x=>x.picture))
 assert((await lib.show(save.record,2)).thumb)
 const note=await go('note',{...base(),text:'已核对第 43 帧的切点',frame:42})
 assert.equal((await lib.detail(note.record)).card.session,log.card.session)
 assert.equal(base().revision,3)
 const original=repo.require().active
 const undone=await go('undo',{revision:3})
 assert.equal((await lib.detail(undone.record)).steps.at(-1)?.kind,'undo');assert.equal(lengthOf(active(repo.require())),0)
 await lib.drainPictures()
 options.stills=false
 await assert.rejects(lib.restore(save.record,2,3),/新的修改/)
 assert.equal(base().revision,4)
 const res=await lib.restore(save.record,2,4)
 assert.equal(res.revision,5)
 assert.equal(repo.require().sequences.length,2);assert.equal(lengthOf(active(repo.require())),90)
 assert.notEqual(res.id,original);assert.equal(repo.require().active,res.id)
 assert.equal(mainTrack(active(repo.require()),'text').clips.length,0)
 const cut=mainTrack(active(repo.require()),'video').clips[0]
 const copy=await go('edit',{...base(),ops:[{op:'set',id:cut.id,patch:{scale:1.4}},{op:'delete',id:cut.id}]})
 assert.equal(mainTrack((await lib.show(copy.record,1)).scene!,'video').clips[0].scale,1.4)
 assert.equal(mainTrack((await lib.show(copy.record,2)).scene!,'video').clips.length,1)
 await assert.rejects(go('edit',{...base(),ops:[{op:'add',asset:assets[2].id,len:16,start:0},{op:'add',asset:assets[0].id,len:-1,start:0}]}))
 assert.equal(base().revision,6)
 const entries=await lib.list()
 assert(entries.items.some(c=>c.state==='rejected'&&c.after===undefined))
 assert(entries.items.some(c=>c.source==='recovery'))
 await repo.restore('undo');assert.equal(lengthOf(active(repo.require())),90)
 const media=new Media(repo,jobs,()=>{}),job=new Job('agent','自动修改',()=>{})
 const rec=lib.begin(repo.require(),{source:'assistant',job:job.id,title:'局部修改'})!
 const data=await rec.wrap(()=>runAgent(repo,media,{prompt:'把选中镜头放大到 120%，静音',ids:[assets[0].id,assets[1].id],selected:[cut.id],mode:'edit',useAI:false,export:true},{language:'zh',maxFrames:6,fast:true},job),()=> 'done',job)
 assert.equal(data.files.length,1)
 const seg=await lib.detail(rec.id)
 assert.equal(seg.card.after,repo.require().revision)
 assert(['edit','check','save','deliver'].every(k=>seg.steps.some(s=>s.kind===k)))
 for(let i=0;i<seg.steps.length;i++){
   const x=await lib.show(rec.id,i)
   assert(x.scene,x.offline)
 }
 console.log('助手步骤',seg.steps.map(s=>s.title))
 const final=await lib.show(rec.id,seg.steps.length-1)
 assert.equal(mainTrack(final.scene!,'video').clips[0].scale,1.2)
 assert.equal(mainTrack((await lib.show(save.record,1)).scene!,'video').clips[0].scale,1)
 const stores=storeFolder(file,project)
 const entry=recordFile(stores,save.record)
 const rw=await readRecord(stores,project,save.record)
 const snapshot=readScene(rw,1)
 assert.throws(()=>bindScene({...repo.require(),media:[]},snapshot),/原片/)
 const temp=structuredClone(repo.require())
 temp.media[0].offline=true
 assert.throws(()=>bindScene(temp,snapshot,true),/原片/)
 lib.reset()
 await repo.open(file)
 assert.equal((await lib.detail(save.record)).steps.length,5)
 assert((await lib.show(save.record,1)).thumb)
 assert.deepEqual((await lib.show(save.record,3)).tracks.map(t=>t.clips.length),[...(await lib.show(save.record,3)).scene!.tracks.map(t=>t.clips.length)])
 const rev=base().revision
 await assert.rejects(lib.restore(save.record,200,rev))
 await assert.rejects(lib.detail('../invalid'))
 const hidden=await repo.duplicate('只有工程 '+uid(),root,false,new Job('pack','不带回看',()=>{}))
 const backup=new Projects(()=>{})
 const review=backup.journal=new Journal(backup)
 await backup.open(hidden.file)
 assert.equal((await review.list()).items.length,0)
 const bundle=await repo.duplicate('工程附记录 '+uid(),root,true,new Job('pack','交接',()=>{}),true)
 const moved=(await backup.open(bundle.file)).project
 assert.notEqual(moved.id,project)
 assert.equal((await review.list()).items.length,(await lib.list()).items.length)
 assert.equal((await review.detail(save.record)).origin,repo.require().name)
 const old=await review.show(save.record,2)
 assert(old.thumb&&old.scene,old.offline)
 const restored=await review.restore(save.record,2,moved.revision)
 assert.equal(restored.revision,2)
 assert.equal(backup.require().sequences.length,moved.sequences.length+1)
 assert.equal(lengthOf(active(backup.require())),90)
 assert(backup.require().media.every(a=>!a.offline&&!a.changed))
 await review.drainPictures()
 review.shutdown()
 const raw=await fs.readFile(entry)
 raw[raw.length-2]^=16;await fs.writeFile(entry,raw)
 lib.reset()
 await assert.rejects(lib.restore(save.record,2,rev),/校验/)
 assert.equal(base().revision,rev)
 assert(await fs.stat(stillFile(stores,save.record,1)))
 await lib.forget(save.record);await assert.rejects(fs.stat(entry));await assert.rejects(fs.stat(stillFile(stores,save.record,1)))
 assert(changed.includes(save.record))
 const bad=lib.begin(repo.require(),{source:'delegate',title:'取消任务'})!,cancel=new Job('agent','取消',()=>{})
 await assert.rejects(bad.wrap(async()=>{cancel.cancel();cancel.check()},()=> 'done',cancel))
 assert.equal((await lib.detail(bad.id)).card.state,'cancelled')
 options.record=false
 assert(!lib.begin(repo.require(),{source:'assistant',title:'不留存'}))
 assert(!recLabel('key: sk-abcd1234123456 和 Bearer code https://server/deploy').includes('abcd'))
 const bulk=structuredClone(repo.require())
 const many=new TimelineRecord(bulk,{source:'direct',title:'长批次'})
 const N=600
 const t0=Date.now()
 const r=apply(bulk,Array.from({length:N},(_,i)=>({op:'text',text:'字 '+i,start:i*10,len:10})),'外部测试','600 步',false,true,{
   before:(p,w)=>many.anticipate(p,w),after:(p,w,last,i)=>many.op(p,w,last,i),prepare:async()=>{}
 })
 assert.equal(many.record.frames.length,N+1)
 assert(many.record.pool.length<1000)
 assert.equal(lengthOf(readScene(many.record,N).s),lengthOf(active(r.p)))
 console.log('600 步 / ms',Date.now()-t0,'单条未压缩记录',JSON.stringify(many.record).length)
 lib.shutdown()
 console.log('回放、逐步恢复、缓存和授权通过')
}
run().catch(e=>{console.error(e);process.exitCode=1})
