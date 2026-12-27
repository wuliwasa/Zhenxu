import React,{useState,useEffect,useLayoutEffect,useRef,useMemo} from 'react'
import {ArrowLeft,ArrowRight,ScanLine,FileInput,Save,RotateCcw,Plus,Minus,Clapperboard,Play,Pause,Undo2,Redo2} from 'lucide-react'
import {active,tc,clamp,ratioSizes,primaryInput,stepSec,type Asset,type JobSpec} from '../core/model'

import {readPace,adjustPace,paceSchedule,newPacePolicy,excludeReferences,movementName,type PaceSheet,type PaceRow,type PaceSpec,type PacePin,type SelectionPreview} from '../core/pace'
import {useProject,use,set,close,call,run,running} from './store'
import {Modal,Button,Footer,Icon,Switch,NumberBox,Select,Empty,useResize,drag} from './common'
import {SourceFrame} from './frame-view'
import {clock} from './clock'
import './pace.css'

const color=(r:PaceRow)=>'rgb('+r.rgb.map(x=>Math.round(x*255)).join(',')+')'
const pad=(n:number)=>String(n).padStart(2,'0')
const joinNames={cut:'硬切',mix:'叠化',fade:'淡黑'}
type Chart={sheet:PaceSheet;pins:PacePin[]}
function ChartList({chart,index,pick,plan,assets,preview}:{preview?:SelectionPreview[];chart:Chart;index:number;pick:(k:number)=>void;plan:number[];assets:Asset[]}){
 const ref=useRef<HTMLDivElement>(null)
 const {h}=useResize(ref)
 const [sy,Y]=useState(0)
 const {sheet:{rows,fps,length},pins}=chart
 const mv=useMemo(()=>new Map(assets.map(a=>[a.id,a.name])),[assets])
 const lock=useMemo(()=>new Map(pins.map(q=>[q.row,mv.get(q.asset)])),[pins,mv])
 const first=clamp(Math.floor(sy/34)-3,0,rows.length-1)
 useLayoutEffect(()=>{
   const el=ref.current!
   if(index*34<el.scrollTop)el.scrollTop=index*34
   if((index+1)*34>el.scrollTop+el.clientHeight)el.scrollTop=(index+1)*34-el.clientHeight
 },[index,rows.length,h])
 return <div className="pace-list">
  <div className="pc-grid pc-index"><span>镜号</span><span>参考入点</span><span>镜长</span><span>画面运动</span><span>入场</span><span>成片入点</span><span>{preview?'选镜结果':'指定素材'}</span></div>
  <div className="pc-scroll" ref={ref} onScroll={e=>Y(e.currentTarget.scrollTop)}>
    <div style={{height:rows.length*34}}>{rows.slice(first,first+Math.ceil(h/34)+7).map((r,j)=>{
      const selected=preview?.[j+first],title=lock.get(j+first)||(selected?mv.get(selected.asset):'')||'自动匹配'
      const k=j+first,n=(rows[k+1]?.at??length)-r.at
      return <button key={k} aria-pressed={k===index} aria-label={'选择参考镜头 '+(k+1)} className="pc-grid" style={{top:k*34}} onClick={()=>pick(k)}>
        <span><i style={{background:color(r)}}/>{pad(k+1)}</span><time>{tc(r.at,fps)}</time><time>{n} 帧</time>
        <span>{movementName(r)}<b><em style={{width:Math.round(r.movement*100)+'%'}}/></b></span>
        <span>{k?joinNames[r.join]:'首镜'}</span><time>{plan[k]==null?'—':'F'+plan[k]}</time>
        <span className="ellipsis" title={title}>{lock.has(k)?'● ':selected?.hold?'定格 ':selected?.reuse?'复用 ':''}{title}</span>
      </button>
    })}</div>
  </div>
 </div>
}
function Rhythm({sheet,index,at,seek}:{sheet:PaceSheet;index:number;at:number;seek:(at:number)=>void}){
 const box=useRef<HTMLDivElement>(null),ref=useRef<HTMLCanvasElement>(null)
 const {w,h}=useResize(box)
 useLayoutEffect(()=>{
   if(!w||!h||!ref.current)return
   const c=ref.current,d=devicePixelRatio
   c.width=w*d;c.height=h*d
   const g=c.getContext('2d')!
   g.scale(d,d)
   for(const [j,row] of sheet.rows.entries()){
     const x=w*row.at/sheet.length,stop=w*(sheet.rows[j+1]?.at??sheet.length)/sheet.length
     g.fillStyle=color(row);g.globalAlpha=.78
     g.fillRect(x,0,Math.max(1,stop-x-1),h)
     g.globalAlpha=1;g.fillStyle='#0a12178c'
     g.fillRect(x,h*.26,stop-x,h*.74)
     g.fillStyle=index===j?'#64dfbe':'#c7d8e49c'
     g.fillRect(x,h-2-h*.58*row.movement,Math.max(1,stop-x-1),2+h*.58*row.movement)
     if(stop-x>31){g.fillStyle='#fff';g.font='11px Segoe UI';g.fillText(pad(j+1),x+6,13)}
   }
   const a=w*sheet.rows[index].at/sheet.length,b=w*(sheet.rows[index+1]?.at??sheet.length)/sheet.length
   g.strokeStyle='#76ecd1';g.lineWidth=1.5;g.strokeRect(a+.75,.75,Math.max(1,b-a-2.5),h-1.5)
 },[sheet,index,w,h])
 return <div className="pace-plot" ref={box} role="slider" tabIndex={0} aria-label="参考片帧位置" aria-valuenow={at} aria-valuemin={0} aria-valuemax={sheet.length-1}
   onKeyDown={e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();seek(at+(e.key==='ArrowRight'?1:-1)*(e.shiftKey?10:1))}}}
   onPointerDown={e=>{if(e.button)return;const bounds=box.current!.getBoundingClientRect(),p=(v:{clientX:number})=>seek(Math.floor((v.clientX-bounds.left)*sheet.length/bounds.width));p(e);drag(e,p)}}>
    <canvas ref={ref}/><i style={{left:(at+.5)*100/sheet.length+'%'}}/>
 </div>
}
function Preview({a,at,fps,other,pin,index,row,auto,tick}:{auto?:SelectionPreview;tick:number;a?:Asset;at:number;fps:number;other?:Asset;pin?:PacePin;index:number;row?:PaceRow}){
 const t=at/fps
 const view=(a:Asset|undefined,time:number,label:string)=>a?<section><SourceFrame a={a} time={time}/><b>{label}</b></section>:<section className="pc-look" style={row?{background:color(row)}:{}}>
    {row?<><strong>{movementName(row)}</strong><small>平均色 · 运动量 {Math.round(row.movement*100)}%</small></>:<small>没有关联的参考片</small>}
 </section>
 return <div className="pc-view">{view(a,t,'参考片　'+tc(at,fps))}
   {auto&&other?view(other,auto.offset+Math.min(Math.round(tick),Math.max(0,auto.length-1))/fps,'配画原片　'+auto.movement+(auto.hold?' · 定格 '+auto.hold+' 帧':auto.reuse?' · 复用':'')):pin&&other?view(other,pin.offset??0,pin.offset!=null?'指定入点　'+stepSec(pin.offset)+' 秒':'指定素材　首帧预览'):a?view(a,Math.max(0,t-1/fps),at?'前一帧　'+tc(at-1,fps):'首帧'):row&&<section className="pc-profile">
      <p>第 {pad(index+1)} 镜　亮度分布</p><div>{row.points.map((v,i)=><i key={i} style={{height:Math.round(4+v*96)+'%',background:'hsl(0 0% '+Math.round(31+v*63)+'%)'}}/>)}</div>
    </section>}</div>
}
export function PaceDesk({id}:{id?:string}){
 const p=useProject(),s=active(p),selected=use('assets'),tasks=use('tasks')
 const candidates=useMemo(()=>p.media.filter(a=>a.kind==='video'&&!a.changed&&!a.offline),[p.media])
 const [source,change]=useState(()=>candidates.find(a=>a.id===id)?.id||candidates.find(a=>a.reference)?.id||candidates.find(a=>selected.includes(a.id))?.id||candidates[0]?.id||'')
 const a=candidates.find(a=>a.id===source)
 const [pickResult,setPicks]=useState<{key:string;options:SelectionPreview[]}>(),[matching,match]=useState(false)
 const [chart,C]=useState<Chart>(),[clean,reset]=useState<PaceSheet>(),[at,A]=useState(0),[index,I]=useState(0)
 const [policy,params]=useState({...newPacePolicy}),[token,T]=useState(''),[error,E]=useState(''),[busy,B]=useState(false)
 const [target,D]=useState(0),[ratio,R]=useState(''),[movie,M]=useState(true),[caption,G]=useState(false)
 const [flags,F]=useState<PaceSpec>({match:'movement',shortage:'hold',blend:true,drive:false,silent:false,grade:0,marks:false})
 const [pool,P]=useState('all'),[after,H]=useState(''),[output,O]=useState(''),[playing,V]=useState(false)
 const [undo,U]=useState<{past:Chart[],next:Chart[]}>({past:[],next:[]})
 const task=tasks.find(t=>t.id===token)
 const alive=useRef(true),wanted=useRef('')
 const pending=!!token&&(!task||running(task))
 const frozen=busy||pending
 const inputs=useMemo(()=>{
   const skip=excludeReferences(p.media,source)
   return p.media.filter(a=>primaryInput(a)&&!skip.has(a.id))
 },[p.media,source])
 const allow=useMemo(()=>inputs.filter(a=>pool==='all'||(pool==='star'?a.starred:selected.includes(a.id))),[inputs,pool,selected])
 const visuals=useMemo(()=>allow.filter(a=>a.kind!=='audio'),[allow])
 const {sheet,pins}=chart||{sheet:undefined,pins:[] as PacePin[]}
 const row=sheet?.rows[index],pin=pins.find(x=>x.row===index),other=visuals.find(a=>a.id===pin?.asset)
 const key=useMemo(()=>JSON.stringify([chart,flags.match,flags.shortage,source,allow.map(a=>a.hash),s.fps,target,after]),[chart,flags.match,flags.shortage,source,allow,s.fps,target,after])
 const preview=pickResult?.key===key?pickResult.options:undefined
 const auto=preview?.[index]
 const end=sheet?.rows[index+1]?.at||sheet?.length||1
 const total=sheet?sheet.length/sheet.fps:0
 const plan=useMemo(()=>{
    if(!sheet)return []
    try{return paceSchedule(sheet,s.fps,target).map(r=>r.at)}catch{return []}
 },[sheet,s.fps,target])
 const missing=pins.some(q=>!visuals.some(a=>a.id===q.asset))
 const issue=sheet&&!plan.length?'目标时长太短，请延长时长或合并切点。':missing?'指定镜头不在当前素材范围。':!visuals.length?'请加入参考片之外的视频或图片。':''
 const patch=(x:Partial<PaceSpec>)=>F(old=>({...old,...x}))
 const seek=(n:number,play=false)=>{
    if(!sheet)return
    if(!play)V(false)
    const next=clamp(Math.round(n),0,sheet.length-1)
    A(next);I(Math.max(0,sheet.rows.findLastIndex(k=>k.at<=next)))
 }
 const show=(q:PaceSheet|undefined)=>{
    C(q?{sheet:q,pins:[]}:undefined);reset(q);I(0);A(0);V(false);U({past:[],next:[]});O('');E('')
 }
 const step=(next:Chart,where?:number)=>{
    if(!chart)return
    U({past:[...undo.past.slice(-38),chart],next:[]})
    reveal(next,where)
 }
 const reveal=(q:Chart,n=at)=>{
    C(q);I(Math.max(0,q.sheet.rows.findLastIndex(x=>x.at<=n)));A(n);E('');V(false)
 }
 const back=(redo=false)=>{
   if(!chart)return
   const {past,next}=undo
   const q=(redo?next:past).at(-1)
   if(!q)return
   U(redo?{past:[...past,chart],next:next.slice(0,-1)}:{past:past.slice(0,-1),next:[...next,chart]});reveal(q)
 }
 const setPin=(asset:string,offset?:number)=>{
    if(sheet)step({sheet,pins:[...pins.filter(v=>v.row!==index),...(asset?[{row:index,asset,offset}]:[])]})
 }
 const modify=(cmd:'add'|'delete'|'move'|'join',pos=at,value?:{join:PaceRow['join'],width:number})=>{
    if(!sheet)return
    try{
      const next=adjustPace(sheet,pos,cmd,index,value)
      const saved=cmd==='delete'?pins.filter(q=>q.row!==index).map(q=>q.row>index?{...q,row:q.row-1}:q):
        cmd==='add'?pins.map(q=>q.row>index?{...q,row:q.row+1}:q):pins
      step({sheet:next,pins:saved},cmd==='move'?next.rows[index].at:at)
    }catch(e){E((e as Error).message)}
 }
 const start=async()=>{
    if(!a||frozen)return
    E('');B(true);V(false)
    try{
      const t=await call<string>('pace-scan',{id:a.id,project:p.id,revision:p.revision,sequence:s.id})
      if(!alive.current)void run('task',{id:t,action:'cancel'})
      else {wanted.current=t;T(t)}
    }catch(e){E((e as Error).message)}finally{B(false)}
 }
 useEffect(()=>{
   alive.current=true;clock.stop()
   return ()=>{alive.current=false;if(wanted.current)void run('task',{id:wanted.current,action:'cancel'})}
 },[])
 useEffect(()=>{
   if(!task||running(task))return
   let live=true
   wanted.current=''
   if(task.state==='done'&&task.result?.options){
     T('');match(false)
     if(wantedMatch.current===key){setPicks({key,options:task.result.options});E('')}
     else E('范围发生变化，请重新预选。')
     return
   }
   if(task.state==='done'){
     B(true)
     call<PaceSheet>('pace-get',{id:source,key:task.result.key,policy}).then(q=>{if(live)show(q)}).catch(e=>{if(live)E(e.message)}).finally(()=>{if(live){T('');B(false)}})
   }else{T('');match(false);E(task.detail||'已取消检测')}
   return ()=>{live=false}
 },[token,task?.state])
 useEffect(()=>{
    if(!playing||!sheet)return
    let raf=0
    const stamp=performance.now(),from=at>=sheet.length-1?0:at
    const draw=(now:number)=>{
      const f=from+Math.floor((now-stamp)*sheet.fps/1000)
      seek(f,true)
      if(f>=sheet.length-1)V(false)
      else raf=requestAnimationFrame(draw)
    }
    raf=requestAnimationFrame(draw)
    return ()=>cancelAnimationFrame(raf)
 },[playing,sheet])
 const open=async()=>{
    B(true);V(false)
    try{
       const data=await call<PaceSheet|undefined>('pace-open')
       if(data){change('');show(readPace(data))}
    }catch(e){E((e as Error).message)}finally{B(false)}
 }
 const fresh=async()=>a&&sheet&&sheet!==clean?await call<PaceSheet>('pace-refine',{id:a.id,sheet}):sheet
 const wantedMatch=useRef('')
 const spec=async():Promise<JobSpec>=>({prompt:'按参考节奏表组片'+(after.trim()?'，'+after.trim():''),mode:'mix',ids:[...(a?[a.id]:[]),...allow.map(a=>a.id)],useAI:true,useCloud:false,ratio,target,export:movie,captions:caption,pace:{...flags,sheet:await fresh(),pins,source:a?.id}})
 const preselect=async()=>{
    if(!sheet||issue||frozen)return
    B(true);V(false);E('')
    try{
      const v=await spec()
      wantedMatch.current=key
      const id=await call<string>('pace-pick',{spec:v,project:p.id,revision:p.revision,sequence:s.id})
      if(alive.current){wanted.current=id;T(id);match(true)}
      else void run('task',{id,action:'cancel'})
    }catch(e){E((e as Error).message)}finally{B(false)}
 }
 const save=async()=>{
    if(!sheet)return
    B(true)
    try{O(await call<string>('pace-save',{sheet:await fresh(),project:p.id}))}catch(e){E((e as Error).message)}finally{B(false)}
 }
 const submit=async()=>{
    if(!sheet||issue||frozen)return
    B(true);E('');V(false)
    try{
       const job=await spec()
       await call('agent-plan',job)
       const progress=await call<string>('agent',job)
       if(progress){close();set({right:'agent',progress})}
    }catch(e){E((e as Error).message)}finally{B(false)}
 }
 const now=sheet?Math.round((target||total)*s.fps):0

 return <Modal title="参照剪辑" wide="pace-desk" heading={<span className="pc-local">仅本机 · 不使用参考片的画面和声音</span>}
   footer={<Footer ok={movie?'剪辑、复检并导出':'生成新时间线'} onOK={submit} busy={frozen} disabled={!sheet||!!issue}
    left={<><Switch checked={movie} onChange={M}>导出成片</Switch>{sheet&&<span className="pc-sum">{sheet.rows.length} 镜　{tc(now,s.fps)}　{now} 帧</span>}{output&&<button className="link" onClick={()=>run('reveal',{file:output})}>查看已保存的节奏表</button>}</>}/>}>
  <div className="pc-top">
    <span>参考片</span>
    <Select className="grow" disabled={frozen} value={source} label="参考视频" items={[[ '',sheet&&!source?'外部节奏表':'请选择视频'],...candidates.map(v=>[v.id,(v.reference?'[仅作参考] ':'')+v.name] as [string,string])]} onChange={id=>{change(id);show(undefined)}}/>
    <Button disabled={frozen||!a} onClick={start} icon={ScanLine} className={sheet?'':'primary'}>{sheet&&a?'重新检测':'分析切点'}</Button>
    <Button disabled={!sheet||!!issue||frozen} onClick={preselect} title="查看各镜头建议，不会写入时间线">{preview?'重新选镜':'预选镜头'}</Button>
    <Button icon={FileInput} disabled={frozen} onClick={open}>导入节奏表</Button>
    <Button icon={Save} disabled={frozen||!sheet} title="只保存时长、切点、转场与画面统计，不含项目素材和指定入点" onClick={save}>保存节奏表</Button>
  </div>
  <div className="pc-body">
    <section className="pc-work">
      <div className="pc-options">
        {a?<><span>灵敏度</span>
          <input disabled={frozen} type="range" aria-label="检测灵敏度" value={policy.sensitivity} min={0} max={100} onChange={e=>params({...policy,sensitivity:+e.target.value})}/>
          <time>{policy.sensitivity}</time><span>最短镜头</span>
          <NumberBox label="最短镜头" unit="秒" min={.01} max={120} step={.05} value={policy.minimum} onChange={minimum=>params({...policy,minimum})} disabled={frozen}/>
          <Switch disabled={frozen} checked={policy.gradual} onChange={gradual=>params({...policy,gradual})}>检测渐变</Switch></>:<span>导入的节奏表不含参考画面、声音、素材路径和镜头指派。</span>}
        <span className="grow"/>
        <Icon icon={Undo2} disabled={!undo.past.length||frozen} title="撤销节奏表修改" onClick={()=>back()}/>
        <Icon icon={Redo2} disabled={!undo.next.length||frozen} title="重做节奏表修改" onClick={()=>back(true)}/>
        <Icon icon={RotateCcw} disabled={!sheet||!clean||frozen} title="还原全部切点和指派" onClick={()=>clean&&step({sheet:clean,pins:[]},0)}/>
      </div>
      <Preview a={a} at={at} fps={sheet?.fps||s.fps} auto={auto} tick={(at-(row?.at||0))*s.fps/(sheet?.fps||s.fps)*((target||total)/Math.max(total,1e-6))} other={auto?visuals.find(a=>a.id===auto.asset):other} pin={pin} index={index} row={row}/>
      {pending?<div className="pc-progress"><p>{task?.detail||'等待测量参考片'}</p><progress max="1" value={task?.progress||0}/><button className="link" onClick={()=>run('task',{id:token,action:'cancel'})}>{matching?'停止选镜':'取消检测'}</button></div>:
       !sheet||!chart||!row?<Empty icon={Clapperboard} title={a?'从这条片子的节奏开始':'选择视频或导入节奏表'} action={a&&<Button onClick={start} disabled={frozen}>测量 {stepSec(a.duration)} 秒参考片</Button>}>
        在本机测量切点、画面运动和色调。可以先把切点改准，再由剪辑助手配画。
       </Empty>:<>
        <div className="pc-toolbar">
          <Icon icon={playing?Pause:Play} title={playing?'暂停':'预览节奏'} onClick={()=>V(!playing)}/>
          <Icon icon={ArrowLeft} title="前一帧" disabled={at<=0} onClick={()=>seek(at-1)}/>
          <Icon icon={ArrowRight} title="后一帧" disabled={at>=sheet.length-1} onClick={()=>seek(at+1)}/>
          <NumberBox label="参考位置" value={at} min={0} max={sheet.length-1} digits={0} unit="帧" onChange={n=>seek(n)}/>
          <time> / {sheet.length}</time>
          <span className="grow"/>
          <Button icon={Plus} size={13} disabled={at===row.at} onClick={()=>modify('add')}>新增切点</Button>
          <Button disabled={!index||row.at===at} onClick={()=>modify('move')}>起点移到此帧</Button>
          <Button icon={Minus} size={13} disabled={!index} onClick={()=>modify('delete')}>合并前镜</Button>
        </div>
        <Rhythm sheet={sheet} index={index} at={at} seek={seek}/>
        <ChartList preview={preview} chart={chart} index={index} pick={i=>seek(sheet.rows[i].at)} plan={plan} assets={visuals}/>
      </>}
    </section>
    <section className="pc-settings scroll">
      <div className="pc-caption"><strong>{row?'镜头 '+pad(index+1):'镜头设置'}</strong>{row&&<time>{end-row.at} 帧　{stepSec((end-row.at)/sheet!.fps)} 秒</time>}</div>
      {sheet&&row?<><div className="pc-line"><span>切点位置</span>
       <NumberBox label="切点位置" unit="帧" disabled={index===0} min={(sheet.rows[index-1]?.at??-1)+1} max={end-1} digits={0} value={row.at} onChange={pos=>modify('move',pos)}/></div>
       <div className="pc-line">
        <span>入场</span>
        <Select label="入场方式" value={row.join} disabled={!index} items={Object.entries(joinNames)} onChange={join=>modify('join',at,{join:join as PaceRow['join'],width:row.width||Math.max(1,Math.round(sheet.fps*.3))})}/>
        <NumberBox label="转场帧数" value={row.width} unit="帧" disabled={!index||row.join==='cut'} min={1} max={Math.round(sheet.fps*6)} digits={0} onChange={width=>modify('join',at,{join:row.join,width})}/>
       </div>
       <div className="pc-line"><span>指定素材</span>
        <Select label="指定素材" value={pin?.asset||''} items={[[ '','自动匹配'],...visuals.map(v=>[v.id,v.name] as [string,string])]} onChange={id=>{if(id!==pin?.asset)setPin(id)}}/>
       </div>
       {other?.kind==='video'&&<div className="pc-line">
         <Switch checked={pin?.offset!=null} onChange={v=>setPin(other.id,v?0:undefined)}>指定入点</Switch>
         <NumberBox digits={3} label="指定入点时间" value={pin?.offset||0} disabled={pin?.offset==null} step={.1} min={0} max={Math.max(0,other.duration-1/s.fps)} unit="秒" onChange={v=>setPin(other.id,v)}/>
       </div>}</>:<p>选择一行可以修改切点、转场，也可以指定要用的素材和入点。</p>}
      {auto&&<div className="pc-lock"><span className="ellipsis" title={visuals.find(v=>v.id===auto.asset)?.name}>{visuals.find(v=>v.id===auto.asset)?.name} · {stepSec(auto.offset)} 秒</span>
        <button className="link" disabled={!auto.length||!!auto.hold||auto.reuse} onClick={()=>setPin(auto.asset,auto.offset)}>固定本镜</button></div>}
      <div className="pc-caption"><strong>整片配画</strong><small>可用 {visuals.length} 份画面</small></div>
      <div className="pc-line"><span>素材范围</span><Select label="配画素材范围" value={pool} items={[['all','全部原始素材'],['selected','素材库所选'],['star','收藏夹']]} onChange={P}/></div>
      <div className="pc-line"><span>剪辑依据</span><Select label="剪辑依据" value={flags.match!} items={[['movement','运动优先'],['tone','色调优先'],['order','素材顺序']]} onChange={match=>patch({match:match as PaceSpec['match']})}/></div>
      <div className="pc-line"><span>素材不足</span><Select label="素材不足" value={flags.shortage!} items={[['hold','定格补足'],['strict','停止并提示'],['reuse','先复用再定格']]} onChange={shortage=>patch({shortage:shortage as PaceSpec['shortage']})}/></div>
      <div className="pc-line">
       <Switch checked={!!target} onChange={v=>D(v?clamp(stepSec(total)||15,.05,7200):0)}>指定总长</Switch>
       <NumberBox label="指定总时长" unit="秒" min={.05} disabled={!target} max={7200} step={.1} value={target||total} digits={3} onChange={D}/>
      </div>
      <div className="pc-line"><span>成片画幅</span><Select label="参照成片画幅" value={ratio} onChange={R} items={[[ '','工程比例'],['pair','横竖两版'],...Object.keys(ratioSizes)]}/></div>
      <div className="pc-line"><span>匹配色调</span>
       <input type="range" aria-label="色调强度" min={0} max={100} value={Math.round((flags.grade||0)*100)} onChange={e=>patch({grade:+e.target.value/100})}/>
       <time>{Math.round((flags.grade||0)*100)}%</time>
      </div>
      <div className="pc-toggle">
       <Switch checked={flags.blend} onChange={blend=>patch({blend})}>跟随转场</Switch>
       <Switch checked={flags.drive} onChange={drive=>patch({drive})}>补运镜</Switch>
       <Switch checked={flags.marks} onChange={marks=>patch({marks})}>镜号标记</Switch>
       <Switch checked={flags.silent} onChange={silent=>patch({silent})}>关闭原声</Switch>
       <Switch checked={caption} onChange={G}>对白字幕</Switch>
      </div>
      <textarea value={after} aria-label="附加剪辑要求" onChange={e=>H(e.target.value)} maxLength={2000} rows={2} placeholder="其他要求，如加旁白 → 第 2 镜加辉光"/>
      <p>镜头时长按目标总长等比换算。余量不足时会缩短转场或保留硬切。</p>
    </section>
  </div>
  {(error||issue)&&<p role="alert" className="pc-error">{error||issue}</p>}
 </Modal>
}
