
import {createPortal} from 'react-dom'
import React,{useSyncExternalStore,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {AlignStartVertical,AlignEndVertical,AlignCenterVertical,AlignStartHorizontal,AlignCenterHorizontal,AlignEndHorizontal,AlignHorizontalSpaceBetween,AlignVerticalSpaceBetween,AlignHorizontalSpaceAround,AlignVerticalSpaceAround,Ruler,Plus,Trash2,X,GripHorizontal,type LucideIcon} from 'lucide-react'
import {type Sequence,clamp,findClip} from '../core/model'
import {type Operation,type Mode,arrangeOps} from '../core/canvas-layout'
import {readGuides,saveGuides,alignModes,grids,type GuideSet} from './board-guides'
import {alignNow,movingLayer} from './board-edit'
import {state,use,toast,clipName,focus,set} from './store'
import {showPanel} from './layout'
import {clock,useSpeed} from './clock'
import {Icon,Button,Switch,NumberBox,Select,drag} from './common'
import type {Compositor} from './compositor'
import './canvas-tools.css'
type Engine=React.RefObject<Compositor|null>
type Change=(p:Partial<GuideSet>)=>void
export function revealBoard(){document.dispatchEvent(new Event('show-board'))}
export function useBoard(s:Sequence,engine:Engine){
 const [open,show]=useState(false),[cfg,write]=useState(()=>readGuides(s.id))
 const change:Change=patch=>{
   const value={...cfg,...patch}
   write(value);saveGuides(s.id,value)
   if(engine.current){engine.current.board=value;engine.current.drawGuide()}
 }
 const toggle=()=>{
   if(!open){clock.stop();if(state.source)set({source:undefined})}
   show(!open)
 }
 useLayoutEffect(()=>{
   const value=readGuides(s.id)
   write(value)
   if(engine.current){engine.current.board=value;engine.current.reading=undefined;engine.current.drawGuide()}
 },[s.id])
 useEffect(()=>{
   document.addEventListener('show-board',toggle)
   return ()=>document.removeEventListener('show-board',toggle)
 })
 const source=use('source'),modal=use('modal')
 const panel=open&&!source&&!modal?createPortal(<Palette key={s.id} s={s} engine={engine} cfg={cfg} change={change} close={()=>show(false)}/>,document.body):null
 return {open,change,show:()=>{clock.stop();show(true)},toggle,panel}
}
const icons:[Operation,LucideIcon][]=[
 ['left',AlignStartVertical],['midX',AlignCenterVertical],['right',AlignEndVertical],['top',AlignStartHorizontal],['midY',AlignCenterHorizontal],['bottom',AlignEndHorizontal],
 ['gapX',AlignHorizontalSpaceBetween],['gapY',AlignVerticalSpaceBetween],['evenX',AlignHorizontalSpaceAround],['evenY',AlignVerticalSpaceAround]
]
function Palette({s,engine,cfg,change,close}:{s:Sequence;engine:Engine;cfg:GuideSet;change:Change;close:()=>void}){
 const speed=useSpeed()
 const frame=useSyncExternalStore(clock.on,()=>speed?-1:clock.frame),ids=use('focus')
 const [position,P]=useState({left:12,top:54}),root=useRef<HTMLDivElement>(null)
 const [axis,A]=useState<'x'|'y'>('x'),[place,T]=useState(.5)
 const scale=axis==='x'?s.w:s.h
 const seq=useMemo(()=>s.tracks.flatMap(t=>t.type==='audio'||t.hidden?[]:t.clips.filter(c=>!c.hidden&&!c.adjustment).map(c=>({c,t}))),[s])
 const layers=frame<0?[]:seq.filter(a=>a.c.start<=frame&&frame<a.c.start+a.c.len)
 const count=layers.filter(a=>ids.includes(a.c.id)).length
 const restrict=(left:number,top:number)=>({left:clamp(left,4,Math.max(5,innerWidth-290)),top:clamp(top,4,Math.max(5,innerHeight-(root.current?.offsetHeight||490)-5))})
 useLayoutEffect(()=>{
   const r=engine.current?.guides.getBoundingClientRect()
   P(restrict(r&&innerWidth-r.right>298?r.right+10:r&&r.left>300?r.left-294:innerWidth-296,r?Math.max(44,r.top-30):56))
   const resize=()=>P(p=>restrict(p.left,p.top))
   const exit=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!state.modal&&!state.menu&&!movingLayer()){e.stopPropagation();close()}}
   window.addEventListener('resize',resize);window.addEventListener('keydown',exit,true)
   return ()=>{window.removeEventListener('resize',resize);window.removeEventListener('keydown',exit,true)}
 },[])
 const add=()=>{
   const v=Math.round(place*scale)/scale,arr=cfg[axis]
   if(arr.some(n=>Math.abs(n-v)*scale<.5)){toast('该位置已有参考线');return}
   if(arr.length>=32){toast('单方向最多 32 条参考线');return}
   change({visible:true,[axis]:[...arr,v].sort((a,b)=>a-b)})
 }
 const run=(op:Operation)=>{if(engine.current)alignNow(engine.current,op)}
 return <div ref={root} className="lay-palette" role="region" aria-label="排版与参考线" style={position}>
   <div className="lay-heading row" onPointerDown={e=>{
      if(e.button!==0||(e.target as HTMLElement).closest('button'))return
      drag(e,m=>P(restrict(position.left+m.clientX-e.clientX,position.top+m.clientY-e.clientY)),undefined,'grabbing')
   }}><Ruler size={15}/><b>排版与参考线</b><span className="grow"/><GripHorizontal size={15}/><Icon size={15} icon={X} title="关闭排版工具" onClick={close}/></div>
   <div className="lay-body scroll">
    <div className="between"><span>对齐到</span><Select label="对齐到" items={Object.entries(alignModes)} value={cfg.mode} onChange={v=>change({mode:v as Mode})}/></div>
    <div className="lay-actions">
      {icons.map(([op,icon],i)=><Icon key={op} title={arrangeOps[op]} disabled={count<(i<6?1:3)} icon={icon} onClick={()=>run(op)}/>)}
      {(['sizeX','sizeY'] as const).map(op=><button key={op} disabled={count<2} title={arrangeOps[op]+' · 以最后选中的层为准'} onClick={()=>run(op)}>{arrangeOps[op]}</button>)}
    </div>
    <small>已选 {count} 层。单层默认对齐画框。Shift 点选多层，Ctrl 逐层穿透选择。拖动中按 Alt 可关闭吸附。</small>
    <div className="lay-list scroll">
     {!layers.length&&<small>{speed?'暂停后可调整图层':'当前帧没有画面或文字'}</small>}
     {layers.map(({c,t})=><button type="button" key={c.id} aria-pressed={ids.includes(c.id)} title={t.name+' · '+clipName(c)} onClick={e=>{
        clock.stop()
        const all=e.shiftKey||e.ctrlKey
        focus(all?ids.includes(c.id)?ids.filter(v=>v!==c.id):[...ids,c.id]:[c.id])
     }}><span className="ellipsis">{t.name}</span><b className="ellipsis">{clipName(c)}</b><span>{c.locked||t.locked?'锁':ids.includes(c.id)?'✓':''}</span></button>)}
    </div>
    <div className="between"><Switch checked={cfg.magnet} onChange={magnet=>change({magnet})}>画面吸附</Switch><Switch checked={cfg.layers} onChange={layers=>change({layers})}>吸附其他层</Switch></div>
    <div className="between lay-grid"><span>网格</span><Select label="构图网格" items={Object.entries(grids)} value={cfg.grid} onChange={grid=>change({grid:grid as GuideSet['grid'],visible:true})}/><input type="color" aria-label="参考线颜色" value={cfg.color} onChange={e=>change({color:e.target.value})}/></div>
    <div className="between"><Switch checked={cfg.visible} onChange={visible=>change({visible})}>显示参考线</Switch><Switch checked={cfg.locked} onChange={locked=>change({locked})}>锁定线</Switch></div>
    <div className="row lay-new">
     <Select label="参考线方向" items={[['x','垂直 X'],['y','水平 Y']]} value={axis} onChange={v=>A(v as 'x'|'y')}/>
     <NumberBox label="参考线位置" value={Math.round(place*scale)} min={0} max={scale} unit="px" onChange={v=>T(v/scale)}/>
     <Icon icon={Plus} title="添加参考线" onClick={add} disabled={cfg.locked}/><Icon icon={Trash2} title="清空参考线" onClick={()=>change({x:[],y:[]})} disabled={cfg.locked||!cfg.x.length&&!cfg.y.length}/>
    </div>
    {(!!cfg.x.length||!!cfg.y.length)&&<div className="lay-chips scroll">{(['x','y'] as const).map(a=>cfg[a].map((v,i)=>
      <button key={a+i} title="点按移除" disabled={cfg.locked} onClick={()=>change({[a]:cfg[a].filter((_,j)=>j!==i)})}>{a.toUpperCase()} {Math.round(v*(a==='x'?s.w:s.h))} ×</button>
    ))}</div>}
    <Button className="smol" disabled={!count} onClick={()=>{
       const example='把选中的图层按画框垂直居中'+(count>=3?'，水平等间距分布':'')+'，保持原声。'
       showPanel('R')
       set({right:'agent',agent:{...state.agent,mode:'edit',useCloud:false,sendText:false,sendVision:false,prompt:state.agent.prompt.trim()||example}})
       close()
       requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('.right-panel textarea')?.focus())
    }}>把选区交给剪辑助手</Button>
    <small>拖动参考线可微调，拖出画面移除。线条按比例保存在本机，导出时不会带入。</small>
   </div>
 </div>
}
