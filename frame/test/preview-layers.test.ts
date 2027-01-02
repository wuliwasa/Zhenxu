import assert from 'node:assert/strict'
import {Canvas} from '@napi-rs/canvas'
import {active,makeClip,project,track,type Asset,type Snapshot} from '../core/model'

// Exercise the real compositor with deterministic media events and a real 2D
// raster. A dropped presentation is allowed, a half-composed one never is.
const Raster=require('@napi-rs/canvas').CanvasElement as typeof Canvas
class Video extends Raster{
  currentTime=0;duration=5;readyState=0;paused=true;seeking=false;playbackRate=1
  get videoWidth(){return this.width}
  get videoHeight(){return this.height}
  play(){this.paused=false;return Promise.resolve()}
  pause(){this.paused=true}
  load(){}
  removeAttribute(){}
  show(frame:number,color:string){
    this.readyState=4;this.currentTime=frame/30;this.seeking=false
    const g=this.getContext('2d')
    g.fillStyle=color;g.fillRect(0,0,this.width,this.height)
  }
}
class Sample extends Raster{
  duration=33333
  get displayWidth(){return this.width}
  get displayHeight(){return this.height}
  close(){}
}
let now=1000
Object.assign(performance,{now:()=>now})
Object.assign(globalThis,{
  window:{clearTimeout,setTimeout},cancelAnimationFrame:()=>{},requestAnimationFrame:()=>1,
  document:{createElement:(type:string)=>type==='video'?new Video(16,9):new Canvas()},
  HTMLVideoElement:Video,HTMLCanvasElement:Canvas,VideoFrame:Sample
})
const {Compositor,mirrorOutput}=require('../ui/compositor') as typeof import('../ui/compositor')
const {ExactVideo}=require('../ui/decoder') as typeof import('../ui/decoder')
const {clock}=require('../ui/clock') as typeof import('../ui/clock')
const {set}=require('../ui/store') as typeof import('../ui/store')
const {Scheduler}=require('../ui/schedule') as typeof import('../ui/schedule')
let scheduled=0
Scheduler.prototype.update=()=>{scheduled++}
Scheduler.prototype.has=()=>true
const p=project('Layers',1280,720,30),s=active(p)
const asset=(id:string)=>({id,hash:id,kind:'video',name:id,w:1280,h:720,fps:30,duration:5,audio:true,codec:'h264'} as Asset)
const [base,over,next,mask]=p.media=['base','over','next','mask'].map(asset)
const [titles,upper,lower]=s.tracks
const bottom=makeClip(base,0,30,{len:7})
const insert=makeClip(over,1,30,{len:3,muted:true,scale:.5})
const cut=makeClip(next,4,30,{len:2,muted:true,scale:.5,offset:1})
const subtitle=makeClip(undefined,1,30,{len:5,text:'Caption',caption:true})
lower.clips=[bottom];upper.clips=[insert,cut];titles.clips=[subtitle]
const stencil=track('video','Matte'),matte=makeClip(mask,4,30,{len:2,muted:true})
stencil.hidden=true;stencil.clips=[matte];s.tracks.push(stencil)
set({snap:{project:p} as Snapshot,quality:720})
clock.rate=1
const surface=()=>Object.assign(new Canvas(1280,720),{dataset:{}}) as unknown as HTMLCanvasElement
const out=surface()
let submitted=0
const off=mirrorOutput(()=>submitted++)
const engine=new Compositor(out,surface(),()=>{},()=>{})
const slot=(id:string)=>[...engine['cache'].values()].find(x=>x.id===id)!
const media=(id:string)=>slot(id).el as unknown as Video
const main=media(bottom.id),top=media(insert.id),other=media(cut.id)
const pixel=(x:number)=>Array.from(out.getContext('2d')!.getImageData(out.width*x,out.height/2,1,1).data).slice(0,3)
const center=()=>pixel(.5),edge=()=>pixel(.06)
const paint=(f:number)=>{
  const calls=scheduled
  now+=34;clock.frame=f;engine.paint()
  assert.equal(scheduled,calls+1,'audio must advance even on a missed picture')
}
const hold=(f:number)=>{
  const before=[submitted,out.width,center(),edge()]
  paint(f)
  assert.deepEqual([submitted,out.width,center(),edge()],before,'presented an incomplete frame at '+f)
}
main.show(0,'blue');paint(0)
assert.deepEqual(center(),[0,0,255])
main.show(1,'blue');hold(1)
top.show(0,'lime');paint(1)
assert.deepEqual(center(),[0,255,0]);assert.deepEqual(edge(),[0,0,255])
assert.deepEqual(engine.boxes.map(b=>b.id),[bottom.id,insert.id,subtitle.id])
main.show(2,'red');top.readyState=1;hold(2)
top.show(1,'yellow');top.seeking=true;hold(2)
top.seeking=false;paint(2)
assert.deepEqual(center(),[255,255,0]);assert.deepEqual(edge(),[255,0,0])

// The native element still has valid pixels. Its audio clock must never
// replace an exhausted decoder's last sample on a delayed forward read.
const reader=Object.assign(Object.create(ExactVideo.prototype),{
  queue:[{t:2/30,frame:new Sample(16,9)}],start:0,wanted:2/30,extra:0,loading:true,latestRestart:-1,hit:true
})
slot(bottom.id).exact=reader
top.show(2,'lime');hold(3)
assert.equal(reader.hit,false)
const sample=new Sample(16,9)
sample.getContext('2d').fillStyle='blue';sample.getContext('2d').fillRect(0,0,16,9)
reader.queue.push({t:3/30,frame:sample});paint(3)
assert.deepEqual(center(),[0,255,0]);assert.deepEqual(edge(),[0,0,255])
slot(bottom.id).exact=undefined

// Seek and resize while paused, then cross directly into a new masked cut.
clock.rate=0;set({quality:360})
main.show(1,'blue');top.show(0,'red');top.seeking=true;hold(1)
top.seeking=false;paint(1)
assert.equal(out.width,640);assert.deepEqual(center(),[255,0,0])
upper.matte={source:stencil.id,mode:'alpha'}
main.show(4,'blue');other.show(30,'lime');hold(4)
media(matte.id).show(0,'white');paint(4)
assert.deepEqual(center(),[0,255,0]);assert.deepEqual(edge(),[0,0,255])
top.show(2,'yellow');paint(4)
assert.deepEqual(center(),[0,255,0],'an expired overlay returned after a late refresh')
// A pre-rendered composite needs no source layers. Keep its pixels while
// the native readers catch up after leaving the cached region.
const cached=engine['pictures'],readCache=cached.at
cached.at=()=>sample as unknown as VideoFrame
clock.rate=1;other.readyState=1;paint(5)
assert.equal(out.dataset.cached,'1');assert.deepEqual(center(),[0,0,255])
cached.at=readCache;main.show(5,'red');hold(5)
main.show(6,'blue');paint(6)
assert.equal(out.dataset.cached,'0');assert.deepEqual(center(),[0,0,255])
paint(7)
assert.deepEqual(center(),[0,0,0],'an intentional gap must clear the picture')

// Decode takes longer than one pointer move. The complete in-flight sample
// should land during motion without changing the latest transport position.
clock.rate=0;upper.matte=undefined
const scrub=(f:number)=>{clock.jogAt=f;clock.jogTime=now+34;paint(f)}
main.show(1,'red');top.show(0,'lime');top.readyState=1;scrub(1)
assert.deepEqual(center(),[0,0,0])
top.readyState=4;scrub(2)
assert.equal(clock.frame,2);assert.deepEqual(center(),[0,255,0]);assert.deepEqual(edge(),[255,0,0])
main.show(2,'blue');top.show(1,'yellow');now+=45;paint(2)
assert.deepEqual(center(),[255,255,0]);assert.deepEqual(edge(),[0,0,255])
off();engine.destroy()

async function wakeup(){
  let reads=0,firstHit=0
  const video=Object.assign(Object.create(ExactVideo.prototype),{
    queue:[],wanted:3/30,limit:3,refresh:()=>{firstHit||=reads},
    iter:{next:async()=>++reads===1?{value:{t:3/30,frame:sample},done:false}:{done:true}}
  })
  await video.pump()
  assert.equal(firstHit,1,'a matching sample with known duration should wake the monitor immediately')
  console.log('预览叠层、延迟解码、剪口、遮罩、暂停变更清晰度、预渲染及空隙通过')
}
void wakeup()
