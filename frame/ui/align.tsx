import React,{useEffect,useState} from 'react'
import {AudioLines,Video,Clapperboard,CheckCircle2,AlertTriangle,LoaderCircle,ArrowDown,ArrowUp} from 'lucide-react'
import {active,clockTime,type Project,tc} from '../core/model'
import {alignItems,timing,type AlignItem,type SourceSet,type AlignResult,type CombineOptions} from '../core/align'
import {useProject,use,run,toast,close,running,set,fit} from './store'
import {Button,Icon,Modal,Footer,Switch,Select,NumberBox,Empty} from './common'
import './align.css'
export function AlignDialog({input}:{input:SourceSet}){
 const p=useProject()
 let sources:AlignItem[]
 try{sources=alignItems(p,input,true)}catch(e){return <Modal title="同步录音与机位"><Empty icon={AudioLines} title={(e as Error).message}>在素材库中按住 Ctrl 选择同一场录制的多个视频或录音，再右键选择「波形同步」。也可以选择时间线片段。</Empty></Modal>}
 return <Align input={input} p={p} sources={sources}/>
}
function Align({p,input,sources}:{p:Project;input:SourceSet;sources:AlignItem[]}){
 const s=active(p),[rev]=useState(p.revision)
 const [order,O]=useState(input.ids),[ref,R]=useState(sources.find(x=>x.c.type==='audio'&&x.a.audio)?.id||sources.find(x=>x.a.audio)?.id||input.ids[0])
 const [opts,S]=useState<CombineOptions>({common:true,drift:true,audio:ref,manual:{}})
 const [id,J]=useState(''),[manual,M]=useState(false),[loading,B]=useState(false)
 const jobs=use('tasks'),t=jobs.find(x=>x.id===id),busy=t&&running(t)
 const result=t?.result as AlignResult|undefined
 const update=(o:Partial<CombineOptions>)=>S({...opts,...o})
 const clear=()=>{if(t)void run('task',{id,action:busy?'cancel':'dismiss'});J('');M(false)}
 const cancel=()=>{clear();close()}
 const go=async(together=false)=>{
   B(true)
   try{
     const id=await run<string>('sync-sound',{sequence:s.id,revision:rev,input,reference:ref,together})
     if(id)J(id)
   }finally{B(false)}
 }
 const save=async()=>{
   B(true)
   const r=await run('sync-create',{job:id,options:{...opts,order}})
   if(r){cancel();set({source:undefined,workspace:'edit'});fit();toast('已建立同步时间线，主录音保留在独立音轨。')}
   B(false)
 }
 const inputs=order.map((id,i)=>[id,(i+1)+' · '+sources.find(x=>x.id===id)!.c.name] as [string,string]).filter(([id])=>sources.find(it=>it.id===id)!.a.audio)
 const silent=inputs.length!==order.length
 const low=!result?.simultaneous&&result?.lines.some(x=>!x.good)
 const time=result&&timing(result.lines,ref,s.fps,opts)
 const video=sources.filter(x=>x.c.type==='video').length
 const full=time?Math.max(...time.items.map(x=>x.stop))-Math.min(...time.items.map(x=>x.start)):0
 const head=time?Math.min(...time.items.map(x=>x.start)):0
 const swap=(i:number,k:number)=>{const x=[...order];[x[i],x[i+k]]=[x[i+k],x[i]];O(x)}
 return <Modal title="同步录音与机位" wide="xl" onCancel={cancel} footer={busy?<Button onClick={cancel}>停止分析</Button>:<Footer onCancel={cancel} onOK={result?save:()=>go(silent)} busy={loading} disabled={!inputs.length||rev!==p.revision||!!time&&(time.len<1||!!low&&!manual)} ok={result?'建立同步时间线':silent?'按共同起点':'按波形分析'} left={result?<Button onClick={clear}>重新选择参考</Button>:silent?<small>{inputs.length?'有无声机位，请先确认开录起点或手调补偿。':'请一同选择至少一路录音。'}</small>:<Button onClick={()=>go(true)} disabled={loading||rev!==p.revision}>按共同起点</Button>}/>}>
 <div className="form sync-controls">
  <div className="row"><span>参考录音</span><Select label="参考录音" items={inputs} value={ref} disabled={!!result||!!busy} onChange={v=>{R(v);update({audio:v})}}/>
    <div className="grow"/><span>主录音</span><Select label="主录音" value={opts.audio} items={inputs} onChange={v=>update({audio:v})}/></div>
  <div className="scroll sync-table">
   {order.map((id,i)=>{
     const item=sources.find(it=>it.id===id)!,row=result?.lines.find(x=>x.id===id),r=time?.items.find(x=>x.id===id)
     const I=item.c.type==='video'?Video:AudioLines
     return <div className="sync-item" key={id}>
      <div className="row tight"><b>{i+1}</b><I size={15}/><span className="grow ellipsis" title={item.a.path}>{item.c.name}</span>
        <Icon className="tiny" icon={ArrowUp} title="向前排列" disabled={!i} onClick={()=>swap(i,-1)}/>
        <Icon className="tiny" icon={ArrowDown} title="向后排列" disabled={i===order.length-1} onClick={()=>swap(i,1)}/></div>
      <small>{clockTime(item.duration)}　{id===ref?'参考　':''}{!item.a.audio?'无录音':id===opts.audio?'主录音':'保留静音轨'}</small>
      {result?.simultaneous?<><div className="sync-match">共同起点</div><small>手动核对</small></>:row?<><div className={'sync-match '+(row.good?'ok':'bad')} title={row.error||row.mode}>
        {row.good?<CheckCircle2 size={14}/>:<AlertTriangle size={14}/>}
        {row.good?row.mode:'需要确认'} · {Math.round(row.score*100)}%
       </div><small>{row.inverted?'极性反向　':''}{row.slope?'偏差 '+(row.slope*1e6).toFixed()+' ppm':''}</small></>:<small>{item.a.audio?item.a.acodec.toUpperCase()+'　'+item.a.rate/1000+' kHz':'无声机位'}</small>}
      {r&&<><span className="tc">{r.start>0?'+':''}{r.start.toFixed(3)} s</span>
       <NumberBox label={'手动补偿 '+(i+1)} value={opts.manual?.[id]||0} min={-Math.floor(300*s.fps)} max={Math.floor(300*s.fps)} disabled={id===ref} digits={0} unit="帧" onChange={v=>update({manual:{...opts.manual,[id]:Math.round(v)}})}/>
       <div className="sync-span">
        <i style={{left:(r.start-head)/full*100+'%',width:(r.stop-r.start)/full*100+'%',background:ref===id?'var(--mint)':'#7999df'}}/>
        {time&&time.len>0&&<span style={{left:(time.lo-head)/full*100+'%',width:(time.hi-time.lo)/full*100+'%'}}/>}
       </div></>}
     </div>
   })}
  </div>
  {busy&&<><div className="row"><LoaderCircle size={15} className="spin"/>{t.detail}</div><progress max={1} value={t.progress} style={{width:'100%'}}/></>}
  {t?.state==='error'&&<p className="red">{t.detail}</p>}
  {time?<><div className="row"><Switch checked={opts.common} onChange={v=>update({common:v})}>仅取共同时间</Switch>
   {!result?.simultaneous&&<Switch checked={opts.drift} onChange={v=>update({drift:v})}>校正设备时钟偏差</Switch>}<div className="grow"/><span className="tc">{time.len>=1?tc(time.len,s.fps):'无共同区间'}</span></div>
   {low&&<Switch checked={manual} onChange={M}>有录音未可靠匹配，已手动核准这些偏移量</Switch>}
   {video>1&&<div className="row"><Switch checked={!!opts.every} onChange={v=>update({every:v?5:undefined})}>按间隔轮换机位</Switch>
    {!!opts.every&&<NumberBox label="轮换间隔" value={opts.every} min={.35} max={3600} step={.5} unit="秒" onChange={v=>update({every:v})}/>}</div>}
  </>:null}
  <p className="hint">{video>1?'箭头调整机位顺序。建立同步时间线后可用「对话导播」按发言切机位。':'声画与各路录音分别保留。'}偏移量相对参考起点，正值表示较晚开录。主录音独立播放，其余录音静音。结果写入新时间线。</p>
  {rev!==p.revision&&<p className="red">工程已经变动，请重新选择。</p>}
 </div>
 </Modal>
}
