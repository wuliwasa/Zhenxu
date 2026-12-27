import {useEffect,useRef} from 'react'
import type {Clip} from '../core/model'
import {clock} from './clock'
import {setDraft,state} from './store'

// Crossing the gallery during a drag must not overwrite another tool's
// preview or request a monitor repaint for a tile that never ran.
export function useTilePreview(id?:string){
 const owned=useRef<Clip|undefined>(undefined)
 const show=(draft:Clip)=>{owned.current=draft;setDraft(draft)}
 const leave=()=>{
   if(owned.current&&state.draft===owned.current)setDraft()
   owned.current=undefined
 }
 useEffect(()=>leave,[id])
 return {show,leave}
}

type Tile=HTMLCanvasElement
type Sheet={
 // Stable while the same presets occupy the same slots. Changing the
 // source alone keeps the grid, observer and already-visible tiles.
 key:unknown
 source?:string|(()=>string|undefined)
 fallback:(g:CanvasRenderingContext2D)=>void
 draw:(plate:Tile,index:number,frame?:number)=>CanvasImageSource|undefined
 motion?:(index:number,elapsed:number)=>number
}

/** The panels share the monitor's shader. Do not resize its targets during
 * playback or an active drag. Resolve the source only after the last seek. */
export function useEffectTiles(sheet:Sheet){
 const ref=useRef<HTMLDivElement>(null),current=useRef(sheet)
 const refresh=useRef<()=>void>(()=>{})
 current.current=sheet
 useEffect(()=>{
   const grid=ref.current
   if(!grid)return
   const tiles=Array.from(grid.querySelectorAll('canvas'))
   if(!tiles.length)return
   const index=new Map(tiles.map((t,i)=>[t,i]))
   const visible=new Set<Tile>(),painted=new Set<Tile>()
   const events=new AbortController()
   let base:Tile|undefined,image:HTMLImageElement|undefined,src:string|undefined
   let hover:Tile|null=null,started=0,last=-1,frame=-1
   let paused=false,pressed=!!document.body.style.cursor,idle=0,raf=0,timer=0
   const blocked=()=>paused||pressed||clock.playing||document.hidden||events.signal.aborted||current.current.key!==sheet.key
   const paint=(tile:Tile,at?:number)=>{
     const out=current.current.draw(base!,index.get(tile)!,at)
     const g=tile.getContext('2d')!
     g.clearRect(0,0,tile.width,tile.height)
     g.drawImage(out||base!,0,0)
   }
   const pending=()=>{
     for(const tile of visible)if(tile!==hover&&!painted.has(tile))return tile
   }
   const next=()=>{
     idle=0
     if(blocked()||!base)return
     const tile=pending()
     if(tile){paint(tile);painted.add(tile)}
     if(pending())idle=requestIdleCallback(next,{timeout:200})
   }
   const animate=(now:number)=>{
     raf=0
     if(blocked()||!base||!hover||!visible.has(hover))return
     if(!started)started=now
     // Frame numbers are derived from elapsed time, including at high project FPS.
     const elapsed=now-started
     if(last<0||elapsed-last>=32){
       const f=current.current.motion!(index.get(hover)!,elapsed)
       if(f!==frame){paint(hover,f);painted.delete(hover);frame=f}
       last=elapsed
     }
     raf=requestAnimationFrame(animate)
   }
   const schedule=()=>{
     if(blocked()||!base)return
     if(!raf&&hover&&visible.has(hover))raf=requestAnimationFrame(animate)
     if(!idle&&pending())idle=requestIdleCallback(next,{timeout:180})
   }
   const update=()=>{
     if(blocked()||!visible.size)return
     const source=current.current.source,newSrc=typeof source==='function'?source():source
     if(src!==newSrc){
       src=newSrc;base=undefined
       if(image)image.onload=image.onerror=null
       image=undefined
       if(src){
         image=new Image();image.crossOrigin='anonymous'
         image.onload=image.onerror=update
         image.src=src
         return
       }
     }
     if(!base){
       if(image&&!image.complete)return
       const {width:w,height:h}=tiles[0]
       base=document.createElement('canvas');base.width=w;base.height=h
       const g=base.getContext('2d')!
       if(image?.naturalWidth){
         const z=Math.max(w/image.naturalWidth,h/image.naturalHeight),x=image.naturalWidth*z,y=image.naturalHeight*z
         g.drawImage(image,(w-x)/2,(h-y)/2,x,y)
       }else current.current.fallback(g)
       painted.clear();frame=-1
     }
     schedule()
   }
   const pause=()=>{
     paused=true
     clearTimeout(timer);cancelIdleCallback(idle);cancelAnimationFrame(raf)
     idle=raf=started=0;last=frame=-1
   }
   const settle=()=>{
     pause()
     if(!pressed&&!clock.playing&&!document.hidden)timer=window.setTimeout(()=>{paused=false;update()},95)
   }
   const off=clock.onChange(settle),seek=clock.on(()=>{if(!pressed&&!clock.playing)settle()})
   const options={signal:events.signal,capture:true}
   window.addEventListener('pointerdown',e=>{if(e.isPrimary){pressed=true;pause()}},options)
   const release=()=>{if(pressed){pressed=false;settle()}}
   window.addEventListener('pointerup',release,options)
   window.addEventListener('pointercancel',release,options)
   window.addEventListener('blur',release,options)
   document.addEventListener('visibilitychange',settle,options)
   if(sheet.motion){
     const enter=(tile:Tile|null)=>{
       if(tile===hover)return
       hover=tile;started=0;last=frame=-1;schedule()
     }
     grid.addEventListener('pointerover',e=>enter((e.target as HTMLElement).closest('button')?.querySelector('canvas')||null),options)
     grid.addEventListener('pointerleave',()=>enter(null),options)
     hover=grid.querySelector('button:hover canvas')
   }
   const observer=new IntersectionObserver(rows=>{
     const appeared=!visible.size
     for(const row of rows){
       const tile=row.target as Tile
       if(row.isIntersecting)visible.add(tile)
       else visible.delete(tile)
     }
     if(appeared||!base)update()
     else schedule()
   })
   for(const tile of tiles)observer.observe(tile)
   refresh.current=update
   return ()=>{
     refresh.current=()=>{}
     events.abort();observer.disconnect();off();seek();pause()
     if(image)image.onload=image.onerror=null
   }
 },[sheet.key,!!sheet.motion])
 useEffect(()=>{refresh.current()},[sheet.source])
 return ref
}
