/** Shared MP4 / MOV / WebM demuxing on the main thread or an isolated decoder worker. */
import type {AvcReader} from './seek-avc'
import type {Input,VideoSampleSink} from 'mediabunny'
const library='./mediabunny.min.mjs'
let load:Promise<typeof import('mediabunny')>|undefined
type Container={refs:number;input?:Input;avc?:AvcReader;ready:Promise<(software:boolean)=>VideoSampleSink>;abort:AbortController;retire?:number}
const containers=new Map<string,Container>()
const empty=()=>{}
async function create(file:string,entry:Container){
 const {Input,CustomSource,MP4,QTFF,WEBM,MATROSKA,VideoSampleSink,EncodedPacketSink}=await(load??=import(library) as Promise<typeof import("mediabunny")>)
 const signal=entry.abort.signal
 signal.throwIfAborted()
 const source=new CustomSource({
   getSize:async()=>{
     const response=await fetch(file,{method:'HEAD',signal})
     const size=Number(response.headers.get('content-length'))
     if(!response.ok||!Number.isSafeInteger(size)||size<1)throw Error('无法读取媒体大小')
     return size
   },
   read:async(start,end)=>{
     const response=await fetch(file,{headers:{Range:`bytes=${start}-${end-1}`},signal})
     if(response.status!==206)throw Error('读取媒体分段失败')
     const data=new Uint8Array(await response.arrayBuffer())
     if(data.length!==end-start)throw Error('媒体分段不完整')
     return data
   },
   prefetchProfile:'fileSystem',maxCacheSize:6*1024*1024,
   handleUnhandledError:empty
 })
 const input=entry.input=new Input({formats:[MP4,QTFF,WEBM,MATROSKA],source})
 const track=await input.getPrimaryVideoTrack()
 if(!track||await track.getRotation()||!await track.canDecode())throw Error('使用系统解码')
 const main=new VideoSampleSink(track)
 let other:VideoSampleSink|undefined
 entry.avc={track,packets:new EncodedPacketSink(track)}
 return (software:boolean)=>software?(other??=new VideoSampleSink(track,{hardwareAcceleration:'prefer-software'})):main
}
export function acquire(file:string){
 let entry=containers.get(file)
 if(!entry){
   entry={refs:0,abort:new AbortController()} as Container
   entry.ready=create(file,entry)
   containers.set(file,entry)
 }
 if(entry.retire)clearTimeout(entry.retire)
 entry.refs++
 return entry
}
function retire(file:string,entry:Container){
 if(entry.refs||containers.get(file)!==entry)return
 if(entry.retire)clearTimeout(entry.retire)
 containers.delete(file)
 entry.abort.abort()
 entry.input?.dispose()
}
export function dropIdleSources(){
 for(const [file,entry] of containers)if(!entry.refs)retire(file,entry)
}
export function release(file:string,entry:Container){
 if(--entry.refs>0)return
 // Retain a recently used index across neighbouring cuts but cap inactive files.
 if(containers.size>8)retire(file,entry)
 else entry.retire=self.setTimeout(()=>retire(file,entry),1400)
}
