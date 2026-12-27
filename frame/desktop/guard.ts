import {promises as f} from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import {shortHash,log} from './system'
export const diskConflict='磁盘上的工程已更改、被移动或正在由另一个实例保存。本次修改未写入。请重新载入，或将当前工程另存为副本。'
export async function diskId(file:string){
 const st=await f.lstat(file,{bigint:true})
 if(!st.isFile()||st.isSymbolicLink())throw Error('工程文件不能是目录或符号链接')
 return [st.dev,st.ino,st.size,st.mtimeNs,st.ctimeNs].join('-')
}
export async function checkDisk(file:string,expected:string){
 const actual=await diskId(file).catch(()=>undefined)
 if(!actual||!expected||expected!==actual)throw Error(diskConflict)
}
export async function safeFolder(h:string,create=true){
 for(const dir of [path.dirname(h),h]){
   if(create)try{await f.mkdir(dir)}catch(e:any){if(e.code!=='EEXIST')throw e}
   const st=await f.lstat(dir)
   if(st.isSymbolicLink()||!st.isDirectory())throw Error('工程版本目录不可用，请另存为副本')
 }
}
// A short-lived OS-owned name. It is released by Windows on process exit, including crashes.
export async function exclusive<T>(file:string,fn:()=>Promise<T>):Promise<T>{
 const address='\\\\.\\pipe\\zx-commit-'+shortHash((await f.realpath(file).catch(()=>file)).toLowerCase())
 const gate=net.createServer(s=>s.destroy())
 await new Promise<void>((ok,fail)=>{
   gate.on('error',err=>{log('写入保护',err);fail(Error(diskConflict))})
   gate.listen({path:address,exclusive:true},()=>ok())
 })
 try{return await fn()}
 finally{await new Promise<void>(resolve=>gate.close(()=>resolve()))}
}
