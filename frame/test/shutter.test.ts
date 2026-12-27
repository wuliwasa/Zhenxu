
import {setup,base} from './util'
import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as f} from 'node:fs'
import {project,active,mainTrack,makeClip,newKey,atKey,uid,clamp,dimensions} from '../core/model'
import {validShutter,posesAt,motionOn,shutter0} from '../core/shutter'
import {presetPath} from '../core/rig'
import {flat} from '../core/pin'
import {planEdit,parseGoal} from '../agent/cutter'
import {apply,validate} from '../core/edit'
import {Job} from '../desktop/jobs'
import {frame,render} from '../desktop/render'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
async function test(){
 setup()
 const p=project('快门',640,360,30),s=active(p)
 const tmp=await makeTemp()
 try{
    const file=path.join(base,'快门测试.png')
    await ff(['-f','lavfi','-i','color=c=0xee4422:s=120x120','-frames:v','1','-threads','1',file])
    const a=await probe(file);p.media.push(a)
    const t=mainTrack(s,'video'),c=makeClip(a,3,30,{len:21,x:.08,scale:.16,shutter:{...shutter0,samples:9,angle:360}})
    t.clips=[c]
    assert(!motionOn(c))
    c.keys=[newKey(c,0),{...newKey(c,20),x:.92}]
    validate(p)
    assert(!validShutter({...shutter0,angle:361}))
    const command=await planEdit(p,parseGoal({mode:'auto',prompt:'选中片段加运动模糊，快门角度270度，15次采样，拖尾。',selected:[c.id],ids:[]},s))
    const other=mainTrack(command.s,'video').clips[0]
    assert.deepEqual(other.shutter,{angle:270,bias:-1,samples:15,off:false})
    assert.equal(other.blur,0)
    const metrics=(data:Buffer,i=0)=>{
       let total=0,moment=0,partial=0,tone=0,n=0,dim=0
       for(let y=0;y<s.h;y++)for(let x=0;x<s.w;x++){
          const k=((s.h*i+y)*s.w+x)*4,alpha=data[k+3]/255
          if(alpha<.02)continue
          total+=alpha;moment+=(x+.5)*alpha
          if(alpha<.98&&alpha>.05){partial++;tone+=data[k];if(data[k]<160)dim++}
          n++
       }
       return {area:total,x:moment/total,partial,tone:tone/Math.max(1,partial),n,dim}
    }
    const still=async(at:number)=>{
       const png=await frame(p,at,0,undefined,s,true,true)
       const file=path.join(tmp,'check.png');await f.writeFile(file,png)
       return metrics((await ff([...inputArgs(file),'-pix_fmt','rgba','-threads','1','-f','rawvideo','pipe:1'])).stdout)
    }
    const direct=await still(13)
    console.log('居中快门 9 档',direct)
    assert(Math.abs(direct.x-320)<1)
    assert(Math.abs(direct.area-58*58)<55)
    assert(direct.partial>=2000)
    assert(direct.tone>220&&direct.dim===0)
    c.shutter!.bias=-1
    const trail=await still(13)
    console.log('拖尾',trail)
    assert(Math.abs(trail.x-(320-.84*640/40))<1)
    const go=async()=>render(p,{format:'mov',codec:'prores4444',quality:'master',subs:false,alpha:true,qc:true,name:uid()},tmp,new Job('e','输出',()=>{}))
    const movie=await go()
    const raw=async(file:string)=>(await ff([...inputArgs(file),'-pix_fmt','rgba','-threads','1','-f','rawvideo','pipe:1'],{max:64*1024**2})).stdout
    const data=await raw(movie.file)
    assert.equal(movie.report.frames,24)
    assert(metrics(data,2).area<.1)
    let max=0
    for(let i=0;i<c.len;i++){
       const d=posesAt(c,i),ref=d.reduce((v,u)=>v+atKey(c,u).x*s.w,0)/d.length
       const value=metrics(data,i+c.start)
       max=Math.max(max,Math.abs(value.x-ref))
       assert(value.area>3200&&value.area<3430,JSON.stringify(value))
    }
    console.log('逐帧质心误差',max)
    assert(max<1.3)
    c.keys=Array.from({length:21},(_,i)=>({...newKey(c,i),x:.16+.68*i/20,scale:.18+i*.004,rotation:2*i}))
    c.pins=[{f:0,q:flat()},{f:20,q:[.1,.06,.94,.12,.8,.98,.06,.91]}]
    c.shutter={...shutter0,angle:270}
    c.rig={path:presetPath(21,3),offset:0,rate:1,distance:.5,enlarge:1,soft:0}
    const complex=await go(),motion=await raw(complex.file)
    for(const at of [5,14,15,16,17,18,23]){
       const x=metrics(motion,at),y=await still(at)
       console.log('透视与变焦 · 帧',at,'位移差',Math.abs(x.x-y.x),'面积差',Math.abs(x.area-y.area))
       assert(Math.abs(x.x-y.x)<.2)
       assert(Math.abs(x.area-y.area)<y.area*.01)
    }
 }finally{await discardTemp(tmp)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
