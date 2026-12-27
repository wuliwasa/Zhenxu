import path from 'node:path'
import assert from 'node:assert/strict'
import {active,project,mainTrack,makeClip,uid} from '../core/model'
import {position,pixelAt,region,validReview,validRegion,luma,cameraCode,timecode,type Point,type Review} from '../core/review'
import {inspect} from '../desktop/inspect'
import {probe} from '../desktop/media'
import {apply,validate} from '../core/edit'
import {ff} from '../desktop/system'
import {serializeOTIO} from '../desktop/interchange'
import {parseOTIO} from '../core/interchange'
import {base,setup} from './util'
async function test(){
 setup()
 assert.equal(timecode('22:13:45:18',24,155),'22:13:52:05')
 assert.equal(timecode('23:59:59:23',24,1),'00:00:00:00')
 assert.equal(timecode('23:59:59;29',30000/1001,1),'00:00:00;00')
 assert.equal(timecode('00:01:00;02',30000/1001,-1),'00:00:59;29')
 assert.equal(timecode('00:00:00;00',30000/1001,1800),'00:01:00;02')
 assert.equal(timecode('00:00:00;00',60000/1001,3600),'00:01:00;04')
 assert.equal(timecode('00:00:00;00',30000/1001,17982),'00:10:00;00')
 assert.equal(timecode('00:00:00;00',60000/1001,215784),'01:00:00;00')
 assert.equal(timecode('00:01:00;00',30000/1001,23),undefined)
 for(let r of [30,60]){
   let h=0,m=0,s=0,f=0
   for(let i=0;i<r*3604;i++){
     const expected=[h,m,s,f].map(v=>String(v).padStart(2,'0')).join(':').replace(/:(\d\d)$/,';$1')
     assert.equal(timecode('00:00:00;00',r*1000/1001,i),expected)
     assert.equal(timecode(expected,r*1000/1001,-i),'00:00:00;00')
     if(++f>=r){f=0;if(++s===60){s=0;if(++m===60){m=0;h++}if(m%10)f=r/15}}
   }
 }
 for(const [x,y] of [[0,0],[55,701],[96,759],[99,764],[101,830],[1919,1079]]){
   const p=position(x,y,1920,1080),r=region(8,...p)
   assert.deepEqual(pixelAt(p,1920,1080),[x,y])
   assert(validRegion(r)&&validReview({pin:p},r))
 }
 assert(!validRegion([.92,.8,.3,.1]));assert(!validReview({pin:[0,0]},[.1,.1,.9,.9]))
 assert.equal(luma([255,255,255]),255);assert.equal(luma([0,255,0]),182)
 const file=path.join(base,'复核基准.mov')
 await ff(['-f','lavfi','-i','color=c=0x0a2939:r=24:s=1920x1080:d=8','-vf',"drawbox=x=42:y=685:w=28:h=30:color=white:t=fill:enable='eq(n,155)'",'-timecode','22:13:45:18','-c:v','libx264','-threads','5','-preset','ultrafast',file])
 const a=await probe(file)
 assert.equal(cameraCode(a,155),'22:13:52:05')
 const p=project('复核验证',1920,1080,24),s=active(p)
 p.media=[a];mainTrack(s,'video').clips.push(makeClip(a,0,24,{len:192}))
 const pin=position(55,701,1920,1080)
 const r=region(8,...pin)
 const ref:Review={original:a.id,previous:a.id,shiftA:1,shiftB:-1,brightness:2.35,pin,baseline:p.revision}
 const q=apply(p,[{op:'marker',frame:154,kind:'warn',text:'左下角',source:{asset:a.id,t:155/24},region:r,review:ref}],'人工','复核').p
 assert.deepEqual(active(q).marks[0].review,ref);validate(q)
 const projects:any={p:q,require:()=>q,version:async()=>p}
 const res=await inspect(projects,{at:154,short:360,review:ref})
 assert(res.old&&res.source&&res.current&&!res.missing)
 assert.equal(res.oldFrame,153);assert.equal(res.sourceFrame,155);assert.equal(res.sourceCode,'22:13:52:05')
 const end=await inspect(projects,{at:191,short:360,review:ref})
 assert(!end.source&&end.old&&end.current&&end.missing?.includes('超出'))
 const prev=await inspect(projects,{at:155,rev:p.revision,short:360})
 assert(prev.source&&prev.old&&prev.current&&prev.matched)
 assert.equal(prev.old,prev.current)
 const fs=await import('node:fs/promises')
 await fs.writeFile(path.join(base,'inspect-original.png'),Buffer.from(prev.source.split(',')[1],'base64'))
 await fs.writeFile(path.join(base,'inspect-current.png'),Buffer.from(prev.current.split(',')[1],'base64'))
 const {loadImage,createCanvas}=require('@napi-rs/canvas')
 for(const img of [prev.source,prev.current]){
   const raw=Buffer.from(img.split(',')[1],'base64')
   const c=createCanvas(1,1),g=c.getContext('2d')
   g.drawImage(await loadImage(raw),0,0)
   const chunks=[]
   for(let i=8;i<raw.length-8;i+=raw.readUInt32BE(i)+12)chunks.push(raw.subarray(i+4,i+8).toString())
   assert(!chunks.some(v=>['cICP','gAMA','iCCP'].includes(v)))
   console.log('对照图颜色',Array.from(g.getImageData(0,0,1,1).data),chunks.slice(0,10))
 }
 console.log('原片时码',prev.sourceCode,'版本同帧',prev.matched,'左右偏移定位',res.sourceFrame,res.oldFrame,'超界',end.missing)
}
test().catch(e=>{console.error(e);process.exitCode=1})
