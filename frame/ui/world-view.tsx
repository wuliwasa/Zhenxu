
import React,{useEffect,useRef,useState,useLayoutEffect} from 'react'
import {LoaderCircle,RefreshCw} from 'lucide-react'
import {atPose,cameraId,patch3d,shift3d,titleKey,worldLimits,type World,type Resources,type Contours,type Caption3D,type NodeKey} from '../core/world'
import {clamp} from '../core/model'
import type {GeoInfo} from '../core/scene-model'
import type {Viewport} from './three-engine'
import {call,useProject} from './store'
import {clock} from './clock'
import {mirrorOutput} from './compositor'
import {PlatePlayer} from './plate-player'
import {viewport3D} from './world-load'
import {Button,drag,useResize} from './common'

type Props={sync?:number;shown:React.MutableRefObject<number>;auto:boolean;d:World;id:string;frame:number;playing:boolean;bg:string;grid:boolean;full:boolean;models:Resources;mode:string
 onStatus:(status:string)=>void;geometry:(map:Map<string,GeoInfo>)=>void;select:(id:string)=>void;update:(d:World,label:string,id:string)=>void}
const message=(e:any)=>String(e?.message||e||'三维编辑器初始化失败').replace(/^Error invoking remote method .*?: Error: /,'').slice(-380)
import {fieldLayout} from '../core/field3d'
function layout(d:World){
 return JSON.stringify([d.nodes.map(q=>[q.id,q.kind,q.parent,q.w,q.h,q.d,q.round,q.text,q.file?.key,q.file?.paint,q.plate,q.field&&fieldLayout(q.field)]),d.lights.map(t=>[t.id,t.kind]),d.nodes.some(q=>q.field?.space==='free')?[d.fps,d.nodes.map(q=>[q.first,q.keys])]:null])
}
export function WorldView(props:Props){
 const {d,id,frame,playing,bg,grid,full,models,mode,onStatus,geometry,select,update}=props
 const project=useProject()
 const films=React.useMemo(()=>new PlatePlayer(project),[project.id])
 const hasFilm=d.nodes.some(q=>q.plate)
 useEffect(()=>()=>films.close(),[films])
 const adjust=props.auto?patch3d:shift3d
 const target=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null),base=useRef<HTMLCanvasElement>(null)
 const size=useResize(target)
 const mul=Math.min((size.w-20)/d.w,(size.h-20)/d.h),w=Math.max(2,Math.round(d.w*mul)),h=Math.max(2,Math.round(d.h*mul))
 const scale=Math.min(1,Math.max(.05,Math.min(1520/Math.max(d.w,d.h),Math.max(1,window.devicePixelRatio||1)*mul)))
 const px=Math.max(2,Math.round(d.w*scale)),py=Math.max(2,Math.round(d.h*scale))
 const [engine,E]=useState<Viewport>()
 const [bump,B]=useState(0)
 const [last,L]=useState(''),[error,O]=useState(''),[drawingOK,Z]=useState(false)
 const [info,A]=useState(''),[anchor,U]=useState<number[]>()
 const [dragging,G]=useState(false)
 const cache=useRef(new Map<string,Contours>())
 const signature=React.useMemo(()=>layout(d),[d])
 const pending=!engine||last!==signature
 useEffect(()=>{onStatus(error||(pending||!drawingOK?'正在准备场景':''))},[error,pending,drawingOK])
 useEffect(()=>{
   let left=false,local:Viewport|undefined
   L('');E(undefined);Z(false);O('')
   void viewport3D().then(({Viewport})=>{
     if(left)return
     local=new Viewport(canvas.current!)
     E(local)
   }).catch(e=>{if(!left)O(message(e))})
   return ()=>{left=true;local?.dispose()}
 },[bump])
 useEffect(()=>{
   if(!engine)return
   let left=false
   O('');Z(false)
   const begin=async()=>{
      const src=new Map<string,Caption3D>()
      for(const q of d.nodes)if(q.kind==='text'&&q.text){
         const k=titleKey(q.text)
         if(q.text.paths)cache.current.set(k,q.text.paths)
         if(!cache.current.has(k))src.set(k,q.text)
      }
      if(src.size){
         const data=await call<Contours[]>('world-paths',[...src.values()])
         if(left)return
         let at=0
         for(const key of src.keys())cache.current.set(key,data[at++])
      }
      const prepared={...d,nodes:d.nodes.map(q=>q.text&&!q.text.paths?{...q,text:{...q.text,paths:cache.current.get(titleKey(q.text))}}:q)}
      if(cache.current.size>100)cache.current=new Map([...cache.current].slice(-60))
      const done=await engine.configure(prepared,models)
      if(!done||left)return
      const report=new Map<string,GeoInfo>()
      for(const q of d.nodes)if(q.file){
         const value=engine.modelInfo(q.file.key)
         if(value)report.set(q.file.key,value)
      }
      geometry(report)
      O('');L(signature)
   }
   void begin().catch(e=>{if(!left)O(message(e))})
   return ()=>{left=true}
 },[engine,signature,models])
 useLayoutEffect(()=>{
   const ctx=base.current!.getContext('2d')!
   ctx.clearRect(0,0,px,py)
   if(bg==='monitor'){
      const src=document.querySelector<HTMLCanvasElement>('.output-canvas')
      if(src&&src.width)ctx.drawImage(src,0,0,px,py)
      if(props.sync!==undefined)return mirrorOutput(surface=>{ctx.clearRect(0,0,px,py);ctx.drawImage(surface,0,0,px,py)})
   }
 },[bg,px,py,bump,props.sync])
 useLayoutEffect(()=>{
   if(bg==='monitor'&&props.sync!==undefined){clock.seek(props.sync+frame);clock.paint()}
 },[bg,props.sync,frame])
 useLayoutEffect(()=>{
   if(!engine||pending)return
   let off=false,timer=0
   const render=(final=false)=>{
     if(off)return
     const rx=full&&final?d.w:px,ry=full&&final?d.h:py
     try{
        const out=engine.draw(d,frame,rx,ry,final,grid)
        A(rx+' × '+ry+'  /  '+out.triangles.toLocaleString()+' 面'+(out.samples>1?'  /  '+out.samples+' 次采样':''))
        U(!playing&&grid?engine.anchor(id):undefined)
        if(canvas.current)canvas.current.dataset.frame=String(frame)
        props.shown.current=frame
        O('');Z(true)
     }catch(e){O(message(e));Z(false)}
   }
   const ready=()=>{
      render()
      if(!playing&&!dragging&&(d.samples>1||full))timer=window.setTimeout(()=>render(true),140)
   }
   if(hasFilm){
      const fail=(e:unknown)=>{if(!off){O(message(e));Z(false)}}
      const edge=playing||dragging?720:full?4096:1600
      if(!playing)Z(false)
      films.request(d,frame,edge,batch=>{
        if(off)return
        try{engine.plates(batch);ready()}catch(e){fail(e)}
      },fail)
   }else ready()
   return ()=>{off=true;window.clearTimeout(timer)}
 },[engine,pending,d,id,frame,playing,grid,full,px,py,dragging,last,films])
 function handle(e:React.PointerEvent){
    if(!engine||pending||!drawingOK||playing)return
    const rect=e.currentTarget.getBoundingClientRect()
    const x=(e.clientX-rect.x)/rect.width,y=(e.clientY-rect.y)/rect.height
    const orbit=e.button===2||e.altKey||mode==='orbit'
    const pan=e.button===1||mode==='pan'
    const picked=orbit||pan?cameraId:engine.pick(x,y)
    const hit=anchor&&Math.hypot((anchor[0]-x)*rect.width,(anchor[1]-y)*rect.height)<12
    const index=!orbit&&!pan&&hit?id:(picked||id)
    if(index!==id)select(index)
    if(!orbit&&!pan&&!picked&&!hit)return
    const item=d.nodes.find(q=>q.id===index)
    if(!orbit&&!pan&&(!item||item.locked))return
    const start=item?atPose(item.keys,frame):atPose(d.camera,frame)
    const delta=engine.dragAxis(index)
    const clip=(v:number,k:keyof typeof worldLimits='x')=>clamp(v,worldLimits[k][0],worldLimits[k][1])
    const token=performance.now()+'drag'
    G(true)
    drag(e,ev=>{
       const dx=ev.clientX-e.clientX,dy=ev.clientY-e.clientY,k=ev.shiftKey?.15:1
       if(Math.abs(dx)+Math.abs(dy)<1)return
       const end=delta(x,y,x+dx/rect.width*k,y+dy/rect.height*k)
       const sign=pan?-1:1
       let value
       if(orbit&&'yaw' in start)value={yaw:clip(start.yaw-dx*.42*k,'yaw'),pitch:clip(start.pitch+dy*.36*k,'pitch')}
       else if(mode==='spin'&&!pan&&'rx'in start)value={rx:clip(start.rx+dy*.5*k,'rx'),ry:clip(start.ry+dx*.5*k,'ry')}
       else if(mode==='scale'&&!pan&&'scale'in start)value={scale:clip(start.scale*Math.exp((dx-dy)*k/170),'scale')}
       else if(ev.ctrlKey&&!pan)value={z:clip(start.z-dy*k*2)}
       else value={x:clip(start.x+end.x*sign),y:clip(start.y+end.y*sign),z:clip(start.z+end.z*sign)}
       update(adjust(d,index,frame,value),token,index)
    },()=>G(false),orbit?'grabbing':'move')
 }
 return <div className="w3-view" ref={target}>
   <div className={'w3-picture w3-bg-'+bg} style={{width:w,height:h}} onPointerDown={handle} onContextMenu={e=>e.preventDefault()} onWheel={e=>{
      if(playing||pending||!drawingOK)return
      const key=atPose(d.camera,frame)
      update(adjust(d,cameraId,frame,{distance:clamp(key.distance*Math.exp(clamp(e.deltaY,-300,300)*.001),15,80000)}),'zoom'+frame,cameraId)
   }}>
     <canvas ref={base} aria-label="三维背景参考帧" width={px} height={py}/>
     <canvas key={bump} ref={canvas} aria-label="三维视窗"/>
     {anchor&&grid&&<span className="w3-pivot" style={{left:anchor[0]*100+'%',top:anchor[1]*100+'%'}}/>}
   </div>
   {error?<div role="alert" className="w3-error">{error}<Button size={14} icon={RefreshCw} onClick={()=>B(bump+1)}>重新加载视窗</Button></div>:pending?<div className="w3-wait"><LoaderCircle size={15} className="spin"/>建立场景</div>:<span className="w3-gpu">{info}</span>}
 </div>
}
