import {promises as fs} from 'node:fs'
import path from 'node:path'
import {type Asset,assert} from '../core/model'
import {timeIndex,type Table} from '../core/pts'
import {atomic,mediaDir,run,localPath,cfg,log} from './system'
const max=2500000
const table=new Map<string,Promise<Table|undefined>>()
let slots=Promise.resolve()
// A stale cache never gets treated as an authoritative frame count.
function valid(pts:Table,duration:number){
 if(!pts.length||pts.length>max||pts[0]<0||!(pts.at(-1)!<duration+.0001))return false
 for(let i=0;i<pts.length;i++)if(!Number.isFinite(pts[i])||i&&pts[i]<=pts[i-1])return false
 return true
}
async function build(a:Asset){
 const file=path.join(mediaDir(a.hash),'display-pts-v1.f64')
 try{
   const st=await fs.stat(file)
   if(st.size<=max*8&&st.size%8===0){
     const data=await fs.readFile(file),times=new Float64Array(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength))
     if(valid(times,a.duration))return times
   }
 }catch{}
 if(a.fps*a.duration>max)return
 const stamps:number[]=[]
 let start=0,count=0,missing=0
 await run(cfg.probe,['-v','error','-protocol_whitelist','file,pipe','-select_streams','V:0','-show_entries','packet=pts_time:format=start_time:stream=nb_frames','-of','compact=p=1:nk=1',localPath(a.path)],{
   nice:true,timeout:150000,line:v=>{
     const [kind,raw]=v.split('|',2)
     if(kind==='packet'){
       assert(stamps.length<max,'原片时间表超出单次索引上限。')
       if(!raw||!Number.isFinite(+raw))missing++
       else stamps.push(+raw)
     }else if(kind==='format')start=Number(raw)||0
     else if(kind==='stream')count=Number(raw)||0
   }
 })
 if(missing||!stamps.length||count&&count!==stamps.length)return
 const pts=Float64Array.from(stamps).sort()
 for(let i=0;i<pts.length;i++)pts[i]=Math.max(0,pts[i]-start)
 if(!valid(pts,a.duration))return
 await atomic(file,Buffer.from(pts.buffer)).catch(e=>log('原片帧序缓存',e))
 return pts
}
export function timestamps(a:Asset){
 if(a.kind!=='video'||!a.vfr||a.offline||a.changed||!a.duration)return
 const id=a.hash+'-'+a.stamp+'-'+a.size
 const old=table.get(id)
 if(old){table.delete(id);table.set(id,old);return old}
 const task=slots.then(()=>build(a)).catch(e=>{log('时间戳',e);return undefined})
 slots=task.then(()=>{})
 table.set(id,task)
 if(table.size>3)table.delete(table.keys().next().value!)
 return task
}
export async function address(a:Asset|undefined,time:number){
 const pts=a&&await timestamps(a)
 const rate=a?.fps||0
 return {sourceFrame:timeIndex(pts,rate,time),pts:!!pts}
}
