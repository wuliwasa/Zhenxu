
import {DirectTask} from './direct-task'
import {dialogueCaptions} from '../core/dialogue-captions'
import {isSong} from '../core/direct-review'
import {installedPacks} from './model-packs'
import {openFonts} from '../core/fonts'
import {createServer,Server} from 'node:net'
import {randomBytes} from 'node:crypto'
import {promises as f} from 'node:fs'
import path from 'node:path'
import {Projects} from './projects'
import {Jobs} from './jobs'
import {apply} from '../core/edit'
import {rememberDelivery,describe,receipt,sampleDelivery,verifiedFilm,type Delivery} from './receipt'
import {activities,recLabel} from '../core/journal'
import {Inspections} from './inspections'
import type {Task,Transcript,Word} from '../core/model'
import {cfg,atomic,log,reportError,shortHash,readJson} from './system'
import {active,uid,JobSpec,Project,Clip,lengthOf,clamp,assert,end,Asset} from '../core/model'
import {audit} from '../core/quality'
import {cutSources} from '../core/cut-sources'
import {frame} from './render'
import {extractJPEG,mediaFile} from './media'
import {directExport,deliveryScope} from './direct-delivery'
import {exportFields,readOptions} from '../agent/delegate'
import {externalCheck,checkReport,isVersionCheck} from '../agent/version-check'
import {orderPreview} from '../agent/director'
import {searchCatalog} from '../agent/catalog'
import {titleCards,captionLooks,anchors} from '../core/title-templates'
import {impactPresets} from '../core/impact'
import {directImpact} from '../agent/impact-command'
import {accents,checkAccent} from '../core/accent'
import {off,grant,type Permission as Perm} from '../core/access'
import {forget,forgetAll,remember,recalled} from './trust'
import {Serial} from './system'
const exposed=new Set('add text captionStyle font move trim split slip speed delete set key extract audioCut transition unjoin track copy group replace newTrack newSequence duplicateSequence activate marker mark unmark'.split(' '))
export class External {
  series?:{
    target:import('../core/agent-transfer').SeriesTarget & {number:number}
    finish:(file:string)=>boolean
    preview:(img:string)=>void
  }
  task?:DirectTask
  onIncluded?:(id:string)=>void
  private seenReports=new Set<string>()
  private seenFilms=new Set<string>()
  private finished=false
  recutOnly=false
  recuts?:import('./recut').Recuts
  onReview?:(data:{project:string;revision:number;flags:import('../core/story-pass').Flag[]})=>void
  permission=off()
  private session=uid()
  private eyes=new Inspections(this.session)
  server?:Server
  secret=''
  client=''
  jobs=new Set<string>()
  replay=new Map<string,{key:string;reply:Promise<any>}>()
  deliveries=new Map<string,Delivery>()
  private cancelRead=new AbortController()
  private rendering=0
  onTask(t:Task){
    if(t.state==='done'&&this.jobs.has(t.id)&&!this.deliveries.has(t.id)){
      this.deliveries.set(t.id,rememberDelivery(t))
      if(this.deliveries.size>128)this.deliveries.delete(this.deliveries.keys().next().value!)
    }
  }
  private serial=new Serial()
  private token=0
  private sources=new Map<string,Asset>()
  constructor(public projects:Projects,public queue:Jobs,public agent:(request:JobSpec)=>string,public event:(s:string,cue?:import('../core/gestures').SceneCue)=>void,public register:(id:string)=>string=id=>id){}
  hasChanged(p:Project){
    if(!this.permission.on)return false
    if(!this.sources.size)return false
    let n=0
    for(const a of p.media){
      const was=this.sources.get(a.id)
      if(!was)continue
      if(a.offline||a.changed||a.hash!==was.hash||a.path!==was.path||a.size!==was.size||a.stamp!==was.stamp||a.kind!==was.kind)return true
      n++
    }
    return n!==this.sources.size
  }
  get path(){return path.join(cfg.data,'外部连接.json')}
  private disconnect(){
    this.task=undefined
    this.token++
    this.seenReports.clear();this.seenFilms.clear();this.finished=false;this.recutOnly=false
    for(const id of this.jobs)if(this.queue.all.has(id))this.queue.control(id,'cancel')
    this.cancelRead.abort();this.cancelRead=new AbortController()
    this.sources.clear();this.deliveries.clear()
    this.session=uid();this.eyes=new Inspections(this.session)
    this.permission=off();this.secret=''
    this.server?.close();this.server=undefined;this.replay.clear();this.jobs.clear()
  }
  async stop(){
    this.disconnect()
    await this.serial.do(()=>f.unlink(this.path).catch(()=>{}))
  }
  async clearAll(){
    this.disconnect()
    return this.serial.do(async()=>{
      await f.unlink(this.path).catch(()=>{})
      await forgetAll()
      return this.permission
    })
  }
  async include(ids:string[],session:Perm){
    if(!ids.length||!session.on||!session.imports||this.permission!==session)return false
    return this.serial.do(async()=>{
      if(this.permission!==session)return false
      const p=this.projects.require(),requested=new Set(ids)
      const add=p.media.filter(a=>!this.sources.has(a.id)&&requested.has(a.id)&&!a.offline&&!a.changed)
      if(!add.length)return false
      const expanded={...session,ids:session.ids.concat(add.map(a=>a.id))}
      if(session.remember)await remember(this.projects.file,p,expanded)
      if(this.permission!==session||this.projects.p!==p&&add.some(a=>!this.projects.p?.media.some(b=>b.id===a.id&&b.hash===a.hash&&!b.changed&&!b.offline)))return false
      for(const a of add)this.sources.set(a.id,a)
      session.ids=expanded.ids
      return true
    })
  }
  restore(){return this.switchTo()}
  enable(input:Perm,recutOnly=false){return this.switchTo(input,recutOnly)}
  private switchTo(input?:Perm,recutOnly=false){
    const {file,epoch,p}=this.projects
    this.disconnect()
    const token=this.token
    const valid=()=>this.token===token&&this.projects.epoch===epoch&&this.projects.p?.id===p?.id
    return this.serial.do(async()=>{
      await f.unlink(this.path).catch(()=>{})
      if(!p)return this.permission
      if(input&&!input.on){await forget(file,p.id);return this.permission}
      if(!valid())return this.permission
      try{
        const selected=input||await recalled(file,p)
        if(!selected||!valid())return this.permission
        const access=grant(p,selected)
        assert(access.ids.length===selected.ids.length,'素材离线或已替换，请重新选择授权范围')
        if(input)await remember(file,p,access)
        if(!valid())return this.permission
        for(const a of p.media)if(access.ids.includes(a.id))this.sources.set(a.id,a)
        this.recutOnly=recutOnly
        this.permission=access
        assert(!this.hasChanged(this.projects.require()),'授权素材发生变更，请重新选择')
        await this.listen(valid)
        return this.permission
      }catch(e){
        if(valid()){
          this.disconnect()
          await f.unlink(this.path).catch(()=>{})
          await forget(file,p.id)
          throw e
        }
        return this.permission
      }
    })
  }
  private async listen(valid:()=>boolean){
    const endpoint='\\\\.\\pipe\\zhenxu-'+uid()+'-'+uid()
    this.secret=randomBytes(32).toString('hex');this.client='外部 '+uid().slice(0,6)
    this.server=createServer(s=>{
      s.setTimeout(90000,()=>s.destroy());s.on('error',()=>{})
      let buf='',used=false
      s.setEncoding('utf8')
      s.on('data',b=>{
        if(used)return
        buf+=b
        if(buf.length>2_000_000){s.destroy();return}
        if(!buf.includes('\n'))return
        used=true
        const finish=(obj:any)=>{if(!s.destroyed)s.end(JSON.stringify(obj)+'\n')}
        Promise.resolve().then(async()=>{
          const req=JSON.parse(buf.trim())
          if(!this.secret||req.secret!==this.secret||!this.permission.on)throw Error('外部连接未授权')
          if(req.requestId)assert(typeof req.requestId==='string'&&req.requestId.length<=180,'无效请求编号')
          const k=req.cmd+':'+req.requestId
          const key=req.requestId?shortHash(JSON.stringify(req.args||{})):''
          if(req.requestId&&this.replay.has(k)){
            const saved=this.replay.get(k)!
            assert(key===saved.key,'请为不同内容使用新的请求编号')
            return saved.reply
          }
          const task=this.execute(req.cmd,req.args||{},this.permission)
          if(req.requestId&&['edit','undo','export','agent','conform','note','transcribe','simulate','recut','finish'].includes(req.cmd)){
            this.replay.set(k,{key,reply:task})
            if(this.replay.size>200)this.replay.delete(this.replay.keys().next().value!)
          }
          return await task
        }).then(value=>finish({ok:true,value})).catch(e=>finish({ok:false,error:reportError(e).replace(/[A-Za-z]:[\\/][^\n]*/g,'[本地文件]')}))
      })
    })
    this.server.on('error',e=>log('本机连接',e))
    await new Promise<void>((resolve,reject)=>{this.server!.once('error',reject);this.server!.listen(endpoint,resolve)})
    if(valid())await atomic(this.path,JSON.stringify({endpoint,secret:this.secret}),async()=>assert(valid(),'工程连接已切换'))
  }
  async execute(cmd:string,args:any,perm:Perm){
    assert(perm.on&&perm===this.permission,'本次连接已关闭')
    assert(!this.recutOnly||cmd==='recut','本次只允许用 zx_recut 预览选区改动')
    assert(!this.finished,'本集已完成，请等待下一集')
    const project=this.projects.require(),recorder=this.eyes,task=this.task
    const title=Object.hasOwn(activities,cmd)?activities[cmd]:'其他请求'
    if(cmd!=='job')this.event('正在'+title)
    try{
      const out=await this.perform(cmd,args,perm)
      if(this.permission===perm&&project.id===this.projects.p?.id){
         if(task===this.task){
           task?.observe(cmd,project.revision,args,out)
           if(project.revision===this.projects.p?.revision){
             task?.pass?.remember(project,cmd,args,out)
             if(cmd==='audit'&&out&&'review' in out&&out.review?.pass)this.onReview?.({project:project.id,revision:project.revision,flags:out.review.pass.flags})
             if((cmd==='screen'||cmd==='contact')&&task?.pass&&perm.edit&&perm.words&&task.pass.accessible(project,perm.ids)){
               const {next,shown,total}=task.pass.report(project)
               Object.assign(out,{progress:{shown,total,next}})
             }
           }
         }
         if(this.series){
           if(cmd==='report'&&!(args.index||args.offset))this.seenReports.add(args.job)
           if(cmd==='output'&&!args.index)this.seenFilms.add(args.job)
           if((cmd==='frame'||cmd==='output')&&out&&'mimeType' in out&&out.mimeType==='image/jpeg'&&typeof out.data==='string')this.series.preview('data:image/jpeg;base64,'+out.data)
         }
         if(cmd!=='job')this.event(title+' · 完成',{project:project.id,action:cmd,...(cmd==='frame'&&typeof args.asset==='string'&&perm.ids.includes(args.asset)?{asset:args.asset}:{})})
         if(perm.edit)await recorder.keep(this.projects.journal,project,cmd,args,out).catch(e=>log('外部操作留存',e))
      }
      if(['script','media','music','search','timeline','frame','contact','screen','output','report','job','audit','simulate','recut'].includes(cmd))assert(perm===this.permission,'授权已撤销')
      return out
    }catch(e){
       if(this.permission===perm&&cmd!=='job')this.event(title+' · 未完成')
       throw e
    }
  }
  private async perform(cmd:string,args:any,perm:Perm){
    assert(perm.on&&perm===this.permission,'本次连接已关闭')
    const p=this.projects.require(),s=active(p)
    const selected=new Set(perm.ids)
    const visible=(c:Clip)=>c.type==='text'||c.adjustment?perm.words:!!c.asset&&selected.has(c.asset)
    const allowedMark=(m:{source?:{asset:string};review?:{original?:string;previous?:string}})=>[m.source?.asset,m.review?.original,m.review?.previous].every(a=>!a||selected.has(a))
    const media=p.media.filter(a=>selected.has(a.id))
    const scoped=(c:Clip)=>{
      const {text,name,note,bindings,...rest}=c
      const controls=bindings?.map(b=>({...b,control:{...b.control,name:perm.words?b.control.name:'控制层',program:b.control.program?{...b.control.program,signal:undefined,hasAudio:!!b.control.program.signal}:undefined}}))
      return {...rest,...(perm.words?{text,name,note}:{}),bindings:controls}
    }
    const all=s.tracks.every(t=>t.clips.every(visible))
    const readImage=async<T,>(run:(signal:AbortSignal)=>Promise<T>)=>{
      assert(perm.frames,'未授权返回画面')
      assert(this.rendering<2,'已有其他画面正在计算，请稍后重试')
      this.rendering++
      try{
        const result=await run(this.cancelRead.signal)
        assert(perm===this.permission&&p.id===this.projects.p?.id,'授权已撤销')
        return result
      }finally{this.rendering--}
    }
    const task=this.task
    const dialogue=async()=>{
      const used=new Set(s.tracks.filter(t=>!t.muted).flatMap(t=>t.clips.filter(c=>!c.muted).map(c=>c.asset)))
      const words=new Map<string,Word[]>()
      if(perm.words)for(const a of media){
        if(!used.has(a.id)||!a.audio||a.changed||a.offline||isSong(a))continue
        const cached=await readJson<Transcript|null>(mediaFile(a,'words'),null)
        if(cached?.words?.length)words.set(a.id,cached.words)
      }
      ensure()
      assert(this.projects.p?.revision===p.revision,'读取原声期间工程变化，请读最新状态后重试')
      return words
    }
    const review=(project:Project,ids=selected)=>task&&all&&perm.edit&&perm.words&&active(project).tracks.every(t=>t.clips.every(c=>c.type==='text'||c.adjustment||!!c.asset&&ids.has(c.asset)))?task.review(project,ids,cmd==='simulate'):undefined
    const authorized=()=>task===this.task&&perm===this.permission&&p.id===this.projects.p?.id
    const ensure=()=>assert(authorized(),'授权已撤销')
    const capture=(title:string,at?:number,job?:string,brief?:string)=>{
      ensure()
      const writer=this.projects.journal?.begin(p,{
         source:'direct',subject:'外部 Agent · 直剪',session:this.session,job,title:recLabel(title,180),brief:brief||title,frame:at,
         scope:['由连接的外部 Agent 决定剪辑操作','允许使用 '+media.length+' 份素材',
            ...(perm.script&&perm.words?['工程剧本']:[]),...(perm.frames?['可取画面']:[]),...(perm.words?['可读文字、转写和索引']:[]),...(perm.edit?['可修改工程']:[]),...(perm.export?['可导出']:[]),
            perm.directOnly?'已关闭委托本机助手':'本次直接操作未委托本机助手']
      })
      this.eyes.attach(writer)
      return writer
    }
    const access=()=>{
      const cut=all&&perm.edit&&perm.export&&perm.words?cutSources(p):null
      const copy=!!cut&&!cut.missing.size&&cut.used.every(a=>selected.has(a.id)&&!a.offline&&!a.changed)
      return {timeline:all,audit:all,screen:all&&perm.words&&perm.frames,simulate:all&&perm.edit,export:all&&perm.export,editable:copy,
         defaultEditable:!!(perm.directOnly&&perm.edit&&perm.words&&perm.export),delegate:!!(!perm.directOnly&&all&&perm.edit&&perm.words)}
    }
    const summarize=()=>({...(this.series?{series:this.series.target}:{}),preferred:'direct',review:review(p),models:installedPacks(),access:access(),recording:!!this.projects.journal?.enabled,project:p.id,revision:p.revision,sequence:s.id,w:s.w,h:s.h,fps:s.fps,frames:lengthOf(s),allowed:perm,tracks:s.tracks.map(t=>({id:t.id,type:t.type,cam:t.cam,locked:t.locked,muted:t.muted,hidden:t.hidden,count:t.clips.filter(visible).length,...(t.clips.every(visible)?{name:perm.words?t.name:undefined,mix:t.mix,db:t.db,automation:!!t.automation}:{} )}))})
    if(this.recuts?.guarded&&['edit','agent','undo','export','note','conform'].includes(cmd))throw Error('正在等待局部重剪验收。请使用 zx_recut，或让用户关闭重剪窗口后继续。')
    switch(cmd){
      case 'recut':{
        assert(perm.edit&&perm.words&&this.recuts,'当前没有局部重剪授权')
        if(args.asset!==undefined||args.samples!==undefined){
          const recuts=this.recuts
          assert(this.recutOnly&&perm.frames&&args.changes===undefined&&(args.asset===undefined)!==(args.samples===undefined),'请先取样，再单独提交方案。')
          const permitted=()=>media.filter(a=>a.kind==='video'&&recuts.canSample(args.ticket,a.id))
          const items=permitted()
          assert(items.length,'本次邀请不允许取视频小样或已失效。')
          const result=await readImage(async signal=>{
            const reader=await import('./contact')
            return args.asset!==undefined?reader.survey(items,args.asset,args.offset??0,signal):reader.contacts(items,args.samples,signal)
          })
          assert(permitted().length&&this.projects.p===p,'本次邀请已失效。')
          return result
        }
        return this.recuts.propose(args)
      }
      case 'status':return summarize()
      case 'finish':{
        const batch=this.series
        assert(batch&&perm.directOnly&&perm.export&&perm.edit&&perm.words&&perm.frames&&args.session===batch.target.session,'只允许完成本次外部批量任务')
        assert(args.project===p.id&&args.revision===p.revision&&typeof args.requestId==='string'&&args.requestId.trim(),'请核对本集工程编号、版本和请求编号')
        const t=this.queue.all.get(args.job)?.state
        assert(t&&t.state==='done'&&t.kind==='export'&&this.jobs.has(t.id)&&!this.queue.busy,'请等待本集导出完成')
        const record=this.deliveries.get(t.id),item=describe(t,record,true)[0]
        assert(item?.rendered&&item.editable&&!item.blocked&&item.sequence===s.id&&item.revision===p.revision,'请交付本集最新版本的成片和可编辑副本，并解决阻断项')
        assert(this.seenReports.has(t.id)&&this.seenFilms.has(t.id),'请先用 zx_report、zx_output 复查本集成片')
        const file=verifiedFilm(record)
        this.finished=true
        return {completed:p.id,next:batch.finish(file)}
      }
      case 'styles':return {accents:Object.entries(accents).map(([kind,name])=>({kind,name})),fonts:openFonts.map(({family,label,kind,files})=>({font:family,name:label,group:kind,weights:files.map(f=>f.weight)})),titles:titleCards.map(({id,name,family,anchor,seconds})=>({kind:id,name,family,anchor,seconds})),positions:anchors,subtitles:captionLooks.map(({id,name})=>({kind:id,name})),effects:impactPresets.map(({id,name,group,seconds})=>({kind:id,name,group,seconds}))}
      case 'script':{
        assert(perm.script&&perm.words,'请在外部连接中开启工程剧本与文字权限')
        const text=p.brief||'',offset=args.offset??0,limit=args.limit??8000
        assert(Number.isSafeInteger(offset)&&offset>=0&&offset<=text.length&&Number.isSafeInteger(limit)&&limit>0&&limit<=16000,'请核对剧本偏移和每次读取字数')
        return {project:p.id,revision:p.revision,total:text.length,offset,text:text.slice(offset,offset+limit),next:offset+limit<text.length?offset+limit:null}
      }
      case 'music':{
        assert(perm.words&&perm.edit&&all,'请通过 AI 剪辑复制任务，且当前时间线需允许读取与修改')
        return (task||new DirectTask('')).list(p,selected,args)
      }
      case 'media':return media.map(a=>{
        const m=a.deform
        const deform=perm.words&&m?{points:m.mesh.pins.length,keys:m.mesh.pins.reduce((n,p)=>n+p.keys.length,0),cols:m.mesh.cols,rows:m.mesh.rows,flipped:m.report?.flipped,
           ...(selected.has(m.source)?{source:m.source,start:m.first,...(perm.frames?{pins:m.mesh.pins.map((v,i)=>({index:i+1,x:v.x,y:v.y,locked:!!v.locked,radius:v.radius,poses:v.keys.length}))}:{})}:{})}:undefined
        const part=a.separated
        const separated=perm.words&&part?{method:part.method,index:part.index,peak:part.peak,rms:part.rms,error:part.error,...(selected.has(part.source)?{source:part.source,start:part.first/48000}:{})}:undefined
        const r=a.restored
        const sound=perm.words&&r?{edits:r.plan.zones.length,enabled:r.plan.zones.filter(z=>!z.off&&z.db!==0).length,over:r.over,peak:r.peak,
          ...(selected.has(r.source)?{source:r.source,start:r.first/48000}:{})}:undefined
        const scene=a.world?.world
        const world=perm.words&&scene?{frames:scene.frames,transparent:scene.transparent,lights:scene.lights.length,cameraKeys:scene.camera.length,samples:scene.samples,
          nodes:scene.nodes.map((q,i)=>({index:i+1,name:q.plate&&!selected.has(q.plate.source)?'画屏 '+(i+1):q.name,kind:q.plate?'screen':q.kind,...(q.plate&&selected.has(q.plate.source)?{screen:q.plate}:{}),locked:!!q.locked,hidden:!!q.off,keys:q.keys.length,text:q.text?.text,model:!!q.file,front:q.material.front,...(q.field?{particles:{...q.field,source:q.field.source?scene.nodes.findIndex(v=>v.id===q.field!.source)+1:undefined}}:{})}))}:undefined
        return {id:a.id,name:perm.words?a.name:undefined,music:perm.words&&isSong(a)||undefined,kind:a.kind,duration:a.duration,w:a.w,h:a.h,audio:a.audio,audioStreams:a.streams?.map(s=>({channels:s.channels,layout:s.layout,rate:s.rate})),fps:a.fps,offline:a.offline,changed:a.changed,reference:!!a.reference,sound,separated,deform,world}
      })
      case 'search':{
        assert(perm.words,'未授权读取对白和素材索引')
        const result=await searchCatalog(media.filter(a=>!a.offline&&!a.changed),args)
        assert(perm===this.permission&&p.id===this.projects.p?.id,'授权已撤销')
        return result
      }
      case 'timeline':{
        const i=Number.isSafeInteger(args.offset)?Math.max(0,args.offset):0
        const size=Number.isSafeInteger(args.limit)?clamp(args.limit,1,300):300
        const clips=[]
        let seen=0
        for(const t of s.tracks)for(const c of t.clips){
          if(!visible(c)||end(c)<=(args.from??-1)||c.start>=(args.to??Infinity))continue
          if(seen++<i||clips.length>=size)continue
          const {id,asset,type,start,len,offset,speed,muted,hidden,locked,group,caption,text}=c
          clips.push({track:t.id,...(args.compact?{id,asset,type,start,len,offset,speed,muted,hidden,locked:locked||t.locked,group,caption,text:perm.words?text:undefined}:scoped(c))})
        }
        return {...summarize(),clips,total:seen,next:i+size<seen?i+size:null,markers:perm.words&&!args.compact?s.marks.filter(allowedMark):undefined}
      }
      case 'frame':{
        assert(perm.frames,'未授权返回画面')
        let buf:Buffer
        if(args.asset){
          const a=media.find(a=>a.id===args.asset)
          if(!a||a.kind==='audio'||a.offline||a.changed)throw Error('该素材不可访问')
          assert(Number.isFinite(args.seconds??0)&&(args.seconds??0)>=0&&(a.kind==='image'||(args.seconds??0)<a.duration),'请指定有效的源时间')
          buf=await readImage(signal=>extractJPEG(a,args.seconds||0,960,540,signal))
        }else{
          const t=args.frame
          assert(Number.isInteger(t)&&t>=0&&t<lengthOf(s),'请指定有效的时间线帧号')
          assert(s.tracks.every(k=>k.clips.every(c=>c.start>t||end(c)<=t||visible(c))),'画面含有未授权的片段或字幕')
          buf=await readImage(signal=>frame(p,t,Math.min(540,Math.round(1300*Math.min(s.h,s.w)/Math.max(s.h,s.w))),signal))
        }
        assert(perm===this.permission&&p.id===this.projects.p?.id,'授权已撤销')
        return {mimeType:'image/jpeg',data:buf.toString('base64')}
      }
      case 'contact':return readImage(async signal=>{
        const reader=await import('./contact')
        if(args.asset!==undefined){
          assert(args.samples===undefined,'asset 自动取样和 samples 定点取样请二选一')
          return reader.survey(media,args.asset,args.offset??0,signal,task?.pass?data=>{
            if(authorized())task.pass?.retain(args.asset,data)
          }:undefined)
        }
        return reader.contacts(media,args.samples,signal)
      })
      case 'screen':{
        assert(perm.words&&perm.frames&&all,'逐镜审片需要授权整条时间线、文字和画面')
        const revision=p.revision
        assert(args.project===p.id&&args.sequence===s.id&&args.revision===revision,'请先读取当前工程、时间线和版本')
        const result=await readImage(async signal=>(await import('./screen')).screen(p,s,args,signal,args.overview?task?.pass?.sheet(p):undefined))
        const now=this.projects.require()
        assert(now.revision===revision&&active(now).id===s.id,'审片期间时间线变化，请重新读取状态')
        return result
      }
      case 'transcribe':{
        assert(perm.words,'请先授权文字与对白')
        assert(Array.isArray(args.ids)&&args.ids.length>=1&&args.ids.length<=32,'请选择 1 至 32 份音视频')
        const ids=[...new Set<string>(args.ids)]
        const list=ids.map(id=>{
          const a=media.find(a=>a.id===id)
          assert(a&&a.audio&&!a.changed&&!a.offline,'所选项目没有可读的已授权音轨')
          return a
        })
        const language=args.language||'auto'
        assert(['auto','zh','en','ja','ko','de','fr','es','ru','it','pt','yue'].includes(language),'不支持该语言')
        assert(![...this.jobs].some(id=>{
          const t=this.queue.all.get(id)?.state
          return t?.kind==='asr-direct'&&['running','queued'].includes(t.state)
        }),'请等待本次连接的转写完成')
        const id=this.queue.start('asr-direct','外部请求本地转写',async j=>{
          const {transcript}=await import('./speech')
          j.check();ensure()
          let lines=0
          for(const [i,a] of list.entries()){
             j.check();ensure()
             const tr=await transcript(a,language,j.signal,(v,d)=>j.update((i+v)/list.length,d+' · '+(i+1)+' / '+list.length))
             if(task===this.task)task?.pass?.invalidateSpeech()
             lines+=tr.lines.length
          }
          j.check();ensure()
          return {message:'已在本机转写 '+list.length+' 份素材，共 '+lines+' 行对白'}
        },'speech')
        this.jobs.add(id)
        return {job:id,then:'完成后使用 zx_search，mode=words，按需翻页。'}
      }
      case 'note':{
        assert(perm.edit&&perm.words,'写入批注需要编辑和文字授权')
        assert(args.revision===p.revision&&p.id===args.project&&s.id===args.sequence,'批注对应的时间线已更新，请重新读取')
        assert(typeof args.text==='string'&&args.text.trim()&&args.text.length<=1000,'请提供 1 到 1000 字的明确批注')
        const at=args.frame??0
        assert(Number.isSafeInteger(at)&&at>=0&&at<Math.max(1,lengthOf(s)),'批注帧超出时间线')
        const title=recLabel(args.title||'外部审片批注',90)
        const record=capture(title,at,undefined,args.text)
        assert(record,'已关闭剪辑记录，无法写入批注')
        return record.wrap(async()=>{
          record.take(p,s,{kind:'note',title,why:args.text,at,revision:p.revision})
          await record.flush()
          return {record:record.id,revision:p.revision,frame:at}
        })
      }
      case 'conform':{
        assert(perm.frames&&all,'验版需要返回画面的权限和时间线全部素材及文字授权')
        assert(selected.has(args.asset),'请指定单个已授权的基准视频')
        const spec=externalCheck(p,args)
        assert(![...this.jobs].some(id=>{
          const job=this.queue.all.get(id)?.state
          return job?.kind==='conform'&&['running','queued'].includes(job.state)
        }),'已有验版任务进行中，请等候或取消')
        const id=this.queue.start('conform','外部请求逐帧验版',async j=>{
          j.check()
          assert(perm===this.permission&&p.id===this.projects.p?.id,'授权已撤销')
          const result=await (await import('./conform')).conform(this.projects,spec,j)
          assert(perm===this.permission&&p.id===this.projects.p?.id,'授权已撤销')
          return result
        },'render',spec)
        this.jobs.add(id)
        return {job:id}
      }
      case 'audit':{
        assert(all,'审片需授权时间线中的所有素材和文字')
        const {checks,issues}=audit(p,s)
        if(task?.pass&&perm.words&&perm.edit){
          task.pass.assess(p,await dialogue())
        }
        const verdict=review(p)
        if(verdict?.pass)for(const q of verdict.pass.flags)issues.push({kind:'warn',name:q.message.split('。')[0],f:q.frame,end:q.stop,detail:q.message})
        if(verdict)checks.push(...verdict.advice)
        const record=perm.edit?capture('检查当前时间线',issues[0]?.f):undefined
        if(record)await record.wrap(async()=>{
          record.take(p,s,{kind:'check',title:'检查 '+checks.length+' 项，'+issues.length+' 处需复核',at:issues[0]?.f,revision:p.revision,notes:[...checks,...issues.map(i=>'F'+i.f+' · '+i.name)]})
        })
        ensure()
        return {checks,review:verdict&&{...verdict,audited:true},issues:issues.map(x=>perm.words?x:{name:x.name,f:x.f,kind:x.kind})}
      }
      case 'simulate':
      case 'edit':{
        assert(perm.edit,'当前连接为只读')
        assert(Number.isSafeInteger(args.revision)&&args.revision===p.revision,'修改需要当前版本，请重新读取时间线')
        assert(args.project===p.id&&args.sequence===s.id,'请基于当前工程和时间线重读')
        assert(Array.isArray(args.ops)&&args.ops.length<=600,'一批最多 600 项')
        const allowed=new Set(s.tracks.flatMap(t=>t.clips.filter(visible).map(c=>c.id)))
        let operations=args.ops.slice()
        let captions:ReturnType<typeof dialogueCaptions>['summary']|undefined
        let score:Awaited<ReturnType<DirectTask['score']>>|undefined
        for(const [i,item] of args.ops.entries()){
          if(item.op==='dialogue'){
            assert(perm.words&&all&&args.ops.length===1,'原声字幕须单独提交，需要文字和当前时间线权限')
            const plan=dialogueCaptions(p,await dialogue(),item)
            captions=plan.summary
            operations=plan.ops
            continue
          }
          if(item.op==='score'){
            assert(perm.words&&all&&args.ops.length===1,'配乐须在剪好画面后单独提交，需要文字和当前时间线权限')
            score=await (task||new DirectTask('')).score(p,selected,item,await dialogue())
            ensure()
            assert(p.revision===this.projects.p?.revision,'配乐准备期间工程已更新，请重读工程')
            // Only these locally built operations can include a library import. Never trust client ops.
            operations=score.ops
            continue
          }
          if(item.op==='card'){
            assert(perm.words&&all,'添加名字卡需要时间线和文字授权')
            continue
          }
          if(item.op==='accent'){
            assert(all&&perm.words&&allowed.has(item.id),'分层镜头需要时间线全部素材和文字授权，且源片段必须已存在')
            checkAccent(item)
            continue
          }
          if(item.op==='impact'){
            assert(all&&perm.words,'添加独立特效层需要授权当前时间线的全部素材和文字')
            operations[i]=directImpact(s,item)
            continue
          }
          assert(exposed.has(item.op),'该操作未开放')
          if(!perm.words)assert(!['text','captionStyle','font','marker','mark','unmark'].includes(item.op)&&!['text','name','note'].some(k=>Object.hasOwn(item.patch||{},k)||Object.hasOwn(item,k)),'文字没有授权')
          if(item.asset)assert(selected.has(item.asset),'未授权的素材')
          if(item.op==='marker')assert(allowedMark(item),'未授权的标记来源')
          if(item.op==='mark'&&item.patch?.review)assert(allowedMark(item.patch),'未授权的复核内容')
          if(['mark','unmark'].includes(item.op))assert(s.marks.some(m=>m.id===item.id&&allowedMark(m)),'未授权的标记')
          if(['add','text'].includes(item.op))assert(!item.mode||item.mode==='overlay','外部新增仅允许叠放')
          if(item.op==='track'){
             const tr=s.tracks.find(t=>t.id===(item.track||item.id))
             assert(tr&&!tr.locked&&tr.clips.every(c=>visible(c)&&!c.locked),'整轨混音需要解锁并授权轨道内所有内容')
             assert(!item.ids&&item.patch&&Object.keys(item.patch).every(k=>['automation','mix','muted','db','hidden','rack'].includes(k)),'外部轨道指令仅可改变混音、静音或可见性')
             continue
          }
          if(item.op==='transition'||item.op==='unjoin'){
            assert(all&&perm.words&&!item.ids&&allowed.has(item.id)&&allowed.has(item.right),'转场需要授权整条时间线和文字内容，且左右两段都可访问。')
          }
          if(item.op==='speed')assert(!item.ripple,'外部变速不可移动未选中的片段')
          if(!['newTrack','newSequence','duplicateSequence','marker','mark','unmark','add','text'].includes(item.op)){
            if(item.op==='activate'){
              const target=p.sequences.find(x=>x.id===item.id)
              assert(args.ops.length===1&&all&&perm.words&&target?.tracks.every(t=>t.clips.every(visible)),'切换时间线需单独提交并授权相关内容');continue
            }
            if(item.ids!==undefined)assert(!Object.hasOwn(item,'id')&&item.op!=='trim'&&Array.isArray(item.ids)&&item.ids.length&&item.ids.length<=600,'该指令的目标片段无效')
            for(const id of item.ids||[item.id])assert(allowed.has(id),'未授权的片段')
          }
          if(['newSequence','duplicateSequence'].includes(item.op))assert(args.ops.length===1&&perm.words&&all,'创建时间线需要单独提交并授权当前内容')
        }
        if(cmd==='simulate'){
          assert(all,'预演需要授权当前时间线的全部素材及文字')
          if(args.frame!=null)assert(perm.frames,'未授权返回画面')
          const record=capture('预演 · '+(args.reason||'验证剪辑方案'),args.frame)
          const run=async()=>{
            if(record)record.card.state='preview'
            const temp=apply(p,operations,this.client,'预演',!!score?.added,false,record?.observer).p
            const seq=active(temp),frames=lengthOf(seq)
            const report=audit(temp,seq)
            const result={captions,score:score?.summary,review:review(temp,score?.added?new Set([...selected,score.added]):selected),revision:p.revision,w:seq.w,h:seq.h,fps:seq.fps,frames,ops:args.ops.length,issues:report.issues.slice(0,80).map(x=>({kind:x.kind,f:x.f,name:x.name})),total:report.issues.length,committed:false,record:record?.id}
            record?.take(temp,seq,{kind:'check',title:'预演检查 · '+report.issues.length+' 处需复核',at:args.frame??report.issues[0]?.f,notes:report.issues.map(i=>'F'+i.f+' · '+i.name)})
            if(args.frame==null)return result
            assert(Number.isSafeInteger(args.frame)&&args.frame>=0&&args.frame<frames,'请指定预演区间内的帧号')
            const bytes=await readImage(signal=>frame(temp,args.frame,Math.min(540,Math.round(1280*Math.min(seq.h,seq.w)/Math.max(seq.h,seq.w))),signal))
            return {...result,preview:{mimeType:'image/jpeg',data:bytes.toString('base64')}}
          }
          return record?record.wrap(run,()=> 'preview'):run()
        }
        const title=recLabel(args.reason||'外部修改',180)
        const record=capture(title,undefined,undefined,recLabel(args.reason||title,1050))
        const submit=async()=>{
          const result=await this.projects.edit(operations,title,args.revision,this.client,!!score?.added,p.id,authorized,record?.observer)
           .catch(e=>{if(!perm.words)throw Error('编辑请求未生效，请检查版本、权限、锁定和参数范围');throw e})
          record?.committed(result.revision)
          if(score?.added&&authorized()){
            const a=this.projects.require().media.find(a=>a.id===score!.added)
            if(a){
              this.sources.set(a.id,a)
              perm.ids=[...perm.ids,a.id]
              selected.add(a.id)
              this.onIncluded?.(a.id)
            }
          }
          return {...result,captions,score:score?.summary,review:review(this.projects.require()),active:this.projects.require().active,record:record?.id}
        }
        return record?record.wrap(submit):submit()
      }
      case 'undo':{
        assert(perm.edit&&args.revision===p.revision,'撤销需要当前版本和写入权限')
        const record=capture('撤销最近一次直剪')
        const undo=async()=>{
          await record?.flush()
          const result=await this.projects.restore('undo',undefined,this.client,args.revision,authorized)
          const restored=this.projects.require()
          record?.take(restored,active(restored),{kind:'undo',title:'撤销外部修改',revision:result.revision})
          record?.committed(result.revision)
          return {...result,record:record?.id}
        }
        return record?record.wrap(undo):undo()
      }
      case 'plan':case 'agent':{
        assert(!perm.directOnly,'当前只允许外部 Agent 直接剪辑。请自行取样、制定剪辑方案并通过 zx_edit 修改工程。')
        assert(!isVersionCheck(String(args.prompt||'')),'请使用 zx_conform 对比时间线和已授权的基准视频')
        const options=readOptions(args,lengthOf(s))
        assert(perm.edit&&all&&perm.words&&p.revision===args.revision,'派任务需要写入权限、文字及当前素材授权和最新版本')
        const ids:string[]=args.ids||perm.ids;assert(Array.isArray(ids)&&ids.length>0&&ids.every(x=>selected.has(x)),'请选择已授权的素材')
        assert(!args.export||perm.export,'未允许导出')
        const chosen=args.selected??[]
        assert(Array.isArray(chosen)&&chosen.length<=600&&chosen.every(id=>s.tracks.some(t=>t.clips.some(c=>c.id===id&&visible(c)))),'指定片段未授权或已不存在')
        if(args.frame!=null)assert(Number.isSafeInteger(args.frame)&&args.frame>=0&&args.frame<=lengthOf(s),'播放头超出当前时间线')
        assert(typeof args.prompt==='string'&&args.prompt.trim()&&args.prompt.length<=3200,'剪辑要求需在 1 到 3200 个字符间')
        if(args.reference!=null)assert(typeof args.reference==='string'&&ids.includes(args.reference)&&media.some(a=>a.id===args.reference&&a.kind==='video'),'参考片必须包含在已授权且本次选用的素材 ID 里。')
        const spec:JobSpec={...options,...(args.reference?{pace:{source:args.reference}}:{}),externalRequest:true,selected:chosen,frame:args.frame??0,faceCheck:args.faceCheck!==false,mode:args.mode||'auto',prompt:String(args.prompt||'').slice(0,3200),ids:[...new Set(ids)],useCloud:false,useAI:args.useAI!==false,export:args.export===true&&perm.export,language:'auto'}
        if(cmd==='plan')return orderPreview(p,spec)
        const id=this.agent(spec)
        this.jobs.add(id);return {job:id}
      }
      case 'export':{
        assert(perm.export&&all&&args.revision===p.revision,'导出需要单独授权、当前素材范围及最新版本')
        if(task?.pass)assert(![...this.jobs].some(id=>{const job=this.queue.all.get(id)?.state;return job?.kind==='asr-direct'&&['running','queued'].includes(job.state)}),'正在转写，请等 zx_job 完成再复审。')
        const editorial=task&&perm.edit&&perm.words?task.verify(p,selected,args.keepWhole,perm.frames,args.keepRisk):[]
        const folder=path.join(path.dirname(this.projects.file),'导出')
        const choices=Object.fromEntries(Object.keys(exportFields).filter(k=>Object.hasOwn(args,k)).map(k=>[k,args[k]]))
        const options=readOptions(choices,lengthOf(s))
        assert(args.editable===undefined||typeof args.editable==='boolean','请检查可编辑交付参数')
        const editable=args.editable??!!(perm.directOnly&&perm.edit&&perm.words)
        assert(!editable||perm.words&&perm.edit,'附带可编辑工程还需要编辑和文字授权。')
        const copy=editable?deliveryScope(p,selected):undefined
        const id=this.queue.start('export','外部请求导出',async job=>{
          job.check();ensure()
          const record=capture('导出和复核成片',undefined,job.id)
          const run=async()=>{
            await record?.flush()
            job.check();ensure()
            const result=await directExport(this.projects,p,copy,folder,job,options,authorized,editorial)
            const {checks,issues}=result.report
            record?.take(p,s,{kind:'deliver',title:'导出成片 · '+issues.length+' 处需复核',why:result.message,revision:p.revision,at:issues[0]?.f,notes:[...checks,...issues.map(i=>'F'+i.f+' · '+i.name)]})
            return {...result,record:record?.id}
          }
          return record?record.wrap(run,()=> 'done',job):run()
        },'heavy')
        this.jobs.add(id);return {job:this.register(id)}
      }
      case 'report':case 'output':case 'job':case 'cancel':{
        const t=this.queue.all.get(args.job)
        if(!t||!this.jobs.has(args.job))throw Error('仅可查看本次连接创建的任务')
        if(cmd==='cancel')this.queue.control(args.job,'cancel')
        const state=t.state
        const deliveries=this.deliveries.get(args.job)
        if(cmd==='report'||cmd==='output'){
           assert(state.state==='done','任务尚未完成')
           if(cmd==='report'&&state.kind==='conform'){
             assert(perm.frames&&selected.has(state.result.spec.asset)&&(!Object.hasOwn(args,'index')||args.index===0),'未授权的基准或结果序号无效')
             return checkReport(state.result,state.result.cw,state.result.ch,args.offset??0)
           }
           if(cmd==='report')return receipt(state,deliveries,perm.words,args.index??0,args.offset??0)
           assert(perm.export&&perm.frames,'需要本次导出和返回画面的独立授权')
           const index=args.index??0
           const item=describe(state,deliveries,perm.words)[index]
           assert(item?.rendered&&Number.isSafeInteger(args.frame)&&args.frame<(item.frames??0),'没有对应成片或帧号超出范围')
           return readImage(signal=>sampleDelivery(deliveries,index,args.frame,signal))
        }
        return {state:state.state,...(state.state==='done'?{versions:describe(state,deliveries,perm.words)}:{}),progress:state.progress,detail:perm.words?state.detail.replace(/[A-Za-z]:[\\/][^\n]*/g,'[本地文件]'):undefined}
      }
      default:throw Error('不支持的命令')
    }
  }
}
