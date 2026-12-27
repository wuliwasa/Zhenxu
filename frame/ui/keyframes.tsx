
import React,{useEffect,useState} from 'react'
import {Diamond,Minus,Plus,ChevronLeft,ChevronRight,ChevronsRight,ChartSpline,RotateCcw,Trash2} from 'lucide-react'
import {type Key,type Ease,type Clip,type Sequence,atKey,easing,end,clamp,tc,curveNames,keyProps} from '../core/model'
import {clock,useFrame} from './clock'
import {edit,setDraft,gotoFrame,toast} from './store'
import {Icon,Button,NumberBox,Select,Tabs,drag} from './common'
import {Slide} from './inspector'
import {openGraph} from './grapheditor'
import {keyPatch,previewPatch} from './monitor'
export function MotionCurve({c,s}:{c:Clip;s:Sequence}){
 const frame=useFrame(),f=clamp(frame-c.start,0,c.len-1)
 const [pending,P]=useState<Ease>(),[linear,L]=useState(false),[prop,K]=useState<typeof keyProps[number]>(c.type==='audio'?'db':'scale')
 const keys=c.keys,last=keys.length-1,exact=keys.findIndex(k=>k.f===f)
 const current=clamp(keys.findLastIndex(k=>k.f<=f),0,Math.max(0,last-1))
 const a=keys[current],b=keys[current+1]
 const ease=pending??a?.ease,hold=ease==='hold',u=Array.isArray(ease)?ease:[1/3,2/3]
 const name=Object.entries(curveNames).find(([k,[label,e]])=>JSON.stringify(e)===JSON.stringify(ease))?.[0]||'custom'
 const patch=(ease?:Ease)=>{
   if(!a)return
   return edit('曲线缓动',{op:'key',id:c.id,frame:a.f+c.start,patch:{ease}})
 }
 const down=(e:React.PointerEvent<SVGCircleElement>,which:number)=>{
   if(!b)return
   const r=e.currentTarget.parentElement!.getBoundingClientRect()
   let fresh=u.slice() as [number,number]
   const move=(event:PointerEvent)=>{
    fresh[which]=clamp((146-(event.clientY-r.top)/r.height*162)/130,0,1)
    P([...fresh] as Ease)
    setDraft({...c,keys:keys.map((k,i)=>i===current?{...k,ease:fresh}:k)})
   }
   drag(e,move,async(_,stop)=>{if(!stop)await patch(fresh);P(undefined);setDraft()},'ns-resize')
 }
 const setTime=(n:number)=>{
   const keys2=keys.map((k,i)=>i===exact?{...k,f:Math.round(n)}:k)
   void edit('移动关键帧',{op:'set',id:c.id,patch:{keys:keys2}}).then(ok=>{if(ok)gotoFrame(c.start+n)})
 }
 const seek=(d:number)=>{
   const k=d<0?keys.findLast(x=>x.f<f):keys.find(x=>x.f>f)
   if(k)gotoFrame(c.start+k.f)
 }
 const make=()=>{
  const ks=[atKey(c,0),atKey(c,c.len-1)]
  if(c.type==='audio')ks[0].db=-60
  else ks[1].scale=clamp(ks[1].scale*1.18,.02,12)
  ks[0].ease=[0,1]
  return edit('建立首尾关键帧',{op:'set',id:c.id,patch:{keys:ks}})
 }
 const key=atKey(c,f)
 const scale=prop==='x'||prop==='y'||prop==='scale'||prop==='opacity'?100:1
 const fields:{[k:string]:[string,number,number,number,string]}={scale:['缩放',2,1200,1,'%'],x:['水平位置',-300,400,.1,'%'],y:['垂直位置',-300,400,.1,'%'],rotation:['旋转',-3600,3600,.5,'°'],opacity:['透明度',0,100,.1,'%'],db:['音量',-60,18,.5,'dB']}
 const [title,min,max,step,unit]=fields[prop]
 const t=b?clamp((f-a.f)/(b.f-a.f),0,1):0
 return <div className="motion-curve">
  <div className="between"><strong>关键帧</strong><div className="row tight">
   <Icon icon={ChevronLeft} title="上一关键帧" onClick={()=>seek(-1)} disabled={!keys.some(k=>k.f<f)}/>
   <Icon icon={Diamond} title={exact<0?'在此处添加关键帧':'移除此关键帧'} active={exact>=0} onClick={()=>edit('关键帧',{op:'key',id:c.id,frame:c.start+f,remove:exact>=0})}/>
   <Icon icon={ChevronRight} title="下一关键帧" onClick={()=>seek(1)} disabled={!keys.some(k=>k.f>f)}/>
  </div></div>
  <Button icon={ChartSpline} className="sub" title="Ctrl Shift K" onClick={()=>openGraph(c.id,prop)}>关键帧曲线与路径</Button>
  <div className="kf-strip" onPointerDown={e=>{
   const r=e.currentTarget.getBoundingClientRect()
   const seek=(ev:PointerEvent|React.PointerEvent)=>gotoFrame(c.start+clamp(Math.round((ev.clientX-r.left)/r.width*(c.len-1)),0,c.len-1))
   seek(e);drag(e,seek)
  }}><i style={{left:100*f/Math.max(1,c.len-1)+'%'}}/>{keys.map(k=><button key={k.f} title={'第 '+k.f+' 帧'} style={{left:100*k.f/Math.max(1,c.len-1)+'%'}} onPointerDown={e=>e.stopPropagation()} onClick={()=>gotoFrame(c.start+k.f)} className={f===k.f?'active':''}/>)}</div>
  <div className="between"><span className="subtle">片内帧号</span>{exact<0?<button className="tc">{f} / {c.len-1}</button>:<div className="row"><NumberBox label="片内帧号" value={f} min={exact===0?0:keys[exact-1].f+1} max={exact===last?c.len-1:keys[exact+1].f-1} onChange={setTime} unit="帧"/></div>}</div>
  {keys.some(k=>k.arcs||k.anchors)?<small>各项属性已有独立曲线，打开曲线编辑器可分别移动关键帧。</small>:keys.length<2?<><small>在不同帧设置位置、音量或缩放，帧序会在两点间补间。</small>
  {!keys.length&&c.len>1&&<Button className="sub" icon={Plus} onClick={make}>建立首尾关键帧</Button>}</>:<>
   <div className="between"><strong>缓动曲线</strong><Select value={name} items={[...Object.entries(curveNames).map(([k,v])=>[k,v[0]] as [string,string]),...(name==='custom'?[['custom','自定义'] as [string,string]]:[])]} label="缓动模式" onChange={v=>patch(curveNames[v]?.[1])}/></div>
   <svg viewBox="0 0 300 162" className="ease-chart" aria-label="运动进度曲线">
    {[0,1,2,3,4].map(i=><path key={i} d={`M16 ${16+32.5*i}H284 M${16+67*i} 16V146`} stroke="#2b343e" strokeWidth="1"/>)}
    <path d="M16 146L284 16" stroke="#81909a" strokeDasharray="4 4" opacity=".55"/>
    {!hold&&<path d={`M16 146L105.33 ${146-130*u[0]} M284 16L194.67 ${146-130*u[1]}`} stroke="#7aacc9" strokeWidth="1.4"/>}
    <path d={hold?'M16 146H284V16':`M16 146 C105.33 ${146-130*u[0]} 194.67 ${146-130*u[1]} 284 16`} stroke="#6de4c2" strokeWidth="2.4" fill="none"/>
    <path d={`M${16+t*268} 16 V146`} stroke="#f4bc6f" strokeDasharray="2 3"/>
    <circle cx={16+t*268} cy={146-easing(ease,t)*130} r="3.4" fill="#ffbd67"/>
    {!hold&&u.map((v,i)=><circle key={i} cx={16+268*(i+1)/3} cy={146-130*v} r="5.5" fill="#14242b" stroke="#9ddfc9" strokeWidth="2" onPointerDown={e=>down(e,i)} style={{cursor:'ns-resize'}}/>)}
   </svg>
   <div className="between"><button className="link tc" onClick={()=>gotoFrame(c.start+a.f)}>F {a.f}</button><small>{hold?'保持到下一帧':'拖动圆点调整缓动'}</small><button className="link tc" onClick={()=>gotoFrame(c.start+b.f)}>F {b.f}</button></div>
  </>}
  <div className="between"><strong>属性值</strong><Select label="动画属性" value={prop} onChange={v=>K(v as typeof prop)} items={Object.entries(fields).filter(([k])=>c.type!=='audio'||k==='db').map(([k,v])=>[k,v[0]])}/></div>
  <Slide label={title} v={key[prop]} scale={scale} step={step} min={min} max={max} unit={unit} on={v=>keyPatch(c,{[prop]:v},'调整动画值')} preview={v=>setDraft(previewPatch(c,{[prop]:v}))}/>
  {keys.length>0&&<div className="between"><small>{keys.length} 个关键帧</small>
   <button className="link" onClick={()=>{const {f,ease,arcs,anchors,...value}=key;void edit('清除关键帧',{op:'set',id:c.id,patch:{...value,keys:[]}})}}>保留当前值并清除</button></div>}
 </div>
}
