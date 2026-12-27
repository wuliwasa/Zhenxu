import React,{useState,useEffect,useRef} from 'react'
import {type LayerInfo,type LayerOptions} from '../core/psd'
import {blendNames} from '../core/looks'
import {Layers,FileUp,LoaderCircle,EyeOff,Scan,ImageIcon} from 'lucide-react'
import {Modal,Button,Field,Footer,Switch,Tabs,NumberBox} from './common'
import {close,run,call,popup,useProject,toast} from './store'
import './psd.css'
export function PSDDialog(){
 const p=useProject(),[rev]=useState(p.revision)
 const [d,D]=useState<LayerInfo>(),[loading,L]=useState(false),[busy,B]=useState(false),[ids,I]=useState<number[]>([])
 const [seconds,S]=useState(5),[mode,M]=useState<'layers'|'image'>('layers'),[reference,R]=useState(true),[groups,G]=useState(true)
 const running=useRef(true)
 useEffect(()=>{running.current=true;return ()=>{running.current=false}},[])
 const cancel=()=>{void call('psd-cancel',{token:d?.token}).catch(()=>{});close()}
 const choose=async()=>{
   L(true)
   const next=await run<LayerInfo>('psd-read')
   if(!running.current){if(next)void call('psd-cancel',{token:next.token}).catch(()=>{});return}
   if(next){
      D(next)
      R(next.merged)
      const items=next.layers.filter(a=>a.usable)
      I(items.length<=122?items.map(x=>x.index):items.filter(x=>!x.hidden).slice(0,122).map(x=>x.index))
      M(items.length?'layers':'image')
   }
   L(false)
 }
 const apply=async()=>{
   if(!d)return
   B(true)
   const options:LayerOptions={token:d.token,mode,ids,reference:mode==='layers'&&d.merged&&reference,groups,seconds}
   const id=await run<string>('psd',{options,project:p.id,revision:rev})
   if(id)popup('tasks',{id})
   else B(false)
 }
 const layers=mode==='layers',ready=d&&(layers?!!ids.length&&ids.length<=122:d.merged)&&!loading&&rev===p.revision
 const selected=new Set(ids)
 return <Modal title="导入分层设计稿" wide={d?'psd-dialog':'medium'} onCancel={cancel} footer={d?<Footer onCancel={cancel} left={<small>{rev!==p.revision?'工程已经改动，请重新载入。':layers?ids.length+' 个图层 · 创建独立时间线':'仅使用文件内保存的合并图'}</small>} ok="开始导入" onOK={apply} busy={busy} disabled={!ready}/>:undefined}>
 {!d?<div className="psd-open"><Layers size={34} color="var(--mint)"/><h3>PSD / PSB　·　按图层剪辑</h3><p>每个勾选的图层会放在独立轨道上。可分别设置运动、特效和透明度。原设计稿保持不变。</p>
  <Button className="primary" icon={loading?LoaderCircle:FileUp} onClick={choose} disabled={loading}>{loading?'读取图层中':'选择设计稿'}</Button>
  <small>支持 RGB 8 位，画布每边不超过 8192 像素，文件不超过 550 MB。</small></div>:
 <div className="psd-grid">
  <section>
    <div className="row"><b className="ellipsis grow">{d.name}</b><button className="link" disabled={loading||busy} onClick={choose}>重选</button></div>
    <div className="psd-thumb">{d.thumb?<img src={d.thumb} alt="文件中保存的合并图" width={d.w} height={d.h}/>:<small>此文件未提供合并图</small>}</div>
    <div className="between"><small>{d.w} × {d.h}　·　{d.layers.length} 层</small><small>原稿合并图</small></div>
    <div className="row"><span className="grow">初始时长</span><NumberBox label="初始时长" min={.1} max={3600} step={.1} value={seconds} unit="秒" onChange={S}/></div>
    {layers&&<><Switch checked={groups} onChange={G}>按原稿文件夹组合片段</Switch><Switch disabled={!d.merged} checked={reference} onChange={R}>附加隐藏的合并图对照轨</Switch></>}
    {layers&&<div className="psd-warnings scroll">{d.layers.length>122&&<p>每次最多 122 层。当前已预选前 122 个可见层。</p>}{d.warnings.map(x=><p key={x}>{x}</p>)}<small>位图蒙版和剪贴范围将合入相应图层的透明度。</small></div>}
  </section>
  <aside>
   <Tabs items={[[ 'layers','按图层拆分',Layers],['image','仅合并图',ImageIcon]]} value={mode} onChange={M}/>
   {layers?<><div className="row"><button className="link" onClick={()=>I(d.layers.filter(x=>x.usable).slice(0,122).map(x=>x.index))}>全选</button><button className="link" onClick={()=>I(d.layers.filter(x=>x.usable&&!x.hidden).slice(0,122).map(x=>x.index))}>仅可见</button><button className="link" onClick={()=>I([])}>清空</button><span className="grow"/><small>按叠放顺序</small></div>
    <div className="psd-layers scroll">{d.layers.slice().reverse().map(x=><label key={x.index} className={x.hidden?'muted':''}>
      <input type="checkbox" checked={selected.has(x.index)} disabled={!x.usable} onChange={e=>{
         if(e.currentTarget.checked&&ids.length>=122)return toast('每次最多导入 122 层。',true)
         I(selected.has(x.index)?ids.filter(i=>i!==x.index):[...ids,x.index])
      }}/>
      <span className="grow"><span className="ellipsis">{x.group&&<small>{x.group} / </small>}{x.name}</span><small>{x.usable?x.w+'×'+x.h+' · '+blendNames[x.blend]+' · '+Math.round(x.opacity*100)+'%':'无可导入像素'}{x.mask?' · 蒙版':''}{x.clipped?' · 剪贴':''}</small></span>
      {x.hidden&&<EyeOff size={15}/>}
    </label>)}</div></>:<div className="psd-open"><Scan color="var(--mint)"/>{d.merged?'按照文件保存的合并外观导入为单张图片。':'缺少合并图，请切换到分层模式。'}</div>}
  </aside>
 </div>}
 </Modal>
}
