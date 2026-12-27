
import {promises as f} from 'node:fs'
import path from 'node:path'
import {Project,Sequence,Recent,Snapshot,HistoryRow,Asset,active,lengthOf,project,now,usableName,assert,uid} from '../core/model'
import {apply,Op,validate} from '../core/edit'
import {safeFolder,diskId,checkDisk,exclusive} from './guard'
import {collect,sampleId} from './integrity'
import {digest} from './distribution'
import study from '../assets/study.json'
import {makeTemp,discardTemp,Serial,localPath,atomic,cfg,log,readJson,uniquePath,exists,shortHash,isWithin,mediaDir} from './system'
import type {Job} from './jobs'
export const videoExt=['mp4','m4v','mov','mkv','avi','webm','wmv','flv','ts','mts','m2ts','mxf','3gp','mpg','mpeg','ogv','vob','gif']
export const audioExt=['aac','wav','flac','mp3','m4a','ogg','wma','opus','aif','aiff','ac3','mka','caf','amr']
export const imageExt=['png','jpg','jpeg','webp','bmp','tif','tiff','heic','heif','avif','jxl','dpx','exr']
export const allowedMedia=[...videoExt,...audioExt,...imageExt]
export const ext=(fp:string)=>path.extname(fp).slice(1).toLowerCase()
export function fileKey(a:Pick<Asset,'path'|'size'|'stamp'>){return shortHash([a.path.toLowerCase(),a.size,a.stamp].join('|'))}
export const historyFolder=(file:string)=>path.join(path.dirname(file),'.帧序版本',shortHash(path.basename(file).toLowerCase()))
async function decode(file:string,projectFile=file){
  if((await f.stat(file)).size>200*1024*1024)throw Error('工程清单过大，无法打开')
  const p=validate(JSON.parse((await f.readFile(file,'utf8')).replace(/^\uFEFF/,'')))
  const dir=path.dirname(projectFile)
  for(const a of p.media){
    if(!path.isAbsolute(a.path)){
      const rel=path.resolve(dir,a.path)
      assert(isWithin(dir,rel),'相对素材路径越出工程');a.path=rel
    }
    localPath(a.path)
    assert(allowedMedia.includes(ext(a.path)),'不支持的媒体格式')
    a.hash=fileKey(a)
  }
  return p
}
function encode(p:Project,file:string){
  const dir=path.dirname(file)
  return JSON.stringify({...p,media:p.media.map(a=>({...a,offline:undefined,changed:undefined,path:isWithin(dir,a.path)?path.relative(dir,a.path):a.path}))})
}
export async function checkAssets(list:Asset[]){
  let i=0
  await Promise.all(Array.from({length:Math.min(12,list.length)},async()=>{
    while(i<list.length){
      const a=list[i++]
      const st=await f.stat(a.path).catch(()=>null)
      a.offline=!st||!st.isFile()
      a.changed=!!st&&(st.size!==a.size||Math.abs(st.mtimeMs-a.stamp)>2)
    }
  }))
}
/** A ZIP or FAT copy may drop subsecond modification times. Restore an
 * identical packed file in memory only after a full SHA-256 comparison.
 * Never hash a large drive automatically at startup. */
export async function checkPackedTimes(list:Asset[],file:string){
 const bin=path.join(path.dirname(file),'素材')
 let budget=256*1024**2
 const selected=list.filter(a=>a.changed&&!a.offline&&a.sample&&a.size>0&&a.size<=budget&&path.dirname(a.path)===bin)
 if(!selected.length)return
 const dir=await f.lstat(bin).catch(()=>null)
 if(!dir||dir.isSymbolicLink()||!dir.isDirectory())return
 for(const a of selected){
   if(a.size>budget)continue
   const known=study.files.find(r=>r.file==='素材/'+path.basename(a.path)&&r.size===a.size)
   const sha=a.packedSHA||known?.hash
   if(!sha||!/^[a-f0-9]{64}$/.test(sha))continue
   try{
     const before=await f.lstat(a.path)
     if(!before.isFile()||before.isSymbolicLink()||before.size!==a.size)continue
     budget-=a.size
     if(await sampleId(a.path,a.size)!==a.sample||await digest(a.path)!==sha)continue
     const after=await f.lstat(a.path)
     if(before.ino!==after.ino||before.ctimeMs!==after.ctimeMs||before.mtimeMs!==after.mtimeMs||before.size!==after.size)continue
     a.stamp=after.mtimeMs;a.hash=fileKey(a);a.changed=false
   }catch{ /* A moved or busy file stays marked as changed. */ }
 }
}
export class Projects {
  journal?:import('./journal').Journal
  p?:Project
  private lastDisk=''
  private previousEncoding?:string
  private mirrored=0
  file=''
  rows:HistoryRow[]=[]
  previous:number[]=[]
  future:number[]=[]
  recents:Recent[]=[]
  serial=new Serial()
  recentSerial=new Serial()
  epoch=0
  constructor(public notify:(state?:Snapshot,ids?:string[],opened?:boolean,prior?:Project)=>void, private readonly rememberProjects=true){}
  /** Recent cards are optional cache clients. Never try to open originals on
   * disconnected media while drawing the home screen. */
  async recentCards():Promise<Recent[]>{
    const rows=this.recents,available=new Map<string,Promise<boolean>>()
    return Promise.all(rows.map(async r=>{
       const k=r.key
       if(!k)return r
       if(!/^[a-f0-9]{12,64}$/.test(k))return {...r,key:undefined}
       if(!available.has(k))available.set(k,f.stat(path.join(mediaDir(k),'thumb.jpg')).then(st=>st.isFile()&&st.size>0,()=>false))
       return await available.get(k)?r:{...r,key:undefined}
    }))
  }
  async loadRecents(){
    this.recents=await readJson<Recent[]>(path.join(cfg.data,'recent.json'),[])
    this.recents=Array.isArray(this.recents)?this.recents.filter(r=>r&&typeof r.path==='string'&&typeof r.title==='string'&&r.fps>0).slice(0,36):[]
    return this.recents
  }
  require(){
    if(!this.p)throw Error('请先打开一个工程')
    return this.p
  }
  snapshot():Snapshot {
    return {project:this.require(),file:this.file,history:[...this.rows].reverse(),undo:this.previous.length>0,redo:this.future.length>0}
  }
  private async remember(){
    if(!this.p||!this.rememberProjects)return
    const p=this.p,s=active(p),key=p.media.find(a=>a.kind!=='audio'&&!a.offline&&!a.changed)?.hash
    const item:Recent={path:this.file,title:p.name,time:p.modified,w:s.w,h:s.h,fps:s.fps,len:lengthOf(s),count:p.media.length,key}
    this.recents=[item,...this.recents.filter(x=>x.path.toLowerCase()!==this.file.toLowerCase())].slice(0,36)
    await this.recentSerial.do(()=>atomic(path.join(cfg.data,'recent.json'),JSON.stringify(this.recents))).catch(log)
  }
  async forgetRecent(file:string){
    this.recents=this.recents.filter(x=>x.path!==file);await this.recentSerial.do(()=>atomic(path.join(cfg.data,'recent.json'),JSON.stringify(this.recents)))
    return this.recents
  }
  async create(opts:{name:string;w:number;h:number;fps:number;dir?:string}){
    const p=validate(project(opts.name.trim().slice(0,96)||'未命名',opts.w,opts.h,opts.fps))
    return this.serial.do(async()=>{
      const parent=localPath(opts.dir||cfg.projects)
      await f.mkdir(parent,{recursive:true})
      const dir=await uniquePath(parent,p.name)
      await f.mkdir(dir)
      const file=path.join(dir,usableName(p.name)+'.zxproj')
      await atomic(file,encode(p,file))
      return this.activate(p,file)
    })
  }
  async open(infile:string,reload=false){
    const file=localPath(infile);assert(ext(file)==='zxproj','请选择 .zxproj 工程文件')
    return this.serial.do(async()=>{
      if(file===this.file&&this.p&&!reload){await checkDisk(file,this.lastDisk);return this.snapshot()}
      const initial=await diskId(file).catch(()=>'')
      let p:Project
      try{p=await decode(file)}catch(e){
        if(!await exists(file))throw Error('工程文件不存在，可能已移动。请从新位置打开。')
        const h=historyFolder(file)
        if(!initial)throw e
        await safeFolder(h,false).catch(()=>{throw e})
        const index=await readJson<any>(path.join(h,'history.json'),null)
        const keys=await f.readdir(h).catch(()=>[] as string[])
        const candidates=keys.filter(x=>/^\d{1,10}\.json$/.test(x)).sort((a,b)=>parseInt(b)-parseInt(a))
        let prev:Project|undefined
        for(const name of candidates.slice(0,110)){
          try{
            const oldFile=path.join(h,name)
            await diskId(oldFile)
            const old=await decode(oldFile,file)
            if(old.revision!==parseInt(name)||index?.project&&index.project!==old.id)continue
            prev=old;break
          }catch(fault){log('跳过不可读的历史版本',name,fault)}
        }
        if(!prev)throw e
        const copy=await uniquePath(path.dirname(file),prev.name+' 已恢复','.zxproj')
        prev.label='已从版本记录恢复，原文件保留';prev.id=uid()
        await atomic(copy,encode(prev,copy),async()=>assert(!await exists(copy),'已存在同名文件，请重试'))
        return this.activate(prev,copy)
      }
      await checkDisk(file,initial)
      return this.activate(p,file,initial)
    })
  }
  private async activate(p:Project,file:string,expected?:string){
    const initial=expected||await diskId(file)
    await checkAssets(p.media)
    await checkPackedTimes(p.media,file)
    const data=await safeFolder(historyFolder(file),false).then(()=>readJson<any>(path.join(historyFolder(file),'history.json'),null)).catch(()=>null)
    await checkDisk(file,initial);this.lastDisk=initial;this.mirrored=0
    const valid=data?.project===p.id&&data?.current===p.revision&&[data.previous,data.future,data.rows].every(Array.isArray)
    this.previous=valid?data.previous.filter((n:number)=>Number.isSafeInteger(n)&&n>0&&n<p.revision).slice(-70):[]
    this.future=valid?data.future.filter((n:number)=>Number.isSafeInteger(n)&&n>0&&n<p.revision).slice(-70):[]
    this.rows=valid?data.rows.filter((r:HistoryRow)=>r&&Number.isSafeInteger(r.revision)&&r.revision>0&&r.revision<=p.revision&&[r.by,r.label,r.time].every(k=>typeof k==='string')).slice(-100):[{revision:p.revision,time:p.modified,by:p.by,label:p.label}]
    this.previousEncoding=undefined;this.p=p;this.file=file;this.epoch++
    await this.remember();this.notify(this.snapshot(),[],true)
    return this.snapshot()
  }
  async close(){return this.serial.do(async()=>{this.previousEncoding=undefined;this.p=undefined;this.file='';this.epoch++;this.notify(undefined,[],true)})}
  private async commit(p:Project,ids:string[],undo='',authorized?:()=>boolean){
    return exclusive(this.file,()=>this.save(p,ids,undo,authorized))
  }
  private async save(p:Project,ids:string[],undo:string,authorized?:()=>boolean){
    const old=this.require()
    const h=historyFolder(this.file)
    const check=async()=>{
      await checkDisk(this.file,this.lastDisk)
      if(authorized)assert(authorized(),'本次授权已撤销，操作未提交')
    }
    await check();await safeFolder(h)
    const oldFile=path.join(h,old.revision+'.json')
    const body=encode(p,this.file)
    assert(Buffer.byteLength(body,'utf8')<=200*1024*1024,'工程清单接近 200 MB 上限，请拆分时间线。原版本已保留。')
    if(this.mirrored!==old.revision||!await exists(oldFile))await atomic(oldFile,this.previousEncoding??encode(old,this.file))
    await atomic(this.file,body,check)
    this.lastDisk=await diskId(this.file).catch(e=>{log(e);return ''})
    const mirror=atomic(path.join(h,p.revision+'.json'),body).then(()=>{this.mirrored=p.revision}).catch(log)
    this.previousEncoding=body.length<48*1024*1024?body:undefined
    if(undo==='undo'){this.previous.pop();this.future.push(old.revision)}
    else if(undo==='redo'){this.future.pop();this.previous.push(old.revision)}
    else {this.previous.push(old.revision);this.future=[]}
    this.rows.push({revision:p.revision,label:p.label,time:p.modified,by:p.by})
    const stale=this.rows.splice(0,Math.max(0,this.rows.length-100))
    this.previous=this.previous.slice(-70)
    const save=new Set([...this.previous,...this.future])
    for(const row of stale)if(!save.has(row.revision))void f.unlink(path.join(h,row.revision+'.json')).catch(()=>{})
    this.p=p
    await atomic(path.join(h,'history.json'),JSON.stringify({project:p.id,current:p.revision,previous:this.previous,future:this.future,rows:this.rows})).catch(log)
    await mirror
    try{this.notify(this.snapshot(),ids,false,old)}catch(e){log('通知界面失败，磁盘版本已保存',e)}
    void this.remember()
    return {ids,revision:p.revision}
  }
  edit(ops:Op[],label:string,rev:number,actor='本机',trusted=true,projectId=this.p?.id,authorized?:()=>boolean,observer?:import('../core/edit').EditObserver){
    return this.serial.do(async()=>{
      const p=this.require()
      if(authorized)assert(authorized(),'本次授权已撤销，操作未提交')
      assert(p.id===projectId,'工程已切换，本次操作未提交')
      assert(p.revision===rev,`版本已更新到 v${p.revision}，请基于最新工程重试。未覆盖现有改动。`)
      const r=apply(p,ops,actor,label,trusted,true,observer)
      if(observer)await observer.prepare()
      return this.commit(r.p,r.ids,'',authorized)
    })
  }
  async version(v:number){
    const p=this.require()
    if(v===p.revision)return structuredClone(p)
    assert(Number.isSafeInteger(v)&&v>0&&v<p.revision,'无效版本')
    const h=historyFolder(this.file),versionFile=path.join(h,v+'.json')
    await safeFolder(h,false);await diskId(versionFile)
    const old=await decode(versionFile,this.file)
    assert(old.id===p.id&&old.revision===v,'版本不属于当前工程')
    return old
  }
  restore(mode:'undo'|'redo'|'history',v?:number,asActor?:string,revision?:number,authorized?:()=>boolean){
    return this.serial.do(async()=>{
      const old=this.require()
      if(asActor)assert(mode==='undo'&&old.by===asActor&&old.revision===revision,'只能撤销该连接最近提交的操作')
      const target=mode==='history'?v:mode==='undo'?this.previous.at(-1):this.future.at(-1)
      if(!target)throw Error(mode==='redo'?'没有可重做的操作':'没有可撤销的操作')
      const p=await this.version(target)
      await checkAssets(p.media)
      await checkPackedTimes(p.media,this.file)
      p.revision=old.revision+1;p.modified=now();p.by=asActor?'外部撤销':'本机'
      p.label=({undo:'撤销至',redo:'重做到',history:'恢复到'})[mode]+' v'+target
      return this.commit(p,[],mode,authorized)
    })
  }
  duplicate(name:string,folder:string,pack:boolean,job:Job,includeRecords=false){
    const source=this.require(),p=structuredClone(source)
    return (async()=>{
      const parent=localPath(folder),dir=await uniquePath(parent,name)
      const tmp=await makeTemp(parent)
      let published=false
      try{
        const leaf=usableName(name)+'.zxproj',file=path.join(dir,leaf)
        p.id=uid();p.name=name.trim()||'副本';p.revision=1;p.created=p.modified=now();p.label='工程副本';p.by='本机'
        const bytes=pack?await collect(p.media,tmp,job):0
        if(pack)for(const a of p.media)a.hash=fileKey({...a,path:path.join(dir,path.relative(tmp,a.path))})
        const stage=path.join(tmp,leaf)
        if(includeRecords)assert(this.journal,'不能在当前会话中复制剪辑记录。')
        const saved=includeRecords?await this.journal!.copyInto(source,p,stage,job):undefined
        job.check();job.update(.985,'核对工程和素材引用')
        await atomic(stage,encode(validate(p),stage))
        const check=await decode(stage)
        if(pack){
          await checkAssets(check.media)
          assert(check.media.every(a=>!a.changed&&!a.offline&&isWithin(tmp,a.path)),'副本存在无法打开的素材')
        }
        job.check()
        assert(!await exists(dir),'目录已存在，请更换副本名称')
        job.check()
        await f.rename(tmp,dir)
        published=true
        return {file,bytes,recording:saved,message:(pack?'已打包工程并校验 '+p.media.length+' 份素材':'已保存工程副本')+(saved?'，含 '+saved.count+' 次剪辑和 '+saved.photos+' 张回看图':'')}
      }finally{
        if(!published&&isWithin(parent,tmp)&&path.dirname(tmp)===path.resolve(parent))await discardTemp(tmp)
      }
    })()
  }
}
