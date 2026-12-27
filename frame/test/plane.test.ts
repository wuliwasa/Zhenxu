import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as f} from 'node:fs'
import {projection,quadAt,flat,homography,inverseForGL,projectPoint,type Quad} from '../core/pin'
import {buildOutlineTrack,localContour,useMovement} from '../core/outline-flow'
import {type Knot,layer,contour,dot} from '../core/roto'
import {planEdit} from '../agent/cutter'
import {analyzeRoto} from '../desktop/tracking'
import {flowPlane} from '../core/plane-flow'
import {project,active,makeClip,uid,mainTrack} from '../core/model'
import {apply,validate} from '../core/edit'
import {setup,base} from './util'
import {Job} from '../desktop/jobs'
import {discardTemp,makeTemp,ff} from '../desktop/system'
import {analyzePlane} from '../desktop/tracking'
import {commitPlane} from '../core/plane'
import {render} from '../desktop/render'
import {inputArgs,probe} from '../desktop/media'
const w=480,h=270,count=75,anchor=33
const truth=(f:number)=>{
 const t=f/(count-1)
 const a=.026*Math.sin(5.25*t),co=Math.cos(a),si=Math.sin(a)
 const q=projection(1.58,13*t-9,25*t-13,2.8)
 return [0,2,4,6].flatMap(i=>{
   const x=(q[i]-.5)*.58*(1+t*.07),y=(q[i+1]-.5)*.65*(1+t*.07)
   return [.34+t*.29+x*co-y*si*h/w,.48+.065*Math.sin(t*4.8)+y*co+x*si*w/h]
 })
}
function fixture(){
 const bytes=Buffer.alloc(w*h*count,25)
 for(let i=0;i<count;i++){
   const q=truth(i),inv=inverseForGL(q)
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
     const dx=x/w,dy=y/h,d=inv[2]*dx+inv[5]*dy+inv[8]
     const u=(inv[0]*dx+inv[3]*dy+inv[6])/d,v=(inv[1]*dx+inv[4]*dy+inv[7])/d
     if(u<0||u>1||v<0||v>1)continue
     const cell=(Math.floor(23*u)*97+Math.floor(16*v)*13)%51
     const value=60+115*(.5+.5*Math.sin(u*27.7+v)*Math.cos(v*19))+40*Math.sin(cell*5.674)
     bytes[(i*h+y)*w+x]=(i>=41&&i<55&&x>=227&&x<269&&y>116?183:value)
   }
 }
 return bytes
}
async function test(){
 setup()
 const bytes=fixture(),frames=Array.from({length:count},(_,i)=>i)
 assert.throws(()=>flowPlane(new Uint8Array(2*w*h),w,h,[0,1],0,truth(0)),/纹理/)
 const start=performance.now()
 const out=flowPlane(bytes,w,h,frames,anchor,truth(anchor))
 const error=(q:Quad,z:Quad)=>Math.max(...[0,2,4,6].map(i=>Math.hypot(w*(q[i]-z[i]),h*(q[i+1]-z[i+1]))))
 const err=out.map(k=>error(k.q,truth(k.f)))
 console.log('75 帧光流耗时',Math.round(performance.now()-start),'ms','最大误差',Math.max(...err),'均值',err.reduce((a,b)=>a+b)/count)
 console.log(out.filter((_,i)=>i%10===0).map(k=>[k.f,k.used,k.method,k.confidence.toFixed(2),err[k.f].toFixed(2)]))
 assert(Math.max(...err)<4)
 const lost=bytes.slice()
 const copy=Buffer.from(lost);copy.fill(32,w*h*66)
 const bad=flowPlane(copy,w,h,frames,anchor,truth(anchor))
 assert(bad.slice(66).every(k=>k.confidence===0&&k.method==='hold'))
 const tmp=await makeTemp()
 try{
   const file=path.join(base,'平面测试.mp4')
   const input=path.join(tmp,'plain.yuv')
   await f.writeFile(input,bytes)
   await ff(['-f','rawvideo','-video_size',w+'x'+h,'-framerate','30','-pix_fmt','gray','-i',input,'-c:v','libx264','-crf','12','-pix_fmt','yuv420p','-threads','3',file])
   await f.writeFile(path.join(base,'参考面.json'),JSON.stringify({anchor,q:truth(anchor),first:truth(0),last:truth(count-1)}))
   const p=project('平面贴图',w,h,30),s=active(p)
   const plate=await probe(file)
   const art=path.join(tmp,'art.png')
   await ff(['-f','lavfi','-i','color=c=red:s=240x134,drawgrid=width=40:height=28:thickness=2:color=white','-frames:v','1','-threads','1',art])
   const graphic=await probe(art);p.media.push(plate,graphic)
   const bg=makeClip(plate,0,30,{len:count}),fg=makeClip(graphic,0,30,{len:count,fit:'stretch'})
   s.tracks[1].clips.push(fg);s.tracks[2].clips.push(bg)
   const job=()=>new Job('plane','平面跟踪',()=>{})
   const coords=(q:Quad)=>[0,2,4,6].map(i=>dot(q[i],q[i+1]))
   const region=layer('屏幕',coords(truth(anchor)),'add',anchor)
   const lost=flowPlane(copy,w,h,frames,anchor,truth(anchor),undefined,{nodes:region.keys[0].nodes,flex:false})
   assert(lost.slice(66).every(k=>k.method==='hold'&&k.nodes?.length===4))
   const res=buildOutlineTrack(bg,lost,anchor,1,w,h,false,0,count)
   assert(res.warnings.includes(68))
   for(const flex of [false,true]){
       const {outline}=await analyzeRoto(p,s,bg.id,anchor,region,'both',flex,job())
       const replacement=useMovement(region,outline,bg.len)
       const motion=frames.map(i=>error(contour(replacement,i).flatMap(k=>k.slice(0,2)),truth(i)))
       console.log(flex?'局部形变':'平面轮廓',outline.keys.length,'个轮廓帧，误差',Math.max(...motion),outline.warnings.length,'需复核')
       assert(Math.max(...motion)<5)
       const crop={...bg,flipX:true,flipY:true,crop:{l:.02,t:.04,r:.1,b:.08}}
       const local=localContour(crop,coords(truth(anchor)),true)
       const other={...s,tracks:[{...s.tracks[2],clips:[crop]}]}
       const partial=await analyzeRoto(p,other,bg.id,anchor,layer('局部蒙版',local),'before',flex,job())
       assert(partial.outline.hi===anchor+1)
       const mapped=localContour(crop,partial.outline.keys[0].nodes)
       assert(error(mapped.flatMap(k=>k.slice(0,2)),truth(0))<5)
   }
   const choice=await planEdit(p,{mode:'auto',prompt:'给选中的片段加分层蒙版，矩形里挖一个圆孔，孔从左向右移动，羽化2%。',selected:[bg.id],ids:[]})
   const created=choice.s.tracks[2].clips[0]
   assert.equal(created.roto?.length,2);assert.equal(created.roto![1].mode,'cut')
   assert.equal(created.roto![1].feather,.02);assert.equal(created.roto![1].keys.length,2)
   assert.equal(created.mask.shape,'none')
   bg.roto=[region]
   const result=await planEdit(p,{mode:'auto',prompt:'跟踪选中镜头的分层蒙版，使用局部形变。',frame:anchor,selected:[bg.id],ids:[]})
   assert(result.s.tracks[2].clips[0].roto![0].keys.length>5)
   console.log('Agent 分层蒙版',result.notes)
   delete bg.roto
   const {plane}=await analyzePlane(p,fg.id,bg.id,anchor,truth(anchor),job())
   fg.pins=commitPlane(fg,[],plane)
   const bounds=frames.map(i=>error(quadAt(fg.pins,i),truth(i)))
   console.log('压缩画面',plane.keys.length,'关键帧',plane.missed.length,'需复核',Math.max(...bounds),'px')
   assert(Math.max(...bounds)<4)
   validate(p)
   const outFile=await render(p,{format:'mp4',quality:'master',codec:'cpu',subs:true,qc:true,name:'贴图'+uid()},tmp,job())
   const {stdout}=await ff([...inputArgs(outFile.file),'-f','rawvideo','-pix_fmt','rgb24','pipe:1'])
   assert.equal(stdout.length,3*h*w*count)
   for(let i=0;i<count;i++){
     const [x,y]=projectPoint(homography(truth(i)),.26,.34)
     const pos=3*(w*(h*i+Math.round(y*h))+Math.round(x*w))
     assert(stdout[pos]>190&&stdout[pos+1]<45,'叠加图案位置不匹配 '+i)
   }
   bg.flipX=true
   const flip=(q:Quad)=>[2,0,6,4].flatMap(k=>[1-q[k],q[k+1]])
   const mirror=await analyzePlane(p,fg.id,bg.id,anchor,flip(truth(anchor)),job())
   assert(Math.max(...frames.map(i=>error(quadAt(mirror.plane.keys,i),flip(truth(i)))))<4)
   console.log('移动平面、透视变形、局部遮挡、纯色、失跟冻结、镜像与真实渲染通过')
 }finally{await discardTemp(tmp)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
