import React,{useEffect,useState,useRef,useLayoutEffect,useMemo} from 'react'
import {AudioLines,ArrowLeft,ArrowRight,ChevronLeft,ChevronRight,Play,Pause,Scissors,Merge,Redo2,Undo2,Camera,ScanFace,RotateCcw,ZoomIn,ZoomOut,ListVideo} from 'lucide-react'
import {type Project,type Sequence,active,tc,clamp} from '../core/model'
import {readyForVoices,defaultsForCameras,voiceSettings,cueReasons,cueMethods,type CueMethod,type VoiceSet,type VoiceSheet,cameras,pickCamera,type Shot,voiceRange} from '../core/voice-cut'
import {shotAt,adjustTakes,rollRange,type TakeAction} from '../core/take-edit'
import {set,useProject,use,close,run,fit,toast,running,fail} from './store'
import {clock} from './clock'
import {Button,Icon,Modal,Switch,NumberBox,Select,Empty,Tabs,Field,useResize} from './common'
import {CueChart,ink} from './voice-trace'
import {VoiceViewer} from './voice-viewer'
import {MicRouting} from './voice-mics'
import './voicecut.css'

function List({cuts,seq,n,seek}:{cuts:Shot[];seq:Sequence;n:number;seek:(frame:number)=>void}){
 const [top,T]=useState(0)
 const ref=useRef<HTMLDivElement>(null),size=useResize(ref),step=50
 const first=Math.max(0,Math.floor(top/step)-4),last=Math.min(cuts.length,Math.ceil((top+size.h)/step)+5)
 useLayoutEffect(()=>{
    const x=ref.current!
    if(n*step<x.scrollTop)x.scrollTop=n*step
    else if((n+1)*step>x.scrollTop+x.clientHeight)x.scrollTop=Math.max(0,(n+1)*step-x.clientHeight)
 },[n])
 return <div className="vc-list scroll" ref={ref} onScroll={e=>T(e.currentTarget.scrollTop)}>
   <div style={{height:cuts.length*step,position:'relative'}}>
    {cuts.slice(first,last).map((item,i)=>
      <button key={i+first} style={{top:(i+first)*step}} className={i+first===n?'current':''} onClick={()=>seek(item.from)}>
       <strong style={{color:ink(item.angle)}}>{item.angle||'—'}</strong>
       <span><time>{tc(item.from,seq.fps)}</time><small>{cueReasons[item.reason]}{item.score?' · '+Math.round(item.score*100)+'%':''}</small></span>
       <span>{((item.to-item.from)/seq.fps).toFixed(2)} s<small>#{i+first+1}</small></span>
      </button>)}
   </div>
 </div>
}
export function VoiceCutDialog(){
 const p=useProject(),s=active(p)
 if(!readyForVoices(s))return <Modal title="对话导播"><Empty title="需要多机位时间线" icon={Camera}>先选择机位与录音，再用「波形同步」或「按共同起点」建立节目轨。</Empty></Modal>
 return <Room p={p} seq={s} key={s.id}/>
}
const none:Shot[]=[]
function Room({p,seq:s}:{p:Project;seq:Sequence}){
 const [rev]=useState(p.revision),[q,Q]=useState(()=>defaultsForCameras(p,s))
 const [token,J]=useState(''),[saving,B]=useState(false),[tab,T]=useState<'mics'|'list'>('mics')
 const tasks=use('tasks'),task=tasks.find(x=>x.id===token),pending=task&&running(task)
 const sheet=task?.state==='done'?task.result as VoiceSheet:undefined
 const [stack,H]=useState<Shot[][]>([]),[future,F]=useState<Shot[][]>([])
 const base=sheet?.cuts||none,cuts=sheet?stack.at(-1)||base:none
 const [playing,P]=useState(false),[zoom,Z]=useState(1)
 const [start,end]=voiceRange(s,q),[frame,G]=useState(()=>clamp(clock.frame,start,end-1))
 const angles=cameras(s)
 const index=shotAt(cuts,frame),row=cuts[index],prev=cuts[index-1]
 const stale=rev!==p.revision,frozen=!!pending||saving||stale
 const range=s.in!=null&&s.out!=null&&s.out>s.in?[s.in,s.out] as [number,number]:undefined
 const trouble=useMemo(()=>{
    if(stale)return '工程已变动，请重新打开对话导播。'
    try{voiceSettings(p,s,q);return ''}catch(e){return (e as Error).message}
 },[p,s,q,stale])
 const wanted=useRef(''),alive=useRef(true)
 const drop=()=>{
    if(token)void run('task',{id:token,action:pending?'cancel':'dismiss'})
    J('');wanted.current='';H([]);F([]);T('mics');Z(1);P(false)
 }
 const exit=()=>{if(!saving){drop();close()}}
 const patch=(patch:Partial<VoiceSet>)=>{
    if(frozen||sheet)return
    drop();Q({...q,...patch})
 }
 const method=(mode:CueMethod,wide:number)=>{
    const before=defaultsForCameras(p,s,mode,wide)
    patch({mode,wide,mics:before.mics,open:wide?q.open:0})
 }
 const analyze=async()=>{
    if(trouble||frozen)return
    drop();B(true)
    try{
       const id=await run<string>('voice-analyze',{settings:q,sequence:s.id,revision:rev,project:p.id})
       if(!id)return
       if(!alive.current){void run('task',{id,action:'cancel'});return}
       wanted.current=id;J(id)
    }finally{B(false)}
 }
 const manual=stack.length>0
 const apply=async()=>{
    if(!sheet||frozen||!sheet.complete&&!manual)return
    P(false);B(true)
    try{
      const result=await run('voice-commit',{job:token,cuts})
      if(result){drop();close();set({source:undefined,focus:[],workspace:'edit'});fit();toast('已建立对话导播时间线 · '+cuts.length+' 个镜头，原时间线已保留。')}
    }finally{B(false)}
 }
 const seek=(t:number)=>{P(false);G(clamp(Math.round(t),start,end-1))}
 const toggle=()=>{if(!playing&&frame>=end-1)G(start);P(!playing)}
 const take=(k:number,action:TakeAction)=>{
    if(!sheet||frozen)return
    try{
       const next=adjustTakes(s,q,cuts,k,action)
       if(next===cuts){if(action.kind==='roll')seek(cuts[k].from);return}
       P(false);H(prev=>[...prev.slice(-79),next]);F([])
       if(action.kind==='roll')seek(next[k].from)
    }catch(e){fail(e)}
 }
 const change=(action:TakeAction)=>take(index,action)
 const undo=()=>{if(stack.length){P(false);H(stack.slice(0,-1));F([cuts,...future])}}
 const redo=()=>{if(future.length){P(false);H([...stack,future[0]]);F(future.slice(1))}}
 const roll=rollRange(s,cuts,index)
 const merge=!!prev&&prev.reason!=='fixed'&&pickCamera(s,{...row,from:prev.from},prev.angle)
 const goBack=()=>seek(frame===row?.from&&prev?prev.from:row?.from||start)
 const goNext=()=>seek(row?.to??end-1)
 const scrollReady=useRef(false)
 useEffect(()=>{alive.current=true;return ()=>{alive.current=false;if(wanted.current)void run('task',{id:wanted.current,action:'cancel'})}},[])
 useEffect(()=>{seek(frame)},[start,end])
 useEffect(()=>{if(sheet&&!scrollReady.current){T('list');seek(sheet.from)}scrollReady.current=!!sheet},[sheet])
 useEffect(()=>{
    if(!playing)return
    const time=performance.now(),begin=frame
    let id=0
    function animate(){
       const at=begin+Math.floor((performance.now()-time)*s.fps/1000)
       if(at>=end){G(end-1);P(false);return}
       G(at);id=requestAnimationFrame(animate)
    }
    animate();return ()=>cancelAnimationFrame(id)
 },[playing,s.fps,end])
 useEffect(()=>{
    function input(e:KeyboardEvent){
       if(e.isComposing||e.altKey||/^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement)?.tagName))return
       if(e.code==='Space')toggle()
       else if(e.key==='ArrowLeft')seek(frame-(e.shiftKey?10:1))
       else if(e.key==='ArrowRight')seek(frame+(e.shiftKey?10:1))
       else if(e.key==='ArrowUp'&&row)goBack()
       else if(e.key==='ArrowDown'&&row)goNext()
       else if(e.key==='Home')seek(start)
       else if(e.key==='End')seek(end-1)
       else if(e.ctrlKey&&e.code==='KeyZ')e.shiftKey?redo():undo()
       else if(e.ctrlKey&&e.code==='KeyY')redo()
       else if(e.ctrlKey&&e.code==='KeyB')change({kind:'split',frame})
       else if(/^[1-9]$/.test(e.key)&&row&&!e.ctrlKey)change({kind:'take',angle:+e.key})
       else return
       e.preventDefault();e.stopImmediatePropagation()
    }
    window.addEventListener('keydown',input,true)
    return ()=>window.removeEventListener('keydown',input,true)
 })
 const lock=!!sheet||frozen
 const map=[
  ['auto','优先比较话筒。若各路声音接近，再在本机测量口型变化。'],
  ['mics','为发言者各选一路录音，安静机位与串音只作为参考。'],
  ['split','两人各占同一音轨的一侧。右侧可调换左右声道。'],
  ['face','使用主录音判断发言区间，观察单人近景口型变化。遮挡和侧脸会影响结果。']
 ]
 const scale=Math.max(1,Math.min(2048,Math.floor((end-start)/s.fps)))
 return <Modal title="对话导播" wide="voice-cut" onCancel={exit} heading={<small className="ellipsis">{s.name}　·　{angles.length} 台机位　·　{s.fps} fps　·　仅在本机分析</small>} footer={<>
   {sheet?<><Button icon={RotateCcw} size={14} onClick={drop} disabled={saving}>重设分析</Button><small>{cuts.length} 个镜头　{sheet.active.toFixed(1)} 秒发言　{sheet.evidence}% 有明确指向</small></>:<small>仅调整节目画面，录音、混音和字幕保留在新时间线。</small>}
   <span className="grow"/>
   <Button onClick={exit} disabled={saving}>取消</Button>
   {pending?<Button onClick={drop}>停止分析</Button>:sheet?<Button className="primary" disabled={frozen||!sheet.complete&&!manual} onClick={apply}>生成导播时间线</Button>:<Button className="primary" icon={AudioLines} onClick={analyze} disabled={frozen||!!trouble}>分析发言</Button>}
 </>}>
 <div className="vc-top">
   <aside className="vc-controls scroll form">
    <Field label="发言判断"><Select value={q.mode} items={Object.entries(cueMethods)} label="发言判断" disabled={lock} onChange={v=>method(v as CueMethod,q.wide)}/></Field>
    <p>{map.find(it=>it[0]===q.mode)?.[1]}</p>
    <label>最短镜头<NumberBox label="最短镜头" value={q.min} step={.25} unit="秒" min={.25} max={60} disabled={lock} onChange={v=>patch({min:v})}/></label>
    <label title="正数提前切入，负数稍后切入">切点提前<NumberBox label="切点提前" value={q.lead} unit="帧" digits={0} min={-Math.ceil(s.fps)} max={Math.ceil(s.fps)} disabled={lock} onChange={v=>patch({lead:v})}/></label>
    {q.mode!=='face'&&<label title="各路话筒需要拉开多大差距才认为有一方主导">电平差<NumberBox label="电平差" value={q.gate} step={.5} unit="dB" min={1} max={24} disabled={lock} onChange={v=>patch({gate:v})}/></label>}
    <hr/>
    <Field label="全景机位"><Select label="全景机位" value={q.wide} items={[[0,'不指定'],...angles.map(t=>[t.cam!,t.name] as [number,string])]} onChange={v=>method(q.mode,+v)} disabled={lock}/></Field>
    {q.wide>0&&<>
      <label title="设为 0 则不开场全景">开场全景<NumberBox label="开场全景" value={q.open} step={.5} unit="秒" min={0} max={60} disabled={lock} onChange={v=>patch({open:v})}/></label>
      <label title="停顿达到该时长后切全景，0 表示停用">停顿全景<NumberBox label="停顿全景" value={q.pause} step={.25} unit="秒" min={0} max={30} disabled={lock} onChange={v=>patch({pause:v})}/></label>
      <Switch checked={q.rescue!==false} disabled={lock} onChange={v=>patch({rescue:v})}>持续黑屏改用全景</Switch>
      {q.mode!=='face'&&<Switch checked={q.overlap} disabled={lock} onChange={v=>patch({overlap:v})}>同时说话切全景</Switch>}
    </>}
    <Switch checked={!!q.range} disabled={!range||lock} onChange={v=>patch({range:v?range:undefined})} title={!range?'先在时间线上设置入出点':''}>仅处理入出点</Switch>
    <p className="vc-summary">{tc(start,s.fps)} — {tc(end,s.fps)}</p>
    {trouble&&<p className="red">{trouble}</p>}
    {sheet?.notes.map(n=><p key={n} className="vc-note">{n}</p>)}
    {sheet&&!sheet.notes.length&&<p>已核对镜头衔接和机位覆盖。请复核发言者与切点，再生成新时间线。</p>}
    {sheet&&!sheet.complete&&<p className="vc-note">没有明确指向。请手动改镜头或重设分析。</p>}
   </aside>
   <main className="vc-center">
     <VoiceViewer p={p} seq={s} frame={frame} playing={playing} shot={row} next={row?cuts[index+1]:undefined} replace={angle=>change({kind:'take',angle})} switchPlay={toggle}/>
     <div className="vc-nav row">
       <Icon disabled={!row||frame<=start} title="上一镜头" icon={ArrowLeft} onClick={goBack}/>
       <Icon title="上一帧" icon={ChevronLeft} onClick={()=>seek(frame-1)}/>
       <Icon title={playing?'暂停导播':'播放导播'} icon={playing?Pause:Play} onClick={toggle}/>
       <Icon title="下一帧" icon={ChevronRight} onClick={()=>seek(frame+1)}/>
       <Icon disabled={!row||row.to===end} title="下一镜头" icon={ArrowRight} onClick={goNext}/>
       <span className="grow"/>
       <time>{tc(frame,s.fps)}</time>
       <Icon title="撤销调整" icon={Undo2} disabled={!manual} onClick={undo}/><Icon title="重做调整" icon={Redo2} disabled={!future.length} onClick={redo}/>
     </div>
     <input type="range" min={start} max={end-1} step={1} value={frame} aria-label="节目位置" onChange={e=>seek(+e.target.value)}/>
     {row?<div className="vc-edit row">
       <Icon title="分割镜头" icon={Scissors} disabled={row.reason==='fixed'||frame===row.from} onClick={()=>change({kind:'split',frame})}/>
       <Icon title="沿用上一机位合并镜头" icon={Merge} disabled={!merge} onClick={()=>change({kind:'merge'})}/>
       <small className="ellipsis">{cueReasons[row.reason]}</small>
       <span className="grow"/>
       <small>入点</small><NumberBox digits={0} label="镜头入点" unit="帧" min={roll?.from} max={roll?.to} disabled={!roll} value={row.from} onChange={v=>change({kind:'roll',frame:v})}/>
       <Icon title="缩小时间比例" icon={ZoomOut} disabled={zoom<=1} onClick={()=>Z(Math.max(1,Math.floor(zoom/2)))}/>
       <Icon title="放大时间比例" icon={ZoomIn} disabled={zoom>=scale} onClick={()=>Z(Math.min(scale,zoom*2))}/>
     </div>:<p>单击查看机位　·　空格播放　·　左右键逐帧</p>}
   </main>
   <aside className="vc-choices">
     <Tabs small items={[['mics','机位与话筒',AudioLines],['list','镜头清单',ListVideo]]} value={tab} onChange={T}/>
     {tab==='mics'?<MicRouting seq={s} p={p} q={q} patch={patch} sheet={sheet} frame={frame} disabled={lock} pause={()=>P(false)}/>:sheet?<List cuts={cuts} seq={s} seek={seek} n={index}/>:<Empty icon={ScanFace} title="等待发言分析">先核对机位和话筒，再点击「分析发言」。</Empty>}
   </aside>
 </div>
 {sheet?<div className="vc-trace">
   <CueChart sheet={sheet} seq={s} cuts={cuts} frame={frame} zoom={zoom} seek={seek} roll={(i,f)=>take(i,{kind:'roll',frame:f})}/>
   <small>彩色为发言强度，白线为口型活动。拖动节目分界可滚动剪辑。数字键或缩略图替换当前镜头，Ctrl B 分割。</small>
 </div>:pending?<div className="vc-progress"><span>{task?.detail}</span><progress max={1} value={task?.progress||0}/></div>:task?.state==='error'?<div className="error-note">{task.detail}</div>:null}
 </Modal>
}
