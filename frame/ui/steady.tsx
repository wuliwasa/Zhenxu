import React,{useState,useEffect,useLayoutEffect,useRef,useMemo} from 'react'
import {Play,Pause,ArrowLeft,ArrowRight,ScanSearch,RotateCcw,Trash2,Square,SkipBack,Split} from 'lucide-react'
import {type Clip,active,findClip,mediaBy,end,frameAt,clamp,tc} from '../core/model'
import {type Steady,type Smoothing,type CameraTrack,steadyModes,steadyDefault,motionMap,covers,frameIndex} from '../core/steady'
import {useProject,use,state,set,setDraft,call,run,fail,close,getS,clipName,running} from './store'
import {clock,useFrame,useSpeed} from './clock'
import {Button,Icon,Modal,Footer,Tabs,NumberBox,Switch,drag,useResize} from './common'
import {mirrorOutput} from './compositor'
import {SourceFrame} from './frame-view'
import './steady.css'

function Graph({c,fps,at,seek}:{c:Clip;fps:number;at:number;seek:(f:number)=>void}){
 const box=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null)
 const {w,h}=useResize(box)
 useLayoutEffect(()=>{
    const z=c.steady,cv=canvas.current
    if(!cv||!w||!h)return
    const r=devicePixelRatio
    cv.width=w*r;cv.height=h*r
    const g=cv.getContext('2d')!
    g.scale(r,r)
    g.strokeStyle='#283136';g.beginPath()
    for(let x=0;x<w;x+=w/12){g.moveTo(x,0);g.lineTo(x,h)}
    for(let y=1;y<4;y++){g.moveTo(0,h*y/4);g.lineTo(w,h*y/4)}
    g.stroke()
    if(!z)return
    const {maps,breaks,weaks}=motionMap(z)
    const lo=frameIndex(c,0,fps),hi=frameIndex(c,c.len-1,fps),d=Math.max(.001,hi-lo)
    const x=(i:number)=>(i-lo)*w/d
    let peak=.005
    for(let i=Math.round(lo);i<=Math.round(hi);i++)peak=Math.max(peak,Math.abs(maps[i][2]),Math.abs(maps[i][5]))
    g.fillStyle='#ed977947'
    for(const i of weaks)g.fillRect(x(i-.5),0,Math.max(1,w/d),h)
    g.lineWidth=1.32;g.lineJoin='round'
    for(const axis of [2,5]){
      g.strokeStyle=axis===2?'#68e1c3':'#97abff'
      g.beginPath()
      for(let i=Math.floor(lo);i<=Math.ceil(hi);i++){
        const y=h*(.5-maps[i][axis]*.435/peak)
        if(i===Math.floor(lo)||z.path.rows[i][5])g.moveTo(x(i),y)
        else g.lineTo(x(i),y)
      }
      g.stroke()
    }
    g.fillStyle='#fdce78'
    for(const i of breaks)g.fillRect(x(i)-.5,0,1,h)
 },[c,fps,w,h])
 const down=(e:React.PointerEvent<HTMLDivElement>)=>{
   const bounds=e.currentTarget.getBoundingClientRect()
   const sample=(q:{clientX:number})=>seek(Math.round((q.clientX-bounds.left)/bounds.width*(c.len-1)))
   sample(e);drag(e,sample)
 }
 return <div className="st-graph" onPointerDown={down} ref={box} title="拖动定位 · 方向键逐帧检查">
   <canvas ref={canvas}/><i style={{left:100*at/(c.len-1)+'%'}}/>{!c.steady&&<span>分析完成后显示每帧的平移补偿</span>}
 </div>
}

function Meter({title,value,min,max,step=1,unit,onChange,disabled}:{title:string;value:number;min:number;max:number;step?:number;unit:string;onChange:(v:number)=>void;disabled?:boolean}){
 return <div className={'st-control'+(disabled?' inactive':'')}><span>{title}</span>
  <input aria-label={title+'滑杆'} type="range" min={min} max={max} value={value} step={step} onChange={e=>onChange(e.currentTarget.valueAsNumber)} disabled={disabled}/>
  <NumberBox label={title} value={value} min={min} max={max} step={step} unit={unit} disabled={disabled} onChange={onChange}/>
 </div>
}

export function SteadyEditor({id}:{id:string}){
 const live=useProject(),[p]=useState(live),s=active(p)
 const c=findClip(s,id)!.c,a=mediaBy(p,c.asset)!
 const stale=live.id!==p.id||live.revision!==p.revision||live.active!==p.active
 const [cursor]=useState(()=>({at:clock.frame,repeat:clock.repeat}))
 const f=clamp(useFrame()-c.start,0,c.len-1),playing=!!useSpeed()
 const [params,P]=useState<Smoothing>(()=>c.steady?{mode:c.steady.mode,amount:c.steady.amount,radius:c.steady.radius,zoom:c.steady.zoom,off:c.steady.off}:{...steadyDefault})
 const [path,R]=useState(c.steady?.path),[bg,B]=useState(!!c.steady?.path.background)
 const [job,J]=useState(''),[working,W]=useState(false)
 const t=use('tasks').find(t=>t.id===job),pending=!!job&&(!t||running(t))
 const dst=useRef<HTMLCanvasElement>(null),workingId=useRef('')
 const z:Steady|undefined=useMemo(()=>path?{...params,path}:undefined,[params,path])
 const draft=useMemo(()=>({...c,steady:z}),[c,z])
 const points=z&&motionMap(z)
 const need=!!z&&(!covers(z,c,s.fps)||!!z.path.background!==bg)
 const seek=(v:number)=>clock.seek(c.start+clamp(v,0,c.len-1))
 const pos=z?Math.round(frameIndex(draft,f,s.fps)):0
 const update=(v:Partial<Smoothing>)=>P(w=>({...w,...v,off:v.off??false}))
 const analyze=async()=>{
    if(stale||pending||working)return
    W(true);clock.stop()
    try{J(await call<string>('steady',{id,revision:p.revision,sequence:s.id,bg}))}catch(e){fail(e)}finally{W(false)}
 }
 const submit=async(clear=false)=>{
   if(stale||working||pending||!clear&&(!z||need))return
   clock.stop();W(true)
   try{
     await call('edit',{id:p.id,revision:p.revision,label:clear?'移除防抖':'画面防抖',ops:[{op:'set',id,patch:{steady:clear?undefined:z}}]})
     cursor.at=c.start+f;set({focus:[id],modal:undefined})
   }catch(e){W(false);fail(e)}
 }
 useLayoutEffect(()=>{
   clock.setSequence({...s,in:c.start,out:end(c)});clock.repeat=true
   seek(f)
   const release=mirrorOutput(src=>{
      const cv=dst.current
      if(!cv)return
      const r=Math.min(1,1040/src.width,660/src.height)
      const w=Math.round(src.width*r),h=Math.round(src.height*r)
      if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h}
      cv.getContext('2d')!.drawImage(src,0,0,w,h)
   })
   return ()=>{
      release();clock.stop();clock.repeat=cursor.repeat;setDraft()
      if(workingId.current)void run('task',{id:workingId.current,action:'cancel'})
      if(state.snap){clock.setSequence(getS());clock.seek(cursor.at)}
   }
 },[])
 useLayoutEffect(()=>{workingId.current=pending?job:''},[job,pending])
 useLayoutEffect(()=>{if(stale)clock.stop();setDraft(stale?undefined:draft)},[draft,stale])
 useEffect(()=>{
   if(t?.state!=='done'||!t.result?.key||stale)return
   let ok=true
   W(true)
   call<CameraTrack>('steady-path',{id,bg,key:t.result.key}).then(x=>{
     if(ok){R(x);P(v=>({...v,off:false}))}
   }).catch(e=>{if(ok)fail(e)}).finally(()=>{if(ok){W(false);J('')}})
   return ()=>{ok=false}
 },[job,t?.state,stale])
 useEffect(()=>{
   const press=(e:KeyboardEvent)=>{
      if(e.isComposing||e.defaultPrevented||(e.target as HTMLElement)?.closest('input,textarea,select'))return
      if(e.key==='ArrowLeft'||e.key==='ArrowRight')seek(f+(e.shiftKey?10:1)*(e.key==='ArrowLeft'?-1:1))
      else if(e.key===' '&&!stale)clock.toggle()
      else if(e.key==='Home'||e.key==='End')seek(e.key==='Home'?0:c.len-1)
      else if(e.ctrlKey&&e.key==='Enter')void submit()
      else return
      e.preventDefault();e.stopPropagation()
   }
   window.addEventListener('keydown',press,true)
   return ()=>window.removeEventListener('keydown',press,true)
 })
 const blocked=!!(stale||pending||working||a.offline||a.changed)
 const jump=(points:number[])=>{
   if(!z)return
   const fs=points.map(i=>Math.round((i/z.path.rate+z.path.first-c.offset)*s.fps/c.speed)).filter(i=>i>=0&&i<c.len)
   if(fs.length)seek(fs.find(i=>i>f)??fs[0])
 }
 const msg=stale?'工程已变化，请重新打开防抖工具':a.offline||a.changed?'请先重连原片':need?'分析范围或取样区域发生变化，需要重新分析':t?.state==='error'?t.detail:params.off?'已暂时停用，运动数据会保存在片段内':points?.reduced?'部分画面触及放大上限，已自动减弱补偿。可适当提高上限。':'空格循环播放 · 左右键逐帧 · 切镜处独立平滑'
 return <Modal wide="st-modal" title="画面防抖" heading={<span className="st-name ellipsis">{clipName(c)}</span>} footer={<Footer onOK={()=>submit()} disabled={blocked||!z||need} busy={working} ok="应用防抖" left={<>{c.steady&&<Button icon={Trash2} className="smol" disabled={working||pending||stale} onClick={()=>submit(true)}>移除防抖</Button>}<small className={'ellipsis '+(stale||need||t?.state==='error'?'st-warn':'')} title={msg}>{msg}</small></>}/>}>
 <div className="st-scenes">
    <div><SourceFrame a={a} time={frameAt(c,c.start+f,s.fps)}/><span>原片</span></div>
    <div><canvas ref={dst}/><span>{!z||z.off?'当前合成':'防抖后 · 合成'}</span>{z&&!z.off&&<time>实际强度 {((points?.response[pos]||0)*100).toFixed(0)}%</time>}</div>
 </div>
 <div className="st-bar row">
    <Icon title="片段开头" icon={SkipBack} onClick={()=>seek(0)}/>
    <Icon title="上一帧" icon={ArrowLeft} onClick={()=>seek(f-1)}/>
    <Icon title="循环预览  空格" icon={playing?Pause:Play} onClick={()=>clock.toggle()} disabled={stale}/>
    <Icon title="下一帧" icon={ArrowRight} onClick={()=>seek(f+1)}/>
    <time>{tc(c.start+f,s.fps)}</time><NumberBox label="片段定位" value={f} min={0} max={c.len-1} unit="帧" onChange={seek}/>
    <span className="grow"/><span className="st-x">水平补偿</span><span className="st-y">垂直补偿</span>
    <button className="link" disabled={!points?.breaks.length} onClick={()=>jump(points!.breaks)} title="跳到下一个切镜"><Split size={14}/>切镜 {points?.breaks.length??'–'}</button>
    <button className="link" disabled={!points?.weaks.length} onClick={()=>jump(points!.weaks)} title="查看下一个低置信点">低置信点 {points?.weaks.length??'–'}</button>
 </div>
 <Graph c={draft} fps={s.fps} at={f} seek={seek}/>
 <div className="st-settings">
   <div>
    <div className="between"><strong>运动分析</strong><Switch checked={bg} disabled={blocked} onChange={B} title="主体在中央活动时，优先使用外围特征">忽略中央主体</Switch></div>
    {pending?<div className="row"><progress max={1} value={t?.progress||0}/><Button icon={Square} onClick={()=>run('task',{id:job,action:'cancel'})}>停止</Button></div>:<Button icon={ScanSearch} className={!z||need?'primary':''} disabled={blocked} onClick={analyze}>{z?'重新分析运动':'分析镜头运动'}</Button>}
    <small className="ellipsis">{pending?t?.detail||'准备分析…':path?path.rows.length+' 个采样点 · 最高放大 '+((points!.peak-1)*100).toFixed(1)+'%':'本机分析，按镜头限制边缘裁切'}</small>
   </div>
   <div>
    <div className="between"><strong>平滑方式</strong><Switch disabled={!z} checked={!params.off&&!!z} onChange={v=>update({off:!v})}>启用防抖</Switch></div>
    <Tabs small items={Object.entries(steadyModes) as [Smoothing['mode'],string][]} value={params.mode} onChange={mode=>update({mode})}/>
    <small>{{natural:'保留摇移、推进和转动的主要方向',fixed:'抑制整段运动，适合静态构图',xy:'只补偿水平和垂直位移'}[params.mode]}</small>
   </div>
   <div>
    <Meter title="防抖强度" value={params.amount*100} min={0} max={100} onChange={n=>update({amount:n/100})} unit="%"/>
    <Meter title="平滑时间" value={params.radius} min={.05} max={3} step={.01} disabled={params.mode==='fixed'} onChange={radius=>update({radius})} unit="秒"/>
    <Meter title="放大上限" value={(params.zoom-1)*100} min={0} max={100} onChange={n=>update({zoom:1+n/100})} unit="%"/>
    <Icon title="恢复默认参数" icon={RotateCcw} size={14} onClick={()=>P({...steadyDefault})}/>
   </div>
 </div>
 </Modal>
}
