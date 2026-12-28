import React,{useEffect,useRef,useState} from 'react'
import {Copy,WandSparkles,FolderOpen,FolderPlus,Clapperboard,Plus,History,Check,FileText,Music2,FolderInput,Pause,Play,RotateCcw,LoaderCircle,CircleAlert,Square,Film,SlidersHorizontal,ChevronDown} from 'lucide-react'
import {Button,Icon,Select,Switch} from './common'
import {addMusic,call,fail,run,confirmIt,toast,use,when,state,set,menu} from './store'
import {type EpisodeRow,type SeriesOptions,type SeriesState,type SeriesTick,type SeriesCard,standardSeries,seriesCounts} from '../core/series'
import {AgentPicker,ClientHelp,MusicIntake} from './agent-choice'
import {direction} from '../core/direct-review'
import {agentName,isClient} from '../core/agent-transfer'
import './series.css'

const series=<T=SeriesState>(op:string,data:object={})=>call<T>('series',{op,...data})
const labels={waiting:'待剪辑',running:'剪辑中',done:'已完成',failed:'失败',blocked:'需检查',skipped:'已跳过'}
const styles={action:'动作漫剧',cinema:'叙事留白',detail:'质感细节'}
const message=(row:EpisodeRow)=>[row.script||'无剧本',row.music||'无指定配乐',row.detail].filter(Boolean).join(' · ')
function Stamp({row,phase}:{row:EpisodeRow;phase?:SeriesState['phase']}){
 return <span className={'sr-stamp '+row.status}>{row.status==='running'?<LoaderCircle className="spin" size={14}/>:row.status==='done'?<Check size={15}/>:['failed','blocked'].includes(row.status)?<CircleAlert size={14}/>:null}{row.status==='running'&&phase?({waiting:'等待访问',preparing:'准备中',active:'已接入'}[phase]):labels[row.status]}</span>
}
function Options({options,update}:{options:SeriesOptions;update:(v:Partial<SeriesOptions>)=>void}){
 const asr=use('prefs').asrReady!==false,direct=isClient(use('agentClient'))
 return <div className="sr-options">
  {!direct&&<div className="between">风格<Select label="剪辑风格" value={options.style} onChange={v=>update({style:v as SeriesOptions['style']})} items={Object.entries(styles) as [string,string][]}/></div>}
  <div className="between">画幅<Select label="成片画幅" value={options.ratio} onChange={v=>update({ratio:v as SeriesOptions['ratio']})} items={[[ '', '跟随原片'],['16:9','横屏 16:9'],['9:16','竖屏 9:16']]}/></div>
  {!direct&&<Switch checked={options.layers} onChange={layers=>update({layers})}>分层精剪</Switch>}
  <Switch disabled={!direct&&!asr} checked={(direct||asr)&&options.captions} onChange={captions=>update({captions})}>{direct?'校对字幕':asr?'识别字幕':'识别字幕 · 未安装'}</Switch>
  <Switch checked={options.music} onChange={music=>update({music})}>自动配乐</Switch>
  {!direct&&<Switch checked={options.retry} onChange={retry=>update({retry})}>临时故障自动重试一次</Switch>}
 </div>
}
export function SeriesPage(){
 const prefs=use('prefs'),choice=use('agentClient')
 const [replaced,markReplaced]=useState(false)
 const [batch,B]=useState<SeriesState>(),[tick,T]=useState<SeriesTick>(),[pinned,P]=useState<number>(),[checked,C]=useState<number[]>([])
 const [options,O]=useState(()=>({...standardSeries})),[expanded,X]=useState(false),[busy,W]=useState(false),[drag,D]=useState(false),[ready,R]=useState(false)
 const lock=useRef(false),popup=useRef<HTMLDivElement>(null),shell=useRef<HTMLElement>(null),rowRef=useRef<HTMLDivElement>(null)
 const setBatch=(b?:SeriesState)=>{
   B(b);P(undefined);T(undefined);X(false)
   if(b){O({...b.options});C(b.rows.filter(r=>r.status==='waiting').map(r=>r.index))}
 }
 const action=async(fn:()=>Promise<void>)=>{
   if(lock.current)return
   lock.current=true;W(true)
   try{await fn()}catch(e){fail(e)}finally{lock.current=false;W(false)}
 }
 useEffect(()=>{
   let alive=true
   const changed=(e:Event)=>{
     const b=(e as CustomEvent<SeriesState>).detail
     B(b)
     if(!b.rows.some(r=>r.status==='running'))T(undefined)
   }
   const stage=(e:Event)=>{
     const next=(e as CustomEvent<SeriesTick>).detail
     T(prev=>prev?.id===next.id&&prev?.index===next.index&&!next.image?{...next,image:prev.image}:next)
   }
   document.addEventListener('series-state',changed);document.addEventListener('series-tick',stage)
   void series<{batch?:SeriesState;tick?:SeriesTick}>('state',{empty:true}).then(data=>{
      if(alive){setBatch(data.batch);T(data.tick)}
   }).catch(fail).finally(()=>{if(alive)R(true)})
   return ()=>{alive=false;document.removeEventListener('series-state',changed);document.removeEventListener('series-tick',stage)}
 },[])
 useEffect(()=>{
   if(!expanded)return
   const outside=(e:PointerEvent)=>{if(!popup.current?.contains(e.target as Node))X(false)}
   const exit=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();X(false)}}
   document.addEventListener('pointerdown',outside);document.addEventListener('keydown',exit)
   return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',exit)}
 },[expanded])
 const live=batch?.status==='running'||batch?.status==='stopping',draft=batch?.status==='draft'
 const canChange=!!batch&&!live&&(draft||batch.rows.some(r=>['waiting','failed','blocked'].includes(r.status)))
 const client=!batch||canChange?choice:batch.client||'local',direct=isClient(client),name=direct?agentName(client):'本机剪辑'
 const waiting=direct&&live&&batch?.phase!=='active',stopping=batch?.status==='stopping'
 const rows=batch?.rows||[],active=rows.find(r=>r.status==='running')
 const current=(pinned===undefined?undefined:rows[pinned])||active||rows.find(r=>r.status==='done')||rows.find(r=>r.status!=='skipped')||rows[0]
 const progress=active&&tick?.index===active.index&&batch?.id===tick.id?tick:undefined
 const counts=seriesCounts(rows),canPick=rows.filter(r=>r.status==='waiting'),problems=counts.failed+counts.blocked
 useEffect(()=>{if(current&&(!draft||pinned!==undefined))rowRef.current?.scrollIntoView({block:'nearest'})},[current?.index,pinned])
 const scan=(source?:string)=>action(async()=>{
   if(live)return
   const path=source||await call<string|undefined>('choose',{path:batch?.source||prefs.directory})
   if(!path)return
   setBatch(await series('scan',{source:path,options}))
 })
 const command=(op:string,data:object={})=>action(async()=>{
    const result=await series(op,{id:batch?.id,client,prior:batch?.client,...data})
    if(['copy','start','resume','retry'].includes(op))markReplaced(false)
    if(op==='copy'){toast('已重新复制任务，请在 '+name+' 聊天框粘贴发送');return}
    if(['new','load'].includes(op))setBatch(result)
    else {if(!['pause','stop'].includes(op))P(undefined);B(result)}
 })
 const start=()=>command('start',{indices:checked,options:{...options,captions:(direct||prefs.asrReady!==false)&&options.captions}})
 const stop=()=>confirmIt('停止本次剪辑',(direct?'将立即断开本集的外部连接。':'')+'已完成的集数和工程都会保留。下次继续时，可更换剪辑方式，未完成的这一集会从头重剪。',()=>void command('stop'),'停止剪辑')
 const open=async(create=false)=>action(async()=>{
   set({focusOnOpen:true})
   try{
     const ok=create?await call('create',{name:'AI 剪辑',w:1920,h:1080,fps:30,direct:false}):await call('open')
     if(!ok)set({focusOnOpen:false})
   }catch(e){set({focusOnOpen:false});throw e}
 })
 const history=async(e:React.MouseEvent)=>{
   const bounds=e.currentTarget.getBoundingClientRect()
   const list=await series<SeriesCard[]>('history').catch(fail)
   if(!list?.length){toast('还没有分集剪辑记录');return}
   if(!shell.current)return
   menu({clientX:bounds.left,clientY:bounds.bottom+4,preventDefault(){}},list.map(b=>({label:b.name.slice(0,24)+' · '+(isClient(b.client)?agentName(b.client):'本机')+'　'+b.done+'/'+b.total+'　'+when(b.updated),run:()=>command('load',{id:b.id})})))
 }
 const show=(row?:EpisodeRow)=>void run('series',{op:'show',id:batch?.id,index:row?.index,kind:row&&!row.video?'project':'movie'})
 const preview=!!current&&current===active&&progress
 const musicOn=direction(options.prompt,options.music).music!=='off'
 const songCount=use('musicCount'),musicBusy=use('musicBusy')
 const banner=live?(batch?.status==='stopping'?'正在停止':batch?.pause?'本集完成后暂停':waiting?batch?.phase==='preparing'?'准备本集工程':'等待 Agent 访问':direct?'Agent 已访问':'正在剪辑'):draft?'准备剪辑':batch?.status==='paused'?'已暂停':problems?'有集数待检查':'剪辑完成'
 return <main ref={shell} className={'series-page'+(drag?' dragging':'')}
  onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();if(!live&&!busy&&ready)D(true)}}}
  onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))D(false)}}
  onDrop={e=>{
    e.preventDefault();D(false)
    if(busy||!ready||state.modal)return
    const paths=window.zx.paths(Array.from(e.dataTransfer.files))
    if(!paths.length)return
    const explicit=!!(e.target as HTMLElement).closest('.music-intake')
    if(explicit){void addMusic(paths);return}
    void addMusic(paths,true).then(handled=>{
      if(handled||live)return
      if(paths.length!==1)return toast('请拖入一个包含各集素材的文件夹',true)
      void scan(paths[0])
    })
  }}>
  {drag&&<div className="sr-cover"><FolderInput size={36}/>松开以识别分集或收录音乐文件夹</div>}
  {!ready?<LoaderCircle className="spin sr-loader"/>:!batch?
   <div className="sr-launch">
    <section>
     <div className="sr-destination"><h2>批量剪辑</h2><AgentPicker disabled={busy}/></div>
     <button className="sr-drop" onClick={()=>scan()} disabled={busy}>
      <span className="sr-folder">{busy?<LoaderCircle className="spin"/>:<FolderPlus strokeWidth={1.5}/>}</span>
      <strong>{busy?'正在识别分集':'选择或拖入素材文件夹'}</strong>
      <span>每集一个子文件夹，把对应的视频、剧本和配乐放在一起</span>
      {direct&&<span>勾选集数后，复制一次任务到 {name}，逐集剪辑和导出。</span>}
      <span className="sr-primary">选择文件夹</span>
     </button>
     <div className="sr-quick"><MusicIntake disabled={busy}/><button disabled={busy} onClick={()=>open(true)}><Plus size={15}/>新建单集</button><button disabled={busy} onClick={()=>open()}><Clapperboard size={15}/>打开工程</button><button disabled={busy} onClick={history}><History size={15}/>历史批次</button></div>
    </section>
   </div>:
   <div className="sr-body">
    <div className="sr-bar">
     <h2 className="ellipsis" title={batch.source}>{batch.name}</h2>
     <span className="sr-count">{draft?'已选 '+checked.length+' / '+rows.length+' 集':counts.done+' / '+counts.total+' 集已完成'}</span>
     {!!problems&&<button className="sr-warn" onClick={()=>{P(rows.find(r=>['failed','blocked'].includes(r.status))?.index);if(draft)shell.current?.querySelector('.sr-row.blocked')?.scrollIntoView({block:'nearest'})}}>{problems} 集待检查</button>}
     <span className="grow"/>
     {canChange?<AgentPicker disabled={busy}/>:<strong className="sr-client">{name}</strong>}
     {(draft||live&&direct)&&<MusicIntake disabled={busy} off={!musicOn}/>}
     {direct&&live&&!stopping&&<ClientHelp client={client} onConfigCopied={()=>markReplaced(true)}/>}
     {!live&&<><button onClick={history} disabled={busy}><History size={15}/>历史批次</button>
     {draft?<button onClick={()=>scan()} disabled={busy}><FolderOpen size={15}/>换文件夹</button>:<button onClick={()=>command('new')} disabled={busy}><Plus size={15}/>新建批次</button>}</>}
     {batch.out&&<button onClick={()=>show()} title={batch.out}><FolderOpen size={15}/>输出目录</button>}
    </div>
    <div className={'sr-work'+(draft?' draft':'')}>
     <div className="sr-list">
      {draft&&<div className="sr-columns"><label><input type="checkbox" disabled={!canPick.length} checked={!!checked.length&&checked.length===canPick.length} onChange={e=>C(e.target.checked?canPick.map(r=>r.index):[])}/>全选</label><span>素材</span><span>剧本</span><span>配乐</span></div>}
      <div className="sr-rows">
       {rows.map(row=><div key={row.index} className={'sr-row'+(current===row&&!draft?' selected':'')+(row.status==='blocked'?' blocked':'')} ref={row===current?rowRef:undefined} title={message(row)}>
         {draft?<><label className="sr-name"><input type="checkbox" checked={checked.includes(row.index)} aria-label={row.name} disabled={row.status==='blocked'} onChange={e=>C(e.target.checked?[...checked,row.index]:checked.filter(i=>i!==row.index))}/><b className="ellipsis">{row.name}</b></label>
          {row.status==='blocked'?<span className="sr-reason ellipsis">{row.detail}</span>:<>
           <span>{row.count} 份</span><span className="ellipsis" title={row.script}>{row.script&&<FileText size={14}/>}{row.script||'—'}</span>
           <span className="ellipsis" title={row.music}>{musicOn&&(row.music||!!songCount)&&<Music2 size={14}/>}{musicOn?row.music||(songCount?'曲库自动选':'未找到配乐'):'保留原声'}</span>
          </>}</>:<button onClick={()=>P(row.index)}><b className="ellipsis">{row.name}</b><Stamp row={row} phase={batch.phase}/></button>}
       </div>)}
      </div>
     </div>
     {!draft&&current&&<section className="sr-preview">
       <div className="sr-head"><b className="ellipsis">{current.name}</b><span className="grow"/>{live&&pinned!==undefined&&<button className="link" onClick={()=>P(undefined)}>跟随剪辑</button>}</div>
       <div className="sr-screen">
       {current.video?<video key={current.video} src={'zxmedia://series/'+current.video+'/clip'} controls controlsList="nodownload" preload="metadata" onError={()=>toast('当前无法预览，可到输出目录检查成片',true)}/>:
        preview&&preview.image?<img src={preview.image} draggable={false}/>:<div className="sr-fallback">{current.status==='running'?<LoaderCircle size={29} className="spin"/>:<Film size={35}/>}
          <span>{current.status==='running'?banner:current.status==='done'?'已保存工程':labels[current.status]}</span></div>}
       </div>
       <div className="sr-detail">
        <span title={(preview&&preview.detail)||current.detail} className={'sr-note '+current.status}>{(preview&&preview.detail)||current.detail||message(current)}</span>
        {current.project&&!live&&<Button icon={Clapperboard} disabled={busy} onClick={()=>run('series',{op:'open',kind:'project',id:batch.id,index:current.index})}>打开工程</Button>}
        {(current.video||current.project)&&<Icon title={current.video?'定位成片':'定位工程'} icon={FolderOpen} onClick={()=>show(current)}/>}
        {direct&&!live&&current.status==='blocked'&&<Button disabled={busy} icon={FolderOpen} onClick={()=>scan(batch.source)}>重新扫描选集</Button>}
        {!live&&['failed','blocked'].includes(current.status)&&<Button disabled={busy} icon={RotateCcw} onClick={()=>command('retry',{index:current.index})}>{direct?'重新复制本集':'重试本集'}</Button>}
       </div>
     </section>}
    </div>
    {batch.error&&<div className="sr-error">{batch.error}</div>}
    {draft?<div className="sr-entry">
      <textarea rows={2} maxLength={1800} aria-label="整批剪辑要求" placeholder="写下这批片子的剪辑要求，可留空。例如，按每集剧本剪辑，保留对白，打斗时加强冲击感。" value={options.prompt} onChange={e=>O({...options,prompt:e.target.value})}/>
      {direct&&<p className="sr-permission">复制后，{name} 可逐集查看素材和剧本、剪辑{musicOn?'、选曲':''}并导出。客户端可能使用云端模型。</p>}
      <div className="sr-bottom">
       <div ref={popup} className="sr-pop"><button onClick={()=>X(!expanded)} aria-expanded={expanded}><SlidersHorizontal size={15}/>{direct?'剪辑选项':styles[options.style]}<ChevronDown size={14}/></button>
         {expanded&&<Options options={options} update={v=>O({...options,...v})}/>}</div>
       <span className="sr-meta">{direct?['复制到聊天后发送',options.captions?'字幕':'',options.ratio||'跟随原片'].filter(Boolean).join(' · '):[!prefs.modelReady||prefs.engine==='fast'?'本机快剪':'本机模型',options.layers?'分层':'',options.captions?'字幕':'',options.ratio||'跟随原片'].filter(Boolean).join(' · ')}</span>
       <span className="grow"/>
       <button className="sr-rescan" title="重新扫描目录，恢复全选" onClick={()=>scan(batch.source)} disabled={busy}><RotateCcw size={14}/>重新扫描</button>
       <Button disabled={busy||musicBusy||!checked.length} className="primary" icon={busy?LoaderCircle:direct?Copy:WandSparkles} onClick={start}>{direct?'复制给 '+name:'开始剪辑'}{checked.length?' · '+checked.length+' 集':''}</Button>
      </div>
    </div>:<div className="sr-foot">
       <div className="sr-summary" role="status"><strong>{banner}</strong>{live&&!direct&&<span className="ellipsis">{active?.name}　{Math.round((progress?.progress||0)*100)}%</span>}
        {direct&&live&&!stopping&&<span className="sr-wait">{waiting&&replaced?'已复制连接配置。配置完成后，请重新复制任务并在 '+name+' 中发送。':waiting?'整批任务已复制。在 '+name+' 聊天框按 Ctrl+V 发送，保持帧序打开。已发送则无需重复。':'本集导出并回看后自动切换，保持帧序打开。'}</span>}
        {direct&&!live&&!!(counts.remaining||problems)&&<span className="sr-wait">继续或重试会重新授权对应的素材、剧本、编辑和导出，客户端可能将内容发往云端。</span>}
        <progress max={Math.max(1,counts.total)} value={counts.done+counts.failed+counts.blocked+(progress?.progress||0)}/></div>
       {live?<>{direct&&!stopping&&<Button disabled={busy} icon={Copy} onClick={()=>command('copy')}>重新复制任务</Button>}<Button disabled={busy||batch.status==='stopping'} icon={batch.pause?Play:Pause} onClick={()=>command('pause')}>{batch.pause?'取消暂停':'本集后暂停'}</Button>
          <Button disabled={busy||batch.status==='stopping'} icon={Square} onClick={stop}>{direct?'停止并断开':'停止'}</Button></>:
        <>{!!problems&&<Button disabled={busy} icon={RotateCcw} onClick={()=>command('retry')}>{direct?'复制异常集':'重试异常集'}</Button>}
        {counts.remaining>0&&<Button className="primary" icon={Play} disabled={busy} onClick={()=>command('resume')}>{direct?'复制待剪集':'继续剪辑'}</Button>}</>}
    </div>}
   </div>}
 </main>
}
