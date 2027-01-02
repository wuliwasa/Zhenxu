
import React,{useState,useEffect,useMemo} from 'react'
import {Folder,ArrowUpFromLine,FolderOpen,Download,LoaderCircle,TriangleAlert,CheckCircle2,Clock3,CirclePause,CircleStop,Play,RefreshCcw,FileText,FileVideo2,ChevronRight,Clapperboard,Check,ScanSearch,LayoutList,ScanEye,History,ArrowLeft,FileCheck2} from 'lucide-react'
import {type OutputSettings,type Task,type Prefs,type JobSpec,type Report,active,tc,clamp,end,findClip,lengthOf,sizeLabel,fpsText} from '../core/model'
import {use,useProject,useSeq,getS,edit,state,set,call,run,fail,close,popup,dirname,basename,toast,running,when,version,gotoFrame} from './store'
import {clock} from './clock'
import {Footer,Button,Select,Switch,Tabs,Field,Modal,NumberBox,Icon,FolderPick,Empty} from './common'
import {useDeliveryPreview} from './delivery-preview'
import {hasField} from '../core/spatial'
import {deepAvailable,deepNote} from '../core/depth'
import {QueueDetails} from './batch'
import {TaskControl} from './agent'
import './dialogs.css'
const formats:[OutputSettings['format'],string][]=[['mp4','MP4'],['mov','MOV'],['webm','WebM'],['wav','WAV 音频'],['srt','SRT 字幕'],['png','PNG 单帧'],['frames','PNG 序列']]
export function ExportDialog({data}:{data:any}){
 const snap=use('snap')!,p=snap.project,s=active(p),sel=use('focus'),prefs=use('prefs')
 const o=data.options as OutputSettings|undefined
 const [format,F]=useState<OutputSettings['format']>(o?.format||data.format||'mp4')
 const [name,N]=useState(o?.name||p.name+' - '+s.name+' '+version(p.revision)),[dir,D]=useState(o?.folder||dirname(snap.file)+'\\导出')
 const [quality,Q]=useState<OutputSettings['quality']>(o?.quality||'high'),[codec,C]=useState<OutputSettings['codec']>(o?.codec||'auto')
 const [precise,precision]=useState<boolean|undefined>(o?.deep)
 const [alpha,X]=useState(o?.alpha??true)
 const [height,H]=useState(o?.height||0),[subs,S]=useState(o?.subs??true),[sidecar,B]=useState(o?.sidecar??true),[qc,V]=useState(o?.qc??true)
 const [stems,Z]=useState(!!(data.stems||o?.stems)),[normalize,L]=useState(o?.normalize||0)
 const [rate,K]=useState((o?.bitrate||0)/1000),[gop,G]=useState(o?.gop||60),[ab,A]=useState(o?.audioRate||0),[silent,M]=useState(!!o?.silent)
 const [audioLayout,space]=useState(o?.foldDown?'fold':(o?.surround??hasField(s))?'six':'two')
 const surround=audioLayout==='six'
 const [mux,Y]=useState(!!o?.mux)
 const [region,R]=useState('all'),[busy,W]=useState(false)
 const band=use('recutBand')
 const len=lengthOf(s),selected=sel.flatMap(id=>findClip(s,id)?.c||[]),hasRange=(s.in!=null||s.out!=null)&&(s.in||0)<len
 const video=['mp4','mov','webm'].includes(format),still=format==='png'
 const sequence=format==='frames'
 const pro=format==='mov'&&(codec==='prores'||codec==='prores4444')
 const canDeep=deepAvailable(format,codec),deep=canDeep&&(precise??pro)
 const supportsAlpha=still||sequence||pro&&codec==='prores4444'
 const codes:[string,string][]=[['auto',prefs.hardware?'H.264 · 自动加速':'H.264 · CPU'],['hevc','HEVC / H.265'],['cpu','H.264 · 强制 CPU']]
 if(format==='mov')codes.push(['prores','ProRes 422 HQ'],['prores4444','ProRes 4444'])
 const range:[number,number]=still?[clamp(clock.frame,0,len-1),clamp(clock.frame+1,1,len)]:region==='band'&&band?band:region==='trim'?[(s.in||0),Math.min(s.out??len,len)]:region==='selection'&&sel.length?[Math.min(...selected.map(c=>c.start)),Math.max(...selected.map(c=>end(c)))]:[0,len]
 const scale=height&&(video||sequence)?height/Math.min(s.h,s.w):1
 const width=Math.round(s.w*scale/2)*2,h=Math.round(s.h*scale/2)*2
 const rows:[string,string][]=[['all','整条时间线']]
 const hasCaptions=s.tracks.some(t=>t.type==='text'&&!t.hidden&&t.clips.some(c=>c.caption&&!c.hidden&&c.start<range[1]&&c.start+c.len>range[0]))
 if(band)rows.push(['band','框选时间 · '+band.map(f=>tc(f,s.fps)).join(' – ')])
 if(hasRange)rows.push(['trim','出入点范围'])
 if(selected.length)rows.push(['selection','选中片段的时间范围'])
 const path=name.replace(/[\\/:*?"<>|]/g,'_').trim()+(still?' F'+range[0]:'')
 const settings=():OutputSettings=>({foldDown:audioLayout==='fold'&&(video&&!silent||format==='wav'&&!stems),surround:surround&&(video&&!silent||format==='wav'&&!stems),deep,mux:mux&&!silent&&['mov','mp4'].includes(format),bitrate:video&&!pro&&rate?Math.round(rate*1000):undefined,gop:video&&!pro?gop:undefined,silent:video&&silent,audioRate:video&&!pro&&ab?ab:undefined,name:path,folder:dir,format,quality,codec:(pro||!codec.startsWith('prores'))&&format!=='webm'?codec:'auto',height:video||sequence?height:0,alpha:alpha&&supportsAlpha,range,subs,qc,sidecar:sidecar&&video,stems:format==='wav'&&stems,normalize})
 const submit=async()=>{
  if(!len||!name.trim())return
  W(true)
  const id=await run('export',settings())
  W(false)
  if(id)popup('tasks',{id})
 }
 return <Modal title="导出" heading={<div className="row wide-gap"><button className="link" onClick={()=>popup('handoff',{folder:dir})}>交给 AE / 剪映</button><button className="link" onClick={()=>popup('batch',{options:settings()})}>批量导出与预设</button></div>} wide="medium" footer={<Footer onOK={submit} ok={still?'保存画面':'开始导出'} disabled={!len||!name.trim()||width>8192||h>8192} busy={busy} left={<span className="subtle">{still?'原始分辨率':tc(range[1]-range[0],s.fps)+' · '+Math.max(0,range[1]-range[0])+' 帧'}</span>}/>}>
   <div className="form export-form">
    {!len&&<p className="warn-note">当前时间线为空，请先加入素材。</p>}
    <div className="row wide-gap"><Field label="文件名"><input data-autofocus type="text" value={name} maxLength={86} onChange={e=>N(e.target.value)}/></Field><Field label="格式"><Select label="导出格式" value={format} onChange={v=>{F(v as OutputSettings['format']);if(v!=='mov'&&codec.startsWith('prores'))C('auto')}} items={formats}/></Field></div>
    <Field label="保存位置"><FolderPick value={dir} onChange={D}/></Field>
    {!still&&rows.length>1&&<Field label="导出范围"><Select value={region} label="导出范围" items={rows} onChange={R}/></Field>}
    {video&&hasCaptions&&<Field label="字幕">
     <Select label="导出字幕" value={subs?sidecar?'both':'burn':sidecar?'file':'none'} items={[[ 'burn','只显示在画面中' ],['both','显示在画面中，并另存 SRT'],['file','只另存 SRT 文件'],['none','不带字幕']]} onChange={v=>{S(v==='both'||v==='burn');B(v==='both'||v==='file')}}/>
    </Field>}
    {(sequence||still)&&hasCaptions&&<Switch checked={subs} onChange={S}>包含可见字幕</Switch>}
    {format==='wav'&&<Switch checked={stems} onChange={Z}>每条启用轨道单独输出 WAV，保留时间位置</Switch>}
    {format!=='srt'&&<details className="settings-fold export-more">
     <summary>更多导出设置<span className="ellipsis">{video?(silent?'无声':surround?'5.1 环绕':audioLayout==='fold'?'折叠为立体声':'立体声')+(mux&&!silent&&format!=='webm'?' · 内嵌分轨':'')+' · '+(pro?'ProRes':rate?rate+' Mbps':quality==='high'?'高清交付':quality==='review'?'快速审片':'高码率'):format==='wav'?'声道和响度':'画质和透明度'}</span></summary>
     <div className="form">
    {(video||sequence)&&<>
     <div className="row wide-gap"><Field label="分辨率"><Select label="分辨率" value={height} items={[[0,'与时间线一致'],[360,'360p'],[540,'540p'],[720,'720p'],[1080,'1080p'],[1440,'1440p'],[2160,'2160p']]} onChange={n=>H(+n)}/></Field>
      {video&&<Field label="编码器"><Select label="编码器" value={format==='webm'?'webm':codec} items={format==='webm'?[[ 'webm','VP9 · CPU']]:codes} onChange={v=>C(v as OutputSettings['codec'])}/></Field>}</div>
     {video&&!pro&&<div className="field"><span>画质</span><Tabs small items={[[ 'review','快速审片'],['high','高清交付'],['master','高码率']]} value={quality} onChange={Q}/></div>}
    </>}
    {canDeep&&<div>
     <Switch checked={deep} onChange={precision}>{sequence||still?'10 位合成并保存为 16 位 PNG':pro?'使用 10 位合成':'使用 HEVC Main 10 编码与 10 位合成'}</Switch>
     {deep&&<div className="subtle">SDR Rec.709 · 4:4:4 合成。适合高位深源和渐变，渲染较慢。{deepNote(s,range[0],range[1])}</div>}
    </div>}
     {video&&<div className="encoder-panel">
      {!pro&&<div className="row wide-gap">
       <Field label="视频目标 Mbps"><NumberBox label="视频目标码率" min={0} max={400} digits={1} value={rate} onChange={v=>K(v?Math.max(.2,v):0)}/></Field>
       <Field label="GOP 最大帧数"><NumberBox label="关键帧间隔" min={1} max={600} digits={0} value={gop} onChange={v=>G(Math.round(v))}/></Field>
       <Field label="音频 kbps"><Select label="音频码率" value={ab} disabled={silent||surround} items={[[0,'跟随画质'],...[64,96,128,160,192,224,256,320].map(n=>[n,n+' kbps'] as [number,string])]} onChange={v=>A(+v)}/></Field>
      </div>}
      {!pro&&<small>设为 0 时按画质自动分配。目标码率为平均值，实际大小随画面和编码器变化。</small>}
      <Switch checked={silent} onChange={M}>只保留画面，不输出声音</Switch>
     </div>}
    {video&&!silent&&format!=='webm'&&<div><Switch checked={mux} onChange={Y}>在成片中同时保留总混与独立音轨</Switch>{mux&&<p className="subtle">总混设为默认。另附各启用轨道的立体声{format==='mov'?' 24 位 PCM':' AAC'}，最多 31 条。响度规范化只应用于总混。</p>}</div>}
    {supportsAlpha&&<Switch checked={alpha} onChange={X}>保留透明通道，忽略画布底色</Switch>}
    {pro&&<small>帧内编码适合继续合成，输出文件较大。工作台通过本机代理回看 MOV。</small>}
    {(video&&!silent||format==='wav'&&!stems)&&<div>
     <div className="between"><span>总混声道</span><Select label="总混声道" value={audioLayout} items={[[ 'two','立体声'],['six','5.1 环绕声'],['fold','5.1 折叠至立体声']]} onChange={space}/></div>
     {audioLayout==='fold'&&<p className="subtle">按 5.1 空间位置折叠监听和交付。中置及后方 −3 dB，LFE 不混入。</p>}
     {surround&&<p className="subtle">{hasField(s)?'应用轨道空间定位':'当前没有空间定位。请先在混音工作区分配声道，否则只有前方左右两路。'}　{pro||format==='wav'?'PCM 24 位':'512 kbps'} · 48 kHz</p>}
    </div>}
    {(video&&!silent||format==='wav'&&!stems)&&<div className="between"><span>响度规范化</span><Select label="响度规范化" value={normalize} items={[[0,'保持混音'],[-14,'−14 LUFS'],[-16,'−16 LUFS'],[-18,'−18 LUFS'],[-23,'−23 LUFS']]} onChange={n=>L(+n)}/></div>}
    {(video||format==='wav')&&<Switch checked={qc} onChange={V}>导出后完整解码复检并保存审片记录</Switch>}
     </div>
    </details>}
    <div className="deliver-spec"><strong>{path}{sequence?' PNG 序列':'.'+format}</strong>
     <span>{video?width+' × '+h+' · '+fpsText(s.fps)+' fps · '+(format==='webm'?'VP9':pro?(codec==='prores'?'ProRes 422 HQ':'ProRes 4444'):codec==='hevc'?deep?'HEVC Main 10':'HEVC':'H.264')+(silent?' · 无声':format==='webm'?' / Opus':pro?' / PCM':' / AAC'):sequence?width+' × '+h+' · 无声音 · 从 F00000001.png 开始':still?width+' × '+h+' · '+tc(range[0],s.fps):format==='srt'?'UTF-8 · 仅导出可见字幕':'PCM · 24 bit · 48 kHz · '+(stems?'分轨':surround?'5.1 环绕':'立体声')}</span>
     <span>已有同名文件时自动编号，使用原始素材渲染。</span>
    </div>
    {(width>8192||h>8192)&&<p className="warn-note">尺寸超过 8192 像素，请降低分辨率。</p>}
   </div>
 </Modal>
}
type Archived={task:Task;spec?:JobSpec;project?:string}
const taskNames:Record<string,string>={recut:'局部重剪','asr-direct':'外部转写',portrait:'抠像',conform:'逐帧验版',batch:'批量导出',sync:'波形同步',locate:'查找原片',verify:'核对素材',relink:'批量重连',exchange:'时间线交换',rhythm:'声音节奏',retime:'变速',reframe:'智能构图',compound:'复合片段',track:'运动跟踪',proof:'合成预览',index:'素材检索',agent:'剪辑助手',export:'导出',pack:'工程副本',speech:'语音识别',import:'导入'}
const states:Record<Task['state'],string>={queued:'等待中',running:'处理中',paused:'已暂停',done:'已完成',error:'未完成',cancelled:'已取消'}
const taskIcons={queued:Clock3,running:LoaderCircle,paused:CirclePause,done:CheckCircle2,error:TriangleAlert,cancelled:CircleStop}
function ResultFiles({t}:{t:Task}){
 const r=t.result
 if(t.kind==='exchange'&&r?.file&&basename(r.file)==='draft_content.json'){
   const file=r.file
   return <>
     <h4>{basename(dirname(file))}</h4>
     <p>在剪映首页打开这份草稿。若首页没显示，保存当前工作后重启剪映。</p>
     {r.linked?<p>已关联原片。选中视频，向外拖动两端即可恢复画面和原声。若左侧没有空间，先把片段向右移。请勿移动原片。</p>
       :<p>分镜、声音和对白已排好，无需再导入字幕。要拖回剪掉的画面，请用「关联原片」重新生成草稿。</p>}
     {r.nativeCount>0&&<p>已写入 {r.nativeCount} 个剪映特效片段。打开后选中紫色特效片段即可调整，请检查资源是否加载成功。</p>}
     <Button icon={FolderOpen} onClick={()=>run('reveal',{file})}>查看草稿文件</Button>
   </>
 }
 const paths:string[]=[...new Set<string>([...(r?.files||[]),...(r?.extras||[]),...(r?.subtitles||[]),r?.snapshot,r?.file,r?.subtitle,r?.logfile].filter(Boolean))]
 if(!paths.length)return null
 return <div className="task-files">
 {paths.map(f=><div key={f}><span className="ellipsis" title={f}>{basename(f)}</span>
   {/\.(mp4|mov|wav|webm)$/i.test(f)&&<Icon icon={Play} title="预览导出文件" size={15} onClick={()=>popup('watch',{task:t,path:f})}/>}
   {f.endsWith('.zxproj')&&<Icon icon={Clapperboard} title="打开工程副本" onClick={()=>run('open',{path:f})}/>}
   <Icon icon={FolderOpen} title="定位文件" size={15} onClick={()=>run('reveal',{file:f})}/>
 </div>)}
 </div>
}
function JobDetails({t}:{t:Task}){
 const p=useProject(),r=t.result
 const reports:Report[]=r?.reports|| (r?.report?[r.report]:[])
 const jump=async(rep:Report)=>{
   const id=rep.sequence
   if(id!==p.active){
     if(!p.sequences.some(s=>s.id===id)){toast('该版本已经不在当前工程，请从版本记录恢复',true);return}
     if(!await edit('切换到审片时间线',{op:'activate',id}))return
   }
   close();set({right:'review',report:rep});gotoFrame(rep.issues[0]?.f||0)
 }
 return <div className="job-content">
  <div className="between"><strong>{taskNames[t.kind]} · {states[t.state]}</strong><TaskControl t={t}/></div>
  <p className="task-title">{t.title}</p>
  {r?.record&&<Button onClick={()=>popup('journal',{id:r.record})}>回看剪辑过程</Button>}
  {running(t)&&<div className="row"><progress value={t.progress} max="1"/><time>{Math.round(t.progress*100)}%</time></div>}
  <p className={t.state==='error'?'red':'subtle'}>{t.detail}</p>
  {t.state==='paused'&&<p className="warn-note">助手会在当前步骤结束后暂停，点击继续恢复。</p>}
  {t.state==='done'&&<small>用时 {((t.updated-t.when)/1000).toFixed(1)} 秒{r?.report?.encoder?' · '+r.report.encoder:''}{r?.report?.frames?' · '+r.report.frames+' 帧':''}</small>}
  {t.kind==='deform'&&t.state==='done'&&r?.clip&&active(p).tracks.some(tr=>tr.clips.some(c=>c.id===r.clip))&&<Button icon={FileCheck2} onClick={()=>popup('deform',{id:r.clip})}>检查控制点</Button>}
  {t.kind==='portrait'&&t.state==='done'&&r?.subject&&active(p).tracks.some(tr=>tr.clips.some(c=>c.id===r.clip))&&<Button icon={FileCheck2} onClick={()=>popup('subject',{id:r.clip})}>复核物体抠像{r.weak?.length?' · '+r.weak.length+' 处待查':''}</Button>}
  {t.kind==='conform'&&t.state==='done'&&r?.spec&&<>{p.id===r.spec.id&&p.active===r.spec.sequence&&p.revision===r.spec.revision?<Button icon={FileCheck2} className="primary" onClick={()=>popup('conform',{job:t.id})}>查看验版结果 · {r.runs} 处差异</Button>:<p>验版对应的版本已改变，请重新检查。</p>}</>}
  {r?.snapshot&&reports[0]?.delivery&&<Button className="primary" icon={FileCheck2} onClick={()=>popup('signoff',{id:t.id,reports,index:0})}>验收成片</Button>}
  {t.kind==='batch'?<QueueDetails task={t}/>:<ResultFiles t={t}/>}
  {t.kind!=='batch'&&reports.map((rep,i)=><button className="task-review" key={i} onClick={()=>jump(rep)}><FileCheck2 size={16}/><span className="ellipsis grow">{rep.title}</span><span>{rep.issues.length} 项记录</span><ChevronRight size={15}/></button>)}
  {r?.bad?.length>0&&<div className="steps bad"><h4>{t.kind==='batch'?'未能导出':'未能导入'}</h4>{r.bad.slice(0,100).map((v:string,i:number)=><p key={i}>{v}</p>)}</div>}
  {!!(t.logs.length||r?.notes?.length)&&<div className="steps"><h4>处理记录</h4>{[...new Set([...t.logs,...(r?.notes||[])])].map((l,i)=><p key={i}>{l}</p>)}</div>}
 </div>
}
export function TasksDialog({id}:{id?:string}){
 const tasks=use('tasks'),[history,H]=useState<Archived[]>([]),[sel,S]=useState(id||tasks[0]?.id)
 useEffect(()=>{void run<Archived[]>('archive').then(d=>{if(d)H(d)})},[])
 const list=[...tasks,...history.filter(x=>!tasks.some(t=>t.id===x.task.id)).map(v=>v.task)]
 const t=list.find(x=>x.id===sel)||list[0]
 const hist=history.find(x=>x.task.id===t?.id)
 return <Modal title="任务中心" wide="large tasks-modal" heading={<small>{list.filter(running).length} 项进行中</small>} footer={<>{hist?.spec&&<button className="link" onClick={()=>{close();set({right:'agent',agent:{...hist.spec!,useCloud:false,sendText:false,sendVision:false}})}}>带回剪辑要求</button>}<span className="grow"/><Button className="primary" onClick={close}>{t&&running(t)?'后台运行':'完成'}</Button></>}>
  {t?<div className="task-layout"><div className="task-list scroll">
   {list.map(o=>{const Glyph=taskIcons[o.state];return <button key={o.id} className={t.id===o.id?'current':''} onClick={()=>S(o.id)}>
    <Glyph size={16} className={o.state==='error'?'red':o.state==='done'?'accent':o.state==='running'?'spin':''}/>
    <div><strong className="ellipsis">{o.title}</strong><small>{when(o.when)} · {states[o.state]}</small></div>
   </button>})}
  </div><div className="task-main scroll" key={t.id}><JobDetails t={t}/></div></div>:<Empty icon={LayoutList} title="当前工程暂无任务">导入、转写、剪辑和导出进度会出现在这里。</Empty>}
 </Modal>
}
export function WatchDialog({task,path}:{task:Task,path:string}){
 const {view,failed,onError}=useDeliveryPreview(path)
 const back=()=>popup('tasks',{id:task.id})
 return <Modal title={basename(path)+(view?.proxy?'　·　本机代理播放':'')} wide="xl" onCancel={back} footer={<><Button icon={FolderOpen} onClick={()=>run('reveal',{file:path})}>定位文件</Button><span className="grow"/><Button onClick={back}>返回任务</Button></>}>
  {failed?<Empty title="无法在工作台播放">{failed}</Empty>:view?<video className="watch" width={960} height={540} src={view.url} controls autoPlay controlsList="nodownload" disablePictureInPicture onError={onError}/>:<Empty icon={LoaderCircle} title="正在准备本地播放文件"/>}
 </Modal>
}
