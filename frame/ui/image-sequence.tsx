import React,{useState,useEffect} from 'react'
import {FolderOpen,Images} from 'lucide-react'
import {active,fpsText,fpsOptions,tc,sizeLabel} from '../core/model'
import {Modal,Button,Footer,Empty,Switch,NumberBox,Select,Field} from './common'
import {run,close,popup,useProject} from './store'
import type {describeFrames} from '../desktop/image-sequence'
type Scan=ReturnType<typeof describeFrames>
export function FrameSequenceDialog(){
 const p=useProject(),s=active(p)
 const [d,D]=useState<Scan>(),[busy,B]=useState(false),[fps,R]=useState(s.fps),[place,A]=useState(false)
 const [start,I]=useState(0),[stop,O]=useState(0),[policy,H]=useState('strict')
 useEffect(()=>()=>{void run('frames-cancel')},[])
 const read=async()=>{
   B(true)
   const v=await run<Scan>('frames-read')
   if(v){D(v);I(v.first);O(v.last);H('strict')}
   B(false)
 }
 const frame=(v:number)=>String(v).padStart(d?.digits||1,'0')
 const gaps=(d?.gaps||[]).filter(([a,b])=>a<=stop&&b>=start).map(([a,b])=>[Math.max(a,start),Math.min(b,stop)])
 const missing=gaps.reduce((n,[a,b])=>n+b-a+1,0)
 const count=Math.max(0,stop-start+1-(policy==='skip'?missing:0))
 const error=count<2?'请至少保留两帧':count>200000?'最多支持 20 万帧':!missing?'':policy==='strict'?'在下方选择缺帧处理方式':policy==='hold'&&gaps[0][0]===start?'起始编号需要有对应的文件':''
 const submit=async()=>{
   if(!d||error)return
   B(true)
   const id=await run('frames-import',{token:d.token,id:p.id,revision:p.revision,fps,start,stop,policy,place})
   if(id)popup('tasks',{id});else B(false)
 }
 const cancel=()=>{if(!busy)close()}
 return <Modal title="导入图片序列" wide="medium" onCancel={cancel} footer={<Footer ok="导入序列" onOK={submit} disabled={!d||!!error} busy={busy} onCancel={cancel}
  left={<small>{d?(error||count+' 帧 · '+tc(count,fps)):'PNG、TIFF、JPEG、DPX、EXR 等'}</small>}/>}>
  <div className="form">
   <div className="row"><Button onClick={read} icon={FolderOpen} disabled={busy}>{d?'重新选择图片':'选择一张编号图片'}</Button><b className="ellipsis">{d?.name}</b></div>
   {d?<><div className="facts">
    <div><span>编号</span><span>{frame(d.first)} – {frame(d.last)} · 找到 {d.count} 张</span></div>
    <div><span>首帧</span><span>{d.w} × {d.h} · {d.pixelFormat}{d.alpha?' · 含透明通道':''}</span></div>
   </div>
   <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:10}}>
     <Field label="起始编号"><NumberBox label="起始编号" value={start} min={d.first} max={d.last} digits={0} onChange={I}/></Field>
     <Field label="结束编号（含）"><NumberBox label="结束编号" value={stop} min={d.first} max={d.last} digits={0} onChange={O}/></Field>
     <Field label="序列帧率"><Select label="序列帧率" value={fps} items={[...new Set([12,15,...fpsOptions,s.fps,90,120])].sort((a,b)=>a-b).map(v=>[v,fpsText(v)+' fps'])} onChange={v=>R(+v)}/></Field>
   </div>
   <small>{fps!==s.fps?'时间线为 '+fpsText(s.fps)+' fps，放入后按实际时长换算。':'时间线与图片序列使用相同帧率。'}</small>
   {missing>0?<><div className="warn-note"><b>缺少 {missing} 帧</b>　{gaps.slice(0,10).map(([a,b])=>a===b?frame(a):frame(a)+'–'+frame(b)).join('、')}{gaps.length>10?' 等':''}</div>
     <Field label="缺帧处理"><Select label="缺帧处理" value={policy} items={[['strict','停止导入，先补齐缺失图片'],['hold','延续上一帧，保留原时长'],['skip','跳过缺帧，缩短时长']]} onChange={H}/></Field></>:<small>编号连续，无缺帧。</small>}
   <Switch checked={place} onChange={A}>同时追加到主画面轨末尾</Switch>
   <small>将在工程文件夹内生成独立的 FFV1 序列素材。保留源图片，后续修改原图后需要重新导入。浮点与高位深来源转换为整数通道。</small></>:<Empty icon={Images} title="把连续图片读作一段视频">选择同一文件夹中任意一张编号图片，如 shot_0001.png。程序会按编号查找同组图片，核对缺帧后再生成素材。</Empty>}
  </div>
 </Modal>
}
