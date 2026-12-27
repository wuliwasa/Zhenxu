
import path from 'node:path'
import {type Attached,type PackagePlan,outputFor} from '../core/delivery'
import {type OutputSettings,type Project,type Report,type Sequence,audition,lengthOf,assert} from '../core/model'
import {render} from '../desktop/render'
import {Job} from '../desktop/jobs'
import {publish,reportError,uniquePath} from '../desktop/system'

type Accompaniment={role:Attached['role'];label:string;settings:OutputSettings}
export function sideJobs(plan:PackagePlan,normalize?:number){
 const items:Accompaniment[]=[]
 const movie=outputFor(plan,normalize)
 if(plan.reviewCopy)items.push({role:'reviewCopy',label:'审片版',settings:{format:'mp4',codec:'auto',quality:'review',foldDown:plan.surround,height:720,subs:movie.subs,qc:true,normalize}})
 if(plan.cleanCopy)items.push({role:'cleanCopy',label:'净版',settings:{...movie,sidecar:false,subs:false,mux:false}})
 const wave:OutputSettings={format:'wav',codec:'auto',quality:'master',subs:false,qc:true}
 if(plan.wavMix)items.push({role:'wavMix',label:'总混',settings:{...wave,surround:plan.surround,normalize}})
 if(plan.wavTracks)items.push({role:'wavTracks',label:'分轨',settings:{...wave,stems:true}})
 return items
}
/** Use the chosen revision, including the accepted technical repairs. No additional edit is made here. */
export async function stageExtras(p:Project,s:Sequence,jobs:Accompaniment[],stage:string,job:Job,report:Report,progress:(x:number,status:string)=>void){
 const layout=audition(p,s),items:Attached[]=[]
 for(const [i,{role,label,settings}] of jobs.entries()){
   await job.checkpoint()
   try{
     const q=await render(layout,{...settings,name:'attached-'+role},stage,job,(v,d)=>progress((i+v)/jobs.length,label+' · '+d))
     const files=q.files||[q.file]
     if(settings.format!=='wav')assert(q.report.frames===lengthOf(s),'附带视频的解码帧数与本版不符')
     report.checks.push('附带'+label+' · '+(q.report.frames?q.report.frames+' 帧，已完整解码':files.length+' 条，已检查音频时长')+(q.report.encoder?' · '+q.report.encoder:''))
     for(const file of files)items.push({role,label:role==='wavTracks'?label+' '+path.parse(file).name:label,file})
     for(const issue of q.report.issues){
       if(issue.kind==='info'||report.issues.some(old=>old.f===issue.f&&old.name===issue.name))continue
       report.issues.push({...issue,name:label+' · '+issue.name})
     }
   }catch(e){
     job.check()
     const name='未能交付'+label,detail=reportError(e).slice(0,220)
     job.say(name+' · '+detail)
     report.issues.push({kind:'warn',f:0,name,detail})
   }
 }
 return items
}
export async function publishExtras(items:Attached[],dir:string,main:string,report:Report){
 const ready:Attached[]=[]
 for(const {role,label,file} of items){
    try{
      const base=path.parse(main).name.slice(0,63)
      const dest=await uniquePath(dir,base+' - '+label,path.extname(file))
      await publish(file,dest);ready.push({role,label,file:dest})
    }catch(e){
      report.issues.push({kind:'warn',f:0,name:'未能保存'+label,detail:reportError(e).slice(0,220)})
    }
 }
 return ready
}
