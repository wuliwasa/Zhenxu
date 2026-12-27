import assert from 'node:assert/strict'
import {parseGoal,planEdit} from '../agent/cutter'
import {sample} from './util'
import {active,project,makeClip,mainTrack,end,uid,findClip,atKey} from '../core/model'
import {apply,validate} from '../core/edit'
import {trimContext,preciseTrim,paired,commonBounds,precisionNames,type TrimMode} from '../core/precision'
async function main(){
 const p=project('四联修剪',640,360,30)
 const s=active(p),t=mainTrack(s,'video'),sound=mainTrack(s,'audio')
 p.media=await sample()
 const [l,c,r]=[0,60,120].map(start=>makeClip(p.media[0],start,30,{offset:1,len:60}))
 t.clips.push(l,c,r)
 c.keys=[{...atKey(c,0),x:0},{...atKey(c,59),x:1}]
 const old=structuredClone(p),ctx=trimContext(p,c.id)
 let total=0
 for(const mode of Object.keys(precisionNames) as TrimMode[]){
   const lim=ctx.modes[mode]
   for(const d of [lim.lo,-1,1,lim.hi]){
     if(!d||d<lim.lo||d>lim.hi)continue
     const ops=preciseTrim(p,ctx,mode,d)
     const list=apply(p,ops,'试剪','修剪',true,true).p
     validate(list)
     const [a,b,v]=mainTrack(active(list),'video').clips
     if(mode!=='head')assert.equal(end(a),b.start)
     if(mode!=='tail')assert.equal(end(b),v.start)
     if(!mode.startsWith('ripple'))assert.equal(end(v),end(r))
     if(mode==='slide'||mode==='slip'){assert.equal(b.len,c.len);assert.deepEqual(b.keys,c.keys)}
     if(mode==='slip')assert(Math.abs(b.offset-1-d/30)<1e-7)
     if(mode==='slide')assert.equal(b.start,60+d)
     if(mode==='rippleHead'){assert.equal(b.start,c.start);assert(Math.abs(b.offset-1-d/30)<1e-7);assert.equal(end(v),180-d)}
     if(mode==='rippleTail')assert.equal(end(v),180+d)
     total++
   }
   assert.throws(()=>preciseTrim(p,ctx,mode,lim.hi+1))
 }
 assert.deepEqual(p,old)
 const ai=(prompt:string)=>planEdit(p,parseGoal({prompt,ids:[],mode:'auto',export:false},s))
 const rolling=await ai('把第二个镜头的后切点提前四帧，原声不动')
 assert.deepEqual(mainTrack(rolling.s,'video').clips.map(x=>x.len),[60,56,64])
 assert.equal(rolling.s.tracks.find(x=>x.name.startsWith('保留原声'))?.clips.length,2)
 const slip=await ai('第二个镜头的原片入点向后滑移0.2秒')
 assert.equal(mainTrack(slip.s,'video').clips[1].offset,1.2)
 const ripple=await ai('把第二个镜头波纹片头缩短十帧')
 assert.deepEqual(mainTrack(ripple.s,'video').clips.map(c=>c.start),[0,60,110])
 await assert.rejects(ai('第二个镜头的后切点提前五百帧'))
 r.locked=true
 assert(trimContext(p,c.id).modes.rollRight.why)
 assert.equal(trimContext(p,c.id).modes.rippleTail.hi,0)
 r.locked=false
 c.group=uid()
 sound.clips.push(...t.clips.map(x=>({...structuredClone(x),id:uid(),type:'audio' as const,offset:.5})))
 const group=[ctx,...paired(p,ctx)]
 assert.equal(group.length,2)
 assert.equal(commonBounds(group,'slip').lo,-15)
 const combined=apply(p,group.flatMap(x=>preciseTrim(p,x,'slide',10)),'本机','修剪',true,true).p
 assert.equal(mainTrack(active(combined),'audio').clips[1].start,70)
 assert.equal(mainTrack(active(combined),'video').clips[1].start,70)
 console.log(total,'个修剪边界、锁定和跨轨组联动通过')
}
void main()
