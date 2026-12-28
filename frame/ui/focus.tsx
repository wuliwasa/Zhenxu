import React,{memo,useEffect,useMemo,useRef,useState} from 'react'
import {AudioLines,Check,ChevronDown,CircleStop,Copy,FileText,FileVideo2,FolderOpen,History,Image,LoaderCircle,Pause,Play,Plug,Plus,SlidersHorizontal,TriangleAlert,WandSparkles} from 'lucide-react'
import {active,lengthOf,primaryInput,type Asset,type JobSpec,type Task} from '../core/model'
import {recutPrompt} from '../core/recut-scope'
import {AgentPicker,AgentComposer,importBrief} from './agent-choice'
import {directorTask} from '../core/editorial-guides'
import {fromEvent} from '../core/shortcuts'
import {lookup} from './short-map'
import {Button,Icon,Select,Switch} from './common'
import {Monitor} from './monitor'
import {clock} from './clock'
import {confirmIt,edit,fail,popup,run,running,set,state,toast,url,use,useProject} from './store'
import {LivePointers} from './ai-pointer'
import {leaveFocus} from './ai-mode'
import './focus.css'

const styles={
 none:'',
 action:'动作漫剧，保留原声，特写、斜切分屏、动作留影、拟音、强调字幕，有匹配的反应镜头时插镜',
 calm:'克制叙事，保留原声，适量特写，有匹配的反应镜头时插镜，不要拟音，不要特效',
 detail:'保留原声，细节特写、分屏、轻微光效、分轨拟音'
}
type Style=keyof typeof styles

// A focused workspace never makes an invisible timeline selection editable.
const playback=new Set(['play','stop','reverse','forward','prev','next','back10','plus10','start','end','go','repeat','mute','bigger','journal','save'])
function useFocusKeys(){
 useEffect(()=>{
  const guard=(e:KeyboardEvent)=>{
    if(state.modal||state.menu||e.defaultPrevented||e.isComposing||!state.snap)return
    const el=e.target instanceof HTMLElement?e.target:null
    const key=fromEvent(e)
    if(key==='Ctrl W')return
    if(el?.closest('textarea,input,select,[contenteditable=true]')){
      if(e.key==='Escape')el.blur()
      e.stopPropagation()
      return
    }
    if(key==='空格'&&el?.closest('button')&&el.matches(':focus-visible')){e.stopPropagation();return}
    const act=lookup(key)
    if(e.key==='Escape'||playback.has(act||'')&&(clock.length||act==='save'||act==='journal'))return
    // Leave the browser's default text/Tab navigation intact.
    e.stopPropagation()
    if(!act)return
    e.preventDefault()
    if(e.repeat)return
    if(act==='import'&&!state.tasks.some(running))void run('import')
    else if(act==='editView')leaveFocus()
  }
  document.addEventListener('keydown',guard)
  return ()=>document.removeEventListener('keydown',guard)
 },[])
}

const Preview=memo(function Preview({assets,busy,hasTimeline}:{assets:Asset[];busy:boolean;hasTimeline:boolean}){
 const info=use('info')
 const posters=assets.filter(a=>a.kind!=='audio'&&info[a.hash]?.thumb).slice(0,5)
 const count=assets.length
 return <section className={'focus-stage'+(hasTimeline?'':' empty-stage')} onWheelCapture={e=>e.stopPropagation()}>
  <Monitor/>
  {!hasTimeline&&<div className="focus-intro">
   {count?<>{posters.length?<div className="focus-stills">{posters.map(a=>
      <img key={a.id} data-asset={a.id} alt={a.name} title={a.name} src={url(a,'thumb')} draggable={false}/>
     )}</div>:<div className="focus-film">{assets[0].kind==='audio'?<AudioLines/>:assets[0].kind==='video'?<FileVideo2/>:<Image/>}</div>}
     <span>{count} 份素材{busy?'':'已就绪'}</span>
    </>:busy?<LoaderCircle className="spin" size={24}/>:<>
     <button className="focus-add" onClick={()=>run('import')}><Plus size={21}/>导入素材</button>
     <span>或拖入视频、图片、音频，素材留在本机</span>
    </>}
  </div>}
  <LivePointers compact/>
 </section>
})

function Progress({task}:{task:Task}){
 const paused=task.state==='paused',waiting=task.state==='queued'
 const act=(action:string)=>{if(running(task))void run('task',{id:task.id,action})}
 return <div className="focus-progress">
  <div className="row">
   {paused?<Pause size={16}/>:<LoaderCircle size={16} className="spin"/>}
   <button className="ellipsis grow" title={task.detail} onClick={()=>popup('tasks',{id:task.id})}>{paused?'已暂停':waiting?'等待处理':task.detail||task.title}</button>
   <time>{Math.round(task.progress*100)}%</time>
   {task.pausable&&!waiting&&<Icon icon={paused?Play:Pause} title={paused?'继续剪辑':'下一检查点暂停'} onClick={()=>act('pause')}/>}
   <Icon icon={CircleStop} title="停止任务" onClick={()=>confirmIt('停止任务','保留已经保存的版本，停止当前任务。',()=>act('cancel'),'停止任务')}/>
  </div>
  <progress max={1} value={task.progress} aria-label="任务进度"/>
 </div>
}

function Summary({task}:{task:Task}){
 const file=task.result?.files?.[0]||(task.kind==='export'?task.result?.file:undefined)
 const failure=task.state==='error'
 return <div className={'focus-summary row'+(failure?' failed':'')}>
  {failure?<TriangleAlert size={15}/>:task.state==='done'?<Check size={15}/>:<CircleStop size={15}/>}
  <button className="ellipsis grow" title={task.detail} onClick={()=>popup('tasks',{id:task.id})}>{task.detail}</button>
  {task.result?.record&&<button className="link" onClick={()=>popup('journal',{id:task.result.record})}>回看过程</button>}
  {file&&<button className="link" onClick={()=>run('reveal',{file})}><FolderOpen size={14}/>定位成片</button>}
  {failure&&<button className="link" onClick={()=>popup('tasks',{id:task.id})}>查看详情</button>}
 </div>
}

const tracked=new Set(['agent','import','export','asr-direct','conform','speech'])
export function Focus(){
 useFocusKeys()
 const p=useProject(),s=active(p),hasTimeline=!!lengthOf(s)
 const assets=useMemo(()=>p.media.filter(primaryInput),[p.media])
 const prefs=use('prefs'),access=use('access'),external=use('external'),tasks=use('tasks')
 const saving=use('save'),conflict=use('conflict')
 const client=use('agentClient')
 const task=tasks.find(t=>tracked.has(t.kind)&&running(t))
 const recent=tasks.find(t=>t.kind==='agent'||t.kind==='export')
 const text=use('agent').prompt
 const [style,L]=useState<Style>('none')
 const spec=use('agent'),captions=!!spec.captions,movie=!!spec.export
 const [options,O]=useState(false),[working,W]=useState(false)
 const pending=useRef(false),panel=useRef<HTMLDivElement>(null)
 const busy=!!(working||task||saving)
 const empty=!hasTimeline&&!assets.length
 const brief=!!p.brief?.trim()
 const defaults=hasTimeline?directorTask:brief?'按剧本的叙事顺序剪辑，保留原声和重要台词。':'根据素材内容选镜，保留原声，按动作和语义衔接。'
 const layering=styles[style]
 const hint=layering?(hasTimeline?'在当前时间线上':'从素材组片，')+'分层精剪，'+layering+'。':''
 const base=hasTimeline?'':brief?'按剧本的叙事顺序剪辑。':''
 const prompt=hint+(text.trim()||(layering?base:defaults))
 const current=()=>state.snap?.project.id===p.id
 const lock=async(fn:()=>Promise<void>)=>{
    if(pending.current||busy||!current())return
    pending.current=true;W(true);clock.stop();O(false)
    try{await fn()}catch(e){fail(e)}finally{pending.current=false;W(false)}
 }
 const loadScript=()=>void lock(importBrief)
 const launch=()=>void lock(async()=>{
   if(conflict)return popup('conflict')
   if(empty){await run('import');return}
   if(hasTimeline&&recutPrompt(text))return popup('recut',{seed:text.slice(0,500)})
   if(state.agentClient!=='local')return
   const job:JobSpec={mode:prompt===directorTask&&hasTimeline?'repair':!text.trim()&&brief&&!hasTimeline?'story':'auto',prompt,ids:[],frame:clock.frame,
     ...(hasTimeline&&prompt===directorTask?{budget:6,autoFrame:true,faceCheck:true}:{}),
     useAI:true,useCloud:false,language:prefs.language,captions:captions&&prefs.asrReady!==false,export:movie,repairs:2}
   const id=await run<string>('agent',job)
   if(id&&current())set({progress:id})
 })
 useEffect(()=>{
   if(!options)return
   const click=(e:PointerEvent)=>{if(!panel.current?.contains(e.target as Node))O(false)}
   const key=(e:KeyboardEvent)=>{if(e.key==='Escape')O(false)}
   document.addEventListener('pointerdown',click,true)
   document.addEventListener('keydown',key,true)
   return ()=>{document.removeEventListener('pointerdown',click,true);document.removeEventListener('keydown',key,true)}
 },[options])
 const openBridge=()=>{O(false);popup('external')}
 return <main className="ai-focus" aria-label="AI 剪辑">
  <Preview hasTimeline={hasTimeline} busy={busy} assets={assets}/>
  <div className="focus-dock">
   {task?<Progress task={task}/>:<>
    {recent&&!running(recent)&&<Summary task={recent}/>}
    {client!=='local'?<AgentComposer compact/>:<>
    {access.on&&<div className="focus-direct row"><Plug size={14}/><span className="ellipsis grow" role="status">{external||'已连接 · '+access.ids.length+' 份素材已授权'}</span>
      <button onClick={openBridge}>连接设置</button>
      <button title="查看外部 Agent 操作" onClick={()=>popup('journal',{live:true})}><History size={14}/>跟随进度</button>
    </div>}
    <div className="focus-entry">
     <textarea rows={2} maxLength={5000} aria-label="剪辑要求" value={text}
       placeholder={empty?'导入素材后，可以写下希望的节奏、时长和画幅':hint+(!layering?defaults:base)}
       onChange={e=>{set({agent:{...state.agent,prompt:e.currentTarget.value}})}}
       onKeyDown={e=>{if(e.key==='Enter'&&e.ctrlKey&&!e.nativeEvent.isComposing&&!e.repeat){e.preventDefault();launch()}}}/>
     <div className="focus-tools row">
      {!empty&&<button disabled={busy} onClick={()=>run('import')} title="继续导入素材"><Plus size={15}/>{hasTimeline?'素材 '+assets.length:'补充素材'}</button>}
      <button disabled={busy} onClick={loadScript} title={brief?'重新导入剧本':'导入剧本或分镜表'}><FileText size={15}/>{brief?'剧本 '+p.brief!.length+' 字':'导入剧本'}</button>
      {hasTimeline&&<button className="focus-recut" disabled={busy} title="选择要修改的几秒，试听后再决定" onClick={()=>popup('recut',{seed:recutPrompt(text)?text.slice(0,500):''})}><WandSparkles size={15}/>局部重剪</button>}
      <span className="grow"/>
      <AgentPicker disabled={busy}/>
      <div className="focus-options" ref={panel}>
       <Icon active={options} icon={SlidersHorizontal} title="剪辑选项" aria-expanded={options} onClick={()=>O(!options)}/>
       {options&&<div className="focus-popover" role="group" aria-label="剪辑选项">
        <div className="between"><span>分层精剪</span><Select label="分层精剪" value={style} items={[[ 'none','跟随指令'],['action','动作漫剧'],['calm','叙事留白'],['detail','质感细节']]} onChange={v=>L(v as Style)}/></div>
        {prefs.asrReady!==false?<Switch checked={captions} onChange={captions=>set({agent:{...state.agent,captions}})}>识别字幕</Switch>:<button className="link" onClick={()=>popup('settings',{tab:'agent',pack:'speech'})}>识别字幕 · 添加离线包</button>}
        <Switch checked={movie} onChange={v=>set({agent:{...state.agent,export:v}})}>导出成片</Switch>

       </div>}
      </div>
      <Button className="primary focus-submit" disabled={busy} icon={empty?Plus:WandSparkles} onClick={launch}
        title="在本机剪辑 · Ctrl Enter">{empty?'选择素材':'开始剪辑'}</Button>
     </div>
    </div>
    </>}
   </>}
  </div>
 </main>
}
