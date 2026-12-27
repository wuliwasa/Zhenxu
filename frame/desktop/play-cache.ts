import path from 'node:path'
import {promises as f} from 'node:fs'
import {shortHash,cfg,makeTemp,discardTemp,publish} from './system'
import {active,assert,lengthOf,tc,clamp,type Project} from '../core/model'
import {visualRange,partition,type Span,type CacheSpan} from '../core/workrange'
import {render} from './render'
import {Job} from './jobs'
import {checkAssets} from './projects'
const folder=()=>path.join(cfg.cache,'时间线预渲染')
const root=async()=>{
 const dir=folder()
 await f.mkdir(dir,{recursive:true})
 const st=await f.lstat(dir)
 assert(st.isDirectory()&&!st.isSymbolicLink(),'时间线缓存目录不可用')
 return dir
}
const allowed=/^C2-([a-f0-9]{24})-(\d{1,10})-(\d{1,10})-(\d{1,5})-([a-f0-9]{24})-(\d{1,13})\.mp4$/
const identity=(p:Project)=>shortHash([p.id,p.active].join('.'))
type Entry=CacheSpan&{file:string;time:number}
const basic=(e:Entry):CacheSpan=>({lo:e.lo,hi:e.hi,height:e.height,key:e.key,bytes:e.bytes})
const defer=()=>new Promise<void>(r=>setImmediate(r))
async function list(target?:string){
 const entries:Entry[]=[],dir=await root()
 const names=(await f.readdir(dir)).filter(k=>!target||k.startsWith('C2-'+target+'-'))
 let i=0
 await Promise.all(Array.from({length:Math.min(names.length,6)},async()=>{
  while(i<names.length){
   const name=names[i++],m=allowed.exec(name)
   if(!m)continue
   const file=path.join(dir,name)
   const st=await f.lstat(file).catch(()=>null)
   if(!st?.isFile()||st.isSymbolicLink()||st.size!==+m[6]||!st.size)continue
   entries.push({lo:+m[2],hi:+m[3],height:+m[4],key:m[5],file,bytes:st.size,time:st.mtimeMs})
  }
 }))
 return entries
}
function inputs(p:Project){
 const s=active(p),slice=visualRange(p)
 const seqHash=shortHash(JSON.stringify(['C2',identity(p),s.w,s.h,s.fps,s.bg,p.luts]))
 return ({lo,hi}:Span,height:number)=>{
  const block=slice({lo,hi})
  if(!block||block.limit<=lo)return
  const key=shortHash(JSON.stringify([seqHash,lo,block.limit,height,block.tokens,block.renderFields]))
  return {key,p:block.p,lo,hi:block.limit,height}
 }
}
export class PlayCache{
 private grants=new Map<string,Entry>()
 private counter=0
 private inUse=new Set<string>()
 private touched=new Set<string>()
 constructor(private signal:()=>void=()=>{}){}
 invalidate(){
   this.counter++
   this.grants.clear()
   this.touched.clear()
 }
 async file(key:string){
   const entry=this.grants.get(key)
   if(!entry)return ''
   const st=await f.lstat(entry.file).catch(()=>null)
   if(!st?.isFile()||st.isSymbolicLink()||st.size!==entry.bytes||this.grants.get(key)!==entry)return ''
   if(!this.touched.has(key)){
      this.touched.add(key);void f.utimes(entry.file,new Date(),new Date()).catch(()=>{})
   }
   return entry.file
 }
 async available(p:Project){
    const generation=++this.counter
    const found=await list(identity(p))
    if(generation!==this.counter)return []
    const grants=new Map<string,Entry>()
    if(found.length){
       const slice=inputs(p),length=lengthOf(active(p))
       let start=performance.now()
       for(const e of found){
         if(e.lo>=e.hi||e.hi>length||!e.height)continue
         const entry=slice(e,e.height)
         if(entry?.key===e.key)grants.set(e.key,e)
         if(performance.now()-start>7){
           await defer()
           if(generation!==this.counter)return []
           start=performance.now()
         }
       }
    }
    this.grants=grants
    return [...grants.values()].map(basic)
 }
 async trim(bytes=0){
   const files=(await list()).sort((a,b)=>a.time-b.time)
   let total=files.reduce((n,e)=>n+e.bytes,0),freed=0
   for(const e of files){
     if(total<=bytes)break
     if(this.inUse.has(e.key))continue
     try{
       const st=await f.lstat(e.file)
       if(!st.isFile()||st.isSymbolicLink()||st.size!==e.bytes||this.inUse.has(e.key))continue
       await f.unlink(e.file)
       total-=st.size;freed+=st.size;this.grants.delete(e.key)
     }catch{}
   }
   if(freed)this.signal()
   return freed
 }
 async render(p:Project,region:Span,quality:number,limitGB:number,j:Job){
   const seq=active(p),chunks=partition(seq,region)
   const limit=Math.floor(clamp(limitGB/3,.5,16)*1024**3)
   const height=Math.min(seq.w,seq.h,[360,540,720,1080,2160].includes(quality)?quality:720)
   const dir=await root(),id=identity(p)
   const previous=new Map((await list(id)).map(e=>[e.key,e]))
   const slice=inputs(p)
   const claimed=new Set<string>()
   let reused=0,built=0,frames=0,bytes=0,last=0
   const temp=await makeTemp(dir)
   try{
     for(const [i,r] of chunks.entries()){
       await j.checkpoint()
       const part=slice(r,height)
       if(!part)continue
       const {key,lo,hi}=part
       const old=previous.get(key)
       this.inUse.add(key);claimed.add(key)
       const label='时间线预渲染 '+(i+1)+' / '+chunks.length+' · '+tc(lo,seq.fps)
       const progress=(v:number)=>j.update(((lo-region.lo)+v*(hi-lo))/(region.hi-region.lo),label)
       progress(0)
       await checkAssets(part.p.media)
       assert(!part.p.media.some(a=>a.offline||a.changed),'原片已变更，请重连后重试')
       if(old){
         await f.utimes(old.file,new Date(),new Date())
         bytes+=old.bytes;reused++
       }else{
         const free=await f.statfs(dir)
         assert(free.bavail*free.bsize>256*1024**2,'缓存空间不足，请释放磁盘空间')
         const rendered=await render(part.p,{name:key,range:[lo,hi],format:'mp4',height,quality:'high',codec:'auto',gop:Math.round(seq.fps/2)||1,qc:false,silent:true,subs:true},temp,j,progress)
         j.check()
         const size=(await f.stat(rendered.file)).size
         assert(size>0&&rendered.report.frames===hi-lo,'缓存帧数不符，请重试')
         const file=path.join(dir,['C2',id,lo,hi,height,key,size].join('-')+'.mp4')
         await publish(rendered.file,file)
         bytes+=size;built++
         if(performance.now()-last>1600){
           this.signal();last=performance.now()
         }
       }
       frames+=hi-lo
       if(bytes>limit&&i+1<chunks.length){
          j.say('本次已达缓存容量，余下画面将实时合成。可在偏好设置调整容量。');break
       }
     }
     assert(frames>0,'选区内没有可预渲染的画面，请检查轨道可见性及原片状态')
     await this.trim(limit)
     const message=frames+' 帧可在时间线上播放 · 新建 '+built+' 段，复用 '+reused+' 段'+(bytes>limit?' · 缓存达到上限':'')
     return {lo:region.lo,hi:region.hi,frames,reused,built,bytes,height,message}
   }finally{
     for(const k of claimed)this.inUse.delete(k)
     await discardTemp(temp)
     this.signal()
   }
 }
}
