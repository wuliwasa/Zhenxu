import {promises as fs} from 'node:fs'
import path from 'node:path'
import {active,lengthOf,assert,seqClone,uid,clamp,type Project,type Sequence} from '../core/model'
import {frameSpot,type BeginOptions,type RunCard,type ReviewStep,type PointOptions,type Activity,type RunState,type RunDetail,type EditFrame,type StepKind,recLabel} from '../core/journal'
import type {Op} from '../core/edit'
import type {Projects} from './projects'
import {checkAssets} from './projects'
import {Serial,reportError,log,exists} from './system'
import {safeFolder,diskId} from './guard'
import {recordFile,stillFile,storeFolder,getStill,putStill,validRun,cardAt,saveRecord,readRecord} from './journal-files'
import {TimelineRecord,moveRecording,bindScene,readScene,describeFrame,type Recording} from './record'
import type {Job} from './jobs'
import {sampleId} from './integrity'

export type JournalOptions={record?:boolean;stills?:boolean}
type Reader={dir:string;project:string;file:string;id:string;index:number;revision:number}
type TestSettings={read:()=>JournalOptions;notify?:(rid:string,detail?:string)=>void;idle?:()=>boolean}
const jpg=(buf?:Buffer)=>buf?'data:image/jpeg;base64,'+buf.toString('base64'):undefined
const stepAllowed=(d:RunDetail,i:number)=>Number.isSafeInteger(i)&&i>=0&&i<d.steps.length
const noMatch='当前工程已切换，请重新打开剪辑回放'
const range=(from:number,to:number)=>Array.from({length:Math.max(0,to-from)},(_,i)=>i+from)
const nextTurn=()=>new Promise<void>(r=>setImmediate(r))
const rootOf=(reader:Reader)=>reader.dir+'#'+reader.id
const cardCopy=(c:RunCard,live:boolean)=>({...c,...(c.state==='running'&&!live?{state:'interrupted' as const}:{})})
const shortFor=(s:Sequence,pixels:number)=>Math.max(16,Math.round(Math.min(s.h,s.w,pixels,pixels*1.78*Math.min(s.w,s.h)/Math.max(s.w,s.h))))
async function checked(p:Project,r:Recording,index:number,isRestore=false){
  assert(stepAllowed(r.detail,index),'未找到这一步')
  const data=readScene(r,index)
  const ready=bindScene(p,data,isRestore)
  const list=ready.assets.map(a=>({...a}))
  await checkAssets(list)
  assert(!list.some(a=>a.offline||a.changed),'原片已移动或修改，请先回到工程重连。')
  if(isRestore)for(const a of list)if(a.sample)assert(await sampleId(a.path,a.size)===a.sample,'素材指纹变化，请检查原片。')
  return ready
}

export class Writer extends TimelineRecord{
 readonly dir:string
 readonly file:string
 saved=false
 ended=false
 private startedWithPictures:boolean
 constructor(readonly library:Journal,p:Project,file:string,spec:BeginOptions){
   super(p,spec);this.startedWithPictures=library.keepsImages;this.file=file;this.dir=storeFolder(file,p.id)
 }
 readonly observer={
   before:(p:Project,op:Op)=>this.anticipate(p,op),
   after:(p:Project,op:Op,last:string,index:number)=>this.op(p,op,last,index),
   prepare:async()=>{await this.flush()}
 }
 async flush(){
   this.card.turns=this.detail.requests.length
   this.card.wantPhotos=this.startedWithPictures&&this.library.keepsImages?this.detail.steps.filter(step=>step.frames>0).length:0
   await this.library.writes.do(async()=>{
     await saveRecord(this.dir,this.record)
     this.saved=true
     this.library.invalidate(this.id)
   })
 }
 checkpoint(p:Project,s:Sequence,step:PointOptions){
   return this.take(p,s,step)
 }
 committed(revision:number){
   this.card.after=revision
   const last=this.detail.steps.at(-1)!
   last.revision=revision
 }
 async finish(state:RunState,revision?:number,error?:string){
   if(this.ended)return
   this.ended=true
   this.seal(state,revision,error)
   try{
     await this.flush()
     this.library.photos(this)
   }finally{
     this.library.active.delete(this.id)
     this.library.invalidate(this.id)
   }
 }
 async wrap<T>(task:()=>Promise<T>,finish:(value:T)=>RunState=()=> 'done',job?:Job):Promise<T>{
    if(job)job.recording=this
    let value:T
    try{
      value=await task()
    }catch(e){
      try{await this.finish(job?.signal.aborted?'cancelled':this.card.after?'error':'rejected',undefined,reportError(e))}
      catch(writeError){this.library.warn(this,writeError)}
      throw e
    }finally{if(job)job.recording=undefined}
    // Once the edit has been committed it must not be retried merely because
    // writing its human-readable status failed. The prepared record survives.
    try{await this.finish(finish(value))}catch(e){this.library.warn(this,e)}
    return value
 }
}

export class Journal{
 readonly active=new Set<string>()
 readonly writes=new Serial()
 private latest?:{path:string;stamp:string;r:Recording}
 private scheduled=new Map<string,{q:Reader;ids:number[]}>()
 private processing?:{name:string;stop:AbortController}
 private draining=false
 private viewer?:AbortController
 private ended=false
 private generation=0
 private resumeTimer?:NodeJS.Timeout
 constructor(readonly repo:Projects,private settings:TestSettings={read:()=>({})}){}
 get enabled(){return this.settings.read().record!==false}
 get keepsImages(){return this.enabled&&this.settings.read().stills!==false}
 invalidate(id:string){
    if(this.latest?.r.detail.card.id===id)this.latest=undefined
    this.settings.notify?.(id)
 }
 warn(w:Writer,e:unknown){
    log('剪辑记录写入失败',w.id,e)
    this.settings.notify?.(w.id,'未能完整保存过程。请检查本地磁盘和工程目录权限。')
 }
 begin(p:Project,b:BeginOptions){
   if(!this.enabled)return
   assert(this.repo.require().id===p.id&&this.repo.file,noMatch)
   const writer=new Writer(this,p,this.repo.file,b)
   this.active.add(writer.id)
   return writer
 }
 current(id:string,index=0):Reader{
   const p=this.repo.require()
   assert(validRun(id)&&Number.isInteger(index)&&index>=0&&index<4096,'请选择有效的剪辑记录')
   return {project:p.id,file:this.repo.file,revision:p.revision,dir:storeFolder(this.repo.file,p.id),id,index}
 }
 private check(q:Reader,strict=false){
   const p=this.repo.require()
   assert(p.id===q.project&&this.repo.file===q.file,noMatch)
   if(strict)assert(p.revision===q.revision,'回放期间工程已更新，请重新选择')
   return p
 }
 private async load(q:Reader){
   this.check(q)
   await safeFolder(q.dir,false)
   const file=recordFile(q.dir,q.id),stamp=await diskId(file)
   if(this.latest?.path===file&&this.latest.stamp===stamp)return this.latest.r
   const r=await readRecord(q.dir,q.project,q.id)
   this.check(q)
   this.latest={path:file,stamp,r}
   return r
 }
 async list(missing?:Set<string>){
   const p=this.repo.require(),file=this.repo.file,dir=storeFolder(file,p.id)
   const items:RunCard[]=[]
   let ignored=0,bytes=0,stills=0
   if(await exists(dir)){
     await safeFolder(dir,false)
     const entries=await fs.readdir(dir,{withFileTypes:true})
     const files=entries.filter(e=>e.isFile()&&!e.isSymbolicLink()&&/^[a-f0-9]{16}\.zxrec$/.test(e.name))
     let cursor=0
     await Promise.all(Array.from({length:Math.min(6,files.length)},async()=>{
       while(cursor<files.length){
         const id=files[cursor++].name.slice(0,16)
         try{
           const rec=await cardAt(dir,p.id,id)
           items.push(cardCopy(rec.card,this.active.has(id)));bytes+=rec.bytes
         }catch{ignored++}
       }
     }))
     const photos=entries.filter(x=>x.isFile()&&/^[a-f0-9]{16}-\d{1,4}\.zxjpg$/.test(x.name))
     stills=photos.length
     if(missing){
       const present=new Map<string,number>()
       for(const item of photos){
         const id=item.name.slice(0,16)
         present.set(id,(present.get(id)||0)+1)
       }
       for(const card of items)if((card.wantPhotos||0)>(present.get(card.id)||0)&&!this.active.has(card.id))missing.add(card.id)
     }
   }
   assert(this.repo.p?.id===p.id&&file===this.repo.file,noMatch)
   return {items:items.sort((a,b)=>b.start-a.start||b.before-a.before),ignored,bytes,stills,enabled:this.enabled}
 }
 async detail(id:string):Promise<RunDetail>{
   const q=this.current(id),r=await this.load(q),d=r.detail
   const pictures=await fs.readdir(q.dir).catch(()=>[] as string[])
   const found=new Set(pictures),waiting=this.scheduled.has(rootOf(q))||this.processing?.name===rootOf(q)
   this.check(q)
   const steps=d.steps.map((s,i)=>({...s,picture:found.has(path.basename(stillFile(q.dir,id,i))),waiting:waiting&&s.frames>0}))
   return {...d,steps,card:cardCopy(d.card,this.active.has(id))}
 }
 async show(id:string,index:number):Promise<EditFrame>{
   const q=this.current(id,index),r=await this.load(q)
   assert(stepAllowed(r.detail,index),'无法读取此步骤')
   const {frame,data}=describeFrame(r,index)
   frame.thumb=jpg(await getStill(q.dir,id,index))
   const p=this.check(q)
   try{
     const {s,luts,assets}=bindScene(p,data)
     const used=assets.map(a=>({...a}));await checkAssets(used)
     assert(!used.some(a=>a.offline||a.changed),'原片已移动或修改。请先回到工程重连。')
     frame.scene=s;frame.luts=luts
   }catch(e){frame.offline=recLabel(reportError(e))}
   this.check(q,true)
   return frame
 }
 cancelViewer(){
    this.viewer?.abort()
    this.viewer=undefined
 }
 async picture(id:string,index:number,at:number){
   const q=this.current(id,index)
   this.cancelViewer();const abort=this.viewer=new AbortController()
   try{
     const r=await this.load(q),p=this.check(q)
     assert(stepAllowed(r.detail,index)&&Number.isSafeInteger(at)&&at>=0,'无效的回看帧')
     const {s,project}=await checked(p,r,index)
     if(!lengthOf(s)||at>=lengthOf(s))return {empty:true}
     if(abort.signal.aborted)return
     const {frame}=await import('./render')
     const b=await frame(project,at,shortFor(s,540),abort.signal,s)
     this.check(q,true)
     if(!abort.signal.aborted)return {url:jpg(b)}
   }catch(e){
     if(!abort.signal.aborted)throw e
   }finally{if(abort===this.viewer)this.viewer=undefined}
 }
 async restore(id:string,index:number,revision:number){
   const q=this.current(id,index)
   assert(q.revision===revision,'工程有新的修改，请核对后再恢复')
   assert(!this.active.has(id),'请等待记录完成后再恢复')
   const r=await this.load(q),p=this.check(q,true)
   const {s,luts}=await checked(p,r,index,true)
   const step=r.detail.steps[index]
   const base=('回看 '+(index+1)+' · '+s.name).slice(0,150)
   const taken=new Set(p.sequences.map(a=>a.name))
   s.name=base
   for(let n=2;taken.has(s.name);n++)s.name=base+' ('+n+')'
   const title='从剪辑回放恢复 · '+step.title.slice(0,60)
   const ops:Op[]=[...Object.entries(luts).map(([key,data])=>({op:'lut',key,data})),{op:'addSequences',sequences:[s],activate:true}]
   this.check(q,true)
   const run=this.begin(p,{source:'recovery',title,brief:'取自「'+r.detail.card.title+'」第 '+(index+1)+' 步。恢复为独立时间线，原有版本保留。',frame:step.frame})
   const save=async()=>{
     if(run){
       run.take({...p,luts:{...p.luts,...luts}},s,{kind:'restore',title,at:step.frame,notes:['来源记录 '+id,'源时间线 '+step.name]})
       await run.flush()
     }
     const saved=await this.repo.edit(ops,title,revision,'过程回放',true,p.id)
     run?.committed(saved.revision)
     return {...saved,id:s.id,name:s.name,frame:step.frame}
   }
   return run?run.wrap(save):save()
 }
 /** Keep a small real render at the focus of each real edit. No screenshot,
  * microphone or desktop recording. Rebuild missing frames on request. */
 photos(w:Writer){
    if(!w.card.wantPhotos||!this.keepsImages||this.repo.p?.id!==w.card.project||this.repo.file!==w.file)return
    const q=this.current(w.id)
    this.enqueue(q,w.detail.steps)
 }
 /** Closing an editor should never wait for background renders. Resume only
  * records that explicitly requested local pictures when they were written. */
 scheduleResume(){
   clearTimeout(this.resumeTimer)
   if(!this.keepsImages||!this.repo.p||this.ended)return
   this.resumeTimer=setTimeout(()=>{void this.resumePhotos().catch(log)},900)
   this.resumeTimer.unref()
 }
 async resumePhotos(){
   const p=this.repo.p,stamp=this.generation
   const current=()=>this.generation===stamp&&this.repo.p?.id===p?.id&&this.keepsImages&&!this.ended
   if(!p||!current())return
   const missing=new Set<string>()
   const entries=await this.list(missing)
   for(const row of entries.items){
     if(!current())return
     if(!missing.has(row.id)||this.active.has(row.id))continue
     const q=this.current(row.id)
     if(this.scheduled.has(rootOf(q))||this.processing?.name===rootOf(q))continue
     try{
       const data=await this.load(q)
       if(current()&&data.detail.card.wantPhotos)this.enqueue(q,data.detail.steps)
     }catch(e){if(current())log('无法恢复回看图队列',e)}
     await nextTurn()
   }
 }
 cancelPictures(){
    ++this.generation
    clearTimeout(this.resumeTimer)
    this.scheduled.clear();this.processing?.stop.abort()
 }
 private enqueue(q:Reader,steps:ReviewStep[]){
    const ids=steps.flatMap((s,i)=>s.frames>0&&!s.picture?[i]:[])
    if(!ids.length)return
    const key=rootOf(q)
    if(!this.scheduled.has(key)&&this.processing?.name!==key)this.scheduled.set(key,{q,ids})
    void this.drain().catch(log)
 }
 async refill(id:string){
    const stamp=this.generation
    const q=this.current(id)
    assert(!this.active.has(id),'请等待剪辑完成')
    const r=await this.load(q)
    if(stamp===this.generation)this.enqueue(q,r.detail.steps)
 }
 private async drain(){
   if(this.draining||this.ended)return
   this.draining=true
   try{
    while(this.scheduled.size&&!this.ended){
      if(this.settings.idle&&!this.settings.idle()){
        await new Promise<void>(resolve=>setTimeout(resolve,370))
        continue
      }
      const [key,{q,ids}]=this.scheduled.entries().next().value!
      this.scheduled.delete(key)
      const stop=new AbortController()
      this.processing={name:key,stop}
      try{
        const r=await this.load(q)
        const {frame}=await import('./render')
        for(const i of ids){
          if(stop.signal.aborted)break
          if(this.settings.idle&&!this.settings.idle()){
            this.scheduled.set(key,{q,ids:ids.filter(j=>j>=i)})
            break
          }
          try{
            const step=r.detail.steps[i]
            if(await getStill(q.dir,q.id,i))continue
            const space=await fs.statfs(q.dir)
            if(space.bavail*space.bsize<180*1024**2)break
            const ready=await checked(this.check(q),r,i)
            const {s}=ready
            if(stop.signal.aborted)break
            const prev=step.previous
            const reusable=prev>=0&&step.frame===r.detail.steps[prev].frame&&JSON.stringify(r.frames[prev])===JSON.stringify(r.frames[i])
            const b=(reusable&&await getStill(q.dir,q.id,prev))||await frame(ready.project,step.frame,shortFor(s,288),stop.signal,s)
            if(stop.signal.aborted)break
            await this.writes.do(async()=>{
              this.check(q)
              if(!stop.signal.aborted&&await exists(recordFile(q.dir,q.id)))await putStill(q.dir,q.id,i,b)
            })
            await nextTurn()
          }catch(e){if(!stop.signal.aborted)log('回看帧待补',i,e)}
        }
      }catch(e){if(!stop.signal.aborted)log('读取剪辑过程',e)}
      finally{
        this.processing=undefined
        if(!stop.signal.aborted&&!this.scheduled.has(key))this.settings.notify?.(q.id)
      }
    }
   }finally{this.draining=false}
 }
 async drainPictures(){
   while(this.draining||this.processing||this.scheduled.size)await new Promise<void>(r=>setTimeout(r,40))
 }
 async addObservation(id:string,session:string,row:Activity){
   if(!this.enabled||this.active.has(id)||!this.repo.p)return false
   const q=this.current(id)
   return this.writes.do(async()=>{
     if(q.project!==this.repo.p?.id||!await exists(recordFile(q.dir,id)))return false
     const r=await readRecord(q.dir,q.project,id)
     this.check(q)
     if(r.detail.card.session!==session||this.active.has(id))return false
     const all=r.detail.log
     if(all.length>=2000)return true
     if(!this.keepsImages||all.reduce((v,t)=>v+(t.picture?.length||0),0)+(row.picture?.length||0)>4000000)delete row.picture
     all.push(row)
     await saveRecord(q.dir,r)
     this.invalidate(id)
     return true
   })
 }
 async copyInto(from:Project,to:Project,newFile:string,j:Job){
   const current=()=>assert(this.repo.p?.id===from.id&&this.repo.p.revision===from.revision,'打包期间工程有改动，请重新打包或取消携带剪辑过程。')
   current()
   const src=storeFolder(this.repo.file,from.id),dest=storeFolder(newFile,to.id)
   const summary=await this.list()
   assert(!summary.ignored,'存在无法识别的记录，请先检查或取消携带剪辑过程。')
   assert(!summary.items.some(a=>this.active.has(a.id)),'请等待剪辑完成，再复制本次记录。')
   let photos=0,count=0
   for(const card of summary.items){
     j.check();current()
     j.update(.972+.012*count/Math.max(1,summary.items.length),'校验剪辑记录 '+(count+1)+' / '+summary.items.length)
     const data=await readRecord(src,from.id,card.id)
     moveRecording(data,from,to)
     await saveRecord(dest,data)
     await readRecord(dest,to.id,card.id)
     for(let i=0;i<card.count;i++){
        j.check()
        const b=await getStill(src,card.id,i)
        if(!b)continue
        await putStill(dest,card.id,i,b)
        assert(await getStill(dest,card.id,i),'回看图复制后无法读取')
        photos++
     }
     count++
   }
   current()
   return {count,photos}
 }
 async forget(id:string){
    const q=this.current(id)
    assert(!this.active.has(id),'正在记录，完成后才可以移除')
    const key=rootOf(q)
    this.scheduled.delete(key)
    if(this.processing?.name===key)this.processing.stop.abort()
    await this.writes.do(async()=>{
      this.check(q)
      await safeFolder(q.dir,false)
      const entry=recordFile(q.dir,id),stamp=await diskId(entry)
      const {card}=await cardAt(q.dir,q.project,id)
      this.check(q)
      for(let i=0;i<card.count;i++){
         const file=stillFile(q.dir,id,i)
         const item=await fs.lstat(file).catch(()=>null)
         if(item?.isFile()&&!item.isSymbolicLink())await fs.unlink(file)
      }
      assert(stamp===await diskId(entry),'记录已更新，请重新选择')
      await fs.unlink(entry)
      this.invalidate(id)
    })
 }
 reset(){
    this.latest=undefined;this.cancelViewer()
    this.cancelPictures()
 }
 shutdown(){this.ended=true;this.reset()}
}
