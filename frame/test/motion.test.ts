
import {sample,base} from './util'
import {makeClip,project,active,lengthOf,mainTrack,clamp,atKey,end,newKey,frameAt,Key} from '../core/model'
import {animate,transitionNames,type Move,type Transition,moves} from '../core/motion'
import {apply,sliceClip,validate} from '../core/edit'
import {Job} from '../desktop/jobs'
import {render,frame} from '../desktop/render'
import {ff} from '../desktop/system'
import {inputArgs} from '../desktop/media'
import {promises as f} from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const outDir=path.join(base,'动画验收')
async function test(){
 const p=project('动作',480,270,30),s=active(p);p.media=await sample()
 await f.mkdir(outDir,{recursive:true})
 const c=makeClip(p.media[0],0,30,{len:48,offset:.7})
 const q=makeClip(p.media[1],48,30,{len:45,offset:1.2,fit:'cover'})
 const t=s.tracks[2];t.clips=[c,q]
 for(const name of Object.keys(moves) as Move[]){
   c.keys=animate(c,name,1.25,30)
   validate(p)
   for(const [a,b] of [[1,9],[5,32],[11,48],[26,31]]){
     const cut=sliceClip(c,a,b,s.fps)
     for(let f=a;f<b;f++){
       const x=atKey(c,f),y=atKey(cut,f-a)
       for(const k of ['x','scale','rotation','opacity','y'] as const)assert.ok(Math.abs(x[k]-y[k])<1e-7,name+' split at '+f+' '+k+' '+x[k]+' '+y[k])
     }
   }
 }
 console.log('12 种动作帧插值与分割连续性测试通过')
 const go=async(p:any,name:string)=>{
   const r=await render(p,{format:'mp4',quality:'high',codec:'cpu',subs:true,qc:true,name},outDir,new Job('export','动作',()=>{}))
   assert.equal(r.report.frames,lengthOf(active(p)))
   console.log('通过',name,r.report.frames)
   return r
 }
 c.keys=[]
 let temp=apply(p,[{op:'roll',id:c.id,right:q.id,frame:54}]).p
 assert.equal(active(temp).tracks[2].clips[1].offset,1.4)
 assert.equal(lengthOf(active(temp)),93)
 temp=apply(p,[{op:'freeze',id:c.id,frame:29,len:34}]).p
 const held=active(temp).tracks[2].clips[1]
 assert.ok(held.freeze)
 const r=await go(temp,'定格')
 const still0=await frame(temp,30,270,undefined,active(temp),true),still1=await frame(temp,60,270,undefined,active(temp),true)
 assert.ok(still0.equals(still1))
 const image=await ff([...inputArgs(r.file),'-an','-vf','scale=180:100,format=gray','-f','rawvideo','pipe:1'])
 const bytes=image.stdout,step=18000
 let delta=0
 for(let i=0;i<step;i++)delta+=Math.abs(bytes[step*30+i]-bytes[step*60+i])
 assert.ok(delta/step<2)
 for(const style of Object.keys(transitionNames) as Transition[]){
   c.keys=animate(c,'push',1.5,s.fps)
   temp=apply(p,[{op:'transition',id:c.id,right:q.id,frames:12,style}]).p
   assert.equal(lengthOf(active(temp)),93)
   await go(temp,style)
   await f.writeFile(path.join(outDir,style+'.png'),await frame(temp,48,270,undefined,active(temp),true))
 }
 c.keys=animate(c,'shake',.9,s.fps)
 await go(p,'多关键帧动态')
 c.keys=[{...newKey(c,0),ease:[0,1]},{...newKey(c,47),scale:1.3,db:-18,x:.63,opacity:.7,rotation:30}]
 await go(p,'贝塞尔曲线')
}
test().catch(e=>{console.error(e);process.exitCode=1})
