import React,{useLayoutEffect,useRef} from 'react'
import {type Clip,type Track,type Asset,tc,end} from '../core/model'
import {hitAt,viewClips} from '../core/timeline-index'
type Props={t:Track;clips:Clip[];lo:number;hi:number;px:number;pad:number;height:number;fps:number;assets:Map<string,Asset>;chosen:Set<string>;down:(e:React.PointerEvent,c:Clip)=>void;context:(e:React.MouseEvent,c:Clip)=>void;jump:(c:Clip)=>void;empty:(e:React.PointerEvent)=>void}
export function DenseStrip({t,clips,lo,hi,px,pad,height,fps,assets,chosen,down,context,jump,empty}:Props){
 const holder=useRef<HTMLCanvasElement>(null)
 const width=Math.ceil(Math.min(15000,(hi-lo)*px))+4
 useLayoutEffect(()=>{
   const el=holder.current!
   const g=el.getContext('2d')!
   const dpi=Math.min(devicePixelRatio||1,2)
   el.width=width*dpi;el.height=height*dpi
   g.scale(dpi,dpi)
   const selected:Clip[]=[]
   for(const c of clips){
     if(c.len*px>=9)continue
     const a=assets.get(c.asset||''),bad=a?.changed||a?.offline
     const x=(c.start-lo)*px,y=c.len*px
     const w=Math.max(1,y-(y>2?.8:0))
     g.globalAlpha=c.hidden||t.hidden?.45:1
     g.fillStyle=bad?'#7d333c':c.color||(c.type==='audio'?'#20473f':c.type==='text'?c.caption?'#5e4e2f':'#594378':'#24475f')
     g.fillRect(x,3,w,height-6)
     g.fillStyle=bad?'#ff7b82':c.type==='text'?c.caption?'#cfad64':'#b392d5':c.type==='audio'?'#3fa78e':'#5b9ac5'
     g.fillRect(x,3,w,1.5)
     if(chosen.has(c.id))selected.push(c)
   }
   g.globalAlpha=1
   g.fillStyle='#c8fff1'
   for(const c of selected)g.fillRect((c.start-lo)*px,3,Math.max(2,c.len*px),height-6)
 },[clips,lo,px,width,height,assets,chosen,t.hidden])
 const hit=(clientX:number)=>hitAt(t,lo+(clientX-holder.current!.getBoundingClientRect().left)/px,px)
 return <canvas ref={holder} data-dense={t.id} style={{position:'absolute',top:0,left:pad+lo*px,width,height}} aria-label={t.name+'缩略时间线，双击放大到片段'} onPointerMove={e=>{
   const v=hit(e.clientX)
   e.currentTarget.title=v?(v.text||v.name)+'　'+tc(v.start,fps)+' – '+tc(end(v),fps)+'　双击放大':''
 }} onPointerDown={e=>{
   const y=e.clientY-e.currentTarget.getBoundingClientRect().top
   const c=y>=3&&y<height-4?hit(e.clientX):undefined
   if(c)down(e,c);else empty(e)
 }} onDoubleClick={e=>{const c=hit(e.clientX);if(c)jump(c)}} onContextMenu={e=>{const c=hit(e.clientX);if(c)context(e,c)}}/>
}
