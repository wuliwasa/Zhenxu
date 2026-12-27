
import React,{useState} from 'react'
import {History,ScanSearch,FolderOpen,Package,Save,Copy,Clock3,Flag,RotateCcw,Lock,MapPin,FileCheck,Keyboard} from 'lucide-react'
import {type Mark,type Track,type Project,type Clip,parseTC,tc,clamp,active,lengthOf} from '../core/model'
import {clock} from './clock'
import {use,useProject,useSeq,set,state,call,run,fail,toast,close,popup,edit,restore,gotoFrame,focus,when,version,dirname} from './store'
import {Button,Modal,Select,Footer,Field,Switch,Text,NumberBox,Icon,FolderPick,Tabs} from './common'
export function ConflictDialog(){
 const snap=use('snap')!,p=snap.project,save=use('save')
 return <Modal title="磁盘上的工程已变化" wide="medium" footer={<>
  <Button onClick={close}>暂不处理</Button><span className="grow"/>
  <Button icon={Copy} onClick={()=>popup('duplicate')} disabled={!!save}>另存当前副本</Button>
  <Button className="primary" icon={RotateCcw} onClick={()=>run('reload')} disabled={!!save}>重新载入磁盘版本</Button>
 </>}>
  <div className="form"><p>其他窗口可能已保存了新版本，或工程文件被移动。帧序已停止本次写入，保留了磁盘上的文件。</p>
  <Field label={'当前工作区 · '+version(p.revision)}><div style={{overflowWrap:'anywhere'}}>{snap.file}</div></Field>
  <p className="hint">另存会保留当前工作区最后一次成功保存的版本，不包含刚才未提交的操作。重新载入会关闭外部 Agent 连接，按磁盘内容重开工程。</p></div>
 </Modal>
}
export function DuplicateDialog({pack=false}:{pack?:boolean}){
 const snap=use('snap')!,p=snap.project,prefs=use('prefs')
 const [name,N]=useState(p.name+(pack?' 交付':' 副本')),[dir,D]=useState(prefs.directory),[all,A]=useState(pack),[includeRecords,E]=useState(false)
 async function save(){
  if(!name.trim())return
  const id=await run('duplicate',{dir,name:name.trim(),pack:all,includeRecords})
  if(id)popup('tasks',{id})
 }
 return <Modal title="另存工程" wide="medium" footer={<Footer ok={all?'打包':'另存'} onOK={save} disabled={!name.trim()}/>}>
  <div className="form"><Field label="副本名称"><input type="text" value={name} maxLength={90} data-autofocus onChange={e=>N(e.target.value)}/></Field>
  <Field label="保存位置"><FolderPick value={dir} onChange={D}/></Field>
  <Switch checked={all} onChange={A}>收集全部原始素材，供团队交接</Switch>
  <Switch checked={includeRecords} onChange={E}>同时复制 Agent 剪辑过程</Switch>
  {includeRecords&&<p className="warn-note">接收人将看到各步时间线、历史画面、任务要求和复核记录。过程文件夹「.帧序过程」需与工程一起保留。</p>}
  <p className="hint">{all?'将 '+p.media.length+' 份素材和所有时间线复制到新的独立目录。素材使用相对路径，复制后逐个校验。接收方可在工程菜单选择「核对打包素材」。':'复制当前工程和所有时间线，保留对原素材的引用。'}手动保存的版本历史和临时缓存不随副本迁移。</p>
  </div>
 </Modal>
}
export function Rename({track}:{track?:Track}){
 const p=useProject(),[v,V]=useState(track?.name||p.name),[db,B]=useState(track?.db||0)
 const save=async()=>{
  if(!v.trim())return
  const r=await edit(track?'设置轨道':'重命名工程',track?{op:'track',id:track.id,patch:{name:v.trim(),db}}:{op:'project',patch:{name:v.trim()}})
  if(r)close()
 }
 return <Modal title={track?'轨道属性':'重命名工程'} footer={<Footer onOK={save} disabled={!v.trim()} ok="保存"/>}>
  <div className="form">
   <Field label="名称" tip={track?'':'修改工程内显示的名称，已有文件和文件夹位置保持不变。'}><input type="text" data-autofocus maxLength={90} value={v} onChange={e=>V(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)void save()}}/></Field>
   {track&&track.type!=='text'&&<div className="field"><span>轨道音量</span><NumberBox value={db} label="轨道音量" min={-60} max={18} step={.5} unit="dB" onChange={B}/></div>}
  </div>
 </Modal>
}
export function MarkDialog({data}:{data:{mark?:Mark,frame?:number,region?:Mark['region'],review?:Mark['review'],source?:Mark['source'],text?:string}}){
 const s=useSeq(),mark=data.mark
 const [at,T]=useState(tc(mark?.frame??data.frame??clock.frame,s.fps)),[v,V]=useState(mark?.text||data.text||''),[kind,K]=useState<Mark['kind']>(mark?.kind||(data.region?'warn':'note'))
 const save=async()=>{
  try{
   const frame=parseTC(at,s.fps)
   const x={text:v.trim()||'标记 '+(s.marks.length+1),frame,kind}
   const r=await edit(mark?'编辑标记':'添加标记',mark?{op:'mark',id:mark.id,patch:x}:{op:'marker',...x,region:data.region,review:data.review,source:data.source})
   if(r){close();set({left:'markers'});gotoFrame(frame)}
  }catch(e){fail(e)}
 }
 return <Modal title={mark?'编辑标记':data.region?'记录复查区域':'添加标记'} footer={<Footer ok="保存标记" onOK={save}/>}>
  <div className="form"><Field label="备注"><textarea rows={4} data-autofocus placeholder="记录这里需要复查的细节…" value={v} onChange={e=>V(e.target.value)} maxLength={2000} onKeyDown={e=>{if(e.ctrlKey&&e.key==='Enter')void save()}}/></Field>
   <Field label="时间码"><input type="text" className="mono" value={at} onChange={e=>T(e.target.value)}/></Field>
   <Tabs small value={kind} items={[[ 'note','备注'],['warn','待复查'],['ok','通过']]} onChange={K}/>
  </div>
 </Modal>
}
export function GoTo(){
 const s=useSeq(),[v,V]=useState(tc(clock.frame,s.fps))
 const go=()=>{
  try{const f=parseTC(v,s.fps);if(f>Math.max(lengthOf(s),s.fps*36000))throw Error('超出可定位范围');gotoFrame(f);close()}catch(e){fail(e)}
 }
 return <Modal title="定位播放头" footer={<Footer onOK={go} ok="定位"/>}>
  <div className="form"><Field label="时间码或秒数" tip="按时、分、秒、帧输入，也可以直接输入 12.5 等秒数。">
   <input type="text" className="mono" value={v} data-autofocus onChange={e=>V(e.target.value)} onKeyDown={e=>{
    if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();e.stopPropagation();go()}
   }}/>
  </Field></div>
 </Modal>
}
export function HistoryDialog(){
 const snap=use('snap')!,p=snap.project
 const [rev,V]=useState<number>()
 return <Modal title="版本记录" wide="large" footer={rev?<Footer ok={'恢复 '+version(rev)} onCancel={()=>V(undefined)} onOK={async()=>{if(await restore('history',rev))close()}} left={<small>当前版本保留，恢复结果保存为新版本。</small>}/>:<><small>保留最近 100 条记录，可撤销并重做。</small><span className="grow"/><Button onClick={close}>完成</Button></>}>
  <div className="history-list">
   {snap.history.map(x=><div className={'history-entry'+(p.revision===x.revision||rev===x.revision?' current':'')} key={x.revision}>
    <time>{version(x.revision)}</time><div><h4 className="ellipsis">{x.label}</h4><small>{x.by}　{when(x.time)}</small></div>
    {x.revision===p.revision?<span className="accent small">当前版本</span>:<><Button icon={ScanSearch} size={14} className="smol" disabled={!lengthOf(active(p))} onClick={()=>popup('compare',{rev:x.revision})}>同帧对比</Button><Button className="smol" onClick={()=>V(x.revision)}>恢复</Button></>}
   </div>)}
  </div>
 </Modal>
}
