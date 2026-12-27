
import React,{useLayoutEffect,useEffect,useRef,useState,useMemo} from 'react'
import {ArrowLeft,ArrowRight,ChevronFirst,ChevronLast,Diamond,Headphones,Lock,Mic2,Pause,Play,RotateCcw,Orbit,Undo2,VolumeX} from 'lucide-react'
import {active,clamp,lengthOf,tc,type Track} from '../core/model'
import {type Node} from '../core/automation'
import {speakers,speakerNames,homeField,fieldPrograms,directNames,positionKey,dropKey,pointAt,matrixAt,autoField,type Point,type Place,type Spatial} from '../core/spatial'
import {mixOf,mixerNames} from '../core/sound'
import {useProject,state,edit,set,close,toast} from './store'
import {Modal,Button,Select,Switch,Icon,drag,NumberBox} from './common'
import {clock,useFrame,useSpeed} from './clock'
import {previewField} from './field-audio'
import {speakerPeaks} from './audio'
import './spatial.css'
type Draft=Map<string,Spatial|null>
function Speakers({solo,on}:{solo:number;on:(i:number)=>void}){
 const root=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  const rows=Array.from(root.current!.querySelectorAll<HTMLButtonElement>('button'))
  let raf=0,prior=0
  const draw=(now:number)=>{
    if(now-prior>=45){
      const peaks=speakerPeaks()
      rows.forEach((el,i)=>{
        const v=peaks[i]
        el.style.setProperty('--p',Math.max(0,Math.min(1,1+v/60)).toFixed(3))
        el.querySelector('output')!.textContent=v<-60?'−∞':v.toFixed(1)
      })
      prior=now
    }
    raf=requestAnimationFrame(draw)
  }
  raf=requestAnimationFrame(draw)
  return ()=>cancelAnimationFrame(raf)
 },[])
 return <div className="sur-speakers" ref={root}>{speakers.map((code,i)=><button key={code} aria-label={'独听 '+speakerNames[i]} title={'独听 '+speakerNames[i]} aria-pressed={i===solo} onClick={()=>on(i===solo?-1:i)}>
  <b>{code}</b><span>{speakerNames[i]}</span><i/><output>−∞</output>
 </button>)}</div>
}
const positions=[[0,0],[1,0],[.5,0],[.5,.675],[0,1],[1,1]]
function PositionPad({field,frame,move,record,locked,solo,hear}:{field:Spatial;frame:number;move:(pt:Point)=>void;record:()=>void;locked:boolean;solo:number;hear:(i:number)=>void}){
 const point=pointAt(field,frame),x=point.x,y=point.y,M=matrixAt(field,frame)
 const cx=(x:number)=>x*140+180,cy=(y:number)=>y*190+37
 const path=field.path?.x.map((k,i)=>' '+cx(k.v)+','+cy(field.path!.y[i].v)).join('')||''
 const start=(e:React.PointerEvent<SVGSVGElement>)=>{
  if(locked||field.mode!=='field'||e.button!==0)return
  clock.stop();record()
  const m=e.currentTarget.getScreenCTM()!.inverse()
  const update=(q:PointerEvent|React.PointerEvent)=>{
    const pt=new DOMPoint(q.clientX,q.clientY).matrixTransform(m)
    const X=clamp((pt.x-180)/140,-1,1),Y=clamp((pt.y-37)/190,0,1)
    move({x:!q.shiftKey&&Math.abs(X)<.04?0:+X.toFixed(3),y:!q.shiftKey&&Math.abs(Y-.5)<.025?.5:+Y.toFixed(3)})
  }
  update(e);drag(e,update,undefined,'crosshair')
 }
 const effectiveWidth=field.width*(1-Math.abs(x))
 return <svg className={'sur-pad'+(locked||field.mode!=='field'?' off':'')} viewBox="0 0 360 266" onPointerDown={start} aria-label="拖动声源位置">
  <rect x="40" y="37" width="280" height="190" rx="6" fill="#12191f" stroke="#475560"/>
  {[1,2,3,4,5,6,7].map(n=><path key={n} d={`M${40+35*n} 37v190M40 ${37+23.75*n}h280`} stroke={n===4?'#394956':'#202c34'} strokeDasharray={n===4?'4 4':undefined}/>)}
  <circle cx={180} cy={132} r={49} fill="none" stroke="#2a3a47"/>
  <circle cx={180} cy={132} r={28} fill="none" stroke="#2a3a47"/>
  <text x="180" y="13" fill="#93a1ae" textAnchor="middle">银 幕</text>
  <path d="M165 137v-3a15 15 0 1 1 30 0v3M166 130v10M194 130v10" stroke="#495f70" strokeWidth={3} strokeLinecap="round" fill="none"/>
  {speakers.map((code,i)=>{
    const [u,v]=positions[i],a=cx(2*u-1),b=cy(v)
    const level=clamp(Math.abs(M[2*i])+Math.abs(M[2*i+1]),0,1)
    return <g key={code} transform={`translate(${a},${b})`} pointerEvents="none">
      <circle r={7+level*9} fill={solo===i?'#774a21':'#1a534a'} fillOpacity={level*.68+.17}/>
      <circle r={5} fill={solo===i?'#f7c87f':level>.01?'#76eacc':'#455964'}/>
      <text x={u===.5?0:u<.5?-21:21} y={u===.5?(i===3?22:24):4} textAnchor="middle" fill={level>.01?'#b8f0df':'#81929f'}>{code}</text>
    </g>
  })}
  {field.mode==='field'&&<>
   {path&&<polyline points={path} fill="none" stroke="#49c6ac" strokeWidth={1.5} strokeDasharray="5 4"/>}
   {field.path?.x.map((k,i)=><circle key={k.f} r={2.8} cx={cx(k.v)} cy={cy(field.path!.y[i].v)} fill="#57baa7"/>)}
   <line x1={cx(x-effectiveWidth)} x2={cx(x+effectiveWidth)} y1={cy(y)} y2={cy(y)} stroke="#82efd2" strokeWidth={3} opacity={.5}/>
   <g transform={`translate(${cx(x)},${cy(y)})`}>
    <circle r={18} fill="#7bfee1" opacity=".13"/><circle r={9} fill="#101717" stroke="#91ffdf" strokeWidth={2.3}/>
    <circle r={4} fill="#7bf3d0"/>
   </g>
  </>}
 </svg>
}
export function SpatialDialog({id}:{id?:string}){
 const p=useProject(),s=active(p)
 const tracks=useMemo(()=>{const sound=new Set(p.media.filter(a=>a.audio).map(a=>a.id));return s.tracks.filter(t=>t.type!=='text'&&(t.spatial||t.type==='audio'||t.clips.some(c=>sound.has(c.asset!))))},[s,p.media])
 const [selected,S]=useState(id),t=tracks.find(x=>x.id===selected)||tracks.find(x=>!x.locked&&x.clips.length)||tracks[0]
 const [base]=useState(p.revision),stale=base!==p.revision
 const [draft,D]=useState<Draft>(()=>new Map()),[undo,U]=useState<Draft[]>([])
 const [solo,H]=useState(-1),[only,O]=useState(false),[monitor,P]=useState(true)
 const [original]=useState(state.solo)
 const f=useFrame(),speed=useSpeed(),last=Math.max(0,lengthOf(s)-1)
 const [mode,M]=useState<'smooth'|'linear'|'hold'>('linear')
 const field=(lane:Track)=>draft.has(lane.id)?draft.get(lane.id)||undefined:lane.spatial
 const v=t&&field(t)||homeField,point=pointAt(v,f),keys=v.path?.x||[],here=keys.find(k=>k.f===f)
 const fixed=t?.locked||stale
 const left=keys.findLast(k=>k.f<f),right=keys.find(k=>k.f>f)
 useLayoutEffect(()=>{
  set({solo:[]})
  return ()=>{clock.stop();previewField();set({solo:original.filter(x=>state.snap?.project.sequences.some(y=>y.tracks.some(a=>a.id===x)))});clock.paint()}
 },[])
 useLayoutEffect(()=>{
   previewField(!stale&&monitor?{values:draft,solo,only:only&&t?t.id:'',inspect:true}:null)
   clock.paint()
 },[draft,solo,only,monitor,t,stale])
 const record=()=>U(u=>[...u.slice(-59),draft])
 const apply=(value:Spatial|null,history=true)=>{
   if(fixed||!t)return
   if(history)record()
   D(new Map(draft).set(t.id,value))
 }
 const movement=(pt:Point,history=false,k:Node['mode']=here?.mode||mode)=>{
   if(!here&&keys.length>=2400){toast('每轨最多 2400 个位置关键帧',true);return}
   apply(keys.length?positionKey(v,f,pt,k):{...v,...pt},history)
 }
 const key=()=>{clock.stop();apply(here?dropKey(v,f):positionKey(v,f,point,mode))}
 const changed=[...draft].filter(([id,val])=>JSON.stringify(tracks.find(t=>t.id===id)?.spatial||null)!==JSON.stringify(val))
 const restore=()=>{if(undo.length){D(undo.at(-1)!);U(undo.slice(0,-1))}}
 const save=async()=>{
   clock.stop()
   if(stale)return
   if(!changed.length||await edit('设置 5.1 空间定位 · '+changed.length+' 轨',changed.map(([id,spatial])=>({op:'track',id,patch:{spatial}}))))close()
 }
 useEffect(()=>{
   const keydown=(e:KeyboardEvent)=>{
      if(e.isComposing||(e.target as HTMLElement)?.matches('input,textarea,select'))return
      if(e.key===' '&&!e.repeat){e.preventDefault();clock.toggle()}
      if(e.ctrlKey&&e.key.toLowerCase()==='z'){e.preventDefault();restore()}
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();clock.step(e.key==='ArrowLeft'?-1:1)}
   }
   document.addEventListener('keydown',keydown)
   return ()=>document.removeEventListener('keydown',keydown)
 },[undo])
 const route=()=>{const map=new Map(draft);for(const lane of tracks)if(!lane.locked&&!field(lane)&&lane.clips.length)map.set(lane.id,autoField(lane));record();D(map)}
 if(!t)return <Modal title="5.1 空间混音">请先添加有声音的片段。</Modal>
 function control(prop:'x'|'y'|'width'|'center'|'send',label:string,min=0,max=100){
   const send=prop==='send',scale=send?1:100,value=+(scale*(prop==='x'||prop==='y'?point[prop]:v[prop])).toFixed(send?1:0)
   const move=(n:number,hist=false)=>{clock.stop();if(prop==='x'||prop==='y')movement({...point,[prop]:n/scale},hist);else apply({...v,[prop]:n/scale},hist)}
   return <div className="sur-slider"><span>{label}</span>
    <input aria-label={label} type="range" min={min} max={max} disabled={fixed} step={send?.5:1} value={value} onPointerDown={record} onKeyDown={e=>{if(!e.repeat)record()}} onChange={e=>move(+e.target.value)}/>
    <NumberBox label={label+'数值'} min={min} max={max} step={send?.5:1} value={value} unit={send?'dB':'%'} digits={send?1:0} onChange={n=>move(n,true)} disabled={fixed}/>
   </div>
 }
 return <Modal title="5.1 空间混音" wide="xl sur-dialog" heading={<>
  <small>{stale?'工程已变化，请重新打开':t.locked?'当前轨道已锁定':t.muted?'当前轨道已静音':'编辑总混声道与声源路径'}</small>
  <Icon title="撤销本次修改" icon={Undo2} disabled={!undo.length} onClick={restore}/>
 </>} footer={<>
  <small>应用后默认以折叠立体声监听。要保留六个声道，导出选择 5.1 环绕声。</small>
  <span className="grow"/><Button onClick={close}>取消</Button><Button className="primary" onClick={save} disabled={stale}>{changed.length?'应用到 '+changed.length+' 轨':'完成'}</Button>
 </>}>
 <div className="sur-main">
   <nav>
    <header>轨道 <small>{tracks.length}</small></header>
    <div>{tracks.map(lane=><button key={lane.id} aria-pressed={lane===t} onClick={()=>S(lane.id)}>
     <span><b className="ellipsis">{lane.name}</b><small>{mixerNames[mixOf(lane).role]} · {field(lane)?directNames[field(lane)!.mode]:'默认前方'}</small></span>
     {lane.locked?<Lock size={13}/>:lane.muted?<VolumeX size={13}/>:field(lane)?<Orbit size={15}/>:null}
    </button>)}</div>
    <Button onClick={route} disabled={stale}>按角色分配其余轨道</Button>
   </nav>
   <section>
    <div className="between"><strong className="ellipsis">{t.name}</strong><Switch checked={only} disabled={!monitor} onChange={O}>独听轨道</Switch></div>
    <PositionPad field={v} locked={!!fixed} frame={f} move={pt=>movement(pt)} record={record} solo={solo} hear={H}/>
    <div className="sur-key-row">
     <Icon icon={ChevronFirst} title="上个位置关键帧" disabled={!left} onClick={()=>left&&clock.seek(left.f)}/>
     <Button icon={Diamond} className={here?'sub':''} disabled={fixed||v.mode!=='field'||!here&&keys.length>=2400} onClick={key}>{here?'删除位置关键帧':'添加位置关键帧'}</Button>
     <Icon icon={ChevronLast} title="下个位置关键帧" disabled={!right} onClick={()=>right&&clock.seek(right.f)}/>
     <span className="grow"/>
     <Select label="位置插值" value={here?.mode||mode} disabled={fixed||v.mode!=='field'} items={[[ 'linear','线性'],['smooth','平滑'],['hold','定格']]} onChange={n=>{const m=n as typeof mode;M(m);if(here)movement(point,true,m)}}/>
    </div>
   </section>
   <section className="sur-parameters">
    <div className="between"><strong>路由</strong><Select label="声道路由" value={v.mode} items={Object.entries(directNames)} onChange={x=>apply({...v,mode:x as Place})} disabled={fixed}/></div>
    {v.mode==='field'?<>
      <div className="sur-programs">{fieldPrograms.map(x=><Button key={x.label} disabled={fixed} onClick={()=>apply({...homeField,...x.value,path:v.path,send:v.send})}>{x.label}</Button>)}</div>
      {control('x','左右',-100)}{control('y','前后')}{control('width','宽度')}{control('center','中置')}{control('send','低频发送',-60,0)}
      <small>{keys.length?'拖动即编辑当前位置关键帧。':'添加关键帧后拖动可绘制移动路径。'}低频发送经 120 Hz 低通，−60 dB 关闭。</small>
     </>:<small>{v.mode==='front'||v.mode==='back'?'将左右声道分别送往选中的一对扬声器。':'左右声道等量合并后单独送往所选声道。低频直通不加滤波。'}原空间路径保留，切回空间定位后生效。</small>}
     <div className="between"><Button icon={RotateCcw} disabled={fixed||!field(t)} onClick={()=>apply(null)}>重置此轨</Button>
      {!!keys.length&&<Button disabled={fixed} onClick={()=>apply({...v,...point,path:undefined})}>清除路径</Button>}</div>
   </section>
   <div className="sur-time">
    <Icon title="上一帧" icon={ArrowLeft} onClick={()=>clock.step(-1)}/>
    <Icon title={speed?'暂停试听':'播放试听'} icon={speed?Pause:Play} onClick={clock.toggle}/>
    <Icon title="下一帧" icon={ArrowRight} onClick={()=>clock.step(1)}/>
    <time className="tc">{tc(f,s.fps)}</time>
    <div><input type="range" aria-label="环绕声定位" min={0} max={last} value={Math.min(f,last)} onChange={e=>clock.seek(+e.target.value)}/>
    {!!last&&keys.map(n=><button key={n.f} title={'定位 '+tc(n.f,s.fps)} style={{left:clamp(n.f/last*100,0,100)+'%'}} aria-pressed={f===n.f} onClick={()=>clock.seek(n.f)}/>)}</div>
   </div>
   <div className="sur-listen">
    <div className="sur-fold">
     <Switch checked={monitor} onChange={v=>{P(v);H(-1)}}>环绕声折叠监听</Switch>
     <small>{!monitor?'对照原立体声混音':solo>=0?'独听 '+speakerNames[solo]+' · 再次点击取消':'点声道独听 · 折叠不含低频'}</small>
    </div>
    <Speakers solo={solo} on={n=>{P(true);H(n)}}/>
   </div>
 </div>
 </Modal>
}
