
import {Scan,Link2,Camera,type LucideIcon} from 'lucide-react'
import {selectedClips} from '../core/timeline-index'
import React,{useState} from 'react'
import {useEffectTiles,useTilePreview} from './effect-tiles'
import {type Clip,active,mediaBy,clamp,makeClip,defaultStyle,tc,end,type Track,type Project,type Sequence,type Key,type Style} from '../core/model'
import {type Effect,type EffectKind,fxNames,type Blend,blendNames,greenKey,type Keyer} from '../core/looks'
import {animate,handles,moves,transitionNames,type Move,type Transition} from '../core/motion'
import {BetweenHorizontalStart,Grid3X3,BoxSelect,ChartSpline,ChevronDown,ChevronUp,Copy,Diamond,Droplet,Eye,EyeOff,Film,GripVertical,Image,Layers,Minus,Orbit,ScanFace,PenTool,Plus,RotateCcw,Scissors,Trash2,Wand2} from 'lucide-react'
import {use,getP,edit,useSeq,useProject,run,popup,toast,focus,gotoFrame,pointTo,state,set,setDraft,confirmIt,url} from './store'
import {clock} from './clock'
import {Icon,Button,Empty,Select,NumberBox,Switch,Tabs} from './common'
import {Fold,Slide} from './inspector'
import {rebase} from '../core/envelope'
import {addAdjustment} from './store'
import {MatteControl} from './track-matte'
import {OpticLibrary} from './optic-library'
import {OpticRack} from './optics'
import {ImpactTools} from './impact'
import {EffectEnvelope} from './envelope'
import {shade} from './shader'
import './effects.css'
const levels:Record<EffectKind,number>={mosaic:.4,sharpen:.38,fringe:.19,grain:.42,vignette:.45,lens:.26,scan:.55,emboss:.55,mirror:1,poster:.83,glow:.32,negative:1,frost:.32,cover:1}
function CompositingTools({c,t}:{c:Clip;t:Track}){
 const a=mediaBy(getP(),c.asset),locked=c.locked||t.locked
 const source=c.type==='video'&&!c.adjustment
 function tool(target:'poly'|'tracking'|'deform'|'subject'|'portrait'|'roto'|'control'|'rig'|'pin',name:string,icon:LucideIcon,details='',disabled=false){
    const label=details==='调整'?'调整'+name:details?name+' · '+details:name
    return <Button icon={icon} size={15} className="smol fx-tool" title={label} aria-label={label} disabled={locked||disabled} data-set={details?'yes':undefined} onClick={()=>popup(target,{id:c.id})}>
     <span>{name}</span>{details&&<i aria-hidden="true"/>}
    </Button>
 }
 return <div role="group" aria-label="合成工具" className={'fx-tool-grid'+(source?'':' fx-adjustment')}>
   {tool('poly','绘制蒙版',PenTool,c.mask.shape==='poly'?'已设置':'')}
   {tool('roto','分层蒙版',Layers,c.roto?.length?c.roto.length+' 层':'')}
   {source&&tool('tracking','运动跟踪',Orbit,c.mask.path?.length?'已跟踪':'',!!c.freeze||a?.kind!=='video'||c.len<2)}
   {source&&tool('subject','物体抠像',BoxSelect,a?.portrait?.subject?'调整':'')}
   {source&&tool('portrait','人像抠像',ScanFace,a?.portrait&&!a.portrait.subject?'调整':'')}
   {source&&tool('deform','网格变形',Grid3X3,!c.freeze&&a?.deform?'调整':'')}
   {tool('pin','四角透视',Scan,c.pins?.length?c.pins.length+' 帧':'')}
   {source&&tool('rig','分层运镜',Camera,c.rig?c.rig.path.poses.length+' 个机位':'')}
   {source&&tool('control','控制层',Link2,c.bindings?.length?c.bindings.length+' 层':'')}
 </div>
}
export function EffectControls({c,t}:{c:Clip;t:Track}){
 const fx=c.effects||[],key=c.keyer||{...greenKey,enabled:false}
 const patch=(data:Partial<Clip>,name='修改效果')=>edit(name,{op:'set',id:c.id,patch:data})
 const keying=(attr:Partial<Keyer>)=>patch({keyer:{...key,...attr}},'调整色度键')
 const update=(effects:Effect[])=>patch({effects})
 const adjust=(i:number,p:Partial<Effect>)=>fx.map((x,j)=>i===j?{...x,...p}:x)
 const swap=(i:number,j:number)=>{
   if(j<0||j>=fx.length)return
   const items=fx.slice();items.splice(j,0,...items.splice(i,1));void update(items)
 }
 return <>
 <ImpactTools c={c}/>
 <OpticRack key={c.id} c={c} t={t}/>
 <CompositingTools c={c} t={t}/>
 <Fold title="图层混合">
   <MatteControl t={t}/>
   <div className="prop"><span>混合模式</span><div><Select value={c.blend||'normal'} items={Object.entries(blendNames)} label="混合模式" onChange={v=>patch({blend:v as Blend},'调整混合模式')}/></div></div>
   <Slide label="模糊" v={c.blur} min={0} max={50} step={.5} on={blur=>patch({blur})} preview={blur=>setDraft({...c,blur})}/>
 </Fold>
 <Fold title={'效果列表 · '+fx.length} extra={!!fx.length&&<Icon size={14} title="移除所有效果" icon={RotateCcw} onClick={()=>update([])}/>}>
  {c.type==='video'&&!c.adjustment&&<Button className="smol" icon={BoxSelect} disabled={c.locked||t.locked||fx.length>=12} onClick={()=>popup('regions',{id:c.id})}>局部特效与人脸打码</Button>}
  {!fx.length?<small>从合成工具栏添加，按列表顺序处理。</small>:fx.map((e,i)=><div key={i+'-'+e.kind} className="effect-box">
    <div className="row tight"><Icon title={e.off?'启用效果':'绕过效果'} icon={e.off?EyeOff:Eye} active={!e.off} className="tiny" size={14} onClick={()=>update(adjust(i,{off:!e.off}))}/>
    <strong className="grow">{fxNames[e.kind]}</strong>
    <Icon icon={ChevronUp} title="向上移动效果" disabled={!i} size={14} className="tiny" onClick={()=>swap(i,i-1)}/>
    <Icon icon={ChevronDown} title="向下移动效果" disabled={i===fx.length-1} size={14} className="tiny" onClick={()=>swap(i,i+1)}/>
    <Icon icon={Trash2} title="删除效果" size={13} className="tiny" onClick={()=>update(fx.filter((_,j)=>i!==j))}/></div>
    {!e.off&&<Slide label="强度" min={0} max={100} v={e.amount} scale={100} unit="%" on={amount=>update(adjust(i,{amount}))} preview={amount=>setDraft({...c,effects:adjust(i,{amount})})}/>}
    {!e.off&&<EffectEnvelope c={c} i={i}/>}
    {c.type==='video'&&!c.adjustment&&<button className="link" disabled={c.locked||t.locked} onClick={()=>popup('regions',{id:c.id,i})}>{e.regions?'编辑作用区域 · '+e.regions.areas.length:'限定作用区域'}</button>}
  </div>)}
  {!!fx.length&&<button className="link" onClick={()=>edit('同步同轨特效',t.clips.filter(v=>!v.locked).map(v=>({op:'set',id:v.id,patch:{effects:fx.map(e=>rebase(e,(v.len-1)/Math.max(c.len-1,1),v.len))}})))}>同步到本轨未锁定片段</button>}
 </Fold>
 <Fold title="色度抠像" extra={<Switch title="启用色度抠像" checked={key.enabled} onChange={enabled=>keying({enabled})}/>}>
   {!c.adjustment&&<Button className="smol" icon={Droplet} onClick={()=>popup('keyer',{id:c.id})}>精细抠像 · 取色与去溢色</Button>}
  <div className="prop"><span>目标颜色</span><div className="row">
    <input type="color" aria-label="色度键颜色" value={key.color} onChange={e=>keying({color:e.target.value,enabled:true})}/>
    <button className="link" onClick={()=>keying({color:'#00ff00',enabled:true})}>绿幕</button>
    <button className="link" onClick={()=>keying({color:'#0000ff',enabled:true})}>蓝幕</button>
    <button className="link" onClick={()=>keying({color:'#000000',enabled:true})}>黑底</button>
  </div></div>
  {key.enabled&&<>
  <Slide label="相似度" min={1} max={100} scale={100} unit="%" v={key.similarity} preview={similarity=>setDraft({...c,keyer:{...key,similarity}})} on={similarity=>keying({similarity})}/>
  <Slide label="柔化" min={0} max={100} scale={100} unit="%" v={key.softness} preview={softness=>setDraft({...c,keyer:{...key,softness}})} on={softness=>keying({softness})}/>
  </>}
 </Fold>
 </>
}
const effectKinds=Object.keys(fxNames) as EffectKind[]
function Filters({c,p,targets}:{c?:Clip;p:Project;targets:Clip[]}){
 const info=use('info'),a=c&&mediaBy(p,c.asset),src=a&&info[a.hash]?.thumb?url(a,'thumb'):undefined
 const preview=useTilePreview(c?.id)
 const grid=useEffectTiles({key:p.id,source:src,fallback:g=>{
     const gradient=g.createLinearGradient(40,0,200,140);gradient.addColorStop(0,'#353859');gradient.addColorStop(1,'#448a8d')
     g.fillStyle=gradient;g.fillRect(0,0,240,140)
     g.fillStyle='#eb9b80';g.beginPath();g.arc(125,61,45,0,7);g.fill()
     g.fillStyle='#143641';g.beginPath();g.moveTo(0,100);g.lineTo(80,52);g.lineTo(155,123);g.lineTo(240,70);g.lineTo(240,140);g.lineTo(0,140);g.fill()
   },draw:(plate,i)=>{
     const type=effectKinds[i]
     const x=makeClip(a,0,30,{effects:[{kind:type,amount:type==='poster'?.94:Math.max(.46,levels[type])}]})
     return shade(plate,x,p,240,140,220,0)
   }
 })
 const add=(type:EffectKind)=>{
   if(!c||!targets.length){toast('请先选择时间线上的视频或图片');return}
   if(targets.some(x=>(x.effects?.length||0)>=12)){toast('每段最多同时使用 12 个效果',true);return}
   const ops=targets.map(x=>({op:'set',id:x.id,patch:{effects:[...(x.effects||[]),{kind:type,amount:levels[type]}]}}))
   set({right:'inspector',inspectTab:'effects'});void edit('添加'+fxNames[type],ops)
 }
 return <>
 <div className="between fx-intro"><strong>画面效果</strong><button className="link" onClick={addAdjustment} title="按出入点、选区或全片建立调整层">＋ 调整层</button></div>
 <Button icon={Wand2} className="smol opt-open" onClick={()=>set({workspace:'edit',left:'impact'})}>冲击与氛围 · 独立特效片段</Button>
 <Button icon={Orbit} className="smol opt-open" onClick={()=>set({effectPage:'optics'})}>镜头特效与组合</Button>
 <div className="look-grid" ref={grid}>{effectKinds.map(kind=>
  <button key={kind} onClick={()=>add(kind)} onPointerEnter={e=>{if(!e.buttons&&c&&!clock.playing)preview.show({...c,effects:[...(c.effects||[]),{kind,amount:levels[kind]}]})}} onPointerLeave={preview.leave}><canvas width={240} height={140}/><span>{fxNames[kind]}</span></button>
 )}</div>
 <div className="fx-notes">悬停试用，点击叠加。选中单个镜头后，可在属性里调整顺序与强度。</div>
 </>
}
import {TransitionPicker} from './transitions'
const motionSymbols=['↗','↙','→','↑','✦','↻','←','↘','∠','⇡','⊹','≈']
function Motions({s,items}:{s:Sequence;items:Clip[]}){
 const [secs,S]=useState(.7),[amount,A]=useState(1),[whole,H]=useState(false)
 const add=(kind:Move)=>{
   if(!items.length){toast('请先选择画面或文字片段');return}
   const ops=items.map(c=>({op:'set',id:c.id,patch:{keys:animate(c,kind,whole?0:secs,s.fps,amount)}}))
   void edit('动作 · '+moves[kind],ops).then(ok=>{
     if(ok){set({right:'inspector',inspectTab:'animation'});gotoFrame(kind==='vanish'?end(items[0])-Math.min(items[0].len,Math.ceil(secs*s.fps)):items[0].start)}
   })
 }
 return <div className="fx-form">
 <div className="between"><strong>动作时长</strong><Switch checked={whole} onChange={H}>完整片段</Switch></div>
 {!whole&&<Slide label="时长" min={.1} max={8} v={secs} on={S} unit="秒" step={.1}/>}
 <Slide label="幅度" min={10} max={240} scale={100} v={amount} on={A} unit="%"/>
 <p className={items.some(x=>x.keys.length)?'warn-note':'subtle'}>{items.some(x=>x.keys.length)?'应用预设会替换当前片段的关键帧，可撤销。':'应用后可在属性中继续编辑每个关键帧。'}</p>
 <div className="fx-tiles">{(Object.keys(moves) as Move[]).map((k,i)=><button key={k} onClick={()=>add(k)}>
   <div aria-hidden="true" className="motion-pic"><b>{motionSymbols[i]}</b></div><span>{moves[k]}</span></button>)}</div>
 </div>
}

const titles:{name:string;style:Partial<Style>;y:number;x?:number;animation?:Move;type?:boolean}[]=[
 {name:'电影片名',style:{size:.108,font:'SimSun',stroke:.012},y:.49,animation:'push'},
 {name:'章节标题',style:{size:.092,stroke:0,bg:'#ffd264',fill:'#181b26',box:1},y:.5,animation:'pop'},
 {name:'人物名条',style:{size:.05,stroke:0,bg:'#16433c',box:.9,align:'left'},x:.08,y:.8,animation:'rise'},
 {name:'重点提示',style:{size:.059,stroke:.09,fill:'#ffe758'},y:.72,animation:'bounce'},
 {name:'打字机',style:{size:.057,stroke:0,font:'Consolas',align:'left',box:.7},x:.09,y:.5,type:true},
 {name:'简洁片尾',style:{size:.05,stroke:0,bold:false},y:.6,animation:'vanish'},
 {name:'标题卡',style:{size:.072,stroke:0,bg:'#ffffff',fill:'#19222e',box:1},y:.5,animation:'rise'},
 {name:'对白字幕',style:{size:.048,stroke:.06},y:.87},
 {name:'水墨题字',style:{size:.103,font:'KaiTi',stroke:.022,fill:'#f7ecda'},y:.45,animation:'pull'},
 {name:'角落注释',style:{size:.041,align:'left',stroke:.02,box:.64},x:.065,y:.1}
]
function Texts({s}:{s:Sequence}){
 const [text,T]=useState(''),[seconds,S]=useState(3.5)
 const add=(item:typeof titles[number])=>{
   const len=Math.max(2,Math.round(seconds*s.fps)),dt=Math.min(len,Math.round(s.fps*1.5))
   const c=makeClip(undefined,clock.frame,s.fps,{text:text.trim()||item.name,len,y:item.y,x:item.x??.5,style:{...defaultStyle(false),...item.style}})
   const keys=item.animation?animate(c,item.animation,['pull','push'].includes(item.animation)?seconds:.6,s.fps):[]
   set({right:'inspector',inspectTab:'main'})
   return edit('添加文字 · '+item.name,{op:'text',start:c.start,len,text:c.text,caption:item.name==='对白字幕',patch:{x:c.x,y:c.y,style:c.style,keys,reveal:item.type?dt:0}},true)
 }
 return <div className="fx-form">
 <textarea aria-label="标题内容" value={text} onChange={e=>T(e.target.value)} maxLength={1000} placeholder="输入要添加的文字" rows={3}/>
 <div className="prop"><span>显示时长</span><div><NumberBox value={seconds} min={.1} max={3600} step={.1} label="显示时长" onChange={S} unit="秒"/></div></div>
 <div className="text-presets">{titles.map(item=><button key={item.name} onClick={()=>add(item)} title={'插入'+item.name}>
  <b style={{fontFamily:item.style.font,color:item.style.fill,background:item.style.box?item.style.bg||'#13131b':'',fontWeight:item.style.bold===false?400:600}}>{(text.trim()||item.name).slice(0,8)}</b><small>{item.name}</small>
 </button>)}</div>
 </div>
}
export function Effects(){
 const p=useProject(),sel=use('focus'),s=active(p)
 const mode=use('effectPage'),M=(effectPage:string)=>set({effectPage})
 const current=React.useMemo(()=>selectedClips(s,sel).filter(x=>!x.c.locked&&!x.track.locked&&x.c.type!=='audio').map(x=>x.c),[s,sel])
 const targets=current.filter(c=>c.type==='video')
 return <aside className="panel grade-panel">
 <div className="grade-top"><Tabs small value={mode} items={[[ 'effects','特效'],['optics','镜头'],['transition','转场'],['motion','动画'],['text','文字']]} onChange={M}/></div>
 <div className="scroll grade-scroll" key={mode}>
  {mode==='optics'?<OpticLibrary targets={targets} p={p}/>:mode==='effects'?<Filters c={targets[0]} targets={targets} p={p}/>:mode==='transition'?<TransitionPicker p={p} sel={sel}/>:mode==='motion'?<Motions s={s} items={current}/>:<Texts s={s}/>}
 </div></aside>
}
