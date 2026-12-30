
import React,{Component,useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Home as HomeIcon,ChevronDown,Settings2,Settings,Keyboard,PanelTopClose,Minus,Square,Copy,X,House,FolderOpen,History,Undo2,Redo2,CloudCheck,CheckCheck,HardDrive,ArrowUpFromLine,ListChecks,LoaderCircle,Check,Plug,FolderInput,FileVideo,ArrowLeft,Monitor,ChevronRight} from 'lucide-react'
import {active,lengthOf} from '../core/model'
import {clock} from './clock'
import {close,toast,use,set,state,popup,run,call,edit,dropFiles,addMusic,start,fail,version,restore,home,running} from './store'
import {Toast,ContextMenu,Icon,Button,actions,Logo,Modal,Footer} from './common'
import {SpeechDialog,AssetDialog,TranscriptDialog} from './library'
import {SettingsDialog,ConnectionDialog} from './settings'
import {DisplayDialog,useOutputLifetime} from './program-output'
import {SpatialDialog} from './spatial'
import {LayoutDialog} from './layout'
import {PanelsTopLeft} from 'lucide-react'
import {BeatMap} from './beatmap'
import {DirectionDialog} from './arc'
import {RegisterDialog} from './registration'
import {WorldDialog} from './world'
import {StageDialog} from './stage'
import {SourceDesk} from './source-desk'
import {TemplatesDialog} from './templates'
import {RegionsDialog} from './regions'
import {PaceDesk} from './pace'
import {SceneEditor} from './scenes'
import {SteadyEditor} from './steady'
import {GraphEditor} from './grapheditor'
import {RecutDialog} from './recut'
import {PrecisionDialog} from './precision'
import {ControlDialog} from './control'
import {KeyDialog} from './keyer'
import {SampleColor} from './grading'
import {RackDialog} from './rack'
import {BatchDialog} from './batch'
import {SignoffDialog} from './signoff'
import {PointerButton,LivePointers} from './ai-pointer'
import {ExportDialog,TasksDialog,WatchDialog} from './export'
import {Home,Create} from './home'
import './base.css'
import './app.css'
import {RelinkDialog} from './relink'
import {ConflictDialog,DuplicateDialog,GoTo,Rename,MarkDialog,HistoryDialog} from './project'
import {VoiceDialog} from './voice'
import {AutomationDialog} from './automation'
import {IsolationDialog} from './isolation'
import {SpectralDialog} from './spectral'
import {ChannelsDialog} from './channels'
import {RigDialog} from './rig'
import {PinDialog} from './pin'
import {Commands} from './commands'
import {Search} from 'lucide-react'
import {Handbook} from './handbook'
import {JournalDialog} from './journal'
import {KeyboardDialog,shortcut} from './keys'
import {FrameSequenceDialog} from './image-sequence'
import {ExchangeDialog,HandoffDialog} from './exchange'
import {AttributesDialog} from './timeline'
import {TrackList} from './track-list'
import {TrackMatteDialog} from './track-matte'
import {VoiceCutDialog} from './voicecut'
import {AlignDialog} from './align'
import {RhythmDialog} from './rhythm'
import {FigureDialog} from './figure'
import {CompoundDialog} from './compound'
import {BoardDialog} from './board'
import {PaperDialog} from './paper'
import {PSDDialog} from './psd'
import {CaptionSheet} from './sheet'
import {TranslationDialog} from './translation'
import {OptionalPack} from './model-packs'
import {LettersDialog} from './letters'
import {TypeDialog} from './typography'
import {OrdersDialog} from './orders'
import {DeformDialog} from './deform'
import {SubjectDialog} from './subject'
import {PortraitDialog} from './portrait'
import {WarpDialog} from './retime'
import {RotoDialog} from './roto'
import {TrackingDialog,PolygonDialog} from './tracking'
import {ProofDialog} from './proof'
import {ShotZoom} from './shot-panel'
import {CompareDialog} from './compare'
import {ConformDialog} from './conform'
import {Editor} from './editor'
import {Focus} from './focus'
import {SeriesPage} from './series'
import {enterFocus,enterSeries,leaveFocus} from './ai-mode'
import {WandSparkles} from 'lucide-react'
import {Clapperboard,SlidersVertical,Layers3,Palette} from 'lucide-react'
import {selectWorkspace,type Workspace} from './store'
import {LayoutShortcut} from './layout'
function WorkspaceBar(){
 const ws=use('workspace')
 const items:[Workspace,string,typeof Clapperboard][]=[['edit','剪辑',Clapperboard],['fx','合成',Layers3],['color','调色',Palette],['mix','混音',SlidersVertical]]
 const select=selectWorkspace
 return <nav className="workspace-bar" aria-label="工作区"><button className="switch-ai" onClick={enterFocus}><WandSparkles size={15}/>AI 剪辑</button>{items.map(([key,label,Icon])=><button key={key} aria-pressed={ws===key} title={label+'工作区'} className={ws===key?'active':''} onClick={()=>select(key)}><Icon size={15}/>{label}</button>)}<LayoutShortcut/></nav>
}

function Queue(){
 const tasks=use('tasks'),t=tasks.find(running)
 return <button aria-label="任务中心" title="任务中心" onClick={()=>popup('tasks')} className={'queue ghost'+(t?' busy':'')}>{t?<><LoaderCircle size={15} className="spin"/>{Math.round(t.progress*100)}%</>:<><ListChecks size={16}/>任务</>}</button>
}
function Title(){
 const snap=use('snap'),max=use('max'),access=use('access'),save=use('save'),conflict=use('conflict'),ai=use('aiMode')
 const tasks=use('tasks'),series=tasks.find(t=>t.kind==='series'&&running(t))
 if(ai)return <header className="titlebar ai-title">
  <button className="brand" title="返回首页" onClick={()=>snap?home():leaveFocus()}><Logo size={22}/>帧序</button>
  <div className="sep"/><button className="ai-back" onClick={()=>snap?home():leaveFocus()}><House size={15}/>首页</button>
  <span className="ai-mark"><WandSparkles size={15}/>AI 剪辑</span>
  {snap&&<span className="ellipsis">{snap.project.name}</span>}
  <span className="grow"/>
  {snap&&<PointerButton compact/>}
  {snap&&<Button icon={Clapperboard} onClick={leaveFocus}>专业编辑</Button>}
  <div className="win-controls"><Icon icon={Minus} title="最小化" size={16} onClick={()=>run('min')}/><Icon icon={max?Copy:Square} size={13} title={max?'还原窗口':'最大化'} onClick={()=>run('max')}/><Icon className="close" icon={X} title="返回首页" size={17} onClick={()=>snap?home():leaveFocus()}/></div>
 </header>
 return <header className={'titlebar'+(!snap?' homebar':'')}>
  <button title={snap?'返回首页':'关于帧序'} className="brand" onClick={()=>snap?home():popup('about')}><Logo size={23}/>帧序{!snap&&<small>STUDIO</small>}</button>
  {snap&&<>
   <div className="sep"/><Icon icon={House} title="返回首页" onClick={home}/><button title={snap.file} className="bar-name" onClick={e=>actions(e,[
    {label:'重命名工程',run:()=>popup('rename')},{label:'时间线设置',run:()=>popup('sequence')},{label:'在文件夹中显示',run:()=>run('reveal',{file:snap.file})},
    {label:'另存工程副本',keys:'Ctrl Shift S',sep:true,run:()=>popup('duplicate')},{label:'打包工程和素材',run:()=>popup('duplicate',{pack:true})},{label:'核对打包素材',run:()=>popup('verifyPack')},{label:'批量重连原片',run:()=>popup('locate')},{label:'导入图片序列',run:()=>popup('imageSequence')},{label:'导入分层设计稿 · PSD',run:()=>popup('psd')},{label:'时间线模板',run:()=>popup('templates')},{label:'交给 AE / 剪映',run:()=>popup('handoff')},{label:'时间线交换 · OTIO',run:()=>popup('exchange')},{label:'剪辑回放',keys:'Ctrl J',run:()=>popup('journal')},{label:'返回首页',run:home,sep:true}
   ])}><span className="ellipsis">{snap.project.name}</span><ChevronDown size={13}/></button>
   <button className="saved" style={conflict?{color:'#ffbc78'}:undefined} onClick={()=>popup(conflict?'conflict':'history')} title={conflict?'检查磁盘冲突':'自动保存 · 查看历史版本'}>{save?<LoaderCircle className="spin" size={13}/>:<CheckCheck size={14}/>}<span>{conflict?'版本冲突':save?'保存中':'已保存'}</span> {version(snap.project.revision)}</button>
   <div className="sep"/><Icon className="step-back" icon={Undo2} title="撤销  Ctrl Z" disabled={!snap.undo} onClick={()=>restore('undo')}/><Icon icon={Redo2} title="重做  Ctrl Y" disabled={!snap.redo} onClick={()=>restore('redo')}/>
  </>}
  <span className="grow"/>
  {snap&&<><WorkspaceBar/><span className="grow"/><Icon className="tool-find" icon={Search} title="查找工具与内容  Ctrl K" onClick={()=>popup('commands')}/><Queue/><PointerButton/><Icon className="past" icon={History} title="版本记录" onClick={()=>popup('history')}/><Icon className={'bridge'+(access.on?' linked':'')} icon={Plug} title="外部 Agent 连接" onClick={()=>popup('external')}/></>}
  {!snap&&series&&<Button icon={LoaderCircle} className="soft" onClick={enterSeries}>分集剪辑中 · {Math.round(series.progress*100)}%</Button>}
  <Icon icon={Keyboard} size={17} title="快捷键  F1" onClick={()=>popup('keyboard')}/><Icon icon={Settings} size={17} title="偏好设置" onClick={()=>popup('settings')}/>
  {snap&&<Button icon={ArrowUpFromLine} className="primary export" size={15} onClick={()=>popup('export')}>导出</Button>}
  <div className="win-controls"><Icon icon={Minus} title="最小化" size={16} onClick={()=>run('min')}/><Icon icon={max?Copy:Square} size={13} title={max?'还原窗口':'最大化'} onClick={()=>run('max')}/><Icon className="close" icon={X} title={snap?'关闭工程，返回工程选择':'退出帧序'} size={17} onClick={()=>run('quit')}/></div>
 </header>
}
function ReturnHome(){
 const tasks=use('tasks').filter(running)
 const [wait,W]=useState(false),[stopping,S]=useState(false)
 const paused=tasks.filter(t=>t.state==='paused')
 useEffect(()=>{
   if(!tasks.length){
     const timer=window.setInterval(()=>{if(state.modal?.name==='returnHome')void home()},260)
     return ()=>clearInterval(timer)
   }
 },[tasks.length])
 return <Modal title="返回工程选择" footer={<>
   {!stopping&&!!tasks.length&&<Button className="danger" onClick={()=>S(true)}>取消任务</Button>}
   <span className="grow"/><Button onClick={close}>继续工作</Button>
   {stopping?<Button className="danger" disabled={!tasks.length} onClick={async()=>{
     S(false);W(true)
     for(const t of tasks)await run('task',{id:t.id,action:'cancel'})
   }}>确认取消并返回</Button>:!wait&&tasks.length>0?<Button className="primary" disabled={!!paused.length} onClick={()=>W(true)}>完成后返回</Button>:null}
 </>}>
 <div className="form">
 <p>{stopping?'要取消下列任务并返回工程选择吗？未提交的剪辑和未完成的导出可能丢失。':paused.length?'有任务已暂停。请先回到任务中心继续或取消任务。':!tasks.length?'正在整理工程和剪辑记录…':wait?'任务完成后会自动返回。也可以选择继续工作。':'工程仍在处理任务。关闭工程会断开外部连接，已保存的版本会保留。'}</p>
 {tasks.slice(0,5).map(t=><div className="between" key={t.id}><span className="ellipsis">{t.title} · {t.detail}</span><span>{Math.round(t.progress*100)}%</span></div>)}
 </div></Modal>
}
function Dialogs(){
 const modal=use('modal'),packs=use('prefs').packs
 if(!modal)return null
 const {name,data}=modal
 if(name==='translate'&&packs?.vision===false)return <OptionalPack id="vision"><small>你也可以导入已翻译好的 SRT 或 VTT 字幕。</small></OptionalPack>
 if(name==='isolation'&&packs?.audio===false)return <OptionalPack id="audio"/>
 if((name==='subject'||name==='portrait')&&packs?.cutout===false)return <OptionalPack id="cutout"/>
 if(name==='journal')return <JournalDialog requested={data.id} follow={data.live} job={data.job}/>
 if(name==='returnHome')return <ReturnHome/>
 if(name==='create'||name==='sequence'||name==='newseq')return <Create key={name} kind={name}/>
 if(name==='imageSequence')return <FrameSequenceDialog/>
 if(name==='exchange')return <ExchangeDialog/>
 if(name==='handoff')return <HandoffDialog data={data}/>
 if(name==='attributes')return <AttributesDialog data={data}/>
 if(name==='trackList')return <TrackList/>
 if(name==='trackMatte')return <TrackMatteDialog id={data.id}/>
 if(name==='voicecut')return <VoiceCutDialog/>
 if(name==='align')return <AlignDialog input={data}/>
 if(name==='rhythm')return <RhythmDialog id={data.id}/>
 if(name==='figure')return <FigureDialog data={data}/>
 if(name==='compound')return <CompoundDialog data={data}/>
 if(name==='board')return <BoardDialog/>
 if(name==='paper')return <PaperDialog/>
 if(name==='psd')return <PSDDialog/>
 if(name==='cueSheet')return <CaptionSheet/>
 if(name==='translate')return <TranslationDialog/>
 if(name==='letters')return <LettersDialog id={data?.id}/>
 if(name==='typography')return <TypeDialog id={data.id}/>
 if(name==='orders')return <OrdersDialog/>
 if(name==='deform')return <DeformDialog id={data.id} at={data.at}/>
 if(name==='subject')return <SubjectDialog id={data.id} at={data.at}/>
 if(name==='portrait')return <PortraitDialog id={data.id}/>
 if(name==='retime')return <WarpDialog id={data.id}/>
 if(name==='tracking')return <TrackingDialog id={data.id}/>
 if(name==='roto')return <RotoDialog id={data.id}/>
 if(name==='poly')return <PolygonDialog id={data.id}/>
 if(name==='proof')return <ProofDialog/>
 if(name==='speech')return <SpeechDialog data={data}/>
 if(name==='asset')return <AssetDialog id={data.id}/>
 if(name==='transcript')return <TranscriptDialog id={data.id}/>
 if(name==='export')return <ExportDialog data={data}/>
 if(name==='tasks')return <TasksDialog key={data.id} id={data.id}/>
 if(name==='arc')return <DirectionDialog/>
 if(name==='beatmap')return <BeatMap/>
 if(name==='register')return <RegisterDialog {...data}/>
 if(name==='world')return <WorldDialog match={data.match} id={data.id} particles={data.particles} plates={data.plates} reel={data.reel}/>
 if(name==='art')return <StageDialog id={data.id}/>
 if(name==='sourceDesk')return <SourceDesk {...data}/>
 if(name==='templates')return <TemplatesDialog saving={data?.saving}/>
 if(name==='regions')return <RegionsDialog id={data.id} i={data.i}/>
 if(name==='pace')return <PaceDesk id={data?.id}/>
 if(name==='scenes')return <SceneEditor id={data.id}/>
 if(name==='steady')return <SteadyEditor id={data.id}/>
 if(name==='graph')return <GraphEditor id={data.id} axis={data.axis}/>
 if(name==='recut')return <RecutDialog seed={data.seed} notes={data.notes} videoIds={data.videoIds}/>
 if(name==='precision')return <PrecisionDialog id={data.id}/>
 if(name==='control')return <ControlDialog id={data.id}/>
 if(name==='keyer')return <KeyDialog id={data.id}/>
 if(name==='sample')return <SampleColor {...data}/>
 if(name==='rack')return <RackDialog id={data.id}/>
 if(name==='batch')return <BatchDialog data={data}/>
 if(name==='signoff')return <SignoffDialog data={data}/>
 if(name==='watch')return <WatchDialog task={data.task} path={data.path}/>
 if(name==='external')return <ConnectionDialog/>
 if(name==='settings'||name==='about')return <SettingsDialog page={name==='about'?'about':data.tab} expandModels={!!data?.pack}/>
 if(name==='locate'||name==='verifyPack')return <RelinkDialog verify={name==='verifyPack'}/>
 if(name==='conflict')return <ConflictDialog/>
 if(name==='duplicate')return <DuplicateDialog pack={data.pack}/>
 if(name==='voice')return <VoiceDialog/>
 if(name==='automation')return <AutomationDialog track={data.id}/>
 if(name==='isolation')return <IsolationDialog id={data.id}/>
 if(name==='spectral')return <SpectralDialog id={data.id}/>
 if(name==='channels')return <ChannelsDialog data={data}/>
 if(name==='rig')return <RigDialog id={data.id}/>
 if(name==='pin')return <PinDialog id={data.id}/>
 if(name==='commands')return <Commands/>
 if(name==='history')return <HistoryDialog/>
 if(name==='marker')return <MarkDialog data={data}/>
 if(name==='rename')return <Rename track={data.track}/>
 if(name==='go')return <GoTo/>
 if(name==='handbook')return <Handbook/>
 if(name==='display')return <DisplayDialog/>
 if(name==='spatial')return <SpatialDialog id={data.id}/>
 if(name==='desk')return <LayoutDialog/>
 if(name==='keyboard')return <KeyboardDialog/>
 if(name==='conform')return <ConformDialog data={data}/>
 if(name==='filmCheck')return <ShotZoom start={data.start} exit={close} issue={data.issue}/>
 if(name==='compare')return <CompareDialog data={data}/>
 if(name==='confirm')return <Modal title={data.title} footer={<Footer danger onOK={()=>{close();data.yes()}} ok={data.ok}/>}><p>{data.body}</p></Modal>
 return null
}
function Workbench(){
 useOutputLifetime()
 const snap=use('snap'),ready=use('ready'),ai=use('aiMode'),[drop,D]=useState(false),[musicDrop,M]=useState(false)
 useEffect(()=>{
  const file=(e:DragEvent)=>e.dataTransfer?.types.includes('Files')
  const musicArea=(e:DragEvent)=>!!(e.target as HTMLElement)?.closest('.music-library,.music-intake')
  const drag=(e:DragEvent)=>{if(!file(e))return;e.preventDefault();if(state.aiMode==='series')return;if(!state.modal){e.dataTransfer!.dropEffect='copy';M(musicArea(e));D(true)}}
  const done=(e:DragEvent)=>{if(!file(e))return;e.preventDefault();D(false);if(state.aiMode==='series')return;if(state.modal)return
    const files=Array.from(e.dataTransfer!.files)
    if(musicArea(e))void addMusic(window.zx.paths(files))
    else void dropFiles(files,!!(e.target as HTMLElement)?.closest('.timeline'))
  }
  const leave=(e:DragEvent)=>{if(!e.relatedTarget)D(false)}
  const ctx=(e:MouseEvent)=>{if(!(e.target as HTMLElement).closest('input,textarea'))e.preventDefault()}
  window.addEventListener('dragover',drag);window.addEventListener('drop',done);window.addEventListener('dragleave',leave);window.addEventListener('contextmenu',ctx)
  return ()=>{window.removeEventListener('dragover',drag);window.removeEventListener('drop',done);window.removeEventListener('dragleave',leave);window.removeEventListener('contextmenu',ctx)}
 },[])
 if(!ready)return null
 return <div className="app"><Title/>{snap?(ai==='focus'?<Focus key={snap.project.id}/>:<Editor/>):ai==='series'?<SeriesPage/>:<Home/>}
  {drop&&<div className="drop-cover"><FolderInput size={40}/>{musicDrop?'松开以收录全部配乐，自动跳过重复':ai==='focus'?'松开以导入素材，纯音乐文件夹会加入曲库':'松开以导入本地素材或打开工程'}</div>}
  {snap&&!ai&&<LivePointers key={snap.project.id}/>}<ContextMenu/><Dialogs/><Toast/>
 </div>
}
class Boundary extends Component<React.PropsWithChildren,{error?:string}>{
 state={error:''}
 static getDerivedStateFromError(e:Error){return {error:e.message}}
 render(){return this.state.error?<div className="empty"><h2>界面需要重新载入</h2><p>{this.state.error}</p><Button className="primary" onClick={()=>location.reload()}>恢复工作区</Button></div>:this.props.children}
}
window.addEventListener('keydown',e=>{
 if(state.aiMode==='series'){
   if(e.key==='Escape'&&!state.modal&&!state.menu&&!(e.target as HTMLElement)?.closest('textarea,input,select')&&!document.fullscreenElement)leaveFocus()
   return
 }
 shortcut(e)
})
window.addEventListener('unhandledrejection',e=>fail(e.reason))
createRoot(document.getElementById('root')!).render(<Boundary><Workbench/></Boundary>)
start().catch(e=>{const box=document.getElementById('root')!;box.textContent='启动失败 · '+e.message;console.error(e)})
