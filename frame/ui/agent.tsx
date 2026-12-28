
import {recutPrompt} from '../core/recut-scope'
import {voiceRequest} from '../agent/voice-request'
import React,{useEffect,useState} from 'react'
import {WandSparkles,Clapperboard,Scissors,ScanEye,SlidersHorizontal,ShieldCheck,MonitorCheck,ArrowUp,ArrowRight,AudioLines,LoaderCircle,Play,Pause,StopCircle,RefreshCw,Plug,ChevronRight,ChevronDown,Check,CheckCircle2,FileCheck2,AlertTriangle,Flag,Maximize2,ScanSearch,Film,FolderOpen,Layers,MessageSquareText,Settings2,History,ListChecks,Captions,Video,Info,Clock3,LayoutList,Cpu,Cloud,PenLine,Combine,ScrollText,CircleStop} from 'lucide-react'
import {hasAnimatedTitle} from '../agent/letter-hint'
import {hasWorld} from '../agent/world-hint'
import {primaryInput,clockTime,clamp,active,tc,findClip,end,isCovering,lengthOf,ratioSizes,type JobSpec,type Task,type QC,type Report,type Clip} from '../core/model'
import {use,state,set,useProject,useSeq,run,call,popup,edit,getS,getP,fail,toast,version,when,running,gotoFrame,focus,type Right} from './store'
import {Tabs,Button,Icon,Select,Switch,Field,Empty,NumberBox,actions} from './common'
import {type CheckOrder,isVersionCheck,planVersionCheck} from '../agent/version-check'
import {requestForTimeline} from '../agent/dialogue'
import {clock} from './clock'
import {LayersLink} from './ai-pointer'
import {templateCommand} from '../core/template-command'
import {Inspector} from './inspector'
import './agent.css'
import {AgentComposer,AgentPicker,chooseClient} from './agent-choice'
import {movies,captionsOut,edges} from '../core/delivery'
const modes:[JobSpec['mode'],string][]=[['auto','自动判断'],['story','剧情与分镜'],['talk','口播与访谈'],['mix','智能混剪'],['shorts','长视频切片'],['edit','局部修改'],['subtitles','生成字幕'],['audit','检查时间线'],['repair','审片与复修']]
const placeholders:Record<JobSpec['mode'],string>={
 auto:'告诉我想怎么剪，例如把素材剪成 30 秒竖屏短片，保留人物原声和字幕。',
 story:'按剧本搭好故事，先交代环境，再进入主要动作，保留关键对白。',
 talk:'收紧停顿，保留完整语句，添加字幕，让说话节奏自然。',
 mix:'选出有变化的画面，剪成 20 秒竖版短片，避免重复镜头。',
 shorts:'从长视频中找出 3 段能独立观看的内容，每段 30 秒。',
 edit:'选中片段放大到 115%，淡入 0.4 秒，音量降低 3 dB。',
 subtitles:'识别时间线上的人声，将对白放在独立的字幕轨。',
 repair:'检查当前时间线，修复字幕越界和意外闪黑，复检并导出。',
 audit:'检查时间线中的空档、短镜头、字幕和音量问题。'
}
export function RightPanel(){
 const tab=use('right')
 return <aside className="panel right-panel">
  <Tabs<Right> items={[[ 'agent','剪辑助手',WandSparkles],['inspector','属性',SlidersHorizontal],['review','审片',ScanEye]]} value={tab} onChange={v=>set({right:v})}/>
  {tab==='inspector'?<Inspector/>:tab==='agent'?<Assistant/>:<Audit/>}
 </aside>
}
export function TaskControl({t}:{t:Task}){
 if(!running(t))return null
 return <div className="row tight">
 {t.pausable&&t.state!=='queued'&&<Icon icon={t.state==='paused'?Play:Pause} size={14} title={t.state==='paused'?'继续':'下一检查点暂停'} onClick={()=>run('task',{id:t.id,action:'pause'})}/>}
 <Icon icon={CircleStop} size={16} title="取消任务" onClick={()=>run('task',{id:t.id,action:'cancel'})}/>
 </div>
}
function RecentJob({t}:{t:Task}){
 const active=running(t),prefs=use('prefs')
 const [now,tick]=useState(Date.now())
 useEffect(()=>{if(active){const n=window.setInterval(()=>tick(Date.now()),1000);return ()=>clearInterval(n)}},[active,t.id])
 return <div className={'last-job '+t.state}>
  <div className="between"><button className="job-show" onClick={()=>popup('tasks',{id:t.id})}>{active?<LoaderCircle size={15} className={t.state==='running'?'spin':''}/>:t.state==='done'?<CheckCircle2 size={15}/>:<AlertTriangle size={14}/>}
   {t.state==='queued'?'等待处理':t.state==='paused'?'等待继续':t.state==='error'?'任务未完成':t.state==='cancelled'?'任务已取消':active?(t.kind==='conform'?'正在验版 · ':'正在剪辑 · ')+Math.round(t.progress*100)+'%':'任务完成'}<ChevronRight size={13}/></button>
   <TaskControl t={t}/></div>
   {active&&<progress value={t.progress} max={1}/>}
   <p>{active&&<time>{clockTime((now-t.when)/1000)} · </time>}{t.detail}</p>
   {active&&t.kind==='agent'&&prefs.recordProcess!==false&&t.state!=='queued'&&<button className="link" onClick={()=>popup('journal',{live:true,job:t.id})}><Layers size={13}/>跟随剪辑步骤</button>}
   {t.result&&<div className="row" style={{flexWrap:'wrap'}}>
    {t.kind==='agent'&&t.state==='done'&&<LayersLink/>}
    {t.result.record&&<button className="link" onClick={()=>popup('journal',{id:t.result.record})}>回看过程</button>}
    {t.result.snapshot&&t.result.reports?.[0]?.delivery&&<button className="link" onClick={()=>popup('signoff',{id:t.id,reports:t.result.reports,index:0})}>验收成片</button>}
    {t.kind==='conform'&&<button className="link" onClick={()=>popup('conform',{job:t.id})}>查看差异</button>}
    {t.result.report&&<button className="link" onClick={()=>set({right:'review',report:t.result.report})}>查看审片</button>}
    {t.result.files?.length>0&&<button className="link" onClick={()=>run('reveal',{file:t.result.files[0]})}>定位成片</button>}
    <button className="link" onClick={()=>popup('tasks',{id:t.id})}>详情</button>
   </div>}
 </div>
}
function OrderCard({spec,selection,revision}:{spec:JobSpec;selection:string[];revision:number}){
 const [preview,P]=useState<{summary:string[];notes:string[]}>(),[open,O]=useState(false)
 useEffect(()=>{
  let discard=false
  const timer=window.setTimeout(()=>{
    if(discard||!state.snap)return
    const s=getS()
    const job={...spec,selected:selection,frame:clock.frame,range:s.in!=null&&s.out!=null?[s.in,s.out]:undefined}
    if(['edit','subtitles','audit','repair'].includes(spec.mode))Object.assign(job,{useCloud:false,ids:spec.mode==='edit'&&(voiceRequest(spec.prompt)||hasWorld(spec.prompt))?job.ids:[],target:undefined,ratio:undefined})
    void call('agent-plan',job).then(plan=>{if(!discard)P(plan)}).catch(e=>{
       if(!discard)P({summary:['请核对任务'],notes:[String(e.message||e).split('Error: ').pop()!.slice(0,180)]})
    })
  },270)
  return ()=>{discard=true;clearTimeout(timer)}
 },[spec,selection,revision])
 if(!preview)return null
 const {summary,notes}=preview
 return <div className={'ag-plan'+(notes.length?' note':'')}>
   <button aria-label="核对剪辑要求" aria-expanded={open} title={summary.join(' · ')} onClick={()=>O(!open)}><ListChecks size={14}/><span className="ellipsis">{summary[0]}　{open?'解析结果':summary.slice(2).slice(0,2).join(' · ')}</span>{open?<ChevronDown size={13}/>:<ChevronRight size={13}/>}</button>
   {open&&<div><p>{summary.slice(1).join('　·　')}</p>{notes.map((msg,i)=><p key={i}>{msg}</p>)}<small>此处预览下次执行的设置，已完成的结果见任务记录。</small></div>}
 </div>
}
import {canSendImages} from '../core/connections'
function Assistant(){
 const client=use('agentClient')
 return client==='local'?<LocalAssistant/>:<AgentComposer/>
}
function LocalAssistant(){
 const p=useProject(),s=active(p),prefs=use('prefs'),spec=use('agent'),tasks=use('tasks'),sel=use('focus'),assets=use('assets')
 const [advanced,A]=useState(false),[working,W]=useState(false),[format,F]=useState(false)
 const connection=use('access'),activity=use('external'),serviceTrust=use('serviceTrust')
 useEffect(()=>{A(false);F(false);if(body.current)body.current.scrollTop=0},[p.id,spec.mode])
 const verify=['auto','audit'].includes(spec.mode)&&isVersionCheck(spec.prompt)
 const recentCheck=tasks.find(t=>t.kind==='conform'&&t.checking?.id===p.id&&t.checking.sequence===s.id&&t.checking.revision===p.revision)
 const last=verify?recentCheck:tasks.find(t=>t.kind==='agent')
 const body=React.useRef<HTMLDivElement>(null)
 const recent=last&&running(last)
 React.useLayoutEffect(()=>{
   // A status card is inserted above the current scroll anchor. Show it on
   // submission without resetting scroll on individual progress events.
   if(last&&body.current&&(recent||last.state==='error'))body.current.scrollTop=0
 },[last?.id,last?.state==='error'])
 const busy=working||last&&running(last)
 const mode=spec.mode,isTimeline=['edit','subtitles','audit','repair'].includes(mode),isAssemble=!isTimeline,remote=!verify&&!!spec.useCloud
 const byWords=requestForTimeline(spec.prompt,mode,!!lengthOf(s))
 const byId=React.useMemo(()=>new Map(p.media.map(a=>[a.id,a])),[p.media])
 const selected=React.useMemo(()=>spec.ids.flatMap(id=>byId.get(id)||[]),[spec.ids,byId])
 const which=selected.length?'chosen':'all',count=React.useMemo(()=>p.media.filter(primaryInput).length,[p.media])
 const expanded=format||remote||mode==='shorts'
 const update=(v:Partial<JobSpec>)=>set({agent:{...state.agent,...v}})
 const choose=(id:string)=>{
  const ids=id==='chosen'?state.assets:id==='last'?state.agent.ids:[]
  if(id==='chosen'&&!ids.length){toast('请先在素材库选择素材，Ctrl 可多选');set({left:'media'});return}
  update({ids})
 }
 let check:CheckOrder|undefined,problem=''
 if(verify)try{check=planVersionCheck(p,state.snap!.history,spec.prompt,spec.ids.length?spec.ids:assets)}catch(e){problem=(e as Error).message}
 const selectedVideo=sel.some(id=>{const c=findClip(s,id)?.c;return c?.type==='video'&&!!c.asset&&!c.adjustment&&!c.audioOnly})
 const startLayers=(target:string,style:string)=>{
   const existing=target!=='从素材组片'
   const method=existing?'在当前时间线上分层精剪':'从素材组片，分层精剪'
   const prompt=spec.prompt.trim().replace(/^(?:在当前时间线上|从素材组片，)分层精剪，[^。]+。\s*/,'')
   const scope=target==='所选画面'?'只处理选中画面，':''
   update({mode:'auto',prompt:method+'，'+scope+style+'。'+(prompt?'\n'+prompt:''),...(existing?{useCloud:false,requireService:false,sendVision:false,sendText:false,target:undefined,ratio:''}:{})})
 }
 const enableService=(on:boolean)=>update({useCloud:on,reviewSource:false,useAI:true,requireService:on,sendVision:false,sendText:false,ids:on&&!selected.length?p.media.filter(a=>primaryInput(a)&&!a.changed&&!a.offline).map(a=>a.id):spec.ids})
 const service=verify?'本机逐帧验版':remote?prefs.model:!prefs.modelReady||prefs.engine==='fast'||spec.useAI===false?'快速剪辑':'本机模型'
 const band=use('recutBand')
 const [ignored,normal]=useState<string>()
 const localCut=!verify&&!!lengthOf(s)&&(mode==='auto'||mode==='edit')&&((recutPrompt(spec.prompt)&&ignored!==spec.prompt)||!!band)
 const go=async()=>{
   if(busy||state.agentClient!=='local')return
   if(localCut)return popup('recut',{seed:spec.prompt.slice(0,500)})
   if(verify){
      if(!check){toast(problem||'请先选择基准',true);return}
      W(true);clock.stop()
      try{
        const token=await run<string>('conform',check.spec)
        if(token){
          update({useCloud:false,sendText:false,sendVision:false})
          popup('conform',{job:token,draft:check.spec,at:check.spec.at,brightness:check.brightness})
        }
      }finally{W(false)}
      return
   }
   const job:JobSpec={...spec,captions:prefs.asrReady!==false&&spec.captions,prompt:spec.prompt.trim(),ids:selected.map(a=>a.id),frame:clock.frame,selected:sel,language:prefs.language,
    range:s.in!=null&&s.out!=null?[s.in,s.out]:undefined,export:!!spec.export}
   if(assets.length&&remote&&!job.ids.length){toast('请明确选择这次可发送的素材范围',true);return}
   if(remote&&!job.ids.length){toast('云端分析要求先指定素材');return}
   if(!count&&!selected.length&&!lengthOf(s)&&!templateCommand(job.prompt)&&!hasWorld(job.prompt)&&!hasAnimatedTitle(job.prompt)){toast('先把素材导入工程，再交给剪辑助手');return}
   if(isTimeline&&!lengthOf(s)&&!(mode==='edit'&&(hasWorld(job.prompt)||hasAnimatedTitle(job.prompt)||voiceRequest(job.prompt)))){toast('当前操作需要时间线上已有片段');return}
   if(mode==='edit'&&!job.prompt){toast('请描述要调整的地方');return}
   if(isTimeline){job.useCloud=false;if(!voiceRequest(job.prompt)&&!hasWorld(job.prompt))job.ids=[];job.target=undefined;job.ratio=undefined}
   if(mode==='auto'&&!job.prompt)job.prompt=lengthOf(s)?'检查时间线，并按当前版本导出成片':'按素材顺序整理画面，自动剪辑。'
   W(true);clock.stop()
   try{const id=await run('agent',job);if(id){set({progress:id});F(false);if(job.useCloud&&!state.serviceTrust)update({useCloud:false,sendText:false,sendVision:false});A(false)}}finally{W(false)}
 }
 const setMode=(v:string)=>update({mode:v as JobSpec['mode'],...(v==='audit'?{export:false}:v==='repair'?{export:true}:{}),...(['edit','audit','subtitles','repair'].includes(v)?{useCloud:false}:{})})
 return <div className="assistant">
  <div className="local-picker"><AgentPicker disabled={!!busy} service={remote?prefs.model:undefined} onChange={v=>v==='local'?enableService(false):chooseClient(v)}/><button className="link" onClick={()=>popup('settings',{tab:'agent'})}>模型服务</button></div>
  <div className="scroll agent-body" ref={body}>
   {connection.on&&<div className="jr-live"><span><Plug size={14}/> {connection.directOnly?'外部直剪':'外部已连接'} · {connection.ids.length} 份素材</span><button className="link" onClick={()=>popup('journal',{live:true})}>跟随进度</button>{activity&&<small className="ellipsis" role="status" title={activity}>{activity}</small>}</div>}
   {last&&<RecentJob t={last}/>}
   <div className="agent-top"><span className="row agent-model">{remote&&!localCut?<Cloud size={14}/>:<Cpu size={14}/>}
     {localCut?'选区重剪':isAssemble&&!verify?<Select label="剪辑模型" value={remote?'remote':'local'} items={[['local',!prefs.modelReady||prefs.engine==='fast'||spec.useAI===false?'快速剪辑':'本机模型'],...(prefs.model&&prefs.url?[[ 'remote',prefs.model] as [string,string]]:[]),['config','配置模型服务…']]} onChange={v=>v==='config'?popup('settings',{tab:'agent'}):enableService(v==='remote')}/>:service}</span>
    <span className="grow"/><button className="muted" title="剪辑回放" onClick={()=>popup('journal')}>剪辑回放</button><button className="muted" title="外部 Agent 连接" onClick={()=>popup('external')}><Plug size={14}/>外部连接</button></div>
   <div className="prompt-box">
    <textarea aria-label="剪辑要求" maxLength={5000} placeholder={localCut?'告诉我这段怎么改，例如“节奏更紧凑”':placeholders[mode]} value={spec.prompt} onChange={e=>{normal(undefined);update({prompt:e.target.value})}} rows={4} onKeyDown={e=>{if(e.ctrlKey&&e.key==='Enter'&&!e.nativeEvent.isComposing)void go()}}/>
    <div className="prompt-tools"><Select label="剪辑任务" value={mode} items={modes} onChange={setMode}/>
    <span className="grow"/><button className="open-orders" title="添加修改步骤，保存或复用剪辑方案" onClick={()=>popup('orders')}><ListChecks size={14}/>剪辑方案</button>
    {spec.prompt?<button onClick={()=>update({prompt:''})}>清空</button>:<button onClick={()=>update({prompt:localCut?'这段重新剪，节奏更紧凑，保留原声。':mode==='auto'?'将素材剪成 30 秒的竖屏短片，保留人物原声和字幕。':placeholders[mode]})}>填入示例</button>}
    </div>
   </div>
   {verify?<div className="agent-options check-order">
     {problem?<p className="warn-note">{problem}</p>:<>
     <strong className="ellipsis" title={check?.label}>对照　{check?.label}</strong>
     {check?.notes.map(note=><small key={note}>{note}</small>)}
     <p>只做本机画面检查。差异可导出表格，也可选中后加入复核清单。</p>
     </>}
     <button className="link" onClick={()=>popup('conform',{draft:check?.spec,brightness:check?.brightness})}>手动选择基准与范围</button>
   </div>:localCut?<div className="agent-options">
     <div className="between"><span className="subtle">{band?'只改选区 · '+Number(((band[1]-band[0])/s.fps).toFixed(2))+' 秒':'先确认要剪的范围'}</span>
       <button className="link" onClick={()=>{set({recutBand:undefined,focus:[]});normal(spec.prompt)}}>返回常规剪辑</button>
     </div>
     <p className="mode-note">可以换镜头、调整节奏、压低配乐或修改字幕。对比原版后再采用。</p>
   </div>:<>
   {!!spec.prompt.trim()&&<OrderCard spec={spec} selection={sel} revision={p.revision}/>}
   {(mode==='auto'||mode==='edit')&&<div className="quick-tasks">
    {!!lengthOf(s)&&<button className="agent-recut" aria-label="局部重剪" disabled={busy} onClick={()=>popup('recut',{seed:localCut?spec.prompt.slice(0,500):''})}><Scissors size={13}/>{band?'重剪选区':'局部重剪'}</button>}
    <button className="layer-shortcut" title="分层精剪 · 根据动作安排特写、分屏、分轨拟音" aria-label="分层精剪" onClick={e=>actions(e,[
      ...[...(selectedVideo?['所选画面']:[]),...(lengthOf(s)?['当前时间线']:[]),'从素材组片'].flatMap((target,i)=>[
        {label:target+' · 动作漫剧',sep:!!i,run:()=>startLayers(target,'动作漫剧，保留原声，特写、斜切分屏、动作留影、拟音、强调字幕，有匹配的反应镜头时插镜')},
        {label:target+' · 叙事留白',run:()=>startLayers(target,'克制叙事，保留原声，适量特写，有匹配的反应镜头时插镜，不要拟音，不要特效')},
        {label:target+' · 质感细节',run:()=>startLayers(target,'保留原声，细节特写、分屏、轻微光效、分轨拟音')}
      ])
    ])}><Layers size={13}/>分层精剪</button>
    <button title="更多剪辑方式" onClick={e=>actions(e,[{label:'导演剪辑',run:()=>popup('arc')},{label:'参照剪辑',run:()=>popup('pace')}])}>更多剪法<ChevronDown size={12}/></button>
   </div>}
   {mode==='edit'&&hasWorld(spec.prompt)&&<div className="ag-row"><span>素材</span><Select label="三维素材范围" className="grow" value={which==='chosen'?'last':'all'} items={[[ 'all','原始素材 · '+count],['chosen','使用当前选择 · '+assets.length],...(which==='chosen'?[[ 'last','指定的 '+selected.length+' 份素材'] as [string,string]]:[])]} onChange={choose}/></div>}
   {isAssemble?<div className="agent-options">
    {!remote&&mode!=='shorts'&&<button className="format-summary" aria-label="素材与规格" aria-expanded={format} onClick={()=>F(!format)}>{format?<ChevronDown size={14}/>:<ChevronRight size={14}/>}素材与规格<span className="grow ellipsis">{which==='chosen'?'已选 '+selected.length:count} 份 · {spec.target?spec.target+' 秒':'自动时长'} · {spec.ratio==='pair'?'横竖各一版':spec.ratio||'工程比例'}</span></button>}
    {expanded&&<>
    <div className="ag-row"><span>素材</span><Select label="素材范围" className="grow" value={which==='chosen'?'last':'all'} items={[[ 'all','原始素材 · '+count],['chosen','使用当前选择 · '+assets.length],...(which==='chosen'?[[ 'last','指定的 '+selected.length+' 份素材'] as [string,string]]:[])]} onChange={choose}/></div>
    {selected.length>0&&<p className="chosen-src" title={selected.map(x=>x.name).join('\n')}>{selected.map(x=>x.name).slice(0,3).join('、')}{selected.length>3?'…':''}</p>}
    <div className="ag-row"><span>时长</span>
    <div className="target"><input type="number" aria-label="目标时长" value={spec.target||''} min={0} max={7200} placeholder="自动" onChange={e=>update({target:clamp(Number(e.target.value)||0,0,7200)})}/><small>秒{mode==='shorts'?'/条':''}</small></div>
    <Select className="grow" label="成片画幅" value={spec.ratio||''} onChange={ratio=>update({ratio})} items={[[ '','工程比例'],['pair','横竖各一版'],...Object.keys(ratioSizes)]}/></div>
    {mode==='shorts'&&<div className="ag-row"><span>条数</span><NumberBox label="切片数量" value={spec.count||3} min={1} max={12} digits={0} onChange={count=>update({count})}/><span className="grow"/></div>}
    </>}
    {mode==='story'&&<div className="ag-row"><span>剧本</span><button className="link" onClick={()=>set({left:'script'})}>{p.brief?remote?'剧本文字保留在本机':'已读取工程剧本 · '+p.brief.length+' 字':'从剧本面板补充资料'}</button></div>}
   </div>:<p className="mode-note">{mode==='repair'?'在副本上检查全片。'+(spec.repairs===0?'仅标记，不修改。':(sel.length?'只修订选中 '+sel.length+' 段。':'')+(s.in!=null&&s.out!=null?'限完全位于入出点内的片段。':'')+'保留标记和锁定项。导出后另检闪帧与空档。'):mode==='audit'?'检查当前时间线和抽样画面。打开成片导出可追加整片解码复检。':mode==='subtitles'?'识别'+(sel.length?'已选片段':'本时间线')+'中的有效人声，并生成可编辑的字幕版本。':'修改'+(sel.length?'已选的 '+sel.length+' 个片段':s.in!=null&&s.out!=null?'出入点内的片段':'播放头所在的片段')+'，结果另存为新时间线。'}</p>}
   {byWords&&<p className="mode-note">按本机转写定位{byWords.quotes.length?'原话':'停顿或语气词'}。会在新时间线上同步裁切未锁定轨道，包括配乐和叠加画面。</p>}
   {(mode==='talk'||mode==='auto'&&expanded)&&<div className="row tight ag-spoken"><button className="link" title="选中旁白录音与画面素材，按句子时码配画" onClick={()=>update({mode:'talk',captions:true,prompt:'按每句旁白配画面，完整保留配音，关闭画面原声，生成字幕。'})}>旁白配画</button><button className="link" title="使用未在时间线上出现的素材另建静音补镜轨" onClick={()=>update({mode:'auto',useCloud:false,prompt:lengthOf(s)?'给当前口播穿插空镜，每个 2.5 秒，原声不动。':'剪成一条口播，穿插空镜，每个 2.5 秒，加字幕。'})}>口播补镜</button></div>}
   {mode==='edit'&&!byWords&&<div className="row ag-examples"><button className="link" title="在当前播放头插入名字卡示例" onClick={()=>update({prompt:'在播放头加战术识别名字卡“林薇”，身份“前线指挥官”，持续 2.6 秒。'})}>加名字卡</button><button className="link" title="将对白统一为逐词点亮" onClick={()=>update({prompt:'把全片字幕换成金色逐词。'})}>换字幕样式</button><button className="link" title="填入按原话剪辑示例" onClick={()=>update({prompt:'剪掉第一次说的“原话”，压短超过 0.8 秒的停顿，保留 0.2 秒，重排字幕。'})}>按原话剪辑</button></div>}
   <div className="ag-checks">
    {isAssemble&&(prefs.asrReady===false?<button className="link" onClick={()=>popup('settings',{tab:'agent',pack:'speech'})}>字幕识别 · 可选安装</button>:<Switch checked={spec.captions} onChange={captions=>update({captions})}>识别字幕</Switch>)}
    <Switch checked={spec.export} onChange={v=>update({export:v})}>导出成片</Switch>
    <button className="more-settings" aria-label="模型与任务选项" aria-expanded={advanced} onClick={()=>A(!advanced)}><SlidersHorizontal size={13}/>更多设置</button>
   </div>
   {remote&&<div className="service-content">
    <div className="ag-checks"><Switch checked={spec.sendText} onChange={sendText=>update({sendText,...(!sendText&&!spec.sendVision?{reviewSource:false}:{})})}>附带转写片段</Switch><Switch disabled={!canSendImages(prefs.provider,prefs.model)} checked={spec.sendVision} onChange={sendVision=>update({sendVision,...(!sendVision&&!spec.sendText?{reviewSource:false}:{})})}>附带缩略图</Switch></div>
    {(spec.sendText||spec.sendVision)&&<Switch checked={!!spec.reviewSource} onChange={reviewSource=>update({reviewSource})} title="仅从选中原片取样，与选材共用请求上限。不会发送合成画面、工程剧本或项目文件。">让模型复审选段</Switch>}
    <small className="ellipsis" title={prefs.url}>{prefs.url} · {selected.length} 份{!canSendImages(prefs.provider,prefs.model)?' · 仅文字':''}</small>
   </div>}
   {advanced&&<div className="extra-options">
    {remote&&<Switch checked={spec.requireService} onChange={requireService=>update({requireService})}>没有有效选材建议时停止</Switch>}
    {isAssemble&&<Switch checked={spec.autoFrame!==false} onChange={autoFrame=>update({autoFrame})}>改画幅时智能构图</Switch>}
    {prefs.packs?.faces!==false&&<Switch title="只在本机估计人脸位置，检查画面裁切与字幕遮挡。检查模式只标记，无需联网。" checked={spec.faceCheck!==false} onChange={faceCheck=>update({faceCheck})}>检查人物构图与挡脸字幕</Switch>}
    {mode==='talk'&&<Switch checked={spec.tighter!==false} onChange={tighter=>update({tighter})}>收紧停顿</Switch>}
    {prefs.modelReady&&prefs.engine!=='fast'&&!remote&&<Switch checked={spec.useAI!==false} onChange={useAI=>update({useAI})}>使用本地视觉模型</Switch>}
    {isAssemble&&<button className="link" onClick={()=>popup('settings',{tab:'agent'})}>管理模型与授权</button>}
    {spec.export&&<details className="agent-delivery"><summary>成片格式与附件</summary>
       <div className="ag-row"><span>主片</span><Select label="主片规格" className="grow" value={spec.movie||''} items={[[ '', '跟随指令'],...Object.entries(movies)]} onChange={v=>update({movie:v as JobSpec['movie']||undefined})}/></div>
       <div className="ag-row"><span>尺寸</span><Select label="成片短边" className="grow" value={spec.shortEdge??-1} items={[[ -1,'跟随指令'],...edges.map(x=>[x,x?'短边 '+x+'p':'跟随时间线'] as [number,string])]} onChange={v=>update({shortEdge:+v<0?undefined:+v})}/></div>
       <div className="ag-row"><span>字幕</span><Select label="交付字幕" className="grow" value={spec.subtitlePolicy||''} items={[[ '', '跟随指令'],...Object.entries(captionsOut)]} onChange={v=>update({subtitlePolicy:v as JobSpec['subtitlePolicy']||undefined})}/></div>
       {([['surround','5.1 环绕总混'],['reviewCopy','另附审片 MP4'],['cleanCopy','另附无字幕净版'],['wavMix','另附总混 WAV'],['wavTracks','另附 WAV 分轨'],['embeddedTracks','内嵌独立音轨']] as const).map(([key,title])=><div className="ag-row" key={key}><span>{title}</span><Select label={title} className="grow" value={spec[key]==null?'':spec[key]?'yes':'no'} items={[[ '', '跟随指令'],['yes','开启'],['no','关闭']]} onChange={v=>update({[key]:v?v==='yes':undefined})}/></div>)}
       <small>未指定时按指令交付，默认 MP4。净版保留标题与图形。</small>
    </details>}
    {spec.export&&<div className="ag-row"><span>成片响度</span><Select label="成片响度" className="grow" value={spec.normalize||0} items={[[0,'跟随指令'],[-14,'−14 LUFS'],[-16,'−16 LUFS'],[-18,'−18 LUFS'],[-23,'−23 LUFS']]} onChange={v=>update({normalize:Number(v)||undefined})}/></div>}
    {(isAssemble||mode==='repair')&&<div className="ag-row"><span>成片返工</span><Select className="grow" label="成片返工上限" value={spec.repairs??2} items={[[0,'只标记异常'],[1,'最多 1 轮'],[2,'最多 2 轮']]} onChange={v=>update({repairs:+v})}/></div>}
    <div className="ag-row"><span>请求上限 </span><NumberBox label="请求上限" min={1} max={12} value={spec.budget||4} digits={0} onChange={budget=>update({budget})}/><small>次 / 任务</small></div>
   </div>}
   </>}
  </div>
  <div className="ag-footer">
   <Button disabled={!!busy||verify&&!check||!p.media.length&&!lengthOf(s)&&!spec.prompt.trim()} className="primary big full" icon={busy?LoaderCircle:verify||mode==='audit'?ScanEye:WandSparkles} title="运行剪辑任务  Ctrl Enter" onClick={go}>{busy?'正在执行任务':localCut?'预览局部重剪':verify?'开始逐帧验版':mode==='audit'?'开始审片':mode==='repair'?'审片与复修':mode==='subtitles'?'生成字幕版':mode==='edit'?'生成修订版':!p.media.length&&!lengthOf(s)&&!spec.prompt.trim()?'请先导入素材':'开始剪辑'}</Button>
   <div className="center"><ShieldCheck size={12}/>{localCut?'仅改选区，预览后再采用':remote?serviceTrust?'复用本次范围，超出后重新确认':'提交前确认发送范围':verify||mode==='audit'?'本地审片，保留原工程':'自动复查，保留原时间线'}</div>
  </div>
 </div>
}
import {directorTask,readingTask} from '../core/editorial-guides'
import {ShotPanel} from './shot-panel'
export function Audit(){

 const p=useProject(),s=active(p),report=use('report'),tasks=use('tasks'),[pending,W]=useState(false)
 const record=report?.sequence===s.id?report:tasks.flatMap(t=>t.result?.reports||t.result?.report||[]).find(r=>r?.sequence===s.id) as Report|undefined
 const [filter,F]=useState('all')
 const busy=pending||tasks.some(t=>t.kind==='agent'&&running(t))
 const improve=async(wordsOnly:boolean)=>{
   if(busy||!lengthOf(s))return
   W(true);clock.stop()
   try{
     const prompt=wordsOnly?readingTask:directorTask
     const id=await run<string>('agent',{prompt,mode:'repair',ids:[],useCloud:false,useAI:!wordsOnly,faceCheck:true,
       autoFrame:!wordsOnly,repairs:2,budget:6,export:false,readingOnly:wordsOnly})
     if(id){set({progress:id});popup('tasks',{id})}
   }finally{W(false)}
 }
 const completed=record?.delivery?.snapshot?tasks.find(t=>t.result?.snapshot===record.delivery?.snapshot):undefined
 const issues=record?.issues.filter(r=>filter==='all'||r.kind===filter)||[]
 const check=async()=>{W(true);const v=await run<Report>('audit');if(v)set({report:v});W(false)}
 const full=async()=>{
  if(!lengthOf(s)){toast('请先把片段放到时间线');return}
  const id=await run('agent',{prompt:'审片，检查镜头和字幕',mode:'audit',ids:[],useAI:true,export:true})
  if(id)popup('tasks',{id})
 }
 const repair=()=>set({right:'agent',agent:{...state.agent,mode:'repair',prompt:placeholders.repair,ids:[],useCloud:false,export:true,normalize:undefined,repairs:2}})
 const locate=(x:QC)=>gotoFrame(x.f,x.clip?[x.clip]:undefined)
 return <div className="panel-stack">
  <div className="mini-tools"><Button className="sub grow" icon={ListChecks} onClick={check} disabled={pending}>工程检查</Button><Button className="grow" icon={ScanSearch} onClick={()=>popup('compare')} disabled={!lengthOf(s)}>同帧对比</Button></div>
  <div className="scroll review">
   {!!lengthOf(s)&&<>
    <div className="film-start">
     <Button icon={ScanEye} className="primary" disabled={busy} onClick={()=>improve(false)}>精剪复审</Button>
     <Button icon={Captions} disabled={busy||!s.tracks.some(t=>t.type==='text'&&!t.hidden&&t.clips.some(c=>c.caption&&!c.hidden))} onClick={()=>improve(true)}>只修字幕</Button>
     <small>整条时间线 · 本机处理 · 修订另存，保留原稿</small>
    </div>
    <ShotPanel key={s.id}/>

   </>}
   {!record?<Empty icon={FileCheck2} title="检查当前时间线" action={<Button className="smol" onClick={full} disabled={!lengthOf(s)}>导出并复检成片</Button>}>定位空档、短镜头、字幕越界与音量问题。需要逐帧对照时，可以同时查看原片、历史版与当前画面。</Empty>:<>
   <div className="between"><strong>{record.issues.filter(q=>q.kind!=='info').length} 项需复核</strong><small>{version(record.revision)} · {when(record.date)}</small></div>
   {record.revision!==p.revision&&<button className="link" onClick={check}>工程已修改，重新检查</button>}
   <div className="check-list">{record.checks.map((x,i)=><p key={i}><Check size={13}/>{x}</p>)}</div>
   {completed&&<Button icon={FileCheck2} className="primary full" onClick={()=>popup('signoff',{id:completed.id,reports:completed.result.reports,index:completed.result.reports.findIndex((x:Report)=>x.sequence===s.id)})}>验收成片</Button>}
   <div className="review-files"><button className="link" onClick={full}>导出复检</button><button className="link" onClick={repair}>自动复修</button><button className="link" onClick={()=>popup('conform')}>逐帧验版</button>{record.output&&<button className="link" onClick={()=>run('reveal',{file:record.output})}>定位成片</button>}</div>
   {record.notes?.length?<details><summary>剪辑与复审记录</summary>{record.notes.map((v,i)=><p key={i}>{v}</p>)}</details>:null}
   <Tabs small value={filter} onChange={F} items={[[ 'all','全部'],['block','错误'],['warn','提示'],['info','信息']]}/>
   {!issues.length&&<Empty icon={CheckCircle2} title="未发现此类问题"/>}
   {issues.slice(0,500).map((x,i)=><div className={'issue '+x.kind} key={i}>
    <button onClick={()=>locate(x)}><span><time>{tc(x.f,s.fps)}</time> {x.name}</span><p>{x.detail}</p></button>
    <div className="row wrap">{x.panel==='deform'&&x.clip&&record.revision===p.revision&&<button className="link" onClick={()=>{locate(x);popup('deform',{id:x.clip,at:x.f})}}>检查网格</button>}{x.panel==='subject'&&x.clip&&record.revision===p.revision&&<button className="link" onClick={()=>{locate(x);popup('subject',{id:x.clip,at:x.f})}}>检查选区</button>}{x.f>=0&&x.f<lengthOf(s)&&record.revision===p.revision&&<button className="link" onClick={()=>{clock.stop();locate(x);popup('filmCheck',{start:{which:0,center:x.f},issue:x.name+' · '+x.detail})}}>回看前后帧</button>}<button className="link" onClick={()=>{locate(x);popup('compare')}}>对照画面</button>
    <button className="link" onClick={()=>edit('添加审片标记',{op:'marker',frame:x.f,text:x.name+' · '+x.detail,kind:'warn'})}>添加标记</button></div>
   </div>)}
   </>}
  </div>
 </div>
}
