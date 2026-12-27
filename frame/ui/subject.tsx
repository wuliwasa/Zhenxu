import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Play,Pause,Square,X,ArrowLeft,ArrowRight,BoxSelect,Brush,Check,ChevronLeft,ChevronRight,CircleMinus,CirclePlus,Copy,Diamond,DiamondMinus,DiamondPlus,Eraser,Eye,EyeOff,Hand,LoaderCircle,Maximize,RefreshCw,RotateCcw,ScanLine,Trash2,Undo2,Redo2,ZoomIn,ZoomOut,Target,TriangleAlert,type LucideIcon} from 'lucide-react'
import {active,clamp,tc,findClip,mediaBy,sizeLabel,type Clip,type Asset} from '../core/model'
import {defaultPortrait,portraitPlan,type PortraitOptions,type Portrait} from '../core/portrait'
import {type Seed,type Brush as Stroke,type PickResult,type Subject,type Relay,relayModes,validSubject,weakLabels,hasSeed,seedFrames,seedTime,frameSeed,changeSeed,subjectSize,blankSeed,anchorFrame,clipPosition,fineLine,selectionBytes,plainTreatment,treatmentNames,type Treatment,type Operation,type TrackingTrial,trialSection} from '../core/subject'
import {type Point,type Region} from '../core/review'
import {useProject,call,run,popup,toast,close} from './store'
import {Button,Icon,NumberBox,Select,Tabs,Switch,Modal,drag} from './common'
import {clock} from './clock'
import './subject.css'
type Item={url:string;stored?:string;effect?:string;key:string;w:number;h:number;f:number;quality:number}
type Tool='positive'|'negative'|'box'|'add'|'erase'|'hand'
type View='overlay'|'cut'|'gray'|'original'
type Session={o:PortraitOptions;mode:Relay;keys:Seed[];treatment:Treatment;recover?:1|2}
type Step={state:Session;f:number}
type ToolEntry=[Tool,string,LucideIcon,string]
const tools:ToolEntry[]=[
 ['positive','保留点',CirclePlus,'单击目标内部，可用多个点'],
 ['negative','排除点',CircleMinus,'单击不要的部分，也可按右键'],
 ['box','选框',BoxSelect,'拖出包住目标的范围'],
 ['add','保留笔',Brush,'涂出要保留的部分'],
 ['erase','擦除笔',Eraser,'涂掉多出来的部分'],
 ['hand','平移',Hand,'按住拖动平移，滚轮缩放']
]
const percent=(x:number)=>x*100+'%'
const labelError=(e:unknown)=>String((e as Error).message||e).replace(/^.*?Error: /,'')
const step=(v:number)=>Math.round(v*100000)/100000
const normal=(v:number)=>step(clamp(v,0,1))
type Props={id:string;at?:number}
export function SubjectDialog({id,at}:Props){
 const p=useProject(),s=active(p),hit=findClip(s,id)
 const a=mediaBy(p,hit?.c.asset)
 try{
   if(!hit||!a||hit.c.type!=='video'||hit.track.locked||hit.c.locked)throw Error('先选择一段未锁定的视频或图片')
   const {source,options}=portraitPlan(p,hit.c,s.fps,defaultPortrait)
   return <Editor key={id+'-'+a.id} a={a} c={hit.c} source={source} plan={options} initialAt={at}/>
 }catch(e){return <Modal title="物体抠像">{labelError(e)}</Modal>}
}
function Editor({c,a,source,plan,initialAt}:{c:Clip;a:Asset;source:Asset;plan:Portrait;initialAt?:number}){
 const p=useProject(),s=active(p),old=a.portrait?.subject?a.portrait:undefined
 const [revision]=useState(p.revision)
 const stale=revision!==p.revision,still=plan.count===1
 const [f,F]=useState(()=>anchorFrame(plan,c,s.fps,clamp((initialAt??clock.frame)-c.start,0,c.len-1)))
 const [state,S]=useState<Session>(()=>{
   const o=old?{quality:old.quality,feather:old.feather,margin:old.margin,smooth:old.smooth,invert:old.invert}:{...defaultPortrait,feather:.65,smooth:.55}
   const keys=old?.subject?seedFrames(old.subject,plan).map(({f,...k})=>({...k,time:seedTime(plan,f)})):[]
   return {o,keys,mode:old?.subject?.mode||'adaptive',recover:old?.subject?.recover,treatment:old?.subject?.treatment||plainTreatment}
 })
 const {o,mode,keys,treatment}=state
 const effect=treatment.op!=='isolate',repair=treatment.op==='repair'
 const subject:Subject={mode,anchors:keys,...(state.recover&&mode!=='flow'?{recover:state.recover}:{}),...(effect?{treatment}:{})}
 const [undo,U]=useState<Step[]>([]),[redo,R]=useState<Step[]>([])
 const [plate,D]=useState<Item>(),[loading,L]=useState(true),[working,G]=useState(false),[applying,H]=useState(false)
 const [error,E]=useState(''),[preview,Q]=useState<(PickResult&{key:string})>()
 const [trial,W]=useState<TrackingTrial>(),[starting,J]=useState(false),[playing,Y]=useState(false)
 const request=useRef(0)
 const [trialNote,N]=useState({fraction:0,label:''})
 const [tool,T]=useState<Tool>('positive'),[view,V]=useState<View>('overlay'),[hidden,I]=useState(false)
 const [pen,P]=useState(22),[sketch,K]=useState<Stroke>(),[box,B]=useState<Region>(),[cursor,C]=useState<Point>()
 const [frameSize,Z]=useState({w:0,h:0}),[scale,M]=useState(1),[pan,A]=useState<Point>([0,0])
 const [amt,O]=useState(.58),[discard,ask]=useState(false)
 const viewport=useRef<HTMLDivElement>(null),picture=useRef<HTMLDivElement>(null),sequence=useRef(0)
 const gesture=useRef<{cancel:boolean}|undefined>(undefined),[press,hold]=useState(false)
 const current=keys.find(k=>frameSeed(plan,k.time)===f)
 const time=seedTime(plan,f),seed=current||blankSeed(time)
 const enabled=hasSeed(seed)
 const cfg={project:p.id,revision,clip:c.id,opts:o,f,treatment}
 const sample=trial?.frames[f-trial.first]
 const here=!sample&&plate?.f===f&&plate.quality===o.quality?plate:undefined
 const at=c.start+clipPosition(plan,c,s.fps,f)
 const valid=validSubject(subject)&&!(repair&&o.invert)
 const {w,h}=subjectSize(source,o.quality)
 const estimate=sizeLabel(selectionBytes(source,{...plan,...o,subject}))
 const ready=preview&&preview.key===here?.key&&enabled?preview:undefined
 const mask=sample?.stored||ready?.url||(!enabled?here?.stored:undefined)
 const graded=effect?(sample?.effect||ready?.result||(!enabled?here?.effect:undefined)):undefined
 const ratio=Math.max(.0001,Math.min(frameSize.w/source.w,frameSize.h/source.h))
 const width=ratio*source.w*scale,height=ratio*source.h*scale
 const tip=tools.find(x=>x[0]===tool)![3]
 const lineTool=tool==='add'||tool==='erase'
 const radius=pen/1000
 const selection=box||seed.box
 const surface=press?'original':view
 const display=sample?.url||plate?.url
 const prior=keys.filter(k=>frameSeed(plan,k.time)<f).at(-1),next=keys.find(k=>frameSeed(plan,k.time)>f)
 const jump=(v:number)=>{Y(false);F(clamp(Math.round(v),0,plan.count-1));B(undefined);K(undefined);C(undefined)}
 function clearTrial(){
   request.current++;Y(false);J(false);W(undefined)
   if(starting)void call('subject-trial-stop').catch(()=>{})
 }
 async function simulate(){
   if(starting){clearTrial();return}
   if(!valid||applying||stale)return
   if(trial&&sample){Y(!playing);return}
   const n=++request.current
   const options={...o,subject}
   J(true);Y(false);W(undefined);E('');N({fraction:0,label:'准备试跟踪'})
   try{
     const result=await call<TrackingTrial>('subject-trial',{project:p.id,revision,clip:c.id,f,options})
     if(n!==request.current||!result)return
     W(result);F(result.first);Y(true)
   }catch(e){if(n===request.current)toast(labelError(e),true)}
   finally{if(n===request.current)J(false)}
 }
 useEffect(()=>{
   if(!playing||!trial)return
   if(stale){clearTrial();return}
   const a=trial.first,b=trial.count
   const rate=Math.min(60,plan.fps)
   const origin=performance.now()-1000*(f-a)/rate
   let id=0,last=f
   const tick=(time:number)=>{
     const value=a+Math.max(0,Math.floor((time-origin)*rate/1000))%b
     if(value!==last){last=value;F(value)}
     id=requestAnimationFrame(tick)
   }
   id=requestAnimationFrame(tick)
   return ()=>cancelAnimationFrame(id)
 },[playing,trial,stale])
 useEffect(()=>{
   if(!starting)return
   let ignore=false
   const id=setInterval(()=>void call<typeof trialNote>('subject-trial-progress').then(x=>{if(!ignore&&x)N(x)}).catch(()=>{}),220)
   return ()=>{ignore=true;clearInterval(id)}
 },[starting])
 const update=(patch:Partial<Session>)=>{
   if(applying||stale)return
   clearTrial()
   U(prev=>[...prev.slice(-79),{state,f}]);R([]);S({...state,...patch});E('');ask(false)
 }
 const editSeed=(k?:Seed)=>{
   if(k&&!hasSeed(k))k=undefined
   if(k&&(k.points.length>80||k.strokes.length>150)){toast('每帧最多 80 个参考点和 150 条笔画',true);return}
   if(k?.automatic){k={...k};delete k.automatic;delete k.activeRange}
   const list=changeSeed(keys,plan,f,k)
   if(list.length>240){toast('每段最多 240 个参考帧，请先分割片段',true);return}
   update({keys:list})
 }
 function travel(forward=false){
   const list=forward?redo:undo,change=list.at(-1)
   if(!change||stale||applying)return
   clearTrial()
   const now={state,f}
   if(forward){U([...undo,now]);R(redo.slice(0,-1))}
   else{R([...redo,now]);U(undo.slice(0,-1))}
   S(change.state);jump(change.f);E('');ask(false)
 }
 useLayoutEffect(()=>{
    const node=viewport.current
    if(!node)return
    const observer=new ResizeObserver(([r])=>Z({w:r.contentRect.width,h:r.contentRect.height}))
    observer.observe(node)
    return ()=>observer.disconnect()
 },[])
 useEffect(()=>()=>{request.current++;void call('subject-stop').catch(()=>{})},[])
 useEffect(()=>{
   if(stale||sample){L(false);Q(undefined);return}
   let ignore=false
   L(true);E('');Q(undefined)
   const timer=setTimeout(()=>{
      void call<Item>('subject-plate',cfg).then(x=>{if(!ignore&&x)D({...x,f,quality:o.quality})}).catch(e=>{if(!ignore)E(labelError(e))}).finally(()=>{if(!ignore)L(false)})
   },45)
   return ()=>{ignore=true;clearTimeout(timer)}
 },[f,o.quality,stale,!!sample])
 useEffect(()=>{
   const token=++sequence.current
   if(!here||stale||applying){G(false);return}
   const warm=!enabled
   if(!warm){G(true);E('')}else G(false)
   const timer=setTimeout(async()=>{
     try{
       const data=await call<PickResult>('subject-pick',{...cfg,key:here.key,seed,warm})
       if(data&&!warm&&token===sequence.current)Q({...data,key:here.key})
     }catch(e){if(!warm&&token===sequence.current){E(labelError(e));Q(undefined)}}
     finally{if(token===sequence.current)G(false)}
   },warm?175:18)
   return ()=>{++sequence.current;clearTimeout(timer)}
 },[here?.key,stale,applying,current,o,treatment])
 function constrain(x:number,y:number,z=scale):Point{
   const dx=Math.max(0,(source.w*ratio*z-frameSize.w)/2),dy=Math.max(0,(source.h*ratio*z-frameSize.h)/2)
   return [clamp(x,-dx,dx),clamp(y,-dy,dy)]
 }
 function zoom(z:number,x=0,y=0){
    const v=clamp(z,1,12)
    A(constrain(x+(pan[0]-x)*v/scale,y+(pan[1]-y)*v/scale,v));M(v)
 }
 const ratioLabel=scale===1?'适应':Math.round(scale*100)+'%'
 const range=(a:Point,b:Point):Region=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1])]
 const start=(ev:React.PointerEvent)=>{
   if(!picture.current||!here&&!sample||stale||applying||gesture.current||starting)return
   Y(false)
   const r=picture.current.getBoundingClientRect()
   const pos=(e:React.PointerEvent|PointerEvent):Point=>[normal((e.clientX-r.left)/r.width),normal((e.clientY-r.top)/r.height)]
   const a=pos(ev),mode=ev.button===1?'hand':ev.button===2||ev.altKey?lineTool?tool==='add'?'erase':'add':'negative':tool
   if(mode==='positive'||mode==='negative'){
     if(mode==='negative'&&!enabled){toast('先加保留点或框出目标，再排除背景');return}
     editSeed({...seed,choice:undefined,empty:false,points:[...seed.points,[a[0],a[1],mode==='positive'?1:0]]});return
   }
   const token:{cancel:boolean}=gesture.current={cancel:false}
   let local:Stroke={keep:mode==='add',line:[a],radius}
   if(mode==='box')B([a[0],a[1],0,0])
   if(mode==='erase'&&!enabled){toast('先用保留点、选框或保留笔标出目标');gesture.current=undefined;return}
   if(mode==='add'||mode==='erase')K(local)
   drag(ev,m=>{
     if(token.cancel)return
     const b=pos(m)
     if(mode==='hand'){A(constrain(pan[0]+m.clientX-ev.clientX,pan[1]+m.clientY-ev.clientY));return}
     if(mode==='box'){B(range(a,b));return}
     local={...local,line:fineLine(local.line,b,radius)};K(local);C(b)
   },(m,cancel)=>{
     gesture.current=undefined;B(undefined);K(undefined)
     if(token.cancel||cancel||mode==='hand'){if(mode==='hand'&&(token.cancel||cancel))A(pan);return}
     const b=pos(m)
     if(mode==='box'){
       const rect=range(a,b)
       if(rect[2]*r.width<5||rect[3]*r.height<5||Math.min(rect[2],rect[3])<.001){toast('在目标周围拖出完整的矩形');return}
       editSeed({...seed,box:rect,choice:undefined,empty:false})
     }else editSeed({...seed,empty:false,strokes:[...seed.strokes,{...local,line:fineLine(local.line,b,radius)}]})
   },mode==='hand'?'grabbing':'crosshair')
 }
 const pass=async(reset=false)=>{
   if(stale||applying)return
   if(!reset&&!valid){toast('请至少选中一个目标。参考帧需要保留点、选框或保留笔。',true);return}
   H(true)
   const options:PortraitOptions=reset?defaultPortrait:{...o,subject}
   try{
     const id=await run<string>('portrait',{project:p.id,revision,clip:c.id,options,reset})
     if(id)popup('tasks',{id});else H(false)
   }catch(e){E(labelError(e));H(false)}
 }
 function quit(){
   if(starting){clearTrial();return}
   if(playing){Y(false);return}
   if(gesture.current){gesture.current.cancel=true;B(undefined);K(undefined);return}
   if(undo.length&&!discard&&!stale&&!applying){ask(true);return}
   if(!applying)close()
 }
 useEffect(()=>{
   const onKey=(e:KeyboardEvent)=>{
     if(e.isComposing||e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||e.target instanceof HTMLTextAreaElement)return
     const k=e.key.toLowerCase()
     if(e.ctrlKey&&k==='z')travel(e.shiftKey)
     else if(e.ctrlKey&&k==='y')travel(true)
     else if(k===' '&&trial&&sample&&!(e.target instanceof HTMLButtonElement))Y(!playing)
     else if(k==='arrowleft')jump(f-1)
     else if(k==='arrowright')jump(f+1)
     else if(k==='['&&lineTool)P(Math.max(1,pen-3))
     else if(k===']'&&lineTool)P(Math.min(200,pen+3))
     else if(k==='escape'&&gesture.current)quit()
     else return
     e.preventDefault();e.stopPropagation()
   }
   window.addEventListener('keydown',onKey,true)
   return ()=>window.removeEventListener('keydown',onKey,true)
 })

 const frameButtons=keys.map((k,i)=>({key:k,index:i,f:frameSeed(plan,k.time)}))
 const timelinePct=(frame:number)=>percent(frame/Math.max(1,plan.count-1))
 const resetMask=()=>editSeed(undefined)
 const tune=(next:Partial<PortraitOptions>)=>update({o:{...o,...next}})
 const revise=(patch:Partial<Treatment>)=>{
    const t={...treatment,...patch}
    if(t.op==='color'&&!patch.power&&patch.op)t.power=100
    if(t.op==='mute'&&!patch.power&&patch.op)t.power=100
    update({treatment:t,...(t.op==='repair'&&o.invert?{o:{...o,invert:false}}:{})})
    V('cut')
 }
 const action=effect?(old?'更新效果副本':still?'生成效果图':'跟踪并应用'):old?'更新透明副本':still?'生成透明图':'跟踪并抠像'
 const notify=stale?'工程已经改变，请重新选择片段':error
 const rangeInfo=!still&&valid?trialSection({...plan,...o,subject},f):undefined
 const weak=trial?trial.weak.map(x=>({...x,at:x.f})):(old?.weak||[]).map(x=>({...x,at:frameSeed(plan,old!.first+x.f/old!.fps)})).filter(x=>x.at>=0&&x.at<plan.count)
 return <Modal title="物体抠像" wide="sb-dlg" onCancel={quit} heading={<small className="ellipsis">{source.name}　·　{source.w} × {source.h}　·　原片坐标</small>} footer={discard?<><span>还有未应用的选区和调整。</span><span className="grow"/><Button onClick={()=>ask(false)}>继续编辑</Button><Button onClick={close}>放弃修改</Button></>:<>
   {a.portrait&&<Button icon={RotateCcw} onClick={()=>pass(true)} disabled={applying||stale}>恢复原片</Button>}
   <small className="ellipsis" aria-live="polite" title={notify}>{notify?<span className="red">{notify}</span>:'保留原片 · '+(effect?'效果':'透明')+'副本与临时空间约 '+estimate+' · 在本机处理'}</small>
   <span className="grow"/><Button onClick={quit} disabled={applying}>取消</Button><Button icon={applying?LoaderCircle:ScanLine} className="primary" onClick={()=>pass()} disabled={!valid||applying||stale||working||!!error||loading||starting}>{applying?'提交中':action}</Button>
 </>}>
 <div className="sb-layout">
  <section className="sb-left">
   <div className="sb-head row">
    <Tabs<View> small value={view} onChange={V} items={[[ 'overlay','选区' ],[ 'cut',effect?'效果':'透明' ],[ 'gray','黑白' ],[ 'original','原片' ]]}/>
    <Icon title={hidden?'显示标注':'隐藏标注'} icon={hidden?EyeOff:Eye} onClick={()=>I(!hidden)}/>
    <span className="grow"/>
    <Icon icon={Undo2} title="撤销选区调整" disabled={!undo.length} onClick={()=>travel()}/>
    <Icon icon={Redo2} title="重做选区调整" disabled={!redo.length} onClick={()=>travel(true)}/>
    <i/>
    <Icon icon={ZoomOut} title="缩小原片" onClick={()=>zoom(scale/1.45)} disabled={scale<=1}/>
    <button className="sb-ratio" title="适应窗口" onClick={()=>zoom(1)}>{ratioLabel}</button>
    <Icon icon={ZoomIn} title="放大原片" onClick={()=>zoom(scale*1.45)} disabled={scale>=12}/>
   </div>
   <div className="sb-field">
    <div className="sb-tools">
      {tools.map(([id,name,Icon,help])=><button key={id} type="button" title={help} aria-pressed={tool===id} className={tool===id?'active':''} onClick={()=>T(id)}>
        <Icon size={18}/>{name}
      </button>)}
    </div>
    <div ref={viewport} className="sb-viewport" onWheel={e=>{
      const r=e.currentTarget.getBoundingClientRect()
      zoom(scale*(e.deltaY>0?1/1.16:1.16),e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2)
    }}>
      <div ref={picture} className={'sb-photo '+surface+(tool==='hand'?' hand':'')} style={{width,height,transform:`translate(${pan[0]}px,${pan[1]}px)`}} onPointerDown={start} onContextMenu={e=>e.preventDefault()} onPointerMove={e=>{
         if(!lineTool||sketch)return
         const r=e.currentTarget.getBoundingClientRect()
         C([normal((e.clientX-r.left)/r.width),normal((e.clientY-r.top)/r.height)])
      }} onPointerLeave={()=>C(undefined)}>
      {display&&<img alt="物体原片" src={surface==='gray'&&mask?mask:surface==='cut'&&graded?graded:display} className={'sb-raw'+(surface==='cut'&&mask&&!effect?' suppressed':'')} draggable={false}/>}
      {mask&&surface==='overlay'&&<i className="sb-selected" style={{maskImage:`url("${mask}")`,opacity:amt}}/>}
      {mask&&!effect&&surface==='cut'&&<img className="sb-silhouette" alt="抠像透明预览" src={display} style={{maskImage:`url("${mask}")`}} draggable={false}/>}
      {!playing&&!hidden&&!press&&selection&&<div className="sb-bound" style={{left:percent(selection[0]),top:percent(selection[1]),width:percent(selection[2]),height:percent(selection[3])}}/>}
      {!playing&&!hidden&&!press&&!seed.empty&&seed.points.map(([x,y,fg],i)=><button key={i} className={'sb-spot '+(fg?'include':'exclude')} title={'删除'+(fg?'保留':'排除')+'点 '+(i+1)} aria-label={'删除参考点 '+(i+1)} style={{left:percent(x),top:percent(y)}} onPointerDown={e=>e.stopPropagation()} onClick={()=>editSeed({...seed,choice:undefined,points:seed.points.filter((_,n)=>i!==n)})}>{fg?'+':'−'}</button>)}
      {sketch&&<svg className="sb-path" viewBox={'0 0 '+source.w+' '+source.h}>
        <polyline points={[sketch.line[0],...sketch.line].map(([x,y])=>x*source.w+','+y*source.h).join(' ')} fill="none" strokeWidth={Math.min(source.w,source.h)*sketch.radius*2} opacity=".78" stroke={sketch.keep?'#60f0d0':'#ff727e'} strokeLinejoin="round" strokeLinecap="round"/>
      </svg>}
      {lineTool&&cursor&&<i className="sb-cursor" style={{left:percent(cursor[0]),top:percent(cursor[1]),width:2*radius*Math.min(width,height),height:2*radius*Math.min(width,height)}}/>}
      </div>
      {starting&&<div className="sb-wait sb-trial" aria-live="polite"><LoaderCircle size={15} className="spin"/>{trialNote.label} · {Math.round(trialNote.fraction*100)}%</div>}
      {!starting&&(working||loading)&&<div className="sb-wait"><LoaderCircle size={15} className="spin"/>{loading?'读取原片':'更新选区'}</div>}
      {!starting&&!working&&!loading&&mask&&<div className={'sb-caption'+(sample?' loop':'')}>{sample&&trial?'试跟踪　'+trial.first+' – '+(trial.first+trial.count-1)+'　·　'+(weak.find(k=>k.at<=f&&k.end>f)?'请复查此帧':playing?'循环中':'暂停'):ready?current?.empty?'目标不可见':(repair&&surface==='cut'?'仅看单帧修补':('参考帧　'+(ready.coverage*100).toFixed(1)+'%')):'上次跟踪结果'}</div>}
    </div>
   </div>
   <div className="sb-tip row">
      {lineTool?<><span>画笔</span><input type="range" min="1" max="200" step="1" value={pen} aria-label="抠像画笔半径" onChange={e=>P(+e.currentTarget.value)}/><span className="mono">{Math.round(pen/1000*Math.min(source.w,source.h)*10)/10} px</span></>:<small className="ellipsis">{tip}</small>}
      <span className="grow"/>
      {view==='overlay'&&<><span>选区浓度</span><input type="range" aria-label="选区浓度" min=".05" max=".96" step=".01" value={amt} onChange={e=>O(+e.currentTarget.value)}/></>}
      <button className="link" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);hold(true)}} onPointerUp={()=>hold(false)} onLostPointerCapture={()=>hold(false)}>按住看原片</button>
   </div>
   {!still&&<>
     <div className="sb-scrub">
       <input type="range" min={0} max={plan.count-1} step={1} value={f} onChange={e=>jump(+e.currentTarget.value)} aria-label="抠像帧"/>
       <div>{weak.map((k,i)=><i key={i} style={{left:timelinePct(k.at),width:timelinePct(Math.min(plan.count-1-k.at,k.end-k.f))}}/>)}
         {frameButtons.map(x=><button key={x.f} aria-label={'跳至参考帧 '+x.f} title={'参考帧 '+x.f} onClick={()=>jump(x.f)} className={f===x.f?'active':x.key.empty?'skip':''} style={{left:timelinePct(x.f)}}><Diamond size={12} fill="currentColor"/></button>)}
       </div>
     </div>
     <div className="row sb-play">
       <Button className={'smol sb-try'+(starting||sample?' on':'')} title={rangeInfo?'用原片试算 '+rangeInfo.plan.count+' 帧，试算范围以外的参考帧不参与校正。':'至少选中一个目标'} disabled={!valid||stale||working||loading||applying} icon={starting?Square:playing?Pause:Play} onClick={()=>void simulate()}>{starting?'停止试算':sample?playing?'暂停试播':'循环试播':'试跟踪'}</Button>
       {!!trial&&<Icon title="退出试跟踪" icon={X} onClick={clearTrial}/>}
       <Icon icon={ChevronLeft} title="上一个参考帧" disabled={!prior} onClick={()=>jump(frameSeed(plan,prior!.time))}/>
       <Icon icon={ArrowLeft} title="抠像上一帧" disabled={!f} onClick={()=>jump(f-1)}/>
       <time>{tc(at,s.fps)}</time>
       <Icon icon={ArrowRight} title="抠像下一帧" disabled={f===plan.count-1} onClick={()=>jump(f+1)}/>
       <Icon icon={ChevronRight} title="下一个参考帧" disabled={!next} onClick={()=>jump(frameSeed(plan,next!.time))}/>
       <small>片段帧</small>
       <NumberBox label="抠像帧号" min={0} max={plan.count-1} value={f} digits={0} onChange={jump}/>
       <small>/ {plan.count-1}</small>
       <span className="grow"/>
       <Button className="smol sb-copy" disabled={!prior||!!current||starting} icon={Copy} title="沿用上一帧标注" onClick={()=>editSeed({...prior!,choice:undefined})}>沿用上一帧标注</Button>
     </div>
   </>}
  </section>
  <aside className="sb-controls scroll">
   <div className="between"><h3>物体选区</h3><button className="link" disabled={!current} onClick={resetMask}>清除本帧</button></div>
   <p>在原片上点选或框住一个目标。右键加排除点。{still?'':'在另一帧重新圈选，校正跟踪。'}</p>
   {trial&&<div className="sb-test-info">试跟踪　{trial.count} 帧<br/>仅用片段帧 {trial.first} – {trial.first+trial.count-1} 内的标注。{trial.recovered?.length?'自动找回帧 '+trial.recovered.join('、')+'。':''}{trial.reference!=null?'背景参考覆盖率约 '+Math.round(100*trial.reference)+'%。':''}</div>}
   <section className="sb-treatment">
    <div className="between"><b>选区用途</b><Select label="选区用途" value={treatment.op} items={Object.entries(treatmentNames)} onChange={op=>revise({op:op as Operation})}/></div>
    {effect&&treatment.op!=='alpha'&&<div className="between">
      <span>{repair?'补边宽度':treatment.op==='mosaic'?'色块大小':'强度'}</span>
      <NumberBox label="局部效果强度" value={treatment.power} min={1} max={100} digits={0} unit="%" onChange={power=>revise({power})}/>
    </div>}
    {['color','neon'].includes(treatment.op)&&<label className="between">颜色<input type="color" aria-label="选区颜色" value={treatment.color} onChange={e=>revise({color:e.target.value})}/></label>}
    {!repair?<Switch checked={o.invert} onChange={invert=>{tune({invert});V('cut')}}>{effect?'反选 · 应用于背景':'反选 · 保留背景'}</Switch>:<>
      {!still&&<div className="between"><span>前后各参考</span><NumberBox label="修补前后参考帧数" min={1} max={90} value={treatment.span} unit="帧" digits={0} onChange={span=>revise({span})}/></div>}
      <small>{still?'用周围可见背景修补小范围。':'此处先看单帧补边。跟踪时优先从前后帧借用背景，缺失处用周边像素补齐。'}</small>
      {old?.reference!=null&&!still&&<small>上次背景参考覆盖率约 {(100*old.reference).toFixed(1)}%</small>}
    </>}
    {treatment.op==='mosaic'&&<small>跟丢时会露出原画面，发布前请逐帧复核。</small>}
    {treatment.op==='alpha'&&<small>白色为选区，黑色为其余部分。可用于亮度遮罩轨道。</small>}
   </section>
   {!!current&&<div className="sb-current row wrap">
     {seed.box&&<button onClick={()=>editSeed({...seed,choice:undefined,box:undefined})}>选框 ×</button>}
     {seed.points.length>0&&<button onClick={()=>editSeed({...seed,choice:undefined,points:[]})}>参考点 {seed.points.length} ×</button>}
     {seed.strokes.length>0&&<button onClick={()=>editSeed({...seed,strokes:[]})}>笔画 {seed.strokes.length} ×</button>}
     {seed.empty&&<button onClick={resetMask}>目标不可见 ×</button>}
   </div>}
   {ready?.views?.length?<><div className="between"><b>轮廓候选</b><button className="link" onClick={()=>editSeed({...seed,choice:undefined})} disabled={seed.choice==null}>自动选取</button></div>
     <div className="sb-candidates">{ready.views.map((src,n)=><button key={n} className={ready.chosen===n?'active':''} aria-pressed={ready.chosen===n} aria-label={'轮廓候选 '+(n+1)} onClick={()=>editSeed({...seed,choice:n as 0|1|2})}>
       <img src={src} alt=""/><span>{ready.chosen===n&&<Check size={12}/>} {n+1}</span>
     </button>)}</div>
   </>:null}
   {!still&&<>
     <h4 className="between"><span>参考帧 · {keys.length}</span><button className="link" disabled={!!current?.empty} onClick={()=>editSeed({...blankSeed(time),empty:true})}>从此帧隐藏</button></h4>
     <div className="sb-keylist scroll">{!frameButtons.length?<small>可从任意帧开始，向前和向后跟踪。</small>:frameButtons.map(x=><div key={x.f} className={x.f===f?'active':''}>
       <button onClick={()=>jump(x.f)}>{x.key.empty?<EyeOff size={14}/>:<Diamond size={13}/>}<time>{x.f}</time><span>{x.key.empty?'隐藏至下次选取':x.key.automatic?'自动找回':x.key.box?'选框':x.key.points.length?x.key.points.length+' 个点':'手绘'}</span></button>
       <Icon title={'删除参考帧 '+x.f} size={13} icon={Trash2} onClick={()=>update({keys:keys.filter(k=>k!==x.key)})}/>
     </div>)}</div>
     {weak.length>0&&<div className="sb-warning">
       <b><TriangleAlert size={14}/>{trial?'试跟踪':'上次跟踪'}需复查 · {weak.length}</b>
       {weak.map((x,i)=><button key={i} onClick={()=>jump(x.at)}>第 {x.at} 号帧　{weakLabels[x.reason]}</button>)}
     </div>}
     <div className="between"><span>跟踪方式</span><Select label="物体跟踪方式" value={mode} items={Object.entries(relayModes)} onChange={v=>update({mode:v as Relay})}/></div>
     {mode!=='flow'&&<Switch checked={!!state.recover} onChange={v=>update({recover:v?2:undefined})}>跟丢后尝试找回</Switch>}
     {mode!=='flow'&&state.recover&&<small>对比目标外观，尝试补参考帧并重新跟踪，最多两轮。相似物体可能混淆，请核对新增位置。</small>}
     <small>{mode==='flow'?'只传播选区，适合手绘或形状稳定的目标。':mode==='frame'?'每帧重新识别，处理时间较长。遮挡或切镜时请添加参考帧。':mode==='detail'?'约每 6 帧核对轮廓。纯手绘选区使用运动跟踪。':'约每 16 帧核对轮廓。切镜或跟丢时等待下一参考帧。'}</small>
   </>}
   <h4>细化边缘</h4>
   <div className="between"><span>分析尺寸</span><Select label="物体分析尺寸" value={o.quality} items={[[256,'快速 · 640'],[384,'标准 · 1024'],[512,'精细 · 1536']]} onChange={v=>tune({quality:+v as 256|384|512})}/></div>
   <small>当前 {w} × {h}，输出保留原画尺寸。</small>
   <div className="between"><span>边缘贴合</span><NumberBox label="抠像边缘贴合" value={o.smooth*100} min={0} max={100} digits={0} unit="%" onChange={v=>tune({smooth:v/100})}/></div>
   <div className="between"><span>扩展 / 收缩</span><NumberBox label="物体边缘扩展" value={o.margin} min={-5} max={5} digits={0} unit="px" onChange={margin=>tune({margin})}/></div>
   <div className="between"><span>羽化</span><NumberBox label="物体边缘羽化" value={o.feather} min={0} max={8} step={.1} digits={2} unit="px" onChange={feather=>tune({feather})}/></div>
   <small>边缘像素以分析尺寸计。原图的透明区域将继续保留。{!still?'未设置参考点的帧在生成副本后可逐帧复查。':''}</small>
  </aside>
 </div>
 </Modal>
}
