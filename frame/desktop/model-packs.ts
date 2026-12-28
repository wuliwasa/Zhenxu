/** A model pack contains ONLY data. Names, sizes, order and hashes come
 * from the versioned program, never from the file the user picked. */
import fs,{promises as f} from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {cfg,Serial,localPath} from './system'
import {type PackId,type PackState,packKeys,packLabel,withoutPack} from '../core/model-packs'
import catalog from '../assets/model-packs.json'

const gate=new Serial()
export const optionalRoot=()=>path.join(cfg.data,'模型')
const extra=(id:PackId)=>path.join(optionalRoot(),id)
const bundled=(id:PackId)=>fs.existsSync(path.join(cfg.tools,catalog[id].files[0].name))
export function packBase(id:PackId){
 return bundled(id)?cfg.tools:extra(id)
}
export function modelFile(id:PackId,index=0){
 return path.join(packBase(id),catalog[id].files[index].name)
}
export function hasPack(id:PackId){
 const base=packBase(id)
 return catalog[id].files.every(file=>{
   try{return fs.statSync(path.join(base,file.name)).size===file.size}catch{return false}
 })
}
export function installedPacks():PackState{
 return Object.fromEntries(packKeys.map(k=>[k,hasPack(k)])) as PackState
}
export function needPack(id:PackId){
 if(!hasPack(id))throw Error(withoutPack(id))
}
export const header=(id:PackId)=>Buffer.from(('ZHENXU-MODEL-1 '+id).padEnd(32,' '),'ascii')
async function regularDir(name:string){
 await f.mkdir(name,{recursive:true})
 const info=await f.lstat(name)
 if(!info.isDirectory()||info.isSymbolicLink()||path.relative(name,await f.realpath(name)))throw Error('模型目录必须是本机普通文件夹')
}
export async function installModel(file:string,progress:(n:number,total:number,id:PackId)=>void=()=>{}){
 return gate.do(async()=>{
   const source=localPath(file),info=await f.lstat(source)
   if(!info.isFile()||info.isSymbolicLink()||path.extname(source).toLowerCase()!=='.zxmodel')throw Error('请选用配套的 .zxmodel 离线包')
   const input=await f.open(source,'r')
   try{
     const head=Buffer.alloc(32)
     const read=await input.read(head,0,head.length,null)
     const id=packKeys.find(key=>header(key).equals(head))
     if(read.bytesRead!==32||!id)throw Error('无法识别模型包，请选择与此版本配套的文件')
     const entries=catalog[id].files,total=entries.reduce((n,v)=>n+v.size,0)
     if(info.size!==total+32)throw Error('「'+packLabel(id)+'」包不完整，请核对文件大小')
     if(hasPack(id))return {id,added:false}
     await regularDir(optionalRoot())
     if(fs.existsSync(extra(id)))throw Error('当前模型目录中已有其他文件，为避免覆盖，请核对「数据/模型/'+id+'」')
     const free=await f.statfs(optionalRoot()).catch(()=>null)
     if(free&&free.bavail*free.bsize<total+33554432)throw Error('磁盘空间不足，无法安装「'+packLabel(id)+'」')
     const tmp=await f.mkdtemp(path.join(optionalRoot(),'.install-'))
     let written=0,success=false
     try{
       const buf=Buffer.allocUnsafe(1024*1024)
       for(const entry of entries){
         const dest=path.join(tmp,entry.name)
         await f.mkdir(path.dirname(dest),{recursive:true})
         const out=await f.open(dest,'wx')
         try{
           const sha=createHash('sha256')
           for(let remaining=entry.size;remaining;){
             const {bytesRead}=await input.read(buf,0,Math.min(buf.length,remaining),null)
             if(!bytesRead)throw Error('模型包读取不完整')
             const part=buf.subarray(0,bytesRead)
             sha.update(part)
             let offset=0
             while(offset<bytesRead){
               const {bytesWritten}=await out.write(part,offset,bytesRead-offset)
               if(!bytesWritten)throw Error('无法写入模型文件')
               offset+=bytesWritten
             }
             remaining-=bytesRead;written+=bytesRead
             progress(written,total,id)
           }
           if(sha.digest('hex')!==entry.sha256)throw Error('「'+packLabel(id)+'」校验失败，未安装。请重新获取完整离线包')
           await out.sync()
         }finally{await out.close()}
       }
       if((await input.read(buf,0,1,null)).bytesRead)throw Error('模型包包含额外内容，未安装')
       await f.rename(tmp,extra(id));success=true
       return {id,added:true}
     }finally{
       if(!success&&path.dirname(tmp)===optionalRoot()&&path.basename(tmp).startsWith('.install-'))
         await f.rm(tmp,{recursive:true,force:true}).catch(()=>{})
     }
   }finally{await input.close()}
 })
}
