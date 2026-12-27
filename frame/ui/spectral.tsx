import React,{useEffect,useMemo,useRef,useState} from 'react'
import {ArrowDown,ArrowUp,AudioLines,Brush,ChevronLeft,ChevronRight,Copy,LoaderCircle,Maximize2,MousePointer2,Pause,Play,Power,Redo2,Repeat2,RotateCcw,ScanLine,SquareDashed,Trash2,Undo2,Waves,ZoomIn,ZoomOut} from 'lucide-react'
import {clamp,active,sizeLabel} from '../core/model'
import {dbValue,unit,zoneAt} from '../core/frequency'
import {type Listen,listens} from '../core/spectrum-plot'
import {type Zone,type Span,type Method,type NoisePrint,type Channel,type FFTSize,type SpectralPoint,type Spectrum,sides,operations,fftSizes,fullZone,brushZone,soundSource,pairedRepair,sampleRate as sr,blankSpectrum,soundPlan} from '../core/spectral'
import {Button,Icon,Modal,NumberBox,Switch,Select,Tabs,drag} from './common'
import {clock} from './clock'
import {toast,popup,useProject,close,run} from './store'
import {Audition} from './spectral-player'
import {useSpectrum} from './spectral-data'
import {Grid,Pixels,ZoneView,cursorHz,timeLabel,readPoint,portion,secondsAt} from './spectral-view'
import './spectral.css'
type Source=ReturnType<typeof soundSource>
type Tool='box'|'pen'|'noise'|'move'
type Edit={plan:Spectrum;index:number}
const label=(e:unknown)=>String((e as Error).message||e).replace(/^.*?Error: /,'')
const shownDb=(v:number)=>v<1e-6?'−∞':dbValue(v).toFixed(1)
const percent=(v:number)=>clamp(v,0,1)*100+'%'
const centerView=(bounds:Span,at:number,width:number,bias=.5)=>{
 const samples=clamp(Math.round(width),Math.min(4800,bounds.b-bounds.a),Math.min(16*sr,bounds.b-bounds.a))
 const a=clamp(Math.round(at-bias*samples),bounds.a,bounds.b-samples)
 return {a,b:a+samples}
}
export function SpectralDialog({id}:{id:string}){
 const p=useProject()
 try{
   const target=pairedRepair(p,active(p),id)
   const v=soundSource(p,target)
   return <EditSound key={target} src={v}/>
 }catch(e){return <Modal title="频谱修音">{label(e)}</Modal>}
}
function EditSound({src}:{src:Source}){
 const {t,s,c,prior,source,range,channels,length}=src
 const p=useProject(),mono=channels===1
 const [revision]=useState(p.revision)
 const scope={project:p.id,revision,id:c.id}
 const initial=range.a+clamp(Math.round((clock.frame-c.start)*c.speed*sr/s.fps),0,length-1)
 const stale=revision!==p.revision
 const [state,S]=useState<Edit>(()=>({plan:prior?.plan||blankSpectrum(),index:(prior?.plan.zones.length||0)-1}))
 const [undo,U]=useState<Edit[]>([]),[redo,R]=useState<Edit[]>([])
 const {plan,index}=state,{zones,print}=plan,z=zones[index]
 const [view,V]=useState<Span>(()=>centerView(range,initial,sr*8,.35))
 const width=view.b-view.a
 const [mode,M]=useState<Listen>('after'),[tool,T]=useState<Tool>('box')
 const [side,C]=useState<Channel>('both'),[log,L]=useState(true),[depth,D]=useState(86)
 const [pen,P]=useState({radius:370,time:Math.round(.055*sr)})
 const [db,B]=useState(-18)
 const [draft,G]=useState<Zone>(),[learning,N]=useState<NoisePrint>(),[over,O]=useState<SpectralPoint>()
 const [pos,F]=useState(initial),[loop,H]=useState(false),[play,Y]=useState(false)
 const [waiting,W]=useState(false),[leave,Q]=useState<'restore'|'exit'>()
 const [listen]=useState(()=>new Audition())
 const [region,A]=useState<Span>()
 const plot=useRef<HTMLDivElement>(null),list=useRef<HTMLDivElement>(null)
 const {sheet,loading,error}=useSpectrum(scope,range,view,log,side,plan)
 const screen=sheet?.a===view.a&&sheet.b===view.b?sheet:undefined
 const visible=z&&z.a<view.b&&z.b>view.a
 const level=screen?.content[mode].level
 const editCount=zones.filter(q=>!q.off&&q.db&&q.b>range.a&&q.a<range.b).length
 const applied=useMemo(()=>JSON.stringify(plan)!==JSON.stringify(prior?.plan||blankSpectrum()),[plan,prior])
 const [moving,Move]=useState(false)
 const ticks=useRef(0)
 function stop(){listen.stop();Y(false)}
 useEffect(()=>()=>listen.close(),[listen])
 useEffect(()=>{if(stale)stop()},[stale])
 useEffect(()=>{if(list.current&&index>=0)list.current.children[index]?.scrollIntoView({block:'nearest'})},[index,zones.length])
 const setView=(value:Span)=>{stop();V(value);A(undefined);F(v=>clamp(v,value.a,value.b-1))}
 const zoom=(times:number,at=pos,bias=.5)=>setView(centerView(range,at,width*times,bias))
 const cancel=()=>{
   if(waiting)return
   stop()
   if(leave){Q(undefined);return}
   if(applied){Q('exit');return}
   close()
 }
 const edit=(patch:Partial<Spectrum>,selection=index,merge=false)=>{
   if(waiting||stale)return
   stop();Q(undefined)
   if(!merge)U(v=>[...v.slice(-79),state])
   R([]);S({plan:{...plan,...patch},index:selection})
 }
 const patch=(value:Partial<Zone>,merge=false)=>{
   if(!z)return
   edit({zones:zones.map((v,i)=>i===index?{...v,...value}:v)},index,merge)
 }
 function travel(forward:boolean){
   const next=forward?redo:undo,v=next.at(-1)
   if(!v||waiting||stale)return
   stop();Q(undefined)
   if(forward){R(next.slice(0,-1));U([...undo,state])}else{U(next.slice(0,-1));R([...redo,state])}
   S(v)
 }
 function erase(){
   if(!z)return
   edit({zones:zones.filter((_,i)=>i!==index)},Math.min(index,zones.length-2))
 }
 function shift(delta:number){
   if(!z||!zones[index+delta])return
   const copy=[...zones];copy[index]=copy[index+delta];copy[index+delta]=z
   edit({zones:copy},index+delta)
 }
 const jump=(k:number)=>{
   const v=zones[k]
   if(!v)return
   stop()
   if(v.b<=view.a||v.a>=view.b)setView(centerView(range,v.a,width,.12))
   S({...state,index:k});A(undefined)
   F(clamp(v.a,range.a,range.b-1))
 }
 const learn=(a:number,b:number,auto=false)=>{
    if(b-a<Math.min(plan.size,2400)){toast('请选取至少 0.05 秒的底噪',true);return}
    if(b-a>sr*12){toast('噪声样本最长 12 秒',true);return}
    edit({print:{a,b,auto}})
    T('box')
 }
 const add=(item:Zone,extra:Partial<Spectrum>={})=>{
   if(zones.length>=200){toast('每个选段最多 200 项处理，请先分割片段',true);return}
   edit({...extra,zones:[...zones,item]},zones.length)
   A(undefined);F(clamp(item.a,view.a,view.b-1))
 }
 const quick=(op:Method| 'low')=>{
   const item=fullZone(op==='low'?'gain':op,region?.a??range.a,region?.b??range.b)
   item.side=side
   if(op==='low'){item.lo=0;item.hi=110;item.db=-30;item.edge=.35}
   if(op==='clean'&&!print){
     const a=range.a,b=Math.min(range.b,range.a+12*sr)
     if(b-a<2400){toast('当前片段太短，请手动选取频段',true);return}
     add(item,{print:{a,b,auto:true}})
   }
   else add(item)
 }

 function point(e:React.PointerEvent){
    if(e.button!==0||!plot.current||waiting||stale)return
    stop()
    const r=plot.current.getBoundingClientRect()
    const down=readPoint(r,view,log,e),[when,hz]=down
    const line:SpectralPoint[]=[down]
    const shape=fullZone('gain',range.a,range.b)
    const selected={...shape,side,db,fade:4,edge:.12}
    let mark:Zone|undefined
    let span:NoisePrint|undefined
    const pick=zoneAt(zones,when,hz)
    const inside=zones[pick]
    let traveled=0
    function go(ev:PointerEvent){
       const here=readPoint(r,view,log,ev),[at,f]=here
       traveled=Math.max(traveled,Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY))
       O(here)
       if(tool==='pen'){
          const last=line.at(-1)!
          if(line.length<2048&&(Math.abs(at-last[0])>=width/1600||Math.abs(f-last[1])>6))line.push(here)
          mark=brushZone(selected,{...pen,line},range)
       }else if(tool==='move'){
          if(!inside){F(at);return}
          const delta=clamp(at-when,Math.min(0,range.a-inside.a),Math.max(0,range.b-inside.b)),jump=clamp(f-hz,-inside.lo,24000-inside.hi)
          mark={...inside,a:inside.a+delta,b:inside.b+delta,lo:inside.lo+jump,hi:inside.hi+jump}
          if(inside.brush)mark.brush={...inside.brush,line:inside.brush.line.map(([x,y])=>[x+delta,y+jump])}
       }else if(tool==='box'){
          const a=Math.min(when,at),b=Math.max(when,at)+1,lo=Math.min(hz,f)
          mark={...selected,a,b,lo:Math.min(23999,lo),hi:Math.min(24000,Math.max(lo+1,hz,f))}
       }else{
          span={a:Math.min(when,at),b:Math.max(when,at)+1,auto:false}
          N(span);return
       }
       G(mark)
    }
    if(tool==='pen')go(e.nativeEvent)
    Move(true)
    drag(e,go,(ev,aborted)=>{
       if(!aborted)go(ev)
       G(undefined);N(undefined);Move(false)
       if(aborted)return
       if(tool!=='pen'&&traveled<3){
          if(pick>=0)jump(pick)
          else S({...state,index:-1})
          F(when);A(undefined);return
       }
       if(mark){
          if(tool==='move')edit({zones:zones.map((q,i)=>i===pick?mark!:q)},pick)
          else add(mark)
       }else if(span)learn(span.a,span.b)
    },tool==='move'?'grabbing':'crosshair')
 }
 const position=(e:React.PointerEvent)=>{
   if(e.button!==0)return
   const r=e.currentTarget.getBoundingClientRect()
   const at=(x:number)=>clamp(secondsAt(view,(x-r.left)/r.width),view.a,view.b-1)
   const a=at(e.clientX)
   stop();A(undefined);F(a)
   const go=(p:PointerEvent)=>{
     const b=at(p.clientX)
     const v={a:Math.min(a,b),b:Math.max(a,b)+1}
     if(Math.abs(p.clientX-e.clientX)>4){A(v);F(v.a)}else{A(undefined);F(b)}
   }
   drag(e,go,(ev,aborted)=>{if(!aborted)go(ev)})
 }
 function pan(e:React.PointerEvent){
   if(e.button!==0||width>=length)return
   const r=e.currentTarget.getBoundingClientRect()
   const move=(x:number)=>centerView(range,secondsAt(range,(x-r.left)/r.width),width)
   const now=move(e.clientX)
   setView(now)
   drag(e,event=>setView(move(event.clientX)),(ev,abort)=>{if(!abort)setView(move(ev.clientX))})
 }
 async function audition(){
   if(play){stop();return}
   if(!screen||loading||error)return
   let a=loop&&visible&&z?Math.max(z.a,view.a):pos
   let b=loop&&visible&&z?Math.min(z.b,view.b):view.b
   if(region){a=region.a;b=region.b}
   if(b-a<1200&&!(loop&&visible)&&!region)a=view.a
   if(b<=a)return
   Y(true)
   try{await listen.play(screen,mode,{a,b},loop,F,()=>Y(false))}
   catch(e){Y(false);toast(label(e),true)}
 }
 function select(v:Listen){M(v);listen.select(v)}
 useEffect(()=>{
    const keys=(e:KeyboardEvent)=>{
       if(e.isComposing||['INPUT','TEXTAREA','SELECT'].includes((e.target as HTMLElement)?.tagName)||waiting||leave)return
       const ctrl=e.ctrlKey||e.metaKey
       if(ctrl&&e.code==='KeyZ')travel(e.shiftKey)
       else if(ctrl&&e.code==='KeyY')travel(true)
       else if(e.code==='Space'){if(!e.repeat)void audition()}
       else if(e.code==='Delete')erase()
       else if(e.code==='Digit1')select('before')
       else if(e.code==='Digit2')select('after')
       else if(e.code==='Digit3')select('diff')
       else if(!ctrl&&e.code==='KeyB')T('pen')
       else if(!ctrl&&e.code==='KeyR')T('box')
       else return
       e.preventDefault();e.stopPropagation()
    }
    window.addEventListener('keydown',keys,true)
    return ()=>window.removeEventListener('keydown',keys,true)
 })
 const submit=async(restore=false)=>{
   stop();Q(undefined)
   if(stale||waiting)return
   const request={id:c.id,plan}
   if(!restore)try{soundPlan(p,request)}catch(e){toast(label(e),true);return}
   W(true)
   const id=await run('spectrum-apply',{project:p.id,revision,sequence:s.id,request,restore})
   W(false)
   if(id)popup('tasks',{id})
 }
 const help=tool==='pen'?'沿杂音涂画 · 每笔可独立修改':tool==='noise'?'横向框出仅有环境声的时段，再点「底噪消减」':tool==='move'?'拖动已有选区 · 单击空白处定位':'框出要处理的频段 · 拖波形可限定试听和快捷处理范围'
 const hz=over?.[1]??0
 const draftSpan=learning||print
 const stamps=over?timeLabel(over[0],3)+'　'+hz+' Hz':timeLabel(pos,3)
 const tag=print?(print.auto?'自动':'手选')+' · '+((print.b-print.a)/sr).toFixed(2)+' 秒'+(screen?.floor!=null?' · '+screen.floor.toFixed(1)+' dB':''):'尚未取样'
 const readOnly=stale||waiting
 function slider(field:'db'|'fade'|'bias'|'edge',name:string,min:number,max:number,step:number,suffix:string,scale=1){
    const v=z[field]*scale
    const update=(n:number,coalesce=false)=>patch({[field]:n/scale},coalesce)
    return <div className="sp-param"><small>{name}</small><input aria-label={name+'滑块'} type="range" min={min} max={max} step={step} value={v}
      onPointerDown={()=>{ticks.current=0}}
      onChange={e=>update(+e.target.value,ticks.current++>0)}
      onPointerUp={()=>{ticks.current=0}} onBlur={()=>{ticks.current=0}}/>
      <NumberBox label={name} value={v} min={min} max={max} step={step} digits={step<1?1:0} unit={suffix} onChange={update}/></div>
 }
 const footer=leave?<><span>{leave==='restore'?'恢复到原声，保留这段声音的剪辑和混音。':'关闭将放弃这次尚未应用的修音。'}</span><span className="grow"/><Button onClick={()=>Q(undefined)}>继续编辑</Button><Button className="danger" onClick={()=>leave==='restore'?submit(true):close()}>{leave==='restore'?'确认恢复原声':'放弃并关闭'}</Button></>:<>
    {prior&&<Button icon={RotateCcw} onClick={()=>{stop();Q('restore')}} disabled={readOnly}>恢复原声</Button>}
    <span className={'sp-footer ellipsis'+(error||stale?' warn':'')}>{stale?'时间线已变化，请重新打开':error||(c.type==='video'?'保留原声并静音 · 新建同步声音轨':'保留原片 · 更新当前声音片段')+' · 浮点 WAV '+sizeLabel(length*(mono?4:8))}</span>
    <span className="grow"/><Button onClick={cancel} disabled={waiting}>取消</Button>
    <Button className="primary" icon={waiting?LoaderCircle:AudioLines} disabled={readOnly||!editCount||!applied||!!error} onClick={()=>submit()}>应用修音</Button></>

 return <Modal title="频谱修音" wide="sp-dlg" onCancel={cancel} heading={<small className="ellipsis">{source.name}　·　A1　{mono?'单声道':channels>2?channels+' 声道转立体声':'立体声'}　·　48 kHz　·　原片时间</small>} footer={footer}>
 <div className="sp-layout">
  <div className="sp-main">
   <div className="row sp-toolbar">
    <Tabs<Tool> small items={[['box','框选',SquareDashed],['pen','频谱笔',Brush],['move','移动',MousePointer2],['noise','采底噪',ScanLine]]} value={tool} onChange={T}/>
    <i/><Icon title="撤销修音 (Ctrl Z)" icon={Undo2} disabled={!undo.length||readOnly} onClick={()=>travel(false)}/><Icon title="重做修音 (Ctrl Y)" icon={Redo2} disabled={!redo.length||readOnly} onClick={()=>travel(true)}/>
    <span className="grow"/>
    <Select label="频谱分辨率" items={fftSizes.map(n=>[n,n+' 点'])} value={plan.size} onChange={n=>edit({size:+n as FFTSize})}/>
    <Select label="频率刻度" items={[[1,'对数频率'],[0,'线性频率']]} value={+log} onChange={v=>{stop();L(v==='1')}}/>
   </div>
   <div className="row sp-hint">
     {tool==='pen'&&<>
        <NumberBox label="画笔半径" unit="Hz" min={6} max={5500} step={10} value={pen.radius} onChange={v=>P({...pen,radius:v})}/>
        <NumberBox label="画笔时宽" unit="ms" min={4} max={600} value={pen.time/48} onChange={v=>P({...pen,time:Math.round(v*48)})}/>
     </>}
     {(tool==='pen'||tool==='box')&&<NumberBox label="新选区增益" unit="dB" min={-90} max={18} value={db} onChange={B}/>}
     <small className="ellipsis">{help}</small><span className="grow"/>
     <small className="sp-mono">{stamps}</small>
   </div>
   <div className="sp-scene">
    <div className="sp-plot" ref={plot} onPointerDown={point} onPointerLeave={()=>O(undefined)} onContextMenu={e=>e.preventDefault()} onPointerMove={e=>{
       if(!moving)O(readPoint(e.currentTarget.getBoundingClientRect(),view,log,e))
    }} onWheel={e=>{const r=e.currentTarget.getBoundingClientRect(),f=clamp((e.clientX-r.left)/r.width,0,1);zoom(e.deltaY>0?1.5:2/3,secondsAt(view,f),f)}} style={{cursor:tool==='move'?'move':'crosshair'}}>
      {screen&&<Pixels sheet={screen} mode={mode} range={depth}/>}
      <Grid view={view} log={log} print={draftSpan}/>
      <div className="sp-marks">
       {zones.map((q,i)=><ZoneView key={i} index={i} z={q} log={log} view={view} active={i===index}/>)}
       {draft&&<ZoneView z={draft} view={view} log={log} active/>}
       {tool==='pen'&&over&&!moving&&<div className="sp-nib" style={{left:percent(portion(view,over[0])),top:percent(1-unit(hz,log)),width:percent(2*pen.time/width),height:percent(unit(Math.min(24000,hz+pen.radius),log)-unit(Math.max(0,hz-pen.radius),log))}}/>}
       {over&&!moving&&tool!=='pen'&&<><div className="sp-v" style={{left:percent(portion(view,over[0]))}}/><div className="sp-h" style={{bottom:percent(unit(hz,log))}}/></>}
      </div>
      {loading&&<div className="sp-loading"><LoaderCircle size={15} className="spin"/>读取频谱</div>}
      {!!error&&<div className="sp-msg">{error}</div>}
      <div className="sp-wave-hit" onPointerDown={e=>{e.stopPropagation();position(e)}} onPointerMove={e=>e.stopPropagation()} title="单击定位，拖动选一段声音">
       {region&&<div style={{left:percent(portion(view,region.a)),width:percent((region.b-region.a)/width)}}/>}
      </div>
      <div className="sp-pos" style={{left:percent(portion(view,pos))}}/>
      <div className="sp-axis">Hz</div>
      <div className="sp-track">{mono?'M':<>L<br/>R</>}</div>
    </div>
   </div>
   <div className="row sp-minibar">
    <Icon icon={ChevronLeft} title="上一段声音" onClick={()=>setView(centerView(range,view.a-width*.85,width,0))} disabled={view.a<=range.a}/>
    <div className="sp-rail" onPointerDown={pan} title="拖动浏览片段">
     {zones.map((v,k)=><i className={index===k?'on':''} key={k} style={{left:percent(portion(range,v.a)),right:percent(1-portion(range,v.b))}}/>)}
     <div style={{left:percent(portion(range,view.a)),width:percent(width/length)}}/>
     <b style={{left:percent(portion(range,pos))}}/>
    </div>
    <Icon icon={ChevronRight} title="下一段声音" onClick={()=>setView(centerView(range,view.a+width*.85,width,0))} disabled={view.b>=range.b}/>
    <Icon icon={ZoomOut} title="缩小时间" onClick={()=>zoom(1.6)} disabled={width>=Math.min(length,16*sr)}/><Icon icon={Maximize2} title="显示最长窗口" onClick={()=>zoom(length/width)}/><Icon icon={ZoomIn} title="放大时间" onClick={()=>zoom(.625)} disabled={width<=4800}/>
   </div>
   <div className="sp-controls row">
    <Icon title={play?'暂停试听':'播放试听 (Space)'} icon={play?Pause:Play} size={17} className="sp-play" onClick={audition} disabled={!play&&(!screen||loading||!!error||stale)}/>
    <Icon title="循环当前选区" icon={Repeat2} active={loop} onClick={()=>{stop();H(!loop)}}/>
    <Tabs<Listen> value={mode} small items={[['before','原声'],['after','修音'],['diff','差值']]} onChange={select}/>
    <span className="grow"/>
    <small className="sp-mono" title="可见时段的峰值与均方根电平">{level&&<>峰值 <b className={level.peak>1?'warn':''}>{shownDb(level.peak)}</b>　RMS {shownDb(level.rms)} dB</>}</small>
    <div className="sp-palette" title={'颜色范围 −'+depth+' dB 至 0 dB'}><input type="range" min={38} max={112} aria-label="频谱显示范围" value={depth} onChange={e=>D(+e.target.value)}/></div>
   </div>
   <div className="row sp-notes"><small className="ellipsis">{region?'已选 '+((region.b-region.a)/sr).toFixed(3)+' 秒 · 快捷处理仅用于此段':mode==='diff'?'差值为原声减修音，可听出误削的内容':'试听源音 · 未经过轨道混音和变速　1 原声　2 修音　3 差值'}</small>{region&&<button onClick={()=>A(undefined)}>取消选段</button>}<span className="grow"/><small className="sp-mono">{timeLabel(view.a)} – {timeLabel(view.b)}</small></div>
  </div>

  <aside className="sp-panel scroll">
   <div className="row sp-title"><b>{region?'处理选段':'处理整段'}</b><span className="grow"/><Select label="试听频谱与新操作声道" value={side} items={mono?[['both','单声道']]:Object.entries(sides)} onChange={v=>{stop();C(v as Channel)}} disabled={mono}/></div>
   <div className="sp-quick">
    <Button onClick={()=>quick('clean')} title="学习或沿用底噪样本，衰减相似的频谱">底噪消减</Button>
    <Button onClick={()=>quick('ess')} title="遇到较强高频时动态压低齿音带">减轻齿音</Button>
    <Button onClick={()=>quick('hum')} title="自动用窄频带处理 50 或 60 Hz 及其谐波">电流声</Button>
    <Button onClick={()=>quick('low')} title="降低 110 Hz 以下的声音">低频轰鸣</Button>
   </div>
   <div className="row sp-profile"><small title="手动取样时，只选没有人声的底噪">底噪</small><small className="ellipsis">{tag}</small><span className="grow"/><button onClick={()=>T('noise')}>采样</button></div>
   <div className="sp-divider"/>
   <div className="row sp-steps"><b>处理记录 {zones.length?('· '+zones.length):''}</b><span className="grow"/>
     <Icon icon={ArrowUp} title="提前处理" size={14} disabled={index<1} onClick={()=>shift(-1)}/>
     <Icon icon={ArrowDown} title="推后处理" size={14} disabled={!z||index===zones.length-1} onClick={()=>shift(1)}/>
     <Icon icon={Copy} size={14} title="复制此项处理" disabled={!z} onClick={()=>add({...z})}/>
     <Icon icon={Trash2} size={14} title="删除此项处理" disabled={!z} onClick={erase}/>
   </div>
   <div className="sp-log scroll" ref={list}>
     {zones.map((v,i)=><div key={i} className={'row'+(index===i?' selected':'')+(v.off?' disabled':'')}>
       <button title={'从 '+timeLabel(v.a,3)+' 到 '+timeLabel(v.b,3)} onClick={()=>jump(i)}>
        <small>{i+1}</small><span className="ellipsis">{v.brush?'频谱笔':operations[v.op]}</span><span className="grow"/><span className="sp-mono">{v.db>0?'+':''}{+v.db.toFixed(1)} dB</span>
       </button>
       <Icon icon={Power} title={v.off?'启用处理':'暂时旁路'} active={!v.off} size={13} onClick={()=>edit({zones:zones.map((q,k)=>k!==i?q:{...q,off:!q.off})},i)}/>
     </div>)}
     {!zones.length&&<div className="sp-empty"><Waves size={22}/><span>在频谱上框出杂音，或选择上面的处理方式。</span></div>}
   </div>
   {z?<div className="sp-params" key={index}>
    <div className="row sp-title"><b>{z.brush?'频谱笔':operations[z.op]}</b><span className="grow"/><Select label="当前处理声道" items={mono?[['both','单声道']]:Object.entries(sides)} disabled={mono} value={z.side} onChange={v=>patch({side:v as Channel})}/></div>
    {slider('db',z.op==='gain'?'增益':'削减',-90,z.op==='gain'?18:0,.5,'dB')}
    {z.op==='hum'&&<div className="row sp-line"><small>基频</small><Select label="谐波基频" items={[[50,'50 Hz'],[60,'60 Hz']]} value={z.mains} onChange={v=>patch({mains:+v as 50|60})}/></div>}
    {z.op==='ess'&&slider('bias','阈值',-42,4,1,'dB')}
    {z.op==='clean'&&slider('bias','灵敏度',-18,18,1,'dB')}
    {!z.brush?<><div className="row sp-line">
      <small>频率</small>
      <NumberBox label="起始频率" unit="Hz" min={0} max={z.hi-1} value={z.lo} onChange={v=>patch({lo:v})}/><span>–</span>
      <NumberBox label="结束频率" unit="Hz" min={z.lo+1} max={24000} value={z.hi} onChange={v=>patch({hi:v})}/>
    </div><div className="row sp-line">
      <small>原片</small><NumberBox label="选区开始秒" min={Math.min(range.a,z.a)/sr} max={(z.b-1)/sr} step={.01} digits={5} value={z.a/sr} unit="s" onChange={v=>patch({a:clamp(Math.round(sr*v),Math.min(range.a,z.a),z.b-1)})}/><span>–</span>
      <NumberBox label="选区结束秒" min={(z.a+1)/sr} max={Math.max(range.b,z.b)/sr} step={.01} digits={5} value={z.b/sr} unit="s" onChange={v=>patch({b:clamp(Math.round(sr*v),z.a+1,Math.max(range.b,z.b))})}/>
    </div></>:<div className="row sp-line">
      <small>笔触</small>
      <NumberBox label="笔触半径" unit="Hz" min={6} max={5500} value={z.brush.radius} onChange={v=>patch(brushZone(z,{...z.brush!,radius:v},range))}/>
      <NumberBox label="笔触时宽" unit="ms" min={4} max={600} value={z.brush.time/48} onChange={v=>patch(brushZone(z,{...z.brush!,time:Math.round(v*48)},range))}/>
    </div>}
    {slider('edge','柔边',0,50,1,'%',100)}
    {slider('fade','淡化',0,500,1,'ms')}
    <small className="sp-tip">{z.op==='clean'?'优先从无对白时段采样。切换到差值检查人声。':z.op==='ess'?'比较高频与人声主体频段的强度，动态降低齿音。':z.op==='hum'?'工频使用独立的 65536 点分析，尽量保留谐波之间的人声。':z.side==='width'?'处理左右声道相减后的侧面信息。':z.side==='center'?'处理左右声道相加后的共同信息。':'点按处理记录中的电源符号，可暂时旁路这一项。'}</small>
   </div>:<div className="sp-intro">
    <b>修一处杂音</b>
    <p>在频谱上拖出方框，或用频谱笔沿着杂音涂画。亮色代表能量更强。</p>
    <p>频谱和波形按原片时间显示。选好区域后，可以单独改频率、时间或声道。</p>
    {channels>2&&<small>当前输入将缩混为立体声。需要分别处理环绕声道时，先用「音轨与声道」拆分。</small>}
   </div>}
  </aside>
 </div>
 </Modal>
}
