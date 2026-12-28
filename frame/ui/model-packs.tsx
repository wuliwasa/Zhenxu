import React,{useEffect,useState} from 'react'
import {Download,LoaderCircle} from 'lucide-react'
import {packs,packLabel,type PackId,type PackState} from '../core/model-packs'
import {sizeLabel} from '../core/model'
import {Button,Modal} from './common'
import {call,fail,use,popup,close} from './store'
import './model-packs.css'

export function OptionalPack({id,children}:{id:PackId;children?:React.ReactNode}){
 const pack=packs.find(p=>p.id===id)!
 return <Modal title={pack.label+' · 可选功能'} footer={<>
   <Button onClick={close}>返回</Button><span className="grow"/>
   <Button className="primary" onClick={()=>popup('settings',{tab:'agent',pack:id})}>查看离线模型包</Button>
 </>}>
  <div className="form">
   <strong>这项操作需要「{pack.label}」包 · {sizeLabel(pack.bytes)}</strong>
   <small>{pack.description}。可使用配套的 .zxmodel 文件安装，不会自动下载。</small>
   {children}
  </div>
 </Modal>
}

export function OfflineModels({busy,onBusy,expand}:{busy:boolean;onBusy:(v:boolean)=>void;expand?:boolean}){
 const prefs=use('prefs')
 const [open,O]=useState(!!expand)
 const [loading,L]=useState(false),[status,S]=useState('')
 const enabled=packs.filter(p=>prefs.packs?.[p.id]).length
 useEffect(()=>{
   const progress=(event:Event)=>{
     const {id,pct}=(event as CustomEvent<{id:PackId;pct:number}>).detail
     if(loading)S('正在校验并安装'+packLabel(id)+' · '+pct+'%')
   }
   document.addEventListener('zx-model-progress',progress)
   return ()=>document.removeEventListener('zx-model-progress',progress)
 },[loading])
 const add=async()=>{
   onBusy(true);L(true);S('')
   try{
     const added=await call<{id:PackId;added:boolean;packs:PackState}|undefined>('install-model')
     if(added)S('「'+packLabel(added.id)+'」'+(added.added?'已安装，可用于下一次任务。':'已经就绪，无需重复安装。'))
   }catch(e){S('安装未完成，其他功能可继续用。');fail(e)}
   finally{L(false);onBusy(false)}
 }
 return <details className="settings-fold offline-models" open={open} onToggle={e=>O(e.currentTarget.open)}>
   <summary>本机模型 · 按需安装 <span>{enabled} / {packs.length} 已就绪</span></summary>
   <div className="form">
     <small>手动剪辑、导出和外部直剪无需本机模型。识别字幕只需字幕包。安装过程全程离线。</small>
     <div>{packs.map(item=><div className="pack-line" key={item.id}>
       <div><strong>{item.label}</strong><small>{item.description}</small></div>
       {prefs.packs?.[item.id]?<span className="pack-ready">已就绪</span>:<span title="可选包大小">{sizeLabel(item.bytes)}</span>}
     </div>)}</div>
     {enabled<packs.length&&<div className="row"><Button disabled={busy||loading} icon={loading?LoaderCircle:Download} onClick={add}>添加离线模型包</Button><small>选择配套的 .zxmodel 文件</small></div>}
     {status&&<small role="status">{status}</small>}
   </div>
 </details>
}
