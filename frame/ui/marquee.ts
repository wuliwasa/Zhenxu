import {useLayoutEffect,useRef,useState,type PointerEvent as ReactPointerEvent,type RefObject} from 'react'
import {clamp,lengthOf,type Sequence,type Track} from '../core/model'
import {edgeSpeed,marqueeQuery,marqueeRect} from '../core/marquee'
import {clock} from './clock'
import {state,focus,set} from './store'

type Geometry={
 viewport:RefObject<HTMLDivElement|null>;s:Sequence;px:number;head:number;pad:number;ruler:number
 heightOf:(t:Track)=>number;height:number;w:number;h:number
}

// Hold a private selection until release. Painting the box must not seek media,
// change the inspector, or publish hundreds of temporary selections to the editor.
export function useMarquee({viewport,s,px,head,pad,ruler,heightOf,height,w,h}:Geometry){
 const box=useRef<HTMLDivElement>(null),badge=useRef<HTMLSpanElement>(null)
 const abort=useRef<(()=>void)|undefined>(undefined)
 const [preview,show]=useState<Set<string>>()
 const revision=state.snap?.project.revision
 useLayoutEffect(()=>()=>abort.current?.(),[s.id,revision,px,head,height,w,h])
 function start(e:ReactPointerEvent){
   if(e.button!==0||!e.isPrimary||abort.current||!viewport.current||!box.current||!badge.current)return
   const el=viewport.current,outline=box.current,label=badge.current
   const bounds=el.getBoundingClientRect()
   const left=bounds.left+head,top=bounds.top+ruler,right=bounds.left+el.clientWidth,bottom=bounds.top+el.clientHeight
   if(e.clientX<left||e.clientY<top||e.clientX>=right||e.clientY>=bottom)return
   e.preventDefault()
   el.focus({preventScroll:true})
   clock.stop()
   const pointer=e.pointerId,x0=e.clientX,y0=e.clientY
   const origin={x:x0-left-pad+el.scrollLeft,y:y0-top+el.scrollTop}
   const mode=e.ctrlKey||e.metaKey?(e.shiftKey?'add':'toggle'):'replace'
   const initial=state.focus,individual=e.altKey,project=state.snap?.project.id
   const valid=()=>el.isConnected&&!state.modal&&state.snap?.project.id===project&&state.snap?.project.active===s.id&&state.snap.project.revision===revision
   const listeners=new AbortController(),options={signal:listeners.signal,capture:true}
   let x=x0,y=y0,raf=0,lastTime=0,done=false
   let query:ReturnType<typeof marqueeQuery>|undefined,shown:Set<string>|undefined
   function sample(p:PointerEvent){
     x=p.clientX;y=p.clientY
     if(!query&&Math.hypot(x-x0,y-y0)>=4){
       query=marqueeQuery(s.tracks,heightOf,px,initial,mode,individual)
     }
   }
   function position(){
     const cur={x:clamp(x,left,right)-left-pad+el.scrollLeft,y:clamp(y,top,bottom)-top+el.scrollTop}
     return marqueeRect(origin,cur)
   }
   function schedule(){
     if(query&&!done&&!raf)raf=requestAnimationFrame(draw)
   }
   function draw(now:number){
     raf=0
     if(!query||done)return
     if(!valid()){finish();return}
     const dx=edgeSpeed(x,x0,left,right),dy=edgeSpeed(y,y0,top,bottom)
     const elapsed=lastTime?clamp((now-lastTime)*.06,.6,2):1
     lastTime=now
     const sx=el.scrollLeft,sy=el.scrollTop
     if(dx)el.scrollLeft+=dx*elapsed
     if(dy)el.scrollTop+=dy*elapsed
     const scrollX=el.scrollLeft,scrollY=el.scrollTop
     if(sx!==scrollX||sy!==scrollY)schedule()
     const rect=position(),next=query(rect)
     // Clip both elements to the moving viewport so neither grows scrollWidth.
     const l=scrollX+head,t=scrollY+ruler,r=scrollX+right-bounds.left,b=scrollY+bottom-bounds.top
     if(!shown)el.classList.add('marquee-active')
     if(!shown||shown.size!==next.size||!sameSet(shown,next)){
       shown=next
       show(next)
       label.textContent=next.size+' 个片段'
     }
     const x1=clamp(head+pad+rect.left,l,r-1),y1=clamp(ruler+rect.top,t,b-1)
     const style=outline.style
     style.left=x1+'px';style.top=y1+'px'
     style.width=Math.max(1,Math.min(r,head+pad+rect.right)-x1)+'px'
     style.height=Math.max(1,Math.min(b,ruler+rect.bottom)-y1)+'px'
     label.style.left=clamp(l+x-left+(x>right-110?-95:12),l+3,r-85)+'px'
     label.style.top=clamp(t+y-top+(y<top+30?12:-28),t+2,b-24)+'px'
   }
   function finish(up?:PointerEvent){
     if(done)return
     done=true;abort.current=undefined
     listeners.abort()
     if(raf)cancelAnimationFrame(raf)
     el.classList.remove('marquee-active')
     if(el.hasPointerCapture(pointer))el.releasePointerCapture(pointer)
     show(undefined)
     if(!up||!valid())return
     // A fast flick can end before the first animation frame.
     if(query){
       const rect=position(),ids=[...query(rect)],len=lengthOf(s)
       const a=clamp(Math.round(rect.left/px),0,len),b=clamp(Math.round(rect.right/px),0,len)
       focus(ids)
       set({recutBand:mode==='replace'&&rect.right-rect.left>=4&&a<b?[a,b]:undefined})
     }
     else {focus([]);clock.scrub(Math.max(0,Math.round(origin.x/px)))}
   }
   abort.current=()=>finish()
   window.addEventListener('pointermove',p=>{if(p.pointerId===pointer){sample(p);schedule()}},options)
   window.addEventListener('pointerup',p=>{if(p.pointerId===pointer){sample(p);finish(p)}},options)
   window.addEventListener('pointercancel',p=>{if(p.pointerId===pointer)finish()},options)
   el.addEventListener('lostpointercapture',p=>{if(p.pointerId===pointer)finish()},options)
   window.addEventListener('blur',()=>finish(),options)
   el.addEventListener('scroll',schedule,options)
   window.addEventListener('keydown',k=>{
     if(k.key==='Escape'){k.preventDefault();k.stopPropagation();finish()}
     else if(query&&!['Control','Shift','Alt','Meta'].includes(k.key))k.stopPropagation()
   },options)
   // The native pointer may already have ended after a slow frame. The window
   // listeners still handle release and cancellation when capture is unavailable.
   try{el.setPointerCapture(pointer)}catch{if(!el.isConnected)finish()}
 }
 return {start,preview,box,badge}
}
function sameSet(a:Set<string>,b:Set<string>){
 for(const id of a)if(!b.has(id))return false
 return true
}
