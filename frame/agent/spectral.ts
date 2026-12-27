import path from 'node:path'
import {promises as fs} from 'node:fs'
import {type Project,type Asset,type Sequence,type Track,type Clip,assert,mediaBy,audition,findClip,end} from '../core/model'
import {mixOf} from '../core/sound'
import {type Spectrum,installSound,pairedRepair,soundSource,blankSpectrum} from '../core/spectral'
import {dbValue} from '../core/frequency'
import {type Projects,checkAssets} from '../desktop/projects'
import {renderSound} from '../desktop/spectral'
import type {SoundStats} from '../desktop/spectral-file'
import type {Job} from '../desktop/jobs'
import {type SoundTask,makeSoundPlan,describeTask} from './spectral-command'
import {mixerLanes} from './sound'
import {reviewRounds} from './review-guard'
import type {TimeStaging} from './retime'
import type {Goal} from './intents'

type Work={s:Sequence;t:Track;c:Clip;source:Asset;a:Asset;first:number;length:number;plan:Spectrum;baseline:number}
function jobs(p:Project,seqs:Sequence[],task:SoundTask,goal:Goal,work:TimeStaging,notes:string[],picked?:Set<string>){
 const out:Work[]=[]
 let skips=0,unavailable=0
 const can=(a:Asset)=>!goal.ids.length||goal.ids.includes(a.id)||work.added.includes(a)
 for(const s of seqs){
   const project=audition(p,s)
   const edit=goal.mode==='edit'
   const limit=edit&&goal.range?[goal.range[0]/s.fps,goal.range[1]/s.fps] as [number,number]:undefined
   const lanes=task.lane?mixerLanes(p,s,task.lane):undefined
   const independent=!!(lanes||task.all||task.timeline)
   const specific=edit&&!!picked&&(!independent||!!goal.selected?.length&&!task.all)
   const seen=new Set<string>()
   for(const track of s.tracks){
     if(track.type==='text'||track.locked||lanes&&!lanes.includes(track))continue
     if(!specific&&!lanes&&!task.all&&['foley','music'].includes(mixOf(track).role))continue
     for(const clip of track.clips){
       if(specific&&!picked!.has(clip.id)||clip.locked||clip.freeze||!mediaBy(p,clip.asset)?.audio)continue
       if(limit&&(clip.start>=limit[1]*s.fps||end(clip)<=limit[0]*s.fps))continue
       const id=pairedRepair(p,s,clip.id)
       if(seen.has(id))continue
       seen.add(id)
       const item=findClip(s,id)!
       if(item.track.locked||item.c.locked)continue
       if(!task.restore&&(item.c.muted||item.track.muted)&&!specific)continue
       if(task.restore&&!mediaBy(p,item.c.asset)?.restored)continue
       const {a,t,c,source,range,channels,first,length,prior}=soundSource(project,id)
       assert(can(a)&&can(source),'请同时授权要修音的声音素材和它对应的原片')
       if(channels>2){
          if(specific||lanes)throw Error('所选片段原声超过两个声道。请先拆分需要处理的声道，避免自动降混。')
          unavailable++;continue
       }
       if(task.restore&&limit)assert(c.start>=limit[0]*s.fps&&end(c)<=limit[1]*s.fps,'恢复原声会影响选中片段的全长，请完整选入片段')
       const plan=task.restore?blankSpectrum():makeSoundPlan(task,range,c.speed,c.start/s.fps,prior?.plan,limit)
       if(!plan){skips++;continue}
       out.push({s,t,c,source,a,first,length,plan,baseline:prior?.plan.zones.length||0})
     }
   }
 }
 if(skips)notes.push('跳过 '+skips+' 段未落在范围内、或过短无法学习底噪的声音。')
 if(unavailable)notes.push('保留 '+unavailable+' 段多声道原音。可分离声道后单独修音。')
 assert(out.length,task.restore?'没有找到可恢复的修音片段，请选中同步音轨或原视频。':skips?'频谱选区未覆盖片段，或底噪样本太短。':unavailable?'多声道素材请先拆分出需要处理的声道。':'没有可修音的片段，请选择未锁定、带声音的片段。')
 return out
}
export function inspectChange(x:SoundStats,task:SoundTask){
 const diff=dbValue(x.rms)-dbValue(x.before.rms)
 const automatic=task.steps.every(z=>z.op!=='gain'&&z.db==null)
 const clips=x.over>x.before.over&&x.peak>Math.max(1,x.before.peak*1.001)
 const loss=automatic&&x.before.rms>.0001&&diff < -2.5
 const issue=clips?'峰值新增过载':loss?'整体电平下降超过 2.5 dB':''
 const desc='峰值 '+dbValue(x.before.peak).toFixed(1)+' → '+dbValue(x.peak).toFixed(1)+' dBFS，RMS '+(diff>0?'+':'')+diff.toFixed(2)+' dB'+(x.floor!=null?'，估算噪声底 '+x.floor.toFixed(1)+' dB':'')+(x.over?'，超限 '+x.over+' 个采样':'')
 return {diff,automatic,issue,desc}
}
/** Apply exactly the same operations the editor can open, revise and undo.
 * The batch stays private until every candidate and file passes validation. */
export async function repairSound(p:Project,seqs:Sequence[],task:SoundTask,goal:Goal,repo:Projects,work:TimeStaging,job:Job,notes:string[],picked?:Set<string>){
 assert(!goal.protect,'指令同时要求保护原声与频谱修音，未调整音频。')
 const list=jobs(p,seqs,task,goal,work,notes,picked)
 const epoch=repo.epoch,dir=path.dirname(repo.file),rounds=reviewRounds(goal)
 const cache=new Map<string,Asset>(),lanes=new Map<Track,Track>()
 let repeats=0,attempts=0,overloads=0
 const label=describeTask(task)
 job.say('频谱修音 · '+label+' · '+list.length+' 段')
 for(const [i,item] of list.entries()){
   const {source,s,t,a,first,length,c,plan,baseline}=item
   const ctx=audition(p,s)
   const check=()=>{
      job.check()
      assert(repo.epoch===epoch&&repo.p?.id===p.id,'修音期间已切换工程，未保存修音结果')
      for(const input of [source,a])assert(work.added.some(q=>q.id===input.id)||mediaBy(repo.p!,input.id)?.hash===input.hash,'修音期间原片已改变，未修改当前工程')
   }
   await job.checkpoint();check()
   work.dependencies.add(source.id);work.dependencies.add(a.id)
   const verified=[{...source},{...a}]
   await checkAssets(verified);assert(verified.every(x=>!x.offline&&!x.changed),'修音原片有变动，请核对后重试')
   const req={id:c.id,plan}
   if(task.restore){installSound(ctx,req);continue}
   const key=JSON.stringify([source.id,first,length,plan]),reuse=lanes.get(t)
   let dst=cache.get(key)
   if(dst){repeats++;req.plan=structuredClone(dst.restored!.plan)}
   else{
      for(let r=0;r<=rounds;r++){
         await job.checkpoint();check()
         const progress=(v:number,detail?:string)=>job.update(.61+.035*(i+(r+v)/(rounds+1))/list.length,'频谱修音 '+(i+1)+' / '+list.length+' · '+detail)
         const {out,result}=await renderSound(dir,ctx,req,{signal:job.signal,check,update:progress},reuse,baseline)
         work.added.push(out)
         check()
         const report=inspectChange(result,task)
         if(report.issue&&report.automatic){
           if(r>=rounds)throw Error('复检发现'+report.issue+'。未覆盖原声，请缩小选区或手动指定衰减值。')
           const msg='第 '+(r+1)+' 轮修音返工 · '+report.issue+'，减半处理力度。'+report.desc
           notes.push(msg);job.say(msg)
           await fs.unlink(out.path);work.added.pop()
           for(const z of plan.zones.slice(baseline)){z.db/=2;if(z.op==='clean')z.bias-=2}
           attempts++;continue
         }
         if(report.issue&&goal.export)throw Error('指定修音会新增过载。请调低增益再导出，或先关闭导出检查浮点音频。')
         dst=out;cache.set(key,out)
         if(result.over)overloads++
         if(i<6||report.issue)notes.push('频谱复检 · '+source.name.slice(0,42)+' · '+report.desc+(report.issue?'。请在导出前降低增益。':'。'))
         break
      }
   }
   assert(dst,'未生成修音后的声音文件')
   const id=installSound(ctx,req,dst,reuse)
   if(c.type==='video'&&!reuse)lanes.set(t,findClip(s,id)!.track)
 }
 notes.push(task.restore?'恢复 '+list.length+' 段原声，保留剪辑和混音设置。':'频谱修音 · '+label+'。在候选时间线处理 '+list.length+' 段，复用 '+repeats+' 段，自动返工 '+attempts+' 次。可在同步声音片段上继续修改。'+(overloads?' 有 '+overloads+' 份浮点音频超过 0 dBFS，请核对混音峰值。':''))
 job.say(notes.at(-1)!)
}
