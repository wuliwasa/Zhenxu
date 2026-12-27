import React,{useEffect,useRef,useState} from 'react'
import {Headphones,Square,LoaderCircle} from 'lucide-react'
import {type Project,type Sequence,end,frameAt,mediaBy,clamp} from '../core/model'
import {channelName,streamInfo} from '../core/channels'
import {cameras,assigned,recordings,type VoiceSet,type Mic,type VoiceSheet} from '../core/voice-cut'
import {call,fail,run,state} from './store'
import {Icon,NumberBox,Select} from './common'
import {ink} from './voice-trace'

export function MicRouting({seq,p,q,patch,frame,sheet,disabled,pause}:{seq:Sequence;p:Project;q:VoiceSet;patch:(q:Partial<VoiceSet>)=>void;frame:number;sheet?:VoiceSheet;disabled:boolean;pause:()=>void}){
 const lanes=recordings(seq),angles=cameras(seq)
 const [sample,H]=useState(0)
 const serial=useRef(0),player=useRef<AudioContext|null>(null)
 const stop=()=>{
   serial.current++
   if(player.current){void player.current.close();player.current=null}
   if(sample<0)void run('stop-channel-sample')
   H(0)
 }
 useEffect(()=>()=>{serial.current++;if(player.current)void player.current.close();void run('stop-channel-sample')},[])
 const change=(m:Mic,changes:Partial<Mic>)=>{
    stop()
    const mics=q.mics.map(v=>m===v?{...m,...changes}:q.mode==='split'&&q.wide!==v.angle?{...v,lane:changes.lane??m.lane,stream:changes.stream??m.stream,channel:changes.channel==null?v.channel:1-changes.channel}:v)
    patch({mics})
 }
 const hear=async(m:Mic)=>{
    pause();stop()
    if(Math.abs(sample)===m.angle)return
    const item=assigned(seq,m)?.clips.find(c=>c.start<=frame&&end(c)>frame)
    const a=mediaBy(p,item?.asset)
    if(!a||!item)return
    H(-m.angle)
    const id=serial.current
    try{
       const ctx=player.current=new AudioContext({sampleRate:32000})
       await ctx.resume()
       if(id!==serial.current)return
       const data=new Float32Array(await call<ArrayBuffer>('channel-sample',{asset:a.id,stream:m.stream,channel:m.channel,time:frameAt(item,frame,seq.fps)}))
       if(id!==serial.current)return
       const n=Math.min(data.length>>>1,Math.floor((end(item)-frame)*item.speed*32000/seq.fps))
       const buf=ctx.createBuffer(2,n,32000)
       for(let k=0;k<2;k++){
         const dst=buf.getChannelData(k),v=state.mute?0:Math.min(1,state.volume)
         for(let i=0;i<n;i++)dst[i]=clamp(data[i*2+k]*v*Math.min(1,i/110,(n-1-i)/170),-1,1)
       }
       const source=ctx.createBufferSource()
       source.buffer=buf;source.playbackRate.value=item.speed;source.connect(ctx.destination)
       source.onended=()=>{if(id===serial.current)stop()}
       H(m.angle);source.start()
    }catch(e){if(id===serial.current){stop();fail(e)}}
 }
 const items=lanes.map((t,i)=>[i,'A'+(i+1)+' · '+t.name+' · '+(t.clips[0]?.name||'')] as [number,string])
 return <div className="vc-routing scroll">
  {q.mics.map((m,i)=>{
    const angle=m.angle,track=assigned(seq,m),live=track?.clips.find(c=>c.start<=frame&&end(c)>frame)
    const a=mediaBy(p,(live||track?.clips[0])?.asset),streams=a?streamInfo(a):[],stream=streams[m.stream]
    const source=angles[i].clips[0]
    const lane=sheet?.lanes.find(l=>l.angle===angle)
    return <section key={angle}>
      <div className="row"><b style={{color:ink(angle)}}>机位 {angle}</b><small className="grow ellipsis" title={source?.name}>{source?.name}</small>
        {angle===q.wide?<small>全景</small>:<Icon icon={m.angle===sample?Square:sample===-m.angle?LoaderCircle:Headphones} title={'试听话筒 '+angle} size={14} className={sample===-m.angle?'tiny spin':'tiny'} disabled={!stream||!live||m.channel>=stream.channels} onClick={()=>hear(m)}/>}</div>
      {angle!==q.wide&&<>
       <Select label={'机位 '+angle+' 音源'} disabled={disabled} value={m.lane} items={[...(q.mode==='split'?[]:[[-1,'跟随本机位原声'] as [number,string]]),...items]} onChange={v=>change(m,{lane:+v,stream:0,channel:q.mode==='split'?m.channel:-1})}/>
       {streams.length>1&&<Select label={'机位 '+angle+' 音流'} disabled={disabled} value={m.stream} items={streams.map((s,k)=>[k,'音流 '+(k+1)+' · '+s.name+' '+s.channels+' 声道'])} onChange={v=>change(m,{stream:+v,channel:q.mode==='split'?m.channel:-1})}/>}
       <div className="row">
       <Select disabled={!stream||disabled} label={'机位 '+angle+' 声道'} value={m.channel} items={stream?[...(q.mode==='split'?[]:[[-1,'全声道'] as [number,string]]),...Array.from({length:q.mode==='split'?Math.min(2,stream.channels):stream.channels},(_,k)=>[k,channelName(stream,k)] as [number,string])]:[[-1,'无声音']]} onChange={v=>change(m,{channel:+v})}/>
       <NumberBox disabled={disabled} value={m.trim} label={'机位 '+angle+' 分析增益'} unit="dB" step={.5} min={-30} max={30} digits={1} onChange={v=>change(m,{trim:v})}/>
       </div>
       {lane&&<small>典型强音 {lane.peak.toFixed(1)} dBFS{lane.found?'　人脸可见 '+Math.round(lane.found*100)+'%':''}</small>}
      </>}
    </section>
  })}
  <p>耳机按钮试听当前位置的原声。增益只影响发言判断，节目混音保持原样。</p>
 </div>
}
