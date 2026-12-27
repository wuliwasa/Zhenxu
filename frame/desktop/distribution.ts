import {createHash} from 'node:crypto'
import path from 'node:path'
import {assert} from '../core/model'
const disk:typeof import('node:fs')=process.versions.electron?require('original-fs'):require('node:fs')
const f=disk.promises
export type Entry=[string,number,string]
export type Checklist={name:string;version:string;size:number;sha256:Entry[]}
export const title='安装文件校验.json'
export const reserved=['工程','数据','缓存',title]
export function fileAt(root:string,relative:string){
 assert(typeof relative==='string'&&relative.length>0&&relative.length<600&&!/[\/:*?"<>|\x00-\x1f]/.test(relative),'清单路径不正确')
 const parts=relative.split('\\')
 assert(!reserved.includes(parts[0])&&parts.every(k=>k&&!/[. ]$/.test(k)&&!/^(?:con|nul|prn|aux|com\d|lpt\d)(?:\.|$)/i.test(k)),'清单含不允许的路径')
 const name=path.join(root,...parts)
 assert(path.relative(root,name)===parts.join(path.sep),'清单路径越界')
 return name
}
export function parseList(raw:string,root:string):Checklist{
 const doc=JSON.parse(raw.replace(/^\uFEFF/,'')) as Checklist
 assert(doc.name==='帧序'&&typeof doc.version==='string'&&Array.isArray(doc.sha256)&&doc.sha256.length>0&&doc.sha256.length<100000,'安装清单格式不正确')
 const seen=new Set<string>()
 let size=0
 for(const entry of doc.sha256){
    assert(Array.isArray(entry)&&entry.length===3,'文件信息不完整')
    const [name,n,digest]=entry
    fileAt(root,name)
    assert(!seen.has(name.toLowerCase())&&Number.isSafeInteger(n)&&n>=0&&typeof digest==='string'&&/^[\da-f]{64}$/.test(digest),'文件大小或校验值无效')
    size+=n;seen.add(name.toLowerCase())
 }
 assert(size===doc.size&&Number.isSafeInteger(size),'安装清单容量不符')
 return doc
}
export async function readList(root:string){
 const file=path.join(root,title),st=await f.lstat(file).catch(()=>null)
 assert(st?.isFile()&&!st.isSymbolicLink()&&st.size<64*1024**2,'安装清单缺失，请使用完整的程序目录。')
 return parseList(await f.readFile(file,'utf8'),root)
}
export async function digest(file:string,signal?:AbortSignal){
 const h=createHash('sha256')
 for await(const data of disk.createReadStream(file,{highWaterMark:1024*1024,signal}))h.update(data)
 return h.digest('hex')
}
export async function verify(root:string,signal?:AbortSignal,progress?:(fraction:number,label:string)=>void){
 const list=await readList(root),entries=list.sha256
 let pos=0,bytes=0,done=0,bad=0
 const failures:string[]=[],dirs=new Map<string,Promise<boolean>>()
 const directory=(dir:string):Promise<boolean>=>{
   const pending=dirs.get(dir)
   if(pending)return pending
   const check=(async()=>{
      if(dir!==root&&!await directory(path.dirname(dir)))return false
      const st=await f.lstat(dir).catch(()=>null)
      return !!st&&st.isDirectory()&&!st.isSymbolicLink()
   })()
   dirs.set(dir,check);return check
 }
 await Promise.all(Array.from({length:4},async()=>{
   while(pos<entries.length){
     if(signal?.aborted)throw Error('已停止校验')
     const [name,size,hash]=entries[pos++],file=fileAt(root,name)
     let ok=false
     try{
       if(await directory(path.dirname(file))){
         const st=await f.lstat(file)
         ok=st.isFile()&&!st.isSymbolicLink()&&st.size===size&&hash===await digest(file,signal)
       }
     }catch{}
     if(signal?.aborted)throw Error('已停止校验')
     if(!ok){if(failures.length<40)failures.push(name);bad++}
     bytes+=size;done++
     if(progress)progress((bytes*.9/Math.max(1,list.size)+done*.1/entries.length),'检查安装文件 · '+done+' / '+entries.length)
   }
 }))
 const message=bad?bad+' 个文件缺失或有变动，首项为 '+failures[0]:done+' 个文件与安装清单一致'
 return {version:list.version,total:done,bytes,bad,failures,message}
}
