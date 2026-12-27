import path from 'node:path'
import {Worker} from 'node:worker_threads'
import {assert,type Clip} from '../core/model'
import {type Character,type Glyph,letterId} from '../core/stage-text'
import type {LetterTrack} from './ink-worker'
import {processTask} from './tracking'
import {abortError,pipeInput,log,Serial} from './system'

const all=new Map<string,Glyph>(),tasks=new Serial()
let used=0
const size=(g:Glyph)=>g.d.length*2+(g.raster?.byteLength||0)+240
export function requestGlyphs(chars:Character[]){
 assert(Array.isArray(chars)&&chars.length>0&&chars.length<=512,'排版请求无效')
 const list=chars.map(x=>{
   assert(x&&typeof x.font==='string'&&x.font.length<=90&&/^[\w\u3400-\u9fff .()-]+$/.test(x.font)&&typeof x.text==='string'&&x.text.length>0&&x.text.length<=6000&&typeof x.bold==='boolean'&&typeof x.italic==='boolean','字形参数无效')
   return {font:x.font,bold:x.bold,italic:x.italic,text:x.text}
 })
 assert(list.reduce((n,a)=>n+a.text.length,0)<=12000,'单次排版内容过长')
 const keys=list.map(letterId)
 return tasks.do(async()=>{
    const missing=new Map<string,Character>()
    keys.forEach((key,i)=>{if(!all.has(key))missing.set(key,list[i])})
    const fresh=new Map<string,Glyph>()
    if(missing.size){
       const rows=await processTask<Glyph[]>({mode:'font',cells:[...missing.values()]})
       const ids=[...missing.keys()]
       for(const [i,x] of rows.entries()){
         const key=ids[i]
         fresh.set(key,x);all.set(key,x);used+=size(x)
       }
    }
    const result=keys.map(k=>fresh.get(k)||all.get(k)!)
    while(used>20*1024**2&&all.size){
       const [key,val]=all.entries().next().value!
       used-=size(val);all.delete(key)
    }
    return result
 })
}
/** Shared single frame plus backpressure. FFmpeg cannot read from a frame
 * while it is being painted. Cancellation also ends the raster worker. */
export function letterInput(source:LetterTrack,fps:string){
 const {w,h,first,stop}=source
 assert(w*h<=41943040&&stop>first,'文字画布尺寸或帧数不正确')
 const input=pipeInput((dest,signal)=>new Promise<void>((ok,fail)=>{
   if(signal.aborted)return fail(abortError())
   const shared=new SharedArrayBuffer(w*h*4)
   const worker=new Worker(path.join(__dirname,'worker.js'),{workerData:{mode:'letter-track',...source,shared}})
   const bytes=Buffer.from(shared)
   let next=first,ended=false
   const finish=(e?:Error)=>{
      if(ended)return
      ended=true;signal.removeEventListener('abort',abort)
      void worker.terminate().catch(log)
      if(e)fail(e);else ok()
   }
   const abort=()=>finish(abortError())
   signal.addEventListener('abort',abort,{once:true})
   worker.once('error',finish)
   worker.once('exit',code=>{if(!ended&&next<stop)finish(Error('文字计算线程提前结束 '+code))})
   worker.on('message',v=>{
      if(ended)return
      if(v.error||v.frame!==next)return finish(Error(v.error||'文字帧未按顺序送出'))
      next++
      dest.write(bytes,(e?:Error|null)=>{
         if(e)return finish(e)
         if(next===stop)return finish()
         if(!ended)worker.postMessage(next)
      })
   })
 }))
 return ['-f','rawvideo','-threads','1','-pix_fmt','rgba','-s',w+'x'+h,'-framerate',fps,'-i',input]
}
