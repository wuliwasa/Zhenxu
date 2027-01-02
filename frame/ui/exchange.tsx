import React,{useState,useEffect} from 'react'
import {ArrowUpFromLine,FolderOpen,Layers3,Clapperboard,ChevronLeft,ChevronRight,FileCheck2} from 'lucide-react'
import {active,tc,lengthOf,fpsText,mediaBy} from '../core/model'
import {audioTracks,linkedInfo,primaryCuts,visibleText,type HandoffOptions} from '../core/handoff'
import {type Description,compatible} from '../core/interchange'
import {use,run,toast,close,popup,dirname,fit,state} from './store'
import {Modal,Footer,Button,Icon,Field,FolderPick,Tabs,Switch,Select,Empty} from './common'
type Loaded={token:string;revision:number;file:string;description:Description}
export function HandoffDialog({data}:{data:{folder?:string}}){
 const snap=use('snap')!,p=snap.project,s=active(p),len=lengthOf(s)
 const [target,T]=useState<HandoffOptions['target']>('draft'),[source,S]=useState(false),[busy,B]=useState(false)
 const [preferLinked,setPreferLinked]=useState(true)
 const [nativeEffects,setNativeEffects]=useState(false)
 const info=React.useMemo(()=>linkedInfo(p),[p])
 const [root,setRoot]=useState('')
 useEffect(()=>{let live=true;void run<string>('jianying-root').then(dir=>{if(dir&&live)setRoot(current=>current||dir)})
   return ()=>{live=false}},[])
 const [folder,D]=useState(data.folder||dirname(snap.file)+'\\导出')
 const ae=target==='ae'
 const draft=target==='draft',dest=draft?root:folder
 const linked=draft&&preferLinked&&!info.blocked
 const {subs,tracks,cuts}=React.useMemo(()=>linked?{subs:0,tracks:0,cuts:0}:
   {subs:visibleText(s).filter(c=>c.caption).length,tracks:audioTracks(p).length,cuts:primaryCuts(s).length},[linked,p,s])
 const invalid=ae&&(s.fps>99||len/s.fps>10800)
 const submit=async()=>{
   B(true)
   const id=await run('handoff-export',{id:p.id,revision:p.revision,target,folder:dest,source:ae?source:linked,
      nativeEffects:linked&&info.effectNames.length>0&&nativeEffects})
   if(id)return popup('tasks',{id})
   B(false)
 }
 return <Modal title="交给 AE / 剪映" wide="medium" onCancel={()=>{if(!busy)close()}} footer={<Footer onOK={submit} ok={ae?'导出 AE 交接包':draft?'生成剪映草稿':'导出剪映分镜'} disabled={invalid||!len||!dest.trim()} busy={busy} left={<small>整条时间线 · {tc(len,s.fps)}</small>}/>}>
  <div className="form">
   <Tabs small items={[['draft','剪映草稿',Clapperboard],['jianying','剪映 · 手动导入'],['ae','After Effects',Layers3]]} value={target} onChange={v=>{if(!busy)T(v)}}/>
   {draft&&<div>
    <div className="seg" role="group" aria-label="剪映草稿方式">
     <button type="button" className={linked?'selected':''} aria-pressed={linked} disabled={busy||!!info.blocked} onClick={()=>setPreferLinked(true)}>关联原片</button>
     <button type="button" className={linked?'':'selected'} aria-pressed={!linked} disabled={busy} onClick={()=>setPreferLinked(false)}>保留成片效果</button>
    </div>
    {len>0&&<small className={info.blocked?'warn':'subtle'} style={{overflowWrap:'anywhere'}}>{info.blocked||(linked?
      info.videos?'在剪映里拖动片段两端，就能恢复剪掉的画面和原声。':'在剪映里可以重新调整图片时长和位置。'
      :'保留特效和转场。每个分镜只有剪好的部分，无法向外拖回原片。')}</small>}
   </div>}
   <div className="facts">
     <div><span>时间线</span><b className="ellipsis">{s.name}</b></div>
     <div><span>画面</span><span>{s.w} × {s.h} · {fpsText(s.fps)} fps</span></div>
     {linked?<><div><span>原片剪点</span><span>{[info.videos&&info.videos+' 段视频',info.images&&info.images+' 张图片',info.audios&&info.audios+' 段独立音频'].filter(Boolean).join(' · ')}</span></div>
      <div><span>文字</span><span>{info.texts?info.texts+' 条 · 可编辑':'无'}</span></div></>:<>
      <div><span>{ae?'剪点分层':'分镜视频'}</span><span>{ae?'1 个 MP4 · '+cuts+' 层':draft?cuts+' 个片段 · 已按剪点排列':cuts+' 个 MP4 · 按顺序编号'}</span></div>
      <div><span>声音</span><span>{tracks?tracks+' 条 WAV · 从 0 秒开始':'没有启用的声音'}</span></div>
      <div><span>对白</span><span>{subs?subs+' 条 · '+(draft?'可编辑文字':'独立 SRT'+(ae?' 与文字层':'')):'没有启用的对白字幕'}</span></div>
     </>}
   </div>
   {linked&&info.effectNames.length>0&&<div>
     <Switch checked={nativeEffects} onChange={setNativeEffects}>转为剪映原生特效</Switch>
     <small style={{display:'block'}}>可转换 {info.effectNames.length} / {info.adjustments} 个调整层 · {[...new Set(info.effectNames)].join('、')}。按原时段生成独立特效轨，使用剪映默认参数。资源下载和会员要求以剪映为准。</small>
   </div>}
   <Field label={draft?'草稿位置':'保存到'}><FolderPick value={dest} onChange={draft?setRoot:D} label="交接目录" placeholder="选择剪映的草稿总目录"/></Field>
   {ae?<><Switch checked={source} onChange={S}>另建原片合成，引用本机原片</Switch>
    {source&&<small className="warn">脚本内会写入原片完整路径。原片只保留基础变换和剪点，分享前请核对路径。</small>}
    <small>在 AE 中点「文件 → 脚本 → 运行脚本文件」，选择「导入帧序.jsx」，再另存为 .aep。脚本添加可编辑的文字与声音层，保留整个文件夹。</small>
   </>:draft?<small>{root?'会新建一份草稿。完成后在剪映首页找「帧序」开头的项目。未出现时请重启剪映。':'在剪映「设置」中查看草稿位置，在这里选择同一文件夹。'}</small>:<small>在剪映里按编号把分镜顺次放到主轨。每条 WAV 单独放一轨，左端对齐 0 秒。若有 SRT，从「文本 → 本地字幕」导入。</small>}
   {linked?<small>草稿记录本机素材的完整路径。请勿移动原片，分享前请检查路径。{info.approximate&&<span className="warn">特效、调色、动画或混音可能有差异。要保留原有画面，请选「保留成片效果」。</span>}</small>
     :<small>{draft?'分镜可重排，声音和对白可单独修改。':'视频无声，不烧录对白。'}叠层、名字卡、调色、转场和特效已合入画面。{draft?'如版本不兼容，可手动导入草稿内的分镜、音轨和 SRT。':'原片自带的字幕会保留。'}</small>}
   {invalid&&<small className="warn">此帧率或时长超出 AE 合成限制，请先调整至 99 fps 和 3 小时以内。</small>}
   {!len&&<small className="warn">请先在时间线上添加内容。</small>}
  </div>
 </Modal>
}
export function ExchangeDialog(){
 const snap=use('snap')!,p=snap.project,s=active(p)
 const [tab,T]=useState<'export'|'import'>(lengthOf(s)?'export':'import'),[busy,B]=useState(false)
 const [full,F]=useState(false),[folder,D]=useState(dirname(snap.file)+'\\导出')
 const [load,L]=useState<Loaded>(),[links,M]=useState<Record<string,string>>({}),[native,N]=useState(true),[audio,A]=useState(false)
 const [missing,H]=useState(false),[page,P]=useState(0)
 const d=load?.description,refs=d?.refs||[],unresolved=refs.filter(x=>!links[x.key])
 const candidates=missing?unresolved:refs,max=Math.max(0,Math.ceil(candidates.length/7)-1),i=Math.min(page,max)
 const isExport=tab==='export',stale=load&&p.revision!==load.revision
 useEffect(()=>()=>{void run('otio-forget')},[])
 const read=async()=>{
   B(true)
   const info=await run<Loaded>('otio-read')
   if(info){L(info);const d=info.description;M(Object.fromEntries(d.refs.map(r=>[r.key,r.matched||''])));N(d.native);A(!d.audio&&!d.native);P(0);H(false)}
   B(false)
 }
 const submit=async()=>{
   B(true)
   if(isExport){
     const id=await run('otio-export',{id:p.id,revision:p.revision,folder,full})
     if(id)return popup('tasks',{id})
   }else if(load){
     const result=await run('otio-import',{token:load.token,links,styles:native,videoSound:audio})
     if(result){close();fit();toast('已导入新时间线，保留原版本');return}
   }
   B(false)
 }
 const cancel=()=>{if(!busy)close()}
 return <Modal title="时间线交换" wide={isExport?'medium':'large'} onCancel={cancel}
  footer={<Footer ok={isExport?'导出交换文件':'导为新时间线'} busy={busy} disabled={isExport?!lengthOf(s):!d||stale||!!unresolved.length}
   onCancel={cancel} onOK={submit} left={!isExport&&stale?<small className="warn">工程已更新，请重选文件</small>:undefined}/>}>
  <div className="form">
   <Tabs small items={[['export','导出 OTIO',ArrowUpFromLine],['import','导入 OTIO',FolderOpen]]} value={tab} onChange={t=>{if(!busy)T(t)}}/>
   {isExport?<><div className="facts"><div><span>当前时间线</span><b className="ellipsis">{s.name}</b></div>
    <div><span>画幅与帧率</span><span>{s.w} × {s.h} · {fpsText(s.fps)} fps</span></div>
    <div><span>内容</span><span>{s.tracks.flatMap(t=>t.clips).length} 个片段 · {s.marks.length} 个标记</span></div>
    <div><span>时长</span><span>{tc(lengthOf(s),s.fps)}</span></div></div>
    <Field label="保存到"><FolderPick value={folder} onChange={D} label="交换目录"/></Field>
    <Switch checked={full} onChange={F}>写入本机原片完整路径</Switch>
    <small>{full?'同一台电脑可直接定位文件，分享前请确认路径中没有私人信息。':'仅记录素材文件名。接收方需另行关联媒体。'}</small>
    <div style={{background:'var(--soft)',padding:14,borderRadius:8,display:'grid',gap:6}}>
     <b>OpenTimelineIO · CSV 剪辑清单 · SRT 字幕</b>
     <small>时间线、标记和有内容的对白字幕会写入新目录。视频同期声拆为独立音轨。变速副本、图形与复合片段引用本机已生成的文件。</small>
     <small>其他软件可能忽略合成效果、混音或文字样式。需完整接力时，通过工程菜单打包工程和素材。交换文件不含原片。</small>
    </div>
   </>:<>
    <div className="row"><Button icon={FolderOpen} onClick={read} disabled={busy}>{load?'重新选择文件':'选择 OTIO 文件'}</Button>
     <span className="ellipsis">{load?.file}</span></div>
    {!d?<Empty icon={Layers3} title="先将所需素材导入素材库">交换文件用于匹配剪点。只会关联当前工程里的素材，未匹配的文件需要手动指定。</Empty>:<>
     <div className="row"><b className="ellipsis">{d.name}</b><span className="grow"/><small>{d.w} × {d.h} · {fpsText(d.fps)} fps · {tc(d.length,d.fps)}</small></div>
     <div className="row"><small>{d.tracks} 条轨道 · {d.count} 个片段 · {d.markers} 个标记</small><span className="grow"/><small className={unresolved.length?'warn':''}>{refs.length-unresolved.length} / {refs.length} 已关联</small></div>
     {refs.length>0&&<div style={{display:'flex',flexDirection:'column',gap:6,padding:12,borderRadius:7,background:'var(--soft)'}}>
      {candidates.slice(i*7,i*7+7).map((r,n)=>{
        const options=p.media.filter(a=>compatible(r,a))
        const a=mediaBy(p,links[r.key])
        return <div key={r.key} style={{display:'grid',gridTemplateColumns:'22px 1fr 1.6fr',alignItems:'center',gap:6}}>
         <FileCheck2 size={15} color={a?'var(--mint)':'var(--warn)'}/>
         <span className="ellipsis" title={r.url}>{r.name}</span>
         <div style={{display:'grid',minWidth:0}} title={a?.path}><Select label={'关联素材 '+(i*7+n+1)} value={links[r.key]||''} onChange={v=>M({...links,[r.key]:v})}
          items={[['',options.length?'请选择素材':'没有匹配类型或长度的素材'],...options.map(a=>[a.id,a.name+'   ·   '+dirname(a.path)] as [string,string])]}/></div>
        </div>})}
      <div className="row"><Switch checked={missing} onChange={v=>{H(v);P(0)}}>只看待关联</Switch><span className="grow"/>
      <Icon title="上一页" icon={ChevronLeft} disabled={!i} onClick={()=>P(i-1)}/><span>{i+1} / {max+1}</span><Icon title="下一页" icon={ChevronRight} disabled={i>=max} onClick={()=>P(i+1)}/></div>
     </div>}
     {d.native&&<Switch checked={native} onChange={N}>还原帧序属性和关键帧</Switch>}
     {d.audio?<small>检测到独立音轨，视频片段的内嵌声音将静音，避免重复播放。</small>:<Switch checked={audio} onChange={A}>启用视频的内嵌原声</Switch>}
     {d.notes.map((m,i)=><small key={i} className="warn">{m}</small>)}
    </>}
   </>}
  </div>
 </Modal>
}
