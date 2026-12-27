import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as f} from 'node:fs'
import {sample,base} from './util'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {graph} from '../desktop/graph'
import {makeClip,newKey,active,mainTrack,project,type Clip,type Asset} from '../core/model'
import {probe} from '../desktop/media'
import {performance} from 'node:perf_hooks'
async function test(){
 const tmp=await (async()=>{const inputs=await sample();return {inputs,dir:await makeTemp()}})()
 const {dir,inputs}=tmp
 const bench=process.env.ZX_BENCH_RENDER
 const n=bench?120:37,w=bench?1920:480,h=bench?1080:270
 const p=project('导出测试',w,h,30),s=active(p),v=mainTrack(s,'video')
 const png=path.join(dir,'rgba.png')
 try{
 await ff(['-f','lavfi','-i','testsrc2=s='+(bench?'2048x2048':'640x640')+':r=1:d=1','-frames:v','1','-pix_fmt','rgba','-threads','2',png])
 const image=await probe(png)
 p.media=[...inputs,image]
 const cases:Record<string,any>={}
 const c=(a:Asset,patch:Partial<Clip>={})=>makeClip(a,0,30,{len:n,fit:'cover',...patch})
 const exec=async(name:string,clips:Clip[],alpha=false,start=0,stop=n)=>{
   const a=performance.now()
   v.clips=clips
   const args=await graph({p,seq:s,w,h,subs:false,video:true,audio:false,alpha},start,stop,dir,name)
   const script=path.join(dir,name+'.ffgraph')
   await f.writeFile(script,(await f.readFile(script,'utf8')).replace('[vout]',',scale=96:54:flags=bilinear,format='+(alpha?'rgba':'rgb24')+'[vout]'))
   const {stdout}=await ff([...args,'-an','-threads','2','-c:v','rawvideo','-fps_mode','passthrough','-f','rawvideo','pipe:1'],{cwd:dir,max:80e6,timeout:150000})
   const elapsed=Math.round(performance.now()-a)
   const step=96*54*(alpha?4:3)
   console.log(name,elapsed,'ms',stdout.length/step,'frames')
   assert.equal(stdout.length,(stop-start)*step)
   cases[name]={elapsed,data:stdout.toString('base64')}
   return {first:stdout.subarray(0,step),last:stdout.subarray(-step),at:(i:number)=>stdout.subarray(i*step,(i+1)*step)}
 }
 const mask={shape:'rect' as const,x:.5,y:.8,w:.87,h:.14,feather:.01,inverse:false}
 const plain=await exec('photo',[c(image)])
 assert(plain.first.equals(plain.last))
 const plate=await exec('plate',[c(image,{mask,fadeIn:9,fadeOut:11,inFx:'wipe'})],true)
 assert(!plate.first.equals(plate.at(16))&&plate.at(15).equals(plate.at(18)))
 const moving=c(inputs[0],{mask:{...mask,shape:'ellipse',x:.45,y:.52,h:.68,w:.59,feather:.15},opacity:.9})
 moving.keys=[{...newKey(moving,0),opacity:.12,ease:[.4,.93]},{...newKey(moving,n-1),opacity:.88}]
 const mv=await exec('alpha',[moving],true)
 assert(!mv.first.equals(mv.last))
 const m2=await exec('slice',[moving],true,8,n-10)
 const compare=(a:Buffer,b:Buffer)=>a.reduce((s,v,i)=>s+Math.abs(v-b[i]),0)/a.length
 assert(compare(m2.first,mv.at(8))<1.1)
 assert(compare(m2.last,mv.at(n-11))<1.1)
 const still=await exec('freeze',[c(inputs[0],{freeze:true,muted:true,offset:.32,brightness:1.1,blur:2})])
 assert(still.first.equals(still.last))
 const video=await exec('video',[c(inputs[0])])
 assert(!video.first.equals(video.last))
 const animated=c(image,{mask:{...mask,shape:'ellipse',h:.65,y:.45},fadeIn:9,inFx:'circle',effects:[{kind:'negative',amount:1,keys:[{f:0,v:0},{f:n-1,v:1}]}]})
 const change=await exec('time',[animated])
 assert(!change.at(10).equals(change.last))
 if(bench){
    const write=path.join(base,'render-'+bench+'.json')
    await f.writeFile(write,JSON.stringify(cases))
    if(bench!=='before'){
      const prev=JSON.parse(await f.readFile(path.join(base,'render-before.json'),'utf8'))
      for(const [key,data] of Object.entries(cases))if(prev[key]){
        const a=Buffer.from(prev[key].data,'base64'),b=Buffer.from(data.data,'base64')
        if(a.length===b.length)console.log(key,prev[key].elapsed,'→',data.elapsed,'偏差',compare(a,b).toFixed(4),'max',a.reduce((m,v,i)=>Math.max(m,Math.abs(v-b[i])),0))
      }
    }
 }
 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
