import {sample,base} from './util'
import {makeClip,project,active,mainTrack,uid,end,findClip,track,lengthOf} from '../core/model'
import {insertAdjustment} from '../core/layers'
import {apply,validate} from '../core/edit'
import {Job} from '../desktop/jobs'
import {render,frame} from '../desktop/render'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
import {planEdit} from '../agent/cutter'
import path from 'node:path'
import assert from 'node:assert/strict'
async function test(){
 const p=project('调整层',320,180,30),s=active(p);p.media=await sample()
 const tmp=await makeTemp()
 try{
 const red=path.join(tmp,'红色.png')
 await ff(['-f','lavfi','-i','color=red:s=320x180','-frames:v','1','-threads','1',red])
 const a=await probe(red);p.media.push(a)
 const bottom=mainTrack(s,'video')
 bottom.clips=[makeClip(a,0,30,{len:15}),makeClip(a,15,30,{len:15})]
 const top=s.tracks.find(t=>t.type==='video'&&t!==bottom)!
 top.clips.push(makeClip(a,0,30,{len:30,scale:.3}))
 const q=await planEdit(p,{prompt:'全片新建调整层，加反相100%，暗角渐强',mode:'auto',ids:[]})
 const fx=q.s.tracks.flatMap(t=>t.clips).find(c=>c.adjustment)!
 assert.equal(fx.effects!.length,2);assert.equal(fx.len,30)
 const row=insertAdjustment(s,4,21,s.tracks.indexOf(bottom))
 row.effects=[{kind:'negative',amount:1}]
 const task=()=>new Job('export','层叠验证',()=>{})
 const collect=async()=>{
   validate(p)
   const result=await render(p,{format:'mp4',quality:'master',codec:'cpu',subs:true,qc:true,name:'层合成 '+uid()},tmp,task())
   const {stdout}=await ff([...inputArgs(result.file),'-map','0:V:0','-f','rawvideo','-pix_fmt','rgb24','pipe:1'])
   assert.equal(stdout.length,320*180*3*30)
   return (f:number,x=60,y=90)=>Array.from(stdout.subarray(((f*180+y)*320+x)*3,((f*180+y)*320+x)*3+3))
 }
 let rgb=await collect()
 console.log('下方跨切点反相', [3,4,14,15,24,25].map(f=>rgb(f)))
 for(let i=0;i<30;i++){assert.equal(rgb(i)[0]<40,i>=4&&i<25);assert(rgb(i,160)[0]>216)}
 row.mask={...row.mask,shape:'ellipse',x:.25,y:.5,w:.32,h:.5,feather:.19}
 rgb=await collect()
 assert(rgb(8,80)[0]<42);assert(rgb(8,240)[0]>225)
 bottom.clips.forEach(c=>{c.opacity=.42;c.scale=.7})
 top.hidden=true
 const still=path.join(tmp,'alpha.png')
 const bytes=await frame(p,15,180,undefined,s,true,true)
 const f=await import('node:fs/promises');await f.writeFile(still,bytes)
 const rgba=(await ff([...inputArgs(still),'-pix_fmt','rgba','-f','rawvideo','pipe:1'])).stdout
 const alpha=(x:number)=>rgba[(90*320+x)*4+3]
 console.log('透明通道', [8,80,250].map(alpha))
 assert.equal(alpha(8),0)
 assert(Math.abs(alpha(80)-107)<5);assert(Math.abs(alpha(250)-107)<5)
 const cut=apply(p,[{op:'split',id:row.id,frame:14}]).p
 assert.equal(active(cut).tracks.flatMap(t=>t.clips).filter(c=>c.adjustment).length,2)
 console.log('跨镜头调整、叠加顺序、蒙版、透明通道、切开以及 Agent 调整层通过')
 }finally{await discardTemp(tmp)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
