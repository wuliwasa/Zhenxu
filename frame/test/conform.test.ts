
import path from 'node:path'
import assert from 'node:assert/strict'
import {setup,base} from './util'
import {promises as f} from 'node:fs'
import {type CompareSpec,differenceMark,checkBounds} from '../core/conform'
import {checkReport,isVersionCheck,planVersionCheck,externalCheck} from '../agent/version-check'
import {validReview,pixelAt} from '../core/review'
import {project,active,mainTrack,makeClip,track} from '../core/model'
import {apply} from '../core/edit'
import {Job} from '../desktop/jobs'
import {ff,children} from '../desktop/system'
import {probe} from '../desktop/media'
import {compareFrames} from '../desktop/conform'
import {DifferenceScan} from '../desktop/difference'
async function test(){
 setup()
 const root=path.join(base,'验版素材')
 await f.mkdir(root,{recursive:true})
 const w=240,h=136,n=w*h,count=85
 const make=(i:number)=>{
   const plane=new Uint16Array(n*3)
   for(let y=0;y<h;y++)for(let x=0;x<w;x++)plane[y*w+x]=Math.floor(98+((x*7+y*19+i*61)%789))
   plane.fill(493,n,n*2);plane.fill(523,n*2)
   return plane
 }
 function frame(i:number,changed:boolean){
   const a=make(changed&&i>=42&&i<=58?i+2:i)
   if(!changed)return a
   if(i===4)a[67*w+107]+=3
   if(i===14)for(let j=0;j<11;j++)a.fill(601,n+(35+j)*w+54,n+(35+j)*w+68)
   if(i===23||i===24)for(let j=0;j<20;j++)a.fill(910,(80+j)*w+135,(80+j)*w+167)
   if(i===84)a[20*w+28]+=68
   return a
 }
 const write=async(file:string,next:boolean)=>{
    const data=Buffer.concat(Array.from({length:count},(_,i)=>Buffer.from(frame(i,next).buffer)))
    const dest=path.join(root,file+'.mkv')
    await ff(['-f','rawvideo','-s',w+'x'+h,'-pix_fmt','yuv444p10le','-r','24','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-color_range','tv','-i','pipe:0','-an','-c:v','ffv1','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-color_range','tv',dest],{input:data})
    return probe(dest)
 }
 const q=await write('上版 10位',false),r=await write('本版 10位',true)
 const p=project('同帧验版',w,h,24),s=active(p)
 p.media=[q,r];p.revision=3
 mainTrack(s,'video').clips=[makeClip(r,0,24,{len:count})]
 const spec:CompareSpec={id:p.id,sequence:s.id,revision:p.revision,asset:q.id,at:0,stop:count,shift:0,short:0,deep:true,subs:true,epsilon:2,minimum:1,scope:'all',area:[0,0,1,1],lag:3}
 const words='逐帧验版，和“上版 10位.mkv”比较，原画10位，容差2，最少1像素，提亮暗部。'
 assert(isVersionCheck(words)&&isVersionCheck('对照 v001 找差异'))
 assert(!isVersionCheck('加片头标题“逐帧验版”'))
 const instruction=planVersionCheck(p,[],words,[])
 assert.equal(instruction.brightness,2.35);assert.deepEqual(instruction.spec,{...spec,baseline:undefined})
 assert.throws(()=>planVersionCheck(p,[],'验版，和“无效视频”比对',[]),/唯一/)
 assert.throws(()=>planVersionCheck(p,[],'逐帧验版，和所选视频对比，查框外',[q.id]),/范围/)
 const history=[{revision:1,label:'第一版',by:'x',time:'0'},{revision:2,label:'第二版',by:'y',time:'1'}]
 const v1=planVersionCheck(p,history,'对照 v001 找差异，DI 1 到 10，10 位，忽略对白字幕，框外 (12,20,24,24)，基准偏移 +3 帧，查错位 ±6 帧',[])
 assert.equal(v1.spec.shift,3);assert.equal(v1.spec.lag,6);assert.equal(v1.spec.subs,false);assert.equal(v1.spec.stop,11);assert.equal(v1.spec.scope,'outside')
 assert.equal(v1.spec.baseline,1);assert.equal(planVersionCheck(p,history,'上版逐帧比对',[r.id]).spec.baseline,2)
 const packet={asset:q.id,project:p.id,revision:p.revision,sequence:s.id}
 assert.equal(externalCheck(p,packet).stop,count)
 for(const x of [{baseline:1},{deep:1},{shift:.5},{area:[1,0,1,1]},{from:1,to:1},{epsilon:256},{short:1280},{scope:'outside'}]){
   assert.throws(()=>externalCheck(p,{...packet,...x}))
 }
 const scan=new DifferenceScan({spec,w,h,start:0,stop:count})
 for(let i=0;i<count;i++)scan.push(i,frame(i,true),frame(i,false))
 const expected=scan.finish()
 const log=(result:typeof expected)=>result.items.map(x=>[x.start,x.end,x.code,x.shift,x.pixels,x.peak,x.plane])
 console.log('预期',log(expected))
 assert.equal(expected.checked,count);assert.equal(expected.flagged,22);assert.equal(expected.offsets,17)
 const job=()=>new Job('conform','验版',()=>{})
 const check=async(x:Partial<CompareSpec>,before?:typeof p)=>compareFrames(p,{...spec,...x},job(),before)
 const got=await check({})
 console.log('逐帧核对 10 位',log(got),Math.round(got.elapsed)+'ms')
 assert.deepEqual(log(got),log(expected))
 const summary=checkReport(got,w,h,0)
 assert.deepEqual(summary.items[0].pixel,[107,67])
 assert.equal(summary.checked,count);assert.equal(summary.next,null)
 assert(!JSON.stringify(summary).includes('.mkv'))
 const long=checkReport({...got,items:Array(90).fill(got.items[0]),runs:300},w,h,32)
 assert.equal(long.next,64);assert(long.truncated)
 const m=differenceMark(got,got.items[0],2.35)
 assert(validReview(m.review,m.region))
 assert.deepEqual(pixelAt(m.review.pin!,w,h),[107,67])
 const changed=apply(p,[{op:'marker',...m}],'本机','差异复查',true).p
 assert.equal(active(changed).marks[0].frame,4)
 const outside=await check({at:8,stop:33,scope:'outside',area:[.51,.51,.28,.4]})
 assert.deepEqual(outside.items.map(x=>[x.start,x.end,x.pixels]),[[14,15,154]])
 const roi=await check({at:8,stop:33,scope:'inside',area:[.51,.51,.28,.4]})
 assert.deepEqual(roi.items.map(x=>[x.start,x.end,x.pixels]),[[23,25,640]])
 const identity=await check({asset:r.id,short:270,deep:false,epsilon:0})
 assert.equal(identity.flagged,0)
 const shifted=await check({shift:2,at:42,stop:59})
 assert.equal(shifted.flagged,0)
 const cropped=await check({at:83,shift:1})
 assert.equal(cropped.checked,1)
 const prev=structuredClone(p)
 prev.revision=1;mainTrack(active(prev),'video').clips=[makeClip(q,0,24,{len:count})]
 const match=await check({baseline:1,asset:undefined},prev)
 assert.deepEqual(log(match),log(expected))
 const c=makeClip(undefined,60,24,{len:12,text:'专门检测字卡'})
 mainTrack(s,'text').clips.push(c)
 const split=await check({asset:r.id,at:59,stop:74,epsilon:45,minimum:2})
 assert.equal(split.flagged,12)
 const title=await check({asset:r.id,at:59,stop:74,subs:false})
 assert.equal(title.flagged,12)
 c.caption=true
 const skip=await check({asset:r.id,at:59,stop:74,subs:false})
 assert.equal(skip.flagged,0)
 await assert.rejects(()=>check({shift:200}),/共同帧/)
 await assert.rejects(()=>check({scope:'outside'}),/有效像素/)
 const stop=job()
 await assert.rejects(()=>compareFrames(p,spec,stop,undefined,(q)=>{if(q>.21)stop.cancel()}),/取消/)
 assert.equal(children.size,0)
 console.log('高位深孤点、纯色度、区间内外、错位、隐藏对白字幕且保留标题、历史版本、撤销任务和进程释放通过')
}
test().catch(e=>{console.error(e);process.exitCode=1})
