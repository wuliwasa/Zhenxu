import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as f} from 'node:fs'
import {setup,root} from './util'
import {type Program,validStage,vector,pose,emitter,sample,keyOn,retimeLayer} from '../core/stage'
import {strokePath,pointOn,sections} from '../core/vector-draw'
import {particles} from '../core/particles'
import {uid,project,active} from '../core/model'
import {apply} from '../core/edit'
import {buildVisual,artOps} from '../desktop/stage'
import {ff} from '../desktop/system'
import {frame,render} from '../desktop/render'
import {Job} from '../desktop/jobs'

async function test(){
 setup()
 const p=project('动效输出',640,360,30),dir=path.join(root,'动效-'+uid()),ctl=new AbortController()
 const w=640,h=360,count=61
 await f.mkdir(dir,{recursive:true})
 const d:Program={version:1,name:'绘线',w,h,frames:count,fps:30,layers:[
   vector(count,'line',{w:1200,weight:24,stroke:'#f8b94c',keys:[pose(0,{end:0}),pose(60)]})
 ]}
 assert(validStage(d));assert(!validStage({...d,frames:5}));assert(!validStage({...d,w:Infinity}))
 const free=vector(61)
 const curve=strokePath(free)
 let lengths:number[]=[]
 for(let i=0;i<200;i++){
    const [x,y]=pointOn(curve,i/200),[a,b]=pointOn(curve,(i+1)/200)
    lengths.push(Math.hypot(x-a,y-b))
 }
 assert(Math.min(...lengths)>.97*Math.max(...lengths))
 assert.deepEqual(sections(.75,.25,0),[[.75,1],[0,.25]])
 const k=vector(61,'ellipse',{keys:[pose(0,{x:0,ease:[.04,.74]}),pose(60,{x:1})]})
 const added=keyOn(k,31)
 for(let i=0;i<=60;i++)assert(Math.abs(sample(k.keys,i).x-sample(added,i).x)<.0001)
 assert.equal(retimeLayer(k,21).keys[1].f,20)
 const em=emitter(61,'spark',{area:'point',count:5,burst:true,life:5,speed:0,gx:0,gy:600,drag:0,noise:0,depth:0,fadeIn:0})
 const before=particles(em,1920,1080,30,30)
 assert.equal(before[0].y,840)
 const land=particles({...em,bounce:.6},1920,1080,51,30)
 assert(land[0].y>800&&land[0].y<1080)
 assert.deepEqual(particles(em,1920,1080,30,30),before)
 const t=performance.now()
 const file=path.join(dir,'动效.zxproj')
 const a=await buildVisual(file,d,ctl.signal,()=>{},()=>{})
 console.log('矢量动画',a.path,Math.round(performance.now()-t)+'ms')
 assert.equal(a.alpha,true);assert.equal(a.duration.toFixed(3),(count/30).toFixed(3))
 const created=apply(p,[{op:'import',media:[a]},...artOps(p,a,0)],'本机','线条',true,true)
 const current=created.p
 const result=await render(current,{format:'mov',quality:'master',codec:'prores4444',subs:true,qc:true,alpha:true},dir,new Job('export','透明',()=>{}))
 for(const source of [a.path,result.file]){
   const {stdout}=await ff(['-i',source,'-an','-vf','alphaextract,format=gray','-pix_fmt','gray','-f','rawvideo','pipe:1'])
   assert.equal(stdout.length,w*h*count)
   let max=0
   for(let i=0;i<count;i++){
     const data=stdout.subarray(i*w*h,(i+1)*w*h)
     assert.equal(data[10*w+10],0)
     const mass=data.reduce((a,b)=>a+b,0)/255
     const expected=i?400*i/60*8+Math.PI*16:0
     max=Math.max(max,Math.abs(mass-expected))
     if(i===30)assert.equal(data[h/2*w+256],255)
   }
   console.log('61 帧最大不透明面积偏差',max)
   assert(max<12)
 }
 const art={...d,layers:[emitter(count,'leaf',{count:34,gy:65,spin:270,glow:.1}),free]}
 const b=await buildVisual(file,art,ctl.signal,()=>{},()=>{})
 assert(b.size>3000)
 const updated=apply(current,[{op:'import',media:[b]},...artOps(current,b,0,created.ids.at(-1))],'本机','动效修改',true,true).p
 assert.equal(active(updated).tracks.flatMap(t=>t.clips)[0].asset,b.id)
 assert.equal(current.media[0].art?.name,'绘线')
 await assert.rejects(buildVisual(file,d,AbortSignal.abort(),()=>{},()=>{}))
 console.log('粒子回放、落地反弹、路径等速、关键帧、透明动效重编辑、取消通过')
}
void test()
