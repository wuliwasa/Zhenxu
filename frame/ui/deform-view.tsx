import {useLayoutEffect,useState,useRef,type RefObject} from 'react'
import {type Asset,clamp} from '../core/model'
import {silhouette,type Lattice} from '../core/mesh'
import {type MeshSolver} from '../core/mesh-solver'
import {gpuSurface,cpuSurface,type Surface,type SurfaceSource} from './surface'
import {call,use,url,variant} from './store'
export type Reader=(m:Lattice,expand:number)=>Lattice
export function MeshCanvas({source,clip,time,speed,playing,w,h,solver,positions,read,software,onSoftware}:{
 source:Asset;clip:string;time:number;speed:number;playing:boolean;w:number;h:number;solver:MeshSolver;positions:Float32Array;read:RefObject<Reader|undefined>;software:boolean;onSoftware:()=>void
}){
 const info=use('info'),v=info[source.hash]?.proxy?'proxy':variant(source)
 const file=url(source,v),isMovie=source.kind==='video'
 const canvas=useRef<HTMLCanvasElement>(null),video=useRef<HTMLVideoElement>(null)
 const surface=useRef<Surface|undefined>(undefined),current=useRef<SurfaceSource|undefined>(undefined)
 const [status,S]=useState('读取原片…'),[error,E]=useState('')
 const seq=useRef(0)
 const draw=useRef<()=>void>(()=>{}),push=useRef<(v:SurfaceSource)=>void>(()=>{})
 function fail(e:unknown){
   if(!software)onSoftware()
   else E(String((e as Error).message||e).slice(-140))
 }
 draw.current=()=>{
   const k=Math.min(devicePixelRatio||1,2048/Math.max(1,w,h))
   try{surface.current?.paint(solver,positions,Math.max(1,Math.round(w*k)),Math.max(1,Math.round(h*k)))}
   catch(e){fail(e)}
 }
 push.current=(v:SurfaceSource)=>{
   try{surface.current?.upload(v);current.current=v;E('');draw.current()}
   catch(e){fail(e)}
 }
 useLayoutEffect(()=>{
   const c=canvas.current!
   const lost=(e:Event)=>{if(surface.current){e.preventDefault();onSoftware()}}
   try{
     surface.current=software?cpuSurface(c):gpuSurface(c)
     if(current.current)push.current(current.current)
   }catch(e){fail(e)}
   c.addEventListener('webglcontextlost',lost)
   return ()=>{c.removeEventListener('webglcontextlost',lost);surface.current?.dispose();surface.current=undefined}
 },[software])
 useLayoutEffect(()=>draw.current(),[w,h,solver,positions])
 useLayoutEffect(()=>{
   read.current=(mesh,expand)=>{
     const src=current.current
     if(!src||error||status)throw Error('请等当前画面读取完成，再提取轮廓')
     const c=document.createElement('canvas'),k=Math.min(1,2048/Math.max(source.w,source.h))
     c.width=Math.max(1,Math.round(source.w*k));c.height=Math.max(1,Math.round(source.h*k))
     const ctx=c.getContext('2d',{willReadFrequently:true})!
     ctx.drawImage(src,0,0,c.width,c.height)
     return silhouette(mesh,ctx.getImageData(0,0,c.width,c.height).data,c.width,c.height,expand)
   }
   return ()=>{read.current=undefined}
 },[source,error,status])
 useLayoutEffect(()=>()=>{void call('deform-frame-stop').catch(()=>{})},[])
 const desired=useRef(time)
 desired.current=time
 const moving=playing&&isMovie&&speed>=.0625&&speed<=16
 const sync=useRef<()=>void>(()=>{})
 useLayoutEffect(()=>{
   if(!isMovie)return
   const el=video.current!
   let cancel=0
   const paint=()=>{
     if(!moving)return
     if(el.readyState>=2){push.current(el);S('')}
     cancel=el.requestVideoFrameCallback(paint)
   }
   if(moving){
     S('读取动画…');el.muted=true;el.playbackRate=speed
     sync.current=()=>{
        if(el.error){E('等待代理完成后重新播放。暂停时仍可调整原帧。');return}
        if(el.readyState<1)return
        const dst=clamp(desired.current+.0007,0,Math.max(0,el.duration-.002))
        const off=Math.abs(dst-el.currentTime)
        if(off>(el.paused?.002:.085*speed)&&(!el.seeking||off>.35))el.currentTime=dst
        if(el.paused&&el.readyState>=2&&!el.ended)void el.play().catch(()=>{})
     }
     el.addEventListener('loadedmetadata',sync.current);el.addEventListener('loadeddata',sync.current)
     el.addEventListener('error',sync.current);el.addEventListener('canplay',sync.current)
     cancel=el.requestVideoFrameCallback(paint);sync.current()
   }else el.pause()
   return ()=>{
     el.removeEventListener('loadeddata',sync.current);el.removeEventListener('loadedmetadata',sync.current)
     el.removeEventListener('error',sync.current);el.removeEventListener('canplay',sync.current)
     el.cancelVideoFrameCallback(cancel);el.pause();sync.current=()=>{}
   }
 },[file,moving,speed])
 useLayoutEffect(()=>{if(moving)sync.current()},[moving,time])
 useLayoutEffect(()=>{
   const id=++seq.current
   if(moving)return
   let valid=true
   S(current.current?'定位…':'读取原片…')
   const timeout=setTimeout(async()=>{
     try{
       const data=await call<string>('deform-frame',{clip,asset:source.id,time})
       if(!valid||seq.current!==id||!data)return
       const img=new Image()
       img.src=data
       await img.decode()
       if(valid&&seq.current===id){push.current(img);S('')}
     }catch(e){
       if(valid&&seq.current===id){E('取帧失败 · '+String((e as Error).message||e).slice(-120));S('')}
     }
   },current.current?45:0)
   return ()=>{valid=false;clearTimeout(timeout)}
 },[source.id,time,moving,clip])
 return <>
   <canvas key={String(software)} className="mx-artwork" ref={canvas} aria-label="网格变形预览" />
   {isMovie&&<video hidden ref={video} width={768} height={432} preload="metadata" crossOrigin="anonymous" muted playsInline src={file}/>}
   {(status||error)&&<span className="mx-hint">{error||status}</span>}
 </>
}
