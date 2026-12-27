
import React,{useEffect,useRef,useState} from 'react'
import {SlidersVertical,AudioLines,Orbit,Mic2,Headphones,AudioWaveform,PanelBottom,Lock,Volume2,VolumeX,Music,Settings2,RotateCcw,Plus,ChevronRight,Download,FileAudio,Scissors,ChartNoAxesColumn} from 'lucide-react'
import {active,clamp,lengthOf,findClip,tc,type Track,type Sequence,type Clip} from '../core/model'
import {hasField} from '../core/spatial'
import {mixOf,mix0,presets,mixerNames,type Mixer,audible,speakRanges} from '../core/sound'
import {use,useProject,useSeq,state,edit,popup,set,toast,run,focus} from './store'
import {Button,NumberBox,Icon,Select,Tabs,Switch} from './common'
import {Fold,Slide} from './inspector'
import {mixDraft,readMeter,spectrum} from './audio'
import {clock} from './clock'
import './mixer.css'
const setMix=(t:Track,patch:Partial<Mixer>)=>edit('调整 '+t.name+' 混音',{op:'track',id:t.id,patch:{mix:{...mixOf(t),...patch}}})
const setDb=(db:number,t?:Track)=>edit('调整'+(t?t.name:'总线')+'音量',t?{op:'track',id:t.id,patch:{db}}:{op:'sequence',patch:{masterDb:db}})
const mute=(t:Track)=>edit(t.muted?'恢复声音':'轨道静音',{op:'track',id:t.id,patch:{muted:!t.muted}})
function solo(t?:Track){
 const solo=!t?[]:state.solo.includes(t.id)?state.solo.filter(x=>x!==t.id):[...state.solo,t.id]
 set({solo});clock.paint()
}
const names=(s:Sequence)=>s.tracks.filter(t=>t.type!=='text')
const chip=(t:Track)=>({voice:'#7ce1c0',music:'#9c99ff',source:'#78bff4',foley:'#f6b069'})[mixOf(t).role]
const channel=(t:Track)=>set({channel:t.id})
const draft=(id:string,data?:{mix?:Mixer;db?:number})=>{if(data)mixDraft[id]=data;else delete mixDraft[id];clock.paint()}
export function Meter({id,horizontal=false,large=false}:{id:string;horizontal?:boolean;large?:boolean}){
 const ref=useRef<HTMLCanvasElement>(null),readout=useRef<HTMLSpanElement>(null)
 useEffect(()=>{
   const canvas=ref.current!,g=canvas.getContext('2d')!
   const smooth=[-72,-72],top=[-72,-72]
   let saved=-72,next=0,raf=0,hold=0
   const peak=(db:number)=>Math.pow(clamp((db+60)/60,0,1),1.65)
   const update=(tm:number)=>{
     raf=requestAnimationFrame(update)
     if(tm<next||!canvas.clientWidth)return
     next=tm+35
     const w=canvas.width,h=canvas.height,extent=horizontal?w:h
     const values=readMeter(id)
     g.clearRect(0,0,w,h)
     const gradient=g.createLinearGradient(0,h,horizontal?w:0,horizontal?h:0)
     gradient.addColorStop(0,'#1b916c');gradient.addColorStop(.52,'#58efbd');gradient.addColorStop(.76,'#9beba4')
     gradient.addColorStop(.85,'#ffbd6f');gradient.addColorStop(1,'#ff6666')
     for(let i=0;i<2;i++){
       const c=horizontal?h/2:w/2
       const y=c*i,n=c-2
       smooth[i]=Math.max(values[i],smooth[i]-3.5);top[i]=Math.max(values[i],top[i]-.38)
       const bar=peak(smooth[i])*extent,marker=peak(top[i])*extent
       g.fillStyle='#0c1114'
       if(horizontal)g.fillRect(0,y,extent,n);else g.fillRect(y,0,n,extent)
       g.fillStyle=gradient
       if(horizontal)g.fillRect(0,y,bar,n);else g.fillRect(y,extent-bar,n,bar)
       if(marker>0){g.fillStyle=top[i]>-.5?'#ff8b7b':'#b5efde';if(horizontal)g.fillRect(marker-2,y,2,n);else g.fillRect(y,extent-marker,n,2)}
     }
     g.fillStyle='#121719aa'
     for(let i=0;i<extent;i+=horizontal?9:7)if(horizontal)g.fillRect(i,0,1,h);else g.fillRect(0,i,w,1)
     const max=Math.max(...values)
     if(max>saved||tm>hold){saved=max;hold=tm+700}
     if(readout.current){readout.current.textContent=saved<=-60?'−∞':saved.toFixed(1);readout.current.style.color=saved>-.5?'#ff8c86':''}
   }
   raf=requestAnimationFrame(update)
   return ()=>cancelAnimationFrame(raf)
 },[id,horizontal])
 return <div className={'meter '+(horizontal?'across':'up')+(large?' big':'')}><canvas aria-label="立体声电平" width={horizontal?480:32} height={horizontal?28:450} ref={ref}/><span className="tc" ref={readout}>−∞</span></div>
}
function ChannelButtons({t}:{t:Track}){
 const ids=use('solo')
 return <div className="mute-solo">
   <button className={t.muted?'mute':''} aria-pressed={t.muted} title={t.name+' · 静音'} onClick={()=>mute(t)} disabled={t.locked}>M</button>
   <button className={ids.includes(t.id)?'solo':''} aria-pressed={ids.includes(t.id)} title={t.name+' · 独听，仅影响监听'} onClick={()=>solo(t)}>S</button>
 </div>
}
function Fader({v,t}:{v:number;t?:Track}){
 const [val,V]=useState(v)
 const ref=useRef<number|undefined>(undefined)
 useEffect(()=>{if(ref.current==null)V(v)},[v])
 const id=t?.id||'master'
 const finish=async()=>{
  const n=ref.current;if(n==null)return
  ref.current=undefined
  if(n!==v)await setDb(n,t)
  draft(id)
 }
 const move=(n:number)=>{ref.current=n;V(n);draft(id,{db:n})}
 const scale=(db:number)=>db>=-12?.5+(db+12)/60:(db+60)/96
 return <div className="strip-fader">
  <div className="fader-area">
    <div className="mix-ticks">{[18,12,6,0,-6,-12,-24,-36,-60].map(d=><span key={d} style={{bottom:(scale(d)*100)+'%'}} className={d===0?'accent':''}>{d===-60?'∞':d}</span>)}</div>
    <input className="vslide" title="双击恢复 0 dB" aria-label={(t?.name||'总线')+'推子'} disabled={t?.locked} type="range" min="0" max="1000" step={1} value={Math.round(scale(val)*1000)}
     onChange={e=>move(Math.round(((+e.target.value>=500?-12+(+e.target.value-500)*.06:-60+(+e.target.value*.096)))*10)/10)} onPointerCancel={finish} onPointerUp={finish} onKeyUp={finish} onBlur={finish} onDoubleClick={()=>{move(0);void finish()}}/>
    <Meter id={id}/>
  </div>
  <NumberBox disabled={t?.locked} label={(t?.name||'总线')+'电平'} value={val} min={-60} max={18} step={.1} unit="dB" onChange={n=>{if(!t?.locked)void setDb(n,t)}}/>
 </div>
}
function Bus({t}:{t?:Track}){
 const s=useSeq(),sel=use('channel'),id=t?.id||'master',mix=t?mixOf(t):mix0
 return <div className={'mix-strip'+(!t?' master':sel===t.id?' active':'')} style={{'--track':t?chip(t):'#eef6f8'} as React.CSSProperties} onPointerDown={()=>{if(t)channel(t)}}>
  <button className="bus-head" title={t?'编辑通道':'主输出'} onClick={()=>{if(t)channel(t)}}><span className="ellipsis">{t?.name||'主输出'}</span>{t?.automation&&<span className="ride-key" title="轨道自动化">◆</span>}{t?.locked&&<Lock size={10}/>}</button>
  {t?<><ChannelButtons t={t}/><div className="bus-pan"><span>L</span><input aria-label={t.name+'左右声像'} type="range" min={-100} max={100} step={1} key={mix.pan} defaultValue={100*mix.pan} disabled={t.locked}
     onChange={e=>{const pan=+e.target.value/100;draft(id,{mix:{...mix,pan}});e.currentTarget.dataset.pan=String(pan)}} onPointerUp={e=>{const pan=e.currentTarget.dataset.pan;if(pan!=null)void setMix(t,{pan:+pan}).then(()=>draft(id))}} onKeyUp={e=>{const pan=e.currentTarget.dataset.pan;if(pan!=null)void setMix(t,{pan:+pan}).then(()=>draft(id))}} onDoubleClick={()=>void setMix(t,{pan:0})}/><span>R</span></div></>:<div className="bus-total">立体声<br/>48 kHz</div>}
  <Fader v={t?t.db:s.masterDb} t={t}/>
 </div>
}
export function Console(){
 const s=useSeq()
 return <section className="panel mix-console"><div className="between mx-title"><strong><SlidersVertical size={15}/> 调音台</strong><span className="subtle">M 静音　S 独听　推子双击归零</span><span className="grow"/><Button className="smol" icon={PanelBottom} onClick={()=>set({console:false})}>返回时间线</Button></div>
 <div className="console-wrap"><div className="mix-strips scroll">{names(s).map(t=><Bus key={t.id} t={t}/>)}<button className="bus-add" title="添加音轨" onClick={()=>edit('添加音轨',{op:'newTrack',type:'audio',name:'音轨 '+(s.tracks.filter(t=>t.type==='audio').length+1)})}><Plus size={19}/>新音轨</button><Spectrum/></div>
 <Bus/></div></section>
}
function SpokenBus({t}:{t:Track}){
 const p=useProject(),s=useSeq()
 const busy=use('tasks').some(j=>j.kind==='duck'&&['running','queued'].includes(j.state))
 const action=(words:boolean)=>run('voice-activity',{project:p.id,revision:p.revision,track:t.id,words})
 const spans=React.useMemo(()=>speakRanges(p,{...s,tracks:[{...t,muted:false}]}),[p,s,t])
 const duration=lengthOf(s)
 const keys=t.dialogue?.some(x=>x.source==='words')
 return <div className="spoken-bus">
   <div className="between"><strong>{t.dialogue?'按分句避让':'整段触发避让'}</strong>{!!t.dialogue&&<button className="link" disabled={busy} onClick={()=>edit('恢复整段避让',{op:'track',id:t.id,patch:{dialogue:null}})}>恢复整段</button>}</div>
   {!!duration&&<svg role="img" aria-label="人声触发范围" viewBox="0 0 1000 24" preserveAspectRatio="none"><path d={spans.map(([a,b])=>`M${a*1000/duration} 0H${b*1000/duration}V24H${a*1000/duration}Z`).join('')}/></svg>}
   <small>{t.dialogue?(keys?'结合逐字时间':'按音量变化')+' · '+spans.length+' 段 · '+(spans.reduce((n,[a,b])=>n+b-a,0)/s.fps).toFixed(1)+' 秒':'用已有转写或音量分析，让配乐在停顿时回升。请在配乐轨设置避让量。'}</small>
   <div className="row wrap"><Button icon={AudioLines} className="smol" disabled={busy} onClick={()=>action(true)}>{busy?'正在分析':t.dialogue?'重新分析':'按分句避让'}</Button>{!!keys&&<button disabled={busy} className="link" onClick={()=>action(false)}>只按音量</button>}</div>
 </div>
}
function ChannelPanel({t}:{t:Track}){
 const mix=mixOf(t),p=useProject(),selected=use('focus')
 const src=t.clips.find(k=>selected.includes(k.id))||(t.clips.length===1?t.clips[0]:undefined)
 const asset=src&&p.media.find(a=>a.id===src.asset)
 const linked=src?.group&&(asset?.separated||src.muted&&p.media.some(a=>a.separated?.source===asset?.id))
 const slider=(k:Exclude<keyof Mixer,'role'>,label:string,min:number,max:number,unit:string,scale=1,step=.5)=><Slide label={label} v={k==='compression'?Math.max(1,mix[k]):mix[k]} min={min} max={max} unit={unit} scale={scale} step={step}
  on={async v=>{await setMix(t,{[k]:v});draft(t.id)}} preview={v=>draft(t.id,{mix:{...mix,[k]:v}})}/>
 return <>
 <div className="between"><strong className="ellipsis">{t.name}</strong><ChannelButtons t={t}/></div>
 <Meter id={t.id} horizontal/>
 {src&&!t.locked&&!src.locked&&!src.freeze&&asset?.audio&&<Button icon={AudioLines} onClick={()=>popup('isolation',{id:src.id})}>{linked?'原声与分轨':'人声与分轨'}</Button>}
 {t.locked?<div className="hint"><Lock size={16}/>请先在时间线解锁此轨道。</div>:<>
 <div className="between"><span>通道类型</span><Select label="通道类型" value={mix.role} items={Object.entries(mixerNames)} onChange={v=>setMix(t,{role:v as Mixer['role']})}/></div>
 <Slide label="增益" v={t.db} min={-60} max={18} unit="dB" step={.5} preview={db=>draft(t.id,{db})} on={async db=>{await setDb(db,t);draft(t.id)}}/>
 <Button icon={SlidersVertical} onClick={()=>popup('rack',{id:t.id})}>音频效果链{t.rack?.effects.length?' · '+(t.rack.off?'已旁通':t.rack.effects.length+' 项'):''}</Button>
 <Button icon={AudioWaveform} onClick={()=>popup('automation',{id:t.id})}>轨道自动化{t.automation?' · '+((t.automation.db?.length||0)+(t.automation.pan?.length||0))+' 个节点':''}</Button>
 {slider('pan','声像',-100,100,'%',100,1)}
 {mix.role==='voice'&&<SpokenBus t={t}/>}
 {mix.role!=='voice'&&slider('duck','避让',0,36,'dB')}
 {mix.role!=='voice'&&mix.duck>0&&<small>遇到人声时提前 120 ms 压低，结束后 320 ms 恢复。可在人声轨上启用分句避让。</small>}
 <div className="between"><span>均衡与动态</span><button className="link" onClick={()=>setMix(t,mix0)}>重置通道</button></div>
 {slider('lows','低频',-18,18,'dB')}{slider('mids','中频',-18,18,'dB')}{slider('highs','高频',-18,18,'dB')}
 {slider('highpass','低切',0,500,'Hz',1,1)}{slider('compression','压缩比',1,12,'∶1',1,.1)}
 <div className="row wrap">{presets.map(p=><Button key={p.label} className="smol" onClick={()=>setMix(t,p.data)}>{p.label}</Button>)}</div>
 </>}
 </>
}
export function MixPanel(){
 const s=useSeq(),p=useProject(),sel=use('channel'),ids=use('solo'),isConsole=use('console'),fold=use('foldAudio'),tracks=names(s)
 const t=tracks.find(t=>t.id===sel)||tracks.find(t=>audible(p,t))||tracks[0]
 useEffect(()=>()=>{for(const k of Object.keys(mixDraft))delete mixDraft[k]},[])
 return <aside className="panel audio-side">
  <div className="between mx-title"><strong><AudioLines size={16}/> 混音</strong><Tabs small items={[[ 'mix','调音台'],['tracks','时间线']]} value={isConsole?'mix':'tracks'} onChange={v=>set({console:v==='mix'})}/></div>
  <div className="scroll mx-fields">
    <div className="between"><strong>主输出</strong>{!!ids.length&&<button className="link" onClick={()=>solo()}>取消独听 · {ids.length}</button>}<button className="link" onClick={()=>popup('voice')}>录制配音</button><button className="link" onClick={()=>popup('export',{format:'wav',stems:true})}>导出分轨</button></div>
    <Button icon={Orbit} onClick={()=>popup('spatial',{id:t?.id})}>5.1 空间混音</Button>
    {hasField(s)&&<Switch checked={fold} onChange={v=>{set({foldAudio:v});clock.paint()}}>5.1 折叠监听</Switch>}
    <Meter horizontal large id="master"/>
    <Slide label="总音量" v={s.masterDb} min={-60} max={18} step={.5} unit="dB" preview={db=>draft('master',{db})} on={async db=>{await setDb(db);draft('master')}}/>
    <div className="mix-rule"/>
    {t&&<><Select label="编辑通道" value={t.id} items={tracks.map((t,i)=>[t.id,(i+1)+'　'+t.name+' · '+mixerNames[mixOf(t).role]])} onChange={channel=>set({channel})}/><ChannelPanel key={t.id} t={t}/></>}
    <small>独听只影响监听。音轨静音、通道效果与推子会写入成片。总线限制峰值。</small>
  </div>
 </aside>
}

function Spectrum(){
 const ref=useRef<HTMLCanvasElement>(null)
 useEffect(()=>{
   const canvas=ref.current!,g=canvas.getContext('2d')!
   let last=0,raf=0
   const n=96,peaks=new Float32Array(n).fill(-96)
   const update=(t:number)=>{
     raf=requestAnimationFrame(update)
     if(t-last<45||canvas.clientWidth<130||!canvas.clientHeight)return
     last=t
     const ratio=window.devicePixelRatio||1
     const w=canvas.clientWidth,h=canvas.clientHeight
     if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio)}
     g.setTransform(ratio,0,0,ratio,0,0)
     g.clearRect(0,0,w,h)
     const width=w-44,height=h-23
     const x=(hz:number)=>31+Math.log(hz/20)/Math.log(1000)*width
     const y=(db:number)=>5+height*clamp(-db/90,0,1)
     g.font='10px Consolas';g.fillStyle='#92a1a9';g.textAlign='right';g.strokeStyle='#2a3035';g.lineWidth=.7
     for(const value of [0,-18,-36,-54,-72,-90]){
       g.fillText(String(value),24,y(value)+3)
       g.beginPath();g.moveTo(31,y(value));g.lineTo(w-13,y(value));g.stroke()
     }
     g.textAlign='center'
     for(const f of [20,50,100,200,500,1000,2000,5000,10000,20000]){
       if(w<440&&![20,100,500,2000,10000].includes(f))continue
       g.fillText(f>999?f/1000+'k':String(f),x(f),h-2)
       g.beginPath();g.moveTo(x(f),5);g.lineTo(x(f),height+5);g.stroke()
     }
     const bins=spectrum()
     if(!bins)return
     const grad=g.createLinearGradient(0,5,0,height+5)
     grad.addColorStop(0,'#ffb963');grad.addColorStop(.32,'#6debc3');grad.addColorStop(1,'#2a8172')
     const units=width/n,bin=(i:number)=>Math.round(20*Math.pow(1000,i/n)/48000*4096)
     for(let i=0;i<n;i++){
       let db=-96
       for(let j=bin(i);j<Math.max(bin(i)+1,bin(i+1));j++)db=Math.max(db,bins[j])
       const x=31+units*i
       peaks[i]=Math.max(peaks[i]-.8,db)
       g.fillStyle=grad;g.fillRect(x,y(db),Math.max(1,units-1),height+5-y(db))
       if(peaks[i]>-90){g.fillStyle='#a3ecd9';g.fillRect(x,y(peaks[i]),Math.max(1,units-1),1)}
     }
   }
   raf=requestAnimationFrame(update)
   return ()=>cancelAnimationFrame(raf)
 },[])
 return <div className="spectrum"><div className="between"><span>总线频谱</span><span className="tc">dBFS　/　Hz</span></div><canvas ref={ref}/></div>
}
