import {edgeSpeed} from '../core/marquee'
import {clamp} from '../core/model'

type ScrubOptions={
 head:number;pad:number;px:number;lastFrame:number;handle?:boolean
 drag:AbortController;valid:()=>boolean;seek:(frame:number)=>void
}

// Keep the pointer in screen coordinates. Recompute the frame from the actual
// scroll position after each pan, even when the pointer has stopped moving.
export function scrubTimeline(el:HTMLElement,e:PointerEvent,{head,pad,px,lastFrame,drag,valid,seek,handle}:ScrubOptions){
 const host=el.ownerDocument.defaultView!,pointer=e.pointerId,x0=e.clientX
 const left=el.getBoundingClientRect().left+head,right=left+el.clientWidth-head,zero=left+pad
 const options={signal:drag.signal,capture:true}
 let x=x0,minX=x0,maxX=x0,last=-1,raf=0,time:number|undefined,remainder=0,panningRight=false
 const offset=()=>clamp(x,left+1,right-2)-zero
 function visit(){
   const scroll=el.scrollLeft
   // At high zoom the nearest frame can lie behind the track names or offscreen.
   const lo=Math.max(0,Math.ceil((scroll+left-zero)/px)),hi=Math.floor((scroll+right-1-zero)/px)
   const frame=clamp(Math.round((scroll+offset())/px),lo,panningRight?Math.min(lastFrame,hi):hi)
   if(frame!==last)seek(last=frame)
 }
 function schedule(){
   if(!raf&&!drag.signal.aborted)raf=host.requestAnimationFrame(draw)
 }
 function draw(now:number){
   raf=0
   if(!valid()){drag.abort();return}
   // A drag that began at the edge can retreat and approach that same edge.
   const speed=edgeSpeed(x,x<(left+right)/2?maxX:minX,left,right),scroll=el.scrollLeft
   // The extra space after the last shot is for editing. Don't keep panning
   // into it when a sequence already fits in the viewport.
   const limit=Math.min(el.scrollWidth-el.clientWidth,Math.ceil(lastFrame*px-offset()))
   if(speed<=0)panningRight=false
   if(speed>0&&scroll<limit||speed<0&&scroll>0){
     panningRight=speed>0
     const dt=time===undefined?1:clamp((now-time)*.06,0,3)
     const target=speed>0?Math.min(limit,scroll+speed*dt+remainder):Math.max(0,scroll+speed*dt+remainder)
     el.scrollLeft=target
     // Preserve subpixel steps on high-refresh displays with integer scrolling.
     remainder=clamp(target-el.scrollLeft,-1,1)
     time=now
     if(speed>0?target<limit:target>0)schedule()
   }
   if(!raf){time=undefined;remainder=0}
   visit()
 }
 // A handle against a screen edge may leave no more room to move outward.
 // Wait for a deliberate hold. A tap on the ruler must never start panning.
 if(handle&&(x0<=left+12||x0>=right-12)){
   const timer=host.setTimeout(()=>{
     if(drag.signal.aborted||minX<x0-3||maxX>x0+3)return
     if(x0<=left+12)maxX=left+24
     else minX=right-24
     schedule()
   },350)
   drag.signal.addEventListener('abort',()=>host.clearTimeout(timer),{once:true})
 }
 drag.signal.addEventListener('abort',()=>{
   if(raf)host.cancelAnimationFrame(raf)
   el.classList.remove('scrubbing')
   if(el.hasPointerCapture(pointer))el.releasePointerCapture(pointer)
 },{once:true})
 host.addEventListener('pointermove',p=>{
   if(p.pointerId!==pointer)return
   x=p.clientX;minX=Math.min(minX,x);maxX=Math.max(maxX,x);schedule()
 },options)
 host.addEventListener('pointerup',p=>{
   if(p.pointerId!==pointer)return
   if(valid()){x=p.clientX;visit()}
   drag.abort()
 },options)
 host.addEventListener('pointercancel',p=>{if(p.pointerId===pointer)drag.abort()},options)
 el.addEventListener('lostpointercapture',p=>{if(p.pointerId===pointer)drag.abort()},options)
 host.addEventListener('blur',()=>drag.abort(),options)
 host.addEventListener('keydown',k=>{if(k.key==='Escape')drag.abort()},options)
 el.classList.add('scrubbing')
 try{el.setPointerCapture(pointer)}catch{/* The window listeners also handle a fast release. */}
 visit()
}
