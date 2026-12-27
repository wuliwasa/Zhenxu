import React,{useState,useEffect,useLayoutEffect,useRef} from 'react'
import {Mic,MicOff,Square,Radio,Circle,LoaderCircle,Clock3,AudioLines,Play,FileAudio,FolderOpen} from 'lucide-react'
import {clamp,active,lengthOf,tc,end,isCovering} from '../core/model'
import {useProject,state,set,close,call,run,fail,toast,gotoFrame,fit} from './store'
import {Modal,Button,Select,NumberBox,Switch,Field} from './common'
import {clock,useFrame} from './clock'
import {mirrorOutput} from './compositor'
import './voice.css'
type Phase='idle'|'connecting'|'armed'|'countdown'|'recording'|'saving'
type Gear={ctx:AudioContext;stream:MediaStream;session:string;node:AudioWorkletNode;source:MediaStreamAudioSourceNode}
type Take={token:string;order:number;queue:Promise<any>;ending?:boolean;error?:string;ended?:()=>void}
function prompter(script:string){return script.split(/\n+/).filter(Boolean)}
function VoiceFrame({script}:{script:string}){
 const frame=useFrame(),s=active(useProject()),ref=useRef<HTMLCanvasElement>(null)
 const text=s.tracks.find(t=>t.type==='text'&&!t.hidden&&t.clips.some(c=>!c.hidden&&isCovering(c,frame)))
 const line=text?.clips.find(c=>!c.hidden&&isCovering(c,frame))?.text
 useLayoutEffect(()=>mirrorOutput(src=>{
    const dst=ref.current
    if(!dst)return
    const w=Math.min(960,src.width),h=Math.min(580,src.height),m=Math.min(w/src.width,h/src.height)
    const width=Math.round(src.width*m),height=Math.round(src.height*m)
    if(dst.width!==width||dst.height!==height){dst.width=width;dst.height=height}
    dst.getContext('2d')!.drawImage(src,0,0,width,height)
 }),[])
 return <div className="voice-video">
  <div className="voice-image"><canvas width={640} height={360} ref={ref} style={{aspectRatio:s.w+'/'+s.h}}/><time className="tc">{tc(frame,s.fps)}</time></div>
  <div className="voice-text scroll">{line||script||'可以在这里跟着时间线画面和字幕录制旁白。'}</div>
 </div>
}
export function VoiceDialog(){
 const p=useProject(),s=active(p),hasRange=s.out!=null&&s.in!=null&&s.out>s.in
 const [phase,A]=useState<Phase>('idle'),[title,N]=useState('旁白'),[range,G]=useState(hasRange),[delay,D]=useState(0)
 const [original]=useState({mute:state.mute,source:state.source,frame:clock.frame,repeat:clock.repeat,loop:state.loop})
 const [follow,M]=useState(false),[mutePrev,Z]=useState(true),[countdown,Q]=useState(3),[count,B]=useState(0)
 const [device,V]=useState(''),[sources,S]=useState<[string,string][]>([]),[info,I]=useState(''),[file,O]=useState('')
 const [script,P]=useState(prompter(p.brief||'').slice(0,8).join('\n'))
 const canStart=range&&hasRange?s.in!:original.frame,span=range&&hasRange?s.out!-s.in!:undefined
 const blocked=!['idle','armed'].includes(phase),recording=phase==='recording'
 const meter=useRef<HTMLSpanElement>(null),readout=useRef<HTMLTimeElement>(null),counter=useRef<HTMLTimeElement>(null)
 const input=useRef<Gear|null>(null),take=useRef<Take|null>(null),live=useRef(true),epoch=useRef(0),session=useRef('')
 const status=useRef<Phase>('idle')
 const setPhase=(v:Phase)=>{if(live.current)A(v);status.current=v}
 const restoring=()=>{clock.stop();clock.repeat=original.repeat;set({mute:original.mute,loop:original.loop})}
 const disconnect=()=>{
   ++epoch.current
   const cur=input.current;input.current=null
   if(cur){
     cur.node.port.onmessage=null;cur.node.port.close();cur.source.disconnect();cur.node.disconnect()
     cur.stream.getTracks().forEach(t=>{t.onended=null;t.stop()});void cur.ctx.close()
   }
   const id=session.current;session.current=''
   if(id)void run('voice-off',{session:id})
   if(meter.current)meter.current.style.width='0'
   if(readout.current)readout.current.textContent='−∞'
   setPhase('idle')
 }
 const finish=async(error='')=>{
   const rec=take.current
   if(!rec||rec.ending)return
   rec.ending=true;setPhase('saving');restoring()
   try{
     await new Promise<void>(resolve=>{
       const id=setTimeout(resolve,1200)
       rec.ended=()=>{clearTimeout(id);resolve()}
       input.current?.node.port.postMessage('stop')
     })
     await rec.queue
     const result=await call('voice-end',{token:rec.token})
     const reason=error||rec.error||''
     if(result?.file)O(result.file)
     if(result?.error){I(result.error);return}
     if(result?.id){
       gotoFrame(result.start,[result.id],true)
       if(!lengthOf(s))fit()
       I((reason?reason+'　':'')+'已保存 '+(result.samples/48000).toFixed(2)+' 秒，加入独立人声轨。')
     }
   }catch(e){fail(e)}finally{take.current=null;disconnect()}
 }
 const stop=()=>{
   if(take.current)return finish()
   if(status.current==='countdown'){++epoch.current;B(0);setPhase('armed');return}
   disconnect()
 }
 const msg=(e:MessageEvent)=>{
    if(!live.current)return
    const data=e.data,rec=take.current
    if(data==='ended'){rec?.ended?.();return}
    if(data==='ready')return
    if(typeof data.peak==='number'){
      const db=20*Math.log10(Math.max(.0001,data.peak))
      if(meter.current){meter.current.style.width=clamp((db+60)/60*100,0,100)+'%';meter.current.style.background=db>-.5?'#fb8973':db>-10?'#ffc061':'#75edc9'}
      if(readout.current)readout.current.textContent=db<=-60?'−∞':db.toFixed(1)
      return
    }
    if(!rec||!data.data||rec.error)return
    const order=rec.order++
    rec.queue=rec.queue.then(async()=>{
      if(rec.error)return
      const result=await call('voice-block',{token:rec.token,data:data.data,order})
      if(counter.current)counter.current.textContent=(result.samples/48000).toFixed(1)+' s'
      if(result.full)void finish()
    }).catch((e:Error)=>{rec.error='设备或硬盘写入中断';void finish(rec.error);fail(e)})
 }
 const connect=async()=>{
   const key=++epoch.current
   setPhase('connecting');I('')
   let stream:MediaStream|undefined,ctx:AudioContext|undefined,id=''
   try{
      id=await call<string>('voice-access')
      if(!id){setPhase('idle');return}
      if(!live.current||key!==epoch.current){void run('voice-off',{session:id});return}
      session.current=id
      stream=await navigator.mediaDevices.getUserMedia({audio:{...(device?{deviceId:{exact:device}}:{}),channelCount:1,sampleRate:48000,echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false})
      await call('voice-ready',{session:id})
      const devices=await navigator.mediaDevices.enumerateDevices()
      S(devices.filter(x=>x.kind==='audioinput'&&x.deviceId&&x.deviceId!=='default').map((x,i)=>[x.deviceId,x.label||'输入 '+(i+1)]))
      ctx=new AudioContext({sampleRate:48000,latencyHint:'interactive'})
      await ctx.audioWorklet.addModule('./voice-worklet.js')
      const node=new AudioWorkletNode(ctx,'zx-record',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:1,channelCountMode:'explicit'})
      const source=ctx.createMediaStreamSource(stream)
      if(!live.current||key!==epoch.current)throw Error('录音准备已取消')
      input.current={ctx,session:id,stream,node,source}
      source.connect(node);node.connect(ctx.destination);node.port.onmessage=msg
      node.onprocessorerror=()=>{if(take.current)void finish('输入处理已中断');else disconnect()}
      stream.getAudioTracks()[0].onended=()=>{if(take.current)void finish('输入设备已断开');else disconnect()}
      await ctx.resume()
      I(stream.getAudioTracks()[0].label||'已连接默认设备');setPhase('armed')
   }catch(e:any){
      stream?.getTracks().forEach(t=>t.stop())
      if(ctx&&ctx.state!=='closed')void ctx.close()
      if(key===epoch.current){disconnect();I('无法连接录音设备。请检查 Windows 的麦克风权限，或更换设备。'+String(e.message||e).slice(0,124))}
   }
 }
 const start=async()=>{
   const setup=input.current,key=epoch.current
   if(!setup||blocked)return
   setPhase('countdown');I('');O('')
   clock.seek(canStart)
   for(let i=countdown;i>0;i--){
      B(i);await new Promise(r=>setTimeout(r,1000));if(!live.current||key!==epoch.current)return
   }
   B(0)
   try{
     const rec=await call('voice-begin',{session:setup.session,sequence:s.id,start:canStart,duration:span,name:title,shift:delay,mutePrior:mutePrev})
     if(key!==epoch.current){void run('voice-end',{token:rec.token});return}
     take.current={token:rec.token,order:0,queue:Promise.resolve()}
     clock.repeat=false;set({loop:false,mute:!follow||original.mute})
     setup.node.port.postMessage('record')
     if(canStart>=clock.left&&canStart<clock.right-1)clock.play(1)
     setPhase('recording')
   }catch(e){setPhase('armed');fail(e)}
 }
 useLayoutEffect(()=>{
   set({source:undefined});clock.seek(canStart)
   const off=window.zx.on(name=>{
      if(name==='voice-stop'){if(take.current)void finish('窗口收起，录制结束。');else disconnect()}
   })
   return ()=>{off();restoring();live.current=false;if(take.current&&!take.current.ending)void run('voice-end',{token:take.current.token});disconnect()}
 },[])
 const cancel=()=>{
   if(take.current){void finish();return}
   disconnect()
   if(!file){clock.seek(original.frame);set({source:original.source})}
   close()
 }
 const over=span!=null&&span/s.fps>21600
 return <Modal title="录制配音" wide="xl voice-box" onCancel={cancel} heading={<small>本机录音　48 kHz · 24 位 · 单声道</small>} footer={<>
   <small className="ellipsis" title={info}>{info||'建议佩戴耳机，避免扬声器声音回到麦克风。'}</small>{file&&<IconFile file={file}/>}<span className="grow"/>
   {!blocked&&<Button onClick={cancel}>{file?'完成':'关闭'}</Button>}
   {phase==='idle'||phase==='connecting'?<Button className="primary" disabled={phase==='connecting'} icon={Mic} onClick={connect}>{phase==='connecting'?'连接中…':'连接麦克风'}</Button>:
   phase==='armed'?<><Button onClick={disconnect} icon={MicOff}>断开</Button><Button className="primary" disabled={over} icon={Circle} onClick={start}>开始录制</Button></>:
   <Button icon={Square} className="danger" disabled={phase==='saving'} onClick={stop}>{recording?'停止并保存':phase==='saving'?'保存中…':'取消倒计时'}</Button>}
 </>}>
  <div className="voice-body">
   <div className="voice-view"><VoiceFrame script={script}/>{count>0&&<span className="voice-count">{count}</span>}</div>
   <div className="voice-controls scroll">
     <div className="between"><strong className={recording?'red':''}>{recording?'●  正在录制':phase==='armed'?'麦克风已连接':'输入电平'}</strong><time ref={counter} className="tc">0.0 s</time></div>
     <div className="row"><div className="input-meter"><span ref={meter}/></div><small><time ref={readout}>−∞</time> dB</small></div>
     <Field label="输入设备" tip="首次授权后可查看设备。切换设备请先断开。"><Select label="输入设备" value={device} disabled={phase!=='idle'} items={[[ '','系统默认麦克风'],...sources]} onChange={V}/></Field>
     <Field label="录音名称"><input aria-label="配音名称" type="text" maxLength={70} disabled={blocked} value={title} onChange={e=>N(e.target.value)}/></Field>
     <div className="between"><span>开始位置</span><time className="tc">{tc(canStart,s.fps)}</time></div>
     {hasRange&&<Switch disabled={blocked} checked={range} onChange={v=>{G(v);clock.seek(v?s.in!:original.frame)}}>只录入点到出点，自动停止</Switch>}
     <div className="between"><span>倒计时</span><Select label="倒计时" disabled={blocked} items={[[0,'无'],[3,'3 秒'],[5,'5 秒']]} value={countdown} onChange={v=>Q(+v)}/></div>
     <div className="between"><span title="正数裁掉开头，负数补静音">输入延迟补偿</span><NumberBox disabled={blocked} label="输入延迟补偿" min={-1200} max={1200} step={5} value={delay} onChange={D} unit="ms"/></div>
     <Switch checked={follow} disabled={blocked||original.mute} onChange={M}>录制时听原片（请戴耳机）</Switch>
     <Switch checked={mutePrev} disabled={blocked} onChange={Z}>同位置重录时静音同名旧版</Switch>
     <Field label="提词备注"><textarea value={script} disabled={blocked} placeholder="输入需要朗读的内容。有字幕时优先显示当前对白。" rows={3} maxLength={4000} onChange={e=>P(e.target.value)}/></Field>
     <small>停止后自动保存到工程旁，以独立人声轨加入。上一条录音仍保留。{over?'出入点范围超过 6 小时，请缩短。':''}</small>
   </div>
  </div>
 </Modal>
}
function IconFile({file}:{file:string}){return <Button icon={FolderOpen} size={14} className="smol" onClick={()=>run('reveal',{file})}>查看录音</Button>}
