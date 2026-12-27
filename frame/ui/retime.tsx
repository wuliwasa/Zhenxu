
import React,{useState,useRef,useEffect} from 'react'
import {Trash2,Plus,RotateCcw,Gauge,AudioLines,Rewind,ArrowRight,LoaderCircle} from 'lucide-react'
import {type Clip,type Asset,active,clamp,findClip,mediaBy,tc} from '../core/model'
import {interpolation,type Interpolation,type SpeedPoint,originalRange,area,speedAt,speedPresets,combinedRate,makeWarp,cameraTime} from '../core/retime'
import {call,run,useProject,close,popup,use,toast} from './store'
import {Icon,Button,Modal,Footer,Field,Select,NumberBox,Switch,drag} from './common'
import './retime.css'
const W=582,H=238,L=39,R=17,T=16,B=24,P=W-L-R,Q=H-T-B
const y=(v:number)=>T+Q*(1-Math.log2(v*10)/Math.log2(80))
const px=(v:number)=>L+P*v
const pct=(n:number)=>Math.round(n*1000)/10+'%'
const sec=(n:number)=>n.toFixed(3)+' s'
export function WarpDialog({id}:{id:string}){
 const p=useProject(),s=active(p),hit=findClip(s,id),c=hit?.c,a=mediaBy(p,c?.asset)
 if(!a||!c||a.kind==='image'||c.freeze)return <Modal title="变速">请先选择视频或音频片段。</Modal>
 return <WarpEditor key={c.id+'-'+a.id} c={c} a={a}/>
}
function WarpEditor({c,a}:{c:Clip;a:Asset}){
 const p=useProject(),s=active(p),orig=originalRange(p,c,s.fps)
 const [takeRate]=useState(c.speed!==1&&orig.curve.every(k=>k[1]*c.speed>=.1&&k[1]*c.speed<=8))
 const [initial]=useState(p.revision),[curve,C]=useState(()=>takeRate?combinedRate(orig.curve,c.speed):orig.curve),[idx,I]=useState(0)
 const [method,M]=useState<Interpolation>(orig.method),[pitch,Z]=useState(orig.pitch)
 const [reverse,V]=useState(orig.reverse),[ripple,D]=useState(true),[busy,F]=useState(false)
 const [pos,S]=useState(0),[thumb,A]=useState('')
 const graph=useRef<SVGSVGElement>(null)
 const {source,warp,len}=makeWarp(p,c,s.fps,{curve,reverse,method,pitch,ripple,takeRate})
 const at=cameraTime({warp} as Asset,pos*warp.seconds)
 const x=curve[idx][0],v=curve[idx][1]
 useEffect(()=>{
  if(source.kind!=='video')return
  let stop=false
  const tt=setTimeout(()=>{call('catalog-thumb',{id:source.id,point:at}).then(d=>{if(!stop)A(d||'')}).catch(()=>{})},80)
  return ()=>{stop=true;clearTimeout(tt)}
 },[at,source.id])
 const locked=idx===0||idx===curve.length-1
 const anchor=(i:number)=>{I(i);S(curve[i][0])}
 const move=(i:number,x:number,v:number)=>{
  const nx=i===0||i===curve.length-1?curve[i][0]:clamp(x,curve[i-1][0]+.001,curve[i+1][0]-.001)
  C(curve.map((k,j)=>i===j?[nx,clamp(v,.1,8)]:k));S(nx)
 }
 const coords=(e:{clientX:number;clientY:number})=>{
  const r=graph.current!.getBoundingClientRect()
  const x=clamp(((e.clientX-r.left)/r.width*W-L)/P,0,1),y=clamp(((e.clientY-r.top)/r.height*H-T)/Q,0,1)
  return {x:Math.round(x*1000)/1000,v:Math.round(10*80**(1-y))/100}
 }
 const insert=(q?:{x:number;v:number})=>{
  if(curve.length>=16)return
  if(!q){
   const i=idx===curve.length-1?idx-1:idx
   const t=(curve[i][0]+curve[i+1][0])/2
   q={x:t,v:speedAt(curve,t)}
  }
  if(curve.some(k=>Math.abs(k[0]-q!.x)<.002)){toast('请在两个点中间添加',true);return}
  const i=curve.findIndex(z=>z[0]>q!.x)
  const next=[...curve];next.splice(i,0,[q.x,q.v]);C(next);I(i);S(q.x)
 }
 const remove=()=>{if(!locked){C(curve.filter((z,i)=>i!==idx));anchor(idx-1)}}
 const apply=async(reset=false)=>{
   F(true)
   const id=await run<string>('retime',{project:p.id,revision:initial,clip:c.id,options:{curve,reverse,method,pitch,ripple,takeRate,reset}})
   if(id)popup('tasks',{id});else F(false)
 }
 const path=Array.from(new Set([...Array.from({length:146},(_,i)=>i/145),...curve.map(z=>z[0])])).sort((a,b)=>a-b).map(t=>px(t)+','+y(speedAt(curve,t))).join(' ')
 const stale=initial!==p.revision
 return <Modal title="曲线变速与倒放" wide="warp-modal" heading={<span className="cut-name">{source.name}</span>}
  footer={<Footer onOK={()=>apply()} disabled={stale} ok="应用到片段" busy={busy} left={a.warp?<Button icon={RotateCcw} onClick={()=>apply(true)} disabled={stale||busy}>恢复原片</Button>:<small>原片保留，变速副本保存在工程目录</small>}/>}>
 <div className="warp-layout">
  <section>
   <div className="row tight wrap">{Object.entries(speedPresets).map(([name,q])=><Button key={name} className={'smol '+(JSON.stringify(q)===JSON.stringify(curve)?'sub':'')} onClick={()=>{C(q);I(0);S(0)}}>{name}</Button>)}</div>
   <svg className="warp-graph" ref={graph} viewBox={`0 0 ${W} ${H}`} onDoubleClick={e=>insert(coords(e))} onPointerDown={e=>{
     S(coords(e).x);drag(e,m=>S(coords(m).x))
   }}>
    <defs><linearGradient id="warp-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#67e5c4" stopOpacity=".28"/><stop offset="100%" stopColor="#67e5c4" stopOpacity=".015"/></linearGradient></defs>
    {[.1,.25,.5,1,2,4,8].map(n=><g key={n}><text x={L-8} textAnchor="end" y={y(n)+4}>{n}×</text><line x1={L} x2={W-R} y1={y(n)} y2={y(n)} stroke={n===1?'#70868d':'#293036'}/></g>)}
    {[0,.25,.5,.75,1].map(t=><g key={t}><text x={px(t)} textAnchor="middle" y={H-6}>{(len*t/s.fps).toFixed(2)}</text><line x1={px(t)} x2={px(t)} y1={T} y2={H-B} stroke="#30383e" strokeDasharray="2 3"/></g>)}
    <polygon points={L+','+(H-B)+' '+path+' '+(W-R)+','+(H-B)} fill="url(#warp-fill)"/>
    <polyline fill="none" stroke="var(--mint)" strokeWidth={2} points={path}/>
    <line x1={px(pos)} x2={px(pos)} y1={T-7} y2={H-B} stroke="#ffd299"/>
    {curve.map(([x,yv],i)=><circle key={i} cx={px(x)} cy={y(yv)} r={i===idx?6.8:5} stroke="#12171b" strokeWidth="2" fill={idx===i?'#ffca87':'#70f3cf'} onDoubleClick={e=>e.stopPropagation()} onPointerDown={e=>{
      e.stopPropagation();anchor(i)
      drag(e,m=>{const t=coords(m);move(i,t.x,t.v)},undefined,'grabbing')
    }}/>)}
   </svg>
   <div className="row tight warp-numbers"><small>点 {idx+1} / {curve.length}</small><span>位置</span><NumberBox label="变速点位置" value={x*100} min={0} max={100} disabled={locked} digits={2} onChange={n=>move(idx,n/100,v)} unit="%"/><span>速度</span><NumberBox label="变速点速度" value={v} min={.1} max={8} step={.05} onChange={n=>move(idx,x,n)} unit="×"/>
    <div className="grow"/><Button icon={Plus} className="smol" onClick={()=>insert()} disabled={curve.length>=16}>加点</Button><Icon icon={Trash2} title="删除变速点" onClick={remove} disabled={locked}/>
   </div>
   <div className="row tight warp-rate"><small>整段</small>{[.25,.5,.75,1,1.5,2,4].map(n=><Button key={n} className={'smol '+(curve.every(x=>x[1]===n)?'sub':'')} onClick={()=>{C([[0,n],[1,n]]);I(0);S(0)}}>{n}×</Button>)}</div>
   <small>双击图表加点，拖动圆点调速。橙线可左右拖动查看对应的原帧。</small>
  </section>
  <aside>
   <div className="warp-still">{source.kind==='audio'?<AudioLines size={32}/>:thumb?<img src={thumb} alt="变速原帧"/>:<LoaderCircle className="spin"/>}</div>
   <div className="row"><small>原片 {sec(at)}</small><span className="grow"/><b>{speedAt(curve,pos).toFixed(2)}×</b></div>
   <div className="warp-length"><small>时长</small>{sec(c.len/s.fps)}<ArrowRight size={13}/><strong>{sec(len/s.fps)}</strong></div>
   {source.kind==='video'&&<Field label="画面补帧"><Select label="补帧方式" items={Object.entries(interpolation)} value={method} onChange={v=>M(v as Interpolation)}/></Field>}
   {source.audio&&<Switch checked={pitch} onChange={Z}>保持原声音高</Switch>}
   <Switch checked={reverse} onChange={V}>倒放画面与原声</Switch>
   <Switch checked={ripple} onChange={D}>联动本轨后续片段</Switch>
   <small>{takeRate?'已计入原有倍速。':c.speed!==1?'叠加已有的 '+c.speed+'× 匀速。':''}{source.audio?(pitch?'尽量保持音高，极端速度请试听。':'音高随曲线改变。'):''}{method.startsWith('flow')?'双向光流补帧，遮挡边界请复查。':method==='blend'?'混合相邻帧，运动处可能出现重影。':''}{ripple?'其他轨道保持原位。':'变长时可能重叠。'}</small>
  </aside>
 </div>
 {stale&&<p className="red">工程已有修改，请重新打开曲线面板。</p>}
 </Modal>
}
