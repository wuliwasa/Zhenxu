
import type React from 'react'
import {clamp,findClip,atKey,type Clip,type Project,active,assert} from '../core/model'
import {insertKey} from '../core/spline'
import {type Op} from '../core/edit'
import {type XY,type LayerBox,type Delta,type Operation,arrange,arrangeOps,groupMove,bounds,extentOf,handles,joint,inside,localPatch,pinMove} from '../core/canvas-layout'
import type {Compositor} from './compositor'
import {nearGuide,effectiveLines,type GuideSet} from './board-guides'
import {clock} from './clock'
import {state,focus,toast,fail,getP,getS,menu,clipName,edit,set} from './store'
type Change=(p:Partial<GuideSet>)=>void
type Update={ops:Op[];clips:Map<string,Clip>}
function world(engine:Compositor){
 const rect=engine.guides.getBoundingClientRect(),view={w:engine.canvas.width,h:engine.canvas.height}
 const px=view.w/Math.max(1,rect.width)
 const point=(e:{clientX:number;clientY:number}):XY=>({x:(e.clientX-rect.x)*px,y:(e.clientY-rect.y)*view.h/Math.max(1,rect.height)})
 return {view,point,px}
}
export function editable(boxes:LayerBox[]){
 const s=getS()
 for(const b of boxes){
    const row=findClip(s,b.id)
    if(!row||row.c.locked||row.track.locked)return '选区含锁定图层，本次未改动。按住 Shift 点按可以取消选择。'
    if(row.c.adjustment)return '调整层会影响整幅画面，请先取消选中该层。'
 }
 return ''
}
function build(p:Project,frame:number,view:{w:number;h:number},changes:Map<string,Delta>){
 const s=active(p),ops:Op[]=[],clips=new Map<string,Clip>()
 for(const [id,delta] of changes){
   const item=findClip(s,id)
   assert(item&&!item.track.locked&&!item.c.locked,'选区已改变')
   const c=item.c,f=frame-c.start
   assert(f>=0&&f<c.len,'该层在当前帧不显示')
   const patch=localPatch(p,s,c,frame,delta,view)
   if(!Object.keys(patch).length)continue
   if(c.keys.length){
     assert(c.keys.length<1000||c.keys.some(t=>t.f===f),'关键帧已满，请精简动画')
     ops.push({op:'key',id,frame,patch})
     clips.set(id,{...c,keys:insertKey(c,f,patch)})
   }else{
     ops.push({op:'set',id,patch})
     clips.set(id,{...c,...patch})
   }
 }
 return {ops,clips}
}
export function alignNow(engine:Compositor,op:Operation){
 clock.stop()
 const selected=engine.picked(),problem=editable(selected)
 if(problem)return toast(problem,true)
 try{
    const {view}=world(engine)
    const delta=arrange(selected,view,op,engine.board.mode)
    const pending=build(getP(),clock.frame,view,delta)
    if(!pending.ops.length)return toast('当前图层已对齐')
    void edit(arrangeOps[op],pending.ops)
 }catch(e){fail(e)}
}
let cancelGesture:(()=>void)|undefined
export const movingLayer=()=>!!cancelGesture
function gesture(e:React.PointerEvent,cursor:string,move:(m:PointerEvent)=>void,finish:(cancel:boolean,last?:PointerEvent)=>void){
 cancelGesture?.()
 e.preventDefault();e.stopPropagation()
 const prev=document.body.style.cursor
 document.body.style.cursor=cursor
 const ctl=new AbortController(),o={signal:ctl.signal}
 let raf=0,pending:PointerEvent|undefined,x=e.clientX,y=e.clientY
 const flush=()=>{
   raf=0
   const current=pending;pending=undefined
   if(current){x=current.clientX;y=current.clientY;move(current)}
 }
 const stop=(cancel=true,last?:PointerEvent)=>{
   if(ctl.signal.aborted)return
   cancelGesture=undefined;ctl.abort();document.body.style.cursor=prev
   if(raf)cancelAnimationFrame(raf)
   if(!cancel&&last){
     if(last.clientX!==x||last.clientY!==y)pending=last
     else pending=undefined
     try{flush()}catch(err){cancel=true;fail(err)}
   }
   finish(cancel,last)
 }
 cancelGesture=()=>stop()
 window.addEventListener('pointermove',m=>{
    if(m.pointerId!==e.pointerId)return
    pending=m
    if(!raf)raf=requestAnimationFrame(()=>{try{flush()}catch(err){stop();fail(err)}})
 },o)
 window.addEventListener('pointerup',m=>{if(m.pointerId===e.pointerId)stop(false,m)},o)
 window.addEventListener('pointercancel',()=>stop(),o)
 window.addEventListener('blur',()=>stop(),o)
 window.addEventListener('keydown',k=>{
    if(k.key==='Escape'){k.preventDefault();k.stopImmediatePropagation();stop()}
 },{...o,capture:true})
}
export function hits(engine:Compositor,at:XY,px:number){
 return engine.boxes.filter(b=>inside(b,at,px*.75)).reverse()
}
function toggle(id:string,add:boolean){
 if(!add)return focus([id])
 const before=state.focus
 focus(before.includes(id)?before.filter(q=>q!==id):[...before,id])
}
export function boardMenu(e:React.MouseEvent,engine:Compositor,show:()=>void){
 clock.stop()
 const {point,px}=world(engine),here=hits(engine,point(e),px),s=getS()
 const ids=engine.picked(),disabled=!ids.length
 menu(e,[
   {label:'排版与参考线',run:show},
   {label:'选中此处各层',disabled:!here.length,run:()=>focus(here.map(b=>b.id))},
   {label:'清除选区',disabled,run:()=>focus([])},
   ...here.map((b,i)=>{
     const hit=findClip(s,b.id)
     const name=hit?(hit.track.name+' · '+clipName(hit.c)).replace(/\s+/g,' ').slice(0,45):''
     return {label:(state.focus.includes(b.id)?'✓ ':'')+name,sep:!i,run:()=>toggle(b.id,e.shiftKey)}
   })
 ])
}
const same=(p:Project,frame:number)=>p.id===state.snap?.project.id&&p.active===state.snap.project.active&&p.revision===state.snap.project.revision&&frame===clock.frame&&!clock.playing
export function pointerLook(e:React.PointerEvent,engine:Compositor){
 if(e.buttons||clock.playing)return
 const {point,px,view}=world(engine),at=point(e),picked=engine.picked()
 const handle=handles(picked,at,view,px),guide=nearGuide(engine.board,at,view,px)
 const style=handle==='scale'?'nwse-resize':handle==='rotate'?'crosshair':guide?(guide.axis==='x'?'ew-resize':'ns-resize'):hits(engine,at,px).length?'move':'default'
 if(engine.guides.style.cursor!==style)engine.guides.style.cursor=style
}
export function boardDown(e:React.PointerEvent,engine:Compositor,change:Change){
 if(e.button!==0)return false
 clock.stop()
 const p=getP(),s=active(p),frame=clock.frame
 const {view,point,px}=world(engine),from=point(e),cfg=engine.board
 const picked=engine.picked(),list=hits(engine,from,px)
 const handle=!e.ctrlKey&&!e.metaKey?handles(picked,from,view,px):undefined
 const guide=!handle&&!e.ctrlKey?nearGuide(cfg,from,view,px):undefined
 if(guide){
    const {axis,i}=guide,dim=axis==='x'?view.w:view.h,units=axis==='x'?s.w:s.h
    const lines=cfg[axis].slice()
    let remove=false
    gesture(e,axis==='x'?'ew-resize':'ns-resize',m=>{
       const q=point(m),x=q[axis]/dim
       remove=x<-.005||x>1.005
       const pixel=Math.round(clamp(x,0,1)*units)
       lines[i]=pixel/units
       engine.board={...cfg,[axis]:lines}
       engine.reading={point:q,message:remove?'松开移除':axis.toUpperCase()+'  '+pixel+' px'}
       engine.drawGuide()
    },cancel=>{
       engine.reading=undefined
       engine.board=cfg
       if(!cancel&&same(p,frame))change({[axis]:remove?lines.filter((_,j)=>j!==i):lines})
       engine.drawGuide()
    })
    return true
 }
 const cycle=e.ctrlKey||e.metaKey
 const current=cycle?list.findIndex(b=>state.focus.includes(b.id)):-1
 const target=list[(current+1)%Math.max(1,list.length)]
 if(!handle){
   if(!target){if(!e.shiftKey)focus([]);return false}
   if(e.shiftKey){toggle(target.id,true);return true}
   if(!state.focus.includes(target.id)||cycle)focus([target.id])
 }
 const selected=engine.picked()
 if(!selected.length)return true
 const blocked=editable(selected)
 if(blocked){toast(blocked,true);return true}
 const group=joint(selected),a=extentOf(selected),other=cfg.layers?engine.boxes.filter(b=>!state.focus.includes(b.id)):[]
 const pivot={x:group.cx,y:group.cy},dist=Math.hypot(from.x-pivot.x,from.y-pivot.y)
 const targets=effectiveLines(cfg)
 const scales=selected.map(b=>{const c=findClip(s,b.id)!.c;return atKey(c,frame-c.start).scale})
 const lower=Math.max(...scales.map(k=>.02/k)),upper=Math.min(...scales.map(k=>12/k))
 let patch:Update|undefined,angle=0,lastAngle=Math.atan2(from.y-pivot.y,from.x-pivot.x)
 const label=handle==='rotate'?'旋转图层':handle==='scale'?'缩放图层':'移动图层'
 const before=state.layers
 let working:Map<string,Clip>|undefined
 gesture(e,handle==='rotate'?'crosshair':handle==='scale'?'nwse-resize':'move',m=>{
   if(!same(p,frame))return
   const at=point(m),dx=at.x-from.x,dy=at.y-from.y
   if(!patch&&Math.abs(dx)+Math.abs(dy)<2.5*px)return
   let changes:Map<string,Delta>
   if(handle==='scale'){
     let ratio=Math.hypot(at.x-pivot.x,at.y-pivot.y)/Math.max(.01,dist)
     if(m.shiftKey)ratio=Math.round(ratio*10)/10
     ratio=clamp(ratio,lower,upper)
     changes=groupMove(selected,pivot,{x:0,y:0,ratio})
     engine.reading={point:at,message:(ratio*100).toFixed(1)+'%'}
   }else if(handle==='rotate'){
     const current=Math.atan2(at.y-pivot.y,at.x-pivot.x),delta=current-lastAngle
     angle+=Math.atan2(Math.sin(delta),Math.cos(delta))
     lastAngle=current
     const rot=m.shiftKey?Math.round(angle*12/Math.PI)*Math.PI/12:angle
     changes=groupMove(selected,pivot,{x:0,y:0,angle:rot})
     engine.reading={point:at,message:(rot*180/Math.PI).toFixed(1)+'°'}
   }else{
     const snap=cfg.magnet&&!m.altKey&&!m.ctrlKey?pinMove(a,dx,dy,view,6*px,targets,other,state.safe):{dx,dy,result:{}}
     let u=snap.dx,v=snap.dy
     if(m.shiftKey){
       if(Math.abs(dx)>Math.abs(dy)){v=0;delete snap.result.y}
       else {u=0;delete snap.result.x}
     }
     changes=groupMove(selected,pivot,{x:u,y:v})
     engine.reading={point:at,line:snap.result,message:'X  '+Math.round((pivot.x+u)/view.w*s.w)+'   Y  '+Math.round((pivot.y+v)/view.h*s.h)}
   }
   patch=build(p,frame,view,changes)
   working=patch.clips
   set({layers:working});clock.paint()
 },async cancel=>{
   const ok=same(p,frame)
   try{
      if(!cancel&&ok&&patch?.ops.length)await edit(label,patch.ops)
      else if(!ok&&patch&&!cancel)toast('画面或工程已改变，已取消本次拖动。',true)
   }finally{
      engine.reading=undefined
      if(working&&state.layers===working)set({layers:before})
      clock.paint()
   }
 })
 return true
}
