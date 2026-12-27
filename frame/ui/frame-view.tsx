import React,{useLayoutEffect,useRef,useState} from 'react'
import {type Asset,clamp} from '../core/model'
import {frameBias} from '../core/pts'
import {ExactVideo} from './decoder'
import {use,url,variant,call} from './store'

/** Non-playing source monitor. The image shown always represents the latest
 * requested position. A stale thumbnail must never win a newer seek. */
export function SourceFrame({a,time}:{a:Asset;time:number}){
 const info=use('info')
 use('quality')
 const v=variant(a,info[a.hash]),file=url(a,v)
 const ref=useRef<HTMLCanvasElement>(null)
 const seek=useRef<()=>void>(()=>{})
 const wanted=useRef(time)
 const [status,S]=useState('读取…')
 wanted.current=clamp(time,0,Math.max(0,a.duration-.00001))
 useLayoutEffect(()=>{
   let live=true,timer=0,hint=0,token=0,stream:ExactVideo|undefined
   const paint=(src:CanvasImageSource,w:number,h:number)=>{
     if(!live||!w||!h||!ref.current)return
     const dst=ref.current,ctx=dst.getContext('2d',{alpha:true})!
     const k=Math.min(1,800/Math.max(1,w),560/Math.max(1,h))
     dst.width=Math.round(w*k);dst.height=Math.round(h*k)
     ctx.drawImage(src,0,0,dst.width,dst.height)
     S('')
   }
   function showImage(src:string,stamp:number){
     const image=new Image()
     image.crossOrigin='anonymous'
     image.onload=()=>{if(stamp===token)paint(image,image.naturalWidth,image.naturalHeight)}
     image.onerror=()=>{if(live&&stamp===token)S('取帧失败')}
     image.src=src
   }
   const fallback=()=>{
     if(!live)return
     const n=++token
     clearTimeout(timer)
     S('读取…')
     timer=window.setTimeout(async()=>{
       const src=await call<string>('catalog-thumb',{id:a.id,point:wanted.current}).catch(()=>'')
       if(n!==token||!live)return
       if(src)showImage(src,n);else S('取帧失败')
     },60)
   }
   const draw=()=>{
     if(!live)return
     const frame=stream?.at(wanted.current)
     if(frame){clearTimeout(hint);clearTimeout(timer);token++;paint(frame,frame.displayWidth,frame.displayHeight)}
     else {S('读取…');clearTimeout(hint);hint=window.setTimeout(fallback,340)}
   }
   if(a.changed||a.offline){S('离线');seek.current=()=>{}}
   else if(a.kind==='image'){
     showImage(file,++token);seek.current=()=>{}
   }else if(a.kind==='video'&&!a.alpha&&(!a.hdr||v==='proxy')&&ExactVideo.supports(file)){
     stream=new ExactVideo(file,wanted.current,v==='source'&&a.w*a.h>2073600,draw,()=>{seek.current=fallback;fallback()},(frameBias(a)-1)/1e6)
     seek.current=draw
   }else seek.current=fallback
   return ()=>{live=false;stream?.close();clearTimeout(hint);clearTimeout(timer);seek.current=()=>{}}
 },[file,a.changed,a.offline])
 useLayoutEffect(()=>seek.current(),[file,time])
 return <><canvas ref={ref} style={{opacity:status ? .15 : 1}}/>{status&&<small>{status}</small>}</>
}
