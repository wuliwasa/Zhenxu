import {sample,base} from './util'
import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as f} from 'node:fs'
import {makeClip,project,active,mainTrack,uid,end,seqClone,track,findClip,matteModes} from '../core/model'
import {validate,apply} from '../core/edit'
import {insertAdjustment} from '../core/layers'
import {Job} from '../desktop/jobs'
import {render,frame} from '../desktop/render'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
async function test(){
 const p=project('轨道遮罩',320,180,30),s=active(p);p.media=await sample()
 const tmp=await makeTemp()
 try{
   const file=path.join(tmp,'红.png')
   await ff(['-f','lavfi','-i','color=red:s=320x180','-frames:v','1','-threads','1',file])
   const a=await probe(file);p.media.push(a)
   const target=mainTrack(s,'video'),source=track('video','亮度参考')
   s.tracks.unshift(source)
   target.clips=[makeClip(a,0,30,{len:15}),makeClip(a,15,30,{len:15})]
   source.clips.push(makeClip(a,4,30,{len:20,scale:.5}))
   const mat=active(apply(p,[{op:'trackMatte',id:target.id,source:source.id,hide:true,mode:'alpha'}]).p)
   assert(mat.tracks[0].hidden)
   target.matte={source:source.id,mode:'alpha'};source.hidden=true
   const cloned=seqClone(s,'副本');validate({...p,sequences:[s,cloned]})
   assert.throws(()=>apply(p,[{op:'trackMatte',id:source.id,source:target.id,hide:true}]),/遮罩/)
   assert.throws(()=>apply(p,[{op:'dropTrack',id:source.id}],undefined,undefined,true),/遮罩/)
   const task=()=>new Job('export','遮罩',()=>{})
   const collect=async()=>{
     validate(p)
     const result=await render(p,{format:'mp4',quality:'master',codec:'cpu',subs:true,qc:true,name:'轨道遮罩 '+uid()},tmp,task())
     const {stdout}=await ff([...inputArgs(result.file),'-map','0:V:0','-f','rawvideo','-pix_fmt','rgb24','pipe:1'])
     assert.equal(stdout.length,320*180*3*30)
     return (f:number,x=160,y=90)=>stdout[((f*180+y)*320+x)*3]
   }
   for(const [mode,center,outside] of [['alpha',250,0],['alphaInv',0,250],['luma',53,0],['lumaInv',197,250]] as [keyof typeof matteModes,number,number][]){
     target.matte.mode=mode
     const rgb=await collect()
     console.log(mode,[0,3,4,14,15,23,24].map(f=>rgb(f)),rgb(8,20))
     assert(Math.abs(rgb(8,20)-outside)<9)
     for(let i=0;i<30;i++)assert(Math.abs(rgb(i)-(i>=4&&i<24?center:outside))<10)
   }
   target.matte.mode='alpha'
   const alpha=async()=>{
     const shot=path.join(tmp,uid()+'.png')
     await f.writeFile(shot,await frame(p,10,180,undefined,s,true,true))
     const {stdout}=await ff([...inputArgs(shot),'-pix_fmt','rgba','-f','rawvideo','pipe:1'])
     return (x:number)=>stdout[(90*320+x)*4+3]
   }
   source.clips[0].opacity=.5
   target.clips[0].opacity=.6
   const half=await alpha()
   console.log('叠乘透明度',half(160),half(10));assert(Math.abs(half(160)-76)<6&&half(10)===0)
   target.clips[0].opacity=1
   source.clips[0].opacity=1
   delete target.matte
   const ad=insertAdjustment(s,0,30);ad.effects=[{kind:'negative',amount:1}]
   s.tracks.find(t=>t.clips.includes(ad))!.matte={source:source.id,mode:'alpha'}
   const adj=await collect();assert(adj(10)<12&&adj(10,9)>235)
   const letters=mainTrack(s,'text')
   letters.clips.push(makeClip(undefined,0,30,{text:'一',len:30,style:{...makeClip(undefined,0,30).style!,size:.45,stroke:0}}))
   letters.hidden=true
   s.tracks.find(t=>t.clips.includes(ad))!.matte={source:letters.id,mode:'alpha'}
   const tx=await collect()
   let n=0
   for(let i=0;i<180;i++)for(let x=0;x<320;x++)if(tx(12,x,i)<120)n++
   console.log('汉字遮罩面积',n);assert(n>=30&&n<11000)
   console.log('四种轨道遮罩、透明输出、片段首尾、文字抠像、调整层、重连及循环保护通过')
 }finally{await discardTemp(tmp)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
