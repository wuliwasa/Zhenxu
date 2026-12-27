import {openSync,closeSync,writeSync} from 'node:fs'
import {MeshSolver} from '../core/mesh-solver'
import {type Deform,type MeshCheck,inspectMesh} from '../core/deform'
import {assert} from '../core/model'
type Data={file:string;w:number;h:number;o:Deform}
/** Compact geometry stream shared by the worker and the 16-bit raster pass. */
export function writeMesh({file,w,h,o}:Data,progress:(v:number)=>void){
 inspectMesh(o.mesh)
 const solver=new MeshSolver(o.mesh,w/h)
 const report:MeshCheck={flipped:0,compressed:0,worst:0,outside:0,miss:0}
 const fd=openSync(file,'wx')
 function put(data:ArrayBufferView){
   const buf=Buffer.from(data.buffer,data.byteOffset,data.byteLength)
   let pos=0
   while(pos<buf.length){
     const bytes=writeSync(fd,buf,pos,buf.length-pos)
     assert(bytes>0,'写入网格失败，请检查空间')
     pos+=bytes
   }
 }
 try{
   put(new Int32Array([0x4D57585A,w,h,o.count,solver.vertices,solver.indices.length]))
   put(solver.indices);put(solver.rest)
   let at=0
   for(let i=0;i<o.count;i++){
     const r=solver.solve(o.first+i/o.fps)
     const miss=r.residual*Math.max(w,h)
     if(r.flips)report.flipped++
     if(r.compressed)report.compressed++
     if(r.outside)report.outside++
     report.worst=Math.max(report.worst,r.flips)
     report.miss=Math.max(report.miss,miss)
     const mask=(r.flips?1:0)|(r.compressed?2:0)|(r.outside?4:0)|(miss>1?8:0)
     if(mask){
        report.first??=i
        const ranges=report.ranges??=[],prev=ranges.at(-1)
        if(prev&&(prev.end===i&&prev.mask===mask||ranges.length===200)){prev.end=i+1;prev.mask|=mask}
        else ranges.push({f:i,end:i+1,mask})
     }
     put(r.positions)
     if(i>=at||i===o.count-1){progress((i+1)/o.count);at=i+Math.max(1,Math.ceil(o.count/500))}
   }
   return report
 }finally{closeSync(fd)}
}
