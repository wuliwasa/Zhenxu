import type {Demand,Delivery,Surface} from './stream-worker'
type Lane={worker:Worker;users:Set<()=>void>;timer?:number}
const lanes:Lane[]=[]
const max=navigator.hardwareConcurrency>=16?3:2
let canUse=!!window.Worker
export const workerReady=()=>canUse
function retire(lane:Lane){
 const i=lanes.indexOf(lane)
 if(i<0)return
 lanes.splice(i,1)
 window.clearTimeout(lane.timer)
 lane.worker.terminate()
}
export function dropIdleWorkers(){
 for(const lane of [...lanes])if(!lane.users.size)retire(lane)
}
function laneFor(file:string){
 let code=0
 for(let i=0;i<file.length;i++)code=(Math.imul(33,code)+file.charCodeAt(i))|0
 const desired=lanes[(code>>>0)%max]
 const least=lanes.reduce<Lane|undefined>((a,b)=>!a||b.users.size<a.users.size?b:a,undefined)
 if(least&&lanes.length>=max)return desired&&desired.users.size<=least.users.size?desired:least
 if(least&&!least.users.size)return least
 const worker=new Worker('./stream-worker.js',{type:'module',name:'帧序解码 '+(lanes.length+1)})
 const lane:Lane={worker,users:new Set()}
 lanes.push(lane)
 const fail=()=>{
   canUse=false
   ;[...lane.users].forEach(f=>f())
   retire(lane)
 }
 worker.onerror=fail;worker.onmessageerror=fail
 return lane
}
type Packet=IteratorResult<Surface,void>
export class RemoteReader{
 private lane:Lane
 private channel:MessagePort
 private frames:Surface[]=[]
 private done=false
 private pending?:()=>void
 private error?:Error
 private timer?:number
 private fail=()=>this.stop(Error('专用解码线程不可用'))
 constructor(file:string,start:number,soft:boolean,single:boolean){
   const lane=this.lane=laneFor(file)
   window.clearTimeout(lane.timer)
   lane.users.add(this.fail)
   const {port1,port2}=new MessageChannel()
   this.channel=port1
   port1.onmessageerror=this.fail
   port1.onmessage=(event:MessageEvent<Delivery>)=>{
      const x=event.data
      window.clearTimeout(this.timer)
      if('error' in x){this.stop(Error(x.error));return}
      if('end' in x){this.stop();return}
      if(this.done){x.frame.close();return}
      this.frames.push(x);this.resume()
   }
   try{
      lane.worker.postMessage({file,start,soft,single,port:port2} satisfies Demand,[port2])
   }catch{port2.close();this.fail()}
 }
 private resume(){
   const resolve=this.pending;this.pending=undefined
   resolve?.()
 }
 private stop(error?:Error){
   if(this.done)return
   this.error=error;this.done=true
   window.clearTimeout(this.timer)
   try{this.channel.postMessage(0)}catch{}
   this.channel.close()
   const lane=this.lane
   lane.users.delete(this.fail)
   if(!lane.users.size)lane.timer=window.setTimeout(()=>retire(lane),12000)
   this.resume()
 }
 async next():Promise<Packet>{
   if(!this.frames.length&&!this.done){
      // A failed worker may become silent after delivering its first frame.
      // Only time out when a consumer is actually waiting for a sample.
      this.timer=window.setTimeout(this.fail,4500)
      await new Promise<void>(resolve=>{this.pending=resolve})
      window.clearTimeout(this.timer)
   }
   if(this.error)throw this.error
   const value=this.frames.shift()
   if(!value)return {done:true,value:undefined}
   if(!this.done)this.channel.postMessage(1)
   return {done:false,value}
 }
 async return(){
   this.stop()
   this.frames.forEach(x=>x.frame.close());this.frames=[]
 }
}
