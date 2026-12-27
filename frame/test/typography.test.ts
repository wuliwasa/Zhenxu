import assert from 'node:assert/strict'
import path from 'node:path'
import {setup,base} from './util'
import {active,makeClip,defaultStyle,project,mainTrack} from '../core/model'
import {apply,sliceClip,rescale,validate} from '../core/edit'
import {letters,evenCues,activeCue,lineRuns,remapText,addMark} from '../core/typography'
import {capLines,speechRows} from '../core/caption'
import {render} from '../desktop/render'
import {Job} from '../desktop/jobs'
import {ff} from '../desktop/system'
async function main(){
 setup()
 const w=480,h=270,n=12
 const p=project('计时校验',w,h,120),s=active(p)
 const testText='AB'
 const t=mainTrack(s,'text'),c=makeClip(undefined,0,s.fps,{text:testText,len:n,style:{...defaultStyle(false),size:.37,light:'moving',accent:'#ff1a02'},cues:Array.from(testText,(_,i)=>({from:i,to:i+1,at:i*6,end:i*6+6}))})
 t.clips=[c]
 const l=mainTrack(s,'video')
 assert.equal(letters('A你好🧑‍🚀').length,4)
 assert.equal(evenCues('重要 ABC',60).length,2)
 const timing=capLines([{t:'今天',s:.2,e:.5},{t:'很好',s:.81,e:1.25}],16,4,true)
 const generated=speechRows(s,timing)[0]
 assert.equal(generated.cues?.[1].at,73)
 assert.equal(activeCue(generated,58),undefined)
 assert.equal(activeCue(generated,78)?.from,2)
 const r=sliceClip(c,5,10,s.fps)
 assert.equal(activeCue(r,1)?.from,1)
 rescale(r,2);assert.equal(activeCue(r,1)?.from,0);assert.equal(activeCue(r,2)?.from,1)
 const m=addMark([],0,4,{fill:'#ffa012',italic:true})
 const marks=addMark(m,1,3,{fill:'#ae3211'})
 assert.deepEqual(marks.map(m=>[m.from,m.to]),[[0,1],[1,3],[3,4]])
 generated.marks=marks
 const fixed=remapText(generated,'明天很好')
 assert.equal(fixed.cues?.[1].at,73)
 assert.equal(fixed.marks?.length,3)
 const tc=apply(p,[{op:'set',id:c.id,patch:{text:'preAB'}}]).p.sequences[0].tracks[0].clips[0]
 assert.equal(tc.cues?.[0].from,3)
 const runs=lineRuns(tc,['preAB'],7)[0]
 assert.equal(runs[1].text,'B');assert.equal(runs[1].fill,c.style!.accent)
 assert.throws(()=>apply(p,[{op:'set',id:c.id,patch:{marks:[{from:1,to:4,fill:'#f00000'}]}}]))
 assert.throws(()=>apply(p,[{op:'set',id:c.id,patch:{style:{...c.style!,accent:'bad'}}}]))
 for(const fps of [120,30000/1001]){
   s.fps=fps
   const res=await render(p,{format:'mp4',codec:'auto',quality:'high',qc:false,subs:true},path.join(base,'逐词点亮'),new Job('render','颜色',()=>{}))
   const {stdout}=await ff(['-i',res.file,'-map','0:v:0','-f','rawvideo','-pix_fmt','rgb24','-fps_mode','passthrough','pipe:1'])
   assert.equal(stdout.length,n*w*h*3)
   const results:number[]=[]
   for(let i=0;i<n;i++){
     let red=0,sum=0
     for(let pos=0;pos<w*h;pos++){
       const at=(i*w*h+pos)*3
       if(stdout[at]>156&&stdout[at+1]<100&&stdout[at+2]<115){red++;sum+=pos%w}
     }
     assert(red>120)
     results.push(Math.round(sum/red))
   }
   console.log(fps,'点亮中心',results)
   assert(results.slice(0,6).every(x=>x<w/2-7))
   assert(results.slice(6).every(x=>x>w/2+7))
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
