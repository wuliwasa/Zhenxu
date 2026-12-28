import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {type Prefs,uid} from '../core/model'
import {seriesCounts,type SeriesState,type SeriesTick} from '../core/series'
import {type cutEpisode} from '../desktop/episode'
import {SeriesQueue} from '../desktop/series'
import {Jobs} from '../desktop/jobs'
import {cfg,init,isWithin,makeTemp,discardTemp,sleep} from '../desktop/system'

type Runner=typeof cutEpisode
async function until(predicate:()=>boolean){
 const stop=Date.now()+8000
 while(!predicate()){
   assert(Date.now()<stop,'等待分集队列超时')
   await sleep(10)
 }
}
function latch(){
 let release!:()=>void
 const wait=new Promise<void>(done=>release=done)
 return {wait,release}
}
function harness(cut:Runner,copy?:(value:string)=>void){
 const jobs=new Jobs(()=>{})
 const ticks:SeriesTick[]=[]
 const queue=new SeriesQueue(jobs,{copy,
   prefs:()=>({engine:'fast',language:'zh',directory:cfg.projects,maxFrames:8,recordProcess:false,saveFrames:false}) as Prefs,
   canRun:()=>{assert(!jobs.busy,'上一批仍在运行')},
   send:(event,data)=>{if(event==='series-tick')ticks.push({...data})}
 },cut)
 const state=()=>{assert(queue.current);return queue.current}
 const command=(op:string,data:object={})=>queue.command(op,{id:queue.current?.id,client:'local',...data})
 const done=async()=>{await until(()=>!queue.running&&!jobs.busy);return state()}
 return {queue,state,command,done,ticks}
}

// Files here stand in for a render, testing queue and path handling only.
// episode.test.ts covers the native media pipeline with a real export.
const deliver:Runner=async(input,job,onProject)=>{
 const dir=path.join(input.out,input.name+'-'+uid())
 await fs.mkdir(dir)
 const file=path.join(dir,'测试.zxproj'),mp4=path.join(dir,'成片.mp4')
 await fs.writeFile(file,'{}',{flag:'wx'})
 await onProject(file)
 job.check()
 const outputs=input.prompt==='只交工程'?[]:[mp4]
 if(outputs.length)await fs.writeFile(mp4,'test',{flag:'wx'})
 return {file,outputs,note:'本集已保存'}
}
const names=(n:number)=>'第'+n+'集'
async function fixture(root:string,n:number,broken=0){
 const source=path.join(root,'片集-'+uid())
 await fs.mkdir(source)
 for(let i=1;i<=n;i++){
    const dir=path.join(source,names(i))
    await fs.mkdir(dir)
    if(i!==broken)await fs.writeFile(path.join(dir,'镜头.mp4'),'scene '+i)
    if(i!==2)await fs.writeFile(path.join(dir,'剧本.txt'),'脚本 '+i)
 }
 await fs.writeFile(path.join(source,'BGM.wav'),'test')
 return source
}
const states=(b:SeriesState)=>b.rows.map(r=>r.status)
async function selection(root:string){
 const source=await fixture(root,5,5),calls:string[]=[]
 const h=harness(async(input,job,onProject)=>{
   assert.equal(input.root,source);assert.equal(input.fast,true)
   assert.equal(input.recordProcess,false);assert.equal(input.music,path.join(source,'BGM.wav'))
   if(input.name===names(2))assert(!input.script)
   calls.push(input.name)
   if(calls.length===1)throw Error('暂时无法导出')
   if(input.name===names(2)&&calls.length<5)throw Error('转码失败')
   return deliver(input,job,onProject)
 })
 await h.command('scan',{source})
 assert.deepEqual(states(h.state()),['waiting','waiting','waiting','waiting','blocked'])
 const {id}=h.state()
 await assert.rejects(h.command('start',{indices:[]}))
 await assert.rejects(h.command('start',{indices:[0],client:undefined}),/选择剪辑方式/)
 await assert.rejects(h.command('start',{indices:[0],client:'fake'}),/选择剪辑方式/)
 await assert.rejects(h.command('start',{id:'旧批次',indices:[0]}))
 await h.command('start',{indices:[3,0,1,1]})
 const b=await h.done()
 assert.equal(b.status,'ended')
 assert.deepEqual(calls,[1,1,2,2,4].map(names))
 assert.deepEqual(states(b),['done','failed','skipped','done','blocked'])
 assert.deepEqual(seriesCounts(b.rows),{total:4,done:2,failed:1,blocked:1,remaining:0})
 const project=await h.queue.locate(id,0,'project'),video=await h.queue.locate(id,0,'video')
 assert(isWithin(b.out,project)&&isWithin(b.out,video))
 assert.equal(await h.queue.locate(id),b.out)
 assert.equal(await h.queue.fileFor(b.rows[0].video!),video)
 assert.equal(await h.queue.fileFor('other'),'')
 await assert.rejects(h.queue.locate('other',0,'project'))
 await assert.rejects(h.queue.locate(id,2,'project'))
 await h.command('retry',{index:1})
 assert.deepEqual(states(await h.done()),['done','done','skipped','done','blocked'])
 assert.equal(await h.queue.locate(id,0,'project'),project)
 await fs.writeFile(path.join(source,names(5),'镜头.mp4'),'补入')
 await h.command('retry',{index:4})
 const all=await h.done()
 assert.deepEqual(states(all),['done','done','skipped','done','done'])
 assert.equal((await h.queue.history()).find(c=>c.id===id)?.done,4)
 assert.equal(calls.length,7)
 await h.command('new')
 assert.equal(h.queue.current,undefined)
 assert.equal(await h.queue.fileFor(b.rows[0].video!),'')
 await h.command('load',{id})
 assert.equal(await h.queue.locate(id,0,'project'),project)
}
async function controls(root:string){
 const source=await fixture(root,3),first=latch(),next=latch(),calls:string[]=[]
 const h=harness(async(input,job,onProject)=>{
   calls.push(input.name)
   job.preview?.({phase:'review',name:input.name,fps:24,frame:0,image:'data:image/jpeg;base64,AAAA'})
   job.say('检查图层')
   if(calls.length===1)await first.wait
   if(calls.length===2){
     await Promise.race([next.wait,new Promise<void>(r=>job.signal.addEventListener('abort',()=>r(),{once:true}))])
     job.check()
   }
   return deliver(input,job,onProject)
 })
 await h.command('scan',{source})
 const id=h.state().id
 await h.command('start',{indices:[0,1,2]})
 try{
   await until(()=>calls.length===1)
   assert(h.queue.running&&h.ticks.some(x=>x.index===0&&x.image))
   for(const op of ['new','scan','load','retry','resume','start'])await assert.rejects(h.command(op,{source}),/分集任务|进行|等待|停止/)
   await assert.rejects(h.command('stop',{id:'旧队列'}))
   await h.command('pause')
   assert.equal(h.state().pause,true)
 }finally{first.release()}
 const paused=await h.done()
 assert.deepEqual(states(paused),['done','waiting','waiting'])
 assert.equal(paused.status,'paused')
 assert.deepEqual(calls,[names(1)])
 const saved=await h.queue.locate(id,0,'project')
 await h.command('resume')
 try{
   await until(()=>calls.length===2)
   // Simulate an app that reads the on-disk state from an interrupted run.
   const peek=harness(deliver)
   await peek.command('load',{id})
   assert.equal(peek.state().status,'paused')
   assert.deepEqual(states(peek.state()),['done','waiting','waiting'])
   const raw=await fs.readFile(path.join(cfg.data,'分集剪辑',id+'.json'),'utf8')
   assert(!raw.includes('data:image/'))
   await h.command('stop')
   assert.equal((await h.done()).status,'paused')
 }finally{next.release()}
 assert.deepEqual(calls,[1,2].map(names))
 const restart=harness(async(...args)=>{calls.push(args[0].name);return deliver(...args)})
 const damaged='9999999999999-'+uid()+'.json'
 await fs.writeFile(path.join(cfg.data,'分集剪辑',damaged),'{')
 await restart.command('state')
 assert.equal(restart.state().id,id)
 await restart.command('resume')
 const b=await restart.done()
 assert.deepEqual(states(b),['done','done','done'])
 assert.equal(await restart.queue.locate(id,0,'project'),saved)
 assert.deepEqual(calls,[1,2,2,3].map(names))
}
async function changes(root:string){
 const source=await fixture(root,3),calls:string[]=[]
 const h=harness(async(input,...args)=>{
   assert.equal(input.music,undefined)
   calls.push(input.name)
   if(input.name===names(2))throw Error('ENOSPC')
   return deliver(input,...args)
 })
 await h.command('scan',{source})
 await fs.appendFile(path.join(source,names(1),'剧本.txt'),'变动')
 await h.command('start',{indices:[0,1,2],options:{music:false}})
 const b=await h.done()
 assert.deepEqual(calls,[names(2)])
 assert.deepEqual(states(b),['blocked','waiting','waiting'])
 assert.equal(b.status,'paused');assert(b.error)
 const next=harness(deliver)
 await next.command('load',{id:b.id})
 await next.command('retry',{index:0})
 const retry=await next.done()
 assert.equal(retry.status,'paused')
 assert.deepEqual(states(retry),['done','waiting','waiting'])
 await next.command('resume')
 assert.deepEqual(states(await next.done()),['done','done','done'])
}
async function outputs(root:string){
 const source=await fixture(root,3)
 const h=harness(async(...args)=>{
   const result=await deliver(...args)
   if(args[0].name===names(1))result.outputs=[args[0].files[0]]
   if(args[0].name===names(2))result.outputs=[result.file]
   return result
 })
 await h.command('scan',{source})
 await h.command('start',{indices:[0,1,2],options:{retry:false,prompt:'只交工程'}})
 const b=await h.done()
 assert.deepEqual(states(b),['failed','failed','done'])
 assert(b.rows.every(r=>r.attempts===1))
 assert(b.rows[2].project&&!b.rows[2].video)
 assert(isWithin(b.out,await h.queue.locate(b.id,2,'project')))
 await assert.rejects(h.queue.locate(b.id,2,'video'))
}
async function clipboardFailure(root:string){
 const source=await fixture(root,2)
 const h=harness(deliver,()=>{throw Error('剪贴板忙')})
 await h.command('scan',{source})
 const prior=h.state()
 await assert.rejects(h.command('start',{indices:[1],client:'toml'}),/剪贴板忙/)
 assert.deepEqual(h.state(),prior)
 assert(!h.queue.running)
 await h.command('start',{indices:[0]})
 assert.deepEqual(states(await h.done()),['done','skipped'])
}
async function run(){
 const base=path.resolve(__dirname,'../../bench')
 const root=await makeTemp(base)
 try{
   init(root,path.resolve(__dirname,'../../deps'))
   await clipboardFailure(root);await selection(root);await controls(root);await changes(root);await outputs(root)
   console.log('分集队列的选集、跳过、失败隔离、重试、暂停、停止、重启、文件变化和交付范围通过')
 }finally{
   assert(isWithin(base,root)&&path.dirname(root)===base)
   await discardTemp(root)
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
