
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {createHash} from 'node:crypto'
import {assert,type Project,type Report,type Sequence,type Task,uid,now,usableName,tc} from '../core/model'
import type {Decision,SignoffInfo} from '../core/signoff'
import {validate} from '../core/edit'
import {fileDigest} from './integrity'
import {Job} from './jobs'
import {safeFolder,diskId} from './guard'
import {uniquePath,isWithin,cfg,readJson,Serial,atomic} from './system'
import {sequenceDigest} from '../agent/acceptance'
const digest=(text:string)=>createHash('sha256').update(text).digest('hex')
const signatures=new Serial()
async function measure(file:string,job:Job){
 const before=await diskId(file)
 const result=await fileDigest(file,job,()=>{})
 assert(before===await diskId(file),'核对时文件被改动，请重新检查')
 return result
}
export async function handoff(p:Project,sequences:Sequence[],reports:Report[],directory:string,revision:number,job:Job,actor='剪辑助手'){
 const pending=reports.filter(r=>r.output&&r.delivery)
 if(!pending.length)return ''
 await safeFolder(directory)
 const seen=new Set(sequences.map(s=>s.id))
 const created=now()
 // Separate identity and history. Source references never depend on the current project's save state.
 const q:Project={...p,id:uid(),active:sequences[0].id,revision:1,created,modified:created,label:'交付工程 · 源工程 v'+revision,by:actor,
   name:(p.name+' · 交付 v'+revision).slice(0,94),media:p.media.map(a=>({...a,offline:undefined,changed:undefined})),
   sequences:[...p.sequences.filter(x=>!seen.has(x.id)),...sequences]}
 validate(q)
 const target=await uniquePath(directory,usableName(q.name),'.zxproj')
 const text=JSON.stringify(q)
 assert(Buffer.byteLength(text,'utf8')<=200*1024*1024,'交付工程超过 200 MB，请拆分项目。')
 const fingerprint=digest(text)
 for(const [index,r] of pending.entries()){
    await job.checkpoint()
    job.update(.99+.009*index/pending.length,'核对交付文件 '+(index+1)+' / '+pending.length)
    r.delivery!.videoSha=await measure(r.output!,job)
    r.delivery!.videoSize=(await fs.stat(r.output!)).size
    for(const item of r.attachments||[]){
       await job.checkpoint()
       assert(path.resolve(path.dirname(item.file))===path.resolve(directory),'附件不在交付目录')
       item.sha=await measure(item.file,job)
       item.size=(await fs.stat(item.file)).size
    }
 }
 job.check()
 await fs.writeFile(target,text,{encoding:'utf8',flag:'wx'})
 for(const r of pending){r.delivery!.snapshot=target;r.delivery!.snapshotSha=fingerprint}
 return target
}
function recordFor(file:string,task:Task,index:number){
 const r:Report=task?.result?.reports?.[index]
 assert(/^[0-9a-f]{16}$/.test(task.id)&&Number.isInteger(index)&&index>=0&&r?.delivery&&(task.kind==='agent'||task.kind==='export'&&task.result?.direct===true)&&task.state==='done','未找到相应的成片记录')
 const d=r.delivery
 const expected=path.join(path.dirname(file),'导出')
 for(const [dest,ext] of [[r.output,['.mp4','.mov','.webm']],[d.snapshot,['.zxproj']]] as const){
   assert(dest&&ext.some(x=>path.extname(dest).toLowerCase()===x)&&path.resolve(path.dirname(dest)).toLowerCase()===path.resolve(expected).toLowerCase(),'文件不在原交付目录，请打开生成它的工程。')
 }
 const extra=new Set<string>([...(task.result.extras||[]),...(task.result.subtitles||[])])
 for(const row of r.attachments||[]){
   assert(row.file&&extra.has(row.file)&&/^[0-9a-f]{64}$/.test(row.sha||'')&&['.mp4','.mov','.webm','.wav','.srt'].includes(path.extname(row.file).toLowerCase())&&path.resolve(path.dirname(row.file)).toLowerCase()===path.resolve(expected).toLowerCase(),'无效的交付附件，无法核验。')
 }
 assert(d.videoSha&&d.snapshotSha&&task.result.files?.includes(r.output)&&task.result.snapshot===d.snapshot,'缺少可验证的交付记录')
 return r
}
function decisionFile(p:Project,id:string,index:number){
 assert(/^[a-f0-9]{16}$/.test(p.id)&&/^[a-f0-9]{16}$/.test(id)&&Number.isInteger(index)&&index>=0&&index<200,'验收记录编号无效')
 return path.join(cfg.data,'验收',p.id,id+'-'+index+'.json')
}
async function decisions(p:Project,task:Task,r:Report,index:number){
 const list=await readJson<Decision[]>(decisionFile(p,task.id,index),[])
 return Array.isArray(list)?list.filter(x=>x?.videoSha===r.delivery?.videoSha&&x.project===p.id&&x.task===task.id&&x.sequence===r.sequence&&x.index===index&&['accepted','changes'].includes(x.type)).slice(0,100):[]
}
export async function signoffInfo(p:Project,file:string,task:Task,index:number):Promise<SignoffInfo>{
 const r=recordFor(file,task,index),d=r.delivery!
 const s=p.sequences.find(v=>v.id===r.sequence)
 const live=!!s&&sequenceDigest(p,s)===d.fingerprint
 const ready=async (name:string,size?:number)=>{
   try{const st=await fs.lstat(name);return !st.isSymbolicLink()&&st.isFile()&&(!size||st.size===size)}catch{return false}
 }
 const missing:string[]=[]
 for(const item of r.attachments||[])if(!await ready(item.file,item.size))missing.push(item.label)
 return {live,...(missing.length?{missing}:{}),available:await ready(r.output!,d.videoSize),snapshot:await ready(d.snapshot!),decisions:await decisions(p,task,r,index)}
}
export async function decide(p:Project,file:string,task:Task,input:{index:number;frame:number;type:'accepted'|'changes';text:string;reviewer:string},authorize:()=>boolean){
 const {index,frame,type}=input
 const text=String(input.text||'').trim().slice(0,1200),reviewer=(String(input.reviewer||'').trim()||'本机用户').replace(/[\n\r]/g,' ').slice(0,48)
 return signatures.do(async()=>{
   assert(authorize(),'当前工程已切换')
   const r=recordFor(file,task,index),d=r.delivery!
   const verdict=type==='accepted'?'验收通过':'退回修改'
   assert(['changes','accepted'].includes(type)&&Number.isSafeInteger(frame)&&frame>=0&&frame<d.frames,'验收位置或类型无效')
   assert(type!=='changes'||text,'请写下需要调整的内容')
   const time=now(),job=new Job('review','确认交付物',()=>{})
   const out=r.output!,snap=d.snapshot!
   await safeFolder(path.dirname(out),false)
   assert(await measure(out,job)===d.videoSha,'成片与交付时不同，请重新导出再验收。')
   if(type==='accepted')assert(await measure(snap,job)===d.snapshotSha,'独立工程副本已被编辑或移除，请重新导出后验收。')
   if(type==='accepted')for(const item of r.attachments||[]){
     assert(await measure(item.file,job)===item.sha,'交付附件与生成时不同，请重新导出后验收 · '+item.label)
   }
   const dir=path.join(path.dirname(file),'审片')
   await safeFolder(dir)
   const sheet=await uniquePath(dir,usableName(verdict+' '+r.title+' v'+r.revision),'.txt')
   const record:Decision={type,task:task.id,index,frame,time,text,reviewer,project:p.id,sequence:r.sequence,videoSha:d.videoSha!,sheet}
   const lines=[verdict+'    '+p.name+'  /  '+r.title,'审核人  '+reviewer,'时间  '+new Date(time).toLocaleString('zh-CN'),
      '版本  v'+r.revision,'定位  '+tc(frame,d.fps)+'  ·  第 '+(frame+1)+' 帧','成片  '+path.basename(out),'工程  '+path.basename(snap),
      '成片 SHA-256  '+d.videoSha,'工程交付时 SHA-256  '+d.snapshotSha,...(r.attachments||[]).map(a=>a.label+'  '+path.basename(a.file)+'  SHA-256  '+a.sha),'','验收意见',text||'无附加意见','',
      '任务复核',...d.checks.map(x=>(x.status==='check'?'需确认   ':'已记录   ')+x.name+'   '+x.actual),'',
      ...r.issues.filter(x=>x.kind!=='info').map(x=>tc(x.f,d.fps)+'  '+x.name+'   '+x.detail)]
   const previous=await decisions(p,task,r,index)
   assert(authorize(),'当前工程已切换')
   await fs.writeFile(sheet,'\uFEFF'+lines.join('\r\n'),{flag:'wx',encoding:'utf8'})
   await atomic(decisionFile(p,task.id,index),JSON.stringify([record,...previous].slice(0,100)))
   return record
 })
}
