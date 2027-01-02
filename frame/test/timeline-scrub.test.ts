import assert from 'node:assert/strict'
import {scrubTimeline} from '../ui/timeline-scrub'

// The viewport has a customised sticky header and rounds scroll writes to
// whole CSS pixels. Deliver a single mouse move, then only animation frames.
const head=193,pad=10,left=37+head,right=37+1230,zero=left+pad
function gesture(px=3.2,lastFrame=20000,start=zero+100,initial=3200,handle=false){
 const drag=new AbortController(),frames:number[]=[],pending=new Map<number,FrameRequestCallback>()
 let position=initial,valid=true,index=0,time=0,captured=false
 let hold:(()=>void)|undefined
 const host=Object.assign(new EventTarget(),{
   setTimeout(fn:()=>void){hold=fn;return 1},clearTimeout(){hold=undefined},
   requestAnimationFrame(fn:FrameRequestCallback){pending.set(++index,fn);return index},
   cancelAnimationFrame(id:number){pending.delete(id)}
 })
 const view=Object.assign(new EventTarget(),{
   ownerDocument:{defaultView:host},clientWidth:1230,scrollWidth:Math.max(1230,Math.ceil(head+lastFrame*px+330)),
   getBoundingClientRect:()=>({left:37}),classList:new class extends Set<string>{remove(k:string){this.delete(k)}}(),
   setPointerCapture(){captured=true},hasPointerCapture(){return captured},releasePointerCapture(){captured=false}
 })
 Object.defineProperty(view,'scrollLeft',{get:()=>position,set:(value:number)=>{position=Math.round(value)}})
 const pointer=(name:string,x:number,id=1)=>Object.assign(new Event(name),{pointerId:id,clientX:x})
 const send=(name:string,x=0,id=1)=>(name==='lostpointercapture'?view:host).dispatchEvent(pointer(name,x,id))
 function tick(n=1,hz=60){
   for(let i=0;i<n;i++){
     time+=1000/hz
     const work=[...pending.values()];pending.clear()
     for(const run of work)run(time)
   }
 }
 scrubTimeline(view as unknown as HTMLElement,pointer('pointerdown',start) as PointerEvent,
   {head,pad,px,lastFrame,drag,handle,valid:()=>valid,seek:f=>frames.push(f)})
 return {send,tick,frames,drag,pending,hold:()=>hold?.(),move:(x:number)=>send('pointermove',x),
   escape:()=>host.dispatchEvent(Object.assign(new Event('keydown'),{key:'Escape'})),invalidate:()=>{valid=false},
   get x(){return position},get frame(){return frames.at(-1)!},get cursor(){return zero+frames.at(-1)!*px-position},
   get released(){return !captured&&!view.classList.has('scrubbing')&&!pending.size&&drag.signal.aborted}}
}

const g=gesture()
assert.equal(g.frame,Math.round((3200+100)/3.2))
g.send('pointermove',right,2);g.send('pointerup',right,2);g.tick()
assert.equal(g.frames.length,1)
g.move(right-2);g.tick(10)
const after=g.x,frame=g.frame
assert(after>3200)
g.tick(20)
assert(g.x>after&&g.frame>frame)
assert.equal(g.frame,Math.round((g.x+right-2-zero)/3.2))
g.move(zero+240);g.tick()
const parked=g.x
g.tick(10)
assert.equal(g.x,parked);assert.equal(g.pending.size,0)
g.move(left-150);g.tick(14)
assert(g.x<parked&&g.cursor>=left&&g.cursor<=left+4)
g.move(right+120);g.send('pointerup',zero+99)
assert.equal(g.frame,Math.round((g.x+99)/3.2))
assert(g.released)

for(const reason of ['blur','pointercancel','lostpointercapture','Escape','unmount','changed']){
 const d=gesture()
 d.move(right+200);d.tick(5)
 const x=d.x,f=d.frame
 if(reason==='Escape')d.escape()
 else if(reason==='unmount')d.drag.abort()
 else if(reason==='changed')d.invalidate()
 else d.send(reason)
 d.tick(8);d.send('pointerup',left)
 assert(d.released,reason);assert.equal(d.x,x);assert.equal(d.frame,f)
}
const exact=gesture(3,2000,zero+10,0)
exact.move(right+300);exact.tick(500)
assert.equal(exact.frame,2000);assert.equal(exact.pending.size,0)
exact.move(left-50);exact.tick(500)
assert.equal(exact.frame,0);assert.equal(exact.x,0);assert.equal(exact.pending.size,0)
const fitted=gesture(2,490,right-12,0)
fitted.move(right);fitted.tick(30)
assert.equal(fitted.x,0)
const atEdge=gesture(3,10000,right-2)
const held=gesture(3,10000,right-2,3200,true)
held.tick(4);assert.equal(held.x,3200)
held.hold();held.tick(10);assert(held.x>3200)
held.send('pointerup',right-2);assert(held.released)
const tap=gesture(3,10000,left+3,3200,true)
tap.send('pointerup',left+3);tap.hold();tap.tick(5);assert.equal(tap.x,3200)
atEdge.move(right-1);atEdge.tick(10)
assert.equal(atEdge.x,3200)
atEdge.move(right-100);atEdge.tick();atEdge.move(right-2);atEdge.tick(10)
assert(atEdge.x>3200)
const compressed=gesture(.073,60999,zero+100,3200)
compressed.move(right+20);compressed.tick(150)
assert.equal(compressed.frame,60999)
assert.equal(compressed.pending.size,0)
compressed.send('pointerup',right+20)
assert.equal(compressed.frame,60999)
const zoomed=gesture(68.25)
zoomed.move(right+500)
for(let i=0;i<60;i++){zoomed.tick();assert(zoomed.cursor<right&&zoomed.cursor>=right-71)}
const slow=gesture()
slow.move(right-23);slow.tick(144,144)
assert(Math.abs(slow.x-3260)<=2)
console.log('时间线拖动按下定位、静止边缘滚动、反向、首尾边界、松手、取消和高刷新率通过')
