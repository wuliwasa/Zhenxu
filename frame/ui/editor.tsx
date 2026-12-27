import React,{useRef,useState} from 'react'
import {ChevronsLeft,ChevronsRight,GripHorizontal} from 'lucide-react'
import {state,use,menu,popup} from './store'
import {Library} from './library'
import {RightPanel} from './agent'
import {Monitor} from './monitor'
import {dragFrames,useResize} from './common'
import {geometry,dock,bounds,hidden,resizePanel,swapPane,availableRail,type Side,type Pane} from '../core/panels'
import {usePanels,changePanel,restorePanel,paneNames} from './layout'
import './editor.css'
import {Timeline} from './timeline'
import {Unfold} from './unfold'
import {Effects} from './effects'
import {GradePanel} from './grade'
import {MixPanel,Console} from './mixer'

type Handle=Side|'T'
const panelNames={L:'工具面板',R:'属性与助手',T:'时间线'} as const
const selector:Record<Pane|'T',string>={L:'aside:not(.right-panel)',R:'.right-panel',V:'.monitor',T:'.timeline,.mix-console,.unfold'}
export function Editor(){
 const unfold=use('unfold')
 const workspace=use('workspace'),showConsole=use('console'),p=usePanels(workspace)
 const ref=useRef<HTMLDivElement>(null),size=useResize(ref,true)
 const h=size.h||innerHeight-50,w=size.w||innerWidth-12
 const g=geometry(p,w,h),d=dock(p),b=bounds(p,w,h)
 const [moving,move]=useState<{from:Pane|'T';to?:Pane;top?:boolean}>()
 const [resizing,resize]=useState<Handle>()
 const suppress=useRef(false)
 const columns=d.list.flatMap((k,i)=>[k==='V'?'minmax(0,1fr)':g[k]+'px',...(i<2?[hidden(p,d.sides[i])?'16px':'6px']:[])])
 const sign=(k:Handle)=>k==='T'?(p.top?1:-1):d.before(k)?1:-1
 function split(e:React.PointerEvent,side:Handle){
   if(e.button!==0||side!=='T'&&hidden(p,side))return
   const x=e.clientX,y=e.clientY
   const calc=(m:PointerEvent)=>resizePanel(p,side,g[side]+(side==='T'?m.clientY-y:m.clientX-x)*sign(side),w,h)
   resize(side)
   dragFrames(e,m=>changePanel(workspace,calc(m),false),(m,stop)=>{
     resize(undefined)
     const same=side==='T'?m.clientY===y:m.clientX===x
     changePanel(workspace,stop||same?p:calc(m))
   },side==='T'?'row-resize':'col-resize')
 }
 function separator(side:Handle){
   const vertical=side!=='T',folded=vertical&&hidden(p,side)
   const min=side==='T'?b.minT:side==='L'?b.minL:b.minR
   const max=side==='T'?b.maxT:side==='L'?Math.min(b.maxL,b.space-g.R):Math.min(b.maxR,b.space-g.L)
   const label=panelNames[side]+(vertical?'宽度':'高度')
   return {
    role:'separator','aria-label':label,'aria-orientation':vertical?'vertical' as const:'horizontal' as const,
    'aria-valuenow':g[side],'aria-valuemin':folded?0:min,'aria-valuemax':max,'aria-valuetext':folded?'已收起':g[side]+' 像素',
    tabIndex:folded?-1:0,title:folded?undefined:'拖动调整'+label+' · 双击复位 · 右键布局',
    onPointerDown:(e:React.PointerEvent)=>split(e,side),
    onDoubleClick:()=>restorePanel(workspace,side),
    onContextMenu:(e:React.MouseEvent)=>menu(e,[
      {label:'重置'+label,run:()=>restorePanel(workspace,side)},
      {label:p.top?'时间线置底':'时间线置顶',run:()=>changePanel(workspace,{top:!p.top})},
      ...(['tools','inspector','both','none'] as const).filter(r=>r!==p.rail&&availableRail(p,r)).map(rail=>({
       label:({tools:'工具通高',inspector:'属性通高',both:'时间线与预览同宽',none:'时间线铺满整行'})[rail],run:()=>changePanel(workspace,{rail})})),
      {label:'面板布局',keys:'Ctrl Shift L',sep:true,run:()=>popup('desk')}
    ]),
    onKeyDown:(e:React.KeyboardEvent)=>{
      if(e.target!==e.currentTarget||folded)return
      const arrow=vertical?['ArrowLeft','ArrowRight']:['ArrowUp','ArrowDown']
      if(![...arrow,'Home','End','Enter'].includes(e.key))return
      e.preventDefault();e.stopPropagation()
      if(e.key==='Enter')return restorePanel(workspace,side)
      const value=e.key==='Home'?min:e.key==='End'?max:g[side]+(e.key===arrow[0]?-1:1)*sign(side)*(e.shiftKey?1:12)
      changePanel(workspace,resizePanel(p,side,value,w,h))
    }
   }
 }
 function divider(side:Side,i:number){
  const left=d.before(side),folded=hidden(p,side),action=folded?'展开':'收起'
  const Chevron=left!==folded?ChevronsLeft:ChevronsRight
  return <div key={side} {...separator(side)} className={'splitter vertical '+(i===0?'before':'after')+(folded?' folded':'')+(resizing===side?' dragging':'')}>
   {resizing===side&&<b>{g[side]} px</b>}
   <button title={action+panelNames[side]} onClick={()=>changePanel(workspace,{[side==='L'?'hideLeft':'hideRight']:!folded})} onDoubleClick={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()}><Chevron size={14}/></button>
  </div>
 }
 // Alt-dragging only the header leaves clip editing and normal tab clicks untouched.
 function start(e:React.PointerEvent<HTMLElement>){
   suppress.current=false
   if(!e.altKey||e.button!==0||state.modal||!ref.current||ref.current.querySelector('.monitor.large'))return
   const target=e.target as HTMLElement
   const panes=[...d.list,'T' as const].map(k=>({k,el:ref.current!.querySelector<HTMLElement>(selector[k])!}))
   const hit=panes.find(x=>x.el?.contains(target))
   if(!hit||e.clientY-hit.el.getBoundingClientRect().top>39)return
   const from=hit.k,box=ref.current.getBoundingClientRect()
   e.stopPropagation();suppress.current=true
   const pick=(m:PointerEvent)=>{
     if(m.clientY<box.top||m.clientY>box.bottom||m.clientX<box.left||m.clientX>box.right)return {from,to:undefined,top:undefined}
     if(from==='T')return {from,top:m.clientY<box.top+box.height/2,to:undefined}
     const to=panes.find(({k,el})=>{
       if(k==='T'||!el||hidden(p,k))return false
       const r=el.getBoundingClientRect()
       return m.clientX>=r.left&&m.clientX<=r.right&&m.clientY>=r.top&&m.clientY<=r.bottom
     })?.k
     return {from,to:to==='T'?undefined:to,top:undefined}
   }
   move({from})
   dragFrames(e,m=>move(pick(m)),(m,stop)=>{
     move(undefined)
     if(stop||workspace!==state.workspace||!ref.current)return
     const {to,top}=pick(m)
     if(from==='T'){if(top!==undefined)changePanel(workspace,{top})}
     else if(to&&to!==from)changePanel(workspace,swapPane(p,from,to))
   },'grabbing')
 }
 return <main className={'editor'+(unfold?' unfolding':'')+(p.flip?' flipped':'')+(p.top?' topcut':'')+(p.hideLeft?' hide-l':'')+(p.hideRight?' hide-r':'')} ref={ref}
   onPointerDownCapture={start} onClickCapture={e=>{if(suppress.current&&e.detail){suppress.current=false;e.preventDefault();e.stopPropagation()}}}
   style={{gridTemplateAreas:d.gridTemplateAreas,gridTemplateRows:p.top?g.T+'px 6px minmax(0,1fr)':'minmax(0,1fr) 6px '+g.T+'px',gridTemplateColumns:columns.join(' ')}}>
  {workspace==='mix'?<MixPanel/>:workspace==='color'?<GradePanel/>:workspace==='fx'?<Effects/>:<Library/>}
  {d.sides.map(divider)}
  <Monitor/>
  {!unfold&&<RightPanel/>}
  <div {...separator('T')} className={'splitter horizontal'+(resizing==='T'?' dragging':'')}>{resizing==='T'&&<b>{g.T} px</b>}</div>
  {workspace==='mix'&&showConsole?<Console/>:<Timeline/>}
  {unfold&&<Unfold/>}
  {moving&&moving.from!=='T'&&d.list.filter(k=>!hidden(p,k)).map(k=><div key={k} className={'dock-hint'+(moving.to===k?' target':'')} style={{gridArea:k}}><span><GripHorizontal size={16}/>{paneNames[k]}{k===moving.from?' · 拖到另一栏':moving.to===k?' · 松开换位':''}</span></div>)}
  {moving?.from==='T'&&[true,false].map(top=><div className={'dock-hint'+(moving.top===top?' target':'')} key={String(top)} style={{position:'absolute',inset:top?'0 0 50%':'50% 0 0'}}><span>{top?'时间线置顶':'时间线置底'}</span></div>)}
 </main>
}
