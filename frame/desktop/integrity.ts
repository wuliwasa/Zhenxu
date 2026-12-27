import {createHash} from 'node:crypto'
import {promises as f} from 'node:fs'
import path from 'node:path'
import {type Asset,assert,now} from '../core/model'
import {atomic,uniquePath} from './system'
import {type Job} from './jobs'

/** Small media are hashed entirely. Larger files use 5 distinct 64 KiB windows for relocation assistance only. */
export async function sampleId(file:string,size:number){
 const block=65536,bytes=5*block
 const hash=createHash('sha256').update(String(size)+'|')
 const fd=await f.open(file,'r')
 try{
  const buffer=Buffer.allocUnsafe(Math.min(bytes,size))
  const whole=size<=bytes,unit=whole?size:block
  for(let i=0;i<(whole?1:5);i++){
   const pos=whole?0:Math.floor((size-block)*i/4)
   let total=0
   while(total<unit){
    const {bytesRead}=await fd.read(buffer,total,unit-total,pos+total)
    assert(bytesRead>0,'读取素材失败，原片可能已发生变动。')
    total+=bytesRead
   }
   hash.update(buffer.subarray(0,unit))
  }
  return hash.digest('hex')
 }finally{await fd.close()}
}
export async function fileDigest(file:string,j:Job,increment:(n:number)=>void,dest?:string){
 const hash=createHash('sha256'),buf=Buffer.allocUnsafe(2*1024*1024)
 const fd=await f.open(file,'r')
 let out:f.FileHandle|undefined
 try{
   if(dest)out=await f.open(dest,'wx')
   for(;;){
    j.check()
    const {bytesRead}=await fd.read(buf,0,buf.length,null)
    if(!bytesRead)break
    const chunk=buf.subarray(0,bytesRead)
    hash.update(chunk)
    if(out)await out.writeFile(chunk)
    increment(bytesRead)
   }
   if(out)await out.sync()
   return hash.digest('hex')
 }finally{try{await fd.close()}finally{await out?.close()}}
}
export async function collect(media:Asset[],dir:string,j:Job){
 const bin=path.join(dir,'素材')
 await f.mkdir(bin)
 const originals=new Map<string,Asset[]>()
 for(const a of media){
   const k=a.path.toLowerCase()
   const group=originals.get(k)||[]
   group.push(a);originals.set(k,group)
 }
 const total=[...originals.values()].reduce((sum,rows)=>sum+rows[0].size,0)
 const info=await f.statfs(dir).catch(()=>null)
 if(info&&total>info.bavail*info.bsize-16*1024*1024)throw Error('所选磁盘空间不足，素材共 '+(total/1073741824).toFixed(2)+' GB。请改用其他目录。')
 const manifest:{file:string;bytes:number;sha256:string}[]=[]
 let done=0,count=0
 for(const rows of originals.values()){
   const a=rows[0],source=a.path,leaf=path.basename(source)
   const current=async()=>{
    j.check()
    const st=await f.stat(source).catch(()=>null)
    if(!st?.isFile())throw Error('找不到原片，请先重新链接「'+leaf+'」')
    if(rows.some(x=>x.size!==st.size||Math.abs(x.stamp-st.mtimeMs)>2))throw Error('原片发生变动，请先重新链接「'+leaf+'」')
   }
   await current()
   const target=await uniquePath(bin,path.parse(leaf).name,path.extname(leaf))
   const progress=(stage:string)=>(bytes:number)=>{
     done+=bytes
     j.update(.97*done/Math.max(total*2,1),stage+'  '+(count+1)+' / '+originals.size+'   '+leaf)
   }
   progress('正在收集')(0)
   const digest=await fileDigest(source,j,progress('正在收集'),target)
   await current()
   const key=await sampleId(target,a.size)
   assert(rows.every(r=>!r.sample||r.sample===key),'源文件内容已改变，请核对「'+leaf+'」')
   assert(digest===await fileDigest(target,j,progress('校验副本')),'素材校验失败，请检查磁盘「'+leaf+'」')
   await f.utimes(target,new Date(),new Date(a.stamp))
   const st=await f.stat(target)
   assert(st.size===a.size,'素材复制不完整')
   manifest.push({file:path.relative(dir,target),bytes:st.size,sha256:digest})
   for(const x of rows){x.path=target;x.packedSHA=digest;x.sample=key;x.stamp=st.mtimeMs;x.offline=false;x.changed=false}
   count++
 }
 j.check()
 await atomic(path.join(dir,'素材校验.json'),JSON.stringify({time:now(),files:manifest},null,2))
 return total
}
