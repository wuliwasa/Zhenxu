
import React,{useRef,useState,useEffect,useMemo} from 'react'
import {AudioLines,Play,Pause,Scissors,ChevronLeft,ChevronRight,Trash2,Search,RotateCcw,Type,Check,Captions,Mic,LoaderCircle,AlertTriangle,Undo2,Redo2} from 'lucide-react'
import {type Asset,type Transcript,type Track,type Sequence,type Project,mediaBy,active,clamp,tc,lengthOf} from '../core/model'
import {paperTerms,paperPlan,type Term} from '../core/paper'
import {Button,Icon,Field,Select,Switch,NumberBox,Text,Empty,Modal,Footer,Tabs} from './common'
import {use,set,call,run,fail,edit,close,useProject,running,variant,url,toast,fit} from './store'
import {languages} from './library'
import './paper.css'
const size=36
function candidates(p:Project,t:Track){
 const ids=new Set(t.clips.filter(c=>!c.locked&&!c.muted&&!c.freeze&&c.asset).map(c=>c.asset!))
 return p.media.filter(a=>ids.has(a.id)&&a.audio&&!a.offline&&!a.changed)
}
export function PaperDialog(){
 const p=useProject(),s=active(p),focus=use('focus')
 const t=s.tracks.filter(t=>t.type!=='text'&&!t.muted&&!t.locked&&candidates(p,t).length>0)
 const [id,T]=useState(t.find(t=>t.clips.some(c=>focus.includes(c.id)))?.id||[...t].sort((a,b)=>b.clips.reduce((n,c)=>n+c.len,0)-a.clips.reduce((n,c)=>n+c.len,0))[0]?.id)
 const [rev]=useState(p.revision)
 if(rev!==p.revision)return <Modal title="按文字剪辑">工程已有改动，请关闭后重新打开。</Modal>
 if(!t.length)return <Modal title="按文字剪辑"><Empty title="需要人声素材" icon={Mic}>请先在未锁定的轨道上添加带声音的视频或录音，确保片段未静音。</Empty></Modal>
 const lane=t.find(x=>x.id===id)||t[0]
 return <Page key={lane.id} t={lane} tracks={t} choose={T} s={s} p={p}/>
}
type Selection={removed:Set<number>;words:Map<number,string>}
function Page({t,tracks,choose,s,p}:{t:Track;tracks:Track[];choose:(id:string)=>void;s:Sequence;p:Project}){
 const prefs=use('prefs'),tasks=use('tasks'),info=use('info')
 const sources=useMemo(()=>candidates(p,t),[p,t])
 const [job,J]=useState(''),task=tasks.find(x=>x.id===job)
 const [docs,D]=useState(new Map<string,Transcript>()),[loading,L]=useState(true),[lang,G]=useState(prefs.language)
 const [query,Q]=useState(''),[mode,M]=useState('strike'),[filter,R]=useState('all')
 const [pauses,A]=useState(false),[threshold,U]=useState(.65),[keep,K]=useState(.22),[captions,C]=useState(true)
 const [page,B]=useState(0),[correction,H]=useState(-1),[busy,F]=useState(false)
 const [playing,Y]=useState<number>(-1),[highlight,Z]=useState(-1)
 const [history,E]=useState<Selection[]>([{removed:new Set(),words:new Map()}]),[cursor,O]=useState(0)
 const changes=history[cursor],last=useRef<number|undefined>(undefined),lastPlayer=useRef<HTMLMediaElement|undefined>(undefined)
 const panel=useRef<HTMLDivElement>(null)
 const stop=()=>{const a=lastPlayer.current;if(a){lastPlayer.current=undefined;a.pause();a.removeAttribute('src');a.load()}Y(-1);Z(-1)}
 useEffect(()=>()=>stop(),[])
 useEffect(()=>{
  let live=true
  if(task&&running(task))return
  L(true)
  const load=async()=>{
    const map=new Map<string,Transcript>()
    for(const a of sources){
      const value=await call<Transcript>('words',{id:a.id})
      if(!live)return
      if(value&&Array.isArray(value.words))map.set(a.id,value)
    }
    if(live)D(map)
  }
  void load().catch(fail).finally(()=>{if(live)L(false)})
  return ()=>{live=false}
 },[sources,task?.state])
 const {terms,rows}=useMemo(()=>paperTerms(s,t,docs),[s,t,docs])
 const plan=useMemo(()=>paperPlan(s,terms,changes.removed,pauses,threshold,Math.min(keep,threshold),changes.words),[s,terms,changes,pauses,threshold,keep])
 const filtered=useMemo(()=>{
   const ask=query.trim().toLocaleLowerCase()
   return rows.filter(r=>(!ask||r.map(x=>changes.words.get(x.idx)??x.text).join('').toLocaleLowerCase().includes(ask))&&(filter==='all'||r.some(x=>filter==='low'?!x.pause&&x.conf<.55:filter==='filler'?x.filler:changes.removed.has(x.idx))))
 },[rows,changes,query,filter])
 const count=Math.max(1,Math.ceil(filtered.length/size)),start=clamp(page,0,count-1)*size
 const pageRows=filtered.slice(start,start+size)
 const gaps=terms.filter(x=>x.pause&&x.end-x.start>threshold*s.fps&&!changes.removed.has(x.idx)).length
 const hears=terms.filter(x=>!x.pause)
 const fillers=hears.filter(x=>x.filler)
 const update=(next:Partial<Selection>)=>{
   const list=history.slice(Math.max(0,cursor-38),cursor+1)
   list.push({...changes,...next});E(list);O(list.length-1);H(-1)
 }
 const mark=(set:number[],remove:boolean)=>{
   const next=new Set(changes.removed)
   for(const i of set)if(remove)next.add(i);else next.delete(i)
   update({removed:next})
 }
 const correct=(item:Term,value:string)=>{
   H(-1);const x=value.trim()
   if(!x||x===item.text.trim()&&!changes.words.has(item.idx))return
   const words=new Map(changes.words)
   if(x===item.text.trim())words.delete(item.idx);else words.set(item.idx,(item.text.match(/^\s+/)?.[0]||'')+x)
   update({words})
 }
 const toggle=(x:Term,extend:boolean)=>{
   if(mode==='fix'&&!x.pause){H(x.idx);return}
   if(mode==='play'){play([x]);return}
   let i=x.idx,j=x.idx
   if(extend&&last.current!==undefined){i=Math.min(last.current,x.idx);j=Math.max(last.current,x.idx)}
   mark(Array.from({length:j-i+1},(_,k)=>i+k),!changes.removed.has(x.idx))
   last.current=x.idx
 }
 const play=(r:Term[])=>{
   const i=r[0].idx
   const from=r[0].lo,to=r.at(-1)!.hi
   stop()
   if(playing===i)return
   const a=mediaBy(p,r[0].asset)!
   const media=new Audio()
   lastPlayer.current=media;Y(i)
   media.preload='auto'
   media.onloadedmetadata=()=>{
    if(lastPlayer.current!==media)return
    media.currentTime=Math.max(0,from-.035)
    void media.play().catch(()=>{if(lastPlayer.current===media){stop();toast('无法播放，请等待代理或检查音轨',true)}})
   }
   media.ontimeupdate=()=>{
    if(lastPlayer.current!==media)return
    if(media.currentTime>=to-.025)stop()
    else Z(r.find(x=>x.lo<=media.currentTime&&x.hi>media.currentTime)?.idx??-1)
   }
   media.onended=()=>{if(lastPlayer.current===media)stop()}
   media.onerror=()=>{if(lastPlayer.current===media){stop();toast('原声暂时无法播放',true)}}
   media.src=url(a,variant(a,info[a.hash]))
 }
 const missing=sources.filter(a=>!docs.has(a.id))
 const analyze=async()=>{
  const id=await run<string>('speech',{ids:missing.map(x=>x.id),language:lang,add:false})
  if(id)J(id)
 }
 const apply=async()=>{
   stop();F(true)
   const ok=await edit('按文字剪辑',{op:'paper',sequence:s.id,revision:p.revision,ranges:plan.ranges,captions:captions?plan.captions:undefined})
   if(ok){close();fit();set({left:'captions'});toast('文字剪辑已保存为新时间线')}
   else F(false)
 }
 const jump=(i:number)=>{B(clamp(i,0,count-1));panel.current?.scrollTo(0,0)}
 const length=lengthOf(s)
 const ready=!missing.length&&!loading&&(!task||!running(task))&&hears.length>0
 const locked=s.tracks.some(t=>t.locked||t.clips.some(c=>c.locked))
 return <Modal title="按文字剪辑" wide="paper-modal" heading={<div className="row"><small>对白来源</small><Select label="对白来源" value={t.id} disabled={cursor>0||!!(task&&running(task))} items={tracks.map((x,i)=>[x.id,(i+1)+'  ·  '+x.name])} onChange={choose}/></div>}
   footer={ready?<Footer ok="生成新时间线" onOK={apply} busy={busy} disabled={!plan.words.length||!(captions||plan.total)} left={<div className="paper-summary"><span>删去 <b>{(plan.total/s.fps).toFixed(2)} 秒</b></span><span>{plan.ranges.length} 个区间</span><span>新字幕 {captions?plan.captions.length:0} 条</span></div>}/>:<><span className="grow"/><Button onClick={close}>关闭</Button></>}>
  {!ready?<div className="paper-load">
   <div className="form">{task&&running(task)?<><LoaderCircle size={25} className="spin"/><b>{task.detail}</b><progress max="1" value={task.progress}/><Button onClick={()=>run('task',{id:task.id,action:'cancel'})}>取消识别</Button></>:loading?<span>读取对白…</span>:missing.length?<><Mic size={28}/><h3>先识别这条轨道的对白</h3>
   <small>{missing.length} 份素材需要在本机转写。关掉窗口后任务会继续，已完成的转写可重复使用。</small>
   <Select label="识别语言" value={lang} items={languages} onChange={G}/>
   <Button className="primary" onClick={analyze}>开始本地识别</Button>{task?.state==='error'&&<p className="red">{task.detail}</p>}</>:<Empty title="这条轨道没有识别到对白">可以选择其他轨道，或在素材区重新识别。</Empty>}</div>
  </div>:<div className="paper-content"><section>
   <div className="row paper-tools"><Tabs small items={[[ 'strike','划掉',Scissors],['fix','校对',Type],['play','听原声',AudioLines]]} value={mode} onChange={v=>{H(-1);M(v)}}/>
    <div className="grow"/><div className="search"><Search size={14}/><input aria-label="检索原话" value={query} placeholder="检索原话" onChange={e=>{Q(e.target.value);jump(0)}}/></div>
    <Select label="筛选对白" value={filter} items={[[ 'all','全部'],['filler','语气词'],['low','低置信度'],['cut','已划掉']]} onChange={x=>{R(x);jump(0)}}/></div>
   <div className="paper-lines scroll" ref={panel}>
    {pageRows.map(r=><article key={r[0].idx}>
      <Icon title={playing===r[0].idx?'停止播放':'听原句'} icon={playing===r[0].idx?Pause:Play} size={14} onClick={()=>play(r)}/>
      <time>{tc(r[0].start,s.fps)}</time><div className="paper-terms">
       {r.map(x=>{
        const cut=changes.removed.has(x.idx),pause=pauses&&x.pause&&x.end-x.start>threshold*s.fps
        return x.idx===correction?<input key={x.idx} aria-label="修改识别文字" autoFocus defaultValue={(changes.words.get(x.idx)??x.text).trim()} onFocus={e=>e.target.select()} maxLength={60} onBlur={e=>correct(x,e.target.value)} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape'){e.preventDefault();H(-1)}}}/>:<button key={x.idx} title={x.pause?'停顿时间':x.text+' · 置信度 '+Math.round(x.conf*100)+'%'} className={'term'+(x.pause?' gap':'')+(x.filler?' filler':'')+(x.conf<.55?' low':'')+(cut?' cut':pause?' shrink':'')+(changes.words.has(x.idx)?' corrected':'')+(x.idx===highlight?' is-speaking':'')} onClick={e=>toggle(x,e.shiftKey)}>{x.pause?((x.end-x.start)/s.fps).toFixed(2)+'s'+(pause&&!cut?' → '+Math.min(keep,threshold).toFixed(2)+'s':''):changes.words.get(x.idx)??x.text}</button>
       })}</div>
      <Icon title={r.every(x=>changes.removed.has(x.idx))?'恢复这行':'划掉这行'} icon={r.every(x=>changes.removed.has(x.idx))?RotateCcw:Trash2} size={14} onClick={()=>mark(r.map(x=>x.idx),!r.every(x=>changes.removed.has(x.idx)))}/>
    </article>)}
    {!pageRows.length&&<Empty title="没有匹配的原话"/>}
   </div>
   <div className="row paper-nav"><Icon title="撤销本页修改" icon={Undo2} disabled={cursor<=0} onClick={()=>O(cursor-1)}/><Icon title="重做文字修改" icon={Redo2} disabled={cursor>=history.length-1} onClick={()=>O(cursor+1)}/><small>{filtered.length} 行 · 单击可{mode==='strike'?'划掉或恢复，Shift 连选':mode==='fix'?'校正文字，回车保存':'听原声'}</small><span className="grow"/>
    <Icon title="上一页" icon={ChevronLeft} disabled={start===0} onClick={()=>jump(start/size-1)}/><time>{start/size+1} / {count}</time><Icon title="下一页" icon={ChevronRight} disabled={start/size+1>=count} onClick={()=>jump(start/size+1)}/></div>
  </section>
  <aside>
   <div className="between"><h3>对白整理</h3><button className="link" onClick={()=>{E([history[0]]);O(0);A(false);C(true);H(-1);last.current=undefined}}>全部还原</button></div>
   <div className="row"><span>语气词候选 {fillers.length}</span><div className="grow"/><Button className="smol" disabled={!fillers.length} onClick={()=>mark(fillers.map(x=>x.idx),true)}>划掉语气词</Button></div>
   <small>橙色下划线代表识别把握较低，建议先试听。识别到的语气词可能有实际含义。</small>
   <div className="paper-divider"/>
   <Switch checked={pauses} onChange={A}>压短停顿 · {gaps} 处</Switch>
   <div className="between"><span>超过</span><NumberBox label="停顿阈值" value={threshold} min={.2} max={60} step={.05} unit="秒" onChange={v=>{U(v);K(Math.min(v,keep))}}/></div>
   <div className="between"><span>保留</span><NumberBox label="停顿保留" value={keep} min={0} max={threshold} step={.02} unit="秒" onChange={K}/></div>
   <div className="paper-divider"/>
   <Switch checked={captions} onChange={C}>按校对结果重排字幕</Switch>
   <small>{captions?'替换新时间线中所有未锁定字幕，保留标题。':'保持已有字幕文字，可能需要手动校对。'}</small>
   <small>按对白时间同步裁切所有未锁定轨道，原时间线保留。{locked?'锁定内容的位置不变，请复核同步。':''}</small>
   {plan.total>0&&<small>配乐、叠加素材也会在相同位置裁切。</small>}
  </aside></div>}
 </Modal>
}
