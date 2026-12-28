
import React,{useEffect,useMemo,useState} from 'react'
import {Check,Film,Monitor,Play,Undo2} from 'lucide-react'
import {active,clamp,primaryInput,ratioSizes,stepSec,tc,type JobSpec} from '../core/model'
import {arcs,arcBody,pinLabels,pinnedName,changePin,explicitCount,readArc,copyArc,arcPrompt,arcTimeline,amount,cutCount,arcWidths,type Arc} from '../core/direction'
import {durationOf,instructions} from '../agent/intents'
import {Button,Icon,Modal,NumberBox,Select,Switch,drag} from './common'
import {use,useProject,call,close,running,state,set,run,toast} from './store'
import {showPanel} from './layout'
import {clock} from './clock'
import './arc.css'
const unpack=(text:string)=>{
   try{
     const arc=readArc(instructions(text))
     if(arc)return {arc,prompt:arcBody(text)}
   }catch{}
   return {arc:copyArc(arcs[0]),prompt:text}
}
const ramp=['#66dfc2','#76c9e9','#a193f5','#f3a06d','#e1c07b']
const title=(a:Arc)=>a.beats.join(' → ')
function Shape({arc:q}:{arc:Arc}){
 const max=Math.max(...q.pace)
 return <svg viewBox="0 0 76 26" width="76" height="26" aria-hidden="true">
  {q.pace.map((v,i)=><rect key={i} x={2+15*i} width={12} height={4+v/max*17} y={22-17*v/max} rx={2} fill={ramp[i]} opacity=".8"/>)}
 </svg>
}
const safe=(v:any)=>String(v?.message||v||'').split('Error: ').at(-1)!.slice(0,230)
export function DirectionDialog(){
 const p=useProject(),s=active(p),prefs=use('prefs'),assets=use('assets'),spec=use('agent'),tasks=use('tasks')
 const [seed]=useState(()=>unpack(['auto','mix','story'].includes(spec.mode)?spec.prompt:''))
 const [q,Q]=useState(seed.arc)
 const [body,B]=useState(seed.prompt)
 const [which,H]=useState<'assist'|'chosen'|'all'>(spec.ids.length?'assist':assets.length?'chosen':'all')
 const [length,L]=useState(clamp(spec.target||durationOf(seed.prompt)||30,.1,7200))
 const [ratio,R]=useState(spec.ratio||'')
 const [captions,C]=useState(!!spec.captions&&prefs.asrReady!==false),[model,M]=useState(prefs.modelReady!==false&&spec.useAI!==false&&prefs.engine!=='fast')
 const [movie,V]=useState(!!spec.export)
 const [focus,F]=useState(0),[editing,E]=useState(false),[busy,W]=useState(false)
 const [warn,A]=useState(''),[summary,T]=useState<string[]>()
 const ids=useMemo(()=>which==='all'?[]:which==='chosen'?assets:spec.ids,[which,assets,spec.ids])
 const label=useMemo(()=>new Set(ids),[ids])
 const list=p.media.filter(a=>(label.size?label.has(a.id):primaryInput(a))&&!a.reference&&!a.offline&&!a.changed)
 const pictures=list.filter(a=>a.kind!=='audio')
 const selectable=useMemo(()=>{
    const count=new Map<string,number>()
    for(const a of pictures)count.set(a.name.toLowerCase(),1+(count.get(a.name.toLowerCase())||0))
    return pictures.filter(a=>count.get(a.name.toLowerCase())===1&&!/[「」“”"'『』‘’\n]/.test(a.name)).map(a=>[a.name,a.name] as [string,string])
 },[p,list.length,which,ids])
 const working=busy||tasks.some(v=>v.kind==='agent'&&running(v))
 const sentence=arcPrompt(q)+(body.trim()?'，'+body.trim():'')
 const j=useMemo<JobSpec>(()=>({...spec,prompt:sentence,mode:'auto',ratio,ids,target:length,pace:undefined,sendText:false,sendVision:false,useCloud:false,useAI:model,captions,export:movie,language:prefs.language,selected:[],frame:0,range:undefined}),[spec,sentence,ratio,ids,length,model,captions,movie,prefs.language])
 const invalid=sentence.length>5000?'剪辑要求过长。':which!=='all'&&!ids.length?'请先在素材库选择素材。':!pictures.length?'请先导入可用图片或视频。':''
 useEffect(()=>{
   let off=false
   T(undefined);A('')
   if(invalid)return
   const timer=window.setTimeout(async()=>{
      try{
        const r=await call<{summary:string[];modeLabel:string}>('agent-plan',j)
        if(!off){
           if(!r.modeLabel.includes('导演剪辑'))A('本要求识别为「'+r.modeLabel+'」。请将镜头修改写在 → 后，或改用剪辑助手。')
           else T(r.summary)
        }
      }catch(e){if(!off)A(safe(e))}
   },240)
   return ()=>{off=true;window.clearTimeout(timer)}
 },[j,invalid,p.revision])
 const update=(key:'weight'|'pace'|'motion',i:number,v:number)=>{const a=copyArc(q);a[key][i]=v;Q(a)}
 const apply=async(start=false)=>{
    if(state.snap?.project.id!==p.id||state.snap?.project.revision!==p.revision){toast('工程已有修改，请重新打开导演剪辑。');return}
    if(start){
       if(invalid||working||warn||!summary)return
       W(true);clock.stop()
       try{const id=await run<string>('agent',j);if(!id)return;set({progress:id})}finally{W(false)}
    }
    set({agent:j,right:'agent'});showPanel('R');close()
    if(!start)toast('节奏设置已带到剪辑助手。')
 }
 const frames=Math.max(1,Math.round(s.fps*length)),asked=explicitCount(instructions(body).split(/→|->/)[0]),n=Math.min(1200,frames,asked||cutCount(q,length))
 const times=arcTimeline(q,n,frames,s.fps),sum=amount(q.weight)
 const cumulative=q.weight.map((_,i)=>amount(q.weight.slice(0,i+1))/sum)
 const draw=(ev:React.PointerEvent,i:number)=>{
    const box=ev.currentTarget.parentElement!.getBoundingClientRect(),x=ev.clientX,pair=q.weight[i]+q.weight[i+1]
    E(true);F(i)
    drag(ev,v=>{
       const a=copyArc(q)
       a.weight[i]=clamp(Math.round(q.weight[i]+(v.clientX-x)*sum/box.width),Math.max(1,pair-100),Math.min(100,pair-1))
       a.weight[i+1]=pair-a.weight[i];Q(a)
    },(_,cancel)=>{E(false);if(cancel)Q(q)})
 }
 return <Modal title="导演剪辑" wide="arc-dialog" heading={<span className="arc-note"><Monitor size={14}/>本机选镜和复检</span>} footer={<>
    <span className={'arc-foot '+(warn||invalid?'warn':'subtle')} title={warn||invalid||summary?.join(' · ')}>{warn||invalid||summary?.filter((v,i)=>i>0).join(' · ')||'核对要求中…'}</span>
    <span className="grow"/>
    <Button onClick={close}>取消</Button><Button disabled={busy||sentence.length>5000} onClick={()=>apply()}>带到剪辑助手</Button>
    <Button icon={Play} className="primary" disabled={working||!summary||!!warn||!!invalid} onClick={()=>apply(true)}>{working?'任务执行中':movie?'剪辑并交付':'开始剪辑'}</Button>
 </>}>
 <div className="arc-dialog-body">
   <nav><div className="arc-caption">剪辑方式</div>
    {arcs.map(a=><button key={a.name} title={title(a)} aria-pressed={a.name===q.name} onClick={()=>Q(copyArc(a))}><Shape arc={a}/><strong>{a.name}</strong>{a.name===q.name&&<Check size={14}/>}</button>)}
    <p>条形越高，建议镜头越长。切换方式会重设下方参数。</p>
   </nav>
   <div className="arc-curve scroll">
    <header><strong>{q.name}</strong><span>{asked?'要求':'节奏建议 · 约'} {n} 镜</span><span className="grow"/><Button icon={Undo2} onClick={()=>Q(copyArc(arcs.find(a=>a.name===q.name)!))}>重置节奏</Button></header>
    <div className={'arc-bars'+(editing?' active':'')}>
     {q.weight.map((a,i)=><button key={i} aria-label={'查看'+q.beats[i]} aria-pressed={i===focus} onClick={()=>F(i)} style={{flex:a+' 1 0%',borderBottomColor:ramp[i]}}><span>{q.beats[i]}</span><small>{Math.round(100*a/sum)}%</small></button>)}
     {cumulative.slice(0,-1).map((v,i)=><i key={i} style={{left:v*100+'%'}} title="拖动调节相邻段落的时间占比" onPointerDown={e=>draw(e,i)}/>)}
    </div>
    <svg className="arc-shots" viewBox="0 0 800 104" preserveAspectRatio="none" role="img" aria-label="分段镜长和运动偏好">
     {[26,52,78].map(v=><path d={'M0 '+v+'H800'} key={v} stroke="#44505e" strokeDasharray="2 5"/>)}
     {times.map((v,i)=>{
        const x=800*v.first/frames,w=800*v.len/frames,h=Math.min(99,Math.sqrt(v.len/s.fps)*36)
        return <rect key={i} x={x+.35} width={Math.max(.3,w-1.2)} y={104-h} height={h} fill={ramp[v.stage]} opacity={v.stage===focus?.8:.44} onClick={()=>F(v.stage)}><title>{q.beats[v.stage]+' · '+v.len+' 帧'}</title></rect>
     })}
     <polyline stroke="#fbf3dc" opacity=".95" strokeWidth="2" fill="none" points={q.motion.map((v,i)=>((cumulative[i]+(cumulative[i-1]||0))*.5*800)+','+(98-.91*v)).join(' ')}/>
    </svg>
    <div className="arc-legend"><span>{tc(0,s.fps)}</span><span>色块为镜长，白线为运动偏好</span><span>{tc(frames,s.fps)}</span></div>
    <div className="arc-matrix">
      <b>分段</b>
      {q.beats.map((v,i)=><button key={i} aria-pressed={focus===i} style={{color:ramp[i]}} onClick={()=>F(i)}>{v}</button>)}
      {arcWidths.map(([key,name,min,max,step,unit])=><React.Fragment key={key}>
         <span>{name}</span>
         {q[key].map((value,i)=><div key={i} onFocus={()=>F(i)}><NumberBox label={q.beats[i]+name} value={value} min={min} max={max} step={step} digits={key==='pace'?2:0} onChange={v=>update(key,i,v)} unit={key==='weight'?'':unit}/></div>)}
      </React.Fragment>)}
    </div>
    <div className="arc-insight"><Film size={16}/><strong>{q.beats[focus]}</strong>
      <span>{stepSec(length*q.weight[focus]/sum)} 秒 · {times.filter(t=>t.stage===focus).length} 个建议镜头</span>
      <span className="grow"/><Switch checked={q.marks} onChange={marks=>Q({...q,marks})}>段落标记</Switch>
    </div>
    <p>拖动彩条分界或改表格。占比按五个数的相对大小换算。运动偏好越高，越倾向使用变化明显的画面。实际节奏还取决于可选素材和对白。不会为了凑时长拉慢原片。</p>
   </div>
   <section className="arc-setup scroll">
    <div className="arc-caption">任务范围</div>
    <Select label="导演选材" value={which} items={[[ 'all','原始素材'],['chosen','素材库选择 · '+assets.length],...(spec.ids.length?[[ 'assist','助手已指定 · '+spec.ids.length] as [string,string]]:[])]} onChange={v=>H(v as typeof which)}/>
    <small>{pictures.length} 份影像 · {list.length-pictures.length} 份音频</small>
    <div className="arc-spec"><span>目标时长</span><NumberBox label="导演时长" value={length} min={.1} max={7200} step={.1} digits={1} unit="秒" onChange={L}/></div>
    <div className="arc-spec"><span>画幅</span><Select label="导演画幅" value={ratio} items={[[ '','沿用工程'],['pair','横竖两版'],...Object.keys(ratioSizes)]} onChange={R}/></div>
    <details className="arc-locks" key={p.id}><summary>固定首尾镜头{pinLabels.some(key=>pinnedName(body,key))?' · 已指定':''}</summary>
      {pinLabels.map(key=>{
        const value=pinnedName(body,key)
        return <label key={key}>{key}<Select label={key} value={value} items={[[ '','自动选择'],...(!value||selectable.some(a=>a[0]===value)?[]:[[value,'请检查 · '+value] as [string,string]]),...selectable]} onChange={name=>B(changePin(body,key,name))}/></label>
      })}
      <small>固定素材后仍会选取合适的片段。同名文件请先缩小选材范围。</small>
    </details>
    <label htmlFor="arc-order">选材和剪辑要求</label>
    <textarea id="arc-order" rows={6} value={body} onChange={e=>B(e.target.value)} placeholder="开头先用有动作的镜头，保留同期声。可用 → 加后续修改。"/>
    {prefs.modelReady&&<Switch disabled={prefs.engine==='fast'} checked={model} onChange={M}>本地视觉模型</Switch>}
    {prefs.asrReady&&<Switch checked={captions} onChange={C}>识别字幕</Switch>}
    <Switch checked={movie} onChange={V}>导出成片</Switch>
    <p>随选材和画幅另建时间线。分镜表、完整拼接或旁白时间优先。可先带到助手核对交付格式。</p>
   </section>
 </div>
 </Modal>
}
