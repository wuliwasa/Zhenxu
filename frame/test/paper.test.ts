
import assert from 'node:assert/strict'
import {timeline,sample} from './util'
import {active,sequence,track,mainTrack,lengthOf,makeClip,end,frameAt,atKey,newKey} from '../core/model'
import {spliceAll,apply,cutInterval,validate} from '../core/edit'
import {paperTerms,paperPlan,cutMap,mergeCuts} from '../core/paper'
async function main(){
 const p=await timeline(),s=active(p)
 const v=mainTrack(s,'video'),tx=mainTrack(s,'text'),music=mainTrack(s,'audio')
 const a=p.media[0]
 const clip=makeClip(a,0,s.fps,{len:360})
 v.clips=[clip]
 clip.keys=[{...newKey(clip,0),scale:.6,ease:[.27,1]},{...newKey(clip,359),scale:1.9}]
 const locked=makeClip(p.media[3],61,30,{len:40,locked:true});music.clips.push(locked)
 const words=[{t:'今天',s:.1,e:.5},{t:'嗯',s:.57,e:.78},{t:'天气',s:.9,e:1.3},{t:'很好',s:2.7,e:3.5},{t:'。',s:3.5,e:3.6}]
 const {terms}=paperTerms(s,v,new Map([[a.id,{language:'zh',words,lines:words}]]))
 const i=terms.find(x=>x.filler)!.idx,j=terms.find(x=>x.text==='天气')!.idx
 const plan=paperPlan(s,terms,new Set([i]),true,.65,.2,new Map([[j,'空气']]))
 const op={op:'paper',sequence:p.active,revision:p.revision,ranges:plan.ranges,captions:plan.captions}
 const r=apply(p,[op],'本机','文字剪辑',true).p
 const edited=active(r),output=mainTrack(edited,'video')
 assert.equal(lengthOf(edited),Math.max(end(locked),360-plan.total));assert.equal(end(output.clips.at(-1)!),360-plan.total)
 assert.equal(v.clips.length,1);assert.equal(tx.clips.length,1)
 assert.equal(mainTrack(edited,'audio').clips[0].start,61)
 assert.equal(mainTrack(edited,'text').clips.map(c=>c.text).join(''),'今天空气很好。')
 assert.throws(()=>apply(p,[{...op,revision:74}],'本机','测试',true),/已更新/)
 let n=0
 for(let f=0;f<360;f++){
   if(plan.ranges.some(x=>x.start<=f&&x.end>f))continue
   const c=output.clips.find(c=>c.start<=n&&end(c)>n)!
   assert(Math.abs(frameAt(c,n,30)-frameAt(clip,f,30))<.00001)
   assert(Math.abs(atKey(c,n-c.start).scale-atKey(clip,f).scale)<.00001)
   n++
 }
 const layers=sequence('长素材',1920,1080,30)
 const long=mainTrack(layers,'video')
 for(let i=0;i<120;i++)long.clips.push(makeClip(a,900*i,30,{len:900}))
 const holes=Array.from({length:6000},(_,i)=>({start:i*18,end:i*18+4}))
 console.time('一小时 6000 处同步删改');spliceAll(layers,holes);console.timeEnd('一小时 6000 处同步删改')
 assert.equal(lengthOf(layers),84000);assert.equal(long.clips.length,6000)
 console.log('文字剪辑校验',plan.ranges,edited.tracks[0].clips.map(c=>c.text),n)
}
main().catch(e=>{console.error(e);process.exitCode=1})
