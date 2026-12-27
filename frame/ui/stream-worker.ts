/** Keep packet I/O and the decoder queue moving during display readbacks.
 * Credit crosses the port only when the receiver takes ownership of a frame. */
import {readAvc} from './seek-avc'
import {acquire,release} from './packet-source'
export type Demand={file:string;start:number;soft:boolean;single:boolean;port:MessagePort}
export type Surface={frame:VideoFrame;t:number}
export type Delivery=Surface|{end:true}|{error:string}
async function run({file,start,soft,single,port}:Demand){
 let tokens=3,stop=false,releaseWait=()=>{},cancelRead=()=>{}
 const source=acquire(file)
 port.onmessage=({data})=>{
   if(data===1)tokens=Math.min(3,tokens+1)
   else {stop=true;cancelRead()}
   releaseWait()
 }
 try{
   const sink=(await source.ready)(soft)
   if(stop)return
   if(single){
     // A still image does not need a moving decoder's reorder/lookahead queue.
     // Limit demux and decoding to packets needed by this presentation timestamp.
     if(source.avc){
        const controller=new AbortController()
        cancelRead=()=>controller.abort()
        const pic=await readAvc(source.avc,start,soft,controller.signal).catch(()=>undefined)
        if(pic){
           try{if(!stop){port.postMessage(pic,[pic.frame]);port.postMessage({end:true} satisfies Delivery)}}
           finally{pic.frame.close()}
           return
        }
        if(stop)return
     }
     const points=sink.samplesAtTimestamps([start])
     cancelRead=()=>{void points.return().catch(()=>{})}
     try{
       const {value}=await points.next()
       if(!value){if(!stop)throw Error('原片时间戳无匹配帧');return}
       try{
          if(!stop){
             const frame=value.toVideoFrame()
             try{port.postMessage({frame,t:value.timestamp} satisfies Delivery,[frame])}
             finally{frame.close()}
             port.postMessage({end:true} satisfies Delivery)
          }
       }finally{value.close()}
     }finally{cancelRead()}
     return
   }
   const samples=sink.samples(start)
   cancelRead=()=>{void samples.return().catch(()=>{})}
   for await(const sample of samples){
     try{
       if(!tokens&&!stop)await new Promise<void>(resolve=>{releaseWait=resolve})
       if(stop)return
       tokens--
       const frame=sample.toVideoFrame()
       try{port.postMessage({frame,t:sample.timestamp} satisfies Delivery,[frame])}
       finally{frame.close()}
     }finally{sample.close()}
   }
   if(!stop)port.postMessage({end:true} satisfies Delivery)
 }catch(e){
   if(!stop)port.postMessage({error:String(e)} satisfies Delivery)
 }finally{port.close();release(file,source)}
}
self.onmessage=(e:MessageEvent<Demand>)=>{void run(e.data)}
