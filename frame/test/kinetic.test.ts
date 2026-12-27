import {setup,base} from './util'
import {promises as fs} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {active,makeClip,defaultStyle,project,mainTrack} from '../core/model'
import {apply,sliceClip,validate} from '../core/edit'
import {letterNames,presetInk} from '../core/letter-presets'
import {weight,newLayer,validKinetic,emptyInk} from '../core/kinetic'
import {characters,typeset} from '../core/stage-text'
import {requestGlyphs} from '../desktop/letter-output'
import {ff} from '../desktop/system'
import {frame,render} from '../desktop/render'
import {Job} from '../desktop/jobs'
import {imageEngine} from '../desktop/pictures'

async function test(){
 setup()
 const w=640,h=360
 const p=project('动态排版',w,h,30),s=active(p),track=mainTrack(s,'text')
 const raw='帧序 Motion 2026'
 const title=makeClip(undefined,0,s.fps,{text:raw,len:60,style:{...defaultStyle(false),size:.14,stroke:.02}})
 track.clips=[title]
 for(const id of letterNames)for(const n of [2,9,30,60,999])for(const fps of [24,30,48,120])assert(validKinetic(presetInk(id,n,fps)),id)
 assert.equal(typeset(makeClip(undefined,0,30,{text:'Aé 你🧑‍🚀'}),['Aé 你🧑‍🚀']).letters,4)
 assert.equal(weight(newLayer({driver:'manual',delay:0,times:[{at:0,value:0,ease:'linear'},{at:100,value:100,ease:'linear'}]}),50,120,0,10),.5)
 const name=characters(title,w,h)
 const glyphs=await requestGlyphs(Array.from(name.values()))
 assert(glyphs[0].d.length>100);console.log('字形',glyphs.map(x=>[x.w,x.d.length,x.baseline]))
 assert.throws(()=>apply(p,[{op:'set',id:title.id,patch:{kinetic:{...emptyInk(),stack:[newLayer({driver:'manual'})]}}}]))
 const out=join(base,'动效排版')
 await fs.mkdir(out,{recursive:true})
 const png=async(t:number,alpha=false,deep=false)=>frame(p,t,h,undefined,s,true,alpha,true,deep)
 for(const id of ['glide','sweep','glass','neon','focus','poster','jump','type'] as const){
    title.kinetic=presetInk(id,title.len,s.fps)
    validate(p)
    const time=performance.now()
    const bytes=await png(17,true)
    const rgba=await imageEngine()(bytes).ensureAlpha().raw().toBuffer()
    let filled=0
    for(let i=3;i<rgba.length;i+=4)if(rgba[i]>64)filled++
    console.log(id,'不透明像素',filled,'耗时',Math.round(performance.now()-time))
    assert(filled>180&&filled<w*h*.4)
    await fs.writeFile(join(out,id+'.png'),bytes)
 }
 title.kinetic=presetInk('sweep',60,30)
 title.kinetic.stack[0].length=27
 const original=await png(16)
 console.log('原始',original.length)
 const segment=sliceClip(title,10,42,s.fps)
 track.clips=[segment]
 assert.equal(segment.typeTime?.offset,10)
 const split=await png(16);console.log('裁切',split.length)
 assert(split.equals(original),'裁切后画面不一致')
 const middle=await png(22,true,true)
 assert(middle.length>6000)
 const twice=apply(p,[{op:'sequence',patch:{fps:60}}]).p
 assert.equal(mainTrack(active(twice),'text').clips[0].start,20)
 const converted=await frame(twice,32,h,undefined,active(twice),true);console.log('变帧率',converted.length)
 assert(converted.equals(original),'转换帧率后画面不一致')
 s.fps=30
 const text='帧序'
 const c=makeClip(undefined,5,30,{len:18,text,style:{...defaultStyle(false),size:.35},kinetic:{...emptyInk(),stack:[newLayer({delay:9,length:1,ramp:'hold',opacity:0})]}})
 track.clips=[c]
 console.log('开始编码')
 const files=await render(p,{format:'mp4',codec:'cpu',quality:'high',qc:true,subs:true},out,new Job('render','动态标题',()=>{}))
 const {stdout:data}=await ff(['-i',files.file,'-map','0:v:0','-f','rawvideo','-pix_fmt','rgb24','-fps_mode','passthrough','pipe:1'])
 assert.equal(data.length,23*w*h*3)
 const count=Array.from({length:23},(_,i)=>{
   let total=0
   for(let j=0;j<w*h;j++)if(data[3*(i*w*h+j)]>150)total++
   return total
 })
 console.log('打字机',count)
 assert(count.slice(0,6).every(n=>n===0))
 assert(count.slice(6,15).every(n=>n>1500&&n<count[22]*.8))
 assert(count.slice(15).every(n=>n>=count[22]*.93))
 console.log('逐字动画、混排、时间重映射、10 位带透明通道和编码后时序核对通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
