import {needPack} from './model-packs'
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {type Project,type Asset,type Track,assert,clamp,uid,sizeLabel} from '../core/model'
import {type IsolationRequest,type SplitStats,type ListenSplit,type SeparateMode,isolatedInput,splitPlan,splitModes,validLevel,validMode} from '../core/isolation'
import {type Projects,checkAssets,fileKey} from './projects'
import {type Job} from './jobs'
import {cfg,ff,progressArgs,run,makeTemp,discardTemp,uniquePath,log,publish} from './system'
import {rawArgs} from './spectral'
import {probe} from './media'
import type {Span} from '../core/spectral'

type Progress=Pick<Job,'update'|'signal'|'check'>
async function online(src:Asset){
 const copy={...src}
 await checkAssets([copy])
 assert(!copy.offline&&!copy.changed,'分离前的原片已变化，请重新连接')
}
async function processSplit(dir:string,a:Asset,span:Span,channels:number,method:SeparateMode,work:Progress,preview:boolean,levels?:number[]){
 const {signal}=work
 needPack('audio')
 const frames=span.b-span.a,source=path.join(dir,'source.f32le')
 const mode=splitModes[method]
 await online(a)
 work.check()
 work.update(.01,'读取原片第一条音轨')
 await ff([...rawArgs(a,channels,span),'-progress','pipe:1',source],{signal,nice:true,line:progressArgs(v=>work.update(.02+.11*v,'读取 48 kHz 采样'),frames/48000)})
 work.check()
 work.update(.13,'正在本机加载模型')
 let stats:SplitStats|undefined,issue=''
 const args=['-I','-B','-X','utf8',path.join(cfg.speech,'separate.py'),dir,method,String(channels),String(frames),preview?'1':'0',JSON.stringify(levels||null)]
 try{
   await run(path.join(cfg.speech,'python.exe'),args,{signal,nice:true,timeout:preview?180000:Math.max(6*3600_000,Math.min(86400000,frames/48000*3000)),line:value=>{
     const msg=JSON.parse(value)
     if(msg.result)stats=msg.result
     if(msg.error)issue=String(msg.error).slice(0,240)
     if(Number.isFinite(msg.progress))work.update(.13+.76*clamp(msg.progress,0,1),mode.label+' · '+Math.floor(msg.progress*100)+'%')
   }})
 }catch(e){work.check();throw issue?Error(issue):e}
 work.check()
 assert(stats&&stats.samples===frames&&stats.levels.length===mode.names.length+1&&stats.levels.every(m=>validLevel(m,frames))&&stats.checks.length>0&&stats.checks.every(m=>validLevel(m,frames)&&m.gain.length===mode.names.length&&m.gain.every(x=>x>=-60&&x<=12))&&Number.isFinite(stats.error)&&stats.error>=0&&stats.error<=1e-5,'分离后的声部未通过长度、电平或合并检查')
 return stats
}
let listening:AbortController|undefined
export function stopSplit(){listening?.abort();listening=undefined}
export async function previewSplit(p:Project,x:{project:string;revision:number;id:string;method:SeparateMode;at:number}):Promise<ListenSplit>{
 assert(p.id===x.project&&p.revision===x.revision,'工程已变化，请重新打开人声分离')
 const {a,range,channels}=isolatedInput(p,x.id)
 assert(validMode(x.method)&&Number.isSafeInteger(x.at)&&x.at>=range.a&&x.at<range.b,'试听模式或原片采样位置有误')
 stopSplit()
 const ctl=listening=new AbortController(),signal=ctl.signal
 const check=()=>{if(signal.aborted)throw Error('已取消试听')}
 const dir=await makeTemp()
 try{
   const first=x.at,span={a:first,b:Math.min(range.b,first+8*48000)}
   const stats=await processSplit(dir,a,span,channels,x.method,{signal,update:()=>{},check},true)
   const pcm:ArrayBuffer[]=[]
   for(let i=0;i<stats.levels.length;i++){
      check()
      const data=await fs.readFile(path.join(dir,i===stats.levels.length-1?'source.f32le':i+'.f32le'))
      assert(data.length===stats.samples*8,'试听采样不完整')
      pcm.push(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength) as ArrayBuffer)
   }
   check()
   return {stats,pcm,first}
 }finally{if(listening===ctl)listening=undefined;await discardTemp(dir)}
}
export async function removeStems(files:Asset[]){
 for(const a of files)await fs.unlink(a.path).catch(log)
}
export async function renderSplit(dir:string,p:Project,x:IsolationRequest,work:Progress,reuse?:Track[]){
 const {a,first,range,channels,length,info}=splitPlan(p,x,reuse)
 const needed=length*(8+4*channels*info.names.length)+32*1024**2
 const free=await fs.statfs(dir).catch(()=>null)
 if(free)assert(free.bavail*free.bsize>needed,'请为分离音轨至少准备 '+sizeLabel(needed)+' 可用空间')
 const batch=uid(),files:Asset[]=[],tmp=await makeTemp(dir)
 const base=path.parse(a.name).name.slice(0,48)+' · '
 try{
    const stats=await processSplit(tmp,a,range,channels,x.method,work,false,x.levels)
    for(const [i,label] of info.names.entries()){
       work.check()
       work.update(.9+.08*i/info.names.length,'复核采样与声道 · '+label)
       const file=path.join(tmp,i+'.wav')
       const asset=await probe(file,work.signal)
       assert(asset.audio&&asset.kind==='audio'&&asset.rate===48000&&asset.acodec==='pcm_f32le'&&asset.streams?.[0].channels===channels&&Math.abs(asset.duration*48000-length)<1.5,'声道、采样或时长不符')
       asset.name=base+label
       if(a.stem&&channels===1)asset.stem={...a.stem,first:a.stem.first+first/48000}
       asset.separated={method:x.method,index:i,batch,source:a.id,first,length,error:stats.error,...stats.levels[i]}
       asset.path=await uniquePath(dir,base+label,'.wav')
       asset.hash=fileKey(asset)
       await publish(file,asset.path)
       files.push(asset)
    }
    await online(a)
    work.check()
    return {files,stats}
 }catch(e){
    await removeStems(files);throw e
 }finally{await discardTemp(tmp)}
}
export async function commitSplit(repo:Projects,p:Project,x:IsolationRequest,job:Job){
 const epoch=repo.epoch
 const check=()=>{
   job.check()
   assert(repo.epoch===epoch&&repo.p?.id===p.id&&repo.p.revision===p.revision,'工程已变化，未写入分离结果，请重新选择片段')
 }
 check()
 const result=await renderSplit(path.dirname(repo.file),p,x,{signal:job.signal,update:(f,l)=>job.update(f,l),check})
 const {files,stats}=result
 try{
   check()
   const title=splitModes[x.method].label
   const saved=await repo.edit([{op:'isolate',request:x,media:files}],title,p.revision,'本机',true,p.id,()=>!job.signal.aborted)
   const alert=stats.levels.slice(0,-1).some(m=>m.over)?' · 有浮点峰值超限，混音时注意余量':''
   return {ids:saved.ids,assets:files.map(a=>a.id),stats,message:(x.bin?'已保存到素材库':'已同步到时间线')+' · '+files.length+' 份分轨'+alert}
 }catch(e){await removeStems(files);throw e}
}
