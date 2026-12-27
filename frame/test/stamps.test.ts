import {project,makeClip,mainTrack,active,uid} from '../core/model'
import {render,frame} from '../desktop/render'
import {makeTemp,discardTemp,ff} from '../desktop/system'
import {Job} from '../desktop/jobs'
import {promises as fs} from 'node:fs'
import path from 'node:path'
import {sample} from './util'
import assert from 'node:assert/strict'
import {timeIndex,atIndex} from '../core/pts'
import {address,timestamps} from '../desktop/time-index'
async function test(){
 const a=await sample(),v=a[6]
 assert(v.vfr)
 const t=await timestamps(v)
 assert(t);assert.equal(t.length,200)
 assert.equal(timeIndex(t,v.fps,3.99999),79)
 assert.equal(timeIndex(t,v.fps,4.0),80)
 assert.equal(timeIndex(t,v.fps,5.0),110)
 for(let i=0;i<200;i++){
   const sec=i<80?i/20:4+(i-80)/30
   assert(Math.abs(atIndex(t,v.fps,v.duration,i)-sec)<.000001)
   assert.equal(timeIndex(t,v.fps,sec),i)
   assert.equal(timeIndex(t,v.fps,sec+.021),i)
   const pos=await address(v,sec)
   assert(pos.pts&&pos.sourceFrame===i)
 }
 assert.equal(timeIndex(undefined,30000/1001,91/30),90)
 assert.equal((await address(a[1],91/30)).sourceFrame,90)
 assert(!await timestamps(a[1]))
 const m=a[5]
 const p=project('检查毫秒时基',320,180,24),s=active(p)
 p.media=[m]
 const clip=makeClip(m,0,24)
 mainTrack(s,'video').clips=[clip]
 const tmp=await makeTemp()
 try{
   const movie=await render(p,{format:'mov',codec:'prores',quality:'high',qc:false,subs:false,name:uid()},tmp,new Job('test','验证帧址',()=>{}))
   const pixels=async(file:string)=>(await ff(['-i',file,'-vf','scale=1:1:flags=area,format=rgb24','-threads','1','-f','rawvideo','pipe:1'])).stdout
   const rgb=await pixels(movie.file)
   const color=(b:Buffer,i:number)=>b[i*3]>140?'red':b[i*3+2]>140?'blue':'black'
   const expected=(n:number)=>n===72||n>=30&&n<=60?'black':n>=110?'blue':'red'
   for(let i=0;i<clip.len;i++)assert.equal(color(rgb,i),expected(i),'成片第'+i+'帧')
   for(const f of [29,30,60,61,72,73,109,110]){
     const pic=path.join(tmp,'still.png')
     await fs.writeFile(pic,await frame(p,f,0,undefined,s,true))
     assert.equal(color(await pixels(pic),0),expected(f),'单帧'+f)
   }
   console.log('毫秒时间基准',m.tick,'全部 192 帧相符')
 }finally{await discardTemp(tmp)}
 console.log('变帧率 20 fps → 30 fps 的 200 个源时间戳与恒定帧率跨时基寻址通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
