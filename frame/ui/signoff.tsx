
import React,{useEffect,useState,useRef} from 'react'
import {Check,ChevronLeft,ChevronRight,FileCheck2,FileVideo2,FolderOpen,MessageSquareMore,Play,RotateCcw,TriangleAlert,Film,LoaderCircle,CheckCircle2,ClipboardCheck} from 'lucide-react'
import {type DeliveryView,type Decision,type SignoffInfo} from '../core/signoff'
import {type Report,type Clip,tc,clamp,end,fpsText,active} from '../core/model'
import {Button,Modal,Empty,Icon,Select} from './common'
import {run,set,edit,call,fail,state,useProject,close,toast,when,gotoFrame,popup,basename} from './store'
import {useDeliveryPreview,useDeliveryPixel} from './delivery-preview'
import './signoff.css'
export function SignoffDialog({data}:{data:DeliveryView}){
 const p=useProject(),[idx,I]=useState(data.index||0),r=data.reports[idx],d=r.delivery!
 const [original,O]=useState(false),[fault,E]=useState(false),[loading,L]=useState(false),[ready,R]=useState(false),[pos,P]=useState(0)
 const [status,V]=useState<SignoffInfo>(),[name,N]=useState(''),[text,T]=useState(''),[busy,B]=useState(false)
 const {view,failed,onError}=useDeliveryPreview(status?.available?r.output:undefined)
 const pixel=useDeliveryPixel(view,pos,original)
 const source=view?.url
 const media=useRef<HTMLVideoElement>(null)
 const args={task:data.id,index:idx}
 const problems=r.issues.filter(x=>x.kind!=='info')
 const last=status?.decisions[0]
 const tracking=()=>{if(media.current)P(clamp(Math.floor(media.current.currentTime*d.fps+.0001),0,d.frames-1))}
 useEffect(()=>{
   let live=true
   L(true);V(undefined);O(false);E(false);P(0);R(false);T('')
   call<SignoffInfo>('review-info',args).then(async v=>{
     if(!live)return
     V(v)

   }).catch(e=>{if(live){E(true);fail(e)}}).finally(()=>{if(live)L(false)})
   return ()=>{live=false}
 },[data.id,idx])
 const seek=(f:number)=>{
   const v=media.current
   if(!v||!ready)return
   v.pause()
   const frame=clamp(f,0,d.frames-1)
   v.currentTime=(frame+.25)/d.fps
   P(frame)
 }
 const jump=async(f=pos,feedback='',execute=false)=>{
   if(!status?.live){toast('工作时间线已变化。可从独立工程副本继续，或重新导出当前版本。',true);return}
   if(p.active!==r.sequence&&!await edit('查看交付版',{op:'activate',id:r.sequence}))return
   const seq=active(state.snap!.project)
   const clip=seq.tracks.filter(t=>!t.hidden&&t.type==='video').flatMap(t=>t.clips).find(c=>!c.locked&&!c.hidden&&!c.adjustment&&c.start<=f&&end(c)>f)
   close()
   gotoFrame(f,clip?[clip.id]:[])
   const spec={...r.moviePlan,mode:'edit' as const,ids:[],selected:clip?[clip.id]:[],frame:f,export:true,useAI:true,useCloud:false,prompt:feedback,repairs:2}
   set(feedback?{right:'agent',agent:spec}:{right:'review',report:r})
   if(execute&&feedback){
     const id=await run('agent',spec)
     if(id)set({progress:id})
   }
 }
 const submit=async(type:Decision['type'],execute=false)=>{
    if(busy)return
    media.current?.pause()
    B(true)
    try{
      const frame=media.current?clamp(Math.floor(media.current.currentTime*d.fps+.0001),0,d.frames-1):pos
      const result=await call<Decision>('review-decision',{...args,frame,type,text,reviewer:name})
      T('');V(q=>q?{...q,decisions:[result,...q.decisions]}:q)
      if(execute)await jump(result.frame,result.text,true)
    }catch(e){fail(e)}finally{B(false)}
 }
 const title=last?.type==='accepted'?'已通过':last?.type==='changes'?'已退回':'待验收'
 const goFile=(file:string)=>run('reveal',{file})
 return <Modal title="成片验收" wide="signoff" onCancel={()=>{if(!busy)close()}} heading={<>
   <div className={'review-pill '+(last?.type||'')}>{title}</div><span className="grow"/>
   {data.reports.length>1&&<Select className="delivery-choose" label="交付版本" disabled={busy} items={data.reports.map((r,i)=>[i,(i+1)+'  '+r.title])} value={idx} onChange={v=>{V(undefined);I(+v)}}/>}
 </>} footer={<>
   <Button icon={FolderOpen} title={r.output} onClick={()=>goFile(r.output!)}>成片文件</Button>
   <Button icon={Film} title={d.snapshot} disabled={!status?.snapshot} onClick={()=>goFile(d.snapshot!)}>工程副本</Button>
   <button className="link" disabled={!status?.live||busy} onClick={()=>jump()}>定位工作时间线</button>
   <span className="grow"/>
   <Button disabled={!ready||busy||!text.trim()} title="把当前帧和修改意见保存在本机" icon={RotateCcw} onClick={()=>submit('changes')}>退回修改</Button>
   {status?.live&&<Button title="提交意见，助手在本机修改该帧所在镜头，另存新工程并导出复检" disabled={!ready||busy||!text.trim()} onClick={()=>submit('changes',true)}>退回并返工</Button>}
   <Button className="primary" disabled={!ready||busy||!status?.snapshot||!!status?.missing?.length||!!failed} icon={busy?LoaderCircle:FileCheck2} onClick={()=>submit('accepted')}>{busy?'核对文件…':'验收通过'}</Button>
 </>}>
  <div className="sign-layout">
   <section className="sign-film">
    <div className="between"><strong className="ellipsis">{r.title}</strong><small>v{r.revision}　{d.width} × {d.height}　{fpsText(d.fps)} fps　{d.frames} 帧</small></div>
    <div className={'sign-projector'+(view?.alpha?' check-alpha':'')}>
    {fault||failed?<Empty title="此成片暂时无法播放">{failed||'可定位文件后检查，或重新导出。'}</Empty>:source?<video key={source} ref={media} width={960} height={540} preload="auto" onError={onError} onLoadedData={()=>R(true)} onCanPlay={()=>R(true)} onTimeUpdate={tracking} onSeeked={tracking} onPause={tracking} src={source} controls={!original} controlsList="nodownload" disablePictureInPicture/>:<Empty icon={loading||status?.available?LoaderCircle:FileVideo2} title={loading?'读取交付记录':status?.available?'正在准备本地播放文件':'成片已移动或大小有变化'}/>}
    {original&&source&&<div className="sign-original">{pixel?.url?<img src={pixel.url} alt={'交付文件的第 '+(pos+1)+' 帧'}/>:<span>{pixel?.error||'读取交付文件原帧…'}</span>}</div>}
    {view?.proxy&&!original&&<span className="sign-flag">本机代理 · {view.codec}</span>}
    </div>
    <div className="row sign-counter"><button className="link" disabled={!ready} aria-pressed={original} title="直接从交付文件取一帧，预览长边上限 4096 像素" onClick={()=>{media.current?.pause();O(v=>!v)}}>{original?'返回播放':'核对原帧'}</button><Icon icon={ChevronLeft} title="前一帧" disabled={!ready} onClick={()=>seek(pos-1)}/><time>{tc(pos,d.fps)}</time><Icon icon={ChevronRight} title="后一帧" disabled={!ready} onClick={()=>seek(pos+1)}/><div className="sign-strip">
      <input type="range" aria-label="验收定位" min="0" max={d.frames-1} value={pos} onChange={e=>seek(+e.target.value)}/>
      {problems.slice(0,150).map((q,i)=><i title={q.name} key={i} style={{left:100*q.f/d.frames+'%'}}/>)}
    </div><time>{tc(d.frames,d.fps)}</time></div>
    <div className="sign-opinion">
     <div className="between"><strong className="row"><MessageSquareMore size={16}/>验收意见</strong><input aria-label="审核人" value={name} maxLength={48} placeholder="审核人（本机用户）" onChange={e=>N(e.target.value)}/></div>
     <textarea aria-label="验收意见" value={text} onChange={e=>T(e.target.value)} maxLength={1200} placeholder="意见会记录当前帧。退回后可将要求带回剪辑助手，例如“选中片段降低亮度，缩小到 95%”。" rows={2}/>
     <small>{status&&!status.live?'工作时间线已有改动，此处验收保留的交付文件。':'验收会核对成片、工程和附件。意见仅存本机。'}</small>
    </div>
   </section>
   <section className="sign-side scroll">
    {last&&<div className="decision-row"><div className="between"><strong>{title} · {last.reviewer}</strong><time>{tc(last.frame,d.fps)}</time></div>
     <p>{last.text||'无附加意见'}</p>
     <div className="row"><button className="link" onClick={()=>goFile(last.sheet)}>查看验收单</button>
     {last.type==='changes'&&status?.live&&<button className="link" onClick={()=>jump(last.frame,last.text)}>带到助手修改</button>}</div></div>}
    <h3 className="row"><ClipboardCheck size={16}/>交付核对</h3>
    {d.checks.map((v,i)=><button key={i} className={'sign-line '+v.status} title={v.detail} onClick={()=>seek(v.f||0)}>{v.status==='check'?<TriangleAlert size={14}/>:<Check size={14}/>}<span className="grow">{v.name}</span><strong>{v.actual}</strong></button>)}
    {!!r.attachments?.length&&<><h3 className="between">交付附件<small>{r.attachments.length} 份</small></h3>
    {r.attachments.map(a=><button key={a.file} className="sign-file" title={basename(a.file)} onClick={()=>goFile(a.file)}><FolderOpen size={14}/><span className="ellipsis">{a.label}</span><small>{a.size?(a.size/1048576).toFixed(2)+' MB':''}</small></button>)}
    {!!status?.missing?.length&&<p className="red">请核对移动或改变过的附件 · {status.missing.join('、')}</p>}</>}
    <h3 className="between">复核位置<small>{problems.length} 处</small></h3>
    {!problems.length?<p className="row"><CheckCircle2 size={15}/>自动检查未发现待确认项</p>:problems.slice(0,300).map((q,i)=><button className="sign-issue" key={i} onClick={()=>seek(q.f)}><span className="row"><time>{tc(q.f,d.fps)}</time>{q.name}</span><p>{q.detail}</p></button>)}
    {!!r.notes?.length&&<details><summary>选镜与返工依据</summary>{r.notes.map((n,i)=><p key={i}>{n}</p>)}</details>}
    <details><summary>交付文件与校验值</summary><p>{basename(r.output!)}<br/>{d.videoSha}</p><p>{basename(d.snapshot!)}<br/>{d.snapshotSha}</p>{r.attachments?.map(a=><p key={a.file}>{basename(a.file)}<br/>{a.sha}</p>)}</details>
    {(status?.decisions.length||0)>1&&<details><summary>历次意见</summary>{status!.decisions.slice(1).map(x=><button className="sign-issue" key={x.time} onClick={()=>seek(x.frame)}><strong>{x.type==='accepted'?'通过':'修改'} · {when(x.time)}</strong><p>{x.reviewer}　{x.text}</p></button>)}</details>}
   </section>
  </div>
 </Modal>
}
