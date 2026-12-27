import React,{useEffect,useState,useMemo,useRef} from 'react'
import {LoaderCircle,Activity,Pause,Play,SkipBack,SkipForward} from 'lucide-react'
import {type Clip,type Asset,active,findClip,mediaBy,end,clamp,tc} from '../core/model'
import {beatPlan,beatMarks,beatOptions,selectBeats,type Rhythm,type Pulse} from '../core/rhythm'
import {Modal,Footer,Field,Select,Button,Icon,Switch,NumberBox,Empty} from './common'
import {edit,useProject,use,run,close,running,url,state,toast,call,fail} from './store'
export function RhythmDialog({id}:{id:string}){
 const p=useProject(),s=active(p),hit=findClip(s,id),a=mediaBy(p,hit?.c.asset)
 if(!a||!hit||!a.audio)return <Modal title="分析节奏">声音片段已移除。</Modal>
 return <Analyze c={hit.c} a={a}/>
}
function Analyze({c,a}:{c:Clip;a:Asset}){
 const p=useProject(),s=active(p),[rev]=useState(p.revision)
 const [task,T]=useState(''),[error,E]=useState('')
 const tasks=use('tasks'),t=tasks.find(x=>x.id===task)
 useEffect(()=>{
  let timer='',end=false
  call<string>('rhythm',{id:c.id,revision:rev,sequence:s.id}).then(id=>{
   if(end)return run('task',{id,action:'cancel'})
   timer=id;T(id)
  }).catch(e=>{E('本次分析未完成');fail(e)})
  return ()=>{end=true;if(timer)void run('task',{id:timer,action:'dismiss'})}
 },[])
 const cancel=()=>{if(t&&running(t))void run('task',{id:t.id,action:'cancel'});close()}
 if(p.revision!==rev)return <Modal title="分析节奏" onCancel={cancel}>工程已更新，请重新选择片段。</Modal>
 if(!t?.result?.rhythm)return <Modal title="分析节奏" onCancel={cancel} footer={<Button onClick={cancel}>{t&&!running(t)?'关闭':'取消分析'}</Button>}>
  <Empty title={error||t?.detail||'正在分析本机声音'} icon={t&&running(t)?LoaderCircle:Activity}>{a.name}</Empty>
 </Modal>
 return <RhythmEditor c={c} a={a} r={t.result.rhythm}/>
}
function Canvas({c,a,r,pulses}:{c:Clip;a:Asset;r:Rhythm;pulses:Pulse[]}){
 const p=useProject(),s=active(p),audio=useRef<HTMLAudioElement>(null),ref=useRef<HTMLCanvasElement>(null),cursor=useRef<HTMLDivElement>(null)
 const [playing,P]=useState(false),[f,F]=useState(0)
 const file=url(a,use('info')[a.hash]?.proxy?'proxy':'source')
 const span=c.len*c.speed/s.fps
 useEffect(()=>{
   const ctx=ref.current!.getContext('2d')!
   ctx.clearRect(0,0,1360,174)
   ctx.fillStyle='#3a434a'
   for(const h of r.hits)ctx.fillRect(h.time/span*1360,160-135*h.strength,2.5,135*h.strength)
   ctx.fillStyle='#65dfbe'
   for(const hit of pulses)ctx.fillRect((hit.frame-c.start)/c.len*1360,160-135*hit.strength,3.5,135*hit.strength)
 },[c,pulses])
 useEffect(()=>{const el=audio.current!;return ()=>{el.pause()}},[])
 useEffect(()=>{
   if(!playing)return
   const el=audio.current!
   let id=0,at=-1
   const tick=()=>{
     const pos=clamp((el.currentTime-c.offset)/span,0,1)
     if(cursor.current)cursor.current.style.left=pos*100+'%'
     if(pos>=1||el.ended){el.pause();F(0);return}
     const frame=Math.round(pos*c.len)
     if(frame!==at){F(frame);at=frame}
     id=requestAnimationFrame(tick)
   }
   tick();return ()=>cancelAnimationFrame(id)
 },[playing])
 const seek=(frame:number)=>{
  const y=clamp(frame,0,c.len-1)
  F(y);audio.current!.currentTime=c.offset+y*c.speed/s.fps
  if(cursor.current)cursor.current.style.left=(y/c.len*100)+'%'
 }
 const toggle=()=>{
   const el=audio.current!
   if(playing)el.pause()
   else{
     el.volume=state.mute?0:clamp(state.volume,0,1)
     el.playbackRate=clamp(c.speed,.25,4)
     seek(f)
     void el.play().catch(()=>toast('当前声音无法试听，请先生成预览代理',true))
   }
 }
 return <>
  <audio ref={audio} src={file} preload="metadata" onPause={()=>P(false)} onPlay={()=>P(true)}/>
  <div style={{position:'relative',overflow:'hidden',borderRadius:6,background:'var(--input)'}}>
   <canvas ref={ref} width={1360} height={174} style={{width:'100%',height:88,display:'block',cursor:'crosshair'}} onClick={e=>{const r=e.currentTarget.getBoundingClientRect();seek(Math.round((e.clientX-r.left)/r.width*c.len))}}/>
   <div ref={cursor} style={{position:'absolute',width:1,left:0,insetBlock:0,background:'var(--warn)',pointerEvents:'none'}}/>
  </div>
  <div className="row">
   <Icon icon={SkipBack} title="上一个节奏点" onClick={()=>seek((pulses.findLast(x=>x.frame<c.start+f-1)?.frame??c.start)-c.start)}/>
   <Button className="smol" icon={playing?Pause:Play} onClick={toggle}>{playing?'暂停':'试听片段'}</Button>
   <Icon icon={SkipForward} title="下一个节奏点" onClick={()=>seek((pulses.find(x=>x.frame>c.start+f+1)?.frame??c.start)-c.start)}/>
   <span className="tc">{tc(c.start+f,s.fps)}</span><span className="grow"/><small>{r.bpm?'估算 '+Math.round(r.bpm*c.speed)+' BPM · ':''}选出 {pulses.length} 个起音点</small>
  </div>
 </>
}
function RhythmEditor({c,a,r}:{c:Clip;a:Asset;r:Rhythm}){
 const p=useProject(),s=active(p)
 const [opt,O]=useState(beatOptions),[marks,M]=useState(true),[align,A]=useState(false),[busy,B]=useState(false)
 const tracks=s.tracks.slice().reverse().filter(t=>t.type==='video'&&!t.locked&&!t.hidden&&t.clips.length>1&&!t.clips.includes(c))
 const [track,V]=useState(tracks[0]?.id||'')
 const pulses=useMemo(()=>selectBeats(r,c,s.fps,opt),[r,c,opt])
 const plan=beatPlan(p,s,pulses,opt,c.id,track)
 const occupied=new Set(s.marks.map(m=>m.frame))
 const newMarks=marks?pulses.filter(x=>!occupied.has(x.frame)):[]
 const changes=align?plan.changes:[]
 const ok=async()=>{
   B(true)
   const ops=[...changes,...beatMarks(newMarks,c,s.fps).map(({id,...m})=>({op:'marker',...m}))]
   const result=await edit('按声音卡点',ops)
   if(result){close();toast('已添加 '+newMarks.length+' 个标记，调整 '+changes.length+' 处剪点')}
   else B(false)
 }
 return <Modal title="声音卡点" wide="large" footer={<Footer ok="应用卡点" onOK={ok} busy={busy} disabled={newMarks.length>4000||newMarks.length+changes.length===0} left={<small>{newMarks.length>4000?'标记过多，请增大最小间隔':newMarks.length+' 个新标记 · '+changes.length+' 处切口调整'}</small>}/>}>
  <div className="form">
   <strong className="ellipsis">{c.name}</strong>
   <Canvas c={c} a={a} r={r} pulses={pulses}/>
   <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:20}}>
    <Field label={'最小强度 · '+opt.gate+'%'}><input type="range" aria-label="最小强度" min={0} max={100} value={opt.gate} onChange={e=>O({...opt,gate:+e.target.value})}/></Field>
    <Field label="最小间隔"><NumberBox label="最小间隔" unit="秒" value={opt.interval} min={.04} max={10} step={.05} onChange={interval=>O({...opt,interval})}/></Field>
    <Field label="剪点最大移动"><NumberBox label="最大移动" unit="秒" value={opt.window} disabled={!align} min={.01} max={2} step={.05} onChange={window=>O({...opt,window})}/></Field>
   </div>
   <Switch checked={marks} onChange={M}>添加节奏标记，跳过已标记的帧</Switch>
   <div className="row"><Switch checked={align} disabled={!tracks.length} onChange={A}>将画面剪点对齐到节奏</Switch>
    {tracks.length>0&&<Select label="待调整的视频轨" disabled={!align} items={tracks.map(t=>[t.id,t.name])} value={track} onChange={V}/>}</div>
   <small>{tracks.length?(align?'可对齐 '+plan.matched+' / '+plan.total+' 处切口。':'')+'只滚动调整未锁定、未组合且有足够素材余量的相邻切口。参考音轨、其他轨道与总时长保留。':'画面轨至少需要两段相邻素材，参考声音需在另一条轨道上。'}</small>
  </div>
 </Modal>
}
