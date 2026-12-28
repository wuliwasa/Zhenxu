import React,{useEffect,useState} from 'react'
import {ArrowLeft,ArrowRight,Film,ScanSearch,LoaderCircle,Maximize2} from 'lucide-react'
import {tc,lengthOf,type Sequence} from '../core/model'
import {type SceneCheck,reviewShots} from '../core/shot-review'
import {clock} from './clock'
import {call,gotoFrame,popup,useSeq,useProject} from './store'
import {Modal} from './common'
import './shot-panel.css'
type Selection={which:number;center?:number}
type Reply={shots:SceneCheck[];samples:number[];preview?:{data:string};revision:number}
// Reuse the last two boards when opening/closing the enlarged view.
 // Sequence identity and revision make a previous draft ineligible.
const recent=new WeakMap<Sequence,Map<string,Reply>>()
function Strip({choose,focus,rows,zoom}:{choose:(v:Selection)=>void;focus:Selection;rows:SceneCheck[];zoom?:()=>void}){
 const s=useSeq(),p=useProject()
 const {which,center}=focus
 const key=[p.id,p.revision,which,center].join('/')
 const [record,R]=useState<Reply|undefined>(()=>recent.get(s)?.get(key)),[error,E]=useState('')
 const [load,reload]=useState(0)
 useEffect(()=>{
   if(record)return
   const ticket=crypto.randomUUID()
   let dead=false
   const timer=window.setTimeout(()=>{
     call<Reply>('film-screen',{project:p.id,sequence:s.id,revision:p.revision,offset:which,limit:1,center,ticket}).then(v=>{
       if(!dead&&v.revision===p.revision){
         const cache=recent.get(s)||new Map<string,Reply>()
         if(cache.size>=2)cache.delete(cache.keys().next().value!)
         cache.set(key,v);recent.set(s,cache);R(v)
       }
     }).catch(e=>{if(!dead)E(String(e.message||e).replace(/^Error invoking remote method.+?Error: /,''))})
   },115)
   return ()=>{dead=true;clearTimeout(timer);void call('film-screen-stop',{ticket}).catch(()=>{})}
 },[p.id,p.revision,s.id,which,center,load])
 const at=record?.shots.find(q=>q.id===rows[which]?.id)??rows[which],samples=record?.samples||[]
 const go=(index:number)=>{const q=rows[index];if(q){gotoFrame(q.start);choose({which:index})}}
 if(!at&&center==null)return <small>当前没有主画面镜头</small>
 return <div className="film-strip">
   <div className="film-tools">
     <button title="上一镜" aria-label="上一镜" disabled={which<1} onClick={()=>go(which-1)}><ArrowLeft size={13}/></button>
     <span>{rows.length?'第 '+(which+1)+' / '+rows.length+' 镜':'时间线'}</span>
     <button title="下一镜" aria-label="下一镜" disabled={which+1>=rows.length} onClick={()=>go(which+1)}><ArrowRight size={13}/></button>
     {zoom&&<button title="放大查看镜头和字幕" aria-label="放大逐镜对照" disabled={!record?.preview} onClick={zoom}><Maximize2 size={13}/></button>}
     {!!rows.length&&<button className="film-focus" title="以当前播放头为中心查看前后各四帧" onClick={()=>{
       if(center!=null)return choose({which})
       const f=Math.max(0,Math.min(lengthOf(s)-1,Math.round(clock.frame)))
       choose({which:Math.max(0,rows.findIndex(x=>x.start<=f&&x.until>f)),center:f})
     }}><ScanSearch size={13}/>{center==null?'播放头附近':'返回整镜'}</button>}
   </div>
   <div className="film-caption">{center!=null?'逐帧 · '+tc(center,s.fps):tc(at.start,s.fps)+' – '+tc(at.until-1,s.fps)}<span>{at?.labels.join(' · ')}</span></div>
   {error?<div className="film-placeholder">{error}<button className="link" onClick={()=>{E('');reload(load+1)}}>重试</button></div>:!record?<div className="film-placeholder"><LoaderCircle size={15} className="spin"/> 正在读取合成画面</div>:
     record.preview&&<div className="film-proof">
       <img draggable={false} alt="镜头合成画面，按下方帧号查看" src={'data:image/jpeg;base64,'+record.preview.data}/>
       <div style={{gridTemplateColumns:'repeat('+Math.min(3,samples.length)+',1fr)'}}>
         {samples.map(f=><button key={f} aria-label={'查看第 '+f+' 帧'} title={tc(f,s.fps)+' · 点击定位'} className={f===center?'film-current':undefined} onClick={()=>gotoFrame(f)}><span>{f===center?'当前 · ':''}{tc(f,s.fps)}</span></button>)}
       </div>
     </div>}
   <div className="film-words">
     {(record?.shots||(at?[at]:[])).flatMap(z=>z.lines).filter(q=>center==null||q.start<=center+4&&q.until>center-4).map((q,i)=>
       <button key={i} onClick={()=>gotoFrame(q.start)}><time>{tc(q.start,s.fps)}</time><span>{!q.caption&&'字卡 · '}{q.text}</span></button>)}
   </div>
 </div>
}
export function ShotZoom({start,exit,issue}:{start:Selection;exit:()=>void;issue?:string}){
 const s=useSeq(),p=useProject()
 const rows=React.useMemo(()=>reviewShots(s),[s])
 const [focus,F]=useState<Selection>(start)
 const n=focus.center==null?Math.min(focus.which,Math.max(0,rows.length-1)):Math.max(0,rows.findIndex(x=>x.start<=focus.center!&&x.until>focus.center!))
 return <Modal title="逐镜对照" wide="film-enlarged" onCancel={exit} heading={<small>点击画面或字幕定位</small>}>
   {issue&&focus.center===start.center&&<div className="film-problem">{issue}</div>}
   <Strip key={[p.id,s.id,p.revision,n,focus.center].join('-')} choose={v=>{clock.stop();F(v)}} focus={{which:n,center:focus.center}} rows={rows}/>
 </Modal>
}
export function ShotPanel(){

 const s=useSeq(),p=useProject(),[open,O]=useState(false),[focus,F]=useState<Selection>({which:0})
 const rows=React.useMemo(()=>open?reviewShots(s):[],[s,open])
 const n=Math.min(focus.which,Math.max(0,rows.length-1))
 const select=(target:Selection)=>{clock.stop();F(target)}
 return <div className="film-review">
   <button className="film-toggle" aria-expanded={open} onClick={()=>{
     if(!open){
       const list=reviewShots(s)
       select({which:Math.max(0,list.findIndex(x=>x.start<=clock.frame&&x.until>clock.frame))})
     }
     O(!open)
   }}><Film size={14}/>逐镜对照<span>{open?'收起':'看画面与同秒字幕'}</span></button>
   {open&&<Strip key={[p.id,s.id,p.revision,n,focus.center].join('-')} choose={select} rows={rows} focus={{which:n,center:focus.center}} zoom={()=>popup('filmCheck',{start:{which:n,center:focus.center}})}/>}

 </div>
}
