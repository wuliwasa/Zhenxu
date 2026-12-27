import assert from 'node:assert/strict'
import {impactPresets,impactOp,coveredUntil} from '../core/impact'
import {active,project,mainTrack,makeClip,findClip,end,lengthOf} from '../core/model'
import {apply,validate} from '../core/edit'
import {validOptics} from '../core/optics'
import {sample} from './util'
async function test(){
 const a=(await sample())[2]
 for(const fps of [24000/1001,30,60]){
   const p=project('独立特效轨',640,360,fps)
   p.media=[a]
   const s=active(p)
   const video=mainTrack(s,'video')
   video.clips=[makeClip(a,0,fps,{len:97}),makeClip(a,97,fps,{len:14}),makeClip(a,151,fps,{len:30})]
   validate(p)
   assert.equal(coveredUntil(s,89),111)
   assert.equal(coveredUntil(s,130),130)
   assert.throws(()=>impactOp(s,'shockwave',135))
   assert.throws(()=>impactOp(s,'embers',34,{x:300}))
   assert.throws(()=>impactOp(s,'glints',5,{seconds:31}))
   for(const spec of impactPresets){
     const op=impactOp(s,spec.id,91,{seconds:2,strength:70})
     assert.equal(op.len,20)
     assert(validOptics(op.patch.optics,op.len))
     assert(validOptics(impactOp(s,spec.id,109).patch.optics,2))
   }
   const old=structuredClone(p)
   const {p:first,ids}=apply(p,[impactOp(s,'shockwave',1,{seconds:.5,x:31,y:47})],'用户','命中',true,true)
   assert.deepEqual(p,old)
   const row=findClip(active(first),ids[0])!
   assert.equal(row.track.name,'特效')
   assert.equal(row.c.optics![0].v[1],31)
   const firstLen=row.c.len
   const next=apply(first,[{op:'trim',id:row.c.id,end:1+firstLen*2}],'用户','波前时长',true,true).p
   const resized=findClip(active(next),ids[0])!.c
   assert(Math.abs(resized.optics![0].v[4]-firstLen*2/fps)<.001)
   assert.equal(row.c.len,firstLen)
   const reuse=apply(next,[impactOp(active(next),'embers',end(resized))],'用户','第二个',true,true).p
   assert.equal(active(reuse).tracks.length,s.tracks.length+1)
   assert.equal(active(next).tracks[1].clips.length,1)
   const stacked=apply(reuse,[impactOp(active(reuse),'punch',1)],'用户','第三个',true,true).p
   assert.equal(active(stacked).tracks.length,s.tracks.length+2)
   assert.deepEqual(mainTrack(active(stacked),'video'),video)
   assert.equal(lengthOf(active(stacked)),lengthOf(s))
   active(stacked).tracks[1].locked=true
   const safe=apply(stacked,[impactOp(active(stacked),'glints',151)],'用户','避开锁轨',true,true).p
   assert.equal(active(safe).tracks.length,s.tracks.length+3)
   validate(safe)
 }
 console.log(impactPresets.length+' presets · duration, gaps, overlap, lock, private timeline snapshot and retiming verified')
}
test().catch(e=>{console.error(e);process.exitCode=1})
