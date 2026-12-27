import path from 'node:path'
import {monitorEventLoopDelay} from 'node:perf_hooks'
import assert from 'node:assert/strict'
import {base,setup} from '../test/util'
import {Job} from '../desktop/jobs'
import {children} from '../desktop/system'
import {project,active,mainTrack,makeClip} from '../core/model'
import {probe} from '../desktop/media'
import {compareFrames} from '../desktop/conform'
import {externalCheck} from '../agent/version-check'

async function main(){
 setup()
 const a=await probe(path.join(base,'9路4K-1.mp4'))
 const p=project('4K 验版',3840,2160,30);p.media=[a]
 const s=active(p)
 const baseTrack=mainTrack(s,'video')
 baseTrack.clips=[makeClip(a,0,s.fps,{len:240})]
 mainTrack(s,'text').clips=[makeClip(undefined,15,s.fps,{len:30,text:'帧序 · 坐标复核'})]
 const job=()=>new Job('conform','验版',()=>{})
 const hist=monitorEventLoopDelay({resolution:4})
 for(const [short,frames] of [[540,180],[1080,120],[0,90]]){
   const req=externalCheck(p,{asset:a.id,project:p.id,sequence:s.id,revision:p.revision,deep:true,short,from:0,to:frames,minimum:3,epsilon:16})
   hist.reset();hist.enable()
   const start=process.memoryUsage.rss();let rss=start
   const timer=setInterval(()=>rss=Math.max(rss,process.memoryUsage.rss()),50)
   const data=await compareFrames(p,req,job()).finally(()=>{clearInterval(timer);hist.disable()})
   const list=data.items.map(q=>[q.start,q.end,q.code])
   console.log(data.w+'x'+data.h,frames+' frames',Math.round(data.elapsed)+'ms',(1000*frames/data.elapsed).toFixed(2)+'fps','main p99 '+(hist.percentile(99)/1e6).toFixed(1)+'ms','max '+(hist.max/1e6).toFixed(1)+'ms','node rss peak='+Math.round(rss/1048576)+'MiB',list)
   assert.equal(data.flagged,30);assert.equal(data.runs,1)
   assert.deepEqual(list,[[15,45,'local']])
   assert.equal(children.size,0)
 }
 const stop=job()
 const start=performance.now()
 let cut=start
 const req=externalCheck(p,{asset:a.id,project:p.id,sequence:s.id,revision:p.revision,deep:true,short:0})
 await assert.rejects(compareFrames(p,req,stop,undefined,(val)=>{if(val>.02&&!stop.signal.aborted){cut=performance.now();stop.cancel()}}),/取消/)
 assert.equal(children.size,0)
 console.log('4K cancel to empty child set',Math.round(performance.now()-cut)+'ms')
}
main().catch(e=>{console.error(e);process.exitCode=1})
