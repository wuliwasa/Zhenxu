import {setup,base} from './util'
import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {active,mainTrack,makeClip,project} from '../core/model'
import {type Regions,faces,areaPoint,positions,defaultArea,plainRegions,slicedRegions,remapRegions,validRegions} from '../core/regions'
import {validate,sliceClip} from '../core/edit'
import {Job} from '../desktop/jobs'
import {render,frame} from '../desktop/render'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {probe,inputArgs} from '../desktop/media'
async function test(){
 setup()
 const dir=await makeTemp()
 try{
   const p=project('区域调节',320,180,30),s=active(p),t=mainTrack(s,'video')
   const file=path.join(base,'特效区域.png')
   await ff(['-f','lavfi','-i','color=c=white:s=320x180','-frames:v','1','-threads','1',file])
   const a=await probe(file);p.media=[a]
   const aa=defaultArea(31,[0,.18,.25,.16,.21]);aa.keys.push([30,.82,.25,.28,.4])
   const bb=defaultArea(31,[4,.2,.76,.19,.23])
   bb.lo=4;bb.hi=21
   const r:Regions={...plainRegions(),areas:[aa,bb]}
   const c=makeClip(a,0,s.fps,{len:31,effects:[{kind:'cover',amount:1,regions:r}]})
   t.clips.push(c)
   validate(p)
   assert(validRegions(r,c.len))
   assert(!validRegions({...r,areas:[...r.areas,aa]},c.len))
   assert(!validRegions({...r,areas:[{...aa,keys:[[31,.9,.3,.23,.2]]}]},c.len))
   assert(Math.abs(positions(c,r,15,30)[0][1]-.5)<.000001)
   const read=async(file:string)=>(await ff([...inputArgs(file),'-pix_fmt','rgb24','-threads','1','-f','rawvideo','pipe:1'])).stdout
   const snap=async(f:number)=>{
      const name=path.join(dir,'frame.png')
      await fs.writeFile(name,await frame(p,f,0,undefined,s,true))
      return read(name)
   }
   const pixel=(buf:Buffer,x:number,y:number,i=0)=>buf[(i*320*180+Math.floor(y*180)*320+Math.floor(x*320))*3]
   const line=(b:Buffer,f=0)=>[pixel(b,.18,.25,f),pixel(b,.5,.25,f),pixel(b,.82,.25,f),pixel(b,.2,.76,f)]
   const b=await snap(15)
   console.log('遮挡区域',line(b))
   assert(pixel(b,.5,.25)<10&&pixel(b,.2,.76)<10)
   assert(pixel(b,.18,.25)>245&&pixel(b,.4,.12)>245)
   const out=await render(p,{format:'mov',codec:'prores',quality:'high',qc:true,subs:true},dir,new Job('regions','局部遮挡',()=>{}))
   const frames=await read(out.file)
   assert.equal(frames.length,31*320*180*3)
   for(let i=0;i<=30;i++){
      const cur=areaPoint(aa,i)
      assert(pixel(frames,cur[1],cur[2],i)<12,'变化区域第 '+i+' 帧')
      assert.equal(pixel(frames,.2,.76,i)<12,i>=4&&i<21,'活动区间第 '+i+' 帧')
   }
   c.flipX=true;c.crop={l:.1,t:.12,r:.22,b:0}
   const pos=positions(c,r,6,30)[0]
   assert(pixel(await snap(6),pos[1],pos[2])<10)
   c.flipX=false;c.crop={l:0,t:0,r:0,b:0}
   r.outside=true;r.feather=.019
   const inverse=await snap(15)
   assert(pixel(inverse,.5,.25)>245&&pixel(inverse,.5,.68)<10)
   r.outside=false;r.feather=0;c.effects![0].keys=[{f:0,v:0},{f:30,v:1}]
   const opacity=await snap(15)
   console.log('半强度区域',line(opacity))
   assert(Math.abs(pixel(opacity,.5,.25)-127)<6)
   const sliced=sliceClip(c,9,26,s.fps).effects![0].regions!
   for(let f=0;f<17;f++){
      const q=areaPoint(sliced.areas[0],f)
      assert(Math.abs(q[1]-areaPoint(aa,f+9)[1])<1e-6)
   }
   assert(validRegions(remapRegions(sliced,2,34),34))
   assert.equal(slicedRegions(r,21,10).areas.length,1)
   const auto=faces(Array.from({length:51},(_,f)=>({f,boxes:f===18?[]:[[.2+.006*f,.35,.1,.14,.94],[.68-.006*f,.3,.13,.21,.95]]})),51,30)
   console.log(auto.areas.map(a=>a.keys.length),auto.review)
   assert(auto.areas.length===2&&auto.review?.includes(18))
   assert(areaPoint(auto.areas[0],50)[1]>areaPoint(auto.areas[1],50)[1])
   c.effects=[{kind:'negative',amount:1,regions:auto}]
   c.len=51
   validate(p)
   console.log('局部效果、前后边界、动画、翻转裁剪、反选、自动跟踪与重采样通过')
 }finally{await discardTemp(dir)}
}
void test()
