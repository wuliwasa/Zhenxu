import React,{useEffect,useId,useMemo,useRef,useState} from 'react'
import {Feedback,markHere} from './feedback'
import {MessageSquarePlus,Music2,Check,Copy,ChevronDown,ClipboardCheck,FileText,FolderOpen,History,LoaderCircle,Plug,Plus,Scissors,ShieldCheck,SlidersHorizontal,Unplug} from 'lucide-react'
import {active,lengthOf,tc,type JobSpec} from '../core/model'
import {direction,isSong,directReview} from '../core/direct-review'
import {agentClients,isClient,agentName} from '../core/agent-transfer'
import {recutPrompt} from '../core/recut-scope'
import {directorTask} from '../core/editorial-guides'
import {clientConfig,configTip} from '../core/connections'
import {Button,Modal,Switch} from './common'
import {clock} from './clock'
import {addMusic,state,set,popup,run,call,use,useProject,gotoFrame,running,confirmIt,edit,toast,fail} from './store'
import './agent-choice.css'

export function chooseClient(client:string){
 if(client!=='local'&&!isClient(client))return
 if(client===state.agentClient)return
 if(isClient(client))try{localStorage.setItem('zx:client',client)}catch{}
 // Remember a destination, never a grant. Selecting a client never submits a job.
 set({agentClient:client,agent:{...state.agent,useCloud:false,sendText:false,sendVision:false,requireService:false,reviewSource:false}})
}
export function AgentPicker({disabled,selection,onChange,service}:{disabled?:boolean;selection?:string;onChange?:(v:string)=>void;service?:string}){
 const client=use('agentClient'),id=useId(),prefs=use('prefs')
 return <div className="agent-picker">
   <label htmlFor={id}>交给谁剪</label>
   <div className="agent-select">
    <select id={id} disabled={disabled} value={service?'service':selection||client} onChange={e=>(onChange||chooseClient)(e.currentTarget.value)}>
     <optgroup label="外部 Agent · 复制到聊天">{agentClients.map(([k,v])=><option value={k} key={k}>{v}</option>)}</optgroup>
     <optgroup label="帧序工具">{service&&<option value="service">{service}</option>}<option value="local">{prefs.modelReady&&prefs.engine!=='fast'?'本机剪辑':'本机快剪'}</option></optgroup>
    </select><ChevronDown size={14} aria-hidden="true"/>
   </div>
 </div>
}

export function ClientHelp({client,onConfigCopied}:{client:string;onConfigCopied?:()=>void}){
 const [open,O]=useState(false),[copied,C]=useState(false)
 const exe=use('prefs').bridge||'',name=agentName(client)
 const close=()=>{C(false);O(false)}
 if(!isClient(client))return null
 const config=clientConfig(client,exe)
 const copy=async()=>{try{await window.zx.copy(config);C(true);onConfigCopied?.()}catch(e){fail(e)}}
 return <>
  <button type="button" className="link ac-assist" onClick={()=>O(true)}>连接帮助</button>
  {open&&<Modal title={'用 '+name+' 剪辑'} wide="medium ac-help" onCancel={close} footer={<>
    <Button icon={Copy} onClick={copy} disabled={!exe}>{copied?'配置已复制':'复制连接配置'}</Button>
    <span className="grow"/><Button className="primary" onClick={close}>返回剪辑</Button>
  </>}>
   <p>在这台电脑上打开 {name}，把复制的任务粘贴到聊天框并发送。保持帧序打开。等这里显示「已访问」，就能看到实际进度。</p>
   <h3>提示找不到帧序工具？</h3>
   {client==='toml'&&<p>先让 Codex 按任务里的程序路径调用帧序。如果当前会话无法运行本机程序，可在支持 MCP 的客户端中配置连接。</p>}
   <p>{configTip(client)} 若已经配置，请核对程序路径。换安装目录后需要更新。</p>
   {exe?<pre tabIndex={0}>{config}</pre>:<p>当前未找到帧序连接程序，请检查安装目录。</p>}
   <small role="status">{copied?'剪贴板里现在是连接配置。完成设置后，回到帧序重新复制剪辑任务。':'复制配置会替换剪贴板里的任务。配置只需设置一次，复制任务时自动连接工程。'}</small>
  </Modal>}
 </>
}

export async function importBrief(){
 const p=state.snap?.project
 if(!p)return
 const body=await run<string>('brief')
 if(body==null||state.snap?.project.id!==p.id)return
 if(!body.trim())return toast('文档中没有可读的剧本内容',true)
 const save=async()=>{
   if(state.snap?.project.id!==p.id||p.revision!==state.snap?.project.revision)return toast('工程已更新，请重新导入剧本',true)
   if(await edit('导入剧本',{op:'project',patch:{brief:body}}))toast('已导入剧本 · '+body.length+' 字')
 }
 if(body===p.brief)return toast('剧本已在工程中')
 if(p.brief?.trim())confirmIt('替换工程剧本','旧剧本可从版本记录恢复。',save,'替换剧本')
 else await save()
}

export function MusicIntake({disabled=false,off=false,hasSong=false}:{disabled?:boolean;off?:boolean;hasSong?:boolean}){
 const busy=use('musicBusy'),count=use('musicCount')
 useEffect(()=>{
   if(count==null)void call<number>('music-count').then(n=>{if(state.musicCount==null)set({musicCount:n})}).catch(()=>{})
 },[count])
 return <button className="music-intake" type="button" disabled={busy||disabled} onClick={()=>void addMusic()}
   title="点击选择或拖入音乐文件夹 · 自动收录全部子文件夹并去重，AI 优先使用工程配乐，曲库只加入选中的歌">
   <Music2 size={14}/>{busy?'配乐入库中…':off?'不自动配乐':hasSong?'优先用工程配乐':count?'自动配乐 · '+count+' 首':'添加配乐文件夹'}
 </button>
}

export function AgentComposer({compact=false}:{compact?:boolean}){
 const p=useProject(),seq=active(p),client=use('agentClient'),access=use('access')
 const writing=use('writing'),remarks=use('remarks')
 const commenting=!!(writing||remarks)
 const spec=use('agent'),prefs=use('prefs'),tasks=use('tasks'),saving=use('save'),conflict=use('conflict'),band=use('recutBand')
 const sent=use('handoff'),visited=use('visited'),detail=use('external')
 const [extra,X]=useState(false),[posting,W]=useState(false),[error,E]=useState('')
 const lock=useRef(false),input=useRef<HTMLTextAreaElement>(null)
 const label=useId(),hint=useId(),options=useId()
 const name=agentName(client),timeline=!!lengthOf(seq),brief=!!p.brief?.trim()
 const importing=tasks.find(t=>t.kind==='import'&&running(t))
 const processing=tasks.find(t=>['agent','export','asr-direct','speech'].includes(t.kind)&&running(t))
 const delivery=tasks.find(t=>t.kind==='export'&&t.result?.direct&&t.state==='done')
 const adding=use('musicBusy')
 const busy=!!(adding||posting||saving||importing||processing)
 const usable=p.media.filter(a=>!a.offline&&!a.changed)
 const ids=spec.ids.length?usable.filter(a=>spec.ids.includes(a.id)).map(a=>a.id):usable.map(a=>a.id)
 const scope=access.on?access.ids:ids
 const nothing=!usable.length&&!timeline
 const change=(v:Partial<JobSpec>)=>{E('');set({agent:{...state.agent,...v}})}
 const defaults=timeline?directorTask:brief?'按剧本顺序剪成完整短片，保留原声和重要台词，让开头尽快进入故事。':'选出有信息量的镜头，剪成完整短片，保留原声，删去重复和无效停顿。'
 const prompt=[spec.prompt.trim()||defaults,spec.target?'目标时长 '+spec.target+' 秒。':'',spec.ratio?'成片画幅 '+spec.ratio+'。':''].filter(Boolean).join('\n')
 const count=use('musicCount')
 const copied=access.on&&sent?.client===client&&sent.project===p.id
 const movie=!!(spec.export&&(!access.on||access.export&&access.edit))
 const captions=!!(spec.captions&&(!access.on||access.words))
 const signature=JSON.stringify([prompt,movie,captions])
 const same=copied&&sent.prompt===signature&&sent.sequence===seq.id
 const restricted=access.on&&(!access.edit||!access.words||!access.frames||!access.export||brief&&!access.script||scope.length<usable.length)
 const changed=!!(copied&&!same&&!visited)
 const segment=timeline&&(!!band||recutPrompt(spec.prompt))
 const go=async()=>{
   if(lock.current||busy||!isClient(client)||state.agentClient!==client)return
   if(conflict)return popup('conflict')
   if(nothing)return void run('import')
   if(segment)return popup('recut',{seed:spec.prompt.slice(0,500)})
   if(access.on&&!access.ids.length&&!timeline)return popup('external')
   lock.current=true;W(true);E('');clock.stop()
   try{
     await call('agent-copy',{project:p.id,revision:p.revision,sequence:seq.id,client,access,ids,prompt,movie,captions})
     if(state.snap?.project.id===p.id){
       set({editorialReview:undefined,handoff:{client,project:p.id,prompt:signature,sequence:seq.id,task:prompt},visited:false,external:''})
       X(false)
     }
   }catch(e){E(String((e as Error).message||e).replace(/^Error invoking remote method .*?Error: /,''))}
   finally{lock.current=false;W(false)}
 }
 const preset=(prompt:string)=>{change({prompt});input.current?.focus()}
 const disconnect=async()=>{
   if(state.snap?.project.id!==p.id)return
   try{await call('external',{project:p.id,on:false});toast('已断开外部连接')}catch(e){fail(e)}
 }
 const allowLibrary=!access.on?ids.length===usable.length:!!access.imports&&scope.length===usable.length
 const scan=useMemo(()=>{
   if(!copied||!visited||!timeline||!access.edit||!access.words||restricted)return
   return directReview(p,direction(sent?.task||prompt),new Set(scope),allowLibrary?count||0:0)
 },[copied,visited,timeline,p,access,restricted,sent,prompt,allowLibrary,count])
 const checked=use('editorialReview')
 const flags=scan&&checked?.revision===p.revision&&checked?.project===p.id?checked.flags:[]
 const [flagIndex,nextFlag]=useState(0)
 const point=flags[flagIndex%flags.length]
 const needs=scan&&[scan.assembly?'疑似整段拼接':'',scan.music.missing?'缺少配乐':'',scan.replays.length?'可能重复播放':'',point?flags.length+' 处待看':''].filter(Boolean).join(' · ')
 const follow=async()=>{
   if(!scan||!sent||!needs||!access.on)return
   const correction=['请接着检查当前工程 '+p.id+'，先读 zx_status 核对项目，使用最新 revision。保留原稿和锁定内容，先看 zx_audit.review。',
    scan.assembly?'画面疑似顺拼。用 zx_contact 重新看动作、反应、剪点和落点，删去重复、无信息段，保持对白完整。':'',
    scan.replays.length?'对照 replays 的源时间检查重复动作，保留有意义的部分。':'',
    ...flags.slice(0,8).map(f=>'F'+f.frame+'–'+(f.stop-1)+' '+f.message),
    point?'对照 zx_screen 的 center 前后帧和同秒转写逐处复核，先修影响叙事及声音的问题，保留有意设计。按 review.pass.next 复看修改后的版本。':'',
    scan.music.missing?'查 zx_music，从已提供的曲库选曲，用 zx_edit 单独提交 score 加配乐、避让对白。':'',
    '按原任务复检并交付，遵守原有权限和工具限制。'].filter(Boolean).join('\n')
   try{await window.zx.copy(correction);toast('返工要求已复制，粘贴到 '+name+' 的同一对话发送')}catch(e){fail(e)}
 }
 const tip=access.on?(access.edit?'已授权 '+scope.length+' 份素材'+(access.script&&brief?'和剧本':'')+(movie?'，可导出':''):'仅可查看，不能修改工程'):
  '复制后可剪辑 '+scope.length+' 份素材'+(allowLibrary?'和后续素材':'')+(brief?'、读取剧本':'')+(allowLibrary&&direction(prompt).music!=='off'?'、从曲库选歌':'')+(movie?'并导出':'')+'。客户端可能使用云端模型。'
 const title=posting?'正在复制…':importing?'正在导入素材…':processing?'任务进行中':nothing?'选择素材':segment?'选择重剪范围':access.on&&!access.ids.length&&!timeline?'选择授权素材':!access.on?'复制给 '+name:same?'重新复制给 '+name:'复制任务给 '+name
 const status=changed?'要求已变更，请重新复制。':copied&&!visited&&sent?.replaced?'已复制连接配置，设置完成后请重新复制剪辑任务。':copied&&!visited?'任务已复制。请在 '+name+' 聊天框按 Ctrl+V 粘贴并发送，保持帧序打开。':visited&&access.on?'外部 Agent 已访问 · '+(detail||'等待下一步'):access.on?'已授权，等待外部 Agent 访问':''
 const service=()=>{
   if(compact||!prefs.model||!prefs.url)return popup('settings',{tab:'agent'})
   chooseClient('local')
   set({agent:{...state.agent,mode:'auto',useCloud:true,requireService:true,useAI:true,sendText:false,sendVision:false,reviewSource:false}})
 }
 const scriptButton=<button type="button" disabled={busy} onClick={importBrief}><FileText size={14}/>{brief?'已导入剧本 · '+p.brief!.length+' 字':'导入剧本'}</button>
 const guidance=<div className="ac-guidance">
    <div className="ac-footnote" id={hint}>
     {error?<span role="alert">{error}</span>:nothing?'选好素材后再复制任务到 '+name+'。':<>{(!copied||restricted)&&tip}
      {restricted&&<button type="button" className="link" onClick={()=>popup('external')}>部分权限受限，查看范围</button>}</>}
    </div>
    {needs&&<div className="ac-recheck"><span>{needs}</span>{point&&<><button type="button" className="link" title={point.message} onClick={()=>{clock.stop();gotoFrame(point.frame)}}>看 {tc(point.frame,seq.fps)}</button>{flags.length>1&&<button onClick={()=>{nextFlag(flagIndex+1);gotoFrame(flags[(flagIndex+1)%flags.length].frame)}}>下一处</button>}<span className="fb-flag">{point.message}</span><button type="button" className="link" onClick={()=>markHere(-1,point.frame)}>标记这处</button></>}<button type="button" className="link" onClick={follow}><Copy size={13}/>复制返工要求</button></div>}
    {access.on&&<div className="ac-status">
     <span role="status">{copied&&!visited?<ClipboardCheck size={15}/>:<ShieldCheck size={15}/>}{status}</span>
     {(!copied||visited)&&<button type="button" className="link" onClick={()=>popup('journal',{live:true})}>跟随进度</button>}
     {copied&&!visited&&<ClientHelp client={client} onConfigCopied={()=>{if(state.handoff===sent)set({handoff:{...sent,replaced:true}})}}/>}
     <button type="button" disabled={posting} onClick={()=>access.remember||processing?confirmIt('断开外部连接','本次外部任务会停止，并取消此工程的连接授权。',disconnect,'断开'):disconnect()}><Unplug size={14}/>断开</button>
    </div>}

   </div>
 const submit=<div className="ac-submit">
     {!compact&&guidance}
     {!nothing&&<button type="button" className="ac-more" disabled={busy} onClick={()=>run('import')}><Plus size={15}/>补充素材</button>}
     <Button className="primary" disabled={busy} icon={posting||importing?LoaderCircle:nothing?Plus:segment?Scissors:same?Check:Copy} onClick={go}>{title}</Button>
   </div>
 return <div className={'agent-compose'+(compact?' compact':'')}>
   <div className="ac-body">
    <div className="ac-tools">
      <AgentPicker disabled={busy}/>
      {compact&&scriptButton}
      {allowLibrary&&<MusicIntake disabled={busy} off={direction(prompt).music==='off'} hasSong={usable.some(isSong)}/>}
      <div className="ac-links">
       <button type="button" onClick={()=>popup('external')} title="选择授权范围和复制客户端配置"><Plug size={14}/>连接设置</button>
       <button type="button" aria-label="剪辑回放" title="查看历史步骤和版本" onClick={()=>popup('journal')}><History size={14}/>回放</button>
      </div>
    </div>
    {commenting?<Feedback name={name} busy={busy}/>:<><div className="ac-text">
     <div className="ac-label"><label htmlFor={label}>剪辑要求</label><span>选填</span>
       {!compact&&scriptButton}
     </div>
     <textarea id={label} ref={input} value={spec.prompt} onChange={e=>change({prompt:e.currentTarget.value})} maxLength={5000}
       rows={compact?2:3} placeholder={defaults} aria-describedby={hint}
       onKeyDown={e=>{if(e.ctrlKey&&e.key==='Enter'&&!e.nativeEvent.isComposing&&!e.repeat){e.preventDefault();void go()}}}/>
     <div className="ac-samples">
      {timeline&&<button className="fb-start" type="button" onClick={()=>markHere()}><MessageSquarePlus size={14}/>{band?'标记选区':'这里要改'}</button>}
      {brief?<button type="button" onClick={()=>preset('按剧本顺序剪完这集，核对人物和原声，保留重要对白，删掉重复动作。')}>按剧本剪</button>:<button type="button" onClick={()=>preset('把素材剪成 30 秒竖屏短片，开头先给出最有吸引力的画面，保留原声。')}>30 秒短片</button>}
      <button type="button" onClick={()=>preset('剪掉口误、重复和长停顿，保留自然呼吸，核对字幕与口型。')}>精简口播</button>
      {timeline&&<button type="button" disabled={busy} onClick={()=>popup('recut',{seed:segment?spec.prompt.slice(0,500):''})}><Scissors size={13}/>局部重剪</button>}
      <button type="button" aria-expanded={extra} aria-controls={options} onClick={()=>X(!extra)}><SlidersHorizontal size={13}/>选项</button>
     </div>
     {compact&&submit}
    </div>
    <div id={options} hidden={!extra} className="ac-options">
     <Switch checked={captions} disabled={access.on&&!access.words} onChange={captions=>change({captions})}>校对字幕</Switch>
     <Switch checked={movie} disabled={access.on&&(!access.export||!access.edit)} onChange={v=>change({export:v})}>导出成片</Switch>
     {!compact&&<button type="button" className="link" onClick={()=>popup('orders')}>剪辑方案</button>}
     <button type="button" className="link" onClick={service}>{!compact&&prefs.model&&prefs.url?'切换到模型服务 · '+prefs.model:'配置 DeepSeek 等模型服务'}</button>
     {prefs.asrReady===false&&<small>未装字幕包，Agent 可用已有字幕核对。</small>}
    </div>
    </>}
    {compact&&!commenting&&guidance}
    {!compact&&delivery&&<button type="button" className="link ac-file" onClick={()=>run('reveal',{file:delivery.result.file})}><FolderOpen size={15}/>查看已导出的成片</button>}
   </div>
   {!compact&&!commenting&&submit}
 </div>
}
