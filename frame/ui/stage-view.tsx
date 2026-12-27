import React,{useEffect,useLayoutEffect,useRef,useState,memo} from 'react'
import {clamp} from '../core/model'
import {type Program,type Element,type Vector,type Knot,knot,stageSize,sample,validStage} from '../core/stage'
import {preset,type Preset} from '../core/stage-presets'
import {warmArt} from './font-files'
import {fail} from './store'
import {illustrate} from '../core/illustrate'
import {shapeAt,shapeChange,deleteVertex,appendVertex,splitVertex,nearestSpan,svgCurve} from '../core/morph'
import {poseAt,animate,type Patch} from './stage-fields'
import {drag,useResize} from './common'

export const PreviewCard=memo(function PreviewCard({kind}:{kind:Preset}){
 const ref=useRef<HTMLCanvasElement>(null)
 useEffect(()=>{
   const canvas=ref.current!
   let idle=0
   const observer=new IntersectionObserver(items=>{
     if(!items.some(x=>x.isIntersecting))return
     observer.disconnect()
     idle=requestIdleCallback(()=>{
       const d=preset(kind,{w:1280,h:720,fps:30,frames:135})
       const at=({blow:12,paper:22,echo:39,trail:53,reticle:53,starfall:50} as Record<string,number>)[kind]||62
       illustrate(canvas.getContext('2d')!,d,at,canvas.width,canvas.height)
     },{timeout:500})
   },{rootMargin:'90px'})
   observer.observe(canvas)
   return ()=>{observer.disconnect();if(idle)cancelIdleCallback(idle)}
 },[kind])
 return <canvas ref={ref} width={224} height={126}/>
})
type Props={d:Program;row:Element;f:number;playing:boolean;write:boolean;edit:boolean;update:Patch;bg:string;guide:boolean}
function SceneHandles({row,f,write,update,d,edit,guide}:Props){
 const {w,h}=stageSize(d)
 const ref=useRef<SVGSVGElement>(null)
 const a=poseAt(row,f)
 const head=a.x*w,top=a.y*h,rot=a.rot*Math.PI/180,co=Math.cos(rot),si=Math.sin(rot)
 const path=edit&&row.type==='shape'&&row.glyph==='path'
 const age=clamp(f-row.first,0,row.len-1)
 const knots=path?shapeAt(row,age).knots:[]
 const shadow=path&&guide?row.morph?.findLast(k=>k.f<age):undefined
 const screen=(e:PointerEvent|React.PointerEvent)=>{
    const bounds=ref.current!.getBoundingClientRect()
    return [(e.clientX-bounds.left)*w/Math.max(1,bounds.width),(e.clientY-bounds.top)*h/Math.max(1,bounds.height)]
 }
 const relative=(e:PointerEvent|React.PointerEvent,curve:Vector)=>{
   const [x,y]=screen(e),u=x-head,v=y-top,k=Math.max(a.scale,.00001)
   return [clamp(((co*u+si*v)/k-curve.cx)/Math.max(1,curve.w)+.5,-5,6),clamp(((-si*u+co*v)/k-curve.cy)/Math.max(1,curve.h)+.5,-5,6)]
 }
 function start(e:React.PointerEvent){
   if(e.button!==0||row.locked||row.hidden||f<row.first||f>=row.first+row.len)return
   if(path){
     const [x,y]=relative(e,row)
     if(row.knots.length<128){
       const hit=nearestSpan(row,age,x,y)
       const near=hit.distance*a.scale*(ref.current?.getBoundingClientRect().width||1)/w
       if(near<8||e.shiftKey)update(splitVertex(row,hit.i,hit.t))
       else update(appendVertex(row,age,x,y))
     }
     return
   }
   const [x,y]=screen(e)
   drag(e,v=>{
      if(!ref.current)return
      const [u,q]=screen(v)
      const dx=(u-x)/w,dy=(q-y)/h
      update(animate(row,f,{x:clamp(a.x+(v.shiftKey&&Math.abs(dy)>Math.abs(dx)?0:dx),-4,5),y:clamp(a.y+(v.shiftKey&&Math.abs(dx)>=Math.abs(dy)?0:dy),-4,5)},write),'canvas')
   },undefined,'grabbing')
 }
 function node(e:React.PointerEvent,curve:Vector,i:number,type:'a'|'b'|'point'){
    e.stopPropagation()
    if(row.locked||e.button!==0)return
    drag(e,v=>{
      if(!ref.current)return
      const [x,y]=relative(v,curve),q={...knots[i]}
      const rel=(n:number)=>clamp(n,-5,5)
      const dx=rel(x-q.x),dy=rel(y-q.y)
      if(type==='point'){q.x=x;q.y=y}
      else if(type==='a'){q.ax=dx;q.ay=dy;if(!v.altKey){q.bx=-dx;q.by=-dy}}
      else {q.bx=dx;q.by=dy;if(!v.altKey){q.ax=-dx;q.ay=-dy}}
      update(shapeChange(curve,age,i,q),'node-'+age+'-'+i)
    },undefined,'crosshair')
 }
 const r=Math.min(145,Math.max(5,17/Math.max(.01,a.scale)))
 const inTime=f>=row.first&&f<row.first+row.len&&!row.hidden
 const motion=guide&&!path&&row.keys.length>1?Array.from({length:80},(_,i)=>{
   const k=sample(row.keys,i/79*(row.len-1))
   return k.x*w+','+k.y*h
 }).join(' '):''
 return <svg ref={ref} xmlns="http://www.w3.org/2000/svg" className={'art-overlay'+(path?' drawing':'')} onPointerDown={start} viewBox={'0 0 '+w+' '+h} preserveAspectRatio="none">
   {motion&&<polyline points={motion} stroke="#ebc77b" strokeWidth="1" fill="none" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" opacity=".8"/>}
   {inTime&&<g transform={`translate(${head} ${top}) rotate(${a.rot}) scale(${a.scale})`}>
    {path?<g transform={`translate(${row.cx} ${row.cy})`}>
      {shadow&&<path d={svgCurve(row,shadow.knots)} fill="none" stroke="#ffd18d99" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" pointerEvents="none"/>}
      <path d={svgCurve(row,knots)} fill="none" stroke="#9efad8a0" strokeWidth="1" vectorEffect="non-scaling-stroke" pointerEvents="none"/>
      {knots.map((q,i)=>{
        const x=(q.x-.5)*row.w,y=(q.y-.5)*row.h
        return <g transform={`translate(${x} ${y})`} key={i}>
          {(['a','b'] as const).map(key=>{
            const dx=q[key==='a'?'ax':'bx']*row.w,dy=q[key==='a'?'ay':'by']*row.h
            if(Math.abs(dx)+Math.abs(dy)<.01)return null
            return <g key={key}>
             <line x2={dx} y2={dy} stroke="#efc271" vectorEffect="non-scaling-stroke"/>
             <circle cx={dx} cy={dy} r={r*.78} fill="#f4cc83" vectorEffect="non-scaling-stroke" stroke="#433420" onPointerDown={e=>node(e,row,i,key)}/>
            </g>
          })}
          <rect x={-r} y={-r} width={r*2} height={r*2} vectorEffect="non-scaling-stroke" stroke="#162d28" fill="#83eacc" onPointerDown={e=>node(e,row,i,'point')}
           onContextMenu={e=>{e.preventDefault();if(!row.locked&&row.knots.length>2)update(deleteVertex(row,i))}}
           onDoubleClick={e=>{
            if(row.locked)return
            const smooth=q.ax||q.bx||q.ay||q.by
            update(shapeChange(row,age,i,knot(q.x,q.y,smooth?0:.075,0)))
           }}/>
        </g>
      })}
    </g>:guide&&<>
      {row.type==='emitter'&&row.area==='circle'?<ellipse rx={row.w/2} ry={row.h/2} stroke="#6be6c780" fill="none" vectorEffect="non-scaling-stroke" strokeDasharray="5 4"/>:
       !(row.type==='emitter'&&row.area==='point')&&<rect x={-row.w/2+(row.type==='shape'?row.cx:0)} y={-(row.type==='emitter'&&row.area==='line'||row.type==='shape'&&row.glyph==='line'?0:row.h/2)+(row.type==='shape'?row.cy:0)} width={row.w} height={row.type==='emitter'&&row.area==='line'||row.type==='shape'&&row.glyph==='line'?1:row.h} stroke="#84f7d874" strokeDasharray="5 4" fill="none" vectorEffect="non-scaling-stroke"/>}
      <circle r={r} fill="#112a2499" stroke="#82f0ce" strokeWidth={1.3} vectorEffect="non-scaling-stroke"/>
      <path d={`M ${-r*1.6} 0 H ${r*1.6} M 0 ${-r*1.6} V ${r*1.6}`} stroke="#82f0ce" vectorEffect="non-scaling-stroke"/>
    </>}
   </g>}
 </svg>
}
export function StageView(props:Props){
 const {d,f,playing,bg}=props
 const ref=useRef<HTMLCanvasElement>(null),base=useRef<HTMLCanvasElement>(null)
 const wrap=useRef<HTMLDivElement>(null),size=useResize(wrap)
 const ratio=Math.min((size.w-20)/d.w,(size.h-20)/d.h)
 const w=Math.max(2,Math.round(d.w*ratio)),h=Math.max(2,Math.round(d.h*ratio))
 const mult=Math.min(playing?1:1.5,window.devicePixelRatio||1,1280/Math.max(w,h))
 const sw=Math.max(2,Math.round(w*mult)),sh=Math.max(2,Math.round(h*mult))
 useLayoutEffect(()=>{
   const ctx=ref.current!.getContext('2d')!
   if(!validStage(d))return
   let live=true
   illustrate(ctx,d,f,sw,sh)
   void warmArt(d)?.then(()=>{if(live)illustrate(ctx,d,f,sw,sh)},fail)
   return ()=>{live=false}
 },[d,f,sw,sh])
 useLayoutEffect(()=>{
   const ctx=base.current!.getContext('2d')!
   if(bg==='monitor'){
      const src=document.querySelector<HTMLCanvasElement>('.output-canvas')
      if(src)ctx.drawImage(src,0,0,sw,sh)
   }else ctx.clearRect(0,0,sw,sh)
 },[bg,sw,sh])
 return <div ref={wrap} className="art-viewport">
   <div className={'art-picture art-bg-'+bg} style={{width:w,height:h}}>
     <canvas aria-label="静态参考帧" width={sw} height={sh} ref={base}/>
     <canvas aria-label="动效预览" width={sw} height={sh} ref={ref}/>
     {!playing&&<SceneHandles {...props}/>}
   </div>
 </div>
}
