import path from 'node:path'
import {promises as fs} from 'node:fs'
import {type Prefs,assert,uid} from '../core/model'
import {type SeriesState,type SeriesOptions,type SeriesCard,type SeriesStep,type SeriesTick,seriesOptions,seriesCounts} from '../core/series'
import {direction} from '../core/direct-review'
import {agentBrief,isClient,type SeriesTarget} from '../core/agent-transfer'
import {directEpisode} from './agent-episode'
import {cutEpisode} from './episode'
import {type EpisodeSource,scanSeries,checkSource} from './series-scan'
import {Jobs,Job} from './jobs'
import {atomic,cfg,isWithin,localPath,reportError,log,shortHash,Serial} from './system'

type Item={source:EpisodeSource;status:SeriesStep;attempts:number;detail:string;file?:string;outputs?:string[]}
type Batch={client?:string;id:string;name:string;source:string;out:string;updated:number;status:SeriesState['status'];options:SeriesOptions;items:Item[];error?:string}
type Hosts={library?:import('./music').MusicLibrary;copy?:(task:string)=>void;prefs:()=>Prefs;send:(name:string,value:any)=>void;canRun:()=>void}
const key=/^\d{13}-[a-f0-9]{16}$/
const fileAt=(id:string)=>{assert(key.test(id),'无效的分集编号');return path.join(cfg.data,'分集剪辑',id+'.json')}
function stamp(){const d=new Date(),two=(v:number)=>('0'+v).slice(-2);return d.getFullYear()+two(d.getMonth()+1)+two(d.getDate())+'-'+two(d.getHours())+two(d.getMinutes())+two(d.getSeconds())}
function visible(b:Batch,pause:boolean):SeriesState{
 const {items,...info}=b
 return {...info,pause,rows:items.map(({source:s,status,detail,attempts,file,outputs},index)=>({
    index,name:s.name,count:s.files.length,script:s.script&&path.basename(s.script),music:s.music&&path.basename(s.music),status,detail,attempts,
    project:!!file,video:outputs?.length?shortHash(b.id+':'+index+':'+outputs[0]):undefined
 }))}
}
async function ordinaryFolder(folder:string){
 const p=localPath(folder),st=await fs.lstat(p)
 assert(st.isDirectory()&&!st.isSymbolicLink()&&(await fs.realpath(p)).toLowerCase()===p.toLowerCase(),'请选择普通本地文件夹')
}
async function verifiedOutput(out:string,file:string,project:boolean){
 assert(isWithin(out,localPath(file))&&(project?/\.zxproj$/i:/\.(mp4|webm|mov|m4v)$/i).test(file),'交付路径不在本批目录内')
 const st=await fs.lstat(file)
 assert(st.isFile()&&st.size>0&&!st.isSymbolicLink()&&(await fs.realpath(file)).toLowerCase()===file.toLowerCase(),'文件已移动或不可用')
 return file
}
export class SeriesQueue{
 private batch?:Batch
 private pause=false
 private live?:Job
 private tick?:SeriesTick
 private serial=new Serial()
 private busy=false
 private handoff?:{target:SeriesTarget;text:string}
 private phase?:SeriesState['phase']
 constructor(private jobs:Jobs,private host:Hosts,private cut:typeof cutEpisode=cutEpisode){}
 get current(){return this.batch&&{...visible(this.batch,this.pause),phase:this.phase}}
 get running(){return this.busy}
 private publish(){this.host.send('series-state',this.current)}
 private async persist(b:Batch){
    b.updated=Date.now()
    await atomic(fileAt(b.id),JSON.stringify(b))
    this.publish()
 }
 private async read(id:string){
    const file=fileAt(id),st=await fs.lstat(file)
    assert(st.isFile()&&!st.isSymbolicLink()&&st.size<64*1024*1024,'分集记录过大或不是普通文件')
    const b:Batch=JSON.parse(await fs.readFile(file,'utf8'))
    assert(b.id===id&&Array.isArray(b.items)&&b.items.length>0&&b.items.length<=300&&path.basename(localPath(b.out)).startsWith('分集剪辑-'),'分集记录已损坏')
    assert(b.client===undefined||b.client==='local'||isClient(b.client),'批次中的剪辑方式不可用')
    localPath(b.source)
    b.options=seriesOptions(b.options)
    for(const row of b.items){
       if(row.status==='running'){row.status='waiting';row.detail='上次中断，继续时新建工程'}
    }
    b.status=b.items.some(r=>r.status==='waiting')?'paused':'ended'
    return b
 }
 private async ids(){
    const files=await fs.readdir(path.join(cfg.data,'分集剪辑')).catch(e=>{if(e.code==='ENOENT')return [] as string[];throw e})
    const ids=files.filter(n=>n.endsWith('.json')&&key.test(n.slice(0,-5))).map(n=>n.slice(0,-5))
    const byUpdate=await Promise.all(ids.map(async id=>({id,m:(await fs.lstat(fileAt(id)).catch(()=>undefined))?.mtimeMs||0})))
    return byUpdate.sort((a,b)=>b.m-a.m||b.id.localeCompare(a.id)).map(v=>v.id)
 }
 async history(){
    const items:SeriesCard[]=[]
    for(const id of (await this.ids()).slice(0,30)){
      try{
        const b=this.batch?.id===id?this.batch:await this.read(id)
        const {total,done}=seriesCounts(visible(b,false).rows)
        items.push({id,client:b.client,name:b.name,status:b.status,total,done,updated:b.updated})
      }catch(e){log('跳过无法读取的分集记录',id,e)}
    }
    return items.sort((a,b)=>b.updated-a.updated)
 }
 async fileFor(key:string){
   const b=this.batch
   if(!b)return ''
   const item=b.items.find((r,i)=>r.outputs?.[0]&&shortHash(b.id+':'+i+':'+r.outputs[0])===key)
   return item?.outputs?.[0]?verifiedOutput(b.out,item.outputs[0],false).catch(()=>''):''
 }
 async locate(id:string,index?:number,kind?:string){
   const b=this.batch
   assert(b&&id===b.id,'已切换批次，请重试')
   await ordinaryFolder(b.out)
   if(index===undefined)return b.out
   const item=b.items[index]
   assert(item,'请选择一集')
   return verifiedOutput(b.out,kind==='project'?item.file||'':item.outputs?.[0]||'',kind==='project')
 }
 // A live run owns its batch until all child processes have settled.
 command(op:string,x:any={}){
   return this.serial.do(async()=>{
     if(op==='state'){
       if(!this.batch&&!x.empty){
         for(const id of await this.ids()){
           try{this.batch=await this.read(id);break}catch(e){log('分集记录不可用',id,e)}
         }
       }
       return {batch:this.current,tick:this.tick}
     }
     if(op==='copy'){
       assert(this.host.copy&&this.busy&&this.handoff&&this.batch?.status==='running'&&this.batch.id===x.id,'当前没有可复制的外部任务')
       this.host.copy(this.handoff.text)
       return this.current
     }
     if(op==='pause'||op==='stop'){
       assert(this.busy&&this.live&&this.batch&&this.batch.id===x.id,'当前没有正在剪辑的批次')
       if(op==='pause')this.pause=!this.pause
       else {this.batch.status='stopping';this.live.cancel()}
       this.publish()
       return this.current
     }
     assert(!this.busy,'分集任务还在进行，请先暂停或停止')
     this.host.canRun()
     this.tick=undefined
     if(op==='load'){this.batch=await this.read(x.id);return this.current}
     if(op==='new'){this.batch=undefined;return}
     if(op==='scan'){
       const source=localPath(x.source)
       await ordinaryFolder(source)
       assert(path.parse(source).root!==source,'请选择具体片集文件夹')
       const list=await scanSeries(source)
       assert(list.length,'此处没有可识别的分集素材')
       this.host.canRun()
       this.batch={id:Date.now()+'-'+uid(),updated:Date.now(),name:path.basename(source),source,out:'',status:'draft',
          items:list.map(s=>({source:s,status:s.issue?'blocked':'waiting',detail:s.issue||'',attempts:0})),options:seriesOptions(x.options)}
       return this.current
     }
     // Prepare a draft privately. A refused clipboard write must not change selection or retry state.
     const b=this.batch&&structuredClone(this.batch)
     assert(b&&b.id===x.id,'队列已变化，请重新选择')
     const start=b.status==='draft'
     const client=x.client
     assert(client==='local'||isClient(client),'请选择剪辑方式')
     if(!start)assert((x.prior??'local')===(b.client||'local'),'剪辑方式已变化，请重新选择批次')
     let only:Set<Item>|undefined
     if(op==='start'&&start){
       const chosen=new Set<number>(Array.isArray(x.indices)?x.indices:[])
       assert(b.items.some((i,n)=>!i.source.issue&&chosen.has(n)),'请至少选择一集可剪素材')
       b.options=seriesOptions(x.options)
       const dir=localPath(this.host.prefs().directory||cfg.projects)
       await fs.mkdir(dir,{recursive:true});await ordinaryFolder(dir)
       const out=path.join(dir,'分集剪辑-'+stamp()+'-'+uid().slice(-5))
       b.out=out
       b.items.forEach((row,index)=>{if(!row.source.issue)row.status=chosen.has(index)?'waiting':'skipped'})
     }else if(op==='retry'&&!start){
       const targets=b.items.filter((row,i)=>(row.status==='failed'||row.status==='blocked')&&(x.index===undefined||x.index===i))
       assert(targets.length,'没有需要重试的集数')
       const latest=await scanSeries(b.source)
       only=new Set(targets)
       for(const row of targets){
          const found=latest.find(v=>v.folder===row.source.folder&&v.name===row.source.name)
          if(!found||found.issue){row.status='blocked';row.detail=found?.issue||'原集目录已移动';continue}
          if(isClient(client)&&(b.options.music?found.fingerprint!==row.source.fingerprint:(found.withoutMusic||found.fingerprint)!==(row.source.withoutMusic||row.source.fingerprint))){
            row.status='blocked';row.detail='本集素材已变动，请重新扫描并核对选集';continue
          }
          row.source=found;row.status='waiting';row.detail=''
       }
       if(!targets.some(r=>r.status==='waiting')){this.batch=b;await this.persist(b);return this.current}
     }else assert(op==='resume'&&!start&&b.items.some(r=>r.status==='waiting'),'没有待继续的任务')
     await ordinaryFolder(start?path.dirname(b.out):b.out)
     this.host.canRun()
     b.client=client
     if(isClient(client)){
       const prefs=this.host.prefs(),o=b.options
       const rows=b.items.filter(r=>r.status==='waiting'&&(!only||only.has(r)))
       const target={batch:b.id,session:uid(),count:rows.length}
       const prompt=[o.prompt||'逐集剪成完整短片，保留关键对白和原声，删去重复镜头。',o.ratio?'画幅 '+o.ratio+'。':'跟随本集原片画幅。',
         !o.music?'不另加配乐。':''].filter(Boolean).join('\n')
       const text=agentBrief({client,bridge:prefs.bridge||'',series:target,access:{on:true,ids:[],directOnly:true,
         frames:true,words:true,edit:true,export:true,script:rows.some(r=>!!r.source.script)},
         movie:true,music:o.music,library:!!this.host.library,captions:o.captions,record:prefs.recordProcess!==false,speech:prefs.asrReady!==false,prompt})
       assert(this.host.copy,'当前无法写入剪贴板')
       this.host.copy(text)
       this.handoff={target,text}
       this.phase='preparing'
     }
     this.busy=true;this.pause=false
     try{
       if(start)await fs.mkdir(b.out)
       this.batch=b
       b.status='running';b.error=undefined
       await this.persist(b)
       const id=this.jobs.start('series','分集剪辑 · '+b.name,job=>this.run(b,job,only),'heavy')
       this.live=this.jobs.all.get(id)
     }catch(e){this.handoff=undefined;this.phase=undefined;this.busy=false;b.status='paused';b.error=reportError(e);this.publish();throw e}
     return this.current
   })
 }
 private async run(b:Batch,job:Job,only?:Set<Item>){
   const prefs={...this.host.prefs()},cfg=b.options,total=b.items.filter(r=>r.status!=='skipped').length
   let finished=b.items.filter(r=>!['skipped','waiting'].includes(r.status)).length
   const direct=this.handoff?.target
   const wantMusic=direction(cfg.prompt,cfg.music).music!=='off'
   let number=0
   const current=()=>b.items.find(r=>r.status==='running')
   try{
     for(const [index,row] of b.items.entries()){
       if(row.status!=='waiting'||(only&&!only.has(row)))continue
       if(this.pause||job.signal.aborted)break
       if(direct)this.phase='preparing'
       const s=row.source
       try{await checkSource(s,b.source,!cfg.music)}
       catch(e){row.status='blocked';row.detail=reportError(e);finished++;await this.persist(b);continue}
       for(let turn=0;turn<=(!direct&&cfg.retry?1:0);turn++){
         if(job.signal.aborted)break
         row.status='running';row.attempts++;row.detail=turn?'自动重试':'准备素材'
         this.tick={id:b.id,index,progress:0,detail:row.detail}
         await this.persist(b)
         const child=new Job('agent',s.name,t=>{
           if(job.signal.aborted)return
           const progress=Math.max(this.tick?.progress||0,Math.min(.998,t.progress||0))
           job.update((finished+progress)/total,s.name+' · '+t.detail)
           this.tick={id:b.id,index,progress,detail:t.detail,image:this.tick?.image}
           this.host.send('series-tick',{...this.tick,image:undefined})
         })
         child.state.state='running'
         let last=0
         child.preview=v=>{
           if(!v.image||job.signal.aborted||Date.now()-last<140||!this.tick)return
           last=Date.now();this.tick.image=v.image;this.host.send('series-tick',this.tick)
         }
         const abort=()=>child.cancel()
         job.signal.addEventListener('abort',abort,{once:true})
         try{
           job.check()
           await ordinaryFolder(b.out)
           if(turn)await checkSource(s,b.source,!cfg.music)
           const cut:typeof cutEpisode=direct?(input,work,store)=>directEpisode(input,work,store,
              {...direct,number:++number},()=>!this.pause&&!job.signal.aborted&&b.items.some((it,i)=>i>index&&it.status==='waiting'&&(!only||only.has(it))),
              phase=>{this.phase=phase;this.publish()}):this.cut
           const {file,outputs,note}=await cut({...cfg,root:b.source,name:s.name,folder:s.folder,files:s.files.slice(),script:s.script,music:wantMusic?s.music:undefined,autoMusic:wantMusic,library:wantMusic?this.host.library:undefined,
             out:b.out,fast:prefs.modelReady===false||prefs.engine==='fast',language:prefs.language,maxFrames:prefs.maxFrames,recordProcess:prefs.recordProcess!==false,saveFrames:prefs.saveFrames!==false},
             child,async file=>{row.file=file;await this.persist(b)})
           row.file=await verifiedOutput(b.out,file,true)
           row.outputs=await Promise.all(outputs.map(out=>verifiedOutput(b.out,out,false)))
           row.status='done';row.detail=note||(outputs.length?'已导出':'仅保存工程')
           break
         }catch(e){
           if(job.signal.aborted){row.status='waiting';row.detail='已停止，继续时新建工程';break}
           row.detail=reportError(e)
           if(/ENOSPC|空间不足|剩余空间|磁盘已满/i.test(row.detail)){
             this.pause=true;b.error='存储空间不足，清理空间后可继续';row.status='waiting';break
           }
           row.status='failed'
           if(this.pause||/不存在|不支持|EACCES|EPERM|ENOENT|无可用|无效|权限/.test(row.detail))break
         }finally{child.preview=undefined;job.signal.removeEventListener('abort',abort)}
       }
       if(current())current()!.status='waiting'
       if(row.status!=='waiting')finished++
       await this.persist(b)
     }
   }catch(e){b.error=reportError(e);throw e}
   finally{
     const item=current()
     if(item)item.status='waiting'
     b.status=b.items.some(r=>r.status==='waiting')?'paused':'ended'
     this.tick=undefined;this.pause=false;this.phase=undefined;this.handoff=undefined
     try{await this.persist(b)}
     catch(e){b.error='未能保存队列。'+reportError(e);this.publish();throw e}
     finally{this.busy=false;this.live=undefined}
   }
   const count=seriesCounts(visible(b,false).rows)
   return {message:(b.status==='paused'?'已暂停':'已处理')+' · 已交付 '+count.done+' / '+total+' 集'}
 }
}
