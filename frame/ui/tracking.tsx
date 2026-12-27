
import React,{useState,useEffect,useRef} from 'react'
import {Focus,Scan,Layers,Type,Anchor,Move,ArrowLeft,ArrowRight,Crosshair,LocateFixed,LoaderCircle,TriangleAlert,Play,Trash2,Plus,Trash,SquareDashedMousePointer,PenTool,Undo2,RotateCcw} from 'lucide-react'
import {type Region,type AnalysisPath,type FollowMode,pointAt,smoothPath,reducePath,followKeys,localPoint} from '../core/trackpoint'
import {type Clip,type Asset,type Mask,atKey,clamp,active,findClip,mediaBy,makeClip,defaultStyle,end,tc} from '../core/model'
import {surface} from '../core/layers'
import {maskAt,maskOffset,defaultPolygon,type PolyPoint} from '../core/mask'
import {clock} from './clock'
import {use,set,state,call,run,fail,useProject,toast,close,popup,edit,running,focus,gotoFrame} from './store'
import {Icon,Button,Select,Modal,Footer,NumberBox,Field,Switch,drag,useResize} from './common'
import './tracking.css'
const percent=(x:number)=>x*100+'%'
function usePoster(c:Clip,f:number){
 const [data,D]=useState(''),[ready,R]=useState(-1),[error,E]=useState(false)
 useEffect(()=>{
   let ignore=false
   E(false)
   const timer=window.setTimeout(()=>{void call<string>('track-poster',{clip:c.id,at:f}).then(data=>{if(!ignore){D(data);R(f)}}).catch(()=>{if(!ignore)E(true)})},55)
   return ()=>{ignore=true;clearTimeout(timer)}
 },[c.id,f])
 return {data,pending:ready!==f&&!error,error}
}
export function sourceAt(c:Clip){return clock.frame>=c.start&&clock.frame<end(c)?clock.frame-c.start:0}
export function FramePicker({c,f,on}:{c:Clip;f:number;on:(n:number)=>void}){
 const s=active(useProject())
 return <div className="row path-scroll"><Icon icon={ArrowLeft} title="跟踪上一帧" onClick={()=>on(Math.max(0,f-1))}/><time>{tc(c.start+f,s.fps)}</time><Icon icon={ArrowRight} title="跟踪下一帧" onClick={()=>on(Math.min(c.len-1,f+1))}/>
 <input type="range" aria-label="查看跟踪帧" className="grow" min={0} max={c.len-1} value={f} step="1" onChange={e=>on(+e.target.value)}/><small>F {f+1} / {c.len}</small></div>
}
export function PathArea({c,a,f,start,children,poly=false}:{c:Clip;a:Asset;f:number;start?:(e:React.PointerEvent<HTMLDivElement>)=>void;children:React.ReactNode;poly?:boolean}){
 const ref=useRef<HTMLDivElement>(null),area=useResize(ref),{data,pending,error}=usePoster(c,f)
 const u=c.crop,sx=poly?(1-u.l-u.r):1,sy=poly?(1-u.t-u.b):1
 const r=a.w*sx/(a.h*sy),w=Math.max(1,Math.min(area.w,area.h*r)),h=w/r
 return <div className="path-area" ref={ref}>
  <div className="track-picture" style={{width:w,height:h}} onPointerDown={start}>
   {data&&<img src={data} draggable={false} alt="跟踪参考图" style={poly?{clipPath:`inset(${percent(u.t)} ${percent(u.r)} ${percent(u.b)} ${percent(u.l)})`,position:'absolute',inset:'auto',width:percent(1/sx),height:percent(1/sy),left:percent(-(c.flipX?u.r:u.l)/sx),top:percent(-(c.flipY?u.b:u.t)/sy),transform:`scale(${c.flipX?-1:1},${c.flipY?-1:1})`}:undefined}/>}
   {children}
  </div>
  {pending&&<span className="path-loading"><LoaderCircle size={18} className="spin"/> 取帧中</span>}{error&&<span className="path-loading red">无法读取此帧，请检查素材</span>}
 </div>
}
const modes:[FollowMode,string][]=[['label','添加跟随文字'],['layer','带动其他图层'],['center','主体居中跟拍'],['steady','平滑手持抖动'],['lock','固定跟踪点'],['mosaic','局部马赛克'],['blur','局部模糊']]
const message:Record<FollowMode,string>={
 label:'文字会在新的文字轨上跟随目标，可随时修改样式和路径。',layer:'在时间重叠的部分跟随目标，保留目标图层的缩放和旋转。',center:'用铺满模式跟随主体，靠近画面边缘时限制位移。',steady:'减少选中点的高频抖动，边缘可能露出底色，可适当放大画面。',lock:'保持参考点的画面位置不动，适合固定背景细节。',mosaic:'上层马赛克跟随框选区域，原片保留。请逐帧检查遮挡是否完整。',blur:'新增独立模糊层，跟踪框控制模糊位置。请逐帧复查。'}
export function TrackingDialog({id}:{id:string}){
 const p=useProject(),s=active(p),hit=findClip(s,id),a=mediaBy(p,hit?.c.asset)
 if(!hit||!a)return <Modal title="运动跟踪">片段不在当前时间线。</Modal>
 return <MotionEditor key={id} c={hit.c} a={a}/>
}
function MotionEditor({c,a}:{c:Clip;a:Asset}){
 const p=useProject(),s=active(p),tasks=use('tasks')
 const [f,F]=useState(sourceAt(c)),[box,B]=useState<Region>({x:.5,y:.5,w:.17,h:.18}),[hz,H]=useState(12),[mode,M]=useState<FollowMode>('label')
 const available=s.tracks.filter(t=>!t.locked&&t.type!=='audio').flatMap(t=>t.clips.filter(x=>!x.locked&&x.id!==c.id&&x.start<end(c)&&end(x)>c.start).map(x=>[x.id,t.name+' · '+(x.text||x.name)] as [string,string]))
 const [target,T]=useState(available[0]?.[0]||''),[name,N]=useState(''),[dx,X]=useState(0),[dy,Y]=useState(-12),[soft,S]=useState(.08)
 const [job,J]=useState(''),[original,O]=useState<AnalysisPath>(),[path,D]=useState<AnalysisPath>(),[busy,W]=useState(false)
 const t=tasks.find(t=>t.id===job),pending=!!t&&running(t)
 const stale=!!path&&(path.revision!==p.revision||path.sequence!==s.id)
 useEffect(()=>{
  if(t?.result?.path){O(t.result.path);D(t.result.path)}
 },[job,t?.state])
 const now=path?pointAt(path.points,f):undefined
 const visible=now?{...box,x:now.x,y:now.y}:box
 const miss=path?.points.filter(x=>x.confidence<.6)||[]
 const add=(x:number,y:number,w=box.w,h=box.h)=>{
   const v={x:clamp(x,w/2,1-w/2),y:clamp(y,h/2,1-h/2)}
   if(!path)B({...v,w,h})
   else{
     const points=[...path.points.filter(k=>k.f!==f),{...v,f,confidence:1}].sort((a,b)=>a.f-b.f)
     D({...path,points})
   }
 }
 const start=(e:React.PointerEvent<HTMLDivElement>)=>{
   if(e.button!==0||pending)return
   const r=e.currentTarget.getBoundingClientRect()
   const from=(e:React.PointerEvent|PointerEvent)=>[clamp((e.clientX-r.left)/r.width,0,1),clamp((e.clientY-r.top)/r.height,0,1)]
   const [x,y]=from(e)
   let moved=false
   drag(e,other=>{
     const [u,v]=from(other)
     if(path){moved=true;add(u,v);return}
     if(Math.abs(u-x)+Math.abs(v-y)<.015)return
     moved=true;add((u+x)/2,(v+y)/2,clamp(Math.abs(u-x),.04,.55),clamp(Math.abs(v-y),.04,.55))
   },(_,cancel)=>{if(!cancel&&!moved)add(x,y)},'crosshair')
 }
 const solve=async()=>{
   W(true);D(undefined);O(undefined)
   try{J(await call('track',{clip:c.id,at:f,hz,box,revision:p.revision,sequence:s.id}))}catch(e){fail(e)}finally{W(false)}
 }
 const reset=()=>{B(visible);D(undefined);O(undefined);J('')}
 const apply=async()=>{
    if(!path||stale)return
    const label=modes.find(x=>x[0]===mode)![1]
    W(true)
    try{
      const ops:any[]=[]
      if(mode==='label'){
        const text=name.trim()||'跟踪标注'
        const style={...defaultStyle(false),size:.052,align:'center' as const,box:.83,stroke:.02}
        const temp=makeClip(undefined,c.start,s.fps,{len:c.len,text,style})
        const keys=followKeys(s,c,a,temp,path,mode,dx/100,dy/100,soft)
        ops.push({op:'newTrack',name:'跟踪文字',type:'text'},{op:'text',start:c.start,track:'$last',len:c.len,text,patch:{keys,style}})
      }else if(mode==='mosaic'||mode==='blur'){
        const points=smoothPath(path.points,soft*s.fps)
        const reduced=reducePath(points,a.w,a.h,1.2,[f,path.anchor])
        const sizes={w:clamp(box.w/(1-c.crop.l-c.crop.r),.02,2),h:clamp(box.h/(1-c.crop.t-c.crop.b),.02,2)}
        const mask:Mask={shape:'rect',...sizes,feather:mode==='blur'?.1:0,x:.5,y:.5,inverse:false,path:reduced.map(q=>{
          const local=localPoint(c,q)
          return {f:q.f,x:clamp(local.x-.5,-3,3),y:clamp(local.y-.5,-3,3)}
        })}
        const {id,asset,type,start,offset,speed,len,locked,group,repair,...keep}=c
        const patch={...keep,mask,muted:true,hidden:false,name:label+' · '+c.name.slice(0,300),blend:'normal',effects:mode==='mosaic'?[...(c.effects||[]).slice(0,11),{kind:'mosaic',amount:.71}]:c.effects,blur:mode==='blur'?32:c.blur}
        const at=s.tracks.findIndex(t=>t.clips.some(k=>k.id===id))
        ops.push({op:'newTrack',name:label,type:'video',at},{op:'add',asset,start,offset,len,speed,track:'$last',patch})
      }else{
        const dst=mode==='layer'?findClip(s,target)?.c:c
        if(!dst)throw Error('请选择要跟随的图层')
        const keys=followKeys(s,c,a,dst,path,mode,dx/100,dy/100,soft)
        ops.push({op:'set',id:dst.id,patch:{keys,...(mode==='center'?{fit:'cover'}:{})}})
      }
      const result=await edit(label,ops,true)
      if(result){close();gotoFrame(c.start+f);set({right:'inspector',inspectTab:mode==='mosaic'||mode==='blur'?'main':'animation'});toast(label+'已应用，可撤销')}
    }catch(e){fail(e)}finally{W(false)}
 }
 const modeChange=(v:string)=>{M(v as FollowMode);X(0);Y(v==='label'?-12:0);S(v==='steady'?.48:v==='lock'||v==='mosaic'||v==='blur'?0:.08)}
 const following=['label','layer'].includes(mode)
 return <Modal title="运动跟踪" wide="wide tracking-dialog" heading={<span className="ellipsis subtle">{a.name}</span>} footer={<>
   {pending?<Button onClick={()=>run('task',{id:job,action:'cancel'})}>停止计算</Button>:path?<Button onClick={reset} icon={RotateCcw}>重选目标</Button>:null}
   <span className="grow"/><Button onClick={()=>{if(pending)void run('task',{id:job,action:'cancel'});close()}}>取消</Button>
   {path?<Button className="primary" onClick={apply} disabled={busy||stale||mode==='layer'&&!target||miss.length===path.points.length}>应用跟踪</Button>:<Button className="primary" icon={Crosshair} disabled={busy||pending} onClick={solve}>开始跟踪</Button>}
 </>}>
 <div className="path-layout">
  <div className="path-left">
   <PathArea c={c} a={a} f={f} start={start}>
    {path&&<svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="path-trail">
      <polyline points={path.points.map(q=>q.x*1000+','+q.y*1000).join(' ')} stroke="#f7d268" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke"/>
      {miss.map(q=><circle key={q.f} cx={q.x*1000} cy={q.y*1000} r="6" fill="#ff675d"/>)}
    </svg>}
    <i className={'track-window'+(now&&now.confidence<.6?' low':'')} style={{left:percent(visible.x-visible.w/2),top:percent(visible.y-visible.h/2),width:percent(visible.w),height:percent(visible.h)}}><b/></i>
   </PathArea>
   <FramePicker c={c} f={f} on={F}/>
   <p className="subtle">{path?'拖动跟踪框或点击更正当前位置。黄色为路径，红色为低置信度采样点。':'在原片上框选有明显轮廓的目标。避开纯色区域，建议在同一个连续镜头内跟踪。'}</p>
  </div>
  <div className="path-controls scroll">
    <strong>{path?'跟踪路径':'参考区域'}</strong>
    {!path?<><Field label="采样密度"><Select label="跟踪采样密度" disabled={pending} value={hz} items={[[6,'6 次 / 秒'],[12,'12 次 / 秒'],[24,'24 次 / 秒'],[60,'尽可能逐帧']]} onChange={v=>H(+v)}/></Field>
     <small>从当前帧向前、向后追踪。按片长自适应，最多约 920 个位置。</small>
     <div className="row tight"><NumberBox label="跟踪宽度" unit="宽 %" value={box.w*100} min={4} max={55} onChange={w=>add(box.x,box.y,w/100,box.h)}/><NumberBox label="跟踪高度" unit="高 %" value={box.h*100} min={4} max={55} onChange={h=>add(box.x,box.y,box.w,h/100)}/></div>
     {pending&&<progress value={t!.progress} max={1}/>}{t&&<div className={t.state==='error'?'warn-note':'subtle'}>{t.detail}</div>}</>:<>
     <span className="subtle">{path.points.length} 个位置 · 当前置信度 {Math.round(now!.confidence*100)}%</span>
     {miss.length?<button className="link amber" onClick={()=>F((miss.find(m=>m.f>f)||miss[0]).f)}>下一处需复核 · 共 {miss.length} 处</button>:<small className="accent">未检出低置信度位置</small>}
     {original!==path&&<button className="link" onClick={()=>D(original)}>撤销手动纠正</button>}
     {stale?<div className="warn-note">工程已更新，请重新分析。</div>:null}
    </>}
    <hr/><Field label="应用方式"><Select label="应用方式" value={mode} items={modes} onChange={modeChange}/></Field>
    {mode==='label'&&<input type="text" placeholder="跟踪标注" aria-label="跟踪文字" value={name} onChange={e=>N(e.target.value)} maxLength={125}/>}
    {mode==='layer'&&(available.length?<Select label="跟随目标的图层" value={target} items={available} onChange={T}/>:<small className="amber">需另有一段未锁定的重叠图层。</small>)}
    {following&&<div className="row tight"><NumberBox label="跟随横移" unit="X %" min={-100} max={100} value={dx} onChange={X}/><NumberBox label="跟随纵移" unit="Y %" min={-100} max={100} value={dy} onChange={Y}/></div>}
    <div className="between"><span>平滑时间</span><NumberBox label="平滑时间" min={0} max={3} step={.04} unit="秒" value={soft} onChange={S}/></div>
    <p className="subtle">{message[mode]}</p>
  </div>
 </div>
 </Modal>
}

export function PolygonDialog({id}:{id:string}){
 const p=useProject(),s=active(p),hit=findClip(s,id),a=hit?.c.adjustment?surface(s.w,s.h):mediaBy(p,hit?.c.asset)
 if(!hit||!a)return <Modal title="绘制蒙版">片段不在当前时间线。</Modal>
 return <PolygonEditor c={hit.c} a={a} key={id}/>
}
function PolygonEditor({c,a}:{c:Clip;a:Asset}){
 const m=c.mask,at=sourceAt(c)
 const [f,F]=useState(at),[pts,U]=useState<PolyPoint[]>(m.shape==='poly'&&m.points?m.points.map(([x,y])=>[clamp(m.x+(x-.5)*m.w,0,1),clamp(m.y+(y-.5)*m.h,0,1)]):[])
 const [flip,I]=useState(m.inverse),[soft,S]=useState((m.feather||0)*100),[closed,C]=useState(m.shape==='poly')
 const [selected,D]=useState(-1),[busy,B]=useState(false)
 const point=(r:DOMRect,e:React.PointerEvent|PointerEvent):PolyPoint=>[clamp((e.clientX-r.left)/r.width,0,1),clamp((e.clientY-r.top)/r.height,0,1)]
 const click=(e:React.PointerEvent<HTMLDivElement>)=>{
    if(e.button!==0)return
    if(pts.length>=48)return toast('每个多边形允许 48 个顶点',true)
    const v=point(e.currentTarget.getBoundingClientRect(),e)
    let at=pts.length
    if(closed&&pts.length>=3){
      let best=10
      for(let i=0;i<pts.length;i++){
        const a=pts[i],b=pts[(i+1)%pts.length],dx=b[0]-a[0],dy=b[1]-a[1]
        const u=clamp(((v[0]-a[0])*dx+(v[1]-a[1])*dy)/(dx*dx+dy*dy||1),0,1)
        const d=Math.hypot(v[0]-a[0]-dx*u,v[1]-a[1]-dy*u)
        if(d<best){best=d;at=i+1}
      }
    }
    const list=pts.slice();list.splice(at,0,v);U(list);D(at)
 }
 const move=(e:React.PointerEvent,i:number)=>{
    e.stopPropagation();if(e.button!==0)return
    const r=e.currentTarget.parentElement!.getBoundingClientRect()
    D(i)
    if(i===0&&!closed&&pts.length>=3)C(true)
    drag(e,m=>U(pts.map((q,j)=>i===j?point(r,m):q)),(_,cancel)=>{if(cancel)U(pts)},'move')
 }
 const remove=(i:number)=>{U(pts.filter((_,j)=>i!==j));D(-1);if(pts.length<=3)C(false)}
 const commit=async()=>{
   if(pts.length<3)return
   B(true)
   const minX=Math.min(...pts.map(([x])=>x)),minY=Math.min(...pts.map(([x,y])=>y)),maxX=Math.max(...pts.map(([x])=>x)),maxY=Math.max(...pts.map(([x,y])=>y))
   const w=Math.max(.01,maxX-minX),h=Math.max(.01,maxY-minY)
   const mask:Mask={shape:'poly',inverse:flip,x:(minX+maxX)/2,y:(minY+maxY)/2,w,h,feather:soft/100,points:pts.map(([x,y])=>[clamp((x-minX)/w,0,1),clamp((y-minY)/h,0,1)]),path:m.path}
   try{if(await edit('绘制多边形蒙版',{op:'set',id:c.id,patch:{mask}})){close();gotoFrame(c.start+f);set({right:'inspector',inspectTab:'main'})}}finally{B(false)}
 }
 const line=pts.map(([x,y])=>x*1000+','+y*1000).join(' ')
 return <Modal title="绘制蒙版" wide="wide tracking-dialog" heading={<small>在裁剪后的素材上编辑 · {a.name}</small>} footer={<Footer ok="应用蒙版" onOK={commit} busy={busy} disabled={pts.length<3} left={<span className="subtle">将保留已有的蒙版运动轨迹。</span>}/>}>
 <div className="path-layout">
  <div className="path-left"><PathArea c={c} a={a} f={f} poly start={click}>
    <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="path-trail">
     {pts.length>=3&&<path d={(flip?'':'M0 0 L1000 0 L1000 1000 L0 1000 Z ')+'M'+line+' Z'} fillRule="evenodd" fill="#040708a5"/>}
     {pts.length>1&&<polyline points={line+(closed?' '+line.split(' ')[0]:'')} stroke="#6de4c2" strokeWidth="2" vectorEffect="non-scaling-stroke" fill="none"/>}
    </svg>
    {pts.map(([x,y],i)=><button key={i} className={'mask-knot'+(i===selected?' active':'')} aria-label={'顶点 '+(i+1)} title="拖动调整，右键删除" style={{left:percent(x),top:percent(y)}} onPointerDown={e=>move(e,i)} onContextMenu={e=>{e.preventDefault();remove(i)}}/>)}
  </PathArea>
  {a.kind==='video'&&<FramePicker c={c} f={f} on={F}/>}
  <p className="subtle">单击添加控制点，拖动调整，右键删除。点回第一个控制点闭合，闭合后点击轮廓附近可加点。</p>
  </div>
  <div className="path-controls scroll">
   <div className="between"><strong>多边形</strong><small>{pts.length} / 48 点</small></div>
   <Button disabled={pts.length<3} onClick={()=>C(!closed)}>{closed?'重新打开轮廓':'闭合轮廓'}</Button>
   <Button icon={Trash} disabled={!pts.length} onClick={()=>remove(selected>=0?selected:pts.length-1)}>删除{selected<0?'末尾':'选中'}顶点</Button>
   <div className="row"><Button className="grow" onClick={()=>{U([[.25,.24],[.75,.24],[.75,.76],[.25,.76]]);C(true);D(-1)}}>矩形起稿</Button><Button className="grow" onClick={()=>{U([]);C(false);D(-1)}}>清空</Button></div>
   <hr/>
   <Switch checked={flip} onChange={I}>反选蒙版</Switch>
   <div className="between"><span>羽化</span><NumberBox min={0} max={100} value={soft} onChange={S} unit="%" label="蒙版羽化"/></div>
   <small>阴影代表遮蔽范围，应用后可在监看窗口检查羽化效果。调整蒙版中心、大小不会改变原片。</small>
  </div>
 </div>
 </Modal>
}
