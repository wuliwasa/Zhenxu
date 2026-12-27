/**
 * Timeline owned video clock. Demux from the allowlisted local protocol, then
 * consume presentation timestamps (including reordered frames) from WebCodecs.
 * Slots share the file index; independent cursors can show the same source in
 * several layers or on both sides of a cut. Every queued GPU surface is owned.
 */
import type {VideoSampleSink} from 'mediabunny'
import {DecoderPool} from '../core/decoder-pool'
import {acquire,release} from './packet-source'
import {RemoteReader,workerReady} from './stream-client'
const pool=new DecoderPool(navigator.hardwareConcurrency||1)
const unsupported=new Set<string>()
const empty=()=>{}
function local(sink:VideoSampleSink,start:number){
 const stream=sink.samples(start)
 return {
    async next():Promise<IteratorResult<Frame,void>>{
       const {value,done}=await stream.next()
       if(done)return {done,value:undefined}
       try{return {done:false,value:{t:value.timestamp,frame:value.toVideoFrame()}}}finally{value.close()}
    },
    async return(){await stream.return()}
 }
}
type Frame={t:number,frame:VideoFrame}
const epsilon=.000003
export class ExactVideo{
 private static live=0
 private entry?:ReturnType<typeof acquire>
 private remote=false
 private previewCPU=false
 private lease?:ReturnType<DecoderPool['request']>
 private queue:Frame[]=[]
 private iter?:ReturnType<typeof local>|RemoteReader
 private defer=0
 private version=0
 private loading=false
 private end=false
 private start=0
 private wanted=0
 private hit=false
 private stopped=false
 private limit:number
 static supports(file:string){return !!window.VideoDecoder&&!unsupported.has(file)}
 constructor(private file:string,at:number,high:boolean,private refresh:()=>void,private fallback:()=>void,private extra=0,source?:{w:number;h:number;fps:number;codec:string},private proxy=false,private single=false){
   ExactVideo.live++
   if(source&&high)this.lease=pool.request(source.w,source.h,source.fps,source.codec,single)
   this.remote=!!this.lease&&workerReady()
   if(!this.remote){this.single=false;this.entry=acquire(file)}
   this.limit=high?3:6
   this.start=this.wanted=at+epsilon+this.extra
   this.pump()
 }
 private clear(){
   window.clearTimeout(this.defer);this.defer=0
   this.version++
   this.loading=false
   void this.iter?.return().catch(empty)
   this.iter=undefined
   for(const x of this.queue)x.frame.close()
   this.queue=[]
   this.end=false;this.hit=false
 }
 close(){
   if(this.stopped)return
   this.stopped=true;ExactVideo.live--
   this.clear()
   this.lease?.release();this.lease=undefined
   if(this.entry)release(this.file,this.entry)
 }
 private discard(){
   const q=this.queue
   while(q.length>1&&q[1].t<=this.wanted)q.shift()!.frame.close()
 }
 private async pump(){
   if(this.defer||this.loading||this.end||this.stopped||this.queue.length>=this.limit)return
   const version=this.version
   this.loading=true
   try{
     if(!this.iter){
       if(this.remote)this.iter=new RemoteReader(this.file,this.start,!!this.lease?.soft,this.single)
       else{
          const sinkFor=await (this.entry??=acquire(this.file)).ready
          // Keep small H.264 proxies responsive while the GPU is busy seeking
          // the originals of a multi-camera view. Only on high-core-count CPUs.
          this.previewCPU=this.proxy&&ExactVideo.live>=8&&navigator.hardwareConcurrency>=20
          const sink=sinkFor(this.previewCPU||!!this.lease?.soft)
          if(this.version!==version)return
          this.iter=local(sink,this.start)
       }
     }
     const it=this.iter
     while(version===this.version&&this.queue.length<this.limit){
       const {value,done}=await it.next()
       if(version!==this.version){if(!done)value.frame.close();return}
       if(done){this.end=true;this.iter=undefined;break}
       this.queue.push(value)
       this.discard()
       if(!this.hit&&this.queue.length>=2){
         this.hit=true;this.refresh()
       }
     }
     if(!this.queue.length)throw Error('素材没有可显示帧')
     if(!this.hit){this.hit=true;this.refresh()}
   }catch(e){
     if(version===this.version){
       if(this.remote){
         this.remote=false;this.single=false
         this.clear();this.start=this.wanted
         console.info('切换本机解码',String(e))
         void this.pump()
         return
       }
       if(this.previewCPU){
         this.proxy=this.previewCPU=false
         this.clear();this.start=this.wanted
         void this.pump()
         return
       }
       if(this.lease?.soft&&this.entry?.input){
         this.lease.release();this.lease=undefined
         this.clear();this.start=this.wanted
         void this.pump()
         return
       }
       if(!this.entry?.input||!(e instanceof DOMException)){
         if(unsupported.size>500)unsupported.clear()
         unsupported.add(this.file)
       }
       this.close()
       this.fallback()
     }
   }finally{if(version===this.version)this.loading=false}
 }
 delayed=false
 private latestRestart=-1
 private lastSingleSeek=-Infinity
 peek(seconds:number){
   const t=seconds+epsilon+this.extra
   const a=this.queue.findLast(q=>q.t<=t)
   if(!a||a.t+(a.frame.duration||40000)/1e6<=t-.000003)return
   return a.frame
 }
 at(seconds:number,advancing=false,settleMs=0){
   this.delayed=false
   if(this.stopped)return
   const t=seconds+epsilon+this.extra
   const first=this.queue[0],last=this.queue.at(-1)
   const sequential=advancing&&t>=this.wanted-epsilon&&t-this.wanted<.65
   if(this.single?Math.abs(this.start-t)>epsilon:t<Math.min(this.start,first?.t??Infinity)-epsilon||first&&t<first.t-epsilon&&t<this.wanted-epsilon||!sequential&&!this.end&&t>(last?.t??this.start)+.47){
     this.clear();this.start=t;this.latestRestart=-1
     // A high-resolution single reader also has a ready proxy. Start the first
     // seek immediately, coalescing only a burst of consecutive requests.
     const now=performance.now()
     const burst=this.single&&now-this.lastSingleSeek<105
     if(this.single)this.lastSingleSeek=now
     if(settleMs>0&&(ExactVideo.live>=5||burst)){
       // Back-to-back scrub events should not queue a new 4K GOP per mouse move.
       // Let the existing proxy answer while the final seek settles.
       this.defer=window.setTimeout(()=>{this.defer=0;void this.pump()},this.single?74:settleMs)
     }
   }else if(sequential&&last&&!this.end&&t-last.t>.39&&t-this.latestRestart>1.2){
     // Bound cumulative drift during a sustained decode overload. Hold a
     // single surface through the restart, then discard it on catch-up.
     const held={t:last.t,frame:last.frame.clone()}
     this.clear();this.start=t;this.latestRestart=t
     this.queue=[held]
   }
   if(this.defer&&advancing){window.clearTimeout(this.defer);this.defer=0}
   if(this.defer)this.start=t
   this.wanted=t
   this.discard()
   const a=this.queue[0]
   const ready=a&&(this.queue.length>1||this.end||a.t+(a.frame.duration||0)/1e6>t)
   // During uninterrupted forward playback hold the last decoded sample
   // instead of clearing the layer or repeatedly seeking inside long GOPs.
   // Any stop or scrub goes back to exact presentation timestamps.
   this.delayed=!!(a&&sequential&&!ready&&a.t<=t)
   this.hit=!!ready||this.delayed
   if(a&&!this.single)this.start=Math.max(this.start,Math.min(a.t,t))
   this.pump()
   return ready||this.delayed?a.frame:undefined
 }
}
