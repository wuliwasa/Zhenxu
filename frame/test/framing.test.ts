
import assert from 'node:assert/strict'
import path from 'node:path'
import {sample,base,movingFixture} from './util'
import {makeClip,project,active,mainTrack,atKey,dimensions} from '../core/model'

import {probe,inputArgs} from '../desktop/media'
import {ff} from '../desktop/system'
import {Job} from '../desktop/jobs'
import {render} from '../desktop/render'
import {analyzeFraming} from '../desktop/framing'
import {canReframe} from '../core/framing'
async function main(){
 const list=await sample()
 const file=await movingFixture()
 const a=await probe(file),p=project('自动构图',360,640,30);p.media=[a]
 const j=new Job('framing','构图',()=>{}),s=active(p),t=mainTrack(s,'video'),c=makeClip(a,0,s.fps)
 t.clips=[c]
 console.time('智能构图')
 const {patch,attention,box}=await analyzeFraming(s,c,a,j)
 console.timeEnd('智能构图');console.log(attention.map(m=>[m.f,m.center.toFixed(3),m.conf.toFixed(2)]))
 Object.assign(c,patch)
 console.log('构图关键帧',c.keys.map(k=>[k.f,k.x.toFixed(2)]))
 assert(!canReframe(c));assert(c.keys.length>=2)
 let maxError=0,jitter=0,last=10
 for(let f=0;f<c.len;f++){
  const k=atKey(c,f)
  const x=k.x+((106+3*f)/640-.5)*box.span
  assert(k.x-box.span/2<=.00001&&k.x+box.span/2>=.99999)
  maxError=Math.max(maxError,Math.abs(x-.5))
  if(k.x>last+.008)jitter++;last=k.x
 }
 console.log('横向构图中心最大偏移',maxError,'反向运动',jitter)
 assert(maxError<.31);assert(jitter<=1)
 const r=await render(p,{format:'mp4',height:0,quality:'high',codec:'auto',subs:true,qc:true},path.join(base,'构图实测'),j)
 const {stdout}=await ff([...inputArgs(r.file),'-an','-vf','scale=90:160,format=rgb24','-f','rawvideo','-threads','1','pipe:1'])
 const b=90*160*3
 let good=0
 for(let i=0;i<stdout.length;i+=b){
  let pixels=0
  for(let n=i;n<i+b;n+=3)if(stdout[n]>165&&stdout[n+1]<154&&stdout[n+2]<130)pixels++
  if(pixels>180)good++
 }
 console.log('成片可见目标',good,stdout.length/b);assert.equal(good,120)
 const photo=await analyzeFraming(s,makeClip(list[2],0,s.fps),list[2],j,true)
 assert.equal(photo.patch.keys.length,0)
}
main().catch(e=>{console.error(e);process.exitCode=1})
