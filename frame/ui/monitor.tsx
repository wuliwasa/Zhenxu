import {dragFrames} from './common'

import React,{useRef,useState,useEffect,useLayoutEffect,memo} from 'react'
import {Play,Pause,StepBack,StepForward,SkipBack,SkipForward,SquareDashed,Scan,Expand,Repeat2,Camera,Volume2,VolumeX,PictureInPicture,Minimize,Maximize,X,ArrowDownToLine,CornerDownLeft,Film,Image,AudioLines,Focus,ZoomIn,ScanLine,LoaderCircle,ChevronDown,Monitor as MonitorIcon} from 'lucide-react'
import {active,atKey,clamp,findClip,fpsText,mediaBy,clockTime,tc,end,lengthOf,frameAt,makeClip,type Asset,type Clip,type Key} from '../core/model'
import {WorkingView} from './working-view'
import {useBoard} from './canvas-tools'
import {boardDown,pointerLook,boardMenu} from './board-edit'
import {PanelsTopLeft} from 'lucide-react'
import {clock,useFrame,useSpeed} from './clock'
import {use,useSeq,useProject,url,variant,set,state,getP,getS,run,call,edit,toast,setDraft,focus,addAssets,popup,gotoFrame,setPoint,toggleScrub} from './store'
import {Compositor,unlockAudio} from './compositor'
import {openSource} from './source-desk'
import {Still} from './proof'
import {useOutput} from './program-output'
import {ScanEye,MonitorPlay,ScreenShare} from 'lucide-react'
import {Icon,Button,Select,Tabs,drag,useResize,actions} from './common'
import './monitor.css'
import {enterFocus} from './ai-mode'
import {running} from './store'
function EmptyTimeline(){
 const p=useProject(),selection=use('assets'),busy=use('tasks').some(t=>running(t)&&t.kind==='import')
 const available=p.media.filter(a=>!a.offline&&!a.changed)
 const chosen=available.filter(a=>selection.includes(a.id))
 const ids=(chosen.length?chosen:available).map(a=>a.id)
 const has=!!ids.length,client=use('agentClient')
 return <div className="monitor-empty" onDoubleClick={e=>e.stopPropagation()}>
   <MonitorIcon size={27} strokeWidth={1.3} aria-hidden="true"/>
   <strong>{busy?'正在导入素材…':has?'素材已就绪':'从一段视频开始'}</strong>
   {!busy&&<div className="row">
    <Button icon={has?Film:ArrowDownToLine} onClick={()=>has?addAssets(ids):run('import')}>{has?(chosen.length?'选中素材':'全部素材')+'加入时间线':'导入素材'}</Button>
    <Button className="soft" onClick={enterFocus}>{client==='local'?'AI 剪辑':'交给 Agent'}</Button>
   </div>}
   {!busy&&<span>{has?'也可以从左侧把素材拖到下方轨道':'也可以拖入视频、图片或音频'}</span>}
 </div>
}

function FrameTime(){
 const ref=useRef<HTMLButtonElement>(null)
 useEffect(()=>{const show=()=>{if(ref.current)ref.current.textContent=tc(clock.frame,clock.fps)};show();return clock.on(show)},[])
 return <button title="定位时间码  Ctrl Shift G" ref={ref} className="tc" onClick={()=>popup('go')}/>
}
function progressAt(e:MouseEvent|React.PointerEvent,el:HTMLElement){const r=el.getBoundingClientRect();return clamp((e.clientX-r.left)/r.width,0,1)}
function Seek(){
 const ref=useRef<HTMLDivElement>(null)
 const s=useSeq()
 const len=lengthOf(s)
 useLayoutEffect(()=>{
  const show=()=>{if(ref.current)ref.current.style.setProperty('--point',Math.min(100,clock.frame*100/Math.max(1,len-1))+'%')}
  show();return clock.on(show)
 },[len])
 return <div className="seek-mini" ref={ref} role="slider" aria-label="预览定位" aria-valuemin={0} aria-valuemax={len} tabIndex={0} onPointerDown={e=>{
  const el=e.currentTarget
  const move=(p:PointerEvent|React.PointerEvent)=>{clock.scrub(progressAt(p,el)*Math.max(0,len-1))}
  move(e);dragFrames(e,move,()=>gotoFrame(clock.frame))
 }}><div><i/><b/></div></div>
}
function Speaker(){
 const mute=use('mute'),volume=use('volume'),scrub=use('scrub')
 return <div className="speaker"><Icon icon={mute||!volume?VolumeX:Volume2} title={mute?'开启监听':'静音监听'} onClick={()=>{set({mute:!mute});clock.paint()}}/>
 <div className="speaker-level"><button title="拖动听音  Shift S" aria-pressed={scrub} className={scrub?'jog-listen on':'jog-listen'} onClick={toggleScrub}><AudioLines size={15}/>拖动听音</button><input aria-label="监听音量" type="range" min="0" max="1" step=".01" value={volume} onChange={e=>{set({volume:+e.target.value,mute:false});clock.paint()}}/><small>{Math.round(volume*100)}%</small></div></div>
}
function Controller({large,onSize}:{large:boolean;onSize:()=>void}){
 const s=useSeq(),speed=useSpeed(),loop=use('loop')
 return <div className="transport">
  <div className="monitor-time"><FrameTime/><span className="time-end"> / {tc(lengthOf(s),s.fps)}</span></div>
  <div className="control-center">
   <Icon icon={SkipBack} className="secondary" title="到入点或开头  Home" size={14} onClick={()=>gotoFrame(s.in||0)}/>
   <Icon icon={StepBack} title="上一帧  ←" size={17} onClick={()=>clock.step(-1)}/>
   <Icon className="main-play" icon={speed?Pause:Play} title={speed?'暂停  空格':'播放  空格'} size={19} onClick={()=>{unlockAudio();clock.toggle()}}/>
   <Icon icon={StepForward} title="下一帧  →" size={17} onClick={()=>clock.step(1)}/>
   <Icon icon={SkipForward} className="secondary" title="到出点或结尾  End" size={14} onClick={()=>gotoFrame(Math.max(0,(s.out??lengthOf(s))-1))}/>
  </div>
  <div className="monitor-right">
   {speed!==0&&speed!==1&&<span className="accent small">{speed}×</span>}
   <Icon active={loop} icon={Repeat2} size={16} title="循环播放" onClick={()=>{clock.repeat=!loop;set({loop:!loop})}}/>
   <Speaker/>
   <Icon icon={large?Minimize:Maximize} size={16} title={large?'退出大屏  Esc':'大屏预览  F'} onClick={onSize}/>
  </div>
 </div>
}
function Source({a}:{a:Asset}){
 const info=use('info')[a.hash],ranges=use('sourceRange'),start=use('sourcePos')
 const volume=use('volume'),mute=use('mute')
 const [position,P]=useState(start),[playing,S]=useState(false),[error,E]=useState(false)
 const ref=useRef<HTMLVideoElement>(null),what=variant(a,info)
 const duration=a.duration||4,limit=ranges[a.id]||{start:0,end:duration},rate=a.fps||30
 useEffect(()=>{if(ref.current){ref.current.volume=volume;ref.current.muted=mute}},[volume,mute])
 useEffect(()=>{E(false)},[what])
 useEffect(()=>{if(ref.current&&Number.isFinite(start)&&ref.current.readyState){ref.current.currentTime=start;P(start)}},[start])
 useEffect(()=>{
  const event=(e:Event)=>{
   const v=ref.current
   if(!v)return
   const key=(e as CustomEvent).detail
   if(key==='play'){if(v.paused){if(v.currentTime>=limit.end-.02)v.currentTime=limit.start;void v.play().catch(()=>{})}else v.pause()}
   else if(key==='in'||key==='out'||key==='reset')point(key)
   else {v.pause();v.currentTime=clamp(v.currentTime+Number(key)/rate,0,duration)}
  }
  document.addEventListener('source-control',event)
  return ()=>document.removeEventListener('source-control',event)
 })
 function point(k:'in'|'out'|'reset'){
  const t=ref.current?.currentTime||0
  let range={start:0,end:duration}
  if(k==='in')range={start:Math.min(t,duration-1/rate),end:t<limit.end?limit.end:duration}
  if(k==='out')range={end:Math.min(duration,t+1/rate),start:t>limit.start?limit.start:0}
  set({sourceRange:{...state.sourceRange,[a.id]:range}})
 }
 return <div className="source-monitor">
  <div className="monitor-head"><button className="link" onClick={()=>set({source:undefined})}>返回时间线</button><span className="ellipsis grow" title={a.path}>{a.name}</span><button className="camera-display" title="选剪台  F2" onClick={()=>openSource(a.id)}>选剪台</button><Icon icon={X} title="关闭素材预览" onClick={()=>set({source:undefined})}/></div>
  <div className="source-content">
   {a.kind==='image'?<img src={url(a,what)} alt={a.name} onError={()=>E(true)}/>:<>
    {a.kind==='audio'&&<AudioLines size={45}/>}
    <video ref={ref} width={720} height={405} crossOrigin="anonymous" preload="auto" src={url(a,what)} playsInline onError={()=>E(true)} onPlay={()=>S(true)} onPause={()=>S(false)} onTimeUpdate={e=>{P(e.currentTarget.currentTime);if(e.currentTarget.currentTime>=limit.end&&limit.end<duration)e.currentTarget.pause()}} onLoadedMetadata={e=>{e.currentTarget.currentTime=start;e.currentTarget.volume=state.volume;e.currentTarget.muted=state.mute}} onClick={e=>{const v=e.currentTarget;if(v.paused){if(v.currentTime>=limit.end-.02)v.currentTime=limit.start;void v.play()}else v.pause()}}/></>}
   {error&&<div className="source-error">{info?.busy||'无法直接播放'}{!info?.busy&&<Button onClick={()=>run('proxy',{ids:[a.id]})}>生成预览代理</Button>}</div>}
  </div>
  {a.kind!=='image'&&<div className="source-seek"><div style={{left:limit.start/duration*100+'%',width:(limit.end-limit.start)/duration*100+'%'}}/><input type="range" aria-label="原片播放进度" min={0} max={duration} step={.001} value={position} onChange={e=>{ref.current!.currentTime=+e.target.value;P(+e.target.value)}}/></div>}
  <div className="source-tools">
   {a.kind!=='image'&&<><Icon icon={playing?Pause:Play} title="原片播放  空格" onClick={()=>ref.current?.click()}/><span className="tc">{tc(position*rate,rate)}</span><button title="标入点 I" onClick={()=>point('in')}>入</button><button title="标出点 O" onClick={()=>point('out')}>出</button><button title="清除素材出入点" onClick={()=>point('reset')}>重置</button></>}
   <span className="grow"/><Speaker/><span className="small">{(limit.end-limit.start).toFixed(2)} 秒</span><Button className="smol primary" icon={ArrowDownToLine} size={14} onClick={()=>addAssets([a.id],'insert')}>插入</Button><Button className="smol" onClick={()=>addAssets([a.id])}>追加</Button>
  </div>
 </div>
}
import {insertKey} from '../core/spline'
export function keyPatch(c:Clip,patch:Partial<Key>,label:string){
 const f=clamp(clock.frame-c.start,0,c.len-1)
 return edit(label,c.keys.length?{op:'key',id:c.id,frame:c.start+f,patch}:{op:'set',id:c.id,patch})
}
export function previewPatch(c:Clip,patch:Partial<Key>){
 if(!c.keys.length)return {...c,...patch}
 const f=clamp(clock.frame-c.start,0,c.len-1)
 if(c.keys.length>=1000&&!c.keys.some(k=>k.f===f))return c
 return {...c,keys:insertKey(c,f,patch)}
}
import {OpticHandles} from './optic-handles'
import {Cameras} from './cameras'
export function Monitor(){
 const p=useProject(),s=active(p),source=use('source'),safe=use('safe'),quality=use('quality')
 const independent=useOutput()
 const [proof,V]=useState(false),[angles,C]=useState(true)
 const multicam=s.tracks.some(t=>t.cam===0)&&s.tracks.filter(t=>!!t.cam).length>=2
 const [large,L]=useState(false),[notice,N]=useState(''),[zoom,Z]=useState(1),[offset,O]=useState([0,0])
 const canvas=useRef<HTMLCanvasElement>(null),guides=useRef<HTMLCanvasElement>(null),parent=useRef<HTMLDivElement>(null),engine=useRef<Compositor|null>(null)
 const area=useResize(parent)
 const v=mediaBy(p,source)
 const width=Math.max(1,Math.round(Math.min((area.w||600)-12,((area.h||340)-12)*s.w/s.h)*zoom)),height=Math.round(width*s.h/s.w)
 useLayoutEffect(()=>{
  const e=engine.current=new Compositor(canvas.current!,guides.current!,N,()=>{})
  return ()=>{e.destroy();engine.current=null}
 },[])
 // setSequence already paints each project snapshot. Layout-only changes
 // resize the transparent guide, not the media backing store.
 const lastView=useRef({quality,source})
 useLayoutEffect(()=>{
   const old=lastView.current;lastView.current={quality,source}
   if(old.quality!==quality||old.source!==source)engine.current?.paint()
   else engine.current?.drawGuide()
 },[quality,safe,width,height,source])
 useEffect(()=>{
  const size=()=>L(x=>!x),esc=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!state.modal)L(false)}
  document.addEventListener('screen-toggle',size);document.addEventListener('keydown',esc)
  return ()=>{document.removeEventListener('screen-toggle',size);document.removeEventListener('keydown',esc)}
 },[])
 const board=useBoard(s,engine)
 const zoomTo=(z:number)=>{Z(clamp(z,1,8));if(z<=1)O([0,0])}
 const slide=(e:React.PointerEvent)=>{
  if(e.button>1)return
  if((e.altKey||e.button===1)&&zoom>1){
    drag(e,m=>O([clamp(offset[0]+m.clientX-e.clientX,-width*.48,width*.48),clamp(offset[1]+m.clientY-e.clientY,-height*.48,height*.48)]),undefined,'grabbing')
    return
  }
  if(engine.current&&!boardDown(e,engine.current,board.change)&&zoom>1){
    drag(e,m=>O([clamp(offset[0]+m.clientX-e.clientX,-width*.48,width*.48),clamp(offset[1]+m.clientY-e.clientY,-height*.48,height*.48)]),undefined,'grabbing')
  }
 }
 const empty=!lengthOf(s)
 return <section className={'panel monitor'+(large?' large':'')} aria-label="预览">
  {v&&<Source key={v.id} a={v}/>}
  <div className={'monitor-body'+(v?' covered':'')}>
   <div className="monitor-head">
    <span className="monitor-label">预览</span><button className="spec" title="时间线设置" onClick={()=>popup('sequence')}>{s.w} × {s.h} <b>·</b> {fpsText(s.fps)} fps</button>
    <span className="grow"/>
    {multicam&&<button className={'camera-display'+(angles?' active':'')} title="多机位监看" aria-pressed={angles} onClick={()=>C(x=>!x)}>机位</button>}
    <Icon size={15} className="tiny program-icon" icon={ScreenShare} title="独立监看  Ctrl Shift P" active={independent} onClick={()=>popup('display')}/>
    <Icon size={15} className="tiny" icon={ScanEye} title="暂停时渲染参考帧" active={proof} disabled={empty} onClick={()=>V(!proof)}/>
    <Icon size={15} className="tiny" icon={MonitorPlay} title="合成预览  Ctrl Enter" disabled={empty} onClick={()=>popup('proof')}/>
    <Icon size={15} className="tiny board-tool" title="排版与参考线" active={board.open} icon={PanelsTopLeft} onClick={board.toggle}/>
    <Icon size={15} className="tiny" title="安全框" active={safe} icon={SquareDashed} onClick={()=>set({safe:!safe})}/>
    <Icon size={15} className="tiny" title="保存当前帧  Ctrl Shift E" icon={Camera} disabled={empty} onClick={()=>popup('export',{format:'png'})}/>
    <button className="zoom-show" title="预览缩放 · 滚轮缩放，Alt 拖动" onClick={e=>actions(e,[1,1.5,2,4,8].map(z=>({label:z===1?'适应窗口':z*100+'%',run:()=>zoomTo(z)})))}>{zoom===1?'适应':Math.round(zoom*100)+'%'}<ChevronDown size={11}/></button>
    <Select className="quality" label="预览清晰度" items={[[360,'360p'],[540,'540p'],[720,'720p'],[1080,'1080p'],[-1,'智能'],[0,'原画']]} value={quality} onChange={v=>set({quality:+v})}/>
   </div>
   <div className="monitor-stage">
    {!v&&!proof&&!multicam&&<WorkingView/>}
    {multicam&&angles&&!v&&<Cameras key={s.id}/>}
   <div ref={parent} className="monitor-area" onWheel={e=>zoomTo(zoom*(e.deltaY<0?1.2:1/1.2))} onDoubleClick={()=>zoom>1?zoomTo(1):L(!large)}>
    <div className="canvas-box" style={{width,height,transform:`translate(${offset[0]}px,${offset[1]}px)`}}>
     <canvas className="output-canvas" ref={canvas} width={1280} height={720}/>
     {proof&&!v&&!empty&&<Still/>}
     <canvas className="guides-canvas" ref={guides} width={Math.min(6000,Math.round(width*devicePixelRatio))} height={Math.min(6000,Math.round(height*devicePixelRatio))} onPointerDown={slide} onPointerMove={e=>{if(engine.current)pointerLook(e,engine.current)}} onContextMenu={e=>{if(engine.current)boardMenu(e,engine.current,board.show)}}/>
     {!v&&!proof&&<OpticHandles width={width} height={height}/>}
     {empty&&<EmptyTimeline/>}
    </div>
    {notice&&!empty&&<div className="monitor-notice">{notice==='仅音频'&&<AudioLines size={15}/>}{notice}</div>}
   </div>
   </div>
   <Seek/><Controller large={large} onSize={()=>L(!large)}/>
   {board.panel}
  </div>
 </section>
}
