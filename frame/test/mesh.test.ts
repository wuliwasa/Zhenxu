import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as f} from 'node:fs'
import {sample} from './util'
import {Job,Jobs} from '../desktop/jobs'
import {makeTemp,discardTemp,ff,children} from '../desktop/system'
import {probe,inputArgs,Media} from '../desktop/media'
import {Projects} from '../desktop/projects'
import {commitMesh,meshPreview,sameDeform} from '../desktop/deform'
import {active,primaryInput,mainTrack,mediaBy,uid,type Asset} from '../core/model'
import {apply,validate} from '../core/edit'
import {lens} from '../core/portrait'
import {contains,MeshSolver,triangleOrder} from '../core/mesh-solver'
import {meshPin,createMesh,pinPose,poseAtPin,silhouette,paint,validMesh,resizeMesh} from '../core/mesh'
import {meshFrame,meshPlan,poseTime} from '../core/deform'
function solve(){
 for(const aspect of [16/9,9/16,1,2.34,.28]){
   for(const count of [8,22,46]){
     const m=createMesh(aspect,count)
     const pin=meshPin(.5,.5,'中心')
     const target=pinPose(pin,1,{x:.52,y:.48})
     const area=paint(m,.25,.25,1,'stiff')
     area.pins=[meshPin(.18,.16,'固定'),target]
     assert(validMesh(area))
     const solver=new MeshSolver(area,aspect)
     const final=solver.solve(1)
     assert.deepEqual(solver.solve(0).positions,solver.rest)
     assert(final.positions.every(Number.isFinite)&&final.residual*3840<1&&final.flips===0)
     assert.deepEqual(solver.solve(1).positions,final.positions)
     const step=poseAtPin(target,.5)
     assert(Math.abs(step.x-.51)<1e-6&&Math.abs(step.y-.49)<1e-6)
     assert.equal(poseAtPin(pinPose(target,0,{ease:'hold'}),.96).x,.5)
     const conflict=structuredClone(area)
     conflict.pins.push({...pinPose(pin,1,{x:.91,y:.9}),id:uid()})
     assert(new MeshSolver(conflict,aspect).solve(1).residual>.15)
     const hidden=paint(m,.5,.5,.6,'omit')
     assert(!contains(hidden,.5,.5))
     assert.throws(()=>new MeshSolver({...hidden,pins:[pin]},aspect),/没有网格/)
     assert(validMesh(resizeMesh(area,aspect,24)))
   }
 }
 const raw=new Uint8ClampedArray(40*40*4)
 raw[(40*21+21)*4+3]=255
 const m=silhouette(createMesh(1,10),raw,40,40)
 assert.equal(m.cells.filter(n=>!(n&8)).length,9)
 assert.equal(triangleOrder(m).length,54)
 assert.equal(triangleOrder(paint(m,.55,.55,0,'front')).at(-6),60)
 assert.equal(triangleOrder(paint(m,.55,.55,0,'behind'))[0],60)
 assert(!validMesh({...m,pins:[meshPin(.5,.5,'无效')],cells:m.cells.map(()=>6)}))
 console.log('网格求解、约束、前后绘制、插值、重复定位与轮廓检查通过')
}
async function frame(a:Asset,n:number){
 const {stdout}=await ff([...inputArgs(a.path,a),'-map','0:V:0','-an','-vf','select=eq(n\\,'+n+'),format=rgba64le','-frames:v','1','-threads','2','-pix_fmt','rgba64le','-f','rawvideo','pipe:1'],{max:a.w*a.h*8+128})
 assert.equal(stdout.length,a.w*a.h*8)
 return stdout
}
async function channels(a:Asset,i:number){
 const {stdout}=await ff([...inputArgs(a.path,a),'-map','0:a:'+i,'-vn','-af','aresample=48000:first_pts=0','-f','s16le','pipe:1'])
 return stdout
}
async function main(){
 solve()
 const media=await sample(),dir=await makeTemp()
 const file=path.join(dir,'双路测试.mov')
 await ff([...inputArgs(media[0].path),...inputArgs(media[3].path),'-itsoffset','0.4',...inputArgs(media[3].path),'-map','0:V:0','-map','1:a:0','-map','2:a:0','-vf','scale=512:288','-c:v','libx264','-c:a','pcm_s16le','-ar','48000','-filter:a:0','pan=stereo|c0=c0|c1=0.5*c0','-metadata:s:a:0','handler_name=对白','-metadata:s:a:1','handler_name=环境声','-t','4',file])
 const a=await probe(file)
 const stillFile=path.join(dir,'高位深 透明.png')
 // A known 16-bit technical pattern with a coloured island and transparent surround.
 const bytes=Buffer.alloc(320*180*8)
 for(let y=20;y<160;y++)for(let x=20;x<300;x++){
   const i=(y*320+x)*8
   bytes.writeUInt16LE(x*137,i);bytes.writeUInt16LE(y*231,i+2);bytes.writeUInt16LE((x*139+y*987)%65536,i+4)
   bytes.writeUInt16LE(x===20?47053:65535,i+6)
 }
 await ff(['-f','rawvideo','-s','320x180','-pix_fmt','rgba64le','-i','pipe:0','-frames:v','1','-c:v','png','-pix_fmt','rgba64be',stillFile],{input:bytes})
 const still=await probe(stillFile)
 const repo=new Projects(()=>{}),queue=new Jobs(()=>{}),m=new Media(repo,queue,()=>{})
 const p=()=>repo.require(),s=()=>active(p()),v=()=>mainTrack(s(),'video').clips
 const job=()=>new Job('deform','测试',()=>{})
 await repo.create({name:'网格测试 '+uid(),w:640,h:360,fps:30,dir})
 await repo.edit([{op:'import',media:[a,still]},{op:'add',asset:a.id,start:0,len:24,offset:.25},{op:'add',asset:still.id,start:30,len:30}],'创建',p().revision)
 const build=(i:number)=>{
   const {options:o}=meshPlan(p(),v()[i],30)
   const mesh=o.mesh
   return {project:p().id,revision:p().revision,clip:v()[i].id,mesh:{...mesh,pins:[meshPin(.3,.3,'左',o.first),pinPose(meshPin(.5,.5,'弯曲',o.first),o.first+.5,{x:.55,y:.48})]}}
 }
 const reset=(i:number)=>({...build(i),reset:true})
 const a1=await meshPreview(p(),{clip:v()[0].id,asset:a.id,time:.25})
 assert.equal(a1[1],80)
 const first=build(0)
 const j=job()
 const promise=commitMesh(repo,m,p(),first,j)
 setTimeout(()=>j.cancel(),55)
 await assert.rejects(promise,/取消/)
 assert.equal(v()[0].asset,a.id)
 const before=Date.now()
 const out=await commitMesh(repo,m,p(),first,job())
 const b=mediaBy(p(),v()[0].asset)!
 assert(b.deform&&b.alpha&&b.kind==='video'&&!primaryInput(b))
 console.log('原尺寸与音轨',out,b.codec,b.pixelFormat,b.w,b.h,b.streams,b.deform.report,Date.now()-before)
 assert(b.deform.first===.25&&v()[0].offset===0&&b.streams?.length===2&&b.deform.count===24)
 assert.deepEqual(b.streams.map(a=>a.channels),[2,1])
 for(const [i,channelsN] of [2,1].entries()){
   const x=await channels(a,i),y=await channels(b,i)
   assert.equal(y.length,38400*channelsN*2)
   const slice=x.subarray(12000*channelsN*2,(12000+38400)*channelsN*2)
   assert(slice.equals(y),'声音与原片失去同步 '+i)
 }
 const tree=lens(new Map(p().media.map(a=>[a.id,a])),b)
 assert.equal(tree.root?.id,a.id)
 assert(Math.abs(tree.toSource(.5)-.75)<1e-6&&Math.abs(tree.fromSource(.75)-.5)<1e-6)
 await assert.rejects(commitMesh(repo,m,p(),first,job()),/工程已变化/)
 assert.throws(()=>apply(p(),[{op:'deform',id:v()[0].id,before:b.id,asset:a.id,offset:.25,reset:true}]),/素材已发生变化|不支持/)
 const bad=structuredClone(p());bad.media.find(a=>a.id===b.id)!.deform!.source=b.id
 assert.throws(()=>validate(bad),/引用/)
 const again=meshPlan(p(),v()[0],s().fps)
 assert(sameDeform(b,again.options))
 await commitMesh(repo,m,p(),build(1),job())
 const anim=mediaBy(p(),v()[1].asset)!
 assert(anim.deform&&anim.kind==='video'&&!anim.audio&&anim.deform.count===30&&anim.alpha)
 const one=await frame(anim,0),half=await frame(anim,15)
 const source=await frame(still,0)
 let diff=0,max=0
 for(let i=0;i<one.length;i+=2){const error=Math.abs(one.readUInt16LE(i)-source.readUInt16LE(i));if(error)diff++;max=Math.max(max,error)}
 console.log('透明源原位偏差',diff,max,'运动中心',half.readUInt16LE((86*320+176)*8))
 assert(diff===0&&max===0&&one.equals(bytes))
 assert(Math.abs(half.readUInt16LE((86*320+176)*8)/137-160)<2&&!half.equals(one))
 await repo.edit([{op:'split',id:v()[0].id,frame:6},{op:'split',id:v()[1].id,frame:42}],'裁切',p().revision)
 const i=v().findIndex(k=>k.start===6),k=v().findIndex(k=>k.start===42)
 const n=meshPlan(p(),v()[k],s().fps)
 assert(Math.abs(n.options.first-.4)<1e-6&&n.options.count===18)
 assert.equal(meshFrame(n.options,poseTime(n.options,3,30,1),30,1),3)
 await commitMesh(repo,m,p(),{...build(k),mesh:n.options.mesh},job())
 const shortened=await frame(mediaBy(p(),v()[k].asset)!,3)
 assert(shortened.equals(half),'图片剪短后移动相位错误')
 await commitMesh(repo,m,p(),reset(i),job())
 assert.equal(v()[i].asset,a.id);assert(Math.abs(v()[i].offset-.45)<1e-6)
 await commitMesh(repo,m,p(),reset(k),job())
 assert.equal(v()[k].asset,still.id);assert.equal(v()[k].offset,0)
 await repo.edit([{op:'set',id:v()[i].id,patch:{freeze:true,muted:true}}],'定格',p().revision)
 await commitMesh(repo,m,p(),build(i),job())
 const held=mediaBy(p(),v()[i].asset)!
 assert(!v()[i].freeze&&held.deform?.held!=null&&!held.audio)
 await commitMesh(repo,m,p(),reset(i),job())
 assert(v()[i].freeze&&v()[i].muted&&Math.abs(v()[i].offset-.45)<1e-6)
 validate(p())
 console.log('取消、双轨同步、16 位静图动画、裁切续接与定格还原通过')
}
main().catch(e=>{console.error(e);process.exitCode=1})
