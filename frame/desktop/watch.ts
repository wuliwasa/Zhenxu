
import {promises as f} from 'node:fs'
import {type Asset,assert} from '../core/model'
import {diskId} from './guard'
import {probe,proxy,mediaFile,extractJPEG} from './media'
import {abortError} from './system'
import {monitorURL} from './monitor-png'

/** Only a previously registered output can be opened by the IPC handler. */
export class DeliveryMonitor{
 private current?:{file:string;key:string;loader:AbortController;snap?:AbortController;asset?:Asset;mark?:string}
 stop(key?:string){
   if(!this.current||key&&this.current.key!==key)return
   this.current.loader.abort();this.current.snap?.abort();this.current=undefined
 }
 async open(file:string,key:string,force?:boolean){
    assert(/^[A-Za-z0-9-]{1,60}$/.test(key),'未指定监看会话')
    this.stop()
    const loader=new AbortController(),signal=loader.signal
    const item:NonNullable<DeliveryMonitor['current']>=this.current={key,file,loader}
    const mark=await diskId(file),a=await probe(file,signal)
    const compatible=a.kind==='audio'||['h264','vp9','vp8','av1'].includes(a.codec)&&(!a.audio||['aac','opus','vorbis','mp3'].includes(a.acodec))
    const alt=(force||!compatible)&&a.kind==='video'
    if(signal.aborted)throw abortError()
    item.asset=a;item.mark=mark
    if(alt){
       const dst=mediaFile(a,'proxy')
       let ok=false
       try{
         const stat=await f.lstat(dst)
         if(stat.isFile()&&stat.size>0){
           const info=await probe(dst,signal)
           ok=info.kind==='video'&&Math.abs(info.duration-a.duration)<.12&&info.audio===a.audio
         }
       }catch{}
       if(!ok&&!signal.aborted)await proxy(a,()=>{},signal)
    }
    if(signal.aborted)throw abortError()
    assert(await diskId(file)===mark,'正在监看的成片已被改变。请重新打开。')
    return {path:alt?mediaFile(a,'proxy'):file,proxy:alt,alpha:!!a.alpha,codec:a.codec}
 }
 async pixel(key:string,frame:number){
   const item=this.current
   assert(item&&item.key===key&&item.asset?.kind==='video','请先打开成片')
   const a=item.asset
   assert(a.fps>0&&Number.isInteger(frame)&&frame>=0&&frame<Math.ceil(a.fps*a.duration),'超出实际成片范围')
   item.snap?.abort()
   const signal=(item.snap=new AbortController()).signal
   assert(await diskId(a.path)===item.mark,'成片内容发生变化，请重新打开。')
   const b=await extractJPEG(a,frame/a.fps,Math.min(4096,a.w),Math.min(4096,a.h),signal,a.path,true)
   if(signal.aborted||item!==this.current)throw abortError()
   return monitorURL(b)
 }
}
