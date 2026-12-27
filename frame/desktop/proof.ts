
import {promises as fs} from 'node:fs'
import path from 'node:path'
import {active,Project,assert,clamp,end,lengthOf,uid} from '../core/model'
import {checkAssets} from './projects'
import {Job} from './jobs'
import {cfg,shortHash,exists} from './system'
import {monitorURL} from './monitor-png'
import {frame,render} from './render'

const folder=()=>path.join(cfg.cache,'合成预览')
const directory=async()=>{
 const dir=folder()
 await fs.mkdir(dir,{recursive:true})
 const s=await fs.lstat(dir)
 assert(!s.isSymbolicLink()&&s.isDirectory(),'预览目录不可用')
 return dir
}
export class Proofing{
 private still?:AbortController
 private generation=0
 private protect=new Set<string>()
 stop(){
   this.still?.abort();this.still=undefined;this.generation++
 }
 async image(p:Project,at:number){
   this.stop()
   const seq=active(p)
   assert(Number.isInteger(at)&&at>=0&&at<lengthOf(seq),'该帧位于时间线之外')
   const control=this.still=new AbortController(),epoch=this.generation
   const src=new Set(seq.tracks.flatMap(t=>t.clips.filter(c=>c.start<=at&&end(c)>at).map(c=>c.asset)))
   const selected=p.media.filter(a=>src.has(a.id)).map(x=>({...x}))
   try{
     await checkAssets(selected)
     if(epoch!==this.generation)return
     assert(selected.every(a=>!a.offline&&!a.changed),'原片不可用，请先重连')
     const short=Math.min(seq.w,seq.h),long=Math.max(seq.w,seq.h)
     const data=await frame(p,at,Math.min(short,Math.round(4096*short/long)),control.signal,seq,true)
     if(epoch===this.generation)return monitorURL(data)
   }catch(e){if(epoch===this.generation)throw e}
 }
 async clip(p:Project,lo:number,hi:number,quality:number,job:Job){
   const seq=active(p)
   assert(Number.isInteger(lo)&&Number.isInteger(hi)&&lo>=0&&hi<=lengthOf(seq)&&lo<hi,'请选择有效的预渲染范围')
   const assets=new Set<string>()
   const layers=seq.tracks.map(t=>({...t,clips:t.clips.filter(c=>c.start<hi&&end(c)>lo)}))
   for(const t of layers)for(const c of t.clips)if(c.asset)assets.add(c.asset)
   const selected=p.media.filter(a=>assets.has(a.id)).map(x=>({...x}))
   await checkAssets(selected)
   assert(!selected.some(a=>a.offline||a.changed),'请先重连离线或已变更的素材')
   const short=Math.min(seq.w,seq.h)
   const height=Math.min(short,...([360,540,720,1080,2160].includes(quality)?[quality]:[720]))
   const key=shortHash(JSON.stringify([3,p.id,seq.id,seq.w,seq.h,seq.fps,seq.bg,seq.masterDb,selected.map(a=>a.hash),layers,lo,hi,height]))
   const dir=await directory(),file=path.join(dir,key+'.mp4')
   this.protect.add(file)
   try{
     if(await exists(file)){
       const st=await fs.lstat(file)
       assert(!st.isSymbolicLink()&&st.isFile()&&st.size>0,'该预览文件不可读取，请清理预览缓存')
       await fs.utimes(file,new Date(),new Date()).catch(()=>{})
       return {file,lo,hi,height,cached:true,message:'已复用本地合成预览'}
     }
     job.check()
     const out=await render(p,{name:key,range:[lo,hi],format:'mp4',height,quality:'review',codec:'auto',qc:false,subs:true},dir,job)
     await this.trim(2*1024**3)
     return {file:out.file,lo,hi,height,cached:false,message:'合成预览已就绪'}
   }finally{this.protect.delete(file)}
 }
 async trim(limit=0){
   const dir=await directory()
   const files=(await fs.readdir(dir)).filter(x=>/^[a-f0-9]{24}\.mp4$/.test(x))
   const rows:{file:string;size:number;mtime:number}[]=[]
   let total=0,freed=0
   for(const f of files){
     const file=path.join(dir,f)
     const st=await fs.lstat(file).catch(()=>null);if(!st||!st.isFile()||st.isSymbolicLink())continue
     total+=st.size
     if(!this.protect.has(file))rows.push({file,size:st.size,mtime:st.mtimeMs})
   }
   for(const row of rows.sort((a,b)=>a.mtime-b.mtime)){
     if(total-freed<=limit)break
     if(!this.protect.has(row.file))try{await fs.unlink(row.file);freed+=row.size}catch{}
   }
   return freed
 }
}
