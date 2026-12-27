import assert from 'node:assert/strict'
import path from 'node:path'
import {setup,base} from './util'
import {Job,Jobs} from '../desktop/jobs'
import {ff,children,exists} from '../desktop/system'
import {subjectFrame,subjectPick,stopSubject} from '../desktop/subject'
import {commitPortrait} from '../desktop/portrait'
import {Media,probe} from '../desktop/media'
import {Projects} from '../desktop/projects'
import {defaultPortrait,portraitPlan,type PortraitOptions} from '../core/portrait'
import {type Subject,type Seed,validSeed,blankSeed,validSubject,seedTime,frameSeed,subjectSize,changeSeed} from '../core/subject'
import {active,mainTrack,mediaBy,uid} from '../core/model'
import {audit} from '../core/quality'
import {validate} from '../core/edit'
import {w,h,fps,count,circle,fixture} from './subject-fixture'
const seed=(f:number):Seed=>{
 const [u,v]=circle(f)
 return {time:f/fps,points:[[u/w,v/h,1]],strokes:[]}
}
async function run(){
 setup()
 const a=await fixture(),job=()=>new Job('portrait','物体选区',()=>{})
 const repo=new Projects(()=>{}),queue=new Jobs(()=>{}),m=new Media(repo,queue,()=>{})
 const p=()=>repo.require(),s=()=>active(p()),clip=()=>mainTrack(s(),'video').clips[0]
 const photo=path.join(base,'../check-portraits/astronaut.png')
 await repo.create({name:'主体跟踪 '+uid(),w,h,fps})
 await repo.edit([{op:'import',media:[a]},{op:'add',asset:a.id,start:0,len:count}],'视频',p().revision)
 const bare={...defaultPortrait,feather:.35,smooth:.55}
 const options=portraitPlan(p(),clip(),s().fps,bare).options
 const subject:Subject={mode:'flow',anchors:[seed(15),seed(35),seed(71)]}
 assert.equal(options.count,count)
 assert.deepEqual(subjectSize(a,256),{w,h})
 assert.equal(frameSeed(options,seedTime(options,20)),20)
 assert.equal(changeSeed(subject.anchors,options,35).length,2)
 assert(validSubject(subject))
 assert(!validSubject({...subject,anchors:[seed(32),seed(32)]}))
 assert(!validSubject({...subject,anchors:[{...seed(0),empty:true}]}))
 assert(!validSeed({...seed(0),points:[[1.1,.1,1]]}))
 const req={clip:clip().id,revision:p().revision,project:p().id,opts:bare,f:15}
 const plate=await subjectFrame(p(),req)
 const point=async(k:Seed)=>{
   const t=performance.now()
   const pic=await subjectPick(p(),{...req,key:plate.key,seed:k})
   console.log('选区',k.box?'框':'点',pic.coverage,pic.score,pic.chosen,Math.round(performance.now()-t)+' ms')
   assert(pic.url.startsWith('data:image/png;base64,')&&pic.views?.length===3)
   return pic
 }
 const hit=await point(seed(15))
 assert(hit.coverage>.03&&hit.coverage<.051)
 const boxed=await point({...blankSeed(.5),box:[124/w,98/h,96/w,98/h]})
 assert(boxed.coverage>.026&&boxed.coverage<.06)
 const modify=await point({...seed(15),strokes:[{keep:false,radius:13/h,line:[[172/w,128/h]]}]})
 assert(modify.coverage<hit.coverage-.002)
 const inverted=await subjectPick(p(),{...req,key:plate.key,seed:seed(15),opts:{...bare,invert:true}})
 assert(Math.abs(inverted.coverage+hit.coverage-1)<.00001)
 const promises=[0,1,2].map(choice=>subjectPick(p(),{...req,key:plate.key,seed:{...seed(15),choice:choice as 0|1|2}}))
 const items=await Promise.allSettled(promises);assert.equal(items.at(-1)?.status,'fulfilled')
 await assert.rejects(()=>subjectPick(p(),{...req,key:plate.key,seed:seed(22)}),/当前帧/)
 stopSubject()
 const edit=(opts:PortraitOptions,reset=false,j=job())=>commitPortrait(repo,m,p(),{clip:clip().id,options:opts,reset},j)
 const cancel=job();let stop=false
 cancel.update=(v,detail)=>{if(v>.04&&!stop){cancel.cancel();stop=true}}
 const prior=p().revision
 await assert.rejects(()=>edit({...bare,subject:{...subject,anchors:[{time:0,points:[],strokes:[{keep:true,radius:.13,line:[[.22,.53]]}]}]}},false,cancel),/取消/)
 assert.equal(p().revision,prior)
 const t=performance.now()
 const result=await edit({...bare,subject})
 console.log('运动、停用和双向抠像',Math.round(performance.now()-t)+' ms',result)
 const b=mediaBy(p(),clip().asset)!
 assert(b.portrait?.subject&&b.alpha&&b.kind==='video')
 assert.deepEqual(b.portrait.subject,subject)
 assert(b.portrait.weak?.some(r=>r.f<=57&&r.end>=58)||b.portrait.weak?.some(r=>r.f>=57))
 validate(p())
 const {stdout}=await ff(['-i',b.path,'-an','-vf','format=rgba,alphaextract','-pix_fmt','gray','-threads','1','-f','rawvideo','pipe:1'])
 assert.equal(stdout.length,w*h*count)
 const ious:number[]=[]
 for(let f=0;f<count;f++){
   const [cx,cy]=circle(f)
   let match=0,union=0,filled=0
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
     const fg=(x-cx)**2+(y-cy)**2<=45**2
     const found=stdout[w*(y+f*h)+x]>=128
     if(found)filled++
     if(fg&&found)match++
     if(fg||found)union++
   }
   if(f<44||f>=71)ious.push(match/union)
   if(f===61)assert(filled<w*h*.005,'切镜后选区没有清空')
 }
 console.log('静态与运动轮廓 IoU',ious.length,Math.min(...ious),ious.reduce((a,b)=>a+b,0)/ious.length)
 assert(Math.min(...ious)>.88)
 const report=audit(p())
 assert(report.issues.some(k=>k.panel==='subject'&&k.f===b.portrait?.weak?.[0].f))
 assert(!audit(p(),s(),1,7).issues.some(x=>x.panel==='subject'))
 const saved=await subjectFrame(p(),{...req,revision:p().revision})
 assert(saved.stored?.startsWith('data:image/png;base64,'))
 stopSubject()
 const known=await edit({...bare,subject})
 assert.equal(mediaBy(p(),clip().asset)!.id,b.id)
 await repo.edit([{op:'split',id:clip().id,frame:25}],'分割',p().revision)
 const second=mainTrack(s(),'video').clips[1]
 assert.equal(second.offset,25/fps)
 await commitPortrait(repo,m,p(),{clip:second.id,options:bare,reset:true},job())
 assert.equal(mainTrack(s(),'video').clips[1].asset,a.id)
 assert.equal(mainTrack(s(),'video').clips[1].offset,25/fps)
 await edit(bare,true)
 assert.equal(clip().asset,a.id)
 if(await exists(photo)){
   const still=await probe(photo)
   await repo.edit([{op:'import',media:[still]},{op:'add',asset:still.id,start:count,len:10}],'照片',p().revision)
   const last=mainTrack(s(),'video').clips.at(-1)!
   await commitPortrait(repo,m,p(),{clip:last.id,options:{...bare,subject:{mode:'adaptive',anchors:[{time:0,points:[[.43,.23,1]],strokes:[]}]}}},job())
   const photoAsset=mediaBy(p(),mainTrack(s(),'video').clips.at(-1)!.asset)!
   const {stdout:z}=await ff(['-i',photoAsset.path,'-vf','format=rgba,alphaextract','-frames:v','1','-threads','1','-pix_fmt','gray','-f','rawvideo','pipe:1'])
   console.log('照片前景及背景',z[512*122+214],z[512*125+423])
   assert(z[512*122+214]>200&&z[512*125+423]<20)
 }
 console.log('选区参数、交互更新、前后传播、切镜、撤销任务、透明度、分割后恢复通过')
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(stopSubject)
