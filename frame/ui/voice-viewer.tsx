import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Mic2,MicOff,Eye} from 'lucide-react'
import {type Clip,type Project,type Sequence,mediaBy,frameAt,end,clamp,tc} from '../core/model'
import {type Shot,cameras,masterLane,program,recordings,pickCamera} from '../core/voice-cut'
import {url,variant,use} from './store'
import {Icon} from './common'
import {ink} from './voice-trace'

function Feed({p,seq,c,frame,play,sound=false}:{p:Project;seq:Sequence;c?:Clip;frame:number;play:boolean;sound?:boolean}){
 const r=useRef<HTMLVideoElement>(null),info=use('info'),volume=use('volume'),mute=use('mute')
 const a=mediaBy(p,c?.asset)
 const src=a&&!a.changed&&!a.offline?url(a,info[a.hash]?.proxy?'proxy':variant(a)):''
 const [bad,B]=useState('')
 const go=useRef(()=>{})
 go.current=()=>{
    const v=r.current!
    if(!v||!src||!a||!c||v.error||!v.readyState)return
    const offset=frameAt(c,frame,seq.fps),rate=clamp(c.speed,.25,4)
    v.muted=!sound||mute;v.volume=sound?clamp(volume,0,1):0
    if(v.playbackRate!==rate)v.playbackRate=rate
    const at=clamp(offset+(play||sound?0:Math.min(.001,.1/(a.fps||30))),0,Math.max(0,a.duration-.005))
    const delta=Math.abs(v.currentTime-at)
    if(!play&&!v.paused)v.pause()
    if(delta>(play&&v.paused===false?(sound?.075:.067):.001)&&(!play||!v.seeking||delta>.38))v.currentTime=at
    if(play&&v.paused&&v.readyState>=2)void v.play().catch(()=>{})
 }
 useLayoutEffect(()=>{
    const v=r.current!
    if(!src)return
    B('')
    v.src=src;v.load()
    return ()=>{v.pause();v.removeAttribute('src');v.load()}
 },[src])
 useLayoutEffect(()=>{go.current()})
 return <><video ref={r} playsInline disablePictureInPicture muted={!sound} hidden={sound||!src||bad===src} width={640} height={360}
   onLoadedData={()=>go.current()} onLoadedMetadata={()=>go.current()} onError={()=>src&&r.current?.error&&B(src)}/>
   {(!src||bad===src)&&<span className="vc-unavailable">{sound?'录音暂不可用':!c?'画面未覆盖':a&&!a.changed&&!a.offline?'等待代理':'原片不可用'}</span>}
 </> 
}

type Props={p:Project;seq:Sequence;shot?:Shot;frame:number;playing:boolean;replace:(angle:number)=>void;switchPlay:()=>void;next?:Shot}
export function VoiceViewer({p,seq,shot,frame,playing,replace,switchPlay,next}:Props){
 const info=use('info'),angles=cameras(seq),master=recordings(seq)[masterLane(seq)]
 const [muted,M]=useState(false),[solo,L]=useState(0)
 const ref=useRef<HTMLDivElement>(null)
 const now=(c:Clip)=>c.start<=frame&&end(c)>frame
 const pg=program(seq)!.clips.find(now)
 const current=shot?shot.angle:angles.find(t=>t.clips.some(c=>now(c)&&c.asset===pg?.asset))?.cam||0
 const show=solo||current
 const top=angles.find(t=>t.cam===show)
 const audible=master?.clips.find(c=>now(c)&&!c.muted)
 const alt=next?.angle&&next.angle!==show?next.angle:0
 const inactive=angles.filter(t=>t.cam!==show&&t.cam!==alt)
 // Keep a small bank of live decoders. The next source stays in sync even
 // before its cut so playback does not have to reopen it at the boundary.
 const live=new Set([show,alt,...inactive.slice(0,alt?2:3).map(t=>t.cam)])
 useEffect(()=>{L(0)},[shot?.from,playing])
 useEffect(()=>{
   ref.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
 },[show])
 return <div className="vc-viewer">
   <div className="vc-screen" onDoubleClick={switchPlay}>
     {angles.map(t=>live.has(t.cam)&&<div className={'vc-feed'+(show===t.cam?' on':'')} key={t.id}>
       <Feed p={p} seq={seq} c={t.clips.find(c=>!c.hidden&&now(c))} frame={frame} play={playing}/>
     </div>)}
     {!top&&<Feed p={p} seq={seq} c={!pg?.hidden?pg:undefined} frame={frame} play={playing}/>}
     <b style={{color:ink(show)}}>{solo?'单看':shot?'节目':'原节目'} · {show?'机位 '+show:'原片段'}</b>
     <time>{tc(frame,seq.fps)}</time>
     <div className="vc-listen">
       <Icon size={14} icon={muted?MicOff:Mic2} title={muted?'监听主录音':'关闭主录音监听'} onClick={()=>M(!muted)}/>
       {!muted&&audible?<Feed p={p} seq={seq} c={audible} frame={frame} play={playing} sound/>:null}
       <small>{muted?'已静音':!audible?'无主录音':master.name+' · 干声'}</small>
     </div>
   </div>
   <div className="vc-angle-list" ref={ref}>
    {angles.map(t=>{
       const angle=t.cam!,cam=t.clips.find(c=>!c.hidden&&now(c)),a=mediaBy(p,cam?.asset)
       return <div className="vc-angle" key={t.id}>
        <button type="button" disabled={!cam||!!shot&&!pickCamera(seq,shot,angle)} aria-pressed={angle===current}
        title={a?.name+' · '+(shot?'替换当前镜头':'查看机位')} style={{borderColor:angle===show?ink(angle):undefined}}
        onClick={()=>{if(shot){L(0);replace(angle)}else L(angle===show?0:angle)}}>
          {a&&info[a.hash]?.thumb&&<img draggable="false" width={100} height={56} src={url(a,'thumb')} alt=""/>}
          <b style={{background:ink(angle)}}>{angle}</b>
        </button>
        <Icon className="tiny" icon={Eye} active={angle===solo} title={'单看机位 '+angle} disabled={!cam||playing} onClick={()=>L(angle===solo?0:angle)}/>
       </div>
    })}
   </div>
 </div>
}
