import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as f} from 'node:fs'
import {sample,base} from './util'
import {active,makeClip,uid,mediaBy,mainTrack} from '../core/model'
import {apply,validate} from '../core/edit'
import {planChannels,type ChannelRequest} from '../core/channels'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
import {extractChannels} from '../desktop/channels'
import {Job} from '../desktop/jobs'
import {Projects} from '../desktop/projects'
import {render} from '../desktop/render'
async function values(file:string,map='0:a:0',filter='anull'){
 const {stdout}=await ff([...inputArgs(file),'-map',map,'-vn','-af',filter,'-ar','48000','-c:a','pcm_f32le','-f','f32le','pipe:1'])
 return new Float32Array(stdout.buffer,stdout.byteOffset,stdout.byteLength/4)
}
function diff(a:Float32Array,b:Float32Array,start=0,channels=1,ci=0){
 let e=0,actual=0
 for(let i=0;i<a.length;i++){
  const x=a[i],y=b[(i+start)*channels+ci]||0
  e+=(x-y)**2;actual+=x*x
 }
 return Math.sqrt(e/Math.max(actual,1e-16))
}
async function test(){
 const src=await sample(),tmp=await makeTemp()
 try{
   const file=path.join(base,'内嵌音轨.mov')
   await ff([...inputArgs(src[0].path),...inputArgs(src[3].path),'-itsoffset','0.4',...inputArgs(src[3].path),'-map','0:V:0','-map','1:a:0','-map','2:a:0','-c:v','copy','-c:a','pcm_s16le','-ar','48000','-filter:a:0','pan=stereo|c0=c0|c1=0.5*c0','-metadata:s:a:0','handler_name=两支话筒','-metadata:s:a:1','handler_name=环境声','-t','6',file])
   const asset=await probe(file);console.log(asset.streams)
   assert.deepEqual(asset.streams!.map(x=>x.channels),[2,1])
   assert(Math.abs(asset.streams![1].offset-.4)<.002)
   const repo=new Projects(()=>{})
   await repo.create({name:'声道验收',w:640,h:360,fps:30,dir:tmp})
   const job=()=>new Job('channels','提取音轨',()=>{})
   await repo.edit([{op:'import',media:[asset]},{op:'add',asset:asset.id,start:0,len:180}],'多音轨原片',1)
   const c=mainTrack(active(repo.require()),'video').clips[0]
   const x:ChannelRequest={id:c.id,asset:asset.id,choices:[{stream:0,channel:0,pan:-1,role:'voice'},{stream:0,channel:1,pan:1},{stream:1,channel:-1,muted:true}],mute:true,link:true}
   assert.throws(()=>planChannels(repo.require(),{...x,choices:[{stream:0,channel:8}]}),/声道/)
   const abort=job();abort.cancel()
   await assert.rejects(extractChannels(repo,repo.require(),x,abort))
   const {assets,ids}=await extractChannels(repo,repo.require(),x,job())
   const p=repo.require();validate(p)
   const cl=active(p).tracks.flatMap(t=>t.clips)
   assert.equal(cl.length,4);assert(cl[0].muted);assert(cl[0].group&&cl.every(k=>k.group===cl[0].group))
   assert.equal(ids.length,3)
   const [l,r,last]=await Promise.all(assets.map(id=>values(mediaBy(p,id)!.path)))
   const [stereo,late]=await Promise.all([values(file),values(file,'0:a:1')])
   assert.equal(l.length,6*48000);assert.equal(last.length,l.length)
   console.log('左 · 右 · 延迟声道误差',diff(l,stereo,0,2,0),diff(r,stereo,0,2,1),diff(last,late,-19200))
   assert(diff(l,stereo,0,2,0)<.0001&&diff(r,stereo,0,2,1)<.0001)
   assert(diff(last,late,-19200)<.0001)
   const mix=await render(p,{format:'wav',quality:'master',codec:'cpu',subs:true,qc:true},tmp,job())
   const full=await values(mix.file)
   console.log('左右声道复原',diff(full,stereo))
   assert(diff(full,stereo)<.002)
   await repo.restore('undo');assert.equal(repo.require().media.length,1)
   await repo.edit([{op:'trim',id:c.id,start:60,end:135}],'裁剪',repo.require().revision)
   const part=await extractChannels(repo,repo.require(),{...x,choices:[x.choices[2]]},job())
   const audio=await values(mediaBy(repo.require(),part.assets[0])!.path)
   console.log('截选 2.0–4.5 秒',audio.length,diff(audio,late,76800))
   assert.equal(audio.length,120000);assert(diff(audio,late,76800)<.0001)
   const reopened=new Projects(()=>{});await reopened.open(repo.file)
   assert(!reopened.require().media.some(a=>a.offline||a.changed))
   console.log('内嵌音轨、立体声拆分、起点补静音、裁剪、导出混音、撤销与重开通过')
 }finally{await discardTemp(tmp)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
