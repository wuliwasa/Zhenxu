import assert from 'node:assert/strict'
import {setup} from './util'
import path from 'node:path'
import {project,active,mainTrack,makeClip,clamp,uid} from '../core/model'
import {activeWipe,patterns,sampleField,defaultWipe,revealMap,type Pattern,mapSide} from '../core/reveal'
import {ff,makeTemp,discardTemp} from '../desktop/system'
import {Job} from '../desktop/jobs'
import {probe,inputArgs} from '../desktop/media'
import {render} from '../desktop/render'
import {validate} from '../core/edit'
async function test(){
 setup()
 const d=await makeTemp()
 try{
   const w=320,h=180,fps=30000/1001
   const p=project('转场验证',w,h,fps),s=active(p)
   const file=path.join(d,'test.png')
   await ff(['-f','lavfi','-i','color=c=0x157abc:s=320x180','-frames:v','1','-threads','1',file])
   const a=await probe(file);p.media=[a]
   const t=mainTrack(s,'video')
   const keys=Object.keys(patterns) as Pattern[]
   const n=21
   t.clips=keys.map((style,i)=>makeClip(a,n*i,fps,{len:n,inFx:style,fadeIn:12,outFx:keys[(i+3)%keys.length],fadeOut:7,
    wipeIn:{...defaultWipe(style),timing:i%2?'ease':'linear',reverse:i%3===1},
    wipeOut:{timing:'slowOut',soft:.4,reverse:i%2===1}}))
   validate(p)
   const dst=await render(p,{format:'mov',codec:'prores4444',quality:'master',subs:true,alpha:true,qc:false,name:uid()},d,new Job('e','验证',()=>{}))
   const {stdout:raw}=await ff([...inputArgs(dst.file),'-an','-vf','alphaextract,format=gray','-pix_fmt','gray','-threads','1','-f','rawvideo','pipe:1'],{max:1024*1024*80})
   assert.equal(raw.length,keys.length*n*w*h)
   const errors:number[]=[]
   for(const c of t.clips){
     let worst=0
     const means=[]
     for(let i=0;i<n;i++){
        const effect=activeWipe(c,i,true)||activeWipe(c,i,false)
        const map=effect?revealMap(effect.style):null
        let value=0,error=0
        const bi=(c.start+i)*w*h
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          const alpha=map&&effect?clamp(sampleField(map,(x+.5)/w,(y+.5)/h)*effect.gain+255*effect.bias,0,255):255
          error+=Math.abs(raw[bi+y*w+x]-alpha)
          value+=raw[bi+y*w+x]
        }
        means.push(Math.round(value/w/h))
        worst=Math.max(worst,error/w/h)
     }
     console.log(c.inFx,c.outFx,worst.toFixed(3),means.join(' '))
     errors.push(worst)
   }
   assert(Math.max(...errors)<1.3,'平均 Alpha 误差过大 '+Math.max(...errors))
 }finally{await discardTemp(d)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
