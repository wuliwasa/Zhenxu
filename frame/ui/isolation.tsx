import React,{useEffect,useMemo,useRef,useState} from 'react'
import {AudioLines,AudioWaveform,Layers,LoaderCircle,MicVocal,Pause,Play,Repeat2,RotateCcw,SlidersVertical,Volume2,VolumeX,Waves} from 'lucide-react'
import {active,clamp,mediaBy,sizeLabel} from '../core/model'
import {type SeparateMode,type ListenSplit,splitModes,baseLevels,isolatedInput,pairedStems,denoising} from '../core/isolation'
import {Button,Icon,Tabs,NumberBox,Switch,Modal,Footer} from './common'
import {clock} from './clock'
import {call,close,focus,popup,run,use,useProject,fail,toast} from './store'
import {SplitListener,monitorGains,peaks,type Bus} from './isolation-player'
import './isolation.css'

const seconds=(n:number)=>(n/48000).toFixed(2)+' s'
const peakLabel=(x:number)=>x>1e-6?(20*Math.log10(x)).toFixed(1)+' dB':'−∞ dB'
const colors=['#66d7b3','#7aa9e9','#e4ad70','#bb99e9']
const icons=[Waves,AudioWaveform,MicVocal,Layers]
const heading='人声与分轨'
export function IsolationDialog({id}:{id:string}){
 const p=useProject(),pair=pairedStems(p,id)
 if(pair)return <SwitchStems id={id} link={pair}/>
 try{
   const item=isolatedInput(p,id)
   return <SplitConsole key={id} item={item}/>
 }catch(e){
   return <Modal title={heading} footer={<><span className="grow"/><Button onClick={close}>关闭</Button><Button onClick={()=>popup('channels',{id})}>音轨与声道</Button></>}>{(e as Error).message}</Modal>
 }
}
function SwitchStems({id,link}:{id:string;link:NonNullable<ReturnType<typeof pairedStems>>}){
 const p=useProject()
 const [busy,B]=useState(false)
 const on=link.original.c.muted
 const item=splitModes[link.method]
 async function apply(){
   B(true)
   const res=await run('isolate-apply',{project:p.id,revision:p.revision,sequence:active(p).id,id,original:on})
   B(false)
   if(res){close();focus(res.ids);toast(res.message)}
 }
 return <Modal title="原声与分轨" wide="medium iso-pair" footer={<Footer ok={on?'切回原声':'使用分轨'} busy={busy} disabled={link.locked} onOK={apply}/>}>
   <div className="row"><AudioLines size={16}/><strong>{item.label}</strong><span className="grow"/><b>{on?'分轨已启用':'原声已启用'}</b></div>
   <div className="iso-pair-items">
    <div><span className="ellipsis">{link.original.c.name}</span><small>原声</small></div>
    {link.parts.map(({c,t,r})=><div key={c.id}><i style={{background:colors[r!.index]}}/><span className="ellipsis">{mediaBy(p,c.asset)?.name}</span><small>{c.muted&&!c.muteForOriginal||t.muted?'已静音':t.db.toFixed(1)+' dB'}</small></div>)}
   </div>
   <small>{link.locked?'先解锁原片和分轨，再切换声音。':'切换只影响这里列出的同步片段。保留推子、效果、自动化和各轨的静音设置。'}</small>
 </Modal>
}

function SplitConsole({item}:{item:ReturnType<typeof isolatedInput>}){
 const {s,c,t,a,length,channels,first}=item,p=useProject()
 const [revision]=useState(p.revision)
 const scope={project:p.id,sequence:s.id,id:c.id,revision}
 const [method,M]=useState<SeparateMode>('clean'),mode=splitModes[method]
 const [db,D]=useState(()=>baseLevels(method)),[mute,U]=useState<boolean[]>([])
 const [bus,V]=useState<Bus>('mix'),[solo,S]=useState(-1),[loop,H]=useState(true)
 const [bin,B]=useState(c.muted||t.muted),[busy,Y]=useState(false)
 const [data,A]=useState<ListenSplit>(),[wait,Q]=useState(false),[play,P]=useState(false)
 const [engine]=useState(()=>new SplitListener()),epoch=useRef(0),cursor=useRef(0),panel=useRef<HTMLDivElement>(null)
 const end=Math.max(0,length-8*48000)
 const [offset,F]=useState(()=>clamp(Math.round((clock.frame-c.start)*c.speed/s.fps*48000),0,end))
 const span=Math.min(length,8*48000)
 const stale=p.revision!==revision
 const levels=db.map((v,i)=>mute[i]?-60:v)
 const paths=useMemo(()=>data?.pcm.map(peaks),[data])
 const overCapacity=!bin&&s.tracks.length+levels.length>128
 const disabled=stale||overCapacity||!bin&&(t.muted||c.muted||levels.every(v=>v<=-60))
 const monitorOff=use('mute'),volume=use('volume')
 const status=stale?'工程已变化，请重新打开':overCapacity?'轨道数超过 128 条，请仅存入素材库':!bin&&(t.muted||c.muted)?'原片或轨道已静音':!bin&&levels.every(v=>v<=-60)?'至少启用一个声部':monitorOff||!volume?'预览已静音':''
 const setCursor=(x:number)=>{
    cursor.current=x
    panel.current?.style.setProperty('--progress',(x*100)+'%')
    const time=panel.current?.querySelector('time')
    if(time)time.textContent=seconds(span*x)
 }
 const stop=()=>{
    ++epoch.current
    engine.stop()
    if(wait)void run('isolate-stop')
    Q(false);P(false)
 }
 const forget=()=>{stop();engine.drop();A(undefined);setCursor(0)}
 const choose=(m:SeparateMode)=>{
   if(method===m)return
   forget();M(m);D(baseLevels(m));U([]);S(-1);V('mix')
 }
 const reset=()=>{D(baseLevels(method));U([]);V('mix');S(-1)}
 function adjust(i:number,v:number){
   D(arr=>arr.map((d,k)=>k===i?v:d))
   U(arr=>arr.map((x,k)=>k===i?false:x))
 }
 function listen(b:Bus){V(b);S(-1)}
 useEffect(()=>{engine.configure(monitorGains(levels,bus,solo),loop)},[engine,db,mute,bus,solo,loop,monitorOff,volume])
 useEffect(()=>()=>{++epoch.current;engine.dispose();void run('isolate-stop')},[])
 useEffect(()=>{if(stale)stop()},[stale])
 async function start(at=cursor.current){
   const index=++epoch.current
   try{
     if(play)engine.stop()
     if(!data)Q(true)
     const next=data||await call<ListenSplit>('isolate-listen',{...scope,method,at:first+offset})
     if(index!==epoch.current)return
     Q(false);A(next);P(true)
     await engine.play(next,at,setCursor,()=>P(false))
   }catch(e){if(index===epoch.current){stop();fail(e)}}
 }
 async function submit(){
   stop();Y(true)
   const id=await run('isolate-apply',{...scope,request:{id:c.id,method,levels,bin}})
   Y(false)
   if(id)popup('tasks',{id})
 }
 function jump(e:React.MouseEvent<HTMLButtonElement>){
   const r=e.currentTarget.getBoundingClientRect(),v=clamp((e.clientX-r.x)/r.width,0,.9999)
   setCursor(v);if(play)void start(v)
 }
 const wave=(i:number,label:string)=><button type="button" className="iso-wave" title={data?'点击波形定位':'点击试听，计算当前选段'} aria-label={label+'波形定位'} onClick={jump} disabled={!data}>
   {paths?<svg viewBox="0 0 600 60" preserveAspectRatio="none" width={600} height={60}><path d={paths[i]} fill="none" stroke={colors[i]||'#95a3af'} strokeWidth={1.05}/></svg>:<span>{wait?'正在本机计算…':i===0?'点击试听后显示波形':''}</span>}
   <b/>
 </button>
 return <Modal title={heading} wide="xl iso-mixer" heading={<small className="ellipsis">{a.name}</small>} footer={<Footer ok={bin?'生成分轨素材':'应用到时间线'} disabled={disabled} busy={busy} onOK={submit} left={<><Switch checked={bin} onChange={B}>仅存入素材库</Switch><small className={status?'warn':''}>{status||'约 '+sizeLabel(length*channels*4*levels.length)+' · '+levels.length+' 份浮点 WAV'}</small></>}/>}>
   <div className="iso-models">{(Object.keys(splitModes) as SeparateMode[]).map((m,i)=>{
      const item=splitModes[m],Glyph=icons[i]
      return <button type="button" key={m} aria-pressed={method===m} onClick={()=>choose(m)}>
        <span><Glyph size={17}/>{item.label}</span><small>{item.desc}</small>
      </button>
   })}</div>
   <div className="row iso-region"><span>片段内试听</span><strong>{seconds(offset)}</strong><input type="range" aria-label="试听起点" min={0} max={Math.max(1,end)} step={1} disabled={!end} value={offset} onChange={e=>{forget();F(+e.currentTarget.value)}}/><span>{seconds(offset+span)} / {seconds(length)}</span><span className="iso-rate">{channels===1?'单声道':'立体声'} · 48 kHz</span></div>
   <div className="iso-studio" ref={panel}>
    <div className="iso-transport row">
      <Button className="iso-start" icon={wait?LoaderCircle:play?Pause:Play} disabled={busy||stale} onClick={()=>wait||play?stop():void start()}>{wait?'停止计算':play?'暂停':'试听'}</Button>
      <Icon icon={Repeat2} title="循环试听" active={loop} onClick={()=>H(!loop)} />
      <time>{seconds(cursor.current*span)}</time>
      <Tabs small items={[['orig','原声'],['mix','混音'],['removed','差值']]} value={solo>=0?'solo':bus} onChange={k=>listen(k as Bus)}/>
      <span className="grow"/>
      <small>{solo>=0?'独听 · '+mode.names[solo]:bus==='removed'?'原声减去当前混音':bus==='orig'?'分轨前原声':'调整后混音'}</small>
      <Button icon={RotateCcw} className="smol" onClick={reset}>复位</Button>
    </div>
    <div className="iso-lanes">
      {mode.names.map((name,i)=>{
        const silent=levels[i]<=-60,level=data?.stats.levels[i]
        return <div key={i} className={'iso-lane'+(silent?' muted':'')+(solo===i?' solo':'')} style={{'--part':colors[i]} as React.CSSProperties}>
          <div className="iso-part"><strong>{name}</strong><small className={level?.over?'warn':''}>{level?'峰值 '+peakLabel(level.peak):'声部 0'+(i+1)}</small></div>
          <div className="row"><button type="button" title={'独听'+name} aria-label={'独听'+name} aria-pressed={solo===i} className="iso-s" onClick={()=>S(solo===i?-1:i)}>S</button>
          <Icon icon={silent?VolumeX:Volume2} title={(silent?'启用':'静音')+name} onClick={()=>silent?adjust(i,db[i]<=-60?0:db[i]):U(levels.map((v,k)=>i===k||v<=-60))}/></div>
          {wave(i,name)}
          <input aria-label={name+'电平'} type="range" min={-60} max={12} step={.5} value={db[i]} onDoubleClick={()=>adjust(i,0)} onChange={e=>adjust(i,+e.currentTarget.value)}/>
          <NumberBox label={name+'增益'} min={-60} max={12} step={.5} digits={1} value={db[i]} unit="dB" onChange={v=>adjust(i,v)}/>
        </div>
      })}
    </div>
    <div className="iso-hint row"><SlidersVertical size={14}/><small>{wait?'本机提取最多 8 秒，可随时停止。':data?'点击波形跳转，点 S 独听该声部原音。峰值取自试听区间。':'试听按原速播放，不经过混音台。模型结果可能含有其他声部。'}</small><span className="grow"/><button className="link" onClick={()=>{D(db.map(()=>0));U([]);listen('mix')}}>各轨 0 dB</button><button className="link" onClick={()=>{D(db.map(()=>0));U(db.map((_,i)=>i!==0));listen('mix')}}>只留{mode.names[0]}</button></div>
   </div>
   <div className="iso-foot">
    <p>{bin?'仅生成完整声部文件，试听的推子和静音设置不写入文件。':'整段分轨并静音原片，推子和静音写入独立音轨。可从任一分轨切回原声。'}{denoising(method)?'降低环境轨可减少背景干扰。':'其余声音会保留分离误差。'}</p>
    <small>{data?'原声峰值 '+peakLabel(data.stats.levels.at(-1)!.peak)+'FS'+' · 合并误差 '+data.stats.error.toExponential(1):'处理第 1 条原声音轨 · 每声部单独保存'}{c.speed!==1?' · 入轨按 '+c.speed+' 倍速同步':''}</small>
   </div>
 </Modal>
}
