import {setup} from './util'
import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as f} from 'node:fs'
import {project,makeClip,active,mainTrack,uid} from '../core/model'
import {quadAt,flat,validPins,projection,homography,inverseForGL,projectPoint,type Pin} from '../core/pin'
import {sliceClip,validate,rescale,apply} from '../core/edit'
import {Job} from '../desktop/jobs'
import {render,frame} from '../desktop/render'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {inputArgs,probe} from '../desktop/media'
async function test(){
 setup()
 const p=project('四角透视',320,180,30),s=active(p)
 const tmp=await makeTemp()
 try{
   const file=path.join(tmp,'试片.png')
   await ff(['-f','lavfi','-i','color=white:s=320x180,drawbox=x=0:y=0:w=160:h=90:color=red:t=fill,drawbox=x=160:y=90:w=160:h=90:color=blue:t=fill','-frames:v','1','-threads','1',file])
   const a=await probe(file);p.media.push(a)
   const pins:Pin[]=[{f:0,q:[.1,.1,.6,.1,.6,.9,.1,.9]},{f:10,q:[.4,.1,.9,.1,.9,.9,.4,.9],ease:[0,1]},{f:23,q:[.17,.18,.91,.03,.8,.95,.3,.76]},{f:30,q:projection(16/9,30,-35),ease:'hold'},{f:35,q:flat()}]
   assert(validPins(pins,36))
   assert(!validPins([{f:0,q:flat()},{f:20,q:[1,1,0,1,0,0,1,0]}],30))
   const c=makeClip(a,0,30,{len:36,pins})
   mainTrack(s,'video').clips=[c];validate(p)
   const clip=sliceClip(c,4,21,30)
   const err=(a:number[],b:number[])=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])))
   for(let i=0;i<clip.len;i++)assert(err(quadAt(clip.pins,i),quadAt(pins,i+4))<1e-8)
   rescale(clip,2)
   for(let i=0;i<clip.len;i+=2)assert(err(quadAt(clip.pins,i),quadAt(pins,i/2+4))<1e-8)
   const task=()=>new Job('export','透视',()=>{})
   const result=await render(p,{format:'mp4',quality:'master',codec:'cpu',subs:true,qc:true,name:'四角 '+uid()},tmp,task())
   const {stdout}=await ff([...inputArgs(result.file),'-map','0:V:0','-f','rawvideo','-pix_fmt','rgb24','pipe:1'])
   assert.equal(stdout.length,320*180*3*c.len)
   const data=(i:number,x:number,y:number)=>{const off=(i*320*180+Math.floor(y)*320+Math.floor(x))*3;return Array.from(stdout.subarray(off,off+3))}
   const offsets=Array.from({length:11},(_,i)=>Array.from({length:320},(_,j)=>j).find(x=>data(i,x,90).some(v=>v>120))) as number[]
   console.log('运动左边界',offsets)
   assert(offsets.every((x,i)=>Math.abs(x-320*(.1+.03*i))<2))
   for(let i=0;i<c.len;i++){
    const q=quadAt(pins,i),m=homography(q),inv=inverseForGL(q)
    for(const [u,v,color] of [[.2,.2,[255,0,0]],[.75,.75,[0,0,255]],[.7,.2,[255,255,255]]] as [number,number,number[]][]){
      const [x,y]=projectPoint(m,u,v),den=inv[2]*x+inv[5]*y+inv[8]
      const uv=[(inv[0]*x+inv[3]*y+inv[6])/den,(inv[1]*x+inv[4]*y+inv[7])/den]
      assert(err(uv,[u,v])<1e-7)
      const pixel=data(i,x*320,y*180)
      assert(err(pixel,color)<40,JSON.stringify({pixel,color,i,x,y}))
    }
   }
   const out=path.join(tmp,'透明.png')
   await f.writeFile(out,await frame(p,5,180,undefined,s,true,true))
   const {stdout:rgba}=await ff([...inputArgs(out),'-f','rawvideo','-pix_fmt','rgba','pipe:1'])
   const at=(x:number)=>rgba[(90*320+x)*4+3]
   assert.equal(at(160),255);assert.equal(at(70),0);assert.equal(at(250),0)
   const many=Array.from({length:32},(_,i)=>({f:i,q:projection(1.78,i-20,i-12)}))
   const next=apply(p,[{op:'set',id:c.id,patch:{pins:many}}]).p
   await render(next,{format:'mp4',quality:'review',codec:'cpu',subs:true,qc:true,name:'透视分段 '+uid()},tmp,task())
   console.log('透视投影、反变换、插值防翻面、分割与变速、透明背景、跨分段导出通过')
 }finally{await discardTemp(tmp)}
}
test().catch(e=>{console.error(String(e).slice(-1300));process.exitCode=1})
