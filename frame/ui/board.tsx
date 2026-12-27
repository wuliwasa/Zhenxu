
import React,{useState,useRef,useMemo,useEffect} from 'react'
import {Film,FileSpreadsheet,Check,ChevronUp,ChevronDown,AlertTriangle,Clapperboard,LoaderCircle,RotateCcw,ArrowRight,Save,Search,ArrowLeft} from 'lucide-react'
import {active,tc,type Asset} from '../core/model'
import {type Match,type BoardOverride,parseBoard,matchBoard} from '../core/board'
import {useProject,use,edit,close,run,toast,popup,getP,state,set,call,url,running} from './store'
import {Icon,Button,Modal,NumberBox,Switch,Select,Field,Text,Tabs,Empty} from './common'
import './board.css'
const pageSize=50
function Poster({row}:{row:Match}){
 const a=row.asset
 const [data,D]=useState('')
 useEffect(()=>{
   let ignore=false
   D('')
   if(!a||a.changed||a.offline)return
   const tt=setTimeout(()=>{call('catalog-thumb',{id:a.id,point:row.offset}).then(uri=>{if(!ignore)D(uri)}).catch(()=>{})},125)
   return ()=>{ignore=true;clearTimeout(tt)}
 },[a?.id,a?.hash,row.offset])
 return <div className="board-image">{data?<img src={data} alt="当前镜头原帧"/>:a?<Film/>:<FileSpreadsheet/>}</div>
}
export function BoardDialog(){
 const p=useProject(),s=active(p)
 const [initial]=useState(p.revision),[overrides,D]=useState(p.board||[]),[pos,I]=useState(0),[filter,F]=useState('all'),[page,P]=useState(0)
 const [captions,C]=useState(true),[exported,V]=useState(true),[busy,H]=useState(false),[search,Q]=useState('')
 const info=use('info'),tasks=use('tasks'),isBusy=tasks.some(t=>t.kind==='agent'&&running(t))
 const video=useMemo(()=>p.media.filter(a=>a.kind!=='audio'),[p.media]),sheet=useMemo(()=>parseBoard(p.brief||''),[p.brief])
 const rows=useMemo(()=>matchBoard(sheet,video,overrides,s.fps),[sheet,video,overrides,s.fps])
 const issues=rows.filter(r=>r.problem),current=rows[pos]
 const filtered=filter==='all'?rows:issues,count=Math.max(1,Math.ceil(filtered.length/pageSize)),begin=Math.min(page,count-1)*pageSize
 const shown=filtered.slice(begin,begin+pageSize)
 const limit=issues.length>0||isBusy
 const total=rows.reduce((a,b)=>a+b.frames,0)
 if(!current)return <Modal title="分镜对位"><Empty title="没有读取到分镜表" icon={FileSpreadsheet}>表头至少要包含“镜号”或“文件名”，以及“时长”“画面”“字幕”等字段。请返回剧本面板导入表格。</Empty></Modal>
 const change=(patch:Partial<BoardOverride>)=>{
   const old=overrides.find(x=>x.index===pos)
   D([...overrides.filter(x=>x.index!==pos),{...old,...patch,index:pos}])
 }
 const save=async(start=false)=>{
   if(p.revision!==initial){toast('剧本或工程版本有变化，请重新打开',true);return}
   H(true)
   const changes=overrides.filter(x=>Object.keys(x).some(k=>k!=='index'&&(x as any)[k]!=null))
   if(JSON.stringify(changes)!==JSON.stringify(p.board||[])){
    const ok=await edit('保存分镜对位',{op:'board',rows:changes,brief:p.brief,revision:initial})
    if(!ok){H(false);return}
   }
   if(start){
    const agent=state.agent
    const ids=[...new Set(rows.map(r=>r.asset!.id))]
    const job=await run<string>('agent',{prompt:'按工程分镜表对齐镜号、时长和字幕，保留原声。',mode:'story',ids,language:state.prefs.language,captions,export:exported,useAI:true,useCloud:false,repairs:agent.repairs,budget:agent.budget})
    if(job)set({right:'agent',progress:job})
   }
   close()
 }
 const stale=initial!==p.revision
 const jump=(r:Match)=>{I(r.index);Q('')}
 const matches=video.filter(a=>a.id===current.asset?.id||!search||a.name.toLowerCase().includes(search.toLowerCase()))
 return <Modal title="分镜对位" wide="board-modal" heading={<div className="row"><small>{rows.length} 镜</small><time>{tc(total,s.fps)}</time><small className={issues.length?'board-warn':'board-ok'}>{issues.length?issues.length+' 项待核对':'全部匹配'}</small></div>}
   footer={<><Switch checked={captions} onChange={C}>生成字幕</Switch><Switch checked={exported} onChange={V}>本机导出成片</Switch><span className="grow"/>
   {stale&&<small className="red">工程已有修改，请重新打开</small>}
   <Button onClick={close}>取消</Button><Button disabled={busy||stale} onClick={()=>save()}>保存对位</Button>
   <Button className="primary" icon={busy?LoaderCircle:Clapperboard} disabled={busy||limit||stale} onClick={()=>save(true)}>保存并剪辑</Button></>}>
  <div className="board-body">
   <div className="board-matches">
    <div className="row"><Tabs small items={[[ 'all','全部镜头'],['error','只看问题']]} value={filter} onChange={v=>{F(v);P(0);if(v==='error'&&issues.length)jump(issues[0])}}/><span className="grow"/>
     <Icon title="上一页" icon={ArrowLeft} disabled={begin<=0} onClick={()=>P(begin/pageSize-1)}/><time>{begin/pageSize+1} / {count}</time><Icon title="下一页" icon={ArrowRight} disabled={begin/pageSize+1>=count} onClick={()=>P(begin/pageSize+1)}/></div>
    <div className="board-grid board-head"><span>镜号</span><span>画面与文件</span><span>入点</span><span>时长</span><span>状态</span></div>
    <div className="board-table scroll">
     {shown.map(r=><button className={'board-grid'+(r.index===pos?' chosen':'')} key={r.index} onClick={()=>jump(r)}>
      <span className="ellipsis" title={r.row.number}>{r.row.number}</span>
      <div className="board-desc"><span>{r.asset&&info[r.asset.hash]?.thumb?<img src={url(r.asset,'thumb')} loading="lazy" alt=""/>:<Film size={14}/>}</span>
       <div><b className="ellipsis">{r.asset?.name||r.row.source||'指定素材'}</b><small className="ellipsis">{r.row.shot||r.caption||r.row.note||'—'}</small></div></div>
      <time>{r.offset.toFixed(2)}</time><time>{(r.frames/s.fps).toFixed(2)}</time>
      <span className={r.problem?'board-warn':'board-ok'} title={r.problem||r.method}>{r.problem?<AlertTriangle size={12}/>:<Check size={13}/>}{r.problem?'待核对':r.method}</span>
     </button>)}
     {!shown.length&&<Empty icon={Check} title="没有待核对的镜头"/>}
    </div>
    <small>按表格行序装配。这里的修改随工程保存，原表格不变。更换剧本内容会清除当前手动对位。</small>
   </div>
   <aside key={current.index} className="board-inspect scroll form">
    <div className="between"><h3 className="ellipsis">镜头 {current.row.number}</h3><button className="link" onClick={()=>{D(overrides.filter(x=>x.index!==pos));Q('')}}>按原表重置</button></div>
    <Poster row={current}/>
    <div className="board-source"><span>原表</span>{[current.row.source,current.row.in,current.row.length,current.row.camera].filter(Boolean).join(' · ')||'按镜号匹配'}</div>
    {current.problem&&<strong className="board-warn">{current.problem}</strong>}
    {video.length>10&&<div className="search"><Search size={14}/><input value={search} onChange={e=>Q(e.target.value)} aria-label="查找分镜素材" placeholder="筛选文件名"/></div>}
    <Select label="镜头素材" value={current.asset?.id||''} items={[[ '','按原表匹配'],...matches.map(a=>[a.id,a.name] as [string,string])]} onChange={a=>change({asset:a||undefined})}/>
    <div className="board-time"><Field label="入点"><NumberBox label="镜头入点" value={current.offset} min={0} max={864000} digits={3} unit="秒" step={1/s.fps} onChange={offset=>change({offset})}/></Field><Field label="时长"><NumberBox label="镜头时长" value={current.seconds} min={1/s.fps} max={86400} unit="秒" step={1/s.fps} digits={3} onChange={seconds=>change({seconds})}/></Field></div>
    {current.asset?.kind==='video'&&<button className="link" onClick={()=>change({offset:0,seconds:current.asset!.duration})}>用整条原片 · {current.asset.duration.toFixed(2)} 秒</button>}
    <Field label="字幕"><Text multi label="本镜字幕" value={current.caption} onCommit={caption=>change({caption})} rows={2} limit={5000}/></Field>
    {current.row.shot&&<p>{current.row.shot}</p>}
   </aside>
  </div>
 </Modal>
}
