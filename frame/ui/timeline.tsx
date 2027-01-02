
import {markHere} from './feedback'
import {MessageSquarePlus,Box,ScanLine,WandSparkles,X} from 'lucide-react'
import {CacheBar} from './play-cache'
import React,{memo,useLayoutEffect,useEffect,useRef,useState,useMemo,useCallback} from 'react'
import {ChevronDown,ChevronUp,ChevronsUpDown,Music2,Scissors,Trash2,Lock,Unlock,Eye,EyeOff,Magnet,VolumeX,Volume2,Play,Plus,Layers,MousePointer2,Clapperboard,AudioLines,Minimize2,Maximize2,Diamond,Minus,Film,Type,Camera,Settings2,Flag,Copy,Unlink,Link,Link2Off,Link2,MoreHorizontal,PanelTop,CaseSensitive,ChevronRight,SquareDashed,ArrowRightToLine,ArrowLeftToLine,Braces,Brackets,RectangleHorizontal,ZoomIn,ZoomOut,BetweenVerticalStart,FoldHorizontal,Split,StretchHorizontal,GalleryHorizontal,Scan,TextCursor,CopyPlus,Video,Headphones,ArrowLeftRight,StretchVertical,AudioWaveform,FileAudio,Shapes,SquareSplitHorizontal} from 'lucide-react'
import {plateReady} from '../core/plates'
import {plateReel} from '../core/plate-clips'
import {active,tc,clockTime,clamp,findClip,isCovering,fpsText,lengthOf,end,mediaBy,type Asset,type Clip,type Track,type Sequence,type Lane,type Mark,type MediaInfo} from '../core/model'
import {type Clipboard,collect,attributes,copyFields,type CopyField,supported} from '../core/clipboard'
import {sliceClip,type Op} from '../core/edit'
import {clock} from './clock'
import {Modal,Footer,Switch,actions,Icon,Button,drag,dragFrames,useResize,Select} from './common'
import {addAdjustment,state,set,focus,call,run,use,useProject,useSeq,getS,getP,edit,popup,menu,toast,confirmIt,addText,addAssets,pointTo,clipName,del,split,fit,gotoFrame,setPoint,type Action} from './store'
import {openSub,expandSub} from './compound'
import {Strip,clearStrip} from './strip'
import {Sparkles} from 'lucide-react'
import {openTrim} from './precision'
import {DenseStrip} from './dense'
import {viewClips} from '../core/timeline-index'
import {useMarquee} from './marquee'
import {scrubTimeline} from './timeline-scrub'
import './timeline.css'
import {useTrackSizes} from './track-list'
const pad=10,ruler=30
const available=(s:Sequence,selected:string[])=>{const choose=new Set(selected);return s.tracks.flatMap(t=>t.clips.filter(c=>choose.has(c.id)).map(c=>({t,c})))}
const occupied=(s:Sequence)=>s.tracks.flatMap(t=>t.clips)
const group=(s:Sequence,c:Clip)=>!c.group?[c.id]:occupied(s).filter(x=>x.group===c.group).map(x=>x.id)
export const jumpCut=(side:number)=>{
 const s=getS(),points=occupied(s).flatMap(c=>[c.start,end(c)])
 const frame=side>0?Math.min(...points.filter(x=>x>clock.frame)):Math.max(...points.filter(x=>x<clock.frame))
 if(Number.isFinite(frame))gotoFrame(frame)
}
let copied:Clipboard|undefined
export function copyClips(cut=false){
 const content=collect(getP(),state.focus)
 if(!content)return
 copied=content
 if(cut)return del(false)
 toast('已复制 '+content.count+' 个片段')
}
export function pasteClips(at=clock.frame){
 if(!copied||copied.project!==getP().id){toast('请先复制当前工程的片段');return}
 return edit('粘贴片段',{op:'paste',payload:copied,at},true)
}
export function pasteProperties(){
 if(!copied||copied.project!==getP().id){toast('请先复制要取用样式的片段');return}
 if(!state.focus.length){toast('请选中要修改的目标片段');return}
 popup('attributes',{origin:copied.rows[0].clips[0],fps:copied.fps,ids:state.focus})
}
export function AttributesDialog({data}:{data:{origin:Clip;fps:number;ids:string[]}}){
 const {origin,fps,ids}=data,p=useProject(),s=active(p),[rev]=useState(p.revision)
 const [fields,F]=useState<CopyField[]>(['color','fx','title']),[busy,B]=useState(false)
 const cells=available(s,ids).filter(({t,c})=>!c.locked&&!t.locked&&c.id!==origin.id)
 const supportedFields=(Object.keys(copyFields) as CopyField[]).filter(f=>supported(p,origin,f)&&cells.some(({c})=>supported(p,c,f)))
 const makeOps=()=>cells.map(({c})=>attributes(p,origin,fps,c,fields)).filter(Boolean) as Op[]
 const total=cells.filter(({c})=>fields.some(f=>supportedFields.includes(f)&&supported(p,c,f))).length
 const submit=async()=>{
   B(true)
   if(await edit('粘贴属性',makeOps()))set({modal:undefined});else B(false)
 }
 return <Modal title="粘贴属性" wide="medium" footer={<Footer ok="应用属性" disabled={!total||p.revision!==rev} onOK={submit} busy={busy} left={<small>{p.revision!==rev?'工程已变更，请重新选择片段':'将更新 '+total+' 个片段'}</small>}/>}>
  <div className="form">
   <div className="row"><span className="subtle">来源</span><b className="ellipsis">{clipName(origin)}</b><span className="grow"/><button className="link" onClick={()=>F(supportedFields)}>全部</button><button className="link" onClick={()=>F([])}>清空</button></div>
   {!supportedFields.length?<p>请在复制后选择其他兼容的片段，或先解锁目标轨道。</p>:
    supportedFields.map(f=><Switch key={f} checked={fields.includes(f)} onChange={v=>F(v?[...new Set([...fields,f])]:fields.filter(k=>k!==f))}>{copyFields[f]}</Switch>)}
   <small>保留目标片段的素材、文字、位置时间和长度。路径与动画按时长比例适配，渐变时长按秒换算。只对匹配的未锁定片段应用所选项。</small>
   {fields.includes('motion')&&<small className="warn">{!origin.keys.length?'来源没有动画，将清除目标的变换关键帧。':'目标的变换关键帧将替换为来源的动画。'}</small>}
  </div>
 </Modal>
}
export function duplicateClips(ids=state.focus){
 if(!ids.length)return
 const cells=available(getS(),ids)
 const delta=Math.max(...cells.map(x=>end(x.c)))-Math.min(...cells.map(x=>x.c.start))
 return edit('复制片段',{op:'copy',ids,delta},true)
}
export const groupClips=(unlink=false,ids=state.focus)=>ids.length&&edit(unlink?'解除组合':'组合片段',{op:'group',ids,unlink})
const keyOp=(c:Clip)=>{const found=c.keys.some(k=>k.f===clock.frame-c.start);return edit(found?'删除关键帧':'添加关键帧',{op:'key',id:c.id,frame:clock.frame,remove:found})}
export function launchPlates(ids:string[]){
 try{
    const reel=plateReel(getP(),getS(),new Set(ids))
    popup('world',{reel})
 }catch(e){toast((e as Error).message)}
}
function clipMenu(e:React.MouseEvent,c:Clip,t:Track){
 e.stopPropagation()
 const s=getS(),p=getP(),a=mediaBy(p,c.asset)
 const ids=state.focus.includes(c.id)?state.focus:group(s,c)
 focus(ids,false)
 const locked=!!c.locked||t.locked
 const options:Action[]=[
 {label:'AI 重剪这段',run:()=>popup('recut'),disabled:locked&&ids.length<2},
 {label:'编辑属性',run:()=>focus(ids)},{label:'定位片头',run:()=>gotoFrame(c.start)},
 {label:'精剪',run:()=>openTrim(c.id),keys:'U',disabled:locked},
 {label:'在播放头分割',run:()=>split(clock.frame,ids),keys:'Ctrl B',disabled:locked||!isCovering(c,clock.frame)||c.start===clock.frame,sep:true},
 {label:'设为出入范围',run:()=>edit('片段设为范围',{op:'sequence',patch:{in:c.start,out:end(c)}})},
 {label:'剪切',keys:'Ctrl X',run:()=>copyClips(true),disabled:locked},{label:'复制',keys:'Ctrl C',run:()=>copyClips()},{label:'粘贴属性',keys:'Ctrl Shift V',run:pasteProperties,disabled:locked||!copied},{label:'就地复制到后方',keys:'Ctrl D',run:()=>duplicateClips(ids),disabled:locked},
 {label:c.group?'解除组合':'组合片段',run:()=>groupClips(!!c.group,ids),disabled:locked||(!c.group&&ids.length<2),keys:c.group?'Ctrl Alt G':'Ctrl G'},
 ...(t.cam!==undefined&&s.tracks.filter(v=>!!v.cam).length>=2?[{label:'对话导播',run:()=>popup('voicecut')}]:[]),
 {label:'波形同步',disabled:ids.length<2||ids.length>12,run:()=>popup('align',{source:'clips',ids})},
 ...(c.type==='video'&&!c.adjustment?[{label:'分层运镜',disabled:locked,run:()=>popup('rig',{id:c.id})}]:[]),
 ...(c.type==='video'&&!c.freeze&&a?.kind==='video'?[{label:'镜头检测',disabled:locked||c.len<2,run:()=>popup('scenes',{id:c.id})},{label:'画面防抖',disabled:locked||c.len<3,run:()=>{set({source:undefined});popup('steady',{id:c.id})}}]:[]),
 ...(c.type==='video'&&a?[{label:'平面相机跟踪',run:()=>popup('register',{id:c.id})}]:[]),
 ...(c.type==='video'?[{label:'四角透视',disabled:locked,run:()=>popup('pin',{id:c.id})}]:[]),
 ...(t.type==='video'?[{label:'轨道遮罩',disabled:t.locked,run:()=>popup('trackMatte',{id:t.id})}]:[]),
 {label:'添加调整层',keys:'Ctrl Alt A',run:addAdjustment},
 {label:'创建复合片段',keys:'Ctrl Shift C',disabled:locked,run:()=>popup('compound',{ids})},
 ...(a?.audio&&!c.freeze?[{label:'人声与分轨',disabled:locked,run:()=>popup('isolation',{id:c.id})},{label:'频谱修音',disabled:locked,run:()=>popup('spectral',{id:c.id})},{label:'音轨与声道',disabled:locked,run:()=>popup('channels',{id:c.id})},{label:'声音卡点',run:()=>popup('rhythm',{id:c.id})}]:[]),
 ...(c.type==='text'?[{label:'精修文字',disabled:locked,run:()=>popup('typography',{id:c.id})},{label:'逐字动效',disabled:locked,run:()=>popup('letters',{id:c.id})}]:[]),
 ...(a&&c.type==='video'?[{label:'网格变形',disabled:locked,run:()=>popup('deform',{id:c.id})},{label:'物体抠像',disabled:locked,run:()=>popup('subject',{id:c.id})},{label:'人像抠像',disabled:locked,run:()=>popup('portrait',{id:c.id})}]:[]),
 ...(c.type==='video'&&a?[{label:'镜头节奏',run:()=>popup('beatmap')}]:[]),
 ...(c.type==='video'&&plateReady(a)?[{label:'按片段时间建画屏',run:()=>launchPlates(ids)}]:[]),
 ...(a?.world?[{label:'编辑三维合成',disabled:locked,run:()=>popup('world',{id:c.id})}]:[]),
 ...(a?.art?[{label:'编辑动态图形',disabled:locked,run:()=>popup('art',{id:c.id})}]:[]),
 ...(a?.figure?[{label:'编辑图形',disabled:locked,run:()=>popup('figure',{id:c.id})}]:[]),
 ...(a?.compound?[{label:'进入子时间线',run:()=>openSub(a)},{label:'更新复合片段',run:()=>popup('compound',{asset:a.id})},{label:'展开为原始轨道',run:()=>expandSub(c),disabled:locked}]:[]),
 {label:c.locked?'解锁片段':'锁定片段',disabled:t.locked,run:()=>edit(c.locked?'解锁片段':'锁定片段',{op:'lock',ids,value:!c.locked})},
 ...(c.type==='video'&&a?.kind==='video'&&!c.freeze?[{label:'定格当前帧 · 2 秒',disabled:locked||!isCovering(c,clock.frame),run:()=>edit('插入定格',{op:'freeze',id:c.id,frame:clock.frame},true)}]:[]),
 ...(c.type==='video'&&!c.freeze&&a?.audio?[{label:'分离音频',disabled:locked,run:()=>edit('分离音频',{op:'extract',id:c.id},true),sep:true}]:[]),
 ...(a?[{label:'在素材库中定位',run:()=>{set({assets:[a.id],left:'media',workspace:'edit'});setTimeout(()=>document.querySelector('[data-asset="'+a.id+'"]')?.scrollIntoView({block:'nearest'}),30)}},{label:'在文件夹中显示',run:()=>run('reveal',{asset:a.id})}]:[]),
 ...(!locked&&a&&state.assets.length===1&&state.assets[0]!==a.id?[{label:'替换为选中素材',run:()=>edit('替换素材',{op:'replace',id:c.id,asset:state.assets[0]})}]:[]),
 {label:'删除片段',keys:'Del',sep:true,danger:true,disabled:locked,run:()=>del(false,ids)},
 {label:'波纹删除 · 未锁定轨',keys:'Shift Del',danger:true,disabled:locked,run:()=>del(true,ids)}
 ]
 menu(e,options)
}
import {openTransition} from './transitions'
import {transitionNames} from '../core/motion'
import {seam} from '../core/seam'
const laneIcons={text:Type,video:Film,audio:AudioLines}
function newTrackList(s:Sequence){
 return (['video','audio','text'] as Lane[]).map(type=>({label:'添加'+({video:'视频',audio:'音频',text:'文字'})[type]+'轨道',run:()=>edit('添加轨道',{op:'newTrack',type})}))
}
function headMenu(e:React.MouseEvent,t:Track){
 const s=getS(),i=s.tracks.indexOf(t)
 const move=(at:number)=>edit('移动轨道',{op:'moveTrack',id:t.id,at})
 const remove=()=>edit('删除轨道',{op:'dropTrack',id:t.id})
 menu(e,[{label:'轨道属性',run:()=>popup('rename',{track:t}),disabled:t.locked},
 ...(t.type!=='text'?[{label:'轨道自动化',disabled:t.locked,run:()=>popup('automation',{id:t.id})}]:[]),
 ...(t.type==='video'?[{label:'轨道遮罩',disabled:t.locked,run:()=>popup('trackMatte',{id:t.id})}]:[]),
 {label:'上移一层',disabled:i===0||t.locked,run:()=>move(i-1)},{label:'下移一层',disabled:i===s.tracks.length-1||t.locked,run:()=>move(i+1)},
 {label:'在上方插入同类轨道',run:()=>edit('添加轨道',{op:'newTrack',type:t.type,at:i})},
 {label:'选中轨道内全部片段',run:()=>focus(t.clips.map(c=>c.id))},
 {label:'删除轨道',danger:true,sep:true,disabled:t.locked||s.tracks.length<2,run:()=>t.clips.length?confirmIt('删除“'+t.name+'”','将同时删除轨道中的 '+t.clips.length+' 个片段。可从版本记录恢复。',remove,'删除'):remove()}])
}
function Header({t,grip}:{t:Track;grip:React.ReactNode}){
 const Glyph=laneIcons[t.type]
 const parts=/^(.*?)(\s*\d{1,4})$/.exec(t.name)
 const patch=(patch:any)=>edit('轨道设置',{op:'track',id:t.id,patch})
 return <div className={'lane-head '+t.type} onContextMenu={e=>headMenu(e,t)}>
  <button className="lane-title" title={t.name+' · 轨道属性'} onClick={e=>headMenu(e,t)} onDoubleClick={()=>popup('rename',{track:t})}><Glyph size={14}/><span className="ellipsis">{parts?parts[1]:t.name}</span>{parts&&<span className="track-num">{parts[2]}</span>}</button>
  <div className="lane-controls">
   {t.type!=='audio'&&<Icon icon={t.hidden?EyeOff:Eye} size={13} title={t.hidden?'显示轨道':'隐藏画面'} active={t.hidden} disabled={t.locked} className="tiny" onClick={()=>patch({hidden:!t.hidden})}/>}
   {t.type!=='text'&&<Icon icon={t.muted?VolumeX:Volume2} size={13} title={t.muted?'恢复轨道声音':'轨道静音'} active={t.muted} disabled={t.locked} className="tiny" onClick={()=>patch({muted:!t.muted})}/>}
   <Icon icon={t.locked?Lock:Unlock} size={12} title={t.locked?'解锁轨道':'锁定轨道'} active={t.locked} className="tiny" onClick={()=>patch({locked:!t.locked})}/>
  </div>{grip}
 </div>
}
function rulerLabels(fps:number,px:number,lo:number,hi:number,n:number){
 const step=[1,2,5,10,15,...[1,2,5,10,15,30,60,120,300,600,900,1800,3600,7200,14400,28800].map(v=>Math.round(v*fps))].find(k=>k*px>=75)||Math.ceil(100/px)
 const sub=step%5===0?5:step%3===0?3:step%2===0?2:Math.min(5,Math.floor(step))
 const items:React.ReactNode[]=[]
 for(let i=Math.max(0,Math.floor(lo/step)-1);i*step<=hi+step;i++){
  const f=i*step,x=pad+f*px
  const label=step<fps?tc(f,fps).slice(n>3600*fps?0:3):clockTime(Math.round(f/fps),n>3600*fps)
  items.push(<div key={f} className="tick" style={{left:x}}>{label}{Array.from({length:sub},(_,k)=><i key={k} style={{left:Math.round(step*px*k/sub)}}/>)}</div>)
 }
 return items
}
function Controls({scale,zoom,compact,C,width,pick,arm}:{pick:boolean;arm:(v:boolean)=>void;width:number;scale:number,zoom:(scale:number,mouseX?:number)=>void,compact:number,C:(n:number)=>void}){
 const p=useProject(),s=active(p),ids=use('focus'),magnet=use('magnet'),follow=use('autoFollow')
 const c=findClip(s,ids[0])?.c
 const inner=p.media.find(a=>a.compound?.sequence===s.id)
 const sequenceOptions:Action[]=[
  {label:'时间线设置',run:()=>popup('sequence')},
  ...(inner?[{label:'更新复合片段并返回',run:()=>popup('compound',{asset:inner.id})}]:[]),
  {label:'轨道导航',run:()=>popup('trackList')},
  {label:'时间线模板',run:()=>popup('templates')},
  {label:'新建时间线',run:()=>popup('newseq')},
  {label:'交给 AE / 剪映',run:()=>popup('handoff')},
  {label:'时间线交换 · OTIO',run:()=>popup('exchange')},
  {label:'复制当前时间线',run:()=>edit('复制时间线',{op:'duplicateSequence'})},
  {label:'删除当前时间线',danger:true,disabled:p.sequences.length<=1||!!inner,run:()=>confirmIt('删除当前时间线','删除“'+s.name+'”及其中的剪辑。素材仍保留在工程内。',()=>edit('删除时间线',{op:'dropSequence',id:s.id}),'删除')}
 ]
 const band=use('recutBand'),client=use('agentClient')
 const room=width-(inner?.compound?128:0)-(width>=700?158:65)
 const wide=room>=985,regular=room>=725,small=room<542,tiny=room<455
 const ops:Action[]=[
  ...(!wide?[{label:'添加标记',keys:'M',run:()=>popup('marker')}]:[]),
  ...(!regular?[
   {label:'精剪',keys:'U',disabled:!lengthOf(s),run:()=>openTrim()},
   {label:'复制到后方',keys:'Ctrl D',disabled:!ids.length,run:()=>duplicateClips()},
   {label:c?.group?'解除组合':'组合片段',disabled:!c?.group&&ids.length<2,run:()=>groupClips(!!c?.group)}]:[]),
  ...(small?[{label:'删除',keys:'Del',disabled:!ids.length&&(s.in==null||s.out==null),run:()=>del()},
    {label:magnet?'关闭磁吸':'磁吸对齐',keys:'N',run:()=>set({magnet:!magnet})}]:[]),
  ...(tiny?[{label:'缩小时间线',run:()=>zoom(scale/1.5)},{label:'放大时间线',run:()=>zoom(scale*1.5)}]:[]),
  {label:'录制配音',run:()=>popup('voice')},
 {label:'三维合成',run:()=>popup('world')},{label:'动态图形',keys:'Shift G',run:()=>popup('art')},{label:'添加图形',keys:'G',run:()=>popup('figure')},{label:'添加调整层',keys:'Ctrl Alt A',run:addAdjustment},{label:'添加标题',keys:'T',run:()=>addText(false)},{label:'添加字幕',keys:'Shift T',run:()=>addText(true)},
  {label:'添加或移除关键帧',disabled:!c,run:()=>c&&keyOp(c)},{label:'设置入点',keys:'I',run:()=>setPoint('in'),sep:true},{label:'设置出点',keys:'O',run:()=>setPoint('out')},{label:'清除出入点',keys:'Alt X',run:()=>setPoint('reset')},
  ...(s.tracks.filter(v=>!!v.cam).length>=2?[{label:'对话导播',run:()=>popup('voicecut')}]:[]),
 {label:'波形同步',disabled:ids.length<2||ids.length>12,run:()=>popup('align',{source:'clips',ids})},
 {label:'创建复合片段',keys:'Ctrl Shift C',disabled:!ids.length,run:()=>popup('compound',{ids})},
  {label:'粘贴',keys:'Ctrl V',sep:true,run:()=>pasteClips()},
  {label:'粘贴属性',keys:'Ctrl Shift V',run:pasteProperties,disabled:!ids.length||!copied},
  {label:'波纹删除 · 所有未锁定轨道',keys:'Shift Del',run:()=>del(true)},
  {label:follow?'关闭跟随播放头':'跟随播放头',sep:true,run:()=>set({autoFollow:!follow})},
  {label:compact===1?'恢复标准轨高':compact===0?'放大轨高':'紧凑轨高',run:()=>C(compact===1?0:compact===0?2:1)}
 ]
 return <div className={'tl-tools'+(!wide?' tl-short':'')+(small?' tl-min':'')}>
  <Select className="seq-choice" label="切换时间线" items={p.sequences.map(x=>[x.id,x.name])} value={s.id} onChange={id=>edit('切换时间线',{op:'activate',id})}/>
  {inner&&<Button className={'smol '+(inner.compound?.dirty?'sub':'')} size={13} icon={Layers} onClick={()=>popup('compound',{asset:inner.id})}>更新复合片段</Button>}
  <Icon icon={Settings2} title="时间线管理" onClick={e=>actions(e,sequenceOptions)}/><i className="sep"/>
  <div className={'recut-tools'+(band||ids.length?' has-target':'')}>
   {band?<Icon icon={X} size={14} title="清除重剪选区  Esc" onClick={()=>{arm(false);focus([])}}/>:
    <button className={'pick-range'+(pick?' armed':'')} disabled={!lengthOf(s)} title="在轨道上拖出一段时间，也可按 Shift 拖动标尺" aria-label="选范围" aria-pressed={pick} onClick={()=>arm(!pick)}><ScanLine size={15}/>{width>=900&&<span>{pick?'请拖选':'选范围'}</span>}</button>}
   <button className="tl-recut" aria-label="AI 重剪" title={band?'重剪 '+band.map(f=>tc(f,s.fps)).join(' – '):'只改这一段，可先选择片段或按 Shift 拖动框选'} disabled={!lengthOf(s)} onClick={()=>{arm(false);popup('recut')}}><WandSparkles size={15}/>{width>=620&&<span>AI 重剪</span>}</button>
   {client!=='local'&&!!lengthOf(s)&&<button aria-label="标记修改意见" title="暂停并记下意见，多处一起交给 AI" onClick={()=>{arm(false);markHere()}}><MessageSquarePlus size={15}/>{width>=1250&&<span>提意见</span>}</button>}
  </div>
  <Icon icon={Scissors} size={17} title="分割  Ctrl B" onClick={()=>split()}/>
  {regular&&<Icon icon={BetweenVerticalStart} title="精剪  U" disabled={!lengthOf(s)} onClick={()=>openTrim()}/>}
  {!small&&<Icon icon={Trash2} title="删除  Del" disabled={!ids.length&&(s.in==null||s.out==null)} onClick={()=>del()}/>}
  {regular&&<><Icon icon={CopyPlus} title="复制到后方  Ctrl D" disabled={!ids.length} onClick={()=>duplicateClips()}/>
  <Icon icon={c?.group?Link2Off:Link2} disabled={!c?.group&&ids.length<2} title={c?.group?'解除组合':'组合片段'} onClick={()=>groupClips(!!c?.group)}/>
  <i className="sep"/>
  <Icon icon={Type} title="添加标题  T" onClick={()=>addText(false)}/></>}
  {wide&&<><Icon icon={Box} title="三维合成" onClick={()=>popup('world')}/>
  <Icon icon={Sparkles} title="动态图形  Shift G" onClick={()=>popup('art')}/>
  <Icon icon={Shapes} title="添加图形  G" onClick={()=>popup('figure')}/>
  <Icon icon={Flag} title="添加标记  M" onClick={()=>popup('marker')}/>
  <Icon icon={Diamond} title="关键帧" disabled={ids.length!==1} size={15} onClick={()=>c&&keyOp(c)}/>
  <Icon icon={ArrowRightToLine} title="设置入点  I" active={s.in!=null} onClick={()=>setPoint('in')}/>
  <Icon icon={ArrowLeftToLine} title="设置出点  O" active={s.out!=null} onClick={()=>setPoint('out')}/></>}
  <Icon icon={MoreHorizontal} title="更多剪辑操作" onClick={e=>actions(e,ops)}/>
  <span className="grow"/>
  {!small&&<><Icon icon={Magnet} title="磁吸对齐  N" active={magnet} onClick={()=>set({magnet:!magnet})}/>
  <Icon icon={StretchVertical} title="调整轨道高度" onClick={()=>C((compact+1)%3)}/>
  <i className="sep"/></>}<Icon icon={Scan} title="适应全部片段  Shift Z" onClick={fit}/>
  {!tiny&&<><Icon icon={Minus} title="缩小时间线  −" size={15} onClick={()=>zoom(scale/1.5)}/>
  <input type="range" aria-label="时间线缩放" min="-4" max="11" step=".05" value={Math.log2(scale)} onChange={e=>zoom(2**(+e.target.value))}/>
  <Icon icon={Plus} size={15} title="放大时间线  ＋" onClick={()=>zoom(scale*1.5)}/></>}
 </div>
}

type Change={ids:string[],delta:number;track?:string;start?:number;end?:number;guide?:number}
// Keep drag feedback independent of the video strips and the hundreds of static clip nodes.
type Ghost=(change?:Change,onlyIf?:Change)=>void
const DragOverlay=React.forwardRef<Ghost,{s:Sequence;px:number;head:number;heightOf:(t:Track)=>number}>(function DragOverlay({s,px,head,heightOf},ref){
 const root=useRef<HTMLDivElement>(null)
 const previous=useRef<Change|undefined>(undefined)
 const cells=useRef<{c:Clip;t:Track;box:HTMLDivElement;label:HTMLSpanElement}[]>([])
 const snapLine=useRef<HTMLDivElement>(null)
 // dragFrames has already batched pointer samples. Commit geometry in that
 // same frame, with no React update and no layout reads on the move path.
 React.useImperativeHandle(ref,()=> (move,onlyIf)=>{
   const host=root.current,line=snapLine.current,old=previous.current
   if(!host||!line||(onlyIf&&old!==onlyIf))return
   previous.current=move
   if(!move){host.replaceChildren();cells.current=[];line.hidden=true;return}
   if(move.ids!==old?.ids){
     cells.current=available(s,move.ids).map(({c,t})=>{
       const box=document.createElement('div'),label=document.createElement('span')
       box.className='move-box';box.appendChild(label)
       return {c,t,box,label}
     })
     host.replaceChildren(...cells.current.map(k=>k.box))
   }else if(old.track===move.track&&old.delta===move.delta&&old.guide===move.guide&&old.start===move.start&&old.end===move.end)return
   if(!old||old.ids!==move.ids||move.track!==old.track){
     let y=ruler
     const lanes=new Map(s.tracks.map(t=>{const height=heightOf(t),top=y;y+=height;return [t.id,{top,height}] as const}))
     for(const {t,box} of cells.current){
       const lane=lanes.get(move.track||t.id)
       if(lane){box.style.top=lane.top+3+'px';box.style.height=lane.height-7+'px'}
     }
   }
   const position=(frame:number)=>'translate3d('+(head+pad+frame*px)+'px,0,0)'
   for(const {c,box,label} of cells.current){
     const a=move.start??c.start+move.delta,b=move.end??end(c)+move.delta
     box.style.transform=position(a)
     if(!old||move.ids!==old.ids||move.start!=null)box.style.width=Math.max(2,(b-a)*px)+'px'
     label.textContent=tc(a,s.fps)+' · '+tc(b-a,s.fps)
   }
   line.hidden=move.guide==null
   if(move.guide!=null)line.style.transform=position(move.guide)
 },[s,px,head,heightOf])
 return <><div ref={root} aria-hidden="true" style={{display:'contents'}}/><div className="snap-line" hidden ref={snapLine}/></>
})
export function Timeline(){
 const p=useProject(),s=active(p),selected=use('focus'),info=use('info'),zoomLevel=use('zoom'),auto=use('fit')
 const [compact,C]=useState(innerHeight<=790?1:0),[scroll,Scroll]=useState(0),[drop,Drop]=useState<{track:string,at:number}|undefined>()
 const band=use('recutBand'),[pick,arm]=useState(false)
 const selectionBar=useRef<HTMLDivElement>(null),selectionDrag=useRef(false)
 useEffect(()=>{
   const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!state.modal){arm(false);selectionDrag.current=false;selectionBar.current?.removeAttribute('data-preview')}}
   window.addEventListener('keydown',esc)
   return ()=>window.removeEventListener('keydown',esc)
 },[])
 useEffect(()=>{arm(false);selectionDrag.current=false;selectionBar.current?.removeAttribute('data-preview')},[s.id,p.revision])
 const ghost=useRef<Ghost>(null)
 const Move=(change?:Change)=>ghost.current?.(change)
 const viewport=useRef<HTMLDivElement>(null),line=useRef<HTMLDivElement>(null)
 const size=useResize(viewport),length=useMemo(()=>lengthOf(s),[s])
 const sizing=useTrackSizes(s,compact,size.w||innerWidth),{head,heightOf}=sizing
 const width=Math.max(200,(size.w||innerWidth)-head-pad*2)
 const initial=clamp((width-22)/Math.max(1,(length||s.fps*22)/s.fps),.01,540)
 const scale=auto||!zoomLevel?initial:zoomLevel
 const px=scale/s.fps,lo=Math.max(0,Math.floor((scroll-180)/px)),hi=Math.ceil((scroll+width+200)/px)
 const area=Math.min(30000000,Math.max(width+2*pad,length*px+Math.max(110,width*.28),s.out?px*s.out+100:0,(s.marks.at(-1)?.frame||0)*px+80))
 const assets=useMemo(()=>new Map(p.media.map(a=>[a.id,a])),[p.media])
 const lastScale=useRef(scale),lastScroll=useRef(scroll),anchor=useRef<{f:number;x:number}|undefined>(undefined)
 const scrubDrag=useRef<AbortController|null>(null)
 useLayoutEffect(()=>()=>scrubDrag.current?.abort(),[p.id,s.id,px,head,width])
 const zoom=useCallback((amount:number,mouseX?:number)=>{
   const view=viewport.current!
   const loc=clock.frame*px-view.scrollLeft
   const x=mouseX==null?(loc<0||loc>width?width*.45:loc):mouseX
   anchor.current={f:(x+view.scrollLeft)/px,x}
   set({zoom:clamp(amount,.01,Math.min(2048,29000000*s.fps/Math.max(1,length))),fit:false})
 },[px,width,length,s.fps])
 useLayoutEffect(()=>{
  const el=viewport.current!
  if(auto&&lastScale.current!==scale)el.scrollLeft=0
  else if(anchor.current){el.scrollLeft=Math.max(0,anchor.current.f*px-anchor.current.x);anchor.current=undefined}
  lastScale.current=scale
  let jog=clock.jog,playing=clock.playing
  const show=()=>{
   const x=clock.frame*px,scrubbed=jog!==clock.jog,finished=playing&&!clock.playing
   jog=clock.jog;playing=clock.playing
   if(line.current)line.current.style.transform=`translate3d(${x+head+pad}px,0,0)`
   // Monitor scrubbing and frame stepping stop playback. Follow those seeks,
   // but never page the timeline out from under a local drag.
   if(!state.autoFollow||state.unfold||scrubDrag.current||!clock.playing&&!scrubbed&&!finished)return
   if(x<el.scrollLeft||x>el.scrollLeft+width-6)el.scrollLeft=Math.max(0,x-width*(x<el.scrollLeft?.82:.18))
  }
  show()
  const scrollTo=(e:Event)=>{
   const x=(e as CustomEvent).detail*px
   if(x<el.scrollLeft||x>el.scrollLeft+width)el.scrollLeft=Math.max(0,x-width*.35)
  }
  const off=clock.on(show),reset=()=>{el.scrollLeft=0;el.scrollTop=0}
  const wheel=(e:WheelEvent)=>{
    if(e.ctrlKey||e.metaKey){e.preventDefault();zoom(scale*(e.deltaY>0?.8:1.25),Math.max(0,e.clientX-el.getBoundingClientRect().left-head-pad))}
    else if(!e.shiftKey&&!e.deltaX&&el.scrollHeight<=el.clientHeight+1){e.preventDefault();el.scrollLeft+=e.deltaY}
  }
  const key=(e:Event)=>zoom(scale*(e as CustomEvent).detail)
  el.addEventListener('wheel',wheel,{passive:false});document.addEventListener('frame-show',scrollTo);document.addEventListener('timeline-fit',reset);document.addEventListener('timeline-zoom',key)
  return ()=>{off();el.removeEventListener('wheel',wheel);document.removeEventListener('frame-show',scrollTo);document.removeEventListener('timeline-fit',reset);document.removeEventListener('timeline-zoom',key)}
 },[scale,px,width,zoom,auto,head])
 useEffect(()=>()=>{clearStrip();copied=undefined},[])
 useEffect(()=>{if(viewport.current)viewport.current.scrollTop=0},[s.id])
 function local(x:number){
   const el=viewport.current!
   return Math.max(0,Math.round((x-el.getBoundingClientRect().left-head-pad+el.scrollLeft)/px))
 }
 function markTime(e:React.PointerEvent){
   if(!length||e.button!==0||!e.isPrimary)return
   const el=viewport.current!,bar=selectionBar.current!,bounds=el.getBoundingClientRect()
   if(e.clientX<bounds.left+head||e.clientX>=bounds.left+el.clientWidth||e.clientY>=bounds.top+el.clientHeight)return
   e.stopPropagation();clock.stop()
   const frame=(x:number)=>clamp(Math.round((x-bounds.left-head-pad+el.scrollLeft)/px),0,length)
   const a=frame(e.clientX)
   selectionDrag.current=true
   const move=(v:PointerEvent)=>{
     if(!selectionDrag.current)return
     const b=frame(v.clientX)
     bar.dataset.preview='true'
     bar.style.left=pad+Math.min(a,b)*px+'px';bar.style.width=Math.max(2,Math.abs(b-a)*px)+'px'
   }
   dragFrames(e,move,(v,cancel)=>{
     const b=frame(v.clientX),ok=selectionDrag.current&&!cancel&&!state.modal&&state.snap?.project===p
     selectionDrag.current=false;bar.removeAttribute('data-preview')
     arm(false)
     if(ok&&a!==b){focus([],false,false);set({recutBand:[Math.min(a,b),Math.max(a,b)]})}
     else if(ok){focus([],false,false);clock.scrub(a)}
   },'crosshair')
 }
 function scrub(e:React.PointerEvent){
  if(e.button!==0||!e.isPrimary||scrubDrag.current)return
  if(e.shiftKey)return markTime(e)
  e.preventDefault()
  if(state.recutBand)set({recutBand:undefined})
  if(state.source)set({source:undefined})
  const el=viewport.current!,drag=scrubDrag.current=new AbortController()
  drag.signal.addEventListener('abort',()=>{scrubDrag.current=null},{once:true})
  scrubTimeline(el,e.nativeEvent,{head,pad,px,drag,seek:clock.scrub,handle:e.currentTarget===line.current?.firstElementChild,
    lastFrame:Math.max(length-1,s.out??0,s.marks.at(-1)?.frame??0),
    valid:()=>el.isConnected&&!state.modal&&state.snap?.project.id===p.id&&state.snap.project.active===s.id&&!clock.playing
  })
 }
 const allPoints=useMemo(()=>[0,...s.marks.map(m=>m.frame),...(s.in!=null?[s.in]:[]),...(s.out!=null?[s.out]:[])],[s])
 const allEnds=useMemo(()=>[...allPoints,...occupied(s).flatMap(c=>[c.start,end(c)])].sort((a,b)=>a-b),[s])
 function snap(f:number,points=allEnds){
  if(!state.magnet)return f
  let l=0,r=points.length
  while(l<r){const m=(l+r)>>>1;if(points[m]<f)l=m+1;else r=m}
  let target=f,diff=7/px
  for(const value of [points[l-1],points[l],clock.frame])if(value!=null&&Math.abs(value-f)<diff){diff=Math.abs(value-f);target=value}
  return target
 }
 function startClip(e:React.PointerEvent,c:Clip,t:Track,side:'move'|'left'|'right'){
  if(e.button!==0)return
  e.stopPropagation()
  if(state.recutBand)set({recutBand:undefined})
  const rolling=side!=='move'&&e.ctrlKey,ids=e.altKey||rolling?[c.id]:group(s,c),extend=e.shiftKey||e.ctrlKey&&!rolling
  const adjacent=rolling?t.clips.find(x=>side==='right'?x.start===end(c):end(x)===c.start):undefined
  if(rolling&&!adjacent){toast('此处没有相邻片段，松开 Ctrl 可单独修剪');return}
  if(extend){
   const next=selected.includes(c.id)?selected.filter(i=>!ids.includes(i)):[...new Set([...selected,...ids])]
   focus(next);return
  }
  const useIds=side==='move'&&selected.includes(c.id)&&!e.altKey?selected:ids
  focus(useIds)
  if(t.locked||c.locked)return
  let min=c.start
  const a=assets.get(c.asset||''),limited=a&&a.kind!=='image'&&!c.freeze
  const limitL=limited?Math.max(0,c.start-Math.floor(c.offset*s.fps/c.speed+1e-6)):0
  const limitR=limited?c.start+Math.max(c.len,Math.round((a.duration-c.offset)*s.fps/c.speed)):1e8
  const el=viewport.current!,rect=el.getBoundingClientRect(),initial=el.scrollLeft
  let points:number[]|undefined
  let change:Change|undefined
  const onMove=(evt:PointerEvent)=>{
    const mx=evt.clientX-e.clientX,my=evt.clientY-e.clientY
    if(!change&&Math.abs(mx)+Math.abs(my)<3)return
    if(!change&&useIds.length>1)min=available(s,useIds).reduce((f,q)=>Math.min(f,q.c.start),min)
    if(!points&&state.magnet&&!evt.shiftKey){
      const exclude=new Set(useIds)
      points=[...allPoints]
      for(const track of s.tracks)for(const shot of track.clips)if(!exclude.has(shot.id))points.push(shot.start,end(shot))
      points.sort((a,b)=>a-b)
    }
    if(evt.clientX>rect.right-16)el.scrollLeft+=15
    if(evt.clientX<rect.left+head)el.scrollLeft-=15
    const dx=mx+el.scrollLeft-initial
    const d=Math.round(dx/px)
    let start=c.start+d,stop=end(c)+d,target=evt.shiftKey?start:snap(start,points),guide=target!==start?target:undefined
    const dstY=evt.clientY-rect.top+el.scrollTop-ruler
    if(side==='move'){
      let sum=0
      const lane=s.tracks.find(t=>{sum+=heightOf(t);return sum>dstY})
      const tail=evt.shiftKey?stop:snap(stop,points)
      if(tail!==stop&&(guide==null||Math.abs(tail-stop)<Math.abs(target-start))){guide=tail;target=start+tail-stop}
      const delta=Math.max(-min,target-c.start)
      change={ids:useIds,delta,track:useIds.length===1&&lane?.type===t.type&&!lane.locked?lane.id:undefined,guide}
    }else{
      start=side==='left'?clamp(target,limitL,end(c)-1):c.start
      const snapped=evt.shiftKey?stop:snap(stop,points)
      stop=side==='right'?clamp(snapped,c.start+1,limitR):end(c)
      change={ids:useIds,delta:0,start,end:stop,guide:side==='left'?start:stop}
    }
    Move(change)
  }
  dragFrames(e,onMove,(_evt,cancel)=>{
   if(state.snap?.project.active!==s.id){Move();return}
   if(!change||cancel){Move(undefined);return}
   let pending:ReturnType<typeof edit>|undefined
   if(side==='move'){
    const {delta,track,ids}=change
    if(delta||track&&track!==t.id)pending=edit('移动片段',{op:'move',ids,delta,track})
   }else if(change.start!==c.start||change.end!==end(c)){
    if(rolling&&adjacent)pending=edit('滚动修剪',{op:'roll',id:side==='left'?adjacent.id:c.id,right:side==='left'?c.id:adjacent.id,frame:side==='left'?change.start:change.end})
    else pending=edit('修剪片段',{op:'trim',id:c.id,start:change.start,end:change.end})
   }
   // Keep the drop visible until the saved snapshot takes over. An older
   // response must not erase the next drag.
   const done=change
   if(pending)void pending.finally(()=>ghost.current?.(undefined,done))
   else Move(undefined)
  },side==='move'?'grabbing':'ew-resize')
 }
 const ticks=useMemo(()=>rulerLabels(s.fps,px,lo,hi,length),[s.fps,px,lo,hi,length])
 const height=s.tracks.reduce((n,t)=>n+heightOf(t),ruler)
 const viewHeight=Math.max(height,size.h-8)
 const over=(e:React.DragEvent,t:Track)=>{
   if(!e.dataTransfer.types.includes('application/x-zx-asset')||t.locked||t.type==='text')return
   e.preventDefault();e.dataTransfer.dropEffect='copy'
   const at=snap(local(e.clientX));if(drop?.track!==t.id||drop.at!==at)Drop({track:t.id,at})
 }
 const place=(e:React.DragEvent,t:Track)=>{
   const data=e.dataTransfer.getData('application/x-zx-asset')
   if(!data)return
   e.preventDefault();Drop(undefined)
   const ids=data.split(',').filter(x=>assets.has(x))
   const at=snap(local(e.clientX))
   if(ids.some(id=>t.type==='video'?assets.get(id)?.kind==='audio':t.type==='text'||!assets.get(id)?.audio)){toast('素材与目标轨道类型不匹配');return}
   addAssets(ids,e.shiftKey?'insert':'layer',at,t.id)
 }
 const visible=useMemo(()=>s.tracks.map(t=>viewClips(t,lo,hi)),[s.tracks,lo,hi])
 const seams=useMemo(()=>{
    const index=new Set<string>()
    for(const rows of visible){
      const prev=new Map<string,Clip>()
      for(const c of rows){
        if(c.joinTo)prev.set(c.joinTo,c)
        if(c.seam&&seam(prev.get(c.seam.key),c))index.add(c.id)
      }
    }
    return index
 },[visible])
 const marquee=useMarquee({viewport,s,px,head,pad,ruler,heightOf,height,w:size.w,h:size.h})
 function emptyDown(e:React.PointerEvent){
   if(e.button!==0||!e.isPrimary||!viewport.current)return
   if(e.shiftKey||e.ctrlKey||e.metaKey||e.altKey){marquee.start(e);return}
   const el=viewport.current,b=el.getBoundingClientRect()
   if(e.clientX<b.left+head||e.clientX>=b.left+el.clientWidth||e.clientY<b.top+ruler||e.clientY>=b.top+el.clientHeight)return
   el.focus({preventScroll:true})
   focus([],false,false)
   // Determine the gesture on press. Crossing a clip or a dense canvas
   // while scrubbing must never transfer the drag to a clip or selection.
   scrub(e)
 }
 const chosenIds=useMemo(()=>marquee.preview??new Set(selected),[selected,marquee.preview])
 const startRef=useRef(startClip)
 useLayoutEffect(()=>{startRef.current=startClip})
 const tiles=useMemo(()=>new WeakMap<Clip,{track:Track;chosen:boolean;h:number;node:React.JSX.Element}>(),[assets,info,lo,hi,px,scroll,width,seams,s.fps])
 const drawClip=(c:Clip,t:Track,h:number)=>{
   const prev=tiles.get(c),chosen=chosenIds.has(c.id)
   if(prev&&prev.track===t&&prev.h===h&&prev.chosen===chosen)return prev.node
   const a=assets.get(c.asset||''),meta=a?info[a.hash]:undefined
   const start=c.start,stop=end(c)
   if(stop<lo||start>hi)return null
   const w=Math.max(3,c.len*px),x=start*px,thumbStart=Math.floor(Math.max(0,scroll-x-160)),thumbWidth=Math.min(w-thumbStart,width+360)
   const wantsStrip=a&&c.type!=='text'&&thumbWidth>2&&h>=34
   const locked=t.locked||c.locked
   const label=clipName(c).replace(/\s+/g,' ')
   const style={left:pad+x,width:w,'--clip':c.color||undefined} as React.CSSProperties
   const offline=a?.offline||a?.changed
   const node=<div key={c.id} data-clip={c.id} className={['clip',c.type,c.adjustment?'adjustment':'',locked?'locked':'',chosen?'chosen':'',offline?'offline':'',c.caption?'caption':'',w<36?'short':'',t.hidden||c.hidden?'dim':''].join(' ')}
     style={style} onPointerDown={e=>startRef.current(e,c,t,'move')} onDoubleClick={e=>{e.stopPropagation();pointTo(c)}} onContextMenu={e=>clipMenu(e,c,t)}
     title={label+'　'+tc(c.start,s.fps)+' – '+tc(end(c),s.fps)+(locked?'　已锁定':'')}>
     {wantsStrip&&<Strip a={a} c={c} info={meta} fps={s.fps} totalW={w} start={thumbStart} width={thumbWidth} h={Math.max(4,h-24)}/>}
     {w>16&&<div className="clip-title" style={{paddingLeft:Math.max(chosen?10:6,scroll-x-pad+4)}}>{locked&&<Lock size={10}/>}{c.group&&<Link2 size={12}/>}{(c.muted||t.muted)&&a?.audio&&<VolumeX size={11}/>}{c.speed!==1&&<b>{+c.speed.toFixed(2)}×</b>}{offline&&<b>离线</b>}<span>{label}</span></div>}
     {c.keys.filter(k=>start+k.f>=lo&&start+k.f<=hi).map(k=><button title={'关键帧 '+tc(c.start+k.f,s.fps)} className="key-dot" key={k.f} style={{left:k.f*px}} onPointerDown={e=>e.stopPropagation()} onClick={()=>gotoFrame(c.start+k.f,[c.id],true)}/>)}
     {c.fadeIn>0&&<i className="clip-fade" style={{width:c.fadeIn*px}}/>}{c.fadeOut>0&&<i className="clip-fade out" style={{width:c.fadeOut*px}}/>}
     {c.seam&&c.inFx!=='none'&&w>40&&h>32&&seams.has(c.id)&&<button className="join-badge" title={'编辑转场 · '+transitionNames[c.inFx]} onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();openTransition(c)}}>⋈{w>102?' '+transitionNames[c.inFx]:''}</button>}
     {!locked&&w>9&&<><span className="handle left" title="拖动修剪 · Ctrl 滚动修剪" onPointerDown={e=>startRef.current(e,c,t,'left')}/><span className="handle right" title="拖动修剪 · Ctrl 滚动修剪" onPointerDown={e=>startRef.current(e,c,t,'right')}/></>}
   </div>
   tiles.set(c,{node,chosen,h,track:t})
   return node
 }
 return <section className="panel timeline" aria-label="时间线" style={{'--head':head+'px'} as React.CSSProperties}>
  <Controls pick={pick} arm={arm} width={size.w||innerWidth} compact={compact} C={v=>{sizing.clear();C(v)}} scale={scale} zoom={zoom}/>
  <div className={'timeline-scroll'+(pick?' pick-time':'')} onPointerDownCapture={pick?markTime:undefined} ref={viewport} tabIndex={-1} aria-label="时间线轨道" aria-description="在轨道空白处按下左键定位，按住拖动播放头。Shift 拖动框选，Ctrl 加 Shift 追加，Ctrl 切换，Alt 单选组内片段，Esc 取消框选。" onPointerDown={e=>{
     if(e.target instanceof Element&&e.target.matches('.timeline-scroll,.lane-grid,.lane-row,.lane'))emptyDown(e)
   }} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))Drop(undefined)}} onScroll={e=>{if(Math.abs(e.currentTarget.scrollLeft-lastScroll.current)>35||!e.currentTarget.scrollLeft){lastScroll.current=e.currentTarget.scrollLeft;Scroll(lastScroll.current)}}}>
   <div className="lane-grid" data-px={px} data-pad={pad} style={{width:head+area,height:viewHeight}}>
    <div className="ruler-row" style={{height:ruler}}>
      <div className="lane-corner"><button onClick={e=>actions(e,newTrackList(s))}><Plus size={14}/>轨道<ChevronDown size={11}/></button><button className="show-lanes" title="轨道导航" aria-label="轨道导航" onClick={()=>popup('trackList')}><Layers size={13}/>{s.tracks.length}</button>{sizing.edge}</div>
      <div className="ruler" onPointerDown={scrub} title="拖到左右边缘，按住可连续滚动 · 按 Shift 拖动选时间范围">
       {band&&<div className="recut-band" style={{left:pad+band[0]*px,width:Math.max(2,(band[1]-band[0])*px)}}/>}
       <div className="recut-band live" ref={selectionBar}/>
       {ticks}<CacheBar px={px} pad={pad} lo={lo} hi={hi}/>
       {(s.in!=null||s.out!=null)&&<div className="in-out" style={{left:pad+(s.in||0)*px,width:Math.max(1,((s.out??length)-(s.in||0))*px)}}/>}
       {s.marks.filter(m=>m.frame>=lo&&m.frame<=hi).map(m=><button key={m.id} className={'mark-pin '+(m.resolved?'ok':m.kind)} style={{left:pad+m.frame*px}} title={m.text} onPointerDown={e=>e.stopPropagation()} onClick={()=>{gotoFrame(m.frame);set({left:'markers'})}} onDoubleClick={()=>popup('marker',{mark:m})}><Flag size={12}/></button>)}
      </div>
    </div>
    {s.tracks.map((t,index)=>{
      const h=heightOf(t),items=visible[index],dense=items.length>220&&items.some(c=>c.len*px<9)
      return <div key={t.id} data-row={t.id} className="lane-row" style={{height:h}}>
        <Header t={t} grip={sizing.grip(t)}/>
        <div data-track={t.id} className={'lane '+t.type+(t.locked?' locked':'')+(drop?.track===t.id?' dropping':'')} onDragOver={e=>over(e,t)} onDrop={e=>place(e,t)}
         onContextMenu={e=>{if(e.target===e.currentTarget)menu(e,[{label:'在此粘贴',run:()=>pasteClips(local(e.clientX))},{label:'在此添加标记',run:()=>{gotoFrame(local(e.clientX));popup('marker')}},...newTrackList(s)])}}>
         {dense&&<DenseStrip t={t} clips={items} lo={lo} hi={hi} px={px} pad={pad} height={h} fps={s.fps} assets={assets} chosen={chosenIds}
           down={(e,c)=>startClip(e,c,t,'move')} context={(e,c)=>clipMenu(e,c,t)} jump={c=>{pointTo(c);set({fit:false,zoom:clamp(width*.35*s.fps/c.len,.01,900)});anchor.current={f:c.start,x:width*.28}}} empty={emptyDown}/>}
         {items.map(c=>dense&&c.len*px<9?null:drawClip(c,t,h))}
         {drop?.track===t.id&&<div className="drop-line" style={{left:drop.at*px+pad}}/>}
        </div>
      </div>
    })}
    <div className="marquee-box" ref={marquee.box} aria-hidden="true"/>
    <span className="marquee-count" ref={marquee.badge} aria-hidden="true"/>
    <DragOverlay key={s.id} ref={ghost} s={s} px={px} head={head} heightOf={heightOf}/>
    <div ref={line} className="playhead"><button aria-label="拖动播放头" title="拖动播放头 · 拖到左右边缘，按住可连续滚动" onPointerDown={scrub}/></div>
   </div>
  </div>
 </section>
}
