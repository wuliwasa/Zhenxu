
import React,{useState,useRef,useEffect,useMemo} from 'react'
import {AudioLines,Check,Pause,Play,Power,ArrowUp,ArrowDown,Plus,Volume2,Trash2,Undo2,Redo2,RotateCcw,Headphones,ChevronsRight} from 'lucide-react'
import {type Track,clamp,tc,uid} from '../core/model'
import {rackSpecs,type Rack,type AudioKind,type Insert,insert,filters,soundPresets} from '../core/rack'
import {useSeq,use,edit,state,set,toast,close} from './store'
import {spectrum,rackPreview,prepareRack} from './audio'
import {Button,Icon,Modal,Select,Switch,NumberBox,Empty} from './common'
import {clock,useSpeed,useFrame} from './clock'
import {Meter} from './mixer'
import './rack.css'

function Listen({t}:{t:Track}){
 const rate=useSpeed(),frame=useFrame(),solo=use('solo')
 const first=t.clips.find(c=>!c.muted&&!c.freeze)?.start||0
 const play=async()=>{
   if(rate){clock.stop();return}
   if(!await prepareRack())return
   if(!t.clips.some(c=>!c.muted&&c.start+c.len>frame))clock.seek(first)
   clock.play()
 }
 return <div className="rack-listen row"><Button icon={rate?Pause:Play} onClick={play}>{rate?'暂停':'试听'}</Button>
   <Icon icon={RotateCcw} title="回到首段" onClick={()=>clock.seek(first)}/><time>{tc(frame,clock.fps)}</time>
   <Switch checked={solo.length===1&&solo[0]===t.id} onChange={v=>{set({solo:v?[t.id]:[]});clock.paint()}}>独听</Switch>
   <div className="grow"><Meter id={t.id} horizontal/></div>
 </div>
}
function Response({rack}:{rack:Rack}){
 const canvas=useRef<HTMLCanvasElement>(null)
 useEffect(()=>{
   const el=canvas.current!,g=el.getContext('2d')!
   const w=el.width,h=el.height
   const x=(v:number)=>64+(w-90)*Math.log(v/20)/Math.log(1000)
   const y=(db:number)=>17+(h-63)*(.5-db/48)
   const sections=rack.off?[]:rack.effects.flatMap(x=>x.off?[]:filters(x))
   const bins=Array.from({length:380},(_,i)=>{
     const hz=20*Math.pow(1000,i/379),a=Math.PI*2*hz/48000,c=Math.cos(a),s=Math.sin(a)
     const power=(l:number,m:number,n:number)=>Math.max(1e-15,Math.pow(l+c*m+(c*c-s*s)*n,2)+Math.pow(s*m+2*c*s*n,2))
     const y0=sections.reduce((n,[l,m,n1,r,p,q])=>n+10*Math.log10(power(l,m,n1)/power(r,p,q)),0)
     return {u:x(hz),value:y(clamp(y0,-24,24)),index:Math.min(2047,Math.round(hz*4096/48000))}
   })
   let raf=0,last=0
   const draw=(time:number)=>{
     raf=requestAnimationFrame(draw)
     if(time-last<55)return
     last=time;g.clearRect(0,0,w,h)
     g.lineWidth=1;g.textAlign='center';g.textBaseline='middle';g.font='21px Consolas'
     const grid=(a:number,b:number,c:number,d:number)=>{g.beginPath();g.moveTo(a,b);g.lineTo(c,d);g.stroke()}
     for(const hz of [20,50,100,200,500,1000,2000,5000,10000,20000]){
       const u=x(hz);g.strokeStyle='#293039';g.fillStyle='#95a0a9'
       grid(u,17,u,h-46);g.fillText(hz>=1000?(hz/1000+'k'):hz+'',u,h-19)
     }
     for(const db of [-24,-12,0,12,24]){
       const v=y(db);g.strokeStyle=db?'#293039':'#43515c';g.fillStyle='#95a0a9'
       grid(64,v,w-26,v);g.fillText((db>0?'+':'')+db,30,v)
     }
     const freq=spectrum()
     if(freq&&clock.playing){
       g.beginPath();g.moveTo(64,h-46)
       for(const b of bins)g.lineTo(b.u,h-46-(h-63)*clamp(1+freq[b.index]/90,0,1))
       g.lineTo(w-26,h-46);g.closePath()
       const grad=g.createLinearGradient(0,0,0,h)
       grad.addColorStop(0,'#5986cbbc');grad.addColorStop(1,'#20395580')
       g.fillStyle=grad;g.fill()
     }
     g.beginPath();for(const [i,b] of bins.entries())if(!i)g.moveTo(b.u,b.value);else g.lineTo(b.u,b.value)
     g.lineWidth=3.5;g.strokeStyle=rack.off?'#70777b':'#6de4c2';g.stroke()
   }
   raf=requestAnimationFrame(draw)
   return ()=>cancelAnimationFrame(raf)
 },[rack])
 return <canvas className="rack-response" width={1024} height={280} aria-label="频率响应与总线频谱" ref={canvas}/>
}
export function RackDialog({id}:{id:string}){
 const s=useSeq(),t=s.tracks.find(t=>t.id===id)
 const [rack,V]=useState<Rack>(()=>structuredClone(t?.rack||{effects:[]})),[idx,I]=useState(0)
 const [kind,K]=useState<AudioKind>('peak'),[busy,B]=useState(false)
 const old=useRef({solo:state.solo,frame:clock.frame,revision:state.snap?.project.revision})
 const [history,H]=useState<{undo:Rack[];redo:Rack[]}>({undo:[],redo:[]})
 const drag=useRef<Rack|null>(null)
 useEffect(()=>{
    rackPreview.set(id,rack);clock.paint()
 },[id,rack])
 useEffect(()=>()=>{rackPreview.delete(id);clock.stop();set({solo:old.current.solo});clock.seek(old.current.frame)},[id])
 if(!t)return <Modal title="音频效果链"><Empty title="轨道已移除"/></Modal>
 const list=rack.effects
 const selected=list[idx]
 const apply=(to:Rack,from=rack)=>{
    if(from!==to)H({undo:[...history.undo.slice(-69),from],redo:[]})
    V(to);I(Math.max(0,Math.min(to.effects.length-1,idx)))
 }
 const historyStep=(redo=false)=>{
    const next=(redo?history.redo:history.undo).at(-1)
    if(!next)return
    H(redo?{redo:history.redo.slice(0,-1),undo:[...history.undo,rack]}:{undo:history.undo.slice(0,-1),redo:[...history.redo,rack]})
    V(next);I(clamp(idx,0,Math.max(0,next.effects.length-1)))
 }
 const move=(offset:number)=>{
   const fx=[...list];fx.splice(idx+offset,0,...fx.splice(idx,1));apply({...rack,effects:fx});I(idx+offset)
 }
 const update=(i:number,patch:Partial<Insert>)=>({...rack,effects:list.map((v,j)=>i===j?{...v,...patch}:v)})
 const finish=()=>{if(drag.current){const from=drag.current;drag.current=null;apply(rack,from)}}
 const param=(k:number,v:number)=>update(idx,{v:selected.v.map((n,j)=>k===j?v:n)})
 const save=async()=>{
    if(old.current.revision!==state.snap?.project.revision){toast('工程已更新。请关闭效果链后重新打开，保留对方的改动。',true);return}
    clock.stop();B(true)
    try{if(await edit('音频效果链 · '+t.name,{op:'track',id,patch:{rack:list.length?rack:undefined}}))close()}finally{B(false)}
 }
 return <Modal title="音频效果链" wide="rack-dialog" heading={<><span className="ellipsis">{t.name}</span>
   <Icon title="撤销参数" icon={Undo2} disabled={!history.undo.length} onClick={()=>historyStep()}/><Icon title="重做参数" icon={Redo2} disabled={!history.redo.length} onClick={()=>historyStep(true)}/></>}
   footer={<><Listen t={t}/><span className="grow"/><Button onClick={close}>取消</Button><Button className="primary" icon={Check} disabled={busy||t.locked} onClick={save}>应用效果链</Button></>}>
   <div className="rack-grid">
     <aside className="rack-left">
       <div className="between"><b>处理顺序　{list.length} / 12</b><Switch checked={!!rack.off} onChange={off=>apply({...rack,off})}>全部旁通</Switch></div>
       <div className="row"><Select label="音频处理器" items={Object.entries(rackSpecs).map(([k,d])=>[k,d.label])} value={kind} className="grow" onChange={v=>K(v as AudioKind)}/><Button icon={Plus} disabled={list.length>=12} onClick={()=>{apply({effects:[...list,insert(kind)]});I(list.length)}}>添加</Button></div>
       <div className="scroll rack-list">
        {!list.length&&<Empty icon={AudioLines} title="还没有处理器">添加单项效果，或选择下方预设。</Empty>}
        {list.map((fx,i)=><div key={i} className={'rack-slot'+(idx===i?' current':'')+(fx.off?' off':'')}>
           <Icon icon={Power} title={(fx.off?'启用':'旁通')+rackSpecs[fx.kind].label} active={!fx.off} onClick={()=>apply(update(i,{off:!fx.off}))}/>
           <button className="grow ellipsis" onClick={()=>I(i)}><small>{(i+1).toString().padStart(2,'0')}</small>{rackSpecs[fx.kind].label}</button>
           <Icon icon={Trash2} size={14} title="移除此效果" onClick={()=>apply({...rack,effects:list.filter((_,j)=>i!==j)})}/>
        </div>)}
       </div>
       <div className="row rack-ops"><Icon icon={ArrowUp} title="提前处理" disabled={idx<=0} onClick={()=>move(-1)}/><Icon icon={ArrowDown} title="延后处理" disabled={idx>=list.length-1} onClick={()=>move(1)}/><span className="grow"/><button className="link" disabled={!list.length} onClick={()=>apply({effects:[]})}>全部移除</button></div>
       <small>套用预设会替换列表，可撤销</small>
       <div className="row wrap">{soundPresets.map(p=><Button key={p.label} className="smol" onClick={()=>{apply({effects:structuredClone(p.effects)});I(0)}}>{p.label}</Button>)}</div>
     </aside>
     <section className="rack-right scroll">
       <div className="between"><strong>均衡响应 · dB</strong><small>主输出频谱　20 Hz – 20 kHz</small></div>
       <Response rack={rack}/>
       {selected?<div key={idx+selected.kind} className="rack-config">
         <div className="between"><strong>{rackSpecs[selected.kind].label}</strong><button className="link" onClick={()=>apply(update(idx,insert(selected.kind)))}>恢复默认</button></div>
         <small>{rackSpecs[selected.kind].help}</small>
         {rackSpecs[selected.kind].params.map(([name,def,min,max,unit,step],k)=>{
             const value=selected.v[k],log=unit==='Hz'&&max>1000
             return <div key={k} className="rack-param">
              <span>{name}</span>
              <input aria-label={name+'滑杆'} type="range" min={log?0:min} max={log?1:max} step={log?.0005:step} value={log?Math.log(value/min)/Math.log(max/min):value}
                onDoubleClick={()=>apply(param(k,def))} onChange={e=>{if(!drag.current)drag.current=rack;const raw=Number(e.target.value);V(param(k,clamp(log?Math.round(min*Math.pow(max/min,raw)):raw,min,max)))}} onKeyUp={finish} onPointerUp={finish} onPointerCancel={finish} onBlur={finish}/>
              <NumberBox label={name} digits={step<1?2:0} value={value} min={min} max={max} unit={unit} step={step} onChange={v=>apply(param(k,v))}/>
             </div>
         })}
       </div>:<p className="subtle">按从上到下的顺序处理。监听和导出使用同一套音频效果，后面再经过通道均衡、推子和总线。</p>}
     </section>
   </div>
 </Modal>
}
