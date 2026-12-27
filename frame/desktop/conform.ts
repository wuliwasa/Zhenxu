
import path from 'node:path'
import {Worker} from 'node:worker_threads'
import {type Project,type Sequence,active,mediaBy,assert,lengthOf,end,tc} from '../core/model'
import {type Comparison,type ScanResult,type CompareSpec,checkBounds,reviewSize,validRequest,referenceSequence} from '../core/conform'
import {type Analyze} from './difference'
import {type Projects,checkAssets} from './projects'
import {ff,abortError,makeTemp,discardTemp} from './system'
import {type Job} from './jobs'
import {chunks,graph} from './graph'
import {bakeSequence} from '../core/rig'

type Span={p:Project;s:Sequence;shift:number}
async function confirmAssets(ref:Span,lo:number,hi:number){
 const {s,shift,p}=ref
 const visible=new Set(s.tracks.flatMap(t=>t.type!=='video'?[]:t.clips.filter(c=>!c.hidden&&c.start<hi+shift&&end(c)>lo+shift).map(c=>c.asset)))
 const used=p.media.filter(a=>visible.has(a.id)).map(a=>({...a}))
 await checkAssets(used)
 const missing=used.find(a=>a.offline||a.changed)
 assert(!missing,'验版所需的素材离线或发生变化 · '+missing?.name)
}
function reference(p:Project,spec:CompareSpec,before?:Project):Span{
 const s=active(p)
 if(spec.asset){
   const a=mediaBy(p,spec.asset)!
   const source=referenceSequence(s,a)
   return {p,s:source,shift:spec.shift}
 }
 assert(before&&before.id===p.id&&before.revision===spec.baseline,'历史版本已不可用，请重新选择')
 const prior=before.sequences.find(v=>v.id===s.id)||active(before)
 assert(Math.abs(prior.fps-s.fps)<1e-6,'历史时间线帧率不同。请导出参考视频后作为基准，按本版时间取帧。')
 assert(Math.abs(prior.w/prior.h-s.w/s.h)<.001,'历史版本画幅不同。请先选择同画幅的版本。')
 return {p:before,s:prior,shift:spec.shift}
}
/** A pair of frames is released only after the worker has read both planes.
 * Each FFmpeg stdout is back-pressured; cancellation also releases a waiting peer. */
class Gate{
 private waiting=false
 private done?:(result:unknown)=>void
 private fail?:(e:Error)=>void
 private error?:Error
 private peer?:(e?:Error)=>void
 private index=-1
 private threads:Worker
 buffers:Buffer[]
 constructor(readonly a:Analyze,readonly signal:AbortSignal){
   const size=a.w*a.h*(a.spec.deep?6:3)
   const buffers=[new SharedArrayBuffer(size),new SharedArrayBuffer(size)]
   this.buffers=buffers.map(b=>Buffer.from(b))
   this.threads=new Worker(path.join(__dirname,'conform-worker.js'),{workerData:{...a,buffers}})
   this.threads.on('message',v=>{const f=this.done;this.done=undefined;this.fail=undefined;f?.(v)})
   this.threads.on('error',e=>this.cancel(e))
   this.threads.on('exit',()=>{if(this.waiting||this.fail||this.peer)this.cancel(Error('验版工作线程意外结束'))})
   signal.addEventListener('abort',this.onAbort,{once:true})
 }
 onAbort=()=>this.cancel(abortError())
 cancel(e:Error){
   if(this.error)return
   this.error=e
   this.fail?.(e);this.peer?.(e);this.fail=undefined;this.peer=undefined
 }
 private submit(frame:number){
   if(this.error)throw this.error
   if(this.signal.aborted)throw abortError()
   return new Promise<unknown>((resolve,reject)=>{
     this.done=resolve;this.fail=reject;this.threads.postMessage(frame)
   })
 }
 async pair(frame:number){
   if(this.error)throw this.error
   if(this.signal.aborted)throw abortError()
   if(!this.peer){
     this.index=frame
     return new Promise<void>((resolve,reject)=>{this.peer=e=>e?reject(e):resolve()})
   }
   assert(frame===this.index,'检测到两路取帧步长不一致')
   this.waiting=true
   const n=await this.submit(frame)
   assert(n===frame,'验版帧回应异常')
   this.waiting=false
   const ack=this.peer;this.peer=undefined
   ack()
 }
 async finish(){return await this.submit(-1) as ScanResult}
 async close(){
   this.signal.removeEventListener('abort',this.onAbort)
   this.cancel(abortError());await this.threads.terminate().catch(()=>{})
 }
}
async function readFrames(ref:Span,gate:Gate,index:number,signal:AbortSignal,job:Job,progress?:(q:number,text:string)=>void){
 const {w,h,spec,start,stop}=gate.a
 const {s,p,shift}=ref
 const bytes=gate.buffers[index],deep=spec.deep
 const segments=chunks(s,start+shift,stop+shift,16,deep)
 let cursor=start
 for(const [from,to] of segments){
   if(signal.aborted)throw abortError()
   const dir=await makeTemp()
   try{
      const input=await graph({p,seq:bakeSequence(p,s,from,to),w,h,subs:spec.subs,video:true,audio:false,deep,fullChroma:true},from,to,dir,'verify')
      let pos=0
      await ff([...input,'-pix_fmt',deep?'yuv444p10le':'yuv444p','-fps_mode','passthrough','-an','-threads','2','-frames:v',String(to-from),'-f','rawvideo','pipe:1'],{
        signal,cwd:dir,nice:true,consume:async part=>{
         let i=0
         while(i<part.length){
           if(signal.aborted)throw abortError()
           const copy=Math.min(bytes.length-pos,part.length-i)
           part.copy(bytes,pos,i,i+copy);pos+=copy;i+=copy
           if(pos===bytes.length){
             assert(cursor<to-shift,'验版输出帧数超出区间')
             await gate.pair(cursor)
             cursor++;pos=0
             if(index===0){
               const text='逐帧验版 · '+(cursor-start)+' / '+(stop-start)+' · '+tc(cursor-1,s.fps)
               const q=(cursor-start)/(stop-start)
               if(progress)progress(q,text);else job.update(q*.98,text)
             }
           }
         }
        }
      })
      assert(pos===0&&cursor===to-shift,'基准或时间线无法提供要求的全部帧，请检查缺帧和素材时长')
   }finally{await discardTemp(dir)}
 }
 assert(cursor===stop,'逐帧验版未到指定终点')
}
export async function compareFrames(p:Project,spec:CompareSpec,job:Job,before?:Project,progress?:(q:number,text:string)=>void):Promise<Comparison>{
 validRequest(p,spec);job.check()
 const now=performance.now(),s=active(p),ref=reference(p,spec,before)
 const start=Math.max(spec.at,-spec.shift),stop=Math.min(spec.stop,lengthOf(ref.s)-spec.shift)
 assert(stop>start,'两个版本在指定的时间范围内没有共同帧')
 const {w,h}=reviewSize(s,spec.short)
 assert(checkBounds(w,h,spec.area,spec.scope).total>=spec.minimum,'所检区域的有效像素数量不足。请减小最少像素数。')
 const live={s,p,shift:0}
 await Promise.all([confirmAssets(live,start,stop),confirmAssets(ref,start,stop)])
 job.check()
 const cancel=new AbortController(),abort=()=>cancel.abort()
 job.signal.addEventListener('abort',abort,{once:true})
 const gate=new Gate({w,h,start,stop,spec},cancel.signal)
 try{
   let reason:unknown
   const work=[live,ref].map((item,k)=>readFrames(item,gate,k,cancel.signal,job,progress).catch(e=>{
     if(!reason)reason=e
     gate.cancel(e);abort()
   }))
   await Promise.all(work)
   if(reason)throw reason
   const result=await gate.finish()
   await Promise.all([confirmAssets(live,start,stop),confirmAssets(ref,start,stop)])
   job.check()
   const referenceName=spec.asset?ref.s.name:'v'+spec.baseline+' · '+ref.s.name
   return {...result,spec,w,h,cw:s.w,ch:s.h,start,stop,reference:referenceName,fps:s.fps,elapsed:performance.now()-now}
 }finally{job.signal.removeEventListener('abort',abort);await gate.close()}
}
export async function conform(repo:Projects,spec:CompareSpec,job:Job){
 const p=repo.require()
 validRequest(p,spec)
 const before=spec.asset?undefined:await repo.version(spec.baseline!)
 const result=await compareFrames(p,spec,job,before)
 assert(p.id===repo.p?.id&&p.revision===repo.p?.revision,'检查期间工程已变化。请对新版本重新验版。')
 job.say('检查 '+result.checked+' 帧 · '+result.flagged+' 帧超出容差 · '+result.runs+' 处差异')
 return {...result,message:job.state.detail}
}
