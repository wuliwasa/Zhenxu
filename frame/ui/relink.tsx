import React,{useEffect,useState} from 'react'
import {FolderSearch,ShieldCheck,FolderOpen,Link2,AlertCircle,LoaderCircle} from 'lucide-react'
import type {RelinkPlan} from '../desktop/relink'
import {Modal,Footer,Button,Switch,Empty} from './common'
import {useProject,use,run,close,running} from './store'
export function RelinkDialog({verify}:{verify?:boolean}){
 const p=useProject(),tasks=use('tasks')
 const [job,J]=useState(''),[checked,C]=useState<Set<string>>(new Set()),[choosing,S]=useState(false)
 const task=tasks.find(t=>t.id===job),busy=task&&running(task),result=task?.result
 const scan=task?.kind==='locate'?result as RelinkPlan:undefined
 useEffect(()=>{if(scan)C(new Set(scan.rows.filter(r=>!!r.match&&r.signature).map(r=>r.id)))},[scan])
 const start=async(commit=false)=>{
   S(true)
   const id=await run<string>(commit?'commit-links':verify?'verify-pack':'scan-links',{task:job,ids:[...checked]})
   if(id){if(job)void run('task',{id:job,action:'dismiss'});J(id)}
   S(false)
 }
 const cancel=()=>{if(job)void run('task',{id:job,action:busy?'cancel':'dismiss'});close()}
 const offline=p.media.filter(a=>a.offline||a.changed)
 const matched=scan?.rows.filter(r=>r.match)||[],stale=!!scan&&p.revision!==scan.revision
 const title=verify?'核对打包素材':'批量重连原片'
 const ok=busy?'取消任务':!task?(verify?'开始核对':'选择素材文件夹'):scan&&matched.length?'链接 '+checked.size+' 份':'关闭'
 const again=task&&!busy&&!verify&&task.kind!=='relink'
 return <Modal title={title} wide={scan?.rows.length?'xl':'medium'} onCancel={cancel}
   footer={busy?<Button onClick={cancel}>取消任务</Button>:<Footer ok={ok} onOK={()=>!task?start():scan&&matched.length?start(true):cancel()} busy={choosing}
     disabled={!!(scan&&matched.length&&(!checked.size||stale))} onCancel={cancel}
     left={again?<Button icon={FolderOpen} onClick={()=>start()}>换个文件夹</Button>:undefined}/>}>
  {!task?<div className="form">
    {verify?<><h3 className="row"><ShieldCheck size={18}/> 检查交付文件是否完整</h3><p className="hint">按工程目录内的「素材校验.json」逐个读取打包原片，核对完整 SHA-256 校验值。不会改动工程和文件。</p></>:
    <><h3 className="row"><FolderSearch size={18}/> {offline.length?'有 '+offline.length+' 份素材离线或已经变动':'检查并找回本地原片'}</h3>
    <p className="hint">选择搬移后的素材文件夹，连同子目录一起查找。将按文件名、大小与内容采样匹配，重连前逐项核对，遇到重名冲突可在素材上右键单独链接。</p>
    {offline.slice(0,5).map(a=><small key={a.id} className="ellipsis" title={a.path}>{a.name}</small>)}</>}
  </div>:busy?<div className="form"><h3 className="row"><LoaderCircle size={16} className="spin"/>{task.detail}</h3><progress value={task.progress} max={1} style={{width:'100%',accentColor:'var(--mint)'}}/></div>:
   scan?.rows.length?<div className="form">
    <div className="row"><h3>{scan.message}</h3><span className="grow"/><Switch checked={!!matched.length&&checked.size===matched.length} disabled={!matched.length} onChange={v=>C(new Set(v?matched.map(m=>m.id):[]))}>全选可用匹配</Switch></div>
    <p className="hint ellipsis" title={scan.folder}>{stale?'工程已有更新，请重新选择文件夹。':'查找范围　'+scan.folder}</p>
    <div className="scroll link-candidates">{scan.rows.map(r=><label key={r.id} className={'link-candidate'+(checked.has(r.id)?' on':'')}>
      <input type="checkbox" aria-label={r.name} checked={checked.has(r.id)} disabled={!r.match||stale} onChange={e=>{const list=new Set(checked);if(e.target.checked)list.add(r.id);else list.delete(r.id);C(list)}}/>
      <div className="grow"><strong className="ellipsis">{r.name}</strong><small title={r.source} className="ellipsis">{r.source}</small>{r.match&&<small className="ellipsis" title={r.match}>→ {r.match}</small>}</div>
      <span className="row" style={{color:r.signature?'var(--mint)':'var(--warn)'}}>{r.match?<Link2 size={13}/>:<AlertCircle size={13}/>}{r.reason}</span>
    </label>)}</div>
    <p className="hint">旧素材若仅同名同大小，需手动勾选。确认后还会核对媒体参数，可用 Ctrl Z 撤回此次重连。</p>
   </div>:<div className="form"><h3>{task.detail}</h3>{result?.issues?.length>0&&<div className="scroll link-candidates">{result.issues.map((a:string,i:number)=><p key={i} className="hint">{a}</p>)}</div>}</div>}
 </Modal>
}
