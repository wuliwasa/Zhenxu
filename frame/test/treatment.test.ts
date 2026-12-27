import assert from 'node:assert/strict'
import path from 'node:path'
import {setup,base,fixtures} from './util'
import {type Asset,mainTrack,mediaBy,uid,active} from '../core/model'
import {validate} from '../core/edit'
import {defaultPortrait,portraitPlan,validPortraitOptions} from '../core/portrait'
import {type Seed,type Operation,type Treatment,plainTreatment,validTreatment,selectionBytes} from '../core/subject'
import {ff} from '../desktop/system'
import {Projects} from '../desktop/projects'
import {Job,Jobs} from '../desktop/jobs'
import {subjectFrame,subjectPick,stopSubject,trackingTrial,trialProgress,stopTrial} from '../desktop/subject'
import {commitPortrait,matchingSelection} from '../desktop/portrait'
import {Media,probe} from '../desktop/media'
const w=480,h=270,fps=30,count=42,depth=w*h*4
const circle=(f:number)=>[72+8*f,126+Math.round(Math.sin(f*.14)*19)]
const seed=(n:number):Seed=>{
 const [x,y]=circle(n)
 return {time:n/fps,points:[],strokes:[{keep:true,radius:32/h,line:[[(x+.5)/w,(y+.5)/h]]}]}
}
async function fixture(){
 const src=Buffer.alloc(depth*count),clean=Buffer.alloc(depth*count)
 for(let f=0;f<count;f++){
   const [cx,cy]=circle(f)
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
     const u=x+2*f
     const stripe=(u%41<3?32:0)+(y%39<4?29:0)
     const v=((u*13+y*3+(u>>4)*(y>>4)*21)%11+stripe)
     const k=((f*h+y)*w+x)*4
     const fg=(x-cx)**2+(y-cy)**2<=29**2
     src[k]=clean[k]=u%124+v;src[k+1]=clean[k+1]=y%113+v
     src[k+2]=clean[k+2]=110+v
     src[k+3]=clean[k+3]=x<17&&y<60?Math.min(255,x*16):255
     if(fg){src[k]=248;src[k+1]=180+Math.round(28*Math.sin(x*.63));src[k+2]=18}
   }
 }
 const file=path.join(base,'移动底板与目标.mkv')
 await ff(['-f','rawvideo','-s',w+'x'+h,'-pix_fmt','rgba','-r','30','-i','pipe:0','-i',path.join(fixtures,'04 声音.wav'),'-itsoffset','0.25','-i',path.join(fixtures,'04 声音.wav'),'-map','0:V:0','-map','1:a:0','-map','2:a:0','-filter:a:1','pan=stereo|c0=c0|c1=0.25*c0','-metadata:s:a:0','title=对白','-metadata:s:a:1','title=延迟立体声','-t',String(count/fps),'-c:v','ffv1','-threads','3','-pix_fmt','bgra','-c:a','pcm_s24le',file],{input:src})
 return {src,clean,asset:await probe(file)}
}
async function raw(a:Asset,index=0){
 const {stdout}=await ff(['-i',a.path,'-map','0:V:'+index,'-an','-vf','format='+(index?'gray':'rgba'),'-pix_fmt',index?'gray':'rgba','-f','rawvideo','-threads','1','pipe:1'],{max:40*1024**2})
 assert.equal(stdout.length,count*depth/(index?4:1))
 return stdout
}
async function pcm(a:Asset,i=0){
 return (await ff(['-i',a.path,'-map','0:a:'+i,'-vn','-c:a','pcm_s24le','-f','s24le','pipe:1'])).stdout
}
async function run(){
 setup()
 const {src,clean,asset}=await fixture()
 assert((await raw(asset)).equals(src))
 const direct=await pcm(asset)
 const delayed=Buffer.concat([Buffer.alloc(12000*2*3),await pcm(asset,1)]).subarray(0,count*1600*2*3)
 assert.equal(delayed.length,count*1600*2*3)
 const repo=new Projects(()=>{}),queue=new Jobs(()=>{}),media=new Media(repo,queue,()=>{})
 const p=()=>repo.require(),s=()=>active(p()),clip=()=>mainTrack(s(),'video').clips[0]
 await repo.create({name:'修补效果 '+uid(),w,h,fps})
 await repo.edit([{op:'import',media:[asset]},{op:'add',asset:asset.id,start:0,len:count}],'有声原片',p().revision)
 const bare={...defaultPortrait,feather:0}
 const anchors=Array.from({length:count},(_,i)=>seed(i))
 const settings=(treatment:Treatment,invert=false)=>({...bare,invert,subject:{mode:'flow' as const,anchors,treatment}})
 assert(!validTreatment({...plainTreatment,op:'bad'} as any))
 assert(!validTreatment({...plainTreatment,power:0}))
 assert(!validTreatment({...plainTreatment,color:'#ABCD'}))
 assert(!validPortraitOptions(settings({...plainTreatment,op:'repair'},true)))
 let n=0
 let originalMask:Buffer|undefined
 const spin=async(op:Operation,power=65,invert=false,span=24)=>{
   const start=performance.now()
   const treatment={...plainTreatment,op,power,span,color:'#1adc73'}
   const options=settings(treatment,invert)
   const {options:o}=portraitPlan(p(),clip(),fps,options)
   const ref=mediaBy(p(),clip().asset)!
   let used=false
   if(n>0)assert(matchingSelection(ref,o))
   const job=new Job('portrait','处理局部',()=>{})
   job.update=(_,msg)=>{if(msg?.includes('沿用逐帧选区'))used=true}
   const done=await commitPortrait(repo,media,p(),{clip:clip().id,options},job)
   const a=mediaBy(p(),clip().asset)!
   console.log(op,done.message,a.portrait?.reference,used,Math.round(performance.now()-start)+' ms')
   assert.equal(used,n>0)
   assert.equal(a.portrait?.subject?.treatment?.op,op)
   assert(a.portrait?.matte&&a.alpha&&a.audio)
   const mask=await raw(a,1)
   if(!originalMask)originalMask=mask
   if(invert){
     for(let i=0;i<mask.length;i++)if(Math.abs(mask[i]+originalMask[i]-255)>1)throw Error('反向选区 '+i+' '+mask[i]+' '+originalMask[i])
   }else assert(mask.equals(originalMask))
   assert.deepEqual(a.streams?.map(t=>[t.channels,t.name]),[[1,'对白'],[2,'延迟立体声']])
   assert((await pcm(a)).equals(direct))
   const late=await pcm(a,1)
   console.log('延迟音轨',a.streams![1].offset,late.length,delayed.length,late.equals(delayed))
   assert(late.equals(delayed))
   const pixels=await raw(a)
   for(let k=0;k<pixels.length;k+=4)if(pixels[k+3]!==src[k+3])throw Error('原始透明度变化 '+k)
   n++
   validate(p())
   return {pixels,a,treatment}
 }
 const takeTrial=()=>trackingTrial(p(),{clip:clip().id,project:p().id,revision:p().revision,options:settings({...plainTreatment,op:'repair',power:65}),f:15})
 const prior=p().revision
 const pending=takeTrial()
 setTimeout(stopTrial,140)
 await assert.rejects(()=>pending,/取消/)
 assert.equal(prior,p().revision)
 const brief=await takeTrial()
 assert.equal(prior,p().revision)
 assert(brief.count===count&&brief.frames.every(q=>q.effect?.startsWith('data:image/jpeg')&&q.url.startsWith('data:image/jpeg')&&q.stored.startsWith('data:image/png')))
 console.log('仅预览',trialProgress(),brief.count,brief.reference,brief.weak)
 const {pixels,a}=await spin('repair')
 assert(Math.abs((brief.reference||0)-(a.portrait!.reference||0))<1e-5)
 let untouched=0,sum=0,peak=0,k=0,wrong=0
 for(let f=0;f<count;f++){
   const [x0,y0]=circle(f)
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
     const dist=(x-x0)**2+(y-y0)**2,i=depth*f+(y*w+x)*4
     for(let j=i;j<i+3;j++){
       if(dist<=29**2){
          const err=Math.abs(pixels[j]-clean[j]);sum+=err;k++
          peak=Math.max(peak,err)
          if(err>5)wrong++
       }else if(dist>=44**2&&pixels[j]!==src[j])untouched++
     }
   }
 }
 console.log('带纹理底板水平移动 2px/帧，目标 8px/帧，内部平均、峰值、超过 5 的比例、选区外变化',sum/k,peak,wrong/k,untouched)
 assert.equal(untouched,0)
 assert((a.portrait!.reference||0)>.92)
 assert(sum/k<4)
 const req={clip:clip().id,revision:p().revision,project:p().id,opts:bare,f:12}
 const plate=await subjectFrame(p(),req)
 assert(plate.stored&&plate.effect)
 for(const op of ['alpha','mosaic','mute','shade','color','neon','blur','repair'] as Operation[]){
   const preview=await subjectPick(p(),{...req,key:plate.key,seed:seed(12),treatment:{...plainTreatment,op}})
   assert(preview.result?.startsWith('data:image/png'))
 }
 stopSubject()
 const [x,y]=circle(18),center=depth*18+4*(y*w+x)
 const color=await spin('color',100)
 assert.deepEqual([...color.pixels.subarray(center,center+4)],[26,220,115,255])
 const back=await spin('mute',100,true)
 assert(back.pixels.subarray(center,center+4).equals(src.subarray(center,center+4)))
 assert(back.pixels[133*4]===back.pixels[133*4+1])
 const low=await spin('repair',60,false,1)
 assert(low.a.portrait?.weak?.some(r=>r.reason==='fill'))
 assert(selectionBytes({w:3840,h:2160,audio:true},a.portrait!)>count*w*h)
 console.log('参考帧不足会标注，精确原声、原有透明度、复用遮罩、局部预览通过')
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(stopSubject)
