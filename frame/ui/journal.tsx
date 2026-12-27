import React,{useState,useEffect,useLayoutEffect,useRef,useMemo,memo} from 'react'
import {Archive,Camera,ChevronLeft,ChevronRight,Clapperboard,Columns2,CornerDownLeft,Copy,FileClock,Focus,History,Images,LoaderCircle,Pause,Play,Plug,RefreshCw,Search,Settings2,ShieldCheck,SkipBack,SkipForward,Trash2,Volume2,VolumeX,X} from 'lucide-react'
import {tc,sizeLabel,clamp} from '../core/model'
import {type EditFrame,type RunCard,type RunDetail,type ReviewStep,recordStates,stepKinds,journalRoutes} from '../core/journal'
import {Button,Icon,Tabs,Modal} from './common'
import {call,run,fail,copyText,close,set,toast,state,use,useProject,popup,getS,gotoFrame} from './store'
import {clock,useFrame,useSpeed} from './clock'
import {mirrorOutput,unlockAudio} from './compositor'
import {JournalPointers} from './ai-pointer'
import './journal.css'

type Ledger={items:RunCard[];ignored:number;bytes:number;stills:number;enabled:boolean}
type Choice={id:string;index:number}
type Pick=(id:string,index:number,automated?:boolean)=>void
const local=(t:number,day=false)=>{
 const d=new Date(t)
 const pad=(n:number)=>String(n).padStart(2,'0')
 return (day?pad(d.getMonth()+1)+'/'+pad(d.getDate())+'  ':'')+[d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(':')
}
function rev(c:RunCard){
 return 'v'+c.before+(c.after?' → v'+c.after:'')
}
const brief=(e:any)=>String(e?.message||e).replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'').replace(/^Error: /,'').slice(0,320)
const noMedia='当前没有可播放的画面'
const dims=(step:ReviewStep)=>step.w+' × '+step.h+'  /  '+Number(step.fps.toFixed(3))+' fps'
function RunList({info,choice,pick,detail,refresh,session}:{info:Ledger;choice:Choice;pick:Pick;detail?:RunDetail;refresh:()=>void;session:RunCard[]}){
 const [text,T]=useState('')
 const top=useRef<HTMLButtonElement>(null),marker=useRef<HTMLButtonElement>(null)
 const key=text.toLocaleLowerCase().trim()
 const cards=useMemo(()=>key?info.items.filter(c=>[c.title,c.subject,c.model,rev(c),recordStates[c.state],journalRoutes[c.source],local(c.start,true),c.id].join(' ').toLocaleLowerCase().includes(key)):info.items,[info,key])
 useLayoutEffect(()=>{if(!key)top.current?.scrollIntoView({block:'nearest'})},[choice.id,key,!!detail])
 useLayoutEffect(()=>{marker.current?.scrollIntoView({block:'nearest'})},[choice.id,choice.index,!!detail])
 return <aside className="jr-runs">
   <div className="jr-head between"><strong>本工程 · {info.items.length} 次</strong><Icon title="刷新记录" size={14} icon={RefreshCw} onClick={refresh}/></div>
   <div className="jr-filter"><Search size={14}/><input type="search" value={text} placeholder="查找任务、来源或版本" aria-label="查找剪辑记录" onChange={e=>T(e.target.value)}/></div>
   <nav className="jr-cards scroll" aria-label="工程内的剪辑记录">
    {cards.map(c=><button key={c.id} className={'jr-run'+(choice.id===c.id?' chosen':'')} ref={choice.id===c.id?top:undefined} aria-current={choice.id===c.id?'true':undefined}
       onClick={()=>pick(c.id,c.count-1)} title={c.title+' · '+c.subject+' · '+local(c.start,true)}>
      <span className="between"><b className={'jr-route '+c.source}>{journalRoutes[c.source]}</b><time>{local(c.start,true)}</time></span>
      <span className="ellipsis">{c.title}</span>
      <span className="between"><small>{rev(c)}　{Math.max(0,c.count-1)} 步</small><small className={'jr-state '+c.state}>{recordStates[c.state]}</small></span>
    </button>)}
    {!cards.length&&<div className="jr-small">没有匹配的任务</div>}
    {!!info.ignored&&<div className="jr-small">跳过 {info.ignored} 条无法读取的记录</div>}
   </nav>
   {detail&&<>
    <header className="jr-head between"><strong>操作步骤</strong><small>{session.length>1?'本次连接第 '+(1+session.findIndex(c=>c.id===choice.id))+' / '+session.length+' 批':detail.steps.length+' 个节点'}</small></header>
    <nav aria-label="当前剪辑的步骤" className="jr-steps scroll">
     {detail.steps.map((st,i)=><button key={i} ref={choice.index===i?marker:undefined} aria-current={choice.index===i?'step':undefined} title={st.title+'　'+tc(st.frame,st.fps)}
       onClick={()=>pick(choice.id,i)} className={'jr-step '+st.kind+(choice.index===i?' chosen':'')}>
       <span className="jr-dot">{i===0?<CornerDownLeft size={12}/>:String(i).padStart(2,'0')}</span>
       <span><span className="ellipsis">{st.title}</span><small>{st.branch?'方案 '+(st.branch+1)+' · ':''}{stepKinds[st.kind]}　{st.revision?'v'+st.revision+'　':''}{local(st.time)}</small></span>
       {st.picture&&<Camera aria-label="已留图" size={12}/>}
     </button>)}
    </nav>
   </>}
   <div className="jr-foot between"><small title="体积只统计时间线记录">记录 {sizeLabel(info.bytes)} · {info.stills} 张图</small>
    <Icon icon={Settings2} size={15} title="留存与模型设置" onClick={()=>popup('settings',{tab:'agent'})}/></div>
 </aside>
}

const MiniRails=memo(function MiniRails({data,step,seek}:{data:EditFrame;step:ReviewStep;seek:(f:number)=>void}){
 const n=Math.max(1,step.frames)
 const [zoom,Z]=useState(1)
 const scroll=useRef<HTMLDivElement>(null),work=useRef<HTMLDivElement>(null),line=useRef<HTMLDivElement>(null)
 const row=useRef<HTMLDivElement>(null)
 const root=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>{
    const wrap=scroll.current!,content=work.current!
    const update=(force=false)=>{
       const x=Math.max(0,Math.min(step.frames-1,clock.frame))*content.clientWidth/n
       if(line.current)line.current.style.transform='translate3d('+x+'px,0,0)'
       const size=wrap.clientWidth-92
       if(zoom>1&&(force||x<wrap.scrollLeft||x>wrap.scrollLeft+size))wrap.scrollLeft=Math.max(0,x-size*.38)
    }
    const off=clock.on(()=>update())
    const obs=new ResizeObserver(()=>update());obs.observe(wrap)
    update(true)
    return ()=>{off();obs.disconnect()}
 },[data,zoom,n])
 useLayoutEffect(()=>{
   const changed=root.current?.querySelector<HTMLElement>('.jr-strip.changed,.jr-lane.changed')
   const parent=scroll.current
   if(parent)parent.scrollTop=0
   if(changed&&parent&&changed.getBoundingClientRect().bottom>parent.getBoundingClientRect().bottom)changed.scrollIntoView({block:'nearest',inline:'nearest'})
 },[data])
 const time=(e:React.PointerEvent)=>{
   const box=work.current!.getBoundingClientRect()
   seek(clamp(Math.floor(n*(e.clientX-box.x)/box.width),0,n-1))
 }
 const count=Math.min(n,Math.max(4,Math.min(60,zoom*5)))
 const tick=(i:number)=>{
   const code=tc(Math.floor(i*n/count),step.fps)
   if(n/count<step.fps)return code.slice(n/step.fps>=60?3:6)
   return code.slice(n/step.fps>=3600?0:3,code.lastIndexOf(':'))
 }
 const rows=data.tracks
 const widest=Math.max(2,Math.ceil(n/(step.fps*4)))
 const scale=Math.min(64,Math.pow(2,Math.ceil(Math.log2(widest))))
 const head=rows.findIndex(t=>t.changed||t.clips.some(c=>c.changed))
 return <section className="jr-rails" ref={root} aria-label="当前步骤的多轨时间线">
   <div className="jr-tl-head">
     <strong className="ellipsis">{step.name}</strong><span>{step.tracks} 轨　{step.clips} 段</span>
     {head!==-1&&<small><i/>本步改动</small>}
     <span className="grow"/>
     <button onClick={()=>Z(Math.max(1,zoom/2))} disabled={zoom<=1} aria-label="缩小时间线">−</button>
     <button onClick={()=>Z(1)} title="恢复全览">{zoom===1?'全览':zoom+'×'}</button>
     <button onClick={()=>Z(Math.min(scale,zoom*2))} disabled={zoom>=scale} aria-label="放大时间线">＋</button>
   </div>
   <div className="jr-lanes scroll" ref={scroll}>
    <div className="jr-desk" ref={row} style={{width:'calc((100% - 92px) * '+zoom+' + 92px)'}}
     onPointerDown={e=>{if(!data.scene||e.button||e.clientX<scroll.current!.getBoundingClientRect().left+92)return;e.currentTarget.setPointerCapture(e.pointerId);time(e)}}
     onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))time(e)}}>
      <div className="jr-rail-head"><span>轨道</span>
       <div ref={work}>{Array.from({length:count},(_,i)=><span key={i} style={{left:100*i/count+'%'}}>{tick(i)}</span>)}</div>
      </div>
      {rows.map((t,i)=><div key={i} data-jrrow={i} className={'jr-lane '+t.type+(t.changed?' changed':'')+(t.off?' off':'')}>
        <span title={t.name} className="ellipsis">{t.name}</span>
        <div>{t.clips.map(c=><span key={c.id} data-jrid={c.id} title={c.label+'  '+tc(c.start,step.fps)+' — '+tc(c.start+c.len,step.fps)}
          className={'jr-strip ellipsis'+(c.changed?' changed':'')+(c.muted?' quiet':'')} style={{left:c.start*100/n+'%',width:c.len*100/n+'%'}}>{c.label}</span>)}</div>
      </div>)}
      <div className="jr-playline" aria-hidden="true" ref={line}/>
    </div>
   </div>
 </section>
})

function CompareFrame({choice,at,step,from,dismiss}:{choice:Choice;at:number;step:ReviewStep;from:ReviewStep;dismiss:()=>void}){
 const [photos,P]=useState<{a?:string;b?:string}>(),[message,M]=useState('')
 const [split,S]=useState(50)
 const fps=step.fps
 const before=Math.round(at*from.fps/fps)
 useEffect(()=>{
   let ready=true
   const get=async(index:number,f:number,length:number)=>f<length?(await call('process-picture',{id:choice.id,index,at:f}))?.url:undefined
   void (async()=>{
      try{
        const a=await get(step.previous,before,from.frames)
        if(!ready)return
        const b=await get(choice.index,at,step.frames)
        if(ready)P({a,b})
      }catch(e){if(ready)M(brief(e))}
   })()
   return ()=>{ready=false;void run('process-stop')}
 },[choice.id,choice.index,before,at])
 const picture=(url:string|undefined,side:'before'|'after')=><div className={'jr-image '+side} style={side==='before'?{clipPath:'inset(0 '+(100-split)+'% 0 0)'}:undefined}>
  {url?<img src={url} draggable={false} alt={side==='before'?'对照的上一步画面':'本步画面'}/>:<span>此处无画面</span>}
 </div>
 return <div className="jr-comparison">
   {photos?<>{picture(photos.b,'after')}{picture(photos.a,'before')}
     <div className="jr-wipe" style={{left:split+'%'}}><Columns2 size={16}/></div>
     <input type="range" min="0" max="100" value={split} aria-label="画面对照分界" onChange={e=>S(+e.target.value)}/>
     <div className="jr-tags"><span>第 {step.previous} 步　F{before}{!photos.a?'　无画面':''}</span><span>第 {choice.index} 步　F{at}</span></div>
   </>:<span className="row">{!message&&<LoaderCircle size={16} className="spin"/>}{message||'本机读取同一时刻的前后画面…'}</span>}
   <Button icon={X} onClick={dismiss}>结束对照</Button>
 </div>
}

type Evidence={url:string;text:string}
type Control={showEvidence:(picture:Evidence)=>void;choice:Choice;detail:RunDetail;data:EditFrame;step:ReviewStep;auto:boolean;duration:number;autoplay:()=>void;move:(delta:number,auto?:boolean)=>void;prev:boolean;next:boolean;stop:()=>void;speed:(n:number)=>void}
type Seek=(f:number)=>void
function Playbar({step,seek,toggle,disabled,compare}:{step:ReviewStep;seek:Seek;toggle:()=>void;disabled:boolean;compare:boolean}){
 const at=useFrame(),speed=useSpeed(),mute=use('mute')
 return <div className="jr-transport">
   <time title="播放头">{tc(at,step.fps)} <span>/ {tc(step.frames,step.fps)}</span></time>
   <div className="row">
    <Icon size={15} title="上一帧  ←" icon={SkipBack} disabled={disabled||at===0||compare} onClick={()=>seek(at-1)}/>
    <Icon size={19} className="jr-play" title={speed?'暂停画面  空格':'播放画面  空格'} icon={speed?Pause:Play} disabled={disabled||compare} onClick={toggle}/>
    <Icon size={15} title="下一帧  →" icon={SkipForward} disabled={disabled||at>=step.frames-1||compare} onClick={()=>seek(at+1)}/>
   </div>
   <div className="row"><Icon title={mute?'打开回放声音':'静音回放'} icon={mute?VolumeX:Volume2} disabled={disabled} onClick={()=>{set({mute:!mute});clock.paint()}}/><Icon size={16} title="跳到本步修改位置" icon={Focus} onClick={()=>seek(step.frame)} disabled={disabled}/></div>
 </div>
}
function Playhead({step,seek,disabled}:{step:ReviewStep;seek:Seek;disabled:boolean}){
 const at=useFrame()
 return <input className="jr-time-input" type="range" min="0" max={Math.max(0,step.frames-1)} value={Math.min(at,Math.max(0,step.frames-1))} disabled={disabled} aria-label="浏览本步画面" aria-valuetext={tc(at,step.fps)} onChange={e=>seek(+e.target.value)}/>
}
function Stage({control}:{control:Control}){
 const {choice,step,data,detail,auto,duration,move,prev,next,autoplay,stop,speed}=control
 const p=useProject()
 const canvas=useRef<HTMLCanvasElement>(null)
 const [cmp,C]=useState<number>(),[notice,N]=useState('')
 const seq=data.scene
 const usable=!!seq&&!!step.frames
 const controls=useRef(control)
 controls.current=control
 const seek=React.useCallback((f:number)=>{
    controls.current.stop();C(undefined)
    if(controls.current.data.scene)clock.seek(clamp(f,0,Math.max(0,controls.current.step.frames-1)))
 },[])
 const toggle=()=>{
    stop();C(undefined)
    if(usable){unlockAudio();clock.toggle()}
 }
 useLayoutEffect(()=>{
   if(!seq)return
   let message=''
   const proj={...p,sequences:[seq],active:seq.id,luts:{...p.luts,...data.luts}}
   const target=canvas.current!,ctx=target.getContext('2d',{alpha:false})!
   const un=mirrorOutput(src=>{
     if(state.audition?.project!==proj||state.snap?.project!==p)return
     const scale=Math.min(1,1440/src.width,1000/src.height)
     const w=Math.max(1,Math.round(src.width*scale)),h=Math.max(1,Math.round(src.height*scale))
     if(target.width!==w||target.height!==h){target.width=w;target.height=h}
     ctx.drawImage(src,0,0,w,h)
     const text=src.dataset.monitorStatus||''
     if(message!==text){message=text;N(text)}
   })
   clock.stop()
   clock.repeat=false
   set({audition:{base:p,project:proj},source:undefined,solo:[],layers:undefined,draft:undefined})
   clock.setSequence({...seq,in:undefined,out:undefined})
   clock.seek(step.frame)
   return ()=>{
     un()
     if(state.audition?.project===proj){
       clock.stop()
       set({audition:undefined})
       if(state.snap)clock.setSequence(getS())
     }
   }
 },[p,seq])
 useEffect(()=>{
   if(!auto)return
   C(undefined)
   let hold=0,finish=0,lead=0,watchdog=0,dead=false
   const advance=()=>{
     if(dead)return
     dead=true
     if(state.audition)clock.stop()
     controls.current.move(1,true)
   }
   if(usable){
     const span=Math.round(duration*step.fps)
     const from=clamp(step.frame-Math.floor(span*.28),0,Math.max(0,step.frames-span))
     const to=Math.min(step.frames-1,from+span-1)
     const wait=()=>{
       if(hold||dead)return
       hold=window.setTimeout(advance,460)
       if(clock.playing)clock.stop()
     }
     clock.seek(from)
     lead=window.setTimeout(()=>{
       if(dead||!state.audition)return
       if(step.frames>1){unlockAudio();clock.play()}else wait()
     },280)
     const changed=clock.on(()=>{if(clock.frame>=to)wait()})
     watchdog=window.setTimeout(advance,duration*1000+3900)
     return ()=>{dead=true;changed();clearTimeout(hold);clearTimeout(lead);clearTimeout(watchdog);if(clock.playing)clock.stop()}
   }else finish=window.setTimeout(advance,Math.min(duration,2)*1000)
   return ()=>{dead=true;clearTimeout(finish)}
 },[auto,seq,duration,choice.index,choice.id,p])
 useEffect(()=>{
   const keyboard=(e:KeyboardEvent)=>{
     if(document.querySelector('dialog.jr-modal dialog[open]'))return
     if(e.altKey||e.ctrlKey||e.metaKey||e.isComposing||e.defaultPrevented)return
     const node=e.target as HTMLElement
     if(node?.matches('input,textarea,select,[contenteditable=true]'))return
     if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();move(e.key==='ArrowUp'?-1:1);return}
     if(!usable||cmp!=null)return
     if(e.key===' '&&!node.closest('button')){e.preventDefault();if(!e.repeat)toggle()}
     if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();seek(clock.frame+(e.key==='ArrowRight'?1:-1)*(e.shiftKey?10:1))}
   }
   document.addEventListener('keydown',keyboard)
   return ()=>document.removeEventListener('keydown',keyboard)
 })
 const compare=()=>{
   if(cmp!=null){C(undefined);return}
   clock.stop();stop();C(clock.frame)
 }
 return <main className="jr-center">
    <div className="jr-stepbar">
      <div className="row">
       <Icon title="上一步  ↑" icon={ChevronLeft} size={17} disabled={!prev} onClick={()=>move(-1)}/>
       <span className="jr-count">{choice.index} / {detail.steps.length-1}</span>
       <Icon title="下一步  ↓" icon={ChevronRight} size={17} disabled={!next} onClick={()=>move(1)}/>
      </div>
      <strong className="ellipsis" title={step.title}>{step.title}</strong>
      <Button size={14} className={auto?'jr-stop':'primary'} icon={auto?Pause:Play} onClick={()=>{C(undefined);autoplay()}}>{auto?'暂停回放':'回放全过程'}</Button>
      <select title="每步播放时长" aria-label="每步播放时长" value={duration} onChange={e=>speed(+e.target.value)}>
        {[1,2,4,8].map(n=><option key={n} value={n}>{n} 秒</option>)}
      </select>
    </div>
    <section className="jr-monitor" aria-label="回看画面">
      {usable?<canvas ref={canvas} aria-label="当前步骤的合成预览" tabIndex={0} onClick={toggle}/>:<>
         <canvas ref={canvas} hidden/>
         {data.thumb?<img src={data.thumb} alt="当前步骤保存的回看图"/>:<div className="jr-black"><Clapperboard size={34}/><strong>{!step.frames?'空时间线':noMedia}</strong></div>}
      </>}
      {data.offline?<span className="jr-notice">{data.thumb?'保存的回看图 · ':''}{data.offline}</span>:notice&&<span className="jr-notice">{notice}</span>}
      {cmp!=null&&<CompareFrame choice={choice} step={step} from={detail.steps[step.previous]} at={cmp} dismiss={()=>C(undefined)}/>}
    </section>
    <div className="jr-spec"><span>{dims(step)}</span><span>{data.offline?'原片不可用':data.thumb?'已留图 · 实时预览':'时间线预览'}</span>
      <button title="本机读取上一步与本步同一时刻的画面" onClick={compare} disabled={!usable||step.previous<0} aria-pressed={cmp!=null}><Columns2 size={14}/>{cmp!=null?'结束对照':'前后对照'}</button>
    </div>
    <Playhead step={step} seek={seek} disabled={!usable}/>
    <Playbar step={step} seek={seek} toggle={toggle} disabled={!usable} compare={cmp!=null}/>
    <MiniRails data={data} step={step} seek={seek}/>
 </main>
}

type ReadingTab='change'|'log'|'access'
function Detail({c,remove,restore,fill,busy,tab,T,q,Q}:{tab:ReadingTab;T:(t:ReadingTab)=>void;q:string;Q:(str:string)=>void;c:Control;remove:()=>void;restore:()=>void;fill:()=>void;busy:boolean}){
 const {choice,step,detail,data}=c
 const pickAt=(f:number)=>{c.stop();clock.seek(f)}
 const item=detail.card
 const list=useRef<HTMLDivElement>(null)
 useEffect(()=>{if(list.current)list.current.scrollTop=0},[choice.id,choice.index,tab])
 const summary=useMemo<{time:number;text:string;index:number;picture?:string}[]>(()=>[...detail.steps.map((s,i)=>({time:s.time,text:'第 '+i+' 步 · '+s.title+'　'+(s.why&&s.why!==detail.brief?s.why:'')+(s.notes.length?'\n'+s.notes.join('\n'):''),index:i})),...detail.log.map(l=>({...l,index:-1}))].sort((a,b)=>a.time-b.time),[detail])
 const filtered=useMemo(()=>q.trim()?summary.filter(r=>r.text.toLowerCase().includes(q.toLowerCase().trim())):summary,[summary,q])
 const report=()=>copyText([item.title,local(item.start,true)+'  '+item.subject+'  '+rev(item)+'  '+recordStates[item.state],detail.brief,...filtered.map(r=>local(r.time)+'  '+r.text)].join('\n'))
 const live=item.state==='running'
 const warnings=detail.steps.filter((s,i)=>s.frames&&(!s.picture||i===choice.index&&!data.thumb)).length
 return <aside className="jr-facts">
   <div className="jr-source"><span className={'jr-route '+item.source}>{journalRoutes[item.source]}</span>
    <strong title={item.title}>{item.subject}</strong><small>{rev(item)}</small>
   </div>
   <Tabs small value={tab} onChange={T} items={[[ 'change','本步修改'],['log','执行记录'],['access','模型与授权']]}/>
   <div className="jr-details scroll" ref={list}>
    {detail.origin&&<p className="jr-grant">来自「{detail.origin}」，下方版本号沿用源工程。</p>}
    {item.error&&<p className="jr-warning">{recordStates[item.state]} · {item.error}</p>}
    {item.state==='preview'&&<p className="jr-warning">这次只预演了方案，工程版本没有增加。</p>}
    {tab==='change'&&<>
     <div className="jr-timestamp"><strong>{choice.index?'第 '+choice.index+' 步':'开始前'} · {stepKinds[step.kind]}</strong><time>{local(step.time)}</time></div>
     <h3>{step.title}</h3>
     <p>{step.why||detail.brief}</p>
     <dl>
       <div><dt>定位帧</dt><dd>{step.frames?'F'+step.frame+'　'+tc(step.frame,step.fps):'—'}</dd></div>
       <div><dt>时间线长度</dt><dd>{step.frames} 帧</dd></div>
       <div><dt>来源步骤</dt><dd>{step.previous<0?'工程起点':step.previous===0?'开始前':'第 '+step.previous+' 步'}</dd></div>
       <div><dt>版本</dt><dd>{step.revision?'v'+step.revision:item.state==='preview'?'预演草稿':'中间状态'}</dd></div>
     </dl>
     {!!data.changes.length&&<h4>变化明细 · {data.count}</h4>}
     {data.changes.map((n,i)=><p key={i} className="jr-item">{n}</p>)}
     {!!data.positions.length&&<h4>跳到画面</h4>}
     {data.positions.slice(0,70).map((a,i)=><button disabled={!data.scene} key={i} title={a.label} className="jr-marker" onClick={()=>pickAt(a.f)}><span>F{a.f}</span><span className="ellipsis">{a.label||'定位修改'}</span><ChevronRight size={12}/></button>)}
     {!!step.notes.length&&<h4>操作说明与复核</h4>}
     {step.notes.filter(n=>!data.changes.includes(n)).map((n,i)=><p className="jr-item" key={i}>{n}</p>)}
     {step.previous>=0&&!data.changes.length&&!step.notes.length&&<p className="jr-small">可在左侧切换步骤，或用「前后对照」复核同一时刻的画面。</p>}
    </>}
    {tab==='log'&&<>
     <p>{detail.brief}</p>
     <div className="jr-filter"><Search size={14}/><input type="search" placeholder="查操作、说明或复核项" aria-label="搜索执行记录" value={q} onChange={e=>Q(e.target.value)}/></div>
     <div className="between"><span className="subtle">{filtered.length} 条</span><button className="link" onClick={report}><Copy size={13}/> 复制记录</button></div>
     {filtered.map((line,i)=><div key={i} className="jr-entry"><time>{local(line.time)}</time>
       {line.index<0?<span>{line.text}{line.picture&&<button className="jr-evidence" title="放大取样图" onClick={()=>c.showEvidence({url:line.picture!,text:line.text})}><img src={line.picture} alt={line.text} loading="lazy"/></button>}</span>:<button className={choice.index===line.index?'selected':''} onClick={()=>c.move(line.index-choice.index)}>{line.text}</button>}</div>)}
    </>}
    {tab==='access'&&<>
      <h3>{item.subject}</h3>
      {item.source==='direct'&&<p>剪辑决定来自本次连接的客户端。帧序记录收到的操作、批注和本地结果，客户端内部的模型与用量由客户端管理。</p>}
      {item.model&&<p>配置　{item.model}</p>}
      <h4>本次授权</h4>
      {detail.scope.map((t,i)=><p className="jr-grant" key={i}><ShieldCheck size={14}/>{t}</p>)}
      {!detail.scope.length&&<p>仅在当前工程内恢复版本。</p>}
      <h4>帧序发起的语言与视觉模型请求 · {detail.requests.length}</h4>
      {!detail.requests.length&&<p>本次未记录到由帧序发出的模型请求。</p>}
      {detail.requests.map((r,i)=><div className="jr-model" key={i}>
        <div className="between"><time>{local(r.time)}</time><span className={r.ok?'accent':'red'}>{r.ok?'收到有效结果':'未取得有效结果'}</span></div>
        <strong>{r.remote?'授权服务':'本机'} · {r.model}</strong><p>{r.ms} ms　{r.images} 张图</p>
        {(r.input!=null||r.output!=null)&&<small>服务返回的令牌数　输入 {r.input??'—'}　输出 {r.output??'—'}</small>}
      </div>)}
      <h4>记录编号</h4><p className="jr-code">{item.id}</p>
    </>}
   </div>
   <div className="jr-manage">
     <div className="between"><button className="link" disabled={!warnings||live||busy||detail.steps.some(s=>s.waiting)} onClick={fill}><Images size={15}/> {detail.steps.some(s=>s.waiting)?'正在保存回看图':warnings?'补存 '+warnings+' 张回看图':'回看图已齐'}</button>
     <Icon size={15} icon={Trash2} title="移除本次记录" disabled={live||busy} onClick={remove}/></div>
     <Button icon={History} title="作为新时间线打开，保留现有版本" onClick={restore} disabled={busy||live||!data.scene}>恢复为新时间线</Button>
   </div>
 </aside>
}

export function JournalDialog({requested,follow=false,job}:{requested?:string;follow?:boolean;job?:string}){
 const [live,following]=useState(follow)
 const access=use('access'),activity=use('external')
 const [evidence,E]=useState<Evidence>()
 const followRef=useRef(live)
 followRef.current=live&&!evidence
 const p=useProject()
 const [info,L]=useState<Ledger>(),[warning,W]=useState('')
 const [choice,U]=useState<Choice>({id:requested||'',index:-1}),[changes,R]=useState(0)
 const [detail,D]=useState<RunDetail>(),[view,V]=useState<{key:string;data:EditFrame}>()
 const [problem,F]=useState(''),[auto,A]=useState(false),[duration,B]=useState(2)
 const [intent,I]=useState<'remove'|'restore'>(),[busy,S]=useState(false)
 const [tip,T]=useState('')
 const [tab,switchTab]=useState<ReadingTab>('change')
 const [search,filterLog]=useState({id:'',text:''})
 const saved=useRef({id:p.id,seq:p.active,at:clock.frame,loop:clock.repeat,solo:state.solo,mute:state.mute,source:state.source})
 const jump=useRef<{id:string;at:number}|undefined>(undefined)
 const refresh=()=>R(n=>n+1)
 const token=choice.id+'#'+choice.index+'#'+p.revision
 const record=detail?.card.id===choice.id?detail:undefined
 const step=record?.steps[choice.index]
 const data=view?.key===token?view.data:undefined
 const session=useMemo(()=>{
   const c=info?.items.find(c=>c.id===choice.id)
   if(!info||!c)return []
   return info.items.filter(d=>d.session===c.session).reverse()
 },[info,choice.id])
 const slot=session.findIndex(a=>a.id===choice.id)
 const pick:Pick=(id,index,automated=false)=>{
    if(!automated){A(false);following(false)}
    clock.stop()
    if(id!==choice.id||index!==choice.index){U({id,index});F('');I(undefined)}
 }
 const prev=choice.index>0||slot>0
 const next=!!record&&(choice.index<record.steps.length-1||slot>=0&&slot+1<session.length)
 const move=(delta:number,automated=false)=>{
   if(!record)return
   const i=choice.index+delta
   if(i<0&&slot>0){
     const prior=session[slot-1]
     pick(prior.id,prior.count-1,automated)
   }else if(i>=record.steps.length&&slot>=0&&slot+1<session.length){
     const following=session[slot+1]
     const repeat=record.card.after===following.before||record.card.before===following.before&&['note','check'].includes(step?.kind||'')
     pick(following.id,automated&&repeat&&following.count>1?1:0,automated)
   }else if(i>=0&&i<record.steps.length)pick(choice.id,i,automated)
   else{A(false);clock.stop()}
 }
 const start=()=>{
    clock.stop()
    if(auto){A(false);return}
    unlockAudio()
    following(false)
    if(!session.length)return
    pick(session[0].id,0,true);A(true)
 }
 useLayoutEffect(()=>{
    const home=saved.current
    clock.stop()
    const mute=home.mute
    return ()=>{
      void run('process-stop')
      clock.stop()
      clock.repeat=home.loop
      const snap=state.snap
      if(!snap||snap.project.id!==home.id){set({mute,audition:undefined});return}
      const same=home.seq===snap.project.active&&!jump.current
      set({audition:undefined,mute,solo:same?home.solo:[],source:same?home.source:undefined})
      clock.setSequence(getS())
      if(same)clock.seek(home.at)
      const go=jump.current
      if(go)requestAnimationFrame(()=>{if(state.snap?.project.active===go.id)gotoFrame(go.at,[])})
    }
 },[])
 useEffect(()=>{
   let timer=0
   const changed=()=>{if(!timer)timer=window.setTimeout(()=>{timer=0;refresh()},160)}
   document.addEventListener('journal-refresh',changed)
   return ()=>{clearTimeout(timer);document.removeEventListener('journal-refresh',changed)}
 },[])
 useEffect(()=>{
   let here=true
   void call<Ledger>('process-list').then(result=>{
      if(!here)return
      L(result);W('')
      U(c=>{
        const latest=job?result.items.find(x=>x.job===job):result.items[0]
        if(job&&followRef.current&&!latest)return c
        if(latest&&followRef.current){
           const index=job&&c.id===latest.id?Math.min(latest.count-1,Math.max(c.index,latest.count-8)):latest.count-1
           return {id:latest.id,index}
        }
        const seen=result.items.find(v=>v.id===c.id)
        const item=seen||result.items[0]
        return !item?{id:'',index:-1}:!seen||c.index<0||c.index>=item.count?{id:item.id,index:item.count-1}:c
      })
   }).catch(e=>{if(here){W(brief(e));A(false)}})
   return ()=>{here=false}
 },[changes,job])
 // A single transaction can publish several genuine draft steps at once.
 // Show them in order in the follow viewer, never slowing the worker down.
 useEffect(()=>{
   if(!live||!job||evidence||!data||!record||choice.index>=record.steps.length-1)return
   const timer=window.setTimeout(()=>{if(followRef.current)move(1,true)},1240)
   return ()=>clearTimeout(timer)
 },[job,live,token,!!data,record?.steps.length,evidence])
 useEffect(()=>{
   if(!info||!choice.id)return
   let here=true
   void call<RunDetail>('process-detail',{id:choice.id}).then(d=>{
     if(here){D(d);F('')}
   }).catch(e=>{if(here){D(undefined);F(brief(e));A(false)}})
   return ()=>{here=false}
 },[choice.id,info])
 useEffect(()=>{
   if(!step)return
   let here=true
   void call<EditFrame>('process-stage',choice).then(data=>{
     if(here){
       // Background stills may finish while the playhead is moving. Reuse
       // the active scene and its clock until the requested step changes.
       V(old=>old?.key===token&&old.data.scene&&data.scene?{key:token,data:{...old.data,thumb:data.thumb}}:{key:token,data});F('')
     }
   }).catch(e=>{if(here){F(brief(e));A(false)}})
   return ()=>{here=false}
 },[token,!!step,step?.picture])
 useEffect(()=>{
   if(!tip)return
   const done=window.setTimeout(()=>T(''),3800)
   return ()=>clearTimeout(done)
 },[tip])
 const ask=(action:'restore'|'remove')=>{clock.stop();A(false);following(false);I(action)}
 const act=async()=>{
    if(!record||busy||!intent)return
    S(true)
    try{
      if(intent==='restore'){
        const out=await call('process-restore',{...choice,project:p.id,revision:p.revision})
        jump.current={id:out.id,at:out.frame}
        close();toast('已新建「'+out.name+'」，原时间线仍然保留。')
      }else{
        await call('process-forget',{id:choice.id,project:p.id,confirm:true})
        I(undefined);D(undefined);refresh();T('已移除该批记录，工程版本和原片均保留')
      }
    }catch(e){I(undefined);fail(e)}finally{S(false)}
 }
 const fill=async()=>{
    try{await call('process-refill',{id:choice.id});refresh();T('已加入本机补图队列，空闲时读取原片。')}
    catch(e){fail(e)}
 }
 const watch=()=>{
   if(live){following(false);return}
   clock.stop();A(false);following(true)
   refresh()
 }
 const title=<>{live&&job&&<small className="jr-status">跟随本次剪辑</small>}{live&&!job&&access.on&&<span className="jr-status ellipsis" role="status">{activity||'等待外部指令'}</span>}{(access.on||live||info?.items.some(c=>c.state==='running'))&&<Button className={live?'jr-watch':''} aria-pressed={live} icon={live?Pause:Focus} size={14} onClick={watch}>{live?'暂停跟随':'跟随最新'}</Button>} {tip&&<span role="status" className="accent">{tip}</span>}{info&&!info.enabled&&<small className="jr-note-off">留存已关闭</small>}<small title={p.name} className="jr-project ellipsis">{p.name}　v{p.revision}</small><Button icon={FileClock} size={14} onClick={()=>popup('history')}>版本记录</Button></>
 const showEvidence=(picture:Evidence)=>{clock.stop();A(false);E(picture)}
 const c:Control|undefined=step&&record&&data?{showEvidence,detail:record,choice,data,step,auto,duration,move,autoplay:start,prev,next,stop:()=>{A(false);following(false)},speed:B}:undefined
 return <Modal title="剪辑回放" wide="jr-modal" heading={title} onCancel={()=>{if(!busy)close()}}>
   {warning?<div className="jr-blank"><Archive/><p>{warning}</p><Button onClick={refresh}>重试</Button></div>:!info?<div className="jr-blank"><LoaderCircle className="spin"/>正在读取本地记录…</div>
   :info.items.length?<div className="jr-layout">
     <RunList info={info} choice={choice} pick={pick} detail={record} refresh={refresh} session={session}/>
     {c?<>
       <Stage key={token} control={c}/>
       {!evidence&&!intent&&<JournalPointers key={'pi'+token} step={c.step} data={c.data}/>} 
       <Detail c={c} busy={busy} tab={tab} T={switchTab} q={search.id===choice.id?search.text:''} Q={text=>filterLog({id:choice.id,text})} remove={()=>ask('remove')} restore={()=>ask('restore')} fill={fill}/>
     </>:<div className="jr-blank">{problem?<><Archive/>{problem}<Button onClick={()=>{V(undefined);refresh();U({...choice,index:-1})}}>重读</Button></>:<><LoaderCircle className="spin"/>读取本步时间线…</>}</div>}
    </div>:<div className="jr-blank">
     <FileClock size={35} strokeWidth={1.35}/>
     <h2>{info.enabled?live?job?'正在准备第一步':'等待第一批剪辑操作':'这个工程还没有剪辑回放':'剪辑过程留存已关闭'}</h2>
     <p>{info.enabled?live?'剪辑助手或外部 Agent 提交步骤后会显示在这里。点击之前的步骤可以暂停跟随。':'让外部 Agent 直接剪辑，或把任务交给内置助手。这里会保存操作步骤、对应画面和时间线。':'开启后，新任务的操作和时间线会随工程保存在本机。'}</p>
     <p>之前保存的工程可以从右上角「版本记录」找回。</p>
     {!!info.ignored&&<p>有 {info.ignored} 条记录无法读取</p>}
     <div className="row"><Button icon={Settings2} onClick={()=>popup('settings',{tab:'agent'})}>留存设置</Button><Button className="primary" icon={Plug} onClick={()=>popup('external')}>连接外部 Agent</Button></div>
    </div>}
   {evidence&&<Modal title="外部 Agent 实际获取的画面" wide="jr-photo" onCancel={()=>{E(undefined);if(live)refresh()}}><img alt={evidence.text} src={evidence.url}/><p>{evidence.text}</p></Modal>}
   {intent&&record&&<Modal title={intent==='remove'?'移除这批剪辑记录？':'恢复为新时间线？'} onCancel={()=>{if(!busy)I(undefined)}} footer={<>
     <span className="grow"/><Button data-autofocus="" disabled={busy} onClick={()=>I(undefined)}>取消</Button>
     <Button disabled={busy} onClick={act} className={intent==='remove'?'danger':'primary'}>{busy?'处理中…':intent==='remove'?'移除记录':'确认恢复'}</Button></>}>
     <strong>{record.card.title}</strong>
     <p>{intent==='remove'?'删除这批操作说明、步骤时间线和已保存的回看图。工程版本、成片和原始素材仍会保留。此操作不可撤销。':'打开第 '+choice.index+' 步「'+step?.title+'」的独立副本。新时间线可以继续编辑，当前版本仍会保留。'}</p>
    </Modal>}
 </Modal>
}
