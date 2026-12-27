
import {selectedClips} from '../core/timeline-index'
import {patterns,isPattern} from '../core/reveal'
import {titleCards} from '../core/title-templates'
import React,{useState,useEffect,useRef,type ReactNode} from 'react'
import {AudioLines,ChevronLeft,ChevronDown,ChevronRight,RotateCcw,RotateCw,Diamond,FlipHorizontal2,FlipVertical2,Bold,AlignLeft,AlignRight,AlignCenter,Type,Settings2,SlidersHorizontal,Layers,Mic,Lock,LockOpen,VolumeX,Volume2,Eye,EyeOff,Scissors,Clock4,Gauge,Combine,Square,Link2,Blend,Palette,PanelTop,Maximize,MapPin} from 'lucide-react'
import {type Key,type Clip,type Asset,type Style,type Track,type Mask,type Crop,type Sequence,active,atKey,mediaBy,findClip,clamp,tc,fpsText,sizeLabel,lengthOf,defaultStyle,end,makeClip,isCovering} from '../core/model'
import {clock} from './clock'
import {state,set,run,use,popup,useProject,getP,getS,edit,setDraft,clipName,gotoFrame,pointTo,toast,focus,home,menu,addAssets,confirmIt,version} from './store'
import {previewPatch,keyPatch} from './monitor'
import {Button,Icon,Field,Select,Text,Switch,NumberBox,Empty,Tabs,actions} from './common'
import {CompoundDetails} from './compound'
import {canReframe,frameBox} from '../core/framing'
import {type Shutter,shutter0,motionOn} from '../core/shutter'
import {MotionCurve} from './keyframes'
import {FontPicker} from './font-picker'
import {EffectControls} from './effects'
import {GradeControls} from './grade'
import {groupClips} from './timeline'
import './inspector.css'
export function Fold({title,children,extra,open=true}:{title:string,children:ReactNode,extra?:ReactNode,open?:boolean}){
 const [show,V]=useState(open)
 return <section className="fold"><div className="fold-head"><button aria-expanded={show} onClick={()=>V(!show)}>{show?<ChevronDown size={14}/>:<ChevronRight size={14}/>}{title}</button><span className="grow"/>{extra}</div>
 {show&&<div className="fold-body">{children}</div>}</section>
}
export function Slide({label,v,min,max,step=1,scale=1,unit='',on,preview}:{label:string,v:number,min:number,max:number,step?:number,scale?:number,unit?:string,on:(v:number)=>any,preview?:(v:number)=>void}){
 const display=Number((v*scale).toFixed(4))
 const [value,V]=useState(display),drag=useRef<number|undefined>(undefined)
 useEffect(()=>{if(drag.current==null)V(display)},[display])
 const done=async()=>{
  if(drag.current==null)return
  const value=drag.current;drag.current=undefined
  if(value!==display)await on(value/scale)
  setDraft()
 }
 return <div className="slider-row"><span>{label}</span><input type="range" aria-label={label+'滑杆'} min={min} max={max} step={step} value={clamp(value,min,max)}
  onChange={e=>{const v=+e.target.value;V(v);drag.current=v;preview?.(v/scale)}} onPointerUp={done} onPointerCancel={done} onKeyUp={done} onBlur={done}/>
  <NumberBox value={value} min={min} max={max} step={step} unit={unit} label={label} onChange={x=>on(x/scale)}/>
 </div>
}
function Line({title,children}:{title:string,children:ReactNode}){return <div className="prop"><span>{title}</span><div>{children}</div></div>}
const reset=(title:string,fn:()=>void)=><Icon title={'重置'+title} icon={RotateCcw} size={13} className="tiny" onClick={fn}/>
function TimelineDetails(){
 const p=useProject(),s=active(p),snap=use('snap')!,ids=use('assets'),meta=use('info')
 const a=ids.length===1&&mediaBy(p,ids[0])
 return <div className="scroll properties">
  <Fold title="时间线" extra={<Icon title="设置时间线" icon={Settings2} size={15} onClick={()=>popup('sequence')}/>}>
   <div className="facts">{[['名称',s.name],['分辨率',s.w+' × '+s.h],['帧率',fpsText(s.fps)+' fps'],['总时长',tc(lengthOf(s),s.fps)],['版本',version(p.revision)]].map(([k,v])=><div key={k}><span>{k}</span><span>{v}</span></div>)}</div>
   <Slide label="总音量" v={s.masterDb} min={-60} max={18} step={.5} unit="dB" on={masterDb=>edit('调整总音量',{op:'sequence',patch:{masterDb}})}/>
   <div className="row"><Button className="grow" onClick={()=>popup('newseq')}>新建时间线</Button><Button className="grow" onClick={()=>edit('复制时间线',{op:'duplicateSequence'})}>复制时间线</Button></div>
  </Fold>
  {a&&<Fold title="当前素材">
   <div className="facts"><div><span>名称</span><span>{a.name}</span></div><div><span>大小</span><span>{sizeLabel(a.size)}</span></div><div><span>格式</span><span>{a.codec} {a.acodec}</span></div><div><span>预览</span><span>{meta[a.hash]?.busy|| (meta[a.hash]?.proxy?'代理就绪':'直接读取')}</span></div></div>
   <Button className="sub" onClick={()=>popup('asset',{id:a.id})}>标签与素材信息</Button>
  </Fold>}
  <Fold title="工程文件" open={false}><span className="path-note">{snap.file}</span><Button onClick={()=>run('reveal',{file:snap.file})}>打开所在目录</Button></Fold>
 </div>
}
function Multi({ids}:{ids:string[]}){
 const s=getS()
 const entries=React.useMemo(()=>selectedClips(s,ids),[s,ids])
 const anyGroup=entries.some(({c})=>c.group)
 const acrossLanes=new Set(entries.map(({track})=>track.id)).size===entries.length
 const pinned=entries.some(({c,track})=>track.locked||c.locked)
 const sounds=entries.filter(({c,track})=>!c.locked&&!track.locked&&c.asset&&mediaBy(getP(),c.asset)?.audio&&!c.freeze)
 const audioIds=sounds.map(({c})=>c.id)
 function align(side:number){
  const v=side?Math.max(...entries.map(x=>end(x.c))):Math.min(...entries.map(x=>x.c.start))
  const desired=entries.map(({c})=>({op:'move',id:c.id,start:side?v-c.len:v}))
  if(new Set(entries.map(x=>x.track.id)).size<entries.length){toast('对齐会让同轨片段重叠，请在不同轨道各选一个片段');return}
  return edit('对齐所选片段',desired)
 }
 return <div className="scroll properties"><Fold title={'已选择 '+ids.length+' 个片段'}>
 <Button className="sub" disabled={entries.every(({c,track})=>c.locked||track.locked)} onClick={()=>popup('recut')}>AI 重剪所选片段</Button>
 <div className="row"><Button className="grow" disabled={pinned} onClick={()=>groupClips(!!anyGroup)}>{anyGroup?'解除组合':'组合'}</Button>
   {entries.some(({c,track})=>!c.locked&&!track.locked)&&<Button className="grow" onClick={()=>edit('锁定所选',{op:'lock',ids:entries.filter(({track})=>!track.locked).map(({c})=>c.id),value:true})}>锁定</Button>}
   {entries.some(({c,track})=>c.locked&&!track.locked)&&<Button className="grow" onClick={()=>edit('解锁所选',{op:'lock',ids:entries.filter(({track})=>!track.locked).map(({c})=>c.id),value:false})}>解锁</Button>}
 </div>
 {acrossLanes&&!pinned&&<div className="row"><Button className="grow" onClick={()=>align(0)}>片头对齐</Button><Button className="grow" onClick={()=>align(1)}>片尾对齐</Button></div>}
 {!!sounds.length&&<div className="row">
  {sounds.some(({c})=>!c.muted)&&<Button className="grow" onClick={()=>edit('批量静音',{op:'set',ids:audioIds,patch:{muted:true}})}>静音</Button>}
  {sounds.some(({c})=>c.muted)&&<Button className="grow" onClick={()=>edit('恢复声音',{op:'set',ids:audioIds,patch:{muted:false}})}>恢复声音</Button>}
 </div>}
 {entries.some(({c})=>c.type!=='audio')&&<Button onClick={()=>popup('control')}>控制层</Button>}
 {entries.some(({c})=>c.type==='video')&&<Button onClick={()=>popup('rig')}>分层运镜</Button>}
 </Fold>
 <Fold title="片段列表" open={false}>{entries.slice(0,160).map(({c})=><button className="btn ghost" key={c.id} onClick={()=>pointTo(c)}><span className="ellipsis">{clipName(c)}</span></button>)}</Fold></div>
}
function KeyControls({c}:{c:Clip}){
 const f=React.useSyncExternalStore(clock.on,()=>c.keys.length?clock.frame:0),key=c.keys.some(k=>c.start+k.f===f),prev=c.keys.filter(k=>k.f+c.start<f).at(-1),next=c.keys.find(k=>k.f+c.start>f)
 return <div className="key-tools">
 <Icon icon={ChevronLeft} size={13} className="tiny" title="上个关键帧" disabled={!prev} onClick={()=>prev&&gotoFrame(c.start+prev.f)}/>
 <Icon icon={Diamond} size={14} className={'tiny'+(key?' filled':'')} title={key?'删除关键帧':'添加关键帧'} active={key} onClick={()=>edit('关键帧',{op:'key',id:c.id,frame:f,remove:key})}/>
 <Icon icon={ChevronRight} size={13} className="tiny" title="下个关键帧" disabled={!next} onClick={()=>next&&gotoFrame(c.start+next.f)}/>
 </div>
}
function Animated({c,audio=false}:{c:Clip,audio?:boolean}){
 const pos=React.useSyncExternalStore(clock.on,()=>c.keys.length?clamp(clock.frame-c.start,0,c.len-1):0)
 const k=atKey(c,pos)
 const slider=(prop:typeof import('../core/model').keyProps[number],label:string,min:number,max:number,step:number,scale:number,unit:string)=><Slide label={label} v={k[prop]} min={min} max={max} step={step} scale={scale} unit={unit} preview={v=>setDraft(previewPatch(c,{[prop]:v}))} on={v=>keyPatch(c,{[prop]:v},'调整'+label)}/>
 return <>{audio?slider('db','音量',-60,18,.5,1,'dB'):<>
 {slider('scale','缩放',2,1200,1,100,'%')}
 <Line title="位置"><NumberBox label="水平位置" value={k.x*100} min={-300} max={400} unit="X %" onChange={x=>keyPatch(c,{x:x/100},'调整水平位置')}/><NumberBox label="垂直位置" value={k.y*100} min={-300} max={400} unit="Y %" onChange={y=>keyPatch(c,{y:y/100},'调整垂直位置')}/></Line>
 {slider('rotation','旋转',-360,360,1,1,'°')}
 {slider('opacity','不透明度',0,100,1,100,'%')}
 {c.type==='video'&&<Line title="翻转"><Icon title="水平翻转" active={c.flipX} icon={FlipHorizontal2} onClick={()=>edit('水平翻转',{op:'set',id:c.id,patch:{flipX:!c.flipX}})}/><Icon title="垂直翻转" active={c.flipY} icon={FlipVertical2} onClick={()=>edit('垂直翻转',{op:'set',id:c.id,patch:{flipY:!c.flipY}})}/><Icon icon={RotateCw} title="顺时针 90°" onClick={()=>keyPatch(c,{rotation:(k.rotation+90)%360},'顺时针旋转')}/><span className="grow"/><button className="link" onClick={()=>keyPatch(c,{x:.5,y:.5},'居中画面')}>居中</button></Line>}
 </>}</>
}
function TimelineKeyTip({c}:{c:Clip}){
 if(!c.keys.length)return null
 return <div className="key-info"><span>已有 {c.keys.length} 个关键帧 · 自动补间</span><button className="link" onClick={()=>{
    const {f,ease,arcs,anchors,...props}=atKey(c,clock.frame-c.start);void edit('清除关键帧',{op:'set',id:c.id,patch:{...props,keys:[]}})
 }}>保留当前值并清除</button></div>
}
function SplitSound({c,t,s,a}:{c:Clip,t:Track,s:Sequence,a:Asset}){
 const [v,V]=useState(.3)
 const lead=Math.min(c.start,Math.floor(c.offset*s.fps/c.speed+1e-6)),tail=Math.max(0,Math.floor((a.duration-c.offset)*s.fps/c.speed+1e-6)-c.len)
 const frames=Math.max(1,Math.round(v*s.fps)),disabled=t.muted||c.muted||c.locked||t.locked
 const cut=(style:'J'|'L')=>edit(style+' 剪辑 · '+frames+' 帧',{op:'audioCut',id:c.id,style,frames},true)
 return <>
   <Button onClick={()=>edit('分离音频',{op:'extract',id:c.id},true)} icon={AudioLines}>分离音频</Button>
   <Line title="声画交叠"><NumberBox unit="秒" label="声画交叠时长" value={v} min={.01} max={120} step={.05} digits={3} onChange={V}/></Line>
   <div className="row"><Button className="smol grow" disabled={disabled||frames>lead} title="声音先入，保持原片同步" onClick={()=>cut('J')}>J 剪 · 先入</Button>
   <Button className="smol grow" disabled={disabled||frames>tail} title="画面切走后保留声音" onClick={()=>cut('L')}>L 剪 · 后出</Button></div>
   <small>{disabled?'需启用原声并解锁。':'前余量 '+lead+' 帧，后余量 '+tail+' 帧。新音轨保留声画同步。'}</small>
 </>
}
function ShutterControls({c}:{c:Clip}){
 const z=c.shutter||shutter0,enabled=!!c.shutter&&!z.off
 const update=(patch:Partial<Shutter>)=>edit('调整运动模糊',{op:'set',id:c.id,patch:{shutter:{...z,...patch}}})
 return <div className="shutter-fields">
   <Switch checked={enabled} onChange={on=>update({off:!on})}>运动模糊</Switch>
   {enabled&&<>
    <Slide v={z.angle} label="快门角度" min={1} max={360} unit="°" on={angle=>update({angle:Math.round(angle)})} preview={angle=>setDraft({...c,shutter:{...z,angle}})}/>
    <div className="row">
      <Select label="快门采样" value={String(z.samples)} items={[['3','3 次 · 快速'],['5','5 次 · 标准'],['9','9 次 · 平滑'],['15','15 次 · 精细']]} onChange={v=>update({samples:+v as Shutter['samples']})}/>
      <Select label="曝光时段" value={String(z.bias)} items={[[ '-1','拖尾'],['0','居中'],['1','前置']]} onChange={v=>update({bias:+v as Shutter['bias']})}/>
    </div>
    <small>{motionOn(c)?'播放时用 3 次采样。暂停或导出时按设定采样，只模糊图层运动。':'添加位置、旋转、缩放关键帧或分层运镜后生效。'}</small>
   </>}
 </div>
}
function Single({c,t,s,a}:{c:Clip,t:Track,s:Sequence,a?:Asset}){
 const workspace=use('workspace'),desired=use('inspectTab')
 const T=(inspectTab:string)=>set({inspectTab})
 const text=c.type==='text',video=c.type==='video',audio=c.type==='audio',sound=a?.audio&&!c.freeze
 const patch=(x:Partial<Clip>,label='修改片段属性')=>edit(label,{op:'set',id:c.id,patch:x})
 const style=(x:Partial<Style>)=>patch({style:{...c.style!,...x}},'修改文字样式')
 const {mask:m,crop,style:st}=c
 const card=c.kinetic?.plate&&!c.caption&&text?titleCards.find(t=>t.id===c.kinetic?.plate):undefined
 const lines=c.text?.split('\n')||[]
 const copyFont=()=>{
   if(!st||t.locked||c.locked)return
   const targets=t.clips.filter(x=>x.type==='text'&&!!x.style&&!x.locked&&!!x.caption===!!c.caption&&!!x.kinetic?.plate===!!c.kinetic?.plate&&x.style.font!==st.font)
   if(!targets.length){toast('同轨同类文字已经使用此字体，已跳过锁定片段');return}
   return edit('同步同轨字体',targets.map(x=>({op:'set',id:x.id,patch:{style:{...x.style!,font:st.font}}})))
 }
 const changeCard=(n:0|1,v:string)=>{
   const title=(n===0?v:lines[0]||'').trim(),detail=(n===1?v:lines[1]||'').trim()
   if(!title){toast('主标题不能为空',true);return}
   return patch({text:title+(detail?'\n'+detail:''),name:card?.family+' · '+title},'修改'+card?.family)
 }
 const slider=(key:'brightness'|'contrast'|'saturation'|'hue'|'blur',label:string,min:number,max:number,step=1,scale=100,unit='%')=><Slide label={label} v={c[key]} min={min} max={max} step={step} scale={scale} unit={unit} on={v=>patch({[key]:v},'调整'+label)} preview={v=>setDraft({...c,[key]:v})}/>
 const mask=(key:'x'|'y'|'w'|'h',label:string)=><Slide label={label} v={m[key]} min={key==='w'||key==='h'?1:0} max={key==='w'||key==='h'?200:100} unit="%" scale={100} on={v=>patch({mask:{...m,[key]:v}},'调整蒙版')} preview={v=>setDraft({...c,mask:{...m,[key]:v}})}/>
 const cropBox=(key:keyof Crop,label:string)=><NumberBox label={'裁剪'+label} min={0} max={98} value={crop[key]*100} unit={label+' %'} onChange={v=>patch({crop:{...crop,[key]:v/100}},'裁剪画面')}/>
 const def=makeClip(a,0,s.fps,{caption:c.caption})
 const tabs:[string,string][]=[[ 'main',text?'文字':video?'画面':'音频']]
 if(video&&workspace!=='fx')tabs.push(['color','调色'])
 if(video&&(workspace==='fx'||workspace==='edit'&&(c.adjustment||c.optics?.length)))tabs.push(['effects','效果'])
 if(sound&&video)tabs.push(['sound','音频'])
 tabs.push(['animation','动画'],['time','时间'])
 const tab=tabs.some(x=>x[0]===desired)?desired:'main'
 const duration=(to:number)=>edit('修剪时长',{op:'trim',id:c.id,end:c.start+Math.max(1,Math.round(to*s.fps))})
 const max=a&&a.kind!=='image'&&!c.freeze?(a.duration-c.offset)/c.speed:86400
 const effs:[string,string][]=[...Object.entries(patterns),['fade','淡化'],['slide','滑动'],['wipe','擦除'],['zoom','缩放淡化'],['circle','圆形展开'],['diagonal','斜向擦除'],['open','中间展开'],['none','无']]
 const effect=(out:boolean)=>{
  const field=out?'fadeOut':'fadeIn',fx=out?'outFx':'inFx'
  return <Line title={out?'出场':'入场'}>{!audio&&<Select value={c[fx]} label={out?'出场类型':'入场类型'} items={text?effs.filter(x=>!isPattern(x[0])&&!['circle','diagonal','open'].includes(x[0])):effs} onChange={v=>patch({[fx]:v,[field]:v!=='none'&&c[field]===0?Math.min(Math.round(s.fps*.45),c.len):c[field]},'调整转场')}/>}<NumberBox value={c[field]/s.fps} step={.1} min={0} max={c.len/s.fps} label={out?'淡出时长':'淡入时长'} unit="秒" onChange={v=>patch({[field]:Math.min(c.len,Math.round(v*s.fps))},'调整淡入淡出')}/></Line>
 }
 return <div className="properties scroll">
  <div className="prop-head"><span className="ellipsis" title={clipName(c)}>{clipName(c)||c.name}</span><button className="jump tc" title="定位到片头" onClick={()=>pointTo(c)}>{tc(c.start,s.fps)}</button>
   <Icon icon={c.locked||t.locked?Lock:LockOpen} title={t.locked?'轨道已锁定':c.locked?'解锁片段':'锁定片段'} size={14} active={c.locked||t.locked} disabled={t.locked} onClick={()=>edit('锁定片段',{op:'lock',id:c.id,value:!c.locked})}/>
  </div>
  {c.locked||t.locked?<Empty icon={Lock} title={t.locked?'轨道已锁定':'片段已锁定'}>解锁后即可修改属性。</Empty>:<>
  {c.adjustment&&<p className="hint" style={{padding:'5px 12px'}}>调整层只处理这段时间内下方的合成画面。可添加蒙版、调色或效果。</p>}
  {a?.figure&&<div className="row" style={{padding:'8px 11px 0'}}><Button className="grow" size={14} icon={Square} onClick={()=>popup('figure',{id:c.id})}>编辑图形</Button></div>}
  {a?.compound&&<CompoundDetails a={a} c={c}/>}
  <div className="prop-tabs"><Tabs small items={tabs} value={tab} onChange={T}/></div>
  {a?.world&&video&&<Button className="sub" disabled={t.locked||c.locked} onClick={()=>popup('world',{id:c.id})}>编辑三维合成</Button>}
  {a?.art&&video&&<Button className="sub" disabled={t.locked||c.locked} onClick={()=>popup('art',{id:c.id})}>编辑动态图形</Button>}
  {tab==='effects'&&video&&<EffectControls c={c} t={t}/>}
  {tab==='animation'&&<>{video&&<ShutterControls c={c}/>}<MotionCurve c={c} s={s}/></>}
  {tab==='main'&&text&&st&&<Fold title={card?card.family+' · '+card.name:c.caption?'字幕内容':'标题内容'} extra={reset('样式',()=>patch({style:defaultStyle(c.caption)}))}>
   {card&&lines.length<=2?<div className="plate-line">
    <Text value={lines[0]||''} label={card.family==='名字卡'?'编辑姓名':'编辑主标题'} placeholder={card.family==='名字卡'?'姓名':'主标题'} limit={60} onCommit={v=>changeCard(0,v)}/>
    <Text value={lines[1]||''} label={card.family==='名字卡'?'编辑身份':'编辑副标题'} placeholder={card.family==='名字卡'?'身份（可空）':'副标题（可空）'} limit={90} onCommit={v=>changeCard(1,v)}/>
   </div>:<Text multi rows={3} value={c.text||''} label="编辑文字" limit={6000} onCommit={v=>patch({text:v},'修改文字')}/>}
   {card&&<Line title="显示时长"><NumberBox label="字卡时长" unit="秒" min={1/s.fps} max={60} step={.1} value={c.len/s.fps} onChange={duration}/></Line>}
   <div className="row font-format">
    <FontPicker c={c} apply={font=>style({font})}/>
    <Icon title="加粗" icon={Bold} active={st.bold} onClick={()=>style({bold:!st.bold})}/>
    {(['left','center','right'] as const).map((v,i)=><Icon key={v} title={['左对齐','居中对齐','右对齐'][i]} icon={[AlignLeft,AlignCenter,AlignRight][i]} active={st.align===v} onClick={()=>style({align:v})}/>)}
   </div>
   <div className="text-shortcuts"><Button icon={Type} className="smol" disabled={c.locked||t.locked} onClick={()=>popup('typography',{id:c.id})} title="精修文字与逐词点亮" aria-label="精修文字与逐词点亮">精修文字</Button>
   <Button icon={Layers} className="smol" disabled={c.locked||t.locked} onClick={()=>popup('letters',{id:c.id})}>{c.kinetic?'逐字动效 · '+(c.kinetic.off?'停用':c.kinetic.stack.length+' 层'):'逐字动效'}</Button></div>
   {!card&&<Line title="逐字出现"><NumberBox label="逐字出现时长" min={0} max={c.len/s.fps} step={.1} unit="秒" value={(c.reveal||0)/s.fps} onChange={v=>patch({reveal:Math.round(v*s.fps)},'逐字出现')}/><small>0 为关闭</small></Line>}
   <Slide label="字号" v={st.size} scale={Math.min(s.w,s.h)} min={Math.ceil(.009*Math.min(s.w,s.h))} max={Math.floor(.6*Math.min(s.w,s.h))} unit="px" on={size=>style({size})} preview={size=>setDraft({...c,style:{...st,size}})}/>
   <Line title="颜色"><input type="color" aria-label="文字颜色" value={st.fill} onChange={e=>style({fill:e.target.value})}/><span>描边</span><input type="color" aria-label="描边颜色" value={st.outline} onChange={e=>style({outline:e.target.value})}/><span>底色</span><input type="color" aria-label="文字底色" value={st.bg} onChange={e=>style({bg:e.target.value})}/></Line>
   <details className="text-details"><summary>描边、底色与轨道样式</summary><div>
   <Slide label="描边粗细" v={st.stroke} min={0} max={50} scale={100} unit="%" on={stroke=>style({stroke})} preview={stroke=>setDraft({...c,style:{...st,stroke}})}/>
   <Slide label="底色浓度" v={st.box} min={0} max={100} scale={100} unit="%" on={box=>style({box})} preview={box=>setDraft({...c,style:{...st,box}})}/>
   <div className="between"><Switch checked={c.caption} onChange={caption=>patch({caption})}>作为字幕</Switch>
    <button className="link" onClick={()=>edit('同步同轨文字样式',{op:'set',ids:t.clips.filter(x=>!x.locked).map(x=>x.id),patch:{style:st,x:c.x,y:c.y}})}>样式应用到本轨</button></div>
   <button className="smol" disabled={c.locked||t.locked} onClick={copyFont} title="只换同轨同类文字的字体，保留位置、字号、颜色和动效，跳过锁定片段">仅将字体应用到本轨{c.caption?'字幕':card?'字卡':'标题'}</button>
   </div></details>
  </Fold>}
  {tab==='main'&&!audio&&<>
   <Fold title="变换" open={!text} extra={<><KeyControls c={c}/>{reset('变换',()=>patch({x:def.x,y:def.y,scale:1,rotation:0,opacity:1,flipX:false,flipY:false,fit:'contain'}))}</>}>
    {video&&<Tabs small items={[[ 'contain','适应'],['cover','铺满'],['stretch','拉伸']]} value={c.fit} onChange={fit=>patch({fit})}/>}
    {a&&video&&canReframe(c)&&frameBox(s,c,a).window<.99&&<div className="row tight">{[['auto','智能跟随构图'],['fixed','固定取景']].map(([mode,label])=><Button className="smol grow" key={mode} disabled={t.locked} onClick={async()=>{const id=await run('reframe',{project:getP().id,revision:getP().revision,clip:c.id,mode});if(id)toast('正在分析画面，完成后自动应用，可撤销')}}>{label}</Button>)}</div>}
    <Animated c={c}/><TimelineKeyTip c={c}/>
    {video&&a?.kind==='video'&&!c.freeze&&c.len>=2&&<div className="row tight"><Button className="smol grow" disabled={t.locked||c.locked} onClick={()=>popup('scenes',{id:c.id})}>镜头检测</Button>{c.len>=3&&<Button className="smol grow" disabled={t.locked||c.locked} onClick={()=>{set({source:undefined});popup('steady',{id:c.id})}}>画面防抖{c.steady?(c.steady.off?' · 已停用':' · '+Math.round(c.steady.amount*100)+'%'):''}</Button>}</div>}
    {!c.adjustment&&<Button className="smol" icon={Link2} onClick={()=>popup('control',{id:c.id})}>控制层{c.bindings?.length?' · '+c.bindings.length+' 层':''}</Button>}
   </Fold>
   {video&&<Fold title="裁剪与蒙版" open={false} extra={reset('裁剪和蒙版',()=>patch({crop:def.crop,mask:def.mask}))}>
     <Line title="左右裁剪">{cropBox('l','左')}{cropBox('r','右')}</Line>
     <Line title="上下裁剪">{cropBox('t','上')}{cropBox('b','下')}</Line>
     <Line title="蒙版"><Select label="蒙版" value={m.shape} items={[[ 'none','无'],['rect','矩形'],['ellipse','椭圆'],['poly','多边形']]} onChange={shape=>shape==='poly'?popup('poly',{id:c.id}):patch({mask:{...m,shape:shape as Mask['shape']}})}/><Switch checked={m.inverse} onChange={inverse=>patch({mask:{...m,inverse}})}>反选</Switch></Line>
     <div className="row"><Button className="smol grow" onClick={()=>popup('poly',{id:c.id})}>绘制蒙版</Button>{a?.kind==='video'&&!c.freeze&&<Button className="smol grow" onClick={()=>popup('tracking',{id:c.id})}>运动跟踪</Button>}</div>
     <Button className="smol" onClick={()=>popup('roto',{id:c.id})}>分层蒙版{c.roto?.length?' · '+c.roto.length+' 层':''}</Button>
     {!c.adjustment&&<Button className="smol" onClick={()=>popup('rig',{id:c.id})}>{c.rig?'分层运镜 · '+c.rig.path.poses.length+' 个机位':'分层运镜'}</Button>}
     <Button className="smol" onClick={()=>popup('pin',{id:c.id})}>{c.pins?'四角透视 · '+c.pins.length+' 帧':'四角透视'}</Button>
     {!!m.path?.length&&<div className="between"><small>蒙版路径 · {m.path.length} 个位置</small><button className="link" onClick={()=>patch({mask:{...m,path:undefined}},'清除蒙版路径')}>清除跟随</button></div>}
     {m.shape!=='none'&&<>{mask('x','中心 X')}{mask('y','中心 Y')}{mask('w','宽度')}{mask('h','高度')}<Slide label="羽化" v={m.feather||0} min={0} max={100} scale={100} unit="%" on={feather=>patch({mask:{...m,feather}},'调整羽化')} preview={feather=>setDraft({...c,mask:{...m,feather}})}/></>}
   </Fold>}
  </>}
  {tab==='color'&&<Fold title="色彩校正" extra={reset('调色',()=>patch({brightness:1,contrast:1,saturation:1,hue:0,blur:0}))}>
   {slider('brightness','亮度',0,300)}{slider('contrast','对比度',0,300)}{slider('saturation','饱和度',0,400)}{slider('hue','色相',-180,180,1,1,'°')}{slider('blur','模糊',0,50,.5,1,'')}
   <div className="row wrap"><Button className="smol" onClick={()=>patch({brightness:1.03,saturation:1.2,contrast:1.08,hue:0},'鲜明色彩')}>鲜明</Button><Button className="smol" onClick={()=>patch({brightness:1.02,saturation:.76,contrast:.9,hue:-3},'低饱和')}>低饱和</Button><Button className="smol" onClick={()=>patch({saturation:0,contrast:1.13},'黑白')}>黑白</Button></div>
   <small>预览用于调节。可在同帧对比中查看成片处理效果。</small>
  </Fold>}
  {(tab==='sound'||audio&&tab==='main')&&<Fold title="音频" extra={<KeyControls c={c}/>}>
    <Animated c={c} audio/><TimelineKeyTip c={c}/>
    {!c.freeze&&a?.audio&&<Button icon={AudioLines} onClick={()=>popup('isolation',{id:c.id})}>人声与分轨</Button>}
    {!c.freeze&&a?.audio&&<Button icon={AudioLines} onClick={()=>popup('spectral',{id:c.id})}>频谱修音</Button>}
    {!c.freeze&&<Button icon={AudioLines} onClick={()=>popup('channels',{id:c.id})}>音轨与声道{(a?.streams?.length||0)>1?' · '+a?.streams?.length+' 路':''}</Button>}
    {!c.freeze&&<Button icon={AudioLines} onClick={()=>popup('rhythm',{id:c.id})}>声音卡点</Button>}
    <Switch checked={c.muted} onChange={muted=>patch({muted})}>片段静音</Switch>
    <Switch checked={c.denoise} onChange={denoise=>patch({denoise})}>降噪</Switch>
    <Switch checked={c.voice} onChange={voice=>patch({voice})}>人声增强</Switch>
    <Line title="声音渐入"><NumberBox label="音频淡入" value={(c.audioIn??c.fadeIn)/s.fps} step={.05} digits={3} min={0} max={c.len/s.fps} unit="秒" onChange={v=>patch({audioIn:Math.min(c.len,Math.round(v*s.fps))},'声音渐入')}/></Line>
    <Line title="声音渐出"><NumberBox label="音频淡出" value={(c.audioOut??c.fadeOut)/s.fps} step={.05} digits={3} min={0} max={c.len/s.fps} unit="秒" onChange={v=>patch({audioOut:Math.min(c.len,Math.round(v*s.fps))},'声音渐出')}/></Line>
    <div className="between"><button className="link" onClick={()=>{set({workspace:'mix',channel:t.id,console:true})}}>在混音台调整</button>
    {(c.audioIn!=null||c.audioOut!=null)&&<button className="link" onClick={()=>patch({audioIn:undefined,audioOut:undefined},'关联声音淡化')}>跟随画面淡化</button>}</div>
    <small>实时监听使用低延迟处理。降噪与压缩的最终声音请在导出后复听。</small>
    {video&&a&&<SplitSound c={c} t={t} s={s} a={a}/>} 
  </Fold>}
  {tab==='time'&&<Fold title="时间与速度">
   <Line title="位置"><NumberBox label="开始时间" value={c.start/s.fps} digits={3} step={1/s.fps} unit="秒" min={0} onChange={v=>edit('片段位置',{op:'move',id:c.id,start:Math.round(v*s.fps)})}/></Line>
   <Line title="片段时长"><NumberBox label="片段时长" value={c.len/s.fps} digits={3} min={1/s.fps} max={max} step={1/s.fps} unit="秒" onChange={duration}/></Line>
   {a&&a.kind!=='image'&&!c.freeze&&<>
    <Button disabled={t.locked||c.locked} onClick={()=>popup('precision',{id:c.id})}>精剪 · 原片首尾对照</Button>
    <Line title="原片入点"><NumberBox label="原片入点" value={c.offset} min={0} max={Math.max(0,a.duration-c.len/s.fps*c.speed)} digits={3} step={1/(a.fps||s.fps)} unit="秒" onChange={offset=>edit('滑动源片段',{op:'slip',id:c.id,offset})}/></Line>
    <Slide label="变速" min={.1} max={8} step={.05} unit="×" v={c.speed} on={value=>edit('变速',{op:'speed',id:c.id,value,ripple:true})}/>
    <div className="row tight wrap">{[.5,1,1.25,1.5,2,4].map(value=><Button className={value===c.speed?'smol sub':'smol'} key={value} onClick={()=>edit('变速',{op:'speed',id:c.id,value,ripple:true})}>{value}×</Button>)}</div>
    <small>匀速保持音高，并移动本轨后方未锁定片段。</small>
    <Button icon={Gauge} disabled={t.locked||c.locked} onClick={()=>popup('retime',{id:c.id})}>{a.warp?'调整曲线与倒放':'曲线变速与倒放'}</Button></>}
   <Line title="片段名称"><Text value={c.name} label="片段名称" onCommit={name=>patch({name})}/></Line>
   <Line title="标签色"><input type="color" aria-label="片段标签色" value={c.color||'#27506a'} onChange={e=>patch({color:e.target.value})}/><button className="link" onClick={()=>patch({color:undefined})}>清除</button></Line>
  </Fold>}
  {!audio&&(tab==='main'||tab==='time')&&<Fold title={audio?'淡入淡出':'入场与出场'} open={tab==='time'} extra={reset('过渡',()=>patch({inFx:'fade',outFx:'fade',fadeIn:0,fadeOut:0}))}>
   {effect(false)}{effect(true)}
   {!audio&&sound&&<small>在音频标签中可以独立设置声音淡入淡出。</small>}
  </Fold>}
  {video&&tab==='main'&&<Fold title="可见性与声音" open={false}><Switch checked={!c.hidden} onChange={v=>patch({hidden:!v})}>显示画面</Switch>{sound&&<Switch checked={!c.muted} onChange={v=>patch({muted:!v})}>启用原声</Switch>}</Fold>}
  </>}
 </div>
}
export function Inspector(){
 const p=useProject(),s=active(p),ids=use('focus')
 const row=findClip(s,ids[0]),workspace=use('workspace')
 if(workspace==='color'&&row?.c.type==='video'&&ids.length===1&&!row.c.locked&&!row.track.locked)return <GradeControls key={row.c.id} c={row.c} t={row.track}/>
 if(ids.length>1)return <Multi ids={ids}/>
 if(!row)return <TimelineDetails/>
 return <Single key={row.c.id} s={s} c={row.c} t={row.track} a={mediaBy(p,row.c.asset)}/>
}
