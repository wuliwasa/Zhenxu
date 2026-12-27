import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ChevronLeft,ChevronRight,AudioLines} from 'lucide-react'
import {type Track,frameAt,end,mediaBy,clamp} from '../core/model'
import {cameraAt} from '../core/align'
import {getS,useSeq,useProject,use,variant,url,edit,toast,popup} from './store'
import {Icon} from './common'
import {clock} from './clock'
export function take(camera:number,replace=false){
 const s=getS(),f=clock.frame
 const lane=s.tracks.find(t=>t.cam===camera)
 if(!lane||!s.tracks.some(t=>t.cam===0))return
 if(!lane.clips.some(c=>c.start<=f&&end(c)>f)){toast('机位 '+camera+' 在这里没有画面');return}
 if(cameraAt(s,f)===camera&&!replace)return
 return edit((replace?'替换为机位 ':'切到机位 ')+camera,{op:'take',camera,frame:f,replace})
}
function Angle({t}:{t:Track}){
 const p=useProject(),info=use('info')
 const ref=useRef<HTMLVideoElement>(null),box=useRef<HTMLButtonElement>(null),msg=useRef<HTMLSpanElement>(null)
 useLayoutEffect(()=>{
    const video=ref.current!,b=box.current!,s=getS()
    video.muted=true;video.disablePictureInPicture=true
    function draw(){
      const f=clock.frame,c=t.clips.find(x=>x.start<=f&&end(x)>f)
      const a=mediaBy(p,c?.asset),selected=cameraAt(s,f)===t.cam
      b.classList.toggle('on-air',selected)
      if(!c||!a||a.changed||a.offline){
        if(!video.paused)video.pause()
        video.hidden=true;msg.current!.textContent=a?'无法读取':'无画面';return
      }
      const src=url(a,info[a.hash]?.proxy?'proxy':variant(a))
      if(video.src!==src){video.src=src;video.load()}
      const error=!!video.error
      msg.current!.textContent=error?'等待代理':''
      video.hidden=error
      if(error)return
      const pos=clamp(frameAt(c,f,s.fps)+(clock.playing?0:Math.min(.001,.12/(a.fps||30))),0,Math.max(0,a.duration-.005))
      const go=clock.rate>0&&clock.rate*c.speed<=4
      if(!go&&!video.paused)video.pause()
      const drift=Math.abs(video.currentTime-pos)
      if(drift>(go?.068:.0015)&&(!video.seeking||!go||drift>.45))video.currentTime=pos
      if(go){
       const rate=clock.rate*c.speed
       if(Math.abs(video.playbackRate-rate)>.00001)video.playbackRate=rate
       if(video.paused&&video.readyState>=2)void video.play().catch(()=>{})
      }
    }
    draw()
    const a=clock.on(draw),b2=clock.onChange(draw)
    video.addEventListener('loadedmetadata',draw);video.addEventListener('loadeddata',draw);video.addEventListener('error',draw)
    return ()=>{a();b2();video.removeEventListener('loadedmetadata',draw);video.removeEventListener('loadeddata',draw);video.removeEventListener('error',draw)}
 },[p,t,info])
 useEffect(()=>{const element=ref.current!;return ()=>{element.pause();element.removeAttribute('src');element.load()}},[])
 return <button ref={box} className="camera-angle" title={'切换到机位 '+t.cam+' · Shift 点击替换当前整段'} aria-label={'切换到机位 '+t.cam} onClick={e=>{e.currentTarget.blur();take(t.cam!,e.shiftKey)}}>
    <video ref={ref} playsInline muted preload="auto" width={384} height={216}/>
    <span ref={msg} className="camera-msg"/>
    <b>{t.cam}</b><small className="ellipsis">{t.name}</small>
 </button>
}
export function Cameras(){
 const s=useSeq()
 const [page,P]=useState(0)
 const angles=s.tracks.filter(t=>!!t.cam).sort((a,b)=>a.cam!-b.cam!)
 const pages=Math.ceil(angles.length/4),idx=Math.min(page,pages-1)
 const shown=angles.slice(idx*4,idx*4+4)
 return <aside className="camera-bank">
  <div className={'camera-grid'+(shown.length<3?' compact':'')}>{shown.map(t=><Angle key={t.id} t={t}/>)}</div>
  <div className="camera-tools row"><Icon icon={AudioLines} className="tiny" title="对话导播" onClick={()=>popup('voicecut')}/><span className="grow ellipsis">数字键切换 · Shift 替换</span>
   {pages>1&&<><Icon size={13} className="tiny" icon={ChevronLeft} title="上一组机位" disabled={!idx} onClick={()=>P(idx-1)}/>{idx+1}/{pages}<Icon size={13} className="tiny" icon={ChevronRight} title="下一组机位" disabled={idx>=pages-1} onClick={()=>P(idx+1)}/></>}
  </div>
 </aside>
}
