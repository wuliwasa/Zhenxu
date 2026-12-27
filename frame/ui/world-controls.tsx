
import {fontChoices} from '../core/fonts'
import React,{useEffect,useState} from 'react'
import {Box,Camera,Check,Diamond,Lightbulb,Lock,Minus,Plus,RotateCcw} from 'lucide-react'
import type {Ease} from '../core/model'
import {clamp} from '../core/model'
import type {GeoInfo} from '../core/scene-model'
import {cameraId,lampKeys,lensKeys,lightTypes,parents,poseKeys,row3d,atPose,worldLimits,patch3d,shift3d,solids,type Thing,type World,type WorldKey,type Caption3D,type Light3D,type Surface3D} from '../core/world'
import {type Field3D,type FieldKey,fieldLimits,elements3d,motion3d,zones3d,travel3d,forceSpace,isFormation,isSprite,fieldStyles,supportsSource} from '../core/field3d'
import {feedStyle} from '../core/particle-kit'
import {finish,finishes,pose3d} from '../core/world-kit'
import {Button,Icon,NumberBox,Select,Switch,Tabs,Text} from './common'
import {call,useProject} from './store'
import {type Plate,plateFits,plateModes,plateShapes,plateReady} from '../core/plates'
import {reshape,swapPlate} from '../core/plate-kit'

type NumProps={name:string;value:number;edit:(v:number)=>void;min?:number;max?:number;step?:number;unit?:string;digits?:number;slider?:boolean}
export function Numeric({name,value,edit,min=0,max=100,step=1,unit='',digits=2,slider=false}:NumProps){
 return <div className="w3-line"><span>{name}</span>{slider&&<input type="range" value={value} min={min} max={max} step={step} aria-label={'滑动'+name} onChange={e=>edit(+e.target.value)}/>}<NumberBox label={name} value={value} min={min} max={max} step={step} unit={unit} digits={digits} onChange={edit}/></div>
}
function Color({name,value,edit}:{name:string;value:string;edit:(v:string)=>void}){
 const [v,V]=useState(value)
 useEffect(()=>V(value),[value])
 return <div className="w3-line w3-color"><span>{name}</span>
 <input aria-label={name+'色值'} maxLength={7} type="text" value={v} onChange={e=>V(e.currentTarget.value)} onBlur={()=>{let z=v.trim();if(/^[0-9a-f]{6}$/i.test(z))z='#'+z;if(/^#[0-9a-f]{6}$/i.test(z)){edit(z);V(z)}else V(value)}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/>
 <input aria-label={name} type="color" value={value} onChange={e=>edit(e.currentTarget.value)}/></div>
}
function Materials({value:v,edit}:{value:Surface3D;edit:(v:Surface3D)=>void}){
 return <>
 <div className="w3-finishes">{finishes.map(([name,c,e],i)=><button title={name} aria-label={name} key={name} onClick={()=>edit(finish(i))} className={v.front===c?'active':''}>
   <i style={{background:'radial-gradient(circle at 38% 28%,#fff,'+c+' 35%,'+e+' 72%,#101218)'}}/>{name}
 </button>)}</div>
 <Color name="表面颜色" value={v.front} edit={front=>edit({...v,front})}/>
 <Color name="文字侧面" value={v.edge} edit={edge=>edit({...v,edge})}/>
 {([['metal','金属度'],['rough','粗糙度'],['clear','清漆'],['glow','自发光']] as const).map(([k,name])=>
 <Numeric key={k} name={name} value={v[k]} min={k==='rough'?.015:0} max={k==='glow'?8:1} step={.01} digits={3} slider edit={x=>edit({...v,[k]:x})}/>)}
 <Switch checked={v.wire} onChange={wire=>edit({...v,wire})}>线框显示</Switch>
 </>
}
function Lettering({q,edit,fonts,width}:{width:number;q:Caption3D;edit:(v:Caption3D)=>void;fonts:string[]}){
 const fit=(text:string)=>Math.max(6,Math.min(850*width/Math.max(...text.split('\n').map(v=>Math.max(.5,v.replace(/[^\x00-\xff]/g,'--').length/2))),790/(1+(text.split('\n').length-1)*q.leading)))
  const set=(x:Partial<Caption3D>)=>edit({...q,...x,paths:undefined})
 return <>
  <Text label="三维文字" limit={180} rows={2} multi value={q.text} onCommit={text=>set({text:text.trim()||q.text,size:Math.min(fit(text.trim()||q.text),q.size)})}/>
  <div className="w3-line"><span>立体字体</span><Select label="立体字字体" items={fontChoices(q.family,fonts)} value={q.family} onChange={family=>set({family})}/></div>
  <div className="row w3-fit"><Switch checked={q.bold} onChange={bold=>set({bold})}>粗体</Switch>
   <Switch checked={q.italic} onChange={italic=>set({italic})}>斜体</Switch>
   <Select label="行对齐" items={[[ 'left','左对齐'],['center','居中'],['right','右对齐']]} value={q.align} onChange={align=>edit({...q,align:align as Caption3D['align']})}/></div>
  <Button className="smol" size={12} onClick={()=>edit({...q,size:fit(q.text)})}>适配画布宽度</Button>
  <Numeric name="字号" value={q.size} edit={size=>edit({...q,size})} min={1} max={6000}/>
  <Numeric name="行距" value={q.leading} edit={leading=>edit({...q,leading})} min={.25} max={5} step={.05}/>
  <Numeric name="倒角" value={q.bevel} edit={bevel=>edit({...q,bevel})} min={0} max={96} step={.1}/>
 </>
}
type Data={auto:boolean;d:World;id:string;frame:number;update:(d:World,label?:string)=>void;toggle:()=>void;info?:GeoInfo}
function ModelDetail({q,edit,info}:{q:Thing;edit:(o:Partial<Thing>)=>void;info?:GeoInfo}){
 const file=q.file!
 return <>
 <b className="ellipsis" title={file.name}>{file.name}</b>
 <small>{info?info.triangles.toLocaleString()+' 个三角面 · '+info.textures+' 张贴图':'载入网格中'}</small>
 {!!info?.clips.length&&<>
   <div className="w3-line"><span>模型动作</span><Select label="模型动作" items={[[-1,'静止'],...info.clips.map((s,i):[number,string]=>[i,s])]} value={file.clip} onChange={v=>edit({file:{...file,clip:+v}})}/></div>
   {file.clip>=0&&<>
     <Numeric name="动作速度" min={-20} max={20} step={.1} value={file.rate} edit={rate=>edit({file:{...file,rate}})}/>
     <Numeric name="动作起点" min={-7200} max={7200} unit="秒" step={.1} value={file.offset} edit={offset=>edit({file:{...file,offset}})}/>
     <Switch checked={file.loop} onChange={loop=>edit({file:{...file,loop}})}>循环动作</Switch>
   </>}
 </>}
 <Switch checked={file.paint} onChange={paint=>edit({file:{...file,paint}})}>覆盖原模型材质</Switch>
 </>
}
function FieldParameters({d,n,edit,paint=false}:{d:World;n:Thing;edit:(s:Partial<Thing>)=>void;paint?:boolean}){
 const f=n.field!,soft=isSprite(f.shape),shape=isFormation(f)
 const patches=(v:Partial<Field3D>)=>edit({field:{...f,...v}})
 const number=(k:FieldKey,title:string,step=1,unit='',digits=2,max=fieldLimits[k][1])=>
  <Numeric name={title} value={f[k]} min={fieldLimits[k][0]} max={max} step={step} unit={unit} digits={digits} slider={max<=2000} edit={x=>patches({[k]:x})}/>
 const select=(label:string,k:keyof Field3D,options:Record<string,string>,change?:(v:any)=>void)=>
  <div className="w3-line"><span>{label}</span><Select label={label} value={String(f[k])} items={Object.entries(options)} onChange={change||((v:string)=>patches({[k]:v}))}/></div>
 const allowed=parents(d,n.id).filter(supportsSource),target=allowed.find(a=>a.id===f.source)
 const taken=(id:string)=>d.nodes.some(q=>q!==n&&q.field?.source===id&&q.field.reveal)
 const attach=(t:Thing,reset=true)=>{
    if(!t)return
    edit({field:{...f,zone:'surface',source:t.id,front:t.kind==='text',reveal:shape&&!t.locked&&!taken(t.id)},parent:t.id,...(reset?{keys:[pose3d(n.first)]}:{})})
 }
 if(paint)return <>
   <div className="w3-section">粒子渐变</div>
   <div className="w3-gradient" style={{background:'linear-gradient(90deg,'+[f.start,f.middle,f.finish].join(',')+')'}}/>
   <Color name="出生颜色" value={f.start} edit={start=>patches({start})}/>
   <Color name="中段颜色" value={f.middle} edit={middle=>patches({middle})}/>
   <Color name="尾段颜色" value={f.finish} edit={finish=>patches({finish})}/>
   <div className="w3-color-list">
     {[
       ['金焰','#fff4c9','#ffb239','#e54823'],['苍蓝','#d8faff','#79c3ef','#5258dc'],['春樱','#fff9ef','#ffb5b8','#b23c51'],
       ['银雪','#ffffff','#e3f4ff','#9cb7dd'],['萤光','#fff4b0','#bff57a','#29b9a5'],['星云','#ffe8fc','#b390ff','#6363e9']
     ].map(([label,start,middle,finish])=><button key={label} title={'粒子配色 · '+label} onClick={()=>patches({start,middle,finish})}><i style={{background:'linear-gradient(90deg,'+[start,middle,finish].join(',')+')'}}/>{label}</button>)}
   </div>
   {number('glow','发光强度',.05)}
   {number('twinkle','明暗起伏',.02)}
   <small>{f.shape==='paper'?'彩纸的颜色从渐变中随机选取。':'尾段色对应离开发射表面较远的时刻。汇聚时颜色也反向过渡。'}</small>
   {!soft&&<>
     <div className="w3-section">实体表面</div>
     {([['metal','金属度'],['rough','粗糙度'],['clear','清漆']] as const).map(([k,label])=><Numeric key={k} name={label} min={k==='rough'?.015:0} max={1} step={.01} slider value={n.material[k]} edit={v=>edit({material:{...n.material,[k]:v}})}/>)}
     <Switch checked={n.material.wire} onChange={v=>edit({material:{...n.material,wire:v}})}>线框显示</Switch>
     <Switch checked={n.cast} onChange={cast=>edit({cast})}>投射阴影</Switch>
     <Switch checked={n.receive} onChange={receive=>edit({receive})}>接收阴影</Switch>
   </>}
 </>
 return <>
   <div className="w3-line"><span>粒子预设</span><Select label="粒子预设" value="" items={[['','套用预设…'],...fieldStyles.flatMap((v,i)=>allowed.length||![7,8].includes(i)?[[i,v] as [number,string]]:[])]} onChange={v=>{if(v==='')return;const next=feedStyle(d,n,+v);edit({...next,parent:next.parent})}}/></div>
   <small>预设会重设此层的粒子、姿态与动画。使用撤销可还原。</small>
   {select('形态','shape',elements3d)}
   {select('运动','mode',motion3d,v=>patches({mode:v,reveal:!!(target&&!target.locked&&!taken(target.id)&&(v==='scatter'||v==='gather'))}))}
   {number('count','粒子总数',100,'',0)}
   {number('seed','随机种子',1,'',0)}
   {number('size','初始大小',.5)}
   {number('end','尾段大小',.05,'倍')}
   {number('diversity','大小差异',.02)}
   {number('stretch','长度比例',.1)}
   <div className="w3-section">发射区域</div>
   {select('范围','zone',allowed.length?zones3d:{spot:'一点',box:'长方体',shell:'球面',ring:'圆环'},v=>{
       if(v==='surface')attach(allowed.find(a=>a.text)||allowed[0])
       else edit({field:{...f,zone:v,source:undefined,reveal:false},parent:n.parent&&n.parent===f.source?undefined:n.parent})
   })}
   {f.zone==='surface'?<>
     <div className="w3-line"><span>来源</span><Select label="表面来源" value={f.source||''} items={allowed.map(t=>[t.id,t.name])} onChange={v=>attach(allowed.find(t=>t.id===v)!)}/></div>
     <Switch checked={f.front} onChange={front=>patches({front})}>仅正面采样</Switch>
     {shape&&<Switch disabled={target?.locked||!!target&&taken(target.id)} checked={!!f.reveal&&!target?.locked} onChange={reveal=>patches({reveal})}>与原物体自动交接</Switch>}
     <small>{target?.locked?'来源已锁定，交接暂停。':'改变来源时重设本层姿态并挂在来源下。汇聚或解体可在原物体和粒子之间交接。'}</small>
   </>:f.zone!=='spot'?<>
     {([['w','范围宽度'],['h','范围高度'],['d','范围深度']] as const).map(([k,name])=><Numeric key={k} name={name} value={n[k]} edit={v=>edit({[k]:v})} min={.05} max={18000}/>)}
   </>:null}
   {!shape&&select('运动空间','space',forceSpace)}
   {number('life',f.mode==='stream'?'平均寿命':'运动时长',.1,'秒')}
   {number('offset','延时',.1,'秒')}
   {f.mode==='stream'?<Switch checked={f.prefill} onChange={prefill=>patches({prefill})}>开场已有粒子</Switch>:number('stagger','发射错开',.01,'',2,.95)}
   {select('顺序','order',travel3d)}
   <div className="w3-section">初速度和受力</div>
   {number('speed','初速度',5)}
   {number('spread','锥角半径',1,'°')}
   {number('radial','沿法线',.02)}
   {number('variance','速度差异',.02)}
   {number('lift','垂直加速度',10)}
   {number('wind','横向风力',10)}
   {number('windZ','纵深风力',10)}
   {number('drag','空气阻力',.02)}
   {number('turbulence','扰动距离',1)}
   {number('frequency','扰动频率',.1)}
   {number('swirl','绕轴旋转',1,'°/s')}
   {f.shape!=='rain'&&number('spin','随机自转',1,'°/s')}
   <Switch checked={f.bounce} onChange={bounce=>patches({bounce})}>在地面高度反弹</Switch>
   {f.bounce&&number('spring','回弹系数',.01)}
   <small>负的垂直加速度使粒子下落。碰撞面取环境中的地面高度。随节点运动时，受力和碰撞使用节点自身坐标。材质页可改渐变与发光。</small>
 </>
}

function PlateFields({n,edit,paint=false}:{n:Thing;edit:(x:Partial<Thing>)=>void;paint?:boolean}){
 const a=n.plate!,p=useProject()
 const source=p.media.find(t=>t.id===a.source),v=n.material
 const emit=(t:Partial<Plate>)=>edit({plate:{...a,...t}})
 const number=(k:'speed'|'start'|'anchorX'|'anchorY'|'bend'|'relief'|'alpha',name:string,min:number,max:number,step:number,unit='')=>
 <Numeric name={name} value={a[k]} min={min} max={max} step={step} unit={unit} digits={k==='start'?4:2} slider={k!=='start'} edit={x=>emit({[k]:x})}/>
 const list=(label:string,key:'play'|'shape'|'fit',items:Record<string,string>)=>
   <div className="w3-line"><span>{label}</span><Select label={label} value={String(a[key])} items={Object.entries(items)} onChange={s=>key==='shape'?edit(reshape(n,s as Plate['shape'])):emit({[key]:s})}/></div>
 if(paint)return <>
   <Switch checked={a.lit} onChange={lit=>emit({lit})}>接受场景照明</Switch>
   <small>{a.lit?'灯光与表面反射会改变原画颜色。':'关闭照明时以原色显示。染色为白色时不改变画面色相。'}</small>
   <Color name="影像染色" value={v.front} edit={front=>edit({material:{...v,front}})}/>
   <Button onClick={()=>edit({material:{...v,front:'#ffffff',wire:false},plate:{...a,lit:false}})}>恢复原色</Button>
   {a.lit&&(['glow','metal','rough','clear'] as const).map((k,i)=><Numeric key={k} name={['自发光','金属度','粗糙度','清漆'][i]} min={k==='rough'?.015:0} max={k==='glow'?8:1} value={v[k]} step={.01} slider edit={x=>edit({material:{...v,[k]:x}})}/>)}
   {number('alpha','透明阈值',0,1,.01)}
   <Switch checked={a.double} onChange={v=>emit({double:v})}>显示背面</Switch>
   <Switch checked={n.cast} onChange={cast=>edit({cast})}>投射阴影</Switch>
   {a.lit&&<Switch checked={n.receive} onChange={receive=>edit({receive})}>接收阴影</Switch>}
   <Switch checked={v.wire} onChange={wire=>edit({material:{...v,wire}})}>线框显示</Switch>
 </>
 const choices=p.media.filter(plateReady)
 return <>
   <div className="w3-section">影像来源</div>
   <Select label="画屏素材" value={plateReady(source)?source.id:''} items={[...(!plateReady(source)?[['','更换来源…'] as [string,string]]:[]),...choices.map((a,i)=>[a.id,(i+1)+'  '+a.name] as [string,string])]} onChange={v=>{const a=choices.find(t=>t.id===v);if(a)edit(swapPlate(n,a))}}/>
   {source&&<small>{source.w+' × '+source.h+(source.kind==='video'?' · '+Number(source.duration.toFixed(3))+' 秒 · 不带原声':' · 静态图片')+(source.alpha?' · 透明通道':'')}</small>}
   {source?.kind==='video'&&<>
     {list('结尾处理','play',plateModes)}
     {number('start','素材起点',0,Math.max(0,Math.floor((source.duration-.00001)*10000)/10000),.01,'秒')}
     {a.play!=='still'&&number('speed','画屏速度',.1,8,.05,'倍')}
   </>}
   <div className="w3-line"><span>取样上限</span><Select label="画屏取样上限" value={a.quality} items={[720,1280,1920,2560,4096].map(w=>[w,w+' 像素'])} onChange={v=>emit({quality:+v})}/></div>
   <div className="w3-section">影像形状</div>
   {list('映射物体','shape',plateShapes)}
   {list('画面适配','fit',a.shape==='sheet'?plateFits:{crop:plateFits.crop,stretch:plateFits.stretch})}
   {a.fit==='crop'&&<>{number('anchorX','水平取景',0,1,.01)}{number('anchorY','垂直取景',0,1,.01)}</>}
   {(['w','h','d'] as const).map((k,i)=>k==='d'&&a.shape==='sheet'?null:<Numeric key={k} name={['画屏宽度','画屏高度','画屏深度'][i]} value={n[k]} min={.05} max={18000} edit={x=>edit({[k]:x})}/>)}
   {a.shape==='sheet'&&<>
     {number('bend','画屏弧度',-360,360,1,'°')}
     {number('relief','明暗浮雕',-1800,1800,1)}
     {!!a.relief&&<small>亮度控制起伏。材质页打开场景照明，或转动相机观察轮廓。</small>}
   </>}
   <Switch checked={a.flip} onChange={flip=>emit({flip})}>水平翻转画面</Switch>
   <small>取样上限指素材长边。播放时读取较小画面，停下后自动恢复。多个高分辨率画屏会降低三维视窗的播放速度。</small>
 </>
}

function groupChange(n:Thing,patch:Partial<Thing>){
 if(n.plate&&patch.plate){
    const prev=n.plate
    const diff=(Object.keys(patch.plate) as (keyof Plate)[]).filter(k=>patch.plate![k]!==prev[k])
    if(diff.length!==1)return undefined
    return n.id+':plate:'+diff[0]
 }
 if(n.field&&patch.field){
    const prev=n.field
    const diff=(Object.keys(patch.field) as (keyof Field3D)[]).filter(k=>patch.field![k]!==prev[k])
    if(diff.length!==1)return undefined
    return n.id+':field:'+diff[0]
 }
 return n.id+':'+Object.keys(patch)[0]
}
function NodeFields({d,n,update,info,fonts}:{d:World;n:Thing;update:Data['update'];info?:GeoInfo;fonts:string[]}){
 const edit=(patch:Partial<Thing>)=>update({...d,nodes:d.nodes.map(v=>v===n?{...n,...patch}:v)},groupChange(n,patch))
 const kind=n.kind
 return <>
  <div className="w3-line"><span>节点名称</span><Text label="节点名称" limit={80} value={n.name} onCommit={name=>edit({name:name.trim()||n.name})}/></div>
  {kind==='text'&&n.text&&<Lettering q={n.text} fonts={fonts} width={d.w/d.h} edit={text=>edit({text,...(n.name===n.text!.text||n.name===solids.text?{name:text.text.split('\n')[0].slice(0,65)}:{})})}/>}
  {kind==='model'&&<ModelDetail q={n} edit={edit} info={info}/>}
  {n.field&&<FieldParameters d={d} n={n} edit={edit}/>}
  {n.plate&&<PlateFields n={n} edit={edit}/>}
  {kind!=='empty'&&!n.plate&&kind!=='particles'&&<>
    {!['text','model'].includes(kind)&&<Numeric name={['knot','torus','sphere'].includes(kind)?'直径':'宽度'} value={n.w} edit={w=>edit({w})} min={.05} max={18000}/>}
    {!['knot','torus','text','sphere'].includes(kind)&&<Numeric name={kind==='model'?'整体尺寸':'高度'} value={n.h} edit={h=>edit({h})} min={.05} max={18000}/>}
    {!['model','plane','sphere'].includes(kind)&&<Numeric name={kind==='text'?'挤出厚度':kind==='knot'||kind==='torus'?'管径':'深度'} value={n.d} edit={d=>edit({d})} min={.05} max={18000}/>}
    {kind==='brick'&&<Numeric name="圆角" min={0} max={9000} value={n.round} edit={round=>edit({round})}/>}
    <div className="row w3-fit"><Switch checked={n.cast} onChange={cast=>edit({cast})}>投射阴影</Switch><Switch checked={n.receive} onChange={receive=>edit({receive})}>接收阴影</Switch></div>
  </>}
  <div className="w3-section">层级与可见区间</div>
  <div className="w3-line"><span>父节点</span><Select label="父节点" value={n.parent||''} items={[[ '','无'],...parents(d,n.id).map(q=>[q.id,q.name] as [string,string])]} onChange={x=>edit({parent:x||undefined})}/></div>
  <Numeric name="第一帧" value={n.first} min={0} max={n.last} digits={0} edit={first=>edit({first})}/>
  <Numeric name="最后帧" value={n.last} min={n.first} max={d.frames-1} digits={0} edit={last=>edit({last})}/>
 </>
}

const terms={x:'位置 X',y:'位置 Y',z:'位置 Z',rx:'旋转 X',ry:'旋转 Y',rz:'旋转 Z',scale:'缩放',opacity:'不透明度',yaw:'环绕',pitch:'俯仰',roll:'横滚',distance:'距离',lens:'焦距',focus:'对焦距离',iris:'光圈半径',tx:'目标 X',ty:'目标 Y',tz:'目标 Z',angle:'光锥半角',intensity:'光强'} as const
const easings:[string,Ease|undefined][]=[['匀速',undefined],['平滑',[0,1]],['缓入',[0,.45]],['缓出',[.55,1]],['回弹',[.22,1.32]],['保持','hold']]
function Motion({d,id,frame,toggle,update,auto}:Data){
 const {n,light,keys,cam}=row3d(d,id),key=atPose(keys,frame),here=keys.some(k=>k.f===frame)
 const set=(patch:Partial<WorldKey>)=>update((auto||'ease'in patch?patch3d:shift3d)(d,id,frame,patch),id+':'+frame+':'+Object.keys(patch)[0])
 const params=n?poseKeys:light?lampKeys:lensKeys
 const ease=key.ease
 const match=easings.findIndex(([,k])=>JSON.stringify(k)===JSON.stringify(ease))
 return <>
  <div className="w3-line w3-key-name"><span>第 {frame} 帧</span>
  <Button icon={Diamond} size={13} disabled={keys.length===1&&here} className={'smol'+(here?' w3-marked':'')} onClick={toggle}>{here?'删除关键帧':'添加关键帧'}</Button></div>
  <small>{auto?'改数值时，在当前帧自动记录。':'全段调整会同步偏移已有关键帧。'}缓动作用于当前帧到下一处标记。</small>
  <div className="w3-line"><span>缓动</span><Select label="三维缓动" value={match} items={[...easings.map(([v],i)=>[i,v] as [number,string]),[-1,'自定义']]} onChange={v=>set({ease:+v===-1?[.2,.8]:easings[+v][1]})}/></div>
  {Array.isArray(ease)&&<div className="row w3-fit w3-handles">
    <span>控制点</span>{[0,1].map(i=><NumberBox key={i} label={'缓动控制点 '+(i+1)} value={ease[i]} min={-4} max={4} step={.05} onChange={x=>set({ease:i?[ease[0],x]:[x,ease[1]]})}/>)}
  </div>}
  <div className="w3-section">{cam?'相机目标与镜头':light?'光源与朝向':'局部变换'}</div>
  {params.map(k=>{
     if(light&&(light.kind==='bulb'&&k.startsWith('t')||k==='angle'&&light.kind!=='spot'))return null
     const [lo,hi]=worldLimits[k],percent=k==='opacity'||k==='scale',factor=percent?100:1
     const unit=percent?'%':k==='lens'?'mm':['rx','ry','rz','yaw','pitch','roll','angle'].includes(k)?'°':''
     return <Numeric key={id+k} name={cam&&['x','y','z'].includes(k)?'目标 '+k.toUpperCase():terms[k]} value={(key as any)[k]*factor} min={lo*factor} max={hi*factor} step={k==='intensity'?.1:1} digits={3} unit={unit} edit={v=>set({[k]:v/factor})} slider={['opacity','pitch','intensity','lens','angle','iris'].includes(k)}/>
  })}
  {cam&&<small>对焦距离为 0 时跟随相机目标。光圈半径越大，离焦越明显。请在环境里开启多次采样。</small>}
 </>
}
function Lighting({d,light:q,update}:{d:World;light:Light3D;update:Data['update']}){
 const edit=(a:Partial<Light3D>)=>update({...d,lights:d.lights.map(t=>t===q?{...q,...a}:t)},'lamp'+q.id+Object.keys(a)[0])
 return <>
   <div className="w3-line"><span>灯光名称</span><Text value={q.name} limit={66} label="灯光名称" onCommit={name=>edit({name:name.trim()||q.name})}/></div>
   <div className="w3-line"><span>类型</span><Select value={q.kind} items={Object.entries(lightTypes)} label="灯光类型" onChange={v=>edit({kind:v as Light3D['kind']})}/></div>
   <Color name="灯光颜色" value={q.color} edit={color=>edit({color})}/>
   <Switch checked={q.shadow} disabled={!q.shadow&&d.lights.filter(v=>v.shadow&&!v.off).length>=3} onChange={shadow=>edit({shadow})}>参与阴影</Switch>
   <small>最多 3 盏投影灯。可在动画页调节位置、强度和朝向。</small>
 </>
}
function Setting({d,update}:Data){
 const set=(patch:Partial<World>)=>update({...d,...patch},'set'+Object.keys(patch)[0])
 return <>
   <div className="w3-section">背景与地面</div>
   <Switch checked={d.transparent} onChange={transparent=>set({transparent})}>透明背景</Switch>
   {!d.transparent&&<Color name="背景颜色" value={d.bg} edit={bg=>set({bg})}/>}
   <div className="w3-line"><span>地面</span><Select label="地面" items={[[ 'off','无'],['shadow','仅接收阴影'],['solid','实体地面']]} value={d.ground} onChange={v=>set({ground:v as World['ground']})}/></div>
   {(d.ground!=='off'||d.nodes.some(q=>q.field?.bounce))&&<Numeric name="地面高度" value={d.floor} min={-50000} max={50000} edit={floor=>set({floor})}/>}
   {d.ground==='solid'&&<Color name="地面颜色" value={d.floorColor} edit={floorColor=>set({floorColor})}/>}
   <div className="w3-section">照明</div>
   {([['ambient','环境光'],['studio','摄影棚反射'],['exposure','曝光']] as const).map(([k,name])=>
     <Numeric key={k} name={name} value={d[k]} min={k==='exposure'?.01:0} max={10} step={.01} slider edit={x=>set({[k]:x})}/>)}
   <div className="w3-section">运动模糊与景深</div>
   <div className="w3-line"><span>每帧采样</span><Select label="每帧采样" items={[1,2,4,8,16,32].map(k=>[k,k===1?'1 次 · 关闭效果':k+' 次'])} value={d.samples} onChange={x=>set({samples:+x})}/></div>
   <Numeric name="快门角度" value={d.shutter} min={0} max={720} step={1} unit="°" slider edit={shutter=>set({shutter})}/>
   <small>快门 180° 相当于半帧曝光。在相机动画里调光圈控制景深。播放和拖动时使用单次采样，停下查看多次采样效果。</small>
 </>
}
type Tab='node'|'key'|'material'|'studio'
export function Controls3D(props:Data){
 const {d,id,frame,update,info}=props,{n,light,cam}=row3d(d,id)
 const [page,S]=useState<Tab>('node')
 const [fonts,F]=useState<string[]>([])
 useEffect(()=>{if(n?.text&&!fonts.length)void call<string[]>('world-fonts').then(F).catch(()=>{})},[n?.id])
 const mat=n&&n.kind!=='empty'&&(!n.file||n.file.paint)
 const tab=cam&&page==='node'?'key':page==='material'&&!mat?(cam?'key':'node'):page
 const title=n?.name||light?.name||'主相机',Glyph=cam?Camera:light?Lightbulb:Box
 return <section className="w3-panel">
  <div className="w3-cap row"><Glyph size={15}/><strong className="ellipsis grow" title={title}>{title}</strong><small>{n?.plate?'三维影像':n?solids[n.kind]:light?lightTypes[light.kind]:'透视'}</small></div>
  <Tabs<Tab> small value={tab} onChange={S} items={[...(!cam?[['node','属性'] as [Tab,string]]:[]),['key','动画'],...(mat?[['material','材质'] as [Tab,string]]:[]),['studio','环境']]}/>
  <div className="scroll w3-control" key={id+tab}>
   {tab==='studio'?<Setting {...props}/>:n?.locked?<div className="w3-clue"><Lock size={22}/>该节点已锁定。请在左侧解锁。</div>:<>
    {tab==='node'&&n&&<NodeFields n={n} d={d} update={update} fonts={fonts} info={info}/>}
    {tab==='node'&&light&&<Lighting d={d} light={light} update={update}/>}
    {tab==='key'&&<Motion {...props}/>}
    {tab==='material'&&n?.field&&<FieldParameters d={d} n={n} edit={patch=>update({...d,nodes:d.nodes.map(q=>q===n?{...q,...patch}:q)},groupChange(n,patch))} paint/>}
    {tab==='material'&&n?.plate&&<PlateFields n={n} paint edit={patch=>update({...d,nodes:d.nodes.map(q=>q===n?{...q,...patch}:q)},groupChange(n,patch))}/>}
    {tab==='material'&&mat&&!n.field&&!n.plate&&<Materials value={n.material} edit={material=>update({...d,nodes:d.nodes.map(q=>q===n?{...n,material}:q)},n.id+'-material')}/>}
   </>}
  </div>
 </section>
}
