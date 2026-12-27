import React,{useEffect,useLayoutEffect,useState,useRef,useMemo} from 'react'
import {ArrowLeft,ArrowRight,Diamond,Plus,Trash2,Undo,RotateCcw,Headphones,Play,Pause,ChevronFirst,ChevronLast,Mic,Radio,Activity,AudioLines,MoveHorizontal} from 'lucide-react'
import {type Track,type Sequence,type Asset,mediaBy,active,tc,lengthOf,end,clamp} from '../core/model'
import {type Node,type Curves,type Dial,dl,automate,touchWrite,setPoint,validAutomation} from '../core/automation'
import {mixOf} from '../core/sound'
import {use,useProject,state,set,close,run,edit,toast,url} from './store'
import {Modal,Footer,Button,Icon,Switch,Tabs,Select,NumberBox,drag,useResize} from './common'
import {clock,useFrame,useSpeed} from './clock'
import {mixDraft} from './audio'
import {Meter} from './mixer'
import {loaded} from './strip'
import './automation.css'

const unit=(key:Dial)=>key==='db'?'dB':'%'
const label=(key:Dial)=>key==='db'?'音量':'声像'
const fmt=(key:Dial,n:number)=>key==='db'?(n===-60?'−∞':n.toFixed(1)+' dB'):Math.round(n*100)+'%'
const norm=(key:Dial,n:number)=>{
 if(key==='pan')return .5-.5*n
 return n>=-12?(18-n)/50:.60+.4*(-12-n)/48
}
const value=(key:Dial,v:number)=>{
 if(key==='pan')return +clamp(1-2*v,-1,1).toFixed(2)
 return +clamp(v<=.60?18-50*v:-12-(v-.6)*120,-60,18).toFixed(1)
}
export function AutomationDialog({track}:{track:string}){
 const p=useProject(),s=active(p),t=s.tracks.find(t=>t.id===track)
 if(!t||t.type==='text'||!lengthOf(s)||t.locked)return <Modal title="轨道自动化">请先添加音频或视频片段，并解锁对应轨道。</Modal>
 return <Ride key={track} s={s} t={t}/>
}
function Wave({s,t,lo,hi,width,height}:{s:Sequence;t:Track;lo:number;hi:number;width:number;height:number}){
 const elem=useRef<HTMLCanvasElement>(null),p=useProject(),info=use('info')
 useEffect(()=>{
   const g=elem.current!.getContext('2d')!,ratio=devicePixelRatio||1
   const w=width,h=height
   g.canvas.width=Math.ceil(w*ratio);g.canvas.height=Math.ceil(h*ratio)
   g.scale(ratio,ratio)
   const pos=(f:number)=>w*(f-lo)/Math.max(1,hi-lo)
   const by=new Map(p.media.map(a=>[a.id,a]))
   const peaks=new Float32Array(Math.ceil(w))
   let live=true
   const draw=(c:typeof t.clips[number],a:Asset,buf:Uint8Array)=>{
      if(!buf.length||!live)return
      const l=Math.max(0,Math.floor(pos(c.start))),r=Math.min(peaks.length,Math.ceil(pos(end(c))))
      const at=(x:number)=>Math.floor(clamp((c.offset+(lo+(hi-lo)*(x/w)-c.start)*c.speed/s.fps)/a.duration,0,1)*(buf.length-1))
      for(let x=l;x<r;x++){
        let peak=0
        const b=at(x+1)
        for(let i=at(x);i<=b;i++)peak=Math.max(peak,buf[i])
        if(peak<=peaks[x])continue
        peaks[x]=peak
        const z=Math.sqrt(peak/255)*h*.86
        g.fillStyle='#3d657057';g.fillRect(x,(h-z)*.5,1,Math.max(z,1))
      }
   }
   for(const c of t.clips){
     if(c.start>hi||end(c)<=lo)continue
     const a=by.get(c.asset!)
     if(!a?.audio||c.muted)continue
     const x=pos(c.start),y=pos(end(c))
     g.fillStyle='#22303565';g.fillRect(x,0,Math.max(1,y-x-1),h)
     if(info[a.hash]?.wave)void loaded(url(a,'wave'),'wave').then(v=>draw(c,a,v)).catch(()=>{})
   }
   return ()=>{live=false}
 },[s,t,p,info,lo,hi,width,height])
 return <canvas ref={elem} className="ride-wave" aria-hidden="true"/>
}
function Cursor({lo,hi}:{lo:number;hi:number}){
 const r=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{
   const draw=()=>{const v=(clock.frame-lo)/Math.max(1,hi-lo);r.current!.style.left=v*100+'%';r.current!.hidden=v<0||v>1}
   draw();return clock.on(draw)
 },[lo,hi])
 return <div className="ride-cursor" ref={r}/>
}
function LiveValue({nodes,kind}:{nodes:Node[];kind:Dial}){
 const f=useFrame()
 return <time className="tc">{fmt(kind,automate(nodes,f))}</time>
}
function Transport({s}:{s:Sequence}){
 const f=useFrame(),speed=useSpeed()
 return <div className="row ride-transport"><Icon icon={ArrowLeft} title="前一帧" onClick={()=>clock.step(-1)}/><Icon icon={speed?Pause:Play} title={speed?'暂停监听':'播放监听'} onClick={clock.toggle}/><Icon icon={ArrowRight} title="后一帧" onClick={()=>clock.step(1)}/><time className="tc">{tc(f,s.fps)}</time></div>
}
function Ride({s,t}:{s:Sequence;t:Track}){
 const p=useProject(),[rev]=useState(p.revision),stale=p.revision!==rev
 const [kind,K]=useState<Dial>('db'),[curves,C]=useState<Curves>(t.automation||{}),[selected,S]=useState<number|undefined>()
 const [undo,U]=useState<Curves[]>([]),[take,R]=useState(false),[view,V]=useState<'all'|'point'|'range'>('all')
 const [center,B]=useState(clock.frame),[message,Y]=useState(''),[solo,Z]=useState(state.solo.includes(t.id)),[oldSolo]=useState(state.solo)
 const stopSampling=useRef<(()=>void)|null>(null)
 const [start]=useState(clock.frame)
 const last=Math.max(1,lengthOf(s)-1),ref=useRef<HTMLDivElement>(null),size=useResize(ref)
 const w=Math.max(48,size.w),h=Math.max(64,size.h)
 const range=s.in!=null&&s.out!=null&&s.out>s.in+1
 const span=Math.ceil(5*s.fps)
 const lo=view==='range'&&range?s.in!:view==='point'?Math.max(0,Math.min(last-span*2,center-span)):0
 const hi=Math.max(lo+1,view==='range'&&range?Math.min(last,s.out!-1):view==='point'?Math.min(last,lo+span*2):last)
 const step=kind==='pan'?.01:.1,scale=kind==='pan'?100:1,[min,max]=dl[kind]
 const nodes=curves[kind]||[],hit=nodes.find(x=>x.f===selected)
 const entries=nodes.filter(x=>x.f>=lo&&x.f<=hi)
 const unitX=(f:number)=>w*(f-lo)/(hi-lo),unitY=(v:number)=>h*norm(kind,v)
 const shape=useMemo(()=>{
    const path=[0,...Array.from({length:Math.ceil(w/2)},(_,i)=>(i+1)*2).filter(x=>x<w),w].map(x=>[x,unitY(automate(nodes,lo+x/w*(hi-lo)))])
    return path.map(([x,y])=>x.toFixed(1)+','+y.toFixed(2)).join(' ')
 },[w,h,kind,lo,hi,nodes])
 const record=()=>{Y('');U(old=>[...old.slice(-25),curves])}
 const apply=(updated:Node[],remember=true)=>{
    const next={...curves,[kind]:updated,off:false}
    if(!validAutomation(next)){Y('节点过多或超出范围，请缩短录制区间。');return}
    if(remember)record()
    C(next)
 }
 useLayoutEffect(()=>{
   if(!stale)mixDraft[t.id]={automation:curves}
   else delete mixDraft[t.id]
   clock.paint()
 },[t.id,curves,stale])
 useLayoutEffect(()=>{
   set({solo:solo?[t.id]:[],source:undefined});clock.paint()
 },[t.id,solo])
 useLayoutEffect(()=>()=>{
   stopSampling.current?.();clock.stop();delete mixDraft[t.id];set({solo:oldSolo});clock.paint()
 },[])
 const pos=(evt:{clientX:number;clientY:number})=>{
   const rect=ref.current!.getBoundingClientRect()
   const f=Math.round(clamp(lo+(evt.clientX-rect.left)/w*(hi-lo),lo,hi))
   return {f,v:value(kind,(evt.clientY-rect.top)/h)}
 }
 const put=(f:number,v:number)=>{
   const prev=nodes.find(x=>x.f===f)
   apply(setPoint(nodes,{...prev,f,v}));S(f)
 }
 const add=()=>{const at=clamp(clock.frame,0,last);put(at,automate(nodes,at))}
 const point=(e:React.PointerEvent,node:Node)=>{
   if(e.button!==0)return
   e.stopPropagation();clock.seek(node.f);S(node.f);record()
   const idx=nodes.indexOf(node)
   drag(e,evt=>{
     const m=pos(evt)
     const f=evt.shiftKey?node.f:clamp(m.f,(nodes[idx-1]?.f??-1)+1,(nodes[idx+1]?.f??(last+1))-1)
     const v=evt.ctrlKey?node.v:m.v
     apply(nodes.map(n=>n===node?{f,v,mode:n.mode}:n),false)
     clock.seek(f);S(f)
   },(_,cancel)=>{if(cancel)C(curves)},'move')
 }
 const remove=(f=selected)=>{if(f==null)return;apply(nodes.filter(x=>x.f!==f));S(undefined)}
 const choose=(d:Dial)=>{S(undefined);K(d)}
 const save=async()=>{
   clock.stop()
   if(stale||take)return
   const data=curves.db?.length||curves.pan?.length?curves:undefined
   if(await edit('轨道自动化 · '+t.name,{op:'track',id:t.id,patch:{automation:data}}))close()
 }
 const guides=kind==='db'?[18,12,6,0,-6,-12,-24,-36,-60]:[1,.75,.5,.25,0,-.25,-.5,-.75,-1]
 const lastValue=useRef(0)
 const touch=useRef<Node[]>([])
 const punch=(e:React.PointerEvent<HTMLInputElement>)=>{
   if(e.button!==0||take)return
   const dial=e.currentTarget,was=clock.playing
   dial.setPointerCapture(e.pointerId)
   R(true);Y('');S(undefined)
   if(!was)clock.play()
   lastValue.current=+dial.value/scale
   touch.current=[]
   const sample=()=>{
      const pos=clamp(clock.frame,0,last)
      if(touch.current.at(-1)?.f!=null&&pos<touch.current.at(-1)!.f)return
      const p={f:pos,v:lastValue.current}
      if(touch.current.at(-1)?.f===pos)touch.current.pop()
      touch.current.push(p)
      const list=touch.current
      mixDraft[t.id]={automation:{...curves,off:false,[kind]:list}}
   }
   sample()
   const un=clock.on(sample)
   stopSampling.current=()=>{un();dial.onlostpointercapture=null;dial.onpointercancel=null}
   const end=(cancel:boolean)=>{
     stopSampling.current?.();stopSampling.current=null
     if(!was)clock.stop()
     R(false)
     if(!cancel){const r=touchWrite(nodes,touch.current,kind,last+1);apply(r);S(touch.current.at(-1)?.f);Y('已记录 '+touch.current.length+' 个时间位置')}
     mixDraft[t.id]={automation:curves};clock.paint()
   }
   dial.onlostpointercapture=()=>end(false);dial.onpointercancel=()=>end(true)
 }
 const tpan=Math.round(mixOf(t).pan*100)
 const cancel=()=>{clock.seek(start);close()}
 return <Modal title={'轨道自动化 · '+t.name} wide="xl ride-box" onCancel={cancel} footer={<Footer ok="应用曲线" onCancel={cancel} onOK={save} disabled={stale||take} left={<><Button className="smol" icon={Undo} disabled={!undo.length||take} onClick={()=>{C(undo.at(-1)!);U(undo.slice(0,-1));S(undefined);Y('')}}>退一步</Button><Button className="smol" icon={RotateCcw} disabled={!nodes.length||take} onClick={()=>{apply([]);S(undefined)}}>清空{label(kind)}曲线</Button><small className={stale?'red':''}>{stale?'工程已变化，请重开工具。':message}</small><span className="grow"/></>}/>}>
  <div className="row ride-top">
   <Tabs small items={[[ 'db','音量'],['pan','声像']]} value={kind} onChange={choose}/>
   <Switch checked={!curves.off} onChange={v=>C({...curves,off:!v})}>启用曲线</Switch><Switch checked={solo} onChange={Z}>独听</Switch>
   <span className="grow"/><small>{nodes.length} 个节点</small>
   <Select label="查看自动化范围" value={view} items={[['all','全部时间线'],['point','定位到播放头'],...(range?[['range','出入点区间'] as [string,string]]:[])]} onChange={v=>{B(clock.frame);V(v as any)}}/>
  </div>
  <div className="ride-flex">
   <div className="ride-left">
     <div className="ride-plot" ref={ref} onPointerDown={e=>{if(e.button===0){clock.seek(pos(e).f);S(undefined)}}} onDoubleClick={e=>{const v=pos(e);put(v.f,v.v)}}>
       <Wave s={s} t={t} lo={lo} hi={hi} width={w} height={h}/>
       {guides.map(n=><i key={n} className={'ride-line'+(n===0?' zero':'')} style={{top:unitY(n)}}><span>{n===-60?'−∞':n*scale}</span></i>)}
       {[0,1,2,3,4].map(i=><b key={i} className="ride-tick" style={{left:25*i+'%'}}><time>{tc(Math.round(lo+(hi-lo)*i/4),s.fps)}</time></b>)}
       <svg width={w} height={h} className="ride-shape"><polyline points={shape} stroke={curves.off?'#748089':'#79efd1'} strokeWidth={2} fill="none"/></svg>
       {entries.map(n=><button key={n.f} className={'ride-node'+(selected===n.f?' on':'')} title={tc(n.f,s.fps)+' · '+(n.enter!=null?fmt(kind,n.enter)+' → ':'')+fmt(kind,n.v)} style={{left:unitX(n.f),top:unitY(n.v)}} onPointerDown={e=>point(e,n)} onDoubleClick={e=>e.stopPropagation()} onContextMenu={e=>{e.stopPropagation();e.preventDefault();remove(n.f)}}/>)}
       <Cursor lo={lo} hi={hi}/>
     </div>
     <div className="ride-bottom row"><Transport s={s}/><span className="grow"/><Button className="smol" icon={Diamond} onClick={add}>在播放头加点</Button></div>
     <Meter horizontal id={t.id}/>
   </div>
   <div className="ride-side">
     <div className="between"><strong>节点</strong><Icon icon={Trash2} title="删除节点" size={14} disabled={!hit} onClick={()=>remove()}/></div>
     <div className="between"><span>时间</span><time className="tc">{hit?tc(hit.f,s.fps):'未选择'}</time></div>
     <div className="between"><span>偏移</span><NumberBox label="节点偏移" disabled={!hit} value={(hit?.v||0)*scale} min={min*scale} max={max*scale} step={step*scale} unit={unit(kind)} onChange={v=>{if(hit)put(hit.f,v/scale)}}/></div>
     <div className="between"><span>插值</span><Select label="自动化插值" value={hit?.mode||'linear'} items={[[ 'linear','线性'],['hold','保持'],['smooth','平滑']]} disabled={!hit} onChange={mode=>{if(hit)apply(setPoint(nodes,{...hit,mode:mode as Node['mode'],ease:undefined}))}}/></div>
     <span className="mix-rule"/>
     <div className="between"><strong>{take?'写入中':'触碰写入'}</strong><LiveValue nodes={nodes} kind={kind}/></div>
     <input type="range" className={take?'touching':''} key={kind} defaultValue={0} min={min*scale} max={max*scale} step={step*scale} aria-label="拖动写入曲线" onPointerDown={punch} onChange={e=>{lastValue.current=+e.currentTarget.value/scale}}/>
     <small>按住并拖动推子，播放时记录变化。松开后恢复原有曲线。</small>
     <small>已叠加通道设置　{kind==='db'?t.db+' dB':tpan+'%'}</small>
   </div>
  </div>
  <p className="hint">双击曲线区域加点，右键删点。拖动节点时按 Shift 固定时间，按 Ctrl 固定数值。曲线跟随时间线，移动单个片段不会移动曲线。</p>
 </Modal>
}
