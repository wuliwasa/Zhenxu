
import {sample,root} from './util'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs} from '../desktop/media'
import {active,mainTrack,project,makeClip,FramePosition} from '../core/model'
import {maskAt,matte} from '../core/mask'
import {apply,validate} from '../core/edit'
import {render} from '../desktop/render'
import {Job} from '../desktop/jobs'
import assert from 'node:assert/strict'
async function test(){
 const all=await sample(),dir=await makeTemp()
 const p=project('运动蒙版',320,180,24);p.media=all
 const s=active(p),v=mainTrack(s,'video')
 const c=makeClip(all[5],0,24,{len:24})
 v.clips.push(c)
 c.mask={x:.2,y:.5,w:.24,h:.62,shape:'rect',inverse:false,feather:.15,path:[{f:0,x:0,y:0},{f:23,x:.6,y:0}]}
 try{
 const run=async()=>{
   const r=await render(p,{format:'mp4',quality:'master',codec:'cpu',subs:true,qc:true},dir,new Job('mask','',()=>{}))
   assert.equal(r.report.frames,24)
   const {stdout}=await ff([...inputArgs(r.file),'-vf','format=rgb24','-c:v','rawvideo','-an','-threads','1','-f','rawvideo','pipe:1'])
   const at=(i:number,x:number,y:number)=>stdout[(i*320*180+Math.floor(y*180)*320+Math.floor(x*320))*3]
   console.log(c.mask.shape,c.mask.inverse,[0,1,6,12,18,23].map(i=>[i,at(i,.2,.5),at(i,.5,.5),at(i,.8,.5)]))
   return at
 }
 const at=await run()
 for(let i=0;i<24;i++){
   const m=maskAt(c.mask,i)
   assert(at(i,m.x,.5)>200, '目标中心 '+i)
   assert(at(i,.05,.5)<10&&at(i,.94,.5)<10)
   let sum=0,x=0
   for(let j=0;j<320;j++)if(at(i,(j+.5)/320,.5)>110){sum++;x+=j+.5}
   assert(Math.abs(x/sum-320*m.x)<2)
 }
 c.mask.shape='poly';c.mask.points=[[.5,0],[1,1],[0,1]]
 const tri=await run();assert(tri(0,.2,.65)>180);assert(tri(0,.12,.35)<10)
 c.mask.inverse=true
 const inverse=await run();assert(inverse(0,.2,.6)<10);assert(inverse(0,.12,.35)>185)
 const split=apply(p,[{op:'split',id:c.id,frame:11}],'test','split').p
 const parts=mainTrack(active(split),'video').clips
 assert.equal(parts.length,2)
 for(const k of parts)for(let i=0;i<k.len;i++)assert(Math.abs(maskAt(c.mask,k.start+i).x-maskAt(k.mask,i).x)<.00001)
 const slowed=apply(p,[{op:'speed',id:c.id,value:.5}],'test','slow').p
 assert.equal(mainTrack(active(slowed),'video').clips[0].mask.path?.[1].f,46)
 console.log('动画蒙版跟随、反选、切分保持和变速通过')
 }finally{await discardTemp(dir)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
