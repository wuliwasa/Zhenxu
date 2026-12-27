import assert from 'node:assert/strict'
import path from 'node:path'
import {sample,base} from './util'
import {Job,Jobs} from '../desktop/jobs'
import {ff,exists} from '../desktop/system'
import {Media,probe,inputArgs} from '../desktop/media'
import {Projects} from '../desktop/projects'
import {commitPortrait,previewPortrait} from '../desktop/portrait'
import {defaultPortrait,portraitPlan,lens} from '../core/portrait'
import {active,mainTrack,mediaBy,uid} from '../core/model'
import {validate} from '../core/edit'
import {steadyDefault,validSteady,imageMatrix,type MotionSample} from '../core/steady'
import {runAgent} from '../agent/director'
async function alpha(file:string,x:number,y:number,w:number){
 const {stdout}=await ff([...inputArgs(file),'-frames:v','1','-an','-vf','format=rgba,alphaextract','-threads','1','-pix_fmt','gray','-f','rawvideo','pipe:1'])
 assert(stdout.length>=w*(y+1))
 return stdout[w*y+x]
}
async function main(){
 const media=await sample(),repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),m=new Media(repo,jobs,()=>{})
 const b=path.join(base,'../check-portraits/astronaut.png')
 const still=await exists(b)?await probe(b):undefined
 if(still)media.push(still)
 await repo.create({name:'人像测试 '+uid(),w:640,h:360,fps:30})
 const p=()=>repo.require(),s=()=>active(p()),v=()=>mainTrack(s(),'video').clips
 const j=()=>new Job('portrait','离线提取',()=>{})
 await repo.edit([{op:'import',media},{op:'add',asset:media[0].id,offset:1.3,len:17},...(still?[{op:'add',asset:still.id,start:17,len:20}]:[])],'开始',p().revision)
 const params=(i:number,invert=false)=>({clip:v()[i].id,options:{...defaultPortrait,quality:256 as const,invert}})
 if(still){
   const img=await previewPortrait(p(),params(1))
   assert(img.area>.32&&img.area<.76&&!img.short)
   await commitPortrait(repo,m,p(),params(1),j())
   const a=mediaBy(p(),v()[1].asset)!
   assert(a.portrait&&a.alpha)
   const face=await alpha(a.path,225,130,512),bg=await alpha(a.path,470,40,512)
   console.log('静态正确区域',img.area,face,bg);assert(face>250&&bg<3)
   await commitPortrait(repo,m,p(),params(1,true),j())
   const inv=mediaBy(p(),v()[1].asset)!
   assert((await alpha(inv.path,225,130,512))<4)
   await commitPortrait(repo,m,p(),{...params(1),reset:true},j());assert.equal(v()[1].asset,still.id)
 }
 const original=mediaBy(p(),v()[0].asset)!
 const steady={...steadyDefault,path:{hash:original.sample!,first:.1,rate:30,aspect:original.w/original.h,rows:Array.from({length:95},(_,i):MotionSample=>[Math.sin(i*.3)*.02,Math.cos(i*.31)*.03,.001,0,1,0])}}
 await repo.edit([{op:'set',id:v()[0].id,patch:{steady}}],'加入相机轨迹',p().revision)
 const pathBefore=Array.from({length:17},(_,i)=>imageMatrix(v()[0],i,30))
 const cancelled=j(),rev=p().revision
 const interrupted=commitPortrait(repo,m,p(),params(0),cancelled)
 setTimeout(()=>cancelled.cancel(),330)
 await assert.rejects(interrupted,/取消/);assert.equal(rev,p().revision)
 const opts=portraitPlan(p(),v()[0],30,params(0).options)
 const start=Date.now()
 await commitPortrait(repo,m,p(),params(0,true),j())
 const copy=mediaBy(p(),v()[0].asset)!
 console.log('动态验收',opts.options,copy.duration,copy.codec,copy.size,Date.now()-start)
 assert(copy.audio&&copy.alpha&&copy.portrait)
 assert(v()[0].steady&&validSteady(v()[0].steady!,copy))
 assert(v()[0].steady!.path.first<0)
 const error=Math.max(...pathBefore.map((row,i)=>Math.max(...imageMatrix(v()[0],i,30).map((x,k)=>Math.abs(x-row[k])))))
 console.log('抠像副本稳像轨迹最大误差',error)
 assert(error<1e-7)
 assert(Math.abs(copy.duration-17/30)<.002)
 const pcm=async(a:string,off:number)=>(await ff(['-ss',''+off,...inputArgs(a),'-map','0:a:0','-ar','24000','-ac','1','-vn','-t','0.55','-f','s16le','pipe:1'])).stdout
 const x=await pcm(original.path,1.3),y=await pcm(copy.path,0)
 let mse=0
 for(let i=256;i+256<Math.min(x.length,y.length);i+=2)mse+=(x.readInt16LE(i)-y.readInt16LE(i))**2
 console.log('原声均方误差',mse/(x.length/2));assert(mse/(x.length/2)<2)
 const source=lens(new Map(p().media.map(a=>[a.id,a])),copy)
 assert.equal(source.root?.id,original.id)
 assert(Math.abs(source.toSource(3/30)-1.4)<.001)
 await repo.edit([{op:'split',id:v()[0].id,frame:6}],'分切',p().revision)
 const i=v().findIndex(c=>c.start===6)
 await commitPortrait(repo,m,p(),{...params(i),reset:true},j())
 assert.equal(v()[i].asset,original.id)
 assert(validSteady(v()[i].steady!,original))
 assert(Math.abs(v()[i].steady!.path.first-.1)<1e-7)
 assert(Math.abs(v()[i].offset-1.5)<.001)
 validate(p())
 if(still&&process.env.ZX_SKIP_AGENT!=='1'){
   const c=v().find(q=>q.asset===still.id)!
   const r=await runAgent(repo,m,{prompt:'对选中片段进行人像抠像，保留人物。',mode:'auto',ids:[still.id],selected:[c.id],useAI:false,export:true},{maxFrames:4,language:'auto'},j())
   console.log(r.message,r.notes)
   assert(v().some(c=>mediaBy(p(),c.asset)?.portrait?.source===still.id))
   validate(p())
 }
}
main().catch(err=>{console.error(err);process.exitCode=1})
