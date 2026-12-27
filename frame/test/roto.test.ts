
import {setup,base} from './util'
import assert from 'node:assert/strict'
import {promises as fs} from 'node:fs'
import path from 'node:path'
import {project,makeClip,active,mainTrack,uid} from '../core/model'
import {circle,rectangle,layer,validRoto,insertNode,contour,setContour,cropRoto,scaleRoto,dot,moveKnot,fromMask} from '../core/roto'
import {apply,sliceClip,validate} from '../core/edit'
import {frame,render} from '../desktop/render'
import {Job} from '../desktop/jobs'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
async function test(){
 setup()
 const d=await makeTemp()
 try{
   const p=project('贝塞尔蒙版',320,180,30),s=active(p),t=mainTrack(s,'video')
   const file=path.join(base,'曲线蒙版样本.png')
   await ff(['-f','lavfi','-i','color=c=0xf1ac1b:s=320x180','-frames:v','1','-threads','1',file])
   const a=await probe(file);p.media=[a]
   const m=layer('露出',rectangle(.5,.5,.4,.4))
   const cut=layer('挖空',circle(.25,.5,.11,.19),'cut')
   cut.keys[0].ease=[0,1];cut.keys.push({f:30,nodes:circle(.75,.5,.12,.2)})
   const c=makeClip(a,0,30,{len:31,roto:[m,cut]})
   t.clips=[c];validate(p)
   const read=async(file:string)=>(await ff([...inputArgs(file),'-pix_fmt','rgba','-threads','1','-f','rawvideo','pipe:1'])).stdout
   const still=async(at=0)=>{
     const name=path.join(d,'frame.png');await fs.writeFile(name,await frame(p,at,0,undefined,s,true,true))
     return read(name)
   }
   const alpha=(data:Buffer,x:number,y:number,i=0)=>data[(i*320*180+Math.floor(y*180)*320+Math.floor(x*320))*4+3]
   const line=(data:Buffer,i=0)=>[.02,.16,.25,.45,.5,.75,.89,.93].map(x=>alpha(data,x,.5,i))
   let b=await still(0)
   console.log('相减蒙版横截面',line(b))
   assert.equal(alpha(b,.25,.5),0);assert.equal(alpha(b,.4,.5),255)
   assert.equal(alpha(b,.06,.5),0);assert.equal(alpha(b,.11,.11),255)
   const same=await still(15)
   assert.equal(alpha(same,.5,.5),0)
   const start=contour(cut.keys,12)
   for(const k of cut.keys)k.nodes=insertNode(k.nodes,0,.38)
   const later=contour(cut.keys,12)
   assert(Math.abs(later[1][2]-insertNode(start,0,.38)[1][2])<1e-10)
   cut.keys=setContour(cut.keys,18)
   for(let f=0;f<=30;f++){
      const nodes=contour(cut.keys,f)
      const u=f/30
      assert(Math.abs(nodes[0][0]-(.25+.5*u*u*(3-2*u)))<1e-7)
   }
   const edited=await still(15)
   let delta=0
   for(let i=3;i<edited.length;i+=4)delta+=Math.abs(same[i]-edited[i])/255
   console.log('增设贝塞尔点的边缘面积差',delta);assert(delta<32)
   const slice=sliceClip(c,3,25,s.fps)
   for(let i=0;i<slice.len;i++)assert(Math.abs(contour(slice.roto![1].keys,i)[0][0]-contour(cut.keys,i+3)[0][0])<1e-8)
   const fps=apply(p,[{op:'sequence',patch:{fps:60}}]).p
   assert.deepEqual(mainTrack(active(fps),'video').clips[0].roto![1].keys.map(k=>k.f),[0,36,60])
   const out=await render(p,{format:'mov',codec:'prores4444',quality:'master',subs:true,alpha:true,qc:true,name:uid()},d,new Job('e','验收',()=>{}))
   assert.equal(out.report.frames,31)
   const data=await read(out.file)
   let diff=0
   for(let i=0;i<31;i++){
      let moment=0,count=0
      for(let x=34;x<286;x++){
        const a=1-alpha(data,x/320,.5,i)/255
        count+=a;moment+=a*(x+.5)
      }
      const pos=moment/count
      diff=Math.max(diff,Math.abs(pos-contour(cut.keys,i)[0][0]*320))
   }
   console.log('动态扣除 31 帧位置最大误差',diff)
   assert(diff<.4)
   cut.mode='in'
   b=await still(0)
   assert.equal(alpha(b,.45,.5),0);assert.equal(alpha(b,.25,.5),255)
   cut.mode='add';m.opacity=.45
   b=await still()
   assert.equal(alpha(b,.25,.5),255);assert(Math.abs(alpha(b,.5,.5)-115)<=1)
   cut.mode='xor';cut.feather=.035;m.opacity=1
   b=await still()
   console.log('羽化排除',line(b))
   assert(alpha(b,.25,.5)<5);assert(alpha(b,.36,.5)>90&&alpha(b,.36,.5)<182)
   cut.inverse=true
   b=await still();assert(alpha(b,.25,.5)>250&&alpha(b,.43,.5)<16)
   cut.off=true;m.inverse=true
   b=await still();assert(alpha(b,.25,.5)===0&&alpha(b,.01,.5)===255)
   assert(!validRoto([{...m,keys:[m.keys[0],{f:2,nodes:circle().slice(1)}]}],31))
   console.log('图层算交、组合、羽化、路径插值、裁剪和重映射通过')
 }finally{await discardTemp(d)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
