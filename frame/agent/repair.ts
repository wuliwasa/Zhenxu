
import path from 'node:path'
import {reviewRounds,transferScope} from './review-guard'
import {promises as f} from 'node:fs'
import {audition,type Project,type Report,type Sequence,type Clip,type Track,type QC,type JobSpec,type OutputSettings,active,seqClone,track,uid,clamp,atKey,end,isCovering,lengthOf,mediaBy,frameAt,tc} from '../core/model'
import {validate,sliceClip} from '../core/edit'
import {deliveryPlan} from './movie'
import {sideJobs,stageExtras,publishExtras} from './extras'
import {outputFor,deliveryLabels} from '../core/delivery'
import {render} from '../desktop/render'
import {Projects} from '../desktop/projects'
import {Job} from '../desktop/jobs'
import {makeTemp,discardTemp,uniquePath,publish,reportError,log} from '../desktop/system'
/** Add a one- or two-frame muted overlay. Never ripple or replace dialogue to mend a picture. */
export function patchPicture(p:Project,s:Sequence,issues:QC[],notes:string[],scope?:Set<string>){
 const visible=s.tracks.filter(t=>t.type==='video'&&!t.hidden)
 const pick=(n:number)=>visible.flatMap(t=>t.clips.filter(c=>!c.hidden&&isCovering(c,n)).map(c=>({c,t})))
 const repairs=track('video','逐帧修复')
 const used=new Set<number>()
 for(const x of issues){
   if(repairs.clips.length>=16)break
   if(x.fix!=='flash'&&x.name!=='画面空档')continue
   const from=x.f,to=x.end??x.f+1,len=to-from
   if(len<1||len>2||from<1||to>=lengthOf(s)||used.has(from))continue
   if(s.marks.some(m=>m.frame>=from-1&&m.frame<=to))continue
   const before=pick(from-1),after=pick(to)
   if(before.length!==1||after.length!==1)continue
   const {c,t}=before[0]
   if(before.concat(after).some(({c,t})=>c.locked||t.locked||c.group||t.matte||s.tracks.some(l=>l.matte?.source===t.id)||scope&&!scope.has(c.id)))continue
   const gap=x.name==='画面空档'
   if(gap&&(!before.length||pick(from).length||t.id!==after[0].t.id))continue
   if(!gap&&(c.id!==after[0].c.id||pick(from).length!==1))continue
   if(c.inFx!=='none'&&c.fadeIn&&from<c.start+c.fadeIn+1||c.outFx!=='none'&&c.fadeOut&&to>=end(c)-c.fadeOut)continue
   if(c.bindings?.length||c.steady||c.effects?.some(e=>!e.off&&e.regions)||c.seam||c.mask.shape!=='none'||c.roto?.some(m=>!m.off)||c.pins||c.rig||c.adjustment||c.repair||c.hidden||c.keys.length||c.opacity!==1)continue
   const a=mediaBy(p,c.asset)
   if(!a||a.kind==='audio'||a.changed||a.offline)continue
   const offset=a.kind==='image'?0:frameAt(c,from-1,s.fps)
   if(offset<0||a.kind!=='image'&&offset>=a.duration)continue
   const overlay:Clip={...sliceClip(c,from-1,from,s.fps,uid()),name:gap?'补齐画面空档':'修复'+x.name,start:from,len,offset,speed:.1,
     repair:gap?'gap':'flash',muted:true,group:undefined,db:-60,fadeIn:0,fadeOut:0,inFx:'none',outFx:'none',
     note:`取自 ${a.name} · ${offset.toFixed(4)} s，未修改音轨。隐藏此轨可回看原问题。`}
   // For a multi-frame patch, repeat this known-good frame at the same source time.
   for(let k=0;k<len;k++)repairs.clips.push({...overlay,id:uid(),start:from+k,len:1,speed:1})
   used.add(from)
   notes.push(`${tc(from,s.fps)} · ${overlay.name} ${len} 帧，保留原始声音、片段和总时长。`)
 }
 if(!repairs.clips.length)return 0
 repairs.clips.sort((a,b)=>a.start-b.start)
 s.tracks.splice(s.tracks.findIndex(t=>t.type==='video'),0,repairs)
 return used.size
}
function score(report:Report){
 return report.issues.reduce((a,x)=>a+(x.kind==='info'?0:x.kind==='block'?1000:x.fix==='flash'||x.name==='画面空档'?5:1),0)
}
type Rendered=Awaited<ReturnType<typeof render>>
type Progress=(n:number,d:string)=>void
function signature(s:Sequence){
 return JSON.stringify(s.tracks.filter(t=>t.type!=='video'||t.clips.some(c=>!c.repair)).map(t=>({type:t.type,db:t.db,locked:t.locked,muted:t.muted,clips:t.clips.map(c=>({start:c.start,len:c.len,asset:c.asset,offset:c.offset,speed:c.speed,muted:c.muted,db:c.db,locked:c.locked}))})))
}
export function repairLimit(goal:JobSpec,canRepair:boolean){
 const intentional=/保留.*?(闪切|闪白|闪黑|黑场|黑帧|空档)|不(?:要)?修|原样|原片直出|画面不要动/.test(goal.prompt)
 return canRepair&&!intentional&&!goal.readingOnly?reviewRounds(goal):0
}
/** Delivery is staged beside its destination. A revision is selected only after a second full decode. */
export async function deliver(repo:Projects,p:Project,s:Sequence,revision:number,goal:JobSpec,dir:string,job:Job,update:Progress,notes:string[],canRepair:boolean,scope?:Set<string>,branch=0){
 const plan=deliveryPlan(goal)
 const output=outputFor(plan,goal.normalize)
 const sides=sideJobs(plan,goal.normalize)
 const share=sides.length?1/(1+sides.reduce((v,x)=>v+(x.role==='wavTracks'?.38:x.role==='wavMix'?.2:x.role==='reviewCopy'?.6:1),0)):1
 const stage=await makeTemp(dir)
 let final=s,rev=revision,improved=0
 try{
   const renderOne=(seq:Sequence,base:number,span:number)=>render({...audition(p,seq),revision:rev},output,stage,job,(n,d)=>update(share*(base+span*n),d))
   let best=await renderOne(final,0,.9)
   const rounds=repairLimit(goal,canRepair)
   for(let r=0;r<rounds;r++){
     await job.checkpoint()
     if(!best.report.issues.some(x=>x.fix==='flash'||x.name==='画面空档'))break
     const candidate=seqClone(final,final.name.replace(/ · 已复修$/,'')+' · 已复修')
     const evidence:string[]=[]
     const allowed=transferScope(final,candidate,scope)
     const count=patchPicture(p,candidate,best.report.issues,evidence,allowed)
     if(!count||lengthOf(candidate)!==lengthOf(final)||signature(candidate)!==signature(final))break
     validate(audition(p,candidate))
     if(job.recording){
       const report=best.report
       job.recording.take(p,final,{kind:'check',title:'复检发现可修正的异常',branch,at:report.issues.find(v=>v.fix==='flash'||v.name==='画面空档')?.f,notes:report.issues.map(v=>'F'+v.f+' · '+v.name)})
       job.recording.take(p,candidate,{kind:'repair',title:'第 '+(r+1)+' 轮返工 · '+count+' 处',branch,notes:evidence})
       await job.recording.flush()
     }
     job.say(`自动返工 ${r+1}/${rounds} · 正在复查 ${count} 处画面异常${best.report.frames?'，'+best.report.frames+' 帧':''}`)
     let trial:Rendered
     try{trial=await renderOne(candidate,.9+r*.045,.045)}
     catch(e){job.check();notes.push('返工渲染未通过，已保留上一条可用成片。'+reportError(e).slice(0,120));job.recording?.take(p,final,{kind:'check',title:'保留前版',why:notes.at(-1),branch});break}
     if(score(trial.report)>=score(best.report)||trial.report.frames!==best.report.frames){
       notes.push('返工后未确认技术指标改善，已保留修订前版本。');job.recording?.take(p,final,{kind:'check',title:'复检后保留前版',why:notes.at(-1),branch});break
     }
     const unresolvedBefore=best.report.issues.filter(x=>x.kind!=='info').length
     const unresolvedAfter=trial.report.issues.filter(x=>x.kind!=='info').length
     notes.push(...evidence,`第 ${r+1} 轮成片复检通过 · 待复核项 ${unresolvedBefore} → ${unresolvedAfter}。修复轨可单独关闭。`)
     job.say(notes.at(-1)!)
     job.recording?.take(p,candidate,{kind:'check',title:'返工复检通过',why:notes.at(-1),branch})
     best=trial;final=candidate;scope=allowed;improved+=count
   }
   job.check()
   if(improved){
     const live=repo.require()
     if(live.id!==p.id)throw Error('当前工程已切换')
     const used=new Set(final.tracks.flatMap(x=>x.clips.map(c=>c.asset)))
     const files=new Map(live.media.map(a=>[a.id,a.hash]))
     if(p.media.some(a=>used.has(a.id)&&files.get(a.id)!==a.hash))throw Error('复修期间原片已重连，请重新审片')
     const activate=live.revision===rev&&live.active===s.id
     const result=await repo.edit([{op:'addSequences',sequences:[final],activate}],'成片自动复修 · '+improved+' 处',live.revision,'剪辑助手',true,p.id,()=>!job.signal.aborted)
     rev=result.revision
     if(job.recording){
       job.recording.take(p,final,{kind:'save',title:'保存复修版',revision:rev,branch})
       job.recording.committed(rev)
       await job.recording.flush()
     }
     if(!activate)notes.push('返工期间工程有更新，复修版已单独保存。')
   }
   const name=p.name+' - '+final.name+' v'+rev
   const dest=await uniquePath(dir,name,'.'+output.format)
   const staged=await stageExtras(p,final,sides,stage,job,best.report,(v,d)=>update(share+v*(1-share),d))
   job.check()
   best.report.moviePlan=plan
   best.report.checks.push('交付规格 · '+deliveryLabels(plan).join(' · '))
   best.report.revision=rev;best.report.output=dest
   let subtitle=''
   await publish(best.file,dest)
   best.report.attachments=await publishExtras(staged,dir,dest,best.report)
   if(best.subtitle)try{
     const side=await uniquePath(dir,path.parse(dest).name,'.srt')
     await publish(best.subtitle,side);subtitle=side
     best.report.attachments.push({role:'srt',label:'对白字幕',file:side})
   }catch(e){
      log(e);notes.push('字幕单独保存失败，工程的字幕轨仍可导出。')
      best.report.issues.push({kind:'warn',f:0,name:'字幕另存失败',detail:'保留了字幕轨，请检查导出文件夹。'})
   }
   if(!subtitle&&plan.subtitlePolicy==='sidecar'&&!best.subtitle)best.report.issues.push({kind:'warn',f:0,name:'缺少外挂字幕',detail:'时间线上没有可用的对白字幕或未写出 SRT。'})
   update(1,'已交付 '+path.basename(dest))
   return {file:dest,report:best.report,subtitle,sequence:final,revision:rev,improved}
 }finally{await discardTemp(stage)}
}
