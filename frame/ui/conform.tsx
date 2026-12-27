
import React,{useEffect,useState,useRef} from 'react'
import {ArrowLeft,ArrowRight,Check,Scan,FileSpreadsheet,LoaderCircle,LocateFixed,FolderOpen,Square,SquareCheck,Flag,SlidersHorizontal} from 'lucide-react'
import {active,clamp,tc,lengthOf,type Sequence,type Task} from '../core/model'
import {type CompareSpec,type ReturnList,type Comparison,type Difference,type Scope,kindLabel,details,differenceMark,reviewSize,checkModes,checkBounds} from '../core/conform'
import {type Region,type Inspection,full,pixelAt} from '../core/review'
import {call,run,fail,use,edit,version,toast,popup,close,gotoFrame,running} from './store'
import {Modal,Button,Icon,Switch,Select,NumberBox,Tabs,drag} from './common'
import {clock} from './clock'
import './conform.css'
type Start={draft?:CompareSpec;back?:ReturnList;asset?:string;rev?:number;at?:number;shift?:number;area?:Region;brightness?:number;job?:string}
type Change=(v:Partial<CompareSpec>)=>void
function Shot({s,spec,at,change,selected,disabled}:{s:Sequence;spec:CompareSpec;at:number;change:Change;selected?:Difference;disabled:boolean}){
 const [pics,C]=useState<Inspection>(),[busy,B]=useState(false),[error,E]=useState('')
 const [box,U]=useState<Region>()
 const el=useRef<HTMLDivElement>(null)
 const area=box||spec.area
 const {asset,baseline,subs,shift,revision}=spec
 useEffect(()=>{
   let done=false;B(true);E('')
   const timer=setTimeout(async()=>{
      try{
        const data=await call<Inspection>('inspect',{at,rev:baseline,short:350,review:{program:true,previous:asset,shiftB:shift,noCaptions:!subs}})
        if(!done)C(data)
      }catch(e){if(!done){E((e as Error).message);C(undefined)}}
      finally{if(!done)B(false)}
   },120)
   return ()=>{done=true;clearTimeout(timer)}
 },[at,baseline,asset,shift,subs,revision])
 const paint=(e:React.PointerEvent)=>{
   if(disabled||e.button!==0)return
   const r=(e.currentTarget as HTMLDivElement).getBoundingClientRect()
   const pos=(u:number,v:number)=>[clamp((u-r.left)/r.width,0,1),clamp((v-r.top)/r.height,0,1)]
   const [x,y]=pos(e.clientX,e.clientY)
   let next:Region|undefined
   drag(e,m=>{
     const [u,v]=pos(m.clientX,m.clientY)
     next=[Math.min(x,u),Math.min(y,v),Math.abs(u-x),Math.abs(v-y)]
     U(next)
   },(_,cancel)=>{
     U(undefined)
     if(cancel||!next||next[2]*r.width<3||next[3]*r.height<3)return
     change({area:next,scope:spec.scope==='all'?'inside':spec.scope})
   },'crosshair')
 }
 const highlight=selected&&selected.at===at?selected:undefined
 return <div ref={el} className={'vf-shots'+(busy?' pending':'')}>
  {[pics?.old,pics?.current].map((src,i)=><div key={i} className="vf-screen">
    <div className="between"><b>{i?'当前时间线':'对照基准'}</b><time>{tc(i?at:Math.max(0,at+shift),s.fps)}</time></div>
    <div className="vf-bed">
     <div className="vf-view" style={{aspectRatio:s.w+'/'+s.h,'--aspect':s.w/s.h} as React.CSSProperties} onPointerDown={paint}>
       {src?<img src={src} draggable={false} alt={i?'本版帧':'基准帧'}/>:!busy&&<small>{error||'当前时间无对应画面'}</small>}
       {(box||spec.scope!=='all')&&<i className={'vf-roi '+(spec.scope==='outside'?'out':'in')} style={{left:area[0]*100+'%',top:area[1]*100+'%',width:area[2]*100+'%',height:area[3]*100+'%'}}/>}
       {highlight&&<>
        <i className="vf-delta" style={{left:highlight.box[0]*100+'%',top:highlight.box[1]*100+'%',width:highlight.box[2]*100+'%',height:highlight.box[3]*100+'%'}}/>
        <i className="vf-cross" style={{left:highlight.x*100+'%',top:highlight.y*100+'%'}}/>
       </>}
     </div>
     {busy&&<LoaderCircle className="spin" size={18}/>}
    </div>
  </div>)}
 </div>
}
function Rail({result,at,jump}:{result:Comparison;at:number;jump:(f:number)=>void}){
 const {bins,start,stop,spec}=result
 const peak=spec.deep?1023:255
 return <div className="vf-rail" title="单击柱状图定位该段差异峰值" onPointerDown={e=>{
   const r=e.currentTarget.getBoundingClientRect()
   const index=clamp(Math.floor((e.clientX-r.left)/r.width*bins.length),0,bins.length-1)
   jump(bins[index].at)
 }}>
  <svg viewBox={'0 0 '+bins.length+' 36'} preserveAspectRatio="none">
  {bins.map((item,i)=>{
     const h=item.count?Math.max(4,Math.sqrt(item.peak/peak)*35):1
     return <rect key={i} x={i} width={.97} y={36-h} height={h} fill={!item.count?'#375658':item.shift?'#c69ef3':'#efb661'}/>
  })}
  </svg>
  {at>=start&&at<stop&&<i style={{left:((at-start+.5)/(stop-start))*100+'%'}}/>}
 </div>
}
const jobFor=(task:Task,p:string,s:string,rev:number)=>task.kind==='conform'&&task.state==='done'&&task.result?.spec?.id===p&&task.result.spec.sequence===s&&task.result.spec.revision===rev
export function ConformDialog({data}:{data:Start}){
 const snap=use('snap')!,p=snap.project,s=active(p),tasks=use('tasks')
 const older=snap.history.filter(x=>x.revision<p.revision)
 const clips=p.media.filter(m=>m.kind==='video'&&!m.changed&&!m.offline)
 const activeJob=tasks.find(t=>t.kind==='conform'&&running(t)&&t.checking?.id===p.id&&t.checking.sequence===s.id&&t.checking.revision===p.revision&&(!data.job||data.job===t.id))
 const previous=tasks.find(t=>jobFor(t,p.id,s.id,p.revision)&&(!data.job||data.job===t.id))
 const useLast=!!previous&&!data.draft&&(!data.asset&&!data.rev||!!data.job)
 const refId=clips.find(m=>m.id===data.asset)?.id
 const last=lengthOf(s),inPoint=s.in??0,outPoint=Math.min(last,s.out??last)
 const windowed=inPoint<outPoint&&!!(s.out!=null||s.in!=null)
 const [spec,setSpec]=useState<CompareSpec>(()=>activeJob?.checking??data.draft??(useLast?previous!.result.spec:{
   id:p.id,sequence:s.id,revision:p.revision,at:windowed?inPoint:0,stop:windowed?outPoint:last,
   asset:refId,baseline:refId?undefined:older.find(x=>x.revision===data.rev)?.revision||older[0]?.revision,
   short:540,deep:false,subs:true,epsilon:8,minimum:12,shift:data.shift||0,area:data.area||full,scope:data.area&&(data.area[2]<.9999||data.area[3]<.9999)?'inside':'all',lag:3
 }))
 const [job,J]=useState(data.job||activeJob?.id||(useLast?previous!.id:''))
 const [pending,W]=useState(false),[writing,G]=useState(false),[save,V]=useState('')
 const [at,A]=useState(clamp(data.at??clock.frame,0,Math.max(0,last-1))),[filter,F]=useState('all')
 const [selected,P]=useState<Set<number>>(new Set()),[level,B]=useState(data.brightness||1)
 const task=tasks.find(t=>t.id===job)
 const busy=pending||!!task&&running(task),stale=p.revision!==spec.revision||p.id!==spec.id||s.id!==spec.sequence
 const result:Comparison|undefined=task?.state==='done'&&task?.kind==='conform'&&task.result&&task.result.spec.id===p.id?task.result:undefined
 const visible=result?.items.filter(x=>filter==='all'||x.code===filter)||[]
 const current=result?.items.find(q=>q.at===at)
 const pick=visible.map(x=>x.at),marked=result?.items.filter(q=>selected.has(q.at))||[]
 const change:Change=patch=>{J('');V('');setSpec({...spec,...patch});P(new Set());F('all')}
 const jump=(i:number)=>A(clamp(i,0,Math.max(0,last-1)))
 useEffect(()=>{
    if(result){
      setSpec(result.spec)
      const back=data.back?.job===task?.id?data.back:undefined
      if(back){F(back.filter);P(new Set(back.selected));A(back.at);return}
      const item=(data.job===task?.id?result.items.find(q=>data.at===q.at):undefined)||result.items[0]
      if(item){P(new Set([item.at]));A(item.at)}else A(result.start)
    }
 },[task?.id,task?.state])
 const {w,h}=reviewSize(s,spec.short)
 const {total}=checkBounds(w,h,spec.area,spec.scope)
 const mode=spec.asset?'media':'history'
 const valid=!!(spec.asset||spec.baseline)&&total>=spec.minimum&&spec.stop>spec.at&&!!last&&!stale
 const check=async()=>{
    if(!valid||busy)return
    W(true);V('');P(new Set());F('all')
    try{const token=await run<string>('conform',spec);if(token)J(token)}
    finally{W(false)}
 }
 const write=async()=>{
   if(!result||!marked.length||writing||stale)return
   G(true)
   const marks=marked.map(d=>differenceMark(result,d,level))
   const fresh=marks.filter(m=>!s.marks.some(q=>q.frame===m.frame&&m.text===q.text&&q.review?.baseline===m.review.baseline&&q.review?.previous===m.review.previous))
   try{
     if(fresh.length){
       const ok=await edit('验版差异 · 加入复核清单',fresh.map(m=>({op:'marker',...m})))
       if(!ok)return
     }
     close();gotoFrame(marks[0].frame)
     toast('已加入 '+fresh.length+' 个差异标记。Ctrl F 可查看或批量导出对照图。')
   }finally{G(false)}
 }
 const back=(at:number):ReturnList|undefined=>job?{job,selected:[...selected],filter,at}:undefined
 const inspect=()=>{
    const mark=result&&current?differenceMark(result,current,level):{frame:at,review:{previous:spec.asset,shiftB:spec.shift,baseline:spec.baseline,brightness:level,program:true,noCaptions:!spec.subs,meter:spec.deep?5:undefined}}
    popup('compare',{mark,rev:spec.baseline,conform:back(at)})
 }
 const exportTable=async()=>{const file=await run<string>('conform-table',{job});if(file)V(file)}
 const toggle=(i:number)=>P(prev=>{const out=new Set(prev);if(out.has(i))out.delete(i);else out.add(i);return out})
 const all=pick.length&&pick.every(i=>selected.has(i))
 return <Modal title="逐帧验版" wide="vf-check" heading={<small className="ellipsis">{s.name}　{version(spec.revision)}　·　{last} 帧</small>} footer={<>
  {busy?<><LoaderCircle size={16} className="spin"/><progress max={1} value={task?.progress||0}/><span>{task?.detail||'正在准备'}</span></>:
    <><Button icon={Scan} disabled={!last||stale} onClick={inspect}>三栏复核</Button>
      {result&&<>{save?<button className="link" onClick={()=>run('reveal',{file:save})}><FolderOpen size={14}/>定位差异表</button>:<Button disabled={stale} icon={FileSpreadsheet} onClick={exportTable}>保存 CSV</Button>}
      <Select label="复核图亮度" value={level} onChange={v=>B(+v)} items={[[1,'原亮度'],[1.5,'1.5×'],[2.35,'2.35×'],[4,'4×']]}/></>}
    </>}
  <span className="grow"/>
  {busy?<><Button onClick={close}>后台检查</Button><Button disabled={pending} onClick={()=>run('task',{id:job,action:'cancel'})}>取消检查</Button></>:
    <>{!!result?.items.length&&<Button icon={Flag} disabled={!marked.length||writing||stale} onClick={write}>加入复核清单 · {marked.length}</Button>}
    <Button className="primary" icon={Scan} disabled={!valid||writing} onClick={check}>{result?'重新验版':'开始验版'}</Button></>}
 </>}>
  <div className="vf-layout">
   <fieldset disabled={busy||writing} className="vf-options scroll">
    <h4>对照基准</h4>
    <Tabs small value={mode} items={[[ 'history','历史版本' ],['media','已导入视频']]} onChange={m=>{
      if(m==='media'&&!clips.length){toast('请先导入用作基准的视频',true);return}
      change({asset:m==='media'?clips[0].id:undefined,baseline:m==='history'?older[0]?.revision:undefined,shift:0})
    }}/>
    {mode==='media'?<Select label="验版视频" value={spec.asset!} onChange={asset=>change({asset})} items={clips.map(m=>[m.id,m.name])}/>:<Select label="验版历史" value={spec.baseline||0} onChange={n=>change({baseline:+n})} items={older.length?older.map(x=>[x.revision,version(x.revision)+' · '+x.label]):[[0,'还没有早期版本']]}/>}
    <div className="between"><span>基准时间偏移</span><NumberBox label="基准时间偏移" value={spec.shift} unit="帧" digits={0} min={-12000000} max={12000000} onChange={shift=>change({shift})}/></div>
    <small>按时间线帧号检查，正值向后取。只比较共同时间范围。视频按比例适配画框。</small>
    <h4 className="between"><span>时间范围</span><button className="link" onClick={()=>change({at:0,stop:last})}>全片</button>{windowed&&<button className="link" onClick={()=>change({at:inPoint,stop:outPoint})}>入出点</button>}</h4>
    <div className="between"><NumberBox label="验版首帧" value={spec.at} min={0} max={spec.stop-1} digits={0} onChange={at=>{change({at});jump(at)}}/><span>至</span><NumberBox label="验版尾帧" value={spec.stop-1} min={spec.at} max={Math.max(spec.at,last-1)} digits={0} onChange={n=>{change({stop:n+1});jump(n)}}/></div>
    <small>DI 从 0 计数，含尾帧。共 {spec.stop-spec.at} 帧。</small>
    <h4 className="between"><span>检查范围</span><button className="link" onClick={()=>change({scope:'all',area:full})}>重置选框</button></h4>
    <Select label="检查区域" value={spec.scope} onChange={v=>change({scope:v as Scope})} items={Object.entries(checkModes)}/>
    <small>{spec.scope==='all'?'拖动画面画框。只查框外可以跳过已知改动。':spec.scope==='outside'?'蓝框内的变化会忽略。拖动画面重画范围。':'只统计蓝框内像素。拖动画面重画范围。'}</small>
    <div className="between"><span>分析尺寸</span><Select label="验版精度" value={spec.short} onChange={v=>change({short:+v})} items={[[270,'快速 270p'],[540,'常规 540p'],[720,'720p'],[1080,'1080p'],[0,'原画 ≤ 4K']]}/></div>
    <div className="between"><Switch checked={spec.deep} onChange={deep=>change({deep,epsilon:deep?Math.min(1023,spec.epsilon*4):Math.floor(spec.epsilon/4)})}>10 位</Switch>
    <Switch checked={spec.subs} onChange={subs=>change({subs})}>包含对白字幕</Switch></div>
    <div className="between"><span>色值容差</span><NumberBox label="色值容差" value={spec.epsilon} digits={0} min={0} max={spec.deep?1023:255} onChange={epsilon=>change({epsilon})}/></div>
    <div className="between"><span>至少变化</span><NumberBox label="最少变化像素" value={spec.minimum} digits={0} unit="px" min={1} max={16777216} onChange={minimum=>change({minimum})}/></div>
    <div className="between"><span>排查时间错位</span><Select label="错位搜索" value={spec.lag} onChange={v=>change({lag:+v})} items={[[0,'关闭'],[1,'±1 帧'],[3,'±3 帧'],[6,'±6 帧']]}/></div>
    <small>{w} × {h}　·　{spec.deep?10:8} 位 Rec.709。任一 Y′、Cb、Cr 分量绝对差大于容差才计数。精查小亮点建议原画、10 位、最少 1 px。</small>
   </fieldset>
   <section className="vf-work">
    <Shot s={s} spec={spec} change={change} at={at} disabled={busy} selected={current}/>
    <div className="vf-time row">
      <Icon icon={ArrowLeft} title="验版上一帧" disabled={!at} onClick={()=>jump(at-1)} size={15}/>
      <span className="tc">{tc(at,s.fps)}</span>
      <Icon icon={ArrowRight} title="验版下一帧" disabled={at>=last-1} onClick={()=>jump(at+1)} size={15}/>
      <input className="grow" type="range" min="0" max={Math.max(1,last-1)} value={at} aria-label="验版帧" onChange={e=>jump(+e.target.value)}/>
      <span>DI {at}</span>
    </div>
    {stale||total<spec.minimum||task?.state==='error'?<div className="vf-issue">{stale?'时间线已改变，请重新打开验版。':total<spec.minimum?'所选区域有效像素不足。请重画选区或减少最少变化像素。':task?.detail}</div>:result?<>
      <div className="vf-stats row"><b>{result.checked} 帧已查</b><span>{result.flagged} 帧变化</span><span>{result.runs} 处差异</span><span>{result.offsets} 帧疑似错位</span><span className="grow"/><small>{result.w} × {result.h}　{(result.elapsed/1000).toFixed(2)} 秒</small></div>
      {(result.start>spec.at||result.stop<spec.stop)&&<small className="amber">基准时长不足。只检查了 DI {result.start} 至 DI {result.stop-1}。</small>}
      <Rail result={result} at={at} jump={jump}/>
      {result.items.length?<><div className="row vf-filter">
       <button className="link" onClick={()=>P(new Set(all?[...selected].filter(i=>!pick.includes(i)):[...selected,...pick]))}>{all?'取消全选':'全选列表'}</button>
       <span className="grow"/><small>黄色为变化，紫色为疑似时间偏移。{result.runs>result.items.length?'列出最高 200 处。':''}</small>
       <Select label="差异类型" value={filter} items={[['all','全部变化'],['local','局部变化'],['wide','整幅变化'],['timing','疑似错位']]} onChange={F}/>
      </div>
      <div className="vf-results scroll">
       {!visible.length&&<small>本次没有这类变化。</small>}
       {visible.map(d=><div key={d.at} className={'vf-line'+(at===d.at?' this':'')}>
         <Icon icon={selected.has(d.at)?SquareCheck:Square} active={selected.has(d.at)} title={'选择差异 DI '+d.at} onClick={()=>toggle(d.at)} size={16}/>
         <button onClick={()=>jump(d.at)} onDoubleClick={()=>popup('compare',{mark:differenceMark(result,d,level),rev:spec.baseline,conform:back(d.at)})} title="单击定位，双击三栏复核">
           <span><time>{tc(d.at,s.fps)}</time><small>DI {d.start}{d.end>d.start+1?' – '+(d.end-1):''}</small></span>
           <span><b className={d.shift?'purple':'amber'}>{kindLabel(d)}</b><small>{d.shift?'参考帧 DI '+(d.at+d.shift+spec.shift):'坐标 '+pixelAt([d.x,d.y],s.w,s.h).join(', ')}</small></span>
           <span className="ellipsis">{details(d)}</span><LocateFixed size={15}/>
         </button>
       </div>)}
      </div>
      </>:<div className="vf-blank"><Check size={23}/><b>共同范围内未发现超过门槛的变化</b><small>缩小画面和编码差异可能影响结果。换用原画和更低容差可继续检查。</small></div>}
    </>:<div className="vf-blank">{busy?<LoaderCircle className="spin" size={22}/>:<SlidersHorizontal size={23}/>}<b>{busy?'正在核对两路画面':task?.state==='cancelled'?'已取消检查':'选择基准，定位版本变化'}</b><small>逐帧比较亮度和色度，将连续变化归在一起。时间偏移通过相邻帧的亮度分布推测，正号表示基准较晚的画面更接近当前帧。请回看确认。</small></div>}
   </section>
  </div>
 </Modal>
}
