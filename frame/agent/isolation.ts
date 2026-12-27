import path from 'node:path'
import {type Project,type Asset,type Sequence,type Track,type Clip,assert,audition,end,mediaBy} from '../core/model'
import {mixOf} from '../core/sound'
import {addStems,isolatedInput,pairedStems,listenOriginal,splitModes,type SplitStats} from '../core/isolation'
import {pairedRepair} from '../core/spectral'
import {dbValue} from '../core/frequency'
import type {Projects} from '../desktop/projects'
import {renderSplit} from '../desktop/isolation'
import {reviewRounds} from './review-guard'
import {describeSplit,type StemTask} from './isolation-command'
import type {TimeStaging} from './retime'
import type {Goal} from './intents'
import type {Job} from '../desktop/jobs'
type Input=ReturnType<typeof isolatedInput>
type Output={files:Asset[];stats:SplitStats}
function inside(c:Clip,goal:Goal){
 if(!goal.range||goal.mode!=='edit')return true
 const [a,b]=goal.range
 if(c.start>=b||end(c)<=a)return false
 assert(c.start>=a&&end(c)<=b,'分离以完整片段为单位，请在范围边缘切开后重试')
 return true
}
/** Re-mix alternatives measured against the exact pre-effect source, without a second model pass. */
export function reviewSplit(stats:SplitStats,task:StemTask,rounds:number){
 const src=stats.levels.at(-1)!
 const diff=(m:{rms:number})=>dbValue(m.rms)-dbValue(src.rms)
 let i=0
 if(!task.strict&&src.rms>.0001){
   while(i<rounds&&i+1<stats.checks.length&&diff(stats.checks[i]) < -5)i++
 }
 return {tries:i,delta:diff(stats.checks[i]),mix:stats.checks[i],weak:src.rms>.0001&&diff(stats.checks[i]) < -18}
}
export async function divideSound(p:Project,seqs:Sequence[],task:StemTask,goal:Goal,repo:Projects,work:TimeStaging,job:Job,notes:string[],picked?:Set<string>){
 assert(!goal.protect,'人声分离与保护原声冲突，未调整声音')
 const epoch=repo.epoch,dir=path.dirname(repo.file),rounds=reviewRounds(goal)
 const allowed=(id:string)=>!goal.ids.length||goal.ids.includes(id)||work.added.some(x=>x.id===id)
 const items:Input[]=[]
 const specific=goal.mode==='edit'&&!task.all
 let switched=0,skip=0
 for(const s of seqs){
   const view=audition(p,s),seen=new Set<string>()
   for(const t of s.tracks){
     if(t.type==='text'||t.locked)continue
     if(!specific&&task.original==null&&['music','foley'].includes(mixOf(t).role))continue
     for(const c of t.clips){
       if(specific&&!picked?.has(c.id)||!c.asset||c.freeze||c.locked||!mediaBy(p,c.asset)?.audio||!inside(c,goal))continue
       if(task.original!=null){
           const pair=pairedStems(view,c.id)
           if(!pair||seen.has(pair.original.c.id)||pair.original.c.muted!==task.original)continue
           seen.add(pair.original.c.id)
           assert([pair.original,...pair.parts].every(q=>allowed(q.c.asset!)),'切换分轨需要同时授权原片及其分轨素材')
           listenOriginal(view,c.id,task.original);switched++;continue
       }
       const id=pairedRepair(p,s,c.id)
       if(seen.has(id))continue
       seen.add(id)
       if(id===c.id&&(t.muted||c.muted||mediaBy(p,c.asset)?.separated)){
         skip++;continue
       }
       if(pairedStems(view,id)){
         if(specific)throw Error('已存在同步分轨，请重新启用分轨，或从分轨前的版本开始调整')
         skip++;continue
       }
       const data=isolatedInput(view,id)
       if(data.t.muted||data.c.muted){skip++;continue}
       assert(allowed(data.a.id),'请先授权要分离的声音素材')
       items.push(data)
     }
   }
 }
 if(task.original!=null){
   assert(switched,'没有找到状态可切换且对齐的分轨，请确认分轨与原声仍在同组')
   notes.push(describeSplit(task)+' · '+switched+' 组，保留独立音轨和推子。')
   return
 }
 assert(items.length,'没有可分离的片段，请选择未锁定、未静音且带原声的片段')
 const checks=new Map<string,Output>(),byInput=new Map<Input,Output>(),tiers=new Map<Track,number>()
 job.say(describeSplit(task)+' · '+items.length+' 段')
 for(const [i,q] of items.entries()){
    await job.checkpoint()
    const {a,first,length,s,c}=q
    work.dependencies.add(a.id)
    const check=()=>{
       job.check()
       assert(epoch===repo.epoch&&p.id===repo.p?.id&&(work.added.some(v=>v.id===a.id)||mediaBy(repo.p!,a.id)?.hash===a.hash),'工程已切换或原片发生变动，未提交分轨。')
    }
    check()
    const key=[a.id,first,length].join('/')
    let out=checks.get(key)
    if(!out){
       const request={id:c.id,method:task.method,levels:task.levels}
       const update=(v:number,d?:string)=>job.update(.61+.035*(i+v)/items.length,'分离 '+(i+1)+' / '+items.length+' · '+d)
       out=await renderSplit(dir,audition(p,s),request,{update,check,signal:job.signal})
       work.added.push(...out.files)
       checks.set(key,out)
       check()
    }
    byInput.set(q,out)
    const report=reviewSplit(out.stats,task,rounds)
    tiers.set(q.t,Math.max(tiers.get(q.t)||0,report.tries))
 }
 const saved=new Map<Track,Track[]>()
 let weak=0,clips=0,missing=0,maxError=0,retries=0
 for(const [t,level] of tiers){
    retries+=level
    if(level){
       const row=items.find(v=>v.t===t)!
       const gain=byInput.get(row)!.stats.checks[level].gain[1]
       notes.push(row.s.name+' / '+t.name+' · 检测到自动降噪后电平下降超过 5 dB，重混 '+level+' 次，该轨环境声调整为 '+gain+' dB。')
    }
 }
 for(const q of items){
    job.check()
    const {s,c,t}=q,{files,stats}=byInput.get(q)!
    const tier=tiers.get(t)!,mix=stats.checks[tier],src=stats.levels.at(-1)!
    const changed=dbValue(mix.rms)-dbValue(src.rms)
    const view=audition(p,s)
    const request={id:c.id,method:task.method,levels:mix.gain}
    const result=addStems(view,request,files,saved.get(t))
    saved.set(t,result.lanes)
    if(mix.over)clips++
    if(src.rms>.0001&&changed < -18)weak++
    if(mix.rms<.00001)missing++
    maxError=Math.max(stats.error,maxError)
 }
 if(task.levels.filter(x=>x>-60).length===1&&missing===items.length)throw Error('指定保留的声部接近无声，请先试听确认。没有提交静音成片。')
 const label=splitModes[task.method].label
 const info=label+' · '+items.length+' 段，新增 '+[...saved.values()].reduce((n,r)=>n+r.length,0)+' 条音轨，复用 '+(items.length-checks.size)+' 段。合并后最大采样差 '+maxError.toExponential(2)+'，自动重混 '+retries+' 次。'
 notes.push(info)
 if(skip)notes.push('保留 '+skip+' 段已静音或已有分轨的声音。')
 if(weak||clips||missing)notes.push('分轨复核 · '+weak+' 段电平下降超过 18 dB，'+missing+' 段接近无声，'+clips+' 段混合峰值超过 0 dBFS。请在调音台独听核对。')
 notes.push('分离采用本机模型估计。波形、电平和合并误差已检查，仍可能有串音或削弱的尾音。原片与同步分轨可以切换。')
 job.say(info)
}
