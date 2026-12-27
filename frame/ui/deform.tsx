import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {Grid3X3,Pin,MousePointer2,Hand,Shield,BringToFront,SendToBack,Scissors,Eraser,Play,Pause,Diamond,DiamondPlus,DiamondMinus,ChevronLeft,ChevronRight,Trash2,Eye,EyeOff,Lock,Unlock,Redo2,Undo2,Maximize,ZoomIn,ZoomOut,Target,Copy,ClipboardPaste,TriangleAlert,RotateCcw,Check,Scan,type LucideIcon} from 'lucide-react'
import {type Ease,type Clip,type Asset,clamp,mediaBy,findClip,active,tc,sizeLabel} from '../core/model'
import {type Joint,type JointKey,type Lattice,poseAtPin,pinPose,removePose,meshPin,resizeMesh,paint,validMesh} from '../core/mesh'
import {type Deform,meshPlan,meshFrame,poseTime,sourceFrame,deformBytes,meshReport} from '../core/deform'
import {MeshSolver,contains} from '../core/mesh-solver'
import {useProject,run,close,popup} from './store'
import {Button,Icon,Modal,NumberBox,Select,Text,Switch,Tabs,useResize,drag} from './common'
import {clock} from './clock'
import {type Reader,MeshCanvas} from './deform-view'
import {type XY,type Mode,paintGrid,targetsAt} from './mesh-overlay'
import './deform.css'
type Step={mesh:Lattice;index:number;frame:number}
type Props={id:string;at?:number}
type Tool=[Mode,string,LucideIcon,string]
const tools:Tool[]=[
 ['point','布点',Pin,'单击原片放置点，拖动已有点可调整原位。'],
 ['pose','姿势',MousePointer2,'拖动控制点自动记录当前帧。按 Shift 限制水平或垂直移动。'],
 ['stiff','加硬',Shield,'涂抹需要维持形状的部位。'],
 ['front','前置',BringToFront,'折叠时先显示这些单元。'],
 ['behind','后置',SendToBack,'折叠时把这些单元放到后面。'],
 ['omit','裁除',Scissors,'移除网格单元，画面对应区域将透明。'],
 ['erase','还原',Eraser,'恢复网格和硬度，清除前后关系。'],
 ['hand','平移',Hand,'按住拖动画面，双击适应窗口。']
]
const presets:[string,string,Ease][]=[['smooth','缓入缓出',[0,1]],['linear','线性',[1/3,2/3]],['in','缓入',[0,.36]],['out','缓出',[.64,1]],['hold','保持','hold']]
const fine=(n:number)=>Math.round(n*1e6)/1e6
const message=(e:unknown)=>String((e as Error).message||e).replace(/^.*?Error: /,'')
const between=(n:number)=>fine(clamp(n,0,1))
function stepList(a:Step[],k:Step){return [...a.slice(-79),k]}
export function DeformDialog({id,at}:Props){
 const p=useProject(),s=active(p),hit=findClip(s,id)
 const a=mediaBy(p,hit?.c.asset)
 try{
   if(!hit||!a||hit.c.locked||hit.track.locked)throw Error('请选择一段未锁定的画面')
   const {source,options,prior}=meshPlan(p,hit.c,s.fps)
   return <Editor key={id+'-'+a.id} c={hit.c} source={source} plan={options} prior={prior} at={at}/>
 }catch(e){return <Modal title="网格变形">{message(e)}</Modal>}
}
function Editor({c,source,plan,prior,at}:{c:Clip;source:Asset;plan:Deform;prior?:Deform;at?:number}){
 const p=useProject(),s=active(p),initial=useRef(plan.mesh)
 const [revision]=useState(p.revision),stale=revision!==p.revision
 const [mesh,M]=useState(plan.mesh),[index,I]=useState(plan.mesh.pins.length?0:-1)
 const [frame,F]=useState(()=>clamp(Math.round((at??clock.frame)-c.start),0,c.len-1))
 const [undo,U]=useState<Step[]>([]),[redo,R]=useState<Step[]>([])
 const [mode,T]=useState<Mode>(prior?'pose':'point'),[brush,B]=useState(1.2)
 const [grid,G]=useState(true),[hidden,H]=useState(false),[original,O]=useState(false)
 const [zoom,Z]=useState(1),[pan,A]=useState<XY>([0,0]),[mouse,C]=useState<XY>()
 const [playing,P]=useState(false),[software,D]=useState(false),[loop,L]=useState(true)
 const [note,N]=useState(''),[saving,W]=useState(false),[discard,ask]=useState(false)
 const [expand,X]=useState(1),[copied,K]=useState<JointKey>()
 const [dragging,J]=useState(false)
 const box=useRef<HTMLDivElement>(null),overlay=useRef<HTMLCanvasElement>(null)
 const read=useRef<Reader|undefined>(undefined)
 const gesture=useRef<{cancel:boolean}|undefined>(undefined)
 const {w,h}=useResize(box,true),fit=Math.max(.0001,Math.min((w-28)/source.w,(h-28)/source.h))
 const width=source.w*fit*zoom,height=source.h*fit*zoom
 const aspect=source.w/source.h
 const step:Step={mesh,index,frame},pin=mesh.pins[index]
 const time=poseTime(plan,frame,s.fps,c.speed)
 const sourceTime=source.kind==='image'?0:sourceFrame(plan,time)
 const here=pin&&poseAtPin(pin,time)
 const hasKey=pin?.keys.some(x=>Math.abs(x.time-time)<1e-6)
 const cfg={...plan,mesh}
 const cost=sizeLabel(deformBytes(source,cfg))
 const geometry=JSON.stringify([mesh.cols,mesh.rows,mesh.edge,mesh.cells,mesh.pins.map(p=>[p.x,p.y,p.radius])])
 const family=useMemo(()=>{
   let reason=''
   try{
     if(!validMesh(mesh,true))throw Error('需要保留网格。每段最多 64 个点、3,200 个姿势。')
     return {solver:new MeshSolver(mesh,aspect),reason}
   }catch(e){
     reason=message(e)
     return {solver:new MeshSolver({...mesh,pins:[]},aspect),reason}
   }
 },[geometry,aspect])
 const {solver}=family
 const drawing=mode==='stiff'||mode==='front'||mode==='behind'||mode==='omit'||mode==='erase'
 const raw=(mode==='point'||drawing)&&!playing||original||!!family.reason
 const pose=useMemo(()=>solver.solve(time,6,solver.mesh.pins.length?mesh.pins:[]),[time,mesh,solver])
 const positions=raw?solver.rest:pose.positions,targets=targetsAt(mesh.pins,time,raw)
 const canEdit=!!pin&&!pin.locked&&!saving,changed=initial.current!==mesh
 const warning=family.reason||note||(!raw&&(pose.flips||pose.compressed||pose.outside||pose.residual*Math.max(source.w,source.h)>1)?[pose.flips?'翻折 '+pose.flips+' 处':'',pose.compressed?'挤压 '+pose.compressed+' 处':'',pose.outside?'部分越界':'',pose.residual*Math.max(source.w,source.h)>1?'控制点偏差 '+(pose.residual*Math.max(source.w,source.h)).toFixed(1)+' 像素':''].filter(Boolean).join(' · '):'')
 const keyFrames=mesh.pins.map(p=>p.keys.map(k=>meshFrame(plan,k.time,s.fps,c.speed)).filter(n=>n>=0&&n<c.len))
 const frames=Array.from(new Set(keyFrames.flat())).sort((a,b)=>a-b)
 const prev=frames.findLast(n=>n<frame),next=frames.find(n=>n>frame)
 const intro=tools.find(x=>x[0]===mode)![3]
 const easing=presets.find(a=>JSON.stringify(a[2])===JSON.stringify(here?.ease||[0,1]))?.[0]||'smooth'
 const badge=prior&&meshReport(prior)
 function select(k:number){I(k);N('');H(false)}
 function tool(t:Mode){
   T(t);P(false);N('');C(undefined);O(false)
   if(t!=='hand')H(false)
   if(!['hand','pose','point'].includes(t))G(true)
 }
 function fitView(){Z(1);A([0,0])}
 function jump(n:number){P(false);F(clamp(Math.round(n),0,c.len-1));N('')}
 function play(){
   if(!playing){if(frame>=c.len-1)F(0);T('pose');O(false);N('')}
   P(!playing)
 }
 function restore(v:Step){M(v.mesh);I(v.index);F(v.frame);P(false);N('');ask(false)}
 function history(back:boolean){
   const a=back?undo:redo
   if(!a.length||dragging)return
   const saved=a[a.length-1]
   if(back){U(a.slice(0,-1));R(stepList(redo,step))}else{R(a.slice(0,-1));U(stepList(undo,step))}
   restore(saved)
 }
 function checkpoint(before=step){U(a=>stepList(a,before));R([]);ask(false);N('');P(false)}
 function change(m:Lattice,last=index){checkpoint();M(m);select(last)}
 function withPin(n:number,pin:Joint,base=mesh){return {...base,pins:base.pins.map((u,i)=>n===i?pin:u)}}
 function setPin(value:Partial<Joint>){if(pin)change(withPin(index,{...pin,...value}))}
 function setPose(patch:Partial<JointKey>){
    if(!canEdit)return
    const q=pinPose(pin,time,patch)
    if((patch.turn||patch.scale!=null&&patch.scale!==1)&&!q.radius)q.radius=.13
    change(withPin(index,q));tool('pose')
 }
 function removePin(){
   if(!canEdit)return
   change({...mesh,pins:mesh.pins.filter((_,n)=>index!==n)},Math.min(index,mesh.pins.length-2))
 }
 function toggleKey(){
   if(!canEdit)return
   if(hasKey){change(withPin(index,removePose(pin,time)));tool('pose')}
   else setPose({})
 }
 function trace(){
    P(false)
    try{
      if(!read.current)throw Error('等待读取画面')
      const m=read.current(mesh,expand)
      const missing=m.pins.filter(k=>!contains(m,k.x,k.y))
      if(missing.length)throw Error('轮廓外有控制点，请先移入轮廓内或增加扩边。')
      change({...m,edge:false});tool('point');G(true)
    }catch(e){N(message(e))}
 }
 function quit(){
    P(false)
    if(gesture.current){gesture.current.cancel=true;return}
    if(changed){ask(true);return}
    close()
 }
 async function save(reset=false){
   if(saving||stale||dragging||(!reset&&(!mesh.pins.length||!validMesh(mesh)||family.reason)))return
   P(false);W(true)
   const id=await run<string>('deform',{project:p.id,revision,clip:c.id,mesh,reset})
   if(id)popup('tasks',{id});else W(false)
 }
 function usePoint(x:number,y:number){
    if(x<0||x>1||y<0||y>1)return
    if(mesh.pins.length>=64){N('一段画面最多使用 64 个控制点');return}
    if(!contains(mesh,x,y)){N('这里没有网格，请先用还原画笔补回单元');return}
    const k=mesh.pins.length
    const occupied=new Set(mesh.pins.map(p=>p.name))
    let num=k+1
    while(occupied.has('控制点 '+num))num++
    const p=meshPin(between(x),between(y),'控制点 '+num,plan.first)
    change({...mesh,pins:[...mesh.pins,p]},k)
 }
 function pointer(e:React.PointerEvent){
    if(!overlay.current||gesture.current||saving||e.button>1)return
    P(false);N('');ask(false)
    const sx=e.clientX,sy=e.clientY,r=overlay.current.getBoundingClientRect()
    const point=(ev:{clientX:number;clientY:number}):XY=>[(ev.clientX-r.left)/r.width,(ev.clientY-r.top)/r.height]
    const [x,y]=point(e)
    if(mode==='hand'||e.button===1||e.altKey){
       const [ox,oy]=pan
       drag(e,v=>A([ox+v.clientX-sx,oy+v.clientY-sy]),undefined,'grabbing')
       return
    }
    if(x<0||x>1||y<0||y>1||original)return
    let start=step,updated=false
    function begin(apply:(a:PointerEvent)=>void){
       const token={cancel:false}
       gesture.current=token;J(true)
       let queued:PointerEvent|undefined,id=0
       const flush=()=>{
          id=0
          const v=queued;queued=undefined
          if(v&&!token.cancel)apply(v)
       }
       drag(e,v=>{queued=v;if(!id)id=requestAnimationFrame(flush)},(v,aborted)=>{
          if(id)cancelAnimationFrame(id)
          queued=v
          if(!token.cancel&&!aborted)flush()
          if(token.cancel||aborted)restore(start)
          else if(updated)checkpoint(start)
          gesture.current=undefined;J(false)
       },drawing?'crosshair':'grabbing')
    }
    if(drawing){
       const ink=mode
       let next=mesh,old:XY=[x,y],dirty=''
       const stamp=(v:XY)=>{
         if(v[0]<0||v[1]<0||v[0]>1||v[1]>1)return
         const a=(v[0]-old[0])*mesh.cols,b=(v[1]-old[1])*mesh.rows
         const n=Math.max(1,Math.ceil(Math.hypot(a,b)/Math.max(.34,brush*.46)))
         for(let i=1;i<=n;i++){
            const ox=old[0]+(v[0]-old[0])*i/n,oy=old[1]+(v[1]-old[1])*i/n
            const key=Math.round(ox*mesh.cols*12)+'-'+Math.round(oy*mesh.rows*12)
            if(key===dirty)continue
            dirty=key
            next=paint(next,ox,oy,brush,ink)
         }
         old=v;C(v);M(next);updated=true
       }
       stamp([x,y]);begin(v=>stamp(point(v)));return
    }
    let n=-1,min=16
    if(!hidden)targets.forEach(([u,v],i)=>{
       const d=Math.hypot((u-x)*r.width,(v-y)*r.height)
       if(d<min){n=i;min=d}
    })
    if(n<0){
       if(mode==='point')usePoint(x,y)
       else N(mesh.pins.length?'请拖动已有控制点，或切到布点添加。':'先用布点添加控制点，再切到姿势拖动。')
       return
    }
    select(n)
    const p=mesh.pins[n]
    if(p.locked){N('该点已锁定，解锁后可调整');return}
    const [ox,oy]=targets[n]
    start={...step,index:n}
    begin(v=>{
      let a=v.clientX-sx,b=v.clientY-sy
      if(!updated&&Math.hypot(a,b)<1.5)return
      if(v.shiftKey){if(Math.abs(a)<Math.abs(b))a=0;else b=0}
      const x=ox+a/r.width,y=oy+b/r.height
      if(mode==='point'){
         const X=between(x),Y=between(y)
         if(!contains(mesh,X,Y))return
         const keys=p.keys.map(k=>({...k,x:fine(clamp(k.x+X-p.x,-1,2)),y:fine(clamp(k.y+Y-p.y,-1,2))}))
         M(withPin(n,{...p,x:X,y:Y,keys}))
      }else M(withPin(n,pinPose(p,time,{x:fine(clamp(x,-1,2)),y:fine(clamp(y,-1,2))})))
      updated=true
    })
 }
 function magnify(next:number,cx=0,cy=0){
    const z=clamp(next,1,10)
    if(z===1){fitView();return}
    Z(z);A([cx-(cx-pan[0])*z/zoom,cy-(cy-pan[1])*z/zoom])
 }
 function zoomWheel(e:React.WheelEvent){
    if(!box.current||dragging)return
    const r=box.current.getBoundingClientRect()
    magnify(zoom*Math.exp(clamp(-e.deltaY/550,-.5,.5)),e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2)
 }
 useLayoutEffect(()=>{
   if(overlay.current&&width>0&&height>0)paintGrid(overlay.current,width,height,mesh,solver,positions,targets,raw,index,!hidden&&!original&&grid,!hidden&&!original,drawing?brush:0,mouse)
 },[mesh,solver,positions,targets,raw,index,width,height,hidden,original,grid,drawing,brush,mouse])
 useEffect(()=>{
    if(!playing)return
    const now=performance.now(),start=frame
    let id=0,last=frame
    function tick(){
       const n=start+Math.floor((performance.now()-now)*s.fps/1000)
       if(n>=c.len&&!loop){F(c.len-1);P(false);return}
       const f=n%c.len
       if(f!==last){F(f);last=f}
       id=requestAnimationFrame(tick)
    }
    id=requestAnimationFrame(tick)
    return ()=>cancelAnimationFrame(id)
 },[playing,loop,c.len,s.fps])
 useEffect(()=>{
   const key=(e:KeyboardEvent)=>{
     if((e.target as Element).closest('textarea,input,select,[contenteditable=true]'))return
     const ctrl=e.ctrlKey||e.metaKey
     if(dragging){if(e.key==='Escape'&&gesture.current)gesture.current.cancel=true;else return}
     else if(ctrl&&e.code==='KeyZ')history(!e.shiftKey)
     else if(ctrl&&e.code==='KeyY')history(false)
     else if(ctrl)return
     else if(e.code==='Space')play()
     else if(e.code==='ArrowLeft')jump(frame-(e.shiftKey?10:1))
     else if(e.code==='ArrowRight')jump(frame+(e.shiftKey?10:1))
     else if(e.code==='Delete'||e.code==='Backspace')removePin()
     else if(e.code==='KeyG')G(!grid)
     else if(e.code==='KeyH')H(!hidden)
     else if(e.code==='KeyK')toggleKey()
     else if(e.code==='KeyP')tool('point')
     else if(e.code==='KeyV')tool('pose')
     else if(e.code==='Home')jump(0)
     else if(e.code==='End')jump(c.len-1)
     else return
     e.preventDefault();e.stopPropagation()
   }
   document.addEventListener('keydown',key,true)
   return ()=>document.removeEventListener('keydown',key,true)
 })
 const chip=()=>stale?'工程已变更，请重新打开':warning||intro
 const pct=(n:number)=>100*n/Math.max(1,c.len-1)+'%'
 const wide=Math.max(mesh.cols,mesh.rows)
 const isSource=mode==='point'||drawing
 const showOriginal=()=>{O(true);P(false)}
 const endOriginal=()=>O(false)
 const toTime=(evt:{clientX:number},r:DOMRect)=>jump((evt.clientX-r.left)/r.width*(c.len-1))
 const priorFrame=prior?.report?.first!=null?meshFrame(plan,prior.first+prior.report.first/prior.fps,s.fps,c.speed):undefined
 return <Modal title="网格变形" wide="mx-dialog" onCancel={quit} heading={<small className="ellipsis">{source.name}　·　{source.w} × {source.h}　·　{mesh.pins.length} 个控制点</small>} footer={discard?<><span>控制点或关键帧尚未应用。</span><span className="grow"/><Button onClick={()=>ask(false)}>继续编辑</Button><Button onClick={close}>放弃修改</Button></>:<>
    {prior&&<Button icon={RotateCcw} disabled={stale||saving} onClick={()=>void save(true)}>撤下网格</Button>}
    <small className="mx-estimate" title="空间按画面复杂度浮动。副本使用 16 位 RGBA，原片和控制点保留在工程。">{plan.count} 帧 · 预计 {cost}</small>
    <span className="grow"/>
    <Button onClick={quit}>取消</Button>
    <Button icon={Check} className="primary" disabled={stale||saving||!mesh.pins.length||!!family.reason||!validMesh(mesh)} onClick={()=>void save()}>应用网格动画</Button>
 </>}>
  <div className="mx-layout">
   <section className="mx-left">
    <div className="mx-top row">
     <Tabs small items={[['point','布点'],['pose','姿势']]} value={isSource?'point':'pose'} onChange={v=>tool(v as Mode)}/>
     <Icon title="撤销网格修改" icon={Undo2} disabled={!undo.length} onClick={()=>history(true)}/>
     <Icon title="重做网格修改" icon={Redo2} disabled={!redo.length} onClick={()=>history(false)}/>
     <i/><Icon title="显示三角网格 · G" icon={Grid3X3} active={grid&&!hidden} onClick={()=>{G(!grid||hidden);H(false)}}/>
     <Icon title="隐藏控制点与网格 · H" icon={hidden?EyeOff:Eye} active={hidden} onClick={()=>H(!hidden)}/>
     <Button className="smol mx-compare" title="按住查看原画" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);showOriginal()}} onPointerCancel={endOriginal} onPointerUp={endOriginal} onLostPointerCapture={endOriginal} onBlur={endOriginal} onKeyDown={e=>{if(e.code==='Enter')showOriginal()}} onKeyUp={endOriginal}>按住对照</Button>
     <span className="grow"/>
     <Icon title="缩小画面" icon={ZoomOut} disabled={zoom<=1} onClick={()=>magnify(zoom/1.3)}/>
     <button className="mx-zoom" onClick={fitView}>{Math.round(zoom*100)}%</button>
     <Icon title="放大画面" icon={ZoomIn} disabled={zoom>=10} onClick={()=>magnify(zoom*1.3)}/>
     <Icon title="适应窗口" icon={Maximize} onClick={fitView}/>
    </div>
    <div className="mx-field">
     <div className="mx-tools">{tools.map(([k,title,Icon,tip])=><button key={k} type="button" title={tip} aria-label={title+'工具'} aria-pressed={mode===k} className={mode===k?'active':''} onClick={()=>tool(k)}><Icon size={17}/>{title}</button>)}</div>
     <div className={'mx-canvas mx-'+mode} ref={box} onPointerDown={pointer} onWheel={zoomWheel} onDoubleClick={()=>mode==='hand'&&fitView()} onMouseMove={e=>{
       if(!drawing||dragging||!overlay.current)return
       const r=overlay.current.getBoundingClientRect()
       C([(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height])
     }} onMouseLeave={()=>C(undefined)}>
       <div className="mx-area" style={{width,height,transform:`translate(${pan[0]}px,${pan[1]}px)`}}>
        <MeshCanvas source={source} clip={c.id} time={sourceTime} speed={plan.held==null?c.speed:0} playing={playing} w={width} h={height} solver={solver} positions={positions} read={read} software={software} onSoftware={()=>D(true)}/>
        <canvas ref={overlay} className="mx-overlay" aria-label="控制点与网格"/>
       </div>
       <b className="mx-badge">{raw?'原位':playing?'播放':'姿势'}　·　{software?'兼容':'GPU'}</b>
     </div>
    </div>
    <div className={'mx-status'+(stale||warning?' warn':'')}>{(warning||stale)&&<TriangleAlert size={14}/>}<span className="ellipsis" title={chip()}>{chip()}</span>
     <span className="grow"/><span>{mesh.cols} × {mesh.rows}　{solver.indices.length/3} 面</span></div>
    <div className="mx-bar row">
      <Icon icon={playing?Pause:Play} title={playing?'暂停网格动画':'播放网格动画'} onClick={play}/>
      <Icon icon={ChevronLeft} title="前一帧" disabled={frame<=0} onClick={()=>jump(frame-1)}/>
      <Icon icon={ChevronRight} title="后一帧" disabled={frame>=c.len-1} onClick={()=>jump(frame+1)}/>
      <NumberBox label="片段帧" min={0} max={c.len-1} value={frame} onChange={jump} digits={0} unit="帧"/>
      <small className="mx-tc">{tc(frame+c.start,s.fps)}</small>
      <span className="grow"/>
      <Switch checked={loop} onChange={L}>循环</Switch>
      <Icon icon={ChevronLeft} title="上一关键帧" disabled={prev==null} onClick={()=>prev!=null&&jump(prev)}/>
      <Icon icon={hasKey?DiamondMinus:DiamondPlus} active={hasKey} title={hasKey?'移除姿势关键帧':'添加姿势关键帧'} disabled={!canEdit} onClick={toggleKey}/>
      <Icon icon={ChevronRight} title="下一关键帧" disabled={next==null} onClick={()=>next!=null&&jump(next)}/>
    </div>
    <div className="mx-scrub" aria-label="网格关键帧" onPointerDown={e=>{const r=e.currentTarget.getBoundingClientRect();toTime(e,r);drag(e,v=>toTime(v,r))}}>
      <div className="mx-groove"/><div className="mx-run" style={{width:pct(frame)}}/>
      {frames.map(n=><button key={n} title={'片段帧 '+n} aria-label={'跳到网格关键帧 '+n} style={{left:pct(n)}} onPointerDown={e=>e.stopPropagation()} onClick={()=>{jump(n);tool('pose')}}><Diamond size={12} fill={keyFrames[index]?.includes(n)?'#ffce64':'#8aa09e'}/></button>)}
      <i style={{left:pct(frame)}}/>
    </div>
   </section>
   <aside className="mx-side">
    {drawing&&<div className="mx-brush">
      <div className="row"><strong>{tools.find(t=>t[0]===mode)![1]}画笔</strong><span className="grow"/><NumberBox label="画笔半径" value={brush} onChange={B} min={0} max={9} step={.25} unit="格"/></div>
      <input type="range" min={0} max={9} step={.25} value={brush} onChange={e=>B(+e.target.value)} aria-label="笔触大小"/>
      <small>黄色加硬　薄荷色前置　紫色后置</small>
      <Button className="smol" disabled={!mesh.cells.some(Boolean)} onClick={()=>change({...mesh,cells:mesh.cells.map(()=>0)})}>还原全部单元</Button>
    </div>}
    <header><strong>控制点</strong><span className="grow"/><small>{mesh.pins.length} / 64</small>
      <Icon title="删除控制点" icon={Trash2} disabled={!canEdit} onClick={removePin}/></header>
    {!mesh.pins.length?<div className="mx-starter">
      <Pin size={21}/><strong>在画面上放置控制点</strong>
      <span>先在不需要移动的位置布点。移到目标帧，切换到「姿势」，拖动其他点。空格播放动画。</span>
    </div>:<div className="mx-list">{mesh.pins.map((q,i)=><button key={q.id} onClick={()=>select(i)} className={index===i?'active':''}><b>{i+1}</b><span className="ellipsis">{q.name}</span><span className="grow"/>{q.locked&&<Lock size={11}/>}<Diamond size={10} fill={keyFrames[i].includes(frame)?'currentColor':'none'}/><small>{q.keys.length}</small></button>)}</div>}
    {pin&&here&&<>
      <div className="row mx-name"><Text label="控制点名称" value={pin.name} limit={55} onCommit={n=>setPin({name:n.trim()||'控制点 '+(index+1)})}/>
        <Icon title={pin.locked?'解锁控制点':'锁定控制点'} icon={pin.locked?Lock:Unlock} active={pin.locked} onClick={()=>setPin({locked:!pin.locked})}/></div>
      <div className="mx-title row"><strong>当前姿势</strong><span className="grow"/>
        <Icon title="复制姿势" icon={Copy} onClick={()=>K(here)}/>
        <Icon title="粘贴姿势" icon={ClipboardPaste} disabled={!canEdit||!copied} onClick={()=>copied&&setPose(copied)}/>
        <Icon title="当前帧回到原位" disabled={!canEdit} icon={Target} onClick={()=>setPose({x:pin.x,y:pin.y,turn:0,scale:1})}/>
      </div>
      <div className="mx-pair">
       <span>X</span><NumberBox label="姿势 X" value={here.x*source.w} min={-source.w} max={source.w*2} onChange={x=>setPose({x:x/source.w})} unit="px" disabled={!canEdit}/>
       <span>Y</span><NumberBox label="姿势 Y" value={here.y*source.h} min={-source.h} max={source.h*2} onChange={y=>setPose({y:y/source.h})} unit="px" disabled={!canEdit}/>
       <span>旋转</span><NumberBox label="控制点旋转" min={-3600} max={3600} value={here.turn} onChange={turn=>setPose({turn})} unit="°" disabled={!canEdit}/>
       <span>缩放</span><NumberBox label="控制点缩放" min={5} max={800} value={here.scale*100} onChange={v=>setPose({scale:v/100})} unit="%" disabled={!canEdit}/>
      </div>
      <label className="mx-line" title="占画面长边的比例。半径内随点旋转与缩放，设为 0 时只控制位置。"><span>影响半径</span><NumberBox label="控制点影响半径" min={0} max={55} value={pin.radius*100} onChange={v=>setPin({radius:v/100})} unit="%" disabled={!canEdit}/></label>
      <div className="mx-line"><span>关键帧插值</span><Select label="姿势插值" value={easing} disabled={!canEdit} onChange={v=>setPose({ease:presets.find(a=>a[0]===v)![2]})} items={presets.map(([k,n])=>[k,n])}/></div>
      <small className="mx-caption">原位　{(pin.x*source.w).toFixed(1)}, {(pin.y*source.h).toFixed(1)} px　·　{hasKey?'已设关键帧':'插值'}</small>
    </>}
    <header><strong>网格</strong><span className="grow"/><Switch title="关闭后画面边界跟随控制点移动" checked={mesh.edge} onChange={v=>change({...mesh,edge:v})}>固定画框</Switch></header>
    <div className="mx-line"><span>长边格数</span><NumberBox label="长边格数" value={wide} digits={0} min={4} max={46} onChange={n=>change(resizeMesh(mesh,aspect,n))}/></div>
    <div className="mx-line"><Button icon={Scan} className="smol" disabled={playing} onClick={trace} title="按当前帧透明度裁除外围网格并松开画框，会重算所有裁除单元。">提取轮廓</Button><NumberBox label="轮廓扩边" value={expand} digits={0} min={0} max={8} unit="格" onChange={X}/></div>
    <small className="mx-caption">按当前帧的透明边缘裁除网格。移动物体要留足扩边。</small>
    {badge&&<p className="mx-alert">{badge}{priorFrame!=null&&priorFrame>=0&&priorFrame<c.len&&<button className="link" onClick={()=>{tool('pose');jump(priorFrame)}}>定位提示帧</button>}</p>}
    <div className="mx-line"><span>预览</span><Select label="网格预览模式" value={software?'cpu':'gpu'} onChange={v=>D(v==='cpu')} items={[['gpu','显卡加速'],['cpu','兼容预览']]}/></div>
   </aside>
  </div>
 </Modal>
}
