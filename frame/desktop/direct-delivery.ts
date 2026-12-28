/** Local direct-agent handoff. No assistant, model, shell or remotely supplied path. */
import {active,assert,type Project,type JobSpec,type Sequence} from '../core/model'
import {cutSources} from '../core/cut-sources'
import {validate} from '../core/edit'
import {parseGoal} from '../agent/intents'
import {deliver} from '../agent/repair'
import {acceptance} from '../agent/acceptance'
import {handoff} from './signoff'
import {safeFolder} from './guard'
import type {Projects} from './projects'
import type {Job} from './jobs'

/** Only include sources of this cut. Compound clips and derived media are
 * traversed rather than silently removing their editing relationships. */
export function deliveryScope(p:Project,selected:Set<string>):Project{
 const {take,timelines,luts,used,missing}=cutSources(p)
 for(const id of take)assert(selected.has(id),'可编辑副本还需要相关原片或子时间线授权。可仅导出视频，设置 editable=false。')
 assert(!missing.size&&used.every(a=>!a.offline&&!a.changed),'工程副本依赖的素材已离线或需要重新检查。')
 const markAllowed=(m:Sequence['marks'][number])=>[m.source?.asset,m.review?.original,m.review?.previous].every(id=>!id||selected.has(id))
 const clean={...p,brief:undefined,board:undefined,media:used,luts:Object.fromEntries(Object.entries(p.luts||{}).filter(([k])=>luts.has(k))),
   sequences:p.sequences.filter(s=>timelines.has(s.id)).map(s=>({...s,marks:s.marks.filter(markAllowed)}))}
 return validate(structuredClone(clean))
}
export async function directExport(repo:Projects,p:Project,copy:Project|undefined,folder:string,job:Job,options:Record<string,unknown>,allowed:()=>boolean,editorial:string[]=[]){
 await safeFolder(folder)
 const s=active(p)
 const spec:JobSpec={mode:'audit',prompt:'交付当前时间线',ids:[],export:true,useAI:false,useCloud:false,captions:false,repairs:0,...options}
 const goal=parseGoal(spec,s)
 const notes:string[]=['由外部 Agent 直接剪辑。导出期间没有委托本机模型或自动修改时间线。',...editorial]
 const value=await deliver(repo,p,s,p.revision,spec,folder,job,(v,txt)=>job.update(v*.98,txt),notes,false)
 const {file,report,subtitle}=value
 job.check();assert(allowed(),'授权已撤销，已停止处理工程副本。')
 report.notes=[...(report.notes||[]),...notes]
 acceptance(p,[s],[report],goal)
 const snapshot=copy?await handoff(copy,[active(copy)],[report],folder,p.revision,job,'外部直剪'):''
 const extras=report.attachments?.filter(f=>f.role!=='srt').map(f=>f.file)||[]
 const message='已导出成片'+(snapshot?'和可编辑工程':'')+(extras.length?'，另附 '+extras.length+' 份文件':'')
 return {file,files:[file],subtitle,subtitles:subtitle?[subtitle]:[],extras,report,reports:[report],snapshot,direct:true,message}
}
