import {setup,base,fixtures} from './util'
import {makeClip,project,active,mainTrack,uid,track,newKey} from '../core/model'
import {insertAdjustment} from '../core/layers'
import {apply,validate,sliceClip,rescale} from '../core/edit'
import {bank,controls,freshEffect,lensAt,lensPoint,validOptics,valuesAt,cutOptics,optical} from '../core/optics'
import {Job} from '../desktop/jobs'
import {render,frame} from '../desktop/render'
import {graph,chunks} from '../desktop/graph'
import {ff,makeTemp,discardTemp,cfg,children,pipeInput,run} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
import {promises as fs} from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

async function test(){
 setup()
 const w=640,h=360,fps=30,len=12,n=w*h
 const dir=await makeTemp()
 try{
 const pattern=path.join(dir,'特效亮度与色彩.mkv')
 await ff(['-f','lavfi','-i',`testsrc2=s=${w}x${h}:r=${fps},drawbox=270:40:36:21:white:fill,drawbox=0:240:600:70:black:fill,format=yuv444p10le`,'-frames:v',String(len),'-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:v','ffv1',pattern])
 const a=await probe(pattern),p=project('镜头特效',w,h,fps),s=active(p),v=mainTrack(s,'video')
 p.media=[a]
 const c=makeClip(a,0,fps,{len})
 v.clips=[c]
 const raw=async(lo=0,hi=len,deep=true,alpha=false,signal?:AbortSignal)=>{
   validate(p)
   const input=await graph({p,seq:s,w,h,subs:true,alpha,video:true,audio:false,fullChroma:true,deep},lo,hi,dir,'test')
   if(process.env.ZX_LIGHT_LOG)for(const file of (await fs.readdir(dir)).filter(x=>x.endsWith('.ffgraph')))console.log(file,await fs.readFile(path.join(dir,file),'utf8'))
   const b=(await ff([...input,'-threads','1','-fps_mode','passthrough','-f','rawvideo','-pix_fmt',alpha?'rgba':'rgb24','pipe:1'],{signal,cwd:dir,timeout:35000,max:80*1024*1024})).stdout
   assert.equal(b.length,(hi-lo)*n*(alpha?4:3))
   return b
 }
 const original=await raw(0,1)
 const diff=(a:Buffer,b:Buffer)=>{let sum=0;for(let i=0;i<a.length;i++)sum+=Math.abs(a[i]-b[i]);return sum/a.length}
 const delta:Record<string,number>={}
 for(const k of process.env.ZX_LIGHT_LOG?[]:bank){
   const x=freshEffect(k)
   assert(validOptics([x],len))
   c.optics=[x]
   const frame=await raw(0,1)
   const error=delta[k]=+diff(frame,original).toFixed(4)
   console.log('检查',optical[k].label,error)
   assert(error>.08,k+' 没有改变测试画面')
 }
 console.log('全部特效',Object.keys(delta).length)
 const anim=freshEffect('flare')
 anim.keys={0:[{f:0,v:0,ease:[0,1]},{f:11,v:100}],1:[{f:0,v:10,ease:[.67,1]},{f:9,v:90}],2:[{f:0,v:50,ease:'hold'},{f:6,v:30}]}
 anim.local=1
 c.optics=[anim,freshEffect('handheld'),freshEffect('bloom')]
 const inside=lensPoint(anim,0,4,lensAt(anim,0,4))
 for(let f=0;f<len;f++)assert(Math.abs(lensAt(inside,0,f)-lensAt(anim,0,f))<1e-5)
 for(let i=0;i<11;i++)for(let j=i+1;j<=12;j++){
   const arr=cutOptics([anim],i,j-i)
   assert(validOptics(arr,j-i))
   for(let f=i;f<j;f++)for(let k=0;k<3;k++)assert(Math.abs(lensAt(arr[0],k,f-i)-lensAt(anim,k,f))<1e-5)
 }
 const all=await raw()
 const still=await raw(7,8)
 assert(diff(still,all.subarray(7*3*n,8*3*n))<.02)
 const stillFrame=apply(p,[{op:'freeze',id:c.id,frame:7,len:3}]).p
 const hold=mainTrack(active(stillFrame),'video').clips.find(x=>x.freeze)!
 assert.equal(hold.optics![0].v[0],lensAt(anim,0,7))
 assert.equal(hold.optics![1].at,7)
 assert(hold.optics!.every(e=>e.fixed&&!e.keys))
 v.clips=[{...hold,start:0}]
 const fixed=await raw(0,3)
 assert(diff(fixed.subarray(0,3*n),still)<.02)
 assert(diff(fixed.subarray(0,3*n),fixed.subarray(6*n))<.02)
 v.clips=Array.from({length:23},(_,j)=>({...c,id:uid(),start:j*len}))
 const plan=chunks(s,0,23*len)
 assert(plan.every(([a,b])=>b-a<=4*len))
 assert.equal(plan.at(-1)![1],23*len)
 v.clips=[c]
 const l=sliceClip(c,0,6,fps),r=sliceClip(c,6,12,fps,uid())
 v.clips=[l,r]
 const both=await raw()
 console.log('切开前后',diff(all,both))
 assert(diff(all,both)<.02)
 rescale(r,2)
 assert(validOptics(r.optics,12))
 v.clips=[c]
 cfg.hardware=false
 const soft=await raw(7,8)
 cfg.hardware=true
 console.log('独显与 WARP 软件渲染差值',diff(still,soft))
 assert(diff(still,soft)<3)
 const paused=await frame(p,7,h,undefined,s,true,true,true,true)
 assert.equal(paused[24],16)
 const task=()=>new Job('export','镜头特效验收',()=>{})
 const out=async()=>{
  const result=await render(p,{format:'mp4',quality:'master',codec:'cpu',subs:true,qc:true,name:'特效 '+uid()},dir,task())
  const live=await probe(result.file)
  assert(Math.abs(live.duration-.4)<.01)
  return live
 }
 const encoded=await out()
 assert.equal(encoded.w,w)
 console.log('整段成片',encoded.duration,encoded.codec)

 const adjust=insertAdjustment(s,0,len)
 adjust.optics=[freshEffect('dual'),freshEffect('swirl')]
 const pair=await raw()
 assert(diff(pair,all)>10)
 const overlay=insertAdjustment(s,0,len)
 overlay.optics=[freshEffect('leak')]
 const more=await raw()
 assert(diff(pair,more)>1)
 const eight=await raw(1,4,false)
 overlay.keys=[newKey(overlay,0)]
 adjust.keys=[newKey(adjust,0)]
 const uncut=await raw()
 const withBacking=await raw(1,4,false)
 assert.equal(diff(uncut,more),0)
 assert.equal(diff(eight,withBacking),0)
 console.log('完整覆盖与底图混合逐像素核对，8 位和 10 位偏差为零')
 overlay.keys=[];adjust.keys=[]
 console.log('调整层和两层叠加',diff(pair,all),diff(pair,more))
 c.opacity=.42;c.scale=.7
 const alpha=await raw(3,4,true,true)
 assert.equal(alpha[3],0)
 assert(Math.abs(alpha[Math.floor(n/2+w/2)*4+3]-107)<4)
 c.opacity=1;c.scale=1
 const row=s.tracks.find(t=>t.clips.includes(overlay))!
 const matte=track('video','特效可见区域')
 matte.clips=[makeClip(a,0,fps,{len,scale:.5})]
 matte.hidden=true;s.tracks.unshift(matte)
 row.matte={source:matte.id,mode:'alpha'}
 const masked=await raw(0,1)
 const rawStart=pair.subarray(0,n*3)
 const sampleMid=(a:Buffer)=>a.subarray((n/2+w*.3)*3,(n/2+w*.7)*3)
 console.log('带遮罩的调整层 内外差值',diff(sampleMid(masked),sampleMid(rawStart)),diff(masked.subarray(0,200),rawStart.subarray(0,200)))
 assert(diff(masked.subarray(0,200),rawStart.subarray(0,200))<1)
 assert(diff(sampleMid(masked),sampleMid(rawStart))>.5)
 const low=s.tracks.find(t=>t.clips.includes(adjust))!
 low.matte={source:matte.id,mode:'luma'}
 const many=await raw(0,3)
 assert.equal(many.length,3*3*n)
 const nested=(await fs.readdir(dir)).filter(x=>x.endsWith('.ffgraph')&&x.startsWith('test-light'))
 assert.equal(nested.length,2)
 const programs=await Promise.all(nested.map(x=>fs.readFile(path.join(dir,x),'utf8')))
 assert.equal(programs.filter(x=>x.includes('trackMask')).length,1)
 delete low.matte
 delete row.matte
 const cancelled=new AbortController()
 const attempt=raw(0,len,false,false,cancelled.signal)
 setTimeout(()=>cancelled.abort(),160)
 await assert.rejects(attempt,/取消/)
 assert.equal(children.size,0)
 console.log('取消任务后子进程',children.size)
 const sound=path.join(dir,'同期声.mkv')
 await ff([...inputArgs(pattern,a),'-i',path.join(fixtures,'04 声音.wav'),'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','pcm_s16le','-t','0.4',sound])
 const spoken=await probe(sound)
 p.media.push(spoken);c.asset=spoken.id;c.muted=false
 assert((await out()).audio)
 overlay.hidden=true;adjust.hidden=true
 assert((await out()).audio)
 const image=path.join(dir,'阶梯.png')
 await ff(['-f','lavfi','-i',`color=s=${w}x${h}:r=${fps},format=yuv444p10le,geq=lum='64+X':cb=512:cr=512`,'-pix_fmt','rgb48le','-frames:v','1','-threads','1',image])
 const ramp=await probe(image);p.media.push(ramp)
 c.asset=ramp.id;c.muted=true;c.optics=[freshEffect('leak')]
 const motion=await raw(0,6)
 assert(diff(motion.subarray(0,n*3),motion.subarray(5*n*3))>.2)
 c.optics=[freshEffect('bleach',[10,0,0,0])]
 const input=await graph({p,seq:s,w,h,video:true,audio:false,deep:true,fullChroma:true,subs:true},0,1,dir,'deep')
 const pixels=(await ff([...input,'-f','rawvideo','-pix_fmt','yuv444p10le','pipe:1'],{cwd:dir})).stdout
 const distinct=new Set(Array.from({length:w},(_,i)=>pixels.readUInt16LE(i*2))).size
 console.log('640 级测试阶梯，经特效后保留',distinct,'级')
 assert(distinct>490)
 await assert.rejects(ff(['-f','rawvideo','-s','40x20','-i',pipeInput(async()=>{throw Error('解码器测试错误')}),'-f','null','-'],{quiet:true}),/解码器测试错误/)
 assert.equal(children.size,0)
 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
