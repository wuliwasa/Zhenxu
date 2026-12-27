
import path from 'node:path'
import {promises as f} from 'node:fs'
import {type Project,type Report,type Task,assert,uid,lengthOf,usableName} from '../core/model'
import {cleanPreset,queuePieces,type BatchRequest,type BatchState,type BatchRow,type Preset} from '../core/batch'
import {sequenceDigest} from '../agent/acceptance'
import {run,cfg,localPath,atomic,readJson,reportError,Serial,uniquePath} from './system'
import {render} from './render'
import {Job} from './jobs'
const stored=()=>path.join(cfg.data,'导出预设.json')
const lock=new Serial()
export async function savedPresets(){
 const data=await readJson<Preset[]>(stored(),[])
 if(!Array.isArray(data))return []
 return data.slice(0,60).flatMap(v=>{try{return [cleanPreset(v)]}catch{return []}})
}
export function updatePreset(x:{add?:Preset;remove?:string}){
 return lock.do(async()=>{
   let items=await savedPresets()
   if(x.add){
     const item=cleanPreset({...x.add,key:uid()})
     assert(items.length<60,'预设数量已达上限')
     assert(!items.some(v=>v.label===item.label),'已有同名预设，请改用其他名称')
     items.unshift(item)
   }else if(typeof x.remove==='string')items=items.filter(i=>i.key!==x.remove)
   await atomic(stored(),JSON.stringify(items))
   return items
 })
}
export function queueState(p:Project,request:BatchRequest):BatchState{
 const map=new Map<string,string>()
 const pieces=queuePieces(p,request)
 const rows=pieces.map(r=>{
   if(!map.has(r.sequence))map.set(r.sequence,sequenceDigest(p,p.sequences.find(s=>s.id===r.sequence)!))
   return {...r,fingerprint:map.get(r.sequence)!,state:'pending' as const}
 })
 return {revision:p.revision,rows,folder:localPath(request.folder)}
}
export function resumeBatch(p:Project,task:Task,folder?:string):BatchState{
 assert(task.kind==='batch'&&!['running','queued','paused'].includes(task.state),'请先等待当前队列结束。')
 const prev:BatchState=task.result?.batch
 assert(prev&&Array.isArray(prev.rows)&&prev.rows.length<=500,'没有可继续处理的队列')
 const left=prev.rows.filter(x=>x.state!=='done')
 assert(left.length,'所有条目都已导出完成。')
 const current=new Map<string,string>()
 const rows=left.map(v=>{
   const s=p.sequences.find(x=>x.id===v.sequence)
   assert(s,'未完成的时间线已移除，请重新安排导出。')
   if(!current.has(s.id))current.set(s.id,sequenceDigest(p,s))
   assert(current.get(s.id)===v.fingerprint,'「'+s.name+'」在首次排队后已修改，未混用工程版本。请按当前时间线新建队列。')
   assert(Number.isInteger(v.lo)&&Number.isInteger(v.hi)&&v.lo>=0&&v.hi>v.lo&&v.hi<=lengthOf(s),'未完成项的导出范围不正确。')
   return {state:'pending' as const,sequence:s.id,fingerprint:v.fingerprint,preset:cleanPreset(v.preset),name:usableName(v.name),label:v.label,lo:v.lo,hi:v.hi,seconds:(v.hi-v.lo)/s.fps}
 })
 return {folder:localPath(folder||prev.folder),revision:prev.revision,rows}
}
export async function processQueue(p:Project,batch:BatchState,job:Job,save:(t:Task)=>Promise<void>){
 const dir=localPath(batch.folder)
 const result:{batch:BatchState;files:string[];bad:string[];reports:Report[];message:string;logfile?:string}={batch,files:[],bad:[],reports:[],message:'批量导出'}
 job.state.result=result
 const count=batch.rows.length
 let finished=0
 const weights=batch.rows.map(r=>['srt','png'].includes(r.preset.options.format)?1:Math.max(1,r.seconds))
 const total=weights.reduce((x,y)=>x+y,0)
 let done=0
 await save(job.state)
 await f.mkdir(dir,{recursive:true})
 for(const [i,row] of batch.rows.entries()){
   await job.checkpoint()
   const msg='['+(i+1)+'/'+count+'] '+row.name+' · '
   row.state='running'
   job.say(msg+'开始导出')
   try{
      const opt={...cleanPreset(row.preset).options,range:[row.lo,row.hi] as [number,number],name:row.name}
      const snap={...p,active:row.sequence}
      const out=await render(snap,opt,dir,job,(v,msg2)=>job.update(Math.min(.999,(finished+v*weights[i])/total),msg+msg2))
      const files:string[]=[...new Set([out.file,...(out.files||[]),out.subtitle,out.logfile].filter(Boolean) as string[])]
      row.files=files;result.files.push(...files)
      if(result.reports.length<40)result.reports.push(out.report)
      row.detail=out.message;row.state='done'
      job.say(msg+'完成');done++
   }catch(e){
     if(job.signal.aborted){
       row.state='pending';row.detail='可以重新导出'
       await save(job.state);job.check()
     }
     row.state='failed';row.detail=reportError(e).slice(0,220)
     result.bad.push(row.name+' · '+row.detail);job.say(msg+row.detail)
   }
   finished+=weights[i]
   result.message='已导出 '+done+' / '+count+' 项'+(result.bad.length?'，'+result.bad.length+' 项未完成':'')
   await save(job.state)
 }
 const rows=batch.rows.flatMap(r=>['',r.state==='done'?'已完成   '+r.name:'未完成   '+r.name,r.preset.label+'  ·  源帧 '+r.lo+' 到 '+(r.hi-1),r.detail||'',...(r.files||[])])
 const file=await uniquePath(dir,'批量导出 v'+batch.revision+' 记录','.txt')
 await f.writeFile(file,'\uFEFF'+[p.name,result.message,...rows].join('\r\n'),{encoding:'utf8',flag:'wx'})
 result.logfile=file
 if(!done)throw Error('本批次没有成功的条目，可在任务中心查看原因并重试')
 return result
}
