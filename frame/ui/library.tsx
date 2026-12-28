
import React,{useState,useRef,useMemo,useEffect} from 'react'
import {LayoutTemplate,Languages,FilePlus2,FileVideo2,FolderOpen,FolderPlus,FolderInput,Images,Layers,Search,Video,Music,Music2,Image,AudioLines,Plus,Star,MoreHorizontal,ChevronDown,ArrowDownToLine,FolderSearch2,LayoutGrid,List,SquareCheckBig,Check,Type,Camera,Play,ArrowUpRight,ScanText,Captions,Mic,Speech,Flag,NotebookPen,FileText,Trash2,Link2Off,TriangleAlert,FileUp,BookOpen,CheckCheck,X,ArrowUpDown,Settings,ScrollText,Tags} from 'lucide-react'
import {clockTime,sizeLabel,mediaBy,end,findClip,tc,clamp,active,fpsText,type Asset,type Transcript,type Clip,type Mark,type MediaInfo} from '../core/model'
import {clock,useFrame} from './clock'
import {use,set,popup,close,edit,run,call,toast,fail,useProject,useSeq,state,getS,getP,assetName,focus,addAssets,addText,confirmIt,menu,url,gotoFrame,pointTo,selectAsset,clipName,running,type Left,type Action} from './store'
import {useResize,Select,Tabs,Switch,Icon,actions,Button,Footer,Modal,Field,Empty,Text,NumberBox} from './common'
import {parseBoard} from '../core/board'
import {openSource} from './source-desk'
import {Catalog} from './catalog'
import {OptionalPack} from './model-packs'
import {MusicPanel} from './music'
import {ImpactPanel} from './impact'
import {TitleBrowser} from './title-browser'
import './library.css'
export function Library(){
 const tab=use('left')
 return <aside className="panel left-panel">
  <Tabs<Left> items={[[ 'media','素材'],['music','配乐'],['impact','特效'],['search','检索'],['captions','字幕'],['script','剧本'],['markers','标记']]} value={tab} onChange={k=>set({left:k})}/>
  {tab==='impact'&&<ImpactPanel/>}
  {tab==='music'&&<MusicPanel/>}
  <div className="library-body" hidden={tab!=='media'}><MediaBin/></div>
  {tab==='search'&&<Catalog/>}{tab==='captions'&&<TitleBrowser><CaptionsTab/></TitleBrowser>}{tab==='script'&&<Script/>}{tab==='markers'&&<Markers/>}
 </aside>
}
const kinds={video:'视频',image:'图片',audio:'音频'}
import {plateReady} from '../core/plates'
export function assetActions(a:Asset,ids:string[]):Action[]{
 const info=state.info[a.hash],offline=a.changed||a.offline
 const p=getP(),focusId=state.focus[0]
 return [
  {label:'选剪台',keys:'F2',disabled:offline,run:()=>openSource(a.id)},
  {label:'预览原片',disabled:offline,run:()=>selectAsset([a.id],true)},
  ...(plateReady(a)?[{label:'用所选素材做三维影像',run:()=>popup('world',{plates:ids})}]:[]),
  {label:'追加到时间线',keys:'E',disabled:offline,run:()=>addAssets(ids)},
  {label:'插入播放头位置',keys:'W',disabled:offline,run:()=>addAssets(ids,'insert')},
  {label:'覆盖当前区间',disabled:offline,run:()=>addAssets(ids,'overwrite')},
  ...(focusId&&ids.length===1?[{label:'替换选中片段',run:()=>edit('替换素材',{op:'replace',id:focusId,asset:a.id})}]:[]),
  ...(a.audio?[{label:'音轨与声道',disabled:offline,run:()=>popup('channels',{asset:a.id})},{label:'波形同步',disabled:ids.length<2||ids.length>12,run:()=>popup('align',{source:'assets',ids})}]:[]),
  {label:'交给剪辑助手',sep:true,run:()=>set({assets:ids,right:'agent',agent:{...state.agent,ids}})},
  ...(a.kind==='video'?[{label:'用作参照剪辑',disabled:offline,run:()=>popup('pace',{id:a.id})},
    {label:a.reference?'取消仅作参考':'标为仅作参考',run:()=>edit('参考素材',{op:'tag',id:a.id,patch:{reference:!a.reference}})}]:[]),
  {label:a.starred?'取消收藏':'收藏素材',run:()=>edit('收藏素材',ids.map(id=>({op:'tag',id,patch:{starred:!a.starred}})))},
  {label:'素材信息与标签',run:()=>popup('asset',{id:a.id})},
  ...(a.audio?[{label:info?.words?'查看转写':'离线转写',disabled:offline,run:()=>info?.words?popup('transcript',{id:a.id}):popup('speech',{ids,source:true})}]:[]),
  {label:info?.proxy?'代理已就绪':'生成预览代理',disabled:offline||!!info?.proxy||!!info?.busy,run:()=>run('proxy',{ids})},
  {label:'在文件夹中显示',sep:true,run:()=>run('reveal',{asset:a.id})},
  {label:'重新链接原片',run:()=>run('relink',{id:a.id})},
  {label:'批量重连原片',run:()=>popup('locate')},
  {label:'从素材库移除',danger:true,run:()=>confirmIt('移除 '+ids.length+' 份素材','只移除当前工程的引用，磁盘上的原文件会保留。',()=>edit('移除素材',{op:'forget',ids}),'移除')}
 ]
}
function MediaBin(){
 const p=useProject(),selected=use('assets'),info=use('info'),tasks=use('tasks')
 const [q,Q]=useState(''),[filter,F]=useState('all'),[list,L]=useState(false),[sort,S]=useState('added')
 const last=useRef('')
 const media=useMemo(()=>{
  const items=p.media.filter(a=>(filter==='all'||filter===a.kind||filter==='star'&&a.starred||filter==='reference'&&a.reference||filter==='offline'&&(a.changed||a.offline))&&(!q||[a.name,a.tag,a.notes].join(' ').toLowerCase().includes(q.trim().toLowerCase())))
  if(sort==='name')items.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}))
  else if(sort==='duration')items.sort((a,b)=>b.duration-a.duration)
  return items
 },[q,filter,sort,p.media])
 const container=useRef<HTMLDivElement>(null), scroller=useRef<HTMLDivElement>(null)
 const sz=useResize(container)
 const [top,U]=useState(0)
 const virtual=media.length>130,cols=list?1:sz.w>=392?3:2
 const itemW=(Math.max(220,sz.w)-30-(cols-1)*10)/cols,step=list?60:Math.ceil(itemW*9/16)+36
 const firstVisible=virtual?clamp(Math.floor(top/step)-2,0,Math.max(0,Math.ceil(media.length/cols)-3)):0
 const visibles=virtual?media.slice(firstVisible*cols,(firstVisible+Math.ceil(innerHeight/step)+6)*cols):media
 const selectedSet=useMemo(()=>new Set(selected),[selected])
 useEffect(()=>{if(scroller.current)scroller.current.scrollTop=0;U(0)},[sort,filter,q,list])
 const all=useMemo(()=>media.map(a=>a.id),[media]),busy=tasks.find(t=>t.kind==='import'&&running(t))
 const select=(e:React.MouseEvent,id:string)=>{
   const base=all.indexOf(last.current),index=all.indexOf(id)
   if(e.shiftKey&&base>=0)selectAsset(all.slice(Math.min(base,index),Math.max(base,index)+1))
   else if(e.ctrlKey||e.metaKey)selectAsset(selected.includes(id)?selected.filter(x=>x!==id):[...selected,id])
   else selectAsset([id])
   last.current=id
 }
 const context=(e:React.MouseEvent,a:Asset)=>{
   const ids=selected.includes(a.id)?selected:[a.id]
   if(ids!==selected)selectAsset(ids)
   menu(e,assetActions(a,ids))
 }
 const sorts:Action[]=[['added','按导入顺序'],['name','按名称排序'],['duration','按时长排序']].map(([key,name])=>({label:(sort===key?'✓  ':'')+name,run:()=>S(key)}))
 const count=Object.values(info).filter(i=>i.busy).length
 const missing=useMemo(()=>p.media.filter(a=>a.offline||a.changed).length,[p.media])
 return <div ref={container} className="medialib" tabIndex={0} onKeyDown={e=>{if((e.target as HTMLElement).tagName==='INPUT')return;if(e.ctrlKey&&e.key==='a'){e.preventDefault();e.stopPropagation();selectAsset(all)}if(e.key==='Escape')selectAsset([])}}>
   <div className="bin-tools row tight">
    <Button className="sub" icon={Plus} size={15} onClick={()=>run('import')} title="导入文件  Ctrl I">导入</Button>
    <Icon icon={LayoutTemplate} title="时间线模板" onClick={()=>popup('templates')}/>
    <Icon icon={FolderPlus} title="导入文件夹" onClick={()=>run('import',{dir:true})}/>
    <Icon icon={Images} title="导入图片序列" onClick={()=>popup('imageSequence')}/>
    <span className="grow"/>
    {p.media.length>0&&<><Icon icon={SquareCheckBig} title="全选或取消全选" active={!!selected.length&&all.every(id=>selectedSet.has(id))} onClick={()=>selectAsset(all.every(id=>selectedSet.has(id))?[]:all)}/>
     <Icon icon={ArrowUpDown} title="素材排序" onClick={e=>actions(e,sorts)}/>
     <Icon icon={list?LayoutGrid:List} title={list?'网格视图':'列表视图'} onClick={()=>L(!list)}/></>}
   </div>
   {p.media.length>0&&<div className="bin-filter row"><Select label="素材类型" value={filter} onChange={F} items={[['all','全部'],['video','视频'],['audio','音频'],['image','图片'],['star','收藏'],['reference','仅作参考'],['offline','离线']]}/><div className="search grow"><Search size={14}/><input placeholder="名称、标签或备注" aria-label="搜索素材" value={q} onChange={e=>Q(e.target.value)}/>{q&&<Icon className="tiny" size={13} icon={X} title="清空搜索" onClick={()=>Q('')}/>}</div></div>}
   {missing>0&&<button className="link-lost" onClick={()=>popup('locate')}><Link2Off size={14}/>{missing} 份素材不可用<span className="grow"/>批量重连</button>}
   {busy&&<button className="import-progress" onClick={()=>popup('tasks')}><div style={{width:busy.progress*100+'%'}}/><span className="ellipsis">{busy.detail}</span></button>}
   {!p.media.length?<div className="drop-bin"><button onClick={()=>run('import')}><div className="import-graphic"><FileVideo2 size={30} strokeWidth={1.35}/><Plus size={12}/></div><strong>导入或拖入素材</strong><span>视频、图片、音频或文件夹</span></button></div>:!media.length?<Empty icon={Search} title="没有匹配的素材" action={<button className="link" onClick={()=>{F('all');Q('')}}>查看全部</button>}/>:<div ref={scroller} className="scroll grow bin-scroll" onScroll={e=>{if(virtual)U(e.currentTarget.scrollTop)}} onMouseDown={e=>{if(e.target===e.currentTarget)selectAsset([])}}>
   <div className={'bin-grid'+(list?' list':'')+(virtual?' windowed':'')} style={virtual?{display:'grid',gridTemplateColumns:'repeat('+cols+',minmax(0,1fr))',gridAutoRows:step-(list?4:12)+'px',paddingTop:step*firstVisible,height:Math.ceil(media.length/cols)*step}:undefined} onMouseDown={e=>{if(e.target===e.currentTarget)selectAsset([])}}>
    {visibles.map(a=>{
     const selectedNow=selectedSet.has(a.id),meta=info[a.hash],offline=a.offline||a.changed,IconTag=a.kind==='video'?Video:a.kind==='audio'?AudioLines:Image
     return <div key={a.id} className={'asset'+(selectedNow?' selected':'')} onContextMenu={e=>context(e,a)} data-asset={a.id}>
      <button className="asset-main" draggable={!offline} onDragStart={e=>{const ids=selectedNow?selected:[a.id];selectAsset(ids);e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData('application/x-zx-asset',ids.join(','))}} title={a.name+'\n'+(a.kind==='audio'?a.acodec+' · '+a.rate+' Hz · '+(a.streams?.length||1)+' 路':a.w+' × '+a.h)+' · '+sizeLabel(a.size)+(meta?.error?'\n'+meta.error:'')+'\n双击预览，右键查看更多操作'} onClick={e=>select(e,a.id)} onDoubleClick={()=>offline?run('relink',{id:a.id}):selectAsset([a.id],true)}>
        <div className={'asset-thumb '+a.kind}>
         {offline?<><Link2Off size={20}/><span>{a.changed?'已变化':'需重连'}</span></>:meta?.thumb?<img loading="lazy" decoding="async" src={url(a,'thumb')} alt="" draggable="false"/>:<IconTag className="asset-kind" size={24}/>}
         <i className="asset-tag">{a.starred?<Star size={12} fill="currentColor" className="amber"/>:<IconTag size={12}/>}{a.reference&&<b title="仅作参考">参</b>}{meta?.proxy&&<b>代</b>}{meta?.words&&<Captions size={12}/>}</i>
         {a.kind!=='image'&&<time>{clockTime(a.duration)}</time>}
         {meta?.busy&&<div className="asset-busy" style={{width:(meta.progress||0)*100+'%'}}/>}
        </div>
        <span className="asset-info"><span className="ellipsis">{a.name}</span>{list&&<span className="ellipsis">{a.kind!=='audio'?a.w+'×'+a.h:a.acodec.toUpperCase()} · {a.tag||sizeLabel(a.size)}</span>}</span>
      </button>
      <button className="asset-add" aria-label={'追加 '+a.name} title="追加到时间线" onClick={()=>addAssets([a.id])}><Plus size={14}/></button>
     </div>
    })}
   </div></div>}
   {p.media.length>0&&<div className="bin-foot"><span className="ellipsis">{selected.length?'已选 '+selected.length+' / '+p.media.length:media.length+' 份素材'}{count?' · 生成代理中':''}</span>
    {selected.length>0?<><button className="link" title="插入播放头位置" onClick={()=>addAssets(selected,'insert')}>插入</button><button className="link" title="追加到时间线末尾" onClick={()=>addAssets(selected)}>追加</button><Icon icon={MoreHorizontal} title="素材操作" onClick={e=>actions(e,assetActions(mediaBy(p,selected[0])!,selected))}/></>:<span>双击预览</span>}
   </div>}
 </div>
}
function CaptionsTab(){
 const s=useSeq(),ids=use('focus')
 const [q,Q]=useState('')
 const list=useMemo(()=>s.tracks.filter(t=>t.type==='text').flatMap(t=>t.clips).filter(c=>!q||c.text?.includes(q)).sort((a,b)=>a.start-b.start),[s.tracks,q])
 const header=useRef<HTMLDivElement>(null)
 const [scroll,Y]=useState(0),[pinned,J]=useState('')
 const H=87,large=list.length>65,lo=Math.max(0,Math.floor(scroll/H)-3),hi=lo+Math.ceil(innerHeight/H)+6
 const nodes=large?list.slice(lo,hi).map((c,i)=>({c,i:i+lo})):list.map((c,i)=>({c,i}))
 if(large&&pinned){
   const i=list.findIndex(c=>c.id===pinned)
   if(i>=0&&(i<lo||i>=hi))nodes.push({c:list[i],i})
 }
 const jump=ids.length===1?ids[0]:''
 useEffect(()=>{
   const el=header.current
   if(!el||!large||!jump)return
   const ix=list.findIndex(c=>c.id===jump)
   if(ix>=0&&(ix*H<el.scrollTop||(ix+1)*H>el.scrollTop+el.clientHeight))el.scrollTop=Math.max(0,ix*H-el.clientHeight*.25)
 },[jump,large,q])
 useEffect(()=>{if(header.current)header.current.scrollTop=0;Y(0)},[q])
 return <div className="panel-stack">
  <div className="mini-tools"><Button className="grow" icon={ScanText} size={15} onClick={()=>popup('paper')}>按文字剪辑</Button><Button icon={Languages} className="grow" size={15} onClick={()=>popup('translate')}>本机翻译</Button></div>
  <div className="mini-tools no-top"><Button className="sub" icon={Mic} size={15} onClick={()=>popup('speech')}>识别字幕</Button><Button icon={CheckCheck} size={14} onClick={()=>popup('cueSheet')}>校对</Button><Icon icon={FileUp} title="导入 SRT / VTT 字幕" onClick={()=>run('captions')}/><Icon icon={ArrowDownToLine} title="导出 SRT" onClick={()=>popup('export',{format:'srt'})}/></div>
  <div className="mini-tools no-top"><Button icon={Plus} size={14} className="grow" onClick={()=>addText(true)}>字幕</Button><Button icon={Type} size={14} className="grow" onClick={()=>addText(false)}>标题</Button></div>
  <div className="mini-tools no-top"><div className="search grow"><Search size={14}/><input aria-label="搜索文字" placeholder="搜索标题和字幕" value={q} onChange={e=>Q(e.target.value)}/></div></div>
  <div ref={header} className="transcript-list scroll" onScroll={e=>{if(large)Y(e.currentTarget.scrollTop)}}>{!list.length?<Empty title={q?'无匹配项':'暂无文字'} icon={Captions}>可以识别时间线上的人声，或导入本地字幕文件。</Empty>:<div style={large?{height:list.length*H,position:'relative'}:undefined}>{nodes.map(({c,i})=><div onFocusCapture={()=>J(c.id)} onBlurCapture={()=>J('')} key={c.id} style={large?{position:'absolute',left:0,right:0,height:H,top:i*H}:undefined} className={'caption-row'+(large?' short-row':'')+(ids.includes(c.id)?' selected':'')}>
   <div className="between"><button onClick={()=>pointTo(c)}><time>{tc(c.start,s.fps)}</time><small>{c.caption?'字幕':'标题'}</small></button><Icon icon={Trash2} size={13} className="tiny" title="删除文字" onClick={()=>edit('删除文字',{op:'delete',id:c.id})}/></div>
   <div onFocus={()=>{if(!ids.includes(c.id))pointTo(c)}}><Text multi rows={1} value={c.text||''} limit={6000} label="文字内容" onCommit={text=>edit('编辑文字',{op:'set',id:c.id,patch:{text}})}/></div>
  </div>)}</div>}</div>
 </div>
}
function Script(){
 const p=useProject(),[value,V]=useState(p.brief||''),[changed,H]=useState(false)
 useEffect(()=>{if(!changed)V(p.brief||'')},[p.brief,changed])
 const rows=useMemo(()=>parseBoard(value),[value])
 const pending=useRef<{value:string;done:Promise<boolean>}|undefined>(undefined)
 const latest=useRef(value);latest.current=value
 const save=async()=>{
   if(pending.current?.value===value)return pending.current.done
   if(!pending.current&&value===(getP().brief||'')){H(false);return true}
   const done=edit('保存剧本',{op:'project',patch:{brief:value}}).then(ok=>{
     if(pending.current?.value===value)pending.current=undefined
     if(ok&&value===latest.current)H(false)
     return !!ok
   })
   pending.current={value,done};return done
 }
 return <div className="panel-stack pad">
  <div className="between"><strong>剧本与分镜</strong><button className="link" onClick={async()=>{const body=await run('brief');if(body!=null){V(body);H(true)}}}><FileUp size={14}/>导入文档</button></div>
  <textarea maxLength={100000} className="grow script-input" aria-label="剧本与分镜" placeholder={'写下分镜、台词或剪辑要求。\\n\\n可导入 Word、Excel、TXT、Markdown、CSV 和 SRT。\n\n分镜表表头示例\n镜号，文件名，入点，时长，画面，运镜，字幕'.replaceAll('\\n','\n')} value={value} onChange={e=>{V(e.target.value);H(true)}} onBlur={save}/>
  <div className="between"><small>{value.length} 字 · {changed?'离开输入框时保存':'随工程保存'}</small><Button className="smol" onClick={save}>保存</Button></div>
  {rows.length>0&&<Button icon={FileText} onClick={async()=>{if(await save())popup('board')}}>分镜对位 · {rows.length} 镜</Button>}
  <Button className="sub" disabled={!value.trim()} onClick={async()=>{if(await save())set({right:'agent',agent:{...state.agent,mode:'story',prompt:state.agent.prompt||'按工程剧本的叙事顺序剪辑，保留重要台词。'}})}}>按剧本交给剪辑助手</Button>
 </div>
}
function Markers(){
 const s=useSeq(),[pending,P]=useState(false)
 const all=s.marks.filter(m=>!pending||!m.resolved)
 return <div className="panel-stack">
  <div className="mini-tools"><Button className="sub" icon={Flag} size={14} onClick={()=>popup('marker')}>添加标记</Button><span className="grow"/><Switch checked={pending} onChange={P}>未解决</Switch></div>
  <div className="scroll marker-list">
   {!all.length?<Empty icon={Flag} title="暂无标记">按 M 记录时间点，审片时可以框选画面区域。</Empty>:all.map(m=><div key={m.id} className={'mark-row '+(m.resolved?'ok':m.kind)}>
    <button className="mark-body" onClick={()=>gotoFrame(m.frame)}><div className="row"><Flag size={13}/><time>{tc(m.frame,s.fps)}</time>{m.region&&<span>区域</span>}</div><p>{m.text}</p></button>
    <div className="row tight"><button className="link" onClick={()=>{gotoFrame(m.frame);popup('compare',{mark:m})}}>同帧复查</button><span className="grow"/><Icon title={m.resolved?'重新打开':'标记解决'} icon={CheckCheck} active={m.resolved} onClick={()=>edit('处理标记',{op:'mark',id:m.id,patch:{resolved:!m.resolved}})}/><Icon icon={NotebookPen} title="编辑标记" size={14} onClick={()=>popup('marker',{mark:m})}/><Icon icon={Trash2} size={14} title="删除标记" onClick={()=>edit('删除标记',{op:'unmark',id:m.id})}/></div>
   </div>)}
  </div>
 </div>
}

export const languages:[string,string][]=[['auto','自动检测'],['zh','中文'],['en','英语'],['ja','日语'],['ko','韩语'],['de','德语'],['fr','法语'],['es','西班牙语'],['ru','俄语'],['it','意大利语'],['pt','葡萄牙语']]
export function SpeechDialog({data}:{data:any}){
 const p=useProject(),s=active(p),prefs=use('prefs'),sel=use('focus'),info=use('info')
 const [lang,L]=useState(prefs.language),[force,F]=useState(false)
 const shots=s.tracks.filter(t=>!t.muted&&t.type!=='text').flatMap(t=>t.clips.filter(c=>!c.muted&&mediaBy(p,c.asset)?.audio))
 const [scope,S]=useState(data.source?'selected-media':sel.some(id=>shots.some(c=>c.id===id))?'selected':'all')
 const clips=shots.filter(c=>scope==='all'||sel.includes(c.id)).map(c=>c.id)
 const ids=scope==='selected-media'?data.ids.filter((id:string)=>mediaBy(p,id)?.audio):[...new Set(shots.filter(x=>clips.includes(x.id)).map(c=>c.asset))]
 const cached=prefs.asrReady===false
 if(cached&&ids.length&&ids.some((id:string)=>!info[mediaBy(p,id)?.hash||'']?.words))return <OptionalPack id="speech">
   <small>已有字幕文件可以直接导入。之后可在审片中选择「只修字幕」。</small>
   {!data.source&&<Button onClick={()=>{close();void run('captions')}}>导入 SRT / VTT 字幕</Button>}
 </OptionalPack>
 const start=async()=>{
  const id=await run('speech',{language:cached?'auto':lang,force:!cached&&force,clips,ids,add:scope!=='selected-media'})
  if(id){close();toast('已加入本地语音识别队列',false,()=>popup('tasks',{id}),'查看')}
 }
 return <Modal title={data.source?'离线转写':'生成字幕'} footer={<Footer ok={data.source?'开始转写':'生成字幕'} onOK={start} disabled={!ids.length}/>}>
  <div className="form">
   {!data.source&&<Field label="识别范围"><Select value={scope} items={[[ 'all','当前时间线'],['selected','选中片段']]} onChange={S}/></Field>}
   {!cached&&<><Field label="语音语言"><Select value={lang} items={languages} onChange={L}/></Field>
   <Switch checked={force} onChange={F}>忽略已有转写，重新识别</Switch></>}
   {ids.length>0?<p className="subtle">{cached?'使用已缓存的转写，不重新识别。':ids.length+' 份音视频将在本机识别。'}{data.source?'完成后可从素材的右键菜单查看转写。':'识别结果放在独立字幕轨中，保留已有文字。'}</p>:<p className="warn-note">未找到可识别的音频。请先添加音视频片段，并确认轨道和片段未静音。</p>}
  </div>
 </Modal>
}
export function AssetDialog({id}:{id:string}){
 const p=useProject(),a=mediaBy(p,id)!,info=use('info')[a?.hash]
 const [tag,T]=useState(a?.tag||''),[notes,N]=useState(a?.notes||'')
 if(!a)return null
 const rows=[['类型',kinds[a.kind]],...(a.sequenceInfo?[[ '序列',a.sequenceInfo.pattern],[ '图片编号',a.sequenceInfo.first+' – '+a.sequenceInfo.last],['序列帧数',String(a.sequenceInfo.count)],[ '处理缺帧',String(a.sequenceInfo.missing)]]:[]),['大小',sizeLabel(a.size)],...(a.w?[['分辨率',a.w+' × '+a.h],['编码',a.codec]]:[]),...(a.kind==='video'?[['帧率',fpsText(a.fps)+' fps']]:[]),...(a.audio?[['音频',a.acodec+' · '+a.rate+' Hz · '+(a.streams?.length||1)+' 路']]:[]),['预览',info?.proxy?'使用代理':info?.busy||'直接读取'],['原片',a.path]]
 return <Modal title="素材信息" wide="medium" footer={<Footer onOK={async()=>{if(await edit('素材标签',{op:'tag',id,patch:{tag,notes}}))close()}} ok="保存"/>}>
  <div className="form"><strong className="ellipsis">{a.name}</strong>
  <div className="facts">{rows.map(([k,v])=><div key={k}><span>{k}</span><span>{v}</span></div>)}</div>
  <Field label="标签"><input maxLength={200} placeholder="场次、角色、机位…" value={tag} onChange={e=>T(e.target.value)}/></Field>
  <Field label="备注"><textarea rows={4} maxLength={2000} value={notes} onChange={e=>N(e.target.value)}/></Field></div>
 </Modal>
}
export function TranscriptDialog({id}:{id:string}){
 const p=useProject(),a=mediaBy(p,id)!
 const [doc,D]=useState<Transcript>(),[q,Q]=useState('')
 useEffect(()=>{void run('words',{id}).then(D)},[id])
 return <Modal title={'原片转写 · '+a.name} wide="large" footer={<><Button onClick={()=>popup('speech',{ids:[id],source:true})}>重新识别</Button><span className="grow"/><Button className="primary" onClick={close}>完成</Button></>}>
   <div className="form"><div className="search"><Search size={15}/><input placeholder="查找转写文字" value={q} onChange={e=>Q(e.target.value)}/></div>
   <small>点击时间码可定位原片并选中这句话，再按“插入”剪入时间线。</small>
   <div className="words-list">{doc?.lines.filter(x=>!q||x.t.includes(q)).map((item,i)=><button key={i} onClick={()=>{close();clock.stop();set({source:id,assets:[id],sourcePos:item.s,sourceRange:{...state.sourceRange,[id]:{start:item.s,end:item.e}}})}}><time>{clockTime(item.s,true)}</time><span>{item.t}</span></button>)}{doc&&!doc.lines.length&&<Empty title="未识别出语音"/>}</div></div>
 </Modal>
}
