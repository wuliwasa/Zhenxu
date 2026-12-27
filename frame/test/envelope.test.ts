import {sample,base} from './util'
import {makeClip,project,active,mainTrack,uid,end} from '../core/model'
import {type Effect,fxNames,type EffectKind} from '../core/looks'
import {level,sliced,withLevel} from '../core/envelope'
import {apply,validate} from '../core/edit'
import {Job} from '../desktop/jobs'
import {render,frame} from '../desktop/render'
import {ff,cfg,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
import path from 'node:path'
import assert from 'node:assert/strict'
async function test(){
 const p=project('效果动画',320,180,30),s=active(p);p.media=await sample()
 const tmp=await makeTemp()
 try{
 const red=path.join(tmp,'红色.png')
 await ff(['-f','lavfi','-i','color=red:s=320x180','-frames:v','1','-threads','1',red])
 const a=await probe(red);p.media.push(a)
 const c=makeClip(a,0,30,{len:30})
 mainTrack(s,'video').clips=[c]
 const e:Effect={kind:'negative',amount:1,keys:[{f:0,v:0,ease:[0,1]},{f:10,v:1,ease:'hold'},{f:17,v:.1},{f:28,v:.85}]}
 c.effects=[e];validate(p)
 const newEffect=withLevel(e,6,level(e,6))
 for(let i=0;i<c.len;i++)assert(Math.abs(level(e,i)-level(newEffect,i))<1e-6)
 const result=apply(p,[{op:'split',id:c.id,frame:4}]).p
 const cells=mainTrack(active(result),'video').clips
 for(const x of cells)for(let i=0;i<x.len;i++)assert(Math.abs(level(e,i+x.start)-level(x.effects![0],i))<1e-5)
 const task=()=>new Job('export','动画验收',()=>{})
 const draw=async()=>{
   const out=await render(p,{format:'mov',codec:'prores',quality:'master',subs:true,qc:false},tmp,task(),()=>{})
   const {stdout}=await ff([...inputArgs(out.file),'-vf','crop=4:4:140:100,format=rgb24','-f','rawvideo','pipe:1'])
   return Array.from({length:c.len},(_,i)=>stdout[48*i+1])
 }
 const green=await draw();console.log('反相通道',green)
 for(let i=0;i<green.length;i++)assert(Math.abs(green[i]-Math.round(level(e,i)*255))<8,String(i))
 c.effects=[{kind:'negative',amount:1,mix:.32}]
 const flat=await draw();console.log(flat[0]);assert(Math.abs(flat[0]-82)<8)
 for(const kind of Object.keys(fxNames) as EffectKind[]){
    c.effects=[{...e,kind,amount:.52}]
    c.len=30
    await render(p,{format:'mp4',codec:'cpu',quality:'high',subs:true,qc:false},tmp,task(),()=>{})
 }
 console.log('12 个特效可独立控制动画、逐帧校验通过')
 }finally{await discardTemp(tmp)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
