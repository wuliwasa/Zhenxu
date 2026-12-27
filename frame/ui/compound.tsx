
import React,{useState} from 'react'
import {Layers,RefreshCw,ArrowUpRight,UnfoldVertical,CircleCheck} from 'lucide-react'
import {active,findClip,mediaBy,tc,lengthOf,sizeLabel,type Asset,type Clip} from '../core/model'
import {prepareComposite,instances} from '../core/compound'
import {state,use,useProject,getP,edit,close,popup,confirmIt,run,toast} from './store'
import {Button,Switch,Modal,Footer,Field,Select,Empty} from './common'
export function openSub(a:Asset){
 if(a.compound)return edit('打开子时间线',{op:'activate',id:a.compound.sequence})
}
export function expandSub(c:Clip){
 confirmIt('展开复合片段','用子时间线中的原始轨道替换当前引用。外层单独设置的效果和变换会随引用移除，可撤销。',()=>edit('展开复合片段',{op:'expand',id:c.id},true),'展开原轨道')
}
export function CompoundDialog({data}:{data:{ids?:string[];asset?:string}}){
 const p=useProject(),s=active(p),[revision]=useState(p.revision)
 const old=mediaBy(p,data.asset)
 const [name,N]=useState('复合片段 '+(1+p.media.filter(a=>a.compound).length))
 const [alpha,A]=useState(true),[busy,B]=useState(false)
 const parents=old?instances(p,old.id):[]
 const options=p.sequences.filter(s=>parents.some(x=>x.s.id===s.id))
 const [parent,R]=useState(options.find(o=>o.id===s.id)?.id||options[0]?.id||'')
 const payload={...data,alpha,name,parent,revision,project:p.id}
 const submit=async()=>{
   B(true)
   const id=await run('compound',payload)
   if(id)popup('tasks',{id});else B(false)
 }
 let preview
 try{preview=prepareComposite(p,payload)}catch(e){
   return <Modal title="复合片段"><Empty icon={Layers} title="检查所选片段">{(e as Error).message}</Empty></Modal>
 }
 const stale=p.revision!==revision,seq=preview.seq,n=lengthOf(seq)
 const estimated=(preview.audioOnly?290000:seq.w*seq.h*(preview.alpha?.85:.5)*seq.fps)*n/seq.fps
 return <Modal title={old?'更新复合片段':'创建复合片段'} wide="medium"
 footer={<Footer ok={old?parent?'更新并返回':'更新复合素材':'创建复合片段'} busy={busy} onOK={submit} disabled={stale||!old&&!name.trim()}/>}>
 <div className="form">
  {old?<><strong>{old.name}</strong><small>将用当前子时间线发布新版本，同步 {parents.length} 处引用。原有的已裁切引用保留范围，完整引用跟随新时长。本轨后方片段会顺移。</small>
   {options.length>0&&<Field label="完成后返回"><Select label="父时间线" value={parent} onChange={R} items={options.map(x=>[x.id,x.name])}/></Field>}</>:<>
  <Field label="名称"><input data-autofocus maxLength={80} type="text" aria-label="复合片段名称" value={name} onChange={e=>N(e.target.value)}/></Field>
  {!preview.audioOnly&&<Switch checked={alpha} onChange={A}>透明背景，保留下层画面</Switch>}</>}
  <div className="facts"><div><span>内容</span><span>{seq.tracks.length} 条轨道 · {seq.tracks.flatMap(t=>t.clips).length} 个片段</span></div>
   <div><span>时长</span><span>{tc(n,seq.fps)} · {n} 帧</span></div>
   <div><span>格式</span><span>{preview.audioOnly?'WAV · 24 bit':(seq.w+' × '+seq.h+' · '+(preview.alpha?'ProRes 4444 + Alpha':'ProRes 422 HQ'))}</span></div>
   <div><span>预估空间</span><span>约 {sizeLabel(estimated)}，另需本机代理空间</span></div>
  </div>
  <small>{old?'发布后，外层复合素材如有更新提示，请再向上更新一层。':'原始轨道保存在独立子时间线。新引用位于最高选中画面层的位置，未选中的图层保持原轨道。每次更新会写入新的本地文件。'}</small>
  <small>任务期间可以预览。修改工程会使这次合成停止提交。</small>
  {stale&&<p className="red">工程已有修改，请关闭后重新打开。</p>}
 </div>
 </Modal>
}
export function CompoundDetails({a,c}:{a:Asset;c:Clip}){
 if(!a.compound)return null
 return <div className="sub-controls">
  <div className="row"><Layers size={14}/><b className="ellipsis">{a.name}</b><span className="grow"/>{a.compound.dirty?<span className="warn">待更新</span>:<CircleCheck size={14}/>}</div>
  <div className="row tight wrap"><Button className="smol" size={13} icon={ArrowUpRight} onClick={()=>openSub(a)}>进入子时间线</Button>
   <Button className="smol" onClick={()=>expandSub(c)}>展开</Button>
   {a.compound.dirty&&<Button className="smol" onClick={()=>popup('compound',{asset:a.id})}>更新</Button>}</div>
 </div>
}
