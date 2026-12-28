import path from 'node:path'
import {lstatSync} from 'node:fs'
import {assert,clamp,type Task,type Report} from '../core/model'
import {ff} from './system'
import {inputArgs,probe} from './media'

function signature(file:string){
 const st=lstatSync(file,{bigint:true})
 assert(st.isFile()&&!st.isSymbolicLink()&&st.size>0n,'成片已移除或变更')
 return [st.dev,st.ino,st.size,st.birthtimeNs,st.mtimeNs,st.ctimeNs].join('/')
}
function results(t:Task):Report[]{return t.result?.reports??(t.result?.report?[t.result.report]:[])}
const safe=(v:string)=>v.replace(/[A-Za-z]:[\\/][^\r\n]*/g,'[本地文件]').slice(0,640)
export function rememberDelivery(t:Task){
 const files=new Set([t.result?.file,...(t.result?.files||[])])
 return results(t).map(r=>{
   const file=r.output
   if(!file||!files.has(file)||!['.mp4','.mov','.webm'].includes(path.extname(file).toLowerCase()))return
   try{
     const id=signature(file),snapshot=r.delivery?.snapshot
     if(snapshot&&snapshot===t.result?.snapshot&&r.delivery?.snapshotSha&&/\.zxproj$/i.test(snapshot)){
       try{return {file,id,snapshot,projectId:signature(snapshot)}}catch{/* The movie can still be reviewed. */}
     }
     return {file,id}
   }catch{return}
 })
}
export type Delivery=ReturnType<typeof rememberDelivery>
export function describe(t:Task,record:Delivery|undefined,words:boolean){
 return results(t).map((r,i)=>({index:i,sequence:r.sequence,revision:r.revision,title:words?safe(r.title):undefined,rendered:!!record?.[i],editable:!!r.delivery?.snapshotSha,
   frames:r.frames,duration:r.duration,...(r.moviePlan?{movie:r.moviePlan.movie,width:r.delivery?.width,height:r.delivery?.height,extras:r.attachments?.map(a=>a.role)}:{}),issues:r.issues.filter(q=>q.kind!=='info').length,blocked:r.issues.filter(q=>q.kind==='block').length}))
}
export function receipt(t:Task,record:Delivery|undefined,words:boolean,index=0,offset=0){
 const r=results(t)[index]
 assert(Number.isSafeInteger(index)&&r,'找不到对应的审片记录')
 const from=clamp(Number.isSafeInteger(offset)?offset:0,0,r.issues.length)
 return {...describe(t,record,words)[index],criteria:r.delivery?.checks.map(x=>({name:safe(x.name),actual:safe(x.actual),status:x.status,f:x.f})),checks:words?r.checks.map(safe):undefined,notes:words?r.notes?.slice(0,64).map(safe):undefined,
    issues:r.issues.slice(from,from+100).map(x=>({kind:x.kind,f:x.f,end:x.end,name:x.name,detail:words?safe(x.detail):undefined,clip:x.clip})),
    next:from+100<r.issues.length?from+100:null}
}
export function verifiedFilm(record:Delivery|undefined){
 const item=record?.[0]
 assert(item&&signature(item.file)===item.id,'导出的成片已移动或变化，请重新导出')
 let intact=false
 try{intact=!!item.snapshot&&signature(item.snapshot)===item.projectId}catch{}
 assert(intact,'可编辑工程副本已移动或变化，请重新导出')
 return item.file
}
/** Reopen only the local movie registered at job completion. A path is never accepted from the client. */
export async function sampleDelivery(record:Delivery|undefined,index:number,frame:number,signal:AbortSignal){
 const item=record?.[index]
 assert(Number.isSafeInteger(index)&&item&&signature(item.file)===item.id,'找不到已核对的原成片，文件可能已变化')
 const a=await probe(item.file)
 assert(a.kind==='video'&&a.fps>0&&Number.isSafeInteger(frame)&&frame>=0&&frame<Math.round(a.fps*a.duration),'请指定成片内的整数帧号')
 const seek=Math.max(0,(frame-.2)/a.fps)
 const {stdout}=await ff(['-ss',seek.toFixed(9),...inputArgs(item.file,a),'-map','0:V:0','-frames:v','1','-an','-vf',"scale=w='min(1080,iw)':h='min(720,ih)':force_original_aspect_ratio=decrease:flags=bicubic",'-q:v','2','-threads','1','-vcodec','mjpeg','-f','image2pipe','pipe:1'],{signal,nice:true,max:8*1024*1024,timeout:25000})
 assert(stdout.length&&signature(item.file)===item.id,'未能取得成片中的该帧或文件已发生变更')
 return {mimeType:'image/jpeg',data:stdout.toString('base64')}
}
