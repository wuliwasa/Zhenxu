import assert from 'node:assert/strict'
import path from 'node:path'
import {sample,base} from './util'
import {active,project,seqClone,makeClip,mainTrack,findClip,uid,atKey} from '../core/model'
import {faceScore,protectFaces,views,moveCaptions,type FaceSample} from '../core/sight'
import {Sight} from '../desktop/sight'
import {Job,Jobs} from '../desktop/jobs'
import {ff,exists} from '../desktop/system'
import {Media,probe,inputArgs} from '../desktop/media'
import {Projects} from '../desktop/projects'
import {runAgent} from '../agent/director'

async function test(){
 const list=await sample()
 const p=project('遮挡实测',360,640,30),s=active(p)
 const a={...list[0],w:960,h:540}
 const c=makeClip(a,0,s.fps,{fit:'cover',len:90})
 mainTrack(s,'video').clips=[c]
 const sub=makeClip(undefined,0,s.fps,{caption:true,text:'检测人脸',len:90,y:.77})
 mainTrack(s,'text').clips=[sub]
 const points:FaceSample[]=Array.from({length:16},(_,i)=>({f:i*6,boxes:[[.1+i*.04,.65,.14,.24,.94]]}))
 const focus=protectFaces(s,c,a,points)
 assert(focus.before.loss>.48&&focus.after.loss<.01&&focus.patch)
 Object.assign(c,focus.patch)
 const obs=views(s,c,a,points)
 let notes:string[]=[]
 let result=moveCaptions(s,obs,false,notes)
 assert.equal(result.issues.length,1)
 sub.locked=true
 result=moveCaptions(s,obs,true,notes);assert(!result.touched)
 sub.locked=false
 result=moveCaptions(s,obs,true,notes)
 assert.equal(result.touched,1);assert.equal(result.issues.length,0)
 assert(sub.y<.65)
 assert.equal(moveCaptions(s,obs,true,notes).issues.length,0)
 console.log('几何复核',focus.before,focus.after,notes)
 const file=path.join(base,'../check-portraits/astronaut.png')
 if(!await exists(file)){console.log('未安装额外的人物测试图，跳过真实检测回归。');return}
 const qa=path.join(base,'人物构图测试.mp4')
 await ff(['-f','lavfi','-i','color=#303948:s=960x540:d=3:r=30','-loop','1','-framerate','30',...inputArgs(file),'-filter_complex','[1:v]scale=320:320[photo];[0:v][photo]overlay=x=12+6.8*n:y=220:shortest=1[out]','-map','[out]','-an','-frames:v','90','-c:v','libx264','-crf','12',qa])
 const media=await probe(qa)
 const repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),manager=new Media(repo,jobs,()=>{})
 await repo.create({name:'构图复核 '+uid(),w:360,h:640,fps:30})
 const raw=()=>repo.require(),seq=()=>active(raw())
 const target=makeClip(media,0,30,{fit:'cover',len:90}),caption=makeClip(undefined,0,30,{len:90,y:.543,caption:true,text:'字幕检查'})
 const ref=seqClone(seq(),'原始测试画面')
 mainTrack(ref,'video').clips=[target];mainTrack(ref,'text').clips=[caption]
 ref.id=uid();ref.name='原始测试画面'
 await repo.edit([{op:'import',media:[media]},{op:'addSequences',sequences:[ref],activate:true}],'准备',raw().revision)
 const start=seq()
 const call=async(repair:boolean,faceCheck=true)=>runAgent(repo,manager,{mode:repair?'repair':'audit',prompt:repair?'检查当前时间线并修复字幕，复核人物构图':'检查这条片',ids:[],faceCheck,useAI:false,export:repair},{language:'auto',maxFrames:8},new Job('agent','检查',()=>{}))
 const one=await call(false)
 console.log(one.report.checks,one.report.issues)
 assert(one.report.issues.some(x=>x.name.includes('面部')))
 assert.equal(seq().id,start.id)
 const before=await call(false,false)
 assert(!before.report.issues.some(x=>x.name.includes('面部')))
 const two=await call(true)
 console.log(two.report.checks,two.report.issues,two.notes)
 const final=seq()
 assert.notEqual(final.id,start.id);assert.equal(mainTrack(start,'video').clips[0].keys.length,0)
 assert.equal(mainTrack(start,'text').clips[0].y,.543)
 assert(!two.report.issues.some(x=>x.name.includes('面部')))
 assert.notEqual(mainTrack(final,'text').clips[0].y,.543)
 const video=mainTrack(final,'video').clips[0]
 assert(video.keys.length>1)
 const render=await probe(two.file)
 const detector=new Sight(new Job('复核','测试',()=>{}))
 try{
   const seen=await detector.inspect(final,makeClip(render,0,30),render,90,30)
   console.log('复核实际成片',seen.length,seen.filter(x=>x.boxes[0]).length,seen[0],seen.at(-1))
   assert.equal(seen.length,90);assert(seen.every(m=>m.boxes.length>0))
   const maxOffset=Math.max(...seen.map(m=>Math.abs((m.boxes[0][0]+m.boxes[0][2]/2)-.5)))
   console.log('跟随最大横向偏差',maxOffset)
   assert(maxOffset<.13)
 }finally{detector.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
