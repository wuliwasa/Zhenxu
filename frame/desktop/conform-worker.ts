
import {parentPort,workerData} from 'node:worker_threads'
import {DifferenceScan,type Analyze} from './difference'
const data=workerData as Analyze&{buffers:SharedArrayBuffer[]}
const scan=new DifferenceScan(data)
const planes=data.buffers.map(x=>data.spec.deep?new Uint16Array(x):new Uint8Array(x))
parentPort!.on('message',(frame:number)=>{
 if(frame<0)parentPort!.postMessage(scan.finish())
 else{
   scan.push(frame,planes[0],planes[1])
   parentPort!.postMessage(frame)
 }
})
