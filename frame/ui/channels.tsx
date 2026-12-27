import React,{useEffect,useRef,useState} from 'react'
import {AudioLines,Play,Square,LoaderCircle,AudioWaveform,Split} from 'lucide-react'
import {canSplit51,streamInfo,channelName,channelTitle,type ChannelChoice,type ChannelRequest} from '../core/channels'
import {type Asset,type Clip,findClip,active,mediaBy,clamp,sizeLabel,tc,frameAt} from '../core/model'
import {mixerNames} from '../core/sound'
import {Icon,Button,Modal,Select,NumberBox,Footer,Switch} from './common'
import {useProject,use,state,set,run,call,fail,popup,close} from './store'
import {clock} from './clock'
import './channels.css'
type Row=ChannelChoice&{enabled:boolean;key:string}
const make=(a:Asset,i:number,ch:number,enabled=true):Row=>{
 const m=streamInfo(a)[i]
 return {stream:i,channel:ch,assign51:ch>=0&&canSplit51(m),enabled,name:channelTitle(m,i,ch),role:'source',muted:false,pan:m.channels===2?ch===0?-1:ch===1?1:0:0,key:i+'-'+ch}
}
export function ChannelsDialog({data}:{data:{id?:string;asset?:string}}){
 const p=useProject(),s=active(p),hit=findClip(s,data.id),a=mediaBy(p,hit?.c.asset||data.asset)
 if(!a?.audio||data.id&&(!hit||hit.c.locked||hit.track.locked||hit.c.freeze))return <Modal title="音轨与声道">请选择未锁定、带有音频的片段或素材。</Modal>
 return <Channels key={a.id} a={a} c={hit?.c}/>
}
function Channels({a,c}:{a:Asset;c?:Clip}){
 const p=useProject(),s=active(p),streams=streamInfo(a)
 const [rows,R]=useState(()=>streams.map((m,i)=>make(a,i,-1,i<32))),[bin,B]=useState(!c),[link,L]=useState(true),[mute,M]=useState(true)
 const [busy,Q]=useState(false),[playing,P]=useState(''),[loading,W]=useState(false)
 const initial=c?clamp(frameAt(c,clamp(clock.frame,c.start,c.start+c.len-1),s.fps),0,a.duration):0
 const [time,T]=useState(initial)
 const [revision]=useState(p.revision)
 const stale=revision!==p.revision,abort=useRef(0),audio=useRef<AudioContext|null>(null),player=useRef<AudioBufferSourceNode|null>(null)
 const selected=rows.filter(r=>r.enabled)
 const seconds=c?c.len*c.speed/s.fps:a.duration
 const size=selected.reduce((n,r)=>n+(r.channel<0?Math.min(2,streams[r.stream].channels):1)*seconds*144000,0)
 const over=selected.length>32||!bin&&selected.length+s.tracks.length>128
 const update=(i:string,patch:Partial<Row>)=>R(rows=>rows.map(r=>r.key===i?{...r,...patch}:r))
 const toggle=(n:number,split:boolean)=>{
   stop()
   const next=split?[make(a,n,-1)]:Array.from({length:streams[n].channels},(_,i)=>make(a,n,i,i<32))
   R([...rows.filter(r=>r.stream<n),...next,...rows.filter(r=>r.stream>n)])
 }
 const stop=()=>{
  ++abort.current
  const old=player.current
  if(old){old.onended=null;old.stop();old.disconnect();player.current=null}
  if(loading)void run('stop-channel-sample')
  P('');W(false)
 }
 useEffect(()=>()=>{++abort.current;void run('stop-channel-sample');if(audio.current)void audio.current.close()},[])
 const listen=async(r:Row)=>{
   stop()
   if(r.key===playing)return
   const token=++abort.current
   try{
     const ctx=audio.current??=new AudioContext({sampleRate:32000})
     P(r.key);W(true)
     await ctx.resume()
     if(token!==abort.current)return
     const buf=await call<ArrayBuffer>('channel-sample',{asset:a.id,stream:r.stream,channel:r.channel,time})
     if(token!==abort.current)return
     const values=new Float32Array(buf),count=Math.floor(values.length/2)
     const decoded=ctx.createBuffer(2,count,32000),l=decoded.getChannelData(0),right=decoded.getChannelData(1)
     const scale=state.mute?0:Math.min(1,state.volume)
     for(let i=0;i<count;i++){
       const fade=scale*Math.min(1,i/160,(count-1-i)/280)
       l[i]=values[2*i]*fade;right[i]=values[2*i+1]*fade
     }
     const source=player.current=ctx.createBufferSource()
     source.buffer=decoded;source.connect(ctx.destination)
     source.onended=()=>{if(abort.current===token){source.disconnect();player.current=null;P('')}}
     W(false);source.start()
   }catch(e){if(token===abort.current){P('');W(false);fail(e)}}
 }
 async function submit(){
   stop();Q(true)
   const request:ChannelRequest={id:c?.id||'',asset:a.id,at:clock.frame,choices:selected.map(({key,enabled,...r})=>r),bin,link:!!c&&link,mute:!!c&&mute}
   const id=await run('channels',{revision,sequence:s.id,request})
   Q(false)
   if(id)popup('tasks',{id})
 }
 return <Modal title="音轨与声道" wide="xl channels-box" heading={<small className="ellipsis">{a.name}</small>} footer={<Footer busy={busy} ok={bin?'提取到素材库':'添加独立音轨'} onOK={submit} disabled={over||stale||selected.length===0||busy} left={<><small className={over||stale?'red':''}>{stale?'工程已变化，请重新打开。':over?'超过单次提取上限或轨道容量。':'已选 '+selected.length+' 路 · 原始采样约 '+sizeLabel(size)}</small><span className="grow"/></>}/>}>
  <div className="ch-bar">
   <div className="row"><AudioLines className="accent" size={17}/><strong>{streams.length} 条内嵌音轨</strong><small>{c?'按所选片段范围提取':'提取完整原片'}　{seconds.toFixed(2)} 秒</small><span className="grow"/><button className="link" onClick={()=>R(rows.map(r=>({...r,enabled:true})))}>全选</button><button className="link" onClick={()=>R(rows.map(r=>({...r,enabled:false})))}>清空</button></div>
   <div className="row"><small>试听起点</small><time className="tc">{time.toFixed(2)} s</time><input className="grow" type="range" value={time} aria-label="原片试听起点" min={0} max={Math.max(0,a.duration-.02)} step=".05" onChange={e=>{stop();T(+e.target.value)}}/><small>{state.mute||!state.volume?'监听已静音':'每次试听最多 8 秒'}</small></div>
  </div>
  <div className="ch-list scroll">
   {streams.map((m,i)=>{
     const selected=rows.filter(r=>r.stream===i),split=selected.length>1
     return <section key={i}>
      <div className="row ch-head"><span>A{i+1}</span><b className="ellipsis">{m.name||'音轨 '+(i+1)}{m.language?' · '+m.language:''}</b><small>{m.codec.toUpperCase()}　{m.channels} 声道　{m.rate} Hz　{Math.abs(m.offset)>.001?'起点 '+m.offset.toFixed(3)+' 秒':''}</small><span className="grow"/>
       {canSplit51(m)&&split&&!bin&&<Switch checked={selected.some(r=>r.assign51)} onChange={v=>R(rows.map(r=>r.stream===i?{...r,assign51:v}:r))}>保留 5.1 方位</Switch>}
       {m.channels>1&&<Button icon={Split} className="smol" onClick={()=>toggle(i,split)}>{split?'合为一轨':canSplit51(m)?'拆分 5.1 声道':'拆分声道'}</Button>}</div>
      {selected.map(r=><div key={r.key} className={'ch-item'+(r.enabled?'':' off')}>
       <label className="row"><input type="checkbox" aria-label={'选择 '+r.name} checked={r.enabled} onChange={e=>update(r.key,{enabled:e.target.checked})}/><span>{channelName(m,r.channel)}</span></label>
       <Icon icon={r.key===playing?loading?LoaderCircle:Square:Play} className={r.key===playing&&loading?'spin':''} active={r.key===playing} title={r.key===playing?'停止试听':'试听 '+r.name} onClick={()=>listen(r)} size={15}/>
       <input aria-label={'音轨名称 '+r.key} type="text" value={r.name} maxLength={80} disabled={!r.enabled} onChange={e=>update(r.key,{name:e.target.value})}/>
       <Select label={'音轨用途 '+r.key} value={r.role||'source'} items={Object.entries(mixerNames)} disabled={bin||!r.enabled} onChange={v=>update(r.key,{role:v as Row['role']})}/>
       <div className="row ch-pan"><small>声像</small><NumberBox min={-100} max={100} step={1} unit="%" disabled={bin||!r.enabled} label={'声像 '+r.key} value={(r.pan||0)*100} onChange={n=>update(r.key,{pan:n/100})}/></div>
       <Switch disabled={bin||!r.enabled} checked={!r.muted} onChange={v=>update(r.key,{muted:!v})}>启用</Switch>
      </div>)}
     </section>
   })}
  </div>
  <div className="ch-options row"><Switch checked={bin} onChange={B}>仅加入素材库</Switch>{c&&<><Switch checked={link} disabled={bin} onChange={L}>与原片组合</Switch><Switch checked={mute} disabled={bin} onChange={M}>静音原片，避免叠音</Switch></>}<span className="grow"/><small>48 kHz · 24 位 FLAC</small></div>
  <small className="ch-note">试听原始声道，不经过混音台。{bin?'可在素材库单独使用。':c?'新增音轨与当前片段的起点、长度和速度保持一致。':'新音轨起点为 '+tc(clock.frame,s.fps)+'。'}{mixerNames.voice}轨可以触发其他音轨的自动避让。</small>
 </Modal>
}
