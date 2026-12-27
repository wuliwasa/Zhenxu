
import React,{memo,useRef,useEffect} from 'react'
import {url} from './store'
import {type Asset,type Clip,type MediaInfo,clamp} from '../core/model'
const cache=new Map<string,Promise<any>>()
export function loaded(src:string,kind:'wave'|'thumb'|'strip'){
 const hit=cache.get(src)
 if(hit){cache.delete(src);cache.set(src,hit);return hit}
 let p:Promise<any>
 if(kind==='wave')p=fetch(src).then(r=>r.json()).then(v=>new Uint8Array(v))
 else p=new Promise<HTMLImageElement>((ok,bad)=>{const x=new Image();x.crossOrigin='anonymous';x.onload=()=>ok(x);x.onerror=bad;x.src=src})
 cache.set(src,p)
 if(cache.size>180)cache.delete(cache.keys().next().value!)
 return p
}
export function clearStrip(){cache.clear()}
export const Strip=memo(function Strip({a,c,info,fps,totalW,start,width,h}:{a:Asset,c:Clip,info?:MediaInfo,fps:number,totalW:number,start:number,width:number,h:number}){
 const ref=useRef<HTMLCanvasElement>(null)
 useEffect(()=>{
  const canvas=ref.current!,g=canvas.getContext('2d')!
  const k=window.devicePixelRatio||1
  let live=true
  const wave=!!info?.wave,video=c.type==='video',wh=!wave?0:video?Math.max(8,Math.round(h*.32)):h,imH=h-wh
  canvas.width=Math.max(2,Math.floor(width*k));canvas.height=Math.max(1,Math.round(h*k))
  g.scale(k,k)
  const frac=(x:number)=>clamp((c.offset+x/totalW*c.len/fps*c.speed)/(a.duration||4),0,1)
  if(video&&imH>2&&(info?.strip||info?.thumb)){
    const kind=info.strip?'strip':'thumb'
    loaded(url(a,kind),kind).then((im:HTMLImageElement)=>{
      if(!live)return
      const n=info.strip||1,iw=im.naturalWidth/n,ih=im.naturalHeight
      const step=Math.max(25,Math.round(imH*(n>1?128/72:clamp(iw/ih,.8,2))))
      const target=width+step
      g.globalAlpha=.87
      for(let x=-(start%step);x<target;x+=step){
       const f=frac(x+start+step*.5),i=Math.min(n-1,Math.floor(n*f))
       const sw=Math.min(iw,ih*step/imH),sh=Math.min(ih,iw*imH/step)
       g.drawImage(im,i*iw+(iw-sw)/2,(ih-sh)/2,sw,sh,x,0,step+.5,imH)
      }
      g.globalAlpha=1
    }).catch(()=>{})
  }
  if(!wave)return ()=>{live=false}
  loaded(url(a,'wave'),'wave').then((arr:Uint8Array)=>{
   if(!live||!arr.length)return
   const mid=h-wh*.5
   g.fillStyle=video?'#7acfe2':'#78e5bd'
   g.globalAlpha=c.muted?.26:.89
   const step=width/arr.length>1.2?2:1
   for(let x=0;x<width;x+=step){
     const i=Math.floor(frac(start+x)*arr.length),e=Math.floor(frac(start+x+step)*arr.length)
     let peak=0
     for(let j=i;j<=e&&j<arr.length;j++)peak=Math.max(peak,arr[j])
     const scale=clamp(Math.sqrt(peak/255)*Math.pow(10,c.db/30),0,1)
     const v=Math.max(.6,scale*wh)
     g.fillRect(x,mid-v/2,step===2?1.55:1,v)
   }
  }).catch(()=>{})
  return ()=>{live=false}
 },[a.hash,c.offset,c.len,c.speed,c.type,c.db,c.muted,info?.wave,info?.thumb,info?.strip,fps,totalW,start,width,h])
 return <canvas aria-hidden="true" style={{left:start,width,height:h}} ref={ref}/>
})
