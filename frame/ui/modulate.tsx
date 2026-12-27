import React,{useRef,useState,useMemo,useEffect} from 'react'
import {Activity,Trash2,AudioLines,AlertCircle,LoaderCircle} from 'lucide-react'
import {type Project,type Sequence,clamp,mediaBy,tc} from '../core/model'
import {normal,initial,bands,axes,expression,levels,formulas,validFilter,validProgram,energy,toDb,type Program,type Filter,type Level,type Band,type Axis,type Trace} from '../core/modulate'
import {type Control,position} from '../core/control'
import {Icon,Switch,Tabs,Button,Select,NumberBox} from './common'
import {call,run,running,use} from './store'
import {clock} from './clock'
const has=(v?:string)=>!!v&&/\b(amp|sample)\b/i.test(v)
type Props={p:Project;s:Sequence;q:Control;start:number;rate:number;frame:number;revise:(changes:Partial<Control>,save?:boolean)=>void}
function Envelope({program,frame,len}:{program:Program;frame:number;len:number}){
 const data=program.signal!.data,pts=levels(program)!
 const [path,raw]=useMemo(()=>{
   const curve=(at:(i:number)=>number)=>Array.from({length:Math.min(440,pts.length)},(_,i)=>{
    const f=i/Math.max(1,Math.min(440,pts.length)-1),x=f*284,idx=Math.round(f*(pts.length-1))
    return (i?'L':'M')+x.toFixed(2)+' '+(55-at(idx)*51).toFixed(2)
   }).join('')
   return [curve(i=>pts[i]),curve(i=>parseInt(data.slice(2*i,2*i+2),16)/255)]
 },[data,pts])
 const u=frame/Math.max(1,len-1),level=energy(pts,u*(pts.length-1))
 const offset=Math.round(u*(pts.length-1))*2
 const db=toDb(parseInt(data.slice(offset,offset+2),16))
 return <div className="mod-response">
   <div className="between"><span>{db<=-95.99?'静音':db.toFixed(1)+' dBFS'}</span><b>amp　{level.toFixed(3)}</b></div>
   <svg viewBox="0 0 284 60">
    <path d="M0 5H284M0 30H284M0 55H284" stroke="#273237" strokeDasharray="2 3"/>
    <path d={raw} stroke="#6b8289" strokeWidth={1} fill="none"/>
    <path d={path+' L284 56H0Z'} fill="#21655660"/>
    <path d={path} stroke="#6ce3be" strokeWidth={1.5} fill="none"/>
    <path d={'M'+u*284+' 1v59'} stroke="#f4d264"/>
    <circle cx={u*284} cy={55-level*51} r={2.5} fill="#ffde77"/>
   </svg>
 </div>
}
export function Modulation({p,s,q,start,rate,frame,revise}:Props){
 const def=useMemo<Program>(()=>({rate:clamp(s.fps*rate,.01,100000),lines:{}}),[s.fps,rate])
 const program=q.program||def
 const [axis,A]=useState<Axis>(()=>Object.keys(program.lines)[0] as Axis||'scale')
 const [layer,L]=useState<'expr'|'audio'>(program.signal?'audio':'expr')
 const [failed,F]=useState<string>(),[fault,M]=useState(''),[message,N]=useState('')
 const active=useRef(false)
 const [filter,V]=useState<Filter>(()=>program.signal?{band:program.signal.band,low:program.signal.low,high:program.signal.high,channel:program.signal.channel}:initial)
 const [track,Y]=useState(''),[task,T]=useState('')
 const tasks=use('tasks'),t=tasks.find(row=>row.id===task)
 const choices=useMemo(()=>s.tracks.filter(t=>!t.muted&&t.type!=='text'&&t.clips.some(c=>!c.muted&&!c.freeze&&mediaBy(p,c.asset)?.audio)).map(t=>[t.id,t.name] as [string,string]),[p,s])
 const update=(changes:Partial<Program>,save=true)=>{
   const next={...program,...changes}
   if(validProgram(next)){M('');revise({program:next},save)}
   else M('表达式或声音参数超出范围')
 }
 const response=program.response||normal
 const setResponse=(changes:Partial<Level>)=>update({response:{...response,...changes}})
 const field=program.lines[axis]||''
 const writing=(value:string,a=axis,save=true)=>{
   M('');N('')
   try{
     if(value.trim())expression(value)
     const lines={...program.lines}
     if(value.trim())lines[a]=value
     else delete lines[a]
     F(undefined);update({lines},save)
   }catch(e){F(value);M((e as Error).message)}
 }
 const result=position(q,frame)
 const selected=useRef('')
 useEffect(()=>()=>{if(selected.current)void run('task',{id:selected.current,action:'cancel'})},[])
 useEffect(()=>{
   if(!t||running(t))return
   if(t.state==='done'&&t.result?.trace){
     const signal=t.result.trace as Trace
     let target=axis
     let lines=program.lines
     if(!Object.keys(lines).length){
       target='scale'
       lines={scale:formulas[0].formula}
     }
     update({signal,response,lines,off:false})
     A(target);N(Object.values(lines).some(has)?'声音曲线已接入动画':'声音曲线已读取，选择含 amp 的表达式即可联动。')
   }else M(t.detail)
   selected.current='';T('')
   void run('task',{id:t.id,action:'dismiss'})
 },[task,t?.state])
 const from=Math.round(start),to=Math.max(from+1,Math.round(start+q.len/rate))
 const analyze=async()=>{
   if(task)return
   clock.stop();M('');N('')
   try{
     const id=await call<string>('trace-level',{...filter,from,to,track,project:p.id,revision:p.revision,sequence:s.id})
     T(id);selected.current=id
   }catch(err){M((err as Error).message)}
 }
 const band=(v:Band)=>{const [,low,high]=bands[v];V({...filter,band:v,low,high})}
 const source=program.signal
 const needs=Object.values(program.lines).some(has)&&!source
 const stale=!!source&&(source.start!==from||source.data.length!==(to-from)*2||source.rate!==s.fps)
 const cancel=()=>{if(selected.current)void run('task',{id:selected.current,action:'cancel'})}
 const option=(axis:Axis)=>axes[axis]+(program.lines[axis]?'　•':'')
 return <div className="mod-space">
  <div className="between">
   <div className="mod-tabs"><button className={layer==='expr'?'active':''} onClick={()=>L('expr')}>公式</button><button className={layer==='audio'?'active':''} onClick={()=>L('audio')}>声音驱动</button></div>
   <Switch title="启用表达式" checked={!program.off} onChange={v=>update({off:!v})}>启用</Switch>
  </div>
  {source&&<Envelope program={program} frame={frame} len={q.len}/>}
  {layer==='expr'?<>
    <Select label="表达式预设" value="" items={[[ '','套用预设到对应属性'],...formulas.map((row,i)=>[i,row.name] as [number,string])]} onChange={k=>{if(!k)return;const a=formulas[+k];A(a.axis);writing(a.formula,a.axis);if(a.audio&&!source)L('audio')}}/>
    <div className="between">
     <Select label="表达式属性" value={axis} items={(Object.keys(axes) as Axis[]).map(k=>[k,option(k)])} onChange={v=>{A(v as Axis);F(undefined);M('')}}/>
     <span className="mono accent" title="表达式与关键帧的合成值">{result[axis].toFixed(4)}</span>
     <Icon icon={Trash2} title="移除此属性表达式" disabled={!field&&!failed} onClick={()=>writing('')}/>
    </div>
    <textarea aria-label="运动表达式" rows={3} className="mod-expression" spellCheck={false} maxLength={256} placeholder="value + 0.1 * sin(t * tau)" value={failed??field} onFocus={()=>active.current=false} onChange={e=>{writing(e.target.value,axis,!active.current);active.current=true}}/>
    {failed!=null&&<button className="link" onClick={()=>{F(undefined);M('')}}>恢复上次有效公式</button>}
    {needs&&<button className="link" onClick={()=>L('audio')}>先提取声音，amp 目前为 0</button>}
    <small>有效公式实时生效。value 为原动画值，t 为秒数，f 为帧号，u 为进度。位置和缩放用小数比值，旋转用度数。</small>
    <details><summary>变量和函数</summary>
      <p>x、y、scale、rotation、opacity 读取本控制层计算前的同帧值。fps 为公式帧率，duration 为秒数，pi 为圆周率，tau 为一周弧度。</p>
      <p>amp 是 0 到 1 的声音响应。sample(-3) 取响应曲线前三帧。wiggle(频率, 幅度, 种子) 在原值上平滑抖动。</p>
      <p>sin、cos、tan 接收弧度，rad 把角度转成弧度。abs、sqrt、pow、exp、floor、ceil、round、frac、noise 可组合。</p>
      <p>clamp(值, 下限, 上限)、lerp(起点, 终点, 进度)、ease(t, 开始, 结束, 起值, 终值)、choose(条件, 是, 否)。仅支持数值计算。</p>
    </details>
  </>:<>
    <div className="rig-ease"><span>音轨来源</span><Select label="音轨来源" value={track} onChange={Y} items={[[ '','总混音'],...choices]}/></div>
    <div className="rig-ease"><span>声道</span><Select label="驱动声道" value={filter.channel} onChange={v=>V({...filter,channel:v as Filter['channel']})} items={[[ 'avg','两声道平均能量'],['left','仅左声道'],['right','仅右声道']]}/></div>
    <div className="rig-ease"><span>分析频段</span><Select label="分析频段" value={filter.band} items={Object.entries(bands).map(([k,[label]])=>[k,label])} onChange={v=>band(v as Band)}/></div>
    {filter.band==='custom'&&<div className="row"><NumberBox label="下限频率" unit="Hz" value={filter.low} min={0} max={filter.high-5} onChange={v=>V({...filter,low:v})} digits={0}/><span>至</span><NumberBox label="上限频率" unit="Hz" value={filter.high} min={filter.low+5} max={24000} onChange={v=>V({...filter,high:v})} digits={0}/></div>}
    <small>{tc(Math.max(0,from),s.fps)} 起　·　{to-from} 帧　·　{((to-from)/s.fps).toFixed(2)} 秒</small>
    {task?<Button icon={LoaderCircle} onClick={cancel}>取消分析 {Math.round(100*(t?.progress||0))}%</Button>:<Button icon={AudioLines} disabled={!choices.length||!validFilter(filter)} onClick={analyze}>{source?'重新提取声音':'提取声音曲线'}</Button>}
    {!choices.length&&<small>请先加入一条未静音的声音轨或带原声的视频。</small>}
    {source?<><div className="between"><strong className="ellipsis">{source.name} · {bands[source.band][0]}</strong><Icon icon={Trash2} title="清除声音曲线" onClick={()=>update({signal:undefined})}/></div>
      {stale&&<small className="amber">控制范围已变，当前曲线按比例映射，可重新提取。</small>}
      <div className="mod-dials">
       {([['floor','起效',-96,response.ceil-1,'dB'],['ceil','满幅',response.floor+1,0,'dB'],['attack','上升',0,5000,'ms'],['release','回落',0,5000,'ms']] as const).map(([k,label,min,max,u])=><label key={k}>{label}<NumberBox value={response[k]} label={'响应'+label} min={min} max={max} unit={u} digits={0} onChange={v=>setResponse({[k]:v})}/></label>)}
      </div>
      <div className="between"><button className="link" onClick={()=>setResponse(normal)}>复位响应</button><button className="link" onClick={()=>L('expr')}>调整表达式</button></div>
      <small>绿色为音量响应，灰色为逐帧强度。工程只记录能量曲线。改动剪点、混音或频段后可重新提取。</small>
    </>:<small>如未设置公式，提取后默认随声音放大，最大增加 12%。</small>}
  </>}
  {fault&&<small className="red" role="alert">{fault}{failed!=null&&'，仍沿用上次有效公式。'}</small>}
  {message&&!fault&&<small className="accent">{message}</small>}
 </div>
}
