import assert from 'node:assert/strict'
import {sample} from './util'
import {type Clip,makeClip,project,active,lengthOf,mainTrack,end,newKey,atKey,seqClone,uid} from '../core/model'
import {apply,validate} from '../core/edit'
import {planEdit} from '../agent/cutter'
import {seam,seamLen} from '../core/seam'
import {defaultWipe} from '../core/reveal'
import {animate} from '../core/motion'
async function main(){
 const p=project('过渡接缝',640,360,30),s=active(p)
 p.media=await sample()
 const t=mainTrack(s,'video')
 const clips=Array.from({length:4},(_,i)=>makeClip(p.media[i===2?2:0],i*72,s.fps,{offset:i===2?0:1.15,len:72}))
 for(const [i,c] of clips.entries()){
    c.keys=animate(c,'pan',.9,s.fps)
    c.keys[0].ease=[.45,.86]
    c.fadeIn=5;c.fadeOut=7;c.audioIn=4;c.audioOut=8;c.inFx='slide';c.outFx='zoom'
 }
 t.clips=clips
 const [a,b,c,d]=clips
 const opt=defaultWipe('ink')
 const join=(l:Clip,r:Clip,frames:number,overlap=false)=>({op:'transition',id:l.id,right:r.id,frames,style:'ink',wipe:opt,overlap})
 const undo=(l:Clip,r:Clip)=>({op:'unjoin',id:l.id,right:r.id})
 const unwrap=(p0:typeof p)=>mainTrack(active(p0),'video').clips
 for(const shift of [false,true]){
   const pair=apply(p,[join(a,b,19,shift),join(b,c,18,shift)]).p
   const [first,mid,last]=unwrap(pair)
   assert.equal(seamLen(seam(first,mid)!),19)
   assert.equal(seamLen(seam(mid,last)!),18)
   assert.equal(lengthOf(active(pair)),288-(shift?37:0))
   const edited=apply(pair,[{op:'set',id:b.id,patch:{brightness:1.45}},{...join(a,b,19,shift),style:'rings',wipe:undefined}]).p
   assert.equal(unwrap(edited)[1].inFx,'rings')
   const change=apply(edited,[join(a,b,14,shift),join(b,c,21,shift)]).p
   const clean=apply(change,[undo(a,b),undo(b,c)]).p
   for(const [i,z] of unwrap(clean).entries()){
      const x=clips[i]
      assert(!z.seam&&!z.joinTo)
      for(const key of ['start','len','fadeIn','fadeOut','inFx','outFx','audioIn','audioOut'] as const)assert.equal(z[key],x[key])
      assert(Math.abs(z.offset-x.offset)<.000001)
      assert.equal(z.brightness,i===1?1.45:1)
      for(let f=0;f<x.len;f++)assert(Math.abs(atKey(z,f).x-atKey(x,f).x)<.00002)
   }
   if(shift){
     assert.throws(()=>apply(change,[{op:'lock',id:d.id,value:true},undo(a,b)]),/锁定/)
     assert.throws(()=>apply(change,[{op:'lock',id:b.id,value:true},join(a,b,23,shift)]),/锁定/)
   }
   const doubled=apply(pair,[{op:'sequence',patch:{fps:60}}]).p
   assert.equal(seamLen(seam(...unwrap(doubled).slice(0,2) as [Clip,Clip])!),38)
   const fine=apply(doubled,[undo(b,c),undo(a,b)]).p
   assert.equal(lengthOf(active(fine)),576)
   const clone=seqClone(active(pair),'保留接缝')
   const r=mainTrack(clone,'video').clips
   assert(seam(r[0],r[1]))
   const finish=apply({...pair,sequences:[clone],active:clone.id},[undo(r[0],r[1]),undo(r[1],r[2])]).p
   assert.equal(lengthOf(active(finish)),288)
 }
 const first=await planEdit(p,{prompt:'第一镜之后加水墨转场 0.5 秒，羽化20%，反向。',mode:'auto',ids:[]})
 const arr=mainTrack(first.s,'video').clips
 const b2=arr[1]
 assert.deepEqual(b2.wipeIn,{soft:.2,reverse:true,timing:'ease'})
 assert.equal(b2.inFx,'ink')
 assert.equal(b2.fadeIn,15)
 const fresh=await planEdit({...p,sequences:[first.s],active:first.s.id},{prompt:'把选中镜头的转场改成风车旋转转场',mode:'auto',ids:[],selected:[b2.id]})
 const m=mainTrack(fresh.s,'video').clips
 assert.equal(m[1].inFx,'blades')
 assert.equal(m[1].rotation,0)
 assert.equal(m[1].fadeIn,15)
 const off=await planEdit({...p,sequences:[fresh.s],active:fresh.s.id},{prompt:'移除选中片段的转场',mode:'auto',ids:[],selected:[m[1].id]})
 const back=mainTrack(off.s,'video').clips
 assert.equal(back.length,4);assert.equal(back[1].inFx,'slide');assert.equal(back[1].start,72)
 console.log('接缝链、原剪点、关键帧、倍帧、锁定保护及 Agent 换样式撤下通过')
}
main().catch(e=>{console.error(e);process.exitCode=1})
