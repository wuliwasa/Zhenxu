import {sample} from './util'
import assert from 'node:assert/strict'
import {active,project,track,makeClip,mainTrack,newKey,end,uid,lengthOf} from '../core/model'
import {apply,validate} from '../core/edit'
import {collect,attributes,type CopyField} from '../core/clipboard'
async function main(){
 const list=await sample(),p=project('复制',960,540,30);p.media=list
 const s=active(p),v=mainTrack(s,'video'),t=mainTrack(s,'text'),aud=mainTrack(s,'audio')
 const grp=uid()
 v.clips=[0,1,2,3,4,5,6,7].map(i=>makeClip(list[0],i*17,30,{len:17,offset:i*.88,group:grp,brightness:1.2}))
 const c=v.clips[0]
 c.keys=[newKey(c,0),{...newKey(c,16),x:.27,opacity:.45}]
 c.mask={shape:'ellipse',x:.45,y:.6,w:.4,h:.8,inverse:false,path:[{f:0,x:.1,y:0},{f:16,x:.025,y:.3}]}
 const top=s.tracks[1]
 top.clips=[makeClip(list[2],0,30,{len:65,group:grp})]
 t.clips=[makeClip(undefined,0,30,{len:120,text:'第一句',reveal:24})]
 aud.clips=[makeClip(list[3],0,30,{len:110,db:-7})]
 validate(p)
 const ids=s.tracks.flatMap(t=>t.clips.map(c=>c.id)),data=collect(p,ids)!
 let p2=apply(p,[{op:'newSequence',name:'25p',w:1080,h:1920,fps:25}]).p
 const op={op:'paste',payload:data,at:9}
 assert.throws(()=>apply(p2,[op]),/本机/)
 const out=apply(p2,[op],'本机','粘贴',true)
 assert.equal(out.ids.length,ids.length)
 const n=active(out.p),v2=mainTrack(n,'video')
 assert.equal(n.tracks.length,5)
 const a=v2.clips[0]
 assert.equal(n.tracks[0].clips[0].reveal,20)
 assert.equal(n.tracks[1].clips[0].group,a.group);assert.notEqual(a.group,grp)
 assert.equal(a.keys[1].f,a.len-1);assert.equal(a.mask.path?.at(-1)?.f,a.len-1)
 for(let i=1;i<v2.clips.length;i++)assert.equal(end(v2.clips[i-1]),v2.clips[i].start)
 for(const rate of [24000/1001,24,25,30000/1001,30,50,60000/1001,60]){
   const fresh=apply(p,[{op:'sequence',patch:{fps:rate}}]).p
   const x=mainTrack(active(fresh),'video')
   for(let i=1;i<x.clips.length;i++)assert.equal(end(x.clips[i-1]),x.clips[i].start)
   assert.equal(active(fresh).fps,rate);assert.equal(lengthOf(active(fresh)),Math.round(lengthOf(s)*rate/30))
 }
 const target=top.clips[0],cmd=attributes(p,c,s.fps,target,['color','motion','crop'])!
 const styled=active(apply(p,[cmd]).p).tracks[1].clips[0]
 assert.equal(styled.asset,target.asset);assert.equal(styled.len,target.len);assert.equal(styled.brightness,c.brightness)
 assert.equal(styled.mask.path?.at(-1)?.f,target.len-1);assert.equal(styled.keys.at(-1)?.f,target.len-1)
 assert.equal(styled.keys.at(-1)?.opacity,.45)
 console.log('跨轨道、分组、字幕、跟踪、动画、八种帧率连续换算和属性粘贴通过')
}
main().catch(e=>{console.error(e);process.exitCode=1})
