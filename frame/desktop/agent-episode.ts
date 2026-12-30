import {fullEdit} from '../core/access'
import {assert,usableName} from '../core/model'
import type {SeriesTarget} from '../core/agent-transfer'
import {canvas,episodeSources,previewSource,type EpisodeInput} from './episode'
import {DirectTask} from './direct-task'
import {External} from './external'
import {safeFolder} from './guard'
import {type Job,Jobs} from './jobs'
import {Journal} from './journal'
import {Projects} from './projects'
import {localPath} from './system'

// Only the episode currently on screen owns a bridge. The clipboard contains
// a batch correlation id, never a pipe secret or authority over future files.
export async function directEpisode(input:EpisodeInput,job:Job,onProject:(file:string)=>Promise<void>,
 target:SeriesTarget & {number:number},hasNext:()=>boolean,phase:(value:'waiting'|'active')=>void){
 await job.checkpoint()
 const dir=localPath(input.out)
 await safeFolder(dir,false)
 job.update(0,'核对本集素材和剧本')
 const {assets,picture,brief}=await episodeSources(input,job)
 await job.checkpoint()
 const projects=new Projects(()=>{},false)
 let warning='',active=false
 const journal=projects.journal=new Journal(projects,{
   read:()=>({record:input.recordProcess!==false,stills:input.saveFrames!==false}),
   notify:(_,detail)=>{if(detail)warning=detail}
 })
 const queue=new Jobs(t=>{
    bridge.onTask(t)
    if(t.state==='running'&&!job.signal.aborted)job.update(0,t.detail||t.title)
 })
 const bridge=new External(projects,queue,()=>{throw Error('此批次仅允许外部 Agent 直接剪辑')},label=>{
   if(job.signal.aborted)return
   if(!active){active=true;phase('active')}
   job.update(0,label)
 })
 let complete!:(file:string)=>void
 const ready=new Promise<string>(resolve=>{complete=resolve})
 bridge.series={target,finish:file=>{complete(file);return hasNext()},
   preview:image=>job.preview?.({phase:'review',name:input.name,frame:0,fps:picture.fps||30,image})}
 const stop=()=>{journal.cancelPictures();complete('')}
 job.signal.addEventListener('abort',stop,{once:true})
 try{
   const name=usableName(input.name.trim().slice(0,64))
   const {project:p,file}=await projects.create({name,dir,...canvas(picture,input.ratio)})
   await onProject(file)
   await job.checkpoint()
   await projects.edit([{op:'import',media:assets},...(brief?[{op:'project',patch:{brief}}]:[])],
     '导入本集素材'+(brief?'和剧本':''),p.revision,'本机',true,p.id,()=>!job.signal.aborted)
   await previewSource(picture,job)
   job.check()
   await input.library?.prepare()
   job.check()
   const access=await bridge.enable({...fullEdit(projects.require()),remember:false,imports:false,script:!!brief})
   bridge.task=new DirectTask(input.prompt,input.library,input.autoMusic!==false,access)
   assert(access.on&&access.ids.length===assets.length,'未能授权本集素材，请重新开始')
   job.check()
   if(!active){phase('waiting');job.say('等待 Agent 访问本集工程')}
   const output=await ready
   job.check()
   assert(output,'本集尚未交付')
   return {file,outputs:[output],note:warning||'已导出并回看成片'}
 }finally{
   job.signal.removeEventListener('abort',stop)
   await bridge.stop()
   while(queue.busy)await new Promise<void>(resolve=>setTimeout(resolve,40))
   await projects.serial.idle()
   if(!job.signal.aborted)await journal.drainPictures()
   journal.shutdown()
   await journal.drainPictures()
   await journal.writes.idle()
 }
}
