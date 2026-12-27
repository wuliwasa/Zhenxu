
import {cachePictures} from './play-cache'
import React,{useState,useEffect,useRef} from 'react'
import {ScanEye,Play,LoaderCircle,Film,LocateFixed,CircleStop,TriangleAlert,Check,RefreshCw} from 'lucide-react'
import {type Task,tc,findClip,clamp,active,end,lengthOf} from '../core/model'
import {clock,useFrame,useSpeed} from './clock'
import {use,run,state,call,toast,fail,set,close,popup,useProject,running,gotoFrame} from './store'
import {Button,Icon,Empty,Modal,Select,Switch} from './common'
export function Still(){
 const at=useFrame(),speed=useSpeed(),p=useProject(),draft=use('draft'),modal=use('modal')
 const key=[p.active,p.revision,at].join('.')
 const [item,D]=useState<{key:string;data?:string;error?:string}>()
 const show=!draft&&!modal&&!speed&&at<clock.length
 useEffect(()=>{
   if(!show)return
   if(item?.key===key&&item.data)return
   let stopped=false,loading=false
   const timer=window.setTimeout(()=>{
     loading=true
     call<string>('render-still',{revision:p.revision,sequence:p.active,at}).then(data=>{
       if(!stopped&&data)D({key,data})
     }).catch(e=>{if(!stopped)D({key,error:'取帧失败 · '+String(e.message).split('Error: ').pop()})}).finally(()=>{loading=false})
   },175)
   return ()=>{stopped=true;clearTimeout(timer);if(loading)void run('cancel-still')}
 },[show,key])
 const current=item?.key===key?item:undefined
 if(!show)return null
 return <div className="proof-still">
   {current?.data&&<img alt="导出引擎参考帧" src={current.data} draggable={false}/>}
   <span className={current?.error?'amber':''}>{current?.error?<TriangleAlert size={13}/>:current?.data?<Check size={13}/>:<LoaderCircle size={13} className="spin"/>}{current?.error||(current?.data?'渲染帧':'正在取帧')}</span>
 </div>
}
export function ProofDialog(){
 const p=useProject(),s=active(p),sel=use('focus'),tasks=use('tasks')
 const cached=use('cachedPlayback')
 const len=lengthOf(s)
 const chosen=sel.map(id=>findClip(s,id)?.c).filter(v=>!!v)
 const current=clamp(clock.frame,0,Math.max(0,len-1))
 const around=[Math.max(0,current-Math.round(s.fps*2)),Math.min(len,current+Math.round(s.fps*6))]
 const selected=[Math.min(...chosen.map(c=>c.start)),Math.max(...chosen.map(c=>end(c)))]
 const io=[Math.min(len,s.in||0),Math.min(len,s.out??len)],marked=(s.in!=null||s.out!=null)&&io[0]<io[1]
 const [range,R]=useState(marked?'range':chosen.length&&selected[1]-selected[0]<=s.fps*60?'clips':'head'),[res,Q]=useState(720)
 const [id,I]=useState(''),[busy,W]=useState(false),[loop,L]=useState(true),[src,V]=useState(''),[error,E]=useState(false),[at,A]=useState(0)
 const [lo,hi]=range==='range'&&marked?io:range==='clips'&&chosen.length?selected:range==='entire'?[0,len]:around
 const video=useRef<HTMLVideoElement>(null),t=tasks.find(v=>v.id===id),pending=t&&running(t)
 const rev=useRef(0)
 const stale=rev.current&&rev.current!==p.revision
 const start=async()=>{
   W(true);I('');V('');E(false);rev.current=p.revision;A(lo)
   const n=await run('render-preview',{lo,hi,revision:p.revision,sequence:p.active,quality:res})
   if(n)I(n)
   W(false)
 }
 useEffect(()=>{
  if(t?.state!=='done')return
  let old=false
  call<string>('preview-file',{file:t.result.file}).then(out=>{if(!old)V(out)}).catch(()=>E(true))
  return ()=>{old=true}
 },[id,t?.state])
 const clear=()=>{V('');I('');E(false)}
 const change=(t:string)=>{R(t);clear()}
 const limited=marked?[[ 'range','入点到出点'] as [string,string]]:[]
 const picked=chosen.length?[[ 'clips','选中片段范围'] as [string,string]]:[]
 const back=()=>{close();gotoFrame(at)}
 return <Modal title="合成预览" wide="xl" heading={<small>原片渲染 · 混合音轨 · {s.name}</small>} footer={<>
   <Switch checked={loop} onChange={L}>循环</Switch>
   <Switch checked={cached} onChange={cachedPlayback=>set({cachedPlayback})}>使用时间线缓存</Switch>
   {src&&<Button icon={LocateFixed} onClick={back} disabled={!!stale}>回到此帧</Button>}
   {src&&<time className="accent">{tc(at,s.fps)}</time>}
   <span className="grow"/>
   {pending?<><Button icon={CircleStop} onClick={()=>run('task',{id,action:'cancel'})}>取消渲染</Button><Button onClick={close} className="primary">后台运行</Button></>:<>
     <Button onClick={close}>关闭预览</Button><Button disabled={busy||!len} title="按当前范围分段渲染，播放时保留实时混音" onClick={()=>cachePictures({lo,hi},res)}>缓存到时间线</Button><Button className="primary" onClick={start} icon={src?RefreshCw:Play} disabled={busy||!len}>{src?'刷新预览':'开始预渲染'}</Button></>}
 </>}>
   <div className="row wrap proof-settings">
     <Select label="合成预览范围" disabled={pending} value={range} items={[...limited,...picked,['head','播放头附近'],['entire','整条时间线']]} onChange={change}/>
     <Select label="合成预览清晰度" disabled={pending} value={res} items={[[360,'360p'],[540,'540p'],[720,'720p'],[1080,'1080p'],[2160,'2160p']]} onChange={v=>{clear();Q(+v)}}/>
     <span className="grow"/><time>{tc(lo,s.fps)} — {tc(hi,s.fps)} · {hi-lo} 帧</time>
   </div>
   {stale?<p className="amber">工程已修改，刷新预览可查看当前版本。</p>:null}
   <div className="proof-stage">
   {error?<Empty icon={TriangleAlert} title="无法播放预渲染片段">请检查缓存并刷新预览。</Empty>:src?
    <video key={src} ref={video} className="watch" width={960} height={540} src={src} controls loop={loop} controlsList="nodownload" disablePictureInPicture onError={()=>E(true)}
      onTimeUpdate={e=>A(clamp(t!.result.lo+Math.floor(e.currentTarget.currentTime*s.fps+1e-5),t!.result.lo,t!.result.hi-1))}
      onLoadedMetadata={e=>{const v=e.currentTarget;v.volume=state.volume;v.muted=state.mute;void v.play().catch(()=>{})}}/>
    :pending?<div className="proof-wait"><LoaderCircle className="spin" size={26}/><progress value={t.progress} max={1}/><strong>{Math.round(t.progress*100)}% · {t.detail}</strong></div>
    :<Empty icon={Film} title={t?.detail||'预渲染多层画面与声音'}>{!len?'先添加片段':t?.state!=='error'?'使用导出引擎生成本地预览文件，适合复听混音和查看复杂特效。下次查看相同选段可直接复用。':''}</Empty>}
   </div>
   <p className="subtle proof-caption">{src?(t?.result?.cached?'已复用本地缓存':'预览已生成')+' · 短边 '+t?.result?.height+' 像素':'缓存到时间线后按空格回放。使用所选或更低清晰度，修改的画面区间将自动失效。'}</p>
 </Modal>
}
