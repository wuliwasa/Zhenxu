import type {EncodedPacketSink,InputVideoTrack} from 'mediabunny'
import {nonReference,prefixSize} from '../core/seek-avc'
import type {Surface} from './stream-worker'
export type AvcReader={track:InputVideoTrack;packets:EncodedPacketSink}

/** Read a single AVC picture in decode order. Avoid both decoder lookahead
 * and work on simple disposable slices. Any unexpected structure or decoder
 * rejection falls back to the normal sample iterator. Always keep the target. */
export async function readAvc({track,packets}:AvcReader,start:number,soft:boolean,signal:AbortSignal):Promise<Surface|undefined>{
 const verify={verifyKeyPackets:true}
 const [config,target,begin]=await Promise.all([track.getDecoderConfig(),packets.getPacket(start,verify),packets.getKeyPacket(start,verify)])
 const bytes=config?.description
 if(!config||!/^avc1\./i.test(config.codec)||!bytes||!target||!begin||begin.timestamp>target.timestamp||target.timestamp>start||target.sequenceNumber<begin.sequenceNumber||target.sequenceNumber-begin.sequenceNumber>320||begin.type!=='key')return
 const size=prefixSize(ArrayBuffer.isView(bytes)?new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength):new Uint8Array(bytes))
 if(!size||signal.aborted)return
 let failure=false,found:VideoFrame|undefined
 const take=()=>{const v=found;found=undefined;return v}
 const decoder=new VideoDecoder({
   output:frame=>{
      if(signal.aborted||frame.timestamp!==target.microsecondTimestamp){frame.close();return}
      if(found){failure=true;frame.close();return}
      found=frame
   },error:()=>{failure=true}
 })
 const close=()=>{if(decoder.state!=='closed')decoder.close()}
 signal.addEventListener('abort',close,{once:true})
 try{
    decoder.configure(soft?{...config,hardwareAcceleration:'prefer-software'}:config)
    let count=0
    if(begin.sequenceNumber<target.sequenceNumber){
       for await(const p of packets.packets(begin,target,verify)){
         if(signal.aborted||failure||++count>320||p.timestamp===target.timestamp||p.sequenceNumber>=target.sequenceNumber)return
         if(p.type==='delta'&&nonReference(p.data,size))continue
         decoder.decode(p.toEncodedVideoChunk())
         if(decoder.decodeQueueSize>=16){
           await new Promise<void>(ok=>{
             const unblock=()=>{
               decoder.removeEventListener('dequeue',check)
               signal.removeEventListener('abort',unblock)
               clearTimeout(timer);ok()
             }
             const check=()=>{if(decoder.decodeQueueSize<=7)unblock()}
             const timer=self.setTimeout(unblock,250)
             decoder.addEventListener('dequeue',check);signal.addEventListener('abort',unblock,{once:true})
             check()
           })
         }
       }
    }
    if(signal.aborted||failure)return
    decoder.decode(target.toEncodedVideoChunk())
    await decoder.flush()
    if(failure||!found||signal.aborted)return
    return {frame:take()!,t:target.timestamp}
 }finally{
    close();take()?.close()
    signal.removeEventListener('abort',close)
 }
}
