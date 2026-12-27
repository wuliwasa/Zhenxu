
import React,{useState,useEffect,useMemo} from 'react'
import {Film,Check,RotateCcw,Play,Clapperboard,Layers3,FolderOpen,Trash2,Save,ArrowLeft,ChevronRight,ListVideo,Clock3,FileVideo2,ArrowUpFromLine,TriangleAlert} from 'lucide-react'
import {type OutputSettings,type Task,type Sequence,lengthOf,active,tc,clockTime,uid} from '../core/model'
import {type Preset,type BatchRequest,type BatchMode,type BatchState,type Piece,templates,presetDetail,batchTitle,queuePieces,cleanPreset} from '../core/batch'
import {use,edit,run,call,basename,fail,when,version,close,popup,toast,dirname,running} from './store'
import {Icon,Button,Modal,Field,Select,FolderPick} from './common'
import './batch.css'
const toggle=(list:string[],key:string)=>list.includes(key)?list.filter(x=>x!==key):[...list,key]
function Tick({active}:{active:boolean}){return <i className={'batch-tick'+(active?' selected':'')}>{active&&<Check size={13} strokeWidth={3}/>}</i>}
export function BatchDialog({data}:{data:{options?:OutputSettings}}){
 const snap=use('snap')!,p=snap.project,picked=use('focus')
 const base=useMemo(()=>p.sequences.filter(s=>lengthOf(s)>0),[p])
 const custom=useMemo(()=>data.options?[cleanPreset({key:'current',label:'当前导出设置',options:data.options})]:[],[data.options])
 const [saved,S]=useState<Preset[]>([]),[name,N]=useState(''),[busy,B]=useState(false)
 const [dir,D]=useState(data.options?.folder||dirname(snap.file)+'\\导出')
 const [pattern,P]=useState(batchTitle),[mode,M]=useState<BatchMode>('full')
 const [ids,I]=useState<string[]>(base.some(x=>x.id===p.active)?[p.active]:base.slice(0,1).map(x=>x.id))
 const [styles,T]=useState<string[]>([custom[0]?.key||'publish'])
 const all=[...custom,...saved,...templates]
 const [remove,U]=useState('')
 useEffect(()=>{void run<Preset[]>('export-presets').then(v=>v&&S(v))},[])
 const request:BatchRequest={sequences:mode==='selection'?[p.active]:ids,presets:all.filter(v=>styles.includes(v.key)),mode,folder:dir,pattern,selection:picked}
 let warning='',pieces:Piece[]=[]
 try{pieces=queuePieces(p,request)}catch(e){warning=(e as Error).message}
 const total=pieces.reduce((n,x)=>n+x.seconds,0)
 const submit=async()=>{
   if(!pieces.length||busy)return
   B(true)
   try{const id=await call('batch',request);popup('tasks',{id})}catch(e){fail(e)}finally{B(false)}
 }
 const change=async(key='')=>{
    if(busy)return
    B(true)
    try{
      const v:Preset[]=await call('export-preset',key?{remove:key}:{add:{...custom[0],label:name.trim()}})
      U('');S(v)
      if(!key){N('');T([...styles.filter(k=>k!=='current'),v[0].key])}
      else T(styles.filter(x=>x!==key))
    }catch(e){fail(e)}finally{B(false)}
 }
 const ranges:[BatchMode,string][]=[['full','整条时间线'],['points','各自的出入点'],['marks','按普通标记分段'],['shots','按主画面逐镜头']]
 if(picked.length)ranges.push(['selection','当前所选各片段'])
 return <Modal title="批量导出" wide="batch-box" heading={<small>{version(p.revision)} · {p.name.slice(0,38)}</small>}
  footer={<>
   <Button icon={ArrowLeft} onClick={()=>popup('export',{options:data.options})}>单项导出</Button>
   <span className="grow"/><small>按顺序渲染，在任务中心查看进度和继续未完成项</small>
   <Button disabled={!pieces.length||busy} className="primary" icon={ArrowUpFromLine} onClick={submit}>开始导出 {pieces.length} 项</Button>
  </>}>
  <div className="queue-layout">
   <section>
    <div className="between"><h3><Clapperboard size={16}/>时间线</h3><button className="link" disabled={mode==='selection'} onClick={()=>I(ids.length===base.length?[]:base.map(s=>s.id))}>{ids.length===base.length?'清空':'全选'}</button></div>
    <Select label="批量导出范围" items={ranges} value={mode} onChange={v=>M(v as BatchMode)}/>
    <small>{{full:'包含从第一帧到最后一帧的可见合成和声音。',points:'未设入点或出点时采用对应首尾帧。',marks:'从第一帧开始，在未解决的普通标记处切分。',shots:'按最下方有效画面轨切点取合成画面及声音。',selection:'按已选片段区间输出，重合的区间只导出一次。'}[mode]}</small>
    <div className="scroll q-choices">
    {base.map(s=><button key={s.id} disabled={mode==='selection'} className="q-item" aria-pressed={request.sequences.includes(s.id)} onClick={()=>I(toggle(ids,s.id))}>
     <Tick active={request.sequences.includes(s.id)}/><div className="grow"><b className="ellipsis">{s.name}</b><small>{tc(lengthOf(s),s.fps)} · {s.w} × {s.h}</small></div>
    </button>)}
    {!base.length&&<p className="warn-note">没有包含片段的时间线。</p>}
    </div>
   </section>
   <section>
    <div className="between"><h3><Layers3 size={16}/>交付预设</h3><small>{styles.length} 项已选</small></div>
    {custom.length>0?<div className="row tight q-save"><input aria-label="新预设名称" placeholder="保存当前设置为预设" maxLength={40} value={name} onChange={e=>N(e.target.value)}/><Icon icon={Save} title="保存当前导出预设" disabled={!name.trim()||busy} onClick={()=>change()}/></div>:<small>在单项导出里设置参数后，进入此处保存自定义预设。</small>}
    <div className="scroll q-choices">
     {all.map(v=><div className="q-cell" key={v.key}>
       <button className="q-item" aria-pressed={styles.includes(v.key)} onClick={()=>T(toggle(styles,v.key))}><Tick active={styles.includes(v.key)}/><div className="grow"><b className="ellipsis">{v.label}</b><small>{presetDetail(v.options)}</small></div></button>
       {saved.includes(v)&&(remove===v.key?<div className="row tight q-action"><button className="link" onClick={()=>change(v.key)}>移除</button><button className="link" onClick={()=>U('')}>取消</button></div>:<Icon icon={Trash2} title={'移除预设 '+v.label} onClick={()=>U(v.key)}/>)}
     </div>)}
    </div>
   </section>
   <section>
    <div className="between"><h3><ListVideo size={16}/>文件队列</h3><small>{pieces.length} 项　{clockTime(total,true)}</small></div>
    <FolderPick value={dir} onChange={D}/>
    <input aria-label="文件命名模板" placeholder={batchTitle} maxLength={120} value={pattern} onChange={e=>P(e.target.value)}/>
    <div className="q-vars">{['工程','时间线','预设','区段','编号','版本'].map(k=><button key={k} onClick={()=>P((pattern+'{'+k+'}').slice(0,120))}>{k}</button>)}<button className="link" onClick={()=>P(batchTitle)}>重置</button></div>
    {warning?<p className="warn-note">{warning}</p>:<div className="scroll q-choices">
     {pieces.map((x,i)=><div className="q-out" key={i}><time>{String(i+1).padStart(2,'0')}</time><div className="grow"><b className="ellipsis" title={x.name}>{x.name}</b><small className="ellipsis">{x.preset.options.stems?'WAV 分轨':x.preset.options.format.toUpperCase()}　F{x.lo} – F{x.hi-1}　{(x.hi-x.lo)} 帧</small></div></div>)}
    </div>}
   </section>
  </div>
 </Modal>
}
export function QueueDetails({task}:{task:Task}){
 const data=task.result?.batch as BatchState
 const [kind,K]=useState('all'),[pending,W]=useState(false)
 if(!data)return null
 const left=data.rows.filter(x=>x.state!=='done')
 const retry=async(replace=false)=>{
    if(pending)return
    W(true)
    try{
      const folder=replace?await call('choose',{path:data.folder}):data.folder
      if(!folder)return
      const id=await call('batch',{resume:task.id,folder})
      popup('tasks',{id})
    }catch(e){fail(e)}finally{W(false)}
 }
 const state={pending:'等待',running:running(task)?'进行中':'中断',failed:'失败',done:'完成'}
 return <div className="q-details">
   <div className="between"><strong>完成 {data.rows.length-left.length} / {data.rows.length}</strong><Select label="队列筛选" value={kind} onChange={K} items={[[ 'all','全部项目'],['left','未完成'],['done','已完成']]}/></div>
   {!running(task)&&left.length>0&&<div className="row"><Button disabled={pending} icon={RotateCcw} onClick={()=>retry()}>继续未完成项</Button><button disabled={pending} className="link" onClick={()=>retry(true)}>更换输出目录</button></div>}
   <div className="q-mini scroll">
    {data.rows.map((row,i)=>kind==='all'||(kind==='done')===(row.state==='done')?<div key={i} className="q-sum">
       <div className="row"><span className={'q-state '+row.state}>{state[row.state]}</span><span className="grow ellipsis" title={row.name}>{row.name}</span>
       {row.files?.[0]&&<Icon icon={FolderOpen} size={14} title="定位此项" onClick={()=>run('reveal',{file:row.files![0]})}/>}</div>
       {row.state==='failed'&&<p className="red">{row.detail}</p>}
    </div>:null)}
   </div>
 </div>
}
