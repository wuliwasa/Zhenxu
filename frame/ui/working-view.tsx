import React,{useLayoutEffect,useRef,useState} from 'react'
import {ScanEye,Clapperboard,Focus} from 'lucide-react'
import {tc,active} from '../core/model'
import type {GlanceMessage} from '../core/gestures'
import {state,running,use,url} from './store'
import {clock} from './clock'

type Seen=GlanceMessage&{src:string}
const captions={scan:'分析镜头',candidate:'选镜取样',review:'合成复核',render:'渲染到此处'}
// A local, transient contact sheet. No model replay, simulated clicks or playback audio.
// Only after a new sequence is committed can export progress move its playhead.
export function WorkingView(){
 const tasks=use('tasks'),mode=use('pointer'),modal=use('modal'),unfold=use('unfold'),source=use('source')
 const run=tasks.find(t=>t.kind==='agent'&&running(t)&&t.state!=='queued')
 const id=run?.id
 const hidden=!!(mode==='off'||modal||source||unfold||run?.state==='paused')
 const [views,V]=useState<Seen[]>([])
 const ignore=useRef('')
 useLayoutEffect(()=>{
   V([])
   if(!id||ignore.current===id||hidden||clock.playing)return
   let rendered=''
   const stop=()=>{ignore.current=id;V([])}
   const show=(event:Event)=>{
     const v=(event as CustomEvent<GlanceMessage>).detail
     const p=state.snap?.project
     if(!p||v.project!==p.id||id!==v.job||ignore.current===id||document.hidden||state.modal||state.unfold||state.source||state.audition||clock.playing||state.draft)return
     if(v.phase==='render'){
       if(p.active!==v.sequence||p.by!=='剪辑助手')return
       rendered=v.sequence
       clock.seek(v.frame)
       V([{...v,src:''}]);return
     }
     if(rendered)return
     const a=v.asset?p.media.find(k=>k.id===v.asset):undefined
     const src=v.image||(a&&state.info[a.hash]?.thumb?url(a,'thumb'):'')
     if(!src)return
     V(prev=>[...prev.filter(k=>k.phase===v.phase&&k.src!==src).slice(-6),{...v,src}])
     if(v.asset)document.dispatchEvent(new CustomEvent('agent-read',{detail:{project:v.project,asset:v.asset,action:'frame'}}))
   }
   const off=clock.onChange(()=>{if(clock.playing)stop()})
   document.addEventListener('pointerdown',stop,true)
   document.addEventListener('keydown',stop,true)
   document.addEventListener('wheel',stop,true)
   document.addEventListener('working-view',show)
   return ()=>{
     const p=state.snap?.project
     const done=state.tasks.find(t=>t.id===id)?.state==='done'
     // A fade to black at the end is common. Leave an untouched, newly
     // committed layered cut parked on a real added shot for inspection.
     if(rendered&&done&&ignore.current!==id&&p?.active===rendered&&p.by==='剪辑助手'&&
        !state.modal&&!state.unfold&&!state.source&&!state.focus.length&&!clock.playing){
       const s=active(p)
       const added=s.tracks.filter(t=>t.type==='video'&&!t.hidden).flatMap(t=>t.clips.filter(c=>!c.hidden&&!c.adjustment&&c.note?.startsWith('分层精剪 · ')&&c.name!=='分屏边线'))
       const c=added.find(c=>c.mask.shape==='poly')||added[0]
       if(c)clock.seek(c.start+Math.floor(c.len*.5))
     }
     off();document.removeEventListener('pointerdown',stop,true)
     document.removeEventListener('keydown',stop,true)
     document.removeEventListener('wheel',stop,true)
     document.removeEventListener('working-view',show)
   }
 },[id,hidden])
 const v=views.at(-1)
 if(!v||hidden||!id||v.job!==id||ignore.current===id)return null
 const render=v.phase==='render',Icon=v.phase==='scan'?Clapperboard:v.phase==='candidate'?Focus:ScanEye
 const t=v.sourceTime!=null?'原片 ':v.phase==='scan'?'入点 ':''
 return <div className={'working-view '+v.phase} aria-hidden="true" data-view-frame={v.frame}>
   {!render&&<div className="working-film"><img src={v.src} alt=""/></div>}
   <div className="working-caption"><Icon size={14}/><strong>{captions[v.phase]}</strong>
    {!render&&v.phase!=='review'&&<span className="ellipsis">{v.name}</span>}
    <time>{t+tc(v.frame,v.fps)}</time>
   </div>
   {!render&&<div className="working-strip">{views.map((x,i)=><img className={i===views.length-1?'current':''} src={x.src} alt="" key={x.frame+'#'+i}/>)}</div>}
 </div>
}
