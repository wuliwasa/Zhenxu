import os from 'node:os'
import {spawn} from 'node:child_process'
import {pipeline} from 'node:stream/promises'
import {children,lines,abortError} from './system'
type Process={bin:string;args:string[];name:string}
/** Chain only explicitly configured tools. A blocked writer pauses its upstream decoder. */
export async function framePipe<T>(dir:string,commands:Process[],index:number,signal:AbortSignal,progress:(q:T)=>void,timeout=180000){
 if(signal.aborted)throw abortError()
 const chain=commands.map(({bin,args})=>spawn(bin,args,{cwd:dir,shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']}))
 let cause:Error|undefined
 const stop=()=>{for(const x of chain)if(!x.killed&&x.exitCode==null)try{x.kill()}catch{}}
 const fail=(err:Error)=>{if(!cause)cause=err;stop()}
 const timer=setTimeout(()=>fail(Error('等待'+commands[index].name+'超时，请缩小范围后重试。')),timeout)
 const ends=chain.map((p,i)=>new Promise<void>((resolve)=>{
   children.add(p)
   if(p.pid)try{os.setPriority(p.pid,os.constants.priority.PRIORITY_BELOW_NORMAL)}catch{}
   let error=''
   const receive=lines(line=>{
      if(i===index&&line.startsWith('{')){
        let v:T|undefined
        try{v=JSON.parse(line) as T}catch{}
        if(v){
          timer.refresh()
          try{progress(v)}catch(e){fail(e as Error)}
          return
        }
      }
      error=(error+'\n'+line).slice(-1100)
   })
   p.stderr.on('data',receive)
   p.on('error',fail)
   p.on('close',code=>{
      receive();children.delete(p)
      if(code!==0&&!p.killed)fail(Error(commands[i].name+'未完成 '+error.trim()))
      resolve()
   })
 }))
 chain[0].stdin.on('error',()=>{});chain[0].stdin.end()
 chain.at(-1)!.stdout.resume()
 signal.addEventListener('abort',stop,{once:true})
 try{
   const streams=chain.slice(1).map((p,i)=>pipeline(chain[i].stdout,p.stdin))
   const results=await Promise.allSettled([...ends,...streams])
   if(signal.aborted)throw abortError()
   if(cause)throw cause
   const err=results.find(x=>x.status==='rejected')
   if(err&&err.status==='rejected')throw err.reason
 }finally{
   clearTimeout(timer);stop();signal.removeEventListener('abort',stop)
 }
}
